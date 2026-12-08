import React, { useCallback, useEffect, useState } from 'react';
import { Download, Plus, Printer, Save } from 'lucide-react';
import { api } from '../../services/api';
import { useApp } from '../../stores/AppContext';
import { buildSaleInvoiceHtml, type PrintableSaleData } from '../../utils/printTemplates';
import { Button, Card, Field, PageHeader, inputClass } from '../../components/UiPrimitives';
import type { DocumentTemplateConfig, DocumentTemplateRecord, PaperSize } from '@shared/types';

export function PrinterInvoiceSettingsModule() {
  const { activeBusiness, customLogoDataUri, defaultLogoDataUri, refreshTick, reloadBootstrap, notify } = useApp();
  const [templates, setTemplates] = useState<DocumentTemplateRecord[]>([]);
  const [previewSale, setPreviewSale] = useState<PrintableSaleData | null>(null);
  const [printers, setPrinters] = useState<Array<{ name: string; displayName: string; isDefault: boolean }>>([]);
  const [selectedPrinter, setSelectedPrinter] = useState('');
  const [selectedId, setSelectedId] = useState<number>(0);

  const [name, setName] = useState('');
  const [docType, setDocType] = useState<DocumentTemplateRecord['docType']>('cash_bill');
  const [paperSize, setPaperSize] = useState<PaperSize>('A4');
  const [customWidthMm, setCustomWidthMm] = useState('80');
  const [customHeightMm, setCustomHeightMm] = useState('297');
  const [isDefault, setIsDefault] = useState(true);
  const [cfg, setCfg] = useState<DocumentTemplateConfig | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const [tpls, prn, sales] = await Promise.all([
        api.listTemplates<DocumentTemplateRecord[]>(),
        api.listPrinters<Array<{ name: string; displayName: string; isDefault: boolean }>>(),
        api.listSales<{ items: Array<{ id: number }> }>({ status: 'completed', limit: 1 }),
      ]);
      setTemplates(tpls);
      setPrinters(prn);
      setPreviewSale(sales.items[0] ? await api.getSale<PrintableSaleData>(sales.items[0].id) : null);
      const defPrn = prn.find((p) => p.isDefault) ?? prn[0];
      if (defPrn && !selectedPrinter) setSelectedPrinter(defPrn.name);

      if (tpls.length > 0 && selectedId === 0) {
        const first = tpls.find((t) => t.isDefault) ?? tpls[0];
        selectTemplate(first);
      }
    } catch (err) {
      notify('error', 'Load Error', err instanceof Error ? err.message : 'Unable to load printer settings.');
    }
  }, [notify, selectedId, selectedPrinter]);

  useEffect(() => {
    loadAll();
  }, [loadAll, refreshTick]);

  const selectTemplate = (t: DocumentTemplateRecord) => {
    setSelectedId(t.id);
    setName(t.name);
    setDocType(t.docType);
    setPaperSize(t.paperSize);
    setCustomWidthMm(String(t.customWidthMm));
    setCustomHeightMm(String(t.customHeightMm));
    setIsDefault(t.isDefault);
    setCfg({ ...t.config });
  };

  const handleNewTemplate = () => {
    setSelectedId(0);
    setName('Custom Invoice Format');
    setPaperSize('A4');
    setIsDefault(false);
    if (templates[0]) setCfg({ ...templates[0].config });
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cfg) return;
    try {
      const saved = await api.saveTemplate<DocumentTemplateRecord>({
        id: selectedId || undefined,
        name,
        docType,
        paperSize,
        customWidthMm: Number(customWidthMm) || 80,
        customHeightMm: Number(customHeightMm) || 297,
        config: cfg,
        isDefault,
      });
      await reloadBootstrap();
      await loadAll();
      selectTemplate(saved);
      notify('success', 'Template Saved', `${saved.name} saved.`);
    } catch (err) {
      notify('error', 'Save Failed', err instanceof Error ? err.message : 'Unable to save template.');
    }
  };

  const previewHtml =
    activeBusiness && cfg && previewSale
      ? buildSaleInvoiceHtml({
          sale: previewSale,
          business: activeBusiness,
          logoDataUri: customLogoDataUri || defaultLogoDataUri,
          useTemplateConfigForPreview: true,
          template: {
            id: selectedId,
            businessId: activeBusiness.id,
            name,
            docType,
            paperSize,
            customWidthMm: Number(customWidthMm) || 80,
            customHeightMm: Number(customHeightMm) || 297,
            config: cfg,
            isDefault,
          },
        })
      : '';

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title="Printer & Invoice Format Settings"
        subtitle="Configure GST-aware layouts, paper size, and orientation. The default cash-bill layout is used for all printable documents."
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={handleNewTemplate}>
              <Plus className="w-3.5 h-3.5" aria-hidden="true" /> New Template
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={async () => {
                const res = await api.exportPdf(previewHtml, {
                  suggestedFilename: `${previewSale?.invoice_number || 'invoice-preview'}-${paperSize}.pdf`,
                  paperSize,
                  customWidthMm: Number(customWidthMm),
                  customHeightMm: Number(customHeightMm),
                  orientation: cfg?.orientation ?? 'portrait',
                });
                if (res.filePath) notify('success', 'PDF Saved', res.filePath);
              }}
              disabled={!previewHtml}
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" /> Save PDF Preview
            </Button>
            <Button
              size="sm"
              disabled={!previewHtml}
              onClick={async () => {
                try {
                  await api.printDocument(previewHtml, {
                    printerName: selectedPrinter || undefined,
                    paperSize,
                    customWidthMm: Number(customWidthMm),
                    customHeightMm: Number(customHeightMm),
                    orientation: cfg?.orientation ?? 'portrait',
                  });
                } catch (err) {
                  notify('error', 'Test Print Failed', err instanceof Error ? err.message : 'Printer error.');
                }
              }}
            >
              <Printer className="w-3.5 h-3.5" aria-hidden="true" /> Test Print
            </Button>
          </>
        }
      />

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        <Card className="xl:col-span-6 p-4 flex flex-col gap-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <Field label="Select Saved Template" htmlFor="pt-select">
              <select
                id="pt-select"
                className={inputClass}
                value={selectedId}
                onChange={(e) => {
                  const t = templates.find((x) => x.id === Number(e.target.value));
                  if (t) selectTemplate(t);
                }}
              >
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.paperSize} • {t.docType}){t.isDefault ? ' ★' : ''}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="OS Printer Selection" htmlFor="pt-printer">
              <select id="pt-printer" className={inputClass} value={selectedPrinter} onChange={(e) => setSelectedPrinter(e.target.value)}>
                <option value="">System Print Dialog / Default</option>
                {printers.map((p) => (
                  <option key={p.name} value={p.name}>
                    {p.displayName} {p.isDefault ? '(Default)' : ''}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          {cfg && (
            <form onSubmit={handleSave} className="flex flex-col gap-3">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <Field label="Template Name" htmlFor="pt-name" required>
                  <input id="pt-name" className={inputClass} value={name} onChange={(e) => setName(e.target.value)} required />
                </Field>
                <Field label="Document Type" htmlFor="pt-doc">
                  <select id="pt-doc" className={inputClass} value={docType} onChange={(e) => setDocType(e.target.value as any)}>
                    <option value="cash_bill">Cash Bill / Retail Invoice</option>
                    <option value="purchase">Purchase Voucher</option>
                    <option value="credit_note">Credit Note</option>
                    <option value="debit_note">Debit Note</option>
                    <option value="quotation">Quotation</option>
                  </select>
                </Field>
                <Field label="Paper Size" htmlFor="pt-paper">
                  <select id="pt-paper" className={inputClass} value={paperSize} onChange={(e) => setPaperSize(e.target.value as PaperSize)}>
                    <option value="58mm">58mm Thermal</option>
                    <option value="80mm">80mm Thermal</option>
                    <option value="A4">A4 Standard</option>
                    <option value="A5">A5 Half-Page</option>
                    <option value="custom">Custom Dimensions</option>
                  </select>
                </Field>
              </div>

              {paperSize === 'custom' && (
                <div className="grid grid-cols-2 gap-3">
                  <Field label="Custom Width (mm)" htmlFor="pt-cw">
                    <input id="pt-cw" type="number" className={inputClass} value={customWidthMm} onChange={(e) => setCustomWidthMm(e.target.value)} />
                  </Field>
                  <Field label="Custom Height (mm)" htmlFor="pt-ch">
                    <input id="pt-ch" type="number" className={inputClass} value={customHeightMm} onChange={(e) => setCustomHeightMm(e.target.value)} />
                  </Field>
                </div>
              )}

              <div className="grid grid-cols-2 md:grid-cols-3 gap-2 text-xs pt-1">
                {(
                  [
                    ['showLogo', 'Show Business Logo'],
                    ['showBusinessName', 'Show Business Name'],
                    ['showBusinessAddress', 'Show Address'],
                    ['showPhone', 'Show Phone / Email'],
                    ['showInvoiceTitle', 'Show Invoice Title'],
                    ['showInvoiceNumber', 'Show Bill Number'],
                    ['showCustomerDetails', 'Show Customer Details'],
                    ['showBusinessTaxId', 'Show Seller GSTIN / PAN'],
                    ['showCustomerTaxId', 'Show Customer GSTIN / PAN'],
                    ['showWebsite', 'Show Website'],
                    ['showHsnColumn', 'Show HSN / SAC'],
                    ['showTaxColumns', 'Show GST Columns'],
                    ['showTaxSummary', 'Show Tax Summary'],
                    ['showPaymentDetails', 'Show Payment Details'],
                    ['showBankDetails', 'Show Bank / UPI Payment Details'],
                    ['showAmountInWords', 'Show Amount in Words'],
                    ['showSkuColumn', 'Show SKU Column'],
                    ['showUnitColumn', 'Show Unit Column'],
                    ['showDiscountColumn', 'Show Discount Column'],
                    ['showSignatureArea', 'Show Signature Area'],
                  ] as Array<[keyof DocumentTemplateConfig, string]>
                ).map(([k, lbl]) => (
                  <label key={k} className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(cfg[k])}
                      onChange={(e) => setCfg({ ...cfg, [k]: e.target.checked })}
                      className="accent-[#111111]"
                    />
                    <span>{lbl}</span>
                  </label>
                ))}
              </div>
              <p className="m-0 text-xs text-[#6B7280]">
                Bank transfer details and the uploaded UPI QR code are managed in Business &amp; Application Settings.
              </p>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                <Field label="Font Size (px)" htmlFor="pt-fs">
                  <input id="pt-fs" type="number" min={8} max={18} className={inputClass} value={cfg.fontSizePx} onChange={(e) => setCfg({ ...cfg, fontSizePx: Number(e.target.value) || 12 })} />
                </Field>
                <Field label="Orientation" htmlFor="pt-orientation">
                  <select id="pt-orientation" className={inputClass} value={cfg.orientation} onChange={(e) => setCfg({ ...cfg, orientation: e.target.value as DocumentTemplateConfig['orientation'] })}>
                    <option value="portrait">Portrait</option>
                    <option value="landscape">Landscape</option>
                  </select>
                </Field>
                <Field label="Font Family" htmlFor="pt-font-family">
                  <input id="pt-font-family" className={inputClass} value={cfg.fontFamily} onChange={(e) => setCfg({ ...cfg, fontFamily: e.target.value })} />
                </Field>
                <Field label="Top Margin (mm)" htmlFor="pt-mt">
                  <input id="pt-mt" type="number" min={0} max={40} className={inputClass} value={cfg.marginTopMm} onChange={(e) => setCfg({ ...cfg, marginTopMm: Number(e.target.value) || 0 })} />
                </Field>
                <Field label="Left/Right (mm)" htmlFor="pt-ml">
                  <input id="pt-ml" type="number" min={0} max={40} className={inputClass} value={cfg.marginLeftMm} onChange={(e) => setCfg({ ...cfg, marginLeftMm: Number(e.target.value) || 0, marginRightMm: Number(e.target.value) || 0 })} />
                </Field>
                <Field label="Copy Label" htmlFor="pt-dup">
                  <input id="pt-dup" className={inputClass} value={cfg.duplicateCopyLabel} onChange={(e) => setCfg({ ...cfg, duplicateCopyLabel: e.target.value })} placeholder="e.g. CUSTOMER COPY" />
                </Field>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <Field label="Header Text" htmlFor="pt-hdr">
                  <input id="pt-hdr" className={inputClass} value={cfg.headerText} onChange={(e) => setCfg({ ...cfg, headerText: e.target.value })} />
                </Field>
                <Field label="Footer Text" htmlFor="pt-ftr">
                  <input id="pt-ftr" className={inputClass} value={cfg.footerText} onChange={(e) => setCfg({ ...cfg, footerText: e.target.value })} />
                </Field>
              </div>

              <Field label="Terms & Conditions" htmlFor="pt-terms">
                <textarea id="pt-terms" rows={2} className={inputClass} value={cfg.termsAndConditions} onChange={(e) => setCfg({ ...cfg, termsAndConditions: e.target.value })} />
              </Field>
              <Field label="Thank-You Message" htmlFor="pt-ty">
                <input id="pt-ty" className={inputClass} value={cfg.thankYouMessage} onChange={(e) => setCfg({ ...cfg, thankYouMessage: e.target.value })} />
              </Field>

              <div className="flex items-center justify-between pt-2">
                <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                  <input type="checkbox" checked={isDefault} onChange={(e) => setIsDefault(e.target.checked)} className="accent-[#111111]" />
                  Set as Default Template for {docType.replace('_', ' ')}
                </label>
                <Button type="submit">
                  <Save className="w-4 h-4" aria-hidden="true" /> Save Template
                </Button>
              </div>
            </form>
          )}
        </Card>

        <Card className="xl:col-span-6 p-4 flex flex-col gap-2">
          <div className="text-xs font-semibold text-[#111111]">Live Print Preview ({paperSize}){previewSale ? ` — ${previewSale.invoice_number}` : ''}</div>
          {previewHtml
            ? <iframe title="Live Print Preview" srcDoc={previewHtml} className="w-full h-160 border border-[#E5E7EB] rounded bg-[#F9FAFB]" />
            : <div className="flex h-160 items-center justify-center rounded border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-6 text-center text-sm text-[#64748B]">A real completed invoice is required for preview. Complete a sale, then return here to preview its saved customer and business details.</div>}
        </Card>
      </div>
    </div>
  );
}
