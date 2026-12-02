import { contextBridge, ipcRenderer } from 'electron';
import type { ApiResponse } from '../shared/types';

function invoke<T = unknown>(channel: string, ...args: unknown[]): Promise<ApiResponse<T>> {
  return ipcRenderer.invoke(channel, ...args);
}

const cfpApi = {
  // App & Auth
  bootstrapState: () => invoke('app:bootstrapState'),
  completeSetup: (input: unknown) => invoke('auth:completeSetup', input),
  login: (username: string, password: string) => invoke('auth:login', username, password),
  logout: () => invoke('auth:logout'),
  verifyPin: (pin: string) => invoke('auth:verifyPin', pin),
  changePassword: (currentPassword: string, newPassword: string) =>
    invoke('auth:changePassword', currentPassword, newPassword),
  getRecoveryQuestion: (username: string) => invoke('auth:getRecoveryQuestion', username),
  recoverPassword: (params: unknown) => invoke('auth:recoverPassword', params),

  // Users
  listUsers: () => invoke('users:list'),
  createUser: (input: unknown) => invoke('users:create', input),
  updateUser: (input: unknown) => invoke('users:update', input),

  // Business / Branch / Settings
  switchBusiness: (businessId: number, branchId?: number) => invoke('business:switch', businessId, branchId),
  createBusiness: (input: unknown) => invoke('business:create', input),
  createBranch: (input: unknown) => invoke('branch:create', input),
  updateBusinessSettings: (updates: unknown) => invoke('settings:updateBusiness', updates),
  pickImage: (prefix: string, registrationMode?: boolean) => invoke('settings:pickImage', prefix, registrationMode),
  pickDirectory: (registrationMode?: boolean) => invoke('settings:pickDirectory', registrationMode),
  globalSearch: (query: string) => invoke('search:global', query),

  // Products & Inventory
  listProducts: (params: unknown) => invoke('products:list', params),
  findProductByBarcode: (code: string) => invoke('products:findBarcode', code),
  createProduct: (input: unknown) => invoke('products:create', input),
  updateProduct: (input: unknown) => invoke('products:update', input),
  archiveProduct: (productId: number, archive: boolean) => invoke('products:archive', productId, archive),
  deleteProduct: (productId: number) => invoke('products:delete', productId),
  duplicateProduct: (productId: number) => invoke('products:duplicate', productId),
  bulkImportProducts: () => invoke('products:bulkImport'),
  listCategories: () => invoke('categories:list'),
  saveCategory: (input: unknown) => invoke('categories:save', input),
  deleteCategory: (id: number) => invoke('categories:delete', id),
  listBrands: () => invoke('brands:list'),
  saveBrand: (input: unknown) => invoke('brands:save', input),
  listUnits: () => invoke('units:list'),
  saveUnit: (input: unknown) => invoke('units:save', input),
  adjustInventory: (input: unknown) => invoke('inventory:adjust', input),
  listStockAdjustments: (params: unknown) => invoke('inventory:listAdjustments', params),
  listStockMovements: (params: unknown) => invoke('inventory:listMovements', params),

  // Sales & Quotations
  listSales: (params: unknown) => invoke('sales:list', params),
  getSale: (id: number) => invoke('sales:get', id),
  createSale: (input: unknown) => invoke('sales:create', input),
  updateDraftSale: (id: number, input: unknown) => invoke('sales:updateDraft', id, input),
  replaceCompletedSale: (id: number, input: unknown) => invoke('sales:replaceCompleted', id, input),
  completeDraftSale: (params: unknown) => invoke('sales:completeDraft', params),
  voidSale: (saleId: number, reason: string) => invoke('sales:void', saleId, reason),
  listHeldBills: () => invoke('heldBills:list'),
  holdBill: (params: unknown) => invoke('heldBills:hold', params),
  deleteHeldBill: (id: number) => invoke('heldBills:delete', id),
  listQuotations: (params: unknown) => invoke('quotations:list', params),
  getQuotation: (id: number) => invoke('quotations:get', id),
  createQuotation: (input: unknown) => invoke('quotations:create', input),
  updateQuotation: (id: number, input: unknown) => invoke('quotations:update', id, input),
  updateQuotationStatus: (id: number, status: string) => invoke('quotations:updateStatus', id, status),

  // Purchases
  listPurchases: (params: unknown) => invoke('purchases:list', params),
  getPurchase: (id: number) => invoke('purchases:get', id),
  createPurchase: (input: unknown) => invoke('purchases:create', input),
  editPurchase: (purchaseId: number, input: unknown) => invoke('purchases:edit', purchaseId, input),
  reversePurchase: (purchaseId: number, reason: string) => invoke('purchases:reverse', purchaseId, reason),

  // Returns
  listCreditNotes: (params: unknown) => invoke('creditNotes:list', params),
  getCreditNote: (id: number) => invoke('creditNotes:get', id),
  createCreditNote: (input: unknown) => invoke('creditNotes:create', input),
  listDebitNotes: (params: unknown) => invoke('debitNotes:list', params),
  getDebitNote: (id: number) => invoke('debitNotes:get', id),
  createDebitNote: (input: unknown) => invoke('debitNotes:create', input),

  // Parties, Cash/Bank, Expenses, Day Book
  listCustomers: (params: unknown) => invoke('customers:list', params),
  customerSummary: () => invoke('customers:summary'),
  saveCustomer: (input: unknown) => invoke('customers:save', input),
  setCustomerActive: (id: number, isActive: boolean) => invoke('customers:setActive', id, isActive),
  getCustomerDetails: (id: number) => invoke('customers:details', id),
  receiveCustomerPayment: (input: unknown) => invoke('customers:receivePayment', input),
  listSuppliers: (params: unknown) => invoke('suppliers:list', params),
  saveSupplier: (input: unknown) => invoke('suppliers:save', input),
  getSupplierDetails: (id: number) => invoke('suppliers:details', id),
  paySupplier: (input: unknown) => invoke('suppliers:pay', input),
  listAccounts: () => invoke('accounts:list'),
  createAccount: (input: unknown) => invoke('accounts:create', input),
  recordAccountEntry: (input: unknown) => invoke('accounts:recordEntry', input),
  listAccountTransactions: (params: unknown) => invoke('accounts:listTransactions', params),
  listExpenseCategories: () => invoke('expenses:listCategories'),
  createExpenseCategory: (name: string) => invoke('expenses:createCategory', name),
  listExpenses: (params: unknown) => invoke('expenses:list', params),
  createExpense: (input: unknown) => invoke('expenses:create', input),
  reverseExpense: (expenseId: number, reason: string) => invoke('expenses:reverse', expenseId, reason),
  getDayBook: (dateFrom: string, dateTo: string) => invoke('daybook:get', dateFrom, dateTo),

  // Dashboard & Reports
  getDashboardMetrics: (dateFrom: string, dateTo: string) => invoke('dashboard:metrics', dateFrom, dateTo),
  runReport: (params: unknown) => invoke('reports:run', params),

  // Templates, Printing, PDF, Exports
  listTemplates: () => invoke('templates:list'),
  saveTemplate: (input: unknown) => invoke('templates:save', input),
  listPrinters: () => invoke('print:listPrinters'),
  printDocument: (html: string, options: unknown) => invoke('print:document', html, options),
  exportPdf: (html: string, options: unknown) => invoke('print:exportPdf', html, options),
  shareFile: (filePath: string) => invoke('print:shareFile', filePath),
  exportSpreadsheet: (params: unknown) => invoke('export:spreadsheet', params),

  // Backup & Safety
  getBackupStatus: () => invoke('backup:status'),
  createManualBackup: (params: unknown) => invoke('backup:createManual', params),
  pickBackupFile: () => invoke('backup:pickFile'),
  verifyBackup: (filePath: string, passphrase?: string) => invoke('backup:verify', filePath, passphrase),
  restoreBackup: (filePath: string, passphrase?: string) => invoke('backup:restore', filePath, passphrase),
};

contextBridge.exposeInMainWorld('cfpApi', cfpApi);
