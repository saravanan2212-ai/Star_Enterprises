import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeftRight,
  CheckCircle2,
  Edit3,
  History,
  Package,
  PackageCheck,
  Plus,
  RotateCcw,
  Trash2,
  Users,
  Wrench,
} from 'lucide-react';
import { CylinderNumberInput } from '../components/CylinderNumberInput';
import { DashboardCard } from '../components/DashboardCard';
import { DataTable, type DataTableColumn } from '../components/DataTable';
import { FormInput, FormSelect, FormTextarea } from '../components/FormInput';
import { ConfirmDialog, Modal } from '../components/Modal';
import { SearchBar } from '../components/SearchBar';
import { StatusBadge } from '../components/StatusBadge';
import { useErp } from '../context/ErpContext';
import { getAllowedTargetStatuses } from '../services/erpService';
import {
  CYLINDER_SIZES,
  type Cylinder,
  type CylinderSizeCode,
  type CylinderStatus,
  type MovementType,
} from '../types';
import {
  formatCylinderSize,
  formatDateTimeDisplay,
  normalizeCylinderNumber,
} from '../utils/formatters';

const STOCK_MOVEMENT_TYPES: MovementType[] = [
  'Supplier Full Stock IN',
  'Empty Stock IN',
  'Empty Sent for Refill',
  'Refilled Full Stock IN',
  'Damaged Cylinder',
  'Maintenance',
  'Admin Stock Adjustment',
];

export const StockManagementPage: React.FC = () => {
  const {
    state,
    hasPermission,
    addCylinderAction,
    editCylinderAction,
    deleteCylinderAction,
    adminCorrectCylinderStatusAction,
    performStockMovementAction,
  } = useErp();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [sizeFilter, setSizeFilter] = useState('ALL');
  const [deleteTarget, setDeleteTarget] = useState<Cylinder | null>(null);
  const [correctTarget, setCorrectTarget] = useState<Cylinder | null>(null);
  const [correctStatus, setCorrectStatus] = useState<CylinderStatus>('Full – Available');
  const [correctReason, setCorrectReason] = useState('');

  // Add / Edit Cylinder Modal (Manual Serial Number)
  const [addOpen, setAddOpen] = useState(false);
  const [editingCylinder, setEditingCylinder] = useState<Cylinder | null>(null);
  const [addError, setAddError] = useState('');
  const [cylForm, setCylForm] = useState<{
    cylinderNumber: string;
    type: string;
    cylinderSize: CylinderSizeCode;
    status: CylinderStatus;
    notes: string;
  }>({
    cylinderNumber: '',
    type: state.settings.cylinderTypes[0] || 'Oxygen',
    cylinderSize: 'B',
    status: 'Full – Available',
    notes: '',
  });

  // Update Stock Modal
  const [stockModalOpen, setStockModalOpen] = useState(false);
  const [movementType, setMovementType] = useState<MovementType>('Empty Sent for Refill');
  const [newStatus, setNewStatus] = useState<CylinderStatus>('Empty – Waiting for Refill');
  const [cylinderNumbers, setCylinderNumbers] = useState<string[]>([]);
  const [referenceNumber, setReferenceNumber] = useState('');
  const [remarks, setRemarks] = useState('');
  const [stockError, setStockError] = useState('');

  // History Modal
  const [historyCylinder, setHistoryCylinder] = useState<Cylinder | null>(null);

  const counts = useMemo(() => {
    const fullAvailable = state.cylinders.filter((c) => c.status === 'Full – Available').length;
    const emptyAvailable = state.cylinders.filter((c) => c.status === 'Empty – Returned').length;
    const withCustomers = state.cylinders.filter(
      (c) => c.status === 'Full – Issued to Customer'
    ).length;
    const waitingRefill = state.cylinders.filter(
      (c) => c.status === 'Empty – Waiting for Refill'
    ).length;
    return { fullAvailable, emptyAvailable, withCustomers, waitingRefill };
  }, [state.cylinders]);

  const filteredCylinders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return state.cylinders.filter((c) => {
      if (statusFilter !== 'ALL' && c.status !== statusFilter) return false;
      if (typeFilter !== 'ALL' && c.type !== typeFilter) return false;
      if (sizeFilter !== 'ALL' && c.cylinderSize !== sizeFilter) return false;
      if (!q) return true;
      return (
        c.cylinderNumber.toLowerCase().includes(q) ||
        c.type.toLowerCase().includes(q) ||
        formatCylinderSize(c.cylinderSize).toLowerCase().includes(q) ||
        (c.currentCustomerName || '').toLowerCase().includes(q)
      );
    });
  }, [state.cylinders, search, statusFilter, typeFilter, sizeFilter]);

  const normalizedDraft = normalizeCylinderNumber(cylForm.cylinderNumber);
  const duplicateCheck = useMemo(() => {
    if (!normalizedDraft) return null;
    return (
      state.cylinders.find(
        (c) =>
          c.id !== editingCylinder?.id &&
          normalizeCylinderNumber(c.cylinderNumber) === normalizedDraft
      ) || null
    );
  }, [state.cylinders, normalizedDraft, editingCylinder]);

  const openAddModal = () => {
    setEditingCylinder(null);
    setAddError('');
    setCylForm({
      cylinderNumber: '',
      type: state.settings.cylinderTypes[0] || 'Oxygen',
      cylinderSize: 'B',
      status: 'Full – Available',
      notes: '',
    });
    setAddOpen(true);
  };

  const openEditModal = (cyl: Cylinder) => {
    setEditingCylinder(cyl);
    setAddError('');
    setCylForm({
      cylinderNumber: cyl.cylinderNumber,
      type: cyl.type,
      cylinderSize: cyl.cylinderSize,
      status: cyl.status,
      notes: cyl.notes || '',
    });
    setAddOpen(true);
  };

  const handleSaveCylinder = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddError('');
    if (editingCylinder) {
      const res = await editCylinderAction(editingCylinder.id, {
        cylinderNumber: cylForm.cylinderNumber,
        type: cylForm.type,
        cylinderSize: cylForm.cylinderSize,
        notes: cylForm.notes,
      });
      if (!res.ok) {
        setAddError(res.error);
        return;
      }
      setAddOpen(false);
    } else {
      const res = await addCylinderAction(cylForm);
      if (!res.ok) {
        setAddError(res.error);
        return;
      }
      setAddOpen(false);
      setCylForm({
        ...cylForm,
        cylinderNumber: '',
        notes: '',
      });
    }
  };

  const allowedTargets = getAllowedTargetStatuses(movementType);

  const quickPickSuggestions = useMemo(() => {
    if (movementType === 'Empty Sent for Refill') {
      return state.cylinders.filter((c) => c.status === 'Empty – Returned');
    }
    if (movementType === 'Refilled Full Stock IN') {
      return state.cylinders.filter(
        (c) => c.status === 'Empty – Waiting for Refill' || c.status === 'Empty – Returned'
      );
    }
    return state.cylinders.filter((c) => c.status !== 'Full – Issued to Customer');
  }, [state.cylinders, movementType]);

  const handleStockMove = async (e: React.FormEvent) => {
    e.preventDefault();
    setStockError('');
    const res = await performStockMovementAction({
      cylinderNumbers,
      movementType,
      newStatus,
      referenceNumber,
      remarks,
    });
    if (!res.ok) {
      setStockError(res.error);
      return;
    }
    setStockModalOpen(false);
    setCylinderNumbers([]);
    setReferenceNumber('');
    setRemarks('');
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
        <span className="font-mono font-bold text-[#0F2744] text-base">
          {c.cylinderNumber}
        </span>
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
      header: 'Location / Customer',
      render: (c) =>
        c.currentCustomerName ? (
          <span className="font-semibold text-blue-700">{c.currentCustomerName}</span>
        ) : (
          <span className="text-slate-500">Star Enterprises Godown</span>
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
            title="Edit Cylinder"
            className="p-1.5 rounded-lg text-slate-600 hover:bg-slate-100 hover:text-[#0F2744]"
          >
            <Edit3 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setHistoryCylinder(c)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-blue-50 text-[#0F2744]"
          >
            <History className="w-3.5 h-3.5" />
            History
          </button>
          {hasPermission('admin_stock_correction') && (
            <button
              type="button"
              onClick={() => {
                setCorrectTarget(c);
                setCorrectStatus(
                  c.status === 'Full – Available' ? 'Empty – Returned' : 'Full – Available'
                );
                setCorrectReason('');
              }}
              title="Admin Status Correction"
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-amber-50 hover:bg-amber-100 text-amber-800"
            >
              <Wrench className="w-3.5 h-3.5" />
              Correct
            </button>
          )}
          {hasPermission('delete_records') && (
            <button
              type="button"
              onClick={() => setDeleteTarget(c)}
              title="Delete Unused Cylinder"
              className="p-1.5 rounded-lg text-rose-600 hover:bg-rose-50"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      {/* Only the 4 Key Stock Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <DashboardCard
          title="Available Full Cylinders"
          value={counts.fullAvailable}
          subtitle="Ready to deliver"
          icon={PackageCheck}
          tone="green"
          onClick={() => setStatusFilter('Full – Available')}
        />
        <DashboardCard
          title="Available Empty Cylinders"
          value={counts.emptyAvailable}
          subtitle="Returned empty in godown"
          icon={Package}
          tone="blue"
          onClick={() => setStatusFilter('Empty – Returned')}
        />
        <DashboardCard
          title="Full Cylinders with Customers"
          value={counts.withCustomers}
          subtitle="Issued to customers"
          icon={Users}
          tone="navy"
          onClick={() => setStatusFilter('Full – Issued to Customer')}
        />
        <DashboardCard
          title="Empty Waiting for Refill"
          value={counts.waitingRefill}
          subtitle="Sent to bottling plant"
          icon={RotateCcw}
          tone="orange"
          onClick={() => setStatusFilter('Empty – Waiting for Refill')}
        />
      </div>

      {/* Search, Filter & Primary Actions */}
      <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 flex flex-col lg:flex-row gap-3 items-stretch lg:items-center justify-between">
        <div className="flex flex-col sm:flex-row gap-3 flex-1">
          <SearchBar
            value={search}
            onChange={setSearch}
            placeholder="Search Cylinder Number or Customer..."
            className="flex-1 max-w-md"
          />
          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
          >
            <option value="ALL">All Statuses</option>
            <option value="Full – Available">Full – Available</option>
            <option value="Empty – Returned">Empty – Returned</option>
            <option value="Full – Issued to Customer">Full – Issued to Customer</option>
            <option value="Empty – Waiting for Refill">Empty – Waiting for Refill</option>
            <option value="Under Maintenance">Under Maintenance</option>
          </select>
          <select
            aria-label="Filter by cylinder type"
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
          >
            <option value="ALL">All Cylinder Types</option>
            {state.settings.cylinderTypes.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by cylinder size"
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
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => {
              setStockError('');
              setStockModalOpen(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-[#0F2744] bg-white border border-slate-300 hover:bg-slate-100 rounded-xl"
          >
            <ArrowLeftRight className="w-4 h-4" />
            Update Stock
          </button>
          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#0F2744] hover:bg-blue-800 rounded-xl shadow-xs"
          >
            <Plus className="w-4 h-4" />
            Add Cylinder
          </button>
        </div>
      </div>

      {/* Searchable Cylinder List */}
      <DataTable
        data={filteredCylinders}
        columns={columns}
        keyExtractor={(c) => c.id}
        mobileRender={(c) => (
          <div className="space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="font-mono font-bold text-base text-[#0F2744]">
                  {c.cylinderNumber}
                </div>
                <div className="text-xs font-semibold text-slate-600 mt-0.5">
                  {c.type} • {formatCylinderSize(c.cylinderSize)}
                </div>
              </div>
              <StatusBadge status={c.status} />
            </div>

            <div className="text-xs text-slate-600">
              Location:{' '}
              <span className="font-semibold text-slate-800">
                {c.currentCustomerName || 'Star Enterprises Godown'}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => openEditModal(c)}
                className="flex-1 py-2 px-3 rounded-xl text-xs font-semibold bg-slate-100 text-[#0F2744] min-h-[40px]"
              >
                Edit
              </button>
              <button
                type="button"
                onClick={() => setHistoryCylinder(c)}
                className="flex-1 py-2 px-3 rounded-xl text-xs font-semibold bg-blue-50 text-[#0F2744] min-h-[40px]"
              >
                History
              </button>
              {hasPermission('admin_stock_correction') && (
                <button
                  type="button"
                  onClick={() => {
                    setCorrectTarget(c);
                    setCorrectStatus(
                      c.status === 'Full – Available' ? 'Empty – Returned' : 'Full – Available'
                    );
                    setCorrectReason('');
                  }}
                  className="p-2.5 rounded-xl bg-amber-50 text-amber-800 min-h-[40px]"
                  aria-label="Admin Status Correction"
                >
                  <Wrench className="w-4 h-4" />
                </button>
              )}
              {hasPermission('delete_records') && (
                <button
                  type="button"
                  onClick={() => setDeleteTarget(c)}
                  className="p-2.5 rounded-xl bg-rose-50 text-rose-700 min-h-[40px]"
                  aria-label="Delete Unused Cylinder"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        )}
        emptyTitle="No cylinders found"
        emptyDescription="Add a physical cylinder manually or clear your search filters."
      />

      {/* Add / Edit Cylinder Modal (Manual Serial Number Only) */}
      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title={
          editingCylinder
            ? `Edit Cylinder (${editingCylinder.cylinderNumber})`
            : 'Add Cylinder (Manual Serial Number)'
        }
        subtitle="Enter the exact engraved number printed on the cylinder. Numbers are never auto-generated."
        footer={
          <>
            <button
              type="button"
              onClick={() => setAddOpen(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="add-cylinder-form"
              disabled={Boolean(duplicateCheck)}
              className="px-5 py-2 text-sm font-semibold text-white bg-[#0F2744] hover:bg-blue-800 rounded-lg disabled:opacity-40"
            >
              {editingCylinder ? 'Save Changes' : 'Save Cylinder'}
            </button>
          </>
        }
      >
        <form id="add-cylinder-form" onSubmit={handleSaveCylinder} className="space-y-4">
          {addError && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700 font-medium">
              {addError}
            </div>
          )}

          <div>
            <FormInput
              label="Cylinder Number (Manual Entry)"
              required
              value={cylForm.cylinderNumber}
              onChange={(e) =>
                setCylForm({ ...cylForm, cylinderNumber: e.target.value.toUpperCase() })
              }
              placeholder="Enter engraved cylinder number"
            />
            {normalizedDraft && (
              <div className="mt-1.5 flex items-center gap-1.5 text-xs">
                {duplicateCheck ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 w-full p-2.5 rounded-lg bg-rose-50 border border-rose-200">
                    <div className="flex items-start gap-1.5 text-rose-700 font-semibold">
                      <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0 mt-0.5" />
                      <span>
                        Duplicate warning: <strong>{duplicateCheck.cylinderNumber}</strong> already exists ({duplicateCheck.type} {formatCylinderSize(duplicateCheck.cylinderSize)} — {duplicateCheck.status}). Existing records are never overwritten.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => openEditModal(duplicateCheck)}
                      className="px-2.5 py-1 rounded-md bg-rose-700 hover:bg-rose-800 text-white font-semibold shrink-0"
                    >
                      Edit Existing
                    </button>
                  </div>
                ) : (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                    <span className="text-emerald-700 font-semibold">
                      Cylinder number is available.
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
              value={cylForm.type}
              onChange={(e) => setCylForm({ ...cylForm, type: e.target.value })}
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
              value={cylForm.cylinderSize}
              onChange={(e) =>
                setCylForm({ ...cylForm, cylinderSize: e.target.value as CylinderSizeCode })
              }
            >
              {CYLINDER_SIZES.map((sz) => (
                <option key={sz.code} value={sz.code}>
                  {sz.label}
                </option>
              ))}
            </FormSelect>
          </div>

          {!editingCylinder && (
            <FormSelect
              label="Initial Status"
              value={cylForm.status}
              onChange={(e) => setCylForm({ ...cylForm, status: e.target.value as CylinderStatus })}
            >
              <option value="Full – Available">Full – Available</option>
              <option value="Empty – Returned">Empty – Returned</option>
              <option value="Empty – Waiting for Refill">Empty – Waiting for Refill</option>
              <option value="Under Maintenance">Under Maintenance</option>
            </FormSelect>
          )}

          <FormTextarea
            label="Notes (Optional)"
            rows={2}
            value={cylForm.notes}
            onChange={(e) => setCylForm({ ...cylForm, notes: e.target.value })}
          />
        </form>
      </Modal>

      {/* Update Stock Movement Modal */}
      <Modal
        open={stockModalOpen}
        onClose={() => setStockModalOpen(false)}
        title="Update Cylinder Stock Status"
        subtitle="Move empty cylinders for refill, mark refilled full stock IN, or move to maintenance."
        size="lg"
        footer={
          <>
            <button
              type="button"
              onClick={() => setStockModalOpen(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="stock-move-form"
              className="px-5 py-2 text-sm font-semibold text-white bg-[#0F2744] hover:bg-blue-800 rounded-lg"
            >
              Update Stock
            </button>
          </>
        }
      >
        <form id="stock-move-form" onSubmit={handleStockMove} className="space-y-4">
          {stockError && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700 font-medium">
              {stockError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormSelect
              label="Stock Action"
              value={movementType}
              onChange={(e) => {
                const next = e.target.value as MovementType;
                setMovementType(next);
                setNewStatus(getAllowedTargetStatuses(next)[0]);
              }}
            >
              {STOCK_MOVEMENT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </FormSelect>

            <FormSelect
              label="New Status"
              value={newStatus}
              onChange={(e) => setNewStatus(e.target.value as CylinderStatus)}
            >
              {allowedTargets.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </FormSelect>
          </div>

          <CylinderNumberInput
            label="Cylinder Numbers"
            mode="STOCK"
            values={cylinderNumbers}
            onChange={setCylinderNumbers}
            allCylinders={state.cylinders}
            suggestions={quickPickSuggestions}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormInput
              label="Reference Number (Challan / Slip)"
              required
              value={referenceNumber}
              onChange={(e) => setReferenceNumber(e.target.value)}
              placeholder="e.g., PLANT-OUT-102"
            />
            <FormInput
              label="Remarks (Optional)"
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
            />
          </div>
        </form>
      </Modal>

      {/* Cylinder History Modal */}
      <Modal
        open={Boolean(historyCylinder)}
        onClose={() => setHistoryCylinder(null)}
        title={`Cylinder History: ${historyCylinder?.cylinderNumber || ''}`}
        subtitle={
          historyCylinder
            ? `${historyCylinder.type} • ${formatCylinderSize(historyCylinder.cylinderSize)} • ${historyCylinder.status}`
            : ''
        }
        size="lg"
      >
        {historyCylinder && (
          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2.5">Date</th>
                  <th className="px-3 py-2.5">Action</th>
                  <th className="px-3 py-2.5">Status Change</th>
                  <th className="px-3 py-2.5">Reference / Customer</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {cylinderHistory.map((m) => (
                  <tr key={m.id}>
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      {formatDateTimeDisplay(m.date)}
                    </td>
                    <td className="px-3 py-2.5 font-semibold">{m.movementType}</td>
                    <td className="px-3 py-2.5">
                      {m.previousStatus} → <strong>{m.newStatus}</strong>
                    </td>
                    <td className="px-3 py-2.5">
                      <span className="font-mono">{m.referenceNumber}</span>
                      {m.customerName && (
                        <span className="block text-slate-500">{m.customerName}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Modal>

      {/* Delete Unused Cylinder Confirmation */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={async () => {
          if (!deleteTarget) return;
          await deleteCylinderAction(deleteTarget.id);
          setDeleteTarget(null);
        }}
        title={`Delete Cylinder ${deleteTarget?.cylinderNumber || ''}?`}
        description="Only unused cylinders with no bill or movement history can be permanently deleted."
        confirmLabel="Delete Cylinder"
      />

      {/* Admin Status Correction Modal */}
      <Modal
        open={Boolean(correctTarget)}
        onClose={() => setCorrectTarget(null)}
        title={`Admin Status Correction: ${correctTarget?.cylinderNumber || ''}`}
        subtitle={`Current status: ${correctTarget?.status || ''}`}
        footer={
          <>
            <button
              type="button"
              onClick={() => setCorrectTarget(null)}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={async () => {
                if (!correctTarget) return;
                const res = await adminCorrectCylinderStatusAction(
                  correctTarget.id,
                  correctStatus,
                  correctReason
                );
                if (res.ok) setCorrectTarget(null);
              }}
              className="px-5 py-2 text-sm font-semibold text-white bg-[#0F2744] hover:bg-blue-800 rounded-lg"
            >
              Apply Correction
            </button>
          </>
        }
      >
        <div className="space-y-4">
          <FormSelect
            label="Corrected Warehouse Status"
            value={correctStatus}
            onChange={(e) => setCorrectStatus(e.target.value as CylinderStatus)}
          >
            <option value="Full – Available">Full – Available</option>
            <option value="Empty – Returned">Empty – Returned</option>
            <option value="Empty – Waiting for Refill">Empty – Waiting for Refill</option>
            <option value="Under Maintenance">Under Maintenance</option>
          </FormSelect>
          <FormTextarea
            label="Mandatory Correction Reason"
            required
            rows={2}
            value={correctReason}
            onChange={(e) => setCorrectReason(e.target.value)}
            placeholder="Explain why this admin status correction is required..."
          />
        </div>
      </Modal>
    </div>
  );
};
