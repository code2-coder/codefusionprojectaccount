import type { ApiResponse } from '@shared/types';

declare global {
  interface Window {
    cfpApi: Record<string, (...args: unknown[]) => Promise<ApiResponse<unknown>>>;
  }
}

export class ClientApiError extends Error {
  public readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.code = code;
    this.name = 'ClientApiError';
  }
}

async function call<T>(method: string, ...args: unknown[]): Promise<T> {
  if (!window.cfpApi || typeof window.cfpApi[method] !== 'function') {
    throw new ClientApiError('IPC_UNAVAILABLE', `Desktop bridge method "${method}" is unavailable.`);
  }
  const res = (await window.cfpApi[method](...args)) as ApiResponse<T>;
  if (!res.ok) {
    throw new ClientApiError(res.error?.code ?? 'INTERNAL_ERROR', res.error?.message ?? 'Operation failed.');
  }
  return res.data as T;
}

export const api = {
  bootstrapState: <T = any>() => call<T>('bootstrapState'),
  completeSetup: <T = any>(input: unknown) => call<T>('completeSetup', input),
  login: <T = any>(username: string, password: string) => call<T>('login', username, password),
  logout: () => call<boolean>('logout'),
  verifyPin: (pin: string) => call<boolean>('verifyPin', pin),
  changePassword: (currentPassword: string, newPassword: string) =>
    call<boolean>('changePassword', currentPassword, newPassword),
  getRecoveryQuestion: (username: string) =>
    call<{ question: string | null; hasRecoveryKey: boolean }>('getRecoveryQuestion', username),
  recoverPassword: (params: unknown) => call<{ newRecoveryKey?: string }>('recoverPassword', params),

  listUsers: <T = any>() => call<T>('listUsers'),
  createUser: <T = any>(input: unknown) => call<T>('createUser', input),
  updateUser: (input: unknown) => call<boolean>('updateUser', input),

  switchBusiness: <T = any>(businessId: number, branchId?: number) => call<T>('switchBusiness', businessId, branchId),
  createBusiness: <T = any>(input: unknown) => call<T>('createBusiness', input),
  createBranch: <T = any>(input: unknown) => call<T>('createBranch', input),
  updateBusinessSettings: <T = any>(updates: unknown) => call<T>('updateBusinessSettings', updates),
  pickImage: (prefix: string, registrationMode?: boolean) =>
    call<{ filePath: string; dataUri: string } | null>('pickImage', prefix, registrationMode),
  pickDirectory: (registrationMode?: boolean) => call<string | null>('pickDirectory', registrationMode),
  globalSearch: <T = any>(query: string) => call<T>('globalSearch', query),

  listProducts: <T = any>(params: unknown) => call<T>('listProducts', params),
  findProductByBarcode: <T = any>(code: string) => call<T>('findProductByBarcode', code),
  createProduct: <T = any>(input: unknown) => call<T>('createProduct', input),
  updateProduct: <T = any>(input: unknown) => call<T>('updateProduct', input),
  archiveProduct: <T = any>(productId: number, archive: boolean) => call<T>('archiveProduct', productId, archive),
  deleteProduct: (productId: number) => call<boolean>('deleteProduct', productId),
  duplicateProduct: <T = any>(productId: number) => call<T>('duplicateProduct', productId),
  bulkImportProducts: () => call<{ imported: number; errors: string[] }>('bulkImportProducts'),
  listCategories: <T = any>() => call<T>('listCategories'),
  saveCategory: <T = any>(input: unknown) => call<T>('saveCategory', input),
  deleteCategory: (id: number) => call<boolean>('deleteCategory', id),
  listBrands: <T = any>() => call<T>('listBrands'),
  saveBrand: <T = any>(input: unknown) => call<T>('saveBrand', input),
  listUnits: <T = any>() => call<T>('listUnits'),
  saveUnit: <T = any>(input: unknown) => call<T>('saveUnit', input),
  adjustInventory: <T = any>(input: unknown) => call<T>('adjustInventory', input),
  listStockAdjustments: <T = any>(params: unknown) => call<T>('listStockAdjustments', params),
  listStockMovements: <T = any>(params: unknown) => call<T>('listStockMovements', params),

  listSales: <T = any>(params: unknown) => call<T>('listSales', params),
  getSale: <T = any>(id: number) => call<T>('getSale', id),
  createSale: <T = any>(input: unknown) => call<T>('createSale', input),
  updateDraftSale: <T = any>(id: number, input: unknown) => call<T>('updateDraftSale', id, input),
  replaceCompletedSale: <T = any>(id: number, input: unknown) => call<T>('replaceCompletedSale', id, input),
  completeDraftSale: <T = any>(params: unknown) => call<T>('completeDraftSale', params),
  voidSale: <T = any>(saleId: number, reason: string) => call<T>('voidSale', saleId, reason),
  listHeldBills: <T = any>() => call<T>('listHeldBills'),
  holdBill: <T = any>(params: unknown) => call<T>('holdBill', params),
  deleteHeldBill: (id: number) => call<boolean>('deleteHeldBill', id),
  listQuotations: <T = any>(params: unknown) => call<T>('listQuotations', params),
  getQuotation: <T = any>(id: number) => call<T>('getQuotation', id),
  createQuotation: <T = any>(input: unknown) => call<T>('createQuotation', input),
  updateQuotation: <T = any>(id: number, input: unknown) => call<T>('updateQuotation', id, input),
  updateQuotationStatus: <T = any>(id: number, status: string) => call<T>('updateQuotationStatus', id, status),

  listPurchases: <T = any>(params: unknown) => call<T>('listPurchases', params),
  getPurchase: <T = any>(id: number) => call<T>('getPurchase', id),
  createPurchase: <T = any>(input: unknown) => call<T>('createPurchase', input),
  editPurchase: <T = any>(purchaseId: number, input: unknown) => call<T>('editPurchase', purchaseId, input),
  reversePurchase: <T = any>(purchaseId: number, reason: string) => call<T>('reversePurchase', purchaseId, reason),

  listCreditNotes: <T = any>(params: unknown) => call<T>('listCreditNotes', params),
  getCreditNote: <T = any>(id: number) => call<T>('getCreditNote', id),
  createCreditNote: <T = any>(input: unknown) => call<T>('createCreditNote', input),
  listDebitNotes: <T = any>(params: unknown) => call<T>('listDebitNotes', params),
  getDebitNote: <T = any>(id: number) => call<T>('getDebitNote', id),
  createDebitNote: <T = any>(input: unknown) => call<T>('createDebitNote', input),

  listCustomers: <T = any>(params: unknown) => call<T>('listCustomers', params),
  customerSummary: <T = any>() => call<T>('customerSummary'),
  saveCustomer: <T = any>(input: unknown) => call<T>('saveCustomer', input),
  setCustomerActive: (id: number, isActive: boolean) => call<boolean>('setCustomerActive', id, isActive),
  getCustomerDetails: <T = any>(id: number) => call<T>('getCustomerDetails', id),
  receiveCustomerPayment: <T = any>(input: unknown) => call<T>('receiveCustomerPayment', input),
  listSuppliers: <T = any>(params: unknown) => call<T>('listSuppliers', params),
  saveSupplier: <T = any>(input: unknown) => call<T>('saveSupplier', input),
  getSupplierDetails: <T = any>(id: number) => call<T>('getSupplierDetails', id),
  paySupplier: <T = any>(input: unknown) => call<T>('paySupplier', input),
  listAccounts: <T = any>() => call<T>('listAccounts'),
  createAccount: <T = any>(input: unknown) => call<T>('createAccount', input),
  recordAccountEntry: <T = any>(input: unknown) => call<T>('recordAccountEntry', input),
  listAccountTransactions: <T = any>(params: unknown) => call<T>('listAccountTransactions', params),
  listExpenseCategories: <T = any>() => call<T>('listExpenseCategories'),
  createExpenseCategory: <T = any>(name: string) => call<T>('createExpenseCategory', name),
  listExpenses: <T = any>(params: unknown) => call<T>('listExpenses', params),
  createExpense: <T = any>(input: unknown) => call<T>('createExpense', input),
  reverseExpense: <T = any>(expenseId: number, reason: string) => call<T>('reverseExpense', expenseId, reason),
  getDayBook: <T = any>(dateFrom: string, dateTo: string) => call<T>('getDayBook', dateFrom, dateTo),

  getDashboardMetrics: <T = any>(dateFrom: string, dateTo: string) => call<T>('getDashboardMetrics', dateFrom, dateTo),
  runReport: <T = any>(params: unknown) => call<T>('runReport', params),

  listTemplates: <T = any>() => call<T>('listTemplates'),
  saveTemplate: <T = any>(input: unknown) => call<T>('saveTemplate', input),
  listPrinters: <T = any>() => call<T>('listPrinters'),
  printDocument: (html: string, options: unknown) => call<{ ok: boolean }>('printDocument', html, options),
  exportPdf: (html: string, options: unknown) => call<{ filePath: string | null }>('exportPdf', html, options),
  shareFile: (filePath: string) => call<{ ok: boolean }>('shareFile', filePath),
  exportSpreadsheet: (params: unknown) => call<{ filePath: string; rowCount: number } | null>('exportSpreadsheet', params),

  getBackupStatus: <T = any>() => call<T>('getBackupStatus'),
  createManualBackup: <T = any>(params: unknown) => call<T>('createManualBackup', params),
  pickBackupFile: () => call<string | null>('pickBackupFile'),
  verifyBackup: (filePath: string, passphrase?: string) =>
    call<{ valid: boolean; isEncrypted: boolean }>('verifyBackup', filePath, passphrase),
  restoreBackup: (filePath: string, passphrase?: string) =>
    call<{ preRestoreBackupPath: string }>('restoreBackup', filePath, passphrase),
};
