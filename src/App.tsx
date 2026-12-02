import React from 'react';
import { AppProvider, useApp } from './stores/AppContext';
import { SetupWizardPage } from './pages/SetupWizardPage';
import { LoginPage } from './pages/LoginPage';
import { PinLockModal } from './components/PinLockModal';
import { AppShell } from './layouts/AppShell';
import { DashboardModule } from './modules/dashboard/DashboardModule';
import { BillingModule } from './modules/billing/BillingModule';
import { SalesRegisterModule } from './modules/sales/SalesRegisterModule';
import { QuotationsModule } from './modules/sales/QuotationsModule';
import { SalesReturnsCreditNotesModule } from './modules/credit-notes/SalesReturnsCreditNotesModule';
import { PurchaseEntryModule } from './modules/purchases/PurchaseEntryModule';
import { PurchaseRegisterModule } from './modules/purchases/PurchaseRegisterModule';
import { PurchaseReturnsDebitNotesModule } from './modules/debit-notes/PurchaseReturnsDebitNotesModule';
import { ProductsModule } from './modules/products/ProductsModule';
import { CatalogTaxonomyModule } from './modules/products/CatalogTaxonomyModule';
import { InventoryModule } from './modules/inventory/InventoryModule';
import { StockAdjustmentModule } from './modules/inventory/StockAdjustmentModule';
import { CustomersModule } from './modules/customers/CustomersModule';
import { SuppliersModule } from './modules/suppliers/SuppliersModule';
import { CashBankModule } from './modules/accounts/CashBankModule';
import { ExpensesModule } from './modules/expenses/ExpensesModule';
import { DayBookModule } from './modules/accounts/DayBookModule';
import { ReportsModule } from './modules/reports/ReportsModule';
import { StaffUsersModule } from './modules/settings/StaffUsersModule';
import { BackupRestoreModule } from './modules/backup/BackupRestoreModule';
import { PrinterInvoiceSettingsModule } from './modules/settings/PrinterInvoiceSettingsModule';
import { BusinessSettingsModule } from './modules/settings/BusinessSettingsModule';
import { Card } from './components/UiPrimitives';
import { ZoomControls } from './components/ZoomControls';

function AccessDenied({ message }: { message: string }) {
  return (
    <Card className="p-8 text-center">
      <h1 className="text-base font-bold text-[#111111] m-0">Access Restricted</h1>
      <p className="text-xs text-[#6B7280] mt-1 mb-0">{message}</p>
    </Card>
  );
}

function ActiveModuleView() {
  const { currentModule, can } = useApp();

  switch (currentModule) {
    case 'dashboard':
      return <DashboardModule />;
    case 'billing':
      return can('create_invoices') ? <BillingModule /> : <AccessDenied message="Your role does not permit creating invoices." />;
    case 'sales-register':
      return can('view_invoices') ? <SalesRegisterModule /> : <AccessDenied message="Your role does not permit viewing sales invoices." />;
    case 'quotations':
      return can('view_invoices') ? <QuotationsModule /> : <AccessDenied message="Your role does not permit viewing quotations." />;
    case 'sales-returns':
      return can('void_invoices', 'create_invoices') ? <SalesReturnsCreditNotesModule mode="sales-returns" /> : <AccessDenied message="Permission required for sales returns." />;
    case 'credit-notes':
      return can('view_invoices') ? <SalesReturnsCreditNotesModule mode="credit-notes" /> : <AccessDenied message="Permission required for credit notes." />;
    case 'purchase':
      return can('manage_purchases') ? <PurchaseEntryModule /> : <AccessDenied message="Permission required for purchase entry." />;
    case 'purchase-register':
      return can('manage_purchases', 'view_reports') ? <PurchaseRegisterModule /> : <AccessDenied message="Permission required for purchase register." />;
    case 'purchase-returns':
      return can('manage_purchases') ? <PurchaseReturnsDebitNotesModule mode="purchase-returns" /> : <AccessDenied message="Permission required for purchase returns." />;
    case 'debit-notes':
      return can('manage_purchases', 'view_reports') ? <PurchaseReturnsDebitNotesModule mode="debit-notes" /> : <AccessDenied message="Permission required for debit notes." />;
    case 'products':
      return <ProductsModule />;
    case 'categories':
      return <CatalogTaxonomyModule mode="categories" />;
    case 'brands':
      return <CatalogTaxonomyModule mode="brands" />;
    case 'units':
      return <CatalogTaxonomyModule mode="units" />;
    case 'inventory':
      return <InventoryModule />;
    case 'stock-adjustment':
      return can('manage_inventory') ? <StockAdjustmentModule /> : <AccessDenied message="Permission required for stock adjustments." />;
    case 'customers':
      return <CustomersModule />;
    case 'suppliers':
      return <SuppliersModule />;
    case 'cash-bank':
      return can('access_financials', 'view_reports') ? <CashBankModule /> : <AccessDenied message="Permission required for Cash & Bank accounts." />;
    case 'expenses':
      return can('manage_expenses', 'access_financials', 'view_reports') ? <ExpensesModule /> : <AccessDenied message="Permission required for expenses." />;
    case 'day-book':
      return can('access_financials', 'view_reports') ? <DayBookModule /> : <AccessDenied message="Permission required for Day Book." />;
    case 'reports':
      return can('view_reports', 'access_financials') ? <ReportsModule /> : <AccessDenied message="Permission required for Reports & Analytics." />;
    case 'staff-users':
      return can('manage_users') ? <StaffUsersModule /> : <AccessDenied message="Only Owner or Administrators can manage users." />;
    case 'backup-restore':
      return can('manage_backups') ? <BackupRestoreModule /> : <AccessDenied message="Permission required for Backup & Restore." />;
    case 'printer-settings':
      return can('manage_settings') ? <PrinterInvoiceSettingsModule /> : <AccessDenied message="Permission required for Printer & Invoice Settings." />;
    case 'business-settings':
      return can('manage_settings') ? <BusinessSettingsModule /> : <AccessDenied message="Permission required for Business Settings." />;
    default:
      return <DashboardModule />;
  }
}

function RootRouter() {
  const { loading, setupComplete, createAccountOpen, session } = useApp();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#FFFFFF] text-sm text-[#6B7280]">
        Loading Code Fusion Projects...
      </div>
    );
  }

  if (!setupComplete) {
    return <SetupWizardPage />;
  }

  if (createAccountOpen) {
    return <SetupWizardPage registrationMode />;
  }

  if (!session) {
    return <LoginPage />;
  }

  return (
    <>
      <AppShell>
        <ActiveModuleView />
      </AppShell>
      <PinLockModal />
    </>
  );
}

export function App() {
  return (
    <AppProvider>
      <RootRouter />
      <ZoomControls />
    </AppProvider>
  );
}

export default App;
