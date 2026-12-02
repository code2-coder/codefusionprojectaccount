import type { DbClient } from '../connection';
import { AppError } from '../errors';
import {
  allocateNextNumber,
  recordAccountTransaction,
  recordCustomerLedgerEntry,
  recordStockMovement,
  resolveAccountForPaymentMethod,
  writeAuditLog,
} from './helpers';
import { areSameIndianState, calculateInvoiceTotals, calculateLineItem, calculateTaxInvoiceTotals } from '../../electron/shared/calculations';
import { buildDefaultTemplateConfig } from '../seed';
import { getBusinessProfile } from './settingsBackupRepo';
import type { PaymentMethod, SaleCreateInput, UserSession } from '../../electron/shared/types';

export function getSaleById(db: DbClient, businessId: number, saleId: number) {
  const sale = db.get<Record<string, unknown>>(
    `SELECT s.*,
            u.full_name AS created_by_name,
            vu.full_name AS voided_by_name,
            c.email AS customer_email,
            c.customer_code AS customer_code,
            c.gstin AS customer_gstin,
            c.pan AS customer_pan,
            COALESCE(NULLIF(TRIM(c.billing_address_line1), ''), c.address) AS customer_billing_address_line1,
            c.billing_address_line2 AS customer_billing_address_line2,
            c.billing_landmark AS customer_billing_landmark,
            c.billing_area AS customer_billing_area,
            c.billing_city AS customer_billing_city,
            c.billing_district AS customer_billing_district,
            c.billing_state AS customer_billing_state,
            c.billing_pincode AS customer_billing_pincode,
            c.billing_country AS customer_billing_country
     FROM sales s
     LEFT JOIN users u ON u.id = s.created_by
     LEFT JOIN users vu ON vu.id = s.voided_by
     LEFT JOIN customers c ON c.id = s.customer_id AND c.business_id = s.business_id
     WHERE s.id = ? AND s.business_id = ?`,
    saleId,
    businessId
  );
  if (!sale) throw new AppError('NOT_FOUND', 'Invoice not found.');
  const customerAddressParts = [
    sale.customer_billing_address_line1,
    sale.customer_billing_address_line2,
    sale.customer_billing_landmark,
    sale.customer_billing_area,
    sale.customer_billing_city,
    sale.customer_billing_district,
    sale.customer_billing_state,
    sale.customer_billing_pincode,
  ]
    .map((part) => String(part ?? '').trim())
    .filter(Boolean)
  const customerCountry = String(sale.customer_billing_country ?? '').trim();
  const customerAddress = customerAddressParts.length
    ? [...customerAddressParts, customerCountry].filter(Boolean).join(', ')
    : '';

  const items = db.all<Record<string, unknown>>(
    `SELECT si.*, (si.quantity_milli - si.returned_qty_milli) AS returnable_qty_milli
     FROM sale_items si
     WHERE si.sale_id = ?
     ORDER BY si.sort_order ASC, si.id ASC`,
    saleId
  );
  const payments = db.all<Record<string, unknown>>(
    `SELECT sp.*, a.name AS account_name
     FROM sale_payments sp
     LEFT JOIN accounts a ON a.id = sp.account_id
     WHERE sp.sale_id = ?
     ORDER BY sp.id ASC`,
    saleId
  );

  let invoiceSnapshot: Record<string, unknown> | null = null;
  const snapshotJson = String(sale.invoice_snapshot_json ?? '{}');
  if (snapshotJson !== '{}') {
    try {
      const parsed: unknown = JSON.parse(snapshotJson);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Invoice snapshot must be an object.');
      }
      invoiceSnapshot = parsed as Record<string, unknown>;
    } catch (error) {
      throw new AppError('DB_CORRUPT', 'Saved invoice details are invalid.', error instanceof Error ? error.message : String(error));
    }
  }
  if (!invoiceSnapshot) {
    return {
      ...sale,
      customer_email: '',
      customer_code: '',
      customer_gstin: '',
      customer_pan: '',
      customer_address: '',
      invoice_snapshot: null,
      items,
      payments,
    };
  }

  return { ...sale, customer_address: customerAddress, invoice_snapshot: invoiceSnapshot, items, payments };
}

export function listSales(
  db: DbClient,
  params: {
    businessId: number;
    search?: string;
    status?: string;
    paymentStatus?: string;
    paymentMethod?: string;
    customerId?: number;
    dateFrom?: string;
    dateTo?: string;
    limit?: number;
    offset?: number;
  }
) {
  const where = ['s.business_id = ?'];
  const args: (string | number)[] = [params.businessId];

  if (params.status && params.status !== 'all') {
    where.push('s.status = ?');
    args.push(params.status);
  }
  if (params.paymentStatus && params.paymentStatus !== 'all') {
    where.push('s.payment_status = ?');
    args.push(params.paymentStatus);
  }
  if (params.paymentMethod && params.paymentMethod !== 'all') {
    where.push('s.payment_method = ?');
    args.push(params.paymentMethod);
  }
  if (params.customerId) {
    where.push('s.customer_id = ?');
    args.push(params.customerId);
  }
  if (params.dateFrom) {
    where.push('substr(s.sale_date, 1, 10) >= ?');
    args.push(params.dateFrom);
  }
  if (params.dateTo) {
    where.push('substr(s.sale_date, 1, 10) <= ?');
    args.push(params.dateTo);
  }
  if (params.search && params.search.trim()) {
    const q = `%${params.search.trim()}%`;
    where.push('(s.invoice_number LIKE ? OR s.customer_name LIKE ? OR s.customer_phone LIKE ?)');
    args.push(q, q, q);
  }

  const whereSql = where.join(' AND ');
  const limit = Math.min(500, Math.max(1, params.limit ?? 50));
  const offset = Math.max(0, params.offset ?? 0);

  const items = db.all<Record<string, unknown>>(
    `SELECT s.*, u.full_name AS created_by_name
     FROM sales s
     LEFT JOIN users u ON u.id = s.created_by
     WHERE ${whereSql}
     ORDER BY s.sale_date DESC, s.id DESC
     LIMIT ? OFFSET ?`,
    ...args,
    limit,
    offset
  );

  const summary = db.get<{
    cnt: number;
    total_amount_paise: number;
    total_paid_paise: number;
    total_balance_paise: number;
  }>(
    `SELECT COUNT(*) AS cnt,
            COALESCE(SUM(CASE WHEN s.status = 'completed' THEN s.total_paise ELSE 0 END), 0) AS total_amount_paise,
            COALESCE(SUM(CASE WHEN s.status = 'completed' THEN s.paid_paise ELSE 0 END), 0) AS total_paid_paise,
            COALESCE(SUM(CASE WHEN s.status = 'completed' THEN s.balance_paise ELSE 0 END), 0) AS total_balance_paise
     FROM sales s WHERE ${whereSql}`,
    ...args
  );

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

export function createSale(db: DbClient, actor: UserSession, input: SaleCreateInput) {
  return saveSale(db, actor, input);
}

export function updateDraftSale(
  db: DbClient,
  actor: UserSession,
  businessId: number,
  saleId: number,
  input: Omit<SaleCreateInput, 'businessId' | 'branchId' | 'status'>
) {
  return saveSale(db, actor, {
    ...input,
    businessId,
    branchId: actor.branchId,
    status: 'draft',
  }, saleId);
}

export function replaceCompletedSale(
  db: DbClient,
  actor: UserSession,
  businessId: number,
  saleId: number,
  input: Omit<SaleCreateInput, 'businessId' | 'branchId' | 'status'> & { correctionReason: string }
) {
  if (!input.correctionReason.trim()) {
    throw new AppError('VALIDATION_ERROR', 'Enter a correction reason before replacing this invoice.');
  }

  return db.transaction(() => {
    const original = db.get<{ status: string; branch_id: number }>(
      `SELECT status, branch_id FROM sales WHERE id = ? AND business_id = ?`,
      saleId,
      businessId
    );
    if (!original) throw new AppError('NOT_FOUND', 'Invoice not found.');
    if (input.idempotencyKey) {
      const existing = db.get<{ id: number }>(
        `SELECT id FROM sales WHERE business_id = ? AND idempotency_key = ?`,
        businessId,
        input.idempotencyKey
      );
      if (existing && original.status === 'voided') return getSaleById(db, businessId, existing.id);
      if (existing) throw new AppError('VALIDATION_ERROR', 'This request key has already been used for another invoice.');
    }
    if (original.status !== 'completed') {
      throw new AppError('VALIDATION_ERROR', 'Only completed invoices can be replaced.');
    }
    if (original.branch_id !== actor.branchId) {
      throw new AppError('FORBIDDEN', 'Invoices can only be replaced in their original branch.', undefined, 403);
    }
    const activePaymentCount = db.get<{ count: number }>(
      `SELECT COUNT(*) AS count FROM sale_payments WHERE sale_id = ? AND status = 'completed'`,
      saleId
    )?.count ?? 0;
    if (activePaymentCount > 1) {
      throw new AppError('VALIDATION_ERROR', 'This invoice has multiple payment entries and cannot be corrected here. Use the sales return workflow and create a separate invoice.');
    }

    const { correctionReason, ...saleInput } = input;
    voidSale(db, actor, { businessId, saleId, reason: correctionReason.trim() });
    const replacement = createSale(db, actor, {
      ...saleInput,
      businessId,
      branchId: original.branch_id,
      status: 'completed',
    });

    return replacement;
  });
}

function saveSale(db: DbClient, actor: UserSession, input: SaleCreateInput, draftSaleId?: number) {
  if (!input.items || input.items.length === 0) {
    throw new AppError('VALIDATION_ERROR', 'Add at least one product to the bill.');
  }
  for (const item of input.items) {
    if (item.quantityMilli <= 0) {
      throw new AppError('VALIDATION_ERROR', `Quantity must be greater than zero for "${item.productName}".`);
    }
    if (item.ratePaise < 0) {
      throw new AppError('VALIDATION_ERROR', `Selling price cannot be negative for "${item.productName}".`);
    }
  }

  return db.transaction(() => {
    const existingDraft = draftSaleId === undefined
      ? undefined
      : db.get<{ id: number; invoice_number: string; branch_id: number; status: string }>(
          `SELECT id, invoice_number, branch_id, status FROM sales WHERE id = ? AND business_id = ?`,
          draftSaleId,
          input.businessId
        );
    if (draftSaleId !== undefined && !existingDraft) {
      throw new AppError('NOT_FOUND', 'Draft invoice not found.');
    }
    if (existingDraft && existingDraft.status !== 'draft') {
      throw new AppError('VALIDATION_ERROR', 'Only draft invoices can be edited.');
    }
    if (existingDraft && existingDraft.branch_id !== input.branchId) {
      throw new AppError('FORBIDDEN', 'Draft invoices can only be edited in their original branch.', undefined, 403);
    }
    const existingDraftItems = existingDraft
      ? db.all<{ product_id: number; rate_paise: number }>(
          `SELECT product_id, rate_paise FROM sale_items WHERE sale_id = ? ORDER BY sort_order ASC, id ASC`,
          existingDraft.id
        )
      : [];

    // Idempotency guard against double submissions / retries
    if (input.idempotencyKey) {
      const existing = db.get<{ id: number }>(
        `SELECT id FROM sales WHERE business_id = ? AND idempotency_key = ?`,
        input.businessId,
        input.idempotencyKey
      );
      if (existing) {
        if (draftSaleId !== undefined && existing.id !== draftSaleId) {
          throw new AppError('VALIDATION_ERROR', 'This request key has already been used for another invoice.');
        }
        return getSaleById(db, input.businessId, existing.id);
      }
    }

    const branchId = existingDraft?.branch_id ?? input.branchId;

    const customer = db.get<{
      id: number;
      name: string;
      phone: string;
      email: string;
      customer_code: string;
      address: string;
      gstin: string;
      pan: string;
      billing_address_line1: string;
      billing_address_line2: string;
      billing_landmark: string;
      billing_area: string;
      billing_city: string;
      billing_district: string;
      billing_state: string;
      billing_pincode: string;
      billing_country: string;
      is_walk_in: number;
      current_balance_paise: number;
      credit_limit_paise: number;
    }>(
      `SELECT id, name, phone, email, customer_code, address, gstin, pan, billing_address_line1, billing_address_line2,
              billing_landmark, billing_area, billing_city, billing_district, billing_state,
              billing_pincode, billing_country, is_walk_in, current_balance_paise, credit_limit_paise
       FROM customers WHERE id = ? AND business_id = ?`,
      input.customerId,
      input.businessId
    );
    if (!customer) {
      throw new AppError('NOT_FOUND', 'Selected customer does not exist.');
    }

    const business = getBusinessProfile(db, input.businessId);
    if (business.gstEnabled && (
      !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(business.gstin) ||
      !business.state.trim()
    )) {
      throw new AppError('VALIDATION_ERROR', 'Complete the business GSTIN and state in Business Settings before issuing a GST invoice.');
    }
    if (customer.gstin && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(customer.gstin)) {
      throw new AppError('VALIDATION_ERROR', 'The selected customer has an invalid GSTIN. Update the customer record before billing.');
    }
    for (const [label, amount] of [
      ['Shipping', input.shippingChargesPaise],
      ['Packaging', input.packagingChargesPaise],
      ['Other', input.otherChargesPaise],
    ] as const) {
      if (amount !== undefined && (!Number.isFinite(amount) || amount < 0)) {
        throw new AppError('VALIDATION_ERROR', `${label} charge must be zero or a positive amount.`);
      }
    }
    if (input.dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(input.dueDate)) {
      throw new AppError('VALIDATION_ERROR', 'Enter the due date in YYYY-MM-DD format.');
    }
    const trustedProducts = input.items.map((item) => {
      const product = db.get<{
        id: number;
        name: string;
        description: string;
        sku: string;
        barcode: string;
        hsn_sac: string;
        gst_rate_basis_points: number;
        avg_cost_paise: number;
        purchase_price_paise: number;
        selling_price_paise: number;
      }>(
        `SELECT id, name, description, sku, barcode, hsn_sac, gst_rate_basis_points,
                avg_cost_paise, purchase_price_paise, selling_price_paise
         FROM products WHERE id = ? AND business_id = ?`,
        item.productId,
        input.businessId
      );
      if (!product) throw new AppError('NOT_FOUND', `Product "${item.productName}" not found.`);
      const retainedDraftRate = existingDraftItems.some(
        (line) => line.product_id === item.productId && line.rate_paise === item.ratePaise
      );
      if (
        item.ratePaise !== product.selling_price_paise &&
        !retainedDraftRate &&
        !actor.permissions.includes('change_price') &&
        !actor.isOwner
      ) {
        throw new AppError('FORBIDDEN', 'You do not have permission to override product selling prices.', undefined, 403);
      }
      return product;
    });
    const customerState = customer.billing_state.trim();
    const businessState = business.state.trim();
    const sameState = areSameIndianState(
      business.gstin || businessState,
      customerState || customer.gstin || businessState
    );
    const calc = calculateTaxInvoiceTotals({
      items: input.items.map((item, index) => ({
        ...item,
        gstRateBasisPoints: trustedProducts[index].gst_rate_basis_points,
      })),
      overallDiscountType: input.overallDiscountType,
      overallDiscountValue: input.overallDiscountValue,
      autoRoundOff: input.autoRoundOff,
      manualRoundOffPaise: input.manualRoundOffPaise,
      paidPaise: input.paymentMethod === 'credit' ? 0 : input.paidPaise,
      gstEnabled: business.gstEnabled,
      gstPriceMode: business.gstPriceMode,
      sameState,
      shippingChargesPaise: input.shippingChargesPaise,
      packagingChargesPaise: input.packagingChargesPaise,
      otherChargesPaise: input.otherChargesPaise,
      additionalChargesGstRateBasisPoints: input.additionalChargesGstRateBasisPoints,
    });

    if (input.status === 'completed' && calc.balancePaise > 0 && customer.is_walk_in === 1) {
      throw new AppError(
        'VALIDATION_ERROR',
        'Credit / partial payment sales require selecting a registered customer instead of Walk-in Customer.'
      );
    }

    if (
      input.status === 'completed' &&
      calc.balancePaise > 0 &&
      customer.credit_limit_paise > 0 &&
      customer.current_balance_paise + calc.balancePaise > customer.credit_limit_paise
    ) {
      throw new AppError(
        'VALIDATION_ERROR',
        `Customer credit limit exceeded. Limit: ₹${(customer.credit_limit_paise / 100).toFixed(2)}, Projected balance: ₹${((customer.current_balance_paise + calc.balancePaise) / 100).toFixed(2)}.`
      );
    }

    const invoiceNumber =
      existingDraft?.invoice_number ??
      (input.status === 'draft'
        ? `DRAFT-${allocateNextNumber(db, input.businessId, 'sale')}`
        : allocateNextNumber(db, input.businessId, 'sale'));

    const now = new Date().toISOString();
    const saleDate = input.saleDate || now;

    // Fetch cost snapshots and validate products before inserting
    let totalCostPaise = 0;
    const preparedLines = input.items.map((item, idx) => {
      const prod = trustedProducts[idx];
      const lineCalc = calc.lineResults[idx];
      const costSnapshot = prod.avg_cost_paise || prod.purchase_price_paise;
      const lineCostPaise = Math.round((item.quantityMilli * costSnapshot) / 1000);
      totalCostPaise += lineCostPaise;

      return {
        ...item,
        productName: prod.name,
        description: item.description === undefined ? prod.description : item.description.trim(),
        sku: prod.sku,
        barcode: prod.barcode,
        hsnSac: prod.hsn_sac,
        costSnapshot,
        lineCostPaise,
        discountPaise: lineCalc.discountPaise,
        overallDiscountPaise: lineCalc.overallDiscountPaise,
        taxablePaise: lineCalc.taxablePaise,
        gstRateBasisPoints: lineCalc.gstRateBasisPoints,
        cgstPaise: lineCalc.cgstPaise,
        sgstPaise: lineCalc.sgstPaise,
        igstPaise: lineCalc.igstPaise,
        lineTotalPaise: lineCalc.lineTotalPaise,
        sortOrder: idx,
      };
    });

    const paymentStatus: 'paid' | 'partial' | 'unpaid' =
      calc.balancePaise === 0
        ? 'paid'
        : calc.appliedPaidPaise > 0
          ? 'partial'
          : 'unpaid';

    const selectedTemplate = input.templateId
      ? db.get<Record<string, unknown>>(
          `SELECT * FROM document_templates WHERE id = ? AND business_id = ? AND doc_type = 'cash_bill'`,
          input.templateId,
          input.businessId
        )
      : db.get<Record<string, unknown>>(
          `SELECT * FROM document_templates WHERE business_id = ? AND doc_type = 'cash_bill' AND is_default = 1`,
          input.businessId
        );
    if (input.templateId && !selectedTemplate) {
      throw new AppError('NOT_FOUND', 'Selected invoice template does not exist.');
    }
    let templateConfig = buildDefaultTemplateConfig();
    if (selectedTemplate) {
      try {
        const savedConfig: unknown = JSON.parse(String(selectedTemplate.config_json ?? '{}'));
        if (!savedConfig || typeof savedConfig !== 'object' || Array.isArray(savedConfig)) {
          throw new Error('Template configuration must be an object.');
        }
        templateConfig = { ...templateConfig, ...savedConfig };
      } catch (error) {
        throw new AppError('DB_CORRUPT', 'Saved invoice template configuration is invalid.', error instanceof Error ? error.message : String(error));
      }
    }
    const branch = db.get<{ name: string; address: string; phone: string }>(
      `SELECT name, address, phone FROM branches WHERE id = ? AND business_id = ?`,
      branchId,
      input.businessId
    );
    const buyerAddress = [
      customer.billing_address_line1 || customer.address,
      customer.billing_address_line2,
      customer.billing_landmark,
      customer.billing_area,
      customer.billing_city,
      customer.billing_district,
      customerState,
      customer.billing_pincode,
      customer.billing_country,
    ].map((part) => String(part ?? '').trim()).filter(Boolean).join(', ');
    const invoiceSnapshot = {
      version: 1,
      seller: {
        name: business.name,
        ownerName: business.ownerName,
        phone: business.phone,
        alternatePhone: business.alternatePhone,
        email: business.email,
        website: business.website,
        address: business.address,
        city: business.city,
        state: business.state,
        country: business.country,
        pincode: business.pincode,
        gstin: business.gstin,
        pan: business.pan,
        registrationDetails: business.registrationDetails,
        bankName: business.bankName,
        bankAccountName: business.bankAccountName,
        bankAccountNumber: business.bankAccountNumber,
        bankIfscCode: business.bankIfscCode,
        bankBranch: business.bankBranch,
        bankAccountType: business.bankAccountType,
        bankUpiId: business.bankUpiId,
        bankQrCodeDataUri: business.bankQrCodeDataUri,
        logoPath: business.logoPath,
        currency: business.currency,
        timeFormat: business.timeFormat,
        termsAndConditions: business.termsAndConditions,
        thankYouMessage: business.thankYouMessage,
      },
      branch: branch ?? null,
      buyer: {
        name: (input.customerName || customer.name).trim(),
        phone: (input.customerPhone || customer.phone || '').trim(),
        email: customer.email,
        customerCode: customer.customer_code,
        gstin: customer.gstin,
        pan: customer.pan,
        address: buyerAddress,
        state: customerState || business.state,
        country: customer.billing_country,
      },
      placeOfSupply: customerState || business.state,
      supplyType: sameState ? 'intrastate' : 'interstate',
      gstEnabled: business.gstEnabled,
      gstPriceMode: business.gstPriceMode,
      invoiceTitle: input.invoiceTitle || 'CASH BILL',
      invoiceNumber,
      saleDate,
      paymentMethod: input.paymentMethod,
      paymentReference: (input.paymentReference ?? '').trim(),
      dueDate: input.dueDate || null,
      template: {
        id: selectedTemplate ? Number(selectedTemplate.id) : null,
        name: selectedTemplate ? String(selectedTemplate.name) : 'Default Invoice',
        paperSize: selectedTemplate ? String(selectedTemplate.paper_size) : business.defaultInvoiceFormat,
        customWidthMm: selectedTemplate ? Number(selectedTemplate.custom_width_mm) : 80,
        customHeightMm: selectedTemplate ? Number(selectedTemplate.custom_height_mm) : 297,
        config: templateConfig,
      },
      createdBy: actor.fullName,
    };

    const saleValues = [
      input.invoiceTitle || 'CASH BILL',
      saleDate,
      customer.id,
      (input.customerName || customer.name).trim(),
      (input.customerPhone || customer.phone || '').trim(),
      calc.subtotalPaise,
      calc.itemDiscountTotalPaise,
      input.overallDiscountType,
      Math.round(input.overallDiscountValue || 0),
      calc.overallDiscountPaise,
      calc.roundOffPaise,
      calc.shippingChargesPaise,
      calc.packagingChargesPaise,
      calc.otherChargesPaise,
      Math.round(input.additionalChargesGstRateBasisPoints ?? 0),
      calc.taxablePaise,
      calc.cgstPaise,
      calc.sgstPaise,
      calc.igstPaise,
      calc.totalGstPaise,
      calc.grandTotalPaise,
      input.status === 'completed' ? calc.appliedPaidPaise : 0,
      input.status === 'completed' ? calc.balancePaise : calc.grandTotalPaise,
      totalCostPaise,
      input.paymentMethod,
      (input.paymentReference ?? '').trim(),
      input.dueDate || null,
      input.status === 'draft' ? 'unpaid' : paymentStatus,
      input.status,
      input.idempotencyKey || null,
      input.quotationId ?? null,
      (input.notes ?? '').trim(),
      JSON.stringify(invoiceSnapshot),
    ];

    let saleId: number;
    if (existingDraft) {
      db.run(
        `UPDATE sales SET
          invoice_title = ?, sale_date = ?, customer_id = ?, customer_name = ?, customer_phone = ?,
          subtotal_paise = ?, item_discount_paise = ?, overall_discount_type = ?, overall_discount_value = ?,
          overall_discount_paise = ?, round_off_paise = ?, shipping_charges_paise = ?, packaging_charges_paise = ?,
          other_charges_paise = ?, additional_charges_gst_rate_basis_points = ?, taxable_paise = ?,
          cgst_paise = ?, sgst_paise = ?, igst_paise = ?, total_gst_paise = ?, total_paise = ?,
          paid_paise = ?, balance_paise = ?, total_cost_paise = ?, payment_method = ?, payment_reference = ?,
          due_date = ?, payment_status = ?, status = ?, idempotency_key = ?, quotation_id = ?,
          notes = ?, invoice_snapshot_json = ?, updated_at = ?
         WHERE id = ? AND business_id = ? AND status = 'draft'`,
        ...saleValues,
        now,
        existingDraft.id,
        input.businessId
      );
      db.run('DELETE FROM sale_items WHERE sale_id = ?', existingDraft.id);
      saleId = existingDraft.id;
    } else {
      const saleRes = db.run(
      `INSERT INTO sales (
        business_id, branch_id, invoice_number, invoice_title, sale_date,
        customer_id, customer_name, customer_phone,
        subtotal_paise, item_discount_paise, overall_discount_type, overall_discount_value, overall_discount_paise,
        round_off_paise, shipping_charges_paise, packaging_charges_paise, other_charges_paise,
        additional_charges_gst_rate_basis_points, taxable_paise, cgst_paise, sgst_paise, igst_paise, total_gst_paise,
        total_paise, paid_paise, balance_paise, total_cost_paise,
        payment_method, payment_reference, due_date, payment_status, status, idempotency_key, quotation_id, notes,
        invoice_snapshot_json,
        created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        input.businessId,
        branchId,
        invoiceNumber,
        ...saleValues,
        actor.id,
        now,
        now
      );
      saleId = saleRes.lastInsertRowid;
    }

    for (const line of preparedLines) {
      db.run(
        `INSERT INTO sale_items (
          sale_id, product_id, product_name, description, sku, barcode, unit_name,
          quantity_milli, returned_qty_milli, rate_paise, cost_price_snapshot_paise,
          discount_type, discount_value, discount_paise, overall_discount_paise, taxable_paise,
          gst_rate_basis_points, cgst_paise, sgst_paise, igst_paise, hsn_sac,
          line_total_paise, line_cost_paise, sort_order
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        saleId,
        line.productId,
        line.productName,
        line.description,
        line.sku,
        line.barcode,
        line.unitName,
        Math.round(line.quantityMilli),
        Math.round(line.ratePaise),
        line.costSnapshot,
        line.discountType,
        Math.round(line.discountValue || 0),
        line.discountPaise,
        line.overallDiscountPaise,
        line.taxablePaise,
        line.gstRateBasisPoints,
        line.cgstPaise,
        line.sgstPaise,
        line.igstPaise,
        line.hsnSac,
        line.lineTotalPaise,
        line.lineCostPaise,
        line.sortOrder
      );

      if (input.status === 'completed') {
        recordStockMovement(db, {
          businessId: input.businessId,
          branchId,
          productId: line.productId,
          movementType: 'sale',
          referenceType: 'sale',
          referenceId: saleId,
          referenceNumber: invoiceNumber,
          qtyDeltaMilli: -Math.round(line.quantityMilli),
          unitCostPaise: line.costSnapshot,
          reason: `Sale invoice ${invoiceNumber}`,
          createdBy: actor.id,
          username: actor.username,
        });
      }
    }

    if (input.status === 'completed') {
      // Customer ledger debit for total bill
      recordCustomerLedgerEntry(db, {
        businessId: input.businessId,
        customerId: customer.id,
        entryDate: saleDate,
        entryType: 'sale',
        referenceType: 'sale',
        referenceId: saleId,
        referenceNumber: invoiceNumber,
        debitPaise: calc.grandTotalPaise,
        creditPaise: 0,
        notes: `${input.invoiceTitle} ${invoiceNumber}`,
        createdBy: actor.id,
      });

      if (calc.appliedPaidPaise > 0) {
        const accountId = resolveAccountForPaymentMethod(
          db,
          input.businessId,
          input.paymentMethod,
          input.accountId
        );
        const payIdempotency = input.idempotencyKey ? `${input.idempotencyKey}:init-pay` : null;
        const payRes = db.run(
          `INSERT INTO sale_payments (
            business_id, sale_id, customer_id, account_id, payment_date,
            amount_paise, payment_method, reference_no, notes, idempotency_key, status, created_by, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?)`,
          input.businessId,
          saleId,
          customer.id,
          accountId,
          saleDate,
          calc.appliedPaidPaise,
          input.paymentMethod,
          (input.paymentReference ?? '').trim(),
          `Payment for ${invoiceNumber}`,
          payIdempotency,
          actor.id,
          now
        );

        if (accountId) {
          recordAccountTransaction(db, {
            businessId: input.businessId,
            accountId,
            txDate: saleDate,
            txType: 'receipt',
            direction: 'in',
            amountPaise: calc.appliedPaidPaise,
            referenceType: 'sale_payment',
            referenceId: payRes.lastInsertRowid,
            referenceNumber: invoiceNumber,
            partyType: 'customer',
            partyId: customer.id,
            description: `Receipt for invoice ${invoiceNumber}`,
            idempotencyKey: payIdempotency,
            createdBy: actor.id,
          });
        }

        recordCustomerLedgerEntry(db, {
          businessId: input.businessId,
          customerId: customer.id,
          entryDate: saleDate,
          entryType: 'payment',
          referenceType: 'sale_payment',
          referenceId: payRes.lastInsertRowid,
          referenceNumber: invoiceNumber,
          debitPaise: 0,
          creditPaise: calc.appliedPaidPaise,
          notes: `Payment (${input.paymentMethod.toUpperCase()}) for ${invoiceNumber}`,
          createdBy: actor.id,
        });
      }
    }

    if (input.heldBillId) {
      db.run(`DELETE FROM held_bills WHERE id = ? AND business_id = ?`, input.heldBillId, input.businessId);
    }
    if (input.quotationId && input.status === 'completed') {
      db.run(
        `UPDATE quotations SET status = 'converted', converted_sale_id = ?, updated_at = ? WHERE id = ? AND business_id = ?`,
        saleId,
        now,
        input.quotationId,
        input.businessId
      );
    }

    writeAuditLog(db, {
      businessId: input.businessId,
      userId: actor.id,
      username: actor.username,
      action: existingDraft ? 'SALE_DRAFT_UPDATED' : input.status === 'draft' ? 'SALE_DRAFT_SAVED' : 'SALE_COMPLETED',
      entityType: 'sale',
      entityId: saleId,
      summary: `${existingDraft ? 'Updated draft' : input.status === 'draft' ? 'Saved draft' : 'Completed'} ${invoiceNumber} for ${customer.name} (₹${(calc.grandTotalPaise / 100).toFixed(2)})`,
    });

    return {
      ...getSaleById(db, input.businessId, saleId),
      changeDuePaise: calc.changeDuePaise,
    };
  });
}

export function completeDraftSale(
  db: DbClient,
  actor: UserSession,
  params: { businessId: number; saleId: number; paidPaise: number; paymentMethod: PaymentMethod; accountId?: number | null; idempotencyKey: string }
) {
  return db.transaction(() => {
    const draft = db.get<Record<string, unknown>>(
      `SELECT * FROM sales WHERE id = ? AND business_id = ?`,
      params.saleId,
      params.businessId
    );
    if (!draft) throw new AppError('NOT_FOUND', 'Draft bill not found.');
    if (draft.status !== 'draft') {
      throw new AppError('VALIDATION_ERROR', 'Only draft invoices can be finalized.');
    }

    const items = db.all<Record<string, unknown>>(
      `SELECT * FROM sale_items WHERE sale_id = ? ORDER BY sort_order ASC`,
      params.saleId
    );
    const totalPaise = Number(draft.total_paise);
    const appliedPaid = params.paymentMethod === 'credit' ? 0 : Math.min(totalPaise, Math.max(0, Math.round(params.paidPaise)));
    const balancePaise = totalPaise - appliedPaid;
    const customer = db.get<{ id: number; is_walk_in: number }>(
      `SELECT id, is_walk_in FROM customers WHERE id = ?`,
      Number(draft.customer_id)
    );
    if (balancePaise > 0 && customer?.is_walk_in === 1) {
      throw new AppError('VALIDATION_ERROR', 'Credit / partial balance requires a named customer.');
    }

    const finalInvoiceNo = allocateNextNumber(db, params.businessId, 'sale');
    const now = new Date().toISOString();
    let totalCost = 0;

    for (const item of items) {
      const prod = db.get<{ avg_cost_paise: number; purchase_price_paise: number }>(
        `SELECT avg_cost_paise, purchase_price_paise FROM products WHERE id = ?`,
        Number(item.product_id)
      );
      const snap = prod?.avg_cost_paise || prod?.purchase_price_paise || 0;
      const lineCost = Math.round((Number(item.quantity_milli) * snap) / 1000);
      totalCost += lineCost;

      db.run(
        `UPDATE sale_items SET cost_price_snapshot_paise = ?, line_cost_paise = ? WHERE id = ?`,
        snap,
        lineCost,
        Number(item.id)
      );

      recordStockMovement(db, {
        businessId: params.businessId,
        branchId: Number(draft.branch_id),
        productId: Number(item.product_id),
        movementType: 'sale',
        referenceType: 'sale',
        referenceId: params.saleId,
        referenceNumber: finalInvoiceNo,
        qtyDeltaMilli: -Number(item.quantity_milli),
        unitCostPaise: snap,
        reason: `Finalized draft ${finalInvoiceNo}`,
        createdBy: actor.id,
        username: actor.username,
      });
    }

    const paymentStatus = balancePaise === 0 ? 'paid' : appliedPaid > 0 ? 'partial' : 'unpaid';
    db.run(
      `UPDATE sales SET
         invoice_number = ?, status = 'completed', payment_status = ?, payment_method = ?,
         paid_paise = ?, balance_paise = ?, total_cost_paise = ?, idempotency_key = ?, updated_at = ?
       WHERE id = ?`,
      finalInvoiceNo,
      paymentStatus,
      params.paymentMethod,
      appliedPaid,
      balancePaise,
      totalCost,
      params.idempotencyKey,
      now,
      params.saleId
    );

    if (draft.quotation_id) {
      db.run(
        `UPDATE quotations SET status = 'converted', converted_sale_id = ?, updated_at = ?
         WHERE id = ? AND business_id = ? AND status != 'converted'`,
        params.saleId,
        now,
        Number(draft.quotation_id),
        params.businessId
      );
    }

    recordCustomerLedgerEntry(db, {
      businessId: params.businessId,
      customerId: Number(draft.customer_id),
      entryDate: String(draft.sale_date),
      entryType: 'sale',
      referenceType: 'sale',
      referenceId: params.saleId,
      referenceNumber: finalInvoiceNo,
      debitPaise: totalPaise,
      creditPaise: 0,
      notes: `Invoice ${finalInvoiceNo}`,
      createdBy: actor.id,
    });

    if (appliedPaid > 0) {
      const accountId = resolveAccountForPaymentMethod(db, params.businessId, params.paymentMethod, params.accountId);
      const payRes = db.run(
        `INSERT INTO sale_payments (
          business_id, sale_id, customer_id, account_id, payment_date, amount_paise, payment_method, notes, idempotency_key, status, created_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?)`,
        params.businessId,
        params.saleId,
        Number(draft.customer_id),
        accountId,
        now,
        appliedPaid,
        params.paymentMethod,
        `Payment for ${finalInvoiceNo}`,
        `${params.idempotencyKey}:pay`,
        actor.id,
        now
      );
      if (accountId) {
        recordAccountTransaction(db, {
          businessId: params.businessId,
          accountId,
          txDate: now,
          txType: 'receipt',
          direction: 'in',
          amountPaise: appliedPaid,
          referenceType: 'sale_payment',
          referenceId: payRes.lastInsertRowid,
          referenceNumber: finalInvoiceNo,
          partyType: 'customer',
          partyId: Number(draft.customer_id),
          description: `Receipt for invoice ${finalInvoiceNo}`,
          idempotencyKey: `${params.idempotencyKey}:pay`,
          createdBy: actor.id,
        });
      }
      recordCustomerLedgerEntry(db, {
        businessId: params.businessId,
        customerId: Number(draft.customer_id),
        entryDate: now,
        entryType: 'payment',
        referenceType: 'sale_payment',
        referenceId: payRes.lastInsertRowid,
        referenceNumber: finalInvoiceNo,
        debitPaise: 0,
        creditPaise: appliedPaid,
        notes: `Payment for ${finalInvoiceNo}`,
        createdBy: actor.id,
      });
    }

    writeAuditLog(db, {
      businessId: params.businessId,
      userId: actor.id,
      username: actor.username,
      action: 'DRAFT_FINALIZED',
      entityType: 'sale',
      entityId: params.saleId,
      summary: `Converted draft into completed invoice ${finalInvoiceNo}`,
    });

    return getSaleById(db, params.businessId, params.saleId);
  });
}

export function voidSale(
  db: DbClient,
  actor: UserSession,
  params: { businessId: number; saleId: number; reason: string }
) {
  if (!params.reason.trim()) {
    throw new AppError('VALIDATION_ERROR', 'A void/cancellation reason is required for audit compliance.');
  }

  return db.transaction(() => {
    const sale = db.get<Record<string, unknown>>(
      `SELECT * FROM sales WHERE id = ? AND business_id = ?`,
      params.saleId,
      params.businessId
    );
    if (!sale) throw new AppError('NOT_FOUND', 'Invoice not found.');
    if (sale.status === 'voided') {
      throw new AppError('VALIDATION_ERROR', 'Invoice has already been voided.');
    }

    const existingReturns = db.get<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM credit_notes WHERE sale_id = ?`,
      params.saleId
    );
    if ((existingReturns?.cnt ?? 0) > 0) {
      throw new AppError(
        'VALIDATION_ERROR',
        'Cannot void an invoice that already has Credit Notes / Sales Returns recorded.'
      );
    }

    const now = new Date().toISOString();
    const invoiceNumber = String(sale.invoice_number);

    if (sale.status === 'completed') {
      const items = db.all<Record<string, unknown>>(`SELECT * FROM sale_items WHERE sale_id = ?`, params.saleId);
      for (const item of items) {
        recordStockMovement(db, {
          businessId: params.businessId,
          branchId: Number(sale.branch_id),
          productId: Number(item.product_id),
          movementType: 'sale_void',
          referenceType: 'sale',
          referenceId: params.saleId,
          referenceNumber: invoiceNumber,
          qtyDeltaMilli: Number(item.quantity_milli),
          unitCostPaise: Number(item.cost_price_snapshot_paise),
          reason: `Voided invoice ${invoiceNumber}: ${params.reason.trim()}`,
          createdBy: actor.id,
          username: actor.username,
        });
      }

      // Reverse customer ledger debit
      recordCustomerLedgerEntry(db, {
        businessId: params.businessId,
        customerId: Number(sale.customer_id),
        entryDate: now,
        entryType: 'void_reversal',
        referenceType: 'sale',
        referenceId: params.saleId,
        referenceNumber: invoiceNumber,
        debitPaise: 0,
        creditPaise: Number(sale.total_paise),
        notes: `Voided invoice ${invoiceNumber}`,
        createdBy: actor.id,
      });

      // Reverse active payments
      const payments = db.all<Record<string, unknown>>(
        `SELECT * FROM sale_payments WHERE sale_id = ? AND status = 'completed'`,
        params.saleId
      );
      for (const p of payments) {
        const payAmount = Number(p.amount_paise);
        db.run(`UPDATE sale_payments SET status = 'voided' WHERE id = ?`, Number(p.id));
        if (p.account_id) {
          recordAccountTransaction(db, {
            businessId: params.businessId,
            accountId: Number(p.account_id),
            txDate: now,
            txType: 'reversal',
            direction: 'out',
            amountPaise: payAmount,
            referenceType: 'sale_void',
            referenceId: params.saleId,
            referenceNumber: invoiceNumber,
            partyType: 'customer',
            partyId: Number(sale.customer_id),
            description: `Reversal of payment for voided invoice ${invoiceNumber}`,
            createdBy: actor.id,
          });
        }
        recordCustomerLedgerEntry(db, {
          businessId: params.businessId,
          customerId: Number(sale.customer_id),
          entryDate: now,
          entryType: 'void_reversal',
          referenceType: 'sale_void',
          referenceId: params.saleId,
          referenceNumber: invoiceNumber,
          debitPaise: payAmount,
          creditPaise: 0,
          notes: `Payment reversal for voided invoice ${invoiceNumber}`,
          createdBy: actor.id,
        });
      }
    }

    db.run(
      `UPDATE sales SET status = 'voided', payment_status = 'voided', void_reason = ?, voided_by = ?, voided_at = ?, updated_at = ?
       WHERE id = ?`,
      params.reason.trim(),
      actor.id,
      now,
      now,
      params.saleId
    );

    writeAuditLog(db, {
      businessId: params.businessId,
      userId: actor.id,
      username: actor.username,
      action: 'SALE_VOIDED',
      entityType: 'sale',
      entityId: params.saleId,
      summary: `Voided invoice ${invoiceNumber} (${params.reason.trim()})`,
    });

    return getSaleById(db, params.businessId, params.saleId);
  });
}

// Held bills
export function holdBill(
  db: DbClient,
  actor: UserSession,
  params: {
    businessId: number;
    branchId: number;
    label: string;
    customerId: number | null;
    customerName: string;
    payload: unknown;
  }
) {
  const now = new Date().toISOString();
  return db.transaction(() => {
    const holdNumber = allocateNextNumber(db, params.businessId, 'held_bill');
    const res = db.run(
      `INSERT INTO held_bills (business_id, branch_id, hold_number, label, customer_id, customer_name, payload_json, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      params.businessId,
      params.branchId,
      holdNumber,
      params.label.trim() || holdNumber,
      params.customerId,
      params.customerName || 'Walk-in Customer',
      JSON.stringify(params.payload),
      actor.id,
      now,
      now
    );
    return db.get(`SELECT * FROM held_bills WHERE id = ?`, res.lastInsertRowid);
  });
}

export function listHeldBills(db: DbClient, businessId: number) {
  return db.all(
    `SELECT hb.*, u.full_name AS created_by_name
     FROM held_bills hb
     LEFT JOIN users u ON u.id = hb.created_by
     WHERE hb.business_id = ?
     ORDER BY hb.created_at DESC`,
    businessId
  );
}

export function deleteHeldBill(db: DbClient, businessId: number, heldBillId: number) {
  db.run(`DELETE FROM held_bills WHERE id = ? AND business_id = ?`, heldBillId, businessId);
}

// Quotations
type QuotationItemInput = {
  productId: number;
  productName: string;
  description?: string;
  unitName: string;
  quantityMilli: number;
  ratePaise: number;
  discountType: 'none' | 'flat' | 'percent';
  discountValue: number;
};

type QuotationInput = {
  customerId: number | null;
  customerName: string;
  customerPhone: string;
  quoteDate: string;
  validUntil?: string | null;
  items: QuotationItemInput[];
  overallDiscountType: 'none' | 'flat' | 'percent';
  overallDiscountValue: number;
  autoRoundOff: boolean;
  notes: string;
};

function saveQuotationItems(db: DbClient, quotationId: number, items: QuotationItemInput[]) {
  items.forEach((item, idx) => {
    const line = calculateLineItem(item);
    db.run(
      `INSERT INTO quotation_items (
        quotation_id, product_id, product_name, description, unit_name, quantity_milli, rate_paise,
        discount_type, discount_value, discount_paise, line_total_paise, sort_order
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      quotationId,
      item.productId,
      item.productName,
      item.description?.trim() ?? '',
      item.unitName,
      Math.round(item.quantityMilli),
      Math.round(item.ratePaise),
      item.discountType,
      Math.round(item.discountValue || 0),
      line.discountPaise,
      line.lineTotalPaise,
      idx
    );
  });
}

export function createQuotation(
  db: DbClient,
  actor: UserSession,
  input: QuotationInput & {
    businessId: number;
    branchId: number;
    status?: 'draft' | 'sent' | 'accepted';
  }
) {
  if (!input.items || input.items.length === 0) {
    throw new AppError('VALIDATION_ERROR', 'Add at least one item to create a quotation.');
  }

  const calc = calculateInvoiceTotals({
    items: input.items,
    overallDiscountType: input.overallDiscountType,
    overallDiscountValue: input.overallDiscountValue,
    autoRoundOff: input.autoRoundOff,
    paidPaise: 0,
  });

  const now = new Date().toISOString();
  return db.transaction(() => {
    const quoteNumber = allocateNextNumber(db, input.businessId, 'quotation');
    const qRes = db.run(
      `INSERT INTO quotations (
        business_id, branch_id, quote_number, quote_date, valid_until,
        customer_id, customer_name, customer_phone, subtotal_paise,
        discount_type, discount_value, discount_paise, round_off_paise, total_paise,
        status, notes, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      input.businessId,
      input.branchId,
      quoteNumber,
      input.quoteDate || now,
      input.validUntil || null,
      input.customerId,
      input.customerName.trim() || 'Walk-in Customer',
      input.customerPhone.trim(),
      calc.subtotalPaise,
      input.overallDiscountType,
      Math.round(input.overallDiscountValue || 0),
      calc.overallDiscountPaise,
      calc.roundOffPaise,
      calc.grandTotalPaise,
      input.status || 'sent',
      input.notes.trim(),
      actor.id,
      now,
      now
    );

    saveQuotationItems(db, qRes.lastInsertRowid, input.items);

    writeAuditLog(db, {
      businessId: input.businessId,
      userId: actor.id,
      username: actor.username,
      action: 'QUOTATION_CREATED',
      entityType: 'quotation',
      entityId: qRes.lastInsertRowid,
      summary: `Created quotation ${quoteNumber}`,
    });

    return getQuotationById(db, input.businessId, qRes.lastInsertRowid);
  });
}

export function updateQuotation(
  db: DbClient,
  actor: UserSession,
  businessId: number,
  quotationId: number,
  input: QuotationInput
) {
  if (!input.items || input.items.length === 0) {
    throw new AppError('VALIDATION_ERROR', 'Add at least one item to the quotation.');
  }

  const calc = calculateInvoiceTotals({
    items: input.items,
    overallDiscountType: input.overallDiscountType,
    overallDiscountValue: input.overallDiscountValue,
    autoRoundOff: input.autoRoundOff,
    paidPaise: 0,
  });
  const now = new Date().toISOString();

  return db.transaction(() => {
    const existing = db.get<{ quote_number: string; status: string }>(
      'SELECT quote_number, status FROM quotations WHERE id = ? AND business_id = ?',
      quotationId,
      businessId
    );
    if (!existing) throw new AppError('NOT_FOUND', 'Quotation not found.');
    if (existing.status !== 'draft' && existing.status !== 'sent') {
      throw new AppError('VALIDATION_ERROR', 'Only draft or sent quotations can be edited.');
    }

    db.run(
      `UPDATE quotations SET
        quote_date = ?, valid_until = ?, customer_id = ?, customer_name = ?, customer_phone = ?,
        subtotal_paise = ?, discount_type = ?, discount_value = ?, discount_paise = ?,
        round_off_paise = ?, total_paise = ?, notes = ?, updated_at = ?
       WHERE id = ? AND business_id = ?`,
      input.quoteDate || now,
      input.validUntil || null,
      input.customerId,
      input.customerName.trim() || 'Walk-in Customer',
      input.customerPhone.trim(),
      calc.subtotalPaise,
      input.overallDiscountType,
      Math.round(input.overallDiscountValue || 0),
      calc.overallDiscountPaise,
      calc.roundOffPaise,
      calc.grandTotalPaise,
      input.notes.trim(),
      now,
      quotationId,
      businessId
    );
    db.run('DELETE FROM quotation_items WHERE quotation_id = ?', quotationId);
    saveQuotationItems(db, quotationId, input.items);

    writeAuditLog(db, {
      businessId,
      userId: actor.id,
      username: actor.username,
      action: 'QUOTATION_UPDATED',
      entityType: 'quotation',
      entityId: quotationId,
      summary: `Updated quotation ${existing.quote_number}`,
    });

    return getQuotationById(db, businessId, quotationId);
  });
}

export function getQuotationById(db: DbClient, businessId: number, quotationId: number) {
  const quote = db.get<Record<string, unknown>>(
    `SELECT q.*, u.full_name AS created_by_name FROM quotations q LEFT JOIN users u ON u.id = q.created_by WHERE q.id = ? AND q.business_id = ?`,
    quotationId,
    businessId
  );
  if (!quote) throw new AppError('NOT_FOUND', 'Quotation not found.');
  const items = db.all<Record<string, unknown>>(
    `SELECT qi.*, p.sku, p.barcode FROM quotation_items qi LEFT JOIN products p ON p.id = qi.product_id WHERE qi.quotation_id = ? ORDER BY qi.sort_order ASC`,
    quotationId
  );
  return { ...quote, items };
}

export function listQuotations(
  db: DbClient,
  params: { businessId: number; search?: string; status?: string; dateFrom?: string; dateTo?: string; limit?: number; offset?: number }
) {
  const where = ['q.business_id = ?'];
  const args: (string | number)[] = [params.businessId];
  if (params.status && params.status !== 'all') {
    where.push('q.status = ?');
    args.push(params.status);
  }
  if (params.dateFrom) {
    where.push('substr(q.quote_date, 1, 10) >= ?');
    args.push(params.dateFrom);
  }
  if (params.dateTo) {
    where.push('substr(q.quote_date, 1, 10) <= ?');
    args.push(params.dateTo);
  }
  if (params.search && params.search.trim()) {
    const s = `%${params.search.trim()}%`;
    where.push('(q.quote_number LIKE ? OR q.customer_name LIKE ? OR q.customer_phone LIKE ?)');
    args.push(s, s, s);
  }
  const limit = Math.min(200, Math.max(1, params.limit ?? 50));
  const offset = Math.max(0, params.offset ?? 0);
  const items = db.all(
    `SELECT q.*, u.full_name AS created_by_name FROM quotations q LEFT JOIN users u ON u.id = q.created_by WHERE ${where.join(' AND ')} ORDER BY q.id DESC LIMIT ? OFFSET ?`,
    ...args,
    limit,
    offset
  );
  const total = db.get<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM quotations q WHERE ${where.join(' AND ')}`, ...args)?.cnt ?? 0;
  return { items, total };
}

export function updateQuotationStatus(
  db: DbClient,
  actor: UserSession,
  businessId: number,
  quotationId: number,
  status: 'draft' | 'sent' | 'accepted' | 'expired' | 'cancelled'
) {
  db.run(
    `UPDATE quotations SET status = ?, updated_at = ? WHERE id = ? AND business_id = ?`,
    status,
    new Date().toISOString(),
    quotationId,
    businessId
  );
  writeAuditLog(db, {
    businessId,
    userId: actor.id,
    username: actor.username,
    action: 'QUOTATION_STATUS',
    entityType: 'quotation',
    entityId: quotationId,
    summary: `Updated quotation #${quotationId} status to ${status}`,
  });
  return getQuotationById(db, businessId, quotationId);
}
