import { describe, expect, it } from 'vitest';
import {
  calculateInvoiceTotals,
  calculateLineItem,
  calculateTaxInvoiceTotals,
  areSameIndianState,
  calculatePurchaseTotals,
  calculateReturnLineAmount,
  calculateWeightedAverageCost,
  formatCurrency,
  fromPaise,
  toMilliUnits,
  toPaise,
} from '../../electron/shared/calculations';

describe('Financial Precision & Conversion Helpers', () => {
  it('avoids floating-point currency drift (0.1 + 0.2 = 0.30)', () => {
    const a = toPaise(0.1);
    const b = toPaise(0.2);
    expect(a + b).toBe(30);
    expect(fromPaise(a + b)).toBe(0.3);
    expect(toPaise('1,234.56')).toBe(123456);
    expect(toPaise('₹99.99')).toBe(9999);
    expect(formatCurrency(123456, 'INR')).toContain('1,234.56');
  });

  it('converts decimal quantities accurately to milli-units', () => {
    expect(toMilliUnits(1)).toBe(1000);
    expect(toMilliUnits('0.25')).toBe(250);
    expect(toMilliUnits('1.375')).toBe(1375);
  });
});

describe('Line Item & Invoice Calculations (GST-Free)', () => {
  it('calculates flat and percentage item discounts without exceeding gross', () => {
    const flat = calculateLineItem({
      quantityMilli: 2000, // 2 units
      ratePaise: 15000, // ₹150.00
      discountType: 'flat',
      discountValue: 5000, // ₹50.00
    });
    expect(flat.grossPaise).toBe(30000);
    expect(flat.discountPaise).toBe(5000);
    expect(flat.lineTotalPaise).toBe(25000);

    const pct = calculateLineItem({
      quantityMilli: 1500, // 1.5 kg
      ratePaise: 20000, // ₹200.00
      discountType: 'percent',
      discountValue: 1000, // 10.00%
    });
    expect(pct.grossPaise).toBe(30000);
    expect(pct.discountPaise).toBe(3000);
    expect(pct.lineTotalPaise).toBe(27000);

    const clamped = calculateLineItem({
      quantityMilli: 1000,
      ratePaise: 10000,
      discountType: 'flat',
      discountValue: 99999,
    });
    expect(clamped.lineTotalPaise).toBe(0);
  });

  it('computes overall discount, auto round-off, paid, balance, and change due', () => {
    const res = calculateInvoiceTotals({
      items: [
        { quantityMilli: 1000, ratePaise: 10040, discountType: 'none', discountValue: 0 }, // ₹100.40
        { quantityMilli: 2000, ratePaise: 5000, discountType: 'flat', discountValue: 500 }, // ₹95.00
      ],
      overallDiscountType: 'percent',
      overallDiscountValue: 500, // 5% of ₹195.40 = ₹9.77 -> 977 paise
      autoRoundOff: true,
      paidPaise: 20000, // Customer hands ₹200
    });
    expect(res.subtotalPaise).toBe(19540);
    expect(res.overallDiscountPaise).toBe(977);
    expect(res.beforeRoundOffPaise).toBe(18563); // ₹185.63 -> rounds to ₹186.00 (+37 paise)
    expect(res.roundOffPaise).toBe(37);
    expect(res.grandTotalPaise).toBe(18600);
    expect(res.appliedPaidPaise).toBe(18600);
    expect(res.balancePaise).toBe(0);
    expect(res.changeDuePaise).toBe(1400); // ₹14.00 change
  });

  it('computes partial credit sale balance accurately', () => {
    const res = calculateInvoiceTotals({
      items: [{ quantityMilli: 3000, ratePaise: 50000, discountType: 'none', discountValue: 0 }],
      overallDiscountType: 'none',
      overallDiscountValue: 0,
      autoRoundOff: false,
      paidPaise: 50000,
    });
    expect(res.grandTotalPaise).toBe(150000);
    expect(res.appliedPaidPaise).toBe(50000);
    expect(res.balancePaise).toBe(100000);
    expect(res.changeDuePaise).toBe(0);
  });
});

describe('Configurable GST invoice calculations', () => {
  it('recognizes state codes, abbreviations, and names as the same place of supply', () => {
    expect(areSameIndianState('27ABCDE1234F1Z5', 'MH')).toBe(true);
    expect(areSameIndianState('Maharashtra', 'MH')).toBe(true);
    expect(areSameIndianState('Maharashtra', 'Gujarat')).toBe(false);
  });

  const sharedInput = {
    items: [{ quantityMilli: 1000, ratePaise: 10000, discountType: 'none' as const, discountValue: 0, gstRateBasisPoints: 1800 }],
    overallDiscountType: 'none' as const,
    overallDiscountValue: 0,
    autoRoundOff: false,
    paidPaise: 0,
    gstEnabled: true,
    sameState: true,
    shippingChargesPaise: 1000,
    additionalChargesGstRateBasisPoints: 1800,
  };

  it('splits intrastate tax and taxes additional charges without losing paise', () => {
    const result = calculateTaxInvoiceTotals({ ...sharedInput, gstPriceMode: 'exclusive' });
    expect(result.lineResults[0]).toMatchObject({
      taxablePaise: 10000,
      cgstPaise: 900,
      sgstPaise: 900,
      igstPaise: 0,
      lineTotalPaise: 11800,
    });
    expect(result.taxablePaise).toBe(11000);
    expect(result.totalGstPaise).toBe(1980);
    expect(result.grandTotalPaise).toBe(12980);
  });

  it('uses IGST for interstate sales and extracts tax from inclusive prices', () => {
    const interstate = calculateTaxInvoiceTotals({
      ...sharedInput,
      sameState: false,
      gstPriceMode: 'exclusive',
    });
    expect(interstate.igstPaise).toBe(1980);
    expect(interstate.cgstPaise + interstate.sgstPaise).toBe(0);

    const inclusive = calculateTaxInvoiceTotals({
      ...sharedInput,
      items: [{ ...sharedInput.items[0], ratePaise: 11800 }],
      shippingChargesPaise: 0,
      additionalChargesGstRateBasisPoints: 0,
      gstPriceMode: 'inclusive',
    });
    expect(inclusive.lineResults[0]).toMatchObject({
      taxablePaise: 10000,
      cgstPaise: 900,
      sgstPaise: 900,
      lineTotalPaise: 11800,
    });
    expect(inclusive.grandTotalPaise).toBe(11800);
  });

  it('allocates invoice-level discounts before calculating each line tax', () => {
    const result = calculateTaxInvoiceTotals({
      ...sharedInput,
      items: [
        { quantityMilli: 1000, ratePaise: 10000, discountType: 'none', discountValue: 0, gstRateBasisPoints: 1800 },
        { quantityMilli: 1000, ratePaise: 20000, discountType: 'none', discountValue: 0, gstRateBasisPoints: 1800 },
      ],
      shippingChargesPaise: 0,
      additionalChargesGstRateBasisPoints: 0,
      overallDiscountType: 'percent',
      overallDiscountValue: 500,
      gstPriceMode: 'exclusive',
    });

    expect(result.overallDiscountPaise).toBe(1500);
    expect(result.lineResults.map((line) => line.taxablePaise)).toEqual([9500, 19000]);
    expect(result.totalGstPaise).toBe(5130);
    expect(result.grandTotalPaise).toBe(33630);
  });
});

describe('Purchase, Weighted Average Cost, and Credit Note Calculations', () => {
  it('apportions additional purchase expenses into landed effective unit cost', () => {
    const pur = calculatePurchaseTotals({
      items: [
        { quantityMilli: 10000, purchasePricePaise: 10000, discountPaise: 0 }, // 10 pcs @ ₹100 = ₹1000
        { quantityMilli: 5000, purchasePricePaise: 20000, discountPaise: 0 }, // 5 pcs @ ₹200 = ₹1000
      ],
      discountPaise: 0,
      additionalExpensesPaise: 20000, // ₹200 freight split ₹100 / ₹100
      paidPaise: 150000,
    });
    expect(pur.subtotalPaise).toBe(200000);
    expect(pur.grandTotalPaise).toBe(220000);
    expect(pur.balancePaise).toBe(70000);
    expect(pur.effectiveUnitCostsPaise[0]).toBe(11000); // ₹110/pc
    expect(pur.effectiveUnitCostsPaise[1]).toBe(22000); // ₹220/pc
  });

  it('calculates Weighted Average Cost across positive and zero stock states', () => {
    // Existing: 10 pcs @ ₹100; Incoming: 10 pcs @ ₹140 -> WAC = ₹120
    expect(
      calculateWeightedAverageCost({
        currentStockMilli: 10000,
        currentAvgCostPaise: 10000,
        addedQtyMilli: 10000,
        addedUnitCostPaise: 14000,
      })
    ).toBe(12000);

    // Existing zero/negative resets WAC to incoming cost
    expect(
      calculateWeightedAverageCost({
        currentStockMilli: -2000,
        currentAvgCostPaise: 9000,
        addedQtyMilli: 5000,
        addedUnitCostPaise: 15000,
      })
    ).toBe(15000);
  });

  it('computes proportional credit note refund value with overall discount', () => {
    // Original line: 4 pcs total ₹400, invoice had 10% overall discount (1000 bp) -> returning 1 pc credits ₹90
    const refund = calculateReturnLineAmount({
      originalQtyMilli: 4000,
      originalLineTotalPaise: 40000,
      returnQtyMilli: 1000,
      overallInvoiceDiscountRatioBp: 1000,
    });
    expect(refund).toBe(9000);
  });
});
