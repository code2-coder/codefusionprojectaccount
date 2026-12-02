import React, { useCallback, useEffect, useState } from 'react';
import { Archive, Copy, Edit3, FileSpreadsheet, Plus, RotateCcw, Trash2, Upload } from 'lucide-react';
import { api } from '../../services/api';
import { useApp } from '../../stores/AppContext';
import { formatCurrency, formatQuantity, fromMilliUnits, fromPaise, toMilliUnits, toPaise } from '@shared/calculations';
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
import type { BrandRecord, CategoryRecord, ProductRecord, UnitRecord } from '@shared/types';

export function ProductsModule() {
  const { activeBusiness, refreshTick, confirm, notify } = useApp();
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [categories, setCategories] = useState<CategoryRecord[]>([]);
  const [brands, setBrands] = useState<BrandRecord[]>([]);
  const [units, setUnits] = useState<UnitRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);

  const [search, setSearch] = useState('');
  const [stockFilter, setStockFilter] = useState<'all' | 'low' | 'out' | 'in_stock'>('all');
  const [showArchived, setShowArchived] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [barcode, setBarcode] = useState('');
  const [categoryId, setCategoryId] = useState<number | ''>('');
  const [brandId, setBrandId] = useState<number | ''>('');
  const [unitId, setUnitId] = useState<number | ''>('');
  const [purchasePrice, setPurchasePrice] = useState('0');
  const [sellingPrice, setSellingPrice] = useState('0');
  const [wholesalePrice, setWholesalePrice] = useState('0');
  const [openingStock, setOpeningStock] = useState('0');
  const [minStock, setMinStock] = useState('5');
  const [description, setDescription] = useState('');
  const [warrantyMonths, setWarrantyMonths] = useState('0');
  const [serviceDetails, setServiceDetails] = useState('');
  const [hsnSac, setHsnSac] = useState('');
  const [gstRate, setGstRate] = useState('0');
  const [imagePath, setImagePath] = useState('');
  const [isActive, setIsActive] = useState(true);

  const currency = activeBusiness?.currency || 'INR';

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [prodRes, catRes, brRes, unRes] = await Promise.all([
        api.listProducts<{ items: ProductRecord[]; total: number }>({
          search,
          stockFilter,
          includeArchived: showArchived,
          limit: 50,
          offset: (page - 1) * 50,
        }),
        api.listCategories<CategoryRecord[]>(),
        api.listBrands<BrandRecord[]>(),
        api.listUnits<UnitRecord[]>(),
      ]);
      setProducts(prodRes.items);
      setTotal(prodRes.total);
      setCategories(catRes);
      setBrands(brRes);
      setUnits(unRes);
    } catch (err) {
      notify('error', 'Load Error', err instanceof Error ? err.message : 'Unable to load products.');
    } finally {
      setLoading(false);
    }
  }, [search, stockFilter, showArchived, page, notify]);

  useEffect(() => {
    loadAll();
  }, [loadAll, refreshTick]);

  const openCreate = () => {
    setEditingId(null);
    setName('');
    setSku('');
    setBarcode('');
    setCategoryId(categories[0]?.id ?? '');
    setBrandId(brands[0]?.id ?? '');
    setUnitId(units[0]?.id ?? '');
    setPurchasePrice('0');
    setSellingPrice('0');
    setWholesalePrice('0');
    setOpeningStock('0');
    setMinStock('5');
    setDescription('');
    setWarrantyMonths('0');
    setServiceDetails('');
    setHsnSac('');
    setGstRate('0');
    setImagePath('');
    setIsActive(true);
    setModalOpen(true);
  };

  const openEdit = (p: ProductRecord) => {
    setEditingId(p.id);
    setName(p.name);
    setSku(p.sku);
    setBarcode(p.barcode);
    setCategoryId(p.categoryId ?? '');
    setBrandId(p.brandId ?? '');
    setUnitId(p.unitId ?? '');
    setPurchasePrice(String(fromPaise(p.purchasePricePaise)));
    setSellingPrice(String(fromPaise(p.sellingPricePaise)));
    setWholesalePrice(String(fromPaise(p.wholesalePricePaise)));
    setOpeningStock(String(fromMilliUnits(p.currentStockMilli)));
    setMinStock(String(fromMilliUnits(p.minStockMilli)));
    setDescription(p.description);
    setWarrantyMonths(String(p.warrantyMonths));
    setServiceDetails(p.serviceDetails);
    setHsnSac(p.hsnSac);
    setGstRate(String(p.gstRateBasisPoints / 100));
    setImagePath(p.imagePath);
    setIsActive(p.isActive);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        id: editingId ?? undefined,
        name,
        sku,
        barcode,
        categoryId: categoryId || null,
        brandId: brandId || null,
        unitId: unitId || null,
        purchasePricePaise: toPaise(purchasePrice),
        sellingPricePaise: toPaise(sellingPrice),
        wholesalePricePaise: toPaise(wholesalePrice || sellingPrice),
        openingStockMilli: toMilliUnits(openingStock),
        minStockMilli: toMilliUnits(minStock),
        description,
        warrantyMonths: Number(warrantyMonths) || 0,
        serviceDetails,
        hsnSac,
        gstRateBasisPoints: Math.round(Number(gstRate || 0) * 100),
        imagePath,
        isActive,
      };
      if (editingId) {
        await api.updateProduct(payload);
        notify('success', 'Product Updated', `${name} updated.`);
      } else {
        await api.createProduct(payload);
        notify('success', 'Product Created', `${name} added to catalog.`);
      }
      setModalOpen(false);
      await loadAll();
    } catch (err) {
      notify('error', 'Save Failed', err instanceof Error ? err.message : 'Unable to save product.');
    }
  };

  const handleExport = async (format: 'xlsx' | 'csv') => {
    const res = await api.exportSpreadsheet({
      format,
      suggestedFilename: `products-catalog.${format}`,
      sheetName: 'Products',
      columns: [
        { key: 'id', header: 'ID' },
        { key: 'name', header: 'Name' },
        { key: 'sku', header: 'SKU' },
        { key: 'barcode', header: 'Barcode' },
        { key: 'category', header: 'Category' },
        { key: 'brand', header: 'Brand' },
        { key: 'unit', header: 'Unit' },
        { key: 'purchasePrice', header: 'Purchase Price' },
        { key: 'sellingPrice', header: 'Selling Price' },
        { key: 'wholesalePrice', header: 'Wholesale Price' },
        { key: 'hsnSac', header: 'HSN / SAC' },
        { key: 'gstRate', header: 'GST Rate (%)' },
        { key: 'currentStock', header: 'Current Stock' },
        { key: 'minStock', header: 'Minimum Stock' },
        { key: 'warrantyMonths', header: 'Warranty (Months)' },
        { key: 'serviceDetails', header: 'Service Details' },
      ],
      rows: products.map((p) => ({
        id: p.id,
        name: p.name,
        sku: p.sku,
        barcode: p.barcode,
        category: p.categoryName || '',
        brand: p.brandName || '',
        unit: p.unitShortName || 'pcs',
        purchasePrice: fromPaise(p.purchasePricePaise),
        sellingPrice: fromPaise(p.sellingPricePaise),
        wholesalePrice: fromPaise(p.wholesalePricePaise),
        hsnSac: p.hsnSac,
        gstRate: p.gstRateBasisPoints / 100,
        currentStock: fromMilliUnits(p.currentStockMilli),
        minStock: fromMilliUnits(p.minStockMilli),
        warrantyMonths: p.warrantyMonths,
        serviceDetails: p.serviceDetails,
      })),
    });
    if (res) notify('success', 'Export Complete', `${res.rowCount} products exported.`);
  };

  const handleBulkImport = async () => {
    try {
      const res = await api.bulkImportProducts();
      await loadAll();
      if (res.imported > 0) {
        notify('success', 'Import Complete', `Imported ${res.imported} products.${res.errors.length ? ` ${res.errors.length} rows skipped.` : ''}`);
      } else if (res.errors.length > 0) {
        notify('error', 'Import Issues', res.errors[0]);
      }
    } catch (err) {
      notify('error', 'Import Failed', err instanceof Error ? err.message : 'Unable to import file.');
    }
  };

  const columns: TableColumn<ProductRecord>[] = [
    {
      key: 'name',
      header: 'Product',
      sortable: true,
      sortValue: (r) => r.name,
      render: (r) => (
        <div>
          <div className="font-semibold text-[#111111]">{r.name}</div>
          <div className="text-[11px] text-[#6B7280]">
            {[r.sku && `SKU: ${r.sku}`, r.barcode && `Barcode: ${r.barcode}`].filter(Boolean).join(' • ') || `ID #${r.id}`}
          </div>
        </div>
      ),
    },
    { key: 'category', header: 'Category / Brand', render: (r) => <span className="text-xs">{[r.categoryName, r.brandName].filter(Boolean).join(' / ') || '—'}</span> },
    {
      key: 'tax',
      header: 'HSN / GST',
      render: (r) => <span className="text-xs">{[r.hsnSac || '—', `${(r.gstRateBasisPoints / 100).toFixed(2)}%`].join(' · ')}</span>,
    },
    {
      key: 'warranty',
      header: 'Warranty / Service',
      render: (r) => (
        <div className="max-w-48 text-xs">
          <div>{r.warrantyMonths > 0 ? `${r.warrantyMonths} month${r.warrantyMonths === 1 ? '' : 's'}` : 'No warranty'}</div>
          {r.serviceDetails && (
            <div className="truncate text-[11px] text-[#6B7280]" title={r.serviceDetails}>
              {r.serviceDetails}
            </div>
          )}
        </div>
      ),
    },
    { key: 'purchase', header: 'Purchase', align: 'right', render: (r) => formatCurrency(r.purchasePricePaise, currency) },
    { key: 'selling', header: 'Selling', align: 'right', sortable: true, sortValue: (r) => r.sellingPricePaise, render: (r) => <strong>{formatCurrency(r.sellingPricePaise, currency)}</strong> },
    {
      key: 'stock',
      header: 'Stock',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.currentStockMilli,
      render: (r) => {
        const isOut = r.currentStockMilli <= 0;
        const isLow = r.currentStockMilli > 0 && r.currentStockMilli <= r.minStockMilli;
        return (
          <div className="flex items-center justify-end gap-2">
            <span className="font-semibold">{formatQuantity(r.currentStockMilli)} {r.unitShortName || 'pcs'}</span>
            {isOut ? <StatusBadge label="OUT" tone="danger" /> : isLow ? <StatusBadge label="LOW" tone="warn" /> : null}
          </div>
        );
      },
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => (
        <StatusBadge
          label={r.isArchived ? 'ARCHIVED' : r.isActive ? 'ACTIVE' : 'INACTIVE'}
          tone={r.isArchived ? 'danger' : r.isActive ? 'solid' : 'neutral'}
        />
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) => (
        <div className="flex items-center gap-1">
          <Button size="sm" variant="ghost" aria-label={`Edit ${r.name}`} onClick={() => openEdit(r)}>
            <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            aria-label={`Duplicate ${r.name}`}
            onClick={async () => {
              await api.duplicateProduct(r.id);
              await loadAll();
              notify('success', 'Duplicated', `Created copy of ${r.name}`);
            }}
          >
            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            aria-label={r.isArchived ? `Restore ${r.name}` : `Archive ${r.name}`}
            onClick={async () => {
              const ok = await confirm({
                title: `${r.isArchived ? 'Restore' : 'Archive'} "${r.name}"?`,
                message: r.isArchived
                  ? 'Restoring makes this product active for billing and purchases again.'
                  : 'Archived products remain intact for historical invoices & audit trails and cannot be accidentally deleted.',
                confirmLabel: r.isArchived ? 'Restore' : 'Archive',
              });
              if (!ok) return;
              await api.archiveProduct(r.id, !r.isArchived);
              await loadAll();
            }}
          >
            {r.isArchived ? <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" /> : <Archive className="w-3.5 h-3.5" aria-hidden="true" />}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            aria-label={`Delete ${r.name}`}
            onClick={async () => {
              const ok = await confirm({
                title: `Permanently delete "${r.name}"?`,
                message: 'Products with stock or transaction history cannot be deleted. Archive those products instead to preserve historical records.',
                confirmLabel: 'Delete Product',
                destructive: true,
              });
              if (!ok) return;
              try {
                await api.deleteProduct(r.id);
                await loadAll();
                notify('success', 'Product Deleted', `${r.name} was permanently deleted.`);
              } catch (err) {
                notify('error', 'Delete Failed', err instanceof Error ? err.message : 'Unable to delete product.');
              }
            }}
          >
            <Trash2 className="w-3.5 h-3.5 text-[#991B1B]" aria-hidden="true" />
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Products & Price Catalog"
        subtitle="Non-destructive archival protects historical invoices and inventory audit logs"
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={handleBulkImport}>
              <Upload className="w-3.5 h-3.5" aria-hidden="true" /> Bulk Import (CSV/XLSX)
            </Button>
            <Button variant="secondary" size="sm" onClick={() => handleExport('csv')}>
              <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" /> CSV
            </Button>
            <Button variant="secondary" size="sm" onClick={() => handleExport('xlsx')}>
              <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" /> Excel
            </Button>
            <Button size="sm" onClick={openCreate}>
              <Plus className="w-4 h-4" aria-hidden="true" /> Add Product
            </Button>
          </>
        }
      />

      <Card className="p-3">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
          <Field label="Search Product / SKU / Barcode" htmlFor="prod-search" className="md:col-span-2">
            <input id="prod-search" type="search" className={inputClass} value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} placeholder="Search name, SKU, or barcode..." />
          </Field>
          <Field label="Stock Status" htmlFor="prod-stock-filter">
            <select id="prod-stock-filter" className={inputClass} value={stockFilter} onChange={(e) => { setStockFilter(e.target.value as any); setPage(1); }}>
              <option value="all">All Stock Levels</option>
              <option value="in_stock">In Stock</option>
              <option value="low">Low Stock Alerts</option>
              <option value="out">Out of Stock</option>
            </select>
          </Field>
          <label className="flex items-center gap-2 text-xs font-medium min-h-9.5 cursor-pointer">
            <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} className="accent-[#111111]" />
            Include Archived Products
          </label>
        </div>
      </Card>

      <DataTable
        caption="Products Catalog"
        columns={columns}
        rows={products}
        rowKey={(r) => r.id}
        loading={loading}
        page={page}
        pageSize={50}
        total={total}
        onPageChange={setPage}
      />

      <ModalDialog open={modalOpen} onClose={() => setModalOpen(false)} title={editingId ? 'Edit Product' : 'Create New Product'} size="wide">
        <form onSubmit={handleSave} className="flex flex-col gap-4">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <Field label="Product Name" htmlFor="pf-name" required className="md:col-span-2">
              <input id="pf-name" className={inputClass} value={name} onChange={(e) => setName(e.target.value)} required />
            </Field>
            <Field label="SKU" htmlFor="pf-sku">
              <input id="pf-sku" className={inputClass} value={sku} onChange={(e) => setSku(e.target.value)} />
            </Field>
            <Field label="Barcode" htmlFor="pf-barcode">
              <input id="pf-barcode" className={inputClass} value={barcode} onChange={(e) => setBarcode(e.target.value)} />
            </Field>
            <Field label="Category" htmlFor="pf-cat">
              <select id="pf-cat" className={inputClass} value={categoryId} onChange={(e) => setCategoryId(e.target.value ? Number(e.target.value) : '')}>
                <option value="">None</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </Field>
            <Field label="Brand" htmlFor="pf-brand">
              <select id="pf-brand" className={inputClass} value={brandId} onChange={(e) => setBrandId(e.target.value ? Number(e.target.value) : '')}>
                <option value="">None</option>
                {brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </Field>
            <Field label="Unit" htmlFor="pf-unit">
              <select id="pf-unit" className={inputClass} value={unitId} onChange={(e) => setUnitId(e.target.value ? Number(e.target.value) : '')}>
                {units.map((u) => <option key={u.id} value={u.id}>{u.name} ({u.shortName})</option>)}
              </select>
            </Field>
            <Field label="Purchase Price (₹)" htmlFor="pf-pp" required>
              <input id="pf-pp" type="text" inputMode="decimal" className={inputClass} value={purchasePrice} onChange={(e) => setPurchasePrice(e.target.value)} required />
            </Field>
            <Field label="Selling Price (₹)" htmlFor="pf-sp" required>
              <input id="pf-sp" type="text" inputMode="decimal" className={inputClass} value={sellingPrice} onChange={(e) => setSellingPrice(e.target.value)} required />
            </Field>
            <Field label="Wholesale Price (₹)" htmlFor="pf-wp">
              <input id="pf-wp" type="text" inputMode="decimal" className={inputClass} value={wholesalePrice} onChange={(e) => setWholesalePrice(e.target.value)} />
            </Field>
            <Field
              label={editingId ? 'Current Stock (Update)' : 'Opening Stock'}
              htmlFor="pf-os"
            >
              <input
                id="pf-os"
                type="text"
                inputMode="decimal"
                className={inputClass}
                value={openingStock}
                onChange={(e) => setOpeningStock(e.target.value)}
              />
            </Field>
            <Field label="Minimum Stock Alert" htmlFor="pf-min">
              <input id="pf-min" type="text" inputMode="decimal" className={inputClass} value={minStock} onChange={(e) => setMinStock(e.target.value)} />
            </Field>
            <Field label="Warranty Period (Months)" htmlFor="pf-warranty">
              <input
                id="pf-warranty"
                type="number"
                min="0"
                step="1"
                className={inputClass}
                value={warrantyMonths}
                onChange={(e) => setWarrantyMonths(e.target.value)}
              />
            </Field>
            <Field label="HSN / SAC" htmlFor="pf-hsn">
              <input id="pf-hsn" inputMode="numeric" maxLength={8} className={inputClass} value={hsnSac} onChange={(e) => setHsnSac(e.target.value.replace(/\D/g, ''))} placeholder="Optional" />
            </Field>
            <Field label="GST Rate (%)" htmlFor="pf-gst">
              <input id="pf-gst" type="number" min="0" max="28" step="0.01" className={inputClass} value={gstRate} onChange={(e) => setGstRate(e.target.value)} />
            </Field>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <Field label="Description" htmlFor="pf-desc">
              <textarea id="pf-desc" rows={2} className={inputClass} value={description} onChange={(e) => setDescription(e.target.value)} />
            </Field>
            <Field label="Service Details" htmlFor="pf-service">
              <textarea
                id="pf-service"
                rows={2}
                className={inputClass}
                value={serviceDetails}
                onChange={(e) => setServiceDetails(e.target.value)}
                placeholder="Service terms, support contact, or provider"
              />
            </Field>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <Button
                variant="secondary"
                size="sm"
                onClick={async () => {
                  const picked = await api.pickImage('product');
                  if (picked) setImagePath(picked.filePath);
                }}
              >
                {imagePath ? 'Change Product Image' : 'Attach Product Image'}
              </Button>
              <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} className="accent-[#111111]" />
                Active for Billing
              </label>
            </div>
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => setModalOpen(false)}>Cancel</Button>
              <Button type="submit">{editingId ? 'Save Changes' : 'Create Product'}</Button>
            </div>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
