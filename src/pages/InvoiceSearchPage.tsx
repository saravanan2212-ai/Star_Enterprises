import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Download, Printer, RotateCcw, Search, User, X } from 'lucide-react';
import { FormTextarea } from '../components/FormInput';
import { InvoicePreview } from '../components/InvoicePreview';
import { ConfirmDialog } from '../components/Modal';
import { StatusBadge } from '../components/StatusBadge';
import { useErp } from '../context/ErpContext';
import { getCustomerPreviousPendingBeforeInvoice } from '../services/erpService';
import type { Invoice } from '../types';
import { formatCurrency, formatCylinderSize, formatDateDisplay } from '../utils/formatters';

export const InvoiceSearchPage: React.FC = () => {
  const { state, hasPermission, reverseInvoiceAction } = useErp();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();

  const [query, setQuery] = useState(searchParams.get('bill') || '');
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<string | null>(null);
  const [reverseOpen, setReverseOpen] = useState(false);
  const [reverseReason, setReverseReason] = useState('');

  useEffect(() => {
    const billParam = searchParams.get('bill');
    if (billParam) {
      setQuery(billParam);
      const exact = state.invoices.find(
        (i) => i.billNumber.toLowerCase() === billParam.toLowerCase()
      );
      if (exact) setSelectedInvoiceId(exact.id);
    }
  }, [searchParams, state.invoices]);

  const matchingBills = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return state.invoices;
    return state.invoices.filter(
      (inv) =>
        inv.billNumber.toLowerCase().includes(q) ||
        inv.customerName.toLowerCase().includes(q) ||
        inv.customerMobile.toLowerCase().includes(q) ||
        inv.allOutCylinderNumbers.some((n) => n.toLowerCase().includes(q)) ||
        inv.allInCylinderNumbers.some((n) => n.toLowerCase().includes(q))
    );
  }, [state.invoices, query]);

  const selectedInvoice: Invoice | null = useMemo(
    () => state.invoices.find((i) => i.id === selectedInvoiceId) || null,
    [state.invoices, selectedInvoiceId]
  );

  const selectedInvoicePrevPending = useMemo(
    () =>
      selectedInvoice ? getCustomerPreviousPendingBeforeInvoice(state, selectedInvoice) : 0,
    [state, selectedInvoice]
  );

  const handleReverseInvoice = async () => {
    if (!selectedInvoice) return;
    const res = await reverseInvoiceAction(selectedInvoice.id, reverseReason);
    if (res.ok) {
      setReverseOpen(false);
      setReverseReason('');
    }
  };

  return (
    <div className="space-y-6 print:space-y-0">
      {/* Large Simple Search Bar */}
      <div className="bg-slate-50 border border-slate-200 rounded-2xl p-5 no-print">
        <label
          htmlFor="bill-search-box"
          className="block text-sm font-bold text-[#0F2744] mb-2"
        >
          Search Bill by Bill Number, Customer Name, or Cylinder Number
        </label>
        <div className="relative">
          <Search className="w-5 h-5 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2" />
          <input
            id="bill-search-box"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Enter Bill Number, Customer Name, or Cylinder Number..."
            className="w-full pl-12 pr-10 py-3.5 text-base bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-[#0F2744]"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="absolute right-3.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>
      </div>

      {/* Matching Results List */}
      <div className="bg-white border border-slate-200 rounded-2xl shadow-xs overflow-hidden no-print">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <h2 className="text-base font-bold text-[#0F2744]">
            Bills ({matchingBills.length})
          </h2>
          <span className="text-xs text-slate-500">Click any bill to open full details</span>
        </div>

        {matchingBills.length === 0 ? (
          <p className="p-8 text-center text-sm text-slate-500">
            No bills matched your search. Try another Bill Number, Customer Name, or Cylinder
            Number.
          </p>
        ) : (
          <>
            {/* Mobile Invoice Cards */}
            <div className="md:hidden divide-y divide-slate-100">
              {matchingBills.map((inv) => {
                const isSelected = selectedInvoice?.id === inv.id;
                const typeSizeSummary =
                  Array.from(
                    new Set([
                      ...inv.outLines.map(
                        (l) => `${l.cylinderType} (${formatCylinderSize(l.cylinderSize)})`
                      ),
                      ...inv.inLines.map(
                        (l) => `${l.cylinderType} (${formatCylinderSize(l.cylinderSize)})`
                      ),
                    ])
                  ).join(', ') || '-';
                return (
                  <div
                    key={inv.id}
                    onClick={() => setSelectedInvoiceId(inv.id)}
                    className={`p-4 space-y-2 cursor-pointer ${
                      isSelected ? 'bg-blue-50/70' : 'hover:bg-slate-50'
                    }`}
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
                      <StatusBadge status={inv.paymentStatus} />
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-900 text-sm truncate">
                        {inv.customerName}
                      </span>
                      <span className="font-extrabold text-[#0F2744] text-sm shrink-0">
                        {formatCurrency(inv.grandTotal)}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500 flex flex-wrap justify-between gap-1">
                      <span>{formatDateDisplay(inv.billDate)}</span>
                      <span>{typeSizeSummary}</span>
                    </div>
                    <div className="text-xs font-mono space-y-0.5 pt-1">
                      <div className="text-blue-800 truncate">
                        OUT: {inv.allOutCylinderNumbers.join(', ') || '-'}
                      </div>
                      <div className="text-emerald-700 truncate">
                        IN: {inv.allInCylinderNumbers.join(', ') || '-'}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Bill #</th>
                    <th className="px-4 py-3 font-semibold">Date</th>
                    <th className="px-4 py-3 font-semibold">Customer</th>
                    <th className="px-4 py-3 font-semibold">Type & Size</th>
                    <th className="px-4 py-3 font-semibold">OUT (Given)</th>
                    <th className="px-4 py-3 font-semibold">IN (Returned)</th>
                    <th className="px-4 py-3 font-semibold text-right">Total</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {matchingBills.map((inv) => {
                    const isSelected = selectedInvoice?.id === inv.id;
                    return (
                      <tr
                        key={inv.id}
                        onClick={() => setSelectedInvoiceId(inv.id)}
                        className={`cursor-pointer transition-colors ${
                          isSelected ? 'bg-blue-50' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="px-4 py-3 font-mono font-bold text-blue-700 whitespace-nowrap">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span>{inv.billNumber}</span>
                            {(inv.isHistorical || inv.entrySource === 'HISTORICAL_MANUAL') && (
                              <StatusBadge status="Historical Record" />
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap text-slate-600">
                          {formatDateDisplay(inv.billDate)}
                        </td>
                        <td className="px-4 py-3 font-semibold text-slate-900">
                          {inv.customerName}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-700">
                          {Array.from(
                            new Set([
                              ...inv.outLines.map(
                                (l) => `${l.cylinderType} (${formatCylinderSize(l.cylinderSize)})`
                              ),
                              ...inv.inLines.map(
                                (l) => `${l.cylinderType} (${formatCylinderSize(l.cylinderSize)})`
                              ),
                            ])
                          ).join(', ') || '-'}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-blue-800">
                          {inv.allOutCylinderNumbers.join(', ') || '-'}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-emerald-700">
                          {inv.allInCylinderNumbers.join(', ') || '-'}
                        </td>
                        <td className="px-4 py-3 text-right font-bold text-slate-900 whitespace-nowrap">
                          {formatCurrency(inv.grandTotal)}
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge status={inv.paymentStatus} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {/* Selected Bill Complete Details */}
      {selectedInvoice && (
        <div className="space-y-4">
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3 no-print">
            <div>
              <span className="text-xs font-bold uppercase text-slate-500">Selected Bill</span>
              <h3 className="text-lg font-extrabold text-[#0F2744]">
                {selectedInvoice.billNumber} — {selectedInvoice.customerName}
              </h3>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => navigate(`/customers?id=${selectedInvoice.customerId}`)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-xl"
              >
                <User className="w-3.5 h-3.5" />
                Customer Profile
              </button>
              {selectedInvoice.status === 'Posted' && hasPermission('reverse_invoice') && (
                <button
                  type="button"
                  onClick={() => setReverseOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-xl"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Cancel Invoice
                </button>
              )}
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-white bg-[#0F2744] hover:bg-blue-800 rounded-xl"
              >
                <Printer className="w-4 h-4" />
                Print
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-[#0F2744] bg-white border border-slate-300 hover:bg-slate-100 rounded-xl"
              >
                <Download className="w-4 h-4" />
                Download PDF
              </button>
            </div>
          </div>

          <InvoicePreview
            key={selectedInvoice.id}
            invoice={selectedInvoice}
            settings={state.settings}
            previousPendingAmount={selectedInvoicePrevPending}
            showActions={false}
          />
        </div>
      )}

      <ConfirmDialog
        open={reverseOpen}
        onClose={() => setReverseOpen(false)}
        onConfirm={handleReverseInvoice}
        title={`Cancel / Reverse Bill ${selectedInvoice?.billNumber || ''}?`}
        description="Posted bills are kept in audit history and marked Cancelled / Reversed. Cylinder statuses will be restored safely."
        confirmLabel="Confirm Reversal"
      >
        <FormTextarea
          label="Reason for Cancellation / Reversal"
          required
          rows={2}
          value={reverseReason}
          onChange={(e) => setReverseReason(e.target.value)}
          placeholder="e.g., Wrong cylinder number entered..."
        />
      </ConfirmDialog>
    </div>
  );
};
