import React, { useCallback, useEffect, useState } from 'react';
import { Download, Plus, Printer } from 'lucide-react';
import { api } from '../../services/api';
import { useApp } from '../../stores/AppContext';
import {
  calculateReturnLineAmount,
  formatCurrency,
  formatDateTimeIST,
  formatQuantity,
  fromMilliUnits,
  toISTDateString,
  toMilliUnits,
} from '@shared/calculations';
import { buildGenericDocumentHtml, getPrintPageOptions } from '../../utils/printTemplates';
import {
  Button,
  Card,
  DataTable,
  Field,
  ModalDialog,
  PageHeader,
  StatusBadge,
  type TableColumn,
  inputClass,
} from '../../components/UiPrimitives';
import type { PaymentMethod, ReturnReason } from '@shared/types';

export function SalesReturnsCreditNotesModule({ mode }: { mode: 'sales-returns' | 'credit-notes' }) {
  const { activeBusiness, defaultPrintableTemplate, customLogoDataUri, defaultLogoDataUri, dateFrom, dateTo, navPayload, refreshTick, notify } = useApp();
  const [creditNotes, setCreditNotes] = useState<any[]>([]);
  const [salesList, setSalesList] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const [createOpen, setCreateOpen] = useState(false);
  const [selectedSaleId, setSelectedSaleId] = useState<number | ''>('');
  const [loadedSale, setLoadedSale] = useState<any | null>(null);
  const [returnLines, setReturnLines] = useState<Record<number, { qtyStr: string; restockable: boolean }>>({});
  const [reason, setReason] = useState<ReturnReason>('customer_return');
  const [refundAction, setRefundAction] = useState<'refund' | 'adjust_balance'>('refund');
  const [refundMethod, setRefundMethod] = useState<PaymentMethod>('cash');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const currency = activeBusiness?.currency || 'INR';

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [cnRes, sRes] = await Promise.all([
        api.listCreditNotes<{ items: any[] }>({ search, dateFrom, dateTo, limit: 100 }),
        api.listSales<{ items: any[] }>({ status: 'completed', limit: 200 }),
      ]);
      setCreditNotes(cnRes.items);
      setSalesList(sRes.items);
    } catch (err) {
      notify('error', 'Load Error', err instanceof Error ? err.message : 'Unable to load credit notes.');
    } finally {
      setLoading(false);
    }
  }, [search, dateFrom, dateTo, notify]);

  useEffect(() => {
    loadData();
  }, [loadData, refreshTick]);

  const handleSelectSale = useCallback(async (saleId: number) => {
    setSelectedSaleId(saleId);
    try {
      const s = await api.getSale<any>(saleId);
      setLoadedSale(s);
      const init: Record<number, { qtyStr: string; restockable: boolean }> = {};
      for (const it of s.items) {
        init[it.id] = { qtyStr: '0', restockable: true };
      }
      setReturnLines(init);
      if (Number(s.balance_paise) > 0) setRefundAction('adjust_balance');
      else setRefundAction('refund');
    } catch (err) {
      notify('error', 'Load Error', err instanceof Error ? err.message : 'Unable to load invoice items.');
    }
  }, [notify]);

  useEffect(() => {
    if (navPayload?.saleId) {
      setCreateOpen(true);
      handleSelectSale(navPayload.saleId);
    }
  }, [navPayload, handleSelectSale]);

  const fillFullReturn = () => {
    if (!loadedSale) return;
    const next: Record<number, { qtyStr: string; restockable: boolean }> = {};
    for (const it of loadedSale.items) {
      const eligible = Math.max(0, Number(it.quantity_milli) - Number(it.returned_qty_milli));
      next[it.id] = { qtyStr: String(fromMilliUnits(eligible)), restockable: returnLines[it.id]?.restockable ?? true };
    }
    setReturnLines(next);
  };

  const estimatedCreditTotal = (() => {
    if (!loadedSale) return 0;
    const sub = Number(loadedSale.subtotal_paise || 0);
    const ov = Number(loadedSale.overall_discount_paise || 0);
    const ratio = sub > 0 ? Math.round((ov * 10000) / sub) : 0;
    return loadedSale.items.reduce((acc: number, it: any) => {
      const q = toMilliUnits(returnLines[it.id]?.qtyStr || '0');
      if (q <= 0) return acc;
      return (
        acc +
        calculateReturnLineAmount({
          originalQtyMilli: Number(it.quantity_milli),
          originalLineTotalPaise: Number(it.line_total_paise),
          returnQtyMilli: q,
          overallInvoiceDiscountRatioBp: ratio,
        })
      );
    }, 0);
  })();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!loadedSale || submitting) return;
    const items = loadedSale.items
      .map((it: any) => ({
        saleItemId: it.id,
        quantityMilli: toMilliUnits(returnLines[it.id]?.qtyStr || '0'),
        isRestockable: returnLines[it.id]?.restockable ?? true,
      }))
      .filter((x: any) => x.quantityMilli > 0);

    if (items.length === 0) {
      notify('error', 'No Return Quantity', 'Enter a positive return quantity for at least one product.');
      return;
    }

    setSubmitting(true);
    try {
      const created = await api.createCreditNote<any>({
        saleId: loadedSale.id,
        creditNoteDate: `${toISTDateString()}T${new Date().toISOString().slice(11)}`,
        reason,
        notes,
        refundAction,
        refundMethod,
        idempotencyKey: `cn-${loadedSale.id}-${Date.now()}`,
        items,
      });
      setCreateOpen(false);
      setLoadedSale(null);
      setSelectedSaleId('');
      setNotes('');
      await loadData();
      notify('success', 'Credit Note Issued', `${created.credit_note_number} • ${formatCurrency(created.total_paise, currency)}`);
    } catch (err) {
      notify('error', 'Return Failed', err instanceof Error ? err.message : 'Unable to create credit note.');
    } finally {
      setSubmitting(false);
    }
  };

  const buildCnHtml = async (id: number) => {
    if (!activeBusiness) return { html: '', number: 'credit-note' };
    const cn = await api.getCreditNote<any>(id);
    const html = buildGenericDocumentHtml({
      title: 'CREDIT NOTE / SALES RETURN',
      docNumber: cn.credit_note_number,
      docDate: formatDateTimeIST(cn.credit_note_date, { dateOnly: true }),
      partyLabel: `Customer (Ref Invoice: ${cn.original_invoice_number})`,
      partyDetails: [cn.customer_name, `Reason: ${String(cn.reason).replace(/_/g, ' ')}`],
      business: activeBusiness,
      logoDataUri: customLogoDataUri || defaultLogoDataUri,
      template: defaultPrintableTemplate,
      headers: ['Product', 'Return Qty', 'Rate', 'Restocked', 'Credit Value'],
      rows: cn.items.map((it: any) => [
        it.product_name,
        formatQuantity(it.quantity_milli),
        formatCurrency(it.rate_paise, currency),
        it.is_restockable ? 'Yes' : 'No (Damaged/Non-restockable)',
        formatCurrency(it.line_total_paise, currency),
      ]),
      summaryLines: [
        { label: 'Settlement Action', value: cn.refund_action === 'adjust_balance' ? 'Adjusted to Balance' : `Refund (${cn.refund_method.toUpperCase()})` },
        { label: 'Total Credit Amount', value: formatCurrency(cn.total_paise, currency), bold: true },
      ],
      notes: cn.notes,
    });
    return { html, number: cn.credit_note_number };
  };

  const columns: TableColumn<any>[] = [
    { key: 'credit_note_number', header: 'Credit Note No', sortable: true, sortValue: (r) => r.credit_note_number, render: (r) => <strong>{r.credit_note_number}</strong> },
    { key: 'return_number', header: 'Return Ref', render: (r) => r.return_number || '—' },
    { key: 'original_invoice_number', header: 'Original Invoice', render: (r) => r.original_invoice_number },
    { key: 'date', header: 'Date', render: (r) => formatDateTimeIST(r.credit_note_date, { dateOnly: true }) },
    { key: 'customer', header: 'Customer', render: (r) => r.customer_name },
    { key: 'reason', header: 'Reason', render: (r) => <span className="capitalize text-xs">{String(r.reason).replace(/_/g, ' ')}</span> },
    { key: 'total', header: 'Credit Amount', align: 'right', render: (r) => <strong>{formatCurrency(r.total_paise, currency)}</strong> },
    { key: 'status', header: 'Settlement', render: (r) => <StatusBadge label={`${r.refund_action === 'adjust_balance' ? 'ADJUSTED' : 'REFUNDED'} (${String(r.refund_method).toUpperCase()})`} tone="solid" /> },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) => (
        <div className="flex items-center gap-1">
          <Button
            size="sm"
            variant="ghost"
            aria-label={`Print ${r.credit_note_number}`}
            onClick={async () => {
              const { html } = await buildCnHtml(r.id);
              await api.printDocument(html, getPrintPageOptions(defaultPrintableTemplate));
            }}
          >
            <Printer className="w-3.5 h-3.5" aria-hidden="true" />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            aria-label={`Download PDF ${r.credit_note_number}`}
            onClick={async () => {
              const { html, number } = await buildCnHtml(r.id);
              const res = await api.exportPdf(html, {
                suggestedFilename: `${number}.pdf`,
                ...getPrintPageOptions(defaultPrintableTemplate),
              });
              if (res.filePath) notify('success', 'PDF Saved', res.filePath);
            }}
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={mode === 'sales-returns' ? 'Sales Returns' : 'Credit Notes'}
        subtitle="Partial or full returns against completed invoices. Stock increases only for restockable items."
        actions={
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="w-4 h-4" aria-hidden="true" /> Issue Credit Note / Return
          </Button>
        }
      />

      <Card className="p-3">
        <Field label="Search Credit Notes / Invoices / Customers" htmlFor="cn-search">
          <input
            id="cn-search"
            type="search"
            className={inputClass}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="CN-00001, CFP-00001, or customer name..."
          />
        </Field>
      </Card>

      <DataTable caption="Credit Notes & Sales Returns" columns={columns} rows={creditNotes} rowKey={(r) => r.id} loading={loading} />

      <ModalDialog open={createOpen} onClose={() => setCreateOpen(false)} title="Create Sales Return / Credit Note" size="wide">
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <Field label="Select Original Invoice" htmlFor="cn-sale-sel" required className="md:col-span-2">
              <select
                id="cn-sale-sel"
                className={inputClass}
                value={selectedSaleId}
                onChange={(e) => {
                  if (e.target.value) handleSelectSale(Number(e.target.value));
                }}
                required
              >
                <option value="">Choose a completed invoice...</option>
                {salesList.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.invoice_number} — {s.customer_name} ({formatCurrency(s.total_paise, currency)})
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Return Reason" htmlFor="cn-reason">
              <select id="cn-reason" className={inputClass} value={reason} onChange={(e) => setReason(e.target.value as ReturnReason)}>
                <option value="customer_return">Customer Return</option>
                <option value="damaged_product">Damaged Product</option>
                <option value="wrong_product">Wrong Product</option>
                <option value="quality_issue">Quality Issue</option>
                <option value="other">Other</option>
              </select>
            </Field>
          </div>

          {loadedSale && (
            <>
              <div className="flex items-center justify-between text-xs bg-[#F9FAFB] p-2.5 rounded border border-[#E5E7EB]">
                <span>
                  Customer: <strong>{loadedSale.customer_name}</strong> • Invoice Total:{' '}
                  <strong>{formatCurrency(loadedSale.total_paise, currency)}</strong> • Balance Due:{' '}
                  <strong>{formatCurrency(loadedSale.balance_paise, currency)}</strong>
                </span>
                <Button size="sm" variant="secondary" onClick={fillFullReturn}>
                  Fill Full Eligible Return
                </Button>
              </div>

              <div className="table-wrapper">
                <table className="cfp-table">
                  <thead>
                    <tr>
                      <th scope="col">Product</th>
                      <th scope="col" className="text-right">Sold</th>
                      <th scope="col" className="text-right">Eligible</th>
                      <th scope="col">Return Qty</th>
                      <th scope="col">Restockable?</th>
                      <th scope="col" className="text-right">Rate</th>
                    </tr>
                  </thead>
                  <tbody>
                    {loadedSale.items.map((it: any) => {
                      const eligible = Math.max(0, Number(it.quantity_milli) - Number(it.returned_qty_milli));
                      const state = returnLines[it.id] ?? { qtyStr: '0', restockable: true };
                      return (
                        <tr key={it.id}>
                          <td>{it.product_name}</td>
                          <td className="text-right">{formatQuantity(it.quantity_milli)}</td>
                          <td className="text-right font-semibold">{formatQuantity(eligible)}</td>
                          <td>
                            <input
                              type="text"
                              inputMode="decimal"
                              disabled={eligible <= 0}
                              className="w-24 min-h-[30px] px-2 border border-[#767676] rounded text-xs"
                              value={state.qtyStr}
                              onChange={(e) =>
                                setReturnLines((prev) => ({
                                  ...prev,
                                  [it.id]: { ...state, qtyStr: e.target.value },
                                }))
                              }
                            />
                          </td>
                          <td>
                            <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
                              <input
                                type="checkbox"
                                checked={state.restockable}
                                onChange={(e) =>
                                  setReturnLines((prev) => ({
                                    ...prev,
                                    [it.id]: { ...state, restockable: e.target.checked },
                                  }))
                                }
                                className="accent-[#111111]"
                              />
                              Add back to stock
                            </label>
                          </td>
                          <td className="text-right">{formatCurrency(it.rate_paise, currency)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <Field label="Settlement Action" htmlFor="cn-action">
                  <select
                    id="cn-action"
                    className={inputClass}
                    value={refundAction}
                    onChange={(e) => setRefundAction(e.target.value as 'refund' | 'adjust_balance')}
                  >
                    <option value="refund">Refund Customer Directly</option>
                    <option value="adjust_balance">Adjust Against Customer Balance</option>
                  </select>
                </Field>
                {refundAction === 'refund' && (
                  <Field label="Refund Method" htmlFor="cn-ref-method">
                    <select id="cn-ref-method" className={inputClass} value={refundMethod} onChange={(e) => setRefundMethod(e.target.value as PaymentMethod)}>
                      <option value="cash">Cash</option>
                      <option value="upi">UPI</option>
                      <option value="bank_transfer">Bank Transfer</option>
                    </select>
                  </Field>
                )}
                <Field label="Notes" htmlFor="cn-notes">
                  <input id="cn-notes" className={inputClass} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Return remarks" />
                </Field>
              </div>
            </>
          )}

          <div className="flex items-center justify-between pt-2 border-t border-[#E5E7EB]">
            <div className="text-sm font-bold">Total Credit Value: {formatCurrency(estimatedCreditTotal, currency)}</div>
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => setCreateOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={submitting || !loadedSale}>
                {submitting ? 'Processing...' : 'Issue Credit Note'}
              </Button>
            </div>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
