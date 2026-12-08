import React, { useCallback, useEffect, useState } from 'react';
import { Download, FileSpreadsheet, Printer } from 'lucide-react';
import { api } from '../../services/api';
import { useApp } from '../../stores/AppContext';
import { formatCurrency, formatDateTimeIST, formatQuantity, fromMilliUnits, fromPaise } from '@shared/calculations';
import { buildGenericDocumentHtml, getPrintPageOptions } from '../../utils/printTemplates';
import { Button, Card, DataTable, Field, PageHeader, type TableColumn, inputClass } from '../../components/UiPrimitives';

interface ReportSpec {
  id: string;
  group: 'Sales' | 'Purchases' | 'Inventory' | 'Financial';
  label: string;
}

const REPORT_CATALOG: ReportSpec[] = [
  { id: 'sales_daily', group: 'Sales', label: 'Daily Sales' },
  { id: 'sales_weekly', group: 'Sales', label: 'Weekly Sales' },
  { id: 'sales_monthly', group: 'Sales', label: 'Monthly Sales' },
  { id: 'sales_yearly', group: 'Sales', label: 'Yearly Sales' },
  { id: 'sales_by_customer', group: 'Sales', label: 'Customer-wise Sales' },
  { id: 'sales_by_product', group: 'Sales', label: 'Product-wise Sales' },
  { id: 'sales_by_category', group: 'Sales', label: 'Category-wise Sales' },
  { id: 'sales_cash', group: 'Sales', label: 'Cash Sales' },
  { id: 'sales_credit', group: 'Sales', label: 'Credit Sales' },
  { id: 'sales_returns', group: 'Sales', label: 'Sales Returns' },
  { id: 'sales_discounts', group: 'Sales', label: 'Discount Report' },
  { id: 'purchases_daily', group: 'Purchases', label: 'Daily Purchases' },
  { id: 'purchases_monthly', group: 'Purchases', label: 'Monthly Purchases' },
  { id: 'purchases_by_supplier', group: 'Purchases', label: 'Supplier-wise Purchases' },
  { id: 'purchases_by_product', group: 'Purchases', label: 'Product-wise Purchases' },
  { id: 'purchase_returns', group: 'Purchases', label: 'Purchase Returns' },
  { id: 'inventory_current', group: 'Inventory', label: 'Current Stock' },
  { id: 'inventory_low_stock', group: 'Inventory', label: 'Low Stock' },
  { id: 'inventory_out_of_stock', group: 'Inventory', label: 'Out of Stock' },
  { id: 'inventory_valuation', group: 'Inventory', label: 'Stock Valuation (WAC)' },
  { id: 'inventory_movements', group: 'Inventory', label: 'Stock Movement Ledger' },
  { id: 'inventory_damaged', group: 'Inventory', label: 'Damaged / Wastage Stock' },
  { id: 'inventory_adjustments', group: 'Inventory', label: 'Stock Adjustments' },
  { id: 'financial_profit_estimate', group: 'Financial', label: 'Estimated Gross & Net Profit' },
  { id: 'financial_expenses', group: 'Financial', label: 'Expenses by Category' },
  { id: 'financial_cash_book', group: 'Financial', label: 'Cash Book' },
  { id: 'financial_customer_outstanding', group: 'Financial', label: 'Customer Outstanding / Receivables' },
  { id: 'financial_supplier_outstanding', group: 'Financial', label: 'Supplier Outstanding / Payables' },
  { id: 'financial_payment_collection', group: 'Financial', label: 'Payment Collection' },
];

export function ReportsModule() {
  const { activeBusiness, defaultPrintableTemplate, customLogoDataUri, defaultLogoDataUri, dateFrom, dateTo, refreshTick, notify } = useApp();
  const [reportId, setReportId] = useState<string>('financial_profit_estimate');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [summary, setSummary] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const currency = activeBusiness?.currency || 'INR';

  const loadReport = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.runReport<{ items: any[]; total: number; summary?: any }>({
        reportType: reportId,
        dateFrom,
        dateTo,
        search,
        limit: 100,
        offset: (page - 1) * 100,
      });
      setRows(res.items || []);
      setTotal(res.total || 0);
      setSummary(res.summary || null);
    } catch (err) {
      notify('error', 'Report Error', err instanceof Error ? err.message : 'Unable to generate report.');
    } finally {
      setLoading(false);
    }
  }, [reportId, dateFrom, dateTo, search, page, notify]);

  useEffect(() => {
    loadReport();
  }, [loadReport, refreshTick]);

  const formatCell = (key: string, val: unknown): string => {
    if (val === null || val === undefined) return '—';
    if (key.endsWith('_paise')) return formatCurrency(Number(val), currency);
    if (key.endsWith('_milli')) return formatQuantity(Number(val));
    if (key.endsWith('_date') || key === 'created_at') return formatDateTimeIST(String(val));
    return String(val);
  };

  const keys = rows.length > 0 ? Object.keys(rows[0]) : [];
  const columns: TableColumn<any>[] = keys.map((k) => {
    const label = k
      .replace(/_paise$|_milli$/, '')
      .replace(/_/g, ' ')
      .replace(/\b\w/g, (m) => m.toUpperCase());
    const isNumeric = k.endsWith('_paise') || k.endsWith('_milli') || k.endsWith('_count');
    return {
      key: k,
      header: label,
      align: isNumeric ? 'right' : 'left',
      sortable: true,
      sortValue: (r) => (typeof r[k] === 'number' ? r[k] : String(r[k] ?? '')),
      render: (r) => <span className={k === 'metric' || k === 'period' ? 'font-semibold' : ''}>{formatCell(k, r[k])}</span>,
    };
  });

  const currentSpec = REPORT_CATALOG.find((r) => r.id === reportId)!;

  const buildReportHtml = () => {
    if (!activeBusiness) return '';
    return buildGenericDocumentHtml({
      title: `REPORT: ${currentSpec.label}`,
      docDate: `${dateFrom} to ${dateTo}`,
      business: activeBusiness,
      logoDataUri: customLogoDataUri || defaultLogoDataUri,
      template: defaultPrintableTemplate,
      headers: columns.map((c) => c.header),
      rows: rows.map((r) => keys.map((k) => formatCell(k, r[k]))),
      notes:
        reportId === 'financial_profit_estimate'
          ? 'Calculated using Weighted Average Cost snapshots from completed sales, net of credit notes and recorded expenses. Management estimate only — distinct from cash flow and statutory accounting.'
          : undefined,
    });
  };

  const exportSheet = async (format: 'xlsx' | 'csv') => {
    const res = await api.exportSpreadsheet({
      format,
      suggestedFilename: `${reportId}-${dateFrom}-to-${dateTo}.${format}`,
      sheetName: currentSpec.label.slice(0, 30),
      columns: columns.map((c) => ({ key: c.key, header: c.header })),
      rows: rows.map((r) => {
        const out: Record<string, unknown> = {};
        for (const k of keys) {
          out[k] = k.endsWith('_paise') ? fromPaise(Number(r[k])) : k.endsWith('_milli') ? fromMilliUnits(Number(r[k])) : r[k];
        }
        return out;
      }),
    });
    if (res) notify('success', 'Exported', `${res.rowCount} rows saved to ${res.filePath}`);
  };

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Reports & Analytics"
        subtitle={`${currentSpec.group} • ${currentSpec.label} (${dateFrom} to ${dateTo})`}
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => exportSheet('csv')} disabled={rows.length === 0}>
              <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" /> CSV
            </Button>
            <Button variant="secondary" size="sm" onClick={() => exportSheet('xlsx')} disabled={rows.length === 0}>
              <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" /> Excel
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={rows.length === 0}
              onClick={async () => {
                const res = await api.exportPdf(buildReportHtml(), {
                  suggestedFilename: `${reportId}-${dateFrom}-to-${dateTo}.pdf`,
                  ...getPrintPageOptions(defaultPrintableTemplate),
                });
                if (res.filePath) notify('success', 'PDF Exported', res.filePath);
              }}
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" /> PDF
            </Button>
            <Button size="sm" disabled={rows.length === 0} onClick={() => api.printDocument(buildReportHtml(), getPrintPageOptions(defaultPrintableTemplate))}>
              <Printer className="w-3.5 h-3.5" aria-hidden="true" /> Print
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        <Card className="lg:col-span-3 p-3">
          {(['Sales', 'Purchases', 'Inventory', 'Financial'] as const).map((group) => (
            <div key={group} className="mb-3 last:mb-0">
              <div className="text-[11px] font-bold uppercase tracking-wider text-[#6B7280] px-2 mb-1">{group} Reports</div>
              <ul className="list-none m-0 p-0 flex flex-col gap-0.5">
                {REPORT_CATALOG.filter((r) => r.group === group).map((r) => (
                  <li key={r.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setReportId(r.id);
                        setPage(1);
                      }}
                      className={`w-full text-start px-2.5 py-1.5 rounded text-xs cursor-pointer ${
                        reportId === r.id ? 'bg-[#111111] text-[#FFFFFF] font-semibold' : 'text-[#111111] hover:bg-[#F3F4F6]'
                      }`}
                    >
                      {r.label}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </Card>

        <div className="lg:col-span-9 flex flex-col gap-3">
          {reportId === 'financial_profit_estimate' && (
            <div className="p-3 rounded border border-[#111111] bg-[#F9FAFB] text-xs text-[#111111]">
              <strong>Accounting Method Note:</strong> Profit estimates are computed from completed invoice revenue minus Weighted Average Cost (WAC) snapshots captured at time of sale, less credit note returns and recorded expenses. Cash flow (receipts &amp; payouts) is tracked separately in Cash Book.
            </div>
          )}

          {summary && (
            <div className="p-3 rounded border border-[#E5E7EB] bg-[#F9FAFB] flex gap-6 text-xs">
              <div>Total Cost Valuation: <strong>{formatCurrency(summary.costValuationPaise, currency)}</strong></div>
              <div>Total Retail Valuation: <strong>{formatCurrency(summary.retailValuationPaise, currency)}</strong></div>
            </div>
          )}

          <Card className="p-3">
            <Field label="Filter / Search Within Report" htmlFor="rep-search">
              <input id="rep-search" type="search" className={inputClass} value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} placeholder="Filter by customer, product, or SKU..." />
            </Field>
          </Card>

          <DataTable
            caption={currentSpec.label}
            columns={columns}
            rows={rows}
            rowKey={(r) => JSON.stringify(r)}
            loading={loading}
            page={page}
            pageSize={100}
            total={total}
            onPageChange={setPage}
          />
        </div>
      </div>
    </div>
  );
}
