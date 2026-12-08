"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.MIGRATIONS = void 0;
exports.runMigrations = runMigrations;
const node_crypto_1 = __importDefault(require("node:crypto"));
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const errors_1 = require("../errors");
const SCHEMA_SQL_V1 = `
CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  checksum TEXT NOT NULL,
  applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS application_settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS businesses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS branches (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  code TEXT NOT NULL,
  address TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  is_default INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(business_id, code)
);

CREATE TABLE IF NOT EXISTS business_settings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL UNIQUE REFERENCES businesses(id) ON DELETE RESTRICT,
  business_name TEXT NOT NULL,
  owner_name TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL DEFAULT '',
  pincode TEXT NOT NULL DEFAULT '',
  logo_path TEXT NOT NULL DEFAULT '',
  currency TEXT NOT NULL DEFAULT 'INR',
  financial_year_start TEXT NOT NULL DEFAULT '2026-04-01',
  financial_year_end TEXT NOT NULL DEFAULT '2027-03-31',
  invoice_prefix TEXT NOT NULL DEFAULT 'CFP-',
  invoice_start_number INTEGER NOT NULL DEFAULT 1,
  default_payment_method TEXT NOT NULL DEFAULT 'cash',
  default_invoice_format TEXT NOT NULL DEFAULT 'A4',
  default_invoice_title TEXT NOT NULL DEFAULT 'CASH BILL',
  tax_free_mode INTEGER NOT NULL DEFAULT 1,
  allow_negative_stock INTEGER NOT NULL DEFAULT 0,
  auto_round_off INTEGER NOT NULL DEFAULT 1,
  date_format TEXT NOT NULL DEFAULT 'DD-MMM-YYYY',
  time_format TEXT NOT NULL DEFAULT '12h',
  auto_lock_minutes INTEGER NOT NULL DEFAULT 15,
  backup_schedule TEXT NOT NULL DEFAULT 'daily',
  backup_directory TEXT NOT NULL DEFAULT '',
  backup_retention_days INTEGER NOT NULL DEFAULT 30,
  terms_and_conditions TEXT NOT NULL DEFAULT 'Goods once sold will be exchanged within 7 days with original bill only.',
  thank_you_message TEXT NOT NULL DEFAULT 'Thank you for your business!',
  is_setup_complete INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS roles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  is_system INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS permissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  module TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS role_permissions (
  role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_id INTEGER NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  branch_id INTEGER NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  username TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  email TEXT,
  phone TEXT,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  pin_hash TEXT,
  pin_salt TEXT,
  recovery_key_hash TEXT,
  recovery_question TEXT,
  recovery_answer_hash TEXT,
  recovery_answer_salt TEXT,
  role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE RESTRICT,
  is_owner INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  last_login_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS user_permissions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  permission_id INTEGER NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
  effect TEXT NOT NULL CHECK(effect IN ('allow', 'deny')),
  UNIQUE(user_id, permission_id)
);

CREATE TABLE IF NOT EXISTS invoice_sequences (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  doc_type TEXT NOT NULL,
  prefix TEXT NOT NULL,
  next_number INTEGER NOT NULL DEFAULT 1,
  padding INTEGER NOT NULL DEFAULT 5,
  UNIQUE(business_id, doc_type)
);

CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  parent_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  description TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(business_id, name)
);

CREATE TABLE IF NOT EXISTS brands (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(business_id, name)
);

CREATE TABLE IF NOT EXISTS units (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  short_name TEXT NOT NULL,
  decimal_places INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(business_id, name)
);

CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  sku TEXT NOT NULL DEFAULT '',
  barcode TEXT NOT NULL DEFAULT '',
  barcode_type TEXT NOT NULL DEFAULT 'CODE128' CHECK(barcode_type IN ('CODE128', 'EAN13')),
  barcode_generated_at TEXT,
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  brand_id INTEGER REFERENCES brands(id) ON DELETE SET NULL,
  unit_id INTEGER REFERENCES units(id) ON DELETE SET NULL,
  purchase_price_paise INTEGER NOT NULL DEFAULT 0,
  selling_price_paise INTEGER NOT NULL DEFAULT 0,
  wholesale_price_paise INTEGER NOT NULL DEFAULT 0,
  avg_cost_paise INTEGER NOT NULL DEFAULT 0,
  opening_stock_milli INTEGER NOT NULL DEFAULT 0,
  min_stock_milli INTEGER NOT NULL DEFAULT 0,
  current_stock_milli INTEGER NOT NULL DEFAULT 0,
  description TEXT NOT NULL DEFAULT '',
  image_path TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1,
  is_archived INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS customers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  opening_balance_paise INTEGER NOT NULL DEFAULT 0,
  current_balance_paise INTEGER NOT NULL DEFAULT 0,
  credit_limit_paise INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  is_walk_in INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS suppliers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  contact_person TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  email TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  opening_balance_paise INTEGER NOT NULL DEFAULT 0,
  current_balance_paise INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS accounts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  account_type TEXT NOT NULL CHECK(account_type IN ('cash', 'bank', 'upi', 'other')),
  account_number TEXT NOT NULL DEFAULT '',
  bank_name TEXT NOT NULL DEFAULT '',
  ifsc_code TEXT NOT NULL DEFAULT '',
  opening_balance_paise INTEGER NOT NULL DEFAULT 0,
  current_balance_paise INTEGER NOT NULL DEFAULT 0,
  is_default INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS quotations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  branch_id INTEGER NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  quote_number TEXT NOT NULL,
  quote_date TEXT NOT NULL,
  valid_until TEXT,
  customer_id INTEGER REFERENCES customers(id) ON DELETE RESTRICT,
  customer_name TEXT NOT NULL,
  customer_phone TEXT NOT NULL DEFAULT '',
  subtotal_paise INTEGER NOT NULL DEFAULT 0,
  discount_type TEXT NOT NULL DEFAULT 'none',
  discount_value INTEGER NOT NULL DEFAULT 0,
  discount_paise INTEGER NOT NULL DEFAULT 0,
  round_off_paise INTEGER NOT NULL DEFAULT 0,
  total_paise INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft', 'sent', 'accepted', 'converted', 'expired', 'cancelled')),
  converted_sale_id INTEGER,
  notes TEXT NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(business_id, quote_number)
);

CREATE TABLE IF NOT EXISTS quotation_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  quotation_id INTEGER NOT NULL REFERENCES quotations(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  product_name TEXT NOT NULL,
  unit_name TEXT NOT NULL DEFAULT '',
  quantity_milli INTEGER NOT NULL,
  rate_paise INTEGER NOT NULL,
  discount_type TEXT NOT NULL DEFAULT 'none',
  discount_value INTEGER NOT NULL DEFAULT 0,
  discount_paise INTEGER NOT NULL DEFAULT 0,
  line_total_paise INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS sales (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  branch_id INTEGER NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  invoice_number TEXT NOT NULL,
  invoice_title TEXT NOT NULL DEFAULT 'CASH BILL',
  sale_date TEXT NOT NULL,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  customer_name TEXT NOT NULL,
  customer_phone TEXT NOT NULL DEFAULT '',
  subtotal_paise INTEGER NOT NULL DEFAULT 0,
  item_discount_paise INTEGER NOT NULL DEFAULT 0,
  overall_discount_type TEXT NOT NULL DEFAULT 'none',
  overall_discount_value INTEGER NOT NULL DEFAULT 0,
  overall_discount_paise INTEGER NOT NULL DEFAULT 0,
  round_off_paise INTEGER NOT NULL DEFAULT 0,
  total_paise INTEGER NOT NULL DEFAULT 0,
  paid_paise INTEGER NOT NULL DEFAULT 0,
  balance_paise INTEGER NOT NULL DEFAULT 0,
  total_cost_paise INTEGER NOT NULL DEFAULT 0,
  payment_method TEXT NOT NULL DEFAULT 'cash',
  payment_status TEXT NOT NULL DEFAULT 'paid' CHECK(payment_status IN ('paid', 'partial', 'unpaid', 'voided')),
  status TEXT NOT NULL DEFAULT 'completed' CHECK(status IN ('completed', 'draft', 'voided')),
  idempotency_key TEXT,
  quotation_id INTEGER REFERENCES quotations(id) ON DELETE SET NULL,
  notes TEXT NOT NULL DEFAULT '',
  void_reason TEXT,
  voided_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  voided_at TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(business_id, invoice_number),
  UNIQUE(business_id, idempotency_key)
);

CREATE TABLE IF NOT EXISTS sale_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sale_id INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  product_name TEXT NOT NULL,
  sku TEXT NOT NULL DEFAULT '',
  barcode TEXT NOT NULL DEFAULT '',
  unit_name TEXT NOT NULL DEFAULT '',
  quantity_milli INTEGER NOT NULL,
  returned_qty_milli INTEGER NOT NULL DEFAULT 0,
  rate_paise INTEGER NOT NULL,
  cost_price_snapshot_paise INTEGER NOT NULL DEFAULT 0,
  discount_type TEXT NOT NULL DEFAULT 'none',
  discount_value INTEGER NOT NULL DEFAULT 0,
  discount_paise INTEGER NOT NULL DEFAULT 0,
  line_total_paise INTEGER NOT NULL,
  line_cost_paise INTEGER NOT NULL DEFAULT 0,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS sale_payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  sale_id INTEGER REFERENCES sales(id) ON DELETE RESTRICT,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  account_id INTEGER REFERENCES accounts(id) ON DELETE RESTRICT,
  payment_date TEXT NOT NULL,
  amount_paise INTEGER NOT NULL,
  payment_method TEXT NOT NULL,
  reference_no TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  idempotency_key TEXT,
  status TEXT NOT NULL DEFAULT 'completed' CHECK(status IN ('completed', 'voided')),
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  UNIQUE(business_id, idempotency_key)
);

CREATE TABLE IF NOT EXISTS held_bills (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  branch_id INTEGER NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  hold_number TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT '',
  customer_id INTEGER REFERENCES customers(id) ON DELETE SET NULL,
  customer_name TEXT NOT NULL DEFAULT 'Walk-in Customer',
  payload_json TEXT NOT NULL,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS purchases (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  branch_id INTEGER NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  purchase_number TEXT NOT NULL,
  supplier_id INTEGER NOT NULL REFERENCES suppliers(id) ON DELETE RESTRICT,
  supplier_name TEXT NOT NULL,
  supplier_invoice_no TEXT NOT NULL DEFAULT '',
  purchase_date TEXT NOT NULL,
  subtotal_paise INTEGER NOT NULL DEFAULT 0,
  discount_paise INTEGER NOT NULL DEFAULT 0,
  additional_expenses_paise INTEGER NOT NULL DEFAULT 0,
  total_paise INTEGER NOT NULL DEFAULT 0,
  paid_paise INTEGER NOT NULL DEFAULT 0,
  balance_paise INTEGER NOT NULL DEFAULT 0,
  payment_method TEXT NOT NULL DEFAULT 'cash',
  payment_status TEXT NOT NULL DEFAULT 'paid' CHECK(payment_status IN ('paid', 'partial', 'unpaid', 'reversed')),
  status TEXT NOT NULL DEFAULT 'confirmed' CHECK(status IN ('confirmed', 'draft', 'reversed')),
  idempotency_key TEXT,
  notes TEXT NOT NULL DEFAULT '',
  reversed_reason TEXT,
  reversed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  reversed_at TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(business_id, purchase_number),
  UNIQUE(business_id, idempotency_key)
);

CREATE TABLE IF NOT EXISTS purchase_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  purchase_id INTEGER NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  product_name TEXT NOT NULL,
  unit_name TEXT NOT NULL DEFAULT '',
  quantity_milli INTEGER NOT NULL,
  returned_qty_milli INTEGER NOT NULL DEFAULT 0,
  purchase_price_paise INTEGER NOT NULL,
  discount_paise INTEGER NOT NULL DEFAULT 0,
  line_total_paise INTEGER NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS purchase_payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  purchase_id INTEGER REFERENCES purchases(id) ON DELETE RESTRICT,
  supplier_id INTEGER NOT NULL REFERENCES suppliers(id) ON DELETE RESTRICT,
  account_id INTEGER REFERENCES accounts(id) ON DELETE RESTRICT,
  payment_date TEXT NOT NULL,
  amount_paise INTEGER NOT NULL,
  payment_method TEXT NOT NULL,
  reference_no TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  idempotency_key TEXT,
  status TEXT NOT NULL DEFAULT 'completed' CHECK(status IN ('completed', 'voided')),
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  UNIQUE(business_id, idempotency_key)
);

CREATE TABLE IF NOT EXISTS credit_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  branch_id INTEGER NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  credit_note_number TEXT NOT NULL,
  sale_id INTEGER NOT NULL REFERENCES sales(id) ON DELETE RESTRICT,
  original_invoice_number TEXT NOT NULL,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  customer_name TEXT NOT NULL,
  credit_note_date TEXT NOT NULL,
  reason TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  total_paise INTEGER NOT NULL DEFAULT 0,
  refund_action TEXT NOT NULL CHECK(refund_action IN ('refund', 'adjust_balance')),
  refund_method TEXT NOT NULL DEFAULT 'cash',
  refund_status TEXT NOT NULL DEFAULT 'completed' CHECK(refund_status IN ('completed', 'pending', 'adjusted')),
  account_id INTEGER REFERENCES accounts(id) ON DELETE RESTRICT,
  idempotency_key TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  UNIQUE(business_id, credit_note_number),
  UNIQUE(business_id, idempotency_key)
);

CREATE TABLE IF NOT EXISTS credit_note_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  credit_note_id INTEGER NOT NULL REFERENCES credit_notes(id) ON DELETE CASCADE,
  sale_item_id INTEGER NOT NULL REFERENCES sale_items(id) ON DELETE RESTRICT,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  product_name TEXT NOT NULL,
  quantity_milli INTEGER NOT NULL,
  rate_paise INTEGER NOT NULL,
  line_total_paise INTEGER NOT NULL,
  is_restockable INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS sales_returns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  branch_id INTEGER NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  return_number TEXT NOT NULL,
  sale_id INTEGER NOT NULL REFERENCES sales(id) ON DELETE RESTRICT,
  credit_note_id INTEGER NOT NULL REFERENCES credit_notes(id) ON DELETE RESTRICT,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  return_date TEXT NOT NULL,
  reason TEXT NOT NULL,
  total_paise INTEGER NOT NULL,
  refund_method TEXT NOT NULL,
  refund_status TEXT NOT NULL,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  UNIQUE(business_id, return_number)
);

CREATE TABLE IF NOT EXISTS debit_notes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  branch_id INTEGER NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  debit_note_number TEXT NOT NULL,
  purchase_id INTEGER NOT NULL REFERENCES purchases(id) ON DELETE RESTRICT,
  original_purchase_number TEXT NOT NULL,
  supplier_id INTEGER NOT NULL REFERENCES suppliers(id) ON DELETE RESTRICT,
  supplier_name TEXT NOT NULL,
  debit_note_date TEXT NOT NULL,
  reason TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  total_paise INTEGER NOT NULL DEFAULT 0,
  settlement_action TEXT NOT NULL CHECK(settlement_action IN ('refund_received', 'adjust_payable')),
  refund_method TEXT NOT NULL DEFAULT 'cash',
  account_id INTEGER REFERENCES accounts(id) ON DELETE RESTRICT,
  idempotency_key TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  UNIQUE(business_id, debit_note_number),
  UNIQUE(business_id, idempotency_key)
);

CREATE TABLE IF NOT EXISTS debit_note_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  debit_note_id INTEGER NOT NULL REFERENCES debit_notes(id) ON DELETE CASCADE,
  purchase_item_id INTEGER NOT NULL REFERENCES purchase_items(id) ON DELETE RESTRICT,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  product_name TEXT NOT NULL,
  quantity_milli INTEGER NOT NULL,
  rate_paise INTEGER NOT NULL,
  line_total_paise INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS purchase_returns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  branch_id INTEGER NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  return_number TEXT NOT NULL,
  purchase_id INTEGER NOT NULL REFERENCES purchases(id) ON DELETE RESTRICT,
  debit_note_id INTEGER NOT NULL REFERENCES debit_notes(id) ON DELETE RESTRICT,
  supplier_id INTEGER NOT NULL REFERENCES suppliers(id) ON DELETE RESTRICT,
  return_date TEXT NOT NULL,
  reason TEXT NOT NULL,
  total_paise INTEGER NOT NULL,
  refund_method TEXT NOT NULL,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  UNIQUE(business_id, return_number)
);

CREATE TABLE IF NOT EXISTS stock_adjustments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  branch_id INTEGER NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  adjustment_number TEXT NOT NULL,
  adjustment_date TEXT NOT NULL,
  reason_type TEXT NOT NULL CHECK(reason_type IN ('manual', 'damaged', 'wastage', 'reconciliation', 'opening', 'transfer')),
  notes TEXT NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  UNIQUE(business_id, adjustment_number)
);

CREATE TABLE IF NOT EXISTS stock_adjustment_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  adjustment_id INTEGER NOT NULL REFERENCES stock_adjustments(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  previous_qty_milli INTEGER NOT NULL,
  adjusted_qty_milli INTEGER NOT NULL,
  new_qty_milli INTEGER NOT NULL,
  unit_cost_paise INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS stock_movements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  branch_id INTEGER NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
  movement_type TEXT NOT NULL CHECK(movement_type IN (
    'opening', 'purchase', 'purchase_edit', 'purchase_reverse',
    'sale', 'sale_void', 'sales_return', 'purchase_return',
    'adjustment', 'damaged', 'wastage', 'reconciliation', 'transfer_in', 'transfer_out'
  )),
  reference_type TEXT NOT NULL,
  reference_id INTEGER,
  reference_number TEXT NOT NULL DEFAULT '',
  qty_delta_milli INTEGER NOT NULL,
  balance_after_milli INTEGER NOT NULL,
  unit_cost_paise INTEGER NOT NULL DEFAULT 0,
  reason TEXT NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS expense_categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  is_system INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  UNIQUE(business_id, name)
);

CREATE TABLE IF NOT EXISTS expenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  branch_id INTEGER NOT NULL REFERENCES branches(id) ON DELETE RESTRICT,
  expense_number TEXT NOT NULL,
  category_id INTEGER NOT NULL REFERENCES expense_categories(id) ON DELETE RESTRICT,
  expense_date TEXT NOT NULL,
  amount_paise INTEGER NOT NULL,
  payment_method TEXT NOT NULL,
  account_id INTEGER REFERENCES accounts(id) ON DELETE RESTRICT,
  description TEXT NOT NULL DEFAULT '',
  attachment_path TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'recorded' CHECK(status IN ('recorded', 'reversed')),
  reversed_reason TEXT,
  reversed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  reversed_at TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(business_id, expense_number)
);

CREATE TABLE IF NOT EXISTS account_transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE RESTRICT,
  tx_date TEXT NOT NULL,
  tx_type TEXT NOT NULL CHECK(tx_type IN (
    'opening', 'receipt', 'payment', 'deposit', 'withdrawal',
    'transfer_in', 'transfer_out', 'expense', 'refund_out', 'refund_in', 'reversal'
  )),
  direction TEXT NOT NULL CHECK(direction IN ('in', 'out')),
  amount_paise INTEGER NOT NULL,
  balance_after_paise INTEGER NOT NULL,
  reference_type TEXT NOT NULL DEFAULT '',
  reference_id INTEGER,
  reference_number TEXT NOT NULL DEFAULT '',
  party_type TEXT NOT NULL DEFAULT '',
  party_id INTEGER,
  description TEXT NOT NULL DEFAULT '',
  idempotency_key TEXT,
  is_reversed INTEGER NOT NULL DEFAULT 0,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  UNIQUE(business_id, idempotency_key)
);

CREATE TABLE IF NOT EXISTS customer_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
  entry_date TEXT NOT NULL,
  entry_type TEXT NOT NULL CHECK(entry_type IN ('opening', 'sale', 'payment', 'credit_note', 'refund', 'void_reversal', 'adjustment')),
  reference_type TEXT NOT NULL DEFAULT '',
  reference_id INTEGER,
  reference_number TEXT NOT NULL DEFAULT '',
  debit_paise INTEGER NOT NULL DEFAULT 0,
  credit_paise INTEGER NOT NULL DEFAULT 0,
  balance_after_paise INTEGER NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS supplier_ledger (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  supplier_id INTEGER NOT NULL REFERENCES suppliers(id) ON DELETE RESTRICT,
  entry_date TEXT NOT NULL,
  entry_type TEXT NOT NULL CHECK(entry_type IN ('opening', 'purchase', 'payment', 'debit_note', 'refund', 'reversal', 'adjustment')),
  reference_type TEXT NOT NULL DEFAULT '',
  reference_id INTEGER,
  reference_number TEXT NOT NULL DEFAULT '',
  debit_paise INTEGER NOT NULL DEFAULT 0,
  credit_paise INTEGER NOT NULL DEFAULT 0,
  balance_after_paise INTEGER NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS document_templates (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  doc_type TEXT NOT NULL CHECK(doc_type IN ('cash_bill', 'purchase', 'credit_note', 'debit_note', 'quotation')),
  paper_size TEXT NOT NULL CHECK(paper_size IN ('58mm', '80mm', 'A4', 'A5', 'custom')),
  custom_width_mm INTEGER NOT NULL DEFAULT 80,
  custom_height_mm INTEGER NOT NULL DEFAULT 297,
  config_json TEXT NOT NULL,
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER REFERENCES businesses(id) ON DELETE SET NULL,
  user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  username TEXT NOT NULL DEFAULT 'system',
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id INTEGER,
  summary TEXT NOT NULL,
  details_json TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS backup_history (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  backup_type TEXT NOT NULL CHECK(backup_type IN ('startup', 'scheduled', 'manual', 'pre_migration', 'pre_restore')),
  file_path TEXT NOT NULL,
  file_size_bytes INTEGER NOT NULL DEFAULT 0,
  checksum_sha256 TEXT NOT NULL DEFAULT '',
  is_encrypted INTEGER NOT NULL DEFAULT 0,
  integrity_verified INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK(status IN ('success', 'failed')),
  error_message TEXT,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_products_business_name ON products(business_id, name);
CREATE INDEX IF NOT EXISTS idx_products_business_sku ON products(business_id, sku);
CREATE INDEX IF NOT EXISTS idx_products_business_barcode ON products(business_id, barcode);
CREATE INDEX IF NOT EXISTS idx_products_business_cat ON products(business_id, category_id, is_archived);
CREATE INDEX IF NOT EXISTS idx_customers_business_name ON customers(business_id, name);
CREATE INDEX IF NOT EXISTS idx_customers_business_phone ON customers(business_id, phone);
CREATE INDEX IF NOT EXISTS idx_suppliers_business_name ON suppliers(business_id, name);
CREATE INDEX IF NOT EXISTS idx_sales_business_date ON sales(business_id, sale_date DESC);
CREATE INDEX IF NOT EXISTS idx_sales_business_status ON sales(business_id, status, payment_status);
CREATE INDEX IF NOT EXISTS idx_sales_customer ON sales(customer_id);
CREATE INDEX IF NOT EXISTS idx_sale_items_sale ON sale_items(sale_id);
CREATE INDEX IF NOT EXISTS idx_sale_items_product ON sale_items(product_id);
CREATE INDEX IF NOT EXISTS idx_sale_payments_sale ON sale_payments(sale_id);
CREATE INDEX IF NOT EXISTS idx_purchases_business_date ON purchases(business_id, purchase_date DESC);
CREATE INDEX IF NOT EXISTS idx_purchases_supplier ON purchases(supplier_id);
CREATE INDEX IF NOT EXISTS idx_purchase_items_purchase ON purchase_items(purchase_id);
CREATE INDEX IF NOT EXISTS idx_purchase_items_product ON purchase_items(product_id);
CREATE INDEX IF NOT EXISTS idx_stock_movements_prod_date ON stock_movements(business_id, product_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_stock_movements_ref ON stock_movements(reference_type, reference_id);
CREATE INDEX IF NOT EXISTS idx_expenses_business_date ON expenses(business_id, expense_date DESC);
CREATE INDEX IF NOT EXISTS idx_account_tx_acc_date ON account_transactions(account_id, tx_date DESC);
CREATE INDEX IF NOT EXISTS idx_customer_ledger_cust ON customer_ledger(customer_id, entry_date DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_supplier_ledger_supp ON supplier_ledger(supplier_id, entry_date DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_credit_notes_sale ON credit_notes(sale_id);
CREATE INDEX IF NOT EXISTS idx_debit_notes_purchase ON debit_notes(purchase_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_biz_date ON audit_logs(business_id, created_at DESC);
`;
const ALL_PERMISSIONS = [
    { code: 'view_invoices', name: 'View Invoices', module: 'Sales', description: 'View sales invoices, quotations, and registers' },
    { code: 'create_invoices', name: 'Create Invoices', module: 'Sales', description: 'Create sales bills, quotations, and receive bill payments' },
    { code: 'edit_invoices', name: 'Edit Invoices', module: 'Sales', description: 'Edit draft bills and update invoice metadata' },
    { code: 'void_invoices', name: 'Void / Cancel Invoices', module: 'Sales', description: 'Void completed invoices or process refunds/returns' },
    { code: 'change_price', name: 'Override Selling Price', module: 'Sales', description: 'Modify unit selling price during POS billing' },
    { code: 'manage_purchases', name: 'Manage Purchases', module: 'Purchases', description: 'Record, edit, reverse purchases and debit notes' },
    { code: 'manage_inventory', name: 'Manage Inventory & Products', module: 'Inventory', description: 'Manage products, categories, brands, units, and stock adjustments' },
    { code: 'view_reports', name: 'View Reports', module: 'Reports', description: 'View sales, purchase, stock, and business analytics' },
    { code: 'export_reports', name: 'Export Reports', module: 'Reports', description: 'Export PDF, Excel, and CSV reports' },
    { code: 'manage_customers', name: 'Manage Customers', module: 'Parties', description: 'Add/edit customers and receive customer payments' },
    { code: 'manage_suppliers', name: 'Manage Suppliers', module: 'Parties', description: 'Add/edit suppliers and record supplier payments' },
    { code: 'manage_users', name: 'Manage Staff & Users', module: 'Admin', description: 'Create local users and configure role permissions' },
    { code: 'access_financials', name: 'Access Financial Ledger', module: 'Finance', description: 'Access cash/bank accounts, day book, and profit estimates' },
    { code: 'manage_expenses', name: 'Manage Expenses', module: 'Finance', description: 'Record, edit, or reverse business expenses' },
    { code: 'manage_backups', name: 'Manage Backups & Restore', module: 'System', description: 'Run manual backups and restore database snapshots' },
    { code: 'manage_settings', name: 'Manage Settings', module: 'System', description: 'Configure business profile, printers, and application rules' },
];
const ROLE_DEFINITIONS = [
    {
        name: 'owner',
        displayName: 'Owner',
        description: 'Full unrestricted control over all businesses, financials, backups, and users.',
        permissions: ALL_PERMISSIONS.map((p) => p.code),
    },
    {
        name: 'administrator',
        displayName: 'Administrator',
        description: 'Administrative control over daily operations, staff, settings, and backups.',
        permissions: ALL_PERMISSIONS.map((p) => p.code),
    },
    {
        name: 'manager',
        displayName: 'Manager',
        description: 'Store manager overseeing billing, returns, purchases, inventory, expenses, and reports.',
        permissions: [
            'view_invoices',
            'create_invoices',
            'edit_invoices',
            'void_invoices',
            'change_price',
            'manage_purchases',
            'manage_inventory',
            'view_reports',
            'export_reports',
            'manage_customers',
            'manage_suppliers',
            'access_financials',
            'manage_expenses',
        ],
    },
    {
        name: 'cashier',
        displayName: 'Cashier',
        description: 'Point-of-sale billing, customer lookup, and viewing bills.',
        permissions: ['view_invoices', 'create_invoices', 'manage_customers'],
    },
    {
        name: 'accountant',
        displayName: 'Accountant',
        description: 'Financial registers, cash/bank books, expenses, customer/supplier ledgers, and reports.',
        permissions: [
            'view_invoices',
            'view_reports',
            'export_reports',
            'access_financials',
            'manage_expenses',
            'manage_customers',
            'manage_suppliers',
            'manage_backups',
        ],
    },
    {
        name: 'inventory_manager',
        displayName: 'Inventory Manager',
        description: 'Products, stock levels, adjustments, purchases, and supplier management.',
        permissions: [
            'manage_inventory',
            'manage_purchases',
            'manage_suppliers',
            'view_reports',
        ],
    },
];
exports.MIGRATIONS = [
    {
        version: 1,
        name: '001_initial_schema',
        up: (db) => {
            db.exec(SCHEMA_SQL_V1);
        },
    },
    {
        version: 2,
        name: '002_seed_roles_and_permissions',
        up: (db) => {
            const now = new Date().toISOString();
            for (const perm of ALL_PERMISSIONS) {
                db.run(`INSERT OR IGNORE INTO permissions (code, name, description, module) VALUES (?, ?, ?, ?)`, perm.code, perm.name, perm.description, perm.module);
            }
            for (const role of ROLE_DEFINITIONS) {
                db.run(`INSERT OR IGNORE INTO roles (name, display_name, description, is_system) VALUES (?, ?, ?, 1)`, role.name, role.displayName, role.description);
                const roleRow = db.get(`SELECT id FROM roles WHERE name = ?`, role.name);
                if (!roleRow)
                    continue;
                for (const permCode of role.permissions) {
                    const permRow = db.get(`SELECT id FROM permissions WHERE code = ?`, permCode);
                    if (permRow) {
                        db.run(`INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)`, roleRow.id, permRow.id);
                    }
                }
            }
            db.run(`INSERT OR IGNORE INTO application_settings (key, value_json, updated_at) VALUES (?, ?, ?)`, 'app_version', JSON.stringify({ version: '1.0.0', schemaVersion: 2 }), now);
        },
    },
    {
        version: 3,
        name: '003_high_volume_query_indexes',
        up: (db) => {
            // Covering / composite indexes keep registers and dashboard aggregation fast
            // once a shop accumulates 100k+ invoices. Expression indexes match the
            // business-date filters (substr(date,1,10)) used throughout the repositories.
            db.exec(`
        CREATE INDEX IF NOT EXISTS idx_sales_business_date_id
          ON sales(business_id, sale_date DESC, id DESC);
        CREATE INDEX IF NOT EXISTS idx_sales_cover_date
          ON sales(business_id, status, substr(sale_date, 1, 10), payment_method, total_paise, total_cost_paise, round_off_paise);
        CREATE INDEX IF NOT EXISTS idx_purchases_business_date_id
          ON purchases(business_id, purchase_date DESC, id DESC);
        CREATE INDEX IF NOT EXISTS idx_purchases_cover_date
          ON purchases(business_id, status, substr(purchase_date, 1, 10), total_paise);
        CREATE INDEX IF NOT EXISTS idx_expenses_business_date_id
          ON expenses(business_id, expense_date DESC, id DESC);
        CREATE INDEX IF NOT EXISTS idx_expenses_cover_date
          ON expenses(business_id, status, substr(expense_date, 1, 10), amount_paise, category_id);
        CREATE INDEX IF NOT EXISTS idx_credit_notes_cover_date
          ON credit_notes(business_id, substr(credit_note_date, 1, 10), total_paise);
        CREATE INDEX IF NOT EXISTS idx_debit_notes_cover_date
          ON debit_notes(business_id, substr(debit_note_date, 1, 10), total_paise);
        CREATE INDEX IF NOT EXISTS idx_account_tx_cover_date
          ON account_transactions(business_id, direction, tx_type, substr(tx_date, 1, 10), amount_paise);
        CREATE INDEX IF NOT EXISTS idx_sale_payments_business_date
          ON sale_payments(business_id, status, substr(payment_date, 1, 10), amount_paise);
        CREATE INDEX IF NOT EXISTS idx_stock_movements_business_date
          ON stock_movements(business_id, substr(created_at, 1, 10), movement_type);
      `);
            db.exec('ANALYZE;');
            db.run(`INSERT INTO application_settings (key, value_json, updated_at) VALUES (?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at`, 'app_version', JSON.stringify({ version: '1.0.0', schemaVersion: 3 }), new Date().toISOString());
        },
    },
    {
        version: 4,
        name: '004_customer_profiles_and_payment_allocations',
        up: (db) => {
            db.exec(`
        ALTER TABLE customers ADD COLUMN customer_code TEXT NOT NULL DEFAULT '';
        ALTER TABLE customers ADD COLUMN customer_type TEXT NOT NULL DEFAULT 'individual';
        ALTER TABLE customers ADD COLUMN contact_person TEXT NOT NULL DEFAULT '';
        ALTER TABLE customers ADD COLUMN gender TEXT NOT NULL DEFAULT '';
        ALTER TABLE customers ADD COLUMN date_of_birth TEXT NOT NULL DEFAULT '';
        ALTER TABLE customers ADD COLUMN customer_photo TEXT NOT NULL DEFAULT '';
        ALTER TABLE customers ADD COLUMN alternate_phone TEXT NOT NULL DEFAULT '';
        ALTER TABLE customers ADD COLUMN whatsapp_number TEXT NOT NULL DEFAULT '';
        ALTER TABLE customers ADD COLUMN landline TEXT NOT NULL DEFAULT '';
        ALTER TABLE customers ADD COLUMN website TEXT NOT NULL DEFAULT '';
        ALTER TABLE customers ADD COLUMN billing_address_line1 TEXT NOT NULL DEFAULT '';
        ALTER TABLE customers ADD COLUMN billing_address_line2 TEXT NOT NULL DEFAULT '';
        ALTER TABLE customers ADD COLUMN billing_landmark TEXT NOT NULL DEFAULT '';
        ALTER TABLE customers ADD COLUMN billing_area TEXT NOT NULL DEFAULT '';
        ALTER TABLE customers ADD COLUMN billing_city TEXT NOT NULL DEFAULT '';
        ALTER TABLE customers ADD COLUMN billing_district TEXT NOT NULL DEFAULT '';
        ALTER TABLE customers ADD COLUMN billing_state TEXT NOT NULL DEFAULT '';
        ALTER TABLE customers ADD COLUMN billing_country TEXT NOT NULL DEFAULT 'India';
        ALTER TABLE customers ADD COLUMN billing_pincode TEXT NOT NULL DEFAULT '';
        ALTER TABLE customers ADD COLUMN shipping_same_as_billing INTEGER NOT NULL DEFAULT 1;
        ALTER TABLE customers ADD COLUMN shipping_address_line1 TEXT NOT NULL DEFAULT '';
        ALTER TABLE customers ADD COLUMN shipping_address_line2 TEXT NOT NULL DEFAULT '';
        ALTER TABLE customers ADD COLUMN shipping_landmark TEXT NOT NULL DEFAULT '';
        ALTER TABLE customers ADD COLUMN shipping_area TEXT NOT NULL DEFAULT '';
        ALTER TABLE customers ADD COLUMN shipping_city TEXT NOT NULL DEFAULT '';
        ALTER TABLE customers ADD COLUMN shipping_district TEXT NOT NULL DEFAULT '';
        ALTER TABLE customers ADD COLUMN shipping_state TEXT NOT NULL DEFAULT '';
        ALTER TABLE customers ADD COLUMN shipping_country TEXT NOT NULL DEFAULT 'India';
        ALTER TABLE customers ADD COLUMN shipping_pincode TEXT NOT NULL DEFAULT '';
        ALTER TABLE customers ADD COLUMN business_name TEXT NOT NULL DEFAULT '';
        ALTER TABLE customers ADD COLUMN business_category TEXT NOT NULL DEFAULT '';
        ALTER TABLE customers ADD COLUMN business_contact_person TEXT NOT NULL DEFAULT '';
        ALTER TABLE customers ADD COLUMN business_phone TEXT NOT NULL DEFAULT '';
        ALTER TABLE customers ADD COLUMN business_email TEXT NOT NULL DEFAULT '';
        ALTER TABLE customers ADD COLUMN business_website TEXT NOT NULL DEFAULT '';
        ALTER TABLE customers ADD COLUMN business_address TEXT NOT NULL DEFAULT '';
        ALTER TABLE customers ADD COLUMN opening_balance_type TEXT NOT NULL DEFAULT 'receivable';
        ALTER TABLE customers ADD COLUMN payment_terms TEXT NOT NULL DEFAULT 'immediate';
        ALTER TABLE customers ADD COLUMN preferred_payment_method TEXT NOT NULL DEFAULT 'cash';
        ALTER TABLE customers ADD COLUMN customer_category TEXT NOT NULL DEFAULT '';
        ALTER TABLE customers ADD COLUMN customer_tags_json TEXT NOT NULL DEFAULT '[]';
        ALTER TABLE customers ADD COLUMN customer_source TEXT NOT NULL DEFAULT '';
        ALTER TABLE customers ADD COLUMN assigned_staff_id INTEGER REFERENCES users(id) ON DELETE SET NULL;
        ALTER TABLE customers ADD COLUMN created_by INTEGER REFERENCES users(id) ON DELETE SET NULL;

        CREATE INDEX IF NOT EXISTS idx_customers_business_code ON customers(business_id, customer_code);
        CREATE INDEX IF NOT EXISTS idx_customers_business_phone ON customers(business_id, phone);
        CREATE INDEX IF NOT EXISTS idx_customers_business_email ON customers(business_id, email);

        CREATE TABLE IF NOT EXISTS customer_payment_allocations (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
          payment_id INTEGER NOT NULL REFERENCES sale_payments(id) ON DELETE RESTRICT,
          customer_id INTEGER NOT NULL REFERENCES customers(id) ON DELETE RESTRICT,
          sale_id INTEGER REFERENCES sales(id) ON DELETE RESTRICT,
          allocation_type TEXT NOT NULL CHECK(allocation_type IN ('invoice', 'opening_balance', 'advance')),
          amount_paise INTEGER NOT NULL CHECK(amount_paise > 0),
          created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_customer_payment_allocations_payment
          ON customer_payment_allocations(business_id, payment_id);
        CREATE INDEX IF NOT EXISTS idx_customer_payment_allocations_customer
          ON customer_payment_allocations(business_id, customer_id, created_at);
      `);
        },
    },
    {
        version: 5,
        name: '005_product_warranty_and_service_details',
        up: (db) => {
            db.exec(`
        ALTER TABLE products ADD COLUMN warranty_months INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE products ADD COLUMN service_details TEXT NOT NULL DEFAULT '';
      `);
        },
    },
    {
        version: 6,
        name: '006_tax_invoices_and_immutable_snapshots',
        up: (db) => {
            const addColumns = (table, columns) => {
                const existing = new Set(db.all(`PRAGMA table_info(${table})`).map((column) => column.name));
                for (const [name, definition] of columns) {
                    if (!existing.has(name)) {
                        db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} ${definition}`);
                    }
                }
            };
            addColumns('business_settings', [
                ['alternate_phone', "TEXT NOT NULL DEFAULT ''"],
                ['website', "TEXT NOT NULL DEFAULT ''"],
                ['country', "TEXT NOT NULL DEFAULT 'India'"],
                ['gst_enabled', 'INTEGER NOT NULL DEFAULT 0'],
                ['gst_price_mode', "TEXT NOT NULL DEFAULT 'exclusive' CHECK(gst_price_mode IN ('exclusive', 'inclusive'))"],
                ['gstin', "TEXT NOT NULL DEFAULT ''"],
                ['pan', "TEXT NOT NULL DEFAULT ''"],
                ['registration_details', "TEXT NOT NULL DEFAULT ''"],
                ['bank_name', "TEXT NOT NULL DEFAULT ''"],
                ['bank_account_name', "TEXT NOT NULL DEFAULT ''"],
                ['bank_account_number', "TEXT NOT NULL DEFAULT ''"],
                ['bank_ifsc_code', "TEXT NOT NULL DEFAULT ''"],
                ['bank_branch', "TEXT NOT NULL DEFAULT ''"],
                ['bank_upi_id', "TEXT NOT NULL DEFAULT ''"],
            ]);
            addColumns('products', [
                ['hsn_sac', "TEXT NOT NULL DEFAULT ''"],
                ['gst_rate_basis_points', 'INTEGER NOT NULL DEFAULT 0 CHECK(gst_rate_basis_points BETWEEN 0 AND 2800)'],
            ]);
            addColumns('customers', [
                ['gstin', "TEXT NOT NULL DEFAULT ''"],
                ['pan', "TEXT NOT NULL DEFAULT ''"],
            ]);
            addColumns('sales', [
                ['shipping_charges_paise', 'INTEGER NOT NULL DEFAULT 0'],
                ['packaging_charges_paise', 'INTEGER NOT NULL DEFAULT 0'],
                ['other_charges_paise', 'INTEGER NOT NULL DEFAULT 0'],
                ['additional_charges_gst_rate_basis_points', 'INTEGER NOT NULL DEFAULT 0'],
                ['taxable_paise', 'INTEGER NOT NULL DEFAULT 0'],
                ['cgst_paise', 'INTEGER NOT NULL DEFAULT 0'],
                ['sgst_paise', 'INTEGER NOT NULL DEFAULT 0'],
                ['igst_paise', 'INTEGER NOT NULL DEFAULT 0'],
                ['total_gst_paise', 'INTEGER NOT NULL DEFAULT 0'],
                ['payment_reference', "TEXT NOT NULL DEFAULT ''"],
                ['due_date', 'TEXT'],
                ['invoice_snapshot_json', "TEXT NOT NULL DEFAULT '{}'"],
            ]);
            addColumns('sale_items', [
                ['overall_discount_paise', 'INTEGER NOT NULL DEFAULT 0'],
                ['taxable_paise', 'INTEGER NOT NULL DEFAULT 0'],
                ['gst_rate_basis_points', 'INTEGER NOT NULL DEFAULT 0'],
                ['cgst_paise', 'INTEGER NOT NULL DEFAULT 0'],
                ['sgst_paise', 'INTEGER NOT NULL DEFAULT 0'],
                ['igst_paise', 'INTEGER NOT NULL DEFAULT 0'],
                ['hsn_sac', "TEXT NOT NULL DEFAULT ''"],
            ]);
            db.run(`UPDATE business_settings SET gst_enabled = CASE WHEN tax_free_mode = 0 THEN 1 ELSE 0 END`);
            db.exec(`
        CREATE INDEX IF NOT EXISTS idx_products_business_hsn ON products(business_id, hsn_sac);
      `);
        },
    },
    {
        version: 7,
        name: '007_supplier_codes_and_contact_indexes',
        up: (db) => {
            const columns = new Set(db.all('PRAGMA table_info(suppliers)').map((column) => column.name));
            if (!columns.has('supplier_code')) {
                db.exec("ALTER TABLE suppliers ADD COLUMN supplier_code TEXT NOT NULL DEFAULT ''");
            }
            const suppliers = db.all('SELECT id, business_id, supplier_code FROM suppliers ORDER BY business_id, id');
            const nextByBusiness = new Map();
            const usedByBusiness = new Map();
            for (const supplier of suppliers) {
                const usedCodes = usedByBusiness.get(supplier.business_id) ?? new Set();
                usedByBusiness.set(supplier.business_id, usedCodes);
                const currentCode = supplier.supplier_code.trim();
                if (currentCode && !usedCodes.has(currentCode.toLowerCase())) {
                    usedCodes.add(currentCode.toLowerCase());
                    const currentNumber = /^SUP-(\d+)$/i.exec(currentCode);
                    if (currentNumber) {
                        nextByBusiness.set(supplier.business_id, Math.max(nextByBusiness.get(supplier.business_id) ?? 0, Number(currentNumber[1])));
                    }
                    continue;
                }
                let nextNumber = (nextByBusiness.get(supplier.business_id) ?? 0) + 1;
                let nextCode = `SUP-${String(nextNumber).padStart(5, '0')}`;
                while (usedCodes.has(nextCode.toLowerCase())) {
                    nextNumber += 1;
                    nextCode = `SUP-${String(nextNumber).padStart(5, '0')}`;
                }
                db.run('UPDATE suppliers SET supplier_code = ? WHERE id = ?', nextCode, supplier.id);
                usedCodes.add(nextCode.toLowerCase());
                nextByBusiness.set(supplier.business_id, nextNumber);
            }
            db.exec(`
        CREATE UNIQUE INDEX IF NOT EXISTS idx_suppliers_business_code
          ON suppliers(business_id, supplier_code);
        CREATE INDEX IF NOT EXISTS idx_suppliers_business_phone
          ON suppliers(business_id, phone);
        CREATE INDEX IF NOT EXISTS idx_suppliers_business_email
          ON suppliers(business_id, email);
      `);
        },
    },
    {
        version: 8,
        name: '008_transaction_item_descriptions',
        up: (db) => {
            for (const table of ['quotation_items', 'sale_items', 'purchase_items']) {
                const columns = new Set(db.all(`PRAGMA table_info(${table})`).map((column) => column.name));
                if (!columns.has('description')) {
                    db.exec(`ALTER TABLE ${table} ADD COLUMN description TEXT NOT NULL DEFAULT ''`);
                }
            }
            db.exec(`
        UPDATE quotation_items
        SET description = COALESCE((SELECT description FROM products WHERE products.id = quotation_items.product_id), '')
        WHERE description = '';
        UPDATE sale_items
        SET description = COALESCE((SELECT description FROM products WHERE products.id = sale_items.product_id), '')
        WHERE description = '';
        UPDATE purchase_items
        SET description = COALESCE((SELECT description FROM products WHERE products.id = purchase_items.product_id), '')
        WHERE description = '';
      `);
        },
    },
    {
        version: 9,
        name: '009_default_a4_print_format',
        up: (db) => {
            db.exec(`
        UPDATE business_settings
        SET default_invoice_format = 'A4',
            updated_at = datetime('now')
        WHERE default_invoice_format = '80mm';

        UPDATE document_templates
        SET is_default = 0
        WHERE doc_type = 'cash_bill';

        INSERT INTO document_templates (
          business_id, name, doc_type, paper_size, custom_width_mm, custom_height_mm,
          config_json, is_default, created_at, updated_at
        )
        SELECT
          b.id,
          'A4 Retail Cash Bill',
          'cash_bill',
          'A4',
          210,
          297,
          json_object(
            'showLogo', 1,
            'showBusinessName', 1,
            'showBusinessAddress', 1,
            'showPhone', 1,
            'showInvoiceTitle', 1,
            'showInvoiceNumber', 1,
            'showCustomerDetails', 1,
            'showBusinessTaxId', 1,
            'showCustomerTaxId', 1,
            'showWebsite', 1,
            'showHsnColumn', 1,
            'showTaxColumns', 1,
            'showTaxSummary', 1,
            'showPaymentDetails', 1,
            'showBankDetails', 1,
            'showAmountInWords', 1,
            'showSkuColumn', 1,
            'showUnitColumn', 1,
            'showDiscountColumn', 1,
            'fontSizePx', 12,
            'fontFamily', 'Arial, sans-serif',
            'orientation', 'portrait',
            'marginTopMm', 12,
            'marginRightMm', 12,
            'marginBottomMm', 12,
            'marginLeftMm', 12,
            'headerText', '',
            'footerText', 'Subject to local jurisdiction.',
            'termsAndConditions', 'Goods once sold will be exchanged within 7 days with original bill only.',
            'thankYouMessage', 'Thank you for your business!',
            'showSignatureArea', 1,
            'duplicateCopyLabel', ''
          ),
          1,
          datetime('now'),
          datetime('now')
        FROM businesses b
        WHERE NOT EXISTS (
          SELECT 1 FROM document_templates dt
          WHERE dt.business_id = b.id
            AND dt.doc_type = 'cash_bill'
            AND dt.paper_size = 'A4'
            AND dt.name = 'A4 Retail Cash Bill'
        );

        UPDATE document_templates
        SET is_default = 1,
            updated_at = datetime('now')
        WHERE doc_type = 'cash_bill'
          AND paper_size = 'A4'
          AND name = 'A4 Retail Cash Bill';
      `);
        },
    },
    {
        version: 10,
        name: '010_bank_account_type_and_upi_qr',
        up: (db) => {
            const columns = new Set(db.all('PRAGMA table_info(business_settings)').map((column) => column.name));
            if (!columns.has('bank_account_type')) {
                db.exec("ALTER TABLE business_settings ADD COLUMN bank_account_type TEXT NOT NULL DEFAULT ''");
            }
            if (!columns.has('bank_qr_code_data_uri')) {
                db.exec("ALTER TABLE business_settings ADD COLUMN bank_qr_code_data_uri TEXT NOT NULL DEFAULT ''");
            }
        },
    },
    {
        version: 11,
        name: '011_product_barcode_management',
        up: (db) => {
            const columns = new Set(db.all('PRAGMA table_info(products)').map((column) => column.name));
            if (!columns.has('barcode_type')) {
                db.exec("ALTER TABLE products ADD COLUMN barcode_type TEXT NOT NULL DEFAULT 'CODE128'");
            }
            if (!columns.has('barcode_generated_at')) {
                db.exec('ALTER TABLE products ADD COLUMN barcode_generated_at TEXT');
            }
            db.exec(`
        CREATE TRIGGER IF NOT EXISTS trg_products_barcode_unique_insert
        BEFORE INSERT ON products
        WHEN NEW.barcode <> '' AND NEW.is_archived = 0
          AND EXISTS (
            SELECT 1 FROM products
            WHERE business_id = NEW.business_id AND barcode = NEW.barcode AND is_archived = 0
          )
        BEGIN
          SELECT RAISE(ABORT, 'Barcode is already assigned to another product.');
        END;

        CREATE TRIGGER IF NOT EXISTS trg_products_barcode_unique_update
        BEFORE UPDATE OF business_id, barcode, is_archived ON products
        WHEN NEW.barcode <> '' AND NEW.is_archived = 0
          AND (NEW.barcode <> OLD.barcode OR NEW.business_id <> OLD.business_id OR NEW.is_archived <> OLD.is_archived)
          AND EXISTS (
            SELECT 1 FROM products
            WHERE business_id = NEW.business_id AND barcode = NEW.barcode
              AND is_archived = 0 AND id <> NEW.id
          )
        BEGIN
          SELECT RAISE(ABORT, 'Barcode is already assigned to another product.');
        END;
      `);
        },
    },
];
async function runMigrations(db, options) {
    try {
        db.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        checksum TEXT NOT NULL,
        applied_at TEXT NOT NULL
      );
    `);
        const appliedRows = db.all(`SELECT version, checksum FROM schema_migrations ORDER BY version ASC`);
        const appliedMap = new Map(appliedRows.map((r) => [r.version, r.checksum]));
        const pending = exports.MIGRATIONS.filter((m) => !appliedMap.has(m.version));
        let preMigrationBackupPath = null;
        if (pending.length > 0 && appliedRows.length > 0 && db.dbPath !== ':memory:' && options?.backupDir) {
            node_fs_1.default.mkdirSync(options.backupDir, { recursive: true });
            const ts = new Date().toISOString().replace(/[:.]/g, '-');
            preMigrationBackupPath = node_path_1.default.join(options.backupDir, `pre-migration-${ts}.sqlite`);
            await db.onlineBackup(preMigrationBackupPath);
        }
        const appliedVersions = [];
        for (const migration of pending) {
            const checksum = node_crypto_1.default
                .createHash('sha256')
                .update(`${migration.version}:${migration.name}`)
                .digest('hex');
            db.transaction(() => {
                migration.up(db);
                db.run(`INSERT INTO schema_migrations (version, name, checksum, applied_at) VALUES (?, ?, ?, ?)`, migration.version, migration.name, checksum, new Date().toISOString());
            });
            appliedVersions.push(migration.version);
        }
        const latestRow = db.get(`SELECT COALESCE(MAX(version), 0) AS v FROM schema_migrations`);
        return {
            appliedVersions,
            currentVersion: latestRow?.v ?? 0,
            preMigrationBackupPath,
        };
    }
    catch (err) {
        throw new errors_1.AppError('MIGRATION_ERROR', 'Database schema migration failed. Your previous data has been preserved.', err instanceof Error ? err.message : String(err), 500);
    }
}
//# sourceMappingURL=index.js.map