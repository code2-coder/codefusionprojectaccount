# OnClick — SQLite Database Architecture

## Engine & Safety Settings
- **Driver:** Node 24 built-in `node:sqlite` (`DatabaseSync` & native online `sqlite.backup()`) bundled inside Electron 45.
- **Pragmas:**
  - `PRAGMA journal_mode = WAL;`
  - `PRAGMA foreign_keys = ON;`
  - `PRAGMA busy_timeout = 10000;`
  - `PRAGMA synchronous = NORMAL;`
- **Precision Rules:**
  - All monetary amounts use integer minor units (**paise**, `100 paise = ₹1.00`, columns `*_paise`) to eliminate IEEE-754 floating-point drift.
  - All quantities use integer **milli-units** (`1000 = 1.000` unit, columns `*_milli`) to support both integer pieces and fractional weights (`0.250 kg`, `1.500 L`).
  - All timestamps are stored as UTC ISO-8601 strings and rendered in `Asia/Kolkata` (IST).
- **Costing Method:** Weighted Average Cost (`products.avg_cost_paise`) updated on confirmed purchases (including apportioned additional expenses) and snapshotted onto `sale_items.cost_price_snapshot_paise` at sale time for accurate historical profit estimates.

## Normalized Tables (45 Tables)
- **System & Multi-Business:** `schema_migrations`, `application_settings`, `businesses`, `branches`, `business_settings`, `invoice_sequences`, `document_templates`, `audit_logs`, `backup_history`
- **Auth & RBAC:** `roles`, `permissions`, `role_permissions`, `users`, `user_permissions`
- **Catalog & Inventory:** `categories`, `brands`, `units`, `products`, `stock_adjustments`, `stock_adjustment_items`, `stock_movements`
- **Sales & Returns:** `customers`, `customer_ledger`, `customer_payment_allocations`, `quotations`, `quotation_items`, `held_bills`, `sales`, `sale_items`, `sale_payments`, `credit_notes`, `credit_note_items`, `sales_returns`
- **Purchases & Returns:** `suppliers`, `supplier_ledger`, `purchases`, `purchase_items`, `purchase_payments`, `debit_notes`, `debit_note_items`, `purchase_returns`
- **Finance:** `accounts`, `account_transactions`, `expense_categories`, `expenses`

## Referential Integrity & Non-Destructive Accounting
- Products cannot be hard-deleted when referenced by transactions; archival (`is_archived = 1`) preserves historical invoices and stock audit ledgers.
- Financial transactions (completed sales, confirmed purchases, expenses, payments) are never silently deleted — void/reversal workflows post offsetting ledger, stock movement, and account entries with mandatory audit reasons.
- `idempotency_key` unique constraints prevent duplicate submissions on double-clicks or retries.
- `UNIQUE(business_id, invoice_number)` prevents duplicate invoice numbering.
- Customer profiles use additive migration v4 columns for contact, billing/shipping addresses, business details, preferences, tags, and source. Possible duplicates are surfaced before saving; owner approval is required to proceed, while customer codes remain unique.
- Receipts and their invoice, opening-balance, or advance allocations are stored transactionally in `sale_payments`, `customer_payment_allocations`, `customer_ledger`, and `account_transactions`. Customer records are deactivated, never deleted, to preserve history.
- Supplier migration v7 adds unique per-business supplier codes and contact lookup indexes. Supplier opening payables are stored in integer paise and posted to `supplier_ledger` as `opening` entries, separate from purchase records.
- Product migration v11 adds `products.barcode_type` (`CODE128` or `EAN13`) and nullable `products.barcode_generated_at` without rewriting existing products or invoice snapshots. The existing `(business_id, barcode)` lookup index supports exact scans; database triggers reject duplicate non-empty barcodes for non-archived products within a business while allowing products without barcodes and archived-code reuse.

Full SQL definition: [schema.sql](file:///f:/VaibhavPawar/VaibhavSpace/projects/accountApp/database/schema/schema.sql)
