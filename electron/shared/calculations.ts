import type { DiscountType } from './types';

/**
 * Convert a decimal rupee amount (number or string) to integer paise safely.
 */
export function toPaise(amount: number | string): number {
  if (typeof amount === 'number') {
    if (!Number.isFinite(amount)) return 0;
    return Math.round(amount * 100);
  }
  const cleaned = amount.replace(/[₹,\s]/g, '').trim();
  if (!cleaned) return 0;
  const parsed = Number(cleaned);
  if (!Number.isFinite(parsed)) return 0;
  return Math.round(parsed * 100);
}

/**
 * Convert integer paise to decimal rupees.
 */
export function fromPaise(paise: number): number {
  return Math.round(paise) / 100;
}

const INDIAN_STATE_CODES: Record<string, string> = {
  '01': 'JAMMU AND KASHMIR',
  '02': 'HIMACHAL PRADESH',
  '03': 'PUNJAB',
  '04': 'CHANDIGARH',
  '05': 'UTTARAKHAND',
  '06': 'HARYANA',
  '07': 'DELHI',
  '08': 'RAJASTHAN',
  '09': 'UTTAR PRADESH',
  '10': 'BIHAR',
  '11': 'SIKKIM',
  '12': 'ARUNACHAL PRADESH',
  '13': 'NAGALAND',
  '14': 'MANIPUR',
  '15': 'MIZORAM',
  '16': 'TRIPURA',
  '17': 'MEGHALAYA',
  '18': 'ASSAM',
  '19': 'WEST BENGAL',
  '20': 'JHARKHAND',
  '21': 'ODISHA',
  '22': 'CHHATTISGARH',
  '23': 'MADHYA PRADESH',
  '24': 'GUJARAT',
  '25': 'DAMAN AND DIU',
  '26': 'DADRA AND NAGAR HAVELI AND DAMAN AND DIU',
  '27': 'MAHARASHTRA',
  '28': 'ANDHRA PRADESH',
  '29': 'KARNATAKA',
  '30': 'GOA',
  '31': 'LAKSHADWEEP',
  '32': 'KERALA',
  '33': 'TAMIL NADU',
  '34': 'PUDUCHERRY',
  '35': 'ANDAMAN AND NICOBAR ISLANDS',
  '36': 'TELANGANA',
  '37': 'ANDHRA PRADESH',
  '38': 'LADAKH',
};

const INDIAN_STATE_ABBREVIATIONS: Record<string, string> = {
  JK: '01', HP: '02', PB: '03', CH: '04', UK: '05', UA: '05', HR: '06', DL: '07',
  RJ: '08', UP: '09', BR: '10', SK: '11', AR: '12', NL: '13', MN: '14', MZ: '15',
  TR: '16', ML: '17', AS: '18', WB: '19', JH: '20', OR: '21', OD: '21', CG: '22',
  MP: '23', GJ: '24', DD: '25', DN: '26', DH: '26', MH: '27', AP: '37', KA: '29',
  GA: '30', LD: '31', KL: '32', TN: '33', PY: '34', AN: '35', TS: '36', TG: '36',
  LA: '38',
};

export function resolveIndianStateCode(stateOrGstin: string): string | null {
  const value = stateOrGstin.trim().toUpperCase();
  const gstinMatch = value.match(/^(\d{2})[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/);
  if (gstinMatch) return gstinMatch[1];
  if (/^\d{2}$/.test(value) && INDIAN_STATE_CODES[value]) return value;
  const stateKey = value.replace(/[.&]/g, ' ').replace(/\s+/g, ' ').trim();
  if (INDIAN_STATE_ABBREVIATIONS[stateKey]) return INDIAN_STATE_ABBREVIATIONS[stateKey];
  const matched = Object.entries(INDIAN_STATE_CODES).find(([, name]) => name === stateKey);
  if (matched) return matched[0];
  const aliases: Record<string, string> = {
    'NCT OF DELHI': '07',
    'ORISSA': '21',
    'UTTARANCHAL': '05',
    'DADRA NAGAR HAVELI': '26',
    'JAMMU KASHMIR': '01',
    'ANDAMAN NICOBAR ISLANDS': '35',
  };
  return aliases[stateKey] ?? null;
}

export function areSameIndianState(sellerState: string, buyerState: string): boolean {
  const sellerCode = resolveIndianStateCode(sellerState);
  const buyerCode = resolveIndianStateCode(buyerState);
  if (sellerCode && buyerCode) return sellerCode === buyerCode;
  return sellerState.trim().toLocaleLowerCase() === buyerState.trim().toLocaleLowerCase();
}

/**
 * Convert a decimal quantity to integer milli-units (1 unit = 1000 milli-units).
 */
export function toMilliUnits(qty: number | string): number {
  const n = typeof qty === 'number' ? qty : Number(String(qty).trim());
  if (!Number.isFinite(n)) return 0;
  return Math.round(n * 1000);
}

/**
 * Convert integer milli-units back to decimal quantity.
 */
export function fromMilliUnits(milli: number): number {
  return Math.round(milli) / 1000;
}

/**
 * Format integer milli-units for display without trailing float noise.
 */
export function formatQuantity(milli: number, maxDecimals = 3): string {
  const value = fromMilliUnits(milli);
  if (Number.isInteger(value)) return String(value);
  return Number(value.toFixed(maxDecimals)).toString();
}

/**
 * Format integer paise into readable Indian currency (or configured currency).
 */
export function formatCurrency(paise: number, currency = 'INR'): string {
  const safePaise = Number.isFinite(paise) ? Math.round(paise) : 0;
  const amount = safePaise / 100;
  try {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: currency || 'INR',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(amount);
  } catch {
    const sign = amount < 0 ? '-' : '';
    return `${sign}₹${Math.abs(amount).toFixed(2)}`;
  }
}

/**
 * Format UTC ISO string in local Indian Standard Time (Asia/Kolkata).
 */
export function formatDateTimeIST(
  utcIso: string | null | undefined,
  options?: { dateOnly?: boolean; timeFormat?: '12h' | '24h' }
): string {
  if (!utcIso) return '—';
  const date = new Date(utcIso);
  if (Number.isNaN(date.getTime())) return utcIso;

  if (options?.dateOnly) {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    }).format(date);
  }

  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: (options?.timeFormat ?? '12h') === '12h',
  }).format(date);
}

/**
 * Return YYYY-MM-DD in IST for a given Date.
 */
export function toISTDateString(date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const year = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

export interface LineCalculationResult {
  grossPaise: number;
  discountPaise: number;
  lineTotalPaise: number;
}

/**
 * Compute exact line item gross, discount, and net total in integer paise.
 * When discountType === 'percent', discountValue is in basis points (e.g., 1000 = 10.00%).
 * When discountType === 'flat', discountValue is in paise.
 */
export function calculateLineItem(params: {
  quantityMilli: number;
  ratePaise: number;
  discountType: DiscountType;
  discountValue: number;
}): LineCalculationResult {
  const qty = Math.max(0, Math.round(params.quantityMilli));
  const rate = Math.max(0, Math.round(params.ratePaise));
  const grossPaise = Math.round((qty * rate) / 1000);

  let discountPaise = 0;
  if (params.discountType === 'flat') {
    discountPaise = Math.min(grossPaise, Math.max(0, Math.round(params.discountValue)));
  } else if (params.discountType === 'percent') {
    const bp = Math.min(10000, Math.max(0, Math.round(params.discountValue)));
    discountPaise = Math.min(grossPaise, Math.round((grossPaise * bp) / 10000));
  }

  return {
    grossPaise,
    discountPaise,
    lineTotalPaise: Math.max(0, grossPaise - discountPaise),
  };
}

export interface InvoiceCalculationInput {
  items: Array<{
    quantityMilli: number;
    ratePaise: number;
    discountType: DiscountType;
    discountValue: number;
  }>;
  overallDiscountType: DiscountType;
  overallDiscountValue: number;
  autoRoundOff: boolean;
  manualRoundOffPaise?: number;
  paidPaise: number;
}

export interface InvoiceCalculationResult {
  lineResults: LineCalculationResult[];
  grossTotalPaise: number;
  itemDiscountTotalPaise: number;
  subtotalPaise: number;
  overallDiscountPaise: number;
  beforeRoundOffPaise: number;
  roundOffPaise: number;
  grandTotalPaise: number;
  appliedPaidPaise: number;
  balancePaise: number;
  changeDuePaise: number;
}

/**
 * Compute complete GST-free cash invoice totals using integer minor units (paise).
 */
export function calculateInvoiceTotals(input: InvoiceCalculationInput): InvoiceCalculationResult {
  const lineResults = input.items.map((item) => calculateLineItem(item));

  const grossTotalPaise = lineResults.reduce((acc, r) => acc + r.grossPaise, 0);
  const itemDiscountTotalPaise = lineResults.reduce((acc, r) => acc + r.discountPaise, 0);
  const subtotalPaise = lineResults.reduce((acc, r) => acc + r.lineTotalPaise, 0);

  let overallDiscountPaise = 0;
  if (input.overallDiscountType === 'flat') {
    overallDiscountPaise = Math.min(subtotalPaise, Math.max(0, Math.round(input.overallDiscountValue)));
  } else if (input.overallDiscountType === 'percent') {
    const bp = Math.min(10000, Math.max(0, Math.round(input.overallDiscountValue)));
    overallDiscountPaise = Math.min(subtotalPaise, Math.round((subtotalPaise * bp) / 10000));
  }

  const beforeRoundOffPaise = Math.max(0, subtotalPaise - overallDiscountPaise);

  let roundOffPaise = 0;
  if (input.autoRoundOff) {
    const roundedRupeesPaise = Math.round(beforeRoundOffPaise / 100) * 100;
    roundOffPaise = roundedRupeesPaise - beforeRoundOffPaise;
  } else if (typeof input.manualRoundOffPaise === 'number' && Number.isFinite(input.manualRoundOffPaise)) {
    roundOffPaise = Math.round(input.manualRoundOffPaise);
  }

  const grandTotalPaise = Math.max(0, beforeRoundOffPaise + roundOffPaise);
  const tenderedPaid = Math.max(0, Math.round(input.paidPaise));
  const appliedPaidPaise = Math.min(grandTotalPaise, tenderedPaid);
  const balancePaise = Math.max(0, grandTotalPaise - appliedPaidPaise);
  const changeDuePaise = Math.max(0, tenderedPaid - grandTotalPaise);

  return {
    lineResults,
    grossTotalPaise,
    itemDiscountTotalPaise,
    subtotalPaise,
    overallDiscountPaise,
    beforeRoundOffPaise,
    roundOffPaise,
    grandTotalPaise,
    appliedPaidPaise,
    balancePaise,
    changeDuePaise,
  };
}

export interface TaxLineCalculationResult extends LineCalculationResult {
  overallDiscountPaise: number;
  taxablePaise: number;
  gstRateBasisPoints: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  taxPaise: number;
}

export interface TaxInvoiceCalculationResult {
  lineResults: TaxLineCalculationResult[];
  grossTotalPaise: number;
  itemDiscountTotalPaise: number;
  subtotalPaise: number;
  overallDiscountPaise: number;
  shippingChargesPaise: number;
  packagingChargesPaise: number;
  otherChargesPaise: number;
  taxablePaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  totalGstPaise: number;
  beforeRoundOffPaise: number;
  roundOffPaise: number;
  grandTotalPaise: number;
  appliedPaidPaise: number;
  balancePaise: number;
  changeDuePaise: number;
}

function calculateDiscount(type: DiscountType, value: number, subtotalPaise: number): number {
  if (type === 'flat') {
    return Math.min(subtotalPaise, Math.max(0, Math.round(value)));
  }
  if (type === 'percent') {
    const basisPoints = Math.min(10000, Math.max(0, Math.round(value)));
    return Math.min(subtotalPaise, Math.round((subtotalPaise * basisPoints) / 10000));
  }
  return 0;
}

function splitGst(taxPaise: number, sameState: boolean): { cgstPaise: number; sgstPaise: number; igstPaise: number } {
  if (!sameState) return { cgstPaise: 0, sgstPaise: 0, igstPaise: taxPaise };
  const cgstPaise = Math.floor(taxPaise / 2);
  return { cgstPaise, sgstPaise: taxPaise - cgstPaise, igstPaise: 0 };
}

function validGstRate(rate: number): number {
  return Number.isFinite(rate) ? Math.min(2800, Math.max(0, Math.round(rate))) : 0;
}

export function calculateTaxInvoiceTotals(input: InvoiceCalculationInput & {
  items: Array<InvoiceCalculationInput['items'][number] & { gstRateBasisPoints: number }>;
  gstEnabled: boolean;
  gstPriceMode: 'exclusive' | 'inclusive';
  sameState: boolean;
  shippingChargesPaise?: number;
  packagingChargesPaise?: number;
  otherChargesPaise?: number;
  additionalChargesGstRateBasisPoints?: number;
}): TaxInvoiceCalculationResult {
  const baseLines = input.items.map((item) => calculateLineItem(item));
  const grossTotalPaise = baseLines.reduce((sum, line) => sum + line.grossPaise, 0);
  const itemDiscountTotalPaise = baseLines.reduce((sum, line) => sum + line.discountPaise, 0);
  const subtotalPaise = baseLines.reduce((sum, line) => sum + line.lineTotalPaise, 0);
  const overallDiscountPaise = calculateDiscount(input.overallDiscountType, input.overallDiscountValue, subtotalPaise);

  let unallocatedDiscountPaise = overallDiscountPaise;
  let remainingSubtotalPaise = subtotalPaise;
  const discountedLines = baseLines.map((line, index) => {
    const overallDiscountForLinePaise = index === baseLines.length - 1
      ? unallocatedDiscountPaise
      : remainingSubtotalPaise > 0
        ? Math.min(unallocatedDiscountPaise, Math.round((overallDiscountPaise * line.lineTotalPaise) / subtotalPaise))
        : 0;
    unallocatedDiscountPaise -= overallDiscountForLinePaise;
    remainingSubtotalPaise -= line.lineTotalPaise;
    return {
      ...line,
      overallDiscountPaise: overallDiscountForLinePaise,
      discountedAmountPaise: Math.max(0, line.lineTotalPaise - overallDiscountForLinePaise),
    };
  });

  const lineResults: TaxLineCalculationResult[] = discountedLines.map((line, index) => {
    const gstRateBasisPoints = input.gstEnabled ? validGstRate(input.items[index].gstRateBasisPoints) : 0;
    const isInclusive = input.gstEnabled && input.gstPriceMode === 'inclusive' && gstRateBasisPoints > 0;
    const taxablePaise = isInclusive
      ? Math.round((line.discountedAmountPaise * 10000) / (10000 + gstRateBasisPoints))
      : line.discountedAmountPaise;
    const taxPaise = input.gstEnabled
      ? isInclusive
        ? line.discountedAmountPaise - taxablePaise
        : Math.round((taxablePaise * gstRateBasisPoints) / 10000)
      : 0;
    const taxSplit = splitGst(taxPaise, input.sameState);
    return {
      grossPaise: line.grossPaise,
      discountPaise: line.discountPaise,
      overallDiscountPaise: line.overallDiscountPaise,
      lineTotalPaise: taxablePaise + taxPaise,
      taxablePaise,
      gstRateBasisPoints,
      ...taxSplit,
      taxPaise,
    };
  });

  const shippingChargesPaise = Math.max(0, Math.round(input.shippingChargesPaise ?? 0));
  const packagingChargesPaise = Math.max(0, Math.round(input.packagingChargesPaise ?? 0));
  const otherChargesPaise = Math.max(0, Math.round(input.otherChargesPaise ?? 0));
  const additionalChargesPaise = shippingChargesPaise + packagingChargesPaise + otherChargesPaise;
  const additionalChargesRate = input.gstEnabled
    ? validGstRate(input.additionalChargesGstRateBasisPoints ?? 0)
    : 0;
  const additionalChargesTaxPaise = additionalChargesRate > 0
    ? Math.round((additionalChargesPaise * additionalChargesRate) / 10000)
    : 0;
  const chargeTaxSplit = splitGst(additionalChargesTaxPaise, input.sameState);

  const itemTaxablePaise = lineResults.reduce((sum, line) => sum + line.taxablePaise, 0);
  const taxablePaise = itemTaxablePaise + additionalChargesPaise;
  const cgstPaise = lineResults.reduce((sum, line) => sum + line.cgstPaise, 0) + chargeTaxSplit.cgstPaise;
  const sgstPaise = lineResults.reduce((sum, line) => sum + line.sgstPaise, 0) + chargeTaxSplit.sgstPaise;
  const igstPaise = lineResults.reduce((sum, line) => sum + line.igstPaise, 0) + chargeTaxSplit.igstPaise;
  const totalGstPaise = cgstPaise + sgstPaise + igstPaise;
  const beforeRoundOffPaise =
    lineResults.reduce((sum, line) => sum + line.lineTotalPaise, 0) +
    additionalChargesPaise +
    additionalChargesTaxPaise;

  let roundOffPaise = 0;
  if (input.autoRoundOff) {
    roundOffPaise = Math.round(beforeRoundOffPaise / 100) * 100 - beforeRoundOffPaise;
  } else if (typeof input.manualRoundOffPaise === 'number' && Number.isFinite(input.manualRoundOffPaise)) {
    roundOffPaise = Math.round(input.manualRoundOffPaise);
  }

  const grandTotalPaise = Math.max(0, beforeRoundOffPaise + roundOffPaise);
  const tenderedPaid = Math.max(0, Math.round(input.paidPaise));
  const appliedPaidPaise = Math.min(grandTotalPaise, tenderedPaid);

  return {
    lineResults,
    grossTotalPaise,
    itemDiscountTotalPaise,
    subtotalPaise,
    overallDiscountPaise,
    shippingChargesPaise,
    packagingChargesPaise,
    otherChargesPaise,
    taxablePaise,
    cgstPaise,
    sgstPaise,
    igstPaise,
    totalGstPaise,
    beforeRoundOffPaise,
    roundOffPaise,
    grandTotalPaise,
    appliedPaidPaise,
    balancePaise: Math.max(0, grandTotalPaise - appliedPaidPaise),
    changeDuePaise: Math.max(0, tenderedPaid - grandTotalPaise),
  };
}

export interface PurchaseCalculationResult {
  lineTotalsPaise: number[];
  subtotalPaise: number;
  discountPaise: number;
  additionalExpensesPaise: number;
  grandTotalPaise: number;
  appliedPaidPaise: number;
  balancePaise: number;
  effectiveUnitCostsPaise: number[];
}

/**
 * Compute purchase totals and landed effective unit costs (apportioning additional expenses).
 */
export function calculatePurchaseTotals(params: {
  items: Array<{
    quantityMilli: number;
    purchasePricePaise: number;
    discountPaise: number;
  }>;
  discountPaise: number;
  additionalExpensesPaise: number;
  paidPaise: number;
}): PurchaseCalculationResult {
  const lineTotalsPaise = params.items.map((item) => {
    const qty = Math.max(0, Math.round(item.quantityMilli));
    const price = Math.max(0, Math.round(item.purchasePricePaise));
    const gross = Math.round((qty * price) / 1000);
    const disc = Math.min(gross, Math.max(0, Math.round(item.discountPaise)));
    return Math.max(0, gross - disc);
  });

  const subtotalPaise = lineTotalsPaise.reduce((a, b) => a + b, 0);
  const discountPaise = Math.min(subtotalPaise, Math.max(0, Math.round(params.discountPaise)));
  const additionalExpensesPaise = Math.max(0, Math.round(params.additionalExpensesPaise));
  const grandTotalPaise = Math.max(0, subtotalPaise - discountPaise + additionalExpensesPaise);
  const appliedPaidPaise = Math.min(grandTotalPaise, Math.max(0, Math.round(params.paidPaise)));
  const balancePaise = Math.max(0, grandTotalPaise - appliedPaidPaise);

  // Effective landed cost per unit for weighted average inventory costing
  const netAdjustment = additionalExpensesPaise - discountPaise;
  const effectiveUnitCostsPaise = params.items.map((item, idx) => {
    const qty = Math.max(1, Math.round(item.quantityMilli));
    const lineTotal = lineTotalsPaise[idx] ?? 0;
    const apportioned = subtotalPaise > 0 ? Math.round((netAdjustment * lineTotal) / subtotalPaise) : 0;
    const effectiveLineCost = Math.max(0, lineTotal + apportioned);
    return Math.round((effectiveLineCost * 1000) / qty);
  });

  return {
    lineTotalsPaise,
    subtotalPaise,
    discountPaise,
    additionalExpensesPaise,
    grandTotalPaise,
    appliedPaidPaise,
    balancePaise,
    effectiveUnitCostsPaise,
  };
}

/**
 * Compute new Weighted Average Cost (paise per unit) on stock receipt.
 */
export function calculateWeightedAverageCost(params: {
  currentStockMilli: number;
  currentAvgCostPaise: number;
  addedQtyMilli: number;
  addedUnitCostPaise: number;
}): number {
  const addedQty = Math.max(0, Math.round(params.addedQtyMilli));
  const addedCost = Math.max(0, Math.round(params.addedUnitCostPaise));
  if (addedQty === 0) return Math.max(0, Math.round(params.currentAvgCostPaise));

  const currentQty = Math.round(params.currentStockMilli);
  const currentCost = Math.max(0, Math.round(params.currentAvgCostPaise));

  // If stock was zero or negative before this purchase, reset WAC to incoming cost
  if (currentQty <= 0) {
    return addedCost;
  }

  const totalQty = currentQty + addedQty;
  const totalValue = currentQty * currentCost + addedQty * addedCost;
  return Math.round(totalValue / totalQty);
}

/**
 * Compute return line refund value from original sold line item proportionally,
 * preserving exact integer paise accuracy.
 */
export function calculateReturnLineAmount(params: {
  originalQtyMilli: number;
  originalLineTotalPaise: number;
  returnQtyMilli: number;
  overallInvoiceDiscountRatioBp?: number;
}): number {
  const origQty = Math.max(1, Math.round(params.originalQtyMilli));
  const retQty = Math.min(origQty, Math.max(0, Math.round(params.returnQtyMilli)));
  const baseRefund = Math.round((params.originalLineTotalPaise * retQty) / origQty);
  const ratioBp = Math.min(10000, Math.max(0, Math.round(params.overallInvoiceDiscountRatioBp ?? 0)));
  if (ratioBp === 0) return baseRefund;
  return Math.max(0, baseRefund - Math.round((baseRefund * ratioBp) / 10000));
}

/**
 * Compute Indian Financial Year boundaries (April 1 to March 31) for a date.
 */
export function getIndianFinancialYear(date = new Date()): {
  label: string;
  startDate: string;
  endDate: string;
} {
  const istDateStr = toISTDateString(date);
  const [yStr, mStr] = istDateStr.split('-');
  const year = Number(yStr);
  const month = Number(mStr);
  const startYear = month >= 4 ? year : year - 1;
  const endYear = startYear + 1;
  return {
    label: `FY ${startYear}-${String(endYear).slice(-2)}`,
    startDate: `${startYear}-04-01`,
    endDate: `${endYear}-03-31`,
  };
}
