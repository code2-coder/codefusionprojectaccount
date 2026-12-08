import { describe, expect, it } from 'vitest';
import { generateBarcodeValue, isValidBarcode, isValidEan13 } from '../../src/utils/barcodes';

describe('barcode generation and validation', () => {
  it('generates unique Code 128 values and valid internal-use EAN-13 values', () => {
    const code128 = generateBarcodeValue('CODE128');
    const firstEan = generateBarcodeValue('EAN13');
    const secondEan = generateBarcodeValue('EAN13');

    expect(isValidBarcode(code128, 'CODE128')).toBe(true);
    expect(isValidBarcode(firstEan, 'EAN13')).toBe(true);
    expect(isValidBarcode(secondEan, 'EAN13')).toBe(true);
    expect(firstEan).not.toBe(secondEan);
    expect(isValidEan13('4006381333931')).toBe(true);
    expect(isValidEan13('4006381333932')).toBe(false);
  });

  it('rejects invalid format values rather than drawing a misleading preview', () => {
    expect(isValidBarcode('invalid-ean', 'EAN13')).toBe(false);
    expect(isValidBarcode('line\nbreak', 'CODE128')).toBe(false);
  });
});
