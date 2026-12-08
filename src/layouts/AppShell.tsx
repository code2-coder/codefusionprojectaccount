import React, { useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Bell,
  BookOpen,
  Boxes,
  Building2,
  CalendarDays,
  ClipboardCheck,
  CreditCard,
  DatabaseBackup,
  FileCheck2,
  FileMinus2,
  FilePlus2,
  FileSpreadsheet,
  FolderTree,
  HelpCircle,
  Landmark,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Package,
  Printer,
  Receipt,
  RotateCcw,
  Ruler,
  Search,
  Settings,
  ShoppingBag,
  ShoppingCart,
  Tag,
  Truck,
  Undo2,
  UserCheck,
  Users,
  Wallet,
} from 'lucide-react';
import { type DatePreset, type NavModuleId, useApp } from '../stores/AppContext';
import { api } from '../services/api';
import { formatCurrency } from '@shared/calculations';
import { Button, ModalDialog, inputClass } from '../components/UiPrimitives';

interface NavGroup {
  label: string;
  items: Array<{
    id: NavModuleId;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Overview',
    items: [{ id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard }],
  },
  {
    label: 'Sales & Billing',
    items: [
      { id: 'billing', label: 'Sales / Billing', icon: ShoppingCart },
      { id: 'sales-register', label: 'Sales Register', icon: Receipt },
      { id: 'quotations', label: 'Quotations', icon: FileCheck2 },
      { id: 'sales-returns', label: 'Sales Returns', icon: RotateCcw },
      { id: 'credit-notes', label: 'Credit Notes', icon: FileMinus2 },
    ],
  },
  {
    label: 'Purchases',
    items: [
      { id: 'purchase', label: 'Purchase', icon: ShoppingBag },
      { id: 'purchase-register', label: 'Purchase Register', icon: FileSpreadsheet },
      { id: 'purchase-returns', label: 'Purchase Returns', icon: Undo2 },
      { id: 'debit-notes', label: 'Debit Notes', icon: FilePlus2 },
    ],
  },
  {
    label: 'Catalog & Inventory',
    items: [
      { id: 'products', label: 'Products', icon: Package },
      { id: 'categories', label: 'Categories', icon: FolderTree },
      { id: 'brands', label: 'Brands', icon: Tag },
      { id: 'units', label: 'Units', icon: Ruler },
      { id: 'inventory', label: 'Inventory', icon: Boxes },
      { id: 'stock-adjustment', label: 'Stock Adjustment', icon: ClipboardCheck },
    ],
  },
  {
    label: 'Parties & Accounts',
    items: [
      { id: 'customers', label: 'Customers', icon: UserCheck },
      { id: 'suppliers', label: 'Suppliers', icon: Truck },
      { id: 'cash-bank', label: 'Cash & Bank', icon: Landmark },
      { id: 'expenses', label: 'Expenses', icon: Wallet },
      { id: 'day-book', label: 'Day Book', icon: BookOpen },
    ],
  },
  {
    label: 'Reports & Admin',
    items: [
      { id: 'reports', label: 'Reports & Analytics', icon: BarChart3 },
      { id: 'staff-users', label: 'Staff & Users', icon: Users },
      { id: 'backup-restore', label: 'Backup & Restore', icon: DatabaseBackup },
      { id: 'printer-settings', label: 'Printer & Invoice Settings', icon: Printer },
      { id: 'business-settings', label: 'Business Settings', icon: Settings },
    ],
  },
];

const MODULE_LABELS: Record<NavModuleId, { section: string; label: string }> = Object.fromEntries(
  NAV_GROUPS.flatMap((g) => g.items.map((item) => [item.id, { section: g.label, label: item.label }]))
) as Record<NavModuleId, { section: string; label: string }>;

export function AppShell({ children }: { children: React.ReactNode }) {
  const {
    session,
    activeBusiness,
    businesses,
    branches,
    customLogoDataUri,
    defaultLogoDataUri,
    currentModule,
    navigate,
    datePreset,
    dateFrom,
    dateTo,
    setDateRange,
    triggerRefresh,
    lockApp,
    logout,
    switchBusiness,
    notify,
  } = useApp();

  const [collapsed, setCollapsed] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<{
    products: Array<{ id: number; name: string; sku: string; selling_price_paise: number; current_stock_milli: number }>;
    customers: Array<{ id: number; name: string; phone: string; current_balance_paise: number }>;
    sales: Array<{ id: number; invoice_number: string; customer_name: string; total_paise: number }>;
    purchases: Array<{ id: number; purchase_number: string; supplier_name: string; total_paise: number }>;
  } | null>(null);

  const [alertsOpen, setAlertsOpen] = useState(false);
  const [customRangeOpen, setCustomRangeOpen] = useState(false);
  const [alerts, setAlerts] = useState<{ lowStock: number; outOfStock: number; lastBackup: string | null }>({
    lowStock: 0,
    outOfStock: 0,
    lastBackup: null,
  });
  const [helpOpen, setHelpOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  const searchInputRef = useRef<HTMLInputElement>(null);

  const loadAlerts = async () => {
    try {
      const [metrics, bkp] = await Promise.all([
        api.getDashboardMetrics<{ cards: { lowStockProducts: number; outOfStockProducts: number } }>(dateFrom, dateTo),
        api.getBackupStatus<{ status: { lastVerifiedBackup: { createdAt: string } | null } }>(),
      ]);
      setAlerts({
        lowStock: metrics.cards.lowStockProducts,
        outOfStock: metrics.cards.outOfStockProducts,
        lastBackup: bkp.status.lastVerifiedBackup?.createdAt ?? null,
      });
    } catch {
      // ignore alert load errors
    }
  };

  useEffect(() => {
    loadAlerts();
  }, [currentModule]);

  // Global keyboard shortcuts (Section 27)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      const target = e.target as HTMLElement | null;
      const inDialog = Boolean(target?.closest('dialog'));

      if (e.key === 'F1') {
        e.preventDefault();
        setHelpOpen(true);
      } else if (e.key === 'F2') {
        e.preventDefault();
        navigate('billing');
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === '1') {
        e.preventDefault();
        navigate('customers');
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === '2') {
        e.preventDefault();
        navigate('purchase');
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === '3') {
        e.preventDefault();
        navigate('quotations');
      } else if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === '4') {
        e.preventDefault();
        navigate('products');
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        const newButton = Array.from(document.querySelectorAll<HTMLElement>('main button')).find((button) => {
          const rect = button.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0 && /^(add|new|create)\b/i.test(button.textContent?.trim() || '');
        });
        newButton?.click();
      } else if (e.key === 'F5') {
        e.preventDefault();
        triggerRefresh();
        notify('info', 'Refreshed', 'View updated from SQLite database.');
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && currentModule !== 'billing') {
        e.preventDefault();
        const saveButton = Array.from(document.querySelectorAll<HTMLButtonElement>('main button[type="submit"], dialog button[type="submit"]')).find((button) => {
          const rect = button.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0 && !button.disabled;
        });
        saveButton?.click();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p' && currentModule !== 'billing') {
        e.preventDefault();
        const printButton = Array.from(document.querySelectorAll<HTMLElement>('main button')).find((button) => {
          const rect = button.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0 && /\b(print|test print)\b/i.test(button.textContent?.trim() || '');
        });
        if (printButton) printButton.click();
        else window.print();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setSearchOpen(true);
        setTimeout(() => searchInputRef.current?.focus(), 40);
      } else if (e.key === 'Escape' && !inDialog) {
        setSearchOpen(false);
        setAlertsOpen(false);
        setProfileOpen(false);
        setCustomRangeOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [navigate, triggerRefresh, notify, currentModule]);

  useEffect(() => {
    if (!searchOpen) return;
    const t = setTimeout(async () => {
      if (!searchQuery.trim()) {
        setSearchResults(null);
        return;
      }
      try {
        const res = await api.globalSearch<typeof searchResults>(searchQuery);
        setSearchResults(res);
      } catch {
        // ignore
      }
    }, 200);
    return () => clearTimeout(t);
  }, [searchQuery, searchOpen]);

  const logoSrc = customLogoDataUri || defaultLogoDataUri;
  const alertCount = alerts.lowStock + alerts.outOfStock + (!alerts.lastBackup ? 1 : 0);
  const meta = MODULE_LABELS[currentModule] || { section: 'Workspace', label: currentModule };

  return (
    <div className="min-h-screen flex bg-[#FFFFFF] text-[#111111]">
      <a href="#main-content" className="skip-link visually-hidden">
        Skip to main content
      </a>

      {/* Collapsible Sidebar */}
      <aside
        className={`shrink-0 border-r border-[#E5E7EB] bg-[#FFFFFF] flex flex-col transition-all ${
          collapsed ? 'w-17' : 'w-63'
        }`}
      >
        <div className="h-16 px-3 border-b border-[#E5E7EB] flex items-center justify-between gap-2 shrink-0">
          {!collapsed && (
            <button
              type="button"
              onClick={() => navigate('dashboard')}
              className="flex items-center gap-2.5 min-w-0 bg-transparent border-0 p-0 text-start cursor-pointer"
            >
              {logoSrc && (
                <img src={logoSrc} alt="OnClick" className="w-12 h-12 object-contain shrink-0" />
              )}
              <div className="min-w-0">
                <div className="text-xs font-bold text-[#111111] truncate-line">
                  {activeBusiness?.name || 'OnClick'}
                </div>
                <div className="text-[11px] text-[#6B7280] truncate-line">OnClick</div>
              </div>
            </button>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            aria-expanded={!collapsed}
            className="p-2 rounded hover:bg-[#F3F4F6] text-[#111111] cursor-pointer shrink-0"
          >
            <Menu className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        <nav aria-label="Primary" className="flex-1 overflow-y-auto scroll-pane p-2">
          {NAV_GROUPS.map((group) => (
            <div key={group.label} className="mb-3">
              {!collapsed && (
                <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-[#6B7280]">
                  {group.label}
                </div>
              )}
              <ul className="list-none m-0 p-0 flex flex-col gap-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = currentModule === item.id;
                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        onClick={() => navigate(item.id)}
                        aria-current={active ? 'page' : undefined}
                        title={collapsed ? item.label : undefined}
                        className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-md text-xs font-medium cursor-pointer text-start transition-colors ${
                          active
                            ? 'bg-[#F3F4F6] text-[#111111] font-semibold'
                            : 'bg-transparent text-[#6B7280] hover:bg-[#F9FAFB] hover:text-[#111111]'
                        }`}
                      >
                        <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                        {!collapsed && <span className="truncate-line">{item.label}</span>}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

      </aside>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col h-screen">
        {/* Top Navigation Bar */}
        <header className="h-16 px-4 xl:px-5 border-b border-[#E5E7EB] bg-[#FFFFFF] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <nav aria-label="Breadcrumb" className="text-xs text-[#6B7280] flex items-center gap-1.5 truncate-line">
              <span>{meta.section}</span>
              <span aria-hidden="true">/</span>
              <span className="font-semibold text-[#111111]">{meta.label}</span>
            </nav>
          </div>

          <div className="flex items-center gap-2 justify-end">
            {/* Global Search Trigger */}
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setSearchOpen(true);
                setTimeout(() => searchInputRef.current?.focus(), 40);
              }}
              className="border-[#E5E7EB]! text-[#6B7280] font-normal"
            >
              <Search className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden md:inline">Global Search (Ctrl+F)</span>
            </Button>

            {/* Date Selector */}
            <div className="relative flex items-center">
              <label htmlFor="global-date-preset" className="visually-hidden">
                Date range filter
              </label>
              <div className="flex items-center rounded-md border border-[#E5E7EB] bg-[#FFFFFF]">
                <span className="px-2 text-[#6B7280]">
                  <CalendarDays className="w-3.5 h-3.5" aria-hidden="true" />
                </span>
                <select
                  id="global-date-preset"
                  value={datePreset}
                  onChange={(e) => {
                    const preset = e.target.value as DatePreset;
                    if (preset === 'custom') {
                      setDateRange('custom', dateFrom, dateTo);
                      setCustomRangeOpen(true);
                    } else {
                      setCustomRangeOpen(false);
                      setDateRange(preset);
                    }
                  }}
                  className="h-8 min-w-30 border-0 border-l border-[#E5E7EB] bg-[#FFFFFF] px-2 text-xs font-medium text-[#111111] outline-none"
                >
                  <option value="today">Today</option>
                  <option value="yesterday">Yesterday</option>
                  <option value="last7">Last 7 Days</option>
                  <option value="last30">Last 30 Days</option>
                  <option value="this_month">This Month</option>
                  <option value="last_month">Last Month</option>
                  <option value="custom">Custom Range</option>
                </select>
              </div>
              {customRangeOpen && (
                <div className="absolute right-0 top-10 z-50 w-80 rounded-lg border border-[#E5E7EB] bg-[#FFFFFF] p-4 shadow-lg">
                  <div className="mb-3 flex items-start justify-between gap-3">
                    <div>
                      <div className="text-sm font-semibold text-[#111111]">Custom date range</div>
                      <div className="mt-0.5 text-[11px] text-[#6B7280]">Choose the start and end dates</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setCustomRangeOpen(false)}
                      className="rounded p-1 text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#111111]"
                      aria-label="Close custom date range"
                    >
                      ×
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="flex flex-col gap-1 text-xs font-medium text-[#111111]" htmlFor="global-date-from">
                      From
                      <input
                        id="global-date-from"
                        type="date"
                        value={dateFrom}
                        onChange={(e) => setDateRange('custom', e.target.value, dateTo)}
                        className="h-9.5 rounded-md border border-[#767676] px-2 text-xs"
                      />
                    </label>
                    <label className="flex flex-col gap-1 text-xs font-medium text-[#111111]" htmlFor="global-date-to">
                      To
                      <input
                        id="global-date-to"
                        type="date"
                        value={dateTo}
                        onChange={(e) => setDateRange('custom', dateFrom, e.target.value)}
                        className="h-9.5 rounded-md border border-[#767676] px-2 text-xs"
                      />
                    </label>
                  </div>
                  <Button
                    size="sm"
                    className="mt-4 w-full"
                    onClick={() => setCustomRangeOpen(false)}
                  >
                    Apply Range
                  </Button>
                </div>
              )}
            </div>

            {/* Business / Branch Switcher */}
            {businesses.length > 0 && activeBusiness && (
              <div className="hidden lg:flex items-center gap-1 border border-[#E5E7EB] rounded-md px-2 min-h-8 bg-[#F9FAFB]">
                <Building2 className="w-3.5 h-3.5 text-[#6B7280]" aria-hidden="true" />
                <select
                  aria-label="Switch Business"
                  value={activeBusiness.id}
                  onChange={(e) => switchBusiness(Number(e.target.value))}
                  className="bg-transparent text-xs font-medium text-[#111111] border-0 cursor-pointer"
                >
                  {businesses.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name}
                    </option>
                  ))}
                </select>
                {branches.length > 1 && (
                  <select
                    aria-label="Switch Branch"
                    value={session?.branchId ?? activeBusiness.activeBranchId}
                    onChange={(e) => switchBusiness(activeBusiness.id, Number(e.target.value))}
                    className="bg-transparent text-xs text-[#6B7280] border-0 border-l border-[#E5E7EB] pl-1 cursor-pointer"
                  >
                    {branches.map((br) => (
                      <option key={br.id} value={br.id}>
                        {br.name}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}

            {/* Quick POS Button */}
            <Button size="sm" onClick={() => navigate('billing')}>
              <CreditCard className="w-3.5 h-3.5" aria-hidden="true" />
              <span>New Bill (F2)</span>
            </Button>

            {/* Notifications */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setAlertsOpen((v) => !v);
                  setProfileOpen(false);
                }}
                aria-label={`Notifications (${alertCount})`}
                aria-expanded={alertsOpen}
                className="relative min-w-8.5 min-h-8.5 inline-flex items-center justify-center rounded-md border border-[#E5E7EB] hover:bg-[#F3F4F6] cursor-pointer"
              >
                <Bell className="w-4 h-4" aria-hidden="true" />
                {alertCount > 0 && (
                  <span className="absolute -top-1 -right-1 px-1 min-w-4 h-4 rounded-full bg-[#111111] text-[#FFFFFF] text-[10px] font-bold flex items-center justify-center">
                    {alertCount}
                  </span>
                )}
              </button>
              {alertsOpen && (
                <div className="absolute right-0 mt-1 w-72 bg-[#FFFFFF] border border-[#E5E7EB] rounded-lg shadow-lg p-3 z-40">
                  <div className="text-xs font-semibold text-[#111111] mb-2">System &amp; Stock Alerts</div>
                  <div className="flex flex-col gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setAlertsOpen(false);
                        navigate('inventory', { stockFilter: 'out' });
                      }}
                      className="p-2 rounded border border-[#E5E7EB] hover:bg-[#F9FAFB] text-start cursor-pointer"
                    >
                      <strong>{alerts.outOfStock}</strong> Out of Stock Products
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAlertsOpen(false);
                        navigate('inventory', { stockFilter: 'low' });
                      }}
                      className="p-2 rounded border border-[#E5E7EB] hover:bg-[#F9FAFB] text-start cursor-pointer"
                    >
                      <strong>{alerts.lowStock}</strong> Low Stock Products
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setAlertsOpen(false);
                        navigate('backup-restore');
                      }}
                      className="p-2 rounded border border-[#E5E7EB] hover:bg-[#F9FAFB] text-start cursor-pointer"
                    >
                      {alerts.lastBackup
                        ? 'Backup verified and up to date'
                        : 'Warning: No verified manual/daily backup yet'}
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Shortcuts / Help */}
            <button
              type="button"
              onClick={() => setHelpOpen(true)}
              aria-label="Keyboard Shortcuts and Help (F1)"
              className="min-w-8.5 min-h-8.5 inline-flex items-center justify-center rounded-md border border-[#E5E7EB] hover:bg-[#F3F4F6] cursor-pointer"
            >
              <HelpCircle className="w-4 h-4" aria-hidden="true" />
            </button>

            {/* User Profile Dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => {
                  setProfileOpen((v) => !v);
                  setAlertsOpen(false);
                }}
                aria-expanded={profileOpen}
                className="min-h-8.5 px-2.5 rounded-md border border-[#E5E7EB] hover:bg-[#F3F4F6] flex items-center gap-2 text-xs cursor-pointer"
              >
                <span className="w-5 h-5 rounded-full bg-[#111111] text-[#FFFFFF] text-[10px] font-bold flex items-center justify-center">
                  {session?.fullName?.slice(0, 1).toUpperCase() || 'U'}
                </span>
                <span className="hidden sm:inline font-medium text-[#111111]">{session?.fullName}</span>
              </button>
              {profileOpen && (
                <div className="absolute right-0 mt-1 w-60 bg-[#FFFFFF] border border-[#E5E7EB] rounded-lg shadow-lg p-3 z-40 flex flex-col gap-2">
                  <div className="pb-2 border-b border-[#E5E7EB]">
                    <div className="text-xs font-semibold text-[#111111]">{session?.fullName}</div>
                    <div className="text-[11px] text-[#6B7280]">
                      @{session?.username} • {session?.roleDisplayName}
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setProfileOpen(false);
                      lockApp();
                    }}
                    className="w-full justify-start"
                  >
                    <Lock className="w-3.5 h-3.5" aria-hidden="true" /> Lock Screen (PIN)
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => {
                      setProfileOpen(false);
                      logout();
                    }}
                    className="w-full justify-start"
                  >
                    <LogOut className="w-3.5 h-3.5" aria-hidden="true" /> Sign Out
                  </Button>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Main View */}
        <main id="main-content" tabIndex={-1} className="flex-1 overflow-y-auto p-5 bg-[#FFFFFF]">
          {children}
        </main>
      </div>

      {/* Global Search Dialog */}
      <ModalDialog open={searchOpen} onClose={() => setSearchOpen(false)} title="Global Search (Ctrl + F)">
        <div className="flex flex-col gap-4">
          <input
            ref={searchInputRef}
            type="search"
            className={inputClass}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search products, SKU, barcode, customers, invoices, purchases..."
            autoFocus
          />
          {searchResults && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div>
                <h2 className="text-xs font-semibold uppercase text-[#6B7280] m-0 mb-2">Products</h2>
                {searchResults.products.length === 0 ? (
                  <p className="text-[#6B7280] m-0">No matching products</p>
                ) : (
                  <ul className="list-none m-0 p-0 flex flex-col gap-1">
                    {searchResults.products.map((p) => (
                      <li key={p.id}>
                        <button
                          type="button"
                          onClick={() => {
                            setSearchOpen(false);
                            navigate('products', { productId: p.id });
                          }}
                          className="w-full text-start p-2 rounded border border-[#E5E7EB] hover:bg-[#F3F4F6] flex justify-between cursor-pointer"
                        >
                          <span className="font-medium truncate-line">{p.name}</span>
                          <span className="tabular-nums">{formatCurrency(p.selling_price_paise)}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div>
                <h2 className="text-xs font-semibold uppercase text-[#6B7280] m-0 mb-2">Customers</h2>
                {searchResults.customers.length === 0 ? (
                  <p className="text-[#6B7280] m-0">No matching customers</p>
                ) : (
                  <ul className="list-none m-0 p-0 flex flex-col gap-1">
                    {searchResults.customers.map((c) => (
                      <li key={c.id}>
                        <button
                          type="button"
                          onClick={() => {
                            setSearchOpen(false);
                            navigate('customers', { customerId: c.id });
                          }}
                          className="w-full text-start p-2 rounded border border-[#E5E7EB] hover:bg-[#F3F4F6] flex justify-between cursor-pointer"
                        >
                          <span className="font-medium">{c.name}</span>
                          <span className="text-[#6B7280]">{c.phone}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div>
                <h2 className="text-xs font-semibold uppercase text-[#6B7280] m-0 mb-2">Sales Invoices</h2>
                {searchResults.sales.length === 0 ? (
                  <p className="text-[#6B7280] m-0">No matching invoices</p>
                ) : (
                  <ul className="list-none m-0 p-0 flex flex-col gap-1">
                    {searchResults.sales.map((s) => (
                      <li key={s.id}>
                        <button
                          type="button"
                          onClick={() => {
                            setSearchOpen(false);
                            navigate('sales-register', { saleId: s.id });
                          }}
                          className="w-full text-start p-2 rounded border border-[#E5E7EB] hover:bg-[#F3F4F6] flex justify-between cursor-pointer"
                        >
                          <span className="font-medium">{s.invoice_number} — {s.customer_name}</span>
                          <span className="tabular-nums">{formatCurrency(s.total_paise)}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div>
                <h2 className="text-xs font-semibold uppercase text-[#6B7280] m-0 mb-2">Purchases</h2>
                {searchResults.purchases.length === 0 ? (
                  <p className="text-[#6B7280] m-0">No matching purchases</p>
                ) : (
                  <ul className="list-none m-0 p-0 flex flex-col gap-1">
                    {searchResults.purchases.map((p) => (
                      <li key={p.id}>
                        <button
                          type="button"
                          onClick={() => {
                            setSearchOpen(false);
                            navigate('purchase-register', { purchaseId: p.id });
                          }}
                          className="w-full text-start p-2 rounded border border-[#E5E7EB] hover:bg-[#F3F4F6] flex justify-between cursor-pointer"
                        >
                          <span className="font-medium">{p.purchase_number} — {p.supplier_name}</span>
                          <span className="tabular-nums">{formatCurrency(p.total_paise)}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}
        </div>
      </ModalDialog>

      {/* Keyboard Shortcuts Reference Modal (F1) */}
      <ModalDialog open={helpOpen} onClose={() => setHelpOpen(false)} title="Keyboard Shortcuts & Quick Help">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
          {[
            ['F1', 'Open Help & Keyboard Shortcuts'],
            ['F2', 'Open New Bill (POS Billing)'],
            ['Ctrl + Shift + 1', 'Customers'],
            ['Ctrl + Shift + 2', 'Purchase'],
            ['Ctrl + Shift + 3', 'Quotations'],
            ['Ctrl + Shift + 4', 'Products'],
            ['F3', 'Focus Product Search / Barcode'],
            ['F4', 'Focus Customer Search in Billing'],
            ['F5', 'Refresh Current Screen'],
            ['F8', 'Hold Current Bill'],
            ['F9', 'Complete Payment & Save Sale'],
            ['F10', 'Print Last / Current Invoice'],
            ['Ctrl + N', 'Create New Record'],
            ['Ctrl + S', 'Save Active Form'],
            ['Ctrl + P', 'Print Document'],
            ['Ctrl + F', 'Global Search'],
            ['Esc', 'Close Active Dialog'],
          ].map(([key, desc]) => (
            <div key={key} className="flex items-center justify-between p-2 border border-[#E5E7EB] rounded">
              <span className="text-[#111111]">{desc}</span>
              <kbd className="px-2 py-0.5 bg-[#F3F4F6] border border-[#E5E7EB] rounded font-mono text-[11px] font-semibold">
                {key}
              </kbd>
            </div>
          ))}
        </div>
        <div className="mt-4 p-3 rounded border border-[#E5E7EB] bg-[#F9FAFB] text-xs text-[#6B7280]">
          <strong>OnClick v1.0.0:</strong> 100% offline-first billing and inventory platform. Local storage alone cannot protect against disk hardware failure or device loss — always maintain verified external backups from <strong>Backup &amp; Restore</strong>.
        </div>
      </ModalDialog>
    </div>
  );
}
