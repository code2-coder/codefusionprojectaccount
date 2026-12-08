"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.resolveLogoDataUri = resolveLogoDataUri;
exports.listSystemPrinters = listSystemPrinters;
exports.printHtmlDocument = printHtmlDocument;
exports.exportHtmlToPdf = exportHtmlToPdf;
exports.shareSavedFile = shareSavedFile;
const electron_1 = require("electron");
const node_fs_1 = __importDefault(require("node:fs"));
const node_os_1 = __importDefault(require("node:os"));
const node_path_1 = __importDefault(require("node:path"));
const errors_1 = require("../../database/errors");
function resolveLogoDataUri(appRootPath, customLogoPath) {
    const candidates = [
        customLogoPath && node_fs_1.default.existsSync(customLogoPath) ? customLogoPath : '',
        node_path_1.default.join(appRootPath, 'assets', 'logo', 'onClick-billing-logo.png'),
        node_path_1.default.join(process.resourcesPath || appRootPath, 'assets', 'logo', 'onClick-billing-logo.png'),
    ].filter(Boolean);
    for (const file of candidates) {
        try {
            if (node_fs_1.default.existsSync(file)) {
                const ext = node_path_1.default.extname(file).toLowerCase();
                const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
                const b64 = node_fs_1.default.readFileSync(file).toString('base64');
                return `data:${mime};base64,${b64}`;
            }
        }
        catch {
            // try next candidate
        }
    }
    return '';
}
function getPaperDimensionsMicrons(paperSize, customWidthMm = 80, customHeightMm = 297) {
    switch (paperSize) {
        case '58mm':
            return { width: 58000, height: 297000, pdfSize: { width: 58 / 25.4, height: 297 / 25.4 } };
        case '80mm':
            return { width: 80000, height: 297000, pdfSize: { width: 80 / 25.4, height: 297 / 25.4 } };
        case 'A5':
            return { width: 148000, height: 210000, pdfSize: 'A5' };
        case 'custom':
            return {
                width: Math.max(40, customWidthMm) * 1000,
                height: Math.max(50, customHeightMm) * 1000,
                pdfSize: { width: Math.max(40, customWidthMm) / 25.4, height: Math.max(50, customHeightMm) / 25.4 },
            };
        case 'A4':
        default:
            return { width: 210000, height: 297000, pdfSize: 'A4' };
    }
}
async function createHiddenPrintWindow(html) {
    const tempDir = node_fs_1.default.mkdtempSync(node_path_1.default.join(node_os_1.default.tmpdir(), 'onclick-print-'));
    let win = null;
    try {
        const htmlPath = node_path_1.default.join(tempDir, 'document.html');
        node_fs_1.default.writeFileSync(htmlPath, html, 'utf8');
        win = new electron_1.BrowserWindow({
            show: false,
            width: 900,
            height: 1100,
            webPreferences: {
                sandbox: true,
                contextIsolation: true,
                nodeIntegration: false,
                javascript: false,
            },
        });
        await win.loadFile(htmlPath);
        return { window: win, tempDir };
    }
    catch (err) {
        if (win && !win.isDestroyed())
            win.destroy();
        node_fs_1.default.rmSync(tempDir, { recursive: true, force: true });
        throw err;
    }
}
async function listSystemPrinters(mainWin) {
    if (!mainWin || mainWin.isDestroyed())
        return [];
    try {
        const printers = await mainWin.webContents.getPrintersAsync();
        return printers.map((p) => {
            const extra = p;
            return {
                name: p.name,
                displayName: p.displayName || p.name,
                isDefault: Boolean(extra.isDefault),
                status: extra.status ?? 0,
                description: p.description || '',
            };
        });
    }
    catch {
        return [];
    }
}
async function printHtmlDocument(html, options) {
    let win = null;
    let tempDir = null;
    try {
        const printWindow = await createHiddenPrintWindow(html);
        win = printWindow.window;
        tempDir = printWindow.tempDir;
        const dims = getPaperDimensionsMicrons(options.paperSize ?? 'A4', options.customWidthMm, options.customHeightMm);
        const landscape = options.orientation === 'landscape' && !['58mm', '80mm'].includes(options.paperSize ?? '');
        const pageSize = landscape
            ? { width: dims.height, height: dims.width }
            : { width: dims.width, height: dims.height };
        return await new Promise((resolve, reject) => {
            win.webContents.print({
                silent: Boolean(options.silent),
                printBackground: true,
                deviceName: options.printerName || undefined,
                pageSize,
                landscape,
            }, (success, failureReason) => {
                if (!success) {
                    if (failureReason === 'cancelled') {
                        resolve({ ok: false });
                        return;
                    }
                    reject(new errors_1.AppError('PRINTER_ERROR', `Printing failed${failureReason ? `: ${failureReason}` : '. Check printer connection and try again.'}`, failureReason));
                    return;
                }
                resolve({ ok: true });
            });
        });
    }
    catch (err) {
        if (err instanceof errors_1.AppError)
            throw err;
        throw new errors_1.AppError('PRINTER_ERROR', 'Unable to communicate with the selected printer. Verify the printer is connected and online.', err instanceof Error ? err.message : String(err));
    }
    finally {
        if (win && !win.isDestroyed())
            win.destroy();
        if (tempDir)
            node_fs_1.default.rmSync(tempDir, { recursive: true, force: true });
    }
}
async function exportHtmlToPdf(parentWin, html, options) {
    let savePath = options.targetPath;
    if (!savePath) {
        const saveOpts = {
            title: 'Save PDF Document',
            defaultPath: options.suggestedFilename,
            filters: [{ name: 'PDF Document', extensions: ['pdf'] }],
        };
        const res = parentWin
            ? await electron_1.dialog.showSaveDialog(parentWin, saveOpts)
            : await electron_1.dialog.showSaveDialog(saveOpts);
        if (res.canceled || !res.filePath)
            return { filePath: null };
        savePath = res.filePath;
    }
    let win = null;
    let tempDir = null;
    try {
        const printWindow = await createHiddenPrintWindow(html);
        win = printWindow.window;
        tempDir = printWindow.tempDir;
        const dims = getPaperDimensionsMicrons(options.paperSize ?? 'A4', options.customWidthMm, options.customHeightMm);
        const landscape = options.orientation === 'landscape' && !['58mm', '80mm'].includes(options.paperSize ?? '');
        const pdfSize = landscape && typeof dims.pdfSize !== 'string'
            ? { width: dims.pdfSize.height, height: dims.pdfSize.width }
            : dims.pdfSize;
        const pdfBuffer = await win.webContents.printToPDF({
            printBackground: true,
            pageSize: pdfSize,
            landscape,
            preferCSSPageSize: true,
        });
        try {
            node_fs_1.default.mkdirSync(node_path_1.default.dirname(savePath), { recursive: true });
            node_fs_1.default.writeFileSync(savePath, pdfBuffer);
        }
        catch (err) {
            throw new errors_1.AppError('PRINTER_ERROR', 'Failed to save PDF file. Choose a folder where you have write permission.', err instanceof Error ? err.message : String(err));
        }
        return { filePath: savePath };
    }
    catch (err) {
        if (err instanceof errors_1.AppError)
            throw err;
        throw new errors_1.AppError('PRINTER_ERROR', 'Failed to generate the PDF document. Please try again.', err instanceof Error ? err.message : String(err));
    }
    finally {
        if (win && !win.isDestroyed())
            win.destroy();
        if (tempDir)
            node_fs_1.default.rmSync(tempDir, { recursive: true, force: true });
    }
}
async function shareSavedFile(filePath) {
    if (!filePath || !node_fs_1.default.existsSync(filePath)) {
        throw new errors_1.AppError('NOT_FOUND', 'File to share was not found.');
    }
    electron_1.shell.showItemInFolder(filePath);
    return { ok: true };
}
//# sourceMappingURL=printService.js.map