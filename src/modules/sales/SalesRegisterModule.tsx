import React, { useCallback, useEffect, useState } from 'react';
import { Copy, Download, Edit3, Eye, FileSpreadsheet, Printer, RotateCcw, XCircle } from 'lucide-react';
import { api } from '../../services/api';
import { useApp } from '../../stores/AppContext';
import { formatCurrency, formatDateTimeIST, fromPaise, toPaise } from '@shared/calculations';
import { buildSaleInvoiceHtml, type PrintableSaleData } from '../../utils/printTemplates';
import {
  Button,
  Card,
  DataTable,
  Field,
  KpiCard,
  ModalDialog,
  PageHeader,
  StatusBadge,
  type TableColumn,
  inputClass,
} from '../../components/UiPrimitives';
import type { DocumentTemplateRecord, PaymentMethod } from '@shared/types';

interface SaleSummaryRow {
  id: number;
  invoice_number: string;
  invoice_title: string;
  sale_date: string;
  customer_id: number;
  customer_name: string;
  total_paise: number;
  paid_paise: number;
  balance_paise: number;
  payment_method: string;
  payment_status: string;
  status: string;
  created_by_name: string | null;
}

export function SalesRegisterModule() {
  const { activeBusiness, customLogoDataUri, defaultLogoDataUri, dateFrom, dateTo, setDateRange, refreshTick, can, confirm, navigate, notify } =
    useApp();

  const [rows, setRows] = useState<SaleSummaryRow[]>([]);
  const [total, setTotal] = useState(0);
  const [summary, setSummary] = useState({ totalAmountPaise: 0, totalPaidPaise: 0, totalBalancePaise: 0 });
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const pageSize = 50;

  const [search, setSearch] = useState('');
  const [paymentStatusFilter, setPaymentStatusFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');

  const [selectedSale, setSelectedSale] = useState<(PrintableSaleData & { id: number; customer_id: number; void_reason?: string }) | null>(null);
  const [templates, setTemplates] = useState<DocumentTemplateRecord[]>([]);

  const [voidTarget, setVoidTarget] = useState<SaleSummaryRow | null>(null);
  const [voidReason, setVoidReason] = useState('');

  const [payTarget, setPayTarget] = useState<SaleSummaryRow | null>(null);
  const [payAmountInput, setPayAmountInput] = useState('');
  const [payMethod, setPayMethod] = useState<PaymentMethod>('cash');

  const currency = activeBusiness?.currency || 'INR';

  const loadSales = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.listSales<{
        items: SaleSummaryRow[];
        total: number;
        summary: typeof summary;
      }>({
        search,
        paymentStatus: paymentStatusFilter,
        status: statusFilter,
        dateFrom,
        dateTo,
        limit: pageSize,
        offset: (page - 1) * pageSize,
      });
      setRows(res.items);
      setTotal(res.total);
      setSummary(res.summary);
    } catch (err) {
      notify('error', 'Failed to Load Sales', err instanceof Error ? err.message : 'Database error.');
    } finally {
      setLoading(false);
    }
  }, [search, paymentStatusFilter, statusFilter, dateFrom, dateTo, page, notify]);

  useEffect(() => {
    loadSales();
    api.listTemplates<DocumentTemplateRecord[]>().then((t) => setTemplates(t.filter((x) => x.docType === 'cash_bill'))).catch(() => {});
  }, [loadSales, refreshTick]);

  const openInvoiceDetail = async (id: number) => {
    try {
      const full = await api.getSale<any>(id);
      setSelectedSale(full);
    } catch (err) {
      notify('error', 'Load Error', err instanceof Error ? err.message : 'Unable to open invoice.');
    }
  };

  const getInvoiceHtml = (saleData: PrintableSaleData) => {
    if (!activeBusiness) return '';
    const defTpl = templates.find((t) => t.isDefault) ?? templates[0] ?? null;
    return buildSaleInvoiceHtml({
      sale: saleData,
      business: activeBusiness,
      logoDataUri: customLogoDataUri || defaultLogoDataUri,
      template: defTpl,
    });
  };

  const handlePrint = async (saleData: PrintableSaleData) => {
    try {
      const savedTemplate = saleData.invoice_snapshot?.template;
      await api.printDocument(getInvoiceHtml(saleData), {
        paperSize: savedTemplate?.paperSize ?? activeBusiness?.defaultInvoiceFormat ?? 'A4',
        customWidthMm: savedTemplate?.customWidthMm,
        customHeightMm: savedTemplate?.customHeightMm,
        orientation: savedTemplate?.config?.orientation ?? 'portrait',
      });
    } catch (err) {
      notify('error', 'Print Failed', err instanceof Error ? err.message : 'Printer error.');
    }
  };

  const handlePdf = async (saleData: PrintableSaleData) => {
    try {
      const savedTemplate = saleData.invoice_snapshot?.template;
      const res = await api.exportPdf(getInvoiceHtml(saleData), {
        suggestedFilename: `${saleData.invoice_number}.pdf`,
        paperSize: savedTemplate?.paperSize ?? activeBusiness?.defaultInvoiceFormat ?? 'A4',
        customWidthMm: savedTemplate?.customWidthMm,
        customHeightMm: savedTemplate?.customHeightMm,
        orientation: savedTemplate?.config?.orientation ?? 'portrait',
      });
      if (res.filePath) notify('success', 'PDF Exported', res.filePath);
    } catch (err) {
      notify('error', 'PDF Export Failed', err instanceof Error ? err.message : 'Unable to save PDF.');
    }
  };

  const handleExportSheet = async (format: 'xlsx' | 'csv') => {
    try {
      const res = await api.exportSpreadsheet({
        format,
        suggestedFilename: `sales-register-${dateFrom}-to-${dateTo}.${format}`,
        sheetName: 'Sales Register',
        columns: [
          { key: 'invoice_number', header: 'Invoice No' },
          { key: 'sale_date', header: 'Date (IST)' },
          { key: 'customer_name', header: 'Customer' },
          { key: 'total', header: 'Total Amount' },
          { key: 'paid', header: 'Paid Amount' },
          { key: 'balance', header: 'Balance Due' },
          { key: 'payment_method', header: 'Payment Method' },
          { key: 'status', header: 'Status' },
          { key: 'created_by', header: 'Created By' },
        ],
        rows: rows.map((r) => ({
          invoice_number: r.invoice_number,
          sale_date: formatDateTimeIST(r.sale_date),
          customer_name: r.customer_name,
          total: fromPaise(r.total_paise),
          paid: fromPaise(r.paid_paise),
          balance: fromPaise(r.balance_paise),
          payment_method: r.payment_method.toUpperCase(),
          status: `${r.status} / ${r.payment_status}`,
          created_by: r.created_by_name || 'System',
        })),
      });
      if (res) notify('success', 'Export Complete', `Exported ${res.rowCount} rows to ${res.filePath}`);
    } catch (err) {
      notify('error', 'Export Failed', err instanceof Error ? err.message : 'Unable to export register.');
    }
  };

  const handleConfirmVoid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!voidTarget) return;
    const ok = await confirm({
      title: `Void Invoice ${voidTarget.invoice_number}?`,
      message: 'Voiding reverses stock deductions, payments, and customer ledger entries while preserving the audit record.',
      confirmLabel: 'Void Invoice',
      destructive: true,
    });
    if (!ok) return;
    try {
      await api.voidSale(voidTarget.id, voidReason);
      setVoidTarget(null);
      setVoidReason('');
      await loadSales();
      notify('success', 'Invoice Voided', `${voidTarget.invoice_number} has been voided.`);
    } catch (err) {
      notify('error', 'Void Failed', err instanceof Error ? err.message : 'Unable to void invoice.');
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payTarget) return;
    try {
      await api.receiveCustomerPayment({
        customerId: payTarget.customer_id,
        saleId: payTarget.id,
        paymentDate: new Date().toISOString(),
        amountPaise: toPaise(payAmountInput),
        paymentMethod: payMethod,
        notes: `Balance payment for ${payTarget.invoice_number}`,
        idempotencyKey: `salepay-${payTarget.id}-${Date.now()}`,
      });
      setPayTarget(null);
      await loadSales();
      notify('success', 'Payment Recorded', `Updated payment status for ${payTarget.invoice_number}.`);
    } catch (err) {
      notify('error', 'Payment Failed', err instanceof Error ? err.message : 'Unable to record payment.');
    }
  };

  const columns: TableColumn<SaleSummaryRow>[] = [
    {
      key: 'invoice_number',
      header: 'Invoice No',
      sortable: true,
      sortValue: (r) => r.invoice_number,
      render: (r) => <span className="font-semibold text-[#111111]">{r.invoice_number}</span>,
    },
    {
      key: 'sale_date',
      header: 'Date',
      sortable: true,
      sortValue: (r) => r.sale_date,
      render: (r) => <span className="text-xs text-[#6B7280]">{formatDateTimeIST(r.sale_date)}</span>,
    },
    {
      key: 'customer',
      header: 'Customer',
      sortable: true,
      sortValue: (r) => r.customer_name,
      render: (r) => r.customer_name,
    },
    {
      key: 'total',
      header: 'Total',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.total_paise,
      render: (r) => <span className="font-semibold">{formatCurrency(r.total_paise, currency)}</span>,
    },
    {
      key: 'paid',
      header: 'Paid',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.paid_paise,
      render: (r) => formatCurrency(r.paid_paise, currency),
    },
    {
      key: 'balance',
      header: 'Balance',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.balance_paise,
      render: (r) => (
        <span className={r.balance_paise > 0 && r.status === 'completed' ? 'font-semibold text-[#991B1B]' : ''}>
          {formatCurrency(r.balance_paise, currency)}
        </span>
      ),
    },
    {
      key: 'method',
      header: 'Method',
      render: (r) => <span className="uppercase text-xs">{r.payment_method}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => (
        <StatusBadge
          label={r.status === 'voided' ? 'VOIDED' : r.status === 'draft' ? 'DRAFT' : r.payment_status.toUpperCase()}
          tone={
            r.status === 'voided'
              ? 'danger'
              : r.status === 'draft'
                ? 'warn'
                : r.payment_status === 'paid'
                  ? 'solid'
                  : 'warn'
          }
        />
      ),
    },
    {
      key: 'created_by',
      header: 'Created By',
      render: (r) => <span className="text-xs text-[#6B7280]">{r.created_by_name || 'System'}</span>,
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) => (
        <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
          <Button size="sm" variant="ghost" onClick={() => openInvoiceDetail(r.id)} aria-label={`View ${r.invoice_number}`}>
            <Eye className="w-3.5 h-3.5" aria-hidden="true" />
          </Button>
          {r.status === 'draft' && can('edit_invoices') && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => navigate('billing', { editDraftSaleId: r.id })}
              aria-label={`Edit draft ${r.invoice_number}`}
            >
              <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
            </Button>
          )}
          {r.status === 'completed' && can('edit_invoices') && can('void_invoices') && can('create_invoices') && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => navigate('billing', { replaceCompletedSaleId: r.id })}
              aria-label={`Edit completed invoice ${r.invoice_number}`}
              title="Edit by voiding this invoice and issuing a corrected replacement"
            >
              <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
            </Button>
          )}
          {r.status === 'completed' && r.balance_paise > 0 && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setPayTarget(r);
                setPayAmountInput(String(fromPaise(r.balance_paise)));
              }}
            >
              Pay
            </Button>
          )}
          {r.status === 'completed' && can('void_invoices') && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => setVoidTarget(r)}
              aria-label={`Void ${r.invoice_number}`}
            >
              <XCircle className="w-3.5 h-3.5 text-[#991B1B]" aria-hidden="true" />
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Sales Register"
        subtitle={
          dateFrom === dateTo
            ? `Invoices for ${dateFrom}`
            : `Invoices from ${dateFrom} to ${dateTo}`
        }
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => handleExportSheet('csv')}>
              <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" /> CSV
            </Button>
            <Button variant="secondary" size="sm" onClick={() => handleExportSheet('xlsx')}>
              <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" /> Excel
            </Button>
            <Button size="sm" onClick={() => navigate('billing')}>
              New Cash Bill (F2)
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <KpiCard label="Completed Sales (Filtered)" value={formatCurrency(summary.totalAmountPaise, currency)} />
        <KpiCard label="Collected Amount" value={formatCurrency(summary.totalPaidPaise, currency)} />
        <KpiCard
          label="Balance Due"
          value={formatCurrency(summary.totalBalancePaise, currency)}
          alert={summary.totalBalancePaise > 0}
        />
      </div>

      <Card className="p-3">
        <search>
          <div className="grid grid-cols-1 md:grid-cols-6 gap-3">
            <Field label="Search Invoice or Customer" htmlFor="sr-search" className="md:col-span-2">
              <input
                id="sr-search"
                type="search"
                className={inputClass}
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Invoice number, customer name, or phone..."
              />
            </Field>
            <Field label="Payment Status" htmlFor="sr-pay-filter">
              <select
                id="sr-pay-filter"
                className={inputClass}
                value={paymentStatusFilter}
                onChange={(e) => {
                  setPaymentStatusFilter(e.target.value);
                  setPage(1);
                }}
              >
                <option value="all">All Payments</option>
                <option value="paid">Paid</option>
                <option value="partial">Partial</option>
                <option value="unpaid">Unpaid / Credit</option>
                <option value="voided">Voided</option>
              </select>
            </Field>
            <Field label="Invoice Status" htmlFor="sr-status-filter">
              <select
                id="sr-status-filter"
                className={inputClass}
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value);
                  setPage(1);
                }}
              >
                <option value="all">All Statuses</option>
                <option value="completed">Completed</option>
                <option value="draft">Draft</option>
                <option value="voided">Voided</option>
              </select>
            </Field>
            <Field label="From Date" htmlFor="sr-date-from">
              <input
                id="sr-date-from"
                type="date"
                className={inputClass}
                value={dateFrom}
                onChange={(e) => {
                  setDateRange('custom', e.target.value, dateTo);
                  setPage(1);
                }}
              />
            </Field>
            <Field label="To Date" htmlFor="sr-date-to">
              <input
                id="sr-date-to"
                type="date"
                className={inputClass}
                value={dateTo}
                onChange={(e) => {
                  setDateRange('custom', dateFrom, e.target.value);
                  setPage(1);
                }}
              />
            </Field>
          </div>
        </search>
      </Card>

      <DataTable
        caption="Sales Register"
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        loading={loading}
        page={page}
        pageSize={pageSize}
        total={total}
        onPageChange={setPage}
        onRowClick={(r) => openInvoiceDetail(r.id)}
      />

      {/* Invoice Viewer & Print Modal */}
      <ModalDialog
        open={Boolean(selectedSale)}
        onClose={() => setSelectedSale(null)}
        title={`Invoice ${selectedSale?.invoice_number ?? ''}`}
        size="wide"
        footer={
          selectedSale && (
            <>
              <Button
                variant="secondary"
                onClick={() => {
                  const id = selectedSale.id;
                  setSelectedSale(null);
                  navigate('billing', { saleId: id });
                }}
              >
                <Copy className="w-3.5 h-3.5" aria-hidden="true" /> Duplicate Bill
              </Button>
              {selectedSale.status === 'completed' && (
                <Button
                  variant="secondary"
                  onClick={() => {
                    const id = selectedSale.id;
                    setSelectedSale(null);
                    navigate('sales-returns', { saleId: id });
                  }}
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" /> Create Return / Credit Note
                </Button>
              )}
              <Button variant="secondary" onClick={() => handlePdf(selectedSale)}>
                <Download className="w-3.5 h-3.5" aria-hidden="true" /> Save PDF
              </Button>
              <Button onClick={() => handlePrint(selectedSale)}>
                <Printer className="w-3.5 h-3.5" aria-hidden="true" /> Print Invoice
              </Button>
            </>
          )
        }
      >
        {selectedSale && (
          <div className="flex flex-col gap-3">
            {selectedSale.void_reason && (
              <div className="p-2.5 rounded border border-[#991B1B] bg-[#FEF2F2] text-xs text-[#991B1B]">
                <strong>VOIDED:</strong> {selectedSale.void_reason}
              </div>
            )}
            <iframe
              title={`Preview of ${selectedSale.invoice_number}`}
              srcDoc={getInvoiceHtml(selectedSale)}
              className="w-full h-130 border border-[#E5E7EB] rounded bg-[#FFFFFF]"
            />
          </div>
        )}
      </ModalDialog>

      {/* Void Reason Dialog */}
      <ModalDialog open={Boolean(voidTarget)} onClose={() => setVoidTarget(null)} title={`Void ${voidTarget?.invoice_number ?? ''}`} size="sm">
        <form onSubmit={handleConfirmVoid} className="flex flex-col gap-3">
          <Field label="Reason for Voiding / Cancellation" htmlFor="void-reason-input" required>
            <textarea
              id="void-reason-input"
              rows={3}
              className={inputClass}
              value={voidReason}
              onChange={(e) => setVoidReason(e.target.value)}
              placeholder="e.g. Wrong customer / billing error"
              required
            />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setVoidTarget(null)}>Cancel</Button>
            <Button type="submit" variant="danger">Continue to Confirm</Button>
          </div>
        </form>
      </ModalDialog>

      {/* Collect Payment Dialog */}
      <ModalDialog open={Boolean(payTarget)} onClose={() => setPayTarget(null)} title={`Receive Payment — ${payTarget?.invoice_number ?? ''}`} size="sm">
        <form onSubmit={handleRecordPayment} className="flex flex-col gap-3">
          <Field label="Amount Received" htmlFor="sr-pay-amt" required>
            <input
              id="sr-pay-amt"
              type="text"
              inputMode="decimal"
              className={inputClass}
              value={payAmountInput}
              onChange={(e) => setPayAmountInput(e.target.value)}
              required
            />
          </Field>
          <Field label="Payment Method" htmlFor="sr-pay-method">
            <select id="sr-pay-method" className={inputClass} value={payMethod} onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}>
              <option value="cash">Cash</option>
              <option value="upi">UPI</option>
              <option value="card">Card</option>
              <option value="bank_transfer">Bank Transfer</option>
            </select>
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setPayTarget(null)}>Cancel</Button>
            <Button type="submit">Record Receipt</Button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
