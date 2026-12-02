import ExcelJS from 'exceljs';
import fs from 'node:fs';
import path from 'node:path';
import { AppError } from '../../database/errors';

function sanitizeCsvCell(val: unknown): string {
  let s = val === null || val === undefined ? '' : String(val);
  // Mitigate CSV formula injection in spreadsheet apps
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export async function exportRowsToSpreadsheet(params: {
  format: 'xlsx' | 'csv';
  filePath: string;
  sheetName: string;
  columns: Array<{ key: string; header: string; width?: number }>;
  rows: Array<Record<string, unknown>>;
}): Promise<{ filePath: string; rowCount: number }> {
  try {
    fs.mkdirSync(path.dirname(params.filePath), { recursive: true });

    if (params.format === 'csv') {
      const headerLine = params.columns.map((c) => sanitizeCsvCell(c.header)).join(',');
      const dataLines = params.rows.map((r) =>
        params.columns.map((c) => sanitizeCsvCell(r[c.key])).join(',')
      );
      fs.writeFileSync(params.filePath, '\uFEFF' + [headerLine, ...dataLines].join('\r\n'), 'utf8');
      return { filePath: params.filePath, rowCount: params.rows.length };
    }

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'Code Fusion Projects';
    workbook.created = new Date();
    const sheet = workbook.addWorksheet(params.sheetName.slice(0, 31) || 'Data');
    sheet.columns = params.columns.map((c) => ({
      header: c.header,
      key: c.key,
      width: c.width ?? Math.max(14, c.header.length + 4),
    }));

    const headerRow = sheet.getRow(1);
    headerRow.font = { bold: true, color: { argb: 'FF111111' } };
    headerRow.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFF3F4F6' },
    };

    for (const row of params.rows) {
      const cleanRow: Record<string, unknown> = {};
      for (const col of params.columns) {
        cleanRow[col.key] = row[col.key] ?? '';
      }
      sheet.addRow(cleanRow);
    }

    await workbook.xlsx.writeFile(params.filePath);
    return { filePath: params.filePath, rowCount: params.rows.length };
  } catch (err) {
    throw new AppError(
      'INTERNAL_ERROR',
      `Failed to export ${params.format.toUpperCase()} file.`,
      err instanceof Error ? err.message : String(err)
    );
  }
}

export interface ImportedProductRow {
  name: string;
  sku: string;
  barcode: string;
  category: string;
  brand: string;
  unit: string;
  purchasePrice: number;
  sellingPrice: number;
  wholesalePrice: number;
  openingStock: number;
  minStock: number;
  description: string;
  warrantyMonths: number;
  serviceDetails: string;
}

function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        current += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

export async function parseProductSpreadsheet(filePath: string): Promise<ImportedProductRow[]> {
  if (!fs.existsSync(filePath)) {
    throw new AppError('NOT_FOUND', 'Selected import file does not exist.');
  }
  const ext = path.extname(filePath).toLowerCase();
  const rawRecords: Array<Record<string, string>> = [];

  if (ext === '.csv') {
    const content = fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
    const lines = content.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length < 2) return [];
    const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ''));
    for (let i = 1; i < lines.length; i += 1) {
      const cells = parseCsvLine(lines[i]);
      const obj: Record<string, string> = {};
      headers.forEach((h, idx) => {
        obj[h] = cells[idx] ?? '';
      });
      rawRecords.push(obj);
    }
  } else if (ext === '.xlsx') {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.readFile(filePath);
    const sheet = workbook.worksheets[0];
    if (!sheet || sheet.rowCount < 2) return [];
    const headers: string[] = [];
    sheet.getRow(1).eachCell((cell, colNumber) => {
      headers[colNumber - 1] = String(cell.value ?? '')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '');
    });
    sheet.eachRow((row, rowNumber) => {
      if (rowNumber === 1) return;
      const obj: Record<string, string> = {};
      headers.forEach((h, idx) => {
        const val = row.getCell(idx + 1).value;
        obj[h] = val === null || val === undefined ? '' : String(val).trim();
      });
      rawRecords.push(obj);
    });
  } else {
    throw new AppError('VALIDATION_ERROR', 'Unsupported file format. Please select a .csv or .xlsx file.');
  }

  return rawRecords
    .map((r) => ({
      name: r.name || r.productname || r.itemname || '',
      sku: r.sku || r.code || '',
      barcode: r.barcode || r.ean || r.upc || '',
      category: r.category || r.categoryname || 'General',
      brand: r.brand || r.brandname || 'Generic',
      unit: r.unit || r.unitname || 'pcs',
      purchasePrice: Number(r.purchaseprice || r.costprice || r.cost || 0) || 0,
      sellingPrice: Number(r.sellingprice || r.price || r.rate || 0) || 0,
      wholesalePrice: Number(r.wholesaleprice || r.sellingprice || r.price || 0) || 0,
      openingStock: Number(r.openingstock || r.stock || r.qty || 0) || 0,
      minStock: Number(r.minstock || r.minimumstock || r.reorderlevel || 0) || 0,
      description: r.description || '',
      warrantyMonths: Number(r.warrantymonths || r.warrantyperiod || 0) || 0,
      serviceDetails: r.servicedetails || r.service || '',
    }))
    .filter((r) => r.name.trim().length > 0);
}
