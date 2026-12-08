import JsBarcode from 'jsbarcode';
import type { BarcodeType } from '@shared/types';

export type BarcodeLabelSize = '50x25' | '40x30' | 'A4';

export interface BarcodeLabelProduct {
  name: string;
  barcode: string;
  barcodeType: BarcodeType;
  sellingPricePaise: number;
}

export function isValidEan13(value: string): boolean {
  if (!/^\d{13}$/.test(value)) return false;
  const checksum = value
    .slice(0, 12)
    .split('')
    .reduce((sum, digit, index) => sum + Number(digit) * (index % 2 === 0 ? 1 : 3), 0);
  return (10 - (checksum % 10)) % 10 === Number(value[12]);
}

export function isValidBarcode(value: string, type: BarcodeType): boolean {
  if (type === 'EAN13') return isValidEan13(value);
  return /^[\x20-\x7e]{1,80}$/.test(value);
}

export function generateBarcodeValue(type: BarcodeType): string {
  if (type === 'EAN13') {
    const randomDigits = Array.from(crypto.getRandomValues(new Uint8Array(10)), (value) => String(value % 10)).join('');
    const body = `20${randomDigits}`;
    const checksum = body
      .split('')
      .reduce((sum, digit, index) => sum + Number(digit) * (index % 2 === 0 ? 1 : 3), 0);
    return `${body}${(10 - (checksum % 10)) % 10}`;
  }
  return Array.from(crypto.getRandomValues(new Uint8Array(13)), (value) => String(value % 10)).join('');
}

export function renderBarcodeSvg(
  target: SVGSVGElement,
  value: string,
  type: BarcodeType,
  options: { height?: number; displayValue?: boolean; fontSize?: number } = {}
): void {
  if (!isValidBarcode(value, type)) {
    throw new Error(type === 'EAN13' ? 'Enter a valid 13-digit EAN-13 barcode.' : 'Enter a valid Code 128 barcode.');
  }
  JsBarcode(target, value, {
    format: type === 'EAN13' ? 'EAN13' : 'CODE128',
    lineColor: '#111827',
    background: '#FFFFFF',
    width: 2,
    height: options.height ?? 48,
    displayValue: options.displayValue ?? true,
    font: 'Arial',
    fontSize: options.fontSize ?? 12,
    margin: 4,
    textMargin: 2,
  });
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[char] ?? char);
}

function svgForLabel(product: BarcodeLabelProduct): string {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  renderBarcodeSvg(svg, product.barcode, product.barcodeType, { height: 28, displayValue: false });
  return new XMLSerializer().serializeToString(svg);
}

export function buildBarcodeLabelHtml(
  products: BarcodeLabelProduct[],
  options: {
    businessName?: string;
    includePrice: boolean;
    labelSize: BarcodeLabelSize;
    copies?: number;
  }
): string {
  const maxCopies = Math.floor(500 / Math.max(1, products.length));
  const copies = Math.max(1, Math.min(maxCopies, Math.floor(options.copies ?? 1)));
  const labelWidth = options.labelSize === '40x30' ? 40 : 50;
  const labelHeight = options.labelSize === '40x30' ? 30 : 25;
  const columns = options.labelSize === 'A4' ? 3 : 1;
  const gap = options.labelSize === 'A4' ? '2mm' : '0';
  const pageBreakRule = options.labelSize === 'A4' ? '' : '.label:not(:last-child) { break-after: page; }';
  const labels = products.flatMap((product) => Array.from({ length: copies }, () => `
    <article class="label">
      ${options.businessName ? `<div class="business">${escapeHtml(options.businessName)}</div>` : ''}
      <div class="name">${escapeHtml(product.name)}</div>
      ${svgForLabel(product)}
      <div class="code">${escapeHtml(product.barcode)}</div>
      ${options.includePrice ? `<div class="price">${escapeHtml((product.sellingPricePaise / 100).toFixed(2))}</div>` : ''}
    </article>
  `)).join('');

  return `<!doctype html>
<html><head><meta charset="utf-8"><title>Barcode labels</title><style>
  @page { size: ${options.labelSize === 'A4' ? 'A4 portrait' : `${labelWidth}mm ${labelHeight}mm`}; margin: ${options.labelSize === 'A4' ? '8mm' : '0'}; }
  * { box-sizing: border-box; }
  body { margin: 0; color: #111827; font-family: Arial, sans-serif; }
  .sheet { display: grid; grid-template-columns: repeat(${columns}, ${labelWidth}mm); gap: ${gap}; justify-content: center; }
  .label { width: ${labelWidth}mm; height: ${labelHeight}mm; padding: 1.5mm 2mm; overflow: hidden; text-align: center; display: flex; flex-direction: column; justify-content: center; align-items: center; border: 0.15mm solid #d1d5db; break-inside: avoid; }
  .business { max-width: 100%; font-size: 6pt; font-weight: 700; line-height: 1.1; }
  .name { max-width: 100%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 7pt; font-weight: 700; line-height: 1.15; }
  svg { display: block; max-width: 100%; height: auto; max-height: 12mm; }
  .code { font-family: monospace; font-size: 6.5pt; letter-spacing: 0.3pt; line-height: 1.1; }
  .price { font-size: 6.5pt; font-weight: 700; line-height: 1.1; }
  @media print { .label { border-color: transparent; } ${pageBreakRule} }
</style></head><body><main class="sheet">${labels}</main></body></html>`;
}

export async function downloadBarcodePng(value: string, type: BarcodeType, filename: string): Promise<void> {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  renderBarcodeSvg(svg, value, type, { height: 60, displayValue: true });
  const svgBlob = new Blob([new XMLSerializer().serializeToString(svg)], { type: 'image/svg+xml;charset=utf-8' });
  const imageUrl = URL.createObjectURL(svgBlob);
  try {
    const image = new Image();
    image.src = imageUrl;
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('Unable to render barcode image.'));
    });
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth * 3;
    canvas.height = image.naturalHeight * 3;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('PNG export is not supported by this device.');
    context.fillStyle = '#FFFFFF';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const anchor = document.createElement('a');
    anchor.href = canvas.toDataURL('image/png');
    anchor.download = filename;
    anchor.click();
  } finally {
    URL.revokeObjectURL(imageUrl);
  }
}
