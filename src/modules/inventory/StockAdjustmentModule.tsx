import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { api } from '../../services/api';
import { useApp } from '../../stores/AppContext';
import { formatDateTimeIST, formatQuantity, fromMilliUnits, toISTDateString, toMilliUnits } from '@shared/calculations';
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
import type { ProductRecord } from '@shared/types';

type ReasonType = 'manual' | 'damaged' | 'wastage' | 'reconciliation' | 'opening' | 'transfer';

export function StockAdjustmentModule() {
  const { refreshTick, notify } = useApp();
  const [adjustments, setAdjustments] = useState<any[]>([]);
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);

  const [reasonType, setReasonType] = useState<ReasonType>('manual');
  const [adjustmentDate, setAdjustmentDate] = useState(toISTDateString());
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<Array<{ productId: number; name: string; currentMilli: number; qtyStr: string; note: string }>>([]);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [adjRes, prodRes] = await Promise.all([
        api.listStockAdjustments<{ items: any[] }>({ limit: 100 }),
        api.listProducts<{ items: ProductRecord[] }>({ limit: 500 }),
      ]);
      setAdjustments(adjRes.items);
      setProducts(prodRes.items);
    } catch (err) {
      notify('error', 'Load Error', err instanceof Error ? err.message : 'Unable to load adjustments.');
    } finally {
      setLoading(false);
    }
  }, [notify]);

  useEffect(() => {
    loadAll();
  }, [loadAll, refreshTick]);

  const addLine = (productId: number) => {
    const p = products.find((x) => x.id === productId);
    if (!p) return;
    setLines((prev) => [
      ...prev,
      {
        productId: p.id,
        name: p.name,
        currentMilli: p.currentStockMilli,
        qtyStr: reasonType === 'reconciliation' ? String(fromMilliUnits(p.currentStockMilli)) : '1',
        note: '',
      },
    ]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (lines.length === 0) {
      notify('error', 'No Items', 'Add at least one product to adjust.');
      return;
    }
    try {
      const res = await api.adjustInventory<{ adjustmentNumber: string }>({
        adjustmentDate: `${adjustmentDate}T${new Date().toISOString().slice(11)}`,
        reasonType,
        notes,
        items: lines.map((l) => ({
          productId: l.productId,
          quantityMilli: toMilliUnits(l.qtyStr),
          isPhysicalCount: reasonType === 'reconciliation',
          notes: l.note,
        })),
      });
      setModalOpen(false);
      setLines([]);
      setNotes('');
      await loadAll();
      notify('success', 'Adjustment Recorded', `${res.adjustmentNumber} applied to stock ledger.`);
    } catch (err) {
      notify('error', 'Adjustment Failed', err instanceof Error ? err.message : 'Unable to save adjustment.');
    }
  };

  const columns: TableColumn<any>[] = [
    { key: 'adjustment_number', header: 'Adjustment No', sortable: true, sortValue: (r) => r.adjustment_number, render: (r) => <strong>{r.adjustment_number}</strong> },
    { key: 'date', header: 'Date', render: (r) => formatDateTimeIST(r.adjustment_date, { dateOnly: true }) },
    { key: 'reason_type', header: 'Type', render: (r) => <StatusBadge label={String(r.reason_type).toUpperCase()} tone={r.reason_type === 'damaged' || r.reason_type === 'wastage' ? 'warn' : 'solid'} /> },
    { key: 'items', header: 'Products', align: 'right', render: (r) => r.item_count },
    { key: 'notes', header: 'Notes', render: (r) => r.notes || '—' },
    { key: 'created_by', header: 'By', render: (r) => r.created_by_name || 'System' },
  ];

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Stock Adjustments & Physical Reconciliation"
        subtitle="Record damaged stock, wastage, manual corrections, transfers, or physical stock count reconciliations"
        actions={
          <Button onClick={() => setModalOpen(true)}>
            <Plus className="w-4 h-4" aria-hidden="true" /> New Adjustment
          </Button>
        }
      />

      <DataTable caption="Stock Adjustments" columns={columns} rows={adjustments} rowKey={(r) => r.id} loading={loading} />

      <ModalDialog open={modalOpen} onClose={() => setModalOpen(false)} title="Record Stock Adjustment" size="wide">
        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <Field label="Adjustment Type" htmlFor="adj-type">
              <select id="adj-type" className={inputClass} value={reasonType} onChange={(e) => setReasonType(e.target.value as ReasonType)}>
                <option value="manual">Manual (+/- Qty)</option>
                <option value="damaged">Damaged Stock (-)</option>
                <option value="wastage">Wastage (-)</option>
                <option value="reconciliation">Physical Stock Reconciliation (Set Exact Count)</option>
                <option value="opening">Opening Stock (+)</option>
                <option value="transfer">Branch Transfer (-)</option>
              </select>
            </Field>
            <Field label="Date" htmlFor="adj-date">
              <input id="adj-date" type="date" className={inputClass} value={adjustmentDate} onChange={(e) => setAdjustmentDate(e.target.value)} />
            </Field>
            <Field label="Reason / Audit Note" htmlFor="adj-notes" required>
              <input id="adj-notes" className={inputClass} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Why is stock being adjusted?" required />
            </Field>
          </div>

          <Field label="Add Product" htmlFor="adj-add-prod">
            <select
              id="adj-add-prod"
              className={inputClass}
              value=""
              onChange={(e) => {
                if (e.target.value) addLine(Number(e.target.value));
              }}
            >
              <option value="">Select a product...</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} (Current: {formatQuantity(p.currentStockMilli)} {p.unitShortName || 'pcs'})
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
                    <th scope="col" className="text-right">System Stock</th>
                    <th scope="col">
                      {reasonType === 'reconciliation' ? 'Physical Counted Qty' : reasonType === 'damaged' || reasonType === 'wastage' ? 'Damaged / Waste Qty' : 'Delta Qty (+/-)'}
                    </th>
                    <th scope="col">Item Note</th>
                    <th scope="col" className="w-10"></th>
                  </tr>
                </thead>
                <tbody>
                  {lines.map((l, idx) => (
                    <tr key={idx}>
                      <td className="font-medium">{l.name}</td>
                      <td className="text-right">{formatQuantity(l.currentMilli)}</td>
                      <td>
                        <input
                          type="text"
                          className="w-28 min-h-[30px] px-2 border border-[#767676] rounded text-xs"
                          value={l.qtyStr}
                          onChange={(e) => setLines((p) => p.map((x, i) => (i === idx ? { ...x, qtyStr: e.target.value } : x)))}
                        />
                      </td>
                      <td>
                        <input
                          className="w-full min-h-[30px] px-2 border border-[#767676] rounded text-xs"
                          value={l.note}
                          onChange={(e) => setLines((p) => p.map((x, i) => (i === idx ? { ...x, note: e.target.value } : x)))}
                        />
                      </td>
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

          <div className="flex justify-end gap-2 pt-2 border-t border-[#E5E7EB]">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit">Apply Stock Adjustment</Button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
