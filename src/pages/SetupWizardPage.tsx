import React, { useState } from 'react';
import { ShieldCheck, CheckCircle2, FolderOpen, Upload } from 'lucide-react';
import { api } from '../services/api';
import { useApp } from '../stores/AppContext';
import { Button, Card, Field, inputClass } from '../components/UiPrimitives';
import { getIndianFinancialYear } from '@shared/calculations';
import type { InvoiceTitle, PaperSize, PaymentMethod, UserSession } from '@shared/types';

export function SetupWizardPage({ registrationMode = false }: { registrationMode?: boolean }) {
  const { defaultLogoDataUri, defaultBackupDir, reloadBootstrap, setSessionDirect, closeCreateAccount, notify } = useApp();
  const fy = getIndianFinancialYear();

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [submitting, setSubmitting] = useState(false);
  const [recoveryKeyModal, setRecoveryKeyModal] = useState<string | null>(null);
  const [pendingSession, setPendingSession] = useState<UserSession | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [showPasswords, setShowPasswords] = useState(false);

  // Step 1: Business Profile
  const [businessName, setBusinessName] = useState('');
  const [ownerName, setOwnerName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [state, setState] = useState('');
  const [pincode, setPincode] = useState('');
  const [logoPath, setLogoPath] = useState('');
  const [logoPreview, setLogoPreview] = useState('');

  // Step 2: Billing & Non-GST Configuration
  const [currency, setCurrency] = useState('INR');
  const [financialYearStart, setFinancialYearStart] = useState(fy.startDate);
  const [financialYearEnd, setFinancialYearEnd] = useState(fy.endDate);
  const [invoicePrefix, setInvoicePrefix] = useState('CFP-');
  const [invoiceStartNumber, setInvoiceStartNumber] = useState('1');
  const [defaultPaymentMethod, setDefaultPaymentMethod] = useState<PaymentMethod>('cash');
  const [defaultInvoiceFormat, setDefaultInvoiceFormat] = useState<PaperSize>('A4');
  const [defaultInvoiceTitle, setDefaultInvoiceTitle] = useState<InvoiceTitle>('CASH BILL');
  const [taxFreeMode, setTaxFreeMode] = useState(true);
  const [backupDirectory, setBackupDirectory] = useState(defaultBackupDir);

  // Step 3: Owner Account & Recovery
  const [username, setUsername] = useState('owner');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pin, setPin] = useState('');
  const [recoveryQuestion, setRecoveryQuestion] = useState("What is your shop's founding city?");
  const [recoveryAnswer, setRecoveryAnswer] = useState('');

  const handlePickLogo = async () => {
    try {
      const picked = await api.pickImage('business-logo', registrationMode);
      if (picked) {
        setLogoPath(picked.filePath);
        setLogoPreview(picked.dataUri);
      }
    } catch (err) {
      notify('error', 'Image Error', err instanceof Error ? err.message : 'Unable to select logo.');
    }
  };

  const handlePickBackupDir = async () => {
    const dir = await api.pickDirectory(registrationMode);
    if (dir) setBackupDirectory(dir);
  };

  const handleNextStep = () => {
    setErrorMsg('');
    if (step === 1) {
      if (!businessName.trim() || !ownerName.trim()) {
        setErrorMsg('Please enter both Business Name and Owner Name.');
        return;
      }
      setStep(2);
    } else if (step === 2) {
      setStep(3);
    }
  };

  const handleComplete = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (username.trim().length < 3) {
      setErrorMsg('Username must be at least 3 characters.');
      return;
    }
    if (password.length < 6) {
      setErrorMsg('Password must be at least 6 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg('Passwords do not match.');
      return;
    }
    if (pin && !/^\d{4,6}$/.test(pin)) {
      setErrorMsg('Quick-Lock PIN must be 4 to 6 numeric digits.');
      return;
    }
    if (!recoveryAnswer.trim()) {
      setErrorMsg('Please provide a security recovery answer for offline password reset.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.completeSetup<{ session: UserSession; recoveryKey: string }>({
        registrationMode,
        businessName,
        ownerName,
        phone,
        email,
        address,
        city,
        state,
        pincode,
        logoPath,
        currency,
        financialYearStart,
        financialYearEnd,
        invoicePrefix,
        invoiceStartNumber: Math.max(1, Number(invoiceStartNumber) || 1),
        defaultPaymentMethod,
        defaultInvoiceFormat,
        defaultInvoiceTitle,
        taxFreeMode,
        username,
        password,
        pin: pin || undefined,
        recoveryQuestion,
        recoveryAnswer,
        backupDirectory: backupDirectory || defaultBackupDir,
      });
      setPendingSession(res.session);
      setRecoveryKeyModal(res.recoveryKey);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Setup failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const enterWorkspace = async () => {
    if (pendingSession) {
      setSessionDirect(pendingSession);
    }
    closeCreateAccount();
    await reloadBootstrap();
    notify('success', 'Setup Complete', 'Your offline database and owner account are ready.');
  };

  const activeLogo = logoPreview || defaultLogoDataUri;

  return (
    <main className="min-h-screen bg-[#FFFFFF] flex flex-col items-center justify-center p-6">
      <div className="w-full max-w-3xl">
        <div className="flex items-center justify-between gap-4 mb-6">
          <div className="flex items-center gap-3">
            {activeLogo && (
              <img
                src={activeLogo}
                alt="Code Fusion Projects"
                className="w-14 h-14 object-contain border border-[#E5E7EB] rounded-md p-1 bg-[#FFFFFF]"
              />
            )}
            <div>
              <h1 className="text-xl font-bold text-[#111111] m-0">
                Code Fusion Projects — {registrationMode ? 'Create Business Account' : 'First-Time Setup'}
              </h1>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {registrationMode && (
              <Button variant="secondary" size="sm" onClick={closeCreateAccount}>Cancel</Button>
            )}
            <span className="text-xs font-semibold px-2.5 py-1 border border-[#E5E7EB] rounded bg-[#F9FAFB]">
              Step {step} of 3
            </span>
          </div>
        </div>

        <nav aria-label="Setup Progress" className="mb-5">
          <ol className="list-none m-0 p-0 grid grid-cols-3 gap-2">
            {[
              { id: 1, label: '1. Business Profile' },
              { id: 2, label: '2. Billing & Defaults' },
              { id: 3, label: '3. Owner Security' },
            ].map((s) => (
              <li
                key={s.id}
                aria-current={step === s.id ? 'step' : undefined}
                className={`px-3 py-2 text-xs font-medium rounded border text-center ${
                  step === s.id
                    ? 'bg-[#111111] text-[#FFFFFF] border-[#111111]'
                    : step > s.id
                      ? 'bg-[#F3F4F6] text-[#111111] border-[#111111]'
                      : 'bg-[#FFFFFF] text-[#6B7280] border-[#E5E7EB]'
                }`}
              >
                {s.label}
              </li>
            ))}
          </ol>
        </nav>

        <Card className="p-6">
          {errorMsg && (
            <div role="alert" className="mb-4 p-3 rounded border border-[#991B1B] bg-[#FEF2F2] text-xs text-[#991B1B]">
              {errorMsg}
            </div>
          )}

          {step === 1 && (
            <div className="flex flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-4 p-3 border border-[#E5E7EB] rounded bg-[#F9FAFB]">
                <div className="flex items-center gap-3">
                  {activeLogo && (
                    <img src={activeLogo} alt="Business Logo Preview" className="w-12 h-12 object-contain bg-[#FFFFFF] border border-[#E5E7EB] rounded" />
                  )}
                  <div>
                    <div className="text-xs font-semibold text-[#111111]">Business Logo</div>
                    <div className="text-xs text-[#6B7280]">Uses Code Fusion Projects emblem by default or upload your shop logo.</div>
                  </div>
                </div>
                <Button variant="secondary" size="sm" onClick={handlePickLogo}>
                  <Upload className="w-3.5 h-3.5" aria-hidden="true" /> Change Logo
                </Button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <Field label="Business / Shop Name" htmlFor="setup-biz-name" required>
                  <input
                    id="setup-biz-name"
                    className={inputClass}
                    value={businessName}
                    onChange={(e) => setBusinessName(e.target.value)}
                    placeholder="e.g. Sharma Super Mart"
                    required
                  />
                </Field>
                <Field label="Owner Full Name" htmlFor="setup-owner-name" required>
                  <input
                    id="setup-owner-name"
                    className={inputClass}
                    value={ownerName}
                    onChange={(e) => setOwnerName(e.target.value)}
                    placeholder="e.g. Rajesh Sharma"
                    required
                  />
                </Field>
                <Field label="Phone Number" htmlFor="setup-phone">
                  <input
                    id="setup-phone"
                    type="tel"
                    autoComplete="tel"
                    className={inputClass}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+91 98765 43210"
                  />
                </Field>
                <Field label="Email Address" htmlFor="setup-email">
                  <input
                    id="setup-email"
                    type="email"
                    autoComplete="email"
                    className={inputClass}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="billing@shop.local"
                  />
                </Field>
              </div>

              <Field label="Full Street Address" htmlFor="setup-address">
                <textarea
                  id="setup-address"
                  rows={2}
                  autoComplete="street-address"
                  className={inputClass}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Shop No., Street, Market Area"
                />
              </Field>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <Field label="City" htmlFor="setup-city">
                  <input id="setup-city" className={inputClass} value={city} onChange={(e) => setCity(e.target.value)} />
                </Field>
                <Field label="State" htmlFor="setup-state">
                  <input id="setup-state" className={inputClass} value={state} onChange={(e) => setState(e.target.value)} />
                </Field>
                <Field label="Pincode" htmlFor="setup-pincode">
                  <input
                    id="setup-pincode"
                    inputMode="numeric"
                    className={inputClass}
                    value={pincode}
                    onChange={(e) => setPincode(e.target.value)}
                  />
                </Field>
              </div>

              <div className="flex justify-end pt-2">
                <Button onClick={handleNextStep}>Continue to Billing Defaults</Button>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="flex flex-col gap-4">
              <div className="p-3 border border-[#111111] rounded bg-[#F9FAFB] text-xs text-[#111111]">
                <strong>Non-GST / Cash Billing Default:</strong> Ordinary cash bills omit GSTIN, CGST, SGST, IGST, and GST return columns. This software assists daily billing and stock tracking and is not a substitute for professional legal or tax compliance advice.
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <Field label="Currency" htmlFor="setup-currency">
                  <select id="setup-currency" className={inputClass} value={currency} onChange={(e) => setCurrency(e.target.value)}>
                    <option value="INR">INR (₹)</option>
                    <option value="USD">USD ($)</option>
                    <option value="EUR">EUR (€)</option>
                    <option value="GBP">GBP (£)</option>
                  </select>
                </Field>
                <Field label="Financial Year Start" htmlFor="setup-fy-start">
                  <input id="setup-fy-start" type="date" className={inputClass} value={financialYearStart} onChange={(e) => setFinancialYearStart(e.target.value)} />
                </Field>
                <Field label="Financial Year End" htmlFor="setup-fy-end">
                  <input id="setup-fy-end" type="date" className={inputClass} value={financialYearEnd} onChange={(e) => setFinancialYearEnd(e.target.value)} />
                </Field>
                <Field label="Invoice Prefix" htmlFor="setup-prefix">
                  <input id="setup-prefix" className={inputClass} value={invoicePrefix} onChange={(e) => setInvoicePrefix(e.target.value)} />
                </Field>
                <Field label="Starting Invoice Number" htmlFor="setup-start-num">
                  <input id="setup-start-num" inputMode="numeric" className={inputClass} value={invoiceStartNumber} onChange={(e) => setInvoiceStartNumber(e.target.value)} />
                </Field>
                <Field label="Default Payment Method" htmlFor="setup-pay-method">
                  <select
                    id="setup-pay-method"
                    className={inputClass}
                    value={defaultPaymentMethod}
                    onChange={(e) => setDefaultPaymentMethod(e.target.value as PaymentMethod)}
                  >
                    <option value="cash">Cash</option>
                    <option value="upi">UPI</option>
                    <option value="card">Card</option>
                    <option value="bank_transfer">Bank Transfer</option>
                    <option value="credit">Credit Sale</option>
                  </select>
                </Field>
                <Field label="Default Invoice Paper Size" htmlFor="setup-paper">
                  <select
                    id="setup-paper"
                    className={inputClass}
                    value={defaultInvoiceFormat}
                    onChange={(e) => setDefaultInvoiceFormat(e.target.value as PaperSize)}
                  >
                    <option value="A4">A4 Standard Sheet</option>
                    <option value="80mm">80mm Thermal Receipt</option>
                    <option value="58mm">58mm Thermal Receipt</option>
                    <option value="A5">A5 Half Sheet</option>
                  </select>
                </Field>
                <Field label="Default Invoice Title" htmlFor="setup-title">
                  <select
                    id="setup-title"
                    className={inputClass}
                    value={defaultInvoiceTitle}
                    onChange={(e) => setDefaultInvoiceTitle(e.target.value as InvoiceTitle)}
                  >
                    <option value="CASH BILL">CASH BILL</option>
                    <option value="RETAIL INVOICE">RETAIL INVOICE</option>
                    <option value="SALES INVOICE">SALES INVOICE</option>
                    <option value="ESTIMATE">ESTIMATE</option>
                  </select>
                </Field>
              </div>

              <div className="flex items-center gap-2 pt-1">
                <input
                  id="setup-taxfree"
                  type="checkbox"
                  checked={taxFreeMode}
                  onChange={(e) => setTaxFreeMode(e.target.checked)}
                  className="w-4 h-4 accent-[#111111]"
                />
                <label htmlFor="setup-taxfree" className="text-xs font-medium text-[#111111]">
                  Enable Non-GST Tax-Free Cash Billing Mode (Recommended default)
                </label>
              </div>

              <Field label="Local Backup Directory" htmlFor="setup-backup-dir" hint="Automatic startup and daily verified SQLite backups are stored here.">
                <div className="flex gap-2">
                  <input id="setup-backup-dir" className={inputClass} value={backupDirectory} onChange={(e) => setBackupDirectory(e.target.value)} />
                  <Button variant="secondary" onClick={handlePickBackupDir}>
                    <FolderOpen className="w-4 h-4" aria-hidden="true" /> Browse
                  </Button>
                </div>
              </Field>

              <div className="flex justify-between pt-2">
                <Button variant="secondary" onClick={() => setStep(1)}>Back</Button>
                <Button onClick={handleNextStep}>Continue to Owner Account</Button>
              </div>
            </div>
          )}

          {step === 3 && (
            <form onSubmit={handleComplete} className="flex flex-col gap-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <Field label="Owner Username" htmlFor="setup-username" required hint="Minimum 3 characters, used for local sign-in.">
                  <input
                    id="setup-username"
                    className={inputClass}
                    autoComplete="username"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    required
                  />
                </Field>
                <Field label="Quick-Lock PIN (4-6 digits)" htmlFor="setup-pin" hint="Optional fast unlock PIN for counter security.">
                  <input
                    id="setup-pin"
                    type="password"
                    inputMode="numeric"
                    maxLength={6}
                    className={inputClass}
                    value={pin}
                    onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
                    placeholder="e.g. 1234"
                  />
                </Field>
                <Field label="Password" htmlFor="setup-password" required hint="At least 6 characters (hashed locally with scrypt).">
                  <input
                    id="setup-password"
                    type={showPasswords ? 'text' : 'password'}
                    autoComplete="new-password"
                    className={inputClass}
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      setErrorMsg('');
                    }}
                    required
                  />
                </Field>
                <Field label="Confirm Password" htmlFor="setup-confirm-pwd" required>
                  <input
                    id="setup-confirm-pwd"
                    type={showPasswords ? 'text' : 'password'}
                    autoComplete="new-password"
                    className={inputClass}
                    value={confirmPassword}
                    onChange={(e) => {
                      setConfirmPassword(e.target.value);
                      setErrorMsg('');
                    }}
                    required
                  />
                  {confirmPassword && password !== confirmPassword && (
                    <span className="text-xs text-[#991B1B]" role="status">
                      Passwords must match exactly, including capitalization and spaces.
                    </span>
                  )}
                </Field>
              </div>
              <label className="flex items-center gap-2 text-xs text-[#6B7280] cursor-pointer">
                <input
                  type="checkbox"
                  checked={showPasswords}
                  onChange={(e) => setShowPasswords(e.target.checked)}
                  className="w-4 h-4 accent-[#111111]"
                />
                Show passwords
              </label>

              <fieldset className="border border-[#E5E7EB] rounded-md p-4 flex flex-col gap-3">
                <legend className="text-xs font-semibold px-1 text-[#111111]">Offline Password Recovery Setup</legend>
                <Field label="Security Question" htmlFor="setup-rec-q" required>
                  <input
                    id="setup-rec-q"
                    className={inputClass}
                    value={recoveryQuestion}
                    onChange={(e) => setRecoveryQuestion(e.target.value)}
                    required
                  />
                </Field>
                <Field label="Recovery Answer" htmlFor="setup-rec-a" required hint="Stored securely hashed; used if you forget your password offline.">
                  <input
                    id="setup-rec-a"
                    className={inputClass}
                    value={recoveryAnswer}
                    onChange={(e) => setRecoveryAnswer(e.target.value)}
                    required
                  />
                </Field>
              </fieldset>

              <div className="flex justify-between pt-2">
                <Button variant="secondary" onClick={() => setStep(2)}>Back</Button>
                <Button type="submit" disabled={submitting}>
                  <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                  {submitting ? 'Creating Database...' : 'Complete Setup & Launch'}
                </Button>
              </div>
            </form>
          )}
        </Card>
      </div>

      {recoveryKeyModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center p-4 z-50">
          <Card className="max-w-md w-full p-6 flex flex-col gap-4">
            <div className="flex items-center gap-2 text-[#111111]">
              <CheckCircle2 className="w-5 h-5" aria-hidden="true" />
              <h2 className="text-base font-bold m-0">Save Your Offline Recovery Key</h2>
            </div>
            <p className="text-xs text-[#6B7280] m-0">
              Write down or store this recovery key safely outside your computer. Because this application is 100% offline, this key and your security answer are the only ways to recover owner access if your password is forgotten.
            </p>
            <div className="p-3 bg-[#F9FAFB] border border-[#111111] rounded text-center font-mono text-base font-bold tracking-wider select-all">
              {recoveryKeyModal}
            </div>
            <Button onClick={enterWorkspace} className="w-full">
              I Have Saved My Recovery Key — Open Dashboard
            </Button>
          </Card>
        </div>
      )}
    </main>
  );
}
