import React, { useCallback, useEffect, useState } from 'react';
import { Download, Edit3, Eye, FileSpreadsheet, Plus, Printer, Wallet } from 'lucide-react';
import { api, ClientApiError } from '../../services/api';
import { useApp } from '../../stores/AppContext';
import { formatCurrency, formatDateTimeIST, fromPaise, toPaise } from '@shared/calculations';
import { buildGenericDocumentHtml, getPrintPageOptions } from '../../utils/printTemplates';
import {
  Button,
  Card,
  DataTable,
  Field,
  ModalDialog,
  PageHeader,
  type TableColumn,
  inputClass,
} from '../../components/UiPrimitives';
import type { PaymentMethod, SupplierRecord } from '@shared/types';

type SupplierFormField = 'name' | 'phone' | 'email' | 'openingBalance';
type SupplierFormErrors = Partial<Record<SupplierFormField, string>>;

function parseOpeningBalancePaise(value: string): number | null {
  if (!/^\d+(?:\.\d{1,2})?$/.test(value)) return null;
  const [whole, fraction = ''] = value.split('.');
  const wholeRupees = Number(whole);
  if (!Number.isSafeInteger(wholeRupees)) return null;
  const paise = wholeRupees * 100 + Number(fraction.padEnd(2, '0'));
  return Number.isSafeInteger(paise) ? paise : null;
}

export function SuppliersModule() {
  const { activeBusiness, defaultPrintableTemplate, customLogoDataUri, defaultLogoDataUri, refreshTick, notify } = useApp();
  const [suppliers, setSuppliers] = useState<SupplierRecord[]>([]);
  const [search, setSearch] = useState('');
  const [payableOnly, setPayableOnly] = useState(false);
  const [loading, setLoading] = useState(true);

  const [editOpen, setEditOpen] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [contactPerson, setContactPerson] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [openingBal, setOpeningBal] = useState('0');
  const [notes, setNotes] = useState('');
  const [formErrors, setFormErrors] = useState<SupplierFormErrors>({});
  const [formError, setFormError] = useState('');
  const [savingSupplier, setSavingSupplier] = useState(false);

  const [details, setDetails] = useState<any | null>(null);
  const [payOpen, setPayOpen] = useState(false);
  const [paySupplier, setPaySupplier] = useState<SupplierRecord | null>(null);
  const [payAmt, setPayAmt] = useState('');
  const [payMethod, setPayMethod] = useState<PaymentMethod>('cash');
  const [payRef, setPayRef] = useState('');

  const currency = activeBusiness?.currency || 'INR';

  const resetSupplierForm = () => {
    setEditId(null);
    setName('');
    setContactPerson('');
    setPhone('');
    setEmail('');
    setAddress('');
    setOpeningBal('0.00');
    setNotes('');
    setFormErrors({});
    setFormError('');
  };

  const closeSupplierForm = () => {
    if (savingSupplier) return;
    setEditOpen(false);
    resetSupplierForm();
  };

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.listSuppliers<{ items: SupplierRecord[] }>({
        search,
        withPayableOnly: payableOnly,
        limit: 500,
      });
      setSuppliers(res.items);
    } catch (err) {
      notify('error', 'Load Error', err instanceof Error ? err.message : 'Unable to load suppliers.');
    } finally {
      setLoading(false);
    }
  }, [search, payableOnly, notify]);

  useEffect(() => {
    loadAll();
  }, [loadAll, refreshTick]);

  const openNew = () => {
    resetSupplierForm();
    setEditOpen(true);
  };

  const openEdit = (s: SupplierRecord) => {
    setFormErrors({});
    setFormError('');
    setEditId(s.id);
    setName(s.name);
    setContactPerson(s.contactPerson);
    setPhone(s.phone);
    setEmail(s.email);
    setAddress(s.address);
    setNotes(s.notes);
    setEditOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingSupplier) return;
    const errors: SupplierFormErrors = {};
    if (!name.trim()) errors.name = 'Supplier name is required.';
    const trimmedPhone = phone.trim();
    if (trimmedPhone && !/^\d{10}$/.test(trimmedPhone)) {
      errors.phone = 'Enter a 10-digit Indian mobile number.';
    }
    const trimmedEmail = email.trim();
    if (trimmedEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      errors.email = 'Enter a valid email address.';
    }
    const openingBalancePaise = parseOpeningBalancePaise(openingBal.trim());
    if (!editId && openingBalancePaise === null) {
      errors.openingBalance = 'Enter a non-negative amount with up to 2 decimal places.';
    }
    setFormErrors(errors);
    setFormError('');
    if (Object.keys(errors).length > 0) return;

    setSavingSupplier(true);
    try {
      await api.saveSupplier({
        id: editId ?? undefined,
        name: name.trim(),
        contactPerson: contactPerson.trim(),
        phone: trimmedPhone,
        email: trimmedEmail,
        address: address.trim(),
        openingBalancePaise: editId ? undefined : openingBalancePaise!,
        notes: notes.trim(),
      });
      setEditOpen(false);
      resetSupplierForm();
      await loadAll();
      notify('success', 'Supplier Saved', `${name.trim()} saved.`);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to save supplier.';
      if (err instanceof ClientApiError && err.code === 'DUPLICATE_SUPPLIER_PHONE') {
        setFormErrors((current) => ({ ...current, phone: message }));
      } else if (err instanceof ClientApiError && err.code === 'DUPLICATE_SUPPLIER_NAME') {
        setFormErrors((current) => ({ ...current, name: message }));
      } else {
        setFormError(message);
      }
    } finally {
      setSavingSupplier(false);
    }
  };

  const openDetails = async (s: SupplierRecord) => {
    setDetails(await api.getSupplierDetails<any>(s.id));
  };

  const buildStatementHtml = () => {
    if (!details || !activeBusiness) return '';
    const s = details.supplier as SupplierRecord;
    return buildGenericDocumentHtml({
      title: 'SUPPLIER LEDGER STATEMENT',
      docDate: formatDateTimeIST(new Date().toISOString(), { dateOnly: true }),
      partyLabel: 'Supplier Details',
      partyDetails: [s.name, s.contactPerson, s.phone, s.address],
      business: activeBusiness,
      logoDataUri: customLogoDataUri || defaultLogoDataUri,
      template: defaultPrintableTemplate,
      headers: ['Date', 'Type', 'Ref No', 'Debit (Paid/Ret)', 'Credit (Purchase)', 'Payable Balance'],
      rows: details.ledger.map((l: any) => [
        formatDateTimeIST(l.entry_date, { dateOnly: true }),
        String(l.entry_type).toUpperCase(),
        l.reference_number || '—',
        l.debit_paise > 0 ? formatCurrency(l.debit_paise, currency) : '—',
        l.credit_paise > 0 ? formatCurrency(l.credit_paise, currency) : '—',
        formatCurrency(l.balance_after_paise, currency),
      ]),
      summaryLines: [
        { label: 'Outstanding Payable', value: formatCurrency(s.currentBalancePaise, currency), bold: true },
      ],
    });
  };

  const columns: TableColumn<SupplierRecord>[] = [
    { key: 'code', header: 'Code', render: (r) => r.supplierCode },
    { key: 'name', header: 'Supplier', sortable: true, sortValue: (r) => r.name, render: (r) => <strong>{r.name}</strong> },
    { key: 'contact', header: 'Contact Person', render: (r) => r.contactPerson || '—' },
    { key: 'phone', header: 'Phone', render: (r) => r.phone || '—' },
    {
      key: 'balance',
      header: 'Outstanding Payable',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.currentBalancePaise,
      render: (r) => <span className={r.currentBalancePaise > 0 ? 'font-bold text-[#991B1B]' : ''}>{formatCurrency(r.currentBalancePaise, currency)}</span>,
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) => (
        <div className="flex gap-1" onClick={(e) => e.stopPropagation()}>
          <Button size="sm" variant="ghost" aria-label={`View ${r.name}`} onClick={() => openDetails(r)}>
            <Eye className="w-3.5 h-3.5" aria-hidden="true" />
          </Button>
          <Button size="sm" variant="ghost" aria-label={`Edit ${r.name}`} onClick={() => openEdit(r)}>
            <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              setPaySupplier(r);
              setPayAmt(r.currentBalancePaise > 0 ? String(fromPaise(r.currentBalancePaise)) : '');
              setPayOpen(true);
            }}
          >
            <Wallet className="w-3.5 h-3.5" aria-hidden="true" /> Pay
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Suppliers & Payables Ledger"
        subtitle="Manage suppliers, purchase accounts, returns, and outgoing payments"
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={async () => {
                const res = await api.exportSpreadsheet({
                  format: 'xlsx',
                  suggestedFilename: 'suppliers-payables.xlsx',
                  sheetName: 'Suppliers',
                  columns: [
                    { key: 'supplierCode', header: 'Supplier Code' },
                    { key: 'name', header: 'Supplier' },
                    { key: 'contactPerson', header: 'Contact' },
                    { key: 'phone', header: 'Phone' },
                    { key: 'payable', header: 'Outstanding Payable' },
                  ],
                  rows: suppliers.map((s) => ({
                    supplierCode: s.supplierCode,
                    name: s.name,
                    contactPerson: s.contactPerson,
                    phone: s.phone,
                    payable: fromPaise(s.currentBalancePaise),
                  })),
                });
                if (res) notify('success', 'Exported', res.filePath);
              }}
            >
              <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" /> Export Excel
            </Button>
            <Button size="sm" onClick={openNew}>
              <Plus className="w-4 h-4" aria-hidden="true" /> Add Supplier
            </Button>
          </>
        }
      />

      <Card className="p-3">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
          <Field label="Search Suppliers" htmlFor="sup-search" className="md:col-span-2">
            <input id="sup-search" type="search" className={inputClass} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name, contact person, or phone..." />
          </Field>
          <label className="flex items-center gap-2 text-xs font-medium min-h-9.5 cursor-pointer">
            <input type="checkbox" checked={payableOnly} onChange={(e) => setPayableOnly(e.target.checked)} className="accent-[#111111]" />
            Outstanding Payables Only
          </label>
        </div>
      </Card>

      <DataTable caption="Suppliers Directory" columns={columns} rows={suppliers} rowKey={(r) => r.id} loading={loading} onRowClick={openDetails} />

      <ModalDialog open={editOpen} onClose={closeSupplierForm} title={editId ? 'Edit Supplier' : 'Add Supplier'}>
        <form onSubmit={handleSave} className="flex flex-col gap-3" noValidate>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <Field label="Supplier Name" htmlFor="sf-name" required error={formErrors.name}>
              <input
                id="sf-name"
                className={inputClass}
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setFormErrors((current) => ({ ...current, name: undefined }));
                }}
                aria-invalid={Boolean(formErrors.name)}
                aria-describedby={formErrors.name ? 'sf-name-err' : undefined}
                autoComplete="organization"
              />
            </Field>
            <Field label="Contact Person" htmlFor="sf-contact">
              <input id="sf-contact" className={inputClass} value={contactPerson} onChange={(e) => setContactPerson(e.target.value)} autoComplete="name" />
            </Field>
            <Field label="Phone" htmlFor="sf-phone" error={formErrors.phone}>
              <input
                id="sf-phone"
                type="tel"
                inputMode="numeric"
                maxLength={10}
                className={inputClass}
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value);
                  setFormErrors((current) => ({ ...current, phone: undefined }));
                }}
                aria-invalid={Boolean(formErrors.phone)}
                aria-describedby={formErrors.phone ? 'sf-phone-err' : undefined}
                autoComplete="tel"
              />
            </Field>
            <Field label="Email" htmlFor="sf-email" error={formErrors.email}>
              <input
                id="sf-email"
                type="email"
                className={inputClass}
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  setFormErrors((current) => ({ ...current, email: undefined }));
                }}
                aria-invalid={Boolean(formErrors.email)}
                aria-describedby={formErrors.email ? 'sf-email-err' : undefined}
                autoComplete="email"
              />
            </Field>
            {!editId && (
              <Field label="Opening Balance Payable (₹)" htmlFor="sf-ob" error={formErrors.openingBalance}>
                <input
                  id="sf-ob"
                  type="text"
                  inputMode="decimal"
                  className={inputClass}
                  value={openingBal}
                  onChange={(e) => {
                    setOpeningBal(e.target.value);
                    setFormErrors((current) => ({ ...current, openingBalance: undefined }));
                  }}
                  aria-invalid={Boolean(formErrors.openingBalance)}
                  aria-describedby={formErrors.openingBalance ? 'sf-ob-err' : undefined}
                />
              </Field>
            )}
          </div>
          <Field label="Address" htmlFor="sf-addr">
            <textarea id="sf-addr" rows={2} className={inputClass} value={address} onChange={(e) => setAddress(e.target.value)} />
          </Field>
          <Field label="Notes" htmlFor="sf-notes">
            <textarea id="sf-notes" rows={2} className={inputClass} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
          {formError && <p role="alert" className="text-sm text-[#B91C1C] m-0">{formError}</p>}
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={closeSupplierForm} disabled={savingSupplier}>Cancel</Button>
            <Button type="submit" disabled={savingSupplier}>{savingSupplier ? 'Saving...' : 'Save Supplier'}</Button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={Boolean(details)}
        onClose={() => setDetails(null)}
        title={`Supplier Ledger — ${details?.supplier?.name ?? ''}`}
        size="wide"
        footer={
          details && (
            <>
              <Button variant="secondary" onClick={() => api.exportPdf(buildStatementHtml(), {
                suggestedFilename: `supplier-${details.supplier.name}.pdf`,
                ...getPrintPageOptions(defaultPrintableTemplate),
              })}>
                <Download className="w-3.5 h-3.5" aria-hidden="true" /> Export Statement PDF
              </Button>
              <Button onClick={() => api.printDocument(buildStatementHtml(), getPrintPageOptions(defaultPrintableTemplate))}>
                <Printer className="w-3.5 h-3.5" aria-hidden="true" /> Print Statement
              </Button>
            </>
          )
        }
      >
        {details && (
          <div className="flex flex-col gap-4">
            <div className="p-3 border border-[#E5E7EB] rounded bg-[#F9FAFB] flex justify-between text-xs">
              <div><strong>{details.supplier.name}</strong> · {details.supplier.supplierCode} · {details.supplier.phone || 'No phone'}</div>
              <div>Payable Balance: <strong className="text-sm">{formatCurrency(details.supplier.currentBalancePaise, currency)}</strong></div>
            </div>
            <div className="table-wrapper max-h-80">
              <table className="cfp-table">
                <thead>
                  <tr>
                    <th scope="col">Date</th>
                    <th scope="col">Entry</th>
                    <th scope="col">Ref</th>
                    <th scope="col" className="text-right">Debit</th>
                    <th scope="col" className="text-right">Credit</th>
                    <th scope="col" className="text-right">Payable</th>
                  </tr>
                </thead>
                <tbody>
                  {details.ledger.map((l: any) => (
                    <tr key={l.id}>
                      <td>{formatDateTimeIST(l.entry_date, { dateOnly: true })}</td>
                      <td className="uppercase text-xs">{l.entry_type}</td>
                      <td>{l.reference_number || '—'}</td>
                      <td className="text-right">{l.debit_paise > 0 ? formatCurrency(l.debit_paise, currency) : '—'}</td>
                      <td className="text-right">{l.credit_paise > 0 ? formatCurrency(l.credit_paise, currency) : '—'}</td>
                      <td className="text-right font-semibold">{formatCurrency(l.balance_after_paise, currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </ModalDialog>

      <ModalDialog open={payOpen} onClose={() => setPayOpen(false)} title={`Pay Supplier — ${paySupplier?.name ?? ''}`} size="sm">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!paySupplier) return;
            try {
              await api.paySupplier({
                supplierId: paySupplier.id,
                paymentDate: new Date().toISOString(),
                amountPaise: toPaise(payAmt),
                paymentMethod: payMethod,
                referenceNo: payRef,
                idempotencyKey: `suppay-${paySupplier.id}-${Date.now()}`,
              });
              setPayOpen(false);
              await loadAll();
              notify('success', 'Payment Recorded', `Paid supplier ${paySupplier.name}`);
            } catch (err) {
              notify('error', 'Payment Failed', err instanceof Error ? err.message : 'Unable to record payment.');
            }
          }}
          className="flex flex-col gap-3"
        >
          <Field label="Amount Paid (₹)" htmlFor="sp-amt" required>
            <input id="sp-amt" type="text" inputMode="decimal" className={inputClass} value={payAmt} onChange={(e) => setPayAmt(e.target.value)} required />
          </Field>
          <Field label="Method" htmlFor="sp-method">
            <select id="sp-method" className={inputClass} value={payMethod} onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}>
              <option value="cash">Cash</option>
              <option value="upi">UPI</option>
              <option value="bank_transfer">Bank Transfer</option>
            </select>
          </Field>
          <Field label="Reference No" htmlFor="sp-ref">
            <input id="sp-ref" className={inputClass} value={payRef} onChange={(e) => setPayRef(e.target.value)} />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setPayOpen(false)}>Cancel</Button>
            <Button type="submit">Record Payment</Button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
