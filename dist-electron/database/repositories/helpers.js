"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.allocateNextNumber = allocateNextNumber;
exports.writeAuditLog = writeAuditLog;
exports.resolveAccountForPaymentMethod = resolveAccountForPaymentMethod;
exports.recordAccountTransaction = recordAccountTransaction;
exports.recordCustomerLedgerEntry = recordCustomerLedgerEntry;
exports.recordSupplierLedgerEntry = recordSupplierLedgerEntry;
exports.recordStockMovement = recordStockMovement;
const errors_1 = require("../errors");
function allocateNextNumber(db, businessId, docType) {
    const row = db.get(`SELECT id, prefix, next_number, padding FROM invoice_sequences WHERE business_id = ? AND doc_type = ?`, businessId, docType);
    if (!row) {
        const defaultPrefix = docType.toUpperCase().slice(0, 3) + '-';
        db.run(`INSERT INTO invoice_sequences (business_id, doc_type, prefix, next_number, padding) VALUES (?, ?, ?, 2, 5)`, businessId, docType, defaultPrefix);
        return `${defaultPrefix}${String(1).padStart(5, '0')}`;
    }
    const formatted = `${row.prefix}${String(row.next_number).padStart(row.padding, '0')}`;
    db.run(`UPDATE invoice_sequences SET next_number = next_number + 1 WHERE id = ?`, row.id);
    return formatted;
}
function writeAuditLog(db, params) {
    db.run(`INSERT INTO audit_logs (business_id, user_id, username, action, entity_type, entity_id, summary, details_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`, params.businessId, params.userId, params.username || 'system', params.action, params.entityType, params.entityId ?? null, params.summary, JSON.stringify(params.details ?? {}), new Date().toISOString());
}
function resolveAccountForPaymentMethod(db, businessId, paymentMethod, explicitAccountId) {
    if (paymentMethod === 'credit')
        return null;
    if (explicitAccountId) {
        const acc = db.get(`SELECT id FROM accounts WHERE id = ? AND business_id = ? AND is_active = 1`, explicitAccountId, businessId);
        if (acc)
            return acc.id;
    }
    const targetType = paymentMethod === 'cash'
        ? 'cash'
        : paymentMethod === 'upi'
            ? 'upi'
            : 'bank';
    const typedAcc = db.get(`SELECT id FROM accounts WHERE business_id = ? AND account_type = ? AND is_active = 1 ORDER BY is_default DESC, id ASC LIMIT 1`, businessId, targetType);
    if (typedAcc)
        return typedAcc.id;
    const fallback = db.get(`SELECT id FROM accounts WHERE business_id = ? AND is_active = 1 ORDER BY is_default DESC, id ASC LIMIT 1`, businessId);
    return fallback?.id ?? null;
}
function recordAccountTransaction(db, params) {
    const amount = Math.max(0, Math.round(params.amountPaise));
    if (params.idempotencyKey) {
        const existing = db.get(`SELECT id FROM account_transactions WHERE business_id = ? AND idempotency_key = ?`, params.businessId, params.idempotencyKey);
        if (existing)
            return existing.id;
    }
    const acc = db.get(`SELECT id, current_balance_paise FROM accounts WHERE id = ? AND business_id = ?`, params.accountId, params.businessId);
    if (!acc) {
        throw new errors_1.AppError('NOT_FOUND', 'Selected cash or bank account was not found.');
    }
    const delta = params.direction === 'in' ? amount : -amount;
    const newBalance = acc.current_balance_paise + delta;
    const now = new Date().toISOString();
    db.run(`UPDATE accounts SET current_balance_paise = ?, updated_at = ? WHERE id = ?`, newBalance, now, acc.id);
    const res = db.run(`INSERT INTO account_transactions (
      business_id, account_id, tx_date, tx_type, direction, amount_paise, balance_after_paise,
      reference_type, reference_id, reference_number, party_type, party_id, description,
      idempotency_key, is_reversed, created_by, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`, params.businessId, acc.id, params.txDate, params.txType, params.direction, amount, newBalance, params.referenceType ?? '', params.referenceId ?? null, params.referenceNumber ?? '', params.partyType ?? '', params.partyId ?? null, params.description, params.idempotencyKey ?? null, params.createdBy, now);
    return res.lastInsertRowid;
}
function recordCustomerLedgerEntry(db, params) {
    const customer = db.get(`SELECT id, current_balance_paise FROM customers WHERE id = ? AND business_id = ?`, params.customerId, params.businessId);
    if (!customer) {
        throw new errors_1.AppError('NOT_FOUND', 'Customer record not found.');
    }
    const debit = Math.max(0, Math.round(params.debitPaise ?? 0));
    const credit = Math.max(0, Math.round(params.creditPaise ?? 0));
    const newBalance = customer.current_balance_paise + debit - credit;
    const now = new Date().toISOString();
    db.run(`UPDATE customers SET current_balance_paise = ?, updated_at = ? WHERE id = ?`, newBalance, now, customer.id);
    const res = db.run(`INSERT INTO customer_ledger (
      business_id, customer_id, entry_date, entry_type, reference_type, reference_id,
      reference_number, debit_paise, credit_paise, balance_after_paise, notes, created_by, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, params.businessId, customer.id, params.entryDate, params.entryType, params.referenceType ?? '', params.referenceId ?? null, params.referenceNumber ?? '', debit, credit, newBalance, params.notes ?? '', params.createdBy, now);
    return res.lastInsertRowid;
}
function recordSupplierLedgerEntry(db, params) {
    const supplier = db.get(`SELECT id, current_balance_paise FROM suppliers WHERE id = ? AND business_id = ?`, params.supplierId, params.businessId);
    if (!supplier) {
        throw new errors_1.AppError('NOT_FOUND', 'Supplier record not found.');
    }
    // For supplier payable: credit = purchase increases payable, debit = payment/return reduces payable
    const debit = Math.max(0, Math.round(params.debitPaise ?? 0));
    const credit = Math.max(0, Math.round(params.creditPaise ?? 0));
    const newBalance = supplier.current_balance_paise + credit - debit;
    const now = new Date().toISOString();
    db.run(`UPDATE suppliers SET current_balance_paise = ?, updated_at = ? WHERE id = ?`, newBalance, now, supplier.id);
    const res = db.run(`INSERT INTO supplier_ledger (
      business_id, supplier_id, entry_date, entry_type, reference_type, reference_id,
      reference_number, debit_paise, credit_paise, balance_after_paise, notes, created_by, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, params.businessId, supplier.id, params.entryDate, params.entryType, params.referenceType ?? '', params.referenceId ?? null, params.referenceNumber ?? '', debit, credit, newBalance, params.notes ?? '', params.createdBy, now);
    return res.lastInsertRowid;
}
function recordStockMovement(db, params) {
    const product = db.get(`SELECT id, name, current_stock_milli, avg_cost_paise, purchase_price_paise
     FROM products WHERE id = ? AND business_id = ?`, params.productId, params.businessId);
    if (!product) {
        throw new errors_1.AppError('NOT_FOUND', `Product #${params.productId} not found.`);
    }
    const delta = Math.round(params.qtyDeltaMilli);
    const newStock = product.current_stock_milli + delta;
    const settings = db.get(`SELECT allow_negative_stock FROM business_settings WHERE business_id = ?`, params.businessId);
    const allowNegative = Boolean(settings?.allow_negative_stock) || Boolean(params.bypassNegativeCheck);
    let negativeWarning = false;
    if (newStock < 0) {
        if (!allowNegative) {
            throw new errors_1.AppError('INSUFFICIENT_STOCK', `Insufficient stock for "${product.name}". Available: ${(product.current_stock_milli / 1000).toFixed(3).replace(/\.?0+$/, '')}, attempted change: ${(delta / 1000).toFixed(3).replace(/\.?0+$/, '')}.`);
        }
        negativeWarning = true;
        writeAuditLog(db, {
            businessId: params.businessId,
            userId: params.createdBy,
            username: params.username ?? 'system',
            action: 'NEGATIVE_STOCK_OVERRIDE',
            entityType: 'product',
            entityId: product.id,
            summary: `Negative stock allowed for ${product.name} (new balance: ${newStock / 1000})`,
            details: { previousStockMilli: product.current_stock_milli, deltaMilli: delta, newStockMilli: newStock, reason: params.reason },
        });
    }
    const now = new Date().toISOString();
    db.run(`UPDATE products SET current_stock_milli = ?, updated_at = ? WHERE id = ?`, newStock, now, product.id);
    db.run(`INSERT INTO stock_movements (
      business_id, branch_id, product_id, movement_type, reference_type, reference_id,
      reference_number, qty_delta_milli, balance_after_milli, unit_cost_paise, reason,
      created_by, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, params.businessId, params.branchId, product.id, params.movementType, params.referenceType, params.referenceId ?? null, params.referenceNumber ?? '', delta, newStock, params.unitCostPaise ?? (product.avg_cost_paise || product.purchase_price_paise), params.reason, params.createdBy, now);
    return { balanceAfterMilli: newStock, negativeWarning };
}
//# sourceMappingURL=helpers.js.map