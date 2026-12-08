import React, { useEffect, useState } from 'react';
import { Building2, Plus, Save, Upload } from 'lucide-react';
import { api } from '../../services/api';
import { useApp } from '../../stores/AppContext';
import { Button, Card, Field, ModalDialog, PageHeader, inputClass } from '../../components/UiPrimitives';
import type { BusinessProfile, InvoiceTitle, PaperSize, PaymentMethod } from '@shared/types';

export function BusinessSettingsModule() {
  const { activeBusiness, appVersion, customLogoDataUri, defaultLogoDataUri, reloadBootstrap, notify } = useApp();
  const [form, setForm] = useState<BusinessProfile | null>(activeBusiness);
  const [logoPreview, setLogoPreview] = useState(customLogoDataUri || defaultLogoDataUri);
  const [saving, setSaving] = useState(false);

  const [newBizOpen, setNewBizOpen] = useState(false);
  const [newBizName, setNewBizName] = useState('');
  const [newBizOwner, setNewBizOwner] = useState('');
  const [newBizPrefix, setNewBizPrefix] = useState('BIZ2-');

  const [newBranchOpen, setNewBranchOpen] = useState(false);
  const [branchName, setBranchName] = useState('');
  const [branchCode, setBranchCode] = useState('');

  useEffect(() => {
    setForm(activeBusiness);
    setLogoPreview(customLogoDataUri || defaultLogoDataUri);
  }, [activeBusiness, customLogoDataUri, defaultLogoDataUri]);

  if (!form) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.updateBusinessSettings(form);
      await reloadBootstrap();
      notify('success', 'Settings Saved', 'Business profile and operational rules updated.');
    } catch (err) {
      notify('error', 'Save Failed', err instanceof Error ? err.message : 'Unable to save settings.');
    } finally {
      setSaving(false);
    }
  };

  const handlePickBankQr = async () => {
    try {
      const selected = await api.pickImage('bank-upi-qr');
      if (!selected) return;
      const header = selected.dataUri.match(/^data:image\/(?:png|jpe?g|webp);base64,/i)?.[0];
      if (!header) {
        notify('error', 'QR Image Error', 'Choose a PNG, JPG, or WebP QR code image.');
        return;
      }
      const base64 = selected.dataUri.slice(header.length);
      const padding = base64.endsWith('==') ? 2 : base64.endsWith('=') ? 1 : 0;
      const sizeBytes = Math.floor((base64.length * 3) / 4) - padding;
      if (sizeBytes > 1024 * 1024) {
        notify('error', 'QR Image Too Large', 'Choose a QR image smaller than 1 MB so invoices stay compact.');
        return;
      }
      setForm({ ...form, bankQrCodeDataUri: selected.dataUri });
    } catch (err) {
      notify('error', 'QR Image Error', err instanceof Error ? err.message : 'Unable to select the UPI QR code.');
    }
  };

  const handlePickLogo = async () => {
    try {
      const selected = await api.pickImage('business-logo');
      if (!selected) return;
      setForm((current) => (current ? { ...current, logoPath: selected.filePath } : current));
      setLogoPreview(selected.dataUri);
    } catch (err) {
      notify('error', 'Logo Image Error', err instanceof Error ? err.message : 'Unable to select the business logo.');
    }
  };

  const handleUseDefaultLogo = () => {
    setForm((current) => (current ? { ...current, logoPath: '' } : current));
    setLogoPreview(defaultLogoDataUri);
  };

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Business & Application Settings"
        subtitle={`OnClick v${appVersion} • Multi-business & branch isolated architecture`}
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => setNewBranchOpen(true)}>
              <Plus className="w-3.5 h-3.5" aria-hidden="true" /> Add Branch
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setNewBizOpen(true)}>
              <Building2 className="w-3.5 h-3.5" aria-hidden="true" /> New Business Profile
            </Button>
          </>
        }
      />

      <form onSubmit={handleSave} className="flex flex-col gap-4">
        <Card className="p-5 flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-4 pb-3 border-b border-[#E5E7EB]">
            <div className="flex items-center gap-3">
              <img
                src={logoPreview || defaultLogoDataUri}
                alt={form.name}
                className="w-16 h-16 object-contain border border-[#E5E7EB] rounded p-1"
              />
              <div>
                <div className="text-sm font-semibold">Business Logo</div>
                <div className="text-xs text-[#6B7280]">Displayed on invoices, reports, login screen, and sidebar.</div>
              </div>
            </div>
            <div className="flex gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={handlePickLogo}
              >
                <Upload className="w-3.5 h-3.5" aria-hidden="true" /> Upload Logo
              </Button>
              {form.logoPath && (
                <Button type="button" variant="ghost" size="sm" onClick={handleUseDefaultLogo}>
                  Use Default Code Fusion Logo
                </Button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <Field label="Business Name" htmlFor="bs-name" required>
              <input id="bs-name" className={inputClass} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
            </Field>
            <Field label="Owner Name" htmlFor="bs-owner">
              <input id="bs-owner" className={inputClass} value={form.ownerName} onChange={(e) => setForm({ ...form, ownerName: e.target.value })} />
            </Field>
            <Field label="Phone" htmlFor="bs-phone">
              <input id="bs-phone" className={inputClass} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </Field>
            <Field label="Email" htmlFor="bs-email">
              <input id="bs-email" type="email" className={inputClass} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </Field>
            <Field label="Alternate Phone" htmlFor="bs-alt-phone">
              <input id="bs-alt-phone" className={inputClass} value={form.alternatePhone} onChange={(e) => setForm({ ...form, alternatePhone: e.target.value })} />
            </Field>
            <Field label="Website" htmlFor="bs-website">
              <input id="bs-website" type="url" className={inputClass} value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} />
            </Field>
            <Field label="City" htmlFor="bs-city">
              <input id="bs-city" className={inputClass} value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
            </Field>
            <Field label="State" htmlFor="bs-state">
              <input id="bs-state" className={inputClass} value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })} />
            </Field>
            <Field label="Pincode" htmlFor="bs-pin">
              <input id="bs-pin" className={inputClass} value={form.pincode} onChange={(e) => setForm({ ...form, pincode: e.target.value })} />
            </Field>
            <Field label="Country" htmlFor="bs-country">
              <input id="bs-country" className={inputClass} value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })} />
            </Field>
            <Field label="Full Address" htmlFor="bs-addr" className="md:col-span-2">
              <input id="bs-addr" className={inputClass} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
            </Field>
          </div>
        </Card>

        <Card className="p-5 flex flex-col gap-4">
          <div>
            <h2 className="text-sm font-semibold m-0">Tax Registration &amp; Payment Details</h2>
            <p className="text-xs text-[#6B7280] mt-1">GST is optional and remains disabled until you enable it and provide a valid GSTIN.</p>
          </div>
          <label className="flex items-center gap-2 text-sm font-medium cursor-pointer">
            <input
              type="checkbox"
              checked={form.gstEnabled}
              onChange={(e) => setForm({ ...form, gstEnabled: e.target.checked, taxFreeMode: !e.target.checked })}
              className="accent-[#111111]"
            />
            Enable GST tax invoices
          </label>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <Field label="GSTIN" htmlFor="bs-gstin" required={form.gstEnabled}>
              <input id="bs-gstin" className={inputClass} value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })} maxLength={15} required={form.gstEnabled} />
            </Field>
            <Field label="PAN (Optional)" htmlFor="bs-pan">
              <input id="bs-pan" className={inputClass} value={form.pan} onChange={(e) => setForm({ ...form, pan: e.target.value.toUpperCase() })} maxLength={10} />
            </Field>
            <Field label="Product Prices" htmlFor="bs-gst-price-mode">
              <select id="bs-gst-price-mode" className={inputClass} value={form.gstPriceMode} onChange={(e) => setForm({ ...form, gstPriceMode: e.target.value as BusinessProfile['gstPriceMode'] })}>
                <option value="exclusive">GST added to selling price</option>
                <option value="inclusive">GST included in selling price</option>
              </select>
            </Field>
            <Field label="Registration Details (Optional)" htmlFor="bs-registration" className="md:col-span-3">
              <input id="bs-registration" className={inputClass} value={form.registrationDetails} onChange={(e) => setForm({ ...form, registrationDetails: e.target.value })} />
            </Field>
            <div className="md:col-span-3 border-t border-[#E5E7EB] pt-3">
              <h3 className="m-0 text-xs font-semibold uppercase tracking-wide text-[#111111]">Bank Transfer</h3>
              <p className="mb-0 mt-1 text-xs text-[#6B7280]">These details appear on invoices when Show Bank Details is enabled in the selected invoice template.</p>
            </div>
            <Field label="Account Holder" htmlFor="bs-bank-account-name">
              <input id="bs-bank-account-name" className={inputClass} value={form.bankAccountName} onChange={(e) => setForm({ ...form, bankAccountName: e.target.value })} />
            </Field>
            <Field label="Bank Name" htmlFor="bs-bank-name">
              <input id="bs-bank-name" className={inputClass} value={form.bankName} onChange={(e) => setForm({ ...form, bankName: e.target.value })} />
            </Field>
            <Field label="Account Number" htmlFor="bs-bank-account-number">
              <input id="bs-bank-account-number" className={inputClass} value={form.bankAccountNumber} onChange={(e) => setForm({ ...form, bankAccountNumber: e.target.value })} />
            </Field>
            <Field label="IFSC Code" htmlFor="bs-bank-ifsc">
              <input id="bs-bank-ifsc" className={inputClass} value={form.bankIfscCode} onChange={(e) => setForm({ ...form, bankIfscCode: e.target.value.toUpperCase() })} maxLength={11} />
            </Field>
            <Field label="Branch" htmlFor="bs-bank-branch">
              <input id="bs-bank-branch" className={inputClass} value={form.bankBranch} onChange={(e) => setForm({ ...form, bankBranch: e.target.value })} />
            </Field>
            <Field label="Account Type" htmlFor="bs-bank-account-type">
              <input id="bs-bank-account-type" className={inputClass} value={form.bankAccountType} onChange={(e) => setForm({ ...form, bankAccountType: e.target.value })} placeholder="Current Account" />
            </Field>
            <div className="md:col-span-3 border-t border-[#E5E7EB] pt-3">
              <h3 className="m-0 text-xs font-semibold uppercase tracking-wide text-[#111111]">UPI Payment</h3>
            </div>
            <Field label="UPI ID" htmlFor="bs-bank-upi">
              <input id="bs-bank-upi" className={inputClass} value={form.bankUpiId} onChange={(e) => setForm({ ...form, bankUpiId: e.target.value })} placeholder="name@bank" />
            </Field>
            <div className="md:col-span-2 flex flex-wrap items-center gap-3">
              {form.bankQrCodeDataUri && (
                <img
                  src={form.bankQrCodeDataUri}
                  alt="UPI QR code preview"
                  className="h-20 w-20 rounded border border-[#E5E7EB] bg-white object-contain p-1"
                />
              )}
              <div className="flex flex-wrap items-center gap-2">
                <Button type="button" variant="secondary" size="sm" onClick={handlePickBankQr}>
                  <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                  {form.bankQrCodeDataUri ? 'Change QR Code' : 'Upload QR Code'}
                </Button>
                {form.bankQrCodeDataUri && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setForm({ ...form, bankQrCodeDataUri: '' })}
                  >
                    Remove QR Code
                  </Button>
                )}
                <span className="text-xs text-[#6B7280]">PNG, JPG, or WebP · max 1 MB</span>
              </div>
            </div>
          </div>
        </Card>

        <Card className="p-5 flex flex-col gap-4">
          <h2 className="text-sm font-semibold m-0">Billing, Inventory &amp; Security Configuration</h2>
          <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
            <Field label="Currency" htmlFor="bs-cur">
              <select id="bs-cur" className={inputClass} value={form.currency} onChange={(e) => setForm({ ...form, currency: e.target.value })}>
                <option value="INR">INR (₹)</option>
                <option value="USD">USD ($)</option>
                <option value="EUR">EUR (€)</option>
                <option value="GBP">GBP (£)</option>
              </select>
            </Field>
            <Field label="Invoice Prefix" htmlFor="bs-pref">
              <input id="bs-pref" className={inputClass} value={form.invoicePrefix} onChange={(e) => setForm({ ...form, invoicePrefix: e.target.value })} />
            </Field>
            <Field label="Next Invoice Floor" htmlFor="bs-start">
              <input id="bs-start" type="number" min={1} className={inputClass} value={form.invoiceStartNumber} onChange={(e) => setForm({ ...form, invoiceStartNumber: Number(e.target.value) || 1 })} />
            </Field>
            <Field label="Default Payment Method" htmlFor="bs-pm">
              <select id="bs-pm" className={inputClass} value={form.defaultPaymentMethod} onChange={(e) => setForm({ ...form, defaultPaymentMethod: e.target.value as PaymentMethod })}>
                <option value="cash">Cash</option>
                <option value="upi">UPI</option>
                <option value="card">Card</option>
                <option value="bank_transfer">Bank Transfer</option>
                <option value="credit">Credit</option>
              </select>
            </Field>
            <Field label="Default Paper Format" htmlFor="bs-fmt">
              <select id="bs-fmt" className={inputClass} value={form.defaultInvoiceFormat} onChange={(e) => setForm({ ...form, defaultInvoiceFormat: e.target.value as PaperSize })}>
                <option value="58mm">58mm Thermal</option>
                <option value="80mm">80mm Thermal</option>
                <option value="A4">A4</option>
                <option value="A5">A5</option>
              </select>
            </Field>
            <Field label="Default Invoice Title" htmlFor="bs-it">
              <select id="bs-it" className={inputClass} value={form.defaultInvoiceTitle} onChange={(e) => setForm({ ...form, defaultInvoiceTitle: e.target.value as InvoiceTitle })}>
                <option value="CASH BILL">CASH BILL</option>
                <option value="RETAIL INVOICE">RETAIL INVOICE</option>
                <option value="SALES INVOICE">SALES INVOICE</option>
                <option value="TAX INVOICE">TAX INVOICE</option>
                <option value="PROFORMA INVOICE">PROFORMA INVOICE</option>
                <option value="ESTIMATE">ESTIMATE</option>
              </select>
            </Field>
            <Field label="Time Format" htmlFor="bs-tf">
              <select id="bs-tf" className={inputClass} value={form.timeFormat} onChange={(e) => setForm({ ...form, timeFormat: e.target.value as '12h' | '24h' })}>
                <option value="12h">12-Hour (IST)</option>
                <option value="24h">24-Hour (IST)</option>
              </select>
            </Field>
            <Field label="Auto-Lock Inactivity (mins, 0=off)" htmlFor="bs-al">
              <input id="bs-al" type="number" min={0} max={240} className={inputClass} value={form.autoLockMinutes} onChange={(e) => setForm({ ...form, autoLockMinutes: Number(e.target.value) || 0 })} />
            </Field>
            <Field label="Financial Year Start" htmlFor="bs-fys">
              <input id="bs-fys" type="date" className={inputClass} value={form.financialYearStart} onChange={(e) => setForm({ ...form, financialYearStart: e.target.value })} />
            </Field>
            <Field label="Financial Year End" htmlFor="bs-fye">
              <input id="bs-fye" type="date" className={inputClass} value={form.financialYearEnd} onChange={(e) => setForm({ ...form, financialYearEnd: e.target.value })} />
            </Field>
            <Field label="Backup Schedule" htmlFor="bs-bsch">
              <select id="bs-bsch" className={inputClass} value={form.backupSchedule} onChange={(e) => setForm({ ...form, backupSchedule: e.target.value as BusinessProfile['backupSchedule'] })}>
                <option value="daily">Startup + Daily Automatic</option>
                <option value="weekly">Startup + Weekly Automatic</option>
                <option value="monthly">Startup + Monthly Automatic</option>
                <option value="startup_only">Startup Only</option>
                <option value="manual">Manual Only</option>
              </select>
            </Field>
            <Field label="Backup Retention (Days)" htmlFor="bs-bret">
              <input id="bs-bret" type="number" min={1} max={365} className={inputClass} value={form.backupRetentionDays} onChange={(e) => setForm({ ...form, backupRetentionDays: Number(e.target.value) || 30 })} />
            </Field>
          </div>

          <div className="flex flex-col gap-2 text-xs pt-1">
            <label className="flex items-center gap-2 cursor-pointer">
              <input type="checkbox" checked={form.autoRoundOff} onChange={(e) => setForm({ ...form, autoRoundOff: e.target.checked })} className="accent-[#111111]" />
              Auto Round-Off Invoice Grand Totals to Nearest Rupee
            </label>
            <div className="text-xs text-[#6B7280]">GST mode is configured above. Tax liability and invoice compliance should be verified with your tax professional.</div>
            <label className="flex items-center gap-2 cursor-pointer text-[#991B1B] font-medium">
              <input type="checkbox" checked={form.allowNegativeStock} onChange={(e) => setForm({ ...form, allowNegativeStock: e.target.checked })} className="accent-[#111111]" />
              Allow Negative Stock Override (Logs an explicit warning &amp; audit event whenever stock drops below zero)
            </label>
          </div>

          <div className="flex justify-end pt-2">
            <Button type="submit" disabled={saving}>
              <Save className="w-4 h-4" aria-hidden="true" /> {saving ? 'Saving...' : 'Save Settings'}
            </Button>
          </div>
        </Card>
      </form>

      <ModalDialog open={newBizOpen} onClose={() => setNewBizOpen(false)} title="Create New Business Profile" size="sm">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await api.createBusiness({ name: newBizName, ownerName: newBizOwner, invoicePrefix: newBizPrefix });
              setNewBizOpen(false);
              setNewBizName('');
              await reloadBootstrap();
              notify('success', 'Business Created', 'You can switch between businesses in the top bar.');
            } catch (err) {
              notify('error', 'Failed', err instanceof Error ? err.message : 'Error creating business.');
            }
          }}
          className="flex flex-col gap-3"
        >
          <Field label="Business Name" htmlFor="nb-name" required>
            <input id="nb-name" className={inputClass} value={newBizName} onChange={(e) => setNewBizName(e.target.value)} required />
          </Field>
          <Field label="Owner Name" htmlFor="nb-owner" required>
            <input id="nb-owner" className={inputClass} value={newBizOwner} onChange={(e) => setNewBizOwner(e.target.value)} required />
          </Field>
          <Field label="Invoice Prefix" htmlFor="nb-pref" required>
            <input id="nb-pref" className={inputClass} value={newBizPrefix} onChange={(e) => setNewBizPrefix(e.target.value)} required />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setNewBizOpen(false)}>Cancel</Button>
            <Button type="submit">Create Business</Button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog open={newBranchOpen} onClose={() => setNewBranchOpen(false)} title="Create Store / Branch" size="sm">
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await api.createBranch({ name: branchName, code: branchCode });
              setNewBranchOpen(false);
              setBranchName('');
              setBranchCode('');
              await reloadBootstrap();
              notify('success', 'Branch Added', 'Branch ready in top navigation switcher.');
            } catch (err) {
              notify('error', 'Failed', err instanceof Error ? err.message : 'Error creating branch.');
            }
          }}
          className="flex flex-col gap-3"
        >
          <Field label="Branch Name" htmlFor="br-name" required>
            <input id="br-name" className={inputClass} value={branchName} onChange={(e) => setBranchName(e.target.value)} required />
          </Field>
          <Field label="Branch Code" htmlFor="br-code" required>
            <input id="br-code" className={inputClass} value={branchCode} onChange={(e) => setBranchCode(e.target.value)} placeholder="e.g. BR2" required />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setNewBranchOpen(false)}>Cancel</Button>
            <Button type="submit">Create Branch</Button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
