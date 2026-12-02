import type { DbClient } from './connection';
import type { DocumentTemplateConfig } from '../electron/shared/types';
import { getIndianFinancialYear } from '../electron/shared/calculations';

export function buildDefaultTemplateConfig(overrides?: Partial<DocumentTemplateConfig>): DocumentTemplateConfig {
  return {
    showLogo: true,
    showBusinessName: true,
    showBusinessAddress: true,
    showPhone: true,
    showInvoiceTitle: true,
    showInvoiceNumber: true,
    showCustomerDetails: true,
    showBusinessTaxId: true,
    showCustomerTaxId: true,
    showWebsite: true,
    showHsnColumn: true,
    showTaxColumns: true,
    showTaxSummary: true,
    showPaymentDetails: true,
    showBankDetails: true,
    showAmountInWords: true,
    showSkuColumn: false,
    showUnitColumn: true,
    showDiscountColumn: true,
    fontSizePx: 12,
    fontFamily: 'Arial, sans-serif',
    orientation: 'portrait',
    marginTopMm: 6,
    marginRightMm: 6,
    marginBottomMm: 6,
    marginLeftMm: 6,
    headerText: '',
    footerText: 'Subject to local jurisdiction.',
    termsAndConditions: 'Goods once sold will be exchanged within 7 days with original bill only.',
    thankYouMessage: 'Thank you for your business!',
    showSignatureArea: true,
    duplicateCopyLabel: '',
    ...overrides,
  };
}

export function bootstrapBusinessDefaults(
  db: DbClient,
  businessId: number,
  options: {
    businessName: string;
    branchName?: string;
    invoicePrefix?: string;
    invoiceStartNumber?: number;
    backupDirectory?: string;
  }
): { branchId: number; walkInCustomerId: number; cashAccountId: number } {
  const now = new Date().toISOString();
  const fy = getIndianFinancialYear();
  const prefix = options.invoicePrefix || 'CFP-';
  const startNum = Math.max(1, options.invoiceStartNumber || 1);

  return db.transaction(() => {
    let branch = db.get<{ id: number }>(
      `SELECT id FROM branches WHERE business_id = ? AND is_default = 1`,
      businessId
    );
    if (!branch) {
      const brRes = db.run(
        `INSERT INTO branches (business_id, name, code, is_default, is_active, created_at, updated_at)
         VALUES (?, ?, 'MAIN', 1, 1, ?, ?)`,
        businessId,
        options.branchName || 'Main Store',
        now,
        now
      );
      branch = { id: brRes.lastInsertRowid };
    }

    db.run(
      `INSERT OR IGNORE INTO business_settings (
        business_id, business_name, currency, financial_year_start, financial_year_end,
        invoice_prefix, invoice_start_number, default_payment_method, default_invoice_format,
        default_invoice_title, tax_free_mode, allow_negative_stock, auto_round_off,
        backup_directory, updated_at
      ) VALUES (?, ?, 'INR', ?, ?, ?, ?, 'cash', 'A4', 'CASH BILL', 1, 0, 1, ?, ?)`,
      businessId,
      options.businessName,
      fy.startDate,
      fy.endDate,
      prefix,
      startNum,
      options.backupDirectory || '',
      now
    );

    const sequences: Array<[string, string, number, number]> = [
      ['sale', prefix, startNum, 5],
      ['quotation', 'QT-', 1, 5],
      ['purchase', 'PUR-', 1, 5],
      ['credit_note', 'CN-', 1, 5],
      ['debit_note', 'DN-', 1, 5],
      ['sales_return', 'SR-', 1, 5],
      ['purchase_return', 'PR-', 1, 5],
      ['expense', 'EXP-', 1, 5],
      ['stock_adjustment', 'ADJ-', 1, 5],
      ['held_bill', 'HOLD-', 1, 4],
    ];
    for (const [docType, docPrefix, nextNumber, padding] of sequences) {
      db.run(
        `INSERT OR IGNORE INTO invoice_sequences (business_id, doc_type, prefix, next_number, padding)
         VALUES (?, ?, ?, ?, ?)`,
        businessId,
        docType,
        docPrefix,
        nextNumber,
        padding
      );
    }

    const defaultUnits: Array<[string, string, number]> = [
      ['Pieces', 'pcs', 0],
      ['Kilogram', 'kg', 3],
      ['Gram', 'g', 0],
      ['Litre', 'L', 3],
      ['Millilitre', 'mL', 0],
      ['Box', 'box', 0],
      ['Dozen', 'doz', 0],
      ['Metre', 'm', 2],
      ['Pack', 'pkt', 0],
      ['Pair', 'pair', 0],
    ];
    for (const [name, shortName, decimals] of defaultUnits) {
      db.run(
        `INSERT OR IGNORE INTO units (business_id, name, short_name, decimal_places, is_active, created_at, updated_at)
         VALUES (?, ?, ?, ?, 1, ?, ?)`,
        businessId,
        name,
        shortName,
        decimals,
        now,
        now
      );
    }

    db.run(
      `INSERT OR IGNORE INTO categories (business_id, name, description, is_active, created_at, updated_at)
       VALUES (?, 'General', 'Default product category', 1, ?, ?)`,
      businessId,
      now,
      now
    );

    db.run(
      `INSERT OR IGNORE INTO brands (business_id, name, description, is_active, created_at, updated_at)
       VALUES (?, 'Generic', 'Default unbranded / house items', 1, ?, ?)`,
      businessId,
      now,
      now
    );

    let walkIn = db.get<{ id: number }>(
      `SELECT id FROM customers WHERE business_id = ? AND is_walk_in = 1`,
      businessId
    );
    if (!walkIn) {
      const custRes = db.run(
        `INSERT INTO customers (business_id, name, phone, email, address, opening_balance_paise, current_balance_paise, credit_limit_paise, notes, is_walk_in, is_active, created_at, updated_at)
         VALUES (?, 'Walk-in Customer', '', '', '', 0, 0, 0, 'Default counter walk-in customer', 1, 1, ?, ?)`,
        businessId,
        now,
        now
      );
      walkIn = { id: custRes.lastInsertRowid };
    }

    let cashAcc = db.get<{ id: number }>(
      `SELECT id FROM accounts WHERE business_id = ? AND account_type = 'cash' AND is_default = 1`,
      businessId
    );
    if (!cashAcc) {
      const cashRes = db.run(
        `INSERT INTO accounts (business_id, name, account_type, opening_balance_paise, current_balance_paise, is_default, is_active, created_at, updated_at)
         VALUES (?, 'Cash Counter', 'cash', 0, 0, 1, 1, ?, ?)`,
        businessId,
        now,
        now
      );
      cashAcc = { id: cashRes.lastInsertRowid };
      db.run(
        `INSERT INTO accounts (business_id, name, account_type, opening_balance_paise, current_balance_paise, is_default, is_active, created_at, updated_at)
         VALUES (?, 'Primary Bank', 'bank', 0, 0, 0, 1, ?, ?)`,
        businessId,
        now,
        now
      );
      db.run(
        `INSERT INTO accounts (business_id, name, account_type, opening_balance_paise, current_balance_paise, is_default, is_active, created_at, updated_at)
         VALUES (?, 'UPI Merchant', 'upi', 0, 0, 0, 1, ?, ?)`,
        businessId,
        now,
        now
      );
    }

    const expCats = [
      'Rent',
      'Electricity',
      'Internet',
      'Salary',
      'Transport',
      'Maintenance',
      'Packaging',
      'Marketing',
      'Other',
    ];
    for (const catName of expCats) {
      db.run(
        `INSERT OR IGNORE INTO expense_categories (business_id, name, is_system, is_active) VALUES (?, ?, 1, 1)`,
        businessId,
        catName
      );
    }

    const existingTpl = db.get<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM document_templates WHERE business_id = ?`,
      businessId
    );
    if ((existingTpl?.cnt ?? 0) === 0) {
      const templates: Array<{
        name: string;
        docType: string;
        paperSize: string;
        w: number;
        h: number;
        isDefault: number;
        cfg: DocumentTemplateConfig;
      }> = [
          {
            name: '80mm Standard Thermal Cash Bill',
            docType: 'cash_bill',
            paperSize: '80mm',
            w: 80,
            h: 297,
            isDefault: 0,
            cfg: buildDefaultTemplateConfig({ fontSizePx: 11, showSignatureArea: false, showSkuColumn: false }),
          },
          {
            name: '58mm Compact Thermal Receipt',
            docType: 'cash_bill',
            paperSize: '58mm',
            w: 58,
            h: 297,
            isDefault: 0,
            cfg: buildDefaultTemplateConfig({ fontSizePx: 10, marginLeftMm: 3, marginRightMm: 3, showSignatureArea: false, showUnitColumn: false }),
          },
          {
            name: 'A4 Retail Cash Bill',
            docType: 'cash_bill',
            paperSize: 'A4',
            w: 210,
            h: 297,
            isDefault: 1,
            cfg: buildDefaultTemplateConfig({ fontSizePx: 12, marginTopMm: 12, marginBottomMm: 12, marginLeftMm: 12, marginRightMm: 12, showSkuColumn: true }),
          },
          {
            name: 'A5 Half-Page Cash Bill',
            docType: 'cash_bill',
            paperSize: 'A5',
            w: 148,
            h: 210,
            isDefault: 0,
            cfg: buildDefaultTemplateConfig({ fontSizePx: 11, marginTopMm: 8, marginBottomMm: 8, marginLeftMm: 8, marginRightMm: 8 }),
          },
          {
            name: 'A4 Purchase Voucher',
            docType: 'purchase',
            paperSize: 'A4',
            w: 210,
            h: 297,
            isDefault: 1,
            cfg: buildDefaultTemplateConfig({ fontSizePx: 12, marginTopMm: 12, marginLeftMm: 12, marginRightMm: 12, termsAndConditions: '' }),
          },
          {
            name: 'A4 Credit Note',
            docType: 'credit_note',
            paperSize: 'A4',
            w: 210,
            h: 297,
            isDefault: 1,
            cfg: buildDefaultTemplateConfig({ fontSizePx: 12, marginTopMm: 12, marginLeftMm: 12, marginRightMm: 12 }),
          },
          {
            name: 'A4 Debit Note',
            docType: 'debit_note',
            paperSize: 'A4',
            w: 210,
            h: 297,
            isDefault: 1,
            cfg: buildDefaultTemplateConfig({ fontSizePx: 12, marginTopMm: 12, marginLeftMm: 12, marginRightMm: 12 }),
          },
          {
            name: 'A4 Quotation / Estimate',
            docType: 'quotation',
            paperSize: 'A4',
            w: 210,
            h: 297,
            isDefault: 1,
            cfg: buildDefaultTemplateConfig({ fontSizePx: 12, marginTopMm: 12, marginLeftMm: 12, marginRightMm: 12 }),
          },
        ];
      for (const tpl of templates) {
        db.run(
          `INSERT INTO document_templates (business_id, name, doc_type, paper_size, custom_width_mm, custom_height_mm, config_json, is_default, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          businessId,
          tpl.name,
          tpl.docType,
          tpl.paperSize,
          tpl.w,
          tpl.h,
          JSON.stringify(tpl.cfg),
          tpl.isDefault,
          now,
          now
        );
      }
    }

    return {
      branchId: branch.id,
      walkInCustomerId: walkIn.id,
      cashAccountId: cashAcc.id,
    };
  });
}
