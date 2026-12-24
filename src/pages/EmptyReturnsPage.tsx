import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FilePlus2, RotateCcw } from 'lucide-react';
import { DataTable, type DataTableColumn } from '../components/DataTable';
import { SearchBar } from '../components/SearchBar';
import { useErp } from '../context/ErpContext';
import type { CustomerLedgerSummary, CustomerType } from '../types';
import { formatTypeAndSizeKey } from '../utils/formatters';

export const EmptyReturnsPage: React.FC = () => {
  const { state, getLedgerSummary } = useErp();
  const navigate = useNavigate();

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | CustomerType>('ALL');
  const [minPendingFilter, setMinPendingFilter] = useState<'ALL' | 'HIGH'>('ALL');

  const pendingList = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.customers
      .map((c) => getLedgerSummary(c.id))
      .filter((l): l is CustomerLedgerSummary => Boolean(l && l.currentPendingEmpty > 0))
      .filter((l) => {
        if (typeFilter !== 'ALL' && l.customer.type !== typeFilter) return false;
        if (minPendingFilter === 'HIGH' && l.currentPendingEmpty < 2) return false;
        if (!q) return true;
        return (
          l.customer.name.toLowerCase().includes(q) ||
          l.customer.mobile.toLowerCase().includes(q) ||
          l.customer.id.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.currentPendingEmpty - a.currentPendingEmpty);
  }, [state.customers, getLedgerSummary, search, typeFilter, minPendingFilter]);

  const totalPendingCount = useMemo(
    () => pendingList.reduce((s, l) => s + l.currentPendingEmpty, 0),
    [pendingList]
  );

  const columns: DataTableColumn<CustomerLedgerSummary>[] = [
    {
      key: 'name',
      header: 'Customer Name',
      render: (l) => (
        <div>
          <div className="font-bold text-slate-900 text-base">{l.customer.name}</div>
          <div className="text-xs text-slate-500">
            {l.customer.id} • {l.customer.type}
          </div>
        </div>
      ),
    },
    {
      key: 'fullGiven',
      header: 'Full Given',
      align: 'right',
      render: (l) => (
        <span className="font-semibold text-slate-800 text-base">{l.totalFullReceived}</span>
      ),
    },
    {
      key: 'emptyReturned',
      header: 'Empty Returned',
      align: 'right',
      render: (l) => (
        <span className="font-semibold text-emerald-700 text-base">
          {l.totalEmptyReturned}
        </span>
      ),
    },
    {
      key: 'pendingEmpty',
      header: 'Pending Empty',
      align: 'center',
      render: (l) => (
        <div className="space-y-1">
          <span
            className={`inline-flex items-center px-3 py-1 rounded-full text-sm font-extrabold border ${
              l.currentPendingEmpty >= 2
                ? 'bg-rose-50 text-rose-700 border-rose-200'
                : 'bg-amber-50 text-amber-800 border-amber-200'
            }`}
          >
            {l.currentPendingEmpty} Pending
          </span>
          <div className="text-[11px] text-slate-500">
            {Object.entries(l.pendingBySize)
              .filter(([, q]) => q > 0)
              .map(([k, q]) => `${formatTypeAndSizeKey(k)}: ${q}`)
              .join(' • ')}
          </div>
        </div>
      ),
    },
    {
      key: 'mobile',
      header: 'Mobile',
      render: (l) => <span className="font-mono text-slate-800">{l.customer.mobile}</span>,
    },
    {
      key: 'action',
      header: 'Action',
      align: 'right',
      render: (l) => (
        <button
          type="button"
          onClick={() => navigate(`/billing/new?customerId=${l.customer.id}`)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-white bg-[#0F2744] hover:bg-blue-800"
        >
          <FilePlus2 className="w-3.5 h-3.5" />
          Record Return
        </button>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-amber-100 text-amber-800">
            <RotateCcw className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-bold text-amber-950">
              Pending Empty Cylinder Returns
            </h2>
            <p className="text-sm text-amber-800">
              {pendingList.length} customer(s) currently hold{' '}
              <strong>{totalPendingCount}</strong> empty cylinder(s).
            </p>
          </div>
        </div>
      </div>

      {/* Search & Filters */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center justify-between">
        <SearchBar
          value={search}
          onChange={setSearch}
          placeholder="Search customer name or mobile number..."
          className="flex-1 max-w-md"
        />
        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Filter customer type"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as 'ALL' | CustomerType)}
            className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
          >
            <option value="ALL">All Categories</option>
            <option value="Domestic">Domestic</option>
            <option value="Commercial">Commercial</option>
          </select>
          <select
            aria-label="Filter pending amount"
            value={minPendingFilter}
            onChange={(e) => setMinPendingFilter(e.target.value as 'ALL' | 'HIGH')}
            className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
          >
            <option value="ALL">All Pending (1+)</option>
            <option value="HIGH">High Pending (2+)</option>
          </select>
        </div>
      </div>

      <DataTable
        data={pendingList}
        columns={columns}
        keyExtractor={(l) => l.customer.id}
        mobileRender={(l) => (
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="font-bold text-base text-[#0F2744] truncate">
                  {l.customer.name}
                </div>
                <div className="text-xs font-mono text-slate-500">
                  {l.customer.mobile} • {l.customer.type}
                </div>
              </div>
              <span
                className={`px-3 py-1 rounded-full text-xs font-extrabold border shrink-0 ${
                  l.currentPendingEmpty >= 2
                    ? 'bg-rose-50 text-rose-700 border-rose-200'
                    : 'bg-amber-50 text-amber-800 border-amber-200'
                }`}
              >
                {l.currentPendingEmpty} Pending
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs bg-slate-50 p-2.5 rounded-xl">
              <div>
                <span className="text-slate-500">Full Given:</span>{' '}
                <strong className="text-slate-900">{l.totalFullReceived}</strong>
              </div>
              <div>
                <span className="text-slate-500">Empty Returned:</span>{' '}
                <strong className="text-emerald-700">{l.totalEmptyReturned}</strong>
              </div>
            </div>

            <button
              type="button"
              onClick={() => navigate(`/billing/new?customerId=${l.customer.id}`)}
              className="w-full py-2.5 px-4 rounded-xl text-xs font-semibold text-white bg-[#0F2744] hover:bg-blue-800 min-h-[42px]"
            >
              Record Empty Return
            </button>
          </div>
        )}
        emptyTitle="All empty cylinders returned"
        emptyDescription="No customers have pending empty cylinders matching your filter."
      />
    </div>
  );
};
