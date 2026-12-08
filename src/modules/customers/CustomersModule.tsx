import React, { useCallback, useEffect, useState } from 'react';
import { Archive, ArchiveRestore, Download, Edit3, Eye, FileSpreadsheet, Plus, Printer, Upload, Wallet } from 'lucide-react';
import { api } from '../../services/api';
import { useApp } from '../../stores/AppContext';
import { formatCurrency, formatDateTimeIST, fromPaise, toPaise } from '@shared/calculations';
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
import type { CustomerRecord, PaymentMethod } from '@shared/types';

type CustomerProfileDraft = {
  customerCode: string;
  customerType: CustomerRecord['customerType'];
  contactPerson: string;
  gender: string;
  dateOfBirth: string;
  customerPhoto: string;
  alternatePhone: string;
  whatsappNumber: string;
  landline: string;
  website: string;
  billingAddress: CustomerRecord['billingAddress'];
  shippingSameAsBilling: boolean;
  shippingAddress: CustomerRecord['shippingAddress'];
  businessName: string;
  businessCategory: string;
  businessContactPerson: string;
  businessPhone: string;
  businessEmail: string;
  businessWebsite: string;
  businessAddress: string;
  gstin: string;
  pan: string;
  openingBalanceType: CustomerRecord['openingBalanceType'];
  paymentTerms: string;
  preferredPaymentMethod: PaymentMethod;
  customerCategory: string;
  customerTags: string;
  customerSource: string;
};

const emptyAddress = (): CustomerRecord['billingAddress'] => ({
  line1: '',
  line2: '',
  landmark: '',
  area: '',
  city: '',
  district: '',
  state: '',
  country: 'India',
  pincode: '',
});

const emptyCustomerProfile = (): CustomerProfileDraft => ({
  customerCode: '',
  customerType: 'individual',
  contactPerson: '',
  gender: '',
  dateOfBirth: '',
  customerPhoto: '',
  alternatePhone: '',
  whatsappNumber: '',
  landline: '',
  website: '',
  billingAddress: emptyAddress(),
  shippingSameAsBilling: true,
  shippingAddress: emptyAddress(),
  businessName: '',
  businessCategory: '',
  businessContactPerson: '',
  businessPhone: '',
  businessEmail: '',
  businessWebsite: '',
  businessAddress: '',
  gstin: '',
  pan: '',
  openingBalanceType: 'receivable',
  paymentTerms: 'immediate',
  preferredPaymentMethod: 'cash',
  customerCategory: '',
  customerTags: '',
  customerSource: '',
});

function CustomerAddressFields({
  label,
  address,
  onChange,
}: {
  label: string;
  address: CustomerRecord['billingAddress'];
  onChange: (field: keyof CustomerRecord['billingAddress'], value: string) => void;
}) {
  const fields: Array<{ field: keyof CustomerRecord['billingAddress']; label: string }> = [
    { field: 'line1', label: 'Address Line 1' },
    { field: 'line2', label: 'Address Line 2' },
    { field: 'landmark', label: 'Landmark' },
    { field: 'area', label: 'Area / Locality' },
    { field: 'city', label: 'City' },
    { field: 'district', label: 'District' },
    { field: 'state', label: 'State' },
    { field: 'country', label: 'Country' },
    { field: 'pincode', label: 'PIN Code' },
  ];
  return (
    <fieldset className="border border-[#E5E7EB] rounded-md p-3">
      <legend className="text-xs font-semibold px-1 text-[#111111]">{label}</legend>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {fields.map(({ field, label: fieldLabel }) => (
          <Field key={field} label={fieldLabel} htmlFor={`${label}-${field}`}>
            <input
              id={`${label}-${field}`}
              className={inputClass}
              value={address[field]}
              onChange={(e) => onChange(field, e.target.value)}
            />
          </Field>
        ))}
      </div>
    </fieldset>
  );
}

export function CustomersModule() {
  const { activeBusiness, defaultPrintableTemplate, customLogoDataUri, defaultLogoDataUri, refreshTick, session, can, confirm, navigate, notify } = useApp();
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [summary, setSummary] = useState({
    totalCustomers: 0,
    activeCustomers: 0,
    inactiveCustomers: 0,
    newThisMonth: 0,
    totalOutstandingPaise: 0,
    customersWithOutstanding: 0,
  });
  const [search, setSearch] = useState('');
  const [outstandingOnly, setOutstandingOnly] = useState(false);
  const [includeInactive, setIncludeInactive] = useState(false);
  const [customerTypeFilter, setCustomerTypeFilter] = useState('');
  const [createdFrom, setCreatedFrom] = useState('');
  const [createdTo, setCreatedTo] = useState('');
  const [page, setPage] = useState(1);
  const pageSize = 25;
  const [loading, setLoading] = useState(true);

  const [editOpen, setEditOpen] = useState(false);
  const [editId, setEditId] = useState<number | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [openingBal, setOpeningBal] = useState('0');
  const [creditLimit, setCreditLimit] = useState('0');
  const [notes, setNotes] = useState('');
  const [profile, setProfile] = useState<CustomerProfileDraft>(emptyCustomerProfile);
  const [photoPreview, setPhotoPreview] = useState('');

  const [details, setDetails] = useState<any | null>(null);
  const [detailsTab, setDetailsTab] = useState<'overview' | 'sales' | 'payments' | 'returns' | 'ledger' | 'addresses' | 'notes'>('overview');
  const [statementFrom, setStatementFrom] = useState('');
  const [statementTo, setStatementTo] = useState('');
  const [payOpen, setPayOpen] = useState(false);
  const [payCustomer, setPayCustomer] = useState<CustomerRecord | null>(null);
  const [payAmt, setPayAmt] = useState('');
  const [payMethod, setPayMethod] = useState<PaymentMethod>('cash');
  const [payRef, setPayRef] = useState('');
  const [payDate, setPayDate] = useState(new Date().toISOString().slice(0, 10));
  const [payNotes, setPayNotes] = useState('');
  const [paymentKey, setPaymentKey] = useState('');
  const [paySubmitting, setPaySubmitting] = useState(false);
  const [paySaleId, setPaySaleId] = useState('');
  const [payAllocationMode, setPayAllocationMode] = useState<'automatic' | 'advance'>('automatic');
  const [paymentInvoices, setPaymentInvoices] = useState<Array<{ id: number; invoice_number: string; balance_paise: number }>>([]);

  const currency = activeBusiness?.currency || 'INR';
  const updateProfile = <K extends keyof CustomerProfileDraft>(key: K, value: CustomerProfileDraft[K]) => {
    setProfile((current) => ({ ...current, [key]: value }));
  };
  const updateAddress = (
    addressKey: 'billingAddress' | 'shippingAddress',
    field: keyof CustomerRecord['billingAddress'],
    value: string
  ) => {
    setProfile((current) => ({
      ...current,
      [addressKey]: { ...current[addressKey], [field]: value },
    }));
  };
  const formatAddress = (address: CustomerRecord['billingAddress']) =>
    [address.line1, address.line2, address.landmark, address.area, address.city, address.district, address.state, address.pincode, address.country]
      .filter(Boolean)
      .join(', ');

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.listCustomers<{ items: CustomerRecord[]; total: number }>({
        search,
        withOutstandingOnly: outstandingOnly,
        includeInactive,
        customerType: customerTypeFilter || undefined,
        createdFrom: createdFrom || undefined,
        createdTo: createdTo || undefined,
        limit: pageSize,
        offset: (page - 1) * pageSize,
      });
      setCustomers(res.items);
      setTotal(res.total);
      const summaryRes = await api.customerSummary<typeof summary>();
      setSummary(summaryRes);
    } catch (err) {
      notify('error', 'Load Error', err instanceof Error ? err.message : 'Unable to load customers.');
    } finally {
      setLoading(false);
    }
  }, [search, outstandingOnly, includeInactive, customerTypeFilter, createdFrom, createdTo, page, notify]);

  useEffect(() => {
    loadAll();
  }, [loadAll, refreshTick]);

  useEffect(() => {
    setPage(1);
  }, [search, outstandingOnly, includeInactive, customerTypeFilter, createdFrom, createdTo]);

  const openNew = () => {
    setEditId(null);
    setName('');
    setPhone('');
    setEmail('');
    setAddress('');
    setOpeningBal('0');
    setCreditLimit('0');
    setNotes('');
    setProfile(emptyCustomerProfile());
    setPhotoPreview('');
    setEditOpen(true);
  };

  const openEdit = (c: CustomerRecord) => {
    setEditId(c.id);
    setName(c.name);
    setPhone(c.phone);
    setEmail(c.email);
    setAddress(c.address);
    setCreditLimit(String(fromPaise(c.creditLimitPaise)));
    setNotes(c.notes);
    setProfile({
      customerCode: c.customerCode,
      customerType: c.customerType,
      contactPerson: c.contactPerson,
      gender: c.gender,
      dateOfBirth: c.dateOfBirth,
      customerPhoto: c.customerPhoto,
      alternatePhone: c.alternatePhone,
      whatsappNumber: c.whatsappNumber,
      landline: c.landline,
      website: c.website,
      billingAddress: { ...c.billingAddress },
      shippingSameAsBilling: c.shippingSameAsBilling,
      shippingAddress: { ...c.shippingAddress },
      businessName: c.businessName,
      businessCategory: c.businessCategory,
      businessContactPerson: c.businessContactPerson,
      businessPhone: c.businessPhone,
      businessEmail: c.businessEmail,
      businessWebsite: c.businessWebsite,
      businessAddress: c.businessAddress,
      gstin: c.gstin,
      pan: c.pan,
      openingBalanceType: c.openingBalanceType,
      paymentTerms: c.paymentTerms,
      preferredPaymentMethod: c.preferredPaymentMethod,
      customerCategory: c.customerCategory,
      customerTags: c.customerTags.join(', '),
      customerSource: c.customerSource,
    });
    setPhotoPreview('');
    setEditOpen(true);
  };

  const handlePickCustomerPhoto = async () => {
    try {
      const selected = await api.pickImage('customer');
      if (selected) {
        updateProfile('customerPhoto', selected.filePath);
        setPhotoPreview(selected.dataUri);
      }
    } catch (err) {
      notify('error', 'Photo Error', err instanceof Error ? err.message : 'Unable to select customer photo.');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const input = {
      id: editId ?? undefined,
      name,
      phone,
      email,
      address,
      openingBalancePaise: editId ? undefined : toPaise(openingBal),
      creditLimitPaise: toPaise(creditLimit),
      notes,
      ...profile,
      customerTags: profile.customerTags.split(',').map((tag) => tag.trim()).filter(Boolean),
      shippingAddress: profile.shippingSameAsBilling ? profile.billingAddress : profile.shippingAddress,
    };
    const save = (allowDuplicate = false) => api.saveCustomer<CustomerRecord>({ ...input, allowDuplicate });
    try {
      const saved = await save();
      setEditOpen(false);
      await loadAll();
      notify('success', 'Customer Saved', `${name} • Code ${saved.customerCode}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to save customer.';
      if (message.startsWith('Possible duplicate customer found:') && session?.isOwner) {
        const proceed = await confirm({
          title: 'Possible Duplicate Customer',
          message: `${message}\n\nDo you want to save this customer anyway?`,
          confirmLabel: 'Save Anyway',
        });
        if (proceed) {
          try {
            const saved = await save(true);
            setEditOpen(false);
            await loadAll();
            notify('success', 'Customer Saved', `${name} • Code ${saved.customerCode}`);
            return;
          } catch (saveError) {
            notify('error', 'Save Failed', saveError instanceof Error ? saveError.message : 'Unable to save customer.');
            return;
          }
        }
        return;
      }
      notify('error', 'Save Failed', message);
    }
  };

  const openStatement = async (c: CustomerRecord) => {
    try {
      const res = await api.getCustomerDetails<any>(c.id);
      setDetails(res);
      setDetailsTab('overview');
      setStatementFrom('');
      setStatementTo('');
    } catch (err) {
      notify('error', 'Customer Load Error', err instanceof Error ? err.message : 'Unable to load customer profile.');
    }
  };

  const buildStatementHtml = () => {
    if (!details || !activeBusiness) return '';
    const c = details.customer as CustomerRecord;
    const ledger: any[] = details.ledger
      .filter((entry: any) => {
        const date = String(entry.entry_date).slice(0, 10);
        return (!statementFrom || date >= statementFrom) && (!statementTo || date <= statementTo);
      })
      .sort((a: any, b: any) => String(a.entry_date).localeCompare(String(b.entry_date)) || Number(a.id) - Number(b.id));
    const priorEntry = statementFrom
      ? [...details.ledger]
          .filter((entry: any) => String(entry.entry_date).slice(0, 10) < statementFrom)
          .sort((a: any, b: any) => String(b.entry_date).localeCompare(String(a.entry_date)) || Number(b.id) - Number(a.id))[0]
      : undefined;
    const firstEntry = [...details.ledger]
      .sort((a: any, b: any) => String(a.entry_date).localeCompare(String(b.entry_date)) || Number(a.id) - Number(b.id))[0];
    const openingBalance = priorEntry
      ? Number(priorEntry.balance_after_paise)
      : firstEntry
        ? Number(firstEntry.balance_after_paise) - Number(firstEntry.debit_paise) + Number(firstEntry.credit_paise)
        : 0;
    const totalDebit = ledger.reduce((sum, entry) => sum + Number(entry.debit_paise), 0);
    const totalCredit = ledger.reduce((sum, entry) => sum + Number(entry.credit_paise), 0);
    const closingBalance = openingBalance + totalDebit - totalCredit;
    return buildGenericDocumentHtml({
      title: 'CUSTOMER ACCOUNT STATEMENT',
      docDate: formatDateTimeIST(new Date().toISOString(), { dateOnly: true }),
      partyLabel: 'Customer Details',
      partyDetails: [
        c.name,
        c.phone,
        c.email,
        c.address,
        `Statement period: ${statementFrom || 'Beginning'} to ${statementTo || 'Today'}`,
      ],
      business: activeBusiness,
      logoDataUri: customLogoDataUri || defaultLogoDataUri,
      template: defaultPrintableTemplate,
      headers: ['Date', 'Type', 'Ref No', 'Debit (+)', 'Credit (-)', 'Balance'],
      rows: ledger.map((l: any) => [
        formatDateTimeIST(l.entry_date, { dateOnly: true }),
        String(l.entry_type).toUpperCase(),
        l.reference_number || '—',
        l.debit_paise > 0 ? formatCurrency(l.debit_paise, currency) : '—',
        l.credit_paise > 0 ? formatCurrency(l.credit_paise, currency) : '—',
        formatCurrency(l.balance_after_paise, currency),
      ]),
      summaryLines: [
        { label: 'Opening Balance', value: formatCurrency(openingBalance, currency) },
        { label: 'Total Debit', value: formatCurrency(totalDebit, currency) },
        { label: 'Total Credit', value: formatCurrency(totalCredit, currency) },
        { label: 'Closing Balance', value: formatCurrency(closingBalance, currency), bold: true },
      ],
    });
  };

  const loadFilteredCustomers = async () => {
    const filter = {
      search,
      withOutstandingOnly: outstandingOnly,
      includeInactive,
      customerType: customerTypeFilter || undefined,
      createdFrom: createdFrom || undefined,
      createdTo: createdTo || undefined,
    };
    const first = await api.listCustomers<{ items: CustomerRecord[]; total: number }>({ ...filter, limit: 500, offset: 0 });
    const all = [...first.items];
    for (let offset = all.length; offset < first.total; offset += 500) {
      const next = await api.listCustomers<{ items: CustomerRecord[] }>({ ...filter, limit: 500, offset });
      all.push(...next.items);
    }
    return all;
  };

  const exportCustomers = async (format: 'xlsx' | 'csv') => {
    try {
      const rows = await loadFilteredCustomers();
      const res = await api.exportSpreadsheet({
        format,
        suggestedFilename: `customers-${includeInactive ? 'all' : 'active'}.${format}`,
        sheetName: 'Customers',
        columns: [
          { key: 'id', header: 'Customer ID' },
          { key: 'name', header: 'Customer Name' },
          { key: 'type', header: 'Customer Type' },
          { key: 'phone', header: 'Mobile' },
          { key: 'email', header: 'Email' },
          { key: 'city', header: 'City' },
          { key: 'sales', header: 'Total Sales' },
          { key: 'paid', header: 'Total Paid' },
          { key: 'balance', header: 'Outstanding Balance' },
          { key: 'status', header: 'Status' },
        ],
        rows: rows.map((customer) => ({
          id: `CUST-${String(customer.id).padStart(5, '0')}`,
          name: customer.name,
          type: customer.customerType,
          phone: customer.phone,
          email: customer.email,
          city: customer.billingAddress.city,
          sales: fromPaise(customer.totalSalesPaise),
          paid: fromPaise(customer.totalPaidPaise),
          balance: fromPaise(customer.currentBalancePaise),
          status: customer.isActive ? 'Active' : 'Inactive',
        })),
      });
      if (res) notify('success', 'Exported', res.filePath);
    } catch (err) {
      notify('error', 'Export Failed', err instanceof Error ? err.message : 'Unable to export customers.');
    }
  };

  const printCustomerList = async () => {
    if (!activeBusiness) return;
    try {
      const rows = await loadFilteredCustomers();
      const html = buildGenericDocumentHtml({
        title: 'CUSTOMER LIST',
        docDate: formatDateTimeIST(new Date().toISOString(), { dateOnly: true }),
        partyLabel: 'Customer Directory',
        partyDetails: [`Customers: ${rows.length}`],
        business: activeBusiness,
        logoDataUri: customLogoDataUri || defaultLogoDataUri,
        template: defaultPrintableTemplate,
        headers: ['Customer ID', 'Customer', 'Type', 'Mobile', 'Email', 'City', 'Outstanding', 'Status'],
        rows: rows.map((customer) => [
          `CUST-${String(customer.id).padStart(5, '0')}`,
          customer.name,
          customer.customerType,
          customer.phone,
          customer.email,
          customer.billingAddress.city,
          formatCurrency(customer.currentBalancePaise, currency),
          customer.isActive ? 'Active' : 'Inactive',
        ]),
      });
      await api.printDocument(html, getPrintPageOptions(defaultPrintableTemplate));
    } catch (err) {
      notify('error', 'Print Failed', err instanceof Error ? err.message : 'Unable to print customer list.');
    }
  };

  const printPaymentReceipt = async (customer: CustomerRecord, payment: Record<string, any>, exportPdf = false) => {
    if (!activeBusiness) return;
    const html = buildGenericDocumentHtml({
      title: 'PAYMENT RECEIPT',
      docDate: formatDateTimeIST(String(payment.payment_date), { dateOnly: true }),
      partyLabel: 'Received From',
      partyDetails: [customer.name, customer.phone, customer.email],
      business: activeBusiness,
      logoDataUri: customLogoDataUri || defaultLogoDataUri,
      template: defaultPrintableTemplate,
      headers: ['Receipt', 'Method', 'Reference', 'Amount', 'Notes'],
      rows: [[
        `RCPT-${String(payment.id).padStart(5, '0')}`,
        String(payment.payment_method).toUpperCase(),
        String(payment.reference_no || '—'),
        formatCurrency(Number(payment.amount_paise), currency),
        String(payment.notes || '—'),
      ]],
      summaryLines: [{ label: 'Received', value: formatCurrency(Number(payment.amount_paise), currency), bold: true }],
    });
    try {
      if (exportPdf) {
        await api.exportPdf(html, {
          suggestedFilename: `receipt-${payment.id}.pdf`,
          ...getPrintPageOptions(defaultPrintableTemplate),
        });
      } else {
        await api.printDocument(html, getPrintPageOptions(defaultPrintableTemplate));
      }
    } catch (err) {
      notify('error', exportPdf ? 'Receipt Export Failed' : 'Receipt Print Failed', err instanceof Error ? err.message : 'Unable to generate receipt.');
    }
  };

  const handleStatusChange = async (customer: CustomerRecord) => {
    const nextActive = !customer.isActive;
    const approved = await confirm({
      title: nextActive ? 'Activate Customer' : 'Deactivate Customer',
      message: nextActive
        ? `Reactivate ${customer.name}? Their existing ledger and transaction history will remain unchanged.`
        : `Deactivate ${customer.name}? Their existing ledger and transaction history will remain unchanged.`,
      confirmLabel: nextActive ? 'Activate' : 'Deactivate',
      destructive: !nextActive,
    });
    if (!approved) return;
    try {
      await api.setCustomerActive(customer.id, nextActive);
      await loadAll();
      notify('success', nextActive ? 'Customer Activated' : 'Customer Deactivated', customer.name);
    } catch (err) {
      notify('error', 'Status Update Failed', err instanceof Error ? err.message : 'Unable to update customer status.');
    }
  };

  const openReceivePayment = async (customer: CustomerRecord) => {
    try {
      const customerDetails = await api.getCustomerDetails<any>(customer.id);
      setPaymentInvoices(customerDetails.sales.filter((sale: any) => sale.balance_paise > 0));
      setPaySaleId('');
      setPayAllocationMode('automatic');
      setPayCustomer(customer);
      setPayAmt(customer.currentBalancePaise > 0 ? String(fromPaise(customer.currentBalancePaise)) : '');
      setPayDate(new Date().toISOString().slice(0, 10));
      setPayNotes('');
      setPaymentKey(`custpay-${customer.id}-${Date.now()}-${Math.random().toString(36).slice(2)}`);
      setPayOpen(true);
    } catch (err) {
      notify('error', 'Payment Error', err instanceof Error ? err.message : 'Unable to load invoices for payment.');
    }
  };

  const columns: TableColumn<CustomerRecord>[] = [
    { key: 'id', header: 'Customer ID', sortable: true, sortValue: (r) => r.id, render: (r) => `CUST-${String(r.id).padStart(5, '0')}` },
    {
      key: 'name',
      header: 'Customer',
      sortable: true,
      sortValue: (r) => r.name,
      render: (r) => (
        <div className="flex items-center gap-2">
          <strong>{r.name}</strong>
          {r.isWalkIn && <StatusBadge label="WALK-IN" />}
        </div>
      ),
    },
    { key: 'type', header: 'Type', render: (r) => r.customerType.replace(/_/g, ' ') },
    { key: 'phone', header: 'Phone', render: (r) => r.phone || '—' },
    { key: 'email', header: 'Email', render: (r) => r.email || '—' },
    { key: 'city', header: 'City', render: (r) => r.billingAddress.city || '—' },
    { key: 'sales', header: 'Total Sales', align: 'right', render: (r) => formatCurrency(r.totalSalesPaise, currency) },
    { key: 'paid', header: 'Total Paid', align: 'right', render: (r) => formatCurrency(r.totalPaidPaise, currency) },
    {
      key: 'balance',
      header: 'Outstanding Receivable',
      align: 'right',
      sortable: true,
      sortValue: (r) => r.currentBalancePaise,
      render: (r) => (
        <span className={r.currentBalancePaise > 0 ? 'font-bold text-[#991B1B]' : 'font-medium'}>
          {formatCurrency(r.currentBalancePaise, currency)}
        </span>
      ),
    },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge label={r.isActive ? 'ACTIVE' : 'INACTIVE'} tone={r.isActive ? 'success' : 'neutral'} /> },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) => (
        <div className="flex gap-1" onClick={(e) => e.stopPropagation()}>
          <Button size="sm" variant="ghost" aria-label={`View ${r.name}`} onClick={() => openStatement(r)}>
            <Eye className="w-3.5 h-3.5" aria-hidden="true" />
          </Button>
          {!r.isWalkIn && (
            <>
              <Button size="sm" variant="ghost" aria-label={`Edit ${r.name}`} onClick={() => openEdit(r)}>
                <Edit3 className="w-3.5 h-3.5" aria-hidden="true" />
              </Button>
              {r.isActive && (
                <>
                  <Button size="sm" variant="ghost" aria-label={`Create bill for ${r.name}`} onClick={() => navigate('billing', { customerId: r.id })}>
                    Create Bill
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => openReceivePayment(r)}
                  >
                    <Wallet className="w-3.5 h-3.5" aria-hidden="true" /> Receive
                  </Button>
                </>
              )}
              {can('manage_customers') && (
                <Button size="sm" variant="ghost" aria-label={`${r.isActive ? 'Deactivate' : 'Activate'} ${r.name}`} onClick={() => handleStatusChange(r)}>
                  {r.isActive ? <Archive className="w-3.5 h-3.5" aria-hidden="true" /> : <ArchiveRestore className="w-3.5 h-3.5" aria-hidden="true" />}
                </Button>
              )}
            </>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Customers & Receivables Ledger"
        subtitle="Manage customer credit limits, outstanding balances, receipts, and statements"
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => exportCustomers('xlsx')}>
              <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" /> Export Excel
            </Button>
            <Button variant="secondary" size="sm" onClick={() => exportCustomers('csv')}>
              <Download className="w-3.5 h-3.5" aria-hidden="true" /> Export CSV
            </Button>
            <Button variant="secondary" size="sm" onClick={printCustomerList}>
              <Printer className="w-3.5 h-3.5" aria-hidden="true" /> Print List
            </Button>
            <Button size="sm" onClick={openNew}>
              <Plus className="w-4 h-4" aria-hidden="true" /> Add Customer
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-3">
        <KpiCard label="Total Customers" value={String(summary.totalCustomers)} />
        <KpiCard label="Active" value={String(summary.activeCustomers)} />
        <KpiCard label="Inactive" value={String(summary.inactiveCustomers)} />
        <KpiCard label="New This Month" value={String(summary.newThisMonth)} />
        <KpiCard label="Total Outstanding" value={formatCurrency(summary.totalOutstandingPaise, currency)} alert={summary.totalOutstandingPaise > 0} />
        <KpiCard label="With Outstanding" value={String(summary.customersWithOutstanding)} />
      </div>

      <Card className="p-3">
        <div className="grid grid-cols-1 md:grid-cols-3 xl:grid-cols-6 gap-3 items-end">
          <Field label="Search Customers" htmlFor="cust-search" className="md:col-span-2">
            <input id="cust-search" type="search" className={inputClass} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Name, phone, or email..." />
          </Field>
          <Field label="Customer Type" htmlFor="cust-type-filter">
            <select id="cust-type-filter" className={inputClass} value={customerTypeFilter} onChange={(e) => setCustomerTypeFilter(e.target.value)}>
              <option value="">All types</option>
              <option value="individual">Individual</option>
              <option value="business">Business</option>
              <option value="retail">Retail</option>
              <option value="wholesale">Wholesale</option>
              <option value="distributor">Distributor</option>
              <option value="other">Other</option>
            </select>
          </Field>
          <Field label="Created From" htmlFor="cust-created-from">
            <input id="cust-created-from" type="date" className={inputClass} value={createdFrom} onChange={(e) => setCreatedFrom(e.target.value)} />
          </Field>
          <Field label="Created To" htmlFor="cust-created-to">
            <input id="cust-created-to" type="date" className={inputClass} value={createdTo} onChange={(e) => setCreatedTo(e.target.value)} />
          </Field>
          <label className="flex items-center gap-2 text-xs font-medium min-h-9.5 cursor-pointer">
            <input type="checkbox" checked={outstandingOnly} onChange={(e) => setOutstandingOnly(e.target.checked)} className="accent-[#111111]" />
            Outstanding only
          </label>
          <label className="flex items-center gap-2 text-xs font-medium min-h-9.5 cursor-pointer">
            <input type="checkbox" checked={includeInactive} onChange={(e) => setIncludeInactive(e.target.checked)} className="accent-[#111111]" />
            Include inactive
          </label>
        </div>
      </Card>

      <DataTable
        caption="Customers Directory"
        columns={columns}
        rows={customers}
        rowKey={(r) => r.id}
        loading={loading}
        onRowClick={openStatement}
        page={page}
        pageSize={pageSize}
        total={total}
        onPageChange={setPage}
      />

      <ModalDialog open={editOpen} onClose={() => setEditOpen(false)} title={editId ? 'Edit Customer' : 'Add Customer'}>
        <form onSubmit={handleSave} className="flex flex-col gap-3">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <Field label="Customer Name" htmlFor="cf-name" required>
              <input id="cf-name" className={inputClass} value={name} onChange={(e) => setName(e.target.value)} required />
            </Field>
            <Field label="Customer Type" htmlFor="cf-type">
              <select
                id="cf-type"
                className={inputClass}
                value={profile.customerType}
                onChange={(e) => updateProfile('customerType', e.target.value as CustomerRecord['customerType'])}
              >
                <option value="individual">Individual</option>
                <option value="business">Business</option>
                <option value="retail">Retail Customer</option>
                <option value="wholesale">Wholesale Customer</option>
                <option value="distributor">Distributor</option>
                <option value="other">Other</option>
              </select>
            </Field>
            <Field label="Customer Code" htmlFor="cf-code" hint="Leave blank to generate automatically; must be unique if entered.">
              <input id="cf-code" className={inputClass} value={profile.customerCode} onChange={(e) => updateProfile('customerCode', e.target.value)} placeholder="Auto-generated on save" />
            </Field>
            <Field label="GSTIN (Optional)" htmlFor="cf-gstin">
              <input id="cf-gstin" className={inputClass} value={profile.gstin} onChange={(e) => updateProfile('gstin', e.target.value.toUpperCase())} maxLength={15} />
            </Field>
            <Field label="PAN (Optional)" htmlFor="cf-pan">
              <input id="cf-pan" className={inputClass} value={profile.pan} onChange={(e) => updateProfile('pan', e.target.value.toUpperCase())} maxLength={10} />
            </Field>
            <Field label="Contact Person" htmlFor="cf-contact">
              <input id="cf-contact" className={inputClass} value={profile.contactPerson} onChange={(e) => updateProfile('contactPerson', e.target.value)} />
            </Field>
            <Field label="Gender" htmlFor="cf-gender">
              <select id="cf-gender" className={inputClass} value={profile.gender} onChange={(e) => updateProfile('gender', e.target.value)}>
                <option value="">Not specified</option>
                <option value="female">Female</option>
                <option value="male">Male</option>
                <option value="other">Other</option>
                <option value="prefer_not_to_say">Prefer not to say</option>
              </select>
            </Field>
            <Field label="Date of Birth" htmlFor="cf-dob">
              <input id="cf-dob" type="date" className={inputClass} value={profile.dateOfBirth} onChange={(e) => updateProfile('dateOfBirth', e.target.value)} />
            </Field>
          </div>
          <div className="flex items-center gap-3">
            {photoPreview && <img src={photoPreview} alt="Customer photo preview" className="w-12 h-12 rounded object-cover border border-[#E5E7EB]" />}
            <Button variant="secondary" size="sm" onClick={handlePickCustomerPhoto}>
              <Upload className="w-3.5 h-3.5" aria-hidden="true" /> {profile.customerPhoto ? 'Change Customer Photo' : 'Upload Customer Photo'}
            </Button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <Field label="Primary Mobile Number" htmlFor="cf-phone" required hint="Enter a valid Indian mobile number.">
              <input id="cf-phone" type="tel" className={inputClass} value={phone} onChange={(e) => setPhone(e.target.value)} required />
            </Field>
            <Field label="Email" htmlFor="cf-email">
              <input id="cf-email" type="email" className={inputClass} value={email} onChange={(e) => setEmail(e.target.value)} />
            </Field>
            <Field label="Alternate Mobile Number" htmlFor="cf-alt-phone">
              <input id="cf-alt-phone" type="tel" className={inputClass} value={profile.alternatePhone} onChange={(e) => updateProfile('alternatePhone', e.target.value)} />
            </Field>
            <Field label="WhatsApp Number" htmlFor="cf-whatsapp">
              <input id="cf-whatsapp" type="tel" className={inputClass} value={profile.whatsappNumber} onChange={(e) => updateProfile('whatsappNumber', e.target.value)} />
            </Field>
            <Field label="Landline Number" htmlFor="cf-landline">
              <input id="cf-landline" type="tel" className={inputClass} value={profile.landline} onChange={(e) => updateProfile('landline', e.target.value)} />
            </Field>
            <Field label="Website" htmlFor="cf-website">
              <input id="cf-website" type="url" className={inputClass} value={profile.website} onChange={(e) => updateProfile('website', e.target.value)} />
            </Field>
          </div>
          <CustomerAddressFields
            label="Billing Address"
            address={profile.billingAddress}
            onChange={(field, value) => updateAddress('billingAddress', field, value)}
          />
          <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
            <input
              type="checkbox"
              checked={profile.shippingSameAsBilling}
              onChange={(e) => updateProfile('shippingSameAsBilling', e.target.checked)}
              className="accent-[#111111]"
            />
            Shipping address same as billing address
          </label>
          {!profile.shippingSameAsBilling && (
            <CustomerAddressFields
              label="Shipping Address"
              address={profile.shippingAddress}
              onChange={(field, value) => updateAddress('shippingAddress', field, value)}
            />
          )}
          <fieldset className="border border-[#E5E7EB] rounded-md p-3">
            <legend className="text-xs font-semibold px-1 text-[#111111]">Business Information (Optional)</legend>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <Field label="Business Name" htmlFor="cf-business-name">
                <input id="cf-business-name" className={inputClass} value={profile.businessName} onChange={(e) => updateProfile('businessName', e.target.value)} />
              </Field>
              <Field label="Business Category" htmlFor="cf-business-category">
                <input id="cf-business-category" className={inputClass} value={profile.businessCategory} onChange={(e) => updateProfile('businessCategory', e.target.value)} />
              </Field>
              <Field label="Business Contact Person" htmlFor="cf-business-contact">
                <input id="cf-business-contact" className={inputClass} value={profile.businessContactPerson} onChange={(e) => updateProfile('businessContactPerson', e.target.value)} />
              </Field>
              <Field label="Business Phone" htmlFor="cf-business-phone">
                <input id="cf-business-phone" type="tel" className={inputClass} value={profile.businessPhone} onChange={(e) => updateProfile('businessPhone', e.target.value)} />
              </Field>
              <Field label="Business Email" htmlFor="cf-business-email">
                <input id="cf-business-email" type="email" className={inputClass} value={profile.businessEmail} onChange={(e) => updateProfile('businessEmail', e.target.value)} />
              </Field>
              <Field label="Business Website" htmlFor="cf-business-website">
                <input id="cf-business-website" type="url" className={inputClass} value={profile.businessWebsite} onChange={(e) => updateProfile('businessWebsite', e.target.value)} />
              </Field>
              <Field label="Business Address" htmlFor="cf-business-address" className="md:col-span-2">
                <textarea id="cf-business-address" rows={2} className={inputClass} value={profile.businessAddress} onChange={(e) => updateProfile('businessAddress', e.target.value)} />
              </Field>
            </div>
          </fieldset>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <Field label="Credit Limit (₹, 0 = Unlimited)" htmlFor="cf-cl">
              <input id="cf-cl" type="text" inputMode="decimal" className={inputClass} value={creditLimit} onChange={(e) => setCreditLimit(e.target.value)} />
            </Field>
            {!editId && (
              <Field label="Opening Balance (₹)" htmlFor="cf-ob">
                <input id="cf-ob" type="text" inputMode="decimal" className={inputClass} value={openingBal} onChange={(e) => setOpeningBal(e.target.value)} />
              </Field>
            )}
            {!editId && (
              <Field label="Opening Balance Type" htmlFor="cf-ob-type">
                <select id="cf-ob-type" className={inputClass} value={profile.openingBalanceType} onChange={(e) => updateProfile('openingBalanceType', e.target.value as CustomerRecord['openingBalanceType'])}>
                  <option value="receivable">Receivable (customer owes business)</option>
                  <option value="payable">Payable (business owes customer)</option>
                  <option value="zero">Zero Balance</option>
                </select>
              </Field>
            )}
            <Field label="Default Payment Terms" htmlFor="cf-terms">
              <select id="cf-terms" className={inputClass} value={profile.paymentTerms} onChange={(e) => updateProfile('paymentTerms', e.target.value)}>
                <option value="immediate">Immediate</option>
                <option value="7_days">7 Days</option>
                <option value="15_days">15 Days</option>
                <option value="30_days">30 Days</option>
                <option value="custom">Custom</option>
              </select>
            </Field>
            <Field label="Preferred Payment Method" htmlFor="cf-preferred-method">
              <select id="cf-preferred-method" className={inputClass} value={profile.preferredPaymentMethod} onChange={(e) => updateProfile('preferredPaymentMethod', e.target.value as PaymentMethod)}>
                <option value="cash">Cash</option>
                <option value="upi">UPI</option>
                <option value="card">Card</option>
                <option value="bank_transfer">Bank Transfer</option>
              </select>
            </Field>
            <Field label="Customer Category" htmlFor="cf-category">
              <input id="cf-category" className={inputClass} value={profile.customerCategory} onChange={(e) => updateProfile('customerCategory', e.target.value)} />
            </Field>
            <Field label="Tags (comma-separated)" htmlFor="cf-tags">
              <input id="cf-tags" className={inputClass} value={profile.customerTags} onChange={(e) => updateProfile('customerTags', e.target.value)} />
            </Field>
            <Field label="Customer Source" htmlFor="cf-source">
              <input id="cf-source" className={inputClass} value={profile.customerSource} onChange={(e) => updateProfile('customerSource', e.target.value)} />
            </Field>
          </div>
          <Field label="Notes" htmlFor="cf-notes">
            <textarea id="cf-notes" rows={3} className={inputClass} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setEditOpen(false)}>Cancel</Button>
            <Button type="submit">Save Customer</Button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={Boolean(details)}
        onClose={() => setDetails(null)}
        title={`Customer Profile — ${details?.customer?.name ?? ''}`}
        size="wide"
        footer={
          details && (
            <>
              <Button variant="secondary" onClick={() => api.exportPdf(buildStatementHtml(), {
                suggestedFilename: `statement-${details.customer.name}.pdf`,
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
            <div className="p-3 border border-[#E5E7EB] rounded bg-[#F9FAFB] flex flex-wrap justify-between gap-2 text-xs">
              <div>
                <strong>{details.customer.name}</strong> • CUST-{String(details.customer.id).padStart(5, '0')} • {details.customer.phone || 'No phone'}
              </div>
              <div>
                Balance Receivable: <strong className="text-sm">{formatCurrency(details.customer.currentBalancePaise, currency)}</strong>
              </div>
            </div>
            <nav aria-label="Customer profile sections" className="flex flex-wrap gap-2 border-b border-[#E5E7EB] pb-2">
              {([
                ['overview', 'Overview'],
                ['sales', 'Sales History'],
                ['payments', 'Payment History'],
                ['returns', 'Credit Notes'],
                ['ledger', 'Customer Ledger'],
                ['addresses', 'Addresses'],
                ['notes', 'Notes & Activity'],
              ] as const).map(([tab, label]) => (
                <Button key={tab} size="sm" variant={detailsTab === tab ? 'primary' : 'secondary'} onClick={() => setDetailsTab(tab)}>
                  {label}
                </Button>
              ))}
            </nav>

            {detailsTab === 'overview' && (
              <div className="flex flex-col gap-4">
                <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
                  <KpiCard label="Total Sales" value={formatCurrency(details.summary.total_sales_paise, currency)} />
                  <KpiCard label="Total Payments" value={formatCurrency(details.summary.total_payments_paise, currency)} />
                  <KpiCard label="Total Returns" value={formatCurrency(details.summary.total_returns_paise, currency)} />
                  <KpiCard label="Outstanding" value={formatCurrency(details.customer.currentBalancePaise, currency)} alert={details.customer.currentBalancePaise > 0} />
                  <KpiCard label="Invoices" value={String(details.summary.total_invoices)} />
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-sm">
                  <Card className="p-4">
                    <h3 className="text-sm font-semibold mt-0">Customer Details</h3>
                    <p className="text-xs">Type: {details.customer.customerType}</p>
                    <p className="text-xs">Code: {details.customer.customerCode || '—'}</p>
                    <p className="text-xs">Phone: {details.customer.phone || '—'} • Email: {details.customer.email || '—'}</p>
                    <p className="text-xs">Contact: {details.customer.contactPerson || '—'}</p>
                    <p className="text-xs">Credit limit: {details.customer.creditLimitPaise ? formatCurrency(details.customer.creditLimitPaise, currency) : 'Unlimited'}</p>
                    <p className="text-xs">Last transaction: {details.summary.last_transaction_date ? formatDateTimeIST(details.summary.last_transaction_date, { dateOnly: true }) : '—'}</p>
                  </Card>
                  <Card className="p-4">
                    <h3 className="text-sm font-semibold mt-0">Billing Address</h3>
                    <p className="text-xs">
                      {formatAddress(details.customer.billingAddress) || 'No billing address'}
                    </p>
                    <p className="text-xs">Business: {details.customer.businessName || '—'}</p>
                  </Card>
                </div>
              </div>
            )}

            {detailsTab === 'sales' && (
              <div className="table-wrapper max-h-80">
                <table className="cfp-table">
                  <thead><tr><th>Invoice</th><th>Date</th><th className="text-right">Total</th><th className="text-right">Paid</th><th className="text-right">Outstanding</th><th>Status</th></tr></thead>
                  <tbody>
                    {details.sales.map((sale: any) => (
                      <tr key={sale.id}>
                        <td>{sale.invoice_number}</td>
                        <td>{formatDateTimeIST(sale.sale_date, { dateOnly: true })}</td>
                        <td className="text-right">{formatCurrency(sale.total_paise, currency)}</td>
                        <td className="text-right">{formatCurrency(sale.paid_paise, currency)}</td>
                        <td className="text-right">{formatCurrency(sale.balance_paise, currency)}</td>
                        <td>{sale.payment_status}</td>
                      </tr>
                    ))}
                    {details.sales.length === 0 && <tr><td colSpan={6}>No sales recorded.</td></tr>}
                  </tbody>
                </table>
              </div>
            )}

            {detailsTab === 'payments' && (
              <div className="table-wrapper max-h-80">
                <table className="cfp-table">
                  <thead><tr><th>Receipt</th><th>Date</th><th>Invoice</th><th>Method</th><th>Reference</th><th className="text-right">Amount</th><th>Notes</th><th>Action</th></tr></thead>
                  <tbody>
                    {details.payments.map((payment: any) => (
                      <tr key={payment.id}>
                        <td>RCPT-{String(payment.id).padStart(5, '0')}</td>
                        <td>{formatDateTimeIST(payment.payment_date, { dateOnly: true })}</td>
                        <td>{payment.allocated_to || 'Advance'}</td>
                        <td>{payment.payment_method}</td>
                        <td>{payment.reference_no || '—'}</td>
                        <td className="text-right">{formatCurrency(payment.amount_paise, currency)}</td>
                        <td>{payment.notes || '—'}</td>
                        <td className="flex gap-1">
                          <Button size="sm" variant="ghost" onClick={() => printPaymentReceipt(details.customer, payment)}>Print</Button>
                          <Button size="sm" variant="ghost" onClick={() => printPaymentReceipt(details.customer, payment, true)}>PDF</Button>
                        </td>
                      </tr>
                    ))}
                    {details.payments.length === 0 && <tr><td colSpan={8}>No payments recorded.</td></tr>}
                  </tbody>
                </table>
              </div>
            )}

            {detailsTab === 'returns' && (
              <div className="table-wrapper max-h-80">
                <table className="cfp-table">
                  <thead><tr><th>Credit Note</th><th>Original Invoice</th><th>Date</th><th>Refund Status</th><th className="text-right">Amount</th></tr></thead>
                  <tbody>
                    {details.returns.map((creditNote: any) => (
                      <tr key={creditNote.id}>
                        <td>{creditNote.credit_note_number}</td>
                        <td>{creditNote.original_invoice_number || creditNote.linked_invoice_number || '—'}</td>
                        <td>{formatDateTimeIST(creditNote.credit_note_date, { dateOnly: true })}</td>
                        <td>{creditNote.refund_status}</td>
                        <td className="text-right">{formatCurrency(creditNote.total_paise, currency)}</td>
                      </tr>
                    ))}
                    {details.returns.length === 0 && <tr><td colSpan={5}>No credit notes recorded.</td></tr>}
                  </tbody>
                </table>
              </div>
            )}

            {detailsTab === 'ledger' && (
              <div className="flex flex-col gap-3">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-w-lg">
                  <Field label="From Date" htmlFor="statement-from">
                    <input id="statement-from" type="date" className={inputClass} value={statementFrom} onChange={(e) => setStatementFrom(e.target.value)} />
                  </Field>
                  <Field label="To Date" htmlFor="statement-to">
                    <input id="statement-to" type="date" className={inputClass} value={statementTo} onChange={(e) => setStatementTo(e.target.value)} />
                  </Field>
                </div>
                <div className="table-wrapper max-h-80">
                  <table className="cfp-table">
                    <thead><tr><th>Date</th><th>Entry</th><th>Ref No</th><th className="text-right">Debit</th><th className="text-right">Credit</th><th className="text-right">Balance</th></tr></thead>
                    <tbody>
                      {details.ledger.filter((entry: any) => {
                        const date = String(entry.entry_date).slice(0, 10);
                        return (!statementFrom || date >= statementFrom) && (!statementTo || date <= statementTo);
                      }).map((entry: any) => (
                        <tr key={entry.id}>
                          <td>{formatDateTimeIST(entry.entry_date, { dateOnly: true })}</td>
                          <td className="uppercase text-xs">{entry.entry_type}</td>
                          <td>{entry.reference_number || '—'}</td>
                          <td className="text-right">{entry.debit_paise > 0 ? formatCurrency(entry.debit_paise, currency) : '—'}</td>
                          <td className="text-right">{entry.credit_paise > 0 ? formatCurrency(entry.credit_paise, currency) : '—'}</td>
                          <td className="text-right font-semibold">{formatCurrency(entry.balance_after_paise, currency)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {detailsTab === 'addresses' && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <Card className="p-4"><h3 className="text-sm font-semibold mt-0">Billing Address</h3><p className="text-xs">{formatAddress(details.customer.billingAddress) || '—'}</p></Card>
                <Card className="p-4"><h3 className="text-sm font-semibold mt-0">Shipping Address</h3><p className="text-xs">{details.customer.shippingSameAsBilling ? 'Same as billing address' : formatAddress(details.customer.shippingAddress) || '—'}</p></Card>
                <Card className="p-4"><h3 className="text-sm font-semibold mt-0">Business Address</h3><p className="text-xs">{details.customer.businessAddress || '—'}</p></Card>
              </div>
            )}

            {detailsTab === 'notes' && (
              <div className="flex flex-col gap-3">
                <Card className="p-4"><h3 className="text-sm font-semibold mt-0">Customer Notes</h3><p className="text-xs whitespace-pre-wrap">{details.customer.notes || 'No notes recorded.'}</p></Card>
                <div className="table-wrapper max-h-64">
                  <table className="cfp-table">
                    <thead><tr><th>Date</th><th>Activity</th><th>User</th></tr></thead>
                    <tbody>
                      {details.activity.map((activity: any, index: number) => (
                        <tr key={`${activity.created_at}-${index}`}><td>{formatDateTimeIST(activity.created_at)}</td><td>{activity.summary}</td><td>{activity.username}</td></tr>
                      ))}
                      {details.activity.length === 0 && <tr><td colSpan={3}>No activity recorded.</td></tr>}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </ModalDialog>

      <ModalDialog open={payOpen} onClose={() => setPayOpen(false)} title={`Receive Payment — ${payCustomer?.name ?? ''}`} size="sm">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!payCustomer || paySubmitting) return;
            setPaySubmitting(true);
            try {
              const result = await api.receiveCustomerPayment<{ paymentId: number }>({
                customerId: payCustomer.id,
                paymentDate: payDate,
                amountPaise: toPaise(payAmt),
                paymentMethod: payMethod,
                saleId: paySaleId ? Number(paySaleId) : undefined,
                allocationMode: payAllocationMode,
                referenceNo: payRef,
                notes: payNotes,
                idempotencyKey: paymentKey,
              });
              setPayOpen(false);
              await loadAll();
              notify('success', 'Payment Received', `Receipt RCPT-${String(result.paymentId).padStart(5, '0')} recorded for ${payCustomer.name}`);
              try {
                const updatedDetails = await api.getCustomerDetails<any>(payCustomer.id);
                setDetails(updatedDetails);
                setDetailsTab('payments');
              } catch (refreshError) {
                notify('error', 'Profile Refresh Failed', refreshError instanceof Error ? refreshError.message : 'Payment was saved, but the profile could not be refreshed.');
              }
            } catch (err) {
              notify('error', 'Payment Failed', err instanceof Error ? err.message : 'Unable to record receipt.');
            } finally {
              setPaySubmitting(false);
            }
          }}
          className="flex flex-col gap-3"
        >
          <div className="rounded border border-[#E5E7EB] bg-[#F9FAFB] p-3 text-xs">
            Current customer balance: <strong>{formatCurrency(payCustomer?.currentBalancePaise ?? 0, currency)}</strong>
          </div>
          <Field label="Payment Date" htmlFor="cp-date" required>
            <input id="cp-date" type="date" className={inputClass} value={payDate} onChange={(e) => setPayDate(e.target.value)} required />
          </Field>
          <Field label="Allocate Payment" htmlFor="cp-allocation">
            <select
              id="cp-allocation"
              className={inputClass}
              value={payAllocationMode === 'advance' ? 'advance' : paySaleId || 'automatic'}
              onChange={(e) => {
                if (e.target.value === 'advance') {
                  setPayAllocationMode('advance');
                  setPaySaleId('');
                } else {
                  setPayAllocationMode('automatic');
                  setPaySaleId(e.target.value === 'automatic' ? '' : e.target.value);
                }
              }}
            >
              <option value="automatic">Oldest invoices, then opening balance, then advance</option>
              <option value="advance">Keep entire amount as customer advance</option>
              {paymentInvoices.map((invoice) => (
                <option key={invoice.id} value={String(invoice.id)}>
                  {invoice.invoice_number} — Due {formatCurrency(invoice.balance_paise, currency)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Amount Received (₹)" htmlFor="cp-amt" required>
            <input id="cp-amt" type="text" inputMode="decimal" className={inputClass} value={payAmt} onChange={(e) => setPayAmt(e.target.value)} required />
          </Field>
          <Field label="Method" htmlFor="cp-method">
            <select id="cp-method" className={inputClass} value={payMethod} onChange={(e) => setPayMethod(e.target.value as PaymentMethod)}>
              <option value="cash">Cash</option>
              <option value="upi">UPI</option>
              <option value="card">Card</option>
              <option value="bank_transfer">Bank Transfer</option>
            </select>
          </Field>
          <Field label="Reference / UTR No" htmlFor="cp-ref">
            <input id="cp-ref" className={inputClass} value={payRef} onChange={(e) => setPayRef(e.target.value)} />
          </Field>
          <Field label="Notes" htmlFor="cp-notes">
            <textarea id="cp-notes" rows={2} className={inputClass} value={payNotes} onChange={(e) => setPayNotes(e.target.value)} />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setPayOpen(false)}>Cancel</Button>
            <Button type="submit" disabled={paySubmitting}>{paySubmitting ? 'Saving...' : 'Save Receipt'}</Button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
