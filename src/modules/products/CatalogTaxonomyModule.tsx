import React, { useCallback, useEffect, useState } from 'react';
import { Edit3, Plus, Trash2 } from 'lucide-react';
import { api } from '../../services/api';
import { useApp } from '../../stores/AppContext';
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

export function CatalogTaxonomyModule({ mode }: { mode: 'categories' | 'brands' | 'units' }) {
  const { refreshTick, notify } = useApp();
  const [rows, setRows] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);

  const [editId, setEditId] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [shortName, setShortName] = useState('');
  const [decimals, setDecimals] = useState('0');
  const [description, setDescription] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const data =
        mode === 'categories'
          ? await api.listCategories<any[]>()
          : mode === 'brands'
            ? await api.listBrands<any[]>()
            : await api.listUnits<any[]>();
      setRows(data);
    } catch (err) {
      notify('error', 'Load Error', err instanceof Error ? err.message : 'Unable to load records.');
    } finally {
      setLoading(false);
    }
  }, [mode, notify]);

  useEffect(() => {
    loadData();
  }, [loadData, refreshTick]);

  const openNew = () => {
    setEditId(null);
    setName('');
    setShortName('');
    setDecimals('0');
    setDescription('');
    setModalOpen(true);
  };

  const openEdit = (r: any) => {
    setEditId(r.id);
    setName(r.name);
    setShortName(r.shortName || '');
    setDecimals(String(r.decimalPlaces ?? 0));
    setDescription(r.description || '');
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (mode === 'categories') {
        await api.saveCategory({ id: editId ?? undefined, name, description });
      } else if (mode === 'brands') {
        await api.saveBrand({ id: editId ?? undefined, name, description });
      } else {
        await api.saveUnit({ id: editId ?? undefined, name, shortName, decimalPlaces: Number(decimals) || 0 });
      }
      setModalOpen(false);
      await loadData();
      notify('success', 'Saved', `${name} saved successfully.`);
    } catch (err) {
      notify('error', 'Save Failed', err instanceof Error ? err.message : 'Unable to save.');
    }
  };

  const title = mode === 'categories' ? 'Product Categories' : mode === 'brands' ? 'Brands' : 'Measurement Units';

  const columns: TableColumn<any>[] = [
    { key: 'name', header: 'Name', sortable: true, sortValue: (r) => r.name, render: (r) => <strong>{r.name}</strong> },
    ...(mode === 'units'
      ? [
          { key: 'shortName', header: 'Short Code', render: (r: any) => r.shortName },
          { key: 'decimals', header: 'Decimal Places', render: (r: any) => r.decimalPlaces },
        ]
      : [{ key: 'description', header: 'Description', render: (r: any) => r.description || '—' }]),
    { key: 'products', header: 'Products', align: 'right', render: (r) => r.productCount ?? 0 },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge label={r.isActive ? 'ACTIVE' : 'INACTIVE'} tone={r.isActive ? 'solid' : 'neutral'} /> },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) => (
        <div className="flex gap-1">
          <Button size="sm" variant="ghost" aria-label={`Edit ${r.name}`} onClick={() => openEdit(r)}>
            <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
          </Button>
          {mode === 'categories' && (
            <Button
              size="sm"
              variant="ghost"
              aria-label={`Delete ${r.name}`}
              onClick={async () => {
                try {
                  await api.deleteCategory(r.id);
                  await loadData();
                  notify('success', 'Deleted', 'Category removed.');
                } catch (err) {
                  await loadData();
                  notify('info', 'Category Deactivated', err instanceof Error ? err.message : 'Deactivated.');
                }
              }}
            >
              <Trash2 className="w-3.5 h-3.5 text-[#991B1B]" aria-hidden="true" />
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={title}
        subtitle={`Organize your product catalog by ${mode}`}
        actions={
          <Button onClick={openNew}>
            <Plus className="w-4 h-4" aria-hidden="true" /> Add {mode === 'categories' ? 'Category' : mode === 'brands' ? 'Brand' : 'Unit'}
          </Button>
        }
      />

      <DataTable caption={title} columns={columns} rows={rows} rowKey={(r) => r.id} loading={loading} />

      <ModalDialog open={modalOpen} onClose={() => setModalOpen(false)} title={`${editId ? 'Edit' : 'Add'} ${title}`} size="sm">
        <form onSubmit={handleSave} className="flex flex-col gap-3">
          <Field label="Name" htmlFor="tax-name" required>
            <input id="tax-name" className={inputClass} value={name} onChange={(e) => setName(e.target.value)} required />
          </Field>
          {mode === 'units' ? (
            <>
              <Field label="Short Symbol (e.g. pcs, kg, L)" htmlFor="tax-short" required>
                <input id="tax-short" className={inputClass} value={shortName} onChange={(e) => setShortName(e.target.value)} required />
              </Field>
              <Field label="Decimal Precision (0 to 3)" htmlFor="tax-dec">
                <input id="tax-dec" type="number" min={0} max={3} className={inputClass} value={decimals} onChange={(e) => setDecimals(e.target.value)} />
              </Field>
            </>
          ) : (
            <Field label="Description" htmlFor="tax-desc">
              <textarea id="tax-desc" rows={2} className={inputClass} value={description} onChange={(e) => setDescription(e.target.value)} />
            </Field>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button type="submit">Save</Button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
