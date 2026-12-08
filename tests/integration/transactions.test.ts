import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DbClient } from '../../database/connection';
import { runMigrations } from '../../database/migrations';
import * as authRepo from '../../database/repositories/authRepo';
import * as catalogRepo from '../../database/repositories/catalogRepo';
import * as salesRepo from '../../database/repositories/salesRepo';
import * as purchasesRepo from '../../database/repositories/purchasesRepo';
import * as returnsRepo from '../../database/repositories/returnsRepo';
import * as partiesFinanceRepo from '../../database/repositories/partiesFinanceRepo';
import * as reportsRepo from '../../database/repositories/reportsRepo';
import * as settingsBackupRepo from '../../database/repositories/settingsBackupRepo';
import type { UserSession } from '../../electron/shared/types';
import { toISTDateString } from '../../electron/shared/calculations';

describe('End-to-End Business Transactions & Accounting Integrity', () => {
  let tmpDir: string;
  let db: DbClient;
  let owner: UserSession;
  let businessId: number;

  beforeEach(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cfp-int-'));
    db = new DbClient(path.join(tmpDir, 'test.sqlite'));
    await runMigrations(db);
    const setup = authRepo.completeInitialSetup(db, {
      businessName: 'Fusion Test Mart',
      ownerName: 'Test Owner',
      phone: '9999999999',
      email: 'test@local',
      address: '123 Market Rd',
      city: 'Pune',
      state: 'MH',
      pincode: '411001',
      username: 'owner',
      password: 'password123',
      pin: '1234',
      recoveryQuestion: 'Pet name?',
      recoveryAnswer: 'Sheru',
    });
    owner = setup.session;
    businessId = setup.businessId;
  });

  afterEach(() => {
    db.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('updates product stock through an audited reconciliation', () => {
    const product = catalogRepo.createProduct(db, owner, {
      businessId,
      branchId: owner.branchId,
      name: 'Stock Edit Item',
      sku: 'STOCK-EDIT',
      purchasePricePaise: 5000,
      sellingPricePaise: 7500,
      openingStockMilli: 5000,
      warrantyMonths: 12,
      serviceDetails: 'Contact the authorized service center.',
    });

    const updated = catalogRepo.updateProduct(db, owner, {
      id: product.id,
      businessId,
      branchId: owner.branchId,
      name: product.name,
      sku: product.sku,
      barcode: product.barcode,
      categoryId: product.categoryId,
      brandId: product.brandId,
      unitId: product.unitId,
      purchasePricePaise: product.purchasePricePaise,
      sellingPricePaise: product.sellingPricePaise,
      wholesalePricePaise: product.wholesalePricePaise,
      openingStockMilli: 12000,
      minStockMilli: product.minStockMilli,
      description: product.description,
      imagePath: product.imagePath,
      warrantyMonths: 24,
      serviceDetails: 'On-site service available.',
      isActive: product.isActive,
    });

    expect(updated.currentStockMilli).toBe(12000);
    expect(updated.warrantyMonths).toBe(24);
    expect(updated.serviceDetails).toBe('On-site service available.');
    const movement = db.get<{ movement_type: string; qty_delta_milli: number }>(
      `SELECT movement_type, qty_delta_milli FROM stock_movements
       WHERE business_id = ? AND product_id = ? AND movement_type = 'reconciliation'
       ORDER BY id DESC LIMIT 1`,
      businessId,
      product.id
    );
    expect(movement).toMatchObject({
      movement_type: 'reconciliation',
      qty_delta_milli: 7000,
    });
  });

  it('creates indexed barcode products, validates format, and rejects duplicate assignments', () => {
    const product = catalogRepo.createProduct(db, owner, {
      businessId,
      branchId: owner.branchId,
      name: 'Barcode Item',
      sku: 'BARCODE-1',
      purchasePricePaise: 1000,
      sellingPricePaise: 1500,
    });

    expect(product.barcode).toMatch(/^\d{13}$/);
    expect(product.barcodeType).toBe('CODE128');
    expect(product.barcodeGeneratedAt).toBeTruthy();
    expect(catalogRepo.findProductByBarcodeOrSku(db, businessId, product.barcode)?.id).toBe(product.id);

    const anotherProduct = catalogRepo.createProduct(db, owner, {
      businessId,
      branchId: owner.branchId,
      name: 'Second Barcode Item',
      purchasePricePaise: 1000,
      sellingPricePaise: 1500,
    });
    expect(() => db.run('UPDATE products SET barcode = ? WHERE id = ?', product.barcode, anotherProduct.id))
      .toThrow('Barcode is already assigned');

    expect(() => catalogRepo.createProduct(db, owner, {
      businessId,
      branchId: owner.branchId,
      name: 'Duplicate Barcode Item',
      barcode: product.barcode,
      barcodeType: 'CODE128',
      purchasePricePaise: 1000,
      sellingPricePaise: 1500,
    })).toThrow('already assigned');

    expect(() => catalogRepo.createProduct(db, owner, {
      businessId,
      branchId: owner.branchId,
      name: 'Invalid EAN Item',
      barcode: '4006381333932',
      barcodeType: 'EAN13',
      purchasePricePaise: 1000,
      sellingPricePaise: 1500,
    })).toThrow('valid check digit');

    const eanProduct = catalogRepo.createProduct(db, owner, {
      businessId,
      branchId: owner.branchId,
      name: 'EAN-13 Item',
      barcode: '4006381333931',
      barcodeType: 'EAN13',
      purchasePricePaise: 1000,
      sellingPricePaise: 1500,
    });
    expect(eanProduct.barcodeType).toBe('EAN13');
    expect(eanProduct.barcode).toBe('4006381333931');
  });

  it('permanently deletes only products without stock or transaction history', () => {
    const unusedProduct = catalogRepo.createProduct(db, owner, {
      businessId,
      branchId: owner.branchId,
      name: 'Unused Product',
      purchasePricePaise: 1000,
      sellingPricePaise: 1500,
    });

    catalogRepo.deleteProduct(db, owner, businessId, unusedProduct.id);
    expect(() => catalogRepo.getProductById(db, businessId, unusedProduct.id)).toThrow('Product not found.');

    const productWithHistory = catalogRepo.createProduct(db, owner, {
      businessId,
      branchId: owner.branchId,
      name: 'Product With Stock History',
      purchasePricePaise: 1000,
      sellingPricePaise: 1500,
      openingStockMilli: 1000,
    });

    expect(() => catalogRepo.deleteProduct(db, owner, businessId, productWithHistory.id))
      .toThrow('cannot be permanently deleted');
    expect(catalogRepo.getProductById(db, businessId, productWithHistory.id).currentStockMilli).toBe(1000);
  });

  it('updates drafts in place and keeps completed invoices locked', () => {
    const product = catalogRepo.createProduct(db, owner, {
      businessId,
      branchId: owner.branchId,
      name: 'Draft Editing Item',
      sku: 'DRAFT-EDIT',
      purchasePricePaise: 4000,
      sellingPricePaise: 7500,
      description: 'Catalog default description',
      openingStockMilli: 5000,
    });
    const walkIn = db.get<{ id: number }>(
      `SELECT id FROM customers WHERE business_id = ? AND is_walk_in = 1`,
      businessId
    )!;
    const saleInput = {
      customerId: walkIn.id,
      customerName: 'Walk-in Customer',
      customerPhone: '',
      invoiceTitle: 'CASH BILL' as const,
      saleDate: new Date().toISOString(),
      items: [{
        productId: product.id,
        productName: product.name,
        description: 'Initial line description',
        sku: product.sku,
        barcode: product.barcode,
        unitName: 'pcs',
        quantityMilli: 1000,
        ratePaise: 7500,
        discountType: 'none' as const,
        discountValue: 0,
      }],
      overallDiscountType: 'none' as const,
      overallDiscountValue: 0,
      autoRoundOff: false,
      paidPaise: 0,
      paymentMethod: 'cash' as const,
      notes: '',
    };

    const draft = salesRepo.createSale(db, owner, {
      ...saleInput,
      businessId,
      branchId: owner.branchId,
      status: 'draft',
      idempotencyKey: 'draft-create-key',
    });
    const updatedDraft = salesRepo.updateDraftSale(db, owner, businessId, draft.id, {
      ...saleInput,
      idempotencyKey: 'draft-update-key',
      items: [{
        ...saleInput.items[0],
        description: 'Updated line description',
        quantityMilli: 2000,
      }],
    });

    expect(updatedDraft).toMatchObject({
      id: draft.id,
      invoice_number: draft.invoice_number,
      status: 'draft',
    });
    expect(updatedDraft.items[0].description).toBe('Updated line description');
    expect(db.get<{ count: number }>(
      `SELECT COUNT(*) AS count FROM stock_movements WHERE reference_type = 'sale' AND reference_id = ?`,
      draft.id
    )?.count).toBe(0);

    const clearedDescriptionDraft = salesRepo.updateDraftSale(db, owner, businessId, draft.id, {
      ...saleInput,
      idempotencyKey: 'draft-clear-description-key',
      items: [{
        ...saleInput.items[0],
        description: '',
        quantityMilli: 2000,
      }],
    });
    expect(clearedDescriptionDraft.items[0].description).toBe('');

    const completed = salesRepo.completeDraftSale(db, owner, {
      businessId,
      saleId: draft.id,
      paidPaise: clearedDescriptionDraft.total_paise,
      paymentMethod: 'cash',
      idempotencyKey: 'draft-finalize-key',
    });
    expect(completed.status).toBe('completed');
    expect(completed.invoice_number).not.toBe(draft.invoice_number);
    expect(completed.items[0].description).toBe('');
    expect(catalogRepo.getProductById(db, businessId, product.id).currentStockMilli).toBe(3000);
    expect(() => salesRepo.updateDraftSale(db, owner, businessId, draft.id, {
      ...saleInput,
      idempotencyKey: 'locked-sale-edit',
    })).toThrow('Only draft invoices can be edited.');
  });

  it('replaces a completed invoice atomically and preserves the voided original', () => {
    const product = catalogRepo.createProduct(db, owner, {
      businessId,
      branchId: owner.branchId,
      name: 'Invoice Correction Item',
      sku: 'INVOICE-CORRECTION',
      purchasePricePaise: 4000,
      sellingPricePaise: 7500,
      openingStockMilli: 5000,
    });
    const walkIn = db.get<{ id: number }>(
      `SELECT id FROM customers WHERE business_id = ? AND is_walk_in = 1`,
      businessId
    )!;
    const saleInput = {
      customerId: walkIn.id,
      customerName: 'Walk-in Customer',
      customerPhone: '',
      invoiceTitle: 'CASH BILL' as const,
      saleDate: new Date().toISOString(),
      items: [{
        productId: product.id,
        productName: product.name,
        description: '',
        sku: product.sku,
        barcode: product.barcode,
        unitName: 'pcs',
        quantityMilli: 1000,
        ratePaise: 7500,
        discountType: 'none' as const,
        discountValue: 0,
      }],
      overallDiscountType: 'none' as const,
      overallDiscountValue: 0,
      autoRoundOff: false,
      paidPaise: 7500,
      paymentMethod: 'cash' as const,
      notes: '',
    };
    const original = salesRepo.createSale(db, owner, {
      ...saleInput,
      businessId,
      branchId: owner.branchId,
      status: 'completed',
      idempotencyKey: 'invoice-correction-original',
    });

    expect(catalogRepo.getProductById(db, businessId, product.id).currentStockMilli).toBe(4000);
    expect(() => salesRepo.replaceCompletedSale(db, owner, businessId, original.id, {
      ...saleInput,
      items: [{ ...saleInput.items[0], quantityMilli: 6000 }],
      correctionReason: 'Quantity correction',
      idempotencyKey: 'invoice-correction-invalid',
    })).toThrow();
    expect(db.get<{ status: string }>(`SELECT status FROM sales WHERE id = ?`, original.id)?.status).toBe('completed');
    expect(catalogRepo.getProductById(db, businessId, product.id).currentStockMilli).toBe(4000);

    const replacement = salesRepo.replaceCompletedSale(db, owner, businessId, original.id, {
      ...saleInput,
      items: [{ ...saleInput.items[0], quantityMilli: 2000 }],
      paidPaise: 15000,
      correctionReason: 'Corrected quantity',
      idempotencyKey: 'invoice-correction-replacement',
    });
    expect(replacement).toMatchObject({
      status: 'completed',
      total_paise: 15000,
      paid_paise: 15000,
      balance_paise: 0,
    });
    expect(replacement.id).not.toBe(original.id);
    expect(db.get<{ status: string; void_reason: string }>(
      `SELECT status, void_reason FROM sales WHERE id = ?`,
      original.id
    )).toMatchObject({ status: 'voided', void_reason: 'Corrected quantity' });
    expect(catalogRepo.getProductById(db, businessId, product.id).currentStockMilli).toBe(3000);

    const retried = salesRepo.replaceCompletedSale(db, owner, businessId, original.id, {
      ...saleInput,
      items: [{ ...saleInput.items[0], quantityMilli: 2000 }],
      paidPaise: 15000,
      correctionReason: 'Corrected quantity',
      idempotencyKey: 'invoice-correction-replacement',
    });
    expect(retried.id).toBe(replacement.id);
    expect(catalogRepo.getProductById(db, businessId, product.id).currentStockMilli).toBe(3000);
  });

  it('executes Purchase -> Sale -> Credit Note -> Debit Note -> Customer/Supplier Payments -> Expense -> Day Book -> Profit Estimate', () => {
    // 1. Create Product with opening stock 10 pcs @ ₹100 purchase, ₹150 selling
    const product = catalogRepo.createProduct(db, owner, {
      businessId,
      branchId: owner.branchId,
      name: 'Cotton Shirt',
      sku: 'SHIRT-01',
      barcode: '8901234567890',
      purchasePricePaise: 10000,
      sellingPricePaise: 15000,
      openingStockMilli: 10000,
      minStockMilli: 2000,
    });
    expect(product.currentStockMilli).toBe(10000);

    // 2. Create Supplier and Customer
    const supplier = partiesFinanceRepo.saveSupplier(db, owner, {
      businessId,
      name: 'Metro Apparels',
      phone: '9888888888',
    });
    const customer = partiesFinanceRepo.saveCustomer(db, owner, {
      businessId,
      name: 'Amit Patel',
      phone: '9777777777',
      email: 'amit@example.test',
      customerCode: 'CUS-001',
      billingAddress: {
        line1: '12 Market Road',
        line2: '',
        landmark: '',
        area: 'Shukrawar Peth',
        city: 'Pune',
        district: '',
        state: 'Maharashtra',
        pincode: '411001',
        country: 'India',
      },
      creditLimitPaise: 500000,
    });

    // 3. Purchase 10 more pcs @ ₹120 + ₹200 freight (effective ₹140/pc -> WAC = (10*100 + 10*140)/20 = ₹120)
    const today = toISTDateString();
    const purchase = purchasesRepo.createPurchase(db, owner, {
      businessId,
      branchId: owner.branchId,
      supplierId: supplier.id,
      supplierName: supplier.name,
      supplierInvoiceNo: 'SUP-901',
      purchaseDate: `${today}T10:00:00.000Z`,
      items: [
        {
          productId: product.id,
          productName: product.name,
          unitName: 'pcs',
          quantityMilli: 10000,
          purchasePricePaise: 12000,
          discountPaise: 0,
        },
      ],
      discountPaise: 0,
      additionalExpensesPaise: 20000,
      paidPaise: 100000, // Pay ₹1,000, balance payable ₹400
      paymentMethod: 'cash',
      notes: 'Restock',
      status: 'confirmed',
      idempotencyKey: 'pur-key-1',
    });
    expect(Number(purchase.total_paise)).toBe(140000);
    expect(Number(purchase.balance_paise)).toBe(40000);

    const afterPur = catalogRepo.getProductById(db, businessId, product.id);
    expect(afterPur.currentStockMilli).toBe(20000);
    expect(afterPur.avgCostPaise).toBe(12000); // Verified Weighted Average Cost ₹120!

    // 4. Complete a partial-credit Sale of 5 pcs @ ₹150 = ₹750, paid ₹500 via UPI
    const sale = salesRepo.createSale(db, owner, {
      businessId,
      branchId: owner.branchId,
      customerId: customer.id,
      customerName: customer.name,
      customerPhone: customer.phone,
      invoiceTitle: 'CASH BILL',
      saleDate: `${today}T11:00:00.000Z`,
      items: [
        {
          productId: product.id,
          productName: product.name,
          sku: product.sku,
          barcode: product.barcode,
          unitName: 'pcs',
          quantityMilli: 5000,
          ratePaise: 15000,
          discountType: 'none',
          discountValue: 0,
        },
      ],
      overallDiscountType: 'none',
      overallDiscountValue: 0,
      autoRoundOff: true,
      paidPaise: 50000,
      paymentMethod: 'upi',
      notes: '',
      status: 'completed',
      idempotencyKey: 'sale-key-1',
    });
    expect(Number(sale.total_paise)).toBe(75000);
    expect(Number(sale.balance_paise)).toBe(25000);
    expect(sale.customer_email).toBe('amit@example.test');
    expect(sale.customer_code).toBe('CUS-001');
    expect(sale.customer_address).toBe('12 Market Road, Shukrawar Peth, Pune, Maharashtra, 411001, India');
    expect(Number(sale.total_cost_paise)).toBe(60000); // 5 * ₹120 WAC snapshot = ₹600
    expect(catalogRepo.getProductById(db, businessId, product.id).currentStockMilli).toBe(15000);

    // 5. Sales Return / Credit Note: return 2 pcs (1 restockable, wait -> let's return 2 restockable -> stock = 17, adjust balance ₹250 + refund)
    const saleItem = (sale as any).items[0];
    const cn = returnsRepo.createCreditNote(db, owner, {
      businessId,
      branchId: owner.branchId,
      saleId: Number(sale.id),
      creditNoteDate: `${today}T12:00:00.000Z`,
      reason: 'customer_return',
      notes: 'Size mismatch',
      refundAction: 'adjust_balance',
      refundMethod: 'cash',
      idempotencyKey: 'cn-key-1',
      items: [{ saleItemId: Number(saleItem.id), quantityMilli: 2000, isRestockable: true }],
    });
    expect(Number(cn.total_paise)).toBe(30000); // ₹300 credit
    expect(catalogRepo.getProductById(db, businessId, product.id).currentStockMilli).toBe(17000);

    // Non-restockable return must NOT increase stock, and returning > eligible must fail!
    expect(() =>
      returnsRepo.createCreditNote(db, owner, {
        businessId,
        branchId: owner.branchId,
        saleId: Number(sale.id),
        creditNoteDate: `${today}T12:15:00.000Z`,
        reason: 'damaged_product',
        notes: 'Too many',
        refundAction: 'refund',
        refundMethod: 'cash',
        idempotencyKey: 'cn-key-bad',
        items: [{ saleItemId: Number(saleItem.id), quantityMilli: 4000, isRestockable: false }],
      })
    ).toThrow(/exceeds eligible/);

    // Non-restockable 1 pc leaves stock at 17
    returnsRepo.createCreditNote(db, owner, {
      businessId,
      branchId: owner.branchId,
      saleId: Number(sale.id),
      creditNoteDate: `${today}T12:20:00.000Z`,
      reason: 'damaged_product',
      notes: 'Damaged piece',
      refundAction: 'refund',
      refundMethod: 'cash',
      idempotencyKey: 'cn-key-2',
      items: [{ saleItemId: Number(saleItem.id), quantityMilli: 1000, isRestockable: false }],
    });
    expect(catalogRepo.getProductById(db, businessId, product.id).currentStockMilli).toBe(17000);

    // 6. Purchase Return / Debit Note: return 2 pcs to supplier, adjust payable (₹280)
    const purItem = (purchase as any).items[0];
    const dn = returnsRepo.createDebitNote(db, owner, {
      businessId,
      branchId: owner.branchId,
      purchaseId: Number(purchase.id),
      debitNoteDate: `${today}T13:00:00.000Z`,
      reason: 'quality_issue',
      notes: 'Defective weave',
      settlementAction: 'adjust_payable',
      refundMethod: 'cash',
      idempotencyKey: 'dn-key-1',
      items: [{ purchaseItemId: Number(purItem.id), quantityMilli: 2000 }],
    });
    expect(Number(dn.total_paise)).toBe(24000);
    expect(catalogRepo.getProductById(db, businessId, product.id).currentStockMilli).toBe(15000);

    // 7. Pay Supplier remaining payable
    const supDetails = partiesFinanceRepo.getSupplierDetails(db, businessId, supplier.id);
    expect(supDetails.supplier.currentBalancePaise).toBe(16000); // 40000 - 24000
    partiesFinanceRepo.paySupplier(db, owner, {
      businessId,
      supplierId: supplier.id,
      paymentDate: `${today}T14:00:00.000Z`,
      amountPaise: 16000,
      paymentMethod: 'cash',
      idempotencyKey: 'sup-pay-1',
    });
    expect(partiesFinanceRepo.getSupplierDetails(db, businessId, supplier.id).supplier.currentBalancePaise).toBe(0);

    // 8. Record & Verify Expense + Stock Adjustment + Profit Estimate
    const expCats = partiesFinanceRepo.listExpenseCategories(db, businessId) as Array<{ id: number }>;
    partiesFinanceRepo.createExpense(db, owner, {
      businessId,
      branchId: owner.branchId,
      categoryId: expCats[0].id,
      expenseDate: `${today}T15:00:00.000Z`,
      amountPaise: 5000,
      paymentMethod: 'cash',
      description: 'Shop cleaning',
    });

    catalogRepo.createStockAdjustment(db, owner, {
      businessId,
      branchId: owner.branchId,
      adjustmentDate: `${today}T16:00:00.000Z`,
      reasonType: 'damaged',
      notes: 'Water damage 1 pc',
      items: [{ productId: product.id, quantityMilli: 1000 }],
    });
    expect(catalogRepo.getProductById(db, businessId, product.id).currentStockMilli).toBe(14000);

    // 9. Verify Dashboard & Financial Profit Estimate (WAC basis)
    const profitRep = reportsRepo.runReportQuery(db, {
      businessId,
      reportType: 'financial_profit_estimate',
      dateFrom: today,
      dateTo: today,
    });
    const netProfitRow = (profitRep.items as Array<{ metric: string; amount_paise: number }>).find(
      (r) => r.metric === 'Estimated Net Operating Profit'
    );
    // Sale ₹750 - Returns ₹450 = Net Rev ₹300; COGS 5*₹120=₹600 - Restocked 2*₹120=₹240 -> Net COGS ₹360; Gross -₹60; Exp ₹50 -> Net -₹110
    expect(netProfitRow?.amount_paise).toBe(-11000);

    const dayBook = partiesFinanceRepo.getDayBook(db, { businessId, dateFrom: today, dateTo: today });
    expect(dayBook.register.length).toBeGreaterThanOrEqual(5);
  });

  it('creates a GST invoice from trusted product rates and preserves immutable seller/customer snapshots', () => {
    settingsBackupRepo.updateBusinessSettings(db, owner, businessId, {
      gstEnabled: true,
      gstin: '27ABCDE1234F1Z5',
      state: 'Maharashtra',
      gstPriceMode: 'exclusive',
      bankName: 'Test Bank',
      bankAccountName: 'OnClick',
      bankAccountNumber: '1234567890',
      bankIfscCode: 'SBIN0001234',
      bankBranch: 'Pune Main Branch',
      bankAccountType: 'Current Account',
      bankUpiId: 'codefusion@okaxis',
      bankQrCodeDataUri: 'data:image/png;base64,QUJD',
    });
    const customer = partiesFinanceRepo.saveCustomer(db, owner, {
      businessId,
      name: 'GST Buyer',
      phone: '9876543210',
      email: 'buyer@example.test',
      customerType: 'business',
      gstin: '27FGHIJ5678K1Z2',
      billingAddress: {
        line1: '10 Original Road',
        line2: '',
        landmark: '',
        area: '',
        city: 'Pune',
        district: 'Pune',
        state: 'Maharashtra',
        country: 'India',
        pincode: '411001',
      },
    });
    const product = catalogRepo.createProduct(db, owner, {
      businessId,
      branchId: owner.branchId,
      name: 'Taxable Item',
      purchasePricePaise: 5000,
      sellingPricePaise: 10000,
      openingStockMilli: 1000,
      hsnSac: '123456',
      gstRateBasisPoints: 1800,
    });

    const sale = salesRepo.createSale(db, owner, {
      businessId,
      branchId: owner.branchId,
      customerId: customer.id,
      customerName: customer.name,
      customerPhone: customer.phone,
      invoiceTitle: 'TAX INVOICE',
      saleDate: `${toISTDateString()}T11:00:00.000Z`,
      items: [{
        productId: product.id,
        productName: product.name,
        sku: product.sku,
        barcode: product.barcode,
        unitName: 'pcs',
        quantityMilli: 1000,
        ratePaise: 10000,
        discountType: 'none',
        discountValue: 0,
      }],
      overallDiscountType: 'none',
      overallDiscountValue: 0,
      autoRoundOff: false,
      paidPaise: 11800,
      paymentMethod: 'upi',
      paymentReference: 'UPI-TEST-1',
      notes: '',
      status: 'completed',
      idempotencyKey: 'gst-sale-key-1',
    });

    expect(Number(sale.total_paise)).toBe(11800);
    expect(Number(sale.cgst_paise)).toBe(900);
    expect(Number(sale.sgst_paise)).toBe(900);
    expect(Number(sale.igst_paise)).toBe(0);
    expect(sale.payment_reference).toBe('UPI-TEST-1');
    expect((sale.invoice_snapshot as any).seller.name).toBe('Fusion Test Mart');
    expect((sale.invoice_snapshot as any).seller.bankAccountType).toBe('Current Account');
    expect((sale.invoice_snapshot as any).seller.bankQrCodeDataUri).toBe('data:image/png;base64,QUJD');
    expect((sale.invoice_snapshot as any).buyer.address).toContain('10 Original Road');
    expect((sale as any).items[0].hsn_sac).toBe('123456');
    expect(Number((sale as any).items[0].gst_rate_basis_points)).toBe(1800);

    settingsBackupRepo.updateBusinessSettings(db, owner, businessId, { name: 'Renamed Shop' });
    partiesFinanceRepo.saveCustomer(db, owner, {
      id: customer.id,
      businessId,
      name: customer.name,
      phone: customer.phone,
      email: 'changed@example.test',
      billingAddress: { ...customer.billingAddress, line1: '20 Changed Road' },
    });
    const reprinted = salesRepo.getSaleById(db, businessId, Number(sale.id));
    expect((reprinted.invoice_snapshot as any).seller.name).toBe('Fusion Test Mart');
    expect((reprinted.invoice_snapshot as any).buyer.email).toBe('buyer@example.test');
    expect((reprinted.invoice_snapshot as any).buyer.address).toContain('10 Original Road');

    const report = reportsRepo.runReportQuery(db, {
      businessId,
      reportType: 'financial_profit_estimate',
      dateFrom: toISTDateString(),
      dateTo: toISTDateString(),
    });
    const reportItems = report.items as Array<{ metric: string; amount_paise: number }>;
    expect(reportItems.find((item) => item.metric === 'Gross Sales (incl. GST)')?.amount_paise).toBe(11800);
    expect(reportItems.find((item) => item.metric === 'Less: GST Collected')?.amount_paise).toBe(-1800);
    expect(reportItems.find((item) => item.metric === 'Net Sales Revenue (excl. GST)')?.amount_paise).toBe(10000);
    const dashboard = reportsRepo.getDashboardMetrics(db, {
      businessId,
      dateFrom: toISTDateString(),
      dateTo: toISTDateString(),
    });
    expect(dashboard.cards.monthlyRevenuePaise).toBe(10000);
    expect(dashboard.charts.topProductsChart[0].revenue_paise).toBe(10000);

    returnsRepo.createCreditNote(db, owner, {
      businessId,
      branchId: owner.branchId,
      saleId: Number(sale.id),
      creditNoteDate: `${toISTDateString()}T12:00:00.000Z`,
      reason: 'customer_return',
      notes: 'GST report regression',
      refundAction: 'refund',
      refundMethod: 'cash',
      idempotencyKey: 'gst-credit-note-key',
      items: [{ saleItemId: Number((sale as any).items[0].id), quantityMilli: 1000, isRestockable: true }],
    });
    const returnedDashboard = reportsRepo.getDashboardMetrics(db, {
      businessId,
      dateFrom: toISTDateString(),
      dateTo: toISTDateString(),
    });
    expect(returnedDashboard.cards.monthlyRevenuePaise).toBe(0);

    db.run(`UPDATE sales SET invoice_snapshot_json = '{}' WHERE id = ?`, Number(sale.id));
    const legacyInvoice = salesRepo.getSaleById(db, businessId, Number(sale.id));
    expect(legacyInvoice.customer_email).toBe('');
    expect(legacyInvoice.customer_address).toBe('');
    expect(legacyInvoice.invoice_snapshot).toBeNull();
  });
});
