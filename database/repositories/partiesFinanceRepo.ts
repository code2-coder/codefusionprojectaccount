import type { DbClient } from '../connection';
import { AppError } from '../errors';
import {
  allocateNextNumber,
  recordAccountTransaction,
  recordCustomerLedgerEntry,
  recordSupplierLedgerEntry,
  resolveAccountForPaymentMethod,
  writeAuditLog,
} from './helpers';
import type { CustomerRecord, PaymentMethod, SupplierRecord, UserSession } from '../../electron/shared/types';

function mapCustomer(r: Record<string, unknown>): CustomerRecord {
  const tags = JSON.parse(String(r.customer_tags_json ?? '[]')) as unknown;
  if (!Array.isArray(tags) || tags.some((tag) => typeof tag !== 'string')) {
    throw new AppError('DB_CORRUPT', 'Customer tags data is invalid.');
  }
  return {
    id: Number(r.id),
    businessId: Number(r.business_id),
    name: String(r.name),
    customerCode: String(r.customer_code ?? ''),
    customerType: String(r.customer_type ?? 'individual') as CustomerRecord['customerType'],
    contactPerson: String(r.contact_person ?? ''),
    gender: String(r.gender ?? ''),
    dateOfBirth: String(r.date_of_birth ?? ''),
    customerPhoto: String(r.customer_photo ?? ''),
    phone: String(r.phone ?? ''),
    alternatePhone: String(r.alternate_phone ?? ''),
    whatsappNumber: String(r.whatsapp_number ?? ''),
    email: String(r.email ?? ''),
    landline: String(r.landline ?? ''),
    website: String(r.website ?? ''),
    address: String(r.address ?? ''),
    billingAddress: {
      line1: String(r.billing_address_line1 || r.address || ''),
      line2: String(r.billing_address_line2 ?? ''),
      landmark: String(r.billing_landmark ?? ''),
      area: String(r.billing_area ?? ''),
      city: String(r.billing_city ?? ''),
      district: String(r.billing_district ?? ''),
      state: String(r.billing_state ?? ''),
      country: String(r.billing_country ?? 'India'),
      pincode: String(r.billing_pincode ?? ''),
    },
    shippingSameAsBilling: Number(r.shipping_same_as_billing ?? 1) === 1,
    shippingAddress: {
      line1: String(r.shipping_address_line1 ?? ''),
      line2: String(r.shipping_address_line2 ?? ''),
      landmark: String(r.shipping_landmark ?? ''),
      area: String(r.shipping_area ?? ''),
      city: String(r.shipping_city ?? ''),
      district: String(r.shipping_district ?? ''),
      state: String(r.shipping_state ?? ''),
      country: String(r.shipping_country ?? 'India'),
      pincode: String(r.shipping_pincode ?? ''),
    },
    businessName: String(r.business_name ?? ''),
    businessCategory: String(r.business_category ?? ''),
    businessContactPerson: String(r.business_contact_person ?? ''),
    businessPhone: String(r.business_phone ?? ''),
    businessEmail: String(r.business_email ?? ''),
    businessWebsite: String(r.business_website ?? ''),
    businessAddress: String(r.business_address ?? ''),
    gstin: String(r.gstin ?? ''),
    pan: String(r.pan ?? ''),
    openingBalancePaise: Number(r.opening_balance_paise ?? 0),
    openingBalanceType: String(r.opening_balance_type ?? 'receivable') as CustomerRecord['openingBalanceType'],
    currentBalancePaise: Number(r.current_balance_paise ?? 0),
    creditLimitPaise: Number(r.credit_limit_paise ?? 0),
    totalSalesPaise: Number(r.total_sales_paise ?? 0),
    totalPaidPaise: Number(r.total_paid_paise ?? 0),
    totalInvoices: Number(r.total_invoices ?? 0),
    lastTransactionDate: r.last_transaction_date == null ? null : String(r.last_transaction_date),
    paymentTerms: String(r.payment_terms ?? 'immediate'),
    preferredPaymentMethod: String(r.preferred_payment_method ?? 'cash') as PaymentMethod,
    notes: String(r.notes ?? ''),
    customerCategory: String(r.customer_category ?? ''),
    customerTags: tags as string[],
    customerSource: String(r.customer_source ?? ''),
    assignedStaffId: r.assigned_staff_id == null ? null : Number(r.assigned_staff_id),
    createdBy: r.created_by == null ? null : Number(r.created_by),
    isWalkIn: Number(r.is_walk_in) === 1,
    isActive: Number(r.is_active) === 1,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

function mapSupplier(r: Record<string, unknown>): SupplierRecord {
  return {
    id: Number(r.id),
    businessId: Number(r.business_id),
    supplierCode: String(r.supplier_code ?? ''),
    name: String(r.name),
    contactPerson: String(r.contact_person ?? ''),
    phone: String(r.phone ?? ''),
    email: String(r.email ?? ''),
    address: String(r.address ?? ''),
    openingBalancePaise: Number(r.opening_balance_paise ?? 0),
    currentBalancePaise: Number(r.current_balance_paise ?? 0),
    notes: String(r.notes ?? ''),
    isActive: Number(r.is_active) === 1,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

// Customers
export function listCustomers(
  db: DbClient,
  params: {
    businessId: number;
    search?: string;
    withOutstandingOnly?: boolean;
    includeInactive?: boolean;
    customerType?: string;
    createdFrom?: string;
    createdTo?: string;
    limit?: number;
    offset?: number;
  }
) {
  const where = ['business_id = ?'];
  const args: (string | number)[] = [params.businessId];
  if (!params.includeInactive) where.push('is_active = 1');
  if (params.customerType) {
    where.push('customer_type = ?');
    args.push(params.customerType);
  }
  if (params.createdFrom) {
    where.push('substr(created_at, 1, 10) >= ?');
    args.push(params.createdFrom);
  }
  if (params.createdTo) {
    where.push('substr(created_at, 1, 10) <= ?');
    args.push(params.createdTo);
  }
  if (params.withOutstandingOnly) {
    where.push('current_balance_paise > 0');
  }
  if (params.search && params.search.trim()) {
    const q = `%${params.search.trim()}%`;
    where.push('(name LIKE ? OR phone LIKE ? OR email LIKE ? OR customer_code LIKE ? OR alternate_phone LIKE ?)');
    args.push(q, q, q, q, q);
  }
  const limit = Math.min(500, Math.max(1, params.limit ?? 100));
  const offset = Math.max(0, params.offset ?? 0);

  const rows = db.all<Record<string, unknown>>(
    `SELECT customers.*,
       COALESCE((SELECT SUM(total_paise) FROM sales s WHERE s.customer_id = customers.id AND s.status = 'completed'), 0) AS total_sales_paise,
       COALESCE((SELECT SUM(paid_paise) FROM sales s WHERE s.customer_id = customers.id AND s.status = 'completed'), 0) AS total_paid_paise,
       (SELECT COUNT(*) FROM sales s WHERE s.customer_id = customers.id AND s.status = 'completed') AS total_invoices,
       (SELECT MAX(tx_date) FROM (
          SELECT sale_date AS tx_date FROM sales s WHERE s.customer_id = customers.id AND s.status = 'completed'
          UNION ALL
          SELECT payment_date AS tx_date FROM sale_payments p WHERE p.customer_id = customers.id AND p.status = 'completed'
        )) AS last_transaction_date
     FROM customers WHERE ${where.join(' AND ')}
     ORDER BY is_walk_in DESC, name COLLATE NOCASE ASC LIMIT ? OFFSET ?`,
    ...args,
    limit,
    offset
  );
  const total = db.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM customers WHERE ${where.join(' AND ')}`, ...args)?.cnt ?? 0;
  return { items: rows.map(mapCustomer), total };
}

export function getCustomerSummary(db: DbClient, businessId: number) {
  return db.get<{
    totalCustomers: number;
    activeCustomers: number;
    inactiveCustomers: number;
    newThisMonth: number;
    totalOutstandingPaise: number;
    customersWithOutstanding: number;
  }>(
    `SELECT
       COUNT(*) AS totalCustomers,
       COALESCE(SUM(CASE WHEN is_active = 1 THEN 1 ELSE 0 END), 0) AS activeCustomers,
       COALESCE(SUM(CASE WHEN is_active = 0 THEN 1 ELSE 0 END), 0) AS inactiveCustomers,
       COALESCE(SUM(CASE WHEN substr(created_at, 1, 7) = strftime('%Y-%m', 'now', 'localtime') THEN 1 ELSE 0 END), 0) AS newThisMonth,
       COALESCE(SUM(CASE WHEN current_balance_paise > 0 THEN current_balance_paise ELSE 0 END), 0) AS totalOutstandingPaise,
       COALESCE(SUM(CASE WHEN current_balance_paise > 0 THEN 1 ELSE 0 END), 0) AS customersWithOutstanding
     FROM customers WHERE business_id = ? AND is_walk_in = 0`,
    businessId
  ) ?? {
    totalCustomers: 0,
    activeCustomers: 0,
    inactiveCustomers: 0,
    newThisMonth: 0,
    totalOutstandingPaise: 0,
    customersWithOutstanding: 0,
  };
}

export function setCustomerActive(
  db: DbClient,
  actor: UserSession,
  customerId: number,
  businessId: number,
  isActive: boolean
): void {
  const customer = db.get<{ id: number; name: string; is_walk_in: number }>(
    `SELECT id, name, is_walk_in FROM customers WHERE id = ? AND business_id = ?`,
    customerId,
    businessId
  );
  if (!customer) throw new AppError('NOT_FOUND', 'Customer not found.');
  if (Number(customer.is_walk_in) === 1) {
    throw new AppError('VALIDATION_ERROR', 'The default Walk-in Customer cannot be deactivated.');
  }
  db.transaction(() => {
    db.run(`UPDATE customers SET is_active = ?, updated_at = ? WHERE id = ? AND business_id = ?`,
      isActive ? 1 : 0,
      new Date().toISOString(),
      customerId,
      businessId
    );
    writeAuditLog(db, {
      businessId,
      userId: actor.id,
      username: actor.username,
      action: isActive ? 'CUSTOMER_ACTIVATED' : 'CUSTOMER_DEACTIVATED',
      entityType: 'customer',
      entityId: customerId,
      summary: `${isActive ? 'Activated' : 'Deactivated'} customer "${customer.name}"`,
    });
  });
}

function allocateCustomerCode(db: DbClient, businessId: number): string {
  const rows = db.all<{ customer_code: string }>(
    `SELECT customer_code FROM customers WHERE business_id = ? AND customer_code LIKE 'CUS-%'`,
    businessId
  );
  let nextNumber = 1;
  for (const row of rows) {
    const match = /^CUS-(\d+)$/i.exec(row.customer_code);
    if (!match) continue;
    const number = Number(match[1]);
    if (Number.isSafeInteger(number)) nextNumber = Math.max(nextNumber, number + 1);
  }

  while (Number.isSafeInteger(nextNumber)) {
    const code = `CUS-${String(nextNumber).padStart(5, '0')}`;
    const existing = db.get<{ id: number }>(
      `SELECT id FROM customers WHERE business_id = ? AND lower(customer_code) = lower(?)`,
      businessId,
      code
    );
    if (!existing) return code;
    nextNumber += 1;
  }
  throw new AppError('VALIDATION_ERROR', 'Unable to generate a customer code. Contact support.');
}

export function saveCustomer(
  db: DbClient,
  actor: UserSession,
  input: {
    id?: number;
    businessId: number;
    name: string;
    phone?: string;
    email?: string;
    address?: string;
    openingBalancePaise?: number;
    openingBalanceType?: CustomerRecord['openingBalanceType'];
    creditLimitPaise?: number;
    notes?: string;
    customerCode?: string;
    customerType?: CustomerRecord['customerType'];
    contactPerson?: string;
    gender?: string;
    dateOfBirth?: string;
    customerPhoto?: string;
    alternatePhone?: string;
    whatsappNumber?: string;
    landline?: string;
    website?: string;
    billingAddress?: CustomerRecord['billingAddress'];
    shippingSameAsBilling?: boolean;
    shippingAddress?: CustomerRecord['shippingAddress'];
    businessName?: string;
    businessCategory?: string;
    businessContactPerson?: string;
    businessPhone?: string;
    businessEmail?: string;
    businessWebsite?: string;
    businessAddress?: string;
    gstin?: string;
    pan?: string;
    paymentTerms?: string;
    preferredPaymentMethod?: PaymentMethod;
    customerCategory?: string;
    customerTags?: string[];
    customerSource?: string;
    assignedStaffId?: number | null;
    allowDuplicate?: boolean;
  }
): CustomerRecord {
  const name = input.name.trim();
  if (!name) throw new AppError('VALIDATION_ERROR', 'Customer name is required.');
  const phone = (input.phone ?? '').trim();
  const phoneDigits = phone.replace(/\D/g, '');
  if (phoneDigits && !/^(?:91)?[6-9]\d{9}$/.test(phoneDigits)) {
    throw new AppError('VALIDATION_ERROR', 'Enter a valid Indian mobile number.');
  }
  const email = (input.email ?? '').trim();
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new AppError('VALIDATION_ERROR', 'Enter a valid email address.');
  }
  let customerCode = (input.customerCode ?? '').trim();
  const gstin = (input.gstin ?? '').trim().toUpperCase();
  const pan = (input.pan ?? '').trim().toUpperCase();
  if (gstin && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin)) {
    throw new AppError('VALIDATION_ERROR', 'Enter a valid customer GSTIN or leave the field blank.');
  }
  if (pan && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan)) {
    throw new AppError('VALIDATION_ERROR', 'Enter a valid customer PAN or leave the field blank.');
  }
  const customerType = input.customerType ?? 'individual';
  if (!['individual', 'business', 'retail', 'wholesale', 'distributor', 'other'].includes(customerType)) {
    throw new AppError('VALIDATION_ERROR', 'Select a valid customer type.');
  }
  const openingBalanceType = input.openingBalanceType ?? 'receivable';
  if (!['receivable', 'payable', 'zero'].includes(openingBalanceType)) {
    throw new AppError('VALIDATION_ERROR', 'Select a valid opening balance type.');
  }
  if (input.customerTags !== undefined && (!Array.isArray(input.customerTags) || input.customerTags.some((tag) => typeof tag !== 'string'))) {
    throw new AppError('VALIDATION_ERROR', 'Customer tags must be text values.');
  }
  const billing = input.billingAddress ?? {
    line1: (input.address ?? '').trim(),
    line2: '',
    landmark: '',
    area: '',
    city: '',
    district: '',
    state: '',
    country: 'India',
    pincode: '',
  };
  const shipping = input.shippingSameAsBilling ? billing : input.shippingAddress ?? billing;
  const profileColumns = [
    'customer_code', 'gstin', 'pan', 'customer_type', 'contact_person', 'gender', 'date_of_birth', 'customer_photo',
    'alternate_phone', 'whatsapp_number', 'landline', 'website', 'billing_address_line1',
    'billing_address_line2', 'billing_landmark', 'billing_area', 'billing_city', 'billing_district',
    'billing_state', 'billing_country', 'billing_pincode', 'shipping_same_as_billing',
    'shipping_address_line1', 'shipping_address_line2', 'shipping_landmark', 'shipping_area',
    'shipping_city', 'shipping_district', 'shipping_state', 'shipping_country', 'shipping_pincode',
    'business_name', 'business_category', 'business_contact_person', 'business_phone',
    'business_email', 'business_website', 'business_address', 'opening_balance_type', 'payment_terms',
    'preferred_payment_method', 'customer_category', 'customer_tags_json', 'customer_source',
    'assigned_staff_id',
  ];
  const profileValues: Array<string | number | null> = [
    customerCode, gstin, pan, customerType, (input.contactPerson ?? '').trim(), (input.gender ?? '').trim(),
    input.dateOfBirth ?? '', input.customerPhoto ?? '', (input.alternatePhone ?? '').trim(),
    (input.whatsappNumber ?? '').trim(), (input.landline ?? '').trim(), (input.website ?? '').trim(),
    billing.line1.trim(), billing.line2.trim(), billing.landmark.trim(), billing.area.trim(),
    billing.city.trim(), billing.district.trim(), billing.state.trim(), billing.country.trim() || 'India',
    billing.pincode.trim(), input.shippingSameAsBilling === false ? 0 : 1,
    shipping.line1.trim(), shipping.line2.trim(), shipping.landmark.trim(), shipping.area.trim(),
    shipping.city.trim(), shipping.district.trim(), shipping.state.trim(), shipping.country.trim() || 'India',
    shipping.pincode.trim(), (input.businessName ?? '').trim(), (input.businessCategory ?? '').trim(),
    (input.businessContactPerson ?? '').trim(), (input.businessPhone ?? '').trim(),
    (input.businessEmail ?? '').trim(), (input.businessWebsite ?? '').trim(),
    (input.businessAddress ?? '').trim(), openingBalanceType, input.paymentTerms ?? 'immediate',
    input.preferredPaymentMethod ?? 'cash', (input.customerCategory ?? '').trim(),
    JSON.stringify(input.customerTags ?? []), (input.customerSource ?? '').trim(),
    input.assignedStaffId ?? null,
  ];
  const profileAssignments = profileColumns.map((column) => `${column} = ?`).join(', ');
  const legacyAddress = [billing.line1, billing.line2, billing.landmark, billing.area, billing.city, billing.state, billing.pincode]
    .map((part) => part.trim())
    .filter(Boolean)
    .join(', ');
  const now = new Date().toISOString();

  return db.transaction(() => {
    const existingCustomer = input.id
      ? db.get<Record<string, unknown>>(
          `SELECT * FROM customers WHERE id = ? AND business_id = ?`,
          input.id,
          input.businessId
        )
      : undefined;
    if (input.id && !existingCustomer) throw new AppError('NOT_FOUND', 'Customer not found.');
    if (existingCustomer && Number(existingCustomer.is_walk_in) === 1) {
      throw new AppError('VALIDATION_ERROR', 'Default Walk-in Customer cannot be renamed or modified.');
    }
    if (!customerCode && existingCustomer) customerCode = String(existingCustomer.customer_code ?? '').trim();
    if (!customerCode) customerCode = allocateCustomerCode(db, input.businessId);
    profileValues[profileColumns.indexOf('customer_code')] = customerCode;

    const duplicateCriteria: string[] = ['lower(trim(name)) = lower(trim(?))'];
    const duplicateArgs: Array<string | number> = [input.businessId, name];
    if (phoneDigits.length >= 10) {
      duplicateCriteria.push(`replace(replace(replace(replace(replace(phone, '+', ''), ' ', ''), '-', ''), '(', ''), ')', '') LIKE ?`);
      duplicateArgs.push(`%${phoneDigits.slice(-10)}`);
    }
    if (email) {
      duplicateCriteria.push('lower(trim(email)) = lower(trim(?))');
      duplicateArgs.push(email);
    }
    const duplicates = db.all<{ id: number; name: string }>(
      `SELECT id, name FROM customers WHERE business_id = ? AND is_walk_in = 0 AND (${duplicateCriteria.join(' OR ')})`,
      ...duplicateArgs
    ).filter((row) => row.id !== input.id);
    if (duplicates.length > 0 && !input.allowDuplicate) {
      const names = duplicates.slice(0, 3).map((row) => row.name).join(', ');
      throw new AppError('DUPLICATE_SUBMISSION', `Possible duplicate customer found: ${names}. Confirm before saving.`);
    }
    if (duplicates.length > 0 && input.allowDuplicate && !actor.isOwner) {
      throw new AppError('FORBIDDEN', 'Only the business owner can approve saving a possible duplicate customer.', undefined, 403);
    }
    if (customerCode) {
      const codeOwner = db.get<{ id: number }>(
        `SELECT id FROM customers WHERE business_id = ? AND lower(customer_code) = lower(?) AND id != ?`,
        input.businessId,
        customerCode,
        input.id ?? 0
      );
      if (codeOwner) {
        throw new AppError('VALIDATION_ERROR', 'Customer code must be unique within this business.');
      }
    }
    if (input.id) {
      const existing = existingCustomer!;
      profileValues[profileColumns.indexOf('opening_balance_type')] = String(existing.opening_balance_type ?? 'receivable');

      db.run(
        `UPDATE customers SET name = ?, phone = ?, email = ?, address = ?, credit_limit_paise = ?, notes = ?,
         ${profileAssignments}, updated_at = ? WHERE id = ? AND business_id = ?`,
        name,
        phone,
        email,
        legacyAddress,
        Math.max(0, Math.round(input.creditLimitPaise ?? 0)),
        (input.notes ?? '').trim(),
        ...profileValues,
        now,
        input.id,
        input.businessId
      );
      writeAuditLog(db, {
        businessId: input.businessId,
        userId: actor.id,
        username: actor.username,
        action: 'CUSTOMER_UPDATED',
        entityType: 'customer',
        entityId: input.id,
        summary: `Updated customer "${name}"`,
      });
      const updated = db.get<Record<string, unknown>>(`SELECT * FROM customers WHERE id = ?`, input.id)!;
      return mapCustomer(updated);
    }

    const opening = openingBalanceType === 'zero' ? 0 : Math.max(0, Math.round(input.openingBalancePaise ?? 0));
    const res = db.run(
      `INSERT INTO customers (
        business_id, name, phone, email, address, opening_balance_paise, current_balance_paise,
        credit_limit_paise, notes, is_walk_in, is_active, created_at, updated_at,
        ${profileColumns.join(', ')}, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, 0, 1, ?, ?, ${profileColumns.map(() => '?').join(', ')}, ?)`,
      input.businessId,
      name,
      phone,
      email,
      legacyAddress,
      opening,
      Math.max(0, Math.round(input.creditLimitPaise ?? 0)),
      (input.notes ?? '').trim(),
      now,
      now,
      ...profileValues,
      actor.id
    );

    if (opening > 0) {
      recordCustomerLedgerEntry(db, {
        businessId: input.businessId,
        customerId: res.lastInsertRowid,
        entryDate: now,
        entryType: 'opening',
        referenceType: 'customer',
        referenceId: res.lastInsertRowid,
        referenceNumber: 'OPENING',
        debitPaise: openingBalanceType === 'receivable' ? opening : 0,
        creditPaise: openingBalanceType === 'payable' ? opening : 0,
        notes: `Opening ${openingBalanceType} balance`,
        createdBy: actor.id,
      });
    }

    writeAuditLog(db, {
      businessId: input.businessId,
      userId: actor.id,
      username: actor.username,
      action: 'CUSTOMER_CREATED',
      entityType: 'customer',
      entityId: res.lastInsertRowid,
      summary: `Added customer "${name}"`,
    });
    const created = db.get<Record<string, unknown>>(`SELECT * FROM customers WHERE id = ?`, res.lastInsertRowid)!;
    return mapCustomer(created);
  });
}

export function getCustomerDetails(db: DbClient, businessId: number, customerId: number) {
  const row = db.get<Record<string, unknown>>(
    `SELECT * FROM customers WHERE id = ? AND business_id = ?`,
    customerId,
    businessId
  );
  if (!row) throw new AppError('NOT_FOUND', 'Customer not found.');
  const ledger = db.all(
    `SELECT cl.*, u.full_name AS created_by_name FROM customer_ledger cl LEFT JOIN users u ON u.id = cl.created_by WHERE cl.customer_id = ? ORDER BY cl.entry_date DESC, cl.id DESC`,
    customerId
  );
  const sales = db.all(
    `SELECT * FROM sales WHERE customer_id = ? AND business_id = ? ORDER BY sale_date DESC, id DESC`,
    customerId,
    businessId
  );
  const returns = db.all(
    `SELECT cn.*, s.invoice_number AS linked_invoice_number FROM credit_notes cn
     LEFT JOIN sales s ON s.id = cn.sale_id
     WHERE cn.customer_id = ? AND cn.business_id = ? ORDER BY cn.credit_note_date DESC, cn.id DESC`,
    customerId,
    businessId
  );
  const payments = db.all(
    `SELECT p.*,
       COALESCE(s.invoice_number, (
         SELECT group_concat(CASE a.allocation_type
           WHEN 'invoice' THEN alloc_sale.invoice_number
           ELSE a.allocation_type
         END, ', ')
         FROM customer_payment_allocations a
         LEFT JOIN sales alloc_sale ON alloc_sale.id = a.sale_id
         WHERE a.payment_id = p.id AND a.allocation_type != 'advance'
       ), 'Advance') AS allocated_to
     FROM sale_payments p
     LEFT JOIN sales s ON s.id = p.sale_id
     WHERE p.customer_id = ? AND p.business_id = ? AND p.status = 'completed'
     ORDER BY p.payment_date DESC, p.id DESC`,
    customerId,
    businessId
  );
  const activity = db.all(
    `SELECT action, summary, created_at, username FROM audit_logs
     WHERE business_id = ? AND entity_type = 'customer' AND entity_id = ?
     ORDER BY created_at DESC, id DESC`,
    businessId,
    customerId
  );
  const summary = db.get(
    `SELECT
       COALESCE((SELECT SUM(total_paise) FROM sales WHERE business_id = ? AND customer_id = ? AND status = 'completed'), 0) AS total_sales_paise,
       COALESCE((SELECT SUM(amount_paise) FROM sale_payments WHERE business_id = ? AND customer_id = ? AND status = 'completed'), 0) AS total_payments_paise,
       COALESCE((SELECT SUM(total_paise) FROM credit_notes WHERE business_id = ? AND customer_id = ?), 0) AS total_returns_paise,
       (SELECT COUNT(*) FROM sales WHERE business_id = ? AND customer_id = ? AND status = 'completed') AS total_invoices,
       (SELECT MAX(tx_date) FROM (
          SELECT sale_date AS tx_date FROM sales WHERE business_id = ? AND customer_id = ? AND status = 'completed'
          UNION ALL
          SELECT payment_date AS tx_date FROM sale_payments WHERE business_id = ? AND customer_id = ? AND status = 'completed'
        )) AS last_transaction_date`,
    businessId, customerId, businessId, customerId, businessId, customerId, businessId, customerId, businessId, customerId
  );
  return { customer: mapCustomer(row), ledger, sales, returns, payments, activity, summary };
}

export function receiveCustomerPayment(
  db: DbClient,
  actor: UserSession,
  input: {
    businessId: number;
    customerId: number;
    saleId?: number | null;
    allocationMode?: 'automatic' | 'advance';
    paymentDate: string;
    amountPaise: number;
    paymentMethod: PaymentMethod;
    accountId?: number | null;
    referenceNo?: string;
    notes?: string;
    idempotencyKey: string;
  }
) {
  const amount = Math.round(input.amountPaise);
  if (amount <= 0) throw new AppError('VALIDATION_ERROR', 'Payment amount must be greater than zero.');
  if (!Number.isSafeInteger(amount)) throw new AppError('VALIDATION_ERROR', 'Payment amount is invalid.');
  if (input.paymentMethod === 'credit') {
    throw new AppError('VALIDATION_ERROR', 'Select a valid payment method (Cash, UPI, Card, or Bank Transfer).');
  }
  if (!input.idempotencyKey?.trim()) {
    throw new AppError('VALIDATION_ERROR', 'Payment request key is required.');
  }

  return db.transaction(() => {
    if (input.idempotencyKey) {
      const existing = db.get<{ id: number }>(
        `SELECT id FROM sale_payments WHERE business_id = ? AND idempotency_key = ?`,
        input.businessId,
        input.idempotencyKey
      );
      if (existing) return { paymentId: existing.id, duplicate: true };
    }

    const customer = db.get<{ id: number; name: string; current_balance_paise: number }>(
      `SELECT id, name, current_balance_paise FROM customers WHERE id = ? AND business_id = ?`,
      input.customerId,
      input.businessId
    );
    if (!customer) throw new AppError('NOT_FOUND', 'Customer not found.');

    const now = new Date().toISOString();
    const payDate = input.paymentDate || now;
    if (Number.isNaN(Date.parse(payDate))) throw new AppError('VALIDATION_ERROR', 'Payment date is invalid.');
    const accountId = resolveAccountForPaymentMethod(db, input.businessId, input.paymentMethod, input.accountId);

    let targetSale: { id: number; invoice_number: string; paid_paise: number; balance_paise: number } | null = null;
    if (input.allocationMode === 'advance' && input.saleId) {
      throw new AppError('VALIDATION_ERROR', 'Select either an invoice or customer advance, not both.');
    }
    if (input.saleId) {
      targetSale = db.get<{ id: number; invoice_number: string; paid_paise: number; balance_paise: number }>(
        `SELECT id, invoice_number, paid_paise, balance_paise FROM sales
         WHERE id = ? AND business_id = ? AND customer_id = ? AND status = 'completed'`,
        input.saleId,
        input.businessId,
        customer.id
      ) ?? null;
      if (!targetSale || targetSale.balance_paise <= 0) {
        throw new AppError('VALIDATION_ERROR', 'The selected invoice has no outstanding balance for this customer.');
      }
      if (amount > targetSale.balance_paise) {
        throw new AppError('VALIDATION_ERROR', 'Payment exceeds the selected invoice balance. Record the excess as a separate customer advance.');
      }
    }

    const openSales = input.allocationMode === 'advance'
      ? []
      : input.saleId
      ? [targetSale!]
      : db.all<{ id: number; paid_paise: number; balance_paise: number }>(
          `SELECT id, paid_paise, balance_paise FROM sales
           WHERE business_id = ? AND customer_id = ? AND status = 'completed' AND balance_paise > 0
           ORDER BY sale_date ASC, id ASC`,
          input.businessId,
          customer.id
        );
    const openInvoiceBalance = openSales.reduce((sum, sale) => sum + sale.balance_paise, 0);

    const payRes = db.run(
      `INSERT INTO sale_payments (
        business_id, sale_id, customer_id, account_id, payment_date, amount_paise, payment_method, reference_no, notes, idempotency_key, status, created_by, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?)`,
      input.businessId,
      input.saleId ?? null,
      customer.id,
      accountId,
      payDate,
      amount,
      input.paymentMethod,
      (input.referenceNo ?? '').trim(),
      (input.notes ?? '').trim(),
      input.idempotencyKey || null,
      actor.id,
      now
    );

    let remainingToAllocate = amount;
    for (const sale of openSales) {
      if (remainingToAllocate <= 0) break;
      const applied = Math.min(sale.balance_paise, remainingToAllocate);
      const nextPaid = sale.paid_paise + applied;
      const nextBal = sale.balance_paise - applied;
      db.run(
        `UPDATE sales SET paid_paise = ?, balance_paise = ?, payment_status = ?, updated_at = ? WHERE id = ?`,
        nextPaid,
        nextBal,
        nextBal === 0 ? 'paid' : 'partial',
        now,
        sale.id
      );
      db.run(
        `INSERT INTO customer_payment_allocations
         (business_id, payment_id, customer_id, sale_id, allocation_type, amount_paise, created_at)
         VALUES (?, ?, ?, ?, 'invoice', ?, ?)`,
        input.businessId,
        payRes.lastInsertRowid,
        customer.id,
        sale.id,
        applied,
        now
      );
      remainingToAllocate -= applied;
    }
    if (remainingToAllocate > 0 && input.allocationMode !== 'advance') {
      const openingBalanceDue = Math.max(0, customer.current_balance_paise - openInvoiceBalance);
      const appliedToOpening = Math.min(openingBalanceDue, remainingToAllocate);
      if (appliedToOpening > 0) {
        db.run(
          `INSERT INTO customer_payment_allocations
           (business_id, payment_id, customer_id, sale_id, allocation_type, amount_paise, created_at)
           VALUES (?, ?, ?, NULL, 'opening_balance', ?, ?)`,
          input.businessId,
          payRes.lastInsertRowid,
          customer.id,
          appliedToOpening,
          now
        );
        remainingToAllocate -= appliedToOpening;
      }
    }
    if (remainingToAllocate > 0) {
      db.run(
        `INSERT INTO customer_payment_allocations
         (business_id, payment_id, customer_id, sale_id, allocation_type, amount_paise, created_at)
         VALUES (?, ?, ?, NULL, 'advance', ?, ?)`,
        input.businessId,
        payRes.lastInsertRowid,
        customer.id,
        remainingToAllocate,
        now
      );
    }

    if (accountId) {
      recordAccountTransaction(db, {
        businessId: input.businessId,
        accountId,
        txDate: payDate,
        txType: 'receipt',
        direction: 'in',
        amountPaise: amount,
        referenceType: 'customer_payment',
        referenceId: payRes.lastInsertRowid,
        referenceNumber: input.referenceNo?.trim() || `RCPT-${payRes.lastInsertRowid}`,
        partyType: 'customer',
        partyId: customer.id,
        description: `Payment received from ${customer.name}`,
        idempotencyKey: input.idempotencyKey ? `${input.idempotencyKey}:acct` : null,
        createdBy: actor.id,
      });
    }

    recordCustomerLedgerEntry(db, {
      businessId: input.businessId,
      customerId: customer.id,
      entryDate: payDate,
      entryType: 'payment',
      referenceType: 'customer_payment',
      referenceId: payRes.lastInsertRowid,
      referenceNumber: input.referenceNo?.trim() || `RCPT-${payRes.lastInsertRowid}`,
      debitPaise: 0,
      creditPaise: amount,
      notes: input.notes?.trim() || `Payment received (${input.paymentMethod.toUpperCase()})`,
      createdBy: actor.id,
    });

    writeAuditLog(db, {
      businessId: input.businessId,
      userId: actor.id,
      username: actor.username,
      action: 'CUSTOMER_PAYMENT_RECEIVED',
      entityType: 'customer',
      entityId: customer.id,
      summary: `Received ₹${(amount / 100).toFixed(2)} from ${customer.name}`,
    });

    return { paymentId: payRes.lastInsertRowid };
  });
}

// Suppliers
export function listSuppliers(
  db: DbClient,
  params: { businessId: number; search?: string; withPayableOnly?: boolean; limit?: number; offset?: number }
) {
  const where = ['business_id = ?', 'is_active = 1'];
  const args: (string | number)[] = [params.businessId];
  if (params.withPayableOnly) {
    where.push('current_balance_paise > 0');
  }
  if (params.search && params.search.trim()) {
    const q = `%${params.search.trim()}%`;
    where.push('(name LIKE ? OR supplier_code LIKE ? OR contact_person LIKE ? OR phone LIKE ? OR email LIKE ?)');
    args.push(q, q, q, q, q);
  }
  const limit = Math.min(500, Math.max(1, params.limit ?? 100));
  const offset = Math.max(0, params.offset ?? 0);

  const rows = db.all<Record<string, unknown>>(
    `SELECT * FROM suppliers WHERE ${where.join(' AND ')} ORDER BY name ASC LIMIT ? OFFSET ?`,
    ...args,
    limit,
    offset
  );
  const total = db.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM suppliers WHERE ${where.join(' AND ')}`, ...args)?.cnt ?? 0;
  return { items: rows.map(mapSupplier), total };
}

export function saveSupplier(
  db: DbClient,
  actor: UserSession,
  input: {
    id?: number;
    businessId: number;
    name: string;
    contactPerson?: string;
    phone?: string;
    email?: string;
    address?: string;
    openingBalancePaise?: number;
    notes?: string;
  }
): SupplierRecord {
  const name = input.name.trim();
  if (!name) throw new AppError('VALIDATION_ERROR', 'Supplier name is required.');
  const contactPerson = (input.contactPerson ?? '').trim();
  const phone = (input.phone ?? '').trim();
  const email = (input.email ?? '').trim();
  const address = (input.address ?? '').trim();
  const notes = (input.notes ?? '').trim();
  if (phone && !/^\d{10}$/.test(phone)) {
    throw new AppError('VALIDATION_ERROR', 'Phone must be a 10-digit Indian mobile number.');
  }
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new AppError('VALIDATION_ERROR', 'Enter a valid email address.');
  }
  const opening = input.openingBalancePaise ?? 0;
  if (!Number.isSafeInteger(opening) || opening < 0) {
    throw new AppError('VALIDATION_ERROR', 'Opening balance must be a non-negative amount in paise.');
  }
  const now = new Date().toISOString();

  return db.transaction(() => {
    const duplicateName = db.get<{ id: number }>(
      `SELECT id FROM suppliers
       WHERE business_id = ? AND lower(trim(name)) = lower(?) AND (? IS NULL OR id != ?)
       LIMIT 1`,
      input.businessId,
      name,
      input.id ?? null,
      input.id ?? null
    );
    if (duplicateName) {
      throw new AppError('DUPLICATE_SUPPLIER_NAME', 'A supplier with this name already exists.');
    }
    if (phone) {
      const duplicatePhones = db.all<{ id: number; phone: string }>(
        `SELECT id, phone FROM suppliers
         WHERE business_id = ? AND phone != '' AND (? IS NULL OR id != ?)`,
        input.businessId,
        input.id ?? null,
        input.id ?? null
      );
      const phoneDigits = phone.replace(/\D/g, '');
      const duplicatePhone = duplicatePhones.find(({ phone: existingPhone }) => {
        const existingDigits = existingPhone.replace(/\D/g, '');
        return existingDigits === phoneDigits || (existingDigits.length > 10 && existingDigits.endsWith(phoneDigits));
      });
      if (duplicatePhone) {
        throw new AppError('DUPLICATE_SUPPLIER_PHONE', 'A supplier with this phone number already exists.');
      }
    }

    if (input.id) {
      const existing = db.get<Record<string, unknown>>(
        `SELECT * FROM suppliers WHERE id = ? AND business_id = ?`,
        input.id,
        input.businessId
      );
      if (!existing) throw new AppError('NOT_FOUND', 'Supplier not found.');

      db.run(
        `UPDATE suppliers SET name = ?, contact_person = ?, phone = ?, email = ?, address = ?, notes = ?, updated_at = ?
         WHERE id = ? AND business_id = ?`,
        name,
        contactPerson,
        phone,
        email,
        address,
        notes,
        now,
        input.id,
        input.businessId
      );
      writeAuditLog(db, {
        businessId: input.businessId,
        userId: actor.id,
        username: actor.username,
        action: 'SUPPLIER_UPDATED',
        entityType: 'supplier',
        entityId: input.id,
        summary: `Updated supplier "${name}"`,
      });
      return mapSupplier(db.get<Record<string, unknown>>(`SELECT * FROM suppliers WHERE id = ?`, input.id)!);
    }

    const codeRow = db.get<{ max_number: number | null }>(
      `SELECT MAX(CAST(substr(supplier_code, 5) AS INTEGER)) AS max_number
       FROM suppliers WHERE business_id = ? AND supplier_code GLOB 'SUP-[0-9]*'`,
      input.businessId
    );
    const supplierCode = `SUP-${String((codeRow?.max_number ?? 0) + 1).padStart(5, '0')}`;
    const res = db.run(
      `INSERT INTO suppliers (
        business_id, supplier_code, name, contact_person, phone, email, address,
        opening_balance_paise, current_balance_paise, notes, is_active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 1, ?, ?)`,
      input.businessId,
      supplierCode,
      name,
      contactPerson,
      phone,
      email,
      address,
      opening,
      notes,
      now,
      now
    );

    if (opening > 0) {
      recordSupplierLedgerEntry(db, {
        businessId: input.businessId,
        supplierId: res.lastInsertRowid,
        entryDate: now,
        entryType: 'opening',
        referenceType: 'supplier',
        referenceId: res.lastInsertRowid,
        referenceNumber: 'OPENING',
        debitPaise: 0,
        creditPaise: opening,
        notes: 'Opening payable balance',
        createdBy: actor.id,
      });
    }

    writeAuditLog(db, {
      businessId: input.businessId,
      userId: actor.id,
      username: actor.username,
      action: 'SUPPLIER_CREATED',
      entityType: 'supplier',
      entityId: res.lastInsertRowid,
      summary: `Added supplier "${name}"`,
    });
    return mapSupplier(db.get<Record<string, unknown>>(`SELECT * FROM suppliers WHERE id = ?`, res.lastInsertRowid)!);
  });
}

export function getSupplierDetails(db: DbClient, businessId: number, supplierId: number) {
  const row = db.get<Record<string, unknown>>(
    `SELECT * FROM suppliers WHERE id = ? AND business_id = ?`,
    supplierId,
    businessId
  );
  if (!row) throw new AppError('NOT_FOUND', 'Supplier not found.');
  const ledger = db.all(
    `SELECT sl.*, u.full_name AS created_by_name FROM supplier_ledger sl LEFT JOIN users u ON u.id = sl.created_by WHERE sl.supplier_id = ? ORDER BY sl.entry_date DESC, sl.id DESC LIMIT 200`,
    supplierId
  );
  const purchases = db.all(
    `SELECT * FROM purchases WHERE supplier_id = ? AND business_id = ? ORDER BY purchase_date DESC, id DESC LIMIT 100`,
    supplierId,
    businessId
  );
  const returns = db.all(
    `SELECT * FROM debit_notes WHERE supplier_id = ? AND business_id = ? ORDER BY debit_note_date DESC, id DESC LIMIT 100`,
    supplierId,
    businessId
  );
  return { supplier: mapSupplier(row), ledger, purchases, returns };
}

export function paySupplier(
  db: DbClient,
  actor: UserSession,
  input: {
    businessId: number;
    supplierId: number;
    purchaseId?: number | null;
    paymentDate: string;
    amountPaise: number;
    paymentMethod: PaymentMethod;
    accountId?: number | null;
    referenceNo?: string;
    notes?: string;
    idempotencyKey: string;
  }
) {
  const amount = Math.round(input.amountPaise);
  if (amount <= 0) throw new AppError('VALIDATION_ERROR', 'Payment amount must be greater than zero.');
  if (input.paymentMethod === 'credit') {
    throw new AppError('VALIDATION_ERROR', 'Select a valid payment method (Cash, UPI, Card, or Bank Transfer).');
  }

  return db.transaction(() => {
    if (input.idempotencyKey) {
      const existing = db.get<{ id: number }>(
        `SELECT id FROM purchase_payments WHERE business_id = ? AND idempotency_key = ?`,
        input.businessId,
        input.idempotencyKey
      );
      if (existing) return existing;
    }

    const supplier = db.get<{ id: number; name: string }>(
      `SELECT id, name FROM suppliers WHERE id = ? AND business_id = ?`,
      input.supplierId,
      input.businessId
    );
    if (!supplier) throw new AppError('NOT_FOUND', 'Supplier not found.');

    const now = new Date().toISOString();
    const payDate = input.paymentDate || now;
    const accountId = resolveAccountForPaymentMethod(db, input.businessId, input.paymentMethod, input.accountId);

    const payRes = db.run(
      `INSERT INTO purchase_payments (
        business_id, purchase_id, supplier_id, account_id, payment_date, amount_paise, payment_method, reference_no, notes, idempotency_key, status, created_by, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?)`,
      input.businessId,
      input.purchaseId ?? null,
      supplier.id,
      accountId,
      payDate,
      amount,
      input.paymentMethod,
      (input.referenceNo ?? '').trim(),
      (input.notes ?? '').trim(),
      input.idempotencyKey || null,
      actor.id,
      now
    );

    let remaining = amount;
    if (input.purchaseId) {
      const p = db.get<{ id: number; paid_paise: number; balance_paise: number }>(
        `SELECT id, paid_paise, balance_paise FROM purchases WHERE id = ? AND supplier_id = ? AND status = 'confirmed'`,
        input.purchaseId,
        supplier.id
      );
      if (p && p.balance_paise > 0) {
        const applied = Math.min(p.balance_paise, remaining);
        const nextPaid = p.paid_paise + applied;
        const nextBal = p.balance_paise - applied;
        db.run(
          `UPDATE purchases SET paid_paise = ?, balance_paise = ?, payment_status = ?, updated_at = ? WHERE id = ?`,
          nextPaid,
          nextBal,
          nextBal === 0 ? 'paid' : 'partial',
          now,
          p.id
        );
        remaining -= applied;
      }
    } else {
      const openPurchases = db.all<{ id: number; paid_paise: number; balance_paise: number }>(
        `SELECT id, paid_paise, balance_paise FROM purchases
         WHERE business_id = ? AND supplier_id = ? AND status = 'confirmed' AND balance_paise > 0
         ORDER BY purchase_date ASC, id ASC`,
        input.businessId,
        supplier.id
      );
      for (const p of openPurchases) {
        if (remaining <= 0) break;
        const applied = Math.min(p.balance_paise, remaining);
        const nextPaid = p.paid_paise + applied;
        const nextBal = p.balance_paise - applied;
        db.run(
          `UPDATE purchases SET paid_paise = ?, balance_paise = ?, payment_status = ?, updated_at = ? WHERE id = ?`,
          nextPaid,
          nextBal,
          nextBal === 0 ? 'paid' : 'partial',
          now,
          p.id
        );
        remaining -= applied;
      }
    }

    if (accountId) {
      recordAccountTransaction(db, {
        businessId: input.businessId,
        accountId,
        txDate: payDate,
        txType: 'payment',
        direction: 'out',
        amountPaise: amount,
        referenceType: 'supplier_payment',
        referenceId: payRes.lastInsertRowid,
        referenceNumber: input.referenceNo?.trim() || `PAY-${payRes.lastInsertRowid}`,
        partyType: 'supplier',
        partyId: supplier.id,
        description: `Payment made to ${supplier.name}`,
        idempotencyKey: input.idempotencyKey ? `${input.idempotencyKey}:acct` : null,
        createdBy: actor.id,
      });
    }

    recordSupplierLedgerEntry(db, {
      businessId: input.businessId,
      supplierId: supplier.id,
      entryDate: payDate,
      entryType: 'payment',
      referenceType: 'supplier_payment',
      referenceId: payRes.lastInsertRowid,
      referenceNumber: input.referenceNo?.trim() || `PAY-${payRes.lastInsertRowid}`,
      debitPaise: amount,
      creditPaise: 0,
      notes: input.notes?.trim() || `Payment made (${input.paymentMethod.toUpperCase()})`,
      createdBy: actor.id,
    });

    writeAuditLog(db, {
      businessId: input.businessId,
      userId: actor.id,
      username: actor.username,
      action: 'SUPPLIER_PAYMENT_MADE',
      entityType: 'supplier',
      entityId: supplier.id,
      summary: `Paid ₹${(amount / 100).toFixed(2)} to ${supplier.name}`,
    });

    return { paymentId: payRes.lastInsertRowid };
  });
}

// Cash & Bank Accounts
export function listAccounts(db: DbClient, businessId: number) {
  return db.all(
    `SELECT * FROM accounts WHERE business_id = ? AND is_active = 1 ORDER BY is_default DESC, account_type ASC, name ASC`,
    businessId
  );
}

export function createAccount(
  db: DbClient,
  actor: UserSession,
  input: {
    businessId: number;
    name: string;
    accountType: 'cash' | 'bank' | 'upi' | 'other';
    accountNumber?: string;
    bankName?: string;
    ifscCode?: string;
    openingBalancePaise?: number;
  }
) {
  if (!input.name.trim()) throw new AppError('VALIDATION_ERROR', 'Account name is required.');
  const now = new Date().toISOString();
  const opening = Math.max(0, Math.round(input.openingBalancePaise ?? 0));

  return db.transaction(() => {
    const res = db.run(
      `INSERT INTO accounts (
        business_id, name, account_type, account_number, bank_name, ifsc_code,
        opening_balance_paise, current_balance_paise, is_default, is_active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, 1, ?, ?)`,
      input.businessId,
      input.name.trim(),
      input.accountType,
      (input.accountNumber ?? '').trim(),
      (input.bankName ?? '').trim(),
      (input.ifscCode ?? '').trim(),
      opening,
      now,
      now
    );

    if (opening > 0) {
      recordAccountTransaction(db, {
        businessId: input.businessId,
        accountId: res.lastInsertRowid,
        txDate: now,
        txType: 'opening',
        direction: 'in',
        amountPaise: opening,
        referenceType: 'account',
        referenceId: res.lastInsertRowid,
        referenceNumber: 'OPENING',
        description: `Opening balance for ${input.name.trim()}`,
        createdBy: actor.id,
      });
    }

    writeAuditLog(db, {
      businessId: input.businessId,
      userId: actor.id,
      username: actor.username,
      action: 'ACCOUNT_CREATED',
      entityType: 'account',
      entityId: res.lastInsertRowid,
      summary: `Created ${input.accountType} account "${input.name.trim()}"`,
    });

    return db.get(`SELECT * FROM accounts WHERE id = ?`, res.lastInsertRowid);
  });
}

export function recordCashBankEntry(
  db: DbClient,
  actor: UserSession,
  input: {
    businessId: number;
    txType: 'deposit' | 'withdrawal' | 'transfer';
    accountId: number;
    toAccountId?: number | null;
    txDate: string;
    amountPaise: number;
    description: string;
    idempotencyKey: string;
  }
) {
  const amount = Math.round(input.amountPaise);
  if (amount <= 0) throw new AppError('VALIDATION_ERROR', 'Amount must be greater than zero.');
  const txDate = input.txDate || new Date().toISOString();

  return db.transaction(() => {
    if (input.txType === 'transfer') {
      if (!input.toAccountId || input.toAccountId === input.accountId) {
        throw new AppError('VALIDATION_ERROR', 'Select a different destination account for internal transfer.');
      }
      const fromAcc = db.get<{ name: string }>(`SELECT name FROM accounts WHERE id = ? AND business_id = ?`, input.accountId, input.businessId);
      const toAcc = db.get<{ name: string }>(`SELECT name FROM accounts WHERE id = ? AND business_id = ?`, input.toAccountId, input.businessId);
      if (!fromAcc || !toAcc) throw new AppError('NOT_FOUND', 'Source or destination account not found.');

      const outId = recordAccountTransaction(db, {
        businessId: input.businessId,
        accountId: input.accountId,
        txDate,
        txType: 'transfer_out',
        direction: 'out',
        amountPaise: amount,
        referenceType: 'account_transfer',
        referenceNumber: `XFER-${Date.now()}`,
        description: input.description.trim() || `Transfer to ${toAcc.name}`,
        idempotencyKey: input.idempotencyKey ? `${input.idempotencyKey}:out` : null,
        createdBy: actor.id,
      });

      recordAccountTransaction(db, {
        businessId: input.businessId,
        accountId: input.toAccountId,
        txDate,
        txType: 'transfer_in',
        direction: 'in',
        amountPaise: amount,
        referenceType: 'account_transfer',
        referenceId: outId,
        referenceNumber: `XFER-${outId}`,
        description: input.description.trim() || `Transfer from ${fromAcc.name}`,
        idempotencyKey: input.idempotencyKey ? `${input.idempotencyKey}:in` : null,
        createdBy: actor.id,
      });

      writeAuditLog(db, {
        businessId: input.businessId,
        userId: actor.id,
        username: actor.username,
        action: 'ACCOUNT_TRANSFER',
        entityType: 'account',
        entityId: input.accountId,
        summary: `Transferred ₹${(amount / 100).toFixed(2)} from ${fromAcc.name} to ${toAcc.name}`,
      });
      return { ok: true };
    }

    const direction = input.txType === 'deposit' ? 'in' : 'out';
    const txId = recordAccountTransaction(db, {
      businessId: input.businessId,
      accountId: input.accountId,
      txDate,
      txType: input.txType,
      direction,
      amountPaise: amount,
      referenceType: 'manual_cash_bank',
      description: input.description.trim() || (input.txType === 'deposit' ? 'Cash / Bank Deposit' : 'Cash / Bank Withdrawal'),
      idempotencyKey: input.idempotencyKey || null,
      createdBy: actor.id,
    });
    return { txId };
  });
}

export function listAccountTransactions(
  db: DbClient,
  params: { businessId: number; accountId?: number; dateFrom?: string; dateTo?: string; limit?: number; offset?: number }
) {
  const where = ['atx.business_id = ?'];
  const args: (string | number)[] = [params.businessId];
  if (params.accountId) {
    where.push('atx.account_id = ?');
    args.push(params.accountId);
  }
  if (params.dateFrom) {
    where.push('substr(atx.tx_date, 1, 10) >= ?');
    args.push(params.dateFrom);
  }
  if (params.dateTo) {
    where.push('substr(atx.tx_date, 1, 10) <= ?');
    args.push(params.dateTo);
  }
  const limit = Math.min(500, Math.max(1, params.limit ?? 100));
  const offset = Math.max(0, params.offset ?? 0);

  const items = db.all(
    `SELECT atx.*, a.name AS account_name, a.account_type, u.full_name AS created_by_name
     FROM account_transactions atx
     JOIN accounts a ON a.id = atx.account_id
     LEFT JOIN users u ON u.id = atx.created_by
     WHERE ${where.join(' AND ')}
     ORDER BY atx.tx_date DESC, atx.id DESC
     LIMIT ? OFFSET ?`,
    ...args,
    limit,
    offset
  );
  const total = db.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM account_transactions atx WHERE ${where.join(' AND ')}`, ...args)?.cnt ?? 0;
  return { items, total };
}

// Expenses
export function listExpenseCategories(db: DbClient, businessId: number) {
  return db.all(
    `SELECT * FROM expense_categories WHERE business_id = ? AND is_active = 1 ORDER BY is_system DESC, name ASC`,
    businessId
  );
}

export function createExpenseCategory(db: DbClient, businessId: number, name: string) {
  const clean = name.trim();
  if (!clean) throw new AppError('VALIDATION_ERROR', 'Expense category name is required.');
  const res = db.run(
    `INSERT INTO expense_categories (business_id, name, is_system, is_active) VALUES (?, ?, 0, 1)`,
    businessId,
    clean
  );
  return db.get(`SELECT * FROM expense_categories WHERE id = ?`, res.lastInsertRowid);
}

export function listExpenses(
  db: DbClient,
  params: { businessId: number; categoryId?: number; search?: string; dateFrom?: string; dateTo?: string; limit?: number; offset?: number }
) {
  const where = ['e.business_id = ?'];
  const args: (string | number)[] = [params.businessId];
  if (params.categoryId) {
    where.push('e.category_id = ?');
    args.push(params.categoryId);
  }
  if (params.dateFrom) {
    where.push('substr(e.expense_date, 1, 10) >= ?');
    args.push(params.dateFrom);
  }
  if (params.dateTo) {
    where.push('substr(e.expense_date, 1, 10) <= ?');
    args.push(params.dateTo);
  }
  if (params.search && params.search.trim()) {
    const q = `%${params.search.trim()}%`;
    where.push('(e.expense_number LIKE ? OR e.description LIKE ? OR ec.name LIKE ?)');
    args.push(q, q, q);
  }
  const limit = Math.min(500, Math.max(1, params.limit ?? 100));
  const offset = Math.max(0, params.offset ?? 0);

  const items = db.all(
    `SELECT e.*, ec.name AS category_name, a.name AS account_name, u.full_name AS created_by_name
     FROM expenses e
     JOIN expense_categories ec ON ec.id = e.category_id
     LEFT JOIN accounts a ON a.id = e.account_id
     LEFT JOIN users u ON u.id = e.created_by
     WHERE ${where.join(' AND ')}
     ORDER BY e.expense_date DESC, e.id DESC
     LIMIT ? OFFSET ?`,
    ...args,
    limit,
    offset
  );
  const summary = db.get<{ cnt: number; total_paise: number }>(
    `SELECT COUNT(*) AS cnt, COALESCE(SUM(CASE WHEN e.status = 'recorded' THEN e.amount_paise ELSE 0 END), 0) AS total_paise
     FROM expenses e JOIN expense_categories ec ON ec.id = e.category_id WHERE ${where.join(' AND ')}`,
    ...args
  );
  return { items, total: summary?.cnt ?? 0, totalPaise: summary?.total_paise ?? 0 };
}

export function createExpense(
  db: DbClient,
  actor: UserSession,
  input: {
    businessId: number;
    branchId: number;
    categoryId: number;
    expenseDate: string;
    amountPaise: number;
    paymentMethod: PaymentMethod;
    accountId?: number | null;
    description: string;
    attachmentPath?: string;
  }
) {
  const amount = Math.round(input.amountPaise);
  if (amount <= 0) throw new AppError('VALIDATION_ERROR', 'Expense amount must be greater than zero.');
  const now = new Date().toISOString();
  const expDate = input.expenseDate || now;

  return db.transaction(() => {
    const expenseNumber = allocateNextNumber(db, input.businessId, 'expense');
    const accountId = resolveAccountForPaymentMethod(db, input.businessId, input.paymentMethod, input.accountId);

    const res = db.run(
      `INSERT INTO expenses (
        business_id, branch_id, expense_number, category_id, expense_date, amount_paise,
        payment_method, account_id, description, attachment_path, status, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'recorded', ?, ?, ?)`,
      input.businessId,
      input.branchId,
      expenseNumber,
      input.categoryId,
      expDate,
      amount,
      input.paymentMethod,
      accountId,
      input.description.trim(),
      (input.attachmentPath ?? '').trim(),
      actor.id,
      now,
      now
    );

    if (accountId) {
      recordAccountTransaction(db, {
        businessId: input.businessId,
        accountId,
        txDate: expDate,
        txType: 'expense',
        direction: 'out',
        amountPaise: amount,
        referenceType: 'expense',
        referenceId: res.lastInsertRowid,
        referenceNumber: expenseNumber,
        description: `Expense ${expenseNumber}: ${input.description.trim() || 'Business expense'}`,
        createdBy: actor.id,
      });
    }

    writeAuditLog(db, {
      businessId: input.businessId,
      userId: actor.id,
      username: actor.username,
      action: 'EXPENSE_RECORDED',
      entityType: 'expense',
      entityId: res.lastInsertRowid,
      summary: `Recorded expense ${expenseNumber} (₹${(amount / 100).toFixed(2)})`,
    });

    return db.get(`SELECT * FROM expenses WHERE id = ?`, res.lastInsertRowid);
  });
}

export function reverseExpense(
  db: DbClient,
  actor: UserSession,
  params: { businessId: number; expenseId: number; reason: string }
) {
  if (!params.reason.trim()) throw new AppError('VALIDATION_ERROR', 'Reversal reason is required.');

  return db.transaction(() => {
    const exp = db.get<Record<string, unknown>>(
      `SELECT * FROM expenses WHERE id = ? AND business_id = ?`,
      params.expenseId,
      params.businessId
    );
    if (!exp) throw new AppError('NOT_FOUND', 'Expense not found.');
    if (exp.status === 'reversed') throw new AppError('VALIDATION_ERROR', 'Expense is already reversed.');

    const now = new Date().toISOString();
    if (exp.account_id) {
      recordAccountTransaction(db, {
        businessId: params.businessId,
        accountId: Number(exp.account_id),
        txDate: now,
        txType: 'reversal',
        direction: 'in',
        amountPaise: Number(exp.amount_paise),
        referenceType: 'expense_reversal',
        referenceId: params.expenseId,
        referenceNumber: String(exp.expense_number),
        description: `Reversed expense ${String(exp.expense_number)}: ${params.reason.trim()}`,
        createdBy: actor.id,
      });
    }

    db.run(
      `UPDATE expenses SET status = 'reversed', reversed_reason = ?, reversed_by = ?, reversed_at = ?, updated_at = ? WHERE id = ?`,
      params.reason.trim(),
      actor.id,
      now,
      now,
      params.expenseId
    );

    writeAuditLog(db, {
      businessId: params.businessId,
      userId: actor.id,
      username: actor.username,
      action: 'EXPENSE_REVERSED',
      entityType: 'expense',
      entityId: params.expenseId,
      summary: `Reversed expense ${String(exp.expense_number)}`,
    });

    return db.get(`SELECT * FROM expenses WHERE id = ?`, params.expenseId);
  });
}

// Day Book
export function getDayBook(
  db: DbClient,
  params: { businessId: number; dateFrom: string; dateTo: string }
) {
  // Opening cash/bank balance prior to dateFrom
  const prior = db.get<{ net_in_before: number; net_out_before: number }>(
    `SELECT
       COALESCE(SUM(CASE WHEN direction = 'in' THEN amount_paise ELSE 0 END), 0) AS net_in_before,
       COALESCE(SUM(CASE WHEN direction = 'out' THEN amount_paise ELSE 0 END), 0) AS net_out_before
     FROM account_transactions
     WHERE business_id = ? AND substr(tx_date, 1, 10) < ?`,
    params.businessId,
    params.dateFrom
  );
  const openingBalancePaise = (prior?.net_in_before ?? 0) - (prior?.net_out_before ?? 0);

  // Cash & bank movement lines during range
  const cashEntries = db.all<Record<string, unknown>>(
    `SELECT atx.*, a.name AS account_name, a.account_type
     FROM account_transactions atx
     JOIN accounts a ON a.id = atx.account_id
     WHERE atx.business_id = ?
       AND substr(atx.tx_date, 1, 10) >= ?
       AND substr(atx.tx_date, 1, 10) <= ?
     ORDER BY atx.tx_date ASC, atx.id ASC`,
    params.businessId,
    params.dateFrom,
    params.dateTo
  );

  // Unified register combining sales, purchases, receipts, payments, expenses, returns, stock adjustments
  const register = db.all<Record<string, unknown>>(
    `SELECT 'Sale' AS module, invoice_number AS ref_no, sale_date AS tx_date, customer_name AS party,
            total_paise AS amount_paise, paid_paise AS cash_in_paise, 0 AS cash_out_paise,
            payment_method, status
     FROM sales WHERE business_id = ? AND substr(sale_date, 1, 10) BETWEEN ? AND ?
     UNION ALL
     SELECT 'Purchase' AS module, purchase_number AS ref_no, purchase_date AS tx_date, supplier_name AS party,
            total_paise AS amount_paise, 0 AS cash_in_paise, paid_paise AS cash_out_paise,
            payment_method, status
     FROM purchases WHERE business_id = ? AND substr(purchase_date, 1, 10) BETWEEN ? AND ?
     UNION ALL
     SELECT 'Expense' AS module, expense_number AS ref_no, expense_date AS tx_date, description AS party,
            amount_paise AS amount_paise, 0 AS cash_in_paise, amount_paise AS cash_out_paise,
            payment_method, status
     FROM expenses WHERE business_id = ? AND substr(expense_date, 1, 10) BETWEEN ? AND ?
     UNION ALL
     SELECT 'Sales Return' AS module, credit_note_number AS ref_no, credit_note_date AS tx_date, customer_name AS party,
            total_paise AS amount_paise, 0 AS cash_in_paise,
            CASE WHEN refund_action = 'refund' THEN total_paise ELSE 0 END AS cash_out_paise,
            refund_method AS payment_method, refund_status AS status
     FROM credit_notes WHERE business_id = ? AND substr(credit_note_date, 1, 10) BETWEEN ? AND ?
     UNION ALL
     SELECT 'Purchase Return' AS module, debit_note_number AS ref_no, debit_note_date AS tx_date, supplier_name AS party,
            total_paise AS amount_paise,
            CASE WHEN settlement_action = 'refund_received' THEN total_paise ELSE 0 END AS cash_in_paise,
            0 AS cash_out_paise, refund_method AS payment_method, settlement_action AS status
     FROM debit_notes WHERE business_id = ? AND substr(debit_note_date, 1, 10) BETWEEN ? AND ?
     UNION ALL
     SELECT 'Stock Adjustment' AS module, adjustment_number AS ref_no, adjustment_date AS tx_date, reason_type AS party,
            0 AS amount_paise, 0 AS cash_in_paise, 0 AS cash_out_paise, 'stock' AS payment_method, 'recorded' AS status
     FROM stock_adjustments WHERE business_id = ? AND substr(adjustment_date, 1, 10) BETWEEN ? AND ?
     ORDER BY tx_date DESC`,
    params.businessId, params.dateFrom, params.dateTo,
    params.businessId, params.dateFrom, params.dateTo,
    params.businessId, params.dateFrom, params.dateTo,
    params.businessId, params.dateFrom, params.dateTo,
    params.businessId, params.dateFrom, params.dateTo,
    params.businessId, params.dateFrom, params.dateTo
  );

  let totalReceivedPaise = 0;
  let totalPaidPaise = 0;
  for (const row of cashEntries) {
    if (row.direction === 'in') totalReceivedPaise += Number(row.amount_paise);
    else totalPaidPaise += Number(row.amount_paise);
  }

  return {
    openingBalancePaise,
    totalReceivedPaise,
    totalPaidPaise,
    closingBalancePaise: openingBalancePaise + totalReceivedPaise - totalPaidPaise,
    cashEntries,
    register,
  };
}
