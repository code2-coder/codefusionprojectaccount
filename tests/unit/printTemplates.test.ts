import { describe, expect, it } from 'vitest';
import type { BusinessProfile, DocumentTemplateRecord } from '../../electron/shared/types';
import { buildDefaultTemplateConfig } from '../../database/seed';
import {
  buildGenericDocumentHtml,
  buildSaleInvoiceHtml,
  getPrintPageOptions,
  type PrintableSaleData,
} from '../../src/utils/printTemplates';

const business: BusinessProfile = {
  id: 1,
  name: 'STAR INFO',
  ownerName: 'Business Owner',
  phone: '020 1234 5678',
  email: 'billing@example.test',
  alternatePhone: '',
  website: '',
  address: '7 Market Road',
  city: 'Pune',
  state: 'Maharashtra',
  country: 'India',
  pincode: '411002',
  gstEnabled: false,
  gstPriceMode: 'exclusive',
  gstin: '',
  pan: '',
  registrationDetails: '',
  bankName: '',
  bankAccountName: '',
  bankAccountNumber: '',
  bankIfscCode: '',
  bankBranch: '',
  bankAccountType: '',
  bankUpiId: '',
  bankQrCodeDataUri: '',
  logoPath: '',
  currency: 'INR',
  financialYearStart: '2026-04-01',
  financialYearEnd: '2027-03-31',
  invoicePrefix: 'INV-',
  invoiceStartNumber: 1,
  defaultPaymentMethod: 'cash',
  defaultInvoiceFormat: 'A4',
  defaultInvoiceTitle: 'CASH BILL',
  taxFreeMode: true,
  allowNegativeStock: false,
  autoRoundOff: true,
  dateFormat: 'DD-MMM-YYYY',
  timeFormat: '12h',
  autoLockMinutes: 15,
  backupSchedule: 'daily',
  backupDirectory: '',
  backupRetentionDays: 30,
  termsAndConditions: '',
  thankYouMessage: '',
  activeBranchId: 1,
  isSetupComplete: true,
};

const sale: PrintableSaleData = {
  invoice_number: 'INV-1001',
  invoice_title: 'CASH BILL',
  sale_date: '2026-11-30T12:00:00.000Z',
  customer_name: 'Acme <Retail>',
  customer_phone: '9876543210',
  customer_email: 'buyer@example.test',
  customer_code: 'CUS-001',
  customer_address: '12 Market Road & Lane, Pune, Maharashtra',
  subtotal_paise: 125000,
  overall_discount_paise: 0,
  round_off_paise: 0,
  total_paise: 125000,
  paid_paise: 125000,
  balance_paise: 0,
  payment_method: 'cash',
  status: 'completed',
  items: [
    {
      product_name: 'Retail Item',
      description: 'Detailed item description',
      sku: 'SKU-01',
      unit_name: 'pcs',
      quantity_milli: 1000,
      rate_paise: 125000,
      discount_paise: 0,
      line_total_paise: 125000,
    },
  ],
};

describe('Cash bill print template', () => {
  it('prints business and saved customer details without introducing GST fields', () => {
    const html = buildSaleInvoiceHtml({ sale, business, logoDataUri: '' });

    expect(html).toContain('STAR INFO');
    expect(html).toContain('billing@example.test');
    expect(html).toContain('Acme &lt;Retail&gt;');
    expect(html).toContain('12 Market Road &amp; Lane, Pune, Maharashtra');
    expect(html).toContain('buyer@example.test');
    expect(html).toContain('CUS-001');
    expect(html).not.toMatch(/GSTIN|CGST|SGST/);
  });

  it('prints configured bank transfer and UPI QR payment details', () => {
    const bankBusiness: BusinessProfile = {
      ...business,
      bankName: 'State Bank of India',
      bankAccountName: 'OnClick',
      bankAccountNumber: 'XXXX XXXX 1234',
      bankIfscCode: 'SBIN0001234',
      bankBranch: 'Pune Main Branch',
      bankAccountType: 'Current Account',
      bankUpiId: 'codefusion@okaxis',
      bankQrCodeDataUri: 'data:image/png;base64,QUJD',
      termsAndConditions: 'Goods once sold will be exchanged within 7 days with original bill only.',
    };
    const previewSale: PrintableSaleData = {
      ...sale,
      invoice_snapshot: { seller: { bankName: 'Historical Bank' } },
    };
    const html = buildSaleInvoiceHtml({
      sale: previewSale,
      business: bankBusiness,
      logoDataUri: '',
      useTemplateConfigForPreview: true,
    });

    expect(html).toContain('Bank Details');
    expect(html).not.toContain('Branch:</strong>');
    expect(html).not.toContain('Account Type:</strong>');
    expect(html).toContain('.bank-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 2px 10px; }');
    expect(html).toContain('UPI Payment');
    expect(html).toContain('codefusion@okaxis');
    expect(html).toContain('Scan to pay');
    expect(html).toContain('data:image/png;base64,QUJD');
    expect(html).not.toContain('Historical Bank');
    expect(html.indexOf('Terms:')).toBeLessThan(html.indexOf('Bank Details'));
    expect(html).not.toMatch(/\.bank-payment\s*\{[^}]*background:/);

    const savedInvoiceHtml = buildSaleInvoiceHtml({
      sale: { ...sale, invoice_snapshot: { seller: { bankAccountType: 'Current Account' } } },
      business: bankBusiness,
      logoDataUri: '',
    });
    expect(savedInvoiceHtml).toContain('Account Holder:</strong> <span>OnClick');
    expect(savedInvoiceHtml).toContain('Bank Name:</strong> <span>State Bank of India');
    expect(savedInvoiceHtml).toContain('Account Number:</strong> <span>XXXX XXXX 1234');
    expect(savedInvoiceHtml).toContain('IFSC Code:</strong> <span>SBIN0001234');
    expect(savedInvoiceHtml).toContain('UPI ID:</strong> <span>codefusion@okaxis');
  });

  it('renders bordered professional invoice details without a computer-generated notice', () => {
    const bankBusiness: BusinessProfile = {
      ...business,
      bankAccountName: 'Demo Account Holder',
      bankName: 'Demo Bank',
      bankAccountNumber: '1234567890',
      bankIfscCode: 'DEMO0001234',
      bankUpiId: 'demo@upi',
    };
    const html = buildSaleInvoiceHtml({
      sale,
      business: bankBusiness,
      logoDataUri: '',
    });

    expect(html).toContain('tbody td { height: 38px; }');
    expect(html).toContain('border: 1px solid #111111');
    expect(html).toContain('Account Holder:</strong>');
    expect(html).toContain('Bank Name:</strong>');
    expect(html).toContain('Account Number:</strong>');
    expect(html).toContain('IFSC Code:</strong>');
    expect(html).toContain('UPI ID:</strong>');
    expect(html).not.toContain('This is a Computer Generated TAX INVOICE');
  });

  it('omits the default Main Store label from invoices but keeps custom branch details', () => {
    const defaultBranchHtml = buildSaleInvoiceHtml({
      sale: {
        ...sale,
        invoice_snapshot: { branch: { name: 'Main Store', address: '1 Market Road', phone: '02012345678' } },
      },
      business,
      logoDataUri: '',
    });
    expect(defaultBranchHtml).not.toContain('Main Store');
    expect(defaultBranchHtml).toContain('1 Market Road');
    expect(defaultBranchHtml).toContain('02012345678');

    const customBranchHtml = buildSaleInvoiceHtml({
      sale: { ...sale, invoice_snapshot: { branch: { name: 'Downtown Branch' } } },
      business,
      logoDataUri: '',
    });
    expect(customBranchHtml).toContain('Downtown Branch');
  });

  it('renders GST, HSN, bank and historical identity from the saved invoice snapshot', () => {
    const taxSale: PrintableSaleData = {
      ...sale,
      invoice_title: 'TAX INVOICE',
      subtotal_paise: 10000,
      taxable_paise: 10000,
      cgst_paise: 900,
      sgst_paise: 900,
      total_gst_paise: 1800,
      total_paise: 11800,
      invoice_snapshot: {
        seller: {
          name: 'Historical Seller',
          gstin: '27ABCDE1234F1Z5',
          bankName: 'Historical Bank',
          bankAccountNumber: '1234567890',
        },
        buyer: {
          name: 'Historical Buyer',
          gstin: '27FGHIJ5678K1Z2',
          address: 'Original Buyer Address',
          customerCode: 'OLD-CODE',
        },
        gstEnabled: true,
        supplyType: 'intrastate',
        placeOfSupply: 'Maharashtra',
        template: {
          paperSize: 'A4',
          config: {
            showHsnColumn: true,
            showTaxColumns: true,
            showTaxSummary: true,
            showBankDetails: true,
            showAmountInWords: true,
          },
        },
      },
      items: [{
        ...sale.items[0],
        hsn_sac: '123456',
        gst_rate_basis_points: 1800,
        taxable_paise: 10000,
        cgst_paise: 900,
        sgst_paise: 900,
        line_total_paise: 11800,
      }],
    };

    const html = buildSaleInvoiceHtml({ sale: taxSale, business, logoDataUri: '' });
    expect(html).toContain('Historical Seller');
    expect(html).toContain('Historical Buyer');
    expect(html).toContain('GSTIN: 27ABCDE1234F1Z5');
    expect(html).toContain('HSN/SAC');
    expect(html).toContain('123456');
    expect(html).toContain('CGST');
    expect(html).toContain('Historical Bank');
    expect(html).toContain('Rupees One Hundred Eighteen Only');
    expect(html).not.toContain('STAR INFO');
    expect(html).toContain('<body class="paper print-page mono a4">');
    expect(html).toContain('min-height: calc(297mm - 24mm)');
    expect(html).toContain('.a4 th, .a4 td { padding: 5px 4px; border: 1px solid #000000;');
    expect(html).toContain('.print-page table {\n      flex: 0 0 auto;\n      align-self: stretch;\n      width: 100%;\n      height: auto;');
    expect(html).toContain('class="item-description">Detailed item description</div>');
    expect(html).not.toContain('.a4 table { min-height:');
    expect(html).toContain('.mono .party-card { background: #FFFFFF; border-color: #000000; border-radius: 0; }');
  });
});

describe('Full-page quotation print template', () => {
  it('uses the default cash-bill template for legible 58mm printable documents', () => {
    const template: DocumentTemplateRecord = {
      id: 1,
      businessId: business.id,
      name: 'Thermal Cash Bill',
      docType: 'cash_bill',
      paperSize: '58mm',
      customWidthMm: 58,
      customHeightMm: 297,
      config: buildDefaultTemplateConfig({
        marginTopMm: 0,
        marginRightMm: 3,
        marginBottomMm: 0,
        marginLeftMm: 3,
        fontSizePx: 10,
      }),
      isDefault: true,
    };
    const html = buildGenericDocumentHtml({
      title: 'DAY BOOK',
      business,
      logoDataUri: '',
      headers: ['Date', 'Amount'],
      rows: [['2026-12-06', '₹500.00']],
      template,
    });

    expect(html).toContain('@page { size: 58mm 297mm; margin: 0mm 3mm 0mm 3mm; }');
    expect(html).toContain('<body class="thermal">');
    expect(html).toContain('td::before { content: attr(data-label);');
    expect(html).toContain('<td data-label="Date"><span class="cell-value">2026-12-06</span></td>');
    expect(getPrintPageOptions(template)).toEqual({
      paperSize: '58mm',
      customWidthMm: 58,
      customHeightMm: 297,
      orientation: 'portrait',
    });
  });

  it('uses a full-page monochrome A4 layout when requested', () => {
    const html = buildGenericDocumentHtml({
      title: 'QUOTATION / ESTIMATE',
      docNumber: 'QUO-00001',
      docDate: '01 Dec 2026',
      partyLabel: 'Customer',
      partyDetails: [
        'Asha Stores',
        'Customer Code: CUS-00001',
        'Phone: 9876543210',
        'Email: asha@example.test',
        'Address: 12 Market Road, Pune',
      ],
      business,
      logoDataUri: '',
      headers: ['Product', 'Qty', 'Rate', 'Amount'],
      rows: [['Retail Item', '2', '₹1,250.00', '₹2,500.00']],
      summaryLines: [{ label: 'Estimated Total', value: '₹2,500.00', bold: true }],
      documentType: 'quotation',
      validUntil: '31 Dec 2026',
      columnAlignments: ['left', 'center', 'right', 'right'],
      rowDescriptions: ['A service item description'],
      termsAndConditions: 'Prices are valid until the stated date.',
    });

    expect(html).toContain('@page { size: A4; margin: 6mm; }');
    expect(html).toContain('<body class="full-page quotation">');
    expect(html).toContain('min-height: calc(297mm - 12mm)');
    expect(html).toContain('.full-page th, .full-page td { border: 1px solid #000000;');
    expect(html).toContain('.full-page .party-box { border: 1px solid #000000; background: #FFFFFF; }');
    expect(html).toContain('<strong>Quotation No:</strong> QUO-00001');
    expect(html).toContain('<strong>Quote Date:</strong> 01 Dec 2026');
    expect(html).toContain('<strong>Valid Until:</strong> 31 Dec 2026');
    expect(html).toContain('<strong>Prepared For</strong>');
    expect(html).toContain('Customer Code: CUS-00001');
    expect(html).toContain('Email: asha@example.test');
    expect(html).toContain('Address: 12 Market Road, Pune');
    expect(html).toContain('<table class="items-table">');
    expect(html).toContain('.full-page table {\n      flex: 0 0 auto;\n      align-self: stretch;\n      width: 100%;\n      height: auto;');
    expect(html).toContain('.quotation .items-table td { padding: 8px; vertical-align: top; }');
    expect(html).toContain('<td data-label="Qty" style="text-align:center"><span class="cell-value">2</span></td>');
    expect(html).toContain('class="item-description">A service item description</div>');
    expect(html).not.toContain('.full-page table { flex:');
    expect(html).toContain('class="quote-terms"><strong>Terms &amp; Conditions</strong>Prices are valid until the stated date.');
    expect(html).toContain('QUOTATION / ESTIMATE');
    expect(html).toContain('₹2,500.00');
    expect(html).not.toContain('This is a Computer Generated TAX INVOICE');
    expect(html).not.toContain('Non-GST Billing &amp; Business Management Software');
    for (const header of ['Product', 'Qty', 'Rate', 'Amount']) {
      expect(html).toContain(`<th>${header}</th>`);
    }
  });

  it('uses A5 dimensions for compact receipt documents', () => {
    const html = buildGenericDocumentHtml({
      title: 'PAYMENT RECEIPT',
      business,
      logoDataUri: '',
      headers: ['Receipt', 'Amount'],
      rows: [['RCPT-00001', '₹500.00']],
      paperSize: 'A5',
    });

    expect(html).toContain('@page { size: A5; margin: 6mm; }');
    expect(html).toContain('min-height: calc(210mm - 12mm)');
    expect(html).not.toContain('min-height: 45mm');
  });

  it('prints an authorized signature for purchase voucher documents', () => {
    const html = buildGenericDocumentHtml({
      title: 'PURCHASE VOUCHER',
      partyLabel: 'Supplier',
      partyDetails: [
        'Supplier Name*: Demo Supplier',
        'Contact Person: Rahul',
        'Phone: 9876543210',
        'Email: supplier@example.test',
        'Address: 12 Market Road',
      ],
      business,
      logoDataUri: '',
      headers: ['Product', 'Qty', 'Amount'],
      rows: [['Product_1', '1', '₹150.00']],
      authorizedSignature: true,
    });

    expect(html).toContain('Supplier Name*: Demo Supplier');
    expect(html).toContain('Contact Person: Rahul');
    expect(html).toContain('Phone: 9876543210');
    expect(html).toContain('Email: supplier@example.test');
    expect(html).toContain('Address: 12 Market Road');
    expect(html).toContain('Authorized Signature:</strong> __________________');
  });
});
