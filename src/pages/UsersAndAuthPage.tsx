import React, { useState } from 'react';
import { Edit3, LogIn, Plus, Shield } from 'lucide-react';
import { DataTable, type DataTableColumn } from '../components/DataTable';
import { FormInput, FormSelect } from '../components/FormInput';
import { Modal } from '../components/Modal';
import { StatusBadge } from '../components/StatusBadge';
import { useErp } from '../context/ErpContext';
import type { AppUser, StaffPermissionKey, UserRole } from '../types';
import { formatDateTimeDisplay } from '../utils/formatters';

const ALL_PERMISSIONS: Array<{ key: StaffPermissionKey; label: string }> = [
  { key: 'dashboard', label: 'Dashboard' },
  { key: 'billing', label: 'New Billing & Bill Search' },
  { key: 'customers', label: 'Customers & Ledger' },
  { key: 'cylinders', label: 'Cylinder Registry' },
  { key: 'stock', label: 'Stock Management' },
  { key: 'payments', label: 'Payments & Credit' },
  { key: 'transport', label: 'Transport Revenue' },
  { key: 'reports', label: 'Reports & CSV Export' },
  { key: 'reverse_invoice', label: 'Reverse / Cancel Invoice' },
  { key: 'settings', label: 'Company Settings' },
  { key: 'users', label: 'User & Role Management' },
];

export const UsersAndAuthPage: React.FC = () => {
  const { state, currentUser, saveUserAction, loginAsUser } = useErp();

  const [modalOpen, setModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<AppUser | null>(null);
  const [form, setForm] = useState<AppUser>({
    id: '',
    name: '',
    username: '',
    email: '',
    phone: '',
    role: 'Staff',
    active: true,
    permissions: ['dashboard', 'billing', 'customers'],
    lastLogin: new Date().toISOString().slice(0, 19),
  });

  const openNewUser = () => {
    setEditingUser(null);
    setForm({
      id: `USR-${Date.now()}`,
      name: '',
      username: '',
      email: '',
      phone: '',
      role: 'Staff',
      active: true,
      permissions: ['dashboard', 'billing', 'customers', 'payments'],
      lastLogin: new Date().toISOString().slice(0, 19),
    });
    setModalOpen(true);
  };

  const openEditUser = (u: AppUser) => {
    setEditingUser(u);
    setForm({ ...u, permissions: [...u.permissions] });
    setModalOpen(true);
  };

  const togglePermission = (perm: StaffPermissionKey) => {
    setForm((prev) => ({
      ...prev,
      permissions: prev.permissions.includes(perm)
        ? prev.permissions.filter((p) => p !== perm)
        : [...prev.permissions, perm],
    }));
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    const payload: AppUser =
      form.role === 'Admin'
        ? { ...form, permissions: ALL_PERMISSIONS.map((p) => p.key) }
        : form;
    const res = saveUserAction(payload);
    if (res.ok) setModalOpen(false);
  };

  const columns: DataTableColumn<AppUser>[] = [
    {
      key: 'name',
      header: 'User',
      render: (u) => (
        <div>
          <div className="font-semibold text-slate-900">
            {u.name}{' '}
            {currentUser?.id === u.id && (
              <span className="ml-1 text-[10px] px-1.5 py-0.5 rounded bg-blue-100 text-blue-800 font-bold">
                CURRENT
              </span>
            )}
          </div>
          <div className="text-xs font-mono text-slate-500">
            @{u.username} • {u.email}
          </div>
        </div>
      ),
    },
    {
      key: 'role',
      header: 'Role',
      render: (u) => <StatusBadge status={u.role} />,
    },
    {
      key: 'status',
      header: 'Account State',
      render: (u) => <StatusBadge status={u.active ? 'Active' : 'Inactive'} />,
    },
    {
      key: 'permissions',
      header: 'Permissions',
      render: (u) => (
        <div className="text-xs text-slate-600 max-w-sm">
          {u.role === 'Admin'
            ? 'Full Administrative Access'
            : `${u.permissions.length} modules enabled`}
        </div>
      ),
    },
    {
      key: 'lastLogin',
      header: 'Last Active',
      render: (u) => (
        <span className="text-xs text-slate-500">{formatDateTimeDisplay(u.lastLogin)}</span>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      render: (u) => (
        <div className="inline-flex items-center gap-1.5">
          {u.active && currentUser?.id !== u.id && (
            <button
              type="button"
              onClick={() => loginAsUser(u.id)}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold bg-blue-50 text-blue-700 hover:bg-blue-100"
            >
              <LogIn className="w-3.5 h-3.5" />
              Switch Role
            </button>
          )}
          <button
            type="button"
            onClick={() => openEditUser(u)}
            className="p-1.5 rounded-md text-slate-600 hover:bg-slate-100 hover:text-blue-700"
            title="Edit User & Permissions"
          >
            <Edit3 className="w-4 h-4" />
          </button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 flex items-start gap-3 text-xs text-amber-900">
        <Shield className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
        <div>
          <p className="font-bold">Mock Authentication & Role-Based Access UI (Phase 1)</p>
          <p className="mt-0.5">
            This interface demonstrates Admin & Staff role management and configurable module
            permissions using mock local state. Production authentication and Row-Level Security
            (RLS) will be enforced via <strong>Supabase Authentication + PostgreSQL</strong> in
            Phase 2.
          </p>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Admin & Staff Management</h2>
          <p className="text-xs text-slate-500">
            Configure staff access permissions or test role-based navigation via &ldquo;Switch
            Role&rdquo;.
          </p>
        </div>
        <button
          type="button"
          onClick={openNewUser}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
        >
          <Plus className="w-4 h-4" />
          Add Staff / Admin
        </button>
      </div>

      <DataTable data={state.users} columns={columns} keyExtractor={(u) => u.id} />

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingUser ? `Edit User: ${editingUser.name}` : 'Create Staff / Admin Account'}
        size="lg"
        footer={
          <>
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="user-form"
              className="px-4 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-700 rounded-lg"
            >
              Save User
            </button>
          </>
        }
      >
        <form id="user-form" onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormInput
              label="Full Name"
              required
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
            />
            <FormInput
              label="Username"
              required
              value={form.username}
              onChange={(e) => setForm({ ...form, username: e.target.value })}
            />
            <FormInput
              label="Email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
            />
            <FormInput
              label="Phone"
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
            />
            <FormSelect
              label="Role"
              value={form.role}
              onChange={(e) => setForm({ ...form, role: e.target.value as UserRole })}
            >
              <option value="Staff">Staff</option>
              <option value="Admin">Admin</option>
            </FormSelect>
            <FormSelect
              label="Status"
              value={form.active ? 'active' : 'inactive'}
              onChange={(e) => setForm({ ...form, active: e.target.value === 'active' })}
            >
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </FormSelect>
          </div>

          {form.role === 'Staff' ? (
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-700">
                Configurable Staff Permissions
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-3 rounded-xl bg-slate-50 border border-slate-200">
                {ALL_PERMISSIONS.map((perm) => (
                  <label
                    key={perm.key}
                    className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={form.permissions.includes(perm.key)}
                      onChange={() => togglePermission(perm.key)}
                      className="w-4 h-4 accent-blue-600 rounded"
                    />
                    <span>{perm.label}</span>
                  </label>
                ))}
              </div>
            </div>
          ) : (
            <div className="p-3 rounded-lg bg-blue-50 border border-blue-200 text-xs text-blue-800">
              Admin accounts automatically hold full permissions across all modules.
            </div>
          )}
        </form>
      </Modal>
    </div>
  );
};
