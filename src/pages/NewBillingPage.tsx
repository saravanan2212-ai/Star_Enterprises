import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Download,
  Plus,
  Printer,
  Save,
  Search,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { CylinderNumberInput } from '../components/CylinderNumberInput';
import { FormInput, FormSelect, FormTextarea } from '../components/FormInput';
import { InvoicePreview } from '../components/InvoicePreview';
import { ConfirmDialog, Modal } from '../components/Modal';
import { useErp } from '../context/ErpContext';
import {
  getCustomerPreviousPendingBeforeInvoice,
  getNextBillNumber,
  validateInvoiceDraft,
} from '../services/erpService';
import { calculateGstBreakup, GST_RATE_PRESETS } from '../services/gstUtils';
import {
  CYLINDER_SIZES,
  type Customer,
  type CylinderSizeCode,
  type CylinderType,
  type GstMode,
  type Invoice,
  type PaymentMode,
} from '../types';
import {
  formatCurrency,
  formatTypeAndSizeKey,
  getTodayISO,
  makePriceKey,
  round2,
} from '../utils/formatters';

interface OutLineDraft {
  id: string;
  cylinderType: CylinderType;
  cylinderSize: CylinderSizeCode;
  quantity: number;
  pricePerCylinder: number;
  cylinderNumbers: string[];
}

interface InLineDraft {
  id: string;
  cylinderType: CylinderType;
  cylinderSize: CylinderSizeCode;
  quantity: number;
  cylinderNumbers: string[];
}

const BILL_DRAFT_STORAGE_KEY = 'star_enterprises_new_bill_draft_v1';

const STEPS = [
  { num: 1, title: 'Select Customer' },
  { num: 2, title: 'Cylinder Details' },
  { num: 3, title: 'Charges' },
  { num: 4, title: 'Payment' },
  { num: 5, title: 'Review & Save' },
];

export const NewBillingPage: React.FC = () => {
  const {
    state,
    addCustomerAction,
    createInvoiceAction,
    getCustomerPendingMap,
  } = useErp();
  const [searchParams] = useSearchParams();

  const savedDraft = useMemo(() => {
    try {
      const raw = window.sessionStorage.getItem(BILL_DRAFT_STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }, []);

  const [step, setStep] = useState<number>(() => savedDraft?.step || 1);

  // Step 1: Customer
  const [customerQuery, setCustomerQuery] = useState<string>(savedDraft?.customerQuery || '');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>(
    savedDraft?.selectedCustomerId || ''
  );
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [quickCustError, setQuickCustError] = useState('');
  const [quickCust, setQuickCust] = useState<{
    name: string;
    mobile: string;
    address: string;
  }>({
    name: '',
    mobile: '',
    address: '',
  });

  // Step 2: Cylinders OUT / IN
  const defaultType: CylinderType = state.settings.cylinderTypes[0] || 'Oxygen';
  const defaultSize: CylinderSizeCode = 'B';
  const defaultPrice =
    state.settings.defaultPrices[makePriceKey(defaultType, defaultSize)] || 650;

  const [outLines, setOutLines] = useState<OutLineDraft[]>(() =>
    Array.isArray(savedDraft?.outLines) && savedDraft.outLines.length > 0
      ? savedDraft.outLines
      : [
          {
            id: 'out-initial',
            cylinderType: defaultType,
            cylinderSize: defaultSize,
            quantity: 1,
            pricePerCylinder: defaultPrice,
            cylinderNumbers: [],
          },
        ]
  );
  const [inLines, setInLines] = useState<InLineDraft[]>(() =>
    Array.isArray(savedDraft?.inLines) ? savedDraft.inLines : []
  );

  // Step 3: Charges
  const [billDate, setBillDate] = useState<string>(savedDraft?.billDate || getTodayISO());
  const [transportFee, setTransportFee] = useState<number>(
    typeof savedDraft?.transportFee === 'number'
      ? savedDraft.transportFee
      : state.settings.defaultTransportFee
  );
  const [discount, setDiscount] = useState<number>(savedDraft?.discount || 0);
  const [gstEnabled, setGstEnabled] = useState<boolean>(
    typeof savedDraft?.gstEnabled === 'boolean'
      ? savedDraft.gstEnabled
      : state.settings.gstDefaultEnabled
  );
  const [gstRate, setGstRate] = useState<number>(
    typeof savedDraft?.gstRate === 'number' ? savedDraft.gstRate : state.settings.defaultGstRate
  );
  const [gstMode, setGstMode] = useState<GstMode>(
    savedDraft?.gstMode || state.settings.defaultGstMode
  );
  const [notes, setNotes] = useState<string>(savedDraft?.notes || '');
  const [showAuthorizedSignature, setShowAuthorizedSignature] = useState<boolean>(
    Boolean(savedDraft?.showAuthorizedSignature)
  );

  // Step 4: Payment
  const [paymentMode, setPaymentMode] = useState<PaymentMode>(savedDraft?.paymentMode || 'Cash');
  const [amountPaid, setAmountPaid] = useState<number>(savedDraft?.amountPaid || 0);
  const [paymentReference, setPaymentReference] = useState<string>(
    savedDraft?.paymentReference || ''
  );

  // Step 5: Review & Save
  const [submitError, setSubmitError] = useState('');
  const [savedInvoice, setSavedInvoice] = useState<Invoice | null>(null);
  const [confirmSaveOpen, setConfirmSaveOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);

  // Persist unsaved form data in sessionStorage
  useEffect(() => {
    if (savedInvoice) return;
    try {
      window.sessionStorage.setItem(
        BILL_DRAFT_STORAGE_KEY,
        JSON.stringify({
          step,
          customerQuery,
          selectedCustomerId,
          outLines,
          inLines,
          billDate,
          transportFee,
          discount,
          gstEnabled,
          gstRate,
          gstMode,
          notes,
          showAuthorizedSignature,
          paymentMode,
          amountPaid,
          paymentReference,
        })
      );
    } catch {
      // ignore storage quota errors
    }
  }, [
    savedInvoice,
    step,
    customerQuery,
    selectedCustomerId,
    outLines,
    inLines,
    billDate,
    transportFee,
    discount,
    gstEnabled,
    gstRate,
    gstMode,
    notes,
    showAuthorizedSignature,
    paymentMode,
    amountPaid,
    paymentReference,
  ]);

  useEffect(() => {
    const preselected = searchParams.get('customerId');
    if (preselected) {
      const found = state.customers.find((c) => c.id === preselected);
      if (found) {
        setSelectedCustomerId(found.id);
        setCustomerQuery(found.name);
        if (found.state && found.state.toLowerCase() !== state.settings.stateName.toLowerCase()) {
          setGstMode('Inter-State (IGST)');
        }
      }
    }
  }, [searchParams, state.customers, state.settings.stateName]);

  const selectedCustomer: Customer | undefined = useMemo(
    () => state.customers.find((c) => c.id === selectedCustomerId),
    [state.customers, selectedCustomerId]
  );

  const matchingCustomers = useMemo(() => {
    const q = customerQuery.trim().toLowerCase();
    const activeCustomers = state.customers.filter((c) => !c.archived);
    if (!q) return activeCustomers;
    return activeCustomers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.id.toLowerCase().includes(q) ||
        c.mobile.toLowerCase().includes(q)
    );
  }, [state.customers, customerQuery]);

  const pendingMap = useMemo(() => {
    if (!selectedCustomer) return {};
    return getCustomerPendingMap(selectedCustomer.id);
  }, [selectedCustomer, getCustomerPendingMap]);

  const totalPreviousPending = useMemo(
    () => Object.values(pendingMap).reduce((s, n) => s + n, 0),
    [pendingMap]
  );

  const nextBillNumber = useMemo(
    () => getNextBillNumber(state.invoices, state.settings.invoicePrefix),
    [state.invoices, state.settings.invoicePrefix]
  );

  const selectCustomer = (c: Customer) => {
    setSelectedCustomerId(c.id);
    setCustomerQuery(c.name);
    if (c.state && c.state.toLowerCase() !== state.settings.stateName.toLowerCase()) {
      setGstMode('Inter-State (IGST)');
    } else {
      setGstMode('Intra-State (CGST + SGST)');
    }
  };

  const handleQuickAddCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    setQuickCustError('');
    const res = await addCustomerAction({
      ...quickCust,
      state: state.settings.stateName,
      notes: 'Added during billing',
    });
    if (!res.ok) {
      setQuickCustError(res.error);
      return;
    }
    selectCustomer(res.data);
    setQuickAddOpen(false);
  };

  // Totals calculation
  const subtotal = useMemo(
    () => round2(outLines.reduce((sum, l) => sum + l.quantity * l.pricePerCylinder, 0)),
    [outLines]
  );
  const gstBreakup = useMemo(
    () =>
      calculateGstBreakup({
        subtotal,
        transportFee,
        otherCharges: 0,
        discount,
        gstEnabled,
        gstRate,
        gstMode,
      }),
    [subtotal, transportFee, discount, gstEnabled, gstRate, gstMode]
  );
  const { cgstAmount, sgstAmount, igstAmount, totalGstAmount, grandTotal } = gstBreakup;

  const effectivePaid =
    paymentMode === 'Cash' || paymentMode === 'UPI'
      ? grandTotal
      : paymentMode === 'Credit'
      ? 0
      : round2(Math.min(grandTotal, Math.max(0, amountPaid)));
  const balanceDue = round2(Math.max(0, grandTotal - effectivePaid));

  // Empty cylinder balance calculation
  const emptyBalancePreview = useMemo(() => {
    const keys = new Set<string>([
      ...Object.keys(pendingMap).filter((k) => pendingMap[k] > 0),
      ...outLines.map((l) => makePriceKey(l.cylinderType, l.cylinderSize)),
      ...inLines.map((l) => makePriceKey(l.cylinderType, l.cylinderSize)),
    ]);

    return Array.from(keys).map((key) => {
      const [typeStr, sizeStr] = key.split('::');
      const cylinderSize = sizeStr as CylinderSizeCode;
      const prev = pendingMap[key] || 0;
      const outQty = outLines
        .filter((l) => l.cylinderType === typeStr && l.cylinderSize === cylinderSize)
        .reduce((s, l) => s + l.quantity, 0);
      const inQty = inLines
        .filter((l) => l.cylinderType === typeStr && l.cylinderSize === cylinderSize)
        .reduce((s, l) => s + l.quantity, 0);
      return {
        cylinderType: typeStr,
        cylinderSize,
        previousPending: prev,
        fullOutQty: outQty,
        emptyInQty: inQty,
        currentPending: Math.max(0, prev + outQty - inQty),
      };
    });
  }, [pendingMap, outLines, inLines]);

  const draftObject = useMemo(
    () => ({
      billDate,
      customerId: selectedCustomerId,
      outLines: outLines.map((l) => ({
        cylinderType: l.cylinderType,
        cylinderSize: l.cylinderSize,
        quantity: l.quantity,
        pricePerCylinder: l.pricePerCylinder,
        cylinderNumbers: l.cylinderNumbers,
      })),
      inLines: inLines.map((l) => ({
        cylinderType: l.cylinderType,
        cylinderSize: l.cylinderSize,
        quantity: l.quantity,
        cylinderNumbers: l.cylinderNumbers,
      })),
      transportFee,
      otherCharges: 0,
      discount,
      gstEnabled,
      gstRate,
      gstMode,
      paymentMode,
      amountPaid: effectivePaid,
      paymentReference,
      notes,
      showAuthorizedSignature,
    }),
    [
      billDate,
      selectedCustomerId,
      outLines,
      inLines,
      transportFee,
      discount,
      gstEnabled,
      gstRate,
      gstMode,
      paymentMode,
      effectivePaid,
      paymentReference,
      notes,
      showAuthorizedSignature,
    ]
  );

  const validation = useMemo(
    () => validateInvoiceDraft(state, draftObject),
    [state, draftObject]
  );

  // Build unsaved preview object for Step 5 before clicking Save Bill
  const previewInvoice: Invoice = useMemo(() => {
    const cust = selectedCustomer || {
      id: '-',
      name: 'Customer Not Selected',
      mobile: '-',
      address: '-',
      type: 'Domestic' as const,
    };
    const totalPrev = emptyBalancePreview.reduce((s, b) => s + b.previousPending, 0);
    const totalCurr = emptyBalancePreview.reduce((s, b) => s + b.currentPending, 0);
    return {
      id: 'PREVIEW',
      billNumber: nextBillNumber,
      billDate,
      createdAt: `${billDate}T12:00:00`,
      customerId: cust.id,
      customerName: cust.name,
      customerMobile: cust.mobile,
      customerAddress: cust.address,
      customerType: cust.type,
      outLines: outLines.map((l, idx) => ({
        id: `prev-out-${idx}`,
        cylinderType: l.cylinderType,
        cylinderSize: l.cylinderSize,
        quantity: l.quantity,
        pricePerCylinder: l.pricePerCylinder,
        cylinderNumbers: l.cylinderNumbers,
        lineTotal: round2(l.quantity * l.pricePerCylinder),
      })),
      inLines: inLines.map((l, idx) => ({
        id: `prev-in-${idx}`,
        cylinderType: l.cylinderType,
        cylinderSize: l.cylinderSize,
        quantity: l.quantity,
        cylinderNumbers: l.cylinderNumbers,
      })),
      allOutCylinderNumbers: outLines.flatMap((l) => l.cylinderNumbers),
      allInCylinderNumbers: inLines.flatMap((l) => l.cylinderNumbers),
      emptyBalances: emptyBalancePreview,
      totalPreviousPendingEmpty: totalPrev,
      totalCurrentPendingEmpty: totalCurr,
      subtotal,
      transportFee,
      otherCharges: 0,
      discount,
      gstEnabled,
      gstRate: gstEnabled ? gstRate : 0,
      gstMode,
      cgstAmount,
      sgstAmount,
      igstAmount,
      totalGstAmount,
      grandTotal,
      amountPaid: effectivePaid,
      balanceDue,
      paymentMode,
      paymentStatus:
        balanceDue === 0
          ? 'Paid'
          : effectivePaid > 0
          ? 'Partially Paid'
          : 'Unpaid / Credit',
      status: 'Posted',
      notes,
      showAuthorizedSignature,
      createdBy: 'Staff',
    };
  }, [
    selectedCustomer,
    nextBillNumber,
    billDate,
    outLines,
    inLines,
    emptyBalancePreview,
    subtotal,
    transportFee,
    discount,
    gstEnabled,
    gstRate,
    gstMode,
    cgstAmount,
    sgstAmount,
    igstAmount,
    totalGstAmount,
    grandTotal,
    effectivePaid,
    balanceDue,
    paymentMode,
    notes,
    showAuthorizedSignature,
  ]);

  const handleSaveBill = async () => {
    if (isSaving) return;
    setIsSaving(true);
    setSubmitError('');
    try {
      const res = await createInvoiceAction(draftObject);
      if (!res.ok) {
        setSubmitError(res.error);
        setConfirmSaveOpen(false);
        return;
      }
      setSavedInvoice(res.data);
      setConfirmSaveOpen(false);
      try {
        window.sessionStorage.removeItem(BILL_DRAFT_STORAGE_KEY);
      } catch {
        // ignore
      }
    } finally {
      setIsSaving(false);
    }
  };

  const resetForNextBill = () => {
    try {
      window.sessionStorage.removeItem(BILL_DRAFT_STORAGE_KEY);
    } catch {
      // ignore
    }
    setSavedInvoice(null);
    setStep(1);
    setSelectedCustomerId('');
    setCustomerQuery('');
    setOutLines([
      {
        id: `out-${Date.now()}`,
        cylinderType: defaultType,
        cylinderSize: defaultSize,
        quantity: 1,
        pricePerCylinder: defaultPrice,
        cylinderNumbers: [],
      },
    ]);
    setInLines([]);
    setTransportFee(state.settings.defaultTransportFee);
    setDiscount(0);
    setPaymentMode('Cash');
    setAmountPaid(0);
    setPaymentReference('');
    setNotes('');
    setShowAuthorizedSignature(false);
    setSubmitError('');
  };

  const activePreviewInvoice = savedInvoice || previewInvoice;
  const previousPendingCredit = useMemo(
    () => getCustomerPreviousPendingBeforeInvoice(state, activePreviewInvoice),
    [state, activePreviewInvoice]
  );

  const canGoStep2 = Boolean(selectedCustomer);

  return (
    <div className="space-y-6 max-w-5xl mx-auto print:space-y-0 print:max-w-none">
      {/* Stepper Header */}
      <div className="bg-slate-50 border border-slate-200 rounded-2xl p-2.5 sm:p-4 no-print">
        <div className="grid grid-cols-5 gap-1.5 sm:gap-2">
          {STEPS.map((s) => {
            const isCurrent = step === s.num;
            const isDone = savedInvoice ? true : step > s.num;
            return (
              <button
                key={s.num}
                type="button"
                disabled={Boolean(savedInvoice)}
                onClick={() => {
                  if (s.num === 1 || selectedCustomer) setStep(s.num);
                }}
                className={`flex flex-col sm:flex-row items-center justify-center sm:justify-start gap-1 sm:gap-2 px-1.5 sm:px-3 py-2 sm:py-2.5 rounded-xl text-center sm:text-left transition-colors ${
                  isCurrent
                    ? 'bg-[#0F2744] text-white shadow-xs'
                    : isDone
                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                    : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-100'
                }`}
              >
                <span
                  className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                    isCurrent
                      ? 'bg-white text-[#0F2744]'
                      : isDone
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-200 text-slate-700'
                  }`}
                >
                  {isDone && !isCurrent ? <Check className="w-3.5 h-3.5" /> : s.num}
                </span>
                <span className="text-[11px] sm:text-xs font-semibold leading-tight truncate max-w-full">
                  {s.title}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* STEP 1: CUSTOMER */}
      {step === 1 && !savedInvoice && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-[#0F2744]">Step 1: Select Customer</h2>
              <p className="text-sm text-slate-500">
                Search an existing customer by name or mobile number, or add a new customer.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setQuickCustError('');
                setQuickCust({
                  name: customerQuery,
                  mobile: '',
                  address: '',
                });
                setQuickAddOpen(true);
              }}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-[#0F2744] border border-blue-200 text-sm font-semibold"
            >
              <UserPlus className="w-4 h-4" />
              Add New Customer
            </button>
          </div>

          <div className="relative">
            <Search className="w-5 h-5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={customerQuery}
              onChange={(e) => {
                setCustomerQuery(e.target.value);
                if (selectedCustomer && e.target.value !== selectedCustomer.name) {
                  setSelectedCustomerId('');
                }
              }}
              placeholder="Type customer name or mobile number..."
              className="w-full pl-11 pr-4 py-3 text-base bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
          </div>

          {/* Matching Customer List */}
          {!selectedCustomer && (
            <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 max-h-72 overflow-y-auto">
              {matchingCustomers.length === 0 ? (
                <div className="p-5 text-center text-sm text-slate-500">
                  No matching customer found. Click <strong>Add New Customer</strong> above.
                </div>
              ) : (
                matchingCustomers.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => selectCustomer(c)}
                    className="w-full text-left px-4 py-3.5 hover:bg-blue-50/70 flex items-center justify-between gap-3"
                  >
                    <div>
                      <div className="text-base font-bold text-slate-900">
                        {c.name}{' '}
                        <span className="text-xs font-mono text-blue-700">({c.id})</span>
                      </div>
                      <div className="text-sm text-slate-600">
                        {c.mobile} {c.address ? `• ${c.address}` : ''}
                      </div>
                    </div>
                  </button>
                ))
              )}
            </div>
          )}

          {/* Selected Customer Card */}
          {selectedCustomer && (
            <div className="p-5 rounded-xl bg-slate-50 border-2 border-[#0F2744]/20 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="text-xs font-bold uppercase text-slate-500">
                    Selected Customer
                  </div>
                  <div className="text-lg font-extrabold text-[#0F2744]">
                    {selectedCustomer.name}
                  </div>
                  <div className="text-sm text-slate-700 mt-1">
                    Customer ID:{' '}
                    <span className="font-mono font-bold text-blue-700">
                      {selectedCustomer.id}
                    </span>{' '}
                    • Mobile:{' '}
                    <span className="font-mono font-semibold">{selectedCustomer.mobile}</span>
                  </div>
                  <div className="text-sm text-slate-600 mt-0.5">{selectedCustomer.address}</div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedCustomerId('');
                      setCustomerQuery('');
                    }}
                    className="text-xs font-semibold text-blue-700 hover:underline ml-2"
                  >
                    Change
                  </button>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-semibold text-slate-700">
                  Previous Empty Cylinder Pending Balance:
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  {totalPreviousPending === 0 ? (
                    <span className="px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 text-sm font-bold">
                      0 Pending
                    </span>
                  ) : (
                    <>
                      <span className="px-3 py-1 rounded-full bg-amber-100 text-amber-800 text-sm font-bold">
                        {totalPreviousPending} Empty Pending
                      </span>
                      {Object.entries(pendingMap)
                        .filter(([, q]) => q > 0)
                        .map(([k, q]) => (
                          <span
                            key={k}
                            className="text-xs font-semibold text-slate-600 bg-white px-2.5 py-1 rounded-full border border-slate-200"
                          >
                            {formatTypeAndSizeKey(k)}: {q}
                          </span>
                        ))}
                    </>
                  )}
                </div>
              </div>
            </div>
          )}

          <div className="sticky bottom-[62px] lg:static z-20 bg-white/95 backdrop-blur py-3 border-t border-slate-200 sm:border-t-0 sm:py-0 sm:bg-transparent flex justify-end">
            <button
              type="button"
              disabled={!canGoStep2}
              onClick={() => setStep(2)}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-6 py-3 min-h-[44px] rounded-xl bg-[#0F2744] hover:bg-blue-800 text-white text-base font-semibold disabled:opacity-40 transition-colors"
            >
              Next: Cylinder Details
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* STEP 2: CYLINDER DETAILS (OUT & IN) */}
      {step === 2 && !savedInvoice && (
        <div className="space-y-6">
          {/* Legend Banner */}
          <div className="bg-blue-50 border border-blue-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-sm">
            <span>
              <strong className="text-[#0F2744]">OUT</strong> = Full cylinder given to customer
            </span>
            <span>
              <strong className="text-emerald-800">IN</strong> = Empty cylinder received from
              customer
            </span>
          </div>

          {/* FULL CYLINDER OUT */}
          <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-4 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-[#0F2744]">
                  FULL CYLINDER OUT (Given to Customer)
                </h2>
                <p className="text-sm text-slate-500">
                  Manually enter the engraved cylinder numbers given to {selectedCustomer?.name}.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setOutLines((prev) => [
                    ...prev,
                    {
                      id: `out-${Date.now()}-${prev.length}`,
                      cylinderType: defaultType,
                      cylinderSize: defaultSize,
                      quantity: 1,
                      pricePerCylinder:
                        state.settings.defaultPrices[makePriceKey(defaultType, defaultSize)] || 0,
                      cylinderNumbers: [],
                    },
                  ])
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-semibold text-[#0F2744] bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-xl"
              >
                <Plus className="w-4 h-4" />
                Add Another Type / Size
              </button>
            </div>

            {outLines.length === 0 ? (
              <p className="text-sm text-slate-500 italic">
                No Full OUT cylinders added (Empty Return only bill).
              </p>
            ) : (
              <div className="space-y-4">
                {outLines.map((line, index) => {
                  const suggestions = state.cylinders.filter(
                    (c) =>
                      c.status === 'Full – Available' &&
                      c.type === line.cylinderType &&
                      c.cylinderSize === line.cylinderSize
                  );
                  return (
                    <div
                      key={line.id}
                      className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-4"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-bold text-[#0F2744]">
                          Full OUT Item #{index + 1}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setOutLines((prev) => prev.filter((item) => item.id !== line.id))
                          }
                          className="text-xs font-semibold text-rose-600 hover:text-rose-800 inline-flex items-center gap-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Remove
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                        <FormSelect
                          label="Cylinder Type"
                          required
                          value={line.cylinderType}
                          onChange={(e) => {
                            const nextType = e.target.value;
                            const nextPrice =
                              state.settings.defaultPrices[
                                makePriceKey(nextType, line.cylinderSize)
                              ] ?? line.pricePerCylinder;
                            setOutLines((prev) =>
                              prev.map((l) =>
                                l.id === line.id
                                  ? { ...l, cylinderType: nextType, pricePerCylinder: nextPrice }
                                  : l
                              )
                            );
                          }}
                        >
                          {state.settings.cylinderTypes.map((t) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                        </FormSelect>

                        <FormSelect
                          label="Cylinder Size"
                          required
                          value={line.cylinderSize}
                          onChange={(e) => {
                            const nextSize = e.target.value as CylinderSizeCode;
                            const nextPrice =
                              state.settings.defaultPrices[
                                makePriceKey(line.cylinderType, nextSize)
                              ] ?? line.pricePerCylinder;
                            setOutLines((prev) =>
                              prev.map((l) =>
                                l.id === line.id
                                  ? { ...l, cylinderSize: nextSize, pricePerCylinder: nextPrice }
                                  : l
                              )
                            );
                          }}
                        >
                          {CYLINDER_SIZES.map((sz) => (
                            <option key={sz.code} value={sz.code}>
                              {sz.label}
                            </option>
                          ))}
                        </FormSelect>

                        <FormInput
                          label="Quantity"
                          type="number"
                          allowDecimal={false}
                          min={1}
                          emptyBehavior="preserve-empty"
                          value={line.quantity}
                          placeholder="1"
                          onValueChange={(num) =>
                            setOutLines((prev) =>
                              prev.map((l) => (l.id === line.id ? { ...l, quantity: num } : l))
                            )
                          }
                        />

                        <FormInput
                          label="Price per Cylinder (₹)"
                          type="number"
                          min={0}
                          step="0.01"
                          emptyBehavior="preserve-empty"
                          value={line.pricePerCylinder}
                          placeholder="0"
                          onValueChange={(num) =>
                            setOutLines((prev) =>
                              prev.map((l) =>
                                l.id === line.id ? { ...l, pricePerCylinder: num } : l
                              )
                            )
                          }
                        />
                      </div>

                      <CylinderNumberInput
                        label="OUT Cylinder Numbers (Manual Entry)"
                        mode="OUT"
                        values={line.cylinderNumbers}
                        expectedQuantity={line.quantity}
                        cylinderType={line.cylinderType}
                        cylinderSize={line.cylinderSize}
                        allCylinders={state.cylinders}
                        suggestions={suggestions}
                        onChange={(nums) =>
                          setOutLines((prev) =>
                            prev.map((l) =>
                              l.id === line.id ? { ...l, cylinderNumbers: nums } : l
                            )
                          )
                        }
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* EMPTY CYLINDER IN */}
          <div className="bg-white border border-emerald-200 rounded-2xl p-6 space-y-4 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-emerald-800">
                  EMPTY CYLINDER IN (Received from Customer)
                </h2>
                <p className="text-sm text-slate-600">
                  Enter the empty cylinder numbers returned by {selectedCustomer?.name}.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  setInLines((prev) => [
                    ...prev,
                    {
                      id: `in-${Date.now()}-${prev.length}`,
                      cylinderType: defaultType,
                      cylinderSize: defaultSize,
                      quantity: 1,
                      cylinderNumbers: [],
                    },
                  ])
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-sm font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-xl"
              >
                <Plus className="w-4 h-4" />
                Add Empty Return
              </button>
            </div>

            {inLines.length === 0 ? (
              <p className="text-sm text-slate-500 italic">
                No empty cylinders returned right now. Click <strong>Add Empty Return</strong> if
                customer returned empty cylinders.
              </p>
            ) : (
              <div className="space-y-4">
                {inLines.map((line, index) => {
                  const issuedSuggestions = state.cylinders.filter(
                    (c) =>
                      c.status === 'Full – Issued to Customer' &&
                      c.currentCustomerId === selectedCustomerId &&
                      c.type === line.cylinderType &&
                      c.cylinderSize === line.cylinderSize
                  );
                  return (
                    <div
                      key={line.id}
                      className="p-4 rounded-xl bg-emerald-50/40 border border-emerald-200 space-y-4"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-bold text-emerald-900">
                          Empty IN Item #{index + 1}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setInLines((prev) => prev.filter((item) => item.id !== line.id))
                          }
                          className="text-xs font-semibold text-rose-600 hover:text-rose-800 inline-flex items-center gap-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Remove
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <FormSelect
                          label="Cylinder Type"
                          required
                          value={line.cylinderType}
                          onChange={(e) =>
                            setInLines((prev) =>
                              prev.map((l) =>
                                l.id === line.id ? { ...l, cylinderType: e.target.value } : l
                              )
                            )
                          }
                        >
                          {state.settings.cylinderTypes.map((t) => (
                            <option key={t} value={t}>
                              {t}
                            </option>
                          ))}
                        </FormSelect>

                        <FormSelect
                          label="Cylinder Size"
                          required
                          value={line.cylinderSize}
                          onChange={(e) =>
                            setInLines((prev) =>
                              prev.map((l) =>
                                l.id === line.id
                                  ? { ...l, cylinderSize: e.target.value as CylinderSizeCode }
                                  : l
                              )
                            )
                          }
                        >
                          {CYLINDER_SIZES.map((sz) => (
                            <option key={sz.code} value={sz.code}>
                              {sz.label}
                            </option>
                          ))}
                        </FormSelect>

                        <FormInput
                          label="Returned Quantity"
                          type="number"
                          allowDecimal={false}
                          min={1}
                          emptyBehavior="preserve-empty"
                          value={line.quantity}
                          placeholder="1"
                          onValueChange={(num) =>
                            setInLines((prev) =>
                              prev.map((l) => (l.id === line.id ? { ...l, quantity: num } : l))
                            )
                          }
                        />
                      </div>

                      <CylinderNumberInput
                        label="IN Cylinder Numbers (Manual Entry)"
                        mode="IN"
                        values={line.cylinderNumbers}
                        expectedQuantity={line.quantity}
                        cylinderType={line.cylinderType}
                        cylinderSize={line.cylinderSize}
                        allCylinders={state.cylinders}
                        selectedCustomerId={selectedCustomerId}
                        suggestions={issuedSuggestions}
                        placeholder="Enter returned cylinder number..."
                        onChange={(nums) =>
                          setInLines((prev) =>
                            prev.map((l) =>
                              l.id === line.id ? { ...l, cylinderNumbers: nums } : l
                            )
                          )
                        }
                      />
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {!validation.valid && (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-2.5 text-sm text-amber-900">
              <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <strong>Check Cylinder Entry:</strong> {validation.error}
              </div>
            </div>
          )}

          <div className="sticky bottom-[62px] lg:static z-20 bg-white/95 backdrop-blur py-3 border-t border-slate-200 sm:border-t-0 sm:py-0 sm:bg-transparent flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setStep(1)}
              className="inline-flex items-center justify-center gap-2 px-4 sm:px-5 py-3 min-h-[44px] rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold"
            >
              <ArrowLeft className="w-4 h-4" />
              Back
            </button>
            <button
              type="button"
              disabled={!validation.valid}
              onClick={() => setStep(3)}
              className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-6 py-3 min-h-[44px] rounded-xl bg-[#0F2744] hover:bg-blue-800 text-white text-sm sm:text-base font-semibold disabled:opacity-40"
            >
              Next: Charges
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* STEP 3: CHARGES */}
      {step === 3 && !savedInvoice && (
        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 space-y-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
            <div>
              <h2 className="text-lg font-bold text-[#0F2744]">Step 3: Charges</h2>
              <p className="text-sm text-slate-500">
                Review cylinder price, transport fee, optional GST, and discount.
              </p>
            </div>
            <div className="text-right">
              <div className="text-xs font-bold uppercase text-slate-500">Bill Number</div>
              <div className="text-lg font-mono font-extrabold text-[#0F2744]">
                {nextBillNumber}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <FormInput
              label="Bill Date"
              type="date"
              value={billDate}
              onChange={(e) => setBillDate(e.target.value)}
            />
            <FormInput
              label="Transport Fee (₹)"
              type="number"
              min={0}
              step="0.01"
              emptyBehavior="preserve-empty"
              value={transportFee}
              placeholder="0"
              onValueChange={(num) => setTransportFee(num)}
            />
            <FormInput
              label="Discount (₹)"
              type="number"
              min={0}
              step="0.01"
              emptyBehavior="preserve-empty"
              value={discount}
              placeholder="0"
              onValueChange={(num) => setDiscount(num)}
            />
          </div>

          {/* Optional GST */}
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
            <label className="flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={gstEnabled}
                onChange={(e) => setGstEnabled(e.target.checked)}
                className="w-4 h-4 accent-[#0F2744] rounded"
              />
              <span className="text-sm font-bold text-slate-800">
                Add GST to this Bill
              </span>
            </label>

            {gstEnabled && (
              <div className="space-y-3">
                <div>
                  <span className="block text-xs font-semibold text-slate-600 mb-1.5">
                    Select GST Slab or Enter Custom Rate
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {GST_RATE_PRESETS.map((rate) => (
                      <button
                        key={rate}
                        type="button"
                        onClick={() => setGstRate(rate)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition ${
                          gstRate === rate
                            ? 'bg-[#0F2744] text-white border-[#0F2744]'
                            : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                        }`}
                      >
                        {rate}%
                      </button>
                    ))}
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <FormInput
                    label="GST Rate (%)"
                    type="number"
                    min={0}
                    max={100}
                    step="0.5"
                    emptyBehavior="preserve-empty"
                    value={gstRate}
                    placeholder="0"
                    onValueChange={(num) => setGstRate(Math.max(0, Math.min(100, num)))}
                  />
                  <FormSelect
                    label="Tax Type"
                    value={gstMode}
                    onChange={(e) => setGstMode(e.target.value as GstMode)}
                  >
                    <option value="Intra-State (CGST + SGST)">Intra-State (CGST + SGST)</option>
                    <option value="Inter-State (IGST)">Inter-State (IGST)</option>
                  </FormSelect>
                </div>
              </div>
            )}
          </div>

          <FormTextarea
            label="Notes (Optional)"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Delivery remarks or driver name..."
          />

          <label className="flex items-center gap-2.5 p-3.5 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={showAuthorizedSignature}
              onChange={(e) => setShowAuthorizedSignature(e.target.checked)}
              className="w-4 h-4 accent-[#0F2744] rounded"
            />
            <div>
              <span className="text-sm font-bold text-slate-800 block">
                Show Authorized Signature on Invoice
              </span>
              <span className="text-xs text-slate-500">
                Optional: keep unchecked to hide the signature section on this invoice.
              </span>
            </div>
          </label>

          <div className="p-5 rounded-xl bg-[#0F2744] text-white space-y-2 text-sm">
            <div className="flex justify-between text-slate-200">
              <span>Cylinder Price Total</span>
              <span>{formatCurrency(subtotal)}</span>
            </div>
            <div className="flex justify-between text-slate-200">
              <span>Transport Fee</span>
              <span>{formatCurrency(transportFee)}</span>
            </div>
            {discount > 0 && (
              <div className="flex justify-between text-emerald-300">
                <span>Discount</span>
                <span>-{formatCurrency(discount)}</span>
              </div>
            )}
            {gstEnabled && (
              <>
                {gstMode === 'Intra-State (CGST + SGST)' ? (
                  <>
                    <div className="flex justify-between text-blue-200">
                      <span>CGST ({round2(gstRate / 2)}%)</span>
                      <span>{formatCurrency(cgstAmount)}</span>
                    </div>
                    <div className="flex justify-between text-blue-200">
                      <span>SGST ({round2(gstRate / 2)}%)</span>
                      <span>{formatCurrency(sgstAmount)}</span>
                    </div>
                  </>
                ) : (
                  <div className="flex justify-between text-blue-200">
                    <span>IGST ({gstRate}%)</span>
                    <span>{formatCurrency(igstAmount)}</span>
                  </div>
                )}
              </>
            )}
            <div className="pt-2 border-t border-white/20 flex justify-between text-xl font-extrabold">
              <span>Total Amount</span>
              <span>{formatCurrency(grandTotal)}</span>
            </div>
          </div>

          <div className="sticky bottom-[62px] lg:static z-20 bg-white/95 backdrop-blur py-3 border-t border-slate-200 sm:border-t-0 sm:py-0 sm:bg-transparent flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setStep(2)}
              className="inline-flex items-center justify-center gap-2 px-4 sm:px-5 py-3 min-h-[44px] rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold"
            >
              <ArrowLeft className="w-4 h-4" />
              Back
            </button>
            <button
              type="button"
              onClick={() => setStep(4)}
              className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-6 py-3 min-h-[44px] rounded-xl bg-[#0F2744] hover:bg-blue-800 text-white text-sm sm:text-base font-semibold"
            >
              Next: Payment
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* STEP 4: PAYMENT */}
      {step === 4 && !savedInvoice && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-6 shadow-xs">
          <div>
            <h2 className="text-lg font-bold text-[#0F2744]">Step 4: Payment</h2>
            <p className="text-sm text-slate-500">
              Total Bill Amount: <strong className="text-[#0F2744]">{formatCurrency(grandTotal)}</strong>
            </p>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {(['Cash', 'UPI', 'Credit', 'Partial Payment'] as PaymentMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => {
                  setPaymentMode(mode);
                  if (mode === 'Partial Payment' && amountPaid === 0) {
                    setAmountPaid(Math.round(grandTotal / 2));
                  }
                }}
                className={`py-3.5 px-4 rounded-xl text-sm font-bold border transition-colors ${
                  paymentMode === mode
                    ? 'bg-[#0F2744] text-white border-[#0F2744]'
                    : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormInput
              label="Amount Paid (₹)"
              type="number"
              min={0}
              max={grandTotal}
              step="0.01"
              emptyBehavior="preserve-empty"
              disabled={paymentMode !== 'Partial Payment'}
              value={paymentMode === 'Partial Payment' ? amountPaid : effectivePaid}
              placeholder="0"
              onValueChange={(num) => setAmountPaid(num)}
            />
            <FormInput
              label="Payment Reference (Optional)"
              disabled={paymentMode === 'Credit'}
              value={paymentReference}
              onChange={(e) => setPaymentReference(e.target.value)}
              placeholder={paymentMode === 'UPI' ? 'UPI Transaction ID' : 'Cash receipt note'}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-xl bg-slate-50 border border-slate-200">
            <div>
              <div className="text-xs font-semibold text-slate-500 uppercase">Amount Paid</div>
              <div className="text-2xl font-extrabold text-emerald-700 mt-1">
                {formatCurrency(effectivePaid)}
              </div>
            </div>
            <div>
              <div className="text-xs font-semibold text-slate-500 uppercase">
                Remaining Balance
              </div>
              <div
                className={`text-2xl font-extrabold mt-1 ${
                  balanceDue > 0 ? 'text-rose-700' : 'text-slate-900'
                }`}
              >
                {formatCurrency(balanceDue)}
              </div>
            </div>
          </div>

          <div className="sticky bottom-[62px] lg:static z-20 bg-white/95 backdrop-blur py-3 border-t border-slate-200 sm:border-t-0 sm:py-0 sm:bg-transparent flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setStep(3)}
              className="inline-flex items-center justify-center gap-2 px-4 sm:px-5 py-3 min-h-[44px] rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold"
            >
              <ArrowLeft className="w-4 h-4" />
              Back
            </button>
            <button
              type="button"
              onClick={() => setStep(5)}
              className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-6 py-3 min-h-[44px] rounded-xl bg-[#0F2744] hover:bg-blue-800 text-white text-sm sm:text-base font-semibold"
            >
              Next: Review & Save
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* STEP 5: BILL PREVIEW & SAVE */}
      {step === 5 && (
        <div className="space-y-5">
          {savedInvoice ? (
            <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4 no-print">
              <div className="flex items-center gap-3">
                <CheckCircle2 className="w-7 h-7 text-emerald-600 shrink-0" />
                <div>
                  <h2 className="text-base font-bold text-emerald-900">
                    Bill {savedInvoice.billNumber} Saved Successfully!
                  </h2>
                  <p className="text-sm text-emerald-800">
                    Customer empty cylinder balance and cylinder stock have been updated.
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-[#0F2744] hover:bg-blue-800 text-white text-sm font-semibold"
                >
                  <Printer className="w-4 h-4" />
                  Print Bill
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 text-sm font-semibold"
                >
                  <Download className="w-4 h-4" />
                  Download PDF
                </button>
                <button
                  type="button"
                  onClick={resetForNextBill}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold"
                >
                  + Create New Bill
                </button>
              </div>
            </div>
          ) : (
            <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 no-print">
              <button
                type="button"
                onClick={() => setStep(4)}
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-semibold"
              >
                <ArrowLeft className="w-4 h-4" />
                Back to Payment
              </button>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm font-semibold"
                >
                  <Printer className="w-4 h-4" />
                  Print Bill
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-sm font-semibold"
                >
                  <Download className="w-4 h-4" />
                  Download PDF
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmSaveOpen(true)}
                  disabled={!validation.valid || isSaving}
                  className="inline-flex items-center gap-2 px-6 py-2.5 min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold shadow-xs disabled:opacity-40"
                >
                  <Save className="w-4 h-4" />
                  {isSaving ? 'Saving...' : 'Save Bill'}
                </button>
              </div>
            </div>
          )}

          {submitError && (
            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-800 font-medium no-print">
              {submitError}
            </div>
          )}

          <InvoicePreview
            invoice={activePreviewInvoice}
            settings={state.settings}
            previousPendingAmount={previousPendingCredit}
            showActions={false}
          />
        </div>
      )}

      {/* Quick Add Customer Modal */}
      <Modal
        open={quickAddOpen}
        onClose={() => setQuickAddOpen(false)}
        title="Add New Customer"
        subtitle="Customer ID will be generated automatically."
        footer={
          <>
            <button
              type="button"
              onClick={() => setQuickAddOpen(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleQuickAddCustomer}
              className="px-4 py-2 text-sm font-semibold text-white bg-[#0F2744] hover:bg-blue-800 rounded-lg"
            >
              Save & Select Customer
            </button>
          </>
        }
      >
        <div className="space-y-3">
          {quickCustError && (
            <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700">
              {quickCustError}
            </div>
          )}
          <FormInput
            label="Customer Name"
            required
            value={quickCust.name}
            onChange={(e) => setQuickCust({ ...quickCust, name: e.target.value })}
          />
          <FormInput
            label="Mobile Number"
            required
            type="tel"
            inputMode="tel"
            value={quickCust.mobile}
            onChange={(e) => setQuickCust({ ...quickCust, mobile: e.target.value })}
          />
          <FormTextarea
            label="Address (Optional)"
            rows={2}
            value={quickCust.address}
            onChange={(e) => setQuickCust({ ...quickCust, address: e.target.value })}
          />
        </div>
      </Modal>

      {/* Confirm Before Saving Bill */}
      <ConfirmDialog
        open={confirmSaveOpen}
        onClose={() => setConfirmSaveOpen(false)}
        onConfirm={handleSaveBill}
        danger={false}
        loading={isSaving}
        title={`Save Bill ${nextBillNumber}?`}
        description={`Confirm saving bill for ${selectedCustomer?.name || ''} — Full OUT: ${outLines.reduce((s, l) => s + l.quantity, 0)}, Empty IN: ${inLines.reduce((s, l) => s + l.quantity, 0)}, Total: ${formatCurrency(grandTotal)} (${paymentMode}).`}
        confirmLabel="Confirm & Save Bill"
      />
    </div>
  );
};
