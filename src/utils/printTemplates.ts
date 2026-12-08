import type { BusinessProfile, DocumentTemplateConfig, DocumentTemplateRecord, PaperSize } from '@shared/types';
import { formatCurrency, formatDateTimeIST, formatQuantity } from '@shared/calculations';

function esc(val: unknown): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function wordsBelowThousand(value: number): string {
  const ones = ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
  const teens = ['Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
  const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
  if (value < 10) return ones[value];
  if (value < 20) return teens[value - 10];
  if (value < 100) return `${tens[Math.floor(value / 10)]}${value % 10 ? ` ${ones[value % 10]}` : ''}`;
  return `${ones[Math.floor(value / 100)]} Hundred${value % 100 ? ` ${wordsBelowThousand(value % 100)}` : ''}`;
}

function numberToIndianWords(value: number): string {
  if (value === 0) return 'Zero';
  const groups: Array<[number, string]> = [
    [10000000, 'Crore'],
    [100000, 'Lakh'],
    [1000, 'Thousand'],
  ];
  let remainder = Math.floor(Math.abs(value));
  const parts: string[] = [];
  for (const [size, label] of groups) {
    const count = Math.floor(remainder / size);
    if (count > 0) {
      parts.push(`${numberToIndianWords(count)} ${label}`);
      remainder %= size;
    }
  }
  if (remainder > 0) parts.push(wordsBelowThousand(remainder));
  return parts.join(' ');
}

function formatAmountInWords(totalPaise: number): string {
  const amount = Math.max(0, Math.round(totalPaise));
  const rupees = Math.floor(amount / 100);
  const paise = amount % 100;
  return `Rupees ${numberToIndianWords(rupees)}${paise ? ` and ${numberToIndianWords(paise)} Paise` : ''} Only`;
}

export interface PrintableSaleData {
  invoice_number: string;
  invoice_title: string;
  sale_date: string;
  customer_name: string;
  customer_phone?: string;
  customer_email?: string;
  customer_code?: string;
  customer_address?: string;
  subtotal_paise: number;
  overall_discount_paise: number;
  round_off_paise: number;
  total_paise: number;
  paid_paise: number;
  balance_paise: number;
  payment_method: string;
  payment_reference?: string;
  due_date?: string | null;
  invoice_snapshot?: PrintableInvoiceSnapshot | null;
  taxable_paise?: number;
  shipping_charges_paise?: number;
  packaging_charges_paise?: number;
  other_charges_paise?: number;
  cgst_paise?: number;
  sgst_paise?: number;
  igst_paise?: number;
  total_gst_paise?: number;
  status: string;
  notes?: string;
  items: Array<{
    product_name: string;
    description?: string;
    sku?: string;
    unit_name?: string;
    quantity_milli: number;
    rate_paise: number;
    discount_paise: number;
    overall_discount_paise?: number;
    taxable_paise?: number;
    gst_rate_basis_points?: number;
    cgst_paise?: number;
    sgst_paise?: number;
    igst_paise?: number;
    hsn_sac?: string;
    line_total_paise: number;
  }>;
}

export interface PrintableInvoiceSnapshot {
  seller?: Partial<BusinessProfile>;
  buyer?: {
    name?: string;
    phone?: string;
    email?: string;
    gstin?: string;
    pan?: string;
    customerCode?: string;
    address?: string;
    state?: string;
    country?: string;
  };
  placeOfSupply?: string;
  supplyType?: 'intrastate' | 'interstate';
  gstEnabled?: boolean;
  branch?: { name?: string; address?: string; phone?: string } | null;
  template?: {
    paperSize?: DocumentTemplateRecord['paperSize'];
    customWidthMm?: number;
    customHeightMm?: number;
    config?: Partial<DocumentTemplateConfig>;
  };
}

export function getPrintPageOptions(template?: DocumentTemplateRecord | null) {
  return {
    paperSize: template?.paperSize ?? 'A4',
    customWidthMm: template?.customWidthMm,
    customHeightMm: template?.customHeightMm,
    orientation: template?.config.orientation ?? 'portrait',
  };
}

/**
 * Render a saved retail invoice or cash bill using its persisted business and customer details.
 * Preserves aspect ratio of uploaded OnClick / Business logo.
 */
export function buildSaleInvoiceHtml(params: {
  sale: PrintableSaleData;
  business: BusinessProfile;
  logoDataUri: string;
  template?: DocumentTemplateRecord | null;
  duplicateLabel?: string;
  useTemplateConfigForPreview?: boolean;
  useCurrentTemplate?: boolean;
}): string {
  const { sale, business, logoDataUri } = params;
  const snapshot = sale.invoice_snapshot;
  const snapshotSeller = snapshot?.seller;
  const useCurrentTemplate = params.useTemplateConfigForPreview || params.useCurrentTemplate;
  const currentBankDetails = {
    bankName: business.bankName,
    bankAccountName: business.bankAccountName,
    bankAccountNumber: business.bankAccountNumber,
    bankIfscCode: business.bankIfscCode,
    bankBranch: business.bankBranch,
    bankAccountType: business.bankAccountType,
    bankUpiId: business.bankUpiId,
    bankQrCodeDataUri: business.bankQrCodeDataUri,
  };
  const bankDetails = params.useTemplateConfigForPreview
    ? currentBankDetails
    : {
        bankName: snapshotSeller?.bankName?.trim() ? snapshotSeller.bankName : business.bankName,
        bankAccountName: snapshotSeller?.bankAccountName?.trim() ? snapshotSeller.bankAccountName : business.bankAccountName,
        bankAccountNumber: snapshotSeller?.bankAccountNumber?.trim() ? snapshotSeller.bankAccountNumber : business.bankAccountNumber,
        bankIfscCode: snapshotSeller?.bankIfscCode?.trim() ? snapshotSeller.bankIfscCode : business.bankIfscCode,
        bankBranch: snapshotSeller?.bankBranch?.trim() ? snapshotSeller.bankBranch : business.bankBranch,
        bankAccountType: snapshotSeller?.bankAccountType?.trim() ? snapshotSeller.bankAccountType : business.bankAccountType,
        bankUpiId: snapshotSeller?.bankUpiId?.trim() ? snapshotSeller.bankUpiId : business.bankUpiId,
        bankQrCodeDataUri: snapshotSeller?.bankQrCodeDataUri?.trim() ? snapshotSeller.bankQrCodeDataUri : business.bankQrCodeDataUri,
      };
  const invoiceBusiness: BusinessProfile = {
    ...business,
    ...(snapshot?.seller ?? {}),
    ...bankDetails,
  };
  const invoiceBuyer = snapshot?.buyer;
  const paper = useCurrentTemplate
    ? params.template?.paperSize ?? business.defaultInvoiceFormat ?? 'A4'
    : snapshot?.template?.paperSize ?? params.template?.paperSize ?? business.defaultInvoiceFormat ?? 'A4';
  const customWidthMm = useCurrentTemplate
    ? params.template?.customWidthMm ?? 80
    : snapshot?.template?.customWidthMm ?? params.template?.customWidthMm ?? 80;
  const customHeightMm = useCurrentTemplate
    ? params.template?.customHeightMm ?? 297
    : snapshot?.template?.customHeightMm ?? params.template?.customHeightMm ?? 297;
  const cfg: DocumentTemplateConfig = {
    ...{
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
    showSkuColumn: paper === 'A4',
    showUnitColumn: paper !== '58mm',
    showDiscountColumn: true,
    fontSizePx: paper === '58mm' ? 10 : paper === '80mm' ? 11 : 12,
    fontFamily: 'Arial, sans-serif',
    orientation: 'portrait' as const,
    marginTopMm: paper === '58mm' || paper === '80mm' ? 4 : 12,
    marginRightMm: paper === '58mm' || paper === '80mm' ? 4 : 12,
    marginBottomMm: paper === '58mm' || paper === '80mm' ? 4 : 12,
    marginLeftMm: paper === '58mm' || paper === '80mm' ? 4 : 12,
    headerText: '',
    footerText: '',
    termsAndConditions: business.termsAndConditions,
    thankYouMessage: business.thankYouMessage,
    showSignatureArea: paper === 'A4' || paper === 'A5',
    duplicateCopyLabel: params.duplicateLabel ?? '',
    },
    ...(params.template?.config ?? {}),
    ...(!useCurrentTemplate ? snapshot?.template?.config ?? {} : {}),
  };

  const isThermal = paper === '58mm' || paper === '80mm';
  const isA4 = paper === 'A4';
  const isPrintPage = !isThermal;
  const customPageWidthMm = cfg.orientation === 'landscape' ? customHeightMm : customWidthMm;
  const customPageHeightMm = cfg.orientation === 'landscape' ? customWidthMm : customHeightMm;
  const pageHeightMm = paper === 'A4'
    ? cfg.orientation === 'landscape' ? 210 : 297
    : paper === 'A5'
      ? cfg.orientation === 'landscape' ? 148 : 210
      : paper === 'custom'
        ? customPageHeightMm
        : 297;
  const pageWidth =
    paper === '58mm'
      ? '58mm'
      : paper === '80mm'
        ? '80mm'
        : paper === 'A5'
          ? cfg.orientation === 'landscape' ? '210mm' : '148mm'
          : paper === 'custom'
            ? `${customPageWidthMm}mm`
            : cfg.orientation === 'landscape' ? '297mm' : '210mm';
  const pageSize = paper === 'A4'
    ? `A4 ${cfg.orientation}`
    : paper === 'A5'
      ? `A5 ${cfg.orientation}`
      : paper === 'custom'
        ? `${customPageWidthMm}mm ${customPageHeightMm}mm`
        : `${paper} auto`;
  const fontFamily = String(cfg.fontFamily || 'Arial, sans-serif').replace(/[;{}]/g, '');

  const copyTag = params.duplicateLabel || cfg.duplicateCopyLabel;
  const fullAddr = [invoiceBusiness.address, invoiceBusiness.city, invoiceBusiness.state, invoiceBusiness.pincode].filter(Boolean).join(', ');
  const branchName = snapshot?.branch?.name?.trim();
  const branchDetails = [
    branchName && branchName.toLowerCase() !== 'main store' ? branchName : '',
    snapshot?.branch?.address,
    snapshot?.branch?.phone,
  ].filter(Boolean);
  const currency = invoiceBusiness.currency || 'INR';
  const gstEnabled = snapshot?.gstEnabled ?? invoiceBusiness.gstEnabled;
  const taxColumnsEnabled = gstEnabled && cfg.showTaxColumns;
  const customerName = invoiceBuyer?.name ?? sale.customer_name ?? 'Walk-in Customer';
  const customerPhone = invoiceBuyer?.phone ?? sale.customer_phone;
  const customerEmail = invoiceBuyer?.email ?? sale.customer_email;
  const customerAddress = invoiceBuyer?.address ?? sale.customer_address;
  const supplierName = invoiceBusiness.name || business.name;
  const bankTransferDetails = [
    { label: 'Account Holder', value: invoiceBusiness.bankAccountName },
    { label: 'Bank Name', value: invoiceBusiness.bankName },
    { label: 'Account Number', value: invoiceBusiness.bankAccountNumber },
    { label: 'IFSC Code', value: invoiceBusiness.bankIfscCode },
  ].filter((detail) => detail.value.trim());
  const bankQrCodeDataUri = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=\r\n]+$/i.test(invoiceBusiness.bankQrCodeDataUri)
    ? invoiceBusiness.bankQrCodeDataUri
    : '';
  const hasUpiDetails = Boolean(invoiceBusiness.bankUpiId || bankQrCodeDataUri);
  const hasBankPaymentDetails = bankTransferDetails.length > 0 || hasUpiDetails;
  const bankPaymentHtml = hasBankPaymentDetails
    ? `<section class="bank-payment">
        <h2 class="bank-payment-heading">Bank Details</h2>
        <div class="bank-payment-layout">
          <div class="bank-payment-info">
            ${bankTransferDetails.length > 0
              ? `<div class="bank-transfer">
                  <div class="bank-grid">${bankTransferDetails.map((detail) => `<div class="bank-detail"><strong>${esc(detail.label)}:</strong> <span>${esc(detail.value)}</span></div>`).join('')}</div>
                </div>`
              : ''}
            ${hasUpiDetails
              ? `<div class="upi-payment">
                  <div class="bank-section-title">UPI Payment</div>
                  ${invoiceBusiness.bankUpiId ? `<div class="upi-id"><strong>UPI ID:</strong> <span>${esc(invoiceBusiness.bankUpiId)}</span></div>` : ''}
                </div>`
              : ''}
          </div>
          ${bankQrCodeDataUri ? `<div class="bank-qr"><img src="${esc(bankQrCodeDataUri)}" alt="UPI payment QR code" /><span>Scan to pay</span></div>` : ''}
        </div>
      </section>`
    : '';
  const amountInWords = formatAmountInWords(sale.total_paise);

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${esc(sale.invoice_number)}</title>
  <style>
    @page { size: ${pageSize}; margin: ${cfg.marginTopMm}mm ${cfg.marginRightMm}mm ${cfg.marginBottomMm}mm ${cfg.marginLeftMm}mm; }
    * { box-sizing: border-box; }
    body {
      margin: ${isPrintPage ? '0' : '0 auto'};
      padding: ${isThermal ? '6px' : '0'};
      width: 100%;
      max-width: ${isA4 ? 'none' : pageWidth};
      background: #FFFFFF;
      color: #111111;
      font-family: ${fontFamily};
      font-size: ${cfg.fontSizePx}px;
      line-height: 1.4;
    }
    .center { text-align: center; }
    .right { text-align: right; }
    .muted { color: #555555; }
    .bold { font-weight: 700; }
    .item-description { margin-top: 3px; color: #555555; font-size: 10px; line-height: 1.35; white-space: pre-wrap; overflow-wrap: anywhere; }
    .logo {
      display: block;
      margin: 0 auto 6px;
      max-height: ${isThermal ? '48px' : '64px'};
      max-width: ${isThermal ? '140px' : '180px'};
      width: auto;
      height: auto;
      object-fit: contain;
    }
    .divider { border-top: 1px dashed #999999; margin: 8px 0; }
    .solid-divider { border-top: 1px solid #111111; margin: 8px 0; }
    .title-badge {
      display: inline-block;
      border: 1px solid #111111;
      padding: 2px 8px;
      font-weight: 700;
      letter-spacing: 0.06em;
      font-size: ${cfg.fontSizePx}px;
      margin: 4px 0;
    }
    .meta-grid {
      display: flex;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 4px 12px;
      margin: 6px 0;
    }
    table { width: 100%; border-collapse: collapse; margin: 6px 0; }
    th, td {
      padding: ${isThermal ? '3px 2px' : '6px 4px'};
      border: 1px solid #111111;
      text-align: left;
      vertical-align: top;
      font-size: ${isThermal ? Math.max(9, cfg.fontSizePx - 1) : cfg.fontSizePx}px;
    }
    th { background: #F1F5F9; border: 1px solid #111111; font-weight: 700; }
    tbody td { height: ${isThermal ? '34px' : '38px'}; }
    .totals { width: ${isThermal ? '100%' : '260px'}; margin-left: auto; margin-top: 6px; }
    .totals-row { display: flex; justify-content: space-between; padding: 2px 0; }
    .grand-total { border-top: 1px solid #111111; border-bottom: 1px solid #111111; font-weight: 700; font-size: ${cfg.fontSizePx + 2}px; padding: 4px 0; margin: 4px 0; }
    .void-stamp { border: 2px solid #991B1B; color: #991B1B; padding: 2px 8px; font-weight: 700; display: inline-block; margin-top: 4px; }
    .sig-row { display: flex; justify-content: space-between; margin-top: 28px; font-size: 11px; }
    .invoice-header { display: flex; justify-content: space-between; align-items: flex-start; gap: 18px; padding-bottom: 12px; border-bottom: 2px solid #172033; }
    .business-block { display: flex; align-items: flex-start; gap: 12px; min-width: 0; text-align: left; }
    .business-details { min-width: 0; overflow-wrap: anywhere; }
    .business-name { color: #172033; font-size: ${cfg.fontSizePx + 4}px; font-weight: 700; }
    .invoice-meta { min-width: 185px; text-align: right; }
    .invoice-title { color: #172033; font-size: ${cfg.fontSizePx + 4}px; font-weight: 800; letter-spacing: 0.06em; }
    .party-card { margin: 12px 0; padding: 10px 12px; border: 1px solid #DCE3EC; border-radius: 5px; background: #F8FAFC; text-align: left; overflow-wrap: anywhere; }
    .party-label { margin-bottom: 4px; color: #64748B; font-size: 9px; font-weight: 700; letter-spacing: 0.1em; text-transform: uppercase; }
    .party-name { color: #172033; font-weight: 700; }
    .party-detail { margin-top: 3px; color: #475569; }
    .paper { color: #172033; line-height: 1.45; }
    .paper .logo { margin: 0; }
    .paper th { background: #F1F5F9; }
    .paper th, .paper td { padding-top: 7px; padding-bottom: 7px; border-color: #DCE3EC; }
    .paper .grand-total { border-width: 2px; color: #172033; }
    .mono { color: #000000; background: #FFFFFF; }
    .mono .muted,
    .mono .business-name,
    .mono .invoice-title,
    .mono .party-label,
    .mono .party-detail,
    .mono .party-name,
    .mono .grand-total { color: #000000; }
    .mono .item-description { color: #000000; }
    .mono .invoice-header { border-color: #000000; }
    .mono .party-card { background: #FFFFFF; border-color: #000000; border-radius: 0; }
    .mono th, .mono td { border-color: #000000; }
    .mono th { color: #000000; background: #FFFFFF; }
    .mono .grand-total { border-color: #000000; }
    .mono .words,
    .mono .tax-summary,
    .mono .divider,
    .mono .solid-divider { border-color: #000000; }
    .mono .void-stamp { color: #000000; border-color: #000000; }
    .print-page {
      display: flex;
      flex-direction: column;
      min-height: calc(${pageHeightMm}mm - ${cfg.marginTopMm + cfg.marginBottomMm}mm);
    }
    .print-page table {
      flex: 0 0 auto;
      align-self: stretch;
      width: 100%;
      height: auto;
    }
    .print-page tbody { display: table-row-group; }
    .print-page tr { height: auto; vertical-align: top; }
    .a4 {
      color: #000000;
      background: #FFFFFF;
    }
    .a4 table { border: 1px solid #000000; }
    .a4 th, .a4 td { padding: 5px 4px; border: 1px solid #000000; }
    .a4 .totals { width: 42%; max-width: 360px; }
    .a4 .grand-total { border-width: 2px; }
    .a4 .sig-row { margin-top: auto; padding-top: 14px; border-top: 1px solid #000000; }
    .thermal .invoice-header { display: block; padding-bottom: 8px; border-bottom: 1px dashed #000000; text-align: center; }
    .thermal .business-block { display: block; text-align: center; }
    .thermal .business-block .logo { margin: 0 auto 6px; }
    .thermal .invoice-meta { min-width: 0; margin-top: 6px; text-align: center; }
    .thermal .invoice-title { font-size: ${cfg.fontSizePx + 2}px; }
    .thermal .party-card { margin: 8px 0; padding: 6px 0; border: 0; border-top: 1px dashed #000000; border-bottom: 1px dashed #000000; border-radius: 0; background: #FFFFFF; }
    .thermal th { background: #FFFFFF; }
    thead { display: table-header-group; }
    tr { break-inside: avoid; page-break-inside: avoid; }
    .words { margin-top: 8px; padding: 6px 0; border-top: 1px solid #DCE3EC; font-size: ${Math.max(9, cfg.fontSizePx - 1)}px; }
    .tax-summary { margin-top: 6px; border-top: 1px solid #DCE3EC; padding-top: 4px; }
    .bank-payment { margin-top: 8px; padding: 6px 8px; border: 1px solid #000000; break-inside: avoid; page-break-inside: avoid; font-size: 9px; }
    .bank-payment-heading { margin: 0 0 4px; font-size: 9px; font-weight: 700; }
    .bank-payment-layout { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 10px; align-items: end; }
    .bank-section-title { margin: 0 0 3px; font-size: 9px; font-weight: 700; }
    .bank-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 2px 10px; }
    .bank-detail, .upi-id { overflow-wrap: anywhere; }
    .upi-payment { font-size: 9px; }
    .upi-payment { margin-top: 5px; }
    .bank-qr { display: flex; flex-direction: column; align-items: center; gap: 4px; }
    .bank-qr img { display: block; width: 64px; height: 64px; object-fit: contain; }
    .bank-qr span { font-size: 8px; }
    .thermal .bank-payment-layout { grid-template-columns: minmax(0, 1fr); gap: 6px; }
    .thermal .bank-qr { flex-direction: row; justify-content: flex-start; }
    .thermal .bank-qr img { width: 56px; height: 56px; }
    @media print { .party-card, th { print-color-adjust: exact; -webkit-print-color-adjust: exact; } }
  </style>
</head>
<body class="${isThermal ? 'thermal mono' : `paper print-page mono${isA4 ? ' a4' : ''}`}">
  <header class="invoice-header">
    <div class="business-block">
      ${cfg.showLogo && logoDataUri ? `<img class="logo" src="${logoDataUri}" alt="${esc(supplierName)}" />` : ''}
      <div class="business-details">
        ${cfg.headerText ? `<div class="muted">${esc(cfg.headerText)}</div>` : ''}
        ${cfg.showBusinessName ? `<div class="business-name">${esc(supplierName)}</div>` : ''}
        ${cfg.showBusinessAddress && fullAddr ? `<div class="muted">${esc(fullAddr)}</div>` : ''}
        ${cfg.showPhone && (invoiceBusiness.phone || invoiceBusiness.alternatePhone || invoiceBusiness.email) ? `<div class="muted">${esc([invoiceBusiness.phone, invoiceBusiness.alternatePhone, invoiceBusiness.email].filter(Boolean).join(' · '))}</div>` : ''}
        ${cfg.showWebsite && invoiceBusiness.website ? `<div class="muted">${esc(invoiceBusiness.website)}</div>` : ''}
        ${cfg.showBusinessTaxId && invoiceBusiness.gstin ? `<div class="muted">GSTIN: ${esc(invoiceBusiness.gstin)}</div>` : ''}
        ${cfg.showBusinessTaxId && invoiceBusiness.pan ? `<div class="muted">PAN: ${esc(invoiceBusiness.pan)}</div>` : ''}
        ${cfg.showPhone && invoiceBusiness.registrationDetails ? `<div class="muted">${esc(invoiceBusiness.registrationDetails)}</div>` : ''}
        ${branchDetails.length > 0 ? `<div class="muted">${esc(branchDetails.join(' · '))}</div>` : ''}
      </div>
    </div>
    <div class="invoice-meta">
      ${cfg.showInvoiceTitle ? `<div class="invoice-title">${esc(sale.invoice_title || 'CASH BILL')}</div>` : ''}
      ${cfg.showInvoiceNumber ? `<div><strong>Invoice:</strong> ${esc(sale.invoice_number)}</div>` : ''}
      <div><strong>Date:</strong> ${esc(formatDateTimeIST(sale.sale_date, { timeFormat: invoiceBusiness.timeFormat }))}</div>
      ${cfg.showPaymentDetails ? `<div><strong>Payment:</strong> ${esc(sale.payment_method.replace(/_/g, ' ').toUpperCase())}</div>` : ''}
      ${copyTag ? `<div class="muted">${esc(copyTag)}</div>` : ''}
      ${sale.status === 'voided' ? `<div><span class="void-stamp">VOIDED / CANCELLED</span></div>` : ''}
    </div>
  </header>

  ${
    cfg.showCustomerDetails
      ? `<section class="party-card">
          <div class="party-label">Bill To</div>
          <div class="party-name">${esc(customerName)}</div>
          ${customerAddress ? `<div class="party-detail">${esc(customerAddress)}</div>` : ''}
          ${[customerPhone, customerEmail].some(Boolean) ? `<div class="party-detail">${esc([customerPhone, customerEmail].filter(Boolean).join(' · '))}</div>` : ''}
          ${(invoiceBuyer?.customerCode ?? sale.customer_code) ? `<div class="party-detail">Customer ID: ${esc(invoiceBuyer?.customerCode ?? sale.customer_code)}</div>` : ''}
          ${cfg.showCustomerTaxId && invoiceBuyer?.gstin ? `<div class="party-detail">GSTIN: ${esc(invoiceBuyer.gstin)}</div>` : ''}
          ${cfg.showCustomerTaxId && invoiceBuyer?.pan ? `<div class="party-detail">PAN: ${esc(invoiceBuyer.pan)}</div>` : ''}
          ${snapshot?.placeOfSupply ? `<div class="party-detail">Place of Supply: ${esc(snapshot.placeOfSupply)} (${snapshot.supplyType === 'interstate' ? 'Interstate' : 'Intrastate'})</div>` : ''}
        </section>`
      : ''
  }

  <table>
    <thead>
      <tr>
        <th>Item</th>
        ${taxColumnsEnabled && cfg.showHsnColumn ? '<th>HSN/SAC</th>' : ''}
        ${cfg.showSkuColumn ? '<th>SKU</th>' : ''}
        <th class="right">Qty</th>
        ${cfg.showUnitColumn ? '<th>Unit</th>' : ''}
        <th class="right">Rate</th>
        ${cfg.showDiscountColumn ? '<th class="right">Disc</th>' : ''}
        ${taxColumnsEnabled ? '<th class="right">Taxable</th><th class="right">GST %</th><th class="right">Tax</th>' : ''}
        <th class="right">Amount</th>
      </tr>
    </thead>
    <tbody>
      ${sale.items
        .map(
          (item) => `<tr>
          <td>${esc(item.product_name)}${item.description ? `<div class="item-description">${esc(item.description)}</div>` : ''}</td>
          ${taxColumnsEnabled && cfg.showHsnColumn ? `<td>${esc(item.hsn_sac || '—')}</td>` : ''}
          ${cfg.showSkuColumn ? `<td>${esc(item.sku || '—')}</td>` : ''}
          <td class="right">${esc(formatQuantity(item.quantity_milli))}</td>
          ${cfg.showUnitColumn ? `<td>${esc(item.unit_name || 'pcs')}</td>` : ''}
          <td class="right">${esc(formatCurrency(item.rate_paise, currency))}</td>
          ${cfg.showDiscountColumn ? `<td class="right">${(item.discount_paise + (item.overall_discount_paise ?? 0)) > 0 ? esc(formatCurrency(item.discount_paise + (item.overall_discount_paise ?? 0), currency)) : '—'}</td>` : ''}
          ${taxColumnsEnabled ? `<td class="right">${esc(formatCurrency(item.taxable_paise ?? item.line_total_paise, currency))}</td><td class="right">${esc(((item.gst_rate_basis_points ?? 0) / 100).toFixed(2))}%</td><td class="right">${esc(formatCurrency((item.cgst_paise ?? 0) + (item.sgst_paise ?? 0) + (item.igst_paise ?? 0), currency))}</td>` : ''}
          <td class="right bold">${esc(formatCurrency(item.line_total_paise, currency))}</td>
        </tr>`
        )
        .join('')}
    </tbody>
  </table>

  <div class="totals">
    <div class="totals-row"><span>Subtotal</span><span>${esc(formatCurrency(sale.subtotal_paise, currency))}</span></div>
    ${sale.overall_discount_paise > 0 ? `<div class="totals-row"><span>Discount</span><span>-${esc(formatCurrency(sale.overall_discount_paise, currency))}</span></div>` : ''}
    ${(sale.shipping_charges_paise ?? 0) > 0 ? `<div class="totals-row"><span>Shipping</span><span>${esc(formatCurrency(sale.shipping_charges_paise ?? 0, currency))}</span></div>` : ''}
    ${(sale.packaging_charges_paise ?? 0) > 0 ? `<div class="totals-row"><span>Packaging</span><span>${esc(formatCurrency(sale.packaging_charges_paise ?? 0, currency))}</span></div>` : ''}
    ${(sale.other_charges_paise ?? 0) > 0 ? `<div class="totals-row"><span>Other Charges</span><span>${esc(formatCurrency(sale.other_charges_paise ?? 0, currency))}</span></div>` : ''}
    ${gstEnabled && cfg.showTaxSummary ? `<div class="totals-row"><span>Taxable Value</span><span>${esc(formatCurrency(sale.taxable_paise ?? 0, currency))}</span></div>
      ${(sale.cgst_paise ?? 0) > 0 ? `<div class="totals-row"><span>CGST</span><span>${esc(formatCurrency(sale.cgst_paise ?? 0, currency))}</span></div>` : ''}
      ${(sale.sgst_paise ?? 0) > 0 ? `<div class="totals-row"><span>SGST</span><span>${esc(formatCurrency(sale.sgst_paise ?? 0, currency))}</span></div>` : ''}
      ${(sale.igst_paise ?? 0) > 0 ? `<div class="totals-row"><span>IGST</span><span>${esc(formatCurrency(sale.igst_paise ?? 0, currency))}</span></div>` : ''}` : ''}
    ${sale.round_off_paise !== 0 ? `<div class="totals-row"><span>Round Off</span><span>${sale.round_off_paise > 0 ? '+' : ''}${esc(formatCurrency(sale.round_off_paise, currency))}</span></div>` : ''}
    <div class="totals-row grand-total"><span>Grand Total</span><span>${esc(formatCurrency(sale.total_paise, currency))}</span></div>
    ${cfg.showPaymentDetails ? `<div class="totals-row"><span>Paid</span><span>${esc(formatCurrency(sale.paid_paise, currency))}</span></div>` : ''}
    ${sale.balance_paise > 0 ? `<div class="totals-row"><span>Balance Due</span><span class="bold">${esc(formatCurrency(sale.balance_paise, currency))}</span></div>` : ''}
  </div>

  ${cfg.showAmountInWords ? `<div class="words"><strong>Amount in words:</strong> ${esc(amountInWords)}</div>` : ''}
  ${cfg.showPaymentDetails && (sale.payment_reference || sale.due_date) ? `<div class="muted" style="margin-top:5px;">${sale.payment_reference ? `<strong>Payment Reference:</strong> ${esc(sale.payment_reference)} ` : ''}${sale.due_date ? `<strong>Due Date:</strong> ${esc(sale.due_date)}` : ''}</div>` : ''}
  ${sale.notes ? `<div class="divider"></div><div style="white-space:pre-wrap;"><strong>Notes:</strong> ${esc(sale.notes)}</div>` : ''}
  ${cfg.termsAndConditions ? `<div class="divider"></div><div class="muted" style="font-size:10px;white-space:pre-wrap;"><strong>Terms:</strong> ${esc(cfg.termsAndConditions)}</div>` : ''}
  ${cfg.showBankDetails ? bankPaymentHtml : ''}
  ${cfg.footerText ? `<div class="center muted" style="font-size:10px;margin-top:4px;">${esc(cfg.footerText)}</div>` : ''}
  ${cfg.thankYouMessage ? `<div class="center bold" style="margin-top:8px;">${esc(cfg.thankYouMessage)}</div>` : ''}

  ${
    cfg.showSignatureArea
      ? `<div class="sig-row">
          <div>Customer Signature</div>
          <div>For ${esc(supplierName)}<br/>Authorized Signatory</div>
        </div>`
      : ''
  }
</body>
</html>`;
}

/**
 * Render generic A4 document for Credit Notes, Debit Notes, Purchase Vouchers, Quotations, Statements, or Reports.
 */
export function buildGenericDocumentHtml(params: {
  title: string;
  docNumber?: string;
  docDate?: string;
  partyLabel?: string;
  partyDetails?: string[];
  business: BusinessProfile;
  logoDataUri: string;
  headers: string[];
  rows: string[][];
  rowDescriptions?: string[];
  columnAlignments?: Array<'left' | 'center' | 'right'>;
  summaryLines?: Array<{ label: string; value: string; bold?: boolean }>;
  notes?: string;
  documentType?: 'quotation';
  validUntil?: string;
  termsAndConditions?: string;
  fullPage?: boolean;
  paperSize?: PaperSize;
  template?: DocumentTemplateRecord | null;
  authorizedSignature?: boolean;
}): string {
  const { business, logoDataUri } = params;
  const fullAddr = [business.address, business.city, business.state, business.pincode].filter(Boolean).join(', ');
  const template = params.template;
  const config = template?.config;
  const paperSize = template?.paperSize ?? params.paperSize ?? 'A4';
  const isThermal = paperSize === '58mm' || paperSize === '80mm';
  const orientation = isThermal ? 'portrait' : config?.orientation ?? 'portrait';
  const fullPage = !isThermal && (params.fullPage ?? true);
  const basePageWidthMm = paperSize === '58mm' ? 58 : paperSize === '80mm' ? 80 : paperSize === 'custom' ? template?.customWidthMm ?? 80 : paperSize === 'A5' ? 148 : 210;
  const basePageHeightMm = paperSize === 'custom' ? template?.customHeightMm ?? 297 : paperSize === 'A5' ? 210 : 297;
  const pageWidthMm = isThermal ? basePageWidthMm : orientation === 'landscape' ? basePageHeightMm : basePageWidthMm;
  const pageHeightMm = isThermal ? 297 : orientation === 'landscape' ? basePageWidthMm : basePageHeightMm;
  const pageSize = isThermal
    ? `${pageWidthMm}mm 297mm`
    : paperSize === 'custom'
      ? `${pageWidthMm}mm ${pageHeightMm}mm`
      : `${paperSize}${orientation === 'landscape' ? ' landscape' : ''}`;
  const marginTopMm = config?.marginTopMm ?? 6;
  const marginRightMm = config?.marginRightMm ?? 6;
  const marginBottomMm = config?.marginBottomMm ?? 6;
  const marginLeftMm = config?.marginLeftMm ?? 6;
  const pageMargins = config
    ? `${marginTopMm}mm ${marginRightMm}mm ${marginBottomMm}mm ${marginLeftMm}mm`
    : '6mm';
  const secondaryTextColor = fullPage ? '#000000' : '#555555';
  const isQuotation = params.documentType === 'quotation';
  const fontSizePx = config?.fontSizePx ?? 12;
  const fontFamily = String(config?.fontFamily || '"Segoe UI", system-ui, sans-serif').replace(/[;{}]/g, '');
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>${esc(params.title)}</title>
  <style>
    @page { size: ${pageSize}; margin: ${pageMargins}; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: ${fontFamily}; color: #111111; background: #FFFFFF; font-size: ${fontSizePx}px; line-height: 1.45; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #111111; padding-bottom: 10px; margin-bottom: 12px; }
    .brand { display: flex; gap: 12px; align-items: center; }
    .logo { width: 56px; height: 56px; object-fit: contain; }
    .doc-box { text-align: right; }
    .doc-title { font-size: 16px; font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase; }
    .party-box { margin-bottom: 12px; padding: 8px 10px; border: 1px solid #000000; background: #FFFFFF; }
    table { width: 100%; border-collapse: collapse; margin-top: 8px; }
    th, td { border: 1px solid #000000; padding: 6px 8px; text-align: left; overflow-wrap: anywhere; }
    tbody td { height: 38px; }
    th { background: #FFFFFF; font-weight: 700; color: #111111; }
    .summary { width: 280px; margin-left: auto; margin-top: 12px; }
    .summary-row { display: flex; justify-content: space-between; padding: 3px 0; border-bottom: 1px solid #E5E7EB; }
    .summary-row.bold { font-weight: 700; border-bottom: 2px solid #111111; font-size: 13px; }
    .item-description { margin-top: 3px; color: #555555; font-size: 10px; line-height: 1.35; white-space: pre-wrap; overflow-wrap: anywhere; }
    .full-page { display: flex; flex-direction: column; min-height: calc(${pageHeightMm}mm - 12mm); color: #000000; background: #FFFFFF; }
    .full-page .header { border-color: #000000; }
    .full-page .party-box { border: 1px solid #000000; background: #FFFFFF; }
    .full-page table {
      flex: 0 0 auto;
      align-self: stretch;
      width: 100%;
      height: auto;
      margin-top: 0;
      border: 1px solid #000000;
    }
    .full-page tbody { display: table-row-group; }
    .full-page tr { height: auto; vertical-align: top; }
    .full-page th, .full-page td { border: 1px solid #000000; }
    .full-page th { color: #000000; background: #FFFFFF; }
    .full-page .item-description { color: #000000; }
    .full-page .summary-row,
    .full-page .summary-row.bold,
    .full-page .footer { color: #000000; border-color: #000000; }
    .full-page .footer { margin-top: auto; }
    .quotation .doc-title { font-size: 22px; letter-spacing: 0.06em; }
    .quotation .doc-box > div:not(:first-child) { margin-top: 4px; }
    .quotation .party-box { margin-bottom: 16px; padding: 10px 12px; }
    .quotation .party-box > strong { display: block; margin-bottom: 4px; font-size: 10px; letter-spacing: 0.08em; text-transform: uppercase; }
    .quotation .items-table { margin-top: 0; }
    .quotation .items-table th { padding: 9px 8px; font-size: 10px; letter-spacing: 0.04em; text-transform: uppercase; }
    .quotation .items-table td { padding: 8px; vertical-align: top; }
    .quotation .items-table tr { break-inside: avoid; page-break-inside: avoid; }
    .quotation .summary { border: 1px solid #000000; padding: 8px 12px; }
    .quotation .summary-row { border-bottom-color: #000000; }
    .quotation .summary-row.bold { border-bottom: 0; font-size: 16px; }
    .quotation .quote-notes,
    .quotation .quote-terms { margin-top: 14px; padding-top: 8px; border-top: 1px solid #000000; white-space: pre-wrap; overflow-wrap: anywhere; }
    .quotation .quote-notes strong,
    .quotation .quote-terms strong { display: block; margin-bottom: 4px; font-size: 10px; letter-spacing: 0.06em; text-transform: uppercase; }
    .generic-bank-details { margin-top: 12px; padding: 6px 8px; border: 1px solid #000000; font-size: 9px; }
    .generic-bank-details strong { font-size: 9px; }
    .generic-bank-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 2px 10px; }
    .thermal { color: #000000; font-size: ${fontSizePx}px; }
    .thermal .header { display: block; padding-bottom: 6px; margin-bottom: 8px; text-align: center; }
    .thermal .brand { display: block; }
    .thermal .logo { width: 40px; height: 40px; }
    .thermal .doc-box { margin-top: 5px; text-align: left; }
    .thermal .doc-title { font-size: ${fontSizePx + 2}px; }
    .thermal .party-box { margin-bottom: 8px; padding: 5px; }
    .thermal table { display: block; margin-top: 4px; }
    .thermal thead { display: none; }
    .thermal tbody, .thermal tbody tr { display: block; width: 100%; }
    .thermal tbody tr { padding: 4px 0; border-bottom: 1px dashed #000000; break-inside: avoid; page-break-inside: avoid; }
    .thermal tbody td { display: grid; grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.1fr); gap: 3px; width: 100%; height: auto; padding: 2px 0; border: 0; }
    .thermal tbody td::before { content: attr(data-label); font-weight: 700; }
    .thermal tbody td .cell-value { overflow-wrap: anywhere; text-align: right; }
    .thermal tbody td .item-description { grid-column: 1 / -1; }
    .thermal .summary { width: 100%; margin-left: 0; }
    .thermal .generic-bank-grid { grid-template-columns: minmax(0, 1fr); }
  </style>
</head>
<body class="${[fullPage ? 'full-page' : '', isThermal ? 'thermal' : '', isQuotation ? 'quotation' : ''].filter(Boolean).join(' ')}">
  <div class="header">
    <div class="brand">
      ${logoDataUri && (config?.showLogo ?? true) ? `<img class="logo" src="${logoDataUri}" alt="${esc(business.name)}" />` : ''}
      <div>
        ${config?.headerText ? `<div>${esc(config.headerText)}</div>` : ''}
        ${(config?.showBusinessName ?? true) ? `<div style="font-size:15px;font-weight:700;">${esc(business.name)}</div>` : ''}
        ${(config?.showBusinessAddress ?? true) && fullAddr ? `<div style="color:${secondaryTextColor}">${esc(fullAddr)}</div>` : ''}
        ${(config?.showPhone ?? true) && (business.phone || business.email) ? `<div style="color:${secondaryTextColor}">${esc([business.phone, business.email].filter(Boolean).join(' | '))}</div>` : ''}
        ${(config?.showWebsite ?? true) && business.website ? `<div style="color:${secondaryTextColor}">${esc(business.website)}</div>` : ''}
        ${(config?.showBusinessTaxId ?? true) && business.gstin ? `<div style="color:${secondaryTextColor}">GSTIN: ${esc(business.gstin)}</div>` : ''}
        ${(config?.showBusinessTaxId ?? true) && business.pan ? `<div style="color:${secondaryTextColor}">PAN: ${esc(business.pan)}</div>` : ''}
      </div>
    </div>
    <div class="doc-box">
      ${(config?.showInvoiceTitle ?? true) ? `<div class="doc-title">${esc(params.title)}</div>` : ''}
      ${(config?.showInvoiceNumber ?? true) && params.docNumber ? `<div><strong>${isQuotation ? 'Quotation No:' : 'No:'}</strong> ${esc(params.docNumber)}</div>` : ''}
      ${params.docDate ? `<div><strong>${isQuotation ? 'Quote Date:' : 'Date:'}</strong> ${esc(params.docDate)}</div>` : ''}
      ${isQuotation && params.validUntil ? `<div><strong>Valid Until:</strong> ${esc(params.validUntil)}</div>` : ''}
    </div>
  </div>
  ${
    params.partyLabel && (config?.showCustomerDetails ?? true)
      ? `<div class="party-box">
          <strong>${esc(isQuotation ? 'Prepared For' : params.partyLabel)}</strong>
          ${(params.partyDetails ?? []).filter(Boolean).map((d) => `<div>${esc(d)}</div>`).join('')}
        </div>`
      : ''
  }
  <table${isQuotation ? ' class="items-table"' : ''}>
    <thead>
      <tr>${params.headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr>
    </thead>
    <tbody>
      ${params.rows.map((r, rowIndex) => `<tr>${r.map((cell, index) => {
        const alignment = params.columnAlignments?.[index];
        const description = index === 0 ? params.rowDescriptions?.[rowIndex] : '';
        return `<td data-label="${esc(params.headers[index] ?? '')}"${alignment && !isThermal ? ` style="text-align:${alignment}"` : ''}><span class="cell-value">${esc(cell)}</span>${description ? `<div class="item-description">${esc(description)}</div>` : ''}</td>`;
      }).join('')}</tr>`).join('')}
    </tbody>
  </table>
  ${
    params.summaryLines && params.summaryLines.length > 0
      ? `<div class="summary">${params.summaryLines
          .map(
            (s) =>
              `<div class="summary-row ${s.bold ? 'bold' : ''}"><span>${esc(s.label)}</span><span>${esc(s.value)}</span></div>`
          )
          .join('')}</div>`
      : ''
  }
  ${params.notes ? `<div${isQuotation ? ' class="quote-notes"' : ' style="white-space:pre-wrap;margin-top:12px;"'}><strong>Notes:</strong>${isQuotation ? '' : ' '}${esc(params.notes)}</div>` : ''}
  ${isQuotation && params.termsAndConditions ? `<div class="quote-terms"><strong>Terms &amp; Conditions</strong>${esc(params.termsAndConditions)}</div>` : ''}
  ${params.authorizedSignature && (config?.showSignatureArea ?? true) ? `<div style="margin-top:18px;text-align:right;font-size:11px;"><strong>Authorized Signature:</strong> __________________</div>` : ''}
  ${
    (config?.showBankDetails ?? true) && [business.bankAccountName, business.bankName, business.bankAccountNumber, business.bankIfscCode, business.bankUpiId].some(Boolean)
      ? `<div class="generic-bank-details">
          <strong>Bank Details</strong>
          <div class="generic-bank-grid">
            ${business.bankAccountName ? `<div><strong>Account Holder:</strong> ${esc(business.bankAccountName)}</div>` : ''}
            ${business.bankName ? `<div><strong>Bank Name:</strong> ${esc(business.bankName)}</div>` : ''}
            ${business.bankAccountNumber ? `<div><strong>Account Number:</strong> ${esc(business.bankAccountNumber)}</div>` : ''}
            ${business.bankIfscCode ? `<div><strong>IFSC Code:</strong> ${esc(business.bankIfscCode)}</div>` : ''}
            ${business.bankUpiId ? `<div><strong>UPI ID:</strong> ${esc(business.bankUpiId)}</div>` : ''}
          </div>
        </div>`
      : ''
  }
  ${config?.footerText ? `<div class="footer" style="margin-top:8px;text-align:center;">${esc(config.footerText)}</div>` : ''}
</body>
</html>`;
}
