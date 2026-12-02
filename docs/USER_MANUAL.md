# Code Fusion Projects — User Manual

## Overview
**Code Fusion Projects** is an offline-first retail billing, cash billing, purchase, inventory, party ledger, and business management desktop application. It operates strictly in **Non-GST / Tax-Free Cash Billing mode** by default (no GSTIN, CGST, SGST, IGST, or tax return columns).

> **Compliance Notice:** This software assists with daily billing, inventory tracking, and management estimates. It is not a substitute for professional legal, tax, or statutory accounting compliance.

---

## 1. First-Time Setup & Security
- **Setup Wizard:** Configure business details, logo, currency (INR default), financial year, invoice prefix (`CFP-`), paper format (`80mm`/`58mm`/`A4`/`A5`), owner credentials, optional 4–6 digit PIN, and offline recovery question.
- **Recovery Key:** Save your `CFP-XXXX-XXXX-XXXX` recovery key safely. Use **Forgot Password?** on the login screen to reset credentials offline via either your security answer or recovery key.
- **PIN Lock & Auto-Lock:** Lock your screen anytime from the top-right user menu, or configure automatic inactivity lock in **Business Settings**.

---

## 2. Keyboard Shortcuts (`F1` for Help)
| Shortcut | Action |
|---|---|
| `F1` | Open Help & Shortcuts Reference |
| `F2` | Open New Bill (POS Billing) |
| `F3` | Focus Product Search / Barcode Scanner |
| `F4` | Focus Customer Selector |
| `F5` | Refresh Current Screen |
| `F8` | Hold Current Bill |
| `F9` | Complete Sale & Save Invoice |
| `F10` | Print Current / Completed Invoice |
| `Ctrl + S` | Save Draft Bill |
| `Ctrl + P` | Print Invoice |
| `Ctrl + F` | Global Search (Products, Customers, Sales, Purchases) |
| `Esc` | Close Active Dialog |

---

## 3. Core Workflows
### Products & Price Catalog
- Add or edit product details, including an optional warranty period in months and service information. Warranty and service details are also included in catalog exports and can be loaded by spreadsheet import.

### Sales / POS Billing
1. Scan a barcode or search by product name/SKU (`F3`), adjust quantity, discounts (flat ₹ or %), and overall discount.
2. Select a **Customer** or keep **Walk-in Customer** (credit / unpaid balances require selecting a named customer).
3. Select payment method (**Cash**, **UPI**, **Card**, **Bank Transfer**, or **Credit Sale**) and press **Complete Sale (`F9`)**.
4. Print directly (`F10`), export **PDF**, or open the saved file for system **Share**.
5. Use **Hold Bill (`F8`)** to pause a counter bill and resume it later, or **Quotations** to create an estimate and convert it into a bill.

### Sales Returns & Credit Notes
- Open **Sales Returns** or **Credit Notes**, pick the original completed invoice, enter returned quantities (capped at eligible unreturned quantity), mark whether each item is **Restockable**, and choose **Refund Customer** or **Adjust Against Customer Balance**.

### Purchases & Debit Notes
- Record supplier invoices in **Purchase**, including discounts and freight/additional expenses (apportioned into product **Weighted Average Cost**).
- Edit confirmed purchases with automatic stock & ledger reconciliation, reverse purchases with audit reasons, or issue **Debit Notes / Purchase Returns** to deduct returned stock and adjust supplier payables.

### Inventory & Stock Adjustments
- View stock valuation (`WAC × Qty`), low-stock alerts, out-of-stock alerts, and the full `stock_movements` audit log under **Inventory**.
- Record manual corrections, damaged stock, wastage, branch transfers, or physical stock count reconciliations under **Stock Adjustment**.

### Cash & Bank, Expenses, Customers, Suppliers & Day Book
- Track **Cash**, **Bank**, and **UPI** account balances, deposits, withdrawals, and internal transfers in **Cash & Bank**.
- Record and categorize expenses (Rent, Electricity, Salary, etc.) with optional receipt images in **Expenses**.
- In **Customers**, add a profile with customer type, contact details, billing and optional shipping addresses, business details, credit limit, payment terms, and tags. Search and filter the directory, review sales/payment/credit-note history, and deactivate customers without deleting their ledger history.
- Receive customer payments against a selected invoice, automatically against oldest open invoices and opening balances, or record the full payment as a customer advance. Receipts update invoice balances, the customer ledger, and the selected cash/bank account transactionally; print or export receipt PDFs from the customer payment history.
- Export customer lists to Excel or CSV, print the list, and print/export customer statements with optional date filters.
- Add suppliers with validated contact details and an optional opening payable balance. Supplier codes are generated automatically; opening payables update the supplier ledger separately from purchases. View supplier ledgers and record payments.
- Review **Day Book** for opening balance, daily cash receipts/payments, closing balance, and all daily business entries.

### Reports & Estimated Profit
- **Reports & Analytics** provides 29 live reports across Sales, Purchases, Inventory, and Financials with date filters, search, pagination, PDF, Excel (`.xlsx`), CSV, and print.
- **Estimated Gross & Net Profit** uses **Weighted Average Cost (WAC)** snapshots recorded at the time of each sale, distinct from cash flow.

### Data Safety, Backups & Recovery
- Automatic verified backups run on startup, daily, and before schema migrations using SQLite's online backup API.
- Create manual backups to an external drive (plain `.sqlite` or AES-256-GCM password-encrypted `.cfpbak`) in **Backup & Restore**.
- **Important:** Local disk storage cannot protect against physical drive failure or theft — maintain verified external drive backups regularly.
