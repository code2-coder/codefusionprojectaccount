import React, { useCallback, useEffect, useState } from 'react';
import { Download, FileSpreadsheet, Plus, XCircle } from 'lucide-react';
import { api } from '../../services/api';
import { useApp } from '../../stores/AppContext';
import { formatCurrency, formatDateTimeIST, fromPaise, toISTDateString, toPaise } from '@shared/calculations';
import { buildGenericDocumentHtml, getPrintPageOptions } from '../../utils/printTemplates';
import {
  Button,
  Card,
  DataTable,
  Field,
  KpiCard,
  ModalDialog,
  PageHeader,
  SimpleHorizontalList,
  StatusBadge,
  type TableColumn,
  inputClass,
} from '../../components/UiPrimitives';
import type { PaymentMethod } from '@shared/types';

export function ExpensesModule() {
  const { activeBusiness, defaultPrintableTemplate, customLogoDataUri, defaultLogoDataUri, dateFrom, dateTo, refreshTick, confirm, notify } = useApp();
  const [expenses, setExpenses] = useState<any[]>([]);
  const [totalPaise, setTotalPaise] = useState(0);
  const [categories, setCategories] = useState<any[]>([]);
  const [accounts, setAccounts] = useState<any[]>([]);
  const [catFilter, setCatFilter] = useState<number | ''>('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const [createOpen, setCreateOpen] = useState(false);
  const [categoryId, setCategoryId] = useState<number>(0);
  const [expenseDate, setExpenseDate] = useState(toISTDateString());
  const [amountStr, setAmountStr] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash');
  const [accountId, setAccountId] = useState<number | ''>('');
  const [description, setDescription] = useState('');
  const [attachmentPath, setAttachmentPath] = useState('');

  const currency = activeBusiness?.currency || 'INR';

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [expRes, catRes, accRes] = await Promise.all([
        api.listExpenses<{ items: any[]; totalPaise: number }>({
          categoryId: catFilter || undefined,
          search,
          dateFrom,
          dateTo,
          limit: 200,
        }),
        api.listExpenseCategories<any[]>(),
        api.listAccounts<any[]>(),
      ]);
      setExpenses(expRes.items);
      setTotalPaise(expRes.totalPaise);
      setCategories(catRes);
      setAccounts(accRes);
      if (categoryId === 0 && catRes.length > 0) setCategoryId(catRes[0].id);
    } catch (err) {
      notify('error', 'Load Error', err instanceof Error ? err.message : 'Unable to load expenses.');
    } finally {
      setLoading(false);
    }
  }, [catFilter, search, dateFrom, dateTo, categoryId, notify]);

  useEffect(() => {
    loadAll();
  }, [loadAll, refreshTick]);

  const categoryTotals = categories
    .map((c) => ({
      label: c.name,
      value: expenses
        .filter((e) => e.category_id === c.id && e.status === 'recorded')
        .reduce((acc, e) => acc + Number(e.amount_paise), 0),
    }))
    .filter((x) => x.value > 0)
    .sort((a, b) => b.value - a.value);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.createExpense({
        categoryId,
        expenseDate: `${expenseDate}T${new Date().toISOString().slice(11)}`,
        amountPaise: toPaise(amountStr),
        paymentMethod,
        accountId: accountId || null,
        description,
        attachmentPath,
      });
      setCreateOpen(false);
      setAmountStr('');
      setDescription('');
      setAttachmentPath('');
      await loadAll();
      notify('success', 'Expense Recorded', 'Expense saved and cash/bank balance updated.');
    } catch (err) {
      notify('error', 'Save Failed', err instanceof Error ? err.message : 'Unable to record expense.');
    }
  };

  const handleReverse = async (row: any) => {
    const ok = await confirm({
      title: `Reverse Expense ${row.expense_number}?`,
      message: 'Reversing restores the paid amount back to the cash/bank account while keeping an audit record.',
      confirmLabel: 'Reverse Expense',
      destructive: true,
    });
    if (!ok) return;
    await api.reverseExpense(row.id, 'Reversed by authorized user');
    await loadAll();
    notify('info', 'Expense Reversed', `${row.expense_number} reversed.`);
  };

  const columns: TableColumn<any>[] = [
    { key: 'expense_number', header: 'Expense No', sortable: true, sortValue: (r) => r.expense_number, render: (r) => <strong>{r.expense_number}</strong> },
    { key: 'date', header: 'Date', render: (r) => formatDateTimeIST(r.expense_date, { dateOnly: true }) },
    { key: 'category', header: 'Category', render: (r) => r.category_name },
    { key: 'desc', header: 'Description', render: (r) => r.description || '—' },
    { key: 'method', header: 'Paid Via', render: (r) => `${String(r.payment_method).toUpperCase()}${r.account_name ? ` (${r.account_name})` : ''}` },
    { key: 'amount', header: 'Amount', align: 'right', render: (r) => <strong>{formatCurrency(r.amount_paise, currency)}</strong> },
    { key: 'status', header: 'Status', render: (r) => <StatusBadge label={String(r.status).toUpperCase()} tone={r.status === 'reversed' ? 'danger' : 'solid'} /> },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) =>
        r.status === 'recorded' ? (
          <Button size="sm" variant="ghost" aria-label={`Reverse ${r.expense_number}`} onClick={() => handleReverse(r)}>
            <XCircle className="w-3.5 h-3.5 text-[#991B1B]" aria-hidden="true" />
          </Button>
        ) : null,
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Expense Management"
        subtitle={`Operating expenses from ${dateFrom} to ${dateTo}`}
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              onClick={async () => {
                if (!activeBusiness) return;
                const html = buildGenericDocumentHtml({
                  title: 'EXPENSE REGISTER',
                  docDate: `${dateFrom} to ${dateTo}`,
                  business: activeBusiness,
                  logoDataUri: customLogoDataUri || defaultLogoDataUri,
                  template: defaultPrintableTemplate,
                  headers: ['Expense No', 'Date', 'Category', 'Description', 'Method', 'Amount', 'Status'],
                  rows: expenses.map((e) => [
                    e.expense_number,
                    formatDateTimeIST(e.expense_date, { dateOnly: true }),
                    e.category_name,
                    e.description,
                    e.payment_method.toUpperCase(),
                    formatCurrency(e.amount_paise, currency),
                    e.status.toUpperCase(),
                  ]),
                  summaryLines: [{ label: 'Total Recorded Expenses', value: formatCurrency(totalPaise, currency), bold: true }],
                });
                const res = await api.exportPdf(html, {
                  suggestedFilename: `expenses-${dateFrom}-to-${dateTo}.pdf`,
                  ...getPrintPageOptions(defaultPrintableTemplate),
                });
                if (res.filePath) notify('success', 'PDF Saved', res.filePath);
              }}
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" /> PDF
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={async () => {
                const res = await api.exportSpreadsheet({
                  format: 'xlsx',
                  suggestedFilename: `expenses-${dateFrom}-to-${dateTo}.xlsx`,
                  sheetName: 'Expenses',
                  columns: [
                    { key: 'no', header: 'Expense No' },
                    { key: 'date', header: 'Date' },
                    { key: 'cat', header: 'Category' },
                    { key: 'desc', header: 'Description' },
                    { key: 'amount', header: 'Amount' },
                    { key: 'status', header: 'Status' },
                  ],
                  rows: expenses.map((e) => ({
                    no: e.expense_number,
                    date: formatDateTimeIST(e.expense_date, { dateOnly: true }),
                    cat: e.category_name,
                    desc: e.description,
                    amount: fromPaise(e.amount_paise),
                    status: e.status,
                  })),
                });
                if (res) notify('success', 'Excel Exported', res.filePath);
              }}
            >
              <FileSpreadsheet className="w-3.5 h-3.5" aria-hidden="true" /> Excel
            </Button>
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="w-4 h-4" aria-hidden="true" /> Record Expense
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="flex flex-col gap-3">
          <KpiCard label="Total Expenses (Selected Period)" value={formatCurrency(totalPaise, currency)} />
          <SimpleHorizontalList title="Category Breakdown" items={categoryTotals} formatVal={(v) => formatCurrency(v, currency)} />
        </div>
        <div className="lg:col-span-2 flex flex-col gap-3">
          <Card className="p-3">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <Field label="Search Expenses" htmlFor="exp-search">
                <input id="exp-search" type="search" className={inputClass} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="EXP-00001 or description..." />
              </Field>
              <Field label="Category" htmlFor="exp-cat-f">
                <select id="exp-cat-f" className={inputClass} value={catFilter} onChange={(e) => setCatFilter(e.target.value ? Number(e.target.value) : '')}>
                  <option value="">All Categories</option>
                  {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </Field>
            </div>
          </Card>
          <DataTable caption="Expense Register" columns={columns} rows={expenses} rowKey={(r) => r.id} loading={loading} />
        </div>
      </div>

      <ModalDialog open={createOpen} onClose={() => setCreateOpen(false)} title="Record Business Expense">
        <form onSubmit={handleCreate} className="flex flex-col gap-3">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <Field label="Category" htmlFor="ef-cat" required>
              <select id="ef-cat" className={inputClass} value={categoryId} onChange={(e) => setCategoryId(Number(e.target.value))} required>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </Field>
            <Field label="Expense Date" htmlFor="ef-date" required>
              <input id="ef-date" type="date" className={inputClass} value={expenseDate} onChange={(e) => setExpenseDate(e.target.value)} required />
            </Field>
            <Field label="Amount (₹)" htmlFor="ef-amt" required>
              <input id="ef-amt" type="text" inputMode="decimal" className={inputClass} value={amountStr} onChange={(e) => setAmountStr(e.target.value)} required />
            </Field>
            <Field label="Payment Method" htmlFor="ef-pm">
              <select id="ef-pm" className={inputClass} value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}>
                <option value="cash">Cash</option>
                <option value="upi">UPI</option>
                <option value="card">Card</option>
                <option value="bank_transfer">Bank Transfer</option>
              </select>
            </Field>
          </div>
          <Field label="Paid From Account" htmlFor="ef-acc">
            <select id="ef-acc" className={inputClass} value={accountId} onChange={(e) => setAccountId(e.target.value ? Number(e.target.value) : '')}>
              <option value="">Auto by Method</option>
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </Field>
          <Field label="Description" htmlFor="ef-desc" required>
            <input id="ef-desc" className={inputClass} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="e.g. Monthly shop electricity bill" required />
          </Field>
          <div className="flex items-center justify-between pt-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={async () => {
                const res = await api.pickImage('expense-receipt');
                if (res) setAttachmentPath(res.filePath);
              }}
            >
              {attachmentPath ? 'Receipt Attached' : 'Attach Receipt Image'}
            </Button>
            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => setCreateOpen(false)}>Cancel</Button>
              <Button type="submit">Save Expense</Button>
            </div>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
