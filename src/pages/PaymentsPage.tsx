import React, { useMemo, useState } from 'react';
import { CreditCard, Printer, Receipt, RotateCcw } from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';
import { DataTable, type DataTableColumn } from '../components/DataTable';
import { FormInput, FormSelect, FormTextarea } from '../components/FormInput';
import { ConfirmDialog, Modal } from '../components/Modal';
import { SearchBar } from '../components/SearchBar';
import { StatusBadge } from '../components/StatusBadge';
import { useErp } from '../context/ErpContext';
import type { Invoice, PaymentRecord, PaymentRecordMode } from '../types';
import { formatCurrency, formatDateDisplay, getTodayISO } from '../utils/formatters';
import { parseNumericValue } from '../utils/numericInput.ts';

export const PaymentsPage: React.FC = () => {
  const {
    state,
    hasPermission,
    getLedgerSummary,
    recordPaymentAction,
    reversePaymentAction,
  } = useErp();

  const [search, setSearch] = useState('');
  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null);
  const [payAmountText, setPayAmountText] = useState('');
  const [payError, setPayError] = useState('');
  const [payDate, setPayDate] = useState(getTodayISO());
  const [payMode, setPayMode] = useState<PaymentRecordMode>('UPI');
  const [payRef, setPayRef] = useState('');
  const [payNotes, setPayNotes] = useState('');

  const [receiptModal, setReceiptModal] = useState<PaymentRecord | null>(null);
  const [reverseTarget, setReverseTarget] = useState<PaymentRecord | null>(null);
  const [reverseReason, setReverseReason] = useState('');

  const outstandingCustomers = useMemo(() => {
    return state.customers
      .map((c) => getLedgerSummary(c.id))
      .filter((l): l is NonNullable<typeof l> => Boolean(l && l.outstandingCredit > 0))
      .sort((a, b) => b.outstandingCredit - a.outstandingCredit);
  }, [state.customers, getLedgerSummary]);

  const unpaidInvoices = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.invoices
      .filter((i) => i.status === 'Posted' && i.balanceDue > 0)
      .filter((i) => {
        if (!q) return true;
        return (
          i.billNumber.toLowerCase().includes(q) ||
          i.customerName.toLowerCase().includes(q) ||
          i.customerId.toLowerCase().includes(q)
        );
      });
  }, [state.invoices, search]);

  const filteredPayments = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.payments
      .filter((p) => {
        if (!q) return true;
        return (
          p.receiptNumber.toLowerCase().includes(q) ||
          p.billNumber.toLowerCase().includes(q) ||
          p.customerName.toLowerCase().includes(q) ||
          p.reference.toLowerCase().includes(q)
        );
      })
      .slice()
      .sort((a, b) => b.paymentDate.localeCompare(a.paymentDate));
  }, [state.payments, search]);

  const openPayModal = (inv: Invoice) => {
    setSelectedInvoice(inv);
    setPayAmountText(String(inv.balanceDue));
    setPayError('');
    setPayDate(getTodayISO());
    setPayMode('UPI');
    setPayRef('');
    setPayNotes('');
  };

  const handleSubmitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedInvoice) return;
    const parsedAmount = parseNumericValue(payAmountText, { fallback: 0, min: 0 });
    if (!payAmountText.trim() || parsedAmount <= 0) {
      setPayError('Please enter a payment amount greater than ₹0.');
      return;
    }
    if (parsedAmount > selectedInvoice.balanceDue) {
      setPayError(
        `Payment amount cannot exceed balance due (${formatCurrency(selectedInvoice.balanceDue)}).`
      );
      return;
    }
    setPayError('');
    const res = await recordPaymentAction({
      invoiceId: selectedInvoice.id,
      amount: parsedAmount,
      paymentDate: payDate,
      paymentMode: payMode,
      reference: payRef,
      notes: payNotes,
    });
    if (res.ok) {
      setSelectedInvoice(null);
      setReceiptModal(res.data);
    }
  };

  const paymentColumns: DataTableColumn<PaymentRecord>[] = [
    {
      key: 'receipt',
      header: 'Receipt #',
      render: (p) => (
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="font-mono font-bold text-blue-700">{p.receiptNumber}</span>
          {(p.isHistorical || p.entrySource === 'HISTORICAL_MANUAL') && (
            <StatusBadge status="Historical Record" />
          )}
        </div>
      ),
    },
    {
      key: 'date',
      header: 'Payment Date',
      render: (p) => <span className="text-xs">{formatDateDisplay(p.paymentDate)}</span>,
    },
    {
      key: 'bill',
      header: 'Bill #',
      render: (p) => <span className="font-mono font-semibold">{p.billNumber}</span>,
    },
    {
      key: 'customer',
      header: 'Customer',
      render: (p) => (
        <div>
          <div className="font-semibold text-slate-900">{p.customerName}</div>
          <div className="text-[11px] font-mono text-slate-500">{p.customerId}</div>
        </div>
      ),
    },
    {
      key: 'mode',
      header: 'Mode & Reference',
      render: (p) => (
        <div className="flex items-center gap-2">
          <StatusBadge status={p.paymentMode} />
          <span className="text-xs font-mono text-slate-500">{p.reference}</span>
        </div>
      ),
    },
    {
      key: 'amount',
      header: 'Amount',
      align: 'right',
      render: (p) => (
        <div className="text-right">
          <span
            className={`font-bold ${
              p.reversed ? 'line-through text-slate-400' : 'text-emerald-700'
            }`}
          >
            {formatCurrency(p.amount)}
          </span>
          {p.reversed && (
            <div className="text-[10px] font-bold text-rose-600">
              REVERSED{p.reversalReason ? `: ${p.reversalReason}` : ''}
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (p) => (
        <div className="inline-flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setReceiptModal(p)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold bg-slate-100 hover:bg-blue-50 text-slate-700 hover:text-blue-700"
          >
            <Receipt className="w-3.5 h-3.5" />
            Receipt
          </button>
          {!p.reversed && hasPermission('reverse_payments') && (
            <button
              type="button"
              onClick={() => {
                setReverseTarget(p);
                setReverseReason('');
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold bg-rose-50 hover:bg-rose-100 text-rose-700"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reverse
            </button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 no-print">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Payments & Credit Tracking</h2>
          <p className="text-xs text-slate-500">
            Track partial payments, credit balances, Cash/UPI receipts, and outstanding customers.
          </p>
        </div>
        <SearchBar
          value={search}
          onChange={setSearch}
          placeholder="Search Bill #, Receipt #, or Customer..."
          className="w-full sm:w-80"
        />
      </div>

      {/* Outstanding Customers & Pending Invoices */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 no-print">
        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-3">
          <h3 className="text-sm font-bold text-slate-900">
            Outstanding Customer List ({outstandingCustomers.length})
          </h3>
          {outstandingCustomers.length === 0 ? (
            <p className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg p-3">
              Zero outstanding credit across all customers.
            </p>
          ) : (
            <div className="space-y-2.5">
              {outstandingCustomers.map((l) => (
                <div
                  key={l.customer.id}
                  className="p-3 rounded-lg bg-rose-50/40 border border-rose-200 flex items-center justify-between text-xs"
                >
                  <div>
                    <div className="font-bold text-slate-900">{l.customer.name}</div>
                    <div className="text-slate-500 font-mono">
                      {l.customer.id} • {l.customer.mobile}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="font-extrabold text-rose-700">
                      {formatCurrency(l.outstandingCredit)}
                    </div>
                    <div className="text-[10px] text-slate-500">
                      Paid {formatCurrency(l.totalPayments)}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="xl:col-span-2 bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-3">
          <h3 className="text-sm font-bold text-slate-900">
            Pending / Partially Paid Invoices ({unpaidInvoices.length})
          </h3>
          {unpaidInvoices.length === 0 ? (
            <p className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg p-3">
              All posted invoices are fully paid!
            </p>
          ) : (
            <>
              <div className="md:hidden space-y-3">
                {unpaidInvoices.map((inv) => (
                  <div
                    key={inv.id}
                    className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-mono font-bold text-blue-700 text-sm">
                          {inv.billNumber}
                        </span>
                        {(inv.isHistorical || inv.entrySource === 'HISTORICAL_MANUAL') && (
                          <StatusBadge status="Historical Record" />
                        )}
                      </div>
                      <span className="text-xs text-slate-500">
                        {formatDateDisplay(inv.billDate)}
                      </span>
                    </div>
                    <div className="font-bold text-slate-900 text-sm">{inv.customerName}</div>
                    <div className="grid grid-cols-3 gap-2 text-xs">
                      <div>
                        <span className="text-slate-500 block">Total</span>
                        <strong>{formatCurrency(inv.grandTotal)}</strong>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Paid</span>
                        <strong className="text-emerald-700">
                          {formatCurrency(inv.amountPaid)}
                        </strong>
                      </div>
                      <div>
                        <span className="text-slate-500 block">Due</span>
                        <strong className="text-rose-700">
                          {formatCurrency(inv.balanceDue)}
                        </strong>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => openPayModal(inv)}
                      className="w-full inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 min-h-[42px]"
                    >
                      <CreditCard className="w-3.5 h-3.5" />
                      Collect Payment
                    </button>
                  </div>
                ))}
              </div>

              <div className="hidden md:block overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-3 py-2.5">Bill #</th>
                      <th className="px-3 py-2.5">Customer</th>
                      <th className="px-3 py-2.5 text-right">Total</th>
                      <th className="px-3 py-2.5 text-right">Paid</th>
                      <th className="px-3 py-2.5 text-right">Balance Due</th>
                      <th className="px-3 py-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {unpaidInvoices.map((inv) => (
                      <tr key={inv.id}>
                        <td className="px-3 py-2.5 font-mono font-bold text-blue-700">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span>{inv.billNumber}</span>
                            {(inv.isHistorical || inv.entrySource === 'HISTORICAL_MANUAL') && (
                              <StatusBadge status="Historical Record" />
                            )}
                          </div>
                          <div className="text-[10px] font-sans font-normal text-slate-500">
                            {formatDateDisplay(inv.billDate)}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 font-semibold">{inv.customerName}</td>
                        <td className="px-3 py-2.5 text-right">{formatCurrency(inv.grandTotal)}</td>
                        <td className="px-3 py-2.5 text-right text-emerald-700 font-semibold">
                          {formatCurrency(inv.amountPaid)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-bold text-rose-700">
                          {formatCurrency(inv.balanceDue)}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => openPayModal(inv)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700"
                          >
                            <CreditCard className="w-3.5 h-3.5" />
                            Collect
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Payment History Table */}
      <div className="space-y-3 no-print">
        <h3 className="text-base font-bold text-slate-900">
          Payment History ({filteredPayments.length} Receipts)
        </h3>
        <DataTable
          data={filteredPayments}
          columns={paymentColumns}
          keyExtractor={(p) => p.id}
        />
      </div>

      {/* Record Payment Modal */}
      <Modal
        open={Boolean(selectedInvoice)}
        onClose={() => setSelectedInvoice(null)}
        title={`Collect Payment — ${selectedInvoice?.billNumber || ''}`}
        subtitle={`Customer: ${selectedInvoice?.customerName || ''} • Balance Due: ${formatCurrency(
          selectedInvoice?.balanceDue || 0
        )}`}
        footer={
          <>
            <button
              type="button"
              onClick={() => setSelectedInvoice(null)}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="collect-pay-form"
              className="px-4 py-2 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg"
            >
              Record Payment
            </button>
          </>
        }
      >
        <form id="collect-pay-form" onSubmit={handleSubmitPayment} className="space-y-4">
          {payError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 font-semibold">
              {payError}
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormInput
              label="Payment Amount (₹)"
              type="number"
              required
              min={1}
              max={selectedInvoice?.balanceDue || 0}
              step="0.01"
              emptyBehavior="preserve-empty"
              value={payAmountText}
              placeholder="0"
              onTextChange={(txt) => {
                setPayAmountText(txt);
                setPayError('');
              }}
            />
            <FormInput
              label="Payment Date"
              type="date"
              required
              value={payDate}
              onChange={(e) => setPayDate(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormSelect
              label="Payment Mode"
              value={payMode}
              onChange={(e) => setPayMode(e.target.value as PaymentRecordMode)}
            >
              <option value="UPI">UPI</option>
              <option value="Cash">Cash</option>
              <option value="Bank Transfer">Bank Transfer</option>
            </FormSelect>
            <FormInput
              label="Reference / UTR / Voucher"
              value={payRef}
              onChange={(e) => setPayRef(e.target.value)}
              placeholder="e.g., UPI-63599120"
            />
          </div>
          <FormTextarea
            label="Notes"
            rows={2}
            value={payNotes}
            onChange={(e) => setPayNotes(e.target.value)}
          />
        </form>
      </Modal>

      {/* Printable Payment Receipt Modal */}
      <Modal
        open={Boolean(receiptModal)}
        onClose={() => setReceiptModal(null)}
        title={`Payment Receipt — ${receiptModal?.receiptNumber || ''}`}
        footer={
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
          >
            <Printer className="w-4 h-4" />
            Print Receipt
          </button>
        }
      >
        {receiptModal && (
          <div className="p-4 border border-slate-200 rounded-xl space-y-4 text-xs print-container">
            <div className="flex justify-between items-start pb-3 border-b border-slate-200">
              <BrandLogo
                companyName={state.settings.companyName}
                logoUrl={state.settings.companyLogoUrl}
              />
              <div className="text-right">
                <div className="font-bold uppercase text-emerald-700">Payment Receipt</div>
                <div className="font-mono font-bold text-sm">{receiptModal.receiptNumber}</div>
                <div className="text-slate-500">{formatDateDisplay(receiptModal.paymentDate)}</div>
              </div>
            </div>
            <div className="space-y-1.5">
              <div className="flex justify-between">
                <span className="text-slate-500">Received From:</span>
                <span className="font-bold text-slate-900">
                  {receiptModal.customerName} ({receiptModal.customerId})
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Against Bill Number:</span>
                <span className="font-mono font-semibold text-blue-700">
                  {receiptModal.billNumber}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Payment Mode:</span>
                <span className="font-semibold">{receiptModal.paymentMode}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Reference:</span>
                <span className="font-mono">{receiptModal.reference}</span>
              </div>
              <div className="pt-2 border-t border-slate-200 flex justify-between text-base font-extrabold text-emerald-700">
                <span>Amount Received</span>
                <span>{formatCurrency(receiptModal.amount)}</span>
              </div>
            </div>
            {receiptModal.notes && (
              <p className="text-slate-500 italic">Notes: {receiptModal.notes}</p>
            )}
          </div>
        )}
      </Modal>

      {/* Reverse Payment Confirmation */}
      <ConfirmDialog
        open={Boolean(reverseTarget)}
        onClose={() => setReverseTarget(null)}
        onConfirm={async () => {
          if (!reverseTarget) return;
          const res = await reversePaymentAction(reverseTarget.id, reverseReason);
          if (res.ok) {
            setReverseTarget(null);
            setReverseReason('');
          }
        }}
        title={`Reverse Payment ${reverseTarget?.receiptNumber || ''}?`}
        description="Reversing keeps this payment in the audit history, marks it REVERSED, and restores the due balance on the linked invoice."
        confirmLabel="Reverse Payment"
      >
        <FormTextarea
          label="Mandatory Reversal Reason"
          required
          rows={2}
          value={reverseReason}
          onChange={(e) => setReverseReason(e.target.value)}
          placeholder="e.g., Duplicate entry or wrong payment amount..."
        />
      </ConfirmDialog>
    </div>
  );
};
