import React, { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { FilePlus2, Printer } from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';
import { SearchBar } from '../components/SearchBar';
import { useErp } from '../context/ErpContext';
import { formatCurrency, formatDateDisplay, formatTypeAndSizeKey } from '../utils/formatters';

export const CustomerLedgerPage: React.FC = () => {
  const { customerId } = useParams<{ customerId?: string }>();
  const { state, getLedgerSummary } = useErp();
  const navigate = useNavigate();

  const selectedId = customerId || state.customers[0]?.id || '';
  const ledger = getLedgerSummary(selectedId);

  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [billFilter, setBillFilter] = useState('');
  const [cylinderFilter, setCylinderFilter] = useState('');

  const customerInvoices = useMemo(() => {
    if (!selectedId) return [];
    const bq = billFilter.trim().toLowerCase();
    const cq = cylinderFilter.trim().toLowerCase();
    return state.invoices
      .filter((inv) => inv.customerId === selectedId)
      .filter((inv) => {
        if (dateFrom && inv.billDate < dateFrom) return false;
        if (dateTo && inv.billDate > dateTo) return false;
        if (bq && !inv.billNumber.toLowerCase().includes(bq)) return false;
        if (
          cq &&
          !inv.allOutCylinderNumbers.some((n) => n.toLowerCase().includes(cq)) &&
          !inv.allInCylinderNumbers.some((n) => n.toLowerCase().includes(cq))
        ) {
          return false;
        }
        return true;
      })
      .slice()
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [state.invoices, selectedId, dateFrom, dateTo, billFilter, cylinderFilter]);

  const customerPayments = useMemo(() => {
    if (!selectedId) return [];
    return state.payments
      .filter((p) => p.customerId === selectedId)
      .slice()
      .sort((a, b) => b.paymentDate.localeCompare(a.paymentDate));
  }, [state.payments, selectedId]);

  if (!ledger) {
    return (
      <div className="bg-white rounded-xl border border-slate-200 p-8 text-center text-sm text-slate-600">
        No customer found. Please add a customer first.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top selector & actions */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 no-print">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1">
          <label className="text-xs font-bold uppercase tracking-wider text-slate-500 whitespace-nowrap">
            Select Customer Ledger:
          </label>
          <select
            aria-label="Select Customer"
            value={selectedId}
            onChange={(e) => navigate(`/ledger/${e.target.value}`)}
            className="flex-1 max-w-md px-3 py-2 text-sm font-semibold bg-white border border-slate-300 rounded-lg"
          >
            {state.customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.id}) — {c.mobile}
              </option>
            ))}
          </select>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => navigate(`/billing/new?customerId=${ledger.customer.id}`)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
          >
            <FilePlus2 className="w-3.5 h-3.5" />
            New Bill for Customer
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
          >
            <Printer className="w-3.5 h-3.5" />
            Print Customer Statement
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 no-print">
        <div>
          <label className="block text-[11px] font-semibold text-slate-500 mb-1">From Date</label>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-lg"
          />
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-slate-500 mb-1">To Date</label>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="w-full px-3 py-1.5 text-sm border border-slate-300 rounded-lg"
          />
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-slate-500 mb-1">
            Bill Number
          </label>
          <SearchBar
            value={billFilter}
            onChange={setBillFilter}
            placeholder="Filter Bill #..."
          />
        </div>
        <div>
          <label className="block text-[11px] font-semibold text-slate-500 mb-1">
            Cylinder Number
          </label>
          <SearchBar
            value={cylinderFilter}
            onChange={setCylinderFilter}
            placeholder="Filter Cylinder #..."
          />
        </div>
      </div>

      {/* Printable Statement Card */}
      <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-xs print-container space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-4 border-b border-slate-200">
          <div className="space-y-1.5">
            <BrandLogo
              companyName={state.settings.companyName}
              logoUrl={state.settings.companyLogoUrl}
            />
            <p className="text-xs text-slate-500">{state.settings.companyAddress}</p>
          </div>
          <div className="sm:text-right">
            <div className="text-xs font-bold uppercase tracking-wider text-blue-700">
              Customer Account Statement & Ledger
            </div>
            <div className="text-lg font-extrabold text-[#0F2744] mt-0.5">
              {ledger.customer.name}
            </div>
            <div className="text-xs text-slate-600 font-mono">
              {ledger.customer.id} • {ledger.customer.mobile}
            </div>
            <div className="text-xs text-slate-500 mt-0.5">{ledger.customer.address}</div>
          </div>
        </div>

        {/* Summary KPI Strip (computed strictly from Posted transaction history) */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
            <div className="text-slate-500">Full Received</div>
            <div className="text-lg font-bold text-slate-900 mt-0.5">
              {ledger.totalFullReceived}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
            <div className="text-slate-500">Empty Returned</div>
            <div className="text-lg font-bold text-emerald-700 mt-0.5">
              {ledger.totalEmptyReturned}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-amber-50 border border-amber-200">
            <div className="text-amber-800">Empty Pending</div>
            <div className="text-lg font-bold text-amber-800 mt-0.5">
              {ledger.currentPendingEmpty}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
            <div className="text-slate-500">Total Purchases</div>
            <div className="text-base font-bold text-slate-900 mt-0.5">
              {formatCurrency(ledger.totalPurchases)}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200">
            <div className="text-emerald-800">Total Payments</div>
            <div className="text-base font-bold text-emerald-800 mt-0.5">
              {formatCurrency(ledger.totalPayments)}
            </div>
          </div>
          <div className="p-3 rounded-lg bg-rose-50 border border-rose-200">
            <div className="text-rose-800">Outstanding Credit</div>
            <div className="text-base font-bold text-rose-800 mt-0.5">
              {formatCurrency(ledger.outstandingCredit)}
            </div>
          </div>
        </div>

        {/* Pending breakdown by type & size */}
        {Object.entries(ledger.pendingBySize).some(([, q]) => q > 0) && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="font-semibold text-slate-600">Pending Empties by Type & Size:</span>
            {Object.entries(ledger.pendingBySize)
              .filter(([, q]) => q > 0)
              .map(([k, q]) => (
                <span
                  key={k}
                  className="px-2.5 py-1 rounded-full bg-amber-100 text-amber-900 font-semibold"
                >
                  {formatTypeAndSizeKey(k)}: {q}
                </span>
              ))}
          </div>
        )}

        {/* Transaction History Table */}
        <div>
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 mb-2">
            Transaction History (Invoices & Cylinder Movements)
          </h3>
          <div className="overflow-x-auto border border-slate-200 rounded-lg">
            <table className="w-full text-xs text-left border-collapse">
              <thead className="bg-slate-100 text-slate-600">
                <tr>
                  <th className="px-3 py-2.5">Date</th>
                  <th className="px-3 py-2.5">Bill Number</th>
                  <th className="px-3 py-2.5">IN Numbers</th>
                  <th className="px-3 py-2.5">OUT Numbers</th>
                  <th className="px-3 py-2.5 text-center">Empty Pending</th>
                  <th className="px-3 py-2.5 text-right">Amount</th>
                  <th className="px-3 py-2.5 text-right">Payment</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {customerInvoices.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-6 text-center text-slate-500">
                      No matching transactions for this customer.
                    </td>
                  </tr>
                ) : (
                  customerInvoices.map((inv) => (
                    <tr
                      key={inv.id}
                      className={
                        inv.status === 'Cancelled / Reversed' ? 'bg-rose-50/40 line-through' : ''
                      }
                    >
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        {formatDateDisplay(inv.billDate)}
                      </td>
                      <td className="px-3 py-2.5 font-mono font-bold text-blue-700 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() =>
                            navigate(`/invoices?bill=${encodeURIComponent(inv.billNumber)}`)
                          }
                          className="hover:underline"
                        >
                          {inv.billNumber}
                        </button>
                        {inv.status === 'Cancelled / Reversed' && (
                          <span className="ml-1.5 text-[10px] text-rose-600 no-underline inline-block">
                            (Reversed)
                          </span>
                        )}
                        {(inv.isHistorical || inv.entrySource === 'HISTORICAL_MANUAL') && (
                          <span className="ml-1.5 inline-flex items-center px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-sans font-semibold no-underline">
                            Historical
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-emerald-700">
                        {inv.allInCylinderNumbers.join(', ') || '-'}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-blue-800">
                        {inv.allOutCylinderNumbers.join(', ') || '-'}
                      </td>
                      <td className="px-3 py-2.5 text-center font-bold text-amber-800">
                        {inv.totalCurrentPendingEmpty}
                      </td>
                      <td className="px-3 py-2.5 text-right font-semibold">
                        {formatCurrency(inv.grandTotal)}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <div className="font-semibold text-emerald-700">
                          {formatCurrency(inv.amountPaid)}
                        </div>
                        {inv.balanceDue > 0 && inv.status === 'Posted' && (
                          <div className="text-[10px] text-rose-600 font-semibold">
                            Due: {formatCurrency(inv.balanceDue)}
                          </div>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Payment Receipts History */}
        <div>
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 mb-2">
            Payment Receipts ({customerPayments.length})
          </h3>
          <div className="overflow-x-auto border border-slate-200 rounded-lg">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2">Date</th>
                  <th className="px-3 py-2">Receipt #</th>
                  <th className="px-3 py-2">Against Bill</th>
                  <th className="px-3 py-2">Mode / Reference</th>
                  <th className="px-3 py-2 text-right">Paid Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {customerPayments.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-4 text-center text-slate-500">
                      No payment records yet.
                    </td>
                  </tr>
                ) : (
                  customerPayments.map((p) => (
                    <tr key={p.id}>
                      <td className="px-3 py-2">{formatDateDisplay(p.paymentDate)}</td>
                      <td className="px-3 py-2 font-mono font-semibold">{p.receiptNumber}</td>
                      <td className="px-3 py-2 font-mono text-blue-700">{p.billNumber}</td>
                      <td className="px-3 py-2">
                        {p.paymentMode} • <span className="text-slate-500">{p.reference}</span>
                      </td>
                      <td className="px-3 py-2 text-right font-bold text-emerald-700">
                        {formatCurrency(p.amount)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
