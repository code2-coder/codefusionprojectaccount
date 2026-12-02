# Code Fusion Projects — Retail Billing & Business Management Software

Offline-first desktop retail billing, cash billing, inventory, purchase, accounting ledger, and analytics software built with Electron, React, TypeScript, Tailwind CSS, and SQLite.

## Key Capabilities
- **100% Offline-First & Non-GST by Default:** Fast cash billing, retail invoices, estimates, and quotations without GSTIN/CGST/SGST clutter.
- **26 Integrated Modules:** Dashboard, POS Billing, Sales Register, Quotations, Sales Returns, Credit Notes, Purchase Entry, Purchase Register, Purchase Returns, Debit Notes, Products, Categories, Brands, Units, Inventory, Stock Adjustment, Customers, Suppliers, Cash & Bank, Expenses, Day Book, Reports & Analytics, Staff & Users, Backup & Restore, Printer & Invoice Settings, and Business Settings.
- **Data Safety First:** SQLite WAL mode, `BEGIN IMMEDIATE` atomic transactions, idempotent invoice/payment submission, automatic startup/daily/pre-migration/pre-restore online backups, integrity verification, and optional AES-256-GCM encrypted backup archives (`.cfpbak`).
- **Role-Based Security:** 6 roles (Owner, Administrator, Manager, Cashier, Accountant, Inventory Manager), per-user permission overrides, scrypt password/PIN hashing, offline password recovery, inactivity auto-lock, contextIsolation + sandbox + strict CSP.
- **Cross-Platform Packaging:** Windows (`Code-Fusion-Projects-Setup.exe`), macOS (`.dmg` x64/arm64), and Linux (`.AppImage` / `.deb`) via Electron Builder.

## Documentation
- [Installation & Release Build Guide](docs/INSTALLATION.md)
- [User Manual](docs/USER_MANUAL.md)
- [Database Architecture](docs/DATABASE.md)
# codefusionprojectaccount
