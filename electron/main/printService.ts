import { BrowserWindow, dialog, shell } from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PaperSize } from '../shared/types';
import { AppError } from '../../database/errors';

export function resolveLogoDataUri(appRootPath: string, customLogoPath?: string): string {
  const candidates = [
    customLogoPath && fs.existsSync(customLogoPath) ? customLogoPath : '',
    path.join(appRootPath, 'assets', 'logo', 'onClick-billing-logo.png'),
    path.join(process.resourcesPath || appRootPath, 'assets', 'logo', 'onClick-billing-logo.png'),
  ].filter(Boolean);

  for (const file of candidates) {
    try {
      if (fs.existsSync(file)) {
        const ext = path.extname(file).toLowerCase();
        const mime = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
        const b64 = fs.readFileSync(file).toString('base64');
        return `data:${mime};base64,${b64}`;
      }
    } catch {
      // try next candidate
    }
  }
  return '';
}

function getPaperDimensionsMicrons(paperSize: PaperSize, customWidthMm = 80, customHeightMm = 297) {
  switch (paperSize) {
    case '58mm':
      return { width: 58000, height: 297000, pdfSize: { width: 58 / 25.4, height: 297 / 25.4 } };
    case '80mm':
      return { width: 80000, height: 297000, pdfSize: { width: 80 / 25.4, height: 297 / 25.4 } };
    case 'A5':
      return { width: 148000, height: 210000, pdfSize: 'A5' as const };
    case 'custom':
      return {
        width: Math.max(40, customWidthMm) * 1000,
        height: Math.max(50, customHeightMm) * 1000,
        pdfSize: { width: Math.max(40, customWidthMm) / 25.4, height: Math.max(50, customHeightMm) / 25.4 },
      };
    case 'A4':
    default:
      return { width: 210000, height: 297000, pdfSize: 'A4' as const };
  }
}

async function createHiddenPrintWindow(html: string): Promise<{ window: BrowserWindow; tempDir: string }> {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'onclick-print-'));
  let win: BrowserWindow | null = null;
  try {
    const htmlPath = path.join(tempDir, 'document.html');
    fs.writeFileSync(htmlPath, html, 'utf8');
    win = new BrowserWindow({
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
  } catch (err) {
    if (win && !win.isDestroyed()) win.destroy();
    fs.rmSync(tempDir, { recursive: true, force: true });
    throw err;
  }
}

export async function listSystemPrinters(mainWin: BrowserWindow | null) {
  if (!mainWin || mainWin.isDestroyed()) return [];
  try {
    const printers = await mainWin.webContents.getPrintersAsync();
    return printers.map((p) => {
      const extra = p as unknown as { isDefault?: boolean; status?: number };
      return {
        name: p.name,
        displayName: p.displayName || p.name,
        isDefault: Boolean(extra.isDefault),
        status: extra.status ?? 0,
        description: p.description || '',
      };
    });
  } catch {
    return [];
  }
}

export async function printHtmlDocument(
  html: string,
  options: {
    printerName?: string;
    silent?: boolean;
    paperSize?: PaperSize;
    customWidthMm?: number;
    customHeightMm?: number;
    orientation?: 'portrait' | 'landscape';
  }
): Promise<{ ok: boolean }> {
  let win: BrowserWindow | null = null;
  let tempDir: string | null = null;
  try {
    const printWindow = await createHiddenPrintWindow(html);
    win = printWindow.window;
    tempDir = printWindow.tempDir;
    const dims = getPaperDimensionsMicrons(
      options.paperSize ?? 'A4',
      options.customWidthMm,
      options.customHeightMm
    );
    const landscape = options.orientation === 'landscape' && !['58mm', '80mm'].includes(options.paperSize ?? '');
    const pageSize = landscape
      ? { width: dims.height, height: dims.width }
      : { width: dims.width, height: dims.height };

    return await new Promise((resolve, reject) => {
      win!.webContents.print(
        {
          silent: Boolean(options.silent),
          printBackground: true,
          deviceName: options.printerName || undefined,
          pageSize,
          landscape,
        },
        (success, failureReason) => {
          if (!success) {
            if (failureReason === 'cancelled') {
              resolve({ ok: false });
              return;
            }
            reject(
              new AppError(
                'PRINTER_ERROR',
                `Printing failed${failureReason ? `: ${failureReason}` : '. Check printer connection and try again.'}`,
                failureReason
              )
            );
            return;
          }
          resolve({ ok: true });
        }
      );
    });
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError(
      'PRINTER_ERROR',
      'Unable to communicate with the selected printer. Verify the printer is connected and online.',
      err instanceof Error ? err.message : String(err)
    );
  } finally {
    if (win && !win.isDestroyed()) win.destroy();
    if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

export async function exportHtmlToPdf(
  parentWin: BrowserWindow | null,
  html: string,
  options: {
    suggestedFilename: string;
    paperSize?: PaperSize;
    customWidthMm?: number;
    customHeightMm?: number;
    targetPath?: string;
    orientation?: 'portrait' | 'landscape';
  }
): Promise<{ filePath: string | null }> {
  let savePath = options.targetPath;
  if (!savePath) {
    const saveOpts = {
      title: 'Save PDF Document',
      defaultPath: options.suggestedFilename,
      filters: [{ name: 'PDF Document', extensions: ['pdf'] }],
    };
    const res = parentWin
      ? await dialog.showSaveDialog(parentWin, saveOpts)
      : await dialog.showSaveDialog(saveOpts);
    if (res.canceled || !res.filePath) return { filePath: null };
    savePath = res.filePath;
  }

  let win: BrowserWindow | null = null;
  let tempDir: string | null = null;
  try {
    const printWindow = await createHiddenPrintWindow(html);
    win = printWindow.window;
    tempDir = printWindow.tempDir;
    const dims = getPaperDimensionsMicrons(
      options.paperSize ?? 'A4',
      options.customWidthMm,
      options.customHeightMm
    );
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
      fs.mkdirSync(path.dirname(savePath), { recursive: true });
      fs.writeFileSync(savePath, pdfBuffer);
    } catch (err) {
      throw new AppError(
        'PRINTER_ERROR',
        'Failed to save PDF file. Choose a folder where you have write permission.',
        err instanceof Error ? err.message : String(err)
      );
    }
    return { filePath: savePath };
  } catch (err) {
    if (err instanceof AppError) throw err;
    throw new AppError(
      'PRINTER_ERROR',
      'Failed to generate the PDF document. Please try again.',
      err instanceof Error ? err.message : String(err)
    );
  } finally {
    if (win && !win.isDestroyed()) win.destroy();
    if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

export async function shareSavedFile(filePath: string): Promise<{ ok: boolean }> {
  if (!filePath || !fs.existsSync(filePath)) {
    throw new AppError('NOT_FOUND', 'File to share was not found.');
  }
  shell.showItemInFolder(filePath);
  return { ok: true };
}
