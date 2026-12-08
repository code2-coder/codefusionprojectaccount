export type RoleName =
  | 'owner'
  | 'administrator'
  | 'manager'
  | 'cashier'
  | 'accountant'
  | 'inventory_manager';

export type PermissionCode =
  | 'view_invoices'
  | 'create_invoices'
  | 'edit_invoices'
  | 'void_invoices'
  | 'manage_purchases'
  | 'manage_inventory'
  | 'view_reports'
  | 'export_reports'
  | 'manage_customers'
  | 'manage_suppliers'
  | 'manage_users'
  | 'access_financials'
  | 'manage_settings'
  | 'manage_expenses'
  | 'manage_backups'
  | 'change_price';

export type DiscountType = 'none' | 'flat' | 'percent';
export type BarcodeType = 'CODE128' | 'EAN13';

export type PaymentMethod =
  | 'cash'
  | 'upi'
  | 'card'
  | 'bank_transfer'
  | 'rtgs'
  | 'neft'
  | 'imps'
  | 'debit_card'
  | 'credit_card'
  | 'other'
  | 'credit';

export type InvoiceTitle =
  | 'CASH BILL'
  | 'RETAIL INVOICE'
  | 'SALES INVOICE'
  | 'TAX INVOICE'
  | 'PROFORMA INVOICE'
  | 'ESTIMATE';

export type PaperSize = '58mm' | '80mm' | 'A4' | 'A5' | 'custom';

export type ReturnReason =
  | 'damaged_product'
  | 'wrong_product'
  | 'customer_return'
  | 'quality_issue'
  | 'other';

export interface UserSession {
  id: number;
  businessId: number;
  branchId: number;
  username: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  roleId: number;
  roleName: RoleName;
  roleDisplayName: string;
  isOwner: boolean;
  hasPin: boolean;
  permissions: PermissionCode[];
}

export interface BusinessProfile {
  id: number;
  name: string;
  ownerName: string;
  phone: string;
  email: string;
  alternatePhone: string;
  website: string;
  address: string;
  city: string;
  state: string;
  country: string;
  pincode: string;
  gstEnabled: boolean;
  gstPriceMode: 'exclusive' | 'inclusive';
  gstin: string;
  pan: string;
  registrationDetails: string;
  bankName: string;
  bankAccountName: string;
  bankAccountNumber: string;
  bankIfscCode: string;
  bankBranch: string;
  bankAccountType: string;
  bankUpiId: string;
  bankQrCodeDataUri: string;
  logoPath: string;
  currency: string;
  financialYearStart: string;
  financialYearEnd: string;
  invoicePrefix: string;
  invoiceStartNumber: number;
  defaultPaymentMethod: PaymentMethod;
  defaultInvoiceFormat: PaperSize;
  defaultInvoiceTitle: InvoiceTitle;
  taxFreeMode: boolean;
  allowNegativeStock: boolean;
  autoRoundOff: boolean;
  dateFormat: string;
  timeFormat: '12h' | '24h';
  autoLockMinutes: number;
  backupSchedule: 'daily' | 'weekly' | 'monthly' | 'startup_only' | 'manual';
  backupDirectory: string;
  backupRetentionDays: number;
  termsAndConditions: string;
  thankYouMessage: string;
  activeBranchId: number;
  isSetupComplete: boolean;
}

export interface BranchInfo {
  id: number;
  businessId: number;
  name: string;
  code: string;
  address: string;
  phone: string;
  isDefault: boolean;
  isActive: boolean;
}

export interface ProductRecord {
  id: number;
  businessId: number;
  name: string;
  sku: string;
  barcode: string;
  barcodeType: BarcodeType;
  barcodeGeneratedAt: string | null;
  categoryId: number | null;
  categoryName?: string | null;
  brandId: number | null;
  brandName?: string | null;
  unitId: number | null;
  unitName?: string | null;
  unitShortName?: string | null;
  purchasePricePaise: number;
  sellingPricePaise: number;
  wholesalePricePaise: number;
  avgCostPaise: number;
  openingStockMilli: number;
  minStockMilli: number;
  currentStockMilli: number;
  description: string;
  imagePath: string;
  imageDataUri?: string;
  warrantyMonths: number;
  serviceDetails: string;
  hsnSac: string;
  gstRateBasisPoints: number;
  isActive: boolean;
  isArchived: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CategoryRecord {
  id: number;
  businessId: number;
  name: string;
  parentId: number | null;
  description: string;
  isActive: boolean;
  productCount?: number;
}

export interface BrandRecord {
  id: number;
  businessId: number;
  name: string;
  description: string;
  isActive: boolean;
  productCount?: number;
}

export interface UnitRecord {
  id: number;
  businessId: number;
  name: string;
  shortName: string;
  decimalPlaces: number;
  isActive: boolean;
  productCount?: number;
}

export interface CustomerRecord {
  id: number;
  businessId: number;
  name: string;
  customerCode: string;
  customerType: 'individual' | 'business' | 'retail' | 'wholesale' | 'distributor' | 'other';
  contactPerson: string;
  gender: string;
  dateOfBirth: string;
  customerPhoto: string;
  phone: string;
  alternatePhone: string;
  whatsappNumber: string;
  email: string;
  landline: string;
  website: string;
  address: string;
  billingAddress: {
    line1: string;
    line2: string;
    landmark: string;
    area: string;
    city: string;
    district: string;
    state: string;
    country: string;
    pincode: string;
  };
  shippingSameAsBilling: boolean;
  shippingAddress: {
    line1: string;
    line2: string;
    landmark: string;
    area: string;
    city: string;
    district: string;
    state: string;
    country: string;
    pincode: string;
  };
  businessName: string;
  businessCategory: string;
  businessContactPerson: string;
  businessPhone: string;
  businessEmail: string;
  businessWebsite: string;
  businessAddress: string;
  gstin: string;
  pan: string;
  openingBalancePaise: number;
  openingBalanceType: 'receivable' | 'payable' | 'zero';
  currentBalancePaise: number;
  creditLimitPaise: number;
  totalSalesPaise: number;
  totalPaidPaise: number;
  totalInvoices: number;
  lastTransactionDate: string | null;
  paymentTerms: string;
  preferredPaymentMethod: PaymentMethod;
  notes: string;
  customerCategory: string;
  customerTags: string[];
  customerSource: string;
  assignedStaffId: number | null;
  createdBy: number | null;
  isWalkIn: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SupplierRecord {
  id: number;
  businessId: number;
  supplierCode: string;
  name: string;
  contactPerson: string;
  phone: string;
  email: string;
  address: string;
  openingBalancePaise: number;
  currentBalancePaise: number;
  notes: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SaleLineInput {
  productId: number;
  productName: string;
  description?: string;
  sku: string;
  barcode: string;
  unitName: string;
  quantityMilli: number;
  ratePaise: number;
  discountType: DiscountType;
  discountValue: number;
}

export interface SaleCreateInput {
  businessId: number;
  branchId: number;
  customerId: number;
  customerName: string;
  customerPhone: string;
  invoiceTitle: InvoiceTitle;
  saleDate: string;
  items: SaleLineInput[];
  overallDiscountType: DiscountType;
  overallDiscountValue: number;
  autoRoundOff: boolean;
  shippingChargesPaise?: number;
  packagingChargesPaise?: number;
  otherChargesPaise?: number;
  additionalChargesGstRateBasisPoints?: number;
  manualRoundOffPaise?: number;
  paidPaise: number;
  paymentMethod: PaymentMethod;
  paymentReference?: string;
  dueDate?: string;
  templateId?: number | null;
  accountId?: number | null;
  notes: string;
  status: 'completed' | 'draft';
  idempotencyKey: string;
  heldBillId?: number | null;
  quotationId?: number | null;
}

export interface PurchaseLineInput {
  productId: number;
  productName: string;
  unitName: string;
  quantityMilli: number;
  purchasePricePaise: number;
  discountPaise: number;
}

export interface PurchaseCreateInput {
  businessId: number;
  branchId: number;
  supplierId: number;
  supplierName: string;
  supplierInvoiceNo: string;
  purchaseDate: string;
  items: PurchaseLineInput[];
  discountPaise: number;
  additionalExpensesPaise: number;
  paidPaise: number;
  paymentMethod: PaymentMethod;
  accountId?: number | null;
  notes: string;
  status: 'confirmed' | 'draft';
  idempotencyKey: string;
}

export interface DocumentTemplateConfig {
  showLogo: boolean;
  showBusinessName: boolean;
  showBusinessAddress: boolean;
  showPhone: boolean;
  showInvoiceTitle: boolean;
  showInvoiceNumber: boolean;
  showCustomerDetails: boolean;
  showBusinessTaxId: boolean;
  showCustomerTaxId: boolean;
  showWebsite: boolean;
  showHsnColumn: boolean;
  showTaxColumns: boolean;
  showTaxSummary: boolean;
  showPaymentDetails: boolean;
  showBankDetails: boolean;
  showAmountInWords: boolean;
  showSkuColumn: boolean;
  showUnitColumn: boolean;
  showDiscountColumn: boolean;
  fontSizePx: number;
  fontFamily: string;
  orientation: 'portrait' | 'landscape';
  marginTopMm: number;
  marginRightMm: number;
  marginBottomMm: number;
  marginLeftMm: number;
  headerText: string;
  footerText: string;
  termsAndConditions: string;
  thankYouMessage: string;
  showSignatureArea: boolean;
  duplicateCopyLabel: string;
}

export interface DocumentTemplateRecord {
  id: number;
  businessId: number;
  name: string;
  docType: 'cash_bill' | 'purchase' | 'credit_note' | 'debit_note' | 'quotation';
  paperSize: PaperSize;
  customWidthMm: number;
  customHeightMm: number;
  config: DocumentTemplateConfig;
  isDefault: boolean;
}

export interface BackupHistoryRecord {
  id: number;
  businessId: number;
  backupType: 'startup' | 'scheduled' | 'manual' | 'pre_migration' | 'pre_restore';
  filePath: string;
  fileSizeBytes: number;
  checksumSha256: string;
  isEncrypted: boolean;
  integrityVerified: boolean;
  status: 'success' | 'failed';
  errorMessage: string | null;
  createdBy: number | null;
  createdAt: string;
}

export interface ApiResponse<T = unknown> {
  ok: boolean;
  data?: T;
  error?: {
    code: string;
    message: string;
  };
}
