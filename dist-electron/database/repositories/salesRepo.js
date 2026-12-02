"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.getSaleById = getSaleById;
exports.listSales = listSales;
exports.createSale = createSale;
exports.updateDraftSale = updateDraftSale;
exports.replaceCompletedSale = replaceCompletedSale;
exports.completeDraftSale = completeDraftSale;
exports.voidSale = voidSale;
exports.holdBill = holdBill;
exports.listHeldBills = listHeldBills;
exports.deleteHeldBill = deleteHeldBill;
exports.createQuotation = createQuotation;
exports.updateQuotation = updateQuotation;
exports.getQuotationById = getQuotationById;
exports.listQuotations = listQuotations;
exports.updateQuotationStatus = updateQuotationStatus;
const errors_1 = require("../errors");
const helpers_1 = require("./helpers");
const calculations_1 = require("../../electron/shared/calculations");
const seed_1 = require("../seed");
const settingsBackupRepo_1 = require("./settingsBackupRepo");
function getSaleById(db, businessId, saleId) {
    const sale = db.get(`SELECT s.*,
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
     WHERE s.id = ? AND s.business_id = ?`, saleId, businessId);
    if (!sale)
        throw new errors_1.AppError('NOT_FOUND', 'Invoice not found.');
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
        .filter(Boolean);
    const customerCountry = String(sale.customer_billing_country ?? '').trim();
    const customerAddress = customerAddressParts.length
        ? [...customerAddressParts, customerCountry].filter(Boolean).join(', ')
        : '';
    const items = db.all(`SELECT si.*, (si.quantity_milli - si.returned_qty_milli) AS returnable_qty_milli
     FROM sale_items si
     WHERE si.sale_id = ?
     ORDER BY si.sort_order ASC, si.id ASC`, saleId);
    const payments = db.all(`SELECT sp.*, a.name AS account_name
     FROM sale_payments sp
     LEFT JOIN accounts a ON a.id = sp.account_id
     WHERE sp.sale_id = ?
     ORDER BY sp.id ASC`, saleId);
    let invoiceSnapshot = null;
    const snapshotJson = String(sale.invoice_snapshot_json ?? '{}');
    if (snapshotJson !== '{}') {
        try {
            const parsed = JSON.parse(snapshotJson);
            if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
                throw new Error('Invoice snapshot must be an object.');
            }
            invoiceSnapshot = parsed;
        }
        catch (error) {
            throw new errors_1.AppError('DB_CORRUPT', 'Saved invoice details are invalid.', error instanceof Error ? error.message : String(error));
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
function listSales(db, params) {
    const where = ['s.business_id = ?'];
    const args = [params.businessId];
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
    const items = db.all(`SELECT s.*, u.full_name AS created_by_name
     FROM sales s
     LEFT JOIN users u ON u.id = s.created_by
     WHERE ${whereSql}
     ORDER BY s.sale_date DESC, s.id DESC
     LIMIT ? OFFSET ?`, ...args, limit, offset);
    const summary = db.get(`SELECT COUNT(*) AS cnt,
            COALESCE(SUM(CASE WHEN s.status = 'completed' THEN s.total_paise ELSE 0 END), 0) AS total_amount_paise,
            COALESCE(SUM(CASE WHEN s.status = 'completed' THEN s.paid_paise ELSE 0 END), 0) AS total_paid_paise,
            COALESCE(SUM(CASE WHEN s.status = 'completed' THEN s.balance_paise ELSE 0 END), 0) AS total_balance_paise
     FROM sales s WHERE ${whereSql}`, ...args);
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
function createSale(db, actor, input) {
    return saveSale(db, actor, input);
}
function updateDraftSale(db, actor, businessId, saleId, input) {
    return saveSale(db, actor, {
        ...input,
        businessId,
        branchId: actor.branchId,
        status: 'draft',
    }, saleId);
}
function replaceCompletedSale(db, actor, businessId, saleId, input) {
    if (!input.correctionReason.trim()) {
        throw new errors_1.AppError('VALIDATION_ERROR', 'Enter a correction reason before replacing this invoice.');
    }
    return db.transaction(() => {
        const original = db.get(`SELECT status, branch_id FROM sales WHERE id = ? AND business_id = ?`, saleId, businessId);
        if (!original)
            throw new errors_1.AppError('NOT_FOUND', 'Invoice not found.');
        if (input.idempotencyKey) {
            const existing = db.get(`SELECT id FROM sales WHERE business_id = ? AND idempotency_key = ?`, businessId, input.idempotencyKey);
            if (existing && original.status === 'voided')
                return getSaleById(db, businessId, existing.id);
            if (existing)
                throw new errors_1.AppError('VALIDATION_ERROR', 'This request key has already been used for another invoice.');
        }
        if (original.status !== 'completed') {
            throw new errors_1.AppError('VALIDATION_ERROR', 'Only completed invoices can be replaced.');
        }
        if (original.branch_id !== actor.branchId) {
            throw new errors_1.AppError('FORBIDDEN', 'Invoices can only be replaced in their original branch.', undefined, 403);
        }
        const activePaymentCount = db.get(`SELECT COUNT(*) AS count FROM sale_payments WHERE sale_id = ? AND status = 'completed'`, saleId)?.count ?? 0;
        if (activePaymentCount > 1) {
            throw new errors_1.AppError('VALIDATION_ERROR', 'This invoice has multiple payment entries and cannot be corrected here. Use the sales return workflow and create a separate invoice.');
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
function saveSale(db, actor, input, draftSaleId) {
    if (!input.items || input.items.length === 0) {
        throw new errors_1.AppError('VALIDATION_ERROR', 'Add at least one product to the bill.');
    }
    for (const item of input.items) {
        if (item.quantityMilli <= 0) {
            throw new errors_1.AppError('VALIDATION_ERROR', `Quantity must be greater than zero for "${item.productName}".`);
        }
        if (item.ratePaise < 0) {
            throw new errors_1.AppError('VALIDATION_ERROR', `Selling price cannot be negative for "${item.productName}".`);
        }
    }
    return db.transaction(() => {
        const existingDraft = draftSaleId === undefined
            ? undefined
            : db.get(`SELECT id, invoice_number, branch_id, status FROM sales WHERE id = ? AND business_id = ?`, draftSaleId, input.businessId);
        if (draftSaleId !== undefined && !existingDraft) {
            throw new errors_1.AppError('NOT_FOUND', 'Draft invoice not found.');
        }
        if (existingDraft && existingDraft.status !== 'draft') {
            throw new errors_1.AppError('VALIDATION_ERROR', 'Only draft invoices can be edited.');
        }
        if (existingDraft && existingDraft.branch_id !== input.branchId) {
            throw new errors_1.AppError('FORBIDDEN', 'Draft invoices can only be edited in their original branch.', undefined, 403);
        }
        const existingDraftItems = existingDraft
            ? db.all(`SELECT product_id, rate_paise FROM sale_items WHERE sale_id = ? ORDER BY sort_order ASC, id ASC`, existingDraft.id)
            : [];
        // Idempotency guard against double submissions / retries
        if (input.idempotencyKey) {
            const existing = db.get(`SELECT id FROM sales WHERE business_id = ? AND idempotency_key = ?`, input.businessId, input.idempotencyKey);
            if (existing) {
                if (draftSaleId !== undefined && existing.id !== draftSaleId) {
                    throw new errors_1.AppError('VALIDATION_ERROR', 'This request key has already been used for another invoice.');
                }
                return getSaleById(db, input.businessId, existing.id);
            }
        }
        const branchId = existingDraft?.branch_id ?? input.branchId;
        const customer = db.get(`SELECT id, name, phone, email, customer_code, address, gstin, pan, billing_address_line1, billing_address_line2,
              billing_landmark, billing_area, billing_city, billing_district, billing_state,
              billing_pincode, billing_country, is_walk_in, current_balance_paise, credit_limit_paise
       FROM customers WHERE id = ? AND business_id = ?`, input.customerId, input.businessId);
        if (!customer) {
            throw new errors_1.AppError('NOT_FOUND', 'Selected customer does not exist.');
        }
        const business = (0, settingsBackupRepo_1.getBusinessProfile)(db, input.businessId);
        if (business.gstEnabled && (!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(business.gstin) ||
            !business.state.trim())) {
            throw new errors_1.AppError('VALIDATION_ERROR', 'Complete the business GSTIN and state in Business Settings before issuing a GST invoice.');
        }
        if (customer.gstin && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(customer.gstin)) {
            throw new errors_1.AppError('VALIDATION_ERROR', 'The selected customer has an invalid GSTIN. Update the customer record before billing.');
        }
        for (const [label, amount] of [
            ['Shipping', input.shippingChargesPaise],
            ['Packaging', input.packagingChargesPaise],
            ['Other', input.otherChargesPaise],
        ]) {
            if (amount !== undefined && (!Number.isFinite(amount) || amount < 0)) {
                throw new errors_1.AppError('VALIDATION_ERROR', `${label} charge must be zero or a positive amount.`);
            }
        }
        if (input.dueDate && !/^\d{4}-\d{2}-\d{2}$/.test(input.dueDate)) {
            throw new errors_1.AppError('VALIDATION_ERROR', 'Enter the due date in YYYY-MM-DD format.');
        }
        const trustedProducts = input.items.map((item) => {
            const product = db.get(`SELECT id, name, description, sku, barcode, hsn_sac, gst_rate_basis_points,
                avg_cost_paise, purchase_price_paise, selling_price_paise
         FROM products WHERE id = ? AND business_id = ?`, item.productId, input.businessId);
            if (!product)
                throw new errors_1.AppError('NOT_FOUND', `Product "${item.productName}" not found.`);
            const retainedDraftRate = existingDraftItems.some((line) => line.product_id === item.productId && line.rate_paise === item.ratePaise);
            if (item.ratePaise !== product.selling_price_paise &&
                !retainedDraftRate &&
                !actor.permissions.includes('change_price') &&
                !actor.isOwner) {
                throw new errors_1.AppError('FORBIDDEN', 'You do not have permission to override product selling prices.', undefined, 403);
            }
            return product;
        });
        const customerState = customer.billing_state.trim();
        const businessState = business.state.trim();
        const sameState = (0, calculations_1.areSameIndianState)(business.gstin || businessState, customerState || customer.gstin || businessState);
        const calc = (0, calculations_1.calculateTaxInvoiceTotals)({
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
            throw new errors_1.AppError('VALIDATION_ERROR', 'Credit / partial payment sales require selecting a registered customer instead of Walk-in Customer.');
        }
        if (input.status === 'completed' &&
            calc.balancePaise > 0 &&
            customer.credit_limit_paise > 0 &&
            customer.current_balance_paise + calc.balancePaise > customer.credit_limit_paise) {
            throw new errors_1.AppError('VALIDATION_ERROR', `Customer credit limit exceeded. Limit: ₹${(customer.credit_limit_paise / 100).toFixed(2)}, Projected balance: ₹${((customer.current_balance_paise + calc.balancePaise) / 100).toFixed(2)}.`);
        }
        const invoiceNumber = existingDraft?.invoice_number ??
            (input.status === 'draft'
                ? `DRAFT-${(0, helpers_1.allocateNextNumber)(db, input.businessId, 'sale')}`
                : (0, helpers_1.allocateNextNumber)(db, input.businessId, 'sale'));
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
        const paymentStatus = calc.balancePaise === 0
            ? 'paid'
            : calc.appliedPaidPaise > 0
                ? 'partial'
                : 'unpaid';
        const selectedTemplate = input.templateId
            ? db.get(`SELECT * FROM document_templates WHERE id = ? AND business_id = ? AND doc_type = 'cash_bill'`, input.templateId, input.businessId)
            : db.get(`SELECT * FROM document_templates WHERE business_id = ? AND doc_type = 'cash_bill' AND is_default = 1`, input.businessId);
        if (input.templateId && !selectedTemplate) {
            throw new errors_1.AppError('NOT_FOUND', 'Selected invoice template does not exist.');
        }
        let templateConfig = (0, seed_1.buildDefaultTemplateConfig)();
        if (selectedTemplate) {
            try {
                const savedConfig = JSON.parse(String(selectedTemplate.config_json ?? '{}'));
                if (!savedConfig || typeof savedConfig !== 'object' || Array.isArray(savedConfig)) {
                    throw new Error('Template configuration must be an object.');
                }
                templateConfig = { ...templateConfig, ...savedConfig };
            }
            catch (error) {
                throw new errors_1.AppError('DB_CORRUPT', 'Saved invoice template configuration is invalid.', error instanceof Error ? error.message : String(error));
            }
        }
        const branch = db.get(`SELECT name, address, phone FROM branches WHERE id = ? AND business_id = ?`, branchId, input.businessId);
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
        let saleId;
        if (existingDraft) {
            db.run(`UPDATE sales SET
          invoice_title = ?, sale_date = ?, customer_id = ?, customer_name = ?, customer_phone = ?,
          subtotal_paise = ?, item_discount_paise = ?, overall_discount_type = ?, overall_discount_value = ?,
          overall_discount_paise = ?, round_off_paise = ?, shipping_charges_paise = ?, packaging_charges_paise = ?,
          other_charges_paise = ?, additional_charges_gst_rate_basis_points = ?, taxable_paise = ?,
          cgst_paise = ?, sgst_paise = ?, igst_paise = ?, total_gst_paise = ?, total_paise = ?,
          paid_paise = ?, balance_paise = ?, total_cost_paise = ?, payment_method = ?, payment_reference = ?,
          due_date = ?, payment_status = ?, status = ?, idempotency_key = ?, quotation_id = ?,
          notes = ?, invoice_snapshot_json = ?, updated_at = ?
         WHERE id = ? AND business_id = ? AND status = 'draft'`, ...saleValues, now, existingDraft.id, input.businessId);
            db.run('DELETE FROM sale_items WHERE sale_id = ?', existingDraft.id);
            saleId = existingDraft.id;
        }
        else {
            const saleRes = db.run(`INSERT INTO sales (
        business_id, branch_id, invoice_number, invoice_title, sale_date,
        customer_id, customer_name, customer_phone,
        subtotal_paise, item_discount_paise, overall_discount_type, overall_discount_value, overall_discount_paise,
        round_off_paise, shipping_charges_paise, packaging_charges_paise, other_charges_paise,
        additional_charges_gst_rate_basis_points, taxable_paise, cgst_paise, sgst_paise, igst_paise, total_gst_paise,
        total_paise, paid_paise, balance_paise, total_cost_paise,
        payment_method, payment_reference, due_date, payment_status, status, idempotency_key, quotation_id, notes,
        invoice_snapshot_json,
        created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, input.businessId, branchId, invoiceNumber, ...saleValues, actor.id, now, now);
            saleId = saleRes.lastInsertRowid;
        }
        for (const line of preparedLines) {
            db.run(`INSERT INTO sale_items (
          sale_id, product_id, product_name, description, sku, barcode, unit_name,
          quantity_milli, returned_qty_milli, rate_paise, cost_price_snapshot_paise,
          discount_type, discount_value, discount_paise, overall_discount_paise, taxable_paise,
          gst_rate_basis_points, cgst_paise, sgst_paise, igst_paise, hsn_sac,
          line_total_paise, line_cost_paise, sort_order
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, saleId, line.productId, line.productName, line.description, line.sku, line.barcode, line.unitName, Math.round(line.quantityMilli), Math.round(line.ratePaise), line.costSnapshot, line.discountType, Math.round(line.discountValue || 0), line.discountPaise, line.overallDiscountPaise, line.taxablePaise, line.gstRateBasisPoints, line.cgstPaise, line.sgstPaise, line.igstPaise, line.hsnSac, line.lineTotalPaise, line.lineCostPaise, line.sortOrder);
            if (input.status === 'completed') {
                (0, helpers_1.recordStockMovement)(db, {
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
            (0, helpers_1.recordCustomerLedgerEntry)(db, {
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
                const accountId = (0, helpers_1.resolveAccountForPaymentMethod)(db, input.businessId, input.paymentMethod, input.accountId);
                const payIdempotency = input.idempotencyKey ? `${input.idempotencyKey}:init-pay` : null;
                const payRes = db.run(`INSERT INTO sale_payments (
            business_id, sale_id, customer_id, account_id, payment_date,
            amount_paise, payment_method, reference_no, notes, idempotency_key, status, created_by, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?)`, input.businessId, saleId, customer.id, accountId, saleDate, calc.appliedPaidPaise, input.paymentMethod, (input.paymentReference ?? '').trim(), `Payment for ${invoiceNumber}`, payIdempotency, actor.id, now);
                if (accountId) {
                    (0, helpers_1.recordAccountTransaction)(db, {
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
                (0, helpers_1.recordCustomerLedgerEntry)(db, {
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
            db.run(`UPDATE quotations SET status = 'converted', converted_sale_id = ?, updated_at = ? WHERE id = ? AND business_id = ?`, saleId, now, input.quotationId, input.businessId);
        }
        (0, helpers_1.writeAuditLog)(db, {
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
function completeDraftSale(db, actor, params) {
    return db.transaction(() => {
        const draft = db.get(`SELECT * FROM sales WHERE id = ? AND business_id = ?`, params.saleId, params.businessId);
        if (!draft)
            throw new errors_1.AppError('NOT_FOUND', 'Draft bill not found.');
        if (draft.status !== 'draft') {
            throw new errors_1.AppError('VALIDATION_ERROR', 'Only draft invoices can be finalized.');
        }
        const items = db.all(`SELECT * FROM sale_items WHERE sale_id = ? ORDER BY sort_order ASC`, params.saleId);
        const totalPaise = Number(draft.total_paise);
        const appliedPaid = params.paymentMethod === 'credit' ? 0 : Math.min(totalPaise, Math.max(0, Math.round(params.paidPaise)));
        const balancePaise = totalPaise - appliedPaid;
        const customer = db.get(`SELECT id, is_walk_in FROM customers WHERE id = ?`, Number(draft.customer_id));
        if (balancePaise > 0 && customer?.is_walk_in === 1) {
            throw new errors_1.AppError('VALIDATION_ERROR', 'Credit / partial balance requires a named customer.');
        }
        const finalInvoiceNo = (0, helpers_1.allocateNextNumber)(db, params.businessId, 'sale');
        const now = new Date().toISOString();
        let totalCost = 0;
        for (const item of items) {
            const prod = db.get(`SELECT avg_cost_paise, purchase_price_paise FROM products WHERE id = ?`, Number(item.product_id));
            const snap = prod?.avg_cost_paise || prod?.purchase_price_paise || 0;
            const lineCost = Math.round((Number(item.quantity_milli) * snap) / 1000);
            totalCost += lineCost;
            db.run(`UPDATE sale_items SET cost_price_snapshot_paise = ?, line_cost_paise = ? WHERE id = ?`, snap, lineCost, Number(item.id));
            (0, helpers_1.recordStockMovement)(db, {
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
        db.run(`UPDATE sales SET
         invoice_number = ?, status = 'completed', payment_status = ?, payment_method = ?,
         paid_paise = ?, balance_paise = ?, total_cost_paise = ?, idempotency_key = ?, updated_at = ?
       WHERE id = ?`, finalInvoiceNo, paymentStatus, params.paymentMethod, appliedPaid, balancePaise, totalCost, params.idempotencyKey, now, params.saleId);
        if (draft.quotation_id) {
            db.run(`UPDATE quotations SET status = 'converted', converted_sale_id = ?, updated_at = ?
         WHERE id = ? AND business_id = ? AND status != 'converted'`, params.saleId, now, Number(draft.quotation_id), params.businessId);
        }
        (0, helpers_1.recordCustomerLedgerEntry)(db, {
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
            const accountId = (0, helpers_1.resolveAccountForPaymentMethod)(db, params.businessId, params.paymentMethod, params.accountId);
            const payRes = db.run(`INSERT INTO sale_payments (
          business_id, sale_id, customer_id, account_id, payment_date, amount_paise, payment_method, notes, idempotency_key, status, created_by, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?)`, params.businessId, params.saleId, Number(draft.customer_id), accountId, now, appliedPaid, params.paymentMethod, `Payment for ${finalInvoiceNo}`, `${params.idempotencyKey}:pay`, actor.id, now);
            if (accountId) {
                (0, helpers_1.recordAccountTransaction)(db, {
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
            (0, helpers_1.recordCustomerLedgerEntry)(db, {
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
        (0, helpers_1.writeAuditLog)(db, {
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
function voidSale(db, actor, params) {
    if (!params.reason.trim()) {
        throw new errors_1.AppError('VALIDATION_ERROR', 'A void/cancellation reason is required for audit compliance.');
    }
    return db.transaction(() => {
        const sale = db.get(`SELECT * FROM sales WHERE id = ? AND business_id = ?`, params.saleId, params.businessId);
        if (!sale)
            throw new errors_1.AppError('NOT_FOUND', 'Invoice not found.');
        if (sale.status === 'voided') {
            throw new errors_1.AppError('VALIDATION_ERROR', 'Invoice has already been voided.');
        }
        const existingReturns = db.get(`SELECT COUNT(*) AS cnt FROM credit_notes WHERE sale_id = ?`, params.saleId);
        if ((existingReturns?.cnt ?? 0) > 0) {
            throw new errors_1.AppError('VALIDATION_ERROR', 'Cannot void an invoice that already has Credit Notes / Sales Returns recorded.');
        }
        const now = new Date().toISOString();
        const invoiceNumber = String(sale.invoice_number);
        if (sale.status === 'completed') {
            const items = db.all(`SELECT * FROM sale_items WHERE sale_id = ?`, params.saleId);
            for (const item of items) {
                (0, helpers_1.recordStockMovement)(db, {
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
            (0, helpers_1.recordCustomerLedgerEntry)(db, {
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
            const payments = db.all(`SELECT * FROM sale_payments WHERE sale_id = ? AND status = 'completed'`, params.saleId);
            for (const p of payments) {
                const payAmount = Number(p.amount_paise);
                db.run(`UPDATE sale_payments SET status = 'voided' WHERE id = ?`, Number(p.id));
                if (p.account_id) {
                    (0, helpers_1.recordAccountTransaction)(db, {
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
                (0, helpers_1.recordCustomerLedgerEntry)(db, {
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
        db.run(`UPDATE sales SET status = 'voided', payment_status = 'voided', void_reason = ?, voided_by = ?, voided_at = ?, updated_at = ?
       WHERE id = ?`, params.reason.trim(), actor.id, now, now, params.saleId);
        (0, helpers_1.writeAuditLog)(db, {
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
function holdBill(db, actor, params) {
    const now = new Date().toISOString();
    return db.transaction(() => {
        const holdNumber = (0, helpers_1.allocateNextNumber)(db, params.businessId, 'held_bill');
        const res = db.run(`INSERT INTO held_bills (business_id, branch_id, hold_number, label, customer_id, customer_name, payload_json, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, params.businessId, params.branchId, holdNumber, params.label.trim() || holdNumber, params.customerId, params.customerName || 'Walk-in Customer', JSON.stringify(params.payload), actor.id, now, now);
        return db.get(`SELECT * FROM held_bills WHERE id = ?`, res.lastInsertRowid);
    });
}
function listHeldBills(db, businessId) {
    return db.all(`SELECT hb.*, u.full_name AS created_by_name
     FROM held_bills hb
     LEFT JOIN users u ON u.id = hb.created_by
     WHERE hb.business_id = ?
     ORDER BY hb.created_at DESC`, businessId);
}
function deleteHeldBill(db, businessId, heldBillId) {
    db.run(`DELETE FROM held_bills WHERE id = ? AND business_id = ?`, heldBillId, businessId);
}
function saveQuotationItems(db, quotationId, items) {
    items.forEach((item, idx) => {
        const line = (0, calculations_1.calculateLineItem)(item);
        db.run(`INSERT INTO quotation_items (
        quotation_id, product_id, product_name, description, unit_name, quantity_milli, rate_paise,
        discount_type, discount_value, discount_paise, line_total_paise, sort_order
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, quotationId, item.productId, item.productName, item.description?.trim() ?? '', item.unitName, Math.round(item.quantityMilli), Math.round(item.ratePaise), item.discountType, Math.round(item.discountValue || 0), line.discountPaise, line.lineTotalPaise, idx);
    });
}
function createQuotation(db, actor, input) {
    if (!input.items || input.items.length === 0) {
        throw new errors_1.AppError('VALIDATION_ERROR', 'Add at least one item to create a quotation.');
    }
    const calc = (0, calculations_1.calculateInvoiceTotals)({
        items: input.items,
        overallDiscountType: input.overallDiscountType,
        overallDiscountValue: input.overallDiscountValue,
        autoRoundOff: input.autoRoundOff,
        paidPaise: 0,
    });
    const now = new Date().toISOString();
    return db.transaction(() => {
        const quoteNumber = (0, helpers_1.allocateNextNumber)(db, input.businessId, 'quotation');
        const qRes = db.run(`INSERT INTO quotations (
        business_id, branch_id, quote_number, quote_date, valid_until,
        customer_id, customer_name, customer_phone, subtotal_paise,
        discount_type, discount_value, discount_paise, round_off_paise, total_paise,
        status, notes, created_by, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, input.businessId, input.branchId, quoteNumber, input.quoteDate || now, input.validUntil || null, input.customerId, input.customerName.trim() || 'Walk-in Customer', input.customerPhone.trim(), calc.subtotalPaise, input.overallDiscountType, Math.round(input.overallDiscountValue || 0), calc.overallDiscountPaise, calc.roundOffPaise, calc.grandTotalPaise, input.status || 'sent', input.notes.trim(), actor.id, now, now);
        saveQuotationItems(db, qRes.lastInsertRowid, input.items);
        (0, helpers_1.writeAuditLog)(db, {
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
function updateQuotation(db, actor, businessId, quotationId, input) {
    if (!input.items || input.items.length === 0) {
        throw new errors_1.AppError('VALIDATION_ERROR', 'Add at least one item to the quotation.');
    }
    const calc = (0, calculations_1.calculateInvoiceTotals)({
        items: input.items,
        overallDiscountType: input.overallDiscountType,
        overallDiscountValue: input.overallDiscountValue,
        autoRoundOff: input.autoRoundOff,
        paidPaise: 0,
    });
    const now = new Date().toISOString();
    return db.transaction(() => {
        const existing = db.get('SELECT quote_number, status FROM quotations WHERE id = ? AND business_id = ?', quotationId, businessId);
        if (!existing)
            throw new errors_1.AppError('NOT_FOUND', 'Quotation not found.');
        if (existing.status !== 'draft' && existing.status !== 'sent') {
            throw new errors_1.AppError('VALIDATION_ERROR', 'Only draft or sent quotations can be edited.');
        }
        db.run(`UPDATE quotations SET
        quote_date = ?, valid_until = ?, customer_id = ?, customer_name = ?, customer_phone = ?,
        subtotal_paise = ?, discount_type = ?, discount_value = ?, discount_paise = ?,
        round_off_paise = ?, total_paise = ?, notes = ?, updated_at = ?
       WHERE id = ? AND business_id = ?`, input.quoteDate || now, input.validUntil || null, input.customerId, input.customerName.trim() || 'Walk-in Customer', input.customerPhone.trim(), calc.subtotalPaise, input.overallDiscountType, Math.round(input.overallDiscountValue || 0), calc.overallDiscountPaise, calc.roundOffPaise, calc.grandTotalPaise, input.notes.trim(), now, quotationId, businessId);
        db.run('DELETE FROM quotation_items WHERE quotation_id = ?', quotationId);
        saveQuotationItems(db, quotationId, input.items);
        (0, helpers_1.writeAuditLog)(db, {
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
function getQuotationById(db, businessId, quotationId) {
    const quote = db.get(`SELECT q.*, u.full_name AS created_by_name FROM quotations q LEFT JOIN users u ON u.id = q.created_by WHERE q.id = ? AND q.business_id = ?`, quotationId, businessId);
    if (!quote)
        throw new errors_1.AppError('NOT_FOUND', 'Quotation not found.');
    const items = db.all(`SELECT qi.*, p.sku, p.barcode FROM quotation_items qi LEFT JOIN products p ON p.id = qi.product_id WHERE qi.quotation_id = ? ORDER BY qi.sort_order ASC`, quotationId);
    return { ...quote, items };
}
function listQuotations(db, params) {
    const where = ['q.business_id = ?'];
    const args = [params.businessId];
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
    const items = db.all(`SELECT q.*, u.full_name AS created_by_name FROM quotations q LEFT JOIN users u ON u.id = q.created_by WHERE ${where.join(' AND ')} ORDER BY q.id DESC LIMIT ? OFFSET ?`, ...args, limit, offset);
    const total = db.get(`SELECT COUNT(*) AS cnt FROM quotations q WHERE ${where.join(' AND ')}`, ...args)?.cnt ?? 0;
    return { items, total };
}
function updateQuotationStatus(db, actor, businessId, quotationId, status) {
    db.run(`UPDATE quotations SET status = ?, updated_at = ? WHERE id = ? AND business_id = ?`, status, new Date().toISOString(), quotationId, businessId);
    (0, helpers_1.writeAuditLog)(db, {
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
//# sourceMappingURL=salesRepo.js.map