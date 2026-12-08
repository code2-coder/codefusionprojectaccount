import React, { useCallback, useEffect, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { api } from '../../services/api';
import { useApp } from '../../stores/AppContext';
import { formatCurrency, formatDateTimeIST, toISTDateString } from '@shared/calculations';
import { buildGenericDocumentHtml, getPrintPageOptions } from '../../utils/printTemplates';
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

export function DayBookModule() {
  const { activeBusiness, defaultPrintableTemplate, customLogoDataUri, defaultLogoDataUri, refreshTick, notify } = useApp();
  const [dateFrom, setDateFrom] = useState(toISTDateString());
  const [dateTo, setDateTo] = useState(toISTDateString());
  const [data, setData] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);

  const currency = activeBusiness?.currency || 'INR';

  const loadDayBook = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getDayBook<any>(dateFrom, dateTo);
      setData(res);
    } catch (err) {
      notify('error', 'Load Error', err instanceof Error ? err.message : 'Unable to load Day Book.');
    } finally {
      setLoading(false);
    }
  }, [dateFrom, dateTo, notify]);

  useEffect(() => {
    loadDayBook();
  }, [loadDayBook, refreshTick]);

  const buildDayBookHtml = () => {
    if (!data || !activeBusiness) return '';
    return buildGenericDocumentHtml({
      title: 'DAY BOOK TRANSACTION REGISTER',
      docDate: `${dateFrom} to ${dateTo}`,
      business: activeBusiness,
      logoDataUri: customLogoDataUri || defaultLogoDataUri,
      template: defaultPrintableTemplate,
      headers: ['Module', 'Ref No', 'Date', 'Party / Details', 'Bill / Entry Amount', 'Cash In', 'Cash Out', 'Status'],
      rows: data.register.map((r: any) => [
        r.module,
        r.ref_no,
        formatDateTimeIST(r.tx_date),
        r.party,
        formatCurrency(r.amount_paise, currency),
        r.cash_in_paise > 0 ? formatCurrency(r.cash_in_paise, currency) : '—',
        r.cash_out_paise > 0 ? formatCurrency(r.cash_out_paise, currency) : '—',
        String(r.status).toUpperCase(),
      ]),
      summaryLines: [
        { label: 'Opening Cash & Bank Balance', value: formatCurrency(data.openingBalancePaise, currency) },
        { label: 'Total Received', value: formatCurrency(data.totalReceivedPaise, currency) },
        { label: 'Total Paid', value: formatCurrency(data.totalPaidPaise, currency) },
        { label: 'Closing Balance', value: formatCurrency(data.closingBalancePaise, currency), bold: true },
      ],
    });
  };

  const columns: TableColumn<any>[] = [
    { key: 'module', header: 'Module', render: (r) => <StatusBadge label={r.module} /> },
    { key: 'ref_no', header: 'Ref No', render: (r) => <strong>{r.ref_no}</strong> },
    { key: 'tx_date', header: 'Date & Time', render: (r) => <span className="text-xs text-[#6B7280]">{formatDateTimeIST(r.tx_date)}</span> },
    { key: 'party', header: 'Party / Particulars', render: (r) => r.party || '—' },
    { key: 'amount', header: 'Doc Amount', align: 'right', render: (r) => formatCurrency(r.amount_paise, currency) },
    { key: 'in', header: 'Cash In', align: 'right', render: (r) => (r.cash_in_paise > 0 ? formatCurrency(r.cash_in_paise, currency) : '—') },
    { key: 'out', header: 'Cash Out', align: 'right', render: (r) => (r.cash_out_paise > 0 ? formatCurrency(r.cash_out_paise, currency) : '—') },
    { key: 'status', header: 'Status', render: (r) => <span className="uppercase text-xs">{r.status}</span> },
  ];

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Day Book"
        subtitle="Complete daily business register across sales, purchases, receipts, payments, expenses, returns, and adjustments"
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={async () => {
                const res = await api.exportPdf(buildDayBookHtml(), {
                  suggestedFilename: `daybook-${dateFrom}-to-${dateTo}.pdf`,
                  ...getPrintPageOptions(defaultPrintableTemplate),
                });
                if (res.filePath) notify('success', 'PDF Saved', res.filePath);
              }}
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" /> PDF
            </Button>
            <Button size="sm" onClick={() => api.printDocument(buildDayBookHtml(), getPrintPageOptions(defaultPrintableTemplate))}>
              <Printer className="w-3.5 h-3.5" aria-hidden="true" /> Print Day Book
            </Button>
          </>
        }
      />

      <Card className="p-3">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
          <Field label="From Date" htmlFor="db-from">
            <input id="db-from" type="date" className={inputClass} value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
          </Field>
          <Field label="To Date" htmlFor="db-to">
            <input id="db-to" type="date" className={inputClass} value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
          </Field>
          <Button variant="secondary" onClick={() => { const t = toISTDateString(); setDateFrom(t); setDateTo(t); }}>
            Jump to Today
          </Button>
        </div>
      </Card>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <KpiCard label="Opening Balance" value={formatCurrency(data?.openingBalancePaise ?? 0, currency)} />
        <KpiCard label="Total Cash / Bank Received" value={formatCurrency(data?.totalReceivedPaise ?? 0, currency)} />
        <KpiCard label="Total Cash / Bank Paid" value={formatCurrency(data?.totalPaidPaise ?? 0, currency)} />
        <KpiCard label="Closing Balance" value={formatCurrency(data?.closingBalancePaise ?? 0, currency)} />
      </div>

      <DataTable
        caption="Day Book Register"
        columns={columns}
        rows={data?.register ?? []}
        rowKey={(r) => `${r.module}-${r.ref_no}-${r.tx_date}`}
        loading={loading}
      />
    </div>
  );
}
