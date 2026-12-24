import React from 'react';
import { useNavigate } from 'react-router-dom';
import {
  FilePlus2,
  FileSearch,
  FileText,
  Package,
  PackageCheck,
  RotateCcw,
  UserPlus,
  Users,
  Wallet,
} from 'lucide-react';
import { DashboardCard } from '../components/DashboardCard';
import { StatusBadge } from '../components/StatusBadge';
import { useErp } from '../context/ErpContext';
import { formatCurrency, formatDateDisplay, getTodayISO } from '../utils/formatters';

export const DashboardPage: React.FC = () => {
  const { state, metrics } = useErp();
  const navigate = useNavigate();

  const recentBills = state.invoices.slice(0, 6);
  const todayLabel = formatDateDisplay(getTodayISO());

  return (
    <div className="space-y-8">
      {/* 6 Large Simple Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
        <DashboardCard
          title="Total Customers"
          value={metrics.totalCustomers}
          subtitle="Registered Domestic & Commercial"
          icon={Users}
          tone="navy"
          onClick={() => navigate('/customers')}
        />
        <DashboardCard
          title="Full Cylinders Available"
          value={metrics.totalFullCylinders}
          subtitle="Ready for delivery"
          icon={PackageCheck}
          tone="green"
          onClick={() => navigate('/stock')}
        />
        <DashboardCard
          title="Empty Cylinders Available"
          value={metrics.totalEmptyCylinders}
          subtitle="In godown / waiting for refill"
          icon={Package}
          tone="blue"
          onClick={() => navigate('/stock')}
        />
        <DashboardCard
          title="Empty Cylinders Pending"
          value={metrics.totalPendingEmptyReturns}
          subtitle={`With ${metrics.pendingReturnCustomers.length} customer(s)`}
          icon={RotateCcw}
          tone={metrics.totalPendingEmptyReturns > 0 ? 'orange' : 'green'}
          onClick={() => navigate('/empty-returns')}
        />
        <DashboardCard
          title="Today's Bills"
          value={metrics.todaysBillsCount}
          subtitle={`${todayLabel} • Sales: ${formatCurrency(metrics.todaysSales)}`}
          icon={FileText}
          tone="navy"
          onClick={() => navigate('/invoices')}
        />
        <DashboardCard
          title="Outstanding Credit"
          value={formatCurrency(metrics.totalOutstandingCredit)}
          subtitle="Total unpaid customer balance"
          icon={Wallet}
          tone={metrics.totalOutstandingCredit > 0 ? 'red' : 'green'}
          onClick={() => navigate('/payments')}
        />
      </div>

      {/* Quick Actions */}
      <div className="bg-slate-50 rounded-2xl border border-slate-200 p-5">
        <h2 className="text-base font-bold text-[#0F2744] mb-3">Quick Actions</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <button
            type="button"
            onClick={() => navigate('/billing/new')}
            className="flex items-center justify-center gap-2.5 px-5 py-4 rounded-xl bg-[#0F2744] hover:bg-blue-800 text-white text-base font-semibold shadow-xs transition-colors"
          >
            <FilePlus2 className="w-5 h-5" />
            Create New Bill
          </button>
          <button
            type="button"
            onClick={() => navigate('/customers?add=1')}
            className="flex items-center justify-center gap-2.5 px-5 py-4 rounded-xl bg-white hover:bg-blue-50 text-[#0F2744] border border-slate-300 text-base font-semibold shadow-xs transition-colors"
          >
            <UserPlus className="w-5 h-5" />
            Add Customer
          </button>
          <button
            type="button"
            onClick={() => navigate('/invoices')}
            className="flex items-center justify-center gap-2.5 px-5 py-4 rounded-xl bg-white hover:bg-blue-50 text-[#0F2744] border border-slate-300 text-base font-semibold shadow-xs transition-colors"
          >
            <FileSearch className="w-5 h-5" />
            Search Bill
          </button>
          <button
            type="button"
            onClick={() => navigate('/stock')}
            className="flex items-center justify-center gap-2.5 px-5 py-4 rounded-xl bg-white hover:bg-blue-50 text-[#0F2744] border border-slate-300 text-base font-semibold shadow-xs transition-colors"
          >
            <Package className="w-5 h-5" />
            Check Stock
          </button>
        </div>
      </div>

      {/* Recent Bills & Pending Empty Returns */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Recent Bills */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-base font-bold text-[#0F2744]">Recent Bills</h2>
            <button
              type="button"
              onClick={() => navigate('/invoices')}
              className="text-sm font-semibold text-blue-700 hover:underline"
            >
              View All
            </button>
          </div>
          {recentBills.length === 0 ? (
            <p className="p-6 text-sm text-slate-500 text-center">No bills created yet.</p>
          ) : (
            <>
              <div className="md:hidden divide-y divide-slate-100">
                {recentBills.map((bill) => (
                  <div
                    key={bill.id}
                    onClick={() => navigate(`/invoices?bill=${encodeURIComponent(bill.billNumber)}`)}
                    className="p-4 hover:bg-slate-50 cursor-pointer space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-blue-700 text-sm">
                        {bill.billNumber}
                      </span>
                      <StatusBadge status={bill.paymentStatus} />
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900 text-sm truncate">
                        {bill.customerName}
                      </span>
                      <span className="font-bold text-slate-900 text-sm shrink-0">
                        {formatCurrency(bill.grandTotal)}
                      </span>
                    </div>
                    <div className="text-xs text-slate-500">{formatDateDisplay(bill.billDate)}</div>
                  </div>
                ))}
              </div>
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Bill #</th>
                      <th className="px-4 py-3 font-semibold">Customer</th>
                      <th className="px-4 py-3 font-semibold text-right">Amount</th>
                      <th className="px-4 py-3 font-semibold">Payment</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {recentBills.map((bill) => (
                      <tr
                        key={bill.id}
                        onClick={() => navigate(`/invoices?bill=${encodeURIComponent(bill.billNumber)}`)}
                        className="hover:bg-slate-50 cursor-pointer"
                      >
                        <td className="px-4 py-3 font-mono font-bold text-blue-700 whitespace-nowrap">
                          {bill.billNumber}
                        </td>
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-900">{bill.customerName}</div>
                          <div className="text-xs text-slate-500">{formatDateDisplay(bill.billDate)}</div>
                        </td>
                        <td className="px-4 py-3 text-right font-bold text-slate-900 whitespace-nowrap">
                          {formatCurrency(bill.grandTotal)}
                        </td>
                        <td className="px-4 py-3">
                          <StatusBadge status={bill.paymentStatus} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>

        {/* Customers with Pending Empty Returns */}
        <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <h2 className="text-base font-bold text-[#0F2744]">
              Customers with Pending Empty Returns
            </h2>
            <button
              type="button"
              onClick={() => navigate('/empty-returns')}
              className="text-sm font-semibold text-blue-700 hover:underline"
            >
              View All
            </button>
          </div>

          {metrics.pendingReturnCustomers.length === 0 ? (
            <p className="p-6 text-sm text-emerald-700 text-center">
              All empty cylinders have been returned.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {metrics.pendingReturnCustomers.slice(0, 6).map((item) => (
                <div
                  key={item.customer.id}
                  onClick={() => navigate(`/customers?id=${item.customer.id}`)}
                  className="px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-slate-50 cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-bold text-slate-900 truncate">
                      {item.customer.name}
                    </div>
                    <div className="text-xs text-slate-500 font-mono">
                      {item.customer.id} • {item.customer.mobile}
                    </div>
                  </div>
                  <span className="px-3 py-1 rounded-full bg-amber-100 text-amber-800 text-xs font-bold shrink-0">
                    {item.currentPendingEmpty} Pending
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
