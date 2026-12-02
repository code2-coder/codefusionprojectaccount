"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getPurchaseById = getPurchaseById;
exports.listPurchases = listPurchases;
exports.createPurchase = createPurchase;
exports.editPurchase = editPurchase;
exports.reversePurchase = reversePurchase;
const errors_1 = require("../errors");
const helpers_1 = require("./helpers");
const calculations_1 = require("../../electron/shared/calculations");
function getPurchaseById(db, businessId, purchaseId) {
    const purchase = db.get(`SELECT p.*, u.full_name AS created_by_name
     FROM purchases p
     LEFT JOIN users u ON u.id = p.created_by
     WHERE p.id = ? AND p.business_id = ?`, purchaseId, businessId);
    if (!purchase)
        throw new errors_1.AppError('NOT_FOUND', 'Purchase record not found.');
    const items = db.all(`SELECT pi.*, (pi.quantity_milli - pi.returned_qty_milli) AS returnable_qty_milli
     FROM purchase_items pi
     WHERE pi.purchase_id = ?
     ORDER BY pi.sort_order ASC, pi.id ASC`, purchaseId);
    const payments = db.all(`SELECT pp.*, a.name AS account_name
     FROM purchase_payments pp
     LEFT JOIN accounts a ON a.id = pp.account_id
     WHERE pp.purchase_id = ?
     ORDER BY pp.id ASC`, purchaseId);
    return { ...purchase, items, payments };
}
function listPurchases(db, params) {
    const where = ['p.business_id = ?'];
    const args = [params.businessId];
    if (params.supplierId) {
        where.push('p.supplier_id = ?');
        args.push(params.supplierId);
    }
    if (params.status && params.status !== 'all') {
        where.push('p.status = ?');
        args.push(params.status);
    }
    if (params.paymentStatus && params.paymentStatus !== 'all') {
        where.push('p.payment_status = ?');
        args.push(params.paymentStatus);
    }
    if (params.dateFrom) {
        where.push('substr(p.purchase_date, 1, 10) >= ?');
        args.push(params.dateFrom);
    }
    if (params.dateTo) {
        where.push('substr(p.purchase_date, 1, 10) <= ?');
        args.push(params.dateTo);
    }
    if (params.search && params.search.trim()) {
        const q = `%${params.search.trim()}%`;
        where.push('(p.purchase_number LIKE ? OR p.supplier_invoice_no LIKE ? OR p.supplier_name LIKE ?)');
        args.push(q, q, q);
    }
    const whereSql = where.join(' AND ');
    const limit = Math.min(500, Math.max(1, params.limit ?? 50));
    const offset = Math.max(0, params.offset ?? 0);
    const items = db.all(`SELECT p.*, u.full_name AS created_by_name
     FROM purchases p
     LEFT JOIN users u ON u.id = p.created_by
     WHERE ${whereSql}
     ORDER BY p.purchase_date DESC, p.id DESC
     LIMIT ? OFFSET ?`, ...args, limit, offset);
    const summary = db.get(`SELECT COUNT(*) AS cnt,
            COALESCE(SUM(CASE WHEN p.status = 'confirmed' THEN p.total_paise ELSE 0 END), 0) AS total_amount_paise,
            COALESCE(SUM(CASE WHEN p.status = 'confirmed' THEN p.paid_paise ELSE 0 END), 0) AS total_paid_paise,
            COALESCE(SUM(CASE WHEN p.status = 'confirmed' THEN p.balance_paise ELSE 0 END), 0) AS total_balance_paise
     FROM purchases p WHERE ${whereSql}`, ...args);
    return {
        items,
        total: summary?.cnt ?? 0,
        summary: {
            totalAmountPaise: summary?.total_amount_paise ?? 0,
            totalPaidPaise: summary?.total_paid_paise ?? 0,
            totalBalancePaise: summary?.total_balance_paise ?? 0,
        },
    };
}
function createPurchase(db, actor, input) {
    if (!input.items || input.items.length === 0) {
        throw new errors_1.AppError('VALIDATION_ERROR', 'Add at least one product to the purchase entry.');
    }
    for (const item of input.items) {
        if (item.quantityMilli <= 0) {
            throw new errors_1.AppError('VALIDATION_ERROR', `Purchase quantity must be greater than zero for "${item.productName}".`);
        }
        if (item.purchasePricePaise < 0) {
            throw new errors_1.AppError('VALIDATION_ERROR', `Purchase price cannot be negative for "${item.productName}".`);
        }
    }
    return db.transaction(() => {
        if (input.idempotencyKey) {
            const existing = db.get(`SELECT id FROM purchases WHERE business_id = ? AND idempotency_key = ?`, input.businessId, input.idempotencyKey);
            if (existing)
                return getPurchaseById(db, input.businessId, existing.id);
        }
        const supplier = db.get(`SELECT id, name FROM suppliers WHERE id = ? AND business_id = ?`, input.supplierId, input.businessId);
        if (!supplier) {
            throw new errors_1.AppError('NOT_FOUND', 'Selected supplier does not exist.');
        }
        const calc = (0, calculations_1.calculatePurchaseTotals)({
            items: input.items,
            discountPaise: input.discountPaise,
            additionalExpensesPaise: input.additionalExpensesPaise,
            paidPaise: input.paymentMethod === 'credit' ? 0 : input.paidPaise,
        });
        const purchaseNumber = (0, helpers_1.allocateNextNumber)(db, input.businessId, 'purchase');
        const now = new Date().toISOString();
        const purchaseDate = input.purchaseDate || now;
        const paymentStatus = calc.balancePaise === 0 ? 'paid' : calc.appliedPaidPaise > 0 ? 'partial' : 'unpaid';
        const purRes = db.run(`INSERT INTO purchases (
        business_id, branch_id, purchase_number, supplier_id, supplier_name, supplier_invoice_no,
        purchase_date, subtotal_paise, discount_paise, additional_expenses_paise,
        total_paise, paid_paise, balance_paise, payment_method, payment_status,
        status, idempotency_key, notes, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, input.businessId, input.branchId, purchaseNumber, supplier.id, (input.supplierName || supplier.name).trim(), (input.supplierInvoiceNo ?? '').trim(), purchaseDate, calc.subtotalPaise, calc.discountPaise, calc.additionalExpensesPaise, calc.grandTotalPaise, input.status === 'confirmed' ? calc.appliedPaidPaise : 0, input.status === 'confirmed' ? calc.balancePaise : calc.grandTotalPaise, input.paymentMethod, input.status === 'draft' ? 'unpaid' : paymentStatus, input.status, input.idempotencyKey || null, (input.notes ?? '').trim(), actor.id, now, now);
        const purchaseId = purRes.lastInsertRowid;
        input.items.forEach((item, idx) => {
            const prod = db.get(`SELECT id, name, description, current_stock_milli, avg_cost_paise FROM products WHERE id = ? AND business_id = ?`, item.productId, input.businessId);
            if (!prod)
                throw new errors_1.AppError('NOT_FOUND', `Product "${item.productName}" not found.`);
            const lineTotal = calc.lineTotalsPaise[idx] ?? 0;
            const effectiveCost = calc.effectiveUnitCostsPaise[idx] ?? Math.round(item.purchasePricePaise);
            db.run(`INSERT INTO purchase_items (
          purchase_id, product_id, product_name, description, unit_name, quantity_milli,
          returned_qty_milli, purchase_price_paise, discount_paise, line_total_paise, sort_order
        ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`, purchaseId, prod.id, prod.name, prod.description, item.unitName, Math.round(item.quantityMilli), Math.round(item.purchasePricePaise), Math.round(item.discountPaise || 0), lineTotal, idx);
            if (input.status === 'confirmed') {
                const nextWac = (0, calculations_1.calculateWeightedAverageCost)({
                    currentStockMilli: prod.current_stock_milli,
                    currentAvgCostPaise: prod.avg_cost_paise,
                    addedQtyMilli: item.quantityMilli,
                    addedUnitCostPaise: effectiveCost,
                });
                db.run(`UPDATE products SET purchase_price_paise = ?, avg_cost_paise = ?, updated_at = ? WHERE id = ?`, Math.round(item.purchasePricePaise), nextWac, now, prod.id);
                (0, helpers_1.recordStockMovement)(db, {
                    businessId: input.businessId,
                    branchId: input.branchId,
                    productId: prod.id,
                    movementType: 'purchase',
                    referenceType: 'purchase',
                    referenceId: purchaseId,
                    referenceNumber: purchaseNumber,
                    qtyDeltaMilli: Math.round(item.quantityMilli),
                    unitCostPaise: effectiveCost,
                    reason: `Purchase ${purchaseNumber}${input.supplierInvoiceNo ? ` (Ref: ${input.supplierInvoiceNo})` : ''}`,
                    createdBy: actor.id,
                    username: actor.username,
                });
            }
        });
        if (input.status === 'confirmed') {
            (0, helpers_1.recordSupplierLedgerEntry)(db, {
                businessId: input.businessId,
                supplierId: supplier.id,
                entryDate: purchaseDate,
                entryType: 'purchase',
                referenceType: 'purchase',
                referenceId: purchaseId,
                referenceNumber: purchaseNumber,
                debitPaise: 0,
                creditPaise: calc.grandTotalPaise,
                notes: `Purchase ${purchaseNumber}`,
                createdBy: actor.id,
            });
            if (calc.appliedPaidPaise > 0) {
                const accountId = (0, helpers_1.resolveAccountForPaymentMethod)(db, input.businessId, input.paymentMethod, input.accountId);
                const payKey = input.idempotencyKey ? `${input.idempotencyKey}:init-pay` : null;
                const payRes = db.run(`INSERT INTO purchase_payments (
            business_id, purchase_id, supplier_id, account_id, payment_date, amount_paise, payment_method, notes, idempotency_key, status, created_by, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?)`, input.businessId, purchaseId, supplier.id, accountId, purchaseDate, calc.appliedPaidPaise, input.paymentMethod, `Payment for purchase ${purchaseNumber}`, payKey, actor.id, now);
                if (accountId) {
                    (0, helpers_1.recordAccountTransaction)(db, {
                        businessId: input.businessId,
                        accountId,
                        txDate: purchaseDate,
                        txType: 'payment',
                        direction: 'out',
                        amountPaise: calc.appliedPaidPaise,
                        referenceType: 'purchase_payment',
                        referenceId: payRes.lastInsertRowid,
                        referenceNumber: purchaseNumber,
                        partyType: 'supplier',
                        partyId: supplier.id,
                        description: `Supplier payment for ${purchaseNumber}`,
                        idempotencyKey: payKey,
                        createdBy: actor.id,
                    });
                }
                (0, helpers_1.recordSupplierLedgerEntry)(db, {
                    businessId: input.businessId,
                    supplierId: supplier.id,
                    entryDate: purchaseDate,
                    entryType: 'payment',
                    referenceType: 'purchase_payment',
                    referenceId: payRes.lastInsertRowid,
                    referenceNumber: purchaseNumber,
                    debitPaise: calc.appliedPaidPaise,
                    creditPaise: 0,
                    notes: `Paid via ${input.paymentMethod.toUpperCase()} for ${purchaseNumber}`,
                    createdBy: actor.id,
                });
            }
        }
        (0, helpers_1.writeAuditLog)(db, {
            businessId: input.businessId,
            userId: actor.id,
            username: actor.username,
            action: 'PURCHASE_CREATED',
            entityType: 'purchase',
            entityId: purchaseId,
            summary: `Recorded purchase ${purchaseNumber} from ${supplier.name} (₹${(calc.grandTotalPaise / 100).toFixed(2)})`,
        });
        return getPurchaseById(db, input.businessId, purchaseId);
    });
}
function editPurchase(db, actor, purchaseId, input) {
    return db.transaction(() => {
        const existing = db.get(`SELECT * FROM purchases WHERE id = ? AND business_id = ?`, purchaseId, input.businessId);
        if (!existing)
            throw new errors_1.AppError('NOT_FOUND', 'Purchase not found.');
        if (existing.status === 'reversed') {
            throw new errors_1.AppError('VALIDATION_ERROR', 'Reversed purchases cannot be edited.');
        }
        const returnsCnt = db.get(`SELECT COUNT(*) AS cnt FROM debit_notes WHERE purchase_id = ?`, purchaseId)?.cnt ?? 0;
        if (returnsCnt > 0) {
            throw new errors_1.AppError('VALIDATION_ERROR', 'Cannot edit a purchase that already has Debit Notes / Purchase Returns.');
        }
        const now = new Date().toISOString();
        const purchaseNumber = String(existing.purchase_number);
        // Step 1: If previously confirmed, reconcile old stock, ledger & payments
        if (existing.status === 'confirmed') {
            const oldItems = db.all(`SELECT * FROM purchase_items WHERE purchase_id = ?`, purchaseId);
            for (const oldItem of oldItems) {
                (0, helpers_1.recordStockMovement)(db, {
                    businessId: input.businessId,
                    branchId: Number(existing.branch_id),
                    productId: Number(oldItem.product_id),
                    movementType: 'purchase_edit',
                    referenceType: 'purchase',
                    referenceId: purchaseId,
                    referenceNumber: purchaseNumber,
                    qtyDeltaMilli: -Number(oldItem.quantity_milli),
                    unitCostPaise: Number(oldItem.purchase_price_paise),
                    reason: `Purchase edit reconciliation (-old qty) for ${purchaseNumber}`,
                    createdBy: actor.id,
                    username: actor.username,
                });
            }
            (0, helpers_1.recordSupplierLedgerEntry)(db, {
                businessId: input.businessId,
                supplierId: Number(existing.supplier_id),
                entryDate: now,
                entryType: 'reversal',
                referenceType: 'purchase_edit',
                referenceId: purchaseId,
                referenceNumber: purchaseNumber,
                debitPaise: Number(existing.total_paise),
                creditPaise: 0,
                notes: `Edit reversal for ${purchaseNumber}`,
                createdBy: actor.id,
            });
            const oldPayments = db.all(`SELECT * FROM purchase_payments WHERE purchase_id = ? AND status = 'completed'`, purchaseId);
            for (const p of oldPayments) {
                const amt = Number(p.amount_paise);
                db.run(`UPDATE purchase_payments SET status = 'voided' WHERE id = ?`, Number(p.id));
                if (p.account_id) {
                    (0, helpers_1.recordAccountTransaction)(db, {
                        businessId: input.businessId,
                        accountId: Number(p.account_id),
                        txDate: now,
                        txType: 'reversal',
                        direction: 'in',
                        amountPaise: amt,
                        referenceType: 'purchase_edit',
                        referenceId: purchaseId,
                        referenceNumber: purchaseNumber,
                        partyType: 'supplier',
                        partyId: Number(existing.supplier_id),
                        description: `Edit reversal of payment for ${purchaseNumber}`,
                        createdBy: actor.id,
                    });
                }
                (0, helpers_1.recordSupplierLedgerEntry)(db, {
                    businessId: input.businessId,
                    supplierId: Number(existing.supplier_id),
                    entryDate: now,
                    entryType: 'reversal',
                    referenceType: 'purchase_edit',
                    referenceId: purchaseId,
                    referenceNumber: purchaseNumber,
                    debitPaise: 0,
                    creditPaise: amt,
                    notes: `Payment reversal for edited purchase ${purchaseNumber}`,
                    createdBy: actor.id,
                });
            }
        }
        // Step 2: Re-apply updated items and totals
        const supplier = db.get(`SELECT id, name FROM suppliers WHERE id = ? AND business_id = ?`, input.supplierId, input.businessId);
        if (!supplier)
            throw new errors_1.AppError('NOT_FOUND', 'Selected supplier does not exist.');
        const calc = (0, calculations_1.calculatePurchaseTotals)({
            items: input.items,
            discountPaise: input.discountPaise,
            additionalExpensesPaise: input.additionalExpensesPaise,
            paidPaise: input.paymentMethod === 'credit' ? 0 : input.paidPaise,
        });
        const paymentStatus = calc.balancePaise === 0 ? 'paid' : calc.appliedPaidPaise > 0 ? 'partial' : 'unpaid';
        db.run(`DELETE FROM purchase_items WHERE purchase_id = ?`, purchaseId);
        db.run(`UPDATE purchases SET
         supplier_id = ?, supplier_name = ?, supplier_invoice_no = ?, purchase_date = ?,
         subtotal_paise = ?, discount_paise = ?, additional_expenses_paise = ?,
         total_paise = ?, paid_paise = ?, balance_paise = ?, payment_method = ?,
         payment_status = ?, status = 'confirmed', notes = ?, updated_at = ?
       WHERE id = ?`, supplier.id, supplier.name, (input.supplierInvoiceNo ?? '').trim(), input.purchaseDate || now, calc.subtotalPaise, calc.discountPaise, calc.additionalExpensesPaise, calc.grandTotalPaise, calc.appliedPaidPaise, calc.balancePaise, input.paymentMethod, paymentStatus, (input.notes ?? '').trim(), now, purchaseId);
        input.items.forEach((item, idx) => {
            const prod = db.get(`SELECT id, name, description, current_stock_milli, avg_cost_paise FROM products WHERE id = ? AND business_id = ?`, item.productId, input.businessId);
            if (!prod)
                throw new errors_1.AppError('NOT_FOUND', `Product "${item.productName}" not found.`);
            const lineTotal = calc.lineTotalsPaise[idx] ?? 0;
            const effectiveCost = calc.effectiveUnitCostsPaise[idx] ?? Math.round(item.purchasePricePaise);
            db.run(`INSERT INTO purchase_items (
          purchase_id, product_id, product_name, description, unit_name, quantity_milli,
          returned_qty_milli, purchase_price_paise, discount_paise, line_total_paise, sort_order
        ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)`, purchaseId, prod.id, prod.name, prod.description, item.unitName, Math.round(item.quantityMilli), Math.round(item.purchasePricePaise), Math.round(item.discountPaise || 0), lineTotal, idx);
            const nextWac = (0, calculations_1.calculateWeightedAverageCost)({
                currentStockMilli: prod.current_stock_milli,
                currentAvgCostPaise: prod.avg_cost_paise,
                addedQtyMilli: item.quantityMilli,
                addedUnitCostPaise: effectiveCost,
            });
            db.run(`UPDATE products SET purchase_price_paise = ?, avg_cost_paise = ?, updated_at = ? WHERE id = ?`, Math.round(item.purchasePricePaise), nextWac, now, prod.id);
            (0, helpers_1.recordStockMovement)(db, {
                businessId: input.businessId,
                branchId: Number(existing.branch_id),
                productId: prod.id,
                movementType: 'purchase_edit',
                referenceType: 'purchase',
                referenceId: purchaseId,
                referenceNumber: purchaseNumber,
                qtyDeltaMilli: Math.round(item.quantityMilli),
                unitCostPaise: effectiveCost,
                reason: `Purchase edit reconciliation (+new qty) for ${purchaseNumber}`,
                createdBy: actor.id,
                username: actor.username,
            });
        });
        (0, helpers_1.recordSupplierLedgerEntry)(db, {
            businessId: input.businessId,
            supplierId: supplier.id,
            entryDate: input.purchaseDate || now,
            entryType: 'purchase',
            referenceType: 'purchase',
            referenceId: purchaseId,
            referenceNumber: purchaseNumber,
            debitPaise: 0,
            creditPaise: calc.grandTotalPaise,
            notes: `Edited purchase ${purchaseNumber}`,
            createdBy: actor.id,
        });
        if (calc.appliedPaidPaise > 0) {
            const accountId = (0, helpers_1.resolveAccountForPaymentMethod)(db, input.businessId, input.paymentMethod, input.accountId);
            const payRes = db.run(`INSERT INTO purchase_payments (
          business_id, purchase_id, supplier_id, account_id, payment_date, amount_paise, payment_method, notes, status, created_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?)`, input.businessId, purchaseId, supplier.id, accountId, now, calc.appliedPaidPaise, input.paymentMethod, `Updated payment for ${purchaseNumber}`, actor.id, now);
            if (accountId) {
                (0, helpers_1.recordAccountTransaction)(db, {
                    businessId: input.businessId,
                    accountId,
                    txDate: now,
                    txType: 'payment',
                    direction: 'out',
                    amountPaise: calc.appliedPaidPaise,
                    referenceType: 'purchase_payment',
                    referenceId: payRes.lastInsertRowid,
                    referenceNumber: purchaseNumber,
                    partyType: 'supplier',
                    partyId: supplier.id,
                    description: `Updated supplier payment for ${purchaseNumber}`,
                    createdBy: actor.id,
                });
            }
            (0, helpers_1.recordSupplierLedgerEntry)(db, {
                businessId: input.businessId,
                supplierId: supplier.id,
                entryDate: now,
                entryType: 'payment',
                referenceType: 'purchase_payment',
                referenceId: payRes.lastInsertRowid,
                referenceNumber: purchaseNumber,
                debitPaise: calc.appliedPaidPaise,
                creditPaise: 0,
                notes: `Updated payment for ${purchaseNumber}`,
                createdBy: actor.id,
            });
        }
        (0, helpers_1.writeAuditLog)(db, {
            businessId: input.businessId,
            userId: actor.id,
            username: actor.username,
            action: 'PURCHASE_EDITED',
            entityType: 'purchase',
            entityId: purchaseId,
            summary: `Edited purchase ${purchaseNumber} with stock reconciliation`,
        });
        return getPurchaseById(db, input.businessId, purchaseId);
    });
}
function reversePurchase(db, actor, params) {
    if (!params.reason.trim()) {
        throw new errors_1.AppError('VALIDATION_ERROR', 'A reason is required to reverse a purchase.');
    }
    return db.transaction(() => {
        const existing = db.get(`SELECT * FROM purchases WHERE id = ? AND business_id = ?`, params.purchaseId, params.businessId);
        if (!existing)
            throw new errors_1.AppError('NOT_FOUND', 'Purchase not found.');
        if (existing.status === 'reversed')
            throw new errors_1.AppError('VALIDATION_ERROR', 'Purchase is already reversed.');
        const returnsCnt = db.get(`SELECT COUNT(*) AS cnt FROM debit_notes WHERE purchase_id = ?`, params.purchaseId)?.cnt ?? 0;
        if (returnsCnt > 0) {
            throw new errors_1.AppError('VALIDATION_ERROR', 'Cannot reverse a purchase that has Debit Notes / Purchase Returns.');
        }
        const now = new Date().toISOString();
        const purchaseNumber = String(existing.purchase_number);
        if (existing.status === 'confirmed') {
            const items = db.all(`SELECT * FROM purchase_items WHERE purchase_id = ?`, params.purchaseId);
            for (const item of items) {
                (0, helpers_1.recordStockMovement)(db, {
                    businessId: params.businessId,
                    branchId: Number(existing.branch_id),
                    productId: Number(item.product_id),
                    movementType: 'purchase_reverse',
                    referenceType: 'purchase',
                    referenceId: params.purchaseId,
                    referenceNumber: purchaseNumber,
                    qtyDeltaMilli: -Number(item.quantity_milli),
                    unitCostPaise: Number(item.purchase_price_paise),
                    reason: `Reversed purchase ${purchaseNumber}: ${params.reason.trim()}`,
                    createdBy: actor.id,
                    username: actor.username,
                });
            }
            (0, helpers_1.recordSupplierLedgerEntry)(db, {
                businessId: params.businessId,
                supplierId: Number(existing.supplier_id),
                entryDate: now,
                entryType: 'reversal',
                referenceType: 'purchase_reverse',
                referenceId: params.purchaseId,
                referenceNumber: purchaseNumber,
                debitPaise: Number(existing.total_paise),
                creditPaise: 0,
                notes: `Reversed purchase ${purchaseNumber}`,
                createdBy: actor.id,
            });
            const payments = db.all(`SELECT * FROM purchase_payments WHERE purchase_id = ? AND status = 'completed'`, params.purchaseId);
            for (const p of payments) {
                const amt = Number(p.amount_paise);
                db.run(`UPDATE purchase_payments SET status = 'voided' WHERE id = ?`, Number(p.id));
                if (p.account_id) {
                    (0, helpers_1.recordAccountTransaction)(db, {
                        businessId: params.businessId,
                        accountId: Number(p.account_id),
                        txDate: now,
                        txType: 'reversal',
                        direction: 'in',
                        amountPaise: amt,
                        referenceType: 'purchase_reverse',
                        referenceId: params.purchaseId,
                        referenceNumber: purchaseNumber,
                        partyType: 'supplier',
                        partyId: Number(existing.supplier_id),
                        description: `Refund/reversal for reversed purchase ${purchaseNumber}`,
                        createdBy: actor.id,
                    });
                }
                (0, helpers_1.recordSupplierLedgerEntry)(db, {
                    businessId: params.businessId,
                    supplierId: Number(existing.supplier_id),
                    entryDate: now,
                    entryType: 'reversal',
                    referenceType: 'purchase_reverse',
                    referenceId: params.purchaseId,
                    referenceNumber: purchaseNumber,
                    debitPaise: 0,
                    creditPaise: amt,
                    notes: `Payment reversal for reversed purchase ${purchaseNumber}`,
                    createdBy: actor.id,
                });
            }
        }
        db.run(`UPDATE purchases SET status = 'reversed', payment_status = 'reversed', reversed_reason = ?, reversed_by = ?, reversed_at = ?, updated_at = ?
       WHERE id = ?`, params.reason.trim(), actor.id, now, now, params.purchaseId);
        (0, helpers_1.writeAuditLog)(db, {
            businessId: params.businessId,
            userId: actor.id,
            username: actor.username,
            action: 'PURCHASE_REVERSED',
            entityType: 'purchase',
            entityId: params.purchaseId,
            summary: `Reversed purchase ${purchaseNumber} (${params.reason.trim()})`,
        });
        return getPurchaseById(db, params.businessId, params.purchaseId);
    });
}
//# sourceMappingURL=purchasesRepo.js.map