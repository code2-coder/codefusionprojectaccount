import type { DbClient } from '../connection';
import { AppError } from '../errors';
import {
  allocateNextNumber,
  recordAccountTransaction,
  recordCustomerLedgerEntry,
  recordStockMovement,
  recordSupplierLedgerEntry,
  resolveAccountForPaymentMethod,
  writeAuditLog,
} from './helpers';
import { calculateReturnLineAmount } from '../../electron/shared/calculations';
import type { PaymentMethod, ReturnReason, UserSession } from '../../electron/shared/types';

export function listCreditNotes(
  db: DbClient,
  params: { businessId: number; search?: string; dateFrom?: string; dateTo?: string; limit?: number; offset?: number }
) {
  const where = ['cn.business_id = ?'];
  const args: (string | number)[] = [params.businessId];
  if (params.dateFrom) {
    where.push('substr(cn.credit_note_date, 1, 10) >= ?');
    args.push(params.dateFrom);
  }
  if (params.dateTo) {
    where.push('substr(cn.credit_note_date, 1, 10) <= ?');
    args.push(params.dateTo);
  }
  if (params.search && params.search.trim()) {
    const q = `%${params.search.trim()}%`;
    where.push('(cn.credit_note_number LIKE ? OR cn.original_invoice_number LIKE ? OR cn.customer_name LIKE ?)');
    args.push(q, q, q);
  }
  const limit = Math.min(200, Math.max(1, params.limit ?? 50));
  const offset = Math.max(0, params.offset ?? 0);

  const items = db.all<Record<string, unknown>>(
    `SELECT cn.*, sr.return_number, u.full_name AS created_by_name
     FROM credit_notes cn
     LEFT JOIN sales_returns sr ON sr.credit_note_id = cn.id
     LEFT JOIN users u ON u.id = cn.created_by
     WHERE ${where.join(' AND ')}
     ORDER BY cn.credit_note_date DESC, cn.id DESC
     LIMIT ? OFFSET ?`,
    ...args,
    limit,
    offset
  );
  const total = db.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM credit_notes cn WHERE ${where.join(' AND ')}`, ...args)?.cnt ?? 0;
  return { items, total };
}

export function getCreditNoteById(db: DbClient, businessId: number, creditNoteId: number) {
  const cn = db.get<Record<string, unknown>>(
    `SELECT cn.*, sr.return_number, u.full_name AS created_by_name
     FROM credit_notes cn
     LEFT JOIN sales_returns sr ON sr.credit_note_id = cn.id
     LEFT JOIN users u ON u.id = cn.created_by
     WHERE cn.id = ? AND cn.business_id = ?`,
    creditNoteId,
    businessId
  );
  if (!cn) throw new AppError('NOT_FOUND', 'Credit note not found.');
  const items = db.all(
    `SELECT cni.*, p.sku, p.barcode FROM credit_note_items cni LEFT JOIN products p ON p.id = cni.product_id WHERE cni.credit_note_id = ? ORDER BY cni.id ASC`,
    creditNoteId
  );
  return { ...cn, items };
}

export function createCreditNote(
  db: DbClient,
  actor: UserSession,
  input: {
    businessId: number;
    branchId: number;
    saleId: number;
    creditNoteDate: string;
    reason: ReturnReason;
    notes: string;
    refundAction: 'refund' | 'adjust_balance';
    refundMethod: PaymentMethod;
    accountId?: number | null;
    idempotencyKey: string;
    items: Array<{
      saleItemId: number;
      quantityMilli: number;
      isRestockable: boolean;
    }>;
  }
) {
  if (!input.items || input.items.length === 0) {
    throw new AppError('VALIDATION_ERROR', 'Select at least one product to return.');
  }

  return db.transaction(() => {
    if (input.idempotencyKey) {
      const existing = db.get<{ id: number }>(
        `SELECT id FROM credit_notes WHERE business_id = ? AND idempotency_key = ?`,
        input.businessId,
        input.idempotencyKey
      );
      if (existing) return getCreditNoteById(db, input.businessId, existing.id);
    }

    const sale = db.get<Record<string, unknown>>(
      `SELECT * FROM sales WHERE id = ? AND business_id = ?`,
      input.saleId,
      input.businessId
    );
    if (!sale) throw new AppError('NOT_FOUND', 'Original invoice not found.');
    if (sale.status !== 'completed') {
      throw new AppError('VALIDATION_ERROR', 'Returns can only be issued against completed invoices.');
    }

    const customer = db.get<{ id: number; is_walk_in: number }>(
      `SELECT id, is_walk_in FROM customers WHERE id = ?`,
      Number(sale.customer_id)
    );
    if (input.refundAction === 'adjust_balance' && customer?.is_walk_in === 1) {
      throw new AppError('VALIDATION_ERROR', 'Walk-in customer invoices cannot adjust credit balance; issue a refund instead.');
    }

    const subtotalPaise = Number(sale.subtotal_paise || 0);
    const overallDiscountPaise = Number(sale.overall_discount_paise || 0);
    const discountRatioBp = subtotalPaise > 0 ? Math.round((overallDiscountPaise * 10000) / subtotalPaise) : 0;

    let totalCreditPaise = 0;
    const preparedItems: Array<{
      saleItemId: number;
      productId: number;
      productName: string;
      qtyMilli: number;
      ratePaise: number;
      lineTotalPaise: number;
      costSnapshotPaise: number;
      isRestockable: boolean;
    }> = [];

    for (const line of input.items) {
      const retQty = Math.round(line.quantityMilli);
      if (retQty <= 0) continue;

      const si = db.get<Record<string, unknown>>(
        `SELECT * FROM sale_items WHERE id = ? AND sale_id = ?`,
        line.saleItemId,
        input.saleId
      );
      if (!si) throw new AppError('NOT_FOUND', `Original invoice line item #${line.saleItemId} not found.`);

      const eligibleQty = Number(si.quantity_milli) - Number(si.returned_qty_milli);
      if (retQty > eligibleQty) {
        throw new AppError(
          'VALIDATION_ERROR',
          `Return quantity exceeds eligible sold quantity for "${String(si.product_name)}". Remaining eligible: ${(eligibleQty / 1000).toFixed(3).replace(/\.?0+$/, '')}.`
        );
      }

      const lineRefund = calculateReturnLineAmount({
        originalQtyMilli: Number(si.quantity_milli),
        originalLineTotalPaise: Number(si.line_total_paise),
        returnQtyMilli: retQty,
        overallInvoiceDiscountRatioBp: discountRatioBp,
      });

      totalCreditPaise += lineRefund;
      preparedItems.push({
        saleItemId: Number(si.id),
        productId: Number(si.product_id),
        productName: String(si.product_name),
        qtyMilli: retQty,
        ratePaise: Number(si.rate_paise),
        lineTotalPaise: lineRefund,
        costSnapshotPaise: Number(si.cost_price_snapshot_paise),
        isRestockable: Boolean(line.isRestockable),
      });
    }

    if (preparedItems.length === 0) {
      throw new AppError('VALIDATION_ERROR', 'Enter a positive return quantity for at least one item.');
    }

    const cnNumber = allocateNextNumber(db, input.businessId, 'credit_note');
    const srNumber = allocateNextNumber(db, input.businessId, 'sales_return');
    const now = new Date().toISOString();
    const cnDate = input.creditNoteDate || now;
    const refundStatus = input.refundAction === 'adjust_balance' ? 'adjusted' : 'completed';

    let accountId: number | null = null;
    if (input.refundAction === 'refund') {
      accountId = resolveAccountForPaymentMethod(db, input.businessId, input.refundMethod, input.accountId);
    }

    const cnRes = db.run(
      `INSERT INTO credit_notes (
        business_id, branch_id, credit_note_number, sale_id, original_invoice_number,
        customer_id, customer_name, credit_note_date, reason, notes, total_paise,
        refund_action, refund_method, refund_status, account_id, idempotency_key, created_by, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      input.businessId,
      input.branchId,
      cnNumber,
      input.saleId,
      String(sale.invoice_number),
      Number(sale.customer_id),
      String(sale.customer_name),
      cnDate,
      input.reason,
      input.notes.trim(),
      totalCreditPaise,
      input.refundAction,
      input.refundAction === 'adjust_balance' ? 'credit' : input.refundMethod,
      refundStatus,
      accountId,
      input.idempotencyKey || null,
      actor.id,
      now
    );
    const creditNoteId = cnRes.lastInsertRowid;

    for (const item of preparedItems) {
      db.run(
        `INSERT INTO credit_note_items (
          credit_note_id, sale_item_id, product_id, product_name, quantity_milli, rate_paise, line_total_paise, is_restockable
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        creditNoteId,
        item.saleItemId,
        item.productId,
        item.productName,
        item.qtyMilli,
        item.ratePaise,
        item.lineTotalPaise,
        item.isRestockable ? 1 : 0
      );

      db.run(
        `UPDATE sale_items SET returned_qty_milli = returned_qty_milli + ? WHERE id = ?`,
        item.qtyMilli,
        item.saleItemId
      );

      if (item.isRestockable) {
        recordStockMovement(db, {
          businessId: input.businessId,
          branchId: input.branchId,
          productId: item.productId,
          movementType: 'sales_return',
          referenceType: 'credit_note',
          referenceId: creditNoteId,
          referenceNumber: cnNumber,
          qtyDeltaMilli: item.qtyMilli,
          unitCostPaise: item.costSnapshotPaise,
          reason: `Sales return ${srNumber} / ${cnNumber} (${input.reason})`,
          createdBy: actor.id,
          username: actor.username,
        });
      }
    }

    db.run(
      `INSERT INTO sales_returns (
        business_id, branch_id, return_number, sale_id, credit_note_id, customer_id,
        return_date, reason, total_paise, refund_method, refund_status, created_by, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      input.businessId,
      input.branchId,
      srNumber,
      input.saleId,
      creditNoteId,
      Number(sale.customer_id),
      cnDate,
      input.reason,
      totalCreditPaise,
      input.refundAction === 'adjust_balance' ? 'credit' : input.refundMethod,
      refundStatus,
      actor.id,
      now
    );

    // Ledger & cash accounting:
    // Credit note always credits the customer's receivable account.
    recordCustomerLedgerEntry(db, {
      businessId: input.businessId,
      customerId: Number(sale.customer_id),
      entryDate: cnDate,
      entryType: 'credit_note',
      referenceType: 'credit_note',
      referenceId: creditNoteId,
      referenceNumber: cnNumber,
      debitPaise: 0,
      creditPaise: totalCreditPaise,
      notes: `Credit Note ${cnNumber} against ${String(sale.invoice_number)} (${input.reason})`,
      createdBy: actor.id,
    });

    if (input.refundAction === 'refund') {
      // Cash/Bank payout offsets the credit note so customer balance returns to net position
      recordCustomerLedgerEntry(db, {
        businessId: input.businessId,
        customerId: Number(sale.customer_id),
        entryDate: cnDate,
        entryType: 'refund',
        referenceType: 'credit_note',
        referenceId: creditNoteId,
        referenceNumber: cnNumber,
        debitPaise: totalCreditPaise,
        creditPaise: 0,
        notes: `Refund paid via ${input.refundMethod.toUpperCase()} for ${cnNumber}`,
        createdBy: actor.id,
      });

      if (accountId) {
        recordAccountTransaction(db, {
          businessId: input.businessId,
          accountId,
          txDate: cnDate,
          txType: 'refund_out',
          direction: 'out',
          amountPaise: totalCreditPaise,
          referenceType: 'credit_note',
          referenceId: creditNoteId,
          referenceNumber: cnNumber,
          partyType: 'customer',
          partyId: Number(sale.customer_id),
          description: `Customer refund for ${cnNumber} (${String(sale.invoice_number)})`,
          idempotencyKey: input.idempotencyKey ? `${input.idempotencyKey}:refund` : null,
          createdBy: actor.id,
        });
      }
    } else if (Number(sale.balance_paise) > 0) {
      // Reduce invoice outstanding balance if adjusted against open invoice
      const reduceBy = Math.min(Number(sale.balance_paise), totalCreditPaise);
      const nextBal = Number(sale.balance_paise) - reduceBy;
      const nextPayStatus = nextBal === 0 ? 'paid' : Number(sale.paid_paise) > 0 ? 'partial' : 'unpaid';
      db.run(
        `UPDATE sales SET balance_paise = ?, payment_status = ?, updated_at = ? WHERE id = ?`,
        nextBal,
        nextPayStatus,
        now,
        input.saleId
      );
    }

    writeAuditLog(db, {
      businessId: input.businessId,
      userId: actor.id,
      username: actor.username,
      action: 'CREDIT_NOTE_CREATED',
      entityType: 'credit_note',
      entityId: creditNoteId,
      summary: `Issued Credit Note ${cnNumber} for ${String(sale.invoice_number)} (₹${(totalCreditPaise / 100).toFixed(2)})`,
    });

    return getCreditNoteById(db, input.businessId, creditNoteId);
  });
}

// Debit Notes & Purchase Returns
export function listDebitNotes(
  db: DbClient,
  params: { businessId: number; search?: string; dateFrom?: string; dateTo?: string; limit?: number; offset?: number }
) {
  const where = ['dn.business_id = ?'];
  const args: (string | number)[] = [params.businessId];
  if (params.dateFrom) {
    where.push('substr(dn.debit_note_date, 1, 10) >= ?');
    args.push(params.dateFrom);
  }
  if (params.dateTo) {
    where.push('substr(dn.debit_note_date, 1, 10) <= ?');
    args.push(params.dateTo);
  }
  if (params.search && params.search.trim()) {
    const q = `%${params.search.trim()}%`;
    where.push('(dn.debit_note_number LIKE ? OR dn.original_purchase_number LIKE ? OR dn.supplier_name LIKE ?)');
    args.push(q, q, q);
  }
  const limit = Math.min(200, Math.max(1, params.limit ?? 50));
  const offset = Math.max(0, params.offset ?? 0);

  const items = db.all<Record<string, unknown>>(
    `SELECT dn.*, pr.return_number, u.full_name AS created_by_name
     FROM debit_notes dn
     LEFT JOIN purchase_returns pr ON pr.debit_note_id = dn.id
     LEFT JOIN users u ON u.id = dn.created_by
     WHERE ${where.join(' AND ')}
     ORDER BY dn.debit_note_date DESC, dn.id DESC
     LIMIT ? OFFSET ?`,
    ...args,
    limit,
    offset
  );
  const total = db.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM debit_notes dn WHERE ${where.join(' AND ')}`, ...args)?.cnt ?? 0;
  return { items, total };
}

export function getDebitNoteById(db: DbClient, businessId: number, debitNoteId: number) {
  const dn = db.get<Record<string, unknown>>(
    `SELECT dn.*, pr.return_number, u.full_name AS created_by_name
     FROM debit_notes dn
     LEFT JOIN purchase_returns pr ON pr.debit_note_id = dn.id
     LEFT JOIN users u ON u.id = dn.created_by
     WHERE dn.id = ? AND dn.business_id = ?`,
    debitNoteId,
    businessId
  );
  if (!dn) throw new AppError('NOT_FOUND', 'Debit note not found.');
  const items = db.all(
    `SELECT dni.*, p.sku FROM debit_note_items dni LEFT JOIN products p ON p.id = dni.product_id WHERE dni.debit_note_id = ? ORDER BY dni.id ASC`,
    debitNoteId
  );
  return { ...dn, items };
}

export function createDebitNote(
  db: DbClient,
  actor: UserSession,
  input: {
    businessId: number;
    branchId: number;
    purchaseId: number;
    debitNoteDate: string;
    reason: ReturnReason;
    notes: string;
    settlementAction: 'refund_received' | 'adjust_payable';
    refundMethod: PaymentMethod;
    accountId?: number | null;
    idempotencyKey: string;
    items: Array<{
      purchaseItemId: number;
      quantityMilli: number;
    }>;
  }
) {
  if (!input.items || input.items.length === 0) {
    throw new AppError('VALIDATION_ERROR', 'Select at least one product to return to supplier.');
  }

  return db.transaction(() => {
    if (input.idempotencyKey) {
      const existing = db.get<{ id: number }>(
        `SELECT id FROM debit_notes WHERE business_id = ? AND idempotency_key = ?`,
        input.businessId,
        input.idempotencyKey
      );
      if (existing) return getDebitNoteById(db, input.businessId, existing.id);
    }

    const purchase = db.get<Record<string, unknown>>(
      `SELECT * FROM purchases WHERE id = ? AND business_id = ?`,
      input.purchaseId,
      input.businessId
    );
    if (!purchase) throw new AppError('NOT_FOUND', 'Original purchase not found.');
    if (purchase.status !== 'confirmed') {
      throw new AppError('VALIDATION_ERROR', 'Purchase returns can only be created against confirmed purchases.');
    }

    let totalDebitPaise = 0;
    const preparedItems: Array<{
      purchaseItemId: number;
      productId: number;
      productName: string;
      qtyMilli: number;
      ratePaise: number;
      lineTotalPaise: number;
    }> = [];

    for (const line of input.items) {
      const retQty = Math.round(line.quantityMilli);
      if (retQty <= 0) continue;

      const pi = db.get<Record<string, unknown>>(
        `SELECT * FROM purchase_items WHERE id = ? AND purchase_id = ?`,
        line.purchaseItemId,
        input.purchaseId
      );
      if (!pi) throw new AppError('NOT_FOUND', `Purchase line item #${line.purchaseItemId} not found.`);

      const eligibleQty = Number(pi.quantity_milli) - Number(pi.returned_qty_milli);
      if (retQty > eligibleQty) {
        throw new AppError(
          'VALIDATION_ERROR',
          `Return quantity exceeds eligible purchased quantity for "${String(pi.product_name)}". Remaining eligible: ${(eligibleQty / 1000).toFixed(3).replace(/\.?0+$/, '')}.`
        );
      }

      const lineReturnTotal = calculateReturnLineAmount({
        originalQtyMilli: Number(pi.quantity_milli),
        originalLineTotalPaise: Number(pi.line_total_paise),
        returnQtyMilli: retQty,
      });

      totalDebitPaise += lineReturnTotal;
      preparedItems.push({
        purchaseItemId: Number(pi.id),
        productId: Number(pi.product_id),
        productName: String(pi.product_name),
        qtyMilli: retQty,
        ratePaise: Number(pi.purchase_price_paise),
        lineTotalPaise: lineReturnTotal,
      });
    }

    if (preparedItems.length === 0) {
      throw new AppError('VALIDATION_ERROR', 'Enter a positive return quantity for at least one item.');
    }

    const dnNumber = allocateNextNumber(db, input.businessId, 'debit_note');
    const prNumber = allocateNextNumber(db, input.businessId, 'purchase_return');
    const now = new Date().toISOString();
    const dnDate = input.debitNoteDate || now;

    const accountId =
      input.settlementAction === 'refund_received'
        ? resolveAccountForPaymentMethod(db, input.businessId, input.refundMethod, input.accountId)
        : null;

    const dnRes = db.run(
      `INSERT INTO debit_notes (
        business_id, branch_id, debit_note_number, purchase_id, original_purchase_number,
        supplier_id, supplier_name, debit_note_date, reason, notes, total_paise,
        settlement_action, refund_method, account_id, idempotency_key, created_by, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      input.businessId,
      input.branchId,
      dnNumber,
      input.purchaseId,
      String(purchase.purchase_number),
      Number(purchase.supplier_id),
      String(purchase.supplier_name),
      dnDate,
      input.reason,
      input.notes.trim(),
      totalDebitPaise,
      input.settlementAction,
      input.settlementAction === 'adjust_payable' ? 'credit' : input.refundMethod,
      accountId,
      input.idempotencyKey || null,
      actor.id,
      now
    );
    const debitNoteId = dnRes.lastInsertRowid;

    for (const item of preparedItems) {
      db.run(
        `INSERT INTO debit_note_items (
          debit_note_id, purchase_item_id, product_id, product_name, quantity_milli, rate_paise, line_total_paise
        ) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        debitNoteId,
        item.purchaseItemId,
        item.productId,
        item.productName,
        item.qtyMilli,
        item.ratePaise,
        item.lineTotalPaise
      );

      db.run(
        `UPDATE purchase_items SET returned_qty_milli = returned_qty_milli + ? WHERE id = ?`,
        item.qtyMilli,
        item.purchaseItemId
      );

      recordStockMovement(db, {
        businessId: input.businessId,
        branchId: input.branchId,
        productId: item.productId,
        movementType: 'purchase_return',
        referenceType: 'debit_note',
        referenceId: debitNoteId,
        referenceNumber: dnNumber,
        qtyDeltaMilli: -item.qtyMilli,
        unitCostPaise: item.ratePaise,
        reason: `Purchase return ${prNumber} / ${dnNumber} (${input.reason})`,
        createdBy: actor.id,
        username: actor.username,
      });
    }

    db.run(
      `INSERT INTO purchase_returns (
        business_id, branch_id, return_number, purchase_id, debit_note_id, supplier_id,
        return_date, reason, total_paise, refund_method, created_by, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      input.businessId,
      input.branchId,
      prNumber,
      input.purchaseId,
      debitNoteId,
      Number(purchase.supplier_id),
      dnDate,
      input.reason,
      totalDebitPaise,
      input.settlementAction === 'adjust_payable' ? 'credit' : input.refundMethod,
      actor.id,
      now
    );

    recordSupplierLedgerEntry(db, {
      businessId: input.businessId,
      supplierId: Number(purchase.supplier_id),
      entryDate: dnDate,
      entryType: 'debit_note',
      referenceType: 'debit_note',
      referenceId: debitNoteId,
      referenceNumber: dnNumber,
      debitPaise: totalDebitPaise,
      creditPaise: 0,
      notes: `Debit Note ${dnNumber} against ${String(purchase.purchase_number)}`,
      createdBy: actor.id,
    });

    if (input.settlementAction === 'refund_received') {
      recordSupplierLedgerEntry(db, {
        businessId: input.businessId,
        supplierId: Number(purchase.supplier_id),
        entryDate: dnDate,
        entryType: 'refund',
        referenceType: 'debit_note',
        referenceId: debitNoteId,
        referenceNumber: dnNumber,
        debitPaise: 0,
        creditPaise: totalDebitPaise,
        notes: `Refund received via ${input.refundMethod.toUpperCase()} for ${dnNumber}`,
        createdBy: actor.id,
      });
      if (accountId) {
        recordAccountTransaction(db, {
          businessId: input.businessId,
          accountId,
          txDate: dnDate,
          txType: 'refund_in',
          direction: 'in',
          amountPaise: totalDebitPaise,
          referenceType: 'debit_note',
          referenceId: debitNoteId,
          referenceNumber: dnNumber,
          partyType: 'supplier',
          partyId: Number(purchase.supplier_id),
          description: `Supplier refund received for ${dnNumber}`,
          idempotencyKey: input.idempotencyKey ? `${input.idempotencyKey}:refund` : null,
          createdBy: actor.id,
        });
      }
    } else if (Number(purchase.balance_paise) > 0) {
      const reduceBy = Math.min(Number(purchase.balance_paise), totalDebitPaise);
      const nextBal = Number(purchase.balance_paise) - reduceBy;
      const nextPayStatus = nextBal === 0 ? 'paid' : Number(purchase.paid_paise) > 0 ? 'partial' : 'unpaid';
      db.run(
        `UPDATE purchases SET balance_paise = ?, payment_status = ?, updated_at = ? WHERE id = ?`,
        nextBal,
        nextPayStatus,
        now,
        input.purchaseId
      );
    }

    writeAuditLog(db, {
      businessId: input.businessId,
      userId: actor.id,
      username: actor.username,
      action: 'DEBIT_NOTE_CREATED',
      entityType: 'debit_note',
      entityId: debitNoteId,
      summary: `Issued Debit Note ${dnNumber} for ${String(purchase.purchase_number)} (₹${(totalDebitPaise / 100).toFixed(2)})`,
    });

    return getDebitNoteById(db, input.businessId, debitNoteId);
  });
}
