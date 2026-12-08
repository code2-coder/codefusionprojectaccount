-- OnClick — Current SQLite Schema (Version 6)
-- GST is optional and disabled by default; money uses paise and quantities use milli-units.
-- Timestamps stored in UTC ISO-8601; displayed in local IST (Asia/Kolkata).

PRAGMA foreign_keys = ON;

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
  alternate_phone TEXT NOT NULL DEFAULT '',
  website TEXT NOT NULL DEFAULT '',
  address TEXT NOT NULL DEFAULT '',
  city TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL DEFAULT '',
  country TEXT NOT NULL DEFAULT 'India',
  pincode TEXT NOT NULL DEFAULT '',
  gst_enabled INTEGER NOT NULL DEFAULT 0,
  gst_price_mode TEXT NOT NULL DEFAULT 'exclusive' CHECK(gst_price_mode IN ('exclusive', 'inclusive')),
  gstin TEXT NOT NULL DEFAULT '',
  pan TEXT NOT NULL DEFAULT '',
  registration_details TEXT NOT NULL DEFAULT '',
  bank_name TEXT NOT NULL DEFAULT '',
  bank_account_name TEXT NOT NULL DEFAULT '',
  bank_account_number TEXT NOT NULL DEFAULT '',
  bank_ifsc_code TEXT NOT NULL DEFAULT '',
  bank_branch TEXT NOT NULL DEFAULT '',
  bank_account_type TEXT NOT NULL DEFAULT '',
  bank_upi_id TEXT NOT NULL DEFAULT '',
  bank_qr_code_data_uri TEXT NOT NULL DEFAULT '',
  logo_path TEXT NOT NULL DEFAULT '',
  currency TEXT NOT NULL DEFAULT 'INR',
  financial_year_start TEXT NOT NULL DEFAULT '2026-04-01',
  financial_year_end TEXT NOT NULL DEFAULT '2027-03-31',
  invoice_prefix TEXT NOT NULL DEFAULT 'CFP-',
  invoice_start_number INTEGER NOT NULL DEFAULT 1,
  default_payment_method TEXT NOT NULL DEFAULT 'cash',
  default_invoice_format TEXT NOT NULL DEFAULT '80mm',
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
  warranty_months INTEGER NOT NULL DEFAULT 0,
  service_details TEXT NOT NULL DEFAULT '',
  hsn_sac TEXT NOT NULL DEFAULT '',
  gst_rate_basis_points INTEGER NOT NULL DEFAULT 0 CHECK(gst_rate_basis_points BETWEEN 0 AND 2800),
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
  customer_code TEXT NOT NULL DEFAULT '',
  gstin TEXT NOT NULL DEFAULT '',
  pan TEXT NOT NULL DEFAULT '',
  customer_type TEXT NOT NULL DEFAULT 'individual',
  contact_person TEXT NOT NULL DEFAULT '',
  gender TEXT NOT NULL DEFAULT '',
  date_of_birth TEXT NOT NULL DEFAULT '',
  customer_photo TEXT NOT NULL DEFAULT '',
  alternate_phone TEXT NOT NULL DEFAULT '',
  whatsapp_number TEXT NOT NULL DEFAULT '',
  landline TEXT NOT NULL DEFAULT '',
  website TEXT NOT NULL DEFAULT '',
  billing_address_line1 TEXT NOT NULL DEFAULT '',
  billing_address_line2 TEXT NOT NULL DEFAULT '',
  billing_landmark TEXT NOT NULL DEFAULT '',
  billing_area TEXT NOT NULL DEFAULT '',
  billing_city TEXT NOT NULL DEFAULT '',
  billing_district TEXT NOT NULL DEFAULT '',
  billing_state TEXT NOT NULL DEFAULT '',
  billing_country TEXT NOT NULL DEFAULT 'India',
  billing_pincode TEXT NOT NULL DEFAULT '',
  shipping_same_as_billing INTEGER NOT NULL DEFAULT 1,
  shipping_address_line1 TEXT NOT NULL DEFAULT '',
  shipping_address_line2 TEXT NOT NULL DEFAULT '',
  shipping_landmark TEXT NOT NULL DEFAULT '',
  shipping_area TEXT NOT NULL DEFAULT '',
  shipping_city TEXT NOT NULL DEFAULT '',
  shipping_district TEXT NOT NULL DEFAULT '',
  shipping_state TEXT NOT NULL DEFAULT '',
  shipping_country TEXT NOT NULL DEFAULT 'India',
  shipping_pincode TEXT NOT NULL DEFAULT '',
  business_name TEXT NOT NULL DEFAULT '',
  business_category TEXT NOT NULL DEFAULT '',
  business_contact_person TEXT NOT NULL DEFAULT '',
  business_phone TEXT NOT NULL DEFAULT '',
  business_email TEXT NOT NULL DEFAULT '',
  business_website TEXT NOT NULL DEFAULT '',
  business_address TEXT NOT NULL DEFAULT '',
  opening_balance_type TEXT NOT NULL DEFAULT 'receivable',
  payment_terms TEXT NOT NULL DEFAULT 'immediate',
  preferred_payment_method TEXT NOT NULL DEFAULT 'cash',
  customer_category TEXT NOT NULL DEFAULT '',
  customer_tags_json TEXT NOT NULL DEFAULT '[]',
  customer_source TEXT NOT NULL DEFAULT '',
  assigned_staff_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  is_walk_in INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS suppliers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  business_id INTEGER NOT NULL REFERENCES businesses(id) ON DELETE RESTRICT,
  supplier_code TEXT NOT NULL DEFAULT '',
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
  description TEXT NOT NULL DEFAULT '',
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
  shipping_charges_paise INTEGER NOT NULL DEFAULT 0,
  packaging_charges_paise INTEGER NOT NULL DEFAULT 0,
  other_charges_paise INTEGER NOT NULL DEFAULT 0,
  additional_charges_gst_rate_basis_points INTEGER NOT NULL DEFAULT 0,
  taxable_paise INTEGER NOT NULL DEFAULT 0,
  cgst_paise INTEGER NOT NULL DEFAULT 0,
  sgst_paise INTEGER NOT NULL DEFAULT 0,
  igst_paise INTEGER NOT NULL DEFAULT 0,
  total_gst_paise INTEGER NOT NULL DEFAULT 0,
  total_paise INTEGER NOT NULL DEFAULT 0,
  paid_paise INTEGER NOT NULL DEFAULT 0,
  balance_paise INTEGER NOT NULL DEFAULT 0,
  total_cost_paise INTEGER NOT NULL DEFAULT 0,
  payment_method TEXT NOT NULL DEFAULT 'cash',
  payment_reference TEXT NOT NULL DEFAULT '',
  due_date TEXT,
  payment_status TEXT NOT NULL DEFAULT 'paid' CHECK(payment_status IN ('paid', 'partial', 'unpaid', 'voided')),
  status TEXT NOT NULL DEFAULT 'completed' CHECK(status IN ('completed', 'draft', 'voided')),
  idempotency_key TEXT,
  quotation_id INTEGER REFERENCES quotations(id) ON DELETE SET NULL,
  notes TEXT NOT NULL DEFAULT '',
  invoice_snapshot_json TEXT NOT NULL DEFAULT '{}',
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
  description TEXT NOT NULL DEFAULT '',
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
  overall_discount_paise INTEGER NOT NULL DEFAULT 0,
  taxable_paise INTEGER NOT NULL DEFAULT 0,
  gst_rate_basis_points INTEGER NOT NULL DEFAULT 0,
  cgst_paise INTEGER NOT NULL DEFAULT 0,
  sgst_paise INTEGER NOT NULL DEFAULT 0,
  igst_paise INTEGER NOT NULL DEFAULT 0,
  hsn_sac TEXT NOT NULL DEFAULT '',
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
  description TEXT NOT NULL DEFAULT '',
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

-- Indexes for fast 100k+ transaction performance
CREATE INDEX IF NOT EXISTS idx_products_business_name ON products(business_id, name);
CREATE INDEX IF NOT EXISTS idx_products_business_sku ON products(business_id, sku);
CREATE INDEX IF NOT EXISTS idx_products_business_barcode ON products(business_id, barcode);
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
CREATE INDEX IF NOT EXISTS idx_products_business_cat ON products(business_id, category_id, is_archived);
CREATE INDEX IF NOT EXISTS idx_customers_business_name ON customers(business_id, name);
CREATE INDEX IF NOT EXISTS idx_customers_business_phone ON customers(business_id, phone);
CREATE INDEX IF NOT EXISTS idx_customers_business_code ON customers(business_id, customer_code);
CREATE INDEX IF NOT EXISTS idx_customers_business_email ON customers(business_id, email);
CREATE INDEX IF NOT EXISTS idx_suppliers_business_name ON suppliers(business_id, name);
CREATE UNIQUE INDEX IF NOT EXISTS idx_suppliers_business_code ON suppliers(business_id, supplier_code);
CREATE INDEX IF NOT EXISTS idx_suppliers_business_phone ON suppliers(business_id, phone);
CREATE INDEX IF NOT EXISTS idx_suppliers_business_email ON suppliers(business_id, email);
CREATE INDEX IF NOT EXISTS idx_sales_business_date ON sales(business_id, sale_date DESC);
CREATE INDEX IF NOT EXISTS idx_sales_business_status ON sales(business_id, status, payment_status);
CREATE INDEX IF NOT EXISTS idx_sales_customer ON sales(customer_id);
CREATE INDEX IF NOT EXISTS idx_sale_items_sale ON sale_items(sale_id);
CREATE INDEX IF NOT EXISTS idx_sale_items_product ON sale_items(product_id);
CREATE INDEX IF NOT EXISTS idx_sale_payments_sale ON sale_payments(sale_id);
CREATE INDEX IF NOT EXISTS idx_customer_payment_allocations_payment ON customer_payment_allocations(business_id, payment_id);
CREATE INDEX IF NOT EXISTS idx_customer_payment_allocations_customer ON customer_payment_allocations(business_id, customer_id, created_at);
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

-- High-volume composite/covering indexes (schema migration v3)
CREATE INDEX IF NOT EXISTS idx_sales_business_date_id ON sales(business_id, sale_date DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_sales_cover_date ON sales(business_id, status, substr(sale_date, 1, 10), payment_method, total_paise, total_cost_paise, round_off_paise);
CREATE INDEX IF NOT EXISTS idx_purchases_business_date_id ON purchases(business_id, purchase_date DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_purchases_cover_date ON purchases(business_id, status, substr(purchase_date, 1, 10), total_paise);
CREATE INDEX IF NOT EXISTS idx_expenses_business_date_id ON expenses(business_id, expense_date DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_expenses_cover_date ON expenses(business_id, status, substr(expense_date, 1, 10), amount_paise, category_id);
CREATE INDEX IF NOT EXISTS idx_credit_notes_cover_date ON credit_notes(business_id, substr(credit_note_date, 1, 10), total_paise);
CREATE INDEX IF NOT EXISTS idx_debit_notes_cover_date ON debit_notes(business_id, substr(debit_note_date, 1, 10), total_paise);
CREATE INDEX IF NOT EXISTS idx_account_tx_cover_date ON account_transactions(business_id, direction, tx_type, substr(tx_date, 1, 10), amount_paise);
CREATE INDEX IF NOT EXISTS idx_sale_payments_business_date ON sale_payments(business_id, status, substr(payment_date, 1, 10), amount_paise);
CREATE INDEX IF NOT EXISTS idx_stock_movements_business_date ON stock_movements(business_id, substr(created_at, 1, 10), movement_type);
