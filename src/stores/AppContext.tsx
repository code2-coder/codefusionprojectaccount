import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api } from '../services/api';
import type { BranchInfo, BusinessProfile, DocumentTemplateRecord, PermissionCode, UserSession } from '@shared/types';
import { toISTDateString } from '@shared/calculations';
import { Button, ModalDialog } from '../components/UiPrimitives';

export type NavModuleId =
  | 'dashboard'
  | 'billing'
  | 'sales-register'
  | 'quotations'
  | 'sales-returns'
  | 'credit-notes'
  | 'purchase'
  | 'purchase-register'
  | 'purchase-returns'
  | 'debit-notes'
  | 'products'
  | 'categories'
  | 'brands'
  | 'units'
  | 'inventory'
  | 'stock-adjustment'
  | 'customers'
  | 'suppliers'
  | 'cash-bank'
  | 'expenses'
  | 'day-book'
  | 'reports'
  | 'staff-users'
  | 'backup-restore'
  | 'printer-settings'
  | 'business-settings';

export type DatePreset = 'today' | 'yesterday' | 'last7' | 'last30' | 'this_month' | 'last_month' | 'custom';

export interface ToastItem {
  id: string;
  tone: 'success' | 'error' | 'info';
  title: string;
  message?: string;
}

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
}

interface NavPayload {
  saleId?: number;
  editDraftSaleId?: number;
  replaceCompletedSaleId?: number;
  purchaseId?: number;
  quotationId?: number;
  heldBillId?: number;
  customerId?: number;
  supplierId?: number;
  productId?: number;
  newProductBarcode?: string;
  stockFilter?: 'all' | 'low' | 'out';
}

interface AppContextValue {
  loading: boolean;
  appVersion: string;
  setupComplete: boolean;
  createAccountOpen: boolean;
  openCreateAccount: () => void;
  closeCreateAccount: () => void;
  session: UserSession | null;
  activeBusiness: BusinessProfile | null;
  defaultPrintableTemplate: DocumentTemplateRecord | null;
  businesses: Array<{ id: number; name: string; code: string }>;
  branches: BranchInfo[];
  defaultLogoDataUri: string;
  customLogoDataUri: string;
  defaultBackupDir: string;
  currentModule: NavModuleId;
  navPayload: NavPayload | null;
  navigate: (moduleId: NavModuleId, payload?: NavPayload | null) => void;
  datePreset: DatePreset;
  dateFrom: string;
  dateTo: string;
  setDateRange: (preset: DatePreset, customFrom?: string, customTo?: string) => void;
  refreshTick: number;
  triggerRefresh: () => void;
  isLocked: boolean;
  lockApp: () => void;
  unlockApp: () => void;
  can: (...permissions: PermissionCode[]) => boolean;
  notify: (tone: ToastItem['tone'], title: string, message?: string) => void;
  confirm: (opts: ConfirmOptions) => Promise<boolean>;
  reloadBootstrap: () => Promise<void>;
  setSessionDirect: (session: UserSession | null) => void;
  logout: () => Promise<void>;
  switchBusiness: (businessId: number, branchId?: number) => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

function computePresetRange(preset: DatePreset, customFrom?: string, customTo?: string): { from: string; to: string } {
  const now = new Date();
  const today = toISTDateString(now);

  const shiftDays = (days: number) => {
    const d = new Date(now.getTime() + days * 86400000);
    return toISTDateString(d);
  };

  switch (preset) {
    case 'today':
      return { from: today, to: today };
    case 'yesterday': {
      const y = shiftDays(-1);
      return { from: y, to: y };
    }
    case 'last7':
      return { from: shiftDays(-6), to: today };
    case 'last30':
      return { from: shiftDays(-29), to: today };
    case 'this_month':
      return { from: `${today.slice(0, 7)}-01`, to: today };
    case 'last_month': {
      const [yStr, mStr] = today.split('-');
      const y = Number(yStr);
      const m = Number(mStr);
      const prevYear = m === 1 ? y - 1 : y;
      const prevMonth = m === 1 ? 12 : m - 1;
      const lastDay = new Date(prevYear, prevMonth, 0).getDate();
      const mm = String(prevMonth).padStart(2, '0');
      return {
        from: `${prevYear}-${mm}-01`,
        to: `${prevYear}-${mm}-${String(lastDay).padStart(2, '0')}`,
      };
    }
    case 'custom':
      return { from: customFrom || today, to: customTo || today };
  }
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [appVersion, setAppVersion] = useState('1.0.0');
  const [setupComplete, setSetupComplete] = useState(false);
  const [createAccountOpen, setCreateAccountOpen] = useState(false);
  const [session, setSession] = useState<UserSession | null>(null);
  const [activeBusiness, setActiveBusiness] = useState<BusinessProfile | null>(null);
  const [defaultPrintableTemplate, setDefaultPrintableTemplate] = useState<DocumentTemplateRecord | null>(null);
  const [businesses, setBusinesses] = useState<Array<{ id: number; name: string; code: string }>>([]);
  const [branches, setBranches] = useState<BranchInfo[]>([]);
  const [defaultLogoDataUri, setDefaultLogoDataUri] = useState('');
  const [customLogoDataUri, setCustomLogoDataUri] = useState('');
  const [defaultBackupDir, setDefaultBackupDir] = useState('');

  const [currentModule, setCurrentModule] = useState<NavModuleId>('dashboard');
  const [navPayload, setNavPayload] = useState<NavPayload | null>(null);
  const [datePreset, setDatePreset] = useState<DatePreset>('this_month');
  const initialRange = useMemo(() => computePresetRange('this_month'), []);
  const [dateFrom, setDateFrom] = useState(initialRange.from);
  const [dateTo, setDateTo] = useState(initialRange.to);
  const [refreshTick, setRefreshTick] = useState(0);
  const [isLocked, setIsLocked] = useState(false);

  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [confirmState, setConfirmState] = useState<{
    opts: ConfirmOptions;
    resolve: (ok: boolean) => void;
  } | null>(null);

  const notify = useCallback((tone: ToastItem['tone'], title: string, message?: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, tone, title, message }]);
    if (tone !== 'error') {
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4500);
    }
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const confirm = useCallback((opts: ConfirmOptions): Promise<boolean> => {
    return new Promise((resolve) => {
      setConfirmState({ opts, resolve });
    });
  }, []);

  const reloadBootstrap = useCallback(async () => {
    try {
      const state = await api.bootstrapState<{
        appVersion: string;
        setupComplete: boolean;
        session: UserSession | null;
        activeBusiness: BusinessProfile | null;
        defaultPrintableTemplate: DocumentTemplateRecord | null;
        businesses: Array<{ id: number; name: string; code: string }>;
        branches: BranchInfo[];
        defaultLogoDataUri: string;
        customLogoDataUri: string;
        defaultBackupDir: string;
      }>();
      setAppVersion(state.appVersion);
      setSetupComplete(state.setupComplete);
      setSession(state.session);
      setActiveBusiness(state.activeBusiness);
      setDefaultPrintableTemplate(state.defaultPrintableTemplate || null);
      setBusinesses(state.businesses || []);
      setBranches(state.branches || []);
      setDefaultLogoDataUri(state.defaultLogoDataUri || '');
      setCustomLogoDataUri(state.customLogoDataUri || state.defaultLogoDataUri || '');
      setDefaultBackupDir(state.defaultBackupDir || '');
    } catch (err) {
      notify('error', 'Startup Error', err instanceof Error ? err.message : 'Unable to initialize application.');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    reloadBootstrap();
  }, [reloadBootstrap]);

  // Inactivity auto-lock timer
  useEffect(() => {
    if (!session || !activeBusiness || activeBusiness.autoLockMinutes <= 0 || isLocked) return;
    const timeoutMs = activeBusiness.autoLockMinutes * 60 * 1000;
    let timer: number | undefined;

    const resetTimer = () => {
      if (timer) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        setIsLocked(true);
      }, timeoutMs);
    };

    const events = ['mousemove', 'keydown', 'mousedown', 'touchstart'];
    events.forEach((ev) => window.addEventListener(ev, resetTimer, { passive: true }));
    resetTimer();

    return () => {
      if (timer) window.clearTimeout(timer);
      events.forEach((ev) => window.removeEventListener(ev, resetTimer));
    };
  }, [session, activeBusiness, isLocked]);

  const navigate = useCallback((moduleId: NavModuleId, payload: NavPayload | null = null) => {
    setCurrentModule(moduleId);
    setNavPayload(payload);
  }, []);

  const setDateRange = useCallback((preset: DatePreset, customFrom?: string, customTo?: string) => {
    setDatePreset(preset);
    const range = computePresetRange(preset, customFrom, customTo);
    setDateFrom(range.from);
    setDateTo(range.to);
  }, []);

  const triggerRefresh = useCallback(() => {
    setRefreshTick((t) => t + 1);
  }, []);

  const can = useCallback(
    (...permissions: PermissionCode[]) => {
      if (!session) return false;
      if (session.isOwner) return true;
      return permissions.some((p) => session.permissions.includes(p));
    },
    [session]
  );

  const logout = useCallback(async () => {
    await api.logout();
    setSession(null);
    setIsLocked(false);
    setCurrentModule('dashboard');
  }, []);

  const openCreateAccount = useCallback(() => {
    setCreateAccountOpen(true);
  }, []);

  const closeCreateAccount = useCallback(() => {
    setCreateAccountOpen(false);
  }, []);

  const switchBusiness = useCallback(
    async (businessId: number, branchId?: number) => {
      const res = await api.switchBusiness<{
        business: BusinessProfile;
        branches: BranchInfo[];
        session: UserSession;
      }>(businessId, branchId);
      setActiveBusiness(res.business);
      setBranches(res.branches);
      setSession(res.session);
      await reloadBootstrap();
      triggerRefresh();
      notify('info', 'Business Switched', `Active workspace: ${res.business.name}`);
    },
    [notify, reloadBootstrap, triggerRefresh]
  );

  const value: AppContextValue = {
    loading,
    appVersion,
    setupComplete,
    createAccountOpen,
    openCreateAccount,
    closeCreateAccount,
    session,
    activeBusiness,
    defaultPrintableTemplate,
    businesses,
    branches,
    defaultLogoDataUri,
    customLogoDataUri,
    defaultBackupDir,
    currentModule,
    navPayload,
    navigate,
    datePreset,
    dateFrom,
    dateTo,
    setDateRange,
    refreshTick,
    triggerRefresh,
    isLocked,
    lockApp: () => setIsLocked(true),
    unlockApp: () => setIsLocked(false),
    can,
    notify,
    confirm,
    reloadBootstrap,
    setSessionDirect: (s) => setSession(s),
    logout,
    switchBusiness,
  };

  return (
    <AppContext.Provider value={value}>
      {children}

      {/* Accessible Live Notification Stack */}
      <div
        role="region"
        aria-label="Notifications"
        aria-live="polite"
        className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 max-w-sm w-full pointer-events-none"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            role={toast.tone === 'error' ? 'alert' : 'status'}
            className={`pointer-events-auto bg-[#FFFFFF] border rounded-lg p-3 shadow-lg flex items-start justify-between gap-3 ${
              toast.tone === 'error'
                ? 'border-[#991B1B]'
                : toast.tone === 'success'
                  ? 'border-[#111111]'
                  : 'border-[#E5E7EB]'
            }`}
          >
            <div className="min-w-0">
              <div className={`text-xs font-semibold ${toast.tone === 'error' ? 'text-[#991B1B]' : 'text-[#111111]'}`}>
                {toast.title}
              </div>
              {toast.message && <div className="text-xs text-[#6B7280] mt-0.5 wrap-break-word">{toast.message}</div>}
            </div>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              aria-label="Close notification"
              className="text-[#6B7280] hover:text-[#111111] p-1 rounded cursor-pointer shrink-0"
            >
              ×
            </button>
          </div>
        ))}
      </div>

      {/* Global Confirmation Dialog */}
      <ModalDialog
        open={Boolean(confirmState)}
        onClose={() => {
          confirmState?.resolve(false);
          setConfirmState(null);
        }}
        title={confirmState?.opts.title ?? 'Confirm Action'}
        size="sm"
        footer={
          confirmState && (
            <>
              <Button
                variant="secondary"
                autoFocus
                onClick={() => {
                  confirmState.resolve(false);
                  setConfirmState(null);
                }}
              >
                {confirmState.opts.cancelLabel ?? 'Cancel'}
              </Button>
              <Button
                variant={confirmState.opts.destructive ? 'danger' : 'primary'}
                onClick={() => {
                  confirmState.resolve(true);
                  setConfirmState(null);
                }}
              >
                {confirmState.opts.confirmLabel ?? 'Confirm'}
              </Button>
            </>
          )
        }
      >
        <p className="text-sm text-[#111111] m-0 leading-relaxed">{confirmState?.opts.message}</p>
      </ModalDialog>
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
