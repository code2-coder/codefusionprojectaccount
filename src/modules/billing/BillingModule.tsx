import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Barcode,
  Download,
  PauseCircle,
  PlayCircle,
  Plus,
  Printer,
  Search,
  Share2,
  ShoppingCart,
  Trash2,
} from 'lucide-react';
import { api, ClientApiError } from '../../services/api';
import { useApp } from '../../stores/AppContext';
import {
  areSameIndianState,
  calculateTaxInvoiceTotals,
  formatCurrency,
  formatQuantity,
  fromMilliUnits,
  fromPaise,
  toISTDateString,
  toMilliUnits,
  toPaise,
} from '@shared/calculations';
import { buildSaleInvoiceHtml, type PrintableSaleData } from '../../utils/printTemplates';
import { Button, Card, Field, ModalDialog, PageHeader, inputClass } from '../../components/UiPrimitives';
import type {
  CustomerRecord,
  DiscountType,
  DocumentTemplateRecord,
  InvoiceTitle,
  PaymentMethod,
  ProductRecord,
} from '@shared/types';

interface CartLine {
  uid: string;
  productId: number;
  productName: string;
  description: string;
  sku: string;
  barcode: string;
  unitName: string;
  availableStockMilli: number;
  quantityStr: string;
  rateStr: string;
  originalRatePaise: number;
  discountType: DiscountType;
  discountInput: string;
}

function newIdempotencyKey(): string {
  return `sale-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function BillingModule() {
  const { activeBusiness, customLogoDataUri, defaultLogoDataUri, can, navPayload, notify, confirm, navigate } = useApp();

  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [customers, setCustomers] = useState<CustomerRecord[]>([]);
  const [accounts, setAccounts] = useState<Array<{ id: number; name: string; account_type: string }>>([]);
  const [templates, setTemplates] = useState<DocumentTemplateRecord[]>([]);
  const [heldBills, setHeldBills] = useState<Array<{ id: number; hold_number: string; label: string; customer_name: string; payload_json: string; created_at: string }>>([]);

  const [productQuery, setProductQuery] = useState('');
  const [scanInput, setScanInput] = useState('');
  const [scanSuffix, setScanSuffix] = useState<'Enter' | 'Tab' | 'Pause'>(() => {
    const saved = window.localStorage.getItem('onclick.barcodeScanSuffix');
    return saved === 'Tab' || saved === 'Pause' ? saved : 'Enter';
  });
  const [scanStatus, setScanStatus] = useState<{
    kind: 'ready' | 'success' | 'error';
    message: string;
    code?: string;
    product?: ProductRecord;
    quantity?: number;
  }>({ kind: 'ready', message: 'Scanner ready. Scan a product barcode to add it to the bill.' });
  const [productSearchFocused, setProductSearchFocused] = useState(false);
  const [activeSuggestionIndex, setActiveSuggestionIndex] = useState(-1);
  const [customerQuery, setCustomerQuery] = useState('');
  const [selectedCustomerId, setSelectedCustomerId] = useState<number>(0);
  const [customerNameOverride, setCustomerNameOverride] = useState('');
  const [customerPhoneOverride, setCustomerPhoneOverride] = useState('');

  const [invoiceTitle, setInvoiceTitle] = useState<InvoiceTitle>(activeBusiness?.defaultInvoiceTitle ?? 'CASH BILL');
  const [saleDate, setSaleDate] = useState(toISTDateString());
  const [cart, setCart] = useState<CartLine[]>([]);
  const [overallDiscountType, setOverallDiscountType] = useState<DiscountType>('none');
  const [overallDiscountInput, setOverallDiscountInput] = useState('0');
  const [autoRoundOff, setAutoRoundOff] = useState(activeBusiness?.autoRoundOff ?? true);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(activeBusiness?.defaultPaymentMethod ?? 'cash');
  const [accountId, setAccountId] = useState<number | ''>('');
  const [paidInput, setPaidInput] = useState('');
  const [paidEditedManually, setPaidEditedManually] = useState(false);
  const [notes, setNotes] = useState('');
  const [selectedTemplateId, setSelectedTemplateId] = useState<number | ''>('');
  const [shippingCharges, setShippingCharges] = useState('0');
  const [packagingCharges, setPackagingCharges] = useState('0');
  const [otherCharges, setOtherCharges] = useState('0');
  const [additionalChargesGstRate, setAdditionalChargesGstRate] = useState('0');
  const [paymentReference, setPaymentReference] = useState('');
  const [dueDate, setDueDate] = useState('');

  const [idempotencyKey, setIdempotencyKey] = useState(newIdempotencyKey);
  const [activeHeldBillId, setActiveHeldBillId] = useState<number | null>(null);
  const [activeQuotationId, setActiveQuotationId] = useState<number | null>(null);
  const [activeDraftSaleId, setActiveDraftSaleId] = useState<number | null>(null);
  const [activeReplacementSaleId, setActiveReplacementSaleId] = useState<number | null>(null);
  const [replacingInvoiceNumber, setReplacingInvoiceNumber] = useState('');
  const [correctionReason, setCorrectionReason] = useState('');
  const [loadingDraft, setLoadingDraft] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [heldModalOpen, setHeldModalOpen] = useState(false);
  const [completedSale, setCompletedSale] = useState<(PrintableSaleData & { id: number; changeDuePaise?: number }) | null>(null);
  const [lastPdfPath, setLastPdfPath] = useState<string | null>(null);

  const productSearchRef = useRef<HTMLInputElement>(null);
  const barcodeScanRef = useRef<HTMLInputElement>(null);
  const activeSuggestionRef = useRef<HTMLButtonElement>(null);
  const customerSelectRef = useRef<HTMLSelectElement>(null);
  const cartSnapshotRef = useRef<CartLine[]>([]);
  const scanBufferRef = useRef('');
  const scanLastKeyAtRef = useRef(0);
  const scanQueueRef = useRef<Promise<void>>(Promise.resolve());

  const currency = activeBusiness?.currency || 'INR';
  const canChangePrice = can('change_price');

  useEffect(() => {
    cartSnapshotRef.current = cart;
  }, [cart]);

  useEffect(() => {
    window.localStorage.setItem('onclick.barcodeScanSuffix', scanSuffix);
  }, [scanSuffix]);

  const loadReferenceData = useCallback(async () => {
    try {
      const [prodRes, custRes, accRes, tplRes, heldRes] = await Promise.all([
        api.listProducts<{ items: ProductRecord[] }>({ activeOnly: true, limit: 500 }),
        api.listCustomers<{ items: CustomerRecord[] }>({ limit: 500 }),
        api.listAccounts<Array<{ id: number; name: string; account_type: string }>>(),
        api.listTemplates<DocumentTemplateRecord[]>(),
        api.listHeldBills<typeof heldBills>(),
      ]);
      setProducts(prodRes.items);
      setCart((prev) => prev.map((line) => {
        const product = prodRes.items.find((item) => item.id === line.productId);
        return product ? { ...line, availableStockMilli: product.currentStockMilli } : line;
      }));
      setCustomers(custRes.items);
      setAccounts(accRes);
      const cashTemplates = tplRes.filter((t) => t.docType === 'cash_bill');
      setTemplates(cashTemplates);
      if (cashTemplates.length > 0 && !selectedTemplateId) {
        const def = cashTemplates.find((t) => t.isDefault) ?? cashTemplates[0];
        setSelectedTemplateId(def.id);
      }
      setHeldBills(heldRes);
      if (selectedCustomerId === 0 && custRes.items.length > 0) {
        const walkIn = custRes.items.find((c) => c.isWalkIn) ?? custRes.items[0];
        setSelectedCustomerId(walkIn.id);
      }
    } catch (err) {
      notify('error', 'Billing Load Error', err instanceof Error ? err.message : 'Unable to load products.');
    }
  }, [notify, selectedCustomerId, selectedTemplateId]);

  useEffect(() => {
    loadReferenceData();
  }, [loadReferenceData]);

  useEffect(() => {
    if (products.length === 0) return;
    setCart((prev) => prev.map((line) => {
      const product = products.find((item) => item.id === line.productId);
      return product ? { ...line, availableStockMilli: product.currentStockMilli } : line;
    }));
  }, [products]);

  // Handle Duplicate Invoice or Convert Quotation payloads
  useEffect(() => {
    if (!navPayload) return;
    if (navPayload.editDraftSaleId) {
      setLoadingDraft(true);
      api.getSale<any>(navPayload.editDraftSaleId)
        .then((s) => {
          if (s.status !== 'draft') {
            notify('error', 'Draft Unavailable', 'Only draft invoices can be edited.');
            return;
          }
          setActiveDraftSaleId(s.id);
              setActiveReplacementSaleId(null);
          setActiveHeldBillId(null);
          setActiveQuotationId(s.quotation_id ?? null);
          setSelectedCustomerId(s.customer_id);
          setCustomerNameOverride(s.customer_name || '');
          setCustomerPhoneOverride(s.customer_phone || '');
          setInvoiceTitle((s.invoice_title as InvoiceTitle) || 'CASH BILL');
          setSaleDate(toISTDateString(new Date(s.sale_date)));
          setOverallDiscountType(s.overall_discount_type || 'none');
          setOverallDiscountInput(
            s.overall_discount_type === 'percent'
              ? String((s.overall_discount_value || 0) / 100)
              : String(fromPaise(s.overall_discount_value || 0))
          );
          setShippingCharges(String(fromPaise(s.shipping_charges_paise || 0)));
          setPackagingCharges(String(fromPaise(s.packaging_charges_paise || 0)));
          setOtherCharges(String(fromPaise(s.other_charges_paise || 0)));
          setAdditionalChargesGstRate(String((s.additional_charges_gst_rate_basis_points || 0) / 100));
          setAutoRoundOff(Number(s.round_off_paise || 0) !== 0);
          setPaymentMethod(s.payment_method || 'cash');
          setPaymentReference(s.payment_reference || '');
          setDueDate(s.due_date || '');
          setPaidEditedManually(false);
          setPaidInput(String(fromPaise(s.paid_paise || 0)));
          setNotes(s.notes || '');
          setSelectedTemplateId(s.invoice_snapshot?.template?.id || '');
          setCart(
            s.items.map((it: any) => ({
              uid: `${it.product_id}-${Date.now()}-${Math.random()}`,
              productId: it.product_id,
              productName: it.product_name,
              description: it.description || '',
              sku: it.sku || '',
              barcode: it.barcode || '',
              unitName: it.unit_name || 'pcs',
              availableStockMilli: 0,
              quantityStr: String(fromMilliUnits(it.quantity_milli)),
              rateStr: String(fromPaise(it.rate_paise)),
              originalRatePaise: it.rate_paise,
              discountType: it.discount_type || 'none',
              discountInput:
                it.discount_type === 'percent'
                  ? String((it.discount_value || 0) / 100)
                  : it.discount_type === 'flat'
                    ? String(fromPaise(it.discount_value || 0))
                    : '0',
            }))
          );
          setIdempotencyKey(newIdempotencyKey());
          notify('info', 'Draft Loaded', `Editing ${s.invoice_number}.`);
        })
        .catch((err) => notify('error', 'Draft Load Failed', err instanceof Error ? err.message : 'Unable to load draft invoice.'))
        .finally(() => setLoadingDraft(false));
    } else if (navPayload.replaceCompletedSaleId) {
      setLoadingDraft(true);
      api.getSale<any>(navPayload.replaceCompletedSaleId)
        .then((s) => {
          if (s.status !== 'completed') {
            notify('error', 'Invoice Unavailable', 'Only completed invoices can be corrected.');
            return;
          }
          setActiveReplacementSaleId(s.id);
          setReplacingInvoiceNumber(s.invoice_number);
          setCorrectionReason('');
          setActiveDraftSaleId(null);
          setActiveHeldBillId(null);
          setActiveQuotationId(s.quotation_id ?? null);
          setSelectedCustomerId(s.customer_id);
          setCustomerNameOverride(s.customer_name || '');
          setCustomerPhoneOverride(s.customer_phone || '');
          setInvoiceTitle((s.invoice_title as InvoiceTitle) || 'CASH BILL');
          setSaleDate(toISTDateString(new Date(s.sale_date)));
          setOverallDiscountType(s.overall_discount_type || 'none');
          setOverallDiscountInput(
            s.overall_discount_type === 'percent'
              ? String((s.overall_discount_value || 0) / 100)
              : String(fromPaise(s.overall_discount_value || 0))
          );
          setShippingCharges(String(fromPaise(s.shipping_charges_paise || 0)));
          setPackagingCharges(String(fromPaise(s.packaging_charges_paise || 0)));
          setOtherCharges(String(fromPaise(s.other_charges_paise || 0)));
          setAdditionalChargesGstRate(String((s.additional_charges_gst_rate_basis_points || 0) / 100));
          setAutoRoundOff(Number(s.round_off_paise || 0) !== 0);
          setPaymentMethod(s.payment_method || 'cash');
          setPaymentReference(s.payment_reference || '');
          setDueDate(s.due_date || '');
          setPaidEditedManually(true);
          setPaidInput(String(fromPaise(s.paid_paise || 0)));
          setAccountId(s.payments?.find((payment: { status: string; account_id: number | null }) => payment.status === 'completed' && payment.account_id)?.account_id ?? '');
          setNotes(s.notes || '');
          setSelectedTemplateId(s.invoice_snapshot?.template?.id || '');
          setCart(
            s.items.map((it: any) => ({
              uid: `${it.product_id}-${Date.now()}-${Math.random()}`,
              productId: it.product_id,
              productName: it.product_name,
              description: it.description || '',
              sku: it.sku || '',
              barcode: it.barcode || '',
              unitName: it.unit_name || 'pcs',
              availableStockMilli: 0,
              quantityStr: String(fromMilliUnits(it.quantity_milli)),
              rateStr: String(fromPaise(it.rate_paise)),
              originalRatePaise: it.rate_paise,
              discountType: it.discount_type || 'none',
              discountInput:
                it.discount_type === 'percent'
                  ? String((it.discount_value || 0) / 100)
                  : it.discount_type === 'flat'
                    ? String(fromPaise(it.discount_value || 0))
                    : '0',
            }))
          );
          setIdempotencyKey(newIdempotencyKey());
          notify('info', 'Invoice Ready to Correct', `Edit ${s.invoice_number}; completing the correction will void the original and issue a replacement.`);
        })
        .catch((err) => notify('error', 'Invoice Load Failed', err instanceof Error ? err.message : 'Unable to load invoice.'))
        .finally(() => setLoadingDraft(false));
    } else if (navPayload.saleId) {
      api.getSale<PrintableSaleData & { customer_id: number; overall_discount_type: DiscountType; overall_discount_value: number; notes: string }>(navPayload.saleId)
        .then((s) => {
          setSelectedCustomerId(s.customer_id);
          setInvoiceTitle((s.invoice_title as InvoiceTitle) || 'CASH BILL');
          setCart(
            s.items.map((it: any) => ({
              uid: `${it.product_id}-${Date.now()}-${Math.random()}`,
              productId: it.product_id,
              productName: it.product_name,
              description: it.description || '',
              sku: it.sku || '',
              barcode: it.barcode || '',
              unitName: it.unit_name || 'pcs',
              availableStockMilli: 0,
              quantityStr: String(fromMilliUnits(it.quantity_milli)),
              rateStr: String(fromPaise(it.rate_paise)),
              originalRatePaise: it.rate_paise,
              discountType: it.discount_type || 'none',
              discountInput:
                it.discount_type === 'percent'
                  ? String((it.discount_value || 0) / 100)
                  : it.discount_type === 'flat'
                    ? String(fromPaise(it.discount_value || 0))
                    : '0',
            }))
          );
          setNotes(s.notes || '');
          setIdempotencyKey(newIdempotencyKey());
          notify('info', 'Invoice Duplicated', `Loaded items from ${s.invoice_number} with a fresh invoice session.`);
        })
        .catch(() => {});
    } else if (navPayload.customerId) {
      setSelectedCustomerId(navPayload.customerId);
      setCart([]);
      setCustomerNameOverride('');
      setCustomerPhoneOverride('');
    } else if (navPayload.quotationId) {
      api.getQuotation<any>(navPayload.quotationId)
        .then((q) => {
          if (q.customer_id) setSelectedCustomerId(q.customer_id);
          setActiveQuotationId(q.id);
          setCart(
            q.items.map((it: any) => ({
              uid: `${it.product_id}-${Date.now()}-${Math.random()}`,
              productId: it.product_id,
              productName: it.product_name,
              description: it.description || '',
              sku: it.sku || '',
              barcode: it.barcode || '',
              unitName: it.unit_name || 'pcs',
              availableStockMilli: 0,
              quantityStr: String(fromMilliUnits(it.quantity_milli)),
              rateStr: String(fromPaise(it.rate_paise)),
              originalRatePaise: it.rate_paise,
              discountType: it.discount_type || 'none',
              discountInput:
                it.discount_type === 'percent'
                  ? String((it.discount_value || 0) / 100)
                  : it.discount_type === 'flat'
                    ? String(fromPaise(it.discount_value || 0))
                    : '0',
            }))
          );
          setIdempotencyKey(newIdempotencyKey());
          notify('info', 'Quotation Loaded', `Converting ${q.quote_number} into cash bill.`);
        })
        .catch(() => {});
    }
  }, [navPayload, notify]);

  const addProductToCart = useCallback(
    (prod: ProductRecord) => {
      const current = cartSnapshotRef.current;
      const existingIdx = current.findIndex((line) => line.productId === prod.id);
      const currentQuantityMilli = current
        .filter((line) => line.productId === prod.id)
        .reduce((sum, line) => sum + toMilliUnits(line.quantityStr), 0);
      if (
        activeReplacementSaleId === null
        && !activeBusiness?.allowNegativeStock
        && currentQuantityMilli + 1000 > prod.currentStockMilli
      ) {
        notify('error', prod.currentStockMilli <= 0 ? 'Out of Stock' : 'Insufficient Stock', `${prod.name}: ${formatQuantity(prod.currentStockMilli)} available.`);
        return false;
      }

      let next: CartLine[];
      if (existingIdx >= 0) {
        next = [...current];
        const currQty = Number(next[existingIdx].quantityStr) || 0;
        next[existingIdx] = { ...next[existingIdx], quantityStr: String(currQty + 1) };
      } else {
        next = [
          ...current,
          {
            uid: `${prod.id}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            productId: prod.id,
            productName: prod.name,
            description: prod.description || '',
            sku: prod.sku,
            barcode: prod.barcode,
            unitName: prod.unitShortName || 'pcs',
            availableStockMilli: prod.currentStockMilli,
            quantityStr: '1',
            rateStr: String(fromPaise(prod.sellingPricePaise)),
            originalRatePaise: prod.sellingPricePaise,
            discountType: 'none',
            discountInput: '0',
          },
        ];
      }
      cartSnapshotRef.current = next;
      setCart(next);
      return true;
    },
    [activeBusiness?.allowNegativeStock, activeReplacementSaleId, notify]
  );

  const queueBarcodeScan = useCallback((rawCode: string) => {
    const code = rawCode.trim();
    if (!code) return;
    scanBufferRef.current = '';
    setScanInput('');
    setScanStatus({ kind: 'ready', message: `Looking up ${code}…`, code });
    scanQueueRef.current = scanQueueRef.current.then(async () => {
      try {
        const product = await api.findProductByBarcode<ProductRecord | null>(code);
        if (!product) {
          setScanStatus({ kind: 'error', message: 'Product Not Found', code });
          return;
        }
        if (product.isArchived || !product.isActive) {
          setScanStatus({
            kind: 'error',
            message: product.isArchived ? 'Product is archived' : 'Product is inactive',
            code,
            product,
          });
          return;
        }
        const added = addProductToCart(product);
        if (!added) {
          setScanStatus({
            kind: 'error',
            message: product.currentStockMilli <= 0 && !activeBusiness?.allowNegativeStock
              ? 'Out of Stock'
              : 'Insufficient Stock',
            code,
            product,
          });
          return;
        }
        const quantity = cartSnapshotRef.current
          .filter((line) => line.productId === product.id)
          .reduce((sum, line) => sum + toMilliUnits(line.quantityStr), 0) / 1000;
        setScanStatus({ kind: 'success', message: 'Added to Cart Successfully', code, product, quantity });
      } catch (error) {
        setScanStatus({
          kind: 'error',
          message: error instanceof Error ? error.message : 'Unable to look up this barcode.',
          code,
        });
      }
    });
  }, [activeBusiness?.allowNegativeStock, addProductToCart]);

  const handleBarcodeScanKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.repeat) return;
    if ((scanSuffix === 'Enter' && event.key === 'Enter') || (scanSuffix === 'Tab' && event.key === 'Tab')) {
      event.preventDefault();
      queueBarcodeScan(event.currentTarget.value);
    }
  };

  useEffect(() => {
    if (scanSuffix !== 'Pause' || !scanInput.trim()) return undefined;
    const timeout = window.setTimeout(() => queueBarcodeScan(scanInput), 180);
    return () => window.clearTimeout(timeout);
  }, [queueBarcodeScan, scanInput, scanSuffix]);

  useEffect(() => {
    const onGlobalScanKeyDown = (event: KeyboardEvent) => {
      if (event.repeat) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
      const now = Date.now();
      if (now - scanLastKeyAtRef.current > 90) scanBufferRef.current = '';
      scanLastKeyAtRef.current = now;

      const isSuffix = event.key === 'Enter' && scanSuffix === 'Enter'
        || event.key === 'Tab' && scanSuffix === 'Tab';
      if (isSuffix && scanBufferRef.current.length > 0) {
        event.preventDefault();
        const code = scanBufferRef.current;
        scanBufferRef.current = '';
        queueBarcodeScan(code);
        return;
      }
      if (event.key.length === 1 && !event.ctrlKey && !event.altKey && !event.metaKey) {
        scanBufferRef.current += event.key;
        setScanInput(scanBufferRef.current);
      }
    };
    window.addEventListener('keydown', onGlobalScanKeyDown);
    return () => window.removeEventListener('keydown', onGlobalScanKeyDown);
  }, [queueBarcodeScan, scanSuffix]);

  const filteredProducts = useMemo(() => {
    const q = productQuery.trim().toLowerCase();
    if (!q) return [];
    return products
      .filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          p.barcode.toLowerCase().includes(q)
      )
      .slice(0, 15);
  }, [products, productQuery]);
  const suggestedProducts = productQuery.trim() ? filteredProducts : products.slice(0, 15);

  useEffect(() => {
    activeSuggestionRef.current?.scrollIntoView({ block: 'nearest' });
  }, [activeSuggestionIndex]);

  const handleBarcodeOrSearchEnter = async (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (suggestedProducts.length === 0) return;
      setActiveSuggestionIndex((current) => {
        if (e.key === 'ArrowDown') return current < suggestedProducts.length - 1 ? current + 1 : 0;
        return current > 0 ? current - 1 : suggestedProducts.length - 1;
      });
      return;
    }
    if (e.key !== 'Enter') return;
    e.preventDefault();

    const q = productQuery.trim();
    if (q) {
      const exact = await api.findProductByBarcode<ProductRecord | null>(q);
      if (exact) {
        if (!exact.isActive || exact.isArchived) {
          notify('error', exact.isArchived ? 'Product Archived' : 'Product Inactive', `${exact.name} is not available for billing.`);
          return;
        }
        addProductToCart(exact);
        setProductQuery('');
        setActiveSuggestionIndex(-1);
        return;
      }
    }

    const product = activeSuggestionIndex >= 0
      ? suggestedProducts[activeSuggestionIndex]
      : suggestedProducts[0];
    if (product) {
      addProductToCart(product);
      setProductQuery('');
      setActiveSuggestionIndex(-1);
    } else if (q) {
      notify('error', 'Product Not Found', `No active product matches "${q}".`);
    }
  };

  const availableStockByProduct = useMemo(
    () => new Map(products.map((product) => [product.id, product.currentStockMilli])),
    [products]
  );

  const insufficientStockLines = useMemo(() => {
    if (activeReplacementSaleId !== null) return [];
    if (activeBusiness?.allowNegativeStock) return [];

    const quantitiesByProduct = new Map<number, number>();
    cart.forEach((line) => {
      quantitiesByProduct.set(
        line.productId,
        (quantitiesByProduct.get(line.productId) ?? 0) + toMilliUnits(line.quantityStr)
      );
    });

    return cart.filter((line, index) => {
      const firstIndex = cart.findIndex((item) => item.productId === line.productId);
      const availableStockMilli =
        availableStockByProduct.get(line.productId) ?? line.availableStockMilli;
      return firstIndex === index
        && (quantitiesByProduct.get(line.productId) ?? 0) > availableStockMilli;
    });
  }, [activeBusiness?.allowNegativeStock, activeReplacementSaleId, availableStockByProduct, cart]);

  const filteredCustomers = useMemo(() => {
    const q = customerQuery.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) => c.name.toLowerCase().includes(q)
        || c.phone.toLowerCase().includes(q)
        || c.alternatePhone.toLowerCase().includes(q)
        || c.customerCode.toLowerCase().includes(q)
    );
  }, [customers, customerQuery]);

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === selectedCustomerId) ?? null,
    [customers, selectedCustomerId]
  );

  const calculation = useMemo(() => {
    const items = cart.map((line) => ({
      quantityMilli: toMilliUnits(line.quantityStr),
      ratePaise: toPaise(line.rateStr),
      discountType: line.discountType,
      gstRateBasisPoints: products.find((product) => product.id === line.productId)?.gstRateBasisPoints ?? 0,
      discountValue:
        line.discountType === 'percent'
          ? Math.round((Number(line.discountInput) || 0) * 100)
          : toPaise(line.discountInput),
    }));
    const overallVal =
      overallDiscountType === 'percent'
        ? Math.round((Number(overallDiscountInput) || 0) * 100)
        : toPaise(overallDiscountInput);
    const rawPaid = paymentMethod === 'credit' ? 0 : paidEditedManually ? toPaise(paidInput) : 0;

    const sameState = areSameIndianState(
      activeBusiness?.gstin || activeBusiness?.state || '',
      selectedCustomer?.billingAddress.state || selectedCustomer?.gstin || activeBusiness?.state || ''
    );
    const charges = {
      shippingChargesPaise: toPaise(shippingCharges),
      packagingChargesPaise: toPaise(packagingCharges),
      otherChargesPaise: toPaise(otherCharges),
      additionalChargesGstRateBasisPoints: Math.round((Number(additionalChargesGstRate) || 0) * 100),
    };
    const calcInput = {
      items,
      overallDiscountType,
      overallDiscountValue: overallVal,
      autoRoundOff,
      gstEnabled: activeBusiness?.gstEnabled ?? false,
      gstPriceMode: activeBusiness?.gstPriceMode ?? 'exclusive',
      sameState,
      ...charges,
    };
    const preview = calculateTaxInvoiceTotals({ ...calcInput, paidPaise: rawPaid });

    const effectivePaid =
      paymentMethod === 'credit'
        ? 0
        : paidEditedManually
          ? toPaise(paidInput)
          : preview.grandTotalPaise;

    return calculateTaxInvoiceTotals({ ...calcInput, paidPaise: effectivePaid });
  }, [
    cart,
    products,
    selectedCustomer,
    activeBusiness?.gstEnabled,
    activeBusiness?.gstPriceMode,
    activeBusiness?.gstin,
    activeBusiness?.state,
    overallDiscountType,
    overallDiscountInput,
    autoRoundOff,
    paymentMethod,
    paidEditedManually,
    paidInput,
    shippingCharges,
    packagingCharges,
    otherCharges,
    additionalChargesGstRate,
  ]);

  const resetBill = useCallback(() => {
    setCart([]);
    setOverallDiscountType('none');
    setOverallDiscountInput('0');
    setPaidEditedManually(false);
    setPaidInput('');
    setNotes('');
    setShippingCharges('0');
    setPackagingCharges('0');
    setOtherCharges('0');
    setAdditionalChargesGstRate('0');
    setPaymentReference('');
    setDueDate('');
    setCustomerNameOverride('');
    setCustomerPhoneOverride('');
    setActiveHeldBillId(null);
    setActiveQuotationId(null);
    setActiveDraftSaleId(null);
    setActiveReplacementSaleId(null);
    setReplacingInvoiceNumber('');
    setCorrectionReason('');
    setIdempotencyKey(newIdempotencyKey());
    setPaymentMethod(activeBusiness?.defaultPaymentMethod ?? 'cash');
    const walkIn = customers.find((c) => c.isWalkIn) ?? customers[0];
    if (walkIn) setSelectedCustomerId(walkIn.id);
    productSearchRef.current?.focus();
  }, [activeBusiness?.defaultPaymentMethod, customers]);

  const startNewBill = useCallback(async () => {
    if (cart.length > 0) {
      const approved = await confirm({
        title: 'Clear the current bill?',
        message: 'This will remove all items and unsaved bill details.',
        confirmLabel: 'Clear Bill',
        destructive: true,
      });
      if (!approved) return;
    }
    resetBill();
  }, [cart.length, confirm, resetBill]);

  const submitSale = useCallback(
    async (status: 'completed' | 'draft') => {
      if (loadingDraft) return;
      if (submitting) return;
      if (cart.length === 0) {
        notify('error', 'Empty Bill', 'Add at least one product before saving.');
        return;
      }
      if (activeReplacementSaleId !== null && status !== 'completed') {
        notify('error', 'Correction Cannot Be Drafted', 'Complete the corrected invoice or clear the bill; the original invoice remains unchanged until then.');
        return;
      }
      if (activeReplacementSaleId !== null && !correctionReason.trim()) {
        notify('error', 'Correction Reason Required', 'Enter a reason before replacing this completed invoice.');
        return;
      }

      const customer = selectedCustomer;
      if (!customer) {
        notify('error', 'Customer Required', 'Please select a customer or Walk-in Customer.');
        return;
      }

      if (status === 'completed' && insufficientStockLines.length > 0) {
        notify('error', 'Insufficient Stock', 'Reduce the highlighted quantities or receive/adjust stock before completing this sale.');
        return;
      }

      if (activeReplacementSaleId !== null) {
        const approved = await confirm({
          title: `Replace ${replacingInvoiceNumber}?`,
          message: `The original invoice will be voided and a corrected replacement issued. Reason: ${correctionReason.trim()}`,
          confirmLabel: 'Void & Create Replacement',
          destructive: true,
        });
        if (!approved) return;
      }

      setSubmitting(true);
      try {
        const itemsPayload = cart.map((line) => ({
          productId: line.productId,
          productName: line.productName,
          description: line.description,
          sku: line.sku,
          barcode: line.barcode,
          unitName: line.unitName,
          quantityMilli: toMilliUnits(line.quantityStr),
          ratePaise: toPaise(line.rateStr),
          discountType: line.discountType,
          discountValue:
            line.discountType === 'percent'
              ? Math.round((Number(line.discountInput) || 0) * 100)
              : toPaise(line.discountInput),
        }));

        const tenderedPaise =
          paymentMethod === 'credit'
            ? 0
            : paidEditedManually
              ? toPaise(paidInput)
              : calculation.grandTotalPaise;

        const requestIdempotencyKey = activeDraftSaleId ? newIdempotencyKey() : idempotencyKey;
        const saleInput = {
          customerId: customer.id,
          customerName: customerNameOverride.trim() || customer.name,
          customerPhone: customerPhoneOverride.trim() || customer.phone,
          invoiceTitle,
          saleDate: `${saleDate}T${new Date().toISOString().slice(11)}`,
          items: itemsPayload,
          overallDiscountType,
          overallDiscountValue:
            overallDiscountType === 'percent'
              ? Math.round((Number(overallDiscountInput) || 0) * 100)
              : toPaise(overallDiscountInput),
          autoRoundOff,
          paidPaise: tenderedPaise,
          paymentMethod,
          shippingChargesPaise: toPaise(shippingCharges),
          packagingChargesPaise: toPaise(packagingCharges),
          otherChargesPaise: toPaise(otherCharges),
          additionalChargesGstRateBasisPoints: Math.round((Number(additionalChargesGstRate) || 0) * 100),
          paymentReference,
          dueDate: dueDate || undefined,
          templateId: selectedTemplateId || null,
          accountId: accountId || null,
          notes,
          idempotencyKey: requestIdempotencyKey,
          heldBillId: activeHeldBillId,
          quotationId: activeQuotationId,
        };
        let created: PrintableSaleData & { id: number; changeDuePaise?: number };
        if (activeReplacementSaleId !== null) {
          created = await api.replaceCompletedSale<PrintableSaleData & { id: number }>(activeReplacementSaleId, {
            ...saleInput,
            correctionReason: correctionReason.trim(),
          });
        } else if (activeDraftSaleId) {
          created = await api.updateDraftSale<PrintableSaleData & { id: number }>(activeDraftSaleId, saleInput);
          if (status === 'completed') {
            created = await api.completeDraftSale<PrintableSaleData & { id: number; changeDuePaise?: number }>({
              saleId: activeDraftSaleId,
              paidPaise: tenderedPaise,
              paymentMethod,
              accountId: accountId || null,
              idempotencyKey: requestIdempotencyKey,
            });
          }
        } else {
          created = await api.createSale<PrintableSaleData & { id: number; changeDuePaise?: number }>({
            ...saleInput,
            status,
          });
        }

        setCompletedSale(created);
        setLastPdfPath(null);
        resetBill();
        await loadReferenceData();
        notify(
          'success',
          activeReplacementSaleId !== null
            ? 'Invoice Corrected'
            : status === 'draft'
              ? 'Draft Saved'
              : 'Invoice Completed',
          activeReplacementSaleId !== null
            ? `${replacingInvoiceNumber} was voided; replacement ${created.invoice_number} • ${formatCurrency(created.total_paise, currency)}`
            : `${created.invoice_number} • ${formatCurrency(created.total_paise, currency)}`
        );
      } catch (err) {
        if (err instanceof ClientApiError && err.code === 'INSUFFICIENT_STOCK') {
          await loadReferenceData();
          notify(
            'error',
            'Insufficient Stock',
            activeReplacementSaleId !== null
              ? 'There is not enough stock for the corrected invoice. The original invoice remains unchanged.'
              : 'Inventory changed before this sale was completed. Stock has been refreshed; review the highlighted quantities or receive/adjust stock.'
          );
        } else {
          notify('error', 'Billing Failed', err instanceof Error ? err.message : 'Unable to save sale.');
        }
      } finally {
        setSubmitting(false);
      }
    },
    [
      submitting,
      cart,
      insufficientStockLines,
      selectedCustomer,
      paymentMethod,
      paidEditedManually,
      paidInput,
      calculation.grandTotalPaise,
      customerNameOverride,
      customerPhoneOverride,
      invoiceTitle,
      saleDate,
      overallDiscountType,
      overallDiscountInput,
      autoRoundOff,
      shippingCharges,
      packagingCharges,
      otherCharges,
      additionalChargesGstRate,
      paymentReference,
      dueDate,
      selectedTemplateId,
      accountId,
      notes,
      idempotencyKey,
      activeHeldBillId,
      activeQuotationId,
      activeDraftSaleId,
      activeReplacementSaleId,
      correctionReason,
      replacingInvoiceNumber,
      confirm,
      loadingDraft,
      resetBill,
      loadReferenceData,
      notify,
      currency,
    ]
  );

  const handleHoldBill = useCallback(async () => {
    if (activeReplacementSaleId !== null) {
      notify('error', 'Correction In Progress', 'Completed invoice corrections cannot be held.');
      return;
    }
    if (cart.length === 0) {
      notify('error', 'Nothing to Hold', 'Add items to the cart before holding.');
      return;
    }
    try {
      await api.holdBill({
        label: customerNameOverride.trim() || selectedCustomer?.name || 'Counter Hold',
        customerId: selectedCustomer?.id ?? null,
        customerName: customerNameOverride.trim() || selectedCustomer?.name || 'Walk-in Customer',
        payload: {
          cart,
          selectedCustomerId,
          customerNameOverride,
          customerPhoneOverride,
          invoiceTitle,
          saleDate,
          overallDiscountType,
          overallDiscountInput,
          autoRoundOff,
          notes,
          shippingCharges,
          packagingCharges,
          otherCharges,
          additionalChargesGstRate,
          paymentMethod,
          paymentReference,
          dueDate,
          selectedTemplateId,
        },
      });
      resetBill();
      await loadReferenceData();
      notify('info', 'Bill Held', 'Moved to Held Bills queue.');
    } catch (err) {
      notify('error', 'Hold Failed', err instanceof Error ? err.message : 'Could not hold bill.');
    }
  }, [
    activeReplacementSaleId,
    cart,
    customerNameOverride,
    selectedCustomer,
    selectedCustomerId,
    customerPhoneOverride,
    invoiceTitle,
    saleDate,
    overallDiscountType,
    overallDiscountInput,
    autoRoundOff,
    notes,
    shippingCharges,
    packagingCharges,
    otherCharges,
    additionalChargesGstRate,
    paymentMethod,
    paymentReference,
    dueDate,
    selectedTemplateId,
    resetBill,
    loadReferenceData,
    notify,
  ]);

  const resumeHeldBill = (hb: (typeof heldBills)[number]) => {
    try {
      const payload = JSON.parse(hb.payload_json);
      setCart(payload.cart || []);
      if (payload.selectedCustomerId) setSelectedCustomerId(payload.selectedCustomerId);
      setCustomerNameOverride(payload.customerNameOverride || '');
      setCustomerPhoneOverride(payload.customerPhoneOverride || '');
      setOverallDiscountType(payload.overallDiscountType || 'none');
      setOverallDiscountInput(payload.overallDiscountInput || '0');
      if (payload.invoiceTitle) setInvoiceTitle(payload.invoiceTitle);
      if (payload.saleDate) setSaleDate(payload.saleDate);
      setAutoRoundOff(payload.autoRoundOff ?? true);
      setShippingCharges(payload.shippingCharges || '0');
      setPackagingCharges(payload.packagingCharges || '0');
      setOtherCharges(payload.otherCharges || '0');
      setAdditionalChargesGstRate(payload.additionalChargesGstRate || '0');
      if (payload.paymentMethod) setPaymentMethod(payload.paymentMethod);
      setPaymentReference(payload.paymentReference || '');
      setDueDate(payload.dueDate || '');
      setSelectedTemplateId(payload.selectedTemplateId || '');
      setNotes(payload.notes || '');
      setActiveHeldBillId(hb.id);
      setIdempotencyKey(newIdempotencyKey());
      setHeldModalOpen(false);
      notify('info', 'Bill Resumed', `Resumed ${hb.hold_number}`);
    } catch {
      notify('error', 'Resume Failed', 'Held bill data could not be parsed.');
    }
  };

  const buildInvoiceHtmlForSale = (saleData: PrintableSaleData) => {
    if (!activeBusiness) return '';
    const tpl = templates.find((t) => t.id === selectedTemplateId) ?? templates[0] ?? null;
    return buildSaleInvoiceHtml({
      sale: saleData,
      business: activeBusiness,
      logoDataUri: customLogoDataUri || defaultLogoDataUri,
      template: tpl,
      useTemplateConfigForPreview: true,
    });
  };

  const handlePrintSale = async (saleData: PrintableSaleData) => {
    try {
      const html = buildInvoiceHtmlForSale(saleData);
      const tpl = templates.find((t) => t.id === selectedTemplateId);
      await api.printDocument(html, {
        paperSize: tpl?.paperSize ?? activeBusiness?.defaultInvoiceFormat ?? 'A4',
        customWidthMm: tpl?.customWidthMm,
        customHeightMm: tpl?.customHeightMm,
        orientation: tpl?.config.orientation ?? 'portrait',
      });
    } catch (err) {
      notify('error', 'Print Error', err instanceof Error ? err.message : 'Unable to print invoice.');
    }
  };

  const handleExportPdf = async (saleData: PrintableSaleData) => {
    try {
      const html = buildInvoiceHtmlForSale(saleData);
      const tpl = templates.find((t) => t.id === selectedTemplateId);
      const res = await api.exportPdf(html, {
        suggestedFilename: `${saleData.invoice_number}.pdf`,
        paperSize: tpl?.paperSize ?? activeBusiness?.defaultInvoiceFormat ?? 'A4',
        customWidthMm: tpl?.customWidthMm,
        customHeightMm: tpl?.customHeightMm,
        orientation: tpl?.config.orientation ?? 'portrait',
      });
      if (res.filePath) {
        setLastPdfPath(res.filePath);
        notify('success', 'PDF Saved', res.filePath);
      }
    } catch (err) {
      notify('error', 'PDF Export Error', err instanceof Error ? err.message : 'Unable to save PDF.');
    }
  };

  const handleSharePdf = async (saleData: PrintableSaleData) => {
    try {
      let filePath = lastPdfPath;
      if (!filePath) {
        const html = buildInvoiceHtmlForSale(saleData);
        const tpl = templates.find((t) => t.id === selectedTemplateId);
        const res = await api.exportPdf(html, {
          suggestedFilename: `${saleData.invoice_number}.pdf`,
          paperSize: tpl?.paperSize ?? activeBusiness?.defaultInvoiceFormat ?? 'A4',
          customWidthMm: tpl?.customWidthMm,
          customHeightMm: tpl?.customHeightMm,
          orientation: tpl?.config.orientation ?? 'portrait',
        });
        filePath = res.filePath;
        setLastPdfPath(filePath);
      }
      if (filePath) {
        await api.shareFile(filePath);
      }
    } catch (err) {
      notify('error', 'Share Error', err instanceof Error ? err.message : 'Unable to open file for sharing.');
    }
  };

  // POS keyboard shortcuts (F3, F4, F8, F9, F10, Ctrl+S, Ctrl+P)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === 'F3') {
        e.preventDefault();
        productSearchRef.current?.focus();
      } else if (e.key === 'F4') {
        e.preventDefault();
        customerSelectRef.current?.focus();
      } else if (e.key === 'F8') {
        e.preventDefault();
        handleHoldBill();
      } else if (e.key === 'F9') {
        e.preventDefault();
        submitSale('completed');
      } else if (e.key === 'F10' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p')) {
        if (completedSale) {
          e.preventDefault();
          handlePrintSale(completedSale);
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        submitSale('draft');
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleHoldBill, submitSale, completedSale]);

  return (
    <div className="pos-page flex flex-col gap-3">
      <PageHeader
        title={
          activeDraftSaleId
            ? 'Edit Draft Invoice'
            : activeReplacementSaleId !== null
              ? `Correct Invoice ${replacingInvoiceNumber}`
              : 'Point of Sale / Cash Billing'
        }
        subtitle={
          activeDraftSaleId
            ? 'Update this draft or complete it as a final invoice.'
            : activeReplacementSaleId !== null
              ? 'The original is voided only when its corrected replacement is completed.'
              : 'Retail checkout · Scan a barcode or search for a product'
        }
        actions={
          <>
            <Button variant="secondary" size="sm" onClick={() => setHeldModalOpen(true)}>
              <PauseCircle className="w-3.5 h-3.5" aria-hidden="true" />
              Held Bills ({heldBills.length})
            </Button>
            <Button variant="secondary" size="sm" onClick={handleHoldBill} disabled={cart.length === 0 || activeDraftSaleId !== null || activeReplacementSaleId !== null}>
              Hold Bill (F8)
            </Button>
            <Button variant="secondary" size="sm" onClick={startNewBill}>
              New Bill
            </Button>
            <Button variant="ghost" size="sm" onClick={startNewBill}>
              Clear Bill
            </Button>
          </>
        }
      />

      {completedSale && (
        <Card className="p-3 bg-[#F0FDF4] border-[#86EFAC] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs">
            <CheckCircle2 className="w-4 h-4 text-[#15803D]" aria-hidden="true" />
            <span>
              <strong>{completedSale.invoice_number}</strong> saved — Total{' '}
              <strong>{formatCurrency(completedSale.total_paise, currency)}</strong>
              {completedSale.changeDuePaise && completedSale.changeDuePaise > 0
                ? ` • Change Due: ${formatCurrency(completedSale.changeDuePaise, currency)}`
                : ''}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Field label="Print Format" htmlFor="completed-print-format" className="w-64">
              <select
                id="completed-print-format"
                className={inputClass}
                value={selectedTemplateId}
                onChange={(e) => {
                  setSelectedTemplateId(Number(e.target.value));
                  setLastPdfPath(null);
                }}
              >
                {templates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.paperSize} — {t.name}
                  </option>
                ))}
              </select>
            </Field>
            <Button size="sm" variant="secondary" onClick={() => handlePrintSale(completedSale)}>
              <Printer className="w-3.5 h-3.5" aria-hidden="true" /> Print Invoice (F10)
            </Button>
            <Button size="sm" variant="secondary" onClick={() => handleExportPdf(completedSale)}>
              <Download className="w-3.5 h-3.5" aria-hidden="true" /> Save PDF
            </Button>
            <Button size="sm" variant="secondary" onClick={() => handleSharePdf(completedSale)}>
              <Share2 className="w-3.5 h-3.5" aria-hidden="true" /> Share
            </Button>
          </div>
        </Card>
      )}

      <div className="pos-layout">
        {/* Left Panel: Search, Product Catalog & Cart Table */}
        <div className="pos-products-column flex flex-col gap-3">
          <Card className="p-3 shadow-sm">
            <div className="mb-2 flex items-center gap-2">
              <Barcode className="h-4 w-4 text-[#475569]" aria-hidden="true" />
              <div>
                <h2 className="m-0 text-sm font-semibold text-[#111111]">Barcode scanner</h2>
                <p className="m-0 mt-0.5 text-[11px] text-[#6B7280]">USB keyboard-wedge scanners work without drivers. Keep this screen open to scan continuously.</p>
              </div>
            </div>
            <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_160px]">
              <Field label="Scan barcode here" htmlFor="pos-barcode-scanner">
                <input
                  ref={barcodeScanRef}
                  id="pos-barcode-scanner"
                  className={inputClass}
                  value={scanInput}
                  onChange={(event) => setScanInput(event.target.value)}
                  onKeyDown={handleBarcodeScanKeyDown}
                  placeholder="Ready for scanner input..."
                  autoComplete="off"
                  autoFocus
                  aria-describedby="pos-barcode-scan-status"
                />
              </Field>
              <Field label="Scanner suffix" htmlFor="pos-scanner-suffix">
                <select id="pos-scanner-suffix" className={inputClass} value={scanSuffix} onChange={(event) => setScanSuffix(event.target.value as typeof scanSuffix)}>
                  <option value="Enter">Enter</option>
                  <option value="Tab">Tab</option>
                  <option value="Pause">Pause (180 ms)</option>
                </select>
              </Field>
            </div>
            <div
              id="pos-barcode-scan-status"
              role="status"
              aria-live="polite"
              className={`mt-3 rounded-md border px-3 py-2 text-xs ${
                scanStatus.kind === 'success'
                  ? 'border-[#86EFAC] bg-[#F0FDF4] text-[#166534]'
                  : scanStatus.kind === 'error'
                    ? 'border-[#FCA5A5] bg-[#FEF2F2] text-[#991B1B]'
                    : 'border-[#E5E7EB] bg-[#F8FAFC] text-[#475569]'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <strong>{scanStatus.message}</strong>
                {scanStatus.kind === 'error' && scanStatus.code && !scanStatus.product && can('manage_inventory') && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => navigate('products', { newProductBarcode: scanStatus.code })}
                  >
                    Create product
                  </Button>
                )}
              </div>
              {scanStatus.product && (
                <div className="mt-2 flex items-center gap-3">
                  {scanStatus.product.imageDataUri && (
                    <img
                      src={scanStatus.product.imageDataUri}
                      alt={scanStatus.product.name}
                      className="h-14 w-14 rounded border border-[#E5E7EB] object-cover"
                    />
                  )}
                  <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-[11px]">
                    <span><strong>Product:</strong> {scanStatus.product.name}</span>
                    <span><strong>Barcode:</strong> {scanStatus.product.barcode}</span>
                    <span><strong>SKU:</strong> {scanStatus.product.sku || '—'}</span>
                    <span><strong>Price:</strong> {formatCurrency(scanStatus.product.sellingPricePaise, currency)}</span>
                    <span><strong>Quantity:</strong> {scanStatus.quantity ?? '—'}</span>
                    <span><strong>Available stock:</strong> {formatQuantity(scanStatus.product.currentStockMilli)} {scanStatus.product.unitShortName || 'pcs'}</span>
                    {scanStatus.quantity !== undefined && (
                      <span className="col-span-2"><strong>Line total:</strong> {formatCurrency(scanStatus.product.sellingPricePaise * scanStatus.quantity, currency)}</span>
                    )}
                  </div>
                </div>
              )}
              {scanStatus.kind === 'ready' && !scanStatus.code && (
                <p className="mb-0 mt-1 text-[11px]">No scanner response? Check the USB connection and configure its suffix to match the selector above.</p>
              )}
            </div>
          </Card>
          <Card className="pos-search-card p-3 flex flex-col gap-3 shadow-sm">
            <div className="pos-search-toolbar">
              <div className="pos-product-search">
                <Field label="Product / barcode (F3)" htmlFor="pos-product-search">
                  <input
                    ref={productSearchRef}
                    id="pos-product-search"
                    type="search"
                    className={inputClass}
                    value={productQuery}
                    onChange={(e) => {
                      setProductQuery(e.target.value);
                      setActiveSuggestionIndex(-1);
                    }}
                    onFocus={() => setProductSearchFocused(true)}
                    onBlur={() => {
                      setProductSearchFocused(false);
                      setActiveSuggestionIndex(-1);
                    }}
                    onKeyDown={handleBarcodeOrSearchEnter}
                    placeholder="Scan barcode or search name / SKU"
                    role="combobox"
                    aria-autocomplete="list"
                    aria-expanded={productSearchFocused || Boolean(productQuery.trim())}
                    aria-controls="pos-product-suggestions"
                    aria-activedescendant={
                      activeSuggestionIndex >= 0 && suggestedProducts[activeSuggestionIndex]
                        ? `pos-product-option-${suggestedProducts[activeSuggestionIndex].id}`
                        : undefined
                    }
                  />
                </Field>
                {(productSearchFocused || productQuery.trim()) && (
                  <div id="pos-product-suggestions" className="pos-product-suggestions">
                    <div className="flex items-center justify-between gap-3 border-b border-[#E5E7EB] px-3 py-2">
                      <h2 className="m-0 text-xs font-semibold text-[#111111]">
                        {productQuery.trim() ? 'Search results' : 'Products'}
                      </h2>
                      <span className="text-[11px] text-[#6B7280]">
                        {suggestedProducts.length} {suggestedProducts.length === 1 ? 'product' : 'products'}
                      </span>
                    </div>
                    {suggestedProducts.length > 0 ? (
                      <div id="pos-product-suggestions" role="listbox" className="max-h-56 overflow-y-auto">
                        {suggestedProducts.map((p, index) => (
                          <button
                            key={p.id}
                            id={`pos-product-option-${p.id}`}
                            ref={activeSuggestionIndex === index ? activeSuggestionRef : undefined}
                            type="button"
                            role="option"
                            aria-selected={activeSuggestionIndex === index}
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => {
                              addProductToCart(p);
                              setProductQuery('');
                              setActiveSuggestionIndex(-1);
                            }}
                            title={p.currentStockMilli <= 0 ? 'No stock available — completing this sale requires stock to be updated' : undefined}
                            aria-label={`Add ${p.name}, ${p.sku || 'no SKU'}, ${p.currentStockMilli <= 0 ? 'out of stock' : `${formatQuantity(p.currentStockMilli)} ${p.unitShortName || 'pcs'} available`}, ${formatCurrency(p.sellingPricePaise, currency)}`}
                            className={`flex w-full min-w-0 items-center justify-between gap-3 border-b border-[#E5E7EB] px-3 py-2 text-left text-xs transition-colors last:border-b-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#172033] ${
                              activeSuggestionIndex === index ? 'bg-[#E8EEF9]' : 'bg-white hover:bg-[#F8FAFC]'
                            }`}
                          >
                            <span className="flex min-w-0 items-center gap-2">
                              <Plus className="h-3.5 w-3.5 shrink-0 text-[#475569]" aria-hidden="true" />
                              <span className="min-w-0">
                                <span className="block truncate font-medium text-[#111111]">{p.name}</span>
                                <span className="mt-0.5 block truncate text-[11px] text-[#6B7280]">
                                  {p.sku || 'No SKU'} ·{' '}
                                  <span className={p.currentStockMilli <= 0 ? 'font-semibold text-[#B91C1C]' : ''}>
                                    {p.currentStockMilli <= 0 ? 'Out of stock' : `${formatQuantity(p.currentStockMilli)} ${p.unitShortName || 'pcs'} available`}
                                  </span>
                                </span>
                              </span>
                            </span>
                            <span className="shrink-0 font-semibold tabular-nums text-[#172033]">
                              {formatCurrency(p.sellingPricePaise, currency)}
                            </span>
                          </button>
                        ))}
                      </div>
                    ) : (
                      <div role="status" className="px-4 py-6 text-center text-xs text-[#64748B]">
                        <Search className="mx-auto mb-2 h-4 w-4" aria-hidden="true" />
                        {productQuery.trim()
                          ? 'No matching products. Check the name, SKU, or barcode and try again.'
                          : 'No products available.'}
                      </div>
                    )}
                  </div>
                )}
              </div>
              <Field label="Bill Title" htmlFor="pos-invoice-title">
                <select
                  id="pos-invoice-title"
                  className={inputClass}
                  value={invoiceTitle}
                  onChange={(e) => setInvoiceTitle(e.target.value as InvoiceTitle)}
                >
                  <option value="CASH BILL">CASH BILL</option>
                  <option value="RETAIL INVOICE">RETAIL INVOICE</option>
                  <option value="SALES INVOICE">SALES INVOICE</option>
                  <option value="TAX INVOICE">TAX INVOICE</option>
                  <option value="PROFORMA INVOICE">PROFORMA INVOICE</option>
                  <option value="ESTIMATE">ESTIMATE</option>
                </select>
              </Field>
              <Field label="Bill Date" htmlFor="pos-sale-date">
                <input
                  id="pos-sale-date"
                  type="date"
                  className={inputClass}
                  value={saleDate}
                  onChange={(e) => setSaleDate(e.target.value)}
                />
              </Field>
              <Field label="Print Format" htmlFor="pos-template">
                <select
                  id="pos-template"
                  className={inputClass}
                  value={selectedTemplateId}
                  onChange={(e) => setSelectedTemplateId(Number(e.target.value))}
                >
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.paperSize} — {t.name}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
          </Card>

          {/* Bill Line Items Table */}
          <Card className="pos-cart-card overflow-hidden p-0 shadow-sm">
            <div className="flex items-center justify-between gap-3 border-b border-[#E5E7EB] px-4 py-3">
              <div className="flex items-center gap-2">
                <ShoppingCart className="h-4 w-4 text-[#475569]" aria-hidden="true" />
                <div>
                  <h2 className="m-0 text-sm font-semibold text-[#111111]">Current bill</h2>
                  <p className="m-0 mt-0.5 text-xs text-[#6B7280]">
                    {cart.length} {cart.length === 1 ? 'line item' : 'line items'}
                  </p>
                </div>
              </div>
              <span className="text-sm font-semibold tabular-nums text-[#172033]">
                {formatCurrency(calculation.grandTotalPaise, currency)}
              </span>
            </div>
            <div tabIndex={0} role="region" aria-label="Invoice Line Items" className="pos-table-scroll table-wrapper overflow-auto rounded-none border-0">
            <table className="cfp-table pos-table">
              <caption className="visually-hidden">Current invoice line items</caption>
              <thead>
                <tr>
                  <th scope="col">Product</th>
                  <th scope="col">SKU</th>
                  {activeBusiness?.gstEnabled && <th scope="col">HSN / GST</th>}
                  <th scope="col">Qty</th>
                  <th scope="col">Unit</th>
                  <th scope="col">Rate (₹)</th>
                  <th scope="col">Discount</th>
                  <th scope="col" className="text-right">Amount (₹)</th>
                  <th scope="col" className="text-center">Action</th>
                </tr>
              </thead>
              <tbody>
                {cart.length === 0 ? (
                  <tr>
                    <td colSpan={activeBusiness?.gstEnabled ? 9 : 8} className="pos-empty-state text-center py-8 text-xs text-[#6B7280]">
                      No items in bill yet. Scan a barcode or select a product above.
                    </td>
                  </tr>
                ) : (
                  cart.map((line, idx) => {
                    const calc = calculation.lineResults[idx];
                    const availableStockMilli =
                      availableStockByProduct.get(line.productId) ?? line.availableStockMilli;
                    return (
                      <tr key={line.uid} className="pos-line-row">
                        <td>
                          <div className="pos-product-name font-medium text-[#111111]">{line.productName}</div>
                          <textarea
                            id={`pos-item-description-${line.uid}`}
                            aria-label={`Description for ${line.productName}`}
                            placeholder="Description (optional)"
                            className="pos-description-input mt-1 w-full rounded border border-[#E5E7EB] px-2 py-1 text-xs"
                            rows={2}
                            value={line.description}
                            onChange={(e) => {
                              const description = e.target.value;
                              setCart((prev) => prev.map((item) => item.uid === line.uid ? { ...item, description } : item));
                            }}
                          />
                          <div className="mt-1 text-[11px] text-[#6B7280]">Stock: {formatQuantity(availableStockMilli)} {line.unitName}</div>
                          {insufficientStockLines.some((item) => item.productId === line.productId) && (
                            <div className="text-[11px] font-medium text-[#B91C1C]" role="alert">
                              Only {formatQuantity(availableStockMilli)} {line.unitName} available
                            </div>
                          )}
                        </td>
                        <td className="pos-sku text-xs text-[#6B7280]">{line.sku || '—'}</td>
                        {activeBusiness?.gstEnabled && (
                          <td className="text-xs text-[#6B7280]">
                            {products.find((product) => product.id === line.productId)?.hsnSac || '—'}
                            <div>{((products.find((product) => product.id === line.productId)?.gstRateBasisPoints ?? 0) / 100).toFixed(2)}%</div>
                          </td>
                        )}
                        <td>
                          <input
                            type="text"
                            inputMode="decimal"
                            aria-label={`Quantity for ${line.productName}`}
                            aria-invalid={insufficientStockLines.some((item) => item.productId === line.productId)}
                            className={`pos-cell-input min-h-8 px-2 text-xs border rounded tabular-nums ${insufficientStockLines.some((item) => item.productId === line.productId) ? 'border-[#B91C1C] bg-[#FEF2F2]' : 'border-[#767676]'}`}
                            value={line.quantityStr}
                            onChange={(e) => {
                              const val = e.target.value;
                              setCart((prev) => prev.map((it) => (it.uid === line.uid ? { ...it, quantityStr: val } : it)));
                            }}
                          />
                        </td>
                        <td className="text-xs text-[#6B7280]">{line.unitName}</td>
                        <td>
                          <input
                            type="text"
                            inputMode="decimal"
                            aria-label={`Rate for ${line.productName}`}
                            disabled={!canChangePrice}
                            className="pos-cell-input min-h-8 px-2 text-xs border border-[#767676] rounded tabular-nums disabled:bg-[#F3F4F6]"
                            value={line.rateStr}
                            onChange={(e) => {
                              const val = e.target.value;
                              setCart((prev) => prev.map((it) => (it.uid === line.uid ? { ...it, rateStr: val } : it)));
                            }}
                          />
                        </td>
                        <td>
                          <div className="flex items-center gap-1">
                            <select
                              aria-label={`Discount type for ${line.productName}`}
                              className="pos-discount-type min-h-8 px-1 text-xs border border-[#767676] rounded bg-[#FFFFFF]"
                              value={line.discountType}
                              onChange={(e) => {
                                const dt = e.target.value as DiscountType;
                                setCart((prev) => prev.map((it) => (it.uid === line.uid ? { ...it, discountType: dt } : it)));
                              }}
                            >
                              <option value="none">None</option>
                              <option value="flat">₹</option>
                              <option value="percent">%</option>
                            </select>
                            {line.discountType !== 'none' && (
                              <input
                                type="text"
                                inputMode="decimal"
                                aria-label={`Discount value for ${line.productName}`}
                                className="pos-discount-value min-h-8 px-2 text-xs border border-[#767676] rounded tabular-nums"
                                value={line.discountInput}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setCart((prev) => prev.map((it) => (it.uid === line.uid ? { ...it, discountInput: val } : it)));
                                }}
                              />
                            )}
                          </div>
                        </td>
                        <td className="text-right font-semibold tabular-nums">
                          {formatCurrency(calc?.lineTotalPaise ?? 0, currency)}
                        </td>
                        <td className="text-center">
                          <button
                            type="button"
                            aria-label={`Remove ${line.productName}`}
                            onClick={() => setCart((prev) => prev.filter((it) => it.uid !== line.uid))}
                            className="p-1.5 text-[#6B7280] hover:text-[#991B1B] cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" aria-hidden="true" />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
            </div>
            <div className="pos-table-footer">
              <div><span>Total Items</span><strong>{cart.length}</strong></div>
              <div><span>Total Quantity</span><strong>{formatQuantity(cart.reduce((sum, line) => sum + toMilliUnits(line.quantityStr), 0))}</strong></div>
              <div><span>Subtotal</span><strong>{formatCurrency(calculation.subtotalPaise, currency)}</strong></div>
              <div><span>Item Discount</span><strong>{formatCurrency(calculation.itemDiscountTotalPaise, currency)}</strong></div>
            </div>
          </Card>
        </div>

        {/* Right Panel: Customer, Discounts, Totals & Payment */}
        <Card className="pos-payment-panel flex flex-col gap-3 border-[#D1D5DB] p-3 shadow-sm">
          <div className="pos-panel-heading">
            <div>
              <h2>Customer &amp; payment</h2>
              <p>Review details and complete this sale</p>
            </div>
            <span className="pos-panel-total">{formatCurrency(calculation.grandTotalPaise, currency)}</span>
          </div>

          <section className="pos-panel-section" aria-label="Customer information">
            <h3>Customer</h3>
            <div className="pos-field-grid">
              <Field label="Customer Search (F4)" htmlFor="pos-cust-filter">
                <input
                  id="pos-cust-filter"
                  type="search"
                  className={inputClass}
                  value={customerQuery}
                  onChange={(e) => setCustomerQuery(e.target.value)}
                  placeholder="Name, mobile, or code"
                />
              </Field>
              <Field label="Select Customer" htmlFor="pos-customer">
                <select
                  ref={customerSelectRef}
                  id="pos-customer"
                  className={inputClass}
                  value={selectedCustomerId}
                  onChange={(e) => setSelectedCustomerId(Number(e.target.value))}
                >
                  {filteredCustomers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} {c.phone ? `(${c.phone})` : ''} {c.customerCode ? `• ${c.customerCode}` : ''} {c.currentBalancePaise !== 0 ? `• Bal: ${formatCurrency(c.currentBalancePaise, currency)}` : ''}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            {selectedCustomer?.isWalkIn && (
              <div className="pos-field-grid mt-2">
                <Field label="Walk-in Name (Optional)" htmlFor="pos-walkin-name">
                  <input
                    id="pos-walkin-name"
                    className={inputClass}
                    value={customerNameOverride}
                    onChange={(e) => setCustomerNameOverride(e.target.value)}
                    placeholder="Customer name"
                  />
                </Field>
                <Field label="Phone (Optional)" htmlFor="pos-walkin-phone">
                  <input
                    id="pos-walkin-phone"
                    className={inputClass}
                    value={customerPhoneOverride}
                    onChange={(e) => setCustomerPhoneOverride(e.target.value)}
                    placeholder="Phone number"
                  />
                </Field>
              </div>
            )}
          </section>

          {selectedCustomer && !selectedCustomer.isWalkIn && (
            <div className="pos-customer-details p-2.5 border border-[#E5E7EB] rounded bg-[#F9FAFB] text-xs flex flex-col gap-1">
              <div className="flex justify-between gap-2">
                <span>Outstanding: <strong>{formatCurrency(selectedCustomer.currentBalancePaise, currency)}</strong></span>
                <span>Credit limit: <strong>{selectedCustomer.creditLimitPaise > 0 ? formatCurrency(selectedCustomer.creditLimitPaise, currency) : 'Unlimited'}</strong></span>
              </div>
              <div className="text-[#6B7280]">
                Billing address: {[selectedCustomer.billingAddress.line1, selectedCustomer.billingAddress.area, selectedCustomer.billingAddress.city, selectedCustomer.billingAddress.state, selectedCustomer.billingAddress.pincode].filter(Boolean).join(', ') || 'Not provided'}
              </div>
            </div>
          )}

          <section className="pos-panel-section" aria-label="Additional charges">
            <h3>Additional charges</h3>
            <div className="pos-field-grid">
              <Field label="Shipping (₹)" htmlFor="pos-shipping">
                <input id="pos-shipping" type="number" min="0" step="0.01" className={inputClass} value={shippingCharges} onChange={(e) => setShippingCharges(e.target.value)} />
              </Field>
              <Field label="Packaging (₹)" htmlFor="pos-packaging">
                <input id="pos-packaging" type="number" min="0" step="0.01" className={inputClass} value={packagingCharges} onChange={(e) => setPackagingCharges(e.target.value)} />
              </Field>
              <Field label="Other Charges (₹)" htmlFor="pos-other-charges">
                <input id="pos-other-charges" type="number" min="0" step="0.01" className={inputClass} value={otherCharges} onChange={(e) => setOtherCharges(e.target.value)} />
              </Field>
              <Field label="Overall Discount" htmlFor="pos-overall-discount-value">
                <div className="flex gap-1">
                  <select
                    aria-label="Overall discount type"
                    className="pos-overall-discount-type min-h-9.5 px-2 text-xs border border-[#767676] rounded bg-[#FFFFFF]"
                    value={overallDiscountType}
                    onChange={(e) => setOverallDiscountType(e.target.value as DiscountType)}
                  >
                    <option value="none">None</option>
                    <option value="flat">₹</option>
                    <option value="percent">%</option>
                  </select>
                  <input
                    id="pos-overall-discount-value"
                    type="text"
                    inputMode="decimal"
                    aria-label="Overall discount value"
                    disabled={overallDiscountType === 'none'}
                    className={inputClass}
                    value={overallDiscountInput}
                    onChange={(e) => setOverallDiscountInput(e.target.value)}
                  />
                </div>
              </Field>
              {activeBusiness?.gstEnabled && (
                <Field label="Charges GST (%)" htmlFor="pos-charges-gst">
                  <select id="pos-charges-gst" className={inputClass} value={additionalChargesGstRate} onChange={(e) => setAdditionalChargesGstRate(e.target.value)}>
                    <option value="0">0%</option>
                    <option value="5">5%</option>
                    <option value="12">12%</option>
                    <option value="18">18%</option>
                    <option value="28">28%</option>
                  </select>
                </Field>
              )}
            </div>
          </section>

          <section className="pos-panel-section pos-summary-section" aria-label="Billing summary">
            <h3>Billing summary</h3>
            <div className="flex flex-col gap-1.5 text-xs">
            <div className="flex justify-between">
              <span className="text-[#6B7280]">Subtotal</span>
              <span className="font-medium tabular-nums">{formatCurrency(calculation.subtotalPaise, currency)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#6B7280]">Item Discount</span>
              <span className="tabular-nums">−{formatCurrency(calculation.itemDiscountTotalPaise, currency)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#6B7280]">Overall Discount</span>
              <span className="tabular-nums">−{formatCurrency(calculation.overallDiscountPaise, currency)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#6B7280]">Shipping</span>
              <span className="tabular-nums">{formatCurrency(calculation.shippingChargesPaise, currency)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#6B7280]">Packaging</span>
              <span className="tabular-nums">{formatCurrency(calculation.packagingChargesPaise, currency)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-[#6B7280]">Other Charges</span>
              <span className="tabular-nums">{formatCurrency(calculation.otherChargesPaise, currency)}</span>
            </div>
            {activeBusiness?.gstEnabled && (
              <>
                <div className="flex justify-between">
                  <span className="text-[#6B7280]">Taxable Value</span>
                  <span className="tabular-nums">{formatCurrency(calculation.taxablePaise, currency)}</span>
                </div>
                {calculation.cgstPaise > 0 && <div className="flex justify-between"><span className="text-[#6B7280]">CGST</span><span className="tabular-nums">{formatCurrency(calculation.cgstPaise, currency)}</span></div>}
                {calculation.sgstPaise > 0 && <div className="flex justify-between"><span className="text-[#6B7280]">SGST</span><span className="tabular-nums">{formatCurrency(calculation.sgstPaise, currency)}</span></div>}
                {calculation.igstPaise > 0 && <div className="flex justify-between"><span className="text-[#6B7280]">IGST</span><span className="tabular-nums">{formatCurrency(calculation.igstPaise, currency)}</span></div>}
              </>
            )}

            <div className="flex items-center justify-between">
              <label className="flex items-center gap-1.5 text-[#6B7280] cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoRoundOff}
                  onChange={(e) => setAutoRoundOff(e.target.checked)}
                  className="accent-[#111111]"
                />
                Round Off
              </label>
              <span className="tabular-nums">
                {calculation.roundOffPaise >= 0 ? '+' : ''}
                {formatCurrency(calculation.roundOffPaise, currency)}
              </span>
            </div>

            <div className="flex justify-between items-baseline border-t border-[#E5E7EB] pt-2 mt-1">
              <span className="text-sm font-bold text-[#111111]">Grand Total</span>
              <span className="text-2xl font-bold text-[#111111] tabular-nums">
                {formatCurrency(calculation.grandTotalPaise, currency)}
              </span>
            </div>
            </div>
          </section>

          <section className="pos-panel-section" aria-label="Payment information">
            <h3>Payment</h3>

          <div className="grid grid-cols-2 gap-2.5">
            <Field label="Payment Method" htmlFor="pos-pay-method">
              <select
                id="pos-pay-method"
                className={inputClass}
                value={paymentMethod}
                onChange={(e) => {
                  const m = e.target.value as PaymentMethod;
                  setPaymentMethod(m);
                  if (m === 'credit') {
                    setPaidEditedManually(true);
                    setPaidInput('0');
                  } else {
                    setPaidEditedManually(false);
                  }
                }}
              >
                <option value="cash">Cash</option>
                <option value="upi">UPI</option>
                <option value="card">Card</option>
                <option value="bank_transfer">Bank Transfer</option>
                <option value="rtgs">RTGS</option>
                <option value="neft">NEFT</option>
                <option value="imps">IMPS</option>
                <option value="debit_card">Debit Card</option>
                <option value="credit_card">Credit Card</option>
                <option value="other">Other</option>
                <option value="credit">Credit Sale</option>
              </select>
            </Field>
            <Field label="Deposit Account" htmlFor="pos-account">
              <select
                id="pos-account"
                className={inputClass}
                disabled={paymentMethod === 'credit'}
                value={accountId}
                onChange={(e) => setAccountId(e.target.value ? Number(e.target.value) : '')}
              >
                <option value="">Auto by Method</option>
                {accounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </Field>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <Field label="Payment Reference" htmlFor="pos-payment-reference">
              <input id="pos-payment-reference" className={inputClass} value={paymentReference} onChange={(e) => setPaymentReference(e.target.value)} placeholder="UPI / transaction ID" />
            </Field>
            <Field label="Due Date (Optional)" htmlFor="pos-due-date">
              <input id="pos-due-date" type="date" className={inputClass} value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
            </Field>
          </div>

          <Field
            label="Paid / Tendered Amount"
            htmlFor="pos-paid-amount"
            hint={
              calculation.changeDuePaise > 0
                ? `Change to return: ${formatCurrency(calculation.changeDuePaise, currency)}`
                : calculation.balancePaise > 0
                  ? `Remaining Credit Balance: ${formatCurrency(calculation.balancePaise, currency)}`
                  : 'Full payment'
            }
          >
            <input
              id="pos-paid-amount"
              type="text"
              inputMode="decimal"
              disabled={paymentMethod === 'credit'}
              className={`${inputClass} font-semibold tabular-nums`}
              value={paymentMethod === 'credit' ? '0' : paidEditedManually ? paidInput : String(fromPaise(calculation.grandTotalPaise))}
              onChange={(e) => {
                setPaidEditedManually(true);
                setPaidInput(e.target.value);
              }}
            />
          </Field>
          <div className="pos-payment-status" aria-live="polite">
            <div><span>Balance Due</span><strong>{formatCurrency(calculation.balancePaise, currency)}</strong></div>
            <div><span>Change / Return</span><strong>{formatCurrency(calculation.changeDuePaise, currency)}</strong></div>
          </div>

          {activeReplacementSaleId !== null && (
            <Field label="Correction Reason (required)" htmlFor="pos-correction-reason" required>
              <textarea
                id="pos-correction-reason"
                rows={2}
                required
                className={inputClass}
                value={correctionReason}
                onChange={(e) => setCorrectionReason(e.target.value)}
                placeholder="Explain why this invoice is being corrected"
              />
            </Field>
          )}

          <Field label="Invoice Notes" htmlFor="pos-notes">
            <textarea
              id="pos-notes"
              rows={3}
              className={inputClass}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional delivery or bill notes"
            />
          </Field>

          <div className="pos-actions flex flex-col gap-2 pt-1">
            {insufficientStockLines.length > 0 && (
              <div role="alert" className="rounded border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B]">
                {insufficientStockLines.map((line) => (
                  <div key={line.productId}>
                    {line.productName}: {formatQuantity(availableStockByProduct.get(line.productId) ?? line.availableStockMilli)} {line.unitName} available; reduce the bill quantity or update stock.
                  </div>
                ))}
              </div>
            )}
            <Button size="lg" disabled={submitting || loadingDraft || cart.length === 0 || insufficientStockLines.length > 0 || (activeReplacementSaleId !== null && !correctionReason.trim())} onClick={() => submitSale('completed')} className="w-full">
              {loadingDraft ? 'Loading Invoice...' : submitting ? 'Saving Bill...' : activeReplacementSaleId !== null ? `Complete Correction (F9) • ${formatCurrency(calculation.grandTotalPaise, currency)}` : `${activeDraftSaleId ? 'Save & Complete Draft' : 'Complete Sale'} (F9) • ${formatCurrency(calculation.grandTotalPaise, currency)}`}
            </Button>
            {activeReplacementSaleId === null && (
              <Button variant="secondary" disabled={submitting || loadingDraft || cart.length === 0} onClick={() => submitSale('draft')} className="w-full">
                {activeDraftSaleId ? 'Update Draft' : 'Save as Draft'} (Ctrl+S)
              </Button>
            )}
          </div>
          </section>
        </Card>
      </div>

      {/* Held Bills Dialog */}
      <ModalDialog open={heldModalOpen} onClose={() => setHeldModalOpen(false)} title="Held Bills Queue">
        {heldBills.length === 0 ? (
          <p className="text-xs text-[#6B7280] m-0">No bills are currently on hold.</p>
        ) : (
          <div className="flex flex-col gap-2">
            {heldBills.map((hb) => (
              <div key={hb.id} className="p-3 border border-[#E5E7EB] rounded flex items-center justify-between gap-3">
                <div className="text-xs">
                  <div className="font-semibold text-[#111111]">
                    {hb.hold_number} — {hb.label}
                  </div>
                  <div className="text-[#6B7280]">Customer: {hb.customer_name}</div>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" onClick={() => resumeHeldBill(hb)}>
                    <PlayCircle className="w-3.5 h-3.5" aria-hidden="true" /> Resume
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={async () => {
                      await api.deleteHeldBill(hb.id);
                      await loadReferenceData();
                    }}
                  >
                    Discard
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </ModalDialog>
    </div>
  );
}
