import React, { useMemo, useState } from 'react';
import { Calendar, IndianRupee, Truck } from 'lucide-react';
import { DashboardCard } from '../components/DashboardCard';
import { DataTable, type DataTableColumn } from '../components/DataTable';
import { SearchBar } from '../components/SearchBar';
import { useErp } from '../context/ErpContext';
import type { Invoice } from '../types';
import { formatCurrency, formatDateDisplay, getTodayISO, round2 } from '../utils/formatters';

export const TransportPage: React.FC = () => {
  const { state } = useErp();
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const today = getTodayISO();
  const monthPrefix = today.slice(0, 7);

  const postedInvoices = useMemo(
    () => state.invoices.filter((i) => i.status === 'Posted'),
    [state.invoices]
  );

  const filteredBills = useMemo(() => {
    const q = search.trim().toLowerCase();
    return postedInvoices.filter((inv) => {
      if (dateFrom && inv.billDate < dateFrom) return false;
      if (dateTo && inv.billDate > dateTo) return false;
      if (!q) return true;
      return (
        inv.billNumber.toLowerCase().includes(q) ||
        inv.customerName.toLowerCase().includes(q) ||
        inv.customerId.toLowerCase().includes(q)
      );
    });
  }, [postedInvoices, search, dateFrom, dateTo]);

  const todayTransport = useMemo(
    () =>
      round2(
        postedInvoices
          .filter((i) => i.billDate === today)
          .reduce((s, i) => s + i.transportFee, 0)
      ),
    [postedInvoices, today]
  );

  const monthlyTransport = useMemo(
    () =>
      round2(
        postedInvoices
          .filter((i) => i.billDate.startsWith(monthPrefix))
          .reduce((s, i) => s + i.transportFee, 0)
      ),
    [postedInvoices, monthPrefix]
  );

  const totalFilteredTransport = useMemo(
    () => round2(filteredBills.reduce((s, i) => s + i.transportFee, 0)),
    [filteredBills]
  );

  const dateWiseSummary = useMemo(() => {
    const map = new Map<string, { date: string; bills: number; amount: number }>();
    for (const inv of filteredBills) {
      const existing = map.get(inv.billDate) || { date: inv.billDate, bills: 0, amount: 0 };
      existing.bills += 1;
      existing.amount = round2(existing.amount + inv.transportFee);
      map.set(inv.billDate, existing);
    }
    return Array.from(map.values()).sort((a, b) => b.date.localeCompare(a.date));
  }, [filteredBills]);

  const customerWiseSummary = useMemo(() => {
    const map = new Map<string, { id: string; name: string; trips: number; amount: number }>();
    for (const inv of filteredBills) {
      const existing = map.get(inv.customerId) || {
        id: inv.customerId,
        name: inv.customerName,
        trips: 0,
        amount: 0,
      };
      existing.trips += 1;
      existing.amount = round2(existing.amount + inv.transportFee);
      map.set(inv.customerId, existing);
    }
    return Array.from(map.values()).sort((a, b) => b.amount - a.amount);
  }, [filteredBills]);

  const columns: DataTableColumn<Invoice>[] = [
    {
      key: 'date',
      header: 'Bill Date',
      render: (inv) => <span className="text-xs">{formatDateDisplay(inv.billDate)}</span>,
    },
    {
      key: 'bill',
      header: 'Bill Number',
      render: (inv) => <span className="font-mono font-bold text-blue-700">{inv.billNumber}</span>,
    },
    {
      key: 'customer',
      header: 'Customer',
      render: (inv) => (
        <div>
          <div className="font-semibold text-slate-900">{inv.customerName}</div>
          <div className="text-[11px] font-mono text-slate-500">{inv.customerId}</div>
        </div>
      ),
    },
    {
      key: 'cylCount',
      header: 'Cylinders Delivered',
      align: 'center',
      render: (inv) => <span className="font-semibold">{inv.allOutCylinderNumbers.length}</span>,
    },
    {
      key: 'transport',
      header: 'Transport Fee',
      align: 'right',
      render: (inv) => (
        <span className="font-bold text-blue-700">{formatCurrency(inv.transportFee)}</span>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <DashboardCard
          title="Today's Transport Collection"
          value={formatCurrency(todayTransport)}
          subtitle="Billed on today's invoices"
          icon={Truck}
          tone="blue"
        />
        <DashboardCard
          title="Monthly Transport Revenue"
          value={formatCurrency(monthlyTransport)}
          subtitle="Current month total"
          icon={Calendar}
          tone="navy"
        />
        <DashboardCard
          title="Filtered Transport Total"
          value={formatCurrency(totalFilteredTransport)}
          subtitle={`Across ${filteredBills.length} posted bill(s)`}
          icon={IndianRupee}
          tone="green"
        />
      </div>

      {/* Filters */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
        <SearchBar
          value={search}
          onChange={setSearch}
          placeholder="Search Bill # or Customer..."
        />
        <input
          type="date"
          aria-label="From date"
          value={dateFrom}
          onChange={(e) => setDateFrom(e.target.value)}
          className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
        />
        <input
          type="date"
          aria-label="To date"
          value={dateTo}
          onChange={(e) => setDateTo(e.target.value)}
          className="px-3 py-2 text-sm border border-slate-300 rounded-lg"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-3">
          <h3 className="text-sm font-bold text-slate-900">Date-wise Transport Collection</h3>
          <div className="overflow-x-auto border border-slate-200 rounded-lg">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2">Date</th>
                  <th className="px-3 py-2 text-right">Bills</th>
                  <th className="px-3 py-2 text-right">Transport Revenue</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {dateWiseSummary.map((row) => (
                  <tr key={row.date}>
                    <td className="px-3 py-2 font-medium">{formatDateDisplay(row.date)}</td>
                    <td className="px-3 py-2 text-right">{row.bills}</td>
                    <td className="px-3 py-2 text-right font-bold text-blue-700">
                      {formatCurrency(row.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5 shadow-xs space-y-3">
          <h3 className="text-sm font-bold text-slate-900">Customer-wise Transport History</h3>
          <div className="overflow-x-auto border border-slate-200 rounded-lg">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2">Customer</th>
                  <th className="px-3 py-2 text-right">Deliveries</th>
                  <th className="px-3 py-2 text-right">Total Transport</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {customerWiseSummary.map((row) => (
                  <tr key={row.id}>
                    <td className="px-3 py-2">
                      <span className="font-semibold">{row.name}</span>{' '}
                      <span className="font-mono text-slate-400">({row.id})</span>
                    </td>
                    <td className="px-3 py-2 text-right">{row.trips}</td>
                    <td className="px-3 py-2 text-right font-bold text-slate-900">
                      {formatCurrency(row.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      <div className="space-y-3">
        <h3 className="text-base font-bold text-slate-900">Transport Charges per Bill</h3>
        <DataTable data={filteredBills} columns={columns} keyExtractor={(i) => i.id} />
      </div>
    </div>
  );
};
