import React, { useCallback, useEffect, useState } from 'react';
import { ArrowRightLeft, Download, Edit3, Eye, Plus, Printer, Trash2 } from 'lucide-react';
import { api } from '../../services/api';
import { useApp } from '../../stores/AppContext';
import {
  calculateInvoiceTotals,
  formatCurrency,
  formatDateTimeIST,
  formatQuantity,
  fromPaise,
  toISTDateString,
  toMilliUnits,
  toPaise,
} from '@shared/calculations';
import { buildGenericDocumentHtml, getPrintPageOptions } from '../../utils/printTemplates';
import {
  Button,
  DataTable,
  Field,
  ModalDialog,
  PageHeader,
  StatusBadge,
  type TableColumn,
  inputClass,
} from '../../components/UiPrimitives';
import type { CustomerRecord, ProductRecord } from '@shared/types';

export function QuotationsModule() {
  const { activeBusiness, defaultPrintableTemplate, customLogoDataUri, defaultLogoDataUri, dateFrom, dateTo, setDateRange, navigate, refreshTick, notify } = useApp();
  const [quotes, setQuotes] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [editingQuoteId, setEditingQuoteId] = useState<number | null>(null);
  const [formLoading, setFormLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [previewDocument, setPreviewDocument] = useState<{ html: string; number: string } | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');

  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);

  const [customerId, setCustomerId] = useState<number>(0);
  const [quoteDate, setQuoteDate] = useState(toISTDateString());
  const [validUntil, setValidUntil] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<Array<{ productId: number; productName: string; description: string; unitName: string; qtyStr: string; rateStr: string }>>([]);

  const currency = activeBusiness?.currency || 'INR';

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [qRes, pRes, cRes] = await Promise.all([
        api.listQuotations<{ items: any[] }>({
          search,
          status: statusFilter,
          dateFrom,
          dateTo,
          limit: 100,
        }),
        api.listProducts<{ items: ProductRecord[] }>({ activeOnly: true, limit: 300 }),
        api.listCustomers<{ items: CustomerRecord[] }>({ limit: 300 }),
      ]);
      setQuotes(qRes.items);
      setProducts(pRes.items);
      setCustomers(cRes.items);
      if (customerId === 0 && cRes.items.length > 0) setCustomerId(cRes.items[0].id);
    } catch (err) {
      notify('error', 'Load Error', err instanceof Error ? err.message : 'Unable to load quotations.');
    } finally {
      setLoading(false);
    }
  }, [customerId, search, statusFilter, dateFrom, dateTo, notify]);

  useEffect(() => {
    loadAll();
  }, [loadAll, refreshTick]);

  const addProduct = (prodId: number) => {
    const p = products.find((x) => x.id === prodId);
    if (!p) return;
    setLines((prev) => [
      ...prev,
      {
        productId: p.id,
        productName: p.name,
        description: p.description || '',
        unitName: p.unitShortName || 'pcs',
        qtyStr: '1',
        rateStr: String(fromPaise(p.sellingPricePaise)),
      },
    ]);
  };

  const resetForm = () => {
    setEditingQuoteId(null);
    setCustomerId(customers[0]?.id ?? 0);
    setQuoteDate(toISTDateString());
    setValidUntil('');
    setNotes('');
    setLines([]);
  };

  const openNewQuotation = () => {
    resetForm();
    setCreateOpen(true);
  };

  const openEditQuotation = async (quoteId: number) => {
    setEditingQuoteId(quoteId);
    setCreateOpen(true);
    setFormLoading(true);
    try {
      const quote = await api.getQuotation<any>(quoteId);
      if (quote.status !== 'draft' && quote.status !== 'sent') {
        throw new Error('Only draft or sent quotations can be edited.');
      }

      if (quote.customer_id && !customers.some((customer) => customer.id === quote.customer_id)) {
        const { customer } = await api.getCustomerDetails<{ customer: CustomerRecord }>(quote.customer_id);
        setCustomers((current) => current.some((item) => item.id === customer.id) ? current : [...current, customer]);
      }

      setCustomerId(Number(quote.customer_id ?? 0));
      setQuoteDate(String(quote.quote_date).slice(0, 10));
      setValidUntil(String(quote.valid_until ?? '').slice(0, 10));
      setNotes(String(quote.notes ?? ''));
      setLines(quote.items.map((item: any) => ({
        productId: Number(item.product_id),
        productName: String(item.product_name),
        description: String(item.description ?? ''),
        unitName: String(item.unit_name || 'pcs'),
        qtyStr: String(Number(item.quantity_milli) / 1000),
        rateStr: String(fromPaise(Number(item.rate_paise))),
      })));
    } catch (err) {
      setCreateOpen(false);
      setEditingQuoteId(null);
      notify('error', 'Edit Failed', err instanceof Error ? err.message : 'Unable to load quotation details.');
    } finally {
      setFormLoading(false);
    }
  };

  const totals = calculateInvoiceTotals({
    items: lines.map((l) => ({
      quantityMilli: toMilliUnits(l.qtyStr),
      ratePaise: toPaise(l.rateStr),
      discountType: 'none',
      discountValue: 0,
    })),
    overallDiscountType: 'none',
    overallDiscountValue: 0,
    autoRoundOff: true,
    paidPaise: 0,
  });

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (lines.length === 0) {
      notify('error', 'No Items', 'Add at least one product to the quotation.');
      return;
    }
    const cust = customers.find((c) => c.id === customerId);
    setSaving(true);
    try {
      const input = {
        customerId: cust?.id ?? null,
        customerName: cust?.name ?? 'Walk-in Customer',
        customerPhone: cust?.phone ?? '',
        quoteDate: `${quoteDate}T00:00:00.000Z`,
        validUntil: validUntil || null,
        items: lines.map((l) => ({
          productId: l.productId,
          productName: l.productName,
          description: l.description,
          unitName: l.unitName,
          quantityMilli: toMilliUnits(l.qtyStr),
          ratePaise: toPaise(l.rateStr),
          discountType: 'none',
          discountValue: 0,
        })),
        overallDiscountType: 'none',
        overallDiscountValue: 0,
        autoRoundOff: true,
        notes,
      };
      if (editingQuoteId !== null) {
        await api.updateQuotation(editingQuoteId, input);
      } else {
        await api.createQuotation({ ...input, status: 'sent' });
      }
      setCreateOpen(false);
      resetForm();
      await loadAll();
      notify('success', editingQuoteId !== null ? 'Quotation Updated' : 'Quotation Created', 'Quotation saved successfully.');
    } catch (err) {
      notify('error', 'Save Failed', err instanceof Error ? err.message : 'Unable to save quotation.');
    } finally {
      setSaving(false);
    }
  };

  const buildQuoteHtml = async (quoteId: number) => {
    if (!activeBusiness) return { html: '', number: 'quote' };
    const q = await api.getQuotation<any>(quoteId);
    const customer = q.customer_id
      ? (await api.getCustomerDetails<{ customer: CustomerRecord }>(q.customer_id)).customer
      : undefined;
    const customerAddress =
      customer?.address ||
      [
        customer?.billingAddress?.line1,
        customer?.billingAddress?.line2,
        customer?.billingAddress?.landmark,
        customer?.billingAddress?.area,
        customer?.billingAddress?.city,
        customer?.billingAddress?.district,
        customer?.billingAddress?.state,
        customer?.billingAddress?.pincode,
        customer?.billingAddress?.country,
      ]
        .filter(Boolean)
        .join(', ');
    const html = buildGenericDocumentHtml({
      title: 'QUOTATION / ESTIMATE',
      docNumber: q.quote_number,
      docDate: formatDateTimeIST(q.quote_date, { dateOnly: true }),
      validUntil: q.valid_until
        ? formatDateTimeIST(`${q.valid_until}T12:00:00.000Z`, { dateOnly: true })
        : undefined,
      documentType: 'quotation',
      partyLabel: 'Customer',
      partyDetails: [
        q.customer_name || customer?.name || '',
        customer?.customerCode ? `Customer Code: ${customer.customerCode}` : '',
        customer?.contactPerson ? `Contact Person: ${customer.contactPerson}` : '',
        q.customer_phone || customer?.phone ? `Phone: ${q.customer_phone || customer?.phone}` : '',
        customer?.email ? `Email: ${customer.email}` : '',
        customerAddress ? `Address: ${customerAddress}` : '',
      ],
      business: activeBusiness,
      logoDataUri: customLogoDataUri || defaultLogoDataUri,
      template: defaultPrintableTemplate,
      headers: ['Product', 'Qty', 'Unit', 'Rate', 'Amount'],
      columnAlignments: ['left', 'center', 'center', 'right', 'right'],
      rowDescriptions: q.items.map((it: any) => it.description || ''),
      rows: q.items.map((it: any) => [
        it.product_name,
        formatQuantity(it.quantity_milli),
        it.unit_name || 'pcs',
        formatCurrency(it.rate_paise, currency),
        formatCurrency(it.line_total_paise, currency),
      ]),
      summaryLines: [
        { label: 'Estimated Total', value: formatCurrency(q.total_paise, currency), bold: true },
      ],
      notes: q.notes,
      termsAndConditions: activeBusiness.termsAndConditions,
      fullPage: true,
    });
    return { html, number: q.quote_number };
  };

  const closeQuotationForm = () => {
    if (saving) return;
    setCreateOpen(false);
    resetForm();
  };

  const openQuotePreview = async (quoteId: number) => {
    try {
      setPreviewDocument(await buildQuoteHtml(quoteId));
    } catch (err) {
      notify('error', 'Preview Failed', err instanceof Error ? err.message : 'Unable to preview quotation.');
    }
  };

  const printQuote = async (quoteId: number) => {
    try {
      const { html } = await buildQuoteHtml(quoteId);
      await api.printDocument(html, getPrintPageOptions(defaultPrintableTemplate));
    } catch (err) {
      notify('error', 'Print Failed', err instanceof Error ? err.message : 'Unable to print quotation.');
    }
  };

  const downloadQuote = async (quoteId: number) => {
    try {
      const { html, number } = await buildQuoteHtml(quoteId);
      const res = await api.exportPdf(html, {
        suggestedFilename: `${number}.pdf`,
        ...getPrintPageOptions(defaultPrintableTemplate),
      });
      if (res.filePath) notify('success', 'PDF Saved', res.filePath);
    } catch (err) {
      notify('error', 'PDF Export Failed', err instanceof Error ? err.message : 'Unable to export quotation.');
    }
  };

  const columns: TableColumn<any>[] = [
    { key: 'quote_number', header: 'Quote No', sortable: true, sortValue: (r) => r.quote_number, render: (r) => <strong>{r.quote_number}</strong> },
    { key: 'quote_date', header: 'Date', render: (r) => formatDateTimeIST(r.quote_date, { dateOnly: true }) },
    { key: 'customer_name', header: 'Customer', render: (r) => r.customer_name },
    {
      key: 'valid_until',
      header: 'Valid Until',
      render: (r) => r.valid_until
        ? formatDateTimeIST(`${String(r.valid_until).slice(0, 10)}T12:00:00.000Z`, { dateOnly: true })
        : '—',
    },
    { key: 'total', header: 'Amount', align: 'right', render: (r) => <strong>{formatCurrency(r.total_paise, currency)}</strong> },
    {
      key: 'status',
      header: 'Status',
      render: (r) => (
        <StatusBadge
          label={String(r.status).toUpperCase()}
          tone={
            r.status === 'converted' ? 'solid'
              : r.status === 'cancelled' ? 'danger'
                : r.status === 'accepted' ? 'success'
                  : r.status === 'expired' ? 'warn'
                    : 'neutral'
          }
        />
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) => (
        <div className="flex flex-wrap items-center gap-1">
          {r.status !== 'converted' && r.status !== 'cancelled' && (
            <Button size="sm" onClick={() => navigate('billing', { quotationId: r.id })}>
              <ArrowRightLeft className="w-3.5 h-3.5" aria-hidden="true" /> Convert to Bill
            </Button>
          )}
          {(r.status === 'draft' || r.status === 'sent') && (
            <Button
              size="sm"
              variant="ghost"
              aria-label={`Edit ${r.quote_number}`}
              title={`Edit ${r.quote_number}`}
              onClick={() => openEditQuotation(r.id)}
            >
              <Edit3 className="w-3.5 h-3.5" aria-hidden="true" /> Edit
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            aria-label={`Preview ${r.quote_number}`}
            title={`Preview ${r.quote_number}`}
            onClick={() => openQuotePreview(r.id)}
          >
            <Eye className="w-3.5 h-3.5" aria-hidden="true" /> Preview
          </Button>
          <Button size="sm" variant="ghost" aria-label={`Print ${r.quote_number}`} title={`Print ${r.quote_number}`} onClick={() => printQuote(r.id)}>
            <Printer className="w-3.5 h-3.5" aria-hidden="true" />
          </Button>
          <Button size="sm" variant="ghost" aria-label={`Download PDF ${r.quote_number}`} title={`Download PDF ${r.quote_number}`} onClick={() => downloadQuote(r.id)}>
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Quotations & Estimates"
        subtitle={
          dateFrom === dateTo
            ? `Quotations for ${dateFrom}`
            : `Quotations from ${dateFrom} to ${dateTo}`
        }
        actions={
          <Button onClick={openNewQuotation}>
            <Plus className="w-4 h-4" aria-hidden="true" /> New Quotation
          </Button>
        }
      />

      <div className="rounded-lg border border-[#E5E7EB] bg-[#FFFFFF] p-3">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-5">
          <Field label="Search Quotation or Customer" htmlFor="quotation-search" className="md:col-span-2">
            <input
              id="quotation-search"
              type="search"
              className={inputClass}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Quotation number, customer name, or phone..."
            />
          </Field>
          <Field label="Quotation Status" htmlFor="quotation-status">
            <select
              id="quotation-status"
              className={inputClass}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
            >
              <option value="all">All Statuses</option>
              <option value="draft">Draft</option>
              <option value="sent">Sent</option>
              <option value="accepted">Accepted</option>
              <option value="rejected">Rejected</option>
              <option value="converted">Converted</option>
              <option value="expired">Expired</option>
            </select>
          </Field>
          <Field label="From Date" htmlFor="quotation-date-from">
            <input
              id="quotation-date-from"
              type="date"
              className={inputClass}
              value={dateFrom}
              onChange={(e) => setDateRange('custom', e.target.value, dateTo)}
            />
          </Field>
          <Field label="To Date" htmlFor="quotation-date-to">
            <input
              id="quotation-date-to"
              type="date"
              className={inputClass}
              value={dateTo}
              onChange={(e) => setDateRange('custom', dateFrom, e.target.value)}
            />
          </Field>
        </div>
      </div>

      <DataTable caption="Quotations" columns={columns} rows={quotes} rowKey={(r) => r.id} loading={loading} />

      <ModalDialog
        open={createOpen}
        onClose={closeQuotationForm}
        title={editingQuoteId === null ? 'Create Quotation / Estimate' : 'Edit Quotation'}
        size="wide"
      >
        {formLoading ? (
          <div className="py-12 text-center text-sm text-[#6B7280]" role="status">Loading quotation details…</div>
        ) : (
        <form onSubmit={handleSave} className="flex flex-col gap-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <Field label="Customer" htmlFor="qt-cust">
              <select id="qt-cust" className={inputClass} value={customerId} onChange={(e) => setCustomerId(Number(e.target.value))}>
                <option value={0}>Walk-in Customer</option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.phone ? `(${c.phone})` : ''}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Quote Date" htmlFor="qt-date">
              <input id="qt-date" type="date" className={inputClass} value={quoteDate} onChange={(e) => setQuoteDate(e.target.value)} />
            </Field>
            <Field label="Valid Until" htmlFor="qt-valid">
              <input id="qt-valid" type="date" className={inputClass} value={validUntil} onChange={(e) => setValidUntil(e.target.value)} />
            </Field>
          </div>

          <Field label="Add Product" htmlFor="qt-add-prod">
            <select
              id="qt-add-prod"
              className={inputClass}
              value=""
              onChange={(e) => {
                if (e.target.value) addProduct(Number(e.target.value));
              }}
            >
              <option value="">Select a product to add...</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} — {formatCurrency(p.sellingPricePaise, currency)}
                </option>
              ))}
            </select>
          </Field>

          {lines.length > 0 && (
            <div className="table-wrapper">
              <table className="cfp-table">
                <thead>
                  <tr>
                    <th scope="col">Product</th>
                    <th scope="col">Qty</th>
                    <th scope="col">Rate</th>
                    <th scope="col" className="text-right">Line Total</th>
                    <th scope="col" className="w-10"></th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l, idx) => (
                    <tr key={idx}>
                      <td>
                        <div className="font-medium">{l.productName}</div>
                        <label className="mt-1 block text-[11px] text-[#6B7280]" htmlFor={`qt-item-description-${idx}`}>Description</label>
                        <textarea
                          id={`qt-item-description-${idx}`}
                          aria-label={`Description for ${l.productName}`}
                          rows={2}
                          className="mt-1 w-full min-w-40 rounded border border-[#767676] px-2 py-1 text-xs"
                          placeholder="Optional item description"
                          value={l.description}
                          onChange={(e) => setLines((prev) => prev.map((line, i) => (i === idx ? { ...line, description: e.target.value } : line)))}
                        />
                      </td>
                      <td>
                        <input
                          type="text"
                          inputMode="decimal"
                          className="w-20 min-h-7.5 px-2 border border-[#767676] rounded text-xs"
                          value={l.qtyStr}
                          onChange={(e) => setLines((p) => p.map((x, i) => (i === idx ? { ...x, qtyStr: e.target.value } : x)))}
                        />
                      </td>
                      <td>
                        <input
                          type="text"
                          inputMode="decimal"
                          className="w-24 min-h-7.5 px-2 border border-[#767676] rounded text-xs"
                          value={l.rateStr}
                          onChange={(e) => setLines((p) => p.map((x, i) => (i === idx ? { ...x, rateStr: e.target.value } : x)))}
                        />
                      </td>
                      <td className="text-right font-semibold">{formatCurrency(totals.lineResults[idx]?.lineTotalPaise ?? 0, currency)}</td>
                      <td>
                        <button type="button" onClick={() => setLines((p) => p.filter((_, i) => i !== idx))} className="p-1 text-[#991B1B] cursor-pointer">
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          <div className="flex items-center justify-between pt-2 border-t border-[#E5E7EB]">
            <div className="text-sm font-bold">Quotation Total: {formatCurrency(totals.grandTotalPaise, currency)}</div>
            <div className="flex gap-2">
              <Button variant="secondary" onClick={closeQuotationForm} disabled={saving}>Cancel</Button>
              <Button type="submit" disabled={saving}>
                {saving ? 'Saving…' : editingQuoteId === null ? 'Save Quotation' : 'Save Changes'}
              </Button>
            </div>
          </div>
        </form>
        )}
      </ModalDialog>

      <ModalDialog
        open={Boolean(previewDocument)}
        onClose={() => setPreviewDocument(null)}
        title={`Quotation Preview${previewDocument ? ` — ${previewDocument.number}` : ''}`}
        size="wide"
        footer={
          previewDocument && (
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setPreviewDocument(null)}>Close</Button>
              <Button
                variant="secondary"
                onClick={async () => {
                  try {
                    await api.printDocument(previewDocument.html, getPrintPageOptions(defaultPrintableTemplate));
                  } catch (err) {
                    notify('error', 'Print Failed', err instanceof Error ? err.message : 'Unable to print quotation.');
                  }
                }}
              >
                <Printer className="w-3.5 h-3.5" aria-hidden="true" /> Print
              </Button>
              <Button
                onClick={async () => {
                  try {
                    const res = await api.exportPdf(previewDocument.html, {
                      suggestedFilename: `${previewDocument.number}.pdf`,
                      ...getPrintPageOptions(defaultPrintableTemplate),
                    });
                    if (res.filePath) notify('success', 'PDF Saved', res.filePath);
                  } catch (err) {
                    notify('error', 'PDF Export Failed', err instanceof Error ? err.message : 'Unable to export quotation.');
                  }
                }}
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" /> Save PDF
              </Button>
            </div>
          )
        }
      >
        {previewDocument && (
          <iframe
            title={`Preview ${previewDocument.number}`}
            srcDoc={previewDocument.html}
            className="w-full h-[70vh] min-h-105 rounded border border-[#E5E7EB] bg-white"
          />
        )}
      </ModalDialog>
    </div>
  );
}
