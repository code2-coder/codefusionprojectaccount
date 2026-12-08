import React, { useCallback, useEffect, useState } from 'react';
import { Download, Plus, Printer } from 'lucide-react';
import { api } from '../../services/api';
import { useApp } from '../../stores/AppContext';
import {
  calculateReturnLineAmount,
  formatCurrency,
  formatDateTimeIST,
  formatQuantity,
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

export function PurchaseReturnsDebitNotesModule({ mode }: { mode: 'purchase-returns' | 'debit-notes' }) {
  const { activeBusiness, defaultPrintableTemplate, customLogoDataUri, defaultLogoDataUri, dateFrom, dateTo, navPayload, refreshTick, notify } = useApp();
  const [debitNotes, setDebitNotes] = useState<any[]>([]);
  const [purchasesList, setPurchasesList] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const [createOpen, setCreateOpen] = useState(false);
  const [selectedPurchaseId, setSelectedPurchaseId] = useState<number | ''>('');
  const [loadedPurchase, setLoadedPurchase] = useState<any | null>(null);
  const [returnQtys, setReturnQtys] = useState<Record<number, string>>({});
  const [reason, setReason] = useState<ReturnReason>('damaged_product');
  const [settlementAction, setSettlementAction] = useState<'refund_received' | 'adjust_payable'>('adjust_payable');
  const [refundMethod, setRefundMethod] = useState<PaymentMethod>('cash');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const currency = activeBusiness?.currency || 'INR';

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [dnRes, pRes] = await Promise.all([
        api.listDebitNotes<{ items: any[] }>({ search, dateFrom, dateTo, limit: 100 }),
        api.listPurchases<{ items: any[] }>({ status: 'confirmed', limit: 200 }),
      ]);
      setDebitNotes(dnRes.items);
      setPurchasesList(pRes.items);
    } catch (err) {
      notify('error', 'Load Error', err instanceof Error ? err.message : 'Unable to load debit notes.');
    } finally {
      setLoading(false);
    }
  }, [search, dateFrom, dateTo, notify]);

  useEffect(() => {
    loadAll();
  }, [loadAll, refreshTick]);

  const handleSelectPurchase = useCallback(async (purchaseId: number) => {
    setSelectedPurchaseId(purchaseId);
    try {
      const p = await api.getPurchase<any>(purchaseId);
      setLoadedPurchase(p);
      const init: Record<number, string> = {};
      for (const it of p.items) init[it.id] = '0';
      setReturnQtys(init);
      setSettlementAction(Number(p.balance_paise) > 0 ? 'adjust_payable' : 'refund_received');
    } catch (err) {
      notify('error', 'Load Error', err instanceof Error ? err.message : 'Unable to load purchase items.');
    }
  }, [notify]);

  useEffect(() => {
    if (navPayload?.purchaseId) {
      setCreateOpen(true);
      handleSelectPurchase(navPayload.purchaseId);
    }
  }, [navPayload, handleSelectPurchase]);

  const totalReturnValue = (() => {
    if (!loadedPurchase) return 0;
    return loadedPurchase.items.reduce((acc: number, it: any) => {
      const q = toMilliUnits(returnQtys[it.id] || '0');
      if (q <= 0) return acc;
      return (
        acc +
        calculateReturnLineAmount({
          originalQtyMilli: Number(it.quantity_milli),
          originalLineTotalPaise: Number(it.line_total_paise),
          returnQtyMilli: q,
        })
      );
    }, 0);
  })();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!loadedPurchase || submitting) return;
    const items = loadedPurchase.items
      .map((it: any) => ({
        purchaseItemId: it.id,
        quantityMilli: toMilliUnits(returnQtys[it.id] || '0'),
      }))
      .filter((x: any) => x.quantityMilli > 0);
    if (items.length === 0) {
      notify('error', 'No Return Quantity', 'Enter a positive return quantity for at least one product.');
      return;
    }

    setSubmitting(true);
    try {
      const created = await api.createDebitNote<any>({
        purchaseId: loadedPurchase.id,
        debitNoteDate: `${toISTDateString()}T${new Date().toISOString().slice(11)}`,
        reason,
        notes,
        settlementAction,
        refundMethod,
        idempotencyKey: `dn-${loadedPurchase.id}-${Date.now()}`,
        items,
      });
      setCreateOpen(false);
      setLoadedPurchase(null);
      setSelectedPurchaseId('');
      setNotes('');
      await loadAll();
      notify('success', 'Debit Note Issued', `${created.debit_note_number} • ${formatCurrency(created.total_paise, currency)}`);
    } catch (err) {
      notify('error', 'Return Failed', err instanceof Error ? err.message : 'Unable to create debit note.');
    } finally {
      setSubmitting(false);
    }
  };

  const buildDnHtml = async (id: number) => {
    if (!activeBusiness) return { html: '', number: 'debit-note' };
    const dn = await api.getDebitNote<any>(id);
    let supplier: any = null;
    if (dn.supplier_id) {
      try {
        const details = await api.getSupplierDetails<any>(dn.supplier_id);
        supplier = details?.supplier ?? null;
      } catch {
        supplier = null;
      }
    }
    const supplierDetails = [
      `Supplier Name*: ${dn.supplier_name || supplier?.name || ''}`,
      supplier?.contactPerson ? `Contact Person: ${supplier.contactPerson}` : '',
      supplier?.phone ? `Phone: ${supplier.phone}` : '',
      supplier?.email ? `Email: ${supplier.email}` : '',
      supplier?.address ? `Address: ${supplier.address}` : '',
    ].filter(Boolean);
    const html = buildGenericDocumentHtml({
      title: 'DEBIT NOTE / PURCHASE RETURN',
      docNumber: dn.debit_note_number,
      docDate: formatDateTimeIST(dn.debit_note_date, { dateOnly: true }),
      partyLabel: `Supplier (Ref Purchase: ${dn.original_purchase_number})`,
      partyDetails: [
        ...supplierDetails,
        `Reason: ${String(dn.reason).replace(/_/g, ' ')}`,
      ].filter(Boolean),
      business: activeBusiness,
      logoDataUri: customLogoDataUri || defaultLogoDataUri,
      template: defaultPrintableTemplate,
      headers: ['Product', 'Returned Qty', 'Purchase Rate', 'Return Value'],
      rows: dn.items.map((it: any) => [
        it.product_name,
        formatQuantity(it.quantity_milli),
        formatCurrency(it.rate_paise, currency),
        formatCurrency(it.line_total_paise, currency),
      ]),
      summaryLines: [
        { label: 'Settlement', value: dn.settlement_action === 'adjust_payable' ? 'Adjusted Against Payable' : `Refund Received (${dn.refund_method.toUpperCase()})` },
        { label: 'Total Debit Amount', value: formatCurrency(dn.total_paise, currency), bold: true },
      ],
      notes: dn.notes,
      authorizedSignature: true,
    });
    return { html, number: dn.debit_note_number };
  };

  const columns: TableColumn<any>[] = [
    { key: 'debit_note_number', header: 'Debit Note No', sortable: true, sortValue: (r) => r.debit_note_number, render: (r) => <strong>{r.debit_note_number}</strong> },
    { key: 'return_number', header: 'Return Ref', render: (r) => r.return_number || '—' },
    { key: 'orig', header: 'Original Purchase', render: (r) => r.original_purchase_number },
    { key: 'date', header: 'Date', render: (r) => formatDateTimeIST(r.debit_note_date, { dateOnly: true }) },
    { key: 'supplier', header: 'Supplier', render: (r) => r.supplier_name },
    { key: 'total', header: 'Debit Value', align: 'right', render: (r) => <strong>{formatCurrency(r.total_paise, currency)}</strong> },
    { key: 'settlement', header: 'Settlement', render: (r) => <StatusBadge label={r.settlement_action === 'adjust_payable' ? 'PAYABLE ADJUSTED' : 'REFUND RECEIVED'} tone="solid" /> },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) => (
        <div className="flex gap-1">
          <Button
            size="sm"
            variant="ghost"
            aria-label={`Print ${r.debit_note_number}`}
            onClick={async () => {
              const { html } = await buildDnHtml(r.id);
              await api.printDocument(html, getPrintPageOptions(defaultPrintableTemplate));
            }}
          >
            <Printer className="w-3.5 h-3.5" aria-hidden="true" />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            aria-label={`Download PDF ${r.debit_note_number}`}
            onClick={async () => {
              const { html, number } = await buildDnHtml(r.id);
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
        title={mode === 'purchase-returns' ? 'Purchase Returns' : 'Debit Notes'}
        subtitle="Return stock to suppliers against confirmed purchases and adjust payables or record refunds"
        actions={
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="w-4 h-4" aria-hidden="true" /> Issue Debit Note / Return
          </Button>
        }
      />

      <Card className="p-3">
        <Field label="Search Debit Notes / Purchases / Suppliers" htmlFor="dn-search">
          <input
            id="dn-search"
            type="search"
            className={inputClass}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="DN-00001, PUR-00001, or supplier name..."
          />
        </Field>
      </Card>

      <DataTable caption="Debit Notes & Purchase Returns" columns={columns} rows={debitNotes} rowKey={(r) => r.id} loading={loading} />

      <ModalDialog open={createOpen} onClose={() => setCreateOpen(false)} title="Create Purchase Return / Debit Note" size="wide">
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <Field label="Select Original Purchase" htmlFor="dn-pur-sel" required className="md:col-span-2">
              <select
                id="dn-pur-sel"
                className={inputClass}
                value={selectedPurchaseId}
                onChange={(e) => {
                  if (e.target.value) handleSelectPurchase(Number(e.target.value));
                }}
                required
              >
                <option value="">Choose a confirmed purchase...</option>
                {purchasesList.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.purchase_number} — {p.supplier_name} ({formatCurrency(p.total_paise, currency)})
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Return Reason" htmlFor="dn-reason">
              <select id="dn-reason" className={inputClass} value={reason} onChange={(e) => setReason(e.target.value as ReturnReason)}>
                <option value="damaged_product">Damaged Product</option>
                <option value="wrong_product">Wrong Product</option>
                <option value="quality_issue">Quality Issue</option>
                <option value="other">Other</option>
              </select>
            </Field>
          </div>

          {loadedPurchase && (
            <>
              <div className="table-wrapper">
                <table className="cfp-table">
                  <thead>
                    <tr>
                      <th scope="col">Product</th>
                      <th scope="col" className="text-right">Purchased</th>
                      <th scope="col" className="text-right">Eligible</th>
                      <th scope="col">Return Qty</th>
                      <th scope="col" className="text-right">Purchase Rate</th>
                    </tr>
                  </thead>
                  <tbody>
                    {loadedPurchase.items.map((it: any) => {
                      const eligible = Math.max(0, Number(it.quantity_milli) - Number(it.returned_qty_milli));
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
                              className="w-24 min-h-7.5 px-2 border border-[#767676] rounded text-xs"
                              value={returnQtys[it.id] ?? '0'}
                              onChange={(e) => setReturnQtys((p) => ({ ...p, [it.id]: e.target.value }))}
                            />
                          </td>
                          <td className="text-right">{formatCurrency(it.purchase_price_paise, currency)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <Field label="Settlement Action" htmlFor="dn-action">
                  <select
                    id="dn-action"
                    className={inputClass}
                    value={settlementAction}
                    onChange={(e) => setSettlementAction(e.target.value as 'refund_received' | 'adjust_payable')}
                  >
                    <option value="adjust_payable">Adjust Against Supplier Payable</option>
                    <option value="refund_received">Refund Received from Supplier</option>
                  </select>
                </Field>
                {settlementAction === 'refund_received' && (
                  <Field label="Refund Method" htmlFor="dn-ref-method">
                    <select id="dn-ref-method" className={inputClass} value={refundMethod} onChange={(e) => setRefundMethod(e.target.value as PaymentMethod)}>
                      <option value="cash">Cash</option>
                      <option value="upi">UPI</option>
                      <option value="bank_transfer">Bank Transfer</option>
                    </select>
                  </Field>
                )}
                <Field label="Notes" htmlFor="dn-notes">
                  <input id="dn-notes" className={inputClass} value={notes} onChange={(e) => setNotes(e.target.value)} />
                </Field>
              </div>
            </>
          )}

          <div className="flex items-center justify-between pt-2 border-t border-[#E5E7EB]">
            <div className="text-sm font-bold">Total Debit Value: {formatCurrency(totalReturnValue, currency)}</div>
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => setCreateOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={submitting || !loadedPurchase}>
                {submitting ? 'Processing...' : 'Issue Debit Note'}
              </Button>
            </div>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
