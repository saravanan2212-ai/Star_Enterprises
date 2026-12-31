import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Archive, ArrowLeft, Edit3, FilePlus2, History, Plus, Printer, RotateCcw, Trash2 } from 'lucide-react';
import { DataTable, type DataTableColumn } from '../components/DataTable';
import { FormInput, FormTextarea } from '../components/FormInput';
import { HistoricalRecordModal } from '../components/HistoricalRecordModal';
import { ConfirmDialog, Modal } from '../components/Modal';
import { SearchBar } from '../components/SearchBar';
import { StatusBadge } from '../components/StatusBadge';
import { useErp } from '../context/ErpContext';
import type { Customer } from '../types';
import {
  formatCurrency,
  formatCylinderSize,
  formatDateDisplay,
  formatTypeAndSizeKey,
} from '../utils/formatters';

interface CustomerFormState {
  name: string;
  mobile: string;
  address: string;
  notes: string;
}

export const CustomersPage: React.FC = () => {
  const {
    state,
    hasPermission,
    addCustomerAction,
    editCustomerAction,
    deleteCustomerAction,
    archiveCustomerAction,
    getLedgerSummary,
  } = useErp();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();

  const [search, setSearch] = useState('');
  const [showArchived, setShowArchived] = useState(false);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(
    searchParams.get('id')
  );
  const [formModalOpen, setFormModalOpen] = useState(searchParams.get('add') === '1');
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Customer | null>(null);
  const [archiveTarget, setArchiveTarget] = useState<{ customer: Customer; archived: boolean } | null>(
    null
  );
  const [formError, setFormError] = useState('');
  const [historicalOpen, setHistoricalOpen] = useState(false);
  const [historicalCustomerId, setHistoricalCustomerId] = useState<string | null>(null);

  const [form, setForm] = useState<CustomerFormState>({
    name: '',
    mobile: '',
    address: '',
    notes: '',
  });

  useEffect(() => {
    const idParam = searchParams.get('id');
    if (idParam) setSelectedCustomerId(idParam);
  }, [searchParams]);

  const filteredCustomers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.customers.filter((c) => {
      if (!showArchived && c.archived) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.id.toLowerCase().includes(q) ||
        c.mobile.toLowerCase().includes(q)
      );
    });
  }, [state.customers, search, showArchived]);

  const canDeleteOrArchive = hasPermission('delete_records');

  const customerHasHistory = (customerId: string) =>
    state.invoices.some((i) => i.customerId === customerId) ||
    state.payments.some((p) => p.customerId === customerId);

  const openAddModal = () => {
    setEditingCustomer(null);
    setFormError('');
    setForm({ name: '', mobile: '', address: '', notes: '' });
    setFormModalOpen(true);
  };

  const openEditModal = (customer: Customer) => {
    setEditingCustomer(customer);
    setFormError('');
    setForm({
      name: customer.name,
      mobile: customer.mobile,
      address: customer.address,
      notes: customer.notes,
    });
    setFormModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (editingCustomer) {
      const res = await editCustomerAction(editingCustomer.id, form);
      if (!res.ok) {
        setFormError(res.error);
        return;
      }
      setFormModalOpen(false);
    } else {
      const res = await addCustomerAction({ ...form, state: state.settings.stateName });
      if (!res.ok) {
        setFormError(res.error);
        return;
      }
      setFormModalOpen(false);
      if (searchParams.get('add')) {
        setSearchParams({});
      }
    }
  };

  const selectedCustomer = useMemo(
    () => state.customers.find((c) => c.id === selectedCustomerId) || null,
    [state.customers, selectedCustomerId]
  );

  const selectedLedger = selectedCustomer ? getLedgerSummary(selectedCustomer.id) : null;
  const selectedBills = useMemo(() => {
    if (!selectedCustomer) return [];
    return state.invoices
      .filter((i) => i.customerId === selectedCustomer.id)
      .slice()
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }, [state.invoices, selectedCustomer]);

  const selectedPayments = useMemo(() => {
    if (!selectedCustomer) return [];
    return state.payments
      .filter((p) => p.customerId === selectedCustomer.id)
      .slice()
      .sort((a, b) => b.paymentDate.localeCompare(a.paymentDate));
  }, [state.payments, selectedCustomer]);

  // Customer Detail View when clicking a customer
  if (selectedCustomer && selectedLedger) {
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 no-print">
          <button
            type="button"
            onClick={() => {
              setSelectedCustomerId(null);
              setSearchParams({});
            }}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-700"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to Customers
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => openEditModal(selectedCustomer)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-700"
            >
              <Edit3 className="w-4 h-4" />
              Edit Customer
            </button>
            {canDeleteOrArchive && (
              customerHasHistory(selectedCustomer.id) ? (
                <button
                  type="button"
                  onClick={() =>
                    setArchiveTarget({
                      customer: selectedCustomer,
                      archived: !selectedCustomer.archived,
                    })
                  }
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-amber-200 bg-amber-50 hover:bg-amber-100 text-sm font-semibold text-amber-800"
                >
                  {selectedCustomer.archived ? (
                    <>
                      <RotateCcw className="w-4 h-4" />
                      Restore Customer
                    </>
                  ) : (
                    <>
                      <Archive className="w-4 h-4" />
                      Archive Customer
                    </>
                  )}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setDeleteTarget(selectedCustomer)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-sm font-semibold text-rose-700"
                >
                  <Trash2 className="w-4 h-4" />
                  Delete Customer
                </button>
              )
            )}
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-700"
            >
              <Printer className="w-4 h-4" />
              Print History
            </button>
            {!selectedCustomer.archived && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setHistoricalCustomerId(selectedCustomer.id);
                    setHistoricalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-sm font-semibold"
                >
                  <History className="w-4 h-4" />
                  Add Old Balance / Cylinders
                </button>
                <button
                  type="button"
                  onClick={() => navigate(`/billing/new?customerId=${selectedCustomer.id}`)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F2744] hover:bg-blue-800 text-white text-sm font-semibold"
                >
                  <FilePlus2 className="w-4 h-4" />
                  New Bill
                </button>
              </>
            )}
          </div>
        </div>

        {/* Customer Info Card */}
        <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-xs print-container space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4 pb-4 border-b border-slate-200">
            <div>
              <div className="text-xs font-bold uppercase text-slate-500">Customer Profile</div>
              <h2 className="text-2xl font-extrabold text-[#0F2744] mt-0.5">
                {selectedCustomer.name}
              </h2>
              <div className="text-sm text-slate-600 mt-1 space-y-0.5">
                <div>
                  Customer ID:{' '}
                  <span className="font-mono font-bold text-blue-700">{selectedCustomer.id}</span>{' '}
                  • Mobile: <span className="font-mono font-semibold">{selectedCustomer.mobile}</span>
                </div>
                <div>Address: {selectedCustomer.address}</div>
                {selectedCustomer.notes && <div>Notes: {selectedCustomer.notes}</div>}
              </div>
            </div>
          </div>

          {/* Pending Empty & Balance Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200">
              <div className="text-xs font-semibold text-amber-800">Pending Empty Cylinders</div>
              <div className="text-2xl font-extrabold text-amber-800 mt-1">
                {selectedLedger.currentPendingEmpty}
              </div>
            </div>
            <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
              <div className="text-xs font-semibold text-slate-600">Total Full Given</div>
              <div className="text-2xl font-extrabold text-slate-900 mt-1">
                {selectedLedger.totalFullReceived}
              </div>
            </div>
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200">
              <div className="text-xs font-semibold text-emerald-800">Total Paid</div>
              <div className="text-xl font-extrabold text-emerald-800 mt-1">
                {formatCurrency(selectedLedger.totalPayments)}
              </div>
            </div>
            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200">
              <div className="text-xs font-semibold text-rose-800">Credit Balance</div>
              <div className="text-xl font-extrabold text-rose-800 mt-1">
                {formatCurrency(selectedLedger.outstandingCredit)}
              </div>
            </div>
          </div>

          {/* Pending Empty by Type & Size */}
          {Object.entries(selectedLedger.pendingBySize).some(([, q]) => q > 0) && (
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="font-semibold text-slate-600">Pending Empty Breakdown:</span>
              {Object.entries(selectedLedger.pendingBySize)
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

          {/* Previous Bills with IN & OUT cylinder numbers */}
          <div>
            <h3 className="text-base font-bold text-[#0F2744] mb-3">
              Previous Bills & Cylinder Numbers ({selectedBills.length})
            </h3>
            {selectedBills.length === 0 ? (
              <p className="text-sm text-slate-500 italic">No bills created for this customer yet.</p>
            ) : (
              <>
                <div className="md:hidden space-y-2.5">
                  {selectedBills.map((inv) => {
                    const typeSizes = Array.from(
                      new Set([
                        ...inv.outLines.map(
                          (l) => `${l.cylinderType} (${formatCylinderSize(l.cylinderSize)})`
                        ),
                        ...inv.inLines.map(
                          (l) => `${l.cylinderType} (${formatCylinderSize(l.cylinderSize)})`
                        ),
                      ])
                    ).join(', ');
                    return (
                      <div
                        key={inv.id}
                        onClick={() =>
                          navigate(`/invoices?bill=${encodeURIComponent(inv.billNumber)}`)
                        }
                        className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 space-y-1.5 cursor-pointer"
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
                        <div className="flex items-center justify-between text-xs text-slate-600">
                          <span>{formatDateDisplay(inv.billDate)}</span>
                          <span className="font-bold text-slate-900">
                            {formatCurrency(inv.grandTotal)}
                          </span>
                        </div>
                        <div className="text-xs text-slate-700">{typeSizes || '-'}</div>
                        <div className="text-xs font-mono text-blue-800">
                          OUT: {inv.allOutCylinderNumbers.join(', ') || '-'}
                        </div>
                        <div className="text-xs font-mono text-emerald-700">
                          IN: {inv.allInCylinderNumbers.join(', ') || '-'}
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="hidden md:block overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-4 py-3 font-semibold">Date</th>
                        <th className="px-4 py-3 font-semibold">Bill #</th>
                        <th className="px-4 py-3 font-semibold">Cylinder Type & Size</th>
                        <th className="px-4 py-3 font-semibold">OUT Numbers</th>
                        <th className="px-4 py-3 font-semibold">IN Numbers</th>
                        <th className="px-4 py-3 font-semibold text-right">Amount</th>
                        <th className="px-4 py-3 font-semibold">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {selectedBills.map((inv) => {
                        const typeSizes = Array.from(
                          new Set([
                            ...inv.outLines.map(
                              (l) => `${l.cylinderType} (${formatCylinderSize(l.cylinderSize)})`
                            ),
                            ...inv.inLines.map(
                              (l) => `${l.cylinderType} (${formatCylinderSize(l.cylinderSize)})`
                            ),
                          ])
                        ).join(', ');
                        return (
                          <tr
                            key={inv.id}
                            onClick={() =>
                              navigate(`/invoices?bill=${encodeURIComponent(inv.billNumber)}`)
                            }
                            className="hover:bg-slate-50 cursor-pointer"
                          >
                            <td className="px-4 py-3 whitespace-nowrap">
                              {formatDateDisplay(inv.billDate)}
                            </td>
                            <td className="px-4 py-3 font-mono font-bold text-blue-700 whitespace-nowrap">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span>{inv.billNumber}</span>
                                {(inv.isHistorical || inv.entrySource === 'HISTORICAL_MANUAL') && (
                                  <StatusBadge status="Historical Record" />
                                )}
                              </div>
                            </td>
                            <td className="px-4 py-3 text-xs font-medium text-slate-700">
                              {typeSizes || '-'}
                            </td>
                            <td className="px-4 py-3 font-mono text-blue-800">
                              {inv.allOutCylinderNumbers.join(', ') || '-'}
                            </td>
                            <td className="px-4 py-3 font-mono text-emerald-700">
                              {inv.allInCylinderNumbers.join(', ') || '-'}
                            </td>
                            <td className="px-4 py-3 text-right font-bold">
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

          {/* Payment History */}
          <div>
            <h3 className="text-base font-bold text-[#0F2744] mb-3">
              Payment History ({selectedPayments.length})
            </h3>
            {selectedPayments.length === 0 ? (
              <p className="text-sm text-slate-500 italic">No payments recorded yet.</p>
            ) : (
              <>
                <div className="md:hidden space-y-2.5">
                  {selectedPayments.map((p) => (
                    <div
                      key={p.id}
                      className="p-3.5 rounded-xl border border-slate-200 bg-slate-50 space-y-1 text-xs"
                    >
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-bold text-slate-900">
                          {p.receiptNumber}
                        </span>
                        <span
                          className={`font-bold ${
                            p.reversed ? 'line-through text-slate-400' : 'text-emerald-700'
                          }`}
                        >
                          {formatCurrency(p.amount)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-slate-600">
                        <span>
                          {formatDateDisplay(p.paymentDate)} • {p.paymentMode}
                        </span>
                        <span className="font-mono text-blue-700">{p.billNumber}</span>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="hidden md:block overflow-x-auto border border-slate-200 rounded-xl">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-4 py-3 font-semibold">Date</th>
                        <th className="px-4 py-3 font-semibold">Receipt #</th>
                        <th className="px-4 py-3 font-semibold">Bill #</th>
                        <th className="px-4 py-3 font-semibold">Mode</th>
                        <th className="px-4 py-3 font-semibold text-right">Amount Paid</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {selectedPayments.map((p) => (
                        <tr key={p.id}>
                          <td className="px-4 py-3">{formatDateDisplay(p.paymentDate)}</td>
                          <td className="px-4 py-3 font-mono font-semibold">{p.receiptNumber}</td>
                          <td className="px-4 py-3 font-mono text-blue-700">{p.billNumber}</td>
                          <td className="px-4 py-3">{p.paymentMode}</td>
                          <td className="px-4 py-3 text-right font-bold text-emerald-700">
                            {formatCurrency(p.amount)}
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
      </div>
    );
  }

  const columns: DataTableColumn<Customer>[] = [
    {
      key: 'id',
      header: 'Customer ID',
      render: (c) => <span className="font-mono font-bold text-blue-700">{c.id}</span>,
    },
    {
      key: 'name',
      header: 'Name',
      render: (c) => <div className="font-bold text-slate-900 text-base">{c.name}</div>,
    },
    {
      key: 'mobile',
      header: 'Mobile',
      render: (c) => <span className="font-mono text-slate-800">{c.mobile}</span>,
    },
    {
      key: 'pending',
      header: 'Empty Pending',
      align: 'center',
      render: (c) => {
        const ledger = getLedgerSummary(c.id);
        const count = ledger?.currentPendingEmpty || 0;
        return (
          <span
            className={`inline-block px-3 py-1 rounded-full text-xs font-bold ${
              count > 0
                ? 'bg-amber-100 text-amber-800'
                : 'bg-emerald-50 text-emerald-700'
            }`}
          >
            {count}
          </span>
        );
      },
    },
    {
      key: 'action',
      header: 'Action',
      align: 'right',
      render: (c) => (
        <div
          className="inline-flex items-center gap-2"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={() => setSelectedCustomerId(c.id)}
            className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-blue-50 text-[#0F2744]"
          >
            View History
          </button>
          {!c.archived && (
            <button
              type="button"
              onClick={() => navigate(`/billing/new?customerId=${c.id}`)}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold bg-[#0F2744] hover:bg-blue-800 text-white"
            >
              New Bill
            </button>
          )}
          {canDeleteOrArchive &&
            (customerHasHistory(c.id) ? (
              <button
                type="button"
                onClick={() => setArchiveTarget({ customer: c, archived: !c.archived })}
                title={c.archived ? 'Restore Customer' : 'Archive Customer'}
                className="p-1.5 rounded-lg text-amber-700 hover:bg-amber-50"
              >
                {c.archived ? <RotateCcw className="w-4 h-4" /> : <Archive className="w-4 h-4" />}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setDeleteTarget(c)}
                title="Delete Customer"
                className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            ))}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <SearchBar
            value={search}
            onChange={setSearch}
            placeholder="Search customer by name, mobile number, or ID..."
            className="flex-1 max-w-lg"
          />
          {state.customers.some((c) => c.archived) && (
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600 cursor-pointer">
              <input
                type="checkbox"
                checked={showArchived}
                onChange={(e) => setShowArchived(e.target.checked)}
                className="w-4 h-4 accent-[#0F2744] rounded"
              />
              Show Archived
            </label>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setHistoricalCustomerId(null);
              setHistoricalOpen(true);
            }}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-amber-900 bg-amber-50 hover:bg-amber-100 border border-amber-300 rounded-xl shadow-xs transition-colors"
          >
            <History className="w-4 h-4" />
            Add Old Customer
          </button>
          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0F2744] hover:bg-blue-800 rounded-xl shadow-xs transition-colors"
          >
            <Plus className="w-4 h-4" />
            Add Customer
          </button>
        </div>
      </div>

      <DataTable
        data={filteredCustomers}
        columns={columns}
        keyExtractor={(c) => c.id}
        onRowClick={(c) => setSelectedCustomerId(c.id)}
        mobileRender={(c) => {
          const ledger = getLedgerSummary(c.id);
          const pending = ledger?.currentPendingEmpty || 0;
          const credit = ledger?.outstandingCredit || 0;
          return (
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="font-bold text-base text-[#0F2744] truncate">{c.name}</div>
                  <div className="text-xs font-mono text-slate-500">
                    {c.id} • {c.mobile}
                  </div>
                </div>
                <span
                  className={`px-2.5 py-1 rounded-full text-xs font-bold shrink-0 ${
                    pending > 0
                      ? 'bg-amber-100 text-amber-800'
                      : 'bg-emerald-50 text-emerald-700'
                  }`}
                >
                  {pending} Empty
                </span>
              </div>

              <div className="text-xs text-slate-600 flex items-center justify-between">
                <span>{c.address || 'No address added'}</span>
                {credit > 0 && (
                  <span className="font-bold text-rose-700">
                    Credit: {formatCurrency(credit)}
                  </span>
                )}
              </div>

              <div
                className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={() => setSelectedCustomerId(c.id)}
                  className="flex-1 py-2 px-3 rounded-xl text-xs font-semibold bg-slate-100 text-[#0F2744] min-h-[40px]"
                >
                  View History
                </button>
                {!c.archived && (
                  <button
                    type="button"
                    onClick={() => navigate(`/billing/new?customerId=${c.id}`)}
                    className="flex-1 py-2 px-3 rounded-xl text-xs font-semibold bg-[#0F2744] text-white min-h-[40px]"
                  >
                    New Bill
                  </button>
                )}
                {canDeleteOrArchive &&
                  (customerHasHistory(c.id) ? (
                    <button
                      type="button"
                      onClick={() => setArchiveTarget({ customer: c, archived: !c.archived })}
                      aria-label={c.archived ? 'Restore Customer' : 'Archive Customer'}
                      className="p-2.5 rounded-xl bg-amber-50 text-amber-800 min-h-[40px]"
                    >
                      {c.archived ? (
                        <RotateCcw className="w-4 h-4" />
                      ) : (
                        <Archive className="w-4 h-4" />
                      )}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(c)}
                      aria-label="Delete Customer"
                      className="p-2.5 rounded-xl bg-rose-50 text-rose-700 min-h-[40px]"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  ))}
              </div>
            </div>
          );
        }}
        emptyTitle={
          state.customers.length === 0
            ? 'No customers added yet. Click Add Customer to get started.'
            : 'No matching customers found'
        }
        emptyDescription={
          state.customers.length === 0
            ? 'Register customers to start billing.'
            : 'Try clearing your search filter.'
        }
      />

      {/* Add / Edit Customer Modal */}
      <Modal
        open={formModalOpen}
        onClose={() => setFormModalOpen(false)}
        title={editingCustomer ? `Edit Customer (${editingCustomer.id})` : 'Add New Customer'}
        subtitle="Customer ID is created automatically."
        footer={
          <>
            <button
              type="button"
              onClick={() => setFormModalOpen(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="simple-customer-form"
              className="px-5 py-2 text-sm font-semibold text-white bg-[#0F2744] hover:bg-blue-800 rounded-lg"
            >
              {editingCustomer ? 'Save Changes' : 'Save Customer'}
            </button>
          </>
        }
      >
        <form id="simple-customer-form" onSubmit={handleSave} className="space-y-4">
          {formError && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700 font-medium">
              {formError}
            </div>
          )}
          <FormInput
            label="Customer Name"
            required
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            placeholder="Enter customer name"
          />
          <FormInput
            label="Mobile Number"
            required
            type="tel"
            inputMode="tel"
            value={form.mobile}
            onChange={(e) => setForm({ ...form, mobile: e.target.value })}
            placeholder="10-digit mobile"
          />
          <FormTextarea
            label="Address (Optional)"
            rows={2}
            value={form.address}
            onChange={(e) => setForm({ ...form, address: e.target.value })}
          />
          <FormTextarea
            label="Notes (Optional)"
            rows={2}
            value={form.notes}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
          />
        </form>
      </Modal>

      {/* Delete Customer Confirmation */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (!deleteTarget) return;
          const res = await deleteCustomerAction(deleteTarget.id);
          if (res.ok) {
            if (selectedCustomerId === deleteTarget.id) setSelectedCustomerId(null);
            setDeleteTarget(null);
          } else {
            setDeleteTarget(null);
          }
        }}
        title={`Delete Customer ${deleteTarget?.name || ''}?`}
        description="This permanently deletes this customer record. Deletion is blocked if the customer has pending cylinders, credit balance, or bill history."
        confirmLabel="Delete Customer"
      />

      {/* Archive / Restore Customer Confirmation */}
      <ConfirmDialog
        open={Boolean(archiveTarget)}
        onClose={() => setArchiveTarget(null)}
        onConfirm={async () => {
          if (!archiveTarget) return;
          const res = await archiveCustomerAction(
            archiveTarget.customer.id,
            archiveTarget.archived
          );
          if (res.ok) setArchiveTarget(null);
        }}
        danger={false}
        title={
          archiveTarget?.archived
            ? `Archive ${archiveTarget.customer.name}?`
            : `Restore ${archiveTarget?.customer.name || ''}?`
        }
        description={
          archiveTarget?.archived
            ? 'Archiving hides this customer from new billing while preserving all historical invoices, cylinder records, and payment ledgers.'
            : 'This restores the customer to the active customer list for billing.'
        }
        confirmLabel={archiveTarget?.archived ? 'Archive Customer' : 'Restore Customer'}
      />

      <HistoricalRecordModal
        open={historicalOpen}
        onClose={() => setHistoricalOpen(false)}
        initialCustomerId={historicalCustomerId}
      />
    </div>
  );
};
