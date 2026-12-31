import React, { useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Edit3, History, Plus } from 'lucide-react';
import { DataTable, type DataTableColumn } from '../components/DataTable';
import { FormInput, FormSelect, FormTextarea } from '../components/FormInput';
import { Modal } from '../components/Modal';
import { SearchBar } from '../components/SearchBar';
import { StatusBadge } from '../components/StatusBadge';
import { useErp } from '../context/ErpContext';
import {
  CYLINDER_SIZES,
  type Cylinder,
  type CylinderSizeCode,
  type CylinderStatus,
  type CylinderType,
} from '../types';
import {
  formatCylinderSize,
  formatDateDisplay,
  formatDateTimeDisplay,
  normalizeCylinderNumber,
} from '../utils/formatters';

const STATUS_OPTIONS: CylinderStatus[] = [
  'Full – Available',
  'Full – Issued to Customer',
  'Empty – Returned',
  'Empty – Waiting for Refill',
  'Under Maintenance',
];

export const CylindersPage: React.FC = () => {
  const { state, addCylinderAction, editCylinderAction } = useErp();

  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | CylinderType>('ALL');
  const [sizeFilter, setSizeFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingCylinder, setEditingCylinder] = useState<Cylinder | null>(null);
  const [historyCylinder, setHistoryCylinder] = useState<Cylinder | null>(null);
  const [formError, setFormError] = useState('');

  const [form, setForm] = useState<{
    cylinderNumber: string;
    type: CylinderType;
    cylinderSize: CylinderSizeCode;
    status: CylinderStatus;
    referenceNumber: string;
    notes: string;
  }>({
    cylinderNumber: '',
    type: state.settings.cylinderTypes[0] || 'Oxygen',
    cylinderSize: 'B',
    status: 'Full – Available',
    referenceNumber: '',
    notes: '',
  });

  const filteredCylinders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.cylinders.filter((c) => {
      if (typeFilter !== 'ALL' && c.type !== typeFilter) return false;
      if (sizeFilter !== 'ALL' && c.cylinderSize !== sizeFilter) return false;
      if (statusFilter !== 'ALL' && c.status !== statusFilter) return false;
      if (!q) return true;
      return (
        c.cylinderNumber.toLowerCase().includes(q) ||
        (c.currentCustomerName || '').toLowerCase().includes(q)
      );
    });
  }, [state.cylinders, search, typeFilter, sizeFilter, statusFilter]);

  const normalizedDraftNumber = normalizeCylinderNumber(form.cylinderNumber);
  const liveDuplicate = useMemo(() => {
    if (!normalizedDraftNumber) return null;
    return (
      state.cylinders.find(
        (c) =>
          c.id !== editingCylinder?.id &&
          normalizeCylinderNumber(c.cylinderNumber) === normalizedDraftNumber
      ) || null
    );
  }, [state.cylinders, normalizedDraftNumber, editingCylinder]);

  const openAddModal = () => {
    setEditingCylinder(null);
    setFormError('');
    setForm({
      cylinderNumber: '',
      type: state.settings.cylinderTypes[0] || 'Oxygen',
      cylinderSize: 'B',
      status: 'Full – Available',
      referenceNumber: '',
      notes: '',
    });
    setModalOpen(true);
  };

  const openEditModal = (cyl: Cylinder) => {
    setEditingCylinder(cyl);
    setFormError('');
    setForm({
      cylinderNumber: cyl.cylinderNumber,
      type: cyl.type,
      cylinderSize: cyl.cylinderSize,
      status: cyl.status,
      referenceNumber: '',
      notes: cyl.notes || '',
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');
    if (editingCylinder) {
      const res = await editCylinderAction(editingCylinder.id, {
        cylinderNumber: form.cylinderNumber,
        type: form.type,
        cylinderSize: form.cylinderSize,
        notes: form.notes,
      });
      if (!res.ok) {
        setFormError(res.error);
        return;
      }
      setModalOpen(false);
    } else {
      const res = await addCylinderAction(form);
      if (!res.ok) {
        setFormError(res.error);
        return;
      }
      setModalOpen(false);
    }
  };

  const cylinderHistory = useMemo(() => {
    if (!historyCylinder) return [];
    return state.movements
      .filter(
        (m) =>
          normalizeCylinderNumber(m.cylinderNumber) ===
          normalizeCylinderNumber(historyCylinder.cylinderNumber)
      )
      .slice()
      .sort((a, b) => b.date.localeCompare(a.date));
  }, [state.movements, historyCylinder]);

  const columns: DataTableColumn<Cylinder>[] = [
    {
      key: 'number',
      header: 'Cylinder Number',
      render: (c) => (
        <span className="font-mono font-bold text-[#0F2744] text-sm">{c.cylinderNumber}</span>
      ),
    },
    {
      key: 'type',
      header: 'Cylinder Type',
      render: (c) => <span className="font-semibold text-slate-900">{c.type}</span>,
    },
    {
      key: 'size',
      header: 'Cylinder Size',
      render: (c) => (
        <span className="font-semibold text-[#0F2744]">
          {formatCylinderSize(c.cylinderSize)}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Current Status',
      render: (c) => <StatusBadge status={c.status} />,
    },
    {
      key: 'location',
      header: 'Current Ownership / Location',
      render: (c) =>
        c.currentCustomerName ? (
          <div>
            <div className="font-semibold text-blue-700">{c.currentCustomerName}</div>
            <div className="text-[11px] font-mono text-slate-500">{c.currentCustomerId}</div>
          </div>
        ) : (
          <span className="text-xs text-slate-500">Star Enterprises Warehouse / Plant</span>
        ),
    },
    {
      key: 'dateAdded',
      header: 'Date Added',
      render: (c) => (
        <span className="text-xs text-slate-500 whitespace-nowrap">
          {formatDateDisplay(c.dateAdded)}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (c) => (
        <div className="inline-flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => openEditModal(c)}
            title="Edit Cylinder Metadata"
            className="p-1.5 rounded-md text-slate-600 hover:bg-slate-100 hover:text-blue-700"
          >
            <Edit3 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setHistoryCylinder(c)}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold bg-slate-100 text-slate-700 hover:bg-blue-50 hover:text-blue-700"
          >
            <History className="w-3.5 h-3.5" />
            History
          </button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">
            Cylinder Registry & Serial Tracking
          </h2>
          <p className="text-xs text-slate-500">
            Every cylinder number is entered manually as engraved on the physical cylinder.
            No serial numbers are auto-generated.
          </p>
        </div>
        <button
          type="button"
          onClick={openAddModal}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg shadow-xs transition"
        >
          <Plus className="w-4 h-4" />
          Add Cylinder Manually
        </button>
      </div>

      {/* Filters */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <SearchBar
          value={search}
          onChange={setSearch}
          placeholder="Search Cylinder Number or Customer..."
        />
        <select
          aria-label="Filter by type"
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value as 'ALL' | CylinderType)}
          className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
        >
          <option value="ALL">All Types</option>
          {state.settings.cylinderTypes.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by size"
          value={sizeFilter}
          onChange={(e) => setSizeFilter(e.target.value)}
          className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
        >
          <option value="ALL">All Sizes</option>
          {CYLINDER_SIZES.map((sz) => (
            <option key={sz.code} value={sz.code}>
              {sz.label}
            </option>
          ))}
        </select>
        <select
          aria-label="Filter by status"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
        >
          <option value="ALL">All Statuses</option>
          {STATUS_OPTIONS.map((st) => (
            <option key={st} value={st}>
              {st}
            </option>
          ))}
        </select>
      </div>

      <DataTable
        data={filteredCylinders}
        columns={columns}
        keyExtractor={(c) => c.id}
        emptyTitle="No cylinders match your filter"
        emptyDescription="Try changing the search or add a physical cylinder manually."
      />

      {/* Add / Edit Cylinder Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={
          editingCylinder
            ? `Edit Cylinder (${editingCylinder.cylinderNumber})`
            : 'Register Physical Cylinder (Manual Number)'
        }
        subtitle="Enter the exact printed/engraved serial number on the cylinder body."
        footer={
          <>
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="cylinder-form"
              disabled={Boolean(liveDuplicate)}
              className="px-4 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg disabled:opacity-50"
            >
              {editingCylinder ? 'Save Cylinder' : 'Register Cylinder'}
            </button>
          </>
        }
      >
        <form id="cylinder-form" onSubmit={handleSave} className="space-y-4">
          {formError && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700 font-medium">
              {formError}
            </div>
          )}

          <div>
            <FormInput
              label="Engraved / Printed Cylinder Number (Manual Entry)"
              required
              value={form.cylinderNumber}
              onChange={(e) => setForm({ ...form, cylinderNumber: e.target.value.toUpperCase() })}
              placeholder="e.g., SE-C19-116 or HP-19-88412"
              className="font-mono"
            />
            {normalizedDraftNumber && (
              <div className="mt-1.5 flex items-center gap-1.5 text-xs">
                {liveDuplicate ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 w-full p-2.5 rounded-lg bg-rose-50 border border-rose-200">
                    <div className="flex items-start gap-1.5 text-rose-700 font-medium">
                      <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
                      <span>
                        Duplicate warning: <strong>{liveDuplicate.cylinderNumber}</strong> already exists ({liveDuplicate.type} {formatCylinderSize(liveDuplicate.cylinderSize)} — {liveDuplicate.status}). Existing cylinder records are never overwritten.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => openEditModal(liveDuplicate)}
                      className="px-2.5 py-1 rounded-md bg-rose-700 hover:bg-rose-800 text-white font-semibold shrink-0"
                    >
                      Edit Existing
                    </button>
                  </div>
                ) : (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                    <span className="text-emerald-700 font-medium">
                      Unique serial number available for registration.
                    </span>
                  </>
                )}
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormSelect
              label="Cylinder Type"
              required
              value={form.type}
              onChange={(e) => setForm({ ...form, type: e.target.value as CylinderType })}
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
              value={form.cylinderSize}
              onChange={(e) =>
                setForm({ ...form, cylinderSize: e.target.value as CylinderSizeCode })
              }
            >
              {CYLINDER_SIZES.map((sz) => (
                <option key={sz.code} value={sz.code}>
                  {sz.label}
                </option>
              ))}
            </FormSelect>
          </div>

          {!editingCylinder ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <FormSelect
                label="Initial Warehouse Status"
                required
                value={form.status}
                onChange={(e) => setForm({ ...form, status: e.target.value as CylinderStatus })}
              >
                <option value="Full – Available">Full – Available</option>
                <option value="Empty – Returned">Empty – Returned</option>
                <option value="Empty – Waiting for Refill">Empty – Waiting for Refill</option>
                <option value="Under Maintenance">Under Maintenance</option>
              </FormSelect>
              <FormInput
                label="Supplier / Batch Reference"
                value={form.referenceNumber}
                onChange={(e) => setForm({ ...form, referenceNumber: e.target.value })}
                placeholder="e.g., CHALLAN-2026-44"
              />
            </div>
          ) : (
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600">
              Current status is <span className="font-bold">{editingCylinder.status}</span>. To
              change cylinder stock status safely, use <strong>Billing</strong> or{' '}
              <strong>Stock Management</strong> so audit history remains intact.
            </div>
          )}

          <FormTextarea
            label="Notes"
            rows={2}
            value={form.notes}
            onChange={(e) => setForm({ ...form, notes: e.target.value })}
            placeholder="Optional inspection date, tare weight, valve remarks..."
          />
        </form>
      </Modal>

      {/* Immutable Cylinder Movement History Modal */}
      <Modal
        open={Boolean(historyCylinder)}
        onClose={() => setHistoryCylinder(null)}
        title={
          historyCylinder
            ? `Cylinder History: ${historyCylinder.cylinderNumber}`
            : 'Cylinder History'
        }
        subtitle={
          historyCylinder
            ? `${historyCylinder.type} • ${formatCylinderSize(historyCylinder.cylinderSize)} • Current: ${historyCylinder.status}`
            : ''
        }
        size="lg"
      >
        {historyCylinder && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 p-3 bg-slate-50 border border-slate-200 rounded-lg text-xs">
              <div>
                <span className="text-slate-500">Current Location:</span>{' '}
                <span className="font-bold text-slate-900">
                  {historyCylinder.currentCustomerName
                    ? `${historyCylinder.currentCustomerName} (${historyCylinder.currentCustomerId})`
                    : 'Star Enterprises Warehouse / Plant'}
                </span>
              </div>
              <StatusBadge status={historyCylinder.status} />
            </div>

            {cylinderHistory.length === 0 ? (
              <p className="text-xs text-slate-500 italic">No movements recorded yet.</p>
            ) : (
              <div className="overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 text-slate-600">
                    <tr>
                      <th className="px-3 py-2">Date / Time</th>
                      <th className="px-3 py-2">Movement Type</th>
                      <th className="px-3 py-2">Previous → New Status</th>
                      <th className="px-3 py-2">Reference / Customer</th>
                      <th className="px-3 py-2">Remarks</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {cylinderHistory.map((m) => (
                      <tr key={m.id}>
                        <td className="px-3 py-2 whitespace-nowrap">
                          {formatDateTimeDisplay(m.date)}
                        </td>
                        <td className="px-3 py-2 font-semibold text-slate-900">
                          {m.movementType}
                        </td>
                        <td className="px-3 py-2">
                          <span className="text-slate-500">{m.previousStatus}</span> →{' '}
                          <span className="font-semibold text-blue-700">{m.newStatus}</span>
                        </td>
                        <td className="px-3 py-2">
                          <div className="font-mono font-semibold">{m.referenceNumber}</div>
                          {m.customerName && (
                            <div className="text-slate-500">{m.customerName}</div>
                          )}
                        </td>
                        <td className="px-3 py-2 text-slate-600">{m.remarks}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
};
