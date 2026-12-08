# OnClick

# User Software Manual

**Offline retail billing, purchases, inventory, accounting, reporting, and data recovery desktop application**

---

## Contents

1. [About this software](#1-about-this-software)
2. [Installation and startup](#2-installation-and-startup)
3. [First-time setup](#3-first-time-setup)
4. [Signing in and account security](#4-signing-in-and-account-security)
5. [Workspace navigation](#5-workspace-navigation)
6. [Users and permissions](#6-users-and-permissions)
7. [Dashboard](#7-dashboard)
8. [Products and catalog](#8-products-and-catalog)
9. [Inventory](#9-inventory)
10. [Point-of-sale billing](#10-point-of-sale-billing)
11. [Sales register](#11-sales-register)
12. [Quotations](#12-quotations)
13. [Sales returns and credit notes](#13-sales-returns-and-credit-notes)
14. [Purchases](#14-purchases)
15. [Purchase returns and debit notes](#15-purchase-returns-and-debit-notes)
16. [Customers](#16-customers)
17. [Suppliers](#17-suppliers)
18. [Cash and bank](#18-cash-and-bank)
19. [Expenses](#19-expenses)
20. [Day book](#20-day-book)
21. [Reports and exports](#21-reports-and-exports)
22. [Printing and invoice settings](#22-printing-and-invoice-settings)
23. [Backup and restore](#23-backup-and-restore)
24. [Business settings](#24-business-settings)
25. [Keyboard and search guide](#25-keyboard-and-search-guide)
26. [Troubleshooting](#26-troubleshooting)
27. [Safety and compliance notice](#27-safety-and-compliance-notice)

---

## 1. About this software

OnClick is an offline desktop business application for:

- Retail and counter billing
- Sales, purchase, and quotation records
- Product and stock management
- Customer and supplier ledgers
- Cash, bank, UPI, and expense records
- Daily business summaries and reports
- Local data backups and restoration

The application uses an SQLite database stored locally on the computer. It does not require internet access for normal operations.

The default billing mode is **Non-GST / Tax-Free Cash Billing**. The software does not add GSTIN, CGST, SGST, IGST, or GST-return columns to ordinary bills unless a future statutory workflow is explicitly configured.

## 2. Installation and startup

### System requirements

- Windows 10 or 11 (x64), macOS x64 or Apple Silicon, or Linux x64
- At least 350 MB free space for the application
- Additional free disk space for the database and backups
- A thermal or standard printer, if you need to print

### Windows installation

1. Close other copies of OnClick.
2. Run `OnClick-Setup.exe`.
3. Follow the installer prompts.
4. Start the software from the Start Menu or Desktop shortcut.

### Data location

Business data is kept outside the application installation folder:

| Platform | Typical location |
|---|---|
| Windows | `%APPDATA%\onclick-billing\` |
| macOS | `~/Library/Application Support/onclick-billing/` |
| Linux | `~/.config/onclick-billing/` |

Do not manually copy or edit database files while the application is running.

## 3. First-time setup

When the software is started for the first time, it opens a three-step setup wizard.

### Step 1 — Business Profile

Enter:

- Business or shop name
- Owner name
- Phone number
- Email address
- Street address
- City, state, and pincode

You may upload a business logo or keep the default OnClick logo.

### Step 2 — Billing and Defaults

Configure:

- Currency
- Financial-year start and end dates
- Invoice prefix, such as `CFP-`
- Starting invoice number
- Default payment method
- Default paper size: A4, A5, 80 mm, or 58 mm
- Default invoice title
- Local backup directory
- Non-GST tax-free mode

Changing the invoice starting number should be done only once, before normal billing begins.

### Step 3 — Owner Security

Create the owner account:

- Username: at least three characters
- Password: at least six characters
- Optional quick-lock PIN: four to six digits
- Security recovery question and answer

Save the generated `CFP-XXXX-XXXX-XXXX` recovery key securely. It is required for the offline recovery process if you forget the password and do not have access to the answer.

## 4. Signing in and account security

### Sign in

1. Enter your username and password.
2. Select **Sign In**.
3. If access is denied, confirm that the account is active and the correct business is selected.

### Lock and unlock

- Use the profile menu to lock the application.
- If a PIN is configured, enter it in the lock screen.
- Otherwise, enter the account password.
- Automatic inactivity locking can be enabled in **Business Settings**.

### Password recovery

Select **Forgot Password?** on the login screen. Enter the username, verify the recovery question, provide the answer or recovery key, and create a new password.

After recovery, keep the newly generated recovery key, if one is shown, in a safe place.

### Change password

Open **Staff & Users**, select **Change My Password**, enter the current password and a new password of at least six characters.

## 5. Workspace navigation

The left sidebar contains modules grouped as:

- Overview
- Sales & Billing
- Purchases
- Catalog & Inventory
- Parties & Accounts
- Reports & Admin

Use **New Bill (F2)** for quick access to POS billing.

The top bar provides:

- Global search
- Date range selection
- Business and branch switchers
- Notifications
- The user profile menu

Use the date selector to change reporting dates for supported screens. Choose **Custom Range** to enter a specific start and end date.

## 6. Users and permissions

The software provides six roles:

| Role | Intended use |
|---|---|
| Owner | Full administrative and business access |
| Administrator | Business administration and user management |
| Manager | Operational management and reporting |
| Cashier | Counter sales and permitted customer functions |
| Accountant | Financial accounts and reports |
| Inventory Manager | Catalog and stock operations |

Only users with **manage users** permission can open **Staff & Users**.

To create or edit a staff account:

1. Open **Staff & Users**.
2. Select **Add Staff User** or the edit action.
3. Enter name, username, role, branch, password or PIN, and contact details.
4. Optionally set per-user permission overrides:
   - **Role Default**
   - **Allow**
   - **Deny**
5. Activate or disable the account.
6. Save the record.

Permission checks are enforced by the backend. A hidden or restricted screen will display **Access Restricted**.

## 7. Dashboard

The dashboard shows business activity for the selected date range, including:

- Sales and purchase totals
- Revenue and estimated profit
- Customer and supplier balances
- Low-stock and out-of-stock alerts
- Recent transactions
- Backup status

Use dashboard cards and the global date filter to review recent performance.

## 8. Products and catalog

Open **Products** to add or maintain the sales catalog.

A product can include:

- Name and optional SKU
- Barcode
- Category and brand
- Unit
- Purchase and selling price
- Opening/current stock
- Low-stock warning level
- Warranty period in months
- Service or model information
- HSN or other reference fields where applicable
- Tax-free or pricing details supported by the application

Use **Categories**, **Brands**, and **Units** to maintain reusable catalog values.

New products receive a unique Code 128 barcode automatically. In the product editor, choose **Code 128** or **EAN-13**, enter a barcode manually, or select **Generate** to replace it. Generated EAN-13 codes use the internal-use range; enter a supplier-assigned EAN-13 when one is already assigned to the product. EAN-13 values are checked for a valid check digit. The preview updates as the value changes. Product rows provide barcode printing and PNG download; select multiple rows to print a batch.

The label preview supports 50 × 25 mm, 40 × 30 mm, and A4 sheets. Set the number of copies per product and optionally include the business name and selling price, then print or save the labels as PDF.

Before catalog import or export, verify the column template shown by the software. Duplicate barcodes on non-archived products are rejected within the current business.

## 9. Inventory

Open **Inventory** to review:

- Current stock
- Stock value calculated using weighted average cost
- Low-stock items
- Out-of-stock items
- Opening and movement history

Use the stock filter to show all, low, out-of-stock, or other requested items.

Open **Stock Adjustment** to record controlled corrections such as:

- Physical count correction
- Damaged or spoiled goods
- Wastage
- Return of stock to inventory
- Branch transfer
- Manual stock reconciliation

Enter the reason and review quantity changes before saving. Each adjustment should correspond to a real stock event.

## 10. Point-of-sale billing

Open **Sales / Billing** or press **F2**.

### Create a sale

1. Scan into the **Barcode scanner** field or press **F3** to search by product name, SKU, or barcode. Keyboard-wedge USB scanners work as keyboard input devices and need no extra driver when supported by the scanner.
2. Set **Scanner suffix** to match the scanner (normally **Enter**, sometimes **Tab**). **Pause (180 ms)** supports devices configured without a suffix. The selected setting is saved on this computer.
3. Keep the barcode field focused for continuous scans; rapid scans are queued and repeated scans increase the existing cart line. Unknown, inactive, and archived products are not added. Out-of-stock items are blocked unless the business has explicitly enabled negative stock.
4. To add manually, select a product from the search results. Adjust quantity, line and bill discounts when allowed.
5. Search for a customer with **Customer Search (F4)**.
6. For a named customer, select the customer. For an unnamed counter sale, use Walk-in Customer and optionally enter a name.
7. Select a payment method: Cash, UPI, Card, Bank Transfer, or Credit Sale.
8. Review the subtotal, discounts, payable amount, and balance.
9. Select **Complete Sale (F9)**.

Credit or unpaid balances require a named customer. Do not use **Walk-in Customer** for a receivable you intend to track.

### Hold a bill

Press **F8** or select **Hold Bill**. Reopen a held bill from the POS screen and continue editing.

### Save a draft

Use **Ctrl+S** to save the current bill as a draft. From the sales workflow, reopen it later for completion.

### Print or export

After saving, use **Print Invoice (F10)** or **Ctrl+P**. PDF and system export options appear according to the current workflow and selected platform.

## 11. Sales register

Open **Sales Register** to search, view, print, replace, or cancel completed invoices subject to permissions.

Use invoice number, customer, date, status, and amount filters to locate an invoice.

Before replacing or cancelling a sale:

- Confirm the original invoice number
- Check any existing payments or returns
- Verify the reason
- Use the appropriate audit workflow

## 12. Quotations

Open **Quotations** to prepare an estimate.

1. Add customer details.
2. Add products and quantities.
3. Enter valid-until date and notes if required.
4. Apply discounts.
5. Save the quotation.

A saved quotation can be loaded in Sales / Billing and converted into a sale. The application records the quotation link to help prevent confusion between estimates and completed invoices.

## 13. Sales returns and credit notes

Open **Sales Returns** or **Credit Notes**.

1. Select the original completed invoice.
2. Choose eligible items and quantities.
3. Enter the return quantity. It cannot normally exceed eligible unreturned quantity.
4. Mark whether the item is restockable.
5. Choose:
   - Refund customer
   - Adjust against customer balance
6. Save and review the credit note or return record.

Restockable items increase inventory. Non-restockable items are kept out of usable stock.

## 14. Purchases

Open **Purchase** to enter stock received from a supplier.

Include:

- Supplier
- Purchase or supplier invoice number
- Purchase date
- Products and quantities
- Purchase cost
- Item discounts
- Freight or additional expense
- Payment or opening payable details

Freight and additional expenses may be apportioned into the product weighted-average cost. Confirm the invoice before editing or reversing purchase records.

Use **Purchase Register** to find completed purchases and review supplier details.

When editing a confirmed purchase, make sure stock and supplier ledger totals remain correct. Use an audit reason for reversals.

## 15. Purchase returns and debit notes

Open **Purchase Returns** or **Debit Notes**.

1. Select the original purchase.
2. Select eligible items and quantities.
3. Record return details and reason.
4. Reduce stock and adjust supplier payable where applicable.
5. Save and review the debit note.

Do not return more stock than remains eligible from the original purchase.

## 16. Customers

Open **Customers** to maintain the customer directory.

Record:

- Customer name and code
- Customer type
- Phone and email
- Billing address
- Optional shipping address
- Business details
- Credit limit
- Payment terms
- Tags and notes

Customers can be searched and filtered. Deactivate a customer instead of deleting them to preserve ledger and invoice history.

### Receive payment

Open the customer record and receive payment.

Choose allocation behavior:

- A specific open invoice
- Oldest open invoices and opening balance
- Full payment as customer advance

Select the Cash, Bank, or UPI account and enter the received amount. The receipt updates the customer balance and financial account transactionally.

Print or export payment receipts and customer statements where available.

Customer lists can be exported to Excel or CSV and printed. Statements support optional date filtering.

## 17. Suppliers

Open **Suppliers** to maintain supplier profiles and opening payables.

Supplier codes are generated automatically. A supplier can have a validated phone number, email, address, tax or reference details, opening payable, credit terms, and notes.

Open a supplier ledger to review purchases and payments. Record supplier payments against a selected purchase, oldest payable, or advance according to the workflow.

## 18. Cash and bank

Open **Cash & Bank** to maintain payment accounts.

Supported account types include:

- Cash
- Bank
- UPI

Use account actions to record:

- Deposits
- Withdrawals
- Internal transfers
- Customer or supplier-related transactions

Before transfer, confirm both accounts and the exact amount. Do not enter an expense twice as both an expense and a direct withdrawal unless the accounting workflow requires it.

## 19. Expenses

Open **Expenses** to record business costs such as rent, utilities, salary, travel, packaging, or maintenance.

Enter:

- Date
- Category
- Amount
- Payment account
- Payee or description
- Optional receipt image

Review expense reports regularly and confirm that recurring payments are not duplicated.

## 20. Day book

Open **Day Book** to review a selected day's accounting activity.

The day book includes:

- Opening balance
- Cash and bank receipts
- Payments
- Sales and purchases
- Expenses
- Closing balance

Use the date selector to review another day. Investigate missing opening balances or unexplained entries before closing a day's records.

## 21. Reports and exports

Open **Reports & Analytics**. Available reports cover:

- Sales
- Purchases
- Inventory
- Cash and financials
- Customer and supplier balances
- Profit estimates

Use date range, search, sorting, and pagination controls. Reports can often be:

- Viewed on screen
- Printed
- Exported to PDF
- Exported to Excel `.xlsx`
- Exported to CSV

Use a consistent date range for period comparisons.

### Estimated profit

Estimated gross and net profit are based on sales and weighted-average-cost snapshots recorded at the time of sale. These values help estimate performance; they are not a replacement for statutory accounting or tax consultation.

## 22. Printing and invoice settings

Open **Printer & Invoice Settings** to configure:

- Paper size
- Printer selection where supported
- Invoice title
- Invoice prefix
- Line, header, footer, and receipt options
- Logo and business details
- Numbering behavior

Perform a test print after every printer or paper-size change.

The default cash-bill template controls the page size and shared layout for all printable documents, including reports, statements, vouchers, and returns. For thermal printers, match its paper size to the roll width; wide tables reflow into labeled rows. For A4 or A5 printers, select the matching page size.

If print output is clipped:

1. Confirm the correct paper size.
2. Open the system print dialog.
3. Set scaling to fit or 100%, as appropriate.
4. Disable unexpected browser or application margins.
5. Print one test invoice.

## 23. Backup and restore

Open **Backup & Restore**.

### Automatic backups

The software may create verified backups:

- At startup
- Daily
- Before schema migration
- Before restoration

Keep the configured backup directory active and available.

### Manual backup

1. Select **Create Verified Backup**.
2. Choose a local folder or external USB/secondary drive.
3. Leave the passphrase blank for a plain `.sqlite` backup.
4. Enter a passphrase to create an AES-256-GCM encrypted `.cfpbak` archive.
5. Select **Run Verified Backup Now**.
6. Confirm that the file appears in backup history as **VERIFIED**.

Store the encryption passphrase separately from the backup file.

### Restore

1. Select the `.sqlite` or `.cfpbak` file.
2. Enter the decryption passphrase for an encrypted file.
3. Select **Test Recovery**.
4. Select **Restore Database**.
5. Confirm the restoration warning.

The software creates a pre-restore snapshot before replacing the working database. Restoration replaces current working data; verify the backup first.

For safety, export at least one recent backup to a different physical drive.

## 24. Business settings

Open **Business Settings** to maintain:

- Business profile
- Address and contact details
- Logo
- Financial year
- Invoice configuration
- Default payment method
- Currency
- Automatic inactivity lock
- Backup directory
- Branch or business configuration where available

Save changes and review the dashboard or a test invoice to confirm correct details.

## 25. Keyboard and search guide

| Shortcut | Action |
|---|---|
| F1 | Open help and shortcuts |
| F2 | Open Sales / Billing |
| F3 | Focus product search or barcode field |
| F4 | Focus customer search |
| F5 | Refresh the current view |
| F8 | Hold the current bill |
| F9 | Complete or save and complete the sale |
| F10 | Print the current or completed invoice |
| Ctrl+S | Save a draft bill |
| Ctrl+P | Print invoice |
| Ctrl+F | Open global search |
| Esc | Close supported dialogs and menus |

Global search can find products, customers, sales, and purchases. Enter at least part of a name, number, SKU, phone, or barcode.

## 26. Troubleshooting

### Login fails

- Check username and password capitalization.
- Confirm that the account is active.
- Use **Forgot Password?** or ask an Owner/Administrator.
- Verify that the owner account belongs to the intended business.

### Product is not found

- Check barcode, SKU, and product name.
- Confirm the product is active.
- Search in **Products** and add or correct the missing record.

### Stock is insufficient

- Open **Inventory** and verify current stock.
- Record a purchase or approved stock adjustment.
- Confirm whether previous held bills or sales have reserved stock.

### Customer cannot receive credit

- Select a named customer.
- Confirm that the customer is active.
- Review their credit limit and payment terms.

### Printer output is wrong

- Match paper size in printer settings.
- Select the correct printer.
- Remove old held print jobs.
- Run a test print.
- If a PDF preview is available, verify it before printing.

### Backup fails

- Confirm that the target folder or USB drive exists.
- Ensure the drive has free space and write permission.
- Reconnect and reselect an external drive.
- Check backup history for the specific error.

### Application is slow or unresponsive

1. Close the application normally.
2. Reopen it and sign in.
3. Refresh the active view with F5.
4. Check available disk space.
5. Create a verified backup before major operations.

### Database or restore error

Stop further edits and do not repeatedly restore different files. Open **Backup & Restore**, review the database status and error logs, test the backup, and contact technical support with the relevant backup name and timestamp.

## 27. Safety and compliance notice

- Keep regular verified backups on at least one external or secondary storage device.
- Local disk storage can be lost due to hardware failure, theft, ransomware, fire, or device destruction.
- Keep recovery keys and encrypted-backup passphrases in a secure place separate from the computer.
- This application assists with billing, inventory, ledger, and reporting operations. It does not replace professional legal, tax, payroll, or statutory accounting advice.
- Use exact quantities, reasons, and approvals for stock adjustments, reversals, returns, and restorations.
