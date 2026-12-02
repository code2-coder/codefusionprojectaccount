"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.exportRowsToSpreadsheet = exportRowsToSpreadsheet;
exports.parseProductSpreadsheet = parseProductSpreadsheet;
const exceljs_1 = __importDefault(require("exceljs"));
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const errors_1 = require("../../database/errors");
function sanitizeCsvCell(val) {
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
async function exportRowsToSpreadsheet(params) {
    try {
        node_fs_1.default.mkdirSync(node_path_1.default.dirname(params.filePath), { recursive: true });
        if (params.format === 'csv') {
            const headerLine = params.columns.map((c) => sanitizeCsvCell(c.header)).join(',');
            const dataLines = params.rows.map((r) => params.columns.map((c) => sanitizeCsvCell(r[c.key])).join(','));
            node_fs_1.default.writeFileSync(params.filePath, '\uFEFF' + [headerLine, ...dataLines].join('\r\n'), 'utf8');
            return { filePath: params.filePath, rowCount: params.rows.length };
        }
        const workbook = new exceljs_1.default.Workbook();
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
            const cleanRow = {};
            for (const col of params.columns) {
                cleanRow[col.key] = row[col.key] ?? '';
            }
            sheet.addRow(cleanRow);
        }
        await workbook.xlsx.writeFile(params.filePath);
        return { filePath: params.filePath, rowCount: params.rows.length };
    }
    catch (err) {
        throw new errors_1.AppError('INTERNAL_ERROR', `Failed to export ${params.format.toUpperCase()} file.`, err instanceof Error ? err.message : String(err));
    }
}
function parseCsvLine(line) {
    const result = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i += 1) {
        const ch = line[i];
        if (inQuotes) {
            if (ch === '"' && line[i + 1] === '"') {
                current += '"';
                i += 1;
            }
            else if (ch === '"') {
                inQuotes = false;
            }
            else {
                current += ch;
            }
        }
        else if (ch === '"') {
            inQuotes = true;
        }
        else if (ch === ',') {
            result.push(current.trim());
            current = '';
        }
        else {
            current += ch;
        }
    }
    result.push(current.trim());
    return result;
}
async function parseProductSpreadsheet(filePath) {
    if (!node_fs_1.default.existsSync(filePath)) {
        throw new errors_1.AppError('NOT_FOUND', 'Selected import file does not exist.');
    }
    const ext = node_path_1.default.extname(filePath).toLowerCase();
    const rawRecords = [];
    if (ext === '.csv') {
        const content = node_fs_1.default.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, '');
        const lines = content.split(/\r?\n/).filter((l) => l.trim().length > 0);
        if (lines.length < 2)
            return [];
        const headers = parseCsvLine(lines[0]).map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ''));
        for (let i = 1; i < lines.length; i += 1) {
            const cells = parseCsvLine(lines[i]);
            const obj = {};
            headers.forEach((h, idx) => {
                obj[h] = cells[idx] ?? '';
            });
            rawRecords.push(obj);
        }
    }
    else if (ext === '.xlsx') {
        const workbook = new exceljs_1.default.Workbook();
        await workbook.xlsx.readFile(filePath);
        const sheet = workbook.worksheets[0];
        if (!sheet || sheet.rowCount < 2)
            return [];
        const headers = [];
        sheet.getRow(1).eachCell((cell, colNumber) => {
            headers[colNumber - 1] = String(cell.value ?? '')
                .toLowerCase()
                .replace(/[^a-z0-9]/g, '');
        });
        sheet.eachRow((row, rowNumber) => {
            if (rowNumber === 1)
                return;
            const obj = {};
            headers.forEach((h, idx) => {
                const val = row.getCell(idx + 1).value;
                obj[h] = val === null || val === undefined ? '' : String(val).trim();
            });
            rawRecords.push(obj);
        });
    }
    else {
        throw new errors_1.AppError('VALIDATION_ERROR', 'Unsupported file format. Please select a .csv or .xlsx file.');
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
//# sourceMappingURL=excelCsvService.js.map