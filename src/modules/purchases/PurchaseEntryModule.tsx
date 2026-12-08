import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { api } from '../../services/api';
import { useApp } from '../../stores/AppContext';
import {
  calculatePurchaseTotals,
  formatCurrency,
  fromMilliUnits,
  fromPaise,
  toISTDateString,
  toMilliUnits,
  toPaise,
} from '@shared/calculations';
import { Button, Card, Field, PageHeader, inputClass } from '../../components/UiPrimitives';
import type { PaymentMethod, ProductRecord, SupplierRecord } from '@shared/types';

interface PurchaseLine {
  uid: string;
  productId: number;
  productName: string;
  unitName: string;
  qtyStr: string;
  priceStr: string;
  discountStr: string;
}

export function PurchaseEntryModule() {
  const { activeBusiness, navPayload, navigate, notify } = useApp();
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [suppliers, setSuppliers] = useState<SupplierRecord[]>([]);
  const [accounts, setAccounts] = useState<Array<{ id: number; name: string }>>([]);

  const [editingPurchaseId, setEditingPurchaseId] = useState<number | null>(null);
  const [supplierId, setSupplierId] = useState<number>(0);
  const [supplierInvoiceNo, setSupplierInvoiceNo] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(toISTDateString());
  const [lines, setLines] = useState<PurchaseLine[]>([]);
  const [discountStr, setDiscountStr] = useState('0');
  const [additionalExpStr, setAdditionalExpStr] = useState('0');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [accountId, setAccountId] = useState<number | ''>('');
  const [paidStr, setPaidStr] = useState('0');
  const [paidEdited, setPaidEdited] = useState(false);
  const [notes, setNotes] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState(`pur-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  const [submitting, setSubmitting] = useState(false);

  const currency = activeBusiness?.currency || 'INR';

  const loadRefs = useCallback(async () => {
    const [pRes, sRes, aRes] = await Promise.all([
      api.listProducts<{ items: ProductRecord[] }>({ activeOnly: true, limit: 500 }),
      api.listSuppliers<{ items: SupplierRecord[] }>({ limit: 500 }),
      api.listAccounts<Array<{ id: number; name: string }>>(),
    ]);
    setProducts(pRes.items);
    setSuppliers(sRes.items);
    setAccounts(aRes);
    if (supplierId === 0 && sRes.items.length > 0) setSupplierId(sRes.items[0].id);
  }, [supplierId]);

  useEffect(() => {
    loadRefs();
  }, [loadRefs]);

  useEffect(() => {
    if (navPayload?.purchaseId) {
      api.getPurchase<any>(navPayload.purchaseId)
        .then((p) => {
          setEditingPurchaseId(p.id);
          setSupplierId(p.supplier_id);
          setSupplierInvoiceNo(p.supplier_invoice_no || '');
          setPurchaseDate(String(p.purchase_date).slice(0, 10));
          setDiscountStr(String(fromPaise(p.discount_paise || 0)));
          setAdditionalExpStr(String(fromPaise(p.additional_expenses_paise || 0)));
          setPaymentMethod(p.payment_method || 'cash');
          setPaidStr(String(fromPaise(p.paid_paise || 0)));
          setPaidEdited(true);
          setNotes(p.notes || '');
          setLines(
            p.items.map((it: any) => ({
              uid: `${it.id}-${Date.now()}`,
              productId: it.product_id,
              productName: it.product_name,
              unitName: it.unit_name || 'pcs',
              qtyStr: String(fromMilliUnits(it.quantity_milli)),
              priceStr: String(fromPaise(it.purchase_price_paise)),
              discountStr: String(fromPaise(it.discount_paise || 0)),
            }))
          );
        })
        .catch(() => {});
    }
  }, [navPayload]);

  const addProduct = (productId: number) => {
    const prod = products.find((p) => p.id === productId);
    if (!prod) return;
    setLines((prev) => [
      ...prev,
      {
        uid: `${prod.id}-${Date.now()}-${Math.random()}`,
        productId: prod.id,
        productName: prod.name,
        unitName: prod.unitShortName || 'pcs',
        qtyStr: '1',
        priceStr: String(fromPaise(prod.purchasePricePaise)),
        discountStr: '0',
      },
    ]);
  };

  const calc = useMemo(() => {
    const mapped = lines.map((l) => ({
      quantityMilli: toMilliUnits(l.qtyStr),
      purchasePricePaise: toPaise(l.priceStr),
      discountPaise: toPaise(l.discountStr),
    }));
    const prelim = calculatePurchaseTotals({
      items: mapped,
      discountPaise: toPaise(discountStr),
      additionalExpensesPaise: toPaise(additionalExpStr),
      paidPaise: 0,
    });
    const effectivePaid = paymentMethod === 'credit' ? 0 : paidEdited ? toPaise(paidStr) : prelim.grandTotalPaise;
    return calculatePurchaseTotals({
      items: mapped,
      discountPaise: toPaise(discountStr),
      additionalExpensesPaise: toPaise(additionalExpStr),
      paidPaise: effectivePaid,
    });
  }, [lines, discountStr, additionalExpStr, paymentMethod, paidEdited, paidStr]);

  const handleSubmit = async (status: 'confirmed' | 'draft') => {
    if (submitting) return;
    if (!supplierId) {
      notify('error', 'Supplier Required', 'Create or select a supplier first.');
      return;
    }
    if (lines.length === 0) {
      notify('error', 'No Items', 'Add at least one product to this purchase.');
      return;
    }

    const sup = suppliers.find((s) => s.id === supplierId);
    const payload = {
      supplierId,
      supplierName: sup?.name ?? '',
      supplierInvoiceNo,
      purchaseDate: `${purchaseDate}T${new Date().toISOString().slice(11)}`,
      items: lines.map((l) => ({
        productId: l.productId,
        productName: l.productName,
        unitName: l.unitName,
        quantityMilli: toMilliUnits(l.qtyStr),
        purchasePricePaise: toPaise(l.priceStr),
        discountPaise: toPaise(l.discountStr),
      })),
      discountPaise: toPaise(discountStr),
      additionalExpensesPaise: toPaise(additionalExpStr),
      paidPaise: calc.appliedPaidPaise,
      paymentMethod,
      accountId: accountId || null,
      notes,
      status,
      idempotencyKey,
    };

    setSubmitting(true);
    try {
      if (editingPurchaseId) {
        const res = await api.editPurchase<any>(editingPurchaseId, payload);
        notify('success', 'Purchase Updated', `${res.purchase_number} reconciled with inventory.`);
      } else {
        const res = await api.createPurchase<any>(payload);
        notify('success', status === 'draft' ? 'Draft Saved' : 'Purchase Confirmed', `${res.purchase_number} • ${formatCurrency(res.total_paise, currency)}`);
      }
      setEditingPurchaseId(null);
      setLines([]);
      setSupplierInvoiceNo('');
      setDiscountStr('0');
      setAdditionalExpStr('0');
      setPaidEdited(false);
      setNotes('');
      setIdempotencyKey(`pur-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
      navigate('purchase-register');
    } catch (err) {
      notify('error', 'Purchase Failed', err instanceof Error ? err.message : 'Unable to save purchase.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={editingPurchaseId ? 'Edit Purchase (With Stock Reconciliation)' : 'New Purchase Entry'}
        subtitle="Confirmed purchases automatically update stock ledger and Weighted Average Cost"
        actions={
          <Button variant="secondary" size="sm" onClick={() => navigate('suppliers')}>
            <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Add Supplier
          </Button>
        }
      />

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <div className="xl:col-span-8 flex flex-col gap-4">
          <Card className="p-4 flex flex-col gap-3">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              <Field label="Select Supplier" htmlFor="pur-supplier" required>
                <select
                  id="pur-supplier"
                  className={inputClass}
                  value={supplierId}
                  onChange={(e) => setSupplierId(Number(e.target.value))}
                >
                  <option value={0}>Choose supplier...</option>
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Supplier Invoice No" htmlFor="pur-sup-inv">
                <input
                  id="pur-sup-inv"
                  className={inputClass}
                  value={supplierInvoiceNo}
                  onChange={(e) => setSupplierInvoiceNo(e.target.value)}
                  placeholder="Supplier bill reference"
                />
              </Field>
              <Field label="Purchase Date" htmlFor="pur-date">
                <input id="pur-date" type="date" className={inputClass} value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} />
              </Field>
            </div>

            <Field label="Add Product to Purchase" htmlFor="pur-add-prod">
              <select
                id="pur-add-prod"
                className={inputClass}
                value=""
                onChange={(e) => {
                  if (e.target.value) addProduct(Number(e.target.value));
                }}
              >
                <option value="">Select a product to add...</option>
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name} (Current Stock: {fromMilliUnits(p.currentStockMilli)} {p.unitShortName || 'pcs'} • Last Purchase: {formatCurrency(p.purchasePricePaise, currency)})
                  </option>
                ))}
              </select>
            </Field>
          </Card>

          <div className="table-wrapper purchase-table-wrapper">
            <table className="cfp-table">
              <thead>
                <tr>
                  <th scope="col">Product</th>
                  <th scope="col">Qty</th>
                  <th scope="col">Unit</th>
                  <th scope="col">Purchase Rate</th>
                  <th scope="col">Discount (₹)</th>
                  <th scope="col" className="text-right">Line Total</th>
                  <th scope="col" className="w-10"></th>
                </tr>
              </thead>
              <tbody>
                {lines.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="text-center py-8 text-xs text-[#6B7280]">
                      Select products above to add purchase lines.
                    </td>
                  </tr>
                ) : (
                  lines.map((l, idx) => (
                    <tr key={l.uid}>
                      <td className="font-medium">{l.productName}</td>
                      <td>
                        <input
                          type="text"
                          inputMode="decimal"
                          className="w-20 min-h-7.5 px-2 border border-[#767676] rounded text-xs"
                          value={l.qtyStr}
                          onChange={(e) => setLines((p) => p.map((x) => (x.uid === l.uid ? { ...x, qtyStr: e.target.value } : x)))}
                        />
                      </td>
                      <td className="text-xs text-[#6B7280]">{l.unitName}</td>
                      <td>
                        <input
                          type="text"
                          inputMode="decimal"
                          className="w-24 min-h-7.5 px-2 border border-[#767676] rounded text-xs"
                          value={l.priceStr}
                          onChange={(e) => setLines((p) => p.map((x) => (x.uid === l.uid ? { ...x, priceStr: e.target.value } : x)))}
                        />
                      </td>
                      <td>
                        <input
                          type="text"
                          inputMode="decimal"
                          className="w-20 min-h-7.5 px-2 border border-[#767676] rounded text-xs"
                          value={l.discountStr}
                          onChange={(e) => setLines((p) => p.map((x) => (x.uid === l.uid ? { ...x, discountStr: e.target.value } : x)))}
                        />
                      </td>
                      <td className="text-right font-semibold">{formatCurrency(calc.lineTotalsPaise[idx] ?? 0, currency)}</td>
                      <td>
                        <button type="button" onClick={() => setLines((p) => p.filter((x) => x.uid !== l.uid))} className="p-1 text-[#991B1B] cursor-pointer">
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        <Card className="xl:col-span-4 p-4 flex flex-col gap-3">
          <div className="flex justify-between text-xs">
            <span className="text-[#6B7280]">Subtotal</span>
            <span className="font-semibold tabular-nums">{formatCurrency(calc.subtotalPaise, currency)}</span>
          </div>

          <Field label="Overall Purchase Discount (₹)" htmlFor="pur-disc">
            <input id="pur-disc" type="text" inputMode="decimal" className={inputClass} value={discountStr} onChange={(e) => setDiscountStr(e.target.value)} />
          </Field>

          <Field label="Additional Expenses / Freight (₹)" htmlFor="pur-exp" hint="Apportioned into product Weighted Average Cost">
            <input id="pur-exp" type="text" inputMode="decimal" className={inputClass} value={additionalExpStr} onChange={(e) => setAdditionalExpStr(e.target.value)} />
          </Field>

          <div className="flex justify-between items-baseline border-y border-[#111111] py-2">
            <span className="text-sm font-bold">Total Purchase</span>
            <span className="text-xl font-bold tabular-nums">{formatCurrency(calc.grandTotalPaise, currency)}</span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <Field label="Payment Method" htmlFor="pur-pm">
              <select
                id="pur-pm"
                className={inputClass}
                value={paymentMethod}
                onChange={(e) => {
                  const m = e.target.value as PaymentMethod;
                  setPaymentMethod(m);
                  if (m === 'credit') {
                    setPaidEdited(true);
                    setPaidStr('0');
                  } else {
                    setPaidEdited(false);
                  }
                }}
              >
                <option value="cash">Cash</option>
                <option value="upi">UPI</option>
                <option value="card">Card</option>
                <option value="bank_transfer">Bank Transfer</option>
                <option value="credit">Credit (Pay Later)</option>
              </select>
            </Field>
            <Field label="Account" htmlFor="pur-acct">
              <select id="pur-acct" className={inputClass} disabled={paymentMethod === 'credit'} value={accountId} onChange={(e) => setAccountId(e.target.value ? Number(e.target.value) : '')}>
                <option value="">Auto</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          <Field label="Amount Paid Now" htmlFor="pur-paid" hint={`Remaining Payable: ${formatCurrency(calc.balancePaise, currency)}`}>
            <input
              id="pur-paid"
              type="text"
              inputMode="decimal"
              disabled={paymentMethod === 'credit'}
              className={inputClass}
              value={paymentMethod === 'credit' ? '0' : paidEdited ? paidStr : String(fromPaise(calc.grandTotalPaise))}
              onChange={(e) => {
                setPaidEdited(true);
                setPaidStr(e.target.value);
              }}
            />
          </Field>

          <Field label="Notes" htmlFor="pur-notes">
            <input id="pur-notes" className={inputClass} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>

          <Button size="lg" disabled={submitting || lines.length === 0} onClick={() => handleSubmit('confirmed')}>
            {submitting ? 'Saving...' : editingPurchaseId ? 'Save Updated Purchase' : 'Confirm Purchase & Add Stock'}
          </Button>
          {!editingPurchaseId && (
            <Button variant="secondary" disabled={submitting || lines.length === 0} onClick={() => handleSubmit('draft')}>
              Save as Draft
            </Button>
          )}
        </Card>
      </div>
    </div>
  );
}
