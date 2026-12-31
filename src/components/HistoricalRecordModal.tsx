import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  History,
  Plus,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { calculateGstBreakup, GST_RATE_PRESETS } from '../services/gstUtils';
import type { HistoricalCustomerRecordDraft, HistoricalPaymentInput } from '../services/erpService';
import {
  CYLINDER_SIZES,
  CYLINDER_TYPES,
  type CylinderSizeCode,
  type CylinderType,
  type GstMode,
  type PaymentRecordMode,
} from '../types';
import { formatCurrency, formatCylinderSize } from '../utils/formatters';
import { FormInput, FormSelect, FormTextarea } from './FormInput';
import { ConfirmDialog, Modal } from './Modal';
import { NumericInput } from './NumericInput';
import { parseNumericValue } from '../utils/numericInput.ts';

interface HistoricalRecordModalProps {
  open: boolean;
  onClose: () => void;
  initialCustomerId?: string | null;
}

type MatrixCounts = Record<string, Record<CylinderSizeCode, string>>;

interface HistoricalPaymentDraft {
  paymentDate: string;
  amountText: string;
  paymentMode: PaymentRecordMode;
  reference: string;
}

interface DetailedOutRow {
  id: string;
  cylinderType: CylinderType;
  cylinderSize: CylinderSizeCode;
  cylinderNumber: string;
}

const getTodayISO = (): string => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate()
  ).padStart(2, '0')}`;
};

const buildEmptyMatrix = (types: readonly string[]): MatrixCounts => {
  const map: MatrixCounts = {};
  for (const t of types) {
    map[t] = { A: '', B: '', D: '' };
  }
  return map;
};

export const HistoricalRecordModal: React.FC<HistoricalRecordModalProps> = ({
  open,
  onClose,
  initialCustomerId = null,
}) => {
  if (!open) return null;
  return (
    <SimpleOldCustomerForm
      key={initialCustomerId || 'new-old-customer'}
      open={open}
      onClose={onClose}
      initialCustomerId={initialCustomerId}
    />
  );
};

const SimpleOldCustomerForm: React.FC<HistoricalRecordModalProps> = ({
  open,
  onClose,
  initialCustomerId = null,
}) => {
  const { state, addCustomerAction, addHistoricalCustomerRecordAction, getLedgerSummary } =
    useErp();

  const gasTypes = useMemo(() => {
    const merged = [...CYLINDER_TYPES, ...state.settings.cylinderTypes];
    return Array.from(new Set(merged));
  }, [state.settings.cylinderTypes]);

  // Target mode: add a new old customer OR attach opening balance to an existing customer
  const [customerMode, setCustomerMode] = useState<'new' | 'existing'>(
    initialCustomerId ? 'existing' : 'new'
  );
  const [existingCustomerId, setExistingCustomerId] = useState<string>(initialCustomerId || '');
  const [customerSearch, setCustomerSearch] = useState('');

  // Basic 5 simple fields
  const [customerName, setCustomerName] = useState('');
  const [mobile, setMobile] = useState('');
  const [address, setAddress] = useState('');
  const [pendingBalanceInput, setPendingBalanceInput] = useState('');
  const [emptyMatrix, setEmptyMatrix] = useState<MatrixCounts>(() =>
    buildEmptyMatrix([...CYLINDER_TYPES, ...state.settings.cylinderTypes])
  );

  // Collapsible "More Details" section (collapsed by default)
  const [moreOpen, setMoreOpen] = useState(false);
  const [oldBillNumber, setOldBillNumber] = useState('');
  const [recordDate, setRecordDate] = useState(getTodayISO());
  const [transportFeeInput, setTransportFeeInput] = useState('');
  const [discountInput, setDiscountInput] = useState('');
  const [gstEnabled, setGstEnabled] = useState(false);
  const [gstRateInput, setGstRateInput] = useState<string>(() =>
    String(state.settings.defaultGstRate ?? 18)
  );
  const [gstMode, setGstMode] = useState<GstMode>(
    state.settings.defaultGstMode || 'Intra-State (CGST + SGST)'
  );
  const [previousPayments, setPreviousPayments] = useState<HistoricalPaymentDraft[]>([]);
  const [detailedSerials, setDetailedSerials] = useState<DetailedOutRow[]>([]);
  const [serialInput, setSerialInput] = useState('');
  const [serialType, setSerialType] = useState<CylinderType>(gasTypes[0] || 'Oxygen');
  const [serialSize, setSerialSize] = useState<CylinderSizeCode>('D');
  const [notes, setNotes] = useState('');

  const [error, setError] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const activeCustomers = useMemo(
    () => state.customers.filter((c) => !c.archived),
    [state.customers]
  );

  const filteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    if (!q) return activeCustomers.slice(0, 15);
    return activeCustomers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.mobile.includes(q) ||
        c.id.toLowerCase().includes(q)
    );
  }, [activeCustomers, customerSearch]);

  const selectedExistingCustomer = useMemo(
    () => state.customers.find((c) => c.id === existingCustomerId) || null,
    [state.customers, existingCustomerId]
  );

  const selectedExistingLedger = useMemo(
    () => (existingCustomerId ? getLedgerSummary(existingCustomerId) : null),
    [existingCustomerId, getLedgerSummary]
  );

  const cleanMobileDigits = mobile.replace(/\D/g, '');
  const duplicateMobileCustomer = useMemo(() => {
    if (customerMode !== 'new' || cleanMobileDigits.length < 10) return null;
    return (
      state.customers.find((c) => c.mobile.replace(/\D/g, '') === cleanMobileDigits) || null
    );
  }, [customerMode, cleanMobileDigits, state.customers]);

  const sameNameCustomer = useMemo(() => {
    const trimmed = customerName.trim().toLowerCase();
    if (customerMode !== 'new' || trimmed.length < 3) return null;
    return state.customers.find((c) => c.name.trim().toLowerCase() === trimmed) || null;
  }, [customerMode, customerName, state.customers]);

  const pendingBalance =
    Math.round(parseNumericValue(pendingBalanceInput, { fallback: 0, min: 0 }) * 100) / 100;
  const transportFee =
    Math.round(parseNumericValue(transportFeeInput, { fallback: 0, min: 0 }) * 100) / 100;
  const discount =
    Math.round(parseNumericValue(discountInput, { fallback: 0, min: 0 }) * 100) / 100;
  const gstRate = parseNumericValue(gstRateInput, { fallback: 0, min: 0, max: 100 });

  // Build summarized pending empty list from matrix
  const pendingCylinderEntries = useMemo(() => {
    const items: Array<{
      cylinderType: CylinderType;
      cylinderSize: CylinderSizeCode;
      quantity: number;
    }> = [];
    for (const gas of gasTypes) {
      const row = emptyMatrix[gas];
      if (!row) continue;
      for (const sz of ['A', 'B', 'D'] as CylinderSizeCode[]) {
        const qty = parseNumericValue(row[sz], { fallback: 0, min: 0, integerOnly: true });
        if (qty > 0) {
          items.push({ cylinderType: gas, cylinderSize: sz, quantity: qty });
        }
      }
    }
    return items;
  }, [gasTypes, emptyMatrix]);

  const totalPendingEmptyCylinders = useMemo(
    () =>
      pendingCylinderEntries.reduce((s, item) => s + item.quantity, 0) + detailedSerials.length,
    [pendingCylinderEntries, detailedSerials]
  );

  const gstBreakup = useMemo(
    () =>
      calculateGstBreakup({
        subtotal: pendingBalance,
        transportFee: moreOpen ? transportFee : 0,
        otherCharges: 0,
        discount: moreOpen ? discount : 0,
        gstEnabled: moreOpen ? gstEnabled : false,
        gstRate,
        gstMode,
      }),
    [pendingBalance, moreOpen, transportFee, discount, gstEnabled, gstRate, gstMode]
  );

  const totalPreviousPaid = useMemo(
    () =>
      moreOpen
        ? Math.round(
            previousPayments.reduce(
              (s, p) => s + parseNumericValue(p.amountText, { fallback: 0, min: 0 }),
              0
            ) * 100
          ) / 100
        : 0,
    [moreOpen, previousPayments]
  );

  const finalBalanceDue = Math.max(
    0,
    Math.round((gstBreakup.grandTotal - totalPreviousPaid) * 100) / 100
  );

  const updateMatrixQty = (gas: string, size: CylinderSizeCode, nextText: string) => {
    setEmptyMatrix((prev) => ({
      ...prev,
      [gas]: {
        ...(prev[gas] || { A: '', B: '', D: '' }),
        [size]: nextText,
      },
    }));
  };

  const handleAddDetailedSerial = () => {
    setError('');
    const clean = serialInput.trim().toUpperCase().replace(/\s+/g, '');
    if (!clean) return;
    const existingCyl = state.cylinders.find(
      (c) => c.cylinderNumber.trim().toUpperCase().replace(/\s+/g, '') === clean
    );
    if (existingCyl) {
      setError(
        `Cylinder number "${clean}" is already in your stock (${existingCyl.type}, ${existingCyl.status}). Please enter a different number.`
      );
      return;
    }
    if (detailedSerials.some((d) => d.cylinderNumber === clean)) {
      setError(`Cylinder number "${clean}" is already added below.`);
      return;
    }
    setDetailedSerials((prev) => [
      ...prev,
      {
        id: `DS-${Date.now()}-${prev.length + 1}`,
        cylinderType: serialType,
        cylinderSize: serialSize,
        cylinderNumber: clean,
      },
    ]);
    setSerialInput('');
  };

  const validateForm = (): boolean => {
    setError('');
    if (customerMode === 'existing') {
      if (!selectedExistingCustomer) {
        setError('Please select an existing customer from the list.');
        return false;
      }
      if (
        finalBalanceDue === 0 &&
        pendingCylinderEntries.length === 0 &&
        detailedSerials.length === 0
      ) {
        setError('Please enter a Previous Pending Balance (₹) or at least 1 Empty Cylinder pending return.');
        return false;
      }
    } else {
      if (!customerName.trim()) {
        setError('Please enter the customer name.');
        return false;
      }
      if (cleanMobileDigits.length < 10) {
        setError('Please enter a valid 10-digit mobile number.');
        return false;
      }
      if (duplicateMobileCustomer) {
        setError(
          `This mobile number is already saved for "${duplicateMobileCustomer.name}". Please check the customer list.`
        );
        return false;
      }
    }

    if (totalPreviousPaid > gstBreakup.grandTotal) {
      setError(
        `Amount already paid (${formatCurrency(totalPreviousPaid)}) cannot be more than the total amount (${formatCurrency(gstBreakup.grandTotal)}).`
      );
      return false;
    }
    return true;
  };

  const handleRequestSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!validateForm()) return;
    setConfirmOpen(true);
  };

  const handleConfirmedSave = async () => {
    setSubmitting(true);
    setError('');

    const parsedPayments: HistoricalPaymentInput[] = moreOpen
      ? previousPayments
          .map((p) => ({
            paymentDate: p.paymentDate,
            amount: Math.round(parseNumericValue(p.amountText, { fallback: 0, min: 0 }) * 100) / 100,
            paymentMode: p.paymentMode,
            reference: p.reference,
          }))
          .filter((p) => p.amount > 0)
      : [];

    const hasOpeningRecord =
      pendingBalance > 0 ||
      pendingCylinderEntries.length > 0 ||
      detailedSerials.length > 0 ||
      (moreOpen && (transportFee > 0 || gstEnabled || parsedPayments.length > 0));

    // If new customer has ₹0 pending balance & 0 pending cylinders, register customer cleanly
    if (customerMode === 'new' && !hasOpeningRecord) {
      const custRes = await addCustomerAction({
        name: customerName.trim(),
        mobile: cleanMobileDigits,
        address: address.trim(),
        notes: notes.trim() || 'Old customer',
        state: state.settings.stateName,
      });
      setSubmitting(false);
      setConfirmOpen(false);
      if (!custRes.ok) {
        setError(custRes.error);
        return;
      }
      onClose();
      return;
    }

    // Group detailed serials with same (type, size)
    const groupedSerials = new Map<
      string,
      { cylinderType: CylinderType; cylinderSize: CylinderSizeCode; numbers: string[] }
    >();
    for (const s of detailedSerials) {
      const key = `${s.cylinderType}::${s.cylinderSize}`;
      if (!groupedSerials.has(key)) {
        groupedSerials.set(key, {
          cylinderType: s.cylinderType,
          cylinderSize: s.cylinderSize,
          numbers: [],
        });
      }
      groupedSerials.get(key)!.numbers.push(s.cylinderNumber);
    }

    const outLines: HistoricalCustomerRecordDraft['outLines'] = [
      ...pendingCylinderEntries.map((item) => ({
        cylinderType: item.cylinderType,
        cylinderSize: item.cylinderSize,
        quantity: item.quantity,
        pricePerCylinder: 0,
        cylinderNumbers: [] as string[],
      })),
      ...Array.from(groupedSerials.values()).map((grp) => ({
        cylinderType: grp.cylinderType,
        cylinderSize: grp.cylinderSize,
        quantity: grp.numbers.length,
        pricePerCylinder: 0,
        cylinderNumbers: grp.numbers,
      })),
    ];

    const draft: HistoricalCustomerRecordDraft = {
      customerId: customerMode === 'existing' ? existingCustomerId : undefined,
      customer:
        customerMode === 'new'
          ? {
              name: customerName.trim(),
              mobile: cleanMobileDigits,
              address: address.trim(),
              registrationDate: recordDate || getTodayISO(),
              notes: notes.trim() || 'Old customer opening entry',
              state: state.settings.stateName,
            }
          : undefined,
      billNumber: moreOpen && oldBillNumber.trim() ? oldBillNumber.trim().toUpperCase() : undefined,
      billDate: moreOpen && recordDate ? recordDate : getTodayISO(),
      outLines,
      inLines: [],
      previousOutstandingSubtotal: pendingBalance,
      transportFee: moreOpen ? transportFee : 0,
      discount: moreOpen ? discount : 0,
      gstEnabled: moreOpen ? gstEnabled : false,
      gstRate,
      gstMode,
      previousPayments: parsedPayments,
      notes: notes.trim() || 'Previous opening balance and pending empty cylinders',
    };

    const res = await addHistoricalCustomerRecordAction(draft);
    setSubmitting(false);
    setConfirmOpen(false);
    if (!res.ok) {
      setError(res.error);
      return;
    }
    onClose();
  };

  const displayName =
    customerMode === 'existing'
      ? selectedExistingCustomer?.name || 'Customer'
      : customerName.trim() || 'New Customer';

  return (
    <>
      <Modal
        open={open}
        onClose={onClose}
        size="xl"
        title="Add Old Customer"
        subtitle="Simple entry for existing customer balance and empty cylinders yet to be returned."
        footer={
          <div className="flex flex-wrap items-center justify-end gap-3 w-full">
            <button
              type="button"
              onClick={onClose}
              className="px-5 py-2.5 text-sm font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-xl min-h-[44px]"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="simple-old-customer-form"
              disabled={submitting || Boolean(duplicateMobileCustomer)}
              className="inline-flex items-center justify-center gap-2 px-6 py-2.5 text-sm font-bold text-white bg-[#0F2744] hover:bg-blue-800 rounded-xl min-h-[44px] disabled:opacity-50"
            >
              <CheckCircle2 className="w-4 h-4" />
              {submitting ? 'Saving...' : 'Save Customer'}
            </button>
          </div>
        }
      >
        <form id="simple-old-customer-form" onSubmit={handleRequestSave} className="space-y-5">
          {/* Quick Switch: New Old Customer vs Existing Customer */}
          <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-xl">
            <button
              type="button"
              onClick={() => {
                setCustomerMode('new');
                setError('');
              }}
              className={`py-2 px-3 rounded-lg text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 transition ${
                customerMode === 'new'
                  ? 'bg-white text-[#0F2744] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <UserPlus className="w-4 h-4" />
              New Customer
            </button>
            <button
              type="button"
              onClick={() => {
                setCustomerMode('existing');
                setError('');
              }}
              className={`py-2 px-3 rounded-lg text-xs sm:text-sm font-bold flex items-center justify-center gap-1.5 transition ${
                customerMode === 'existing'
                  ? 'bg-white text-[#0F2744] shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <History className="w-4 h-4" />
              Already Added Customer
            </button>
          </div>

          {error && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-xs sm:text-sm text-rose-700 font-semibold flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* 1, 2, 3: Customer Basic Info */}
          {customerMode === 'new' ? (
            <div className="bg-slate-50/70 border border-slate-200 rounded-2xl p-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <FormInput
                  label="Customer Name"
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="e.g., Sri Murugan Workshop"
                />
                <FormInput
                  label="Mobile Number"
                  required
                  type="tel"
                  inputMode="tel"
                  maxLength={12}
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value)}
                  placeholder="10-digit mobile number"
                />
              </div>

              {duplicateMobileCustomer && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs sm:text-sm text-rose-800 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    Mobile number already saved for{' '}
                    <strong>{duplicateMobileCustomer.name}</strong>.
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setCustomerMode('existing');
                      setExistingCustomerId(duplicateMobileCustomer.id);
                    }}
                    className="px-3 py-1.5 rounded-lg bg-rose-700 text-white text-xs font-bold"
                  >
                    Select Existing Customer
                  </button>
                </div>
              )}

              {!duplicateMobileCustomer && sameNameCustomer && (
                <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
                  Note: A customer named <strong>{sameNameCustomer.name}</strong> ({sameNameCustomer.mobile}) already exists. Make sure this is a different person.
                </div>
              )}

              <FormInput
                label="Address (Optional)"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Shop address, area, or town (optional)"
              />
            </div>
          ) : (
            <div className="bg-slate-50/70 border border-slate-200 rounded-2xl p-4 space-y-3">
              <FormInput
                label="Search Saved Customer"
                value={customerSearch}
                onChange={(e) => setCustomerSearch(e.target.value)}
                placeholder="Type customer name or mobile number..."
              />
              {filteredCustomers.length === 0 ? (
                <p className="text-xs text-slate-500 text-center py-2">
                  No matching customers found. Switch to &quot;New Customer&quot; to add one.
                </p>
              ) : (
                <div className="max-h-44 overflow-y-auto divide-y divide-slate-200 border border-slate-200 rounded-xl bg-white">
                  {filteredCustomers.map((c) => {
                    const selected = c.id === existingCustomerId;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setExistingCustomerId(c.id)}
                        className={`w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs sm:text-sm transition ${
                          selected ? 'bg-blue-50 font-bold text-[#0F2744]' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div>
                          <div className="font-bold text-slate-900">{c.name}</div>
                          <div className="text-xs text-slate-500 font-mono">
                            {c.mobile} {c.address ? `• ${c.address}` : ''}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
              {selectedExistingCustomer && selectedExistingLedger && (
                <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-900 flex flex-wrap gap-4">
                  <span>
                    Selected: <strong>{selectedExistingCustomer.name}</strong>
                  </span>
                  <span>
                    Current Balance Owed:{' '}
                    <strong>{formatCurrency(selectedExistingLedger.outstandingCredit)}</strong>
                  </span>
                  <span>
                    Current Empty Pending:{' '}
                    <strong>{selectedExistingLedger.currentPendingEmpty} cylinders</strong>
                  </span>
                </div>
              )}
            </div>
          )}

          {/* 4: Previous Pending Balance (₹) */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-2">
            <FormInput
              label="Previous Pending Balance (₹) (Optional)"
              type="number"
              inputMode="decimal"
              min={0}
              step="0.01"
              emptyBehavior="preserve-empty"
              value={pendingBalanceInput}
              onTextChange={setPendingBalanceInput}
              placeholder="0"
              hint="Enter only the final balance amount this customer still owes you. Leave blank if zero."
            />
          </div>

          {/* 5: Empty Cylinders Pending Return (5 Gas Types x A, B, D) */}
          <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-bold text-[#0F2744]">
                  Empty Cylinders Pending Return
                </h4>
                <p className="text-xs text-slate-500">
                  Enter how many empty cylinders the customer has not returned yet (leave 0 if none).
                </p>
              </div>
              <span
                className={`px-3 py-1 rounded-full text-xs font-bold ${
                  totalPendingEmptyCylinders > 0
                    ? 'bg-amber-100 text-amber-900'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                Total Pending: {totalPendingEmptyCylinders} Cylinder(s)
              </span>
            </div>

            {/* Desktop Matrix Table */}
            <div className="hidden sm:block overflow-hidden border border-slate-200 rounded-xl">
              <table className="w-full text-sm text-left border-collapse">
                <thead className="bg-slate-50 text-slate-700 text-xs">
                  <tr>
                    <th className="px-4 py-2.5 font-bold">Cylinder Type</th>
                    {CYLINDER_SIZES.map((sz) => (
                      <th key={sz.code} className="px-3 py-2.5 font-bold text-center">
                        Size {sz.code} ({sz.name})
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {gasTypes.map((gas) => (
                    <tr key={gas} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 font-bold text-slate-900">{gas}</td>
                      {CYLINDER_SIZES.map((sz) => {
                        const val = emptyMatrix[gas]?.[sz.code] ?? '';
                        return (
                          <td key={sz.code} className="px-3 py-2 text-center">
                            <NumericInput
                              allowDecimal={false}
                              emptyBehavior="preserve-empty"
                              min={0}
                              aria-label={`${gas} ${sz.label}`}
                              value={val}
                              onTextChange={(txt) => updateMatrixQty(gas, sz.code, txt)}
                              placeholder="0"
                              className="w-20 mx-auto text-center px-2.5 py-2 text-sm font-bold text-[#0F2744] bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-[#0F2744]"
                            />
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="sm:hidden space-y-2.5">
              {gasTypes.map((gas) => (
                <div
                  key={gas}
                  className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2"
                >
                  <div className="font-bold text-sm text-[#0F2744]">{gas}</div>
                  <div className="grid grid-cols-3 gap-2">
                    {CYLINDER_SIZES.map((sz) => {
                      const val = emptyMatrix[gas]?.[sz.code] ?? '';
                      return (
                        <div key={sz.code}>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1 text-center">
                            {sz.code} - {sz.name}
                          </label>
                          <NumericInput
                            allowDecimal={false}
                            emptyBehavior="preserve-empty"
                            min={0}
                            aria-label={`${gas} ${sz.label}`}
                            value={val}
                            onTextChange={(txt) => updateMatrixQty(gas, sz.code, txt)}
                            placeholder="0"
                            className="w-full text-center px-2 py-2.5 text-sm font-bold text-[#0F2744] bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Optional Collapsible More Details */}
          <div className="border border-slate-200 rounded-2xl overflow-hidden bg-white">
            <button
              type="button"
              onClick={() => setMoreOpen((prev) => !prev)}
              className="w-full px-4 py-3 flex items-center justify-between gap-2 text-left bg-slate-50 hover:bg-slate-100 transition-colors"
            >
              <div>
                <div className="text-sm font-bold text-slate-800">More Details (Optional)</div>
                <div className="text-xs text-slate-500">
                  Optional: old bill number, date, GST, previous payments, or cylinder serial numbers
                </div>
              </div>
              {moreOpen ? (
                <ChevronUp className="w-5 h-5 text-slate-600 shrink-0" />
              ) : (
                <ChevronDown className="w-5 h-5 text-slate-600 shrink-0" />
              )}
            </button>

            {moreOpen && (
              <div className="p-4 space-y-4 border-t border-slate-200">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormInput
                    label="Old Bill / Ref # (Optional)"
                    value={oldBillNumber}
                    onChange={(e) => setOldBillNumber(e.target.value.toUpperCase())}
                    placeholder="Auto if empty"
                  />
                  <FormInput
                    label="Record Date"
                    type="date"
                    value={recordDate}
                    onChange={(e) => setRecordDate(e.target.value)}
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormInput
                    label="Transport Fee (₹) (Optional)"
                    type="number"
                    min={0}
                    step="0.01"
                    emptyBehavior="preserve-empty"
                    value={transportFeeInput}
                    onTextChange={setTransportFeeInput}
                    placeholder="0"
                  />
                  <FormInput
                    label="Discount (₹) (Optional)"
                    type="number"
                    min={0}
                    step="0.01"
                    emptyBehavior="preserve-empty"
                    value={discountInput}
                    onTextChange={setDiscountInput}
                    placeholder="0"
                  />
                </div>

                {/* Optional GST */}
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                  <label className="inline-flex items-center gap-2 text-xs sm:text-sm font-semibold text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={gstEnabled}
                      onChange={(e) => setGstEnabled(e.target.checked)}
                      className="w-4 h-4 accent-[#0F2744]"
                    />
                    Include GST on this old record
                  </label>
                  {gstEnabled && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="space-y-2">
                        <div className="flex flex-wrap gap-1.5">
                          {GST_RATE_PRESETS.map((rate) => (
                            <button
                              key={rate}
                              type="button"
                              onClick={() => setGstRateInput(String(rate))}
                              className={`px-2.5 py-1 rounded-lg text-xs font-bold border ${
                                gstRate === rate
                                  ? 'bg-[#0F2744] text-white border-[#0F2744]'
                                  : 'bg-white text-slate-700 border-slate-300'
                              }`}
                            >
                              {rate}%
                            </button>
                          ))}
                        </div>
                        <FormInput
                          label="GST Rate (%)"
                          type="number"
                          min={0}
                          max={100}
                          step="0.5"
                          emptyBehavior="preserve-empty"
                          value={gstRateInput}
                          onTextChange={setGstRateInput}
                          placeholder="0"
                        />
                      </div>
                      <FormSelect
                        label="GST Mode"
                        value={gstMode}
                        onChange={(e) => setGstMode(e.target.value as GstMode)}
                      >
                        <option value="Intra-State (CGST + SGST)">Intra-State (CGST + SGST)</option>
                        <option value="Inter-State (IGST)">Inter-State (IGST)</option>
                      </FormSelect>
                    </div>
                  )}
                </div>

                {/* Optional Previous Payments */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-700">
                      Payments Already Paid (Optional)
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setPreviousPayments((prev) => [
                          ...prev,
                          {
                            paymentDate: recordDate || getTodayISO(),
                            amountText: '',
                            paymentMode: 'Cash',
                            reference: '',
                          },
                        ])
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold bg-slate-800 text-white"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add Payment
                    </button>
                  </div>
                  {previousPayments.map((pay, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-1 sm:grid-cols-4 gap-2 p-2.5 rounded-xl bg-slate-50 border border-slate-200 items-end"
                    >
                      <FormInput
                        label="Date"
                        type="date"
                        value={pay.paymentDate}
                        onChange={(e) =>
                          setPreviousPayments((prev) =>
                            prev.map((p, i) =>
                              i === idx ? { ...p, paymentDate: e.target.value } : p
                            )
                          )
                        }
                      />
                      <FormInput
                        label="Paid (₹)"
                        type="number"
                        min={0}
                        step="0.01"
                        emptyBehavior="preserve-empty"
                        value={pay.amountText}
                        placeholder="0"
                        onTextChange={(txt) =>
                          setPreviousPayments((prev) =>
                            prev.map((p, i) => (i === idx ? { ...p, amountText: txt } : p))
                          )
                        }
                      />
                      <FormSelect
                        label="Mode"
                        value={pay.paymentMode}
                        onChange={(e) =>
                          setPreviousPayments((prev) =>
                            prev.map((p, i) =>
                              i === idx
                                ? { ...p, paymentMode: e.target.value as PaymentRecordMode }
                                : p
                            )
                          )
                        }
                      >
                        <option value="Cash">Cash</option>
                        <option value="UPI">UPI</option>
                        <option value="Bank Transfer">Bank Transfer</option>
                      </FormSelect>
                      <button
                        type="button"
                        onClick={() =>
                          setPreviousPayments((prev) => prev.filter((_, i) => i !== idx))
                        }
                        className="px-3 py-2 rounded-lg text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200"
                      >
                        Remove
                      </button>
                    </div>
                  ))}
                </div>

                {/* Optional Specific Cylinder Serial Numbers */}
                <div className="space-y-2">
                  <span className="text-xs font-bold text-slate-700 block">
                    Specific Pending Cylinder Serial Numbers (Optional)
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                    <FormSelect
                      label="Type"
                      value={serialType}
                      onChange={(e) => setSerialType(e.target.value)}
                    >
                      {gasTypes.map((g) => (
                        <option key={g} value={g}>
                          {g}
                        </option>
                      ))}
                    </FormSelect>
                    <FormSelect
                      label="Size"
                      value={serialSize}
                      onChange={(e) => setSerialSize(e.target.value as CylinderSizeCode)}
                    >
                      {CYLINDER_SIZES.map((s) => (
                        <option key={s.code} value={s.code}>
                          {s.label}
                        </option>
                      ))}
                    </FormSelect>
                    <FormInput
                      label="Cylinder Number"
                      value={serialInput}
                      onChange={(e) => setSerialInput(e.target.value.toUpperCase())}
                      placeholder="e.g., OX-102"
                    />
                    <div className="flex items-end">
                      <button
                        type="button"
                        onClick={handleAddDetailedSerial}
                        className="w-full py-2.5 px-3 rounded-xl text-xs font-bold bg-[#0F2744] text-white"
                      >
                        Add Serial
                      </button>
                    </div>
                  </div>
                  {detailedSerials.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {detailedSerials.map((s) => (
                        <span
                          key={s.id}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-blue-100 text-blue-900 text-xs font-mono font-bold"
                        >
                          {s.cylinderNumber} ({s.cylinderType} {s.cylinderSize})
                          <button
                            type="button"
                            onClick={() =>
                              setDetailedSerials((prev) => prev.filter((x) => x.id !== s.id))
                            }
                            className="text-rose-700"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <FormTextarea
                  label="Notes (Optional)"
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Any remark about this customer's old account"
                />
              </div>
            )}
          </div>

          {/* Simple Review Summary Before Saving */}
          <div className="p-4 rounded-2xl bg-[#0F2744] text-white space-y-2 text-xs sm:text-sm">
            <div className="flex items-center justify-between border-b border-white/15 pb-2">
              <span className="font-bold text-blue-100 uppercase tracking-wide text-xs">
                Review Summary
              </span>
              <span className="text-xs px-2 py-0.5 rounded-full bg-white/15 font-semibold">
                Does not affect today&apos;s sales
              </span>
            </div>
            <div className="flex flex-wrap justify-between gap-2">
              <span className="text-blue-100">Customer:</span>
              <span className="font-bold text-right">
                {displayName}
                {customerMode === 'new' && cleanMobileDigits ? ` • ${cleanMobileDigits}` : ''}
              </span>
            </div>
            <div className="flex flex-wrap justify-between gap-2">
              <span className="text-blue-100">Previous Pending Balance:</span>
              <span className="font-extrabold text-amber-300">
                {formatCurrency(finalBalanceDue)}
              </span>
            </div>
            <div className="flex flex-wrap justify-between gap-2 items-start">
              <span className="text-blue-100">Empty Cylinders Pending Return:</span>
              <div className="text-right font-semibold">
                {pendingCylinderEntries.length === 0 && detailedSerials.length === 0 ? (
                  <span className="text-slate-300">0 cylinders</span>
                ) : (
                  <div className="space-y-0.5">
                    {pendingCylinderEntries.map((item) => (
                      <div key={`${item.cylinderType}-${item.cylinderSize}`}>
                        {item.quantity} × {item.cylinderType} ({formatCylinderSize(item.cylinderSize)})
                      </div>
                    ))}
                    {detailedSerials.length > 0 && (
                      <div className="text-blue-200">
                        + {detailedSerials.length} numbered cylinder(s)
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        onConfirm={handleConfirmedSave}
        danger={false}
        title={`Save ${displayName}?`}
        description={`Opening Pending Balance: ${formatCurrency(
          finalBalanceDue
        )} • Pending Empty Cylinders: ${totalPendingEmptyCylinders}. You can edit customer details anytime later.`}
        confirmLabel={submitting ? 'Saving...' : 'Yes, Save Customer'}
      />
    </>
  );
};
