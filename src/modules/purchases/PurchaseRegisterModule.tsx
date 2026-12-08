import React, { useCallback, useEffect, useState } from 'react';
import { Download, Edit3, Eye, FileSpreadsheet, Printer, RotateCcw, XCircle } from 'lucide-react';
import { api } from '../../services/api';
import { useApp } from '../../stores/AppContext';
import { formatCurrency, formatDateTimeIST, formatQuantity, fromPaise, toPaise } from '@shared/calculations';
import { buildGenericDocumentHtml, getPrintPageOptions } from '../../utils/printTemplates';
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
import type { PaymentMethod } from '@shared/types';

export function PurchaseRegisterModule() {
  const { activeBusiness, defaultPrintableTemplate, customLogoDataUri, defaultLogoDataUri, dateFrom, dateTo, setDateRange, refreshTick, confirm, navigate, notify } = useApp();
  const [rows, setRows] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [summary, setSummary] = useState({ totalAmountPaise: 0, totalPaidPaise: 0, totalBalancePaise: 0 });
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);

  const [search, setSearch] = useState('');
  const [supplierFilter, setSupplierFilter] = useState<number | ''>('');
  const [paymentStatusFilter, setPaymentStatusFilter] = useState('all');

  const [detailPurchase, setDetailPurchase] = useState<any | null>(null);
  const [reverseTarget, setReverseTarget] = useState<any | null>(null);
  const [reverseReason, setReverseReason] = useState('');
  const [payTarget, setPayTarget] = useState<any | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<PaymentMethod>('cash');

  const currency = activeBusiness?.currency || 'INR';

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [pRes, sRes] = await Promise.all([
        api.listPurchases<{ items: any[]; total: number; summary: typeof summary }>({
          search,
          supplierId: supplierFilter || undefined,
          paymentStatus: paymentStatusFilter,
          dateFrom,
          dateTo,
          limit: 50,
          offset: (page - 1) * 50,
        }),
        api.listSuppliers<{ items: any[] }>({ limit: 300 }),
      ]);
      setRows(pRes.items);
      setTotal(pRes.total);
      setSummary(pRes.summary);
      setSuppliers(sRes.items);
    } catch (err) {
      notify('error', 'Load Error', err instanceof Error ? err.message : 'Unable to load purchase register.');
    } finally {
      setLoading(false);
    }
  }, [search, supplierFilter, paymentStatusFilter, dateFrom, dateTo, page, notify]);

  useEffect(() => {
    loadData();
  }, [loadData, refreshTick]);

  const getPurchaseHtml = (p: any) => {
    if (!activeBusiness) return '';
    const supplier = suppliers.find((item: any) => item.id === p.supplier_id);
    const supplierDetails = [
      `Supplier Name*: ${p.supplier_name || supplier?.name || ''}`,
      supplier?.contactPerson ? `Contact Person: ${supplier.contactPerson}` : '',
      supplier?.phone ? `Phone: ${supplier.phone}` : '',
      supplier?.email ? `Email: ${supplier.email}` : '',
      supplier?.address ? `Address: ${supplier.address}` : '',
    ].filter(Boolean);
    return buildGenericDocumentHtml({
      title: 'PURCHASE VOUCHER',
      docNumber: p.purchase_number,
      docDate: formatDateTimeIST(p.purchase_date, { dateOnly: true }),
      partyLabel: 'Supplier',
      partyDetails: [
        ...supplierDetails,
        p.supplier_invoice_no ? `Supplier Inv: ${p.supplier_invoice_no}` : '',
      ].filter(Boolean),
      business: activeBusiness,
      logoDataUri: customLogoDataUri || defaultLogoDataUri,
      template: defaultPrintableTemplate,
      headers: ['Product', 'Qty', 'Unit', 'Purchase Rate', 'Discount', 'Line Total'],
      rowDescriptions: p.items.map((it: any) => it.description || ''),
      rows: p.items.map((it: any) => [
        it.product_name,
        formatQuantity(it.quantity_milli),
        it.unit_name || 'pcs',
        formatCurrency(it.purchase_price_paise, currency),
        formatCurrency(it.discount_paise, currency),
        formatCurrency(it.line_total_paise, currency),
      ]),
      summaryLines: [
        { label: 'Subtotal', value: formatCurrency(p.subtotal_paise, currency) },
        { label: 'Discount', value: `-${formatCurrency(p.discount_paise, currency)}` },
        { label: 'Additional Expenses', value: formatCurrency(p.additional_expenses_paise, currency) },
        { label: 'Total Purchase', value: formatCurrency(p.total_paise, currency), bold: true },
        { label: 'Paid', value: formatCurrency(p.paid_paise, currency) },
        { label: 'Outstanding Payable', value: formatCurrency(p.balance_paise, currency), bold: true },
      ],
      notes: p.notes,
      authorizedSignature: true,
    });
  };

  const handleExport = async (format: 'xlsx' | 'csv') => {
    const res = await api.exportSpreadsheet({
      format,
      suggestedFilename: `purchase-register-${dateFrom}-to-${dateTo}.${format}`,
      sheetName: 'Purchase Register',
      columns: [
        { key: 'purchase_number', header: 'Purchase No' },
        { key: 'supplier_invoice_no', header: 'Supplier Invoice' },
        { key: 'supplier_name', header: 'Supplier' },
        { key: 'purchase_date', header: 'Date' },
        { key: 'total', header: 'Total' },
        { key: 'paid', header: 'Paid' },
        { key: 'balance', header: 'Outstanding' },
        { key: 'status', header: 'Status' },
      ],
      rows: rows.map((r) => ({
        purchase_number: r.purchase_number,
        supplier_invoice_no: r.supplier_invoice_no || '—',
        supplier_name: r.supplier_name,
        purchase_date: formatDateTimeIST(r.purchase_date, { dateOnly: true }),
        total: fromPaise(r.total_paise),
        paid: fromPaise(r.paid_paise),
        balance: fromPaise(r.balance_paise),
        status: `${r.status} / ${r.payment_status}`,
      })),
    });
    if (res) notify('success', 'Exported', `${res.rowCount} rows saved to ${res.filePath}`);
  };

  const columns: TableColumn<any>[] = [
    { key: 'purchase_number', header: 'Purchase No', sortable: true, sortValue: (r) => r.purchase_number, render: (r) => <strong>{r.purchase_number}</strong> },
    { key: 'supplier_invoice_no', header: 'Supplier Invoice', render: (r) => r.supplier_invoice_no || '—' },
    { key: 'supplier', header: 'Supplier', sortable: true, sortValue: (r) => r.supplier_name, render: (r) => r.supplier_name },
    { key: 'date', header: 'Date', render: (r) => formatDateTimeIST(r.purchase_date, { dateOnly: true }) },
    { key: 'total', header: 'Total', align: 'right', render: (r) => <strong>{formatCurrency(r.total_paise, currency)}</strong> },
    { key: 'paid', header: 'Paid', align: 'right', render: (r) => formatCurrency(r.paid_paise, currency) },
    { key: 'balance', header: 'Outstanding', align: 'right', render: (r) => <span className={r.balance_paise > 0 && r.status === 'confirmed' ? 'text-[#991B1B] font-semibold' : ''}>{formatCurrency(r.balance_paise, currency)}</span> },
    {
      key: 'status',
      header: 'Status',
      render: (r) => (
        <StatusBadge
          label={r.status === 'reversed' ? 'REVERSED' : r.payment_status.toUpperCase()}
          tone={r.status === 'reversed' ? 'danger' : r.payment_status === 'paid' ? 'solid' : 'warn'}
        />
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) => (
        <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
          <Button size="sm" variant="ghost" aria-label={`View ${r.purchase_number}`} onClick={async () => setDetailPurchase(await api.getPurchase(r.id))}>
            <Eye className="w-3.5 h-3.5" aria-hidden="true" />
          </Button>
          {r.status !== 'reversed' && (
            <Button size="sm" variant="ghost" aria-label={`Edit ${r.purchase_number}`} onClick={() => navigate('purchase', { purchaseId: r.id })}>
              <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
            </Button>
          )}
          {r.status === 'confirmed' && r.balance_paise > 0 && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setPayTarget(r);
                setPayAmount(String(fromPaise(r.balance_paise)));
              }}
            >
              Pay
            </Button>
          )}
          {r.status === 'confirmed' && (
            <Button size="sm" variant="ghost" aria-label={`Reverse ${r.purchase_number}`} onClick={() => setReverseTarget(r)}>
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
        title="Purchase Register"
        subtitle={`Purchases from ${dateFrom} to ${dateTo}`}
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => handleExport('csv')}>
              <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" /> CSV
            </Button>
            <Button variant="secondary" size="sm" onClick={() => handleExport('xlsx')}>
              <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" /> Excel
            </Button>
            <Button size="sm" onClick={() => navigate('purchase')}>
              New Purchase
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <KpiCard label="Confirmed Purchases" value={formatCurrency(summary.totalAmountPaise, currency)} />
        <KpiCard label="Paid to Suppliers" value={formatCurrency(summary.totalPaidPaise, currency)} />
        <KpiCard label="Outstanding Payables" value={formatCurrency(summary.totalBalancePaise, currency)} alert={summary.totalBalancePaise > 0} />
      </div>

      <Card className="p-3">
        <div className="grid grid-cols-1 md:grid-cols-6 gap-3">
          <Field label="Search Purchase / Supplier Inv" htmlFor="pr-search" className="md:col-span-2">
            <input id="pr-search" type="search" className={inputClass} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="PUR-00001, supplier invoice, or supplier..." />
          </Field>
          <Field label="Supplier" htmlFor="pr-sup">
            <select id="pr-sup" className={inputClass} value={supplierFilter} onChange={(e) => setSupplierFilter(e.target.value ? Number(e.target.value) : '')}>
              <option value="">All Suppliers</option>
              {suppliers.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </select>
          </Field>
          <Field label="Payment Status" htmlFor="pr-pay-status">
            <select id="pr-pay-status" className={inputClass} value={paymentStatusFilter} onChange={(e) => setPaymentStatusFilter(e.target.value)}>
              <option value="all">All Statuses</option>
              <option value="paid">Paid</option>
              <option value="partial">Partial</option>
              <option value="unpaid">Unpaid / Credit</option>
              <option value="reversed">Reversed</option>
            </select>
          </Field>
          <Field label="From Date" htmlFor="pr-date-from">
            <input
              id="pr-date-from"
              type="date"
              className={inputClass}
              value={dateFrom}
              onChange={(e) => {
                setDateRange('custom', e.target.value, dateTo);
                setPage(1);
              }}
            />
          </Field>
          <Field label="To Date" htmlFor="pr-date-to">
            <input
              id="pr-date-to"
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
      </Card>

      <DataTable
        caption="Purchase Register"
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        loading={loading}
        page={page}
        pageSize={50}
        total={total}
        onPageChange={setPage}
        onRowClick={async (r) => setDetailPurchase(await api.getPurchase(r.id))}
      />

      <ModalDialog
        open={Boolean(detailPurchase)}
        onClose={() => setDetailPurchase(null)}
        title={`Purchase ${detailPurchase?.purchase_number ?? ''}`}
        size="wide"
        footer={
          detailPurchase && (
            <>
              {detailPurchase.status === 'confirmed' && (
                <Button
                  variant="secondary"
                  onClick={() => {
                    const id = detailPurchase.id;
                    setDetailPurchase(null);
                    navigate('purchase-returns', { purchaseId: id });
                  }}
                >
                  <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" /> Create Debit Note / Return
                </Button>
              )}
              <Button
                variant="secondary"
                onClick={async () => {
                  const res = await api.exportPdf(getPurchaseHtml(detailPurchase), {
                    suggestedFilename: `${detailPurchase.purchase_number}.pdf`,
                    ...getPrintPageOptions(defaultPrintableTemplate),
                  });
                  if (res.filePath) notify('success', 'PDF Saved', res.filePath);
                }}
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" /> Save PDF
              </Button>
              <Button onClick={() => api.printDocument(getPurchaseHtml(detailPurchase), getPrintPageOptions(defaultPrintableTemplate))}>
                <Printer className="w-3.5 h-3.5" aria-hidden="true" /> Print
              </Button>
            </>
          )
        }
      >
        {detailPurchase && (
          <iframe
            title={`Preview ${detailPurchase.purchase_number}`}
            srcDoc={getPurchaseHtml(detailPurchase)}
            className="w-full h-125 border border-[#E5E7EB] rounded"
          />
        )}
      </ModalDialog>

      <ModalDialog open={Boolean(reverseTarget)} onClose={() => setReverseTarget(null)} title={`Reverse ${reverseTarget?.purchase_number ?? ''}`} size="sm">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const ok = await confirm({
              title: `Reverse Purchase ${reverseTarget.purchase_number}?`,
              message: 'This will deduct received quantities from stock and reverse supplier ledger entries.',
              confirmLabel: 'Reverse Purchase',
              destructive: true,
            });
            if (!ok) return;
            try {
              await api.reversePurchase(reverseTarget.id, reverseReason);
              setReverseTarget(null);
              setReverseReason('');
              await loadData();
              notify('success', 'Purchase Reversed', 'Stock and supplier ledger updated.');
            } catch (err) {
              notify('error', 'Reversal Failed', err instanceof Error ? err.message : 'Unable to reverse purchase.');
            }
          }}
          className="flex flex-col gap-3"
        >
          <Field label="Reason for Reversal" htmlFor="pur-rev-reason" required>
            <textarea id="pur-rev-reason" rows={3} className={inputClass} value={reverseReason} onChange={(e) => setReverseReason(e.target.value)} required />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setReverseTarget(null)}>Cancel</Button>
            <Button type="submit" variant="danger">Confirm Reversal</Button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog open={Boolean(payTarget)} onClose={() => setPayTarget(null)} title={`Pay Supplier — ${payTarget?.purchase_number ?? ''}`} size="sm">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await api.paySupplier({
                supplierId: payTarget.supplier_id,
                purchaseId: payTarget.id,
                paymentDate: new Date().toISOString(),
                amountPaise: toPaise(payAmount),
                paymentMethod: payMethod,
                notes: `Payment for ${payTarget.purchase_number}`,
                idempotencyKey: `purpay-${payTarget.id}-${Date.now()}`,
              });
              setPayTarget(null);
              await loadData();
              notify('success', 'Payment Recorded', 'Supplier payable updated.');
            } catch (err) {
              notify('error', 'Payment Failed', err instanceof Error ? err.message : 'Error recording payment.');
            }
          }}
          className="flex flex-col gap-3"
        >
          <Field label="Payment Amount" htmlFor="pr-pay-amt" required>
            <input id="pr-pay-amt" type="text" inputMode="decimal" className={inputClass} value={payAmount} onChange={(e) => setPayAmount(e.target.value)} required />
          </Field>
          <Field label="Method" htmlFor="pr-pay-m">
            <select id="pr-pay-m" className={inputClass} value={payMethod} onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}>
              <option value="cash">Cash</option>
              <option value="upi">UPI</option>
              <option value="bank_transfer">Bank Transfer</option>
            </select>
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setPayTarget(null)}>Cancel</Button>
            <Button type="submit">Pay Supplier</Button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
