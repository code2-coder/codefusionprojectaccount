import { app, BrowserWindow, dialog, ipcMain } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import type { AppContext } from '../main/appContext';
import { AppError, mapSqliteError } from '../../database/errors';
import { validateCustomerPhotoPath } from './customerPhoto';
import * as authRepo from '../../database/repositories/authRepo';
import * as catalogRepo from '../../database/repositories/catalogRepo';
import * as salesRepo from '../../database/repositories/salesRepo';
import * as purchasesRepo from '../../database/repositories/purchasesRepo';
import * as returnsRepo from '../../database/repositories/returnsRepo';
import * as partiesFinanceRepo from '../../database/repositories/partiesFinanceRepo';
import * as reportsRepo from '../../database/repositories/reportsRepo';
import * as settingsBackupRepo from '../../database/repositories/settingsBackupRepo';
import {
  exportHtmlToPdf,
  listSystemPrinters,
  printHtmlDocument,
  resolveLogoDataUri,
  shareSavedFile,
} from '../main/printService';
import { exportRowsToSpreadsheet, parseProductSpreadsheet } from '../main/excelCsvService';
import { toMilliUnits, toPaise } from '../shared/calculations';
import type { ApiResponse, DocumentTemplateRecord, PaperSize, PermissionCode, UserSession } from '../shared/types';

function requireSession(ctx: AppContext): UserSession {
  if (!ctx.currentSession) {
    throw new AppError('UNAUTHORIZED', 'Authentication required. Please sign in to continue.', undefined, 401);
  }
  return ctx.currentSession;
}

function requirePermission(ctx: AppContext, ...permissions: PermissionCode[]): UserSession {
  const session = requireSession(ctx);
  if (session.isOwner) return session;
  const hasAny = permissions.some((p) => session.permissions.includes(p));
  if (!hasAny) {
    throw new AppError('FORBIDDEN', 'You do not have permission to perform this action.', undefined, 403);
  }
  return session;
}

function sanitizeImageUpload(ctx: AppContext, sourceFilePath: string, prefix: string): string {
  if (!fs.existsSync(sourceFilePath)) {
    throw new AppError('NOT_FOUND', 'Selected image file was not found.');
  }
  const ext = path.extname(sourceFilePath).toLowerCase();
  if (!['.jpg', '.jpeg', '.png', '.webp'].includes(ext)) {
    throw new AppError('VALIDATION_ERROR', 'Only JPG, PNG, or WebP images are supported.');
  }
  const stat = fs.statSync(sourceFilePath);
  if (stat.size > 5 * 1024 * 1024) {
    throw new AppError('VALIDATION_ERROR', 'Image file must be smaller than 5 MB.');
  }
  const safePrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40) || 'img';
  const destName = `${safePrefix}-${Date.now()}${ext}`;
  const destPath = path.join(ctx.businessAssetsDir, destName);
  fs.copyFileSync(sourceFilePath, destPath);
  return destPath;
}

function getProductImageDataUri(ctx: AppContext, imagePath: string): string | null {
  if (!imagePath || !fs.existsSync(imagePath)) return null;
  const assetRoot = fs.realpathSync(ctx.businessAssetsDir);
  const realPath = fs.realpathSync(imagePath);
  const relativePath = path.relative(assetRoot, realPath);
  if (!relativePath || relativePath === '..' || relativePath.startsWith(`..${path.sep}`) || path.isAbsolute(relativePath)) {
    return null;
  }
  const mimeTypeByExtension: Record<string, string> = {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp',
  };
  const mimeType = mimeTypeByExtension[path.extname(realPath).toLowerCase()];
  if (!mimeType) return null;
  const stat = fs.statSync(realPath);
  if (!stat.isFile() || stat.size > 5 * 1024 * 1024) return null;
  return `data:${mimeType};base64,${fs.readFileSync(realPath).toString('base64')}`;
}

function handle<TArgs extends unknown[], TResult>(
  ctx: AppContext,
  channel: string,
  fn: (...args: TArgs) => Promise<TResult> | TResult
) {
  ipcMain.handle(channel, async (_event, ...args: unknown[]): Promise<ApiResponse<TResult>> => {
    try {
      const data = await fn(...(args as TArgs));
      return { ok: true, data };
    } catch (err) {
      const mapped = mapSqliteError(err);
      ctx.logger.log(mapped.statusCode >= 500 ? 'ERROR' : 'WARN', `IPC:${channel}`, mapped.message, err);
      return {
        ok: false,
        error: {
          code: mapped.code,
          message: mapped.userMessage,
        },
      };
    }
  });
}

export function registerAllIpcHandlers(ctx: AppContext, getMainWindow: () => BrowserWindow | null): void {
  // System & Auth
  handle(ctx, 'app:bootstrapState', () => {
    const setupComplete = authRepo.hasSetupCompleted(ctx.db);
    const defaultLogo = resolveLogoDataUri(ctx.appRootDir);
    let activeBusiness = null;
    let businesses: unknown[] = [];
    let branches: unknown[] = [];
    let defaultPrintableTemplate: DocumentTemplateRecord | null = null;
    if (setupComplete) {
      businesses = settingsBackupRepo.listBusinesses(ctx.db);
      activeBusiness = settingsBackupRepo.getBusinessProfile(ctx.db, ctx.activeBusinessId);
      branches = settingsBackupRepo.listBranches(ctx.db, ctx.activeBusinessId);
      if (ctx.currentSession) {
        const templates = settingsBackupRepo.listDocumentTemplates(ctx.db, ctx.activeBusinessId);
        defaultPrintableTemplate =
          templates.find((template) => template.docType === 'cash_bill' && template.isDefault) ??
          templates.find((template) => template.docType === 'cash_bill') ??
          null;
      }
    }
    return {
      appVersion: app.getVersion() || '1.0.0',
      setupComplete,
      session: ctx.currentSession,
      activeBusinessId: ctx.activeBusinessId,
      activeBusiness,
      defaultPrintableTemplate,
      businesses,
      branches,
      defaultLogoDataUri: defaultLogo,
      customLogoDataUri: activeBusiness?.logoPath
        ? resolveLogoDataUri(ctx.appRootDir, activeBusiness.logoPath)
        : defaultLogo,
      defaultBackupDir: ctx.defaultBackupDir,
    };
  });

  handle(ctx, 'auth:completeSetup', (input: authRepo.InitialSetupInput) => {
    const res = authRepo.completeInitialSetup(ctx.db, {
      ...input,
      backupDirectory: input.backupDirectory || ctx.defaultBackupDir,
    });
    ctx.currentSession = res.session;
    ctx.activeBusinessId = res.businessId;
    return res;
  });

  handle(ctx, 'auth:login', (username: string, password: string) => {
    const session = authRepo.authenticateUser(ctx.db, username, password);
    ctx.currentSession = session;
    ctx.activeBusinessId = session.businessId;
    return session;
  });

  handle(ctx, 'auth:logout', () => {
    ctx.currentSession = null;
    return true;
  });

  handle(ctx, 'auth:verifyPin', (pin: string) => {
    const session = requireSession(ctx);
    const ok = authRepo.verifyUserPin(ctx.db, session.id, pin);
    if (!ok) {
      throw new AppError('UNAUTHORIZED', 'Incorrect PIN or password.', undefined, 401);
    }
    return true;
  });

  handle(ctx, 'auth:changePassword', (currentPassword: string, newPassword: string) => {
    const session = requireSession(ctx);
    authRepo.changeUserPassword(ctx.db, session.id, currentPassword, newPassword);
    return true;
  });

  handle(ctx, 'auth:getRecoveryQuestion', (username: string) => {
    return authRepo.getRecoveryQuestion(ctx.db, username);
  });

  handle(ctx, 'auth:recoverPassword', (params: Parameters<typeof authRepo.recoverPassword>[1]) => {
    return authRepo.recoverPassword(ctx.db, params);
  });

  // Users & Roles
  handle(ctx, 'users:list', () => {
    requirePermission(ctx, 'manage_users');
    return {
      users: authRepo.listUsers(ctx.db, ctx.activeBusinessId),
      ...authRepo.listRolesAndPermissions(ctx.db),
    };
  });

  handle(ctx, 'users:create', (input: Omit<Parameters<typeof authRepo.createUserAccount>[2], 'businessId'>) => {
    const session = requirePermission(ctx, 'manage_users');
    return authRepo.createUserAccount(ctx.db, session, {
      ...input,
      businessId: ctx.activeBusinessId,
    });
  });

  handle(ctx, 'users:update', (input: Parameters<typeof authRepo.updateUserAccount>[2]) => {
    const session = requirePermission(ctx, 'manage_users');
    authRepo.updateUserAccount(ctx.db, session, input);
    return true;
  });

  // Business / Branch switching & Settings
  handle(ctx, 'business:switch', (businessId: number, branchId?: number) => {
    const session = requireSession(ctx);
    const biz = settingsBackupRepo.getBusinessProfile(ctx.db, businessId);
    ctx.activeBusinessId = biz.id;
    ctx.currentSession = {
      ...session,
      businessId: biz.id,
      branchId: branchId ?? biz.activeBranchId,
    };
    return {
      business: biz,
      branches: settingsBackupRepo.listBranches(ctx.db, biz.id),
      session: ctx.currentSession,
    };
  });

  handle(ctx, 'business:create', (input: Parameters<typeof settingsBackupRepo.createBusinessProfile>[2]) => {
    const session = requirePermission(ctx, 'manage_settings');
    return settingsBackupRepo.createBusinessProfile(ctx.db, session, input);
  });

  handle(ctx, 'branch:create', (input: { name: string; code: string; address?: string; phone?: string }) => {
    const session = requirePermission(ctx, 'manage_settings');
    return settingsBackupRepo.createBranch(ctx.db, session, {
      ...input,
      businessId: ctx.activeBusinessId,
    });
  });

  handle(ctx, 'settings:updateBusiness', (updates: Parameters<typeof settingsBackupRepo.updateBusinessSettings>[3]) => {
    const session = requirePermission(ctx, 'manage_settings');
    return settingsBackupRepo.updateBusinessSettings(ctx.db, session, ctx.activeBusinessId, updates);
  });

  handle(ctx, 'settings:pickImage', async (prefix: string, registrationMode = false) => {
    if (authRepo.hasSetupCompleted(ctx.db) && !registrationMode) requireSession(ctx);
    const win = getMainWindow();
    const opts: Electron.OpenDialogOptions = {
      title: 'Select Image',
      properties: ['openFile'],
      filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
    };
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    if (res.canceled || res.filePaths.length === 0) return null;
    const savedPath = sanitizeImageUpload(ctx, res.filePaths[0], prefix || 'img');
    return {
      filePath: savedPath,
      dataUri: resolveLogoDataUri(ctx.appRootDir, savedPath),
    };
  });

  handle(ctx, 'settings:pickDirectory', async (registrationMode = false) => {
    if (authRepo.hasSetupCompleted(ctx.db) && !registrationMode) {
      requirePermission(ctx, 'manage_backups', 'manage_settings');
    }
    const win = getMainWindow();
    const opts: Electron.OpenDialogOptions = {
      title: 'Select Folder',
      properties: ['openDirectory', 'createDirectory'],
    };
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    if (res.canceled || res.filePaths.length === 0) return null;
    return res.filePaths[0];
  });

  // Global Search
  handle(ctx, 'search:global', (query: string) => {
    const session = requireSession(ctx);
    const q = `%${query.trim()}%`;
    if (!query.trim()) return { products: [], customers: [], sales: [], purchases: [] };
    const products = ctx.db.all(
      `SELECT id, name, sku, barcode, selling_price_paise, current_stock_milli FROM products
       WHERE business_id = ? AND is_archived = 0 AND (name LIKE ? OR sku LIKE ? OR barcode LIKE ?) LIMIT 8`,
      session.businessId, q, q, q
    );
    const customers = ctx.db.all(
      `SELECT id, name, phone, current_balance_paise FROM customers
       WHERE business_id = ? AND is_active = 1 AND (name LIKE ? OR phone LIKE ?) LIMIT 8`,
      session.businessId, q, q
    );
    const sales = ctx.db.all(
      `SELECT id, invoice_number, sale_date, customer_name, total_paise, status FROM sales
       WHERE business_id = ? AND (invoice_number LIKE ? OR customer_name LIKE ? OR customer_phone LIKE ?) ORDER BY id DESC LIMIT 8`,
      session.businessId, q, q, q
    );
    const purchases = ctx.db.all(
      `SELECT id, purchase_number, purchase_date, supplier_name, total_paise, status FROM purchases
       WHERE business_id = ? AND (purchase_number LIKE ? OR supplier_name LIKE ? OR supplier_invoice_no LIKE ?) ORDER BY id DESC LIMIT 8`,
      session.businessId, q, q, q
    );
    return { products, customers, sales, purchases };
  });

  // Catalog & Inventory
  handle(ctx, 'products:list', (params: Omit<Parameters<typeof catalogRepo.listProducts>[1], 'businessId'>) => {
    const session = requireSession(ctx);
    return catalogRepo.listProducts(ctx.db, { ...params, businessId: session.businessId });
  });

  handle(ctx, 'products:findBarcode', (code: string) => {
    const session = requireSession(ctx);
    const product = catalogRepo.findProductByBarcodeOrSku(ctx.db, session.businessId, code);
    if (!product || !product.imagePath) return product;
    const imageDataUri = getProductImageDataUri(ctx, product.imagePath);
    return imageDataUri ? { ...product, imageDataUri } : product;
  });

  handle(ctx, 'products:create', (input: Omit<catalogRepo.ProductUpsertInput, 'businessId' | 'branchId'>) => {
    const session = requirePermission(ctx, 'manage_inventory');
    return catalogRepo.createProduct(ctx.db, session, {
      ...input,
      businessId: session.businessId,
      branchId: session.branchId,
    });
  });

  handle(ctx, 'products:update', (input: Omit<catalogRepo.ProductUpsertInput & { id: number }, 'businessId' | 'branchId'>) => {
    const session = requirePermission(ctx, 'manage_inventory');
    return catalogRepo.updateProduct(ctx.db, session, {
      ...input,
      businessId: session.businessId,
      branchId: session.branchId,
    });
  });

  handle(ctx, 'products:archive', (productId: number, archive: boolean) => {
    const session = requirePermission(ctx, 'manage_inventory');
    return catalogRepo.archiveProduct(ctx.db, session, session.businessId, productId, archive);
  });

  handle(ctx, 'products:delete', (productId: number) => {
    const session = requirePermission(ctx, 'manage_inventory');
    catalogRepo.deleteProduct(ctx.db, session, session.businessId, productId);
    return true;
  });

  handle(ctx, 'products:duplicate', (productId: number) => {
    const session = requirePermission(ctx, 'manage_inventory');
    return catalogRepo.duplicateProduct(ctx.db, session, session.businessId, session.branchId, productId);
  });

  handle(ctx, 'products:bulkImport', async () => {
    const session = requirePermission(ctx, 'manage_inventory');
    const win = getMainWindow();
    const opts: Electron.OpenDialogOptions = {
      title: 'Import Products from CSV or Excel',
      properties: ['openFile'],
      filters: [{ name: 'Spreadsheets', extensions: ['csv', 'xlsx'] }],
    };
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    if (res.canceled || res.filePaths.length === 0) return { imported: 0, errors: [] };

    const rows = await parseProductSpreadsheet(res.filePaths[0]);
    let imported = 0;
    const errors: string[] = [];

    const existingCats = new Map(catalogRepo.listCategories(ctx.db, session.businessId).map((c) => [c.name.toLowerCase(), c.id]));
    const existingBrands = new Map(catalogRepo.listBrands(ctx.db, session.businessId).map((b) => [b.name.toLowerCase(), b.id]));
    const existingUnits = new Map(catalogRepo.listUnits(ctx.db, session.businessId).map((u) => [u.shortName.toLowerCase(), u.id]));

    ctx.db.transaction(() => {
      for (let i = 0; i < rows.length; i += 1) {
        const r = rows[i];
        try {
          let catId = existingCats.get(r.category.toLowerCase());
          if (!catId && r.category) {
            const c = catalogRepo.saveCategory(ctx.db, session, { businessId: session.businessId, name: r.category });
            catId = c.id;
            existingCats.set(c.name.toLowerCase(), c.id);
          }
          let brandId = existingBrands.get(r.brand.toLowerCase());
          if (!brandId && r.brand) {
            const b = catalogRepo.saveBrand(ctx.db, session, { businessId: session.businessId, name: r.brand });
            brandId = b.id;
            existingBrands.set(b.name.toLowerCase(), b.id);
          }
          let unitId = existingUnits.get(r.unit.toLowerCase());
          if (!unitId) {
            unitId = existingUnits.get('pcs') ?? Array.from(existingUnits.values())[0];
          }

          catalogRepo.createProduct(ctx.db, session, {
            businessId: session.businessId,
            branchId: session.branchId,
            name: r.name,
            sku: r.sku,
            barcode: r.barcode,
            categoryId: catId ?? null,
            brandId: brandId ?? null,
            unitId: unitId ?? null,
            purchasePricePaise: toPaise(r.purchasePrice),
            sellingPricePaise: toPaise(r.sellingPrice),
            wholesalePricePaise: toPaise(r.wholesalePrice),
            openingStockMilli: toMilliUnits(r.openingStock),
            minStockMilli: toMilliUnits(r.minStock),
            description: r.description,
            warrantyMonths: r.warrantyMonths,
            serviceDetails: r.serviceDetails,
          });
          imported += 1;
        } catch (e) {
          errors.push(`Row ${i + 2} (${r.name}): ${e instanceof Error ? e.message : String(e)}`);
        }
      }
    });

    return { imported, errors };
  });

  handle(ctx, 'categories:list', () => catalogRepo.listCategories(ctx.db, requireSession(ctx).businessId));
  handle(ctx, 'categories:save', (input: Omit<Parameters<typeof catalogRepo.saveCategory>[2], 'businessId'>) => {
    const s = requirePermission(ctx, 'manage_inventory');
    return catalogRepo.saveCategory(ctx.db, s, { ...input, businessId: s.businessId });
  });
  handle(ctx, 'categories:delete', (id: number) => {
    const s = requirePermission(ctx, 'manage_inventory');
    catalogRepo.deleteCategory(ctx.db, s, s.businessId, id);
    return true;
  });

  handle(ctx, 'brands:list', () => catalogRepo.listBrands(ctx.db, requireSession(ctx).businessId));
  handle(ctx, 'brands:save', (input: Omit<Parameters<typeof catalogRepo.saveBrand>[2], 'businessId'>) => {
    const s = requirePermission(ctx, 'manage_inventory');
    return catalogRepo.saveBrand(ctx.db, s, { ...input, businessId: s.businessId });
  });

  handle(ctx, 'units:list', () => catalogRepo.listUnits(ctx.db, requireSession(ctx).businessId));
  handle(ctx, 'units:save', (input: Omit<Parameters<typeof catalogRepo.saveUnit>[2], 'businessId'>) => {
    const s = requirePermission(ctx, 'manage_inventory');
    return catalogRepo.saveUnit(ctx.db, s, { ...input, businessId: s.businessId });
  });

  handle(ctx, 'inventory:adjust', (input: Omit<Parameters<typeof catalogRepo.createStockAdjustment>[2], 'businessId' | 'branchId'>) => {
    const s = requirePermission(ctx, 'manage_inventory');
    return catalogRepo.createStockAdjustment(ctx.db, s, {
      ...input,
      businessId: s.businessId,
      branchId: s.branchId,
    });
  });

  handle(ctx, 'inventory:listAdjustments', (params: Omit<Parameters<typeof catalogRepo.listStockAdjustments>[1], 'businessId'>) => {
    const s = requireSession(ctx);
    return catalogRepo.listStockAdjustments(ctx.db, { ...params, businessId: s.businessId });
  });

  handle(ctx, 'inventory:listMovements', (params: Omit<Parameters<typeof catalogRepo.listStockMovements>[1], 'businessId'>) => {
    const s = requireSession(ctx);
    return catalogRepo.listStockMovements(ctx.db, { ...params, businessId: s.businessId });
  });

  // Sales, Held Bills, Quotations
  handle(ctx, 'sales:list', (params: Omit<Parameters<typeof salesRepo.listSales>[1], 'businessId'>) => {
    const s = requirePermission(ctx, 'view_invoices');
    return salesRepo.listSales(ctx.db, { ...params, businessId: s.businessId });
  });

  handle(ctx, 'sales:get', (saleId: number) => {
    const s = requirePermission(ctx, 'view_invoices');
    return salesRepo.getSaleById(ctx.db, s.businessId, saleId);
  });

  handle(ctx, 'sales:create', (input: Omit<Parameters<typeof salesRepo.createSale>[2], 'businessId' | 'branchId'>) => {
    const s = requirePermission(ctx, 'create_invoices');
    return salesRepo.createSale(ctx.db, s, {
      ...input,
      businessId: s.businessId,
      branchId: s.branchId,
    });
  });

  handle(ctx, 'sales:updateDraft', (saleId: number, input: Parameters<typeof salesRepo.updateDraftSale>[4]) => {
    const s = requirePermission(ctx, 'edit_invoices');
    return salesRepo.updateDraftSale(ctx.db, s, s.businessId, saleId, input);
  });

  handle(ctx, 'sales:replaceCompleted', (saleId: number, input: Parameters<typeof salesRepo.replaceCompletedSale>[4]) => {
    const s = requirePermission(ctx, 'edit_invoices');
    requirePermission(ctx, 'void_invoices');
    requirePermission(ctx, 'create_invoices');
    return salesRepo.replaceCompletedSale(ctx.db, s, s.businessId, saleId, input);
  });

  handle(ctx, 'sales:completeDraft', (params: Omit<Parameters<typeof salesRepo.completeDraftSale>[2], 'businessId'>) => {
    const s = requirePermission(ctx, 'create_invoices');
    return salesRepo.completeDraftSale(ctx.db, s, { ...params, businessId: s.businessId });
  });

  handle(ctx, 'sales:void', (saleId: number, reason: string) => {
    const s = requirePermission(ctx, 'void_invoices');
    return salesRepo.voidSale(ctx.db, s, { businessId: s.businessId, saleId, reason });
  });

  handle(ctx, 'heldBills:list', () => salesRepo.listHeldBills(ctx.db, requireSession(ctx).businessId));
  handle(ctx, 'heldBills:hold', (params: Omit<Parameters<typeof salesRepo.holdBill>[2], 'businessId' | 'branchId'>) => {
    const s = requirePermission(ctx, 'create_invoices');
    return salesRepo.holdBill(ctx.db, s, { ...params, businessId: s.businessId, branchId: s.branchId });
  });
  handle(ctx, 'heldBills:delete', (id: number) => {
    const s = requirePermission(ctx, 'create_invoices');
    salesRepo.deleteHeldBill(ctx.db, s.businessId, id);
    return true;
  });

  handle(ctx, 'quotations:list', (params: Omit<Parameters<typeof salesRepo.listQuotations>[1], 'businessId'>) => {
    const s = requirePermission(ctx, 'view_invoices');
    return salesRepo.listQuotations(ctx.db, { ...params, businessId: s.businessId });
  });
  handle(ctx, 'quotations:get', (id: number) => {
    const s = requirePermission(ctx, 'view_invoices');
    return salesRepo.getQuotationById(ctx.db, s.businessId, id);
  });
  handle(ctx, 'quotations:create', (input: Omit<Parameters<typeof salesRepo.createQuotation>[2], 'businessId' | 'branchId'>) => {
    const s = requirePermission(ctx, 'create_invoices');
    return salesRepo.createQuotation(ctx.db, s, { ...input, businessId: s.businessId, branchId: s.branchId });
  });
  handle(ctx, 'quotations:update', (id: number, input: Parameters<typeof salesRepo.updateQuotation>[4]) => {
    const s = requirePermission(ctx, 'edit_invoices', 'create_invoices');
    return salesRepo.updateQuotation(ctx.db, s, s.businessId, id, input);
  });
  handle(ctx, 'quotations:updateStatus', (id: number, status: 'draft' | 'sent' | 'accepted' | 'expired' | 'cancelled') => {
    const s = requirePermission(ctx, 'edit_invoices', 'create_invoices');
    return salesRepo.updateQuotationStatus(ctx.db, s, s.businessId, id, status);
  });

  // Purchases
  handle(ctx, 'purchases:list', (params: Omit<Parameters<typeof purchasesRepo.listPurchases>[1], 'businessId'>) => {
    const s = requirePermission(ctx, 'manage_purchases', 'view_reports');
    return purchasesRepo.listPurchases(ctx.db, { ...params, businessId: s.businessId });
  });
  handle(ctx, 'purchases:get', (id: number) => {
    const s = requirePermission(ctx, 'manage_purchases', 'view_reports');
    return purchasesRepo.getPurchaseById(ctx.db, s.businessId, id);
  });
  handle(ctx, 'purchases:create', (input: Omit<Parameters<typeof purchasesRepo.createPurchase>[2], 'businessId' | 'branchId'>) => {
    const s = requirePermission(ctx, 'manage_purchases');
    return purchasesRepo.createPurchase(ctx.db, s, { ...input, businessId: s.businessId, branchId: s.branchId });
  });
  handle(ctx, 'purchases:edit', (purchaseId: number, input: Omit<Parameters<typeof purchasesRepo.editPurchase>[3], 'businessId' | 'branchId'>) => {
    const s = requirePermission(ctx, 'manage_purchases');
    return purchasesRepo.editPurchase(ctx.db, s, purchaseId, { ...input, businessId: s.businessId, branchId: s.branchId });
  });
  handle(ctx, 'purchases:reverse', (purchaseId: number, reason: string) => {
    const s = requirePermission(ctx, 'manage_purchases');
    return purchasesRepo.reversePurchase(ctx.db, s, { businessId: s.businessId, purchaseId, reason });
  });

  // Returns & Credit/Debit Notes
  handle(ctx, 'creditNotes:list', (params: Omit<Parameters<typeof returnsRepo.listCreditNotes>[1], 'businessId'>) => {
    const s = requirePermission(ctx, 'view_invoices');
    return returnsRepo.listCreditNotes(ctx.db, { ...params, businessId: s.businessId });
  });
  handle(ctx, 'creditNotes:get', (id: number) => {
    const s = requirePermission(ctx, 'view_invoices');
    return returnsRepo.getCreditNoteById(ctx.db, s.businessId, id);
  });
  handle(ctx, 'creditNotes:create', (input: Omit<Parameters<typeof returnsRepo.createCreditNote>[2], 'businessId' | 'branchId'>) => {
    const s = requirePermission(ctx, 'void_invoices', 'create_invoices');
    return returnsRepo.createCreditNote(ctx.db, s, { ...input, businessId: s.businessId, branchId: s.branchId });
  });

  handle(ctx, 'debitNotes:list', (params: Omit<Parameters<typeof returnsRepo.listDebitNotes>[1], 'businessId'>) => {
    const s = requirePermission(ctx, 'manage_purchases', 'view_reports');
    return returnsRepo.listDebitNotes(ctx.db, { ...params, businessId: s.businessId });
  });
  handle(ctx, 'debitNotes:get', (id: number) => {
    const s = requirePermission(ctx, 'manage_purchases', 'view_reports');
    return returnsRepo.getDebitNoteById(ctx.db, s.businessId, id);
  });
  handle(ctx, 'debitNotes:create', (input: Omit<Parameters<typeof returnsRepo.createDebitNote>[2], 'businessId' | 'branchId'>) => {
    const s = requirePermission(ctx, 'manage_purchases');
    return returnsRepo.createDebitNote(ctx.db, s, { ...input, businessId: s.businessId, branchId: s.branchId });
  });

  // Customers, Suppliers, Accounts, Expenses, Day Book
  handle(ctx, 'customers:list', (params: Omit<Parameters<typeof partiesFinanceRepo.listCustomers>[1], 'businessId'>) => {
    const s = requireSession(ctx);
    return partiesFinanceRepo.listCustomers(ctx.db, { ...params, businessId: s.businessId });
  });
  handle(ctx, 'customers:summary', () => {
    const s = requireSession(ctx);
    return partiesFinanceRepo.getCustomerSummary(ctx.db, s.businessId);
  });
  handle(ctx, 'customers:save', (input: Omit<Parameters<typeof partiesFinanceRepo.saveCustomer>[2], 'businessId'>) => {
    const s = requirePermission(ctx, 'manage_customers', 'create_invoices');
    return partiesFinanceRepo.saveCustomer(ctx.db, s, {
      ...input,
      customerPhoto: validateCustomerPhotoPath(ctx.businessAssetsDir, input.customerPhoto),
      businessId: s.businessId,
    });
  });
  handle(ctx, 'customers:setActive', (id: number, isActive: boolean) => {
    const s = requirePermission(ctx, 'manage_customers');
    partiesFinanceRepo.setCustomerActive(ctx.db, s, id, s.businessId, isActive);
    return true;
  });
  handle(ctx, 'customers:details', (id: number) => {
    const s = requireSession(ctx);
    return partiesFinanceRepo.getCustomerDetails(ctx.db, s.businessId, id);
  });
  handle(ctx, 'customers:receivePayment', (input: Omit<Parameters<typeof partiesFinanceRepo.receiveCustomerPayment>[2], 'businessId'>) => {
    const s = requirePermission(ctx, 'manage_customers', 'access_financials', 'create_invoices');
    return partiesFinanceRepo.receiveCustomerPayment(ctx.db, s, { ...input, businessId: s.businessId });
  });

  handle(ctx, 'suppliers:list', (params: Omit<Parameters<typeof partiesFinanceRepo.listSuppliers>[1], 'businessId'>) => {
    const s = requireSession(ctx);
    return partiesFinanceRepo.listSuppliers(ctx.db, { ...params, businessId: s.businessId });
  });
  handle(ctx, 'suppliers:save', (input: Omit<Parameters<typeof partiesFinanceRepo.saveSupplier>[2], 'businessId'>) => {
    const s = requirePermission(ctx, 'manage_suppliers', 'manage_purchases');
    return partiesFinanceRepo.saveSupplier(ctx.db, s, { ...input, businessId: s.businessId });
  });
  handle(ctx, 'suppliers:details', (id: number) => {
    const s = requireSession(ctx);
    return partiesFinanceRepo.getSupplierDetails(ctx.db, s.businessId, id);
  });
  handle(ctx, 'suppliers:pay', (input: Omit<Parameters<typeof partiesFinanceRepo.paySupplier>[2], 'businessId'>) => {
    const s = requirePermission(ctx, 'manage_suppliers', 'manage_purchases', 'access_financials');
    return partiesFinanceRepo.paySupplier(ctx.db, s, { ...input, businessId: s.businessId });
  });

  handle(ctx, 'accounts:list', () => {
    const s = requireSession(ctx);
    return partiesFinanceRepo.listAccounts(ctx.db, s.businessId);
  });
  handle(ctx, 'accounts:create', (input: Omit<Parameters<typeof partiesFinanceRepo.createAccount>[2], 'businessId'>) => {
    const s = requirePermission(ctx, 'access_financials');
    return partiesFinanceRepo.createAccount(ctx.db, s, { ...input, businessId: s.businessId });
  });
  handle(ctx, 'accounts:recordEntry', (input: Omit<Parameters<typeof partiesFinanceRepo.recordCashBankEntry>[2], 'businessId'>) => {
    const s = requirePermission(ctx, 'access_financials');
    return partiesFinanceRepo.recordCashBankEntry(ctx.db, s, { ...input, businessId: s.businessId });
  });
  handle(ctx, 'accounts:listTransactions', (params: Omit<Parameters<typeof partiesFinanceRepo.listAccountTransactions>[1], 'businessId'>) => {
    const s = requirePermission(ctx, 'access_financials', 'view_reports');
    return partiesFinanceRepo.listAccountTransactions(ctx.db, { ...params, businessId: s.businessId });
  });

  handle(ctx, 'expenses:listCategories', () => partiesFinanceRepo.listExpenseCategories(ctx.db, requireSession(ctx).businessId));
  handle(ctx, 'expenses:createCategory', (name: string) => {
    const s = requirePermission(ctx, 'manage_expenses');
    return partiesFinanceRepo.createExpenseCategory(ctx.db, s.businessId, name);
  });
  handle(ctx, 'expenses:list', (params: Omit<Parameters<typeof partiesFinanceRepo.listExpenses>[1], 'businessId'>) => {
    const s = requirePermission(ctx, 'manage_expenses', 'access_financials', 'view_reports');
    return partiesFinanceRepo.listExpenses(ctx.db, { ...params, businessId: s.businessId });
  });
  handle(ctx, 'expenses:create', (input: Omit<Parameters<typeof partiesFinanceRepo.createExpense>[2], 'businessId' | 'branchId'>) => {
    const s = requirePermission(ctx, 'manage_expenses');
    return partiesFinanceRepo.createExpense(ctx.db, s, { ...input, businessId: s.businessId, branchId: s.branchId });
  });
  handle(ctx, 'expenses:reverse', (expenseId: number, reason: string) => {
    const s = requirePermission(ctx, 'manage_expenses');
    return partiesFinanceRepo.reverseExpense(ctx.db, s, { businessId: s.businessId, expenseId, reason });
  });

  handle(ctx, 'daybook:get', (dateFrom: string, dateTo: string) => {
    const s = requirePermission(ctx, 'access_financials', 'view_reports');
    return partiesFinanceRepo.getDayBook(ctx.db, { businessId: s.businessId, dateFrom, dateTo });
  });

  // Dashboard & Reports
  handle(ctx, 'dashboard:metrics', (dateFrom: string, dateTo: string) => {
    const s = requireSession(ctx);
    return reportsRepo.getDashboardMetrics(ctx.db, { businessId: s.businessId, dateFrom, dateTo });
  });

  handle(ctx, 'reports:run', (params: Omit<Parameters<typeof reportsRepo.runReportQuery>[1], 'businessId'>) => {
    const s = requirePermission(ctx, 'view_reports', 'access_financials');
    return reportsRepo.runReportQuery(ctx.db, { ...params, businessId: s.businessId });
  });

  // Templates, Printing, PDF, Excel, CSV, Share
  handle(ctx, 'templates:list', () => settingsBackupRepo.listDocumentTemplates(ctx.db, requireSession(ctx).businessId));
  handle(ctx, 'templates:save', (input: Omit<Parameters<typeof settingsBackupRepo.saveDocumentTemplate>[2], 'businessId'>) => {
    const s = requirePermission(ctx, 'manage_settings');
    return settingsBackupRepo.saveDocumentTemplate(ctx.db, s, { ...input, businessId: s.businessId });
  });

  handle(ctx, 'print:listPrinters', () => {
    requireSession(ctx);
    return listSystemPrinters(getMainWindow());
  });

  handle(
    ctx,
    'print:document',
    (
      html: string,
      options: { printerName?: string; silent?: boolean; paperSize?: PaperSize; customWidthMm?: number; customHeightMm?: number; orientation?: 'portrait' | 'landscape' }
    ) => {
      requireSession(ctx);
      return printHtmlDocument(html, options);
    }
  );

  handle(
    ctx,
    'print:exportPdf',
    (
      html: string,
      options: { suggestedFilename: string; paperSize?: PaperSize; customWidthMm?: number; customHeightMm?: number; orientation?: 'portrait' | 'landscape' }
    ) => {
      requireSession(ctx);
      return exportHtmlToPdf(getMainWindow(), html, options);
    }
  );

  handle(ctx, 'print:shareFile', (filePath: string) => {
    requireSession(ctx);
    return shareSavedFile(filePath);
  });

  handle(
    ctx,
    'export:spreadsheet',
    async (params: {
      format: 'xlsx' | 'csv';
      suggestedFilename: string;
      sheetName: string;
      columns: Array<{ key: string; header: string; width?: number }>;
      rows: Array<Record<string, unknown>>;
    }) => {
      requirePermission(ctx, 'export_reports', 'view_reports', 'view_invoices', 'manage_inventory');
      const win = getMainWindow();
      const opts: Electron.SaveDialogOptions = {
        title: `Export ${params.format.toUpperCase()}`,
        defaultPath: params.suggestedFilename,
        filters: [
          params.format === 'xlsx'
            ? { name: 'Excel Workbook', extensions: ['xlsx'] }
            : { name: 'CSV Spreadsheet', extensions: ['csv'] },
        ],
      };
      const res = win ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts);
      if (res.canceled || !res.filePath) return null;
      return exportRowsToSpreadsheet({
        format: params.format,
        filePath: res.filePath,
        sheetName: params.sheetName,
        columns: params.columns,
        rows: params.rows,
      });
    }
  );

  // Backups & Data Safety
  handle(ctx, 'backup:status', () => {
    const s = requireSession(ctx);
    return {
      status: settingsBackupRepo.getDataSafetyStatus(ctx.db, s.businessId),
      history: settingsBackupRepo.listBackupHistory(ctx.db, s.businessId),
      auditLogs: ctx.db.all(
        `SELECT * FROM audit_logs WHERE business_id = ? ORDER BY id DESC LIMIT 100`,
        s.businessId
      ),
      recentSystemLogs: ctx.logger.readRecent(80),
    };
  });

  handle(ctx, 'backup:createManual', async (params: { targetDir?: string; passphrase?: string }) => {
    const s = requirePermission(ctx, 'manage_backups');
    const profile = settingsBackupRepo.getBusinessProfile(ctx.db, s.businessId);
    const dir = params.targetDir?.trim() || ctx.getBackupDirectory(s.businessId);
    return settingsBackupRepo.createVerifiedBackup(ctx.db, {
      businessId: s.businessId,
      backupType: 'manual',
      backupDir: dir,
      assetsDir: ctx.businessAssetsDir,
      passphrase: params.passphrase,
      createdBy: s.id,
      retentionDays: profile.backupRetentionDays,
    });
  });

  handle(ctx, 'backup:pickFile', async () => {
    requirePermission(ctx, 'manage_backups');
    const win = getMainWindow();
    const opts: Electron.OpenDialogOptions = {
      title: 'Select Backup File to Verify & Restore',
      properties: ['openFile'],
      filters: [{ name: 'Code Fusion Backup', extensions: ['sqlite', 'cfpbak', 'db'] }],
    };
    const res = win ? await dialog.showOpenDialog(win, opts) : await dialog.showOpenDialog(opts);
    if (res.canceled || res.filePaths.length === 0) return null;
    return res.filePaths[0];
  });

  handle(ctx, 'backup:verify', async (filePath: string, passphrase?: string) => {
    requirePermission(ctx, 'manage_backups');
    const verified = await settingsBackupRepo.verifyBackupFile(filePath, passphrase);
    try {
      return { valid: verified.valid, isEncrypted: verified.isEncrypted };
    } finally {
      fs.rmSync(verified.tempSqlitePath, { force: true });
    }
  });

  handle(ctx, 'backup:restore', async (filePath: string, passphrase?: string) => {
    requirePermission(ctx, 'manage_backups');
    return ctx.restoreFromBackup(filePath, passphrase);
  });
}
