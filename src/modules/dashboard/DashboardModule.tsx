import React, { useEffect, useState } from 'react';
import { api } from '../../services/api';
import { useApp } from '../../stores/AppContext';
import { formatCurrency, formatQuantity } from '@shared/calculations';
import {
  Package,
  Receipt,
  ShoppingBag,
  ShoppingCart,
  Truck,
  UserCheck,
  type LucideIcon,
} from 'lucide-react';
import type { NavModuleId } from '../../stores/AppContext';
import {
  Button,
  KpiCard,
  PageHeader,
  SimpleBarChart,
  SimpleHorizontalList,
} from '../../components/UiPrimitives';

const QUICK_SHORTCUTS: Array<{ label: string; module: NavModuleId; icon: LucideIcon; hint?: string }> = [
  { label: 'Sales / Billing', module: 'billing', icon: ShoppingCart, hint: 'F2' },
  { label: 'Sales Register', module: 'sales-register', icon: Receipt },
  { label: 'Purchase', module: 'purchase', icon: ShoppingBag },
  { label: 'Products', module: 'products', icon: Package, hint: 'Ctrl + Shift + 4' },
  { label: 'Customers', module: 'customers', icon: UserCheck, hint: 'Ctrl + Shift + 1' },
  { label: 'Suppliers', module: 'suppliers', icon: Truck },
];

interface DashboardData {
  cards: {
    todaySalesPaise: number;
    todayPurchasesPaise: number;
    todayCashCollectionPaise: number;
    todayExpensesPaise: number;
    totalReceivablesPaise: number;
    totalPayablesPaise: number;
    totalProducts: number;
    lowStockProducts: number;
    outOfStockProducts: number;
    totalCustomers: number;
    totalSuppliers: number;
    monthlyRevenuePaise: number;
    monthlyGrossProfitEstimatePaise: number;
    monthlyProfitEstimatePaise: number;
  };
  charts: {
    dailySalesChart: Array<{ date: string; sales_paise: number; count: number }>;
    monthlySalesChart: Array<{ month: string; sales_paise: number; purchases_paise: number }>;
    paymentMethodsChart: Array<{ method: string; total_paise: number; count: number }>;
    topProductsChart: Array<{ product_id: number; product_name: string; qty_milli: number; revenue_paise: number }>;
    topCategoriesChart: Array<{ category_name: string; revenue_paise: number }>;
    expensesOverviewChart: Array<{ category_name: string; total_paise: number }>;
    profitTrendChart: Array<{
      date: string;
      revenue_paise: number;
      gross_profit_paise: number;
      net_profit_estimate_paise: number;
    }>;
  };
}

export function DashboardModule() {
  const { activeBusiness, dateFrom, dateTo, refreshTick, navigate, notify } = useApp();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const currency = activeBusiness?.currency || 'INR';

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError('');
    api
      .getDashboardMetrics<DashboardData>(dateFrom, dateTo)
      .then((res) => {
        if (active) {
          setData(res);
        }
      })
      .catch((err) => {
        if (active) {
          setData(null);
          setLoadError(err instanceof Error ? err.message : 'Failed to query dashboard.');
          notify('error', 'Dashboard Load Error', err instanceof Error ? err.message : 'Failed to query dashboard.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [dateFrom, dateTo, refreshTick, activeBusiness?.id, notify]);

  const cards = data?.cards;
  const charts = data?.charts;

  return (
    <div className="flex flex-col gap-5" aria-busy={loading}>
      <PageHeader
        title="Business Dashboard"
        subtitle={`Real-time SQLite overview • Chart range: ${dateFrom} to ${dateTo} • Costing: Weighted Average Cost (Estimate)`}
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => navigate('purchase')}>
              New Purchase
            </Button>
            <Button size="sm" onClick={() => navigate('billing')}>
              New Cash Bill (F2)
            </Button>
          </>
        }
      />

      <section aria-label="Shop owner quick shortcuts">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-[#6B7280] m-0 mb-2.5">
          Quick Shortcuts
        </h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {QUICK_SHORTCUTS.map(({ label, module, icon: Icon, hint }) => (
            <button
              key={module}
              type="button"
              onClick={() => navigate(module)}
              className="cfp-card bg-[#FFFFFF] border border-[#E5E7EB] rounded-lg p-3 flex flex-col items-start gap-2 text-start hover:border-[#111111] transition-colors cursor-pointer"
            >
              <Icon className="w-4 h-4 text-[#6B7280]" aria-hidden="true" />
              <span className="text-xs font-semibold text-[#111111]">{label}</span>
              {hint && (
                <kbd className="text-[10px] font-mono text-[#6B7280]">{hint}</kbd>
              )}
            </button>
          ))}
        </div>
      </section>

      {loading && !data ? (
        <div className="p-10 text-center text-sm text-[#6B7280] border border-[#E5E7EB] rounded-lg">
          Querying SQLite database...
        </div>
      ) : loadError ? (
        <div role="alert" className="p-10 text-center text-sm text-[#991B1B] border border-[#991B1B] rounded-lg bg-[#FEF2F2]">
          Unable to load dashboard: {loadError}
        </div>
      ) : (
        <>
          {/* Primary Financial & Today Cards */}
          <section aria-label="Key Business Metrics">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[#6B7280] m-0 mb-2.5">
              Today &amp; Monthly Summary
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <KpiCard
                label="Today's Sales"
                value={formatCurrency(cards?.todaySalesPaise ?? 0, currency)}
                onClick={() => navigate('sales-register')}
              />
              <KpiCard
                label="Today's Purchases"
                value={formatCurrency(cards?.todayPurchasesPaise ?? 0, currency)}
                onClick={() => navigate('purchase-register')}
              />
              <KpiCard
                label="Today's Cash Collection"
                value={formatCurrency(cards?.todayCashCollectionPaise ?? 0, currency)}
                subtext="Actual receipts in cash/bank/UPI"
                onClick={() => navigate('cash-bank')}
              />
              <KpiCard
                label="Today's Expenses"
                value={formatCurrency(cards?.todayExpensesPaise ?? 0, currency)}
                onClick={() => navigate('expenses')}
              />
              <KpiCard
                label="Monthly Revenue"
                value={formatCurrency(cards?.monthlyRevenuePaise ?? 0, currency)}
                subtext="Completed sales net of returns"
              />
              <KpiCard
                label="Monthly Profit Estimate"
                value={formatCurrency(cards?.monthlyProfitEstimatePaise ?? 0, currency)}
                subtext={`Gross Est: ${formatCurrency(cards?.monthlyGrossProfitEstimatePaise ?? 0, currency)} (WAC)`}
                alert={(cards?.monthlyProfitEstimatePaise ?? 0) < 0}
                onClick={() => navigate('reports')}
              />
              <KpiCard
                label="Total Outstanding Receivables"
                value={formatCurrency(cards?.totalReceivablesPaise ?? 0, currency)}
                onClick={() => navigate('customers')}
              />
              <KpiCard
                label="Total Outstanding Payables"
                value={formatCurrency(cards?.totalPayablesPaise ?? 0, currency)}
                onClick={() => navigate('suppliers')}
              />
            </div>
          </section>

          {/* Catalog & Parties Cards */}
          <section aria-label="Catalog and Party Counts">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[#6B7280] m-0 mb-2.5">
              Catalog, Stock &amp; Parties
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
              <KpiCard
                label="Total Products"
                value={String(cards?.totalProducts ?? 0)}
                onClick={() => navigate('products')}
              />
              <KpiCard
                label="Low Stock Products"
                value={String(cards?.lowStockProducts ?? 0)}
                alert={(cards?.lowStockProducts ?? 0) > 0}
                onClick={() => navigate('inventory', { stockFilter: 'low' })}
              />
              <KpiCard
                label="Out of Stock Products"
                value={String(cards?.outOfStockProducts ?? 0)}
                alert={(cards?.outOfStockProducts ?? 0) > 0}
                onClick={() => navigate('inventory', { stockFilter: 'out' })}
              />
              <KpiCard
                label="Total Customers"
                value={String(cards?.totalCustomers ?? 0)}
                onClick={() => navigate('customers')}
              />
              <KpiCard
                label="Total Suppliers"
                value={String(cards?.totalSuppliers ?? 0)}
                onClick={() => navigate('suppliers')}
              />
            </div>
          </section>

          {/* 8 Real-Data Charts */}
          <section aria-label="Business Analytics Charts" className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <SimpleBarChart
              title="Daily Sales Chart"
              emptyText="No sales recorded in the selected period."
              items={(charts?.dailySalesChart ?? []).map((d) => ({
                label: d.date.slice(5),
                value: d.sales_paise,
              }))}
              formatVal={(v) => formatCurrency(v, currency)}
            />
            <SimpleBarChart
              title="Monthly Sales Chart"
              emptyText="No monthly sales recorded."
              items={(charts?.monthlySalesChart ?? []).map((m) => ({
                label: m.month,
                value: m.sales_paise,
              }))}
              formatVal={(v) => formatCurrency(v, currency)}
            />
            <SimpleBarChart
              title="Purchase vs Sales Chart (Monthly)"
              emptyText="No purchase or sales transactions recorded."
              items={(charts?.monthlySalesChart ?? []).map((m) => ({
                label: m.month,
                value: m.sales_paise,
                secondaryValue: m.purchases_paise,
                secondaryLabel: 'Purchases',
              }))}
              formatVal={(v) => formatCurrency(v, currency)}
            />
            <SimpleBarChart
              title="Estimated Profit Trend (Net Estimate vs Revenue)"
              emptyText="No profit trend data in the selected period."
              items={(charts?.profitTrendChart ?? []).map((p) => ({
                label: p.date.slice(5),
                value: p.revenue_paise,
                secondaryValue: Math.max(0, p.net_profit_estimate_paise),
                secondaryLabel: 'Net Profit Est.',
              }))}
              formatVal={(v) => formatCurrency(v, currency)}
            />
            <SimpleHorizontalList
              title="Payment Method Distribution"
              items={(charts?.paymentMethodsChart ?? []).map((pm) => ({
                label: pm.method.toUpperCase(),
                sub: `${pm.count} bills`,
                value: pm.total_paise,
              }))}
              formatVal={(v) => formatCurrency(v, currency)}
            />
            <SimpleHorizontalList
              title="Top-Selling Products"
              items={(charts?.topProductsChart ?? []).map((tp) => ({
                label: tp.product_name,
                sub: `${formatQuantity(tp.qty_milli)} sold`,
                value: tp.revenue_paise,
              }))}
              formatVal={(v) => formatCurrency(v, currency)}
            />
            <SimpleHorizontalList
              title="Best-Performing Categories"
              items={(charts?.topCategoriesChart ?? []).map((tc) => ({
                label: tc.category_name,
                value: tc.revenue_paise,
              }))}
              formatVal={(v) => formatCurrency(v, currency)}
            />
            <SimpleHorizontalList
              title="Expenses Overview"
              items={(charts?.expensesOverviewChart ?? []).map((ex) => ({
                label: ex.category_name,
                value: ex.total_paise,
              }))}
              formatVal={(v) => formatCurrency(v, currency)}
            />
          </section>
        </>
      )}
    </div>
  );
}
