"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerAllIpcHandlers = registerAllIpcHandlers;
const electron_1 = require("electron");
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const errors_1 = require("../../database/errors");
const customerPhoto_1 = require("./customerPhoto");
const authRepo = __importStar(require("../../database/repositories/authRepo"));
const catalogRepo = __importStar(require("../../database/repositories/catalogRepo"));
const salesRepo = __importStar(require("../../database/repositories/salesRepo"));
const purchasesRepo = __importStar(require("../../database/repositories/purchasesRepo"));
const returnsRepo = __importStar(require("../../database/repositories/returnsRepo"));
const partiesFinanceRepo = __importStar(require("../../database/repositories/partiesFinanceRepo"));
const reportsRepo = __importStar(require("../../database/repositories/reportsRepo"));
const settingsBackupRepo = __importStar(require("../../database/repositories/settingsBackupRepo"));
const printService_1 = require("../main/printService");
const excelCsvService_1 = require("../main/excelCsvService");
const calculations_1 = require("../shared/calculations");
function requireSession(ctx) {
    if (!ctx.currentSession) {
        throw new errors_1.AppError('UNAUTHORIZED', 'Authentication required. Please sign in to continue.', undefined, 401);
    }
    return ctx.currentSession;
}
function requirePermission(ctx, ...permissions) {
    const session = requireSession(ctx);
    if (session.isOwner)
        return session;
    const hasAny = permissions.some((p) => session.permissions.includes(p));
    if (!hasAny) {
        throw new errors_1.AppError('FORBIDDEN', 'You do not have permission to perform this action.', undefined, 403);
    }
    return session;
}
function sanitizeImageUpload(ctx, sourceFilePath, prefix) {
    if (!node_fs_1.default.existsSync(sourceFilePath)) {
        throw new errors_1.AppError('NOT_FOUND', 'Selected image file was not found.');
    }
    const ext = node_path_1.default.extname(sourceFilePath).toLowerCase();
    if (!['.jpg', '.jpeg', '.png', '.webp'].includes(ext)) {
        throw new errors_1.AppError('VALIDATION_ERROR', 'Only JPG, PNG, or WebP images are supported.');
    }
    const stat = node_fs_1.default.statSync(sourceFilePath);
    if (stat.size > 5 * 1024 * 1024) {
        throw new errors_1.AppError('VALIDATION_ERROR', 'Image file must be smaller than 5 MB.');
    }
    const safePrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40) || 'img';
    const destName = `${safePrefix}-${Date.now()}${ext}`;
    const destPath = node_path_1.default.join(ctx.businessAssetsDir, destName);
    node_fs_1.default.copyFileSync(sourceFilePath, destPath);
    return destPath;
}
function getProductImageDataUri(ctx, imagePath) {
    if (!imagePath || !node_fs_1.default.existsSync(imagePath))
        return null;
    const assetRoot = node_fs_1.default.realpathSync(ctx.businessAssetsDir);
    const realPath = node_fs_1.default.realpathSync(imagePath);
    const relativePath = node_path_1.default.relative(assetRoot, realPath);
    if (!relativePath || relativePath === '..' || relativePath.startsWith(`..${node_path_1.default.sep}`) || node_path_1.default.isAbsolute(relativePath)) {
        return null;
    }
    const mimeTypeByExtension = {
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.png': 'image/png',
        '.webp': 'image/webp',
    };
    const mimeType = mimeTypeByExtension[node_path_1.default.extname(realPath).toLowerCase()];
    if (!mimeType)
        return null;
    const stat = node_fs_1.default.statSync(realPath);
    if (!stat.isFile() || stat.size > 5 * 1024 * 1024)
        return null;
    return `data:${mimeType};base64,${node_fs_1.default.readFileSync(realPath).toString('base64')}`;
}
function handle(ctx, channel, fn) {
    electron_1.ipcMain.handle(channel, async (_event, ...args) => {
        try {
            const data = await fn(...args);
            return { ok: true, data };
        }
        catch (err) {
            const mapped = (0, errors_1.mapSqliteError)(err);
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
function registerAllIpcHandlers(ctx, getMainWindow) {
    // System & Auth
    handle(ctx, 'app:bootstrapState', () => {
        const setupComplete = authRepo.hasSetupCompleted(ctx.db);
        const defaultLogo = (0, printService_1.resolveLogoDataUri)(ctx.appRootDir);
        let activeBusiness = null;
        let businesses = [];
        let branches = [];
        let defaultPrintableTemplate = null;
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
            appVersion: electron_1.app.getVersion() || '1.0.0',
            setupComplete,
            session: ctx.currentSession,
            activeBusinessId: ctx.activeBusinessId,
            activeBusiness,
            defaultPrintableTemplate,
            businesses,
            branches,
            defaultLogoDataUri: defaultLogo,
            customLogoDataUri: activeBusiness?.logoPath
                ? (0, printService_1.resolveLogoDataUri)(ctx.appRootDir, activeBusiness.logoPath)
                : defaultLogo,
            defaultBackupDir: ctx.defaultBackupDir,
        };
    });
    handle(ctx, 'auth:completeSetup', (input) => {
        const res = authRepo.completeInitialSetup(ctx.db, {
            ...input,
            backupDirectory: input.backupDirectory || ctx.defaultBackupDir,
        });
        ctx.currentSession = res.session;
        ctx.activeBusinessId = res.businessId;
        return res;
    });
    handle(ctx, 'auth:login', (username, password) => {
        const session = authRepo.authenticateUser(ctx.db, username, password);
        ctx.currentSession = session;
        ctx.activeBusinessId = session.businessId;
        return session;
    });
    handle(ctx, 'auth:logout', () => {
        ctx.currentSession = null;
        return true;
    });
    handle(ctx, 'auth:verifyPin', (pin) => {
        const session = requireSession(ctx);
        const ok = authRepo.verifyUserPin(ctx.db, session.id, pin);
        if (!ok) {
            throw new errors_1.AppError('UNAUTHORIZED', 'Incorrect PIN or password.', undefined, 401);
        }
        return true;
    });
    handle(ctx, 'auth:changePassword', (currentPassword, newPassword) => {
        const session = requireSession(ctx);
        authRepo.changeUserPassword(ctx.db, session.id, currentPassword, newPassword);
        return true;
    });
    handle(ctx, 'auth:getRecoveryQuestion', (username) => {
        return authRepo.getRecoveryQuestion(ctx.db, username);
    });
    handle(ctx, 'auth:recoverPassword', (params) => {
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
    handle(ctx, 'users:create', (input) => {
        const session = requirePermission(ctx, 'manage_users');
        return authRepo.createUserAccount(ctx.db, session, {
            ...input,
            businessId: ctx.activeBusinessId,
        });
    });
    handle(ctx, 'users:update', (input) => {
        const session = requirePermission(ctx, 'manage_users');
        authRepo.updateUserAccount(ctx.db, session, input);
        return true;
    });
    // Business / Branch switching & Settings
    handle(ctx, 'business:switch', (businessId, branchId) => {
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
    handle(ctx, 'business:create', (input) => {
        const session = requirePermission(ctx, 'manage_settings');
        return settingsBackupRepo.createBusinessProfile(ctx.db, session, input);
    });
    handle(ctx, 'branch:create', (input) => {
        const session = requirePermission(ctx, 'manage_settings');
        return settingsBackupRepo.createBranch(ctx.db, session, {
            ...input,
            businessId: ctx.activeBusinessId,
        });
    });
    handle(ctx, 'settings:updateBusiness', (updates) => {
        const session = requirePermission(ctx, 'manage_settings');
        return settingsBackupRepo.updateBusinessSettings(ctx.db, session, ctx.activeBusinessId, updates);
    });
    handle(ctx, 'settings:pickImage', async (prefix, registrationMode = false) => {
        if (authRepo.hasSetupCompleted(ctx.db) && !registrationMode)
            requireSession(ctx);
        const win = getMainWindow();
        const opts = {
            title: 'Select Image',
            properties: ['openFile'],
            filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
        };
        const res = win ? await electron_1.dialog.showOpenDialog(win, opts) : await electron_1.dialog.showOpenDialog(opts);
        if (res.canceled || res.filePaths.length === 0)
            return null;
        const savedPath = sanitizeImageUpload(ctx, res.filePaths[0], prefix || 'img');
        return {
            filePath: savedPath,
            dataUri: (0, printService_1.resolveLogoDataUri)(ctx.appRootDir, savedPath),
        };
    });
    handle(ctx, 'settings:pickDirectory', async (registrationMode = false) => {
        if (authRepo.hasSetupCompleted(ctx.db) && !registrationMode) {
            requirePermission(ctx, 'manage_backups', 'manage_settings');
        }
        const win = getMainWindow();
        const opts = {
            title: 'Select Folder',
            properties: ['openDirectory', 'createDirectory'],
        };
        const res = win ? await electron_1.dialog.showOpenDialog(win, opts) : await electron_1.dialog.showOpenDialog(opts);
        if (res.canceled || res.filePaths.length === 0)
            return null;
        return res.filePaths[0];
    });
    // Global Search
    handle(ctx, 'search:global', (query) => {
        const session = requireSession(ctx);
        const q = `%${query.trim()}%`;
        if (!query.trim())
            return { products: [], customers: [], sales: [], purchases: [] };
        const products = ctx.db.all(`SELECT id, name, sku, barcode, selling_price_paise, current_stock_milli FROM products
       WHERE business_id = ? AND is_archived = 0 AND (name LIKE ? OR sku LIKE ? OR barcode LIKE ?) LIMIT 8`, session.businessId, q, q, q);
        const customers = ctx.db.all(`SELECT id, name, phone, current_balance_paise FROM customers
       WHERE business_id = ? AND is_active = 1 AND (name LIKE ? OR phone LIKE ?) LIMIT 8`, session.businessId, q, q);
        const sales = ctx.db.all(`SELECT id, invoice_number, sale_date, customer_name, total_paise, status FROM sales
       WHERE business_id = ? AND (invoice_number LIKE ? OR customer_name LIKE ? OR customer_phone LIKE ?) ORDER BY id DESC LIMIT 8`, session.businessId, q, q, q);
        const purchases = ctx.db.all(`SELECT id, purchase_number, purchase_date, supplier_name, total_paise, status FROM purchases
       WHERE business_id = ? AND (purchase_number LIKE ? OR supplier_name LIKE ? OR supplier_invoice_no LIKE ?) ORDER BY id DESC LIMIT 8`, session.businessId, q, q, q);
        return { products, customers, sales, purchases };
    });
    // Catalog & Inventory
    handle(ctx, 'products:list', (params) => {
        const session = requireSession(ctx);
        return catalogRepo.listProducts(ctx.db, { ...params, businessId: session.businessId });
    });
    handle(ctx, 'products:findBarcode', (code) => {
        const session = requireSession(ctx);
        const product = catalogRepo.findProductByBarcodeOrSku(ctx.db, session.businessId, code);
        if (!product || !product.imagePath)
            return product;
        const imageDataUri = getProductImageDataUri(ctx, product.imagePath);
        return imageDataUri ? { ...product, imageDataUri } : product;
    });
    handle(ctx, 'products:create', (input) => {
        const session = requirePermission(ctx, 'manage_inventory');
        return catalogRepo.createProduct(ctx.db, session, {
            ...input,
            businessId: session.businessId,
            branchId: session.branchId,
        });
    });
    handle(ctx, 'products:update', (input) => {
        const session = requirePermission(ctx, 'manage_inventory');
        return catalogRepo.updateProduct(ctx.db, session, {
            ...input,
            businessId: session.businessId,
            branchId: session.branchId,
        });
    });
    handle(ctx, 'products:archive', (productId, archive) => {
        const session = requirePermission(ctx, 'manage_inventory');
        return catalogRepo.archiveProduct(ctx.db, session, session.businessId, productId, archive);
    });
    handle(ctx, 'products:delete', (productId) => {
        const session = requirePermission(ctx, 'manage_inventory');
        catalogRepo.deleteProduct(ctx.db, session, session.businessId, productId);
        return true;
    });
    handle(ctx, 'products:duplicate', (productId) => {
        const session = requirePermission(ctx, 'manage_inventory');
        return catalogRepo.duplicateProduct(ctx.db, session, session.businessId, session.branchId, productId);
    });
    handle(ctx, 'products:bulkImport', async () => {
        const session = requirePermission(ctx, 'manage_inventory');
        const win = getMainWindow();
        const opts = {
            title: 'Import Products from CSV or Excel',
            properties: ['openFile'],
            filters: [{ name: 'Spreadsheets', extensions: ['csv', 'xlsx'] }],
        };
        const res = win ? await electron_1.dialog.showOpenDialog(win, opts) : await electron_1.dialog.showOpenDialog(opts);
        if (res.canceled || res.filePaths.length === 0)
            return { imported: 0, errors: [] };
        const rows = await (0, excelCsvService_1.parseProductSpreadsheet)(res.filePaths[0]);
        let imported = 0;
        const errors = [];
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
                        purchasePricePaise: (0, calculations_1.toPaise)(r.purchasePrice),
                        sellingPricePaise: (0, calculations_1.toPaise)(r.sellingPrice),
                        wholesalePricePaise: (0, calculations_1.toPaise)(r.wholesalePrice),
                        openingStockMilli: (0, calculations_1.toMilliUnits)(r.openingStock),
                        minStockMilli: (0, calculations_1.toMilliUnits)(r.minStock),
                        description: r.description,
                        warrantyMonths: r.warrantyMonths,
                        serviceDetails: r.serviceDetails,
                    });
                    imported += 1;
                }
                catch (e) {
                    errors.push(`Row ${i + 2} (${r.name}): ${e instanceof Error ? e.message : String(e)}`);
                }
            }
        });
        return { imported, errors };
    });
    handle(ctx, 'categories:list', () => catalogRepo.listCategories(ctx.db, requireSession(ctx).businessId));
    handle(ctx, 'categories:save', (input) => {
        const s = requirePermission(ctx, 'manage_inventory');
        return catalogRepo.saveCategory(ctx.db, s, { ...input, businessId: s.businessId });
    });
    handle(ctx, 'categories:delete', (id) => {
        const s = requirePermission(ctx, 'manage_inventory');
        catalogRepo.deleteCategory(ctx.db, s, s.businessId, id);
        return true;
    });
    handle(ctx, 'brands:list', () => catalogRepo.listBrands(ctx.db, requireSession(ctx).businessId));
    handle(ctx, 'brands:save', (input) => {
        const s = requirePermission(ctx, 'manage_inventory');
        return catalogRepo.saveBrand(ctx.db, s, { ...input, businessId: s.businessId });
    });
    handle(ctx, 'units:list', () => catalogRepo.listUnits(ctx.db, requireSession(ctx).businessId));
    handle(ctx, 'units:save', (input) => {
        const s = requirePermission(ctx, 'manage_inventory');
        return catalogRepo.saveUnit(ctx.db, s, { ...input, businessId: s.businessId });
    });
    handle(ctx, 'inventory:adjust', (input) => {
        const s = requirePermission(ctx, 'manage_inventory');
        return catalogRepo.createStockAdjustment(ctx.db, s, {
            ...input,
            businessId: s.businessId,
            branchId: s.branchId,
        });
    });
    handle(ctx, 'inventory:listAdjustments', (params) => {
        const s = requireSession(ctx);
        return catalogRepo.listStockAdjustments(ctx.db, { ...params, businessId: s.businessId });
    });
    handle(ctx, 'inventory:listMovements', (params) => {
        const s = requireSession(ctx);
        return catalogRepo.listStockMovements(ctx.db, { ...params, businessId: s.businessId });
    });
    // Sales, Held Bills, Quotations
    handle(ctx, 'sales:list', (params) => {
        const s = requirePermission(ctx, 'view_invoices');
        return salesRepo.listSales(ctx.db, { ...params, businessId: s.businessId });
    });
    handle(ctx, 'sales:get', (saleId) => {
        const s = requirePermission(ctx, 'view_invoices');
        return salesRepo.getSaleById(ctx.db, s.businessId, saleId);
    });
    handle(ctx, 'sales:create', (input) => {
        const s = requirePermission(ctx, 'create_invoices');
        return salesRepo.createSale(ctx.db, s, {
            ...input,
            businessId: s.businessId,
            branchId: s.branchId,
        });
    });
    handle(ctx, 'sales:updateDraft', (saleId, input) => {
        const s = requirePermission(ctx, 'edit_invoices');
        return salesRepo.updateDraftSale(ctx.db, s, s.businessId, saleId, input);
    });
    handle(ctx, 'sales:replaceCompleted', (saleId, input) => {
        const s = requirePermission(ctx, 'edit_invoices');
        requirePermission(ctx, 'void_invoices');
        requirePermission(ctx, 'create_invoices');
        return salesRepo.replaceCompletedSale(ctx.db, s, s.businessId, saleId, input);
    });
    handle(ctx, 'sales:completeDraft', (params) => {
        const s = requirePermission(ctx, 'create_invoices');
        return salesRepo.completeDraftSale(ctx.db, s, { ...params, businessId: s.businessId });
    });
    handle(ctx, 'sales:void', (saleId, reason) => {
        const s = requirePermission(ctx, 'void_invoices');
        return salesRepo.voidSale(ctx.db, s, { businessId: s.businessId, saleId, reason });
    });
    handle(ctx, 'heldBills:list', () => salesRepo.listHeldBills(ctx.db, requireSession(ctx).businessId));
    handle(ctx, 'heldBills:hold', (params) => {
        const s = requirePermission(ctx, 'create_invoices');
        return salesRepo.holdBill(ctx.db, s, { ...params, businessId: s.businessId, branchId: s.branchId });
    });
    handle(ctx, 'heldBills:delete', (id) => {
        const s = requirePermission(ctx, 'create_invoices');
        salesRepo.deleteHeldBill(ctx.db, s.businessId, id);
        return true;
    });
    handle(ctx, 'quotations:list', (params) => {
        const s = requirePermission(ctx, 'view_invoices');
        return salesRepo.listQuotations(ctx.db, { ...params, businessId: s.businessId });
    });
    handle(ctx, 'quotations:get', (id) => {
        const s = requirePermission(ctx, 'view_invoices');
        return salesRepo.getQuotationById(ctx.db, s.businessId, id);
    });
    handle(ctx, 'quotations:create', (input) => {
        const s = requirePermission(ctx, 'create_invoices');
        return salesRepo.createQuotation(ctx.db, s, { ...input, businessId: s.businessId, branchId: s.branchId });
    });
    handle(ctx, 'quotations:update', (id, input) => {
        const s = requirePermission(ctx, 'edit_invoices', 'create_invoices');
        return salesRepo.updateQuotation(ctx.db, s, s.businessId, id, input);
    });
    handle(ctx, 'quotations:updateStatus', (id, status) => {
        const s = requirePermission(ctx, 'edit_invoices', 'create_invoices');
        return salesRepo.updateQuotationStatus(ctx.db, s, s.businessId, id, status);
    });
    // Purchases
    handle(ctx, 'purchases:list', (params) => {
        const s = requirePermission(ctx, 'manage_purchases', 'view_reports');
        return purchasesRepo.listPurchases(ctx.db, { ...params, businessId: s.businessId });
    });
    handle(ctx, 'purchases:get', (id) => {
        const s = requirePermission(ctx, 'manage_purchases', 'view_reports');
        return purchasesRepo.getPurchaseById(ctx.db, s.businessId, id);
    });
    handle(ctx, 'purchases:create', (input) => {
        const s = requirePermission(ctx, 'manage_purchases');
        return purchasesRepo.createPurchase(ctx.db, s, { ...input, businessId: s.businessId, branchId: s.branchId });
    });
    handle(ctx, 'purchases:edit', (purchaseId, input) => {
        const s = requirePermission(ctx, 'manage_purchases');
        return purchasesRepo.editPurchase(ctx.db, s, purchaseId, { ...input, businessId: s.businessId, branchId: s.branchId });
    });
    handle(ctx, 'purchases:reverse', (purchaseId, reason) => {
        const s = requirePermission(ctx, 'manage_purchases');
        return purchasesRepo.reversePurchase(ctx.db, s, { businessId: s.businessId, purchaseId, reason });
    });
    // Returns & Credit/Debit Notes
    handle(ctx, 'creditNotes:list', (params) => {
        const s = requirePermission(ctx, 'view_invoices');
        return returnsRepo.listCreditNotes(ctx.db, { ...params, businessId: s.businessId });
    });
    handle(ctx, 'creditNotes:get', (id) => {
        const s = requirePermission(ctx, 'view_invoices');
        return returnsRepo.getCreditNoteById(ctx.db, s.businessId, id);
    });
    handle(ctx, 'creditNotes:create', (input) => {
        const s = requirePermission(ctx, 'void_invoices', 'create_invoices');
        return returnsRepo.createCreditNote(ctx.db, s, { ...input, businessId: s.businessId, branchId: s.branchId });
    });
    handle(ctx, 'debitNotes:list', (params) => {
        const s = requirePermission(ctx, 'manage_purchases', 'view_reports');
        return returnsRepo.listDebitNotes(ctx.db, { ...params, businessId: s.businessId });
    });
    handle(ctx, 'debitNotes:get', (id) => {
        const s = requirePermission(ctx, 'manage_purchases', 'view_reports');
        return returnsRepo.getDebitNoteById(ctx.db, s.businessId, id);
    });
    handle(ctx, 'debitNotes:create', (input) => {
        const s = requirePermission(ctx, 'manage_purchases');
        return returnsRepo.createDebitNote(ctx.db, s, { ...input, businessId: s.businessId, branchId: s.branchId });
    });
    // Customers, Suppliers, Accounts, Expenses, Day Book
    handle(ctx, 'customers:list', (params) => {
        const s = requireSession(ctx);
        return partiesFinanceRepo.listCustomers(ctx.db, { ...params, businessId: s.businessId });
    });
    handle(ctx, 'customers:summary', () => {
        const s = requireSession(ctx);
        return partiesFinanceRepo.getCustomerSummary(ctx.db, s.businessId);
    });
    handle(ctx, 'customers:save', (input) => {
        const s = requirePermission(ctx, 'manage_customers', 'create_invoices');
        return partiesFinanceRepo.saveCustomer(ctx.db, s, {
            ...input,
            customerPhoto: (0, customerPhoto_1.validateCustomerPhotoPath)(ctx.businessAssetsDir, input.customerPhoto),
            businessId: s.businessId,
        });
    });
    handle(ctx, 'customers:setActive', (id, isActive) => {
        const s = requirePermission(ctx, 'manage_customers');
        partiesFinanceRepo.setCustomerActive(ctx.db, s, id, s.businessId, isActive);
        return true;
    });
    handle(ctx, 'customers:details', (id) => {
        const s = requireSession(ctx);
        return partiesFinanceRepo.getCustomerDetails(ctx.db, s.businessId, id);
    });
    handle(ctx, 'customers:receivePayment', (input) => {
        const s = requirePermission(ctx, 'manage_customers', 'access_financials', 'create_invoices');
        return partiesFinanceRepo.receiveCustomerPayment(ctx.db, s, { ...input, businessId: s.businessId });
    });
    handle(ctx, 'suppliers:list', (params) => {
        const s = requireSession(ctx);
        return partiesFinanceRepo.listSuppliers(ctx.db, { ...params, businessId: s.businessId });
    });
    handle(ctx, 'suppliers:save', (input) => {
        const s = requirePermission(ctx, 'manage_suppliers', 'manage_purchases');
        return partiesFinanceRepo.saveSupplier(ctx.db, s, { ...input, businessId: s.businessId });
    });
    handle(ctx, 'suppliers:details', (id) => {
        const s = requireSession(ctx);
        return partiesFinanceRepo.getSupplierDetails(ctx.db, s.businessId, id);
    });
    handle(ctx, 'suppliers:pay', (input) => {
        const s = requirePermission(ctx, 'manage_suppliers', 'manage_purchases', 'access_financials');
        return partiesFinanceRepo.paySupplier(ctx.db, s, { ...input, businessId: s.businessId });
    });
    handle(ctx, 'accounts:list', () => {
        const s = requireSession(ctx);
        return partiesFinanceRepo.listAccounts(ctx.db, s.businessId);
    });
    handle(ctx, 'accounts:create', (input) => {
        const s = requirePermission(ctx, 'access_financials');
        return partiesFinanceRepo.createAccount(ctx.db, s, { ...input, businessId: s.businessId });
    });
    handle(ctx, 'accounts:recordEntry', (input) => {
        const s = requirePermission(ctx, 'access_financials');
        return partiesFinanceRepo.recordCashBankEntry(ctx.db, s, { ...input, businessId: s.businessId });
    });
    handle(ctx, 'accounts:listTransactions', (params) => {
        const s = requirePermission(ctx, 'access_financials', 'view_reports');
        return partiesFinanceRepo.listAccountTransactions(ctx.db, { ...params, businessId: s.businessId });
    });
    handle(ctx, 'expenses:listCategories', () => partiesFinanceRepo.listExpenseCategories(ctx.db, requireSession(ctx).businessId));
    handle(ctx, 'expenses:createCategory', (name) => {
        const s = requirePermission(ctx, 'manage_expenses');
        return partiesFinanceRepo.createExpenseCategory(ctx.db, s.businessId, name);
    });
    handle(ctx, 'expenses:list', (params) => {
        const s = requirePermission(ctx, 'manage_expenses', 'access_financials', 'view_reports');
        return partiesFinanceRepo.listExpenses(ctx.db, { ...params, businessId: s.businessId });
    });
    handle(ctx, 'expenses:create', (input) => {
        const s = requirePermission(ctx, 'manage_expenses');
        return partiesFinanceRepo.createExpense(ctx.db, s, { ...input, businessId: s.businessId, branchId: s.branchId });
    });
    handle(ctx, 'expenses:reverse', (expenseId, reason) => {
        const s = requirePermission(ctx, 'manage_expenses');
        return partiesFinanceRepo.reverseExpense(ctx.db, s, { businessId: s.businessId, expenseId, reason });
    });
    handle(ctx, 'daybook:get', (dateFrom, dateTo) => {
        const s = requirePermission(ctx, 'access_financials', 'view_reports');
        return partiesFinanceRepo.getDayBook(ctx.db, { businessId: s.businessId, dateFrom, dateTo });
    });
    // Dashboard & Reports
    handle(ctx, 'dashboard:metrics', (dateFrom, dateTo) => {
        const s = requireSession(ctx);
        return reportsRepo.getDashboardMetrics(ctx.db, { businessId: s.businessId, dateFrom, dateTo });
    });
    handle(ctx, 'reports:run', (params) => {
        const s = requirePermission(ctx, 'view_reports', 'access_financials');
        return reportsRepo.runReportQuery(ctx.db, { ...params, businessId: s.businessId });
    });
    // Templates, Printing, PDF, Excel, CSV, Share
    handle(ctx, 'templates:list', () => settingsBackupRepo.listDocumentTemplates(ctx.db, requireSession(ctx).businessId));
    handle(ctx, 'templates:save', (input) => {
        const s = requirePermission(ctx, 'manage_settings');
        return settingsBackupRepo.saveDocumentTemplate(ctx.db, s, { ...input, businessId: s.businessId });
    });
    handle(ctx, 'print:listPrinters', () => {
        requireSession(ctx);
        return (0, printService_1.listSystemPrinters)(getMainWindow());
    });
    handle(ctx, 'print:document', (html, options) => {
        requireSession(ctx);
        return (0, printService_1.printHtmlDocument)(html, options);
    });
    handle(ctx, 'print:exportPdf', (html, options) => {
        requireSession(ctx);
        return (0, printService_1.exportHtmlToPdf)(getMainWindow(), html, options);
    });
    handle(ctx, 'print:shareFile', (filePath) => {
        requireSession(ctx);
        return (0, printService_1.shareSavedFile)(filePath);
    });
    handle(ctx, 'export:spreadsheet', async (params) => {
        requirePermission(ctx, 'export_reports', 'view_reports', 'view_invoices', 'manage_inventory');
        const win = getMainWindow();
        const opts = {
            title: `Export ${params.format.toUpperCase()}`,
            defaultPath: params.suggestedFilename,
            filters: [
                params.format === 'xlsx'
                    ? { name: 'Excel Workbook', extensions: ['xlsx'] }
                    : { name: 'CSV Spreadsheet', extensions: ['csv'] },
            ],
        };
        const res = win ? await electron_1.dialog.showSaveDialog(win, opts) : await electron_1.dialog.showSaveDialog(opts);
        if (res.canceled || !res.filePath)
            return null;
        return (0, excelCsvService_1.exportRowsToSpreadsheet)({
            format: params.format,
            filePath: res.filePath,
            sheetName: params.sheetName,
            columns: params.columns,
            rows: params.rows,
        });
    });
    // Backups & Data Safety
    handle(ctx, 'backup:status', () => {
        const s = requireSession(ctx);
        return {
            status: settingsBackupRepo.getDataSafetyStatus(ctx.db, s.businessId),
            history: settingsBackupRepo.listBackupHistory(ctx.db, s.businessId),
            auditLogs: ctx.db.all(`SELECT * FROM audit_logs WHERE business_id = ? ORDER BY id DESC LIMIT 100`, s.businessId),
            recentSystemLogs: ctx.logger.readRecent(80),
        };
    });
    handle(ctx, 'backup:createManual', async (params) => {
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
        const opts = {
            title: 'Select Backup File to Verify & Restore',
            properties: ['openFile'],
            filters: [{ name: 'Code Fusion Backup', extensions: ['sqlite', 'cfpbak', 'db'] }],
        };
        const res = win ? await electron_1.dialog.showOpenDialog(win, opts) : await electron_1.dialog.showOpenDialog(opts);
        if (res.canceled || res.filePaths.length === 0)
            return null;
        return res.filePaths[0];
    });
    handle(ctx, 'backup:verify', async (filePath, passphrase) => {
        requirePermission(ctx, 'manage_backups');
        const verified = await settingsBackupRepo.verifyBackupFile(filePath, passphrase);
        try {
            return { valid: verified.valid, isEncrypted: verified.isEncrypted };
        }
        finally {
            node_fs_1.default.rmSync(verified.tempSqlitePath, { force: true });
        }
    });
    handle(ctx, 'backup:restore', async (filePath, passphrase) => {
        requirePermission(ctx, 'manage_backups');
        return ctx.restoreFromBackup(filePath, passphrase);
    });
}
//# sourceMappingURL=registerHandlers.js.map