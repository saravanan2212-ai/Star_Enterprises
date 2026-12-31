import React, { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Building2,
  Database,
  Download,
  Edit3,
  FileText,
  Flame,
  LogIn,
  Plus,
  RotateCcw,
  Save,
  Shield,
  ShieldCheck,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { AdminSecuritySection } from '../components/AdminSecuritySection';
import { BrandLogo } from '../components/BrandLogo';
import { FormInput, FormSelect, FormTextarea } from '../components/FormInput';
import { Modal } from '../components/Modal';
import { StatusBadge } from '../components/StatusBadge';
import { useErp } from '../context/ErpContext';
import { GST_RATE_PRESETS } from '../services/gstUtils';
import {
  CYLINDER_SIZES,
  type AppSettings,
  type AppUser,
  type GstMode,
  type InvoiceFormat,
  type StaffPermissionKey,
} from '../types';
import {
  formatDateTimeDisplay,
  getTodayISO,
  makePriceKey,
} from '../utils/formatters';

type SettingsTab = 'company' | 'bill' | 'cylinder' | 'users' | 'security' | 'backup';

const STAFF_PERMISSIONS: Array<{ key: StaffPermissionKey; label: string; adminOnlyNote?: boolean }> = [
  { key: 'dashboard', label: 'Dashboard' },
  { key: 'billing', label: 'New Bill & Bill Search' },
  { key: 'customers', label: 'Customers' },
  { key: 'stock', label: 'Cylinder Stock' },
  { key: 'empty_returns', label: 'Empty Return' },
  { key: 'payments', label: 'Payments' },
  { key: 'reports', label: 'Reports' },
  { key: 'delete_records', label: 'Delete / Archive Eligible Records (Admin)', adminOnlyNote: true },
  { key: 'reverse_invoice', label: 'Cancel Invoices (Admin)', adminOnlyNote: true },
  { key: 'reverse_payments', label: 'Reverse Payments (Admin)', adminOnlyNote: true },
  { key: 'admin_stock_correction', label: 'Admin Stock Status Corrections (Admin)', adminOnlyNote: true },
  { key: 'settings', label: 'Manage Company Settings (Admin)', adminOnlyNote: true },
  { key: 'users', label: 'Manage Users (Admin)', adminOnlyNote: true },
  { key: 'backups', label: 'Access Backups (Admin)', adminOnlyNote: true },
];

export const SettingsPage: React.FC = () => {
  const {
    state,
    currentUser,
    hasPermission,
    legacyInspection,
    updateSettingsAction,
    updateAdminRegisteredMobile,
    saveUserAction,
    exportBackupAction,
    importBackupAction,
    exportLegacyBackupJson,
    migrateLegacyDataToCloud,
    refreshLegacyInspection,
    notify,
  } = useErp();
  const navigate = useNavigate();

  const [activeTab, setActiveTab] = useState<SettingsTab>('company');
  const [form, setForm] = useState<AppSettings>(() => structuredClone(state.settings));
  const [newType, setNewType] = useState('');
  const [migratingLegacy, setMigratingLegacy] = useState(false);
  const [legacyBackupExported, setLegacyBackupExported] = useState(false);
  const [migrationMessage, setMigrationMessage] = useState<string | null>(null);
  const [backupError, setBackupError] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);

  // User Management modal
  const [userModalOpen, setUserModalOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<AppUser | null>(null);
  const [userModalError, setUserModalError] = useState('');
  const [userForm, setUserForm] = useState<AppUser>({
    id: '',
    name: '',
    username: '',
    email: '',
    phone: '',
    role: 'Staff',
    active: true,
    permissions: ['dashboard', 'billing', 'customers', 'stock', 'empty_returns', 'payments'],
    lastLogin: '',
  });

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    await updateSettingsAction({
      ...form,
      adminProfile: state.settings.adminProfile,
    });
  };

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setForm((prev) => ({ ...prev, companyLogoUrl: reader.result as string }));
      }
    };
    reader.readAsDataURL(file);
  };

  const addType = () => {
    const clean = newType.trim();
    if (!clean || form.cylinderTypes.includes(clean)) return;
    setForm((prev) => ({ ...prev, cylinderTypes: [...prev.cylinderTypes, clean] }));
    setNewType('');
  };

  const removeType = (t: string) => {
    if (form.cylinderTypes.length <= 1) return;
    setForm((prev) => ({
      ...prev,
      cylinderTypes: prev.cylinderTypes.filter((x) => x !== t),
    }));
  };

  const openAddStaff = () => {
    setEditingUser(null);
    setUserModalError('');
    setUserForm({
      id: `USR-${Date.now()}`,
      name: '',
      username: '',
      email: '',
      phone: '',
      role: 'Staff',
      active: true,
      permissions: ['dashboard', 'billing', 'customers', 'stock', 'empty_returns', 'payments'],
      lastLogin: '',
    });
    setUserModalOpen(true);
  };

  const openEditStaff = (u: AppUser) => {
    setEditingUser(u);
    setUserModalError('');
    setUserForm({ ...u, permissions: [...u.permissions] });
    setUserModalOpen(true);
  };

  const toggleStaffActive = async (u: AppUser) => {
    await saveUserAction({ ...u, active: !u.active });
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setUserModalError('');
    const cleanEmail = userForm.email.trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setUserModalError('Enter a valid email address so this user can link with Supabase Auth.');
      return;
    }
    const payload: AppUser =
      userForm.role === 'Admin'
        ? {
            ...userForm,
            email: cleanEmail,
            permissions: STAFF_PERMISSIONS.map((p) => p.key),
          }
        : {
            ...userForm,
            email: cleanEmail,
          };
    const res = await saveUserAction(payload);
    if (!res.ok) {
      setUserModalError(res.error);
      return;
    }
    setUserModalOpen(false);
  };

  const handleExportBackup = () => {
    const json = exportBackupAction();
    if (!json) return;
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `star-enterprises-backup-${getTodayISO()}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleImportBackup = (e: React.ChangeEvent<HTMLInputElement>) => {
    setBackupError('');
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      if (typeof reader.result === 'string') {
        const res = await importBackupAction(reader.result);
        if (!res.ok) setBackupError(res.error || 'Import failed.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleExportLegacyBackup = () => {
    const json = exportLegacyBackupJson();
    if (!json) return;
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `star-enterprises-legacy-local-backup-${getTodayISO()}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    setLegacyBackupExported(true);
  };

  const handleMigrateLegacyToCloud = async () => {
    setMigratingLegacy(true);
    setMigrationMessage(null);
    setBackupError('');
    const res = await migrateLegacyDataToCloud();
    setMigratingLegacy(false);
    if (!res.ok) {
      setBackupError(res.error || 'Migration failed.');
      return;
    }
    setMigrationMessage(res.summary || 'Legacy data migrated safely to Supabase.');
    refreshLegacyInspection();
  };

  const TABS: Array<{ key: SettingsTab; label: string; icon: React.FC<{ className?: string }> }> = [
    { key: 'company', label: 'Company Information', icon: Building2 },
    { key: 'bill', label: 'Billing Settings', icon: FileText },
    { key: 'cylinder', label: 'Cylinder Types & Sizes', icon: Flame },
    { key: 'users', label: 'User Management', icon: Users },
    { key: 'security', label: 'Admin Security', icon: ShieldCheck },
    { key: 'backup', label: 'Backup & Restore', icon: Database },
  ];

  return (
    <div className="space-y-6 max-w-5xl">
      {/* Mobile Compact Settings List + Desktop Tabs */}
      <div className="bg-slate-50 border border-slate-200 rounded-2xl p-2 grid grid-cols-2 sm:flex sm:flex-wrap gap-2">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`inline-flex items-center justify-center sm:justify-start gap-2 px-3 sm:px-4 py-2.5 min-h-[44px] rounded-xl text-xs sm:text-sm font-semibold transition-colors ${
                active
                  ? 'bg-[#0F2744] text-white shadow-xs'
                  : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate">{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: COMPANY SETTINGS */}
      {activeTab === 'company' && (
        <form
          onSubmit={handleSaveSettings}
          className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5 shadow-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
            <div>
              <h2 className="text-lg font-bold text-[#0F2744]">Company Settings</h2>
              <p className="text-sm text-slate-500">
                Manage official company logo, name, address, and contact details.
              </p>
            </div>
            <button
              type="submit"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0F2744] hover:bg-blue-800 text-white text-sm font-semibold"
            >
              <Save className="w-4 h-4" />
              Save Company Settings
            </button>
          </div>

          {/* Logo Section */}
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <BrandLogo
                companyName={form.companyName}
                logoUrl={form.companyLogoUrl}
                size="lg"
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={logoInputRef}
                type="file"
                accept="image/*"
                onChange={handleLogoUpload}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => logoInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-xs font-semibold text-slate-800"
              >
                <Upload className="w-3.5 h-3.5" />
                Upload New Logo
              </button>
              <button
                type="button"
                onClick={() =>
                  setForm((prev) => ({ ...prev, companyLogoUrl: '/star-enterprises-logo.jpg' }))
                }
                className="px-3.5 py-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-xs font-semibold text-slate-700"
              >
                Use Official Logo
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormInput
              label="Company Name"
              required
              value={form.companyName}
              onChange={(e) => setForm({ ...form, companyName: e.target.value })}
            />
            <FormInput
              label="Mobile Number"
              required
              value={form.contactNumber}
              onChange={(e) => setForm({ ...form, contactNumber: e.target.value })}
            />
            <FormInput
              label="Contact Email"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
            />
            <FormInput
              label="GSTIN"
              value={form.gstin}
              onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })}
            />
          </div>

          <FormTextarea
            label="Company Address"
            required
            rows={2}
            value={form.companyAddress}
            onChange={(e) => setForm({ ...form, companyAddress: e.target.value })}
          />
        </form>
      )}

      {/* TAB 2: BILL SETTINGS */}
      {activeTab === 'bill' && (
        <form
          onSubmit={handleSaveSettings}
          className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5 shadow-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
            <div>
              <h2 className="text-lg font-bold text-[#0F2744]">Bill Settings</h2>
              <p className="text-sm text-slate-500">
                Configure bill prefix, GST defaults, transport fee, and print format.
              </p>
            </div>
            <button
              type="submit"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0F2744] hover:bg-blue-800 text-white text-sm font-semibold"
            >
              <Save className="w-4 h-4" />
              Save Bill Settings
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            <FormInput
              label="Bill Number Prefix"
              required
              value={form.invoicePrefix}
              onChange={(e) =>
                setForm({ ...form, invoicePrefix: e.target.value.toUpperCase() })
              }
            />
            <FormInput
              label="Default Transport Fee (₹)"
              type="number"
              min={0}
              step="0.01"
              emptyBehavior="preserve-empty"
              value={form.defaultTransportFee}
              placeholder="0"
              onValueChange={(num) =>
                setForm({
                  ...form,
                  defaultTransportFee: num,
                })
              }
            />
            <FormSelect
              label="Invoice Format"
              value={form.invoiceFormat}
              onChange={(e) =>
                setForm({ ...form, invoiceFormat: e.target.value as InvoiceFormat })
              }
            >
              <option value="Standard A4">Standard A4</option>
              <option value="Compact Receipt">Compact Receipt</option>
            </FormSelect>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-4">
            <label className="flex items-center gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={form.gstDefaultEnabled}
                onChange={(e) =>
                  setForm({ ...form, gstDefaultEnabled: e.target.checked })
                }
                className="w-4 h-4 accent-[#0F2744] rounded"
              />
              <span className="text-sm font-bold text-slate-800">
                Enable GST by default when creating a new bill
              </span>
            </label>

            <div className="space-y-3">
              <div>
                <span className="block text-xs font-semibold text-slate-600 mb-1.5">
                  Quick GST Slabs (Default: 18% — or enter custom %)
                </span>
                <div className="flex flex-wrap gap-2">
                  {GST_RATE_PRESETS.map((rate) => (
                    <button
                      key={rate}
                      type="button"
                      onClick={() => setForm({ ...form, defaultGstRate: rate })}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition ${
                        form.defaultGstRate === rate
                          ? 'bg-[#0F2744] text-white border-[#0F2744]'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      {rate}%{rate === 18 ? ' (Default)' : ''}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <FormInput
                  label="Default GST Rate (%)"
                  type="number"
                  min={0}
                  max={100}
                  step="0.5"
                  emptyBehavior="preserve-empty"
                  value={form.defaultGstRate}
                  placeholder="0"
                  onValueChange={(num) =>
                    setForm({
                      ...form,
                      defaultGstRate: Math.max(0, Math.min(100, num)),
                    })
                  }
                  hint="Supports 0%, 5%, 12%, 18%, 28% or any custom percentage. Older bills keep their saved rate."
                />
                <FormSelect
                  label="Default GST Mode"
                  value={form.defaultGstMode}
                  onChange={(e) =>
                    setForm({ ...form, defaultGstMode: e.target.value as GstMode })
                  }
                >
                  <option value="Intra-State (CGST + SGST)">Intra-State (CGST + SGST)</option>
                  <option value="Inter-State (IGST)">Inter-State (IGST)</option>
                </FormSelect>
              </div>
            </div>
          </div>
        </form>
      )}

      {/* TAB 3: CYLINDER SETTINGS */}
      {activeTab === 'cylinder' && (
        <form
          onSubmit={handleSaveSettings}
          className="bg-white border border-slate-200 rounded-2xl p-6 space-y-6 shadow-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
            <div>
              <h2 className="text-lg font-bold text-[#0F2744]">Cylinder Settings</h2>
              <p className="text-sm text-slate-500">
                Manage Cylinder Types, Cylinder Sizes, and default prices.
              </p>
            </div>
            <button
              type="submit"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#0F2744] hover:bg-blue-800 text-white text-sm font-semibold"
            >
              <Save className="w-4 h-4" />
              Save Cylinder Settings
            </button>
          </div>

          {/* Cylinder Types */}
          <div className="space-y-3">
            <h3 className="text-sm font-bold text-slate-800">Cylinder Types</h3>
            <div className="flex flex-wrap gap-2">
              {form.cylinderTypes.map((t) => (
                <span
                  key={t}
                  className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-slate-100 border border-slate-300 text-sm font-semibold text-slate-800"
                >
                  {t}
                  {form.cylinderTypes.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeType(t)}
                      className="text-slate-400 hover:text-rose-600"
                      aria-label={`Remove ${t}`}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </span>
              ))}
            </div>
            <div className="flex gap-2 max-w-xs">
              <input
                type="text"
                value={newType}
                onChange={(e) => setNewType(e.target.value)}
                placeholder="Add category e.g. Industrial"
                className="flex-1 px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
              <button
                type="button"
                onClick={addType}
                className="inline-flex items-center gap-1 px-3.5 py-2 text-xs font-semibold text-white bg-[#0F2744] hover:bg-blue-800 rounded-lg"
              >
                <Plus className="w-3.5 h-3.5" />
                Add
              </button>
            </div>
          </div>

          {/* Standard Cylinder Sizes */}
          <div className="space-y-3 pt-2 border-t border-slate-200">
            <h3 className="text-sm font-bold text-slate-800">Standard Cylinder Sizes</h3>
            <div className="flex flex-wrap gap-2">
              {CYLINDER_SIZES.map((sz) => (
                <span
                  key={sz.code}
                  className="inline-flex items-center px-3.5 py-1.5 rounded-full bg-blue-50 border border-blue-200 text-sm font-semibold text-[#0F2744]"
                >
                  {sz.label}
                </span>
              ))}
            </div>
          </div>

          {/* Default Prices */}
          <div className="space-y-3 pt-2 border-t border-slate-200">
            <h3 className="text-sm font-bold text-slate-800">Default Cylinder Rates (₹)</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {form.cylinderTypes.flatMap((t) =>
                CYLINDER_SIZES.map((sz) => {
                  const key = makePriceKey(t, sz.code);
                  return (
                    <FormInput
                      key={key}
                      label={`${t} (${sz.label}) Price (₹)`}
                      type="number"
                      min={0}
                      step="0.01"
                      emptyBehavior="preserve-empty"
                      value={form.defaultPrices[key] ?? 0}
                      placeholder="0"
                      onValueChange={(num) =>
                        setForm({
                          ...form,
                          defaultPrices: {
                            ...form.defaultPrices,
                            [key]: num,
                          },
                        })
                      }
                    />
                  );
                })
              )}
            </div>
          </div>
        </form>
      )}

      {/* TAB 4: USER MANAGEMENT */}
      {activeTab === 'users' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-5 shadow-xs">
          {!hasPermission('users') ? (
            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-700 font-medium">
              Only the Administrator can manage user accounts and permissions.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-slate-200">
            <div>
              <h2 className="text-lg font-bold text-[#0F2744]">User Management</h2>
              <p className="text-sm text-slate-500">
                Manage Admin & Staff accounts, enable/disable access, and set staff permissions.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => navigate('/login')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-sm font-semibold text-slate-700"
              >
                <LogIn className="w-4 h-4" />
                Open Login Screen
              </button>
              <button
                type="button"
                onClick={openAddStaff}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0F2744] hover:bg-blue-800 text-white text-sm font-semibold"
              >
                <Plus className="w-4 h-4" />
                Add Staff
              </button>
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-blue-50 border border-blue-200 flex items-start gap-2.5 text-xs text-blue-900">
            <Shield className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
            <span>
              <strong>Supabase Security Active:</strong> Permissions are enforced on the server via
              Supabase Authentication & PostgreSQL Row-Level Security (RLS). Invite staff emails via
              Supabase Auth so each device signs in with its own credentials.
            </span>
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-semibold">Name</th>
                  <th className="px-4 py-3 font-semibold">Role</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold">Permissions</th>
                  <th className="px-4 py-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {state.users.map((u) => (
                  <tr key={u.id}>
                    <td className="px-4 py-3">
                      <div className="font-bold text-slate-900">
                        {u.name}{' '}
                        {currentUser?.id === u.id && (
                          <span className="text-[10px] px-2 py-0.5 rounded bg-blue-100 text-blue-800 ml-1">
                            ACTIVE
                          </span>
                        )}
                      </div>
                      <div className="text-xs font-mono text-slate-500">@{u.username}</div>
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={u.role} />
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={u.active ? 'Active' : 'Inactive'} />
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {u.role === 'Admin'
                        ? 'Full Admin Access'
                        : `${u.permissions.length} sections allowed`}
                    </td>
                    <td className="px-4 py-3 text-right space-x-2 whitespace-nowrap">
                      {u.role !== 'Admin' && (
                        <>
                          <button
                            type="button"
                            onClick={() => openEditStaff(u)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700"
                          >
                            <Edit3 className="w-3 h-3" />
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleStaffActive(u)}
                            className={`px-2.5 py-1 rounded-lg text-xs font-semibold ${
                              u.active
                                ? 'bg-rose-50 text-rose-700 hover:bg-rose-100'
                                : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                            }`}
                          >
                            {u.active ? 'Disable' : 'Enable'}
                          </button>
                        </>
                      )}
                      {u.role === 'Admin' && (
                        <span className="text-xs font-semibold text-slate-400">
                          Primary Admin
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
            </>
          )}
        </div>
      )}

      {/* TAB 5: ADMIN SECURITY */}
      {activeTab === 'security' && (
        <AdminSecuritySection
          adminId={currentUser?.id || 'USR-ADMIN'}
          adminName={state.settings.adminProfile.name || state.settings.companyName || 'STAR ENTERPRISES'}
          companyLogoUrl={state.settings.companyLogoUrl}
          registeredMobile={
            state.settings.adminProfile.phone ||
            state.users.find((u) => u.role === 'Admin')?.phone ||
            ''
          }
          isAdminRole={currentUser?.role === 'Admin'}
          onMobileUpdated={(update) => {
            const res = updateAdminRegisteredMobile(update);
            if (res.ok) {
              setForm((prev) => ({
                ...prev,
                adminProfile: { ...prev.adminProfile, phone: res.data.mobile },
              }));
            }
          }}
          onNotify={notify}
        />
      )}

      {/* TAB 6: BACKUP */}
      {activeTab === 'backup' && (
        <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-6 shadow-xs">
          <div className="pb-4 border-b border-slate-200">
            <h2 className="text-lg font-bold text-[#0F2744]">Data Backup & Restore</h2>
            <p className="text-sm text-slate-500">
              Export your complete billing, customer, and cylinder stock data or restore from a
              backup file. (Administrator only)
            </p>
          </div>

          {!hasPermission('backups') ? (
            <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-700 font-medium">
              Only the Administrator can export, import, or reset backups.
            </div>
          ) : (
            <>
              {backupError && (
                <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-700">
                  {backupError}
                </div>
              )}

              <div className="flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={handleExportBackup}
                  className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-[#0F2744] hover:bg-blue-800 text-white text-sm font-semibold"
                >
                  <Download className="w-4 h-4" />
                  Export Data (JSON Backup)
                </button>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="application/json,.json"
                  onChange={handleImportBackup}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-white border border-slate-300 hover:bg-slate-50 text-[#0F2744] text-sm font-semibold"
                >
                  <Upload className="w-4 h-4" />
                  Import Backup to Cloud
                </button>
              </div>

              {/* Safe Legacy Browser Storage Inspection & Migration */}
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-bold text-[#0F2744]">
                      Legacy Local Data Migration
                    </h3>
                    <p className="text-xs text-slate-600">
                      Safely inspect genuine pre-cloud browser records, download a JSON backup
                      first, and import into Supabase without duplicates or overwriting existing cloud data.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={refreshLegacyInspection}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Re-scan Local
                  </button>
                </div>

                {!legacyInspection.found || !legacyInspection.hasGenuineRecords ? (
                  <p className="text-xs text-slate-500">
                    No genuine legacy browser records found to migrate.
                    {legacyInspection.demoExcludedCount > 0 &&
                      ` (${legacyInspection.demoExcludedCount} demo/sample entries excluded automatically.)`}
                  </p>
                ) : (
                  <div className="space-y-3">
                    <div className="text-xs text-slate-700 font-medium">
                      Found genuine local records: {legacyInspection.customerCount} customers,{' '}
                      {legacyInspection.cylinderCount} cylinders, {legacyInspection.invoiceCount}{' '}
                      invoices, {legacyInspection.paymentCount} payments,{' '}
                      {legacyInspection.movementCount} movements
                      {legacyInspection.demoExcludedCount > 0 &&
                        ` (${legacyInspection.demoExcludedCount} demo records excluded)`}.
                    </div>
                    <div className="flex flex-wrap gap-2.5">
                      <button
                        type="button"
                        onClick={handleExportLegacyBackup}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 text-xs font-semibold text-[#0F2744]"
                      >
                        <Download className="w-3.5 h-3.5" />
                        1. Export Pre-Migration Backup
                      </button>
                      <button
                        type="button"
                        disabled={!legacyBackupExported || migratingLegacy}
                        onClick={handleMigrateLegacyToCloud}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold disabled:opacity-50"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        {migratingLegacy
                          ? 'Migrating to Supabase...'
                          : '2. Import Genuine Records to Supabase'}
                      </button>
                    </div>
                  </div>
                )}

                {migrationMessage && (
                  <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 font-medium">
                    {migrationMessage}
                  </div>
                )}
              </div>
            </>
          )}

          {/* Backup History */}
          <div>
            <h3 className="text-sm font-bold text-slate-800 mb-3">Backup History</h3>
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th className="px-4 py-2.5 font-semibold">Date & Time</th>
                    <th className="px-4 py-2.5 font-semibold">Type</th>
                    <th className="px-4 py-2.5 font-semibold">Details</th>
                    <th className="px-4 py-2.5 font-semibold text-right">Records</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(state.backupHistory || []).length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-4 py-6 text-center text-slate-500">
                        No backup actions recorded yet.
                      </td>
                    </tr>
                  ) : (
                    state.backupHistory.map((b) => (
                      <tr key={b.id}>
                        <td className="px-4 py-2.5 whitespace-nowrap">
                          {formatDateTimeDisplay(b.date)}
                        </td>
                        <td className="px-4 py-2.5">
                          <StatusBadge
                            status={b.type}
                            variant={b.type === 'Export' ? 'blue' : 'green'}
                          />
                        </td>
                        <td className="px-4 py-2.5 text-slate-700">{b.note}</td>
                        <td className="px-4 py-2.5 text-right font-semibold">{b.recordCount}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Staff Modal */}
      <Modal
        open={userModalOpen}
        onClose={() => setUserModalOpen(false)}
        title={editingUser ? `Edit User: ${editingUser.name}` : 'Add Staff Account'}
        size="lg"
        footer={
          <>
            <button
              type="button"
              onClick={() => setUserModalOpen(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="staff-user-form"
              className="px-5 py-2 text-sm font-semibold text-white bg-[#0F2744] hover:bg-blue-800 rounded-lg"
            >
              Save User
            </button>
          </>
        }
      >
        <form id="staff-user-form" onSubmit={handleSaveUser} className="space-y-4">
          {userModalError && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 font-medium">
              {userModalError}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <FormInput
              label="Staff Name"
              required
              value={userForm.name}
              onChange={(e) => setUserForm({ ...userForm, name: e.target.value })}
            />
            <FormInput
              label="Login Email"
              type="email"
              required
              value={userForm.email}
              onChange={(e) => {
                setUserForm({ ...userForm, email: e.target.value });
                setUserModalError('');
              }}
              placeholder="staff@starenterprises.in"
              hint="Must match the user's Supabase Authentication email"
            />
            <FormInput
              label="Login Username"
              required
              value={userForm.username}
              onChange={(e) => setUserForm({ ...userForm, username: e.target.value })}
            />
            <FormInput
              label="Mobile"
              value={userForm.phone}
              onChange={(e) => setUserForm({ ...userForm, phone: e.target.value })}
            />
          </div>

          <div className="p-3 rounded-xl bg-blue-50 border border-blue-200 text-xs text-blue-900">
            Create a matching account with this email and a password in{' '}
            <strong>Supabase Dashboard → Authentication → Users</strong> (Auto Confirm User
            enabled). The staff account will link automatically on first sign-in.
          </div>

          {userForm.role === 'Staff' && (
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-700">
                Staff Permissions
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-3.5 rounded-xl bg-slate-50 border border-slate-200">
                {STAFF_PERMISSIONS.map((perm) => (
                  <label
                    key={perm.key}
                    className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={userForm.permissions.includes(perm.key)}
                      onChange={() =>
                        setUserForm((prev) => ({
                          ...prev,
                          permissions: prev.permissions.includes(perm.key)
                            ? prev.permissions.filter((p) => p !== perm.key)
                            : [...prev.permissions, perm.key],
                        }))
                      }
                      className="w-4 h-4 accent-[#0F2744] rounded"
                    />
                    <span>{perm.label}</span>
                  </label>
                ))}
              </div>
            </div>
          )}
        </form>
      </Modal>

      </div>
  );
};
