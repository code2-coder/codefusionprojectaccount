import React, { useCallback, useEffect, useState } from 'react';
import { ArrowRightLeft, Plus } from 'lucide-react';
import { api } from '../../services/api';
import { useApp } from '../../stores/AppContext';
import { formatCurrency, formatDateTimeIST, toISTDateString, toPaise } from '@shared/calculations';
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

export function CashBankModule() {
  const { activeBusiness, dateFrom, dateTo, refreshTick, notify } = useApp();
  const [accounts, setAccounts] = useState<any[]>([]);
  const [transactions, setTransactions] = useState<any[]>([]);
  const [accountFilter, setAccountFilter] = useState<number | ''>('');
  const [loading, setLoading] = useState(true);

  const [acctModalOpen, setAcctModalOpen] = useState(false);
  const [acctName, setAcctName] = useState('');
  const [acctType, setAcctType] = useState<'cash' | 'bank' | 'upi' | 'other'>('bank');
  const [acctNumber, setAcctNumber] = useState('');
  const [bankName, setBankName] = useState('');
  const [ifscCode, setIfscCode] = useState('');
  const [openingBal, setOpeningBal] = useState('0');

  const [txModalOpen, setTxModalOpen] = useState(false);
  const [txType, setTxType] = useState<'deposit' | 'withdrawal' | 'transfer'>('deposit');
  const [fromAcctId, setFromAcctId] = useState<number>(0);
  const [toAcctId, setToAcctId] = useState<number>(0);
  const [txDate, setTxDate] = useState(toISTDateString());
  const [txAmount, setTxAmount] = useState('');
  const [txDesc, setTxDesc] = useState('');

  const currency = activeBusiness?.currency || 'INR';

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [aRes, tRes] = await Promise.all([
        api.listAccounts<any[]>(),
        api.listAccountTransactions<{ items: any[] }>({
          accountId: accountFilter || undefined,
          dateFrom,
          dateTo,
          limit: 200,
        }),
      ]);
      setAccounts(aRes);
      setTransactions(tRes.items);
      if (fromAcctId === 0 && aRes.length > 0) setFromAcctId(aRes[0].id);
      if (toAcctId === 0 && aRes.length > 1) setToAcctId(aRes[1].id);
    } catch (err) {
      notify('error', 'Load Error', err instanceof Error ? err.message : 'Unable to load accounts.');
    } finally {
      setLoading(false);
    }
  }, [accountFilter, dateFrom, dateTo, fromAcctId, toAcctId, notify]);

  useEffect(() => {
    loadAll();
  }, [loadAll, refreshTick]);

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.createAccount({
        name: acctName,
        accountType: acctType,
        accountNumber: acctNumber,
        bankName,
        ifscCode,
        openingBalancePaise: toPaise(openingBal),
      });
      setAcctModalOpen(false);
      setAcctName('');
      setOpeningBal('0');
      await loadAll();
      notify('success', 'Account Created', `${acctName} added.`);
    } catch (err) {
      notify('error', 'Create Failed', err instanceof Error ? err.message : 'Unable to create account.');
    }
  };

  const handleRecordEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.recordAccountEntry({
        txType,
        accountId: fromAcctId,
        toAccountId: txType === 'transfer' ? toAcctId : null,
        txDate: `${txDate}T${new Date().toISOString().slice(11)}`,
        amountPaise: toPaise(txAmount),
        description: txDesc,
        idempotencyKey: `cbtx-${txType}-${Date.now()}`,
      });
      setTxModalOpen(false);
      setTxAmount('');
      setTxDesc('');
      await loadAll();
      notify('success', 'Entry Recorded', 'Account balances updated.');
    } catch (err) {
      notify('error', 'Transaction Failed', err instanceof Error ? err.message : 'Unable to record transaction.');
    }
  };

  const totalCashAndBank = accounts.reduce((acc, a) => acc + Number(a.current_balance_paise || 0), 0);

  const columns: TableColumn<any>[] = [
    { key: 'tx_date', header: 'Date & Time', render: (r) => <span className="text-xs text-[#6B7280]">{formatDateTimeIST(r.tx_date)}</span> },
    { key: 'account_name', header: 'Account', render: (r) => <strong>{r.account_name}</strong> },
    { key: 'tx_type', header: 'Type', render: (r) => <StatusBadge label={String(r.tx_type).replace(/_/g, ' ').toUpperCase()} tone={r.direction === 'in' ? 'solid' : 'neutral'} /> },
    { key: 'ref', header: 'Reference', render: (r) => r.reference_number || '—' },
    { key: 'desc', header: 'Description', render: (r) => r.description },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      render: (r) => (
        <span className={r.direction === 'in' ? 'font-semibold text-[#111111]' : 'font-semibold text-[#991B1B]'}>
          {r.direction === 'in' ? '+' : '-'}
          {formatCurrency(r.amount_paise, currency)}
        </span>
      ),
    },
    { key: 'bal', header: 'Balance After', align: 'right', render: (r) => formatCurrency(r.balance_after_paise, currency) },
  ];

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Cash & Bank Management"
        subtitle={`Total Liquidity Across Accounts: ${formatCurrency(totalCashAndBank, currency)}`}
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => setAcctModalOpen(true)}>
              <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Add Account
            </Button>
            <Button size="sm" onClick={() => setTxModalOpen(true)}>
              <ArrowRightLeft className="w-3.5 h-3.5" aria-hidden="true" /> Deposit / Withdraw / Transfer
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {accounts.map((a) => (
          <KpiCard
            key={a.id}
            label={`${a.name} (${String(a.account_type).toUpperCase()})`}
            value={formatCurrency(a.current_balance_paise, currency)}
            subtext={a.bank_name ? `${a.bank_name} ${a.account_number}` : `Opening: ${formatCurrency(a.opening_balance_paise, currency)}`}
            onClick={() => setAccountFilter(accountFilter === a.id ? '' : a.id)}
          />
        ))}
      </div>

      <Card className="p-3">
        <Field label="Filter Account Ledger" htmlFor="cb-filter">
          <select id="cb-filter" className={inputClass} value={accountFilter} onChange={(e) => setAccountFilter(e.target.value ? Number(e.target.value) : '')}>
            <option value="">All Cash, Bank &amp; UPI Accounts</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>{a.name} ({a.account_type})</option>
            ))}
          </select>
        </Field>
      </Card>

      <DataTable caption="Cash Book & Account Ledger" columns={columns} rows={transactions} rowKey={(r) => r.id} loading={loading} />

      <ModalDialog open={acctModalOpen} onClose={() => setAcctModalOpen(false)} title="Create Cash / Bank Account" size="sm">
        <form onSubmit={handleCreateAccount} className="flex flex-col gap-3">
          <Field label="Account Name" htmlFor="ca-name" required>
            <input id="ca-name" className={inputClass} value={acctName} onChange={(e) => setAcctName(e.target.value)} required />
          </Field>
          <Field label="Account Type" htmlFor="ca-type">
            <select id="ca-type" className={inputClass} value={acctType} onChange={(e) => setAcctType(e.target.value as any)}>
              <option value="cash">Cash</option>
              <option value="bank">Bank</option>
              <option value="upi">UPI</option>
              <option value="other">Other</option>
            </select>
          </Field>
          <Field label="Opening Balance (₹)" htmlFor="ca-open">
            <input id="ca-open" type="text" inputMode="decimal" className={inputClass} value={openingBal} onChange={(e) => setOpeningBal(e.target.value)} />
          </Field>
          {acctType === 'bank' && (
            <>
              <Field label="Bank Name" htmlFor="ca-bank">
                <input id="ca-bank" className={inputClass} value={bankName} onChange={(e) => setBankName(e.target.value)} />
              </Field>
              <Field label="Account Number" htmlFor="ca-num">
                <input id="ca-num" className={inputClass} value={acctNumber} onChange={(e) => setAcctNumber(e.target.value)} />
              </Field>
              <Field label="IFSC Code" htmlFor="ca-ifsc">
                <input id="ca-ifsc" className={inputClass} value={ifscCode} onChange={(e) => setIfscCode(e.target.value)} />
              </Field>
            </>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setAcctModalOpen(false)}>Cancel</Button>
            <Button type="submit">Create Account</Button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog open={txModalOpen} onClose={() => setTxModalOpen(false)} title="Record Cash / Bank Transaction" size="sm">
        <form onSubmit={handleRecordEntry} className="flex flex-col gap-3">
          <Field label="Transaction Type" htmlFor="tx-t">
            <select id="tx-t" className={inputClass} value={txType} onChange={(e) => setTxType(e.target.value as any)}>
              <option value="deposit">Deposit / Cash In</option>
              <option value="withdrawal">Withdrawal / Owner Draw</option>
              <option value="transfer">Internal Account Transfer</option>
            </select>
          </Field>
          <Field label={txType === 'transfer' ? 'From Account' : 'Account'} htmlFor="tx-from">
            <select id="tx-from" className={inputClass} value={fromAcctId} onChange={(e) => setFromAcctId(Number(e.target.value))}>
              {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </Field>
          {txType === 'transfer' && (
            <Field label="To Destination Account" htmlFor="tx-to">
              <select id="tx-to" className={inputClass} value={toAcctId} onChange={(e) => setToAcctId(Number(e.target.value))}>
                {accounts.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </Field>
          )}
          <Field label="Date" htmlFor="tx-d">
            <input id="tx-d" type="date" className={inputClass} value={txDate} onChange={(e) => setTxDate(e.target.value)} />
          </Field>
          <Field label="Amount (₹)" htmlFor="tx-amt" required>
            <input id="tx-amt" type="text" inputMode="decimal" className={inputClass} value={txAmount} onChange={(e) => setTxAmount(e.target.value)} required />
          </Field>
          <Field label="Description" htmlFor="tx-desc">
            <input id="tx-desc" className={inputClass} value={txDesc} onChange={(e) => setTxDesc(e.target.value)} placeholder="e.g. Cash deposited to bank" />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setTxModalOpen(false)}>Cancel</Button>
            <Button type="submit">Record Entry</Button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
