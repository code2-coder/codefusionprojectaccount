import React, { useCallback, useEffect, useState } from 'react';
import { api } from '../../services/api';
import { useApp } from '../../stores/AppContext';
import { formatCurrency, formatDateTimeIST, formatQuantity, fromMilliUnits, fromPaise } from '@shared/calculations';
import {
  Button,
  Card,
  DataTable,
  Field,
  KpiCard,
  PageHeader,
  StatusBadge,
  type TableColumn,
  inputClass,
} from '../../components/UiPrimitives';
import type { ProductRecord } from '@shared/types';

export function InventoryModule() {
  const { activeBusiness, dateFrom, dateTo, navPayload, navigate, refreshTick, notify } = useApp();
  const [tab, setTab] = useState<'stock' | 'movements'>('stock');
  const [stockFilter, setStockFilter] = useState<'all' | 'low' | 'out'>(
    navPayload?.stockFilter === 'low' ? 'low' : navPayload?.stockFilter === 'out' ? 'out' : 'all'
  );
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [movements, setMovements] = useState<any[]>([]);
  const [movementType, setMovementType] = useState('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const currency = activeBusiness?.currency || 'INR';

  useEffect(() => {
    if (navPayload?.stockFilter) setStockFilter(navPayload.stockFilter);
  }, [navPayload]);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [prodRes, movRes] = await Promise.all([
        api.listProducts<{ items: ProductRecord[] }>({ search, stockFilter, limit: 300 }),
        api.listStockMovements<{ items: any[] }>({ movementType, dateFrom, dateTo, limit: 200 }),
      ]);
      setProducts(prodRes.items);
      setMovements(movRes.items);
    } catch (err) {
      notify('error', 'Inventory Load Error', err instanceof Error ? err.message : 'Unable to load inventory.');
    } finally {
      setLoading(false);
    }
  }, [search, stockFilter, movementType, dateFrom, dateTo, notify]);

  useEffect(() => {
    loadData();
  }, [loadData, refreshTick]);

  const totalCostValuation = products.reduce(
    (acc, p) => acc + (p.currentStockMilli > 0 ? Math.round((p.currentStockMilli * (p.avgCostPaise || p.purchasePricePaise)) / 1000) : 0),
    0
  );
  const totalRetailValuation = products.reduce(
    (acc, p) => acc + (p.currentStockMilli > 0 ? Math.round((p.currentStockMilli * p.sellingPricePaise) / 1000) : 0),
    0
  );
  const lowCount = products.filter((p) => p.currentStockMilli > 0 && p.currentStockMilli <= p.minStockMilli).length;
  const outCount = products.filter((p) => p.currentStockMilli <= 0).length;

  const stockCols: TableColumn<ProductRecord>[] = [
    { key: 'name', header: 'Product', sortable: true, sortValue: (r) => r.name, render: (r) => <strong>{r.name}</strong> },
    { key: 'sku', header: 'SKU / Barcode', render: (r) => [r.sku, r.barcode].filter(Boolean).join(' / ') || '—' },
    { key: 'current', header: 'Available Stock', align: 'right', sortable: true, sortValue: (r) => r.currentStockMilli, render: (r) => <strong>{formatQuantity(r.currentStockMilli)} {r.unitShortName || 'pcs'}</strong> },
    { key: 'min', header: 'Min Alert', align: 'right', render: (r) => `${formatQuantity(r.minStockMilli)} ${r.unitShortName || 'pcs'}` },
    { key: 'wac', header: 'Avg Cost (WAC)', align: 'right', render: (r) => formatCurrency(r.avgCostPaise || r.purchasePricePaise, currency) },
    {
      key: 'val',
      header: 'Stock Valuation',
      align: 'right',
      render: (r) => formatCurrency(Math.round((r.currentStockMilli * (r.avgCostPaise || r.purchasePricePaise)) / 1000), currency),
    },
    {
      key: 'state',
      header: 'Alert',
      render: (r) =>
        r.currentStockMilli <= 0 ? (
          <StatusBadge label="OUT OF STOCK" tone="danger" />
        ) : r.currentStockMilli <= r.minStockMilli ? (
          <StatusBadge label="LOW STOCK" tone="warn" />
        ) : (
          <StatusBadge label="HEALTHY" tone="solid" />
        ),
    },
  ];

  const movementCols: TableColumn<any>[] = [
    { key: 'created_at', header: 'Date & Time', render: (r) => <span className="text-xs text-[#6B7280]">{formatDateTimeIST(r.created_at)}</span> },
    { key: 'product_name', header: 'Product', render: (r) => <strong>{r.product_name}</strong> },
    { key: 'movement_type', header: 'Type', render: (r) => <StatusBadge label={String(r.movement_type).replace(/_/g, ' ').toUpperCase()} /> },
    { key: 'ref', header: 'Reference', render: (r) => r.reference_number || r.reference_type },
    {
      key: 'delta',
      header: 'Qty Change',
      align: 'right',
      render: (r) => (
        <span className={`font-semibold ${r.qty_delta_milli < 0 ? 'text-[#991B1B]' : 'text-[#111111]'}`}>
          {r.qty_delta_milli > 0 ? '+' : ''}
          {formatQuantity(r.qty_delta_milli)} {r.unit_short_name || ''}
        </span>
      ),
    },
    { key: 'bal', header: 'Balance After', align: 'right', render: (r) => `${formatQuantity(r.balance_after_milli)} ${r.unit_short_name || ''}` },
    { key: 'reason', header: 'Reason / Audit Note', render: (r) => <span className="text-xs text-[#6B7280]">{r.reason}</span> },
  ];

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Inventory & Auditable Stock Ledger"
        subtitle="Every inventory mutation records a traced stock_movements ledger entry"
        actions={
          <Button size="sm" onClick={() => navigate('stock-adjustment')}>
            New Stock Adjustment
          </Button>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiCard label="Stock Cost Valuation (WAC)" value={formatCurrency(totalCostValuation, currency)} />
        <KpiCard label="Potential Retail Value" value={formatCurrency(totalRetailValuation, currency)} />
        <KpiCard label="Low Stock Alerts" value={String(lowCount)} alert={lowCount > 0} onClick={() => setStockFilter('low')} />
        <KpiCard label="Out of Stock" value={String(outCount)} alert={outCount > 0} onClick={() => setStockFilter('out')} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-2">
          <Button variant={tab === 'stock' ? 'primary' : 'secondary'} size="sm" onClick={() => setTab('stock')}>
            Current Stock &amp; Valuation
          </Button>
          <Button variant={tab === 'movements' ? 'primary' : 'secondary'} size="sm" onClick={() => setTab('movements')}>
            Stock Movement Ledger ({movements.length})
          </Button>
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={async () => {
            const res = await api.exportSpreadsheet({
              format: 'xlsx',
              suggestedFilename: `inventory-stock-valuation.xlsx`,
              sheetName: 'Stock Valuation',
              columns: [
                { key: 'name', header: 'Product' },
                { key: 'sku', header: 'SKU' },
                { key: 'stock', header: 'Current Stock' },
                { key: 'avgCost', header: 'Weighted Avg Cost' },
                { key: 'valuation', header: 'Cost Valuation' },
              ],
              rows: products.map((p) => ({
                name: p.name,
                sku: p.sku,
                stock: fromMilliUnits(p.currentStockMilli),
                avgCost: fromPaise(p.avgCostPaise || p.purchasePricePaise),
                valuation: fromPaise(Math.round((p.currentStockMilli * (p.avgCostPaise || p.purchasePricePaise)) / 1000)),
              })),
            });
            if (res) notify('success', 'Exported', res.filePath);
          }}
        >
          Export Valuation Excel
        </Button>
      </div>

      {tab === 'stock' ? (
        <>
          <Card className="p-3">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <Field label="Search Inventory" htmlFor="inv-search" className="md:col-span-2">
                <input id="inv-search" type="search" className={inputClass} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Product name, SKU, barcode..." />
              </Field>
              <Field label="Alert Filter" htmlFor="inv-filter">
                <select id="inv-filter" className={inputClass} value={stockFilter} onChange={(e) => setStockFilter(e.target.value as any)}>
                  <option value="all">All Products</option>
                  <option value="low">Low Stock Only</option>
                  <option value="out">Out of Stock Only</option>
                </select>
              </Field>
            </div>
          </Card>
          <DataTable caption="Current Stock Valuation" columns={stockCols} rows={products} rowKey={(r) => r.id} loading={loading} />
        </>
      ) : (
        <>
          <Card className="p-3">
            <Field label="Filter by Movement Type" htmlFor="inv-mov-type">
              <select id="inv-mov-type" className={inputClass} value={movementType} onChange={(e) => setMovementType(e.target.value)}>
                <option value="all">All Movements</option>
                <option value="opening">Opening Stock</option>
                <option value="purchase">Purchases</option>
                <option value="sale">Sales</option>
                <option value="sale_void">Sale Voids</option>
                <option value="sales_return">Sales Returns</option>
                <option value="purchase_return">Purchase Returns</option>
                <option value="adjustment">Manual Adjustments</option>
                <option value="damaged">Damaged</option>
                <option value="wastage">Wastage</option>
                <option value="reconciliation">Physical Reconciliation</option>
              </select>
            </Field>
          </Card>
          <DataTable caption="Stock Movements Ledger" columns={movementCols} rows={movements} rowKey={(r) => r.id} loading={loading} />
        </>
      )}
    </div>
  );
}
