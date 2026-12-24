import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Phone,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  UserCheck,
} from 'lucide-react';
import { BrandLogo } from './BrandLogo';
import { ConfirmDialog } from './Modal';
import { StatusBadge } from './StatusBadge';
import {
  adminAuthService,
  maskMobileNumber,
  normalizeMobileNumber,
  validateMobileNumber,
  validatePasswordStrength,
  type AdminAuthApi,
} from '../services/adminAuthService';
import type { VerifiedAdminMobileUpdate } from '../services/erpService';

interface AdminSecuritySectionProps {
  adminId: string;
  adminName: string;
  companyLogoUrl?: string;
  registeredMobile: string;
  isAdminRole: boolean;
  authApi?: AdminAuthApi;
  onMobileUpdated: (update: VerifiedAdminMobileUpdate) => void;
  onNotify?: (type: 'success' | 'error' | 'info', message: string) => void;
}

export const AdminSecuritySection: React.FC<AdminSecuritySectionProps> = ({
  adminId,
  adminName,
  companyLogoUrl,
  registeredMobile,
  isAdminRole,
  authApi = adminAuthService,
  onMobileUpdated,
  onNotify,
}) => {
  // Password change state (never persisted to storage)
  const [pwCurrent, setPwCurrent] = useState('');
  const [pwNew, setPwNew] = useState('');
  const [pwConfirm, setPwConfirm] = useState('');
  const [pwLoading, setPwLoading] = useState(false);
  const [pwError, setPwError] = useState<string | null>(null);
  const [pwSuccess, setPwSuccess] = useState<string | null>(null);

  // Mobile number change state (never persisted before server confirmation)
  const [mobCurrentPw, setMobCurrentPw] = useState('');
  const [mobNewNumber, setMobNewNumber] = useState('');
  const [mobLoading, setMobLoading] = useState(false);
  const [mobError, setMobError] = useState<string | null>(null);
  const [mobSuccess, setMobSuccess] = useState<string | null>(null);

  // Password visibility toggles
  const [showCurrentPw, setShowCurrentPw] = useState(false);
  const [showNewPw, setShowNewPw] = useState(false);
  const [showConfirmPw, setShowConfirmPw] = useState(false);
  const [showMobCurrentPw, setShowMobCurrentPw] = useState(false);

  // Confirmation dialogs
  const [confirmPasswordSaveOpen, setConfirmPasswordSaveOpen] = useState(false);
  const [confirmMobileSaveOpen, setConfirmMobileSaveOpen] = useState(false);

  if (!isAdminRole) {
    return (
      <div className="bg-white border border-rose-200 rounded-2xl p-6 shadow-xs">
        <div className="flex items-start gap-3 text-rose-800">
          <ShieldAlert className="w-6 h-6 shrink-0 mt-0.5" />
          <div>
            <h2 className="text-base font-bold">Administrator Access Required</h2>
            <p className="text-sm text-rose-700 mt-1">
              Only the authorized STAR ENTERPRISES Administrator account can manage admin
              passwords and the registered mobile number.
            </p>
          </div>
        </div>
      </div>
    );
  }

  const maskedCurrentMobile = maskMobileNumber(registeredMobile);
  const passwordStrength = validatePasswordStrength(pwNew);

  const handleRequestPasswordConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    setPwSuccess(null);

    if (!pwCurrent.trim()) {
      setPwError('Please enter your current admin password.');
      return;
    }
    if (!passwordStrength.valid) {
      setPwError(passwordStrength.error ?? 'New password does not meet security requirements.');
      return;
    }
    if (pwNew !== pwConfirm) {
      setPwError('New password and confirmation password do not match.');
      return;
    }
    if (pwNew === pwCurrent) {
      setPwError('New password must be different from your current password.');
      return;
    }

    setPwError(null);
    setConfirmPasswordSaveOpen(true);
  };

  const handleConfirmPasswordUpdate = async () => {
    setConfirmPasswordSaveOpen(false);
    setPwLoading(true);
    setPwError(null);
    setPwSuccess(null);

    const res = await authApi.updateAdminPassword({
      adminId,
      currentPassword: pwCurrent,
      newPassword: pwNew,
    });

    setPwLoading(false);

    if (!res.ok) {
      setPwError(res.message);
      onNotify?.('error', res.message);
      return;
    }

    setPwCurrent('');
    setPwNew('');
    setPwConfirm('');
    const successMsg = res.message || 'Admin password updated successfully.';
    setPwSuccess(successMsg);
    onNotify?.('success', successMsg);
  };

  const handleRequestMobileConfirm = (e: React.FormEvent) => {
    e.preventDefault();
    setMobSuccess(null);

    if (!mobCurrentPw.trim()) {
      setMobError('Please enter your current admin password to authorize this change.');
      return;
    }

    const mobileCheck = validateMobileNumber(mobNewNumber);
    if (!mobileCheck.valid) {
      setMobError(mobileCheck.error ?? 'Enter a valid 10-digit mobile number.');
      return;
    }

    if (registeredMobile && normalizeMobileNumber(registeredMobile) === mobileCheck.normalized) {
      setMobError('New mobile number must be different from your current registered mobile number.');
      return;
    }

    setMobError(null);
    setConfirmMobileSaveOpen(true);
  };

  const handleConfirmMobileUpdate = async () => {
    setConfirmMobileSaveOpen(false);
    setMobLoading(true);
    setMobError(null);
    setMobSuccess(null);

    const res = await authApi.updateAdminMobileNumber({
      adminId,
      currentPassword: mobCurrentPw,
      newMobile: mobNewNumber,
    });

    setMobLoading(false);

    if (!res.ok || !res.verifiedByServer || !res.normalizedMobile) {
      const errMsg = res.message || 'Unable to update registered mobile number.';
      setMobError(errMsg);
      onNotify?.('error', errMsg);
      return;
    }

    onMobileUpdated({
      adminId,
      newMobile: res.normalizedMobile,
      verifiedByServer: true,
      updatedAt: res.updatedAt,
    });

    setMobCurrentPw('');
    setMobNewNumber('');
    const successMsg =
      res.message || `Registered mobile number updated to ${maskMobileNumber(res.normalizedMobile)}.`;
    setMobSuccess(successMsg);
    onNotify?.('success', successMsg);
  };

  return (
    <div className="space-y-6">
      {/* 1. ACCOUNT INFORMATION */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-xs space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 pb-4 border-b border-slate-200">
          <div className="flex items-center gap-3 min-w-0">
            <BrandLogo companyName={adminName} logoUrl={companyLogoUrl} size="md" />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status="Admin" variant="navy" />
            <StatusBadge
              status={
                authApi.isBackendConfigured ? 'HTTPS Auth Connected' : 'Backend Not Connected'
              }
              variant={authApi.isBackendConfigured ? 'green' : 'orange'}
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 uppercase tracking-wide">
              <UserCheck className="w-4 h-4 text-[#0F2744]" />
              Account Identity
            </div>
            <p className="text-base font-bold text-slate-900 mt-1.5 break-words">{adminName}</p>
            <p className="text-xs text-slate-500 mt-0.5">Authorized Administrator</p>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 uppercase tracking-wide">
              <Smartphone className="w-4 h-4 text-[#0F2744]" />
              Registered Mobile
            </div>
            <p
              className="text-base font-bold text-slate-900 mt-1.5 font-mono tracking-wider"
              data-testid="masked-admin-mobile"
            >
              {maskedCurrentMobile}
            </p>
            <p className="text-xs text-slate-500 mt-0.5">
              {registeredMobile
                ? 'Masked for security (last 4 digits shown)'
                : 'No mobile registered yet'}
            </p>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-500 uppercase tracking-wide">
              <ShieldCheck className="w-4 h-4 text-[#0F2744]" />
              Authentication Status
            </div>
            <p className="text-sm font-bold text-slate-900 mt-1.5">
              {authApi.isBackendConfigured
                ? 'HTTPS Backend Provider Active'
                : 'Backend API Not Configured'}
            </p>
            <p className="text-xs text-slate-500 mt-0.5">
              {authApi.isBackendConfigured
                ? 'Verified via server-side HTTPS endpoint'
                : 'Connect Supabase Auth or HTTPS API to persist updates'}
            </p>
          </div>
        </div>

        {!authApi.isBackendConfigured && (
          <div className="flex items-start gap-3 p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-xs sm:text-sm text-amber-900">
            <AlertCircle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <span className="font-bold">Backend Not Connected: </span>
              Admin password and mobile updates require an HTTPS authentication backend (
              <code className="font-mono text-xs bg-amber-100 px-1 rounded">
                VITE_AUTH_API_BASE_URL
              </code>
              ). Requests will fail safely until the backend provider is connected.
            </div>
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* 2. CHANGE ADMIN PASSWORD */}
        <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-xs space-y-4">
          <div className="pb-3 border-b border-slate-200">
            <h3 className="text-base sm:text-lg font-bold text-[#0F2744] flex items-center gap-2">
              <KeyRound className="w-5 h-5" />
              Change Admin Password
            </h3>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              Verify your current admin password to set a new strong password.
            </p>
          </div>

          {pwError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs sm:text-sm text-rose-800"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
              <span>{pwError}</span>
            </div>
          )}

          {pwSuccess && !pwError && (
            <div className="flex items-start gap-2.5 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs sm:text-sm text-emerald-800">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
              <span>{pwSuccess}</span>
            </div>
          )}

          <form onSubmit={handleRequestPasswordConfirm} className="space-y-4">
            <div>
              <label
                htmlFor="admin-current-password"
                className="block text-xs sm:text-sm font-semibold text-slate-700 mb-1.5"
              >
                Current Admin Password <span className="text-rose-600">*</span>
              </label>
              <div className="relative">
                <input
                  id="admin-current-password"
                  type={showCurrentPw ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={pwCurrent}
                  onChange={(e) => {
                    setPwCurrent(e.target.value);
                    setPwError(null);
                  }}
                  placeholder="Enter current admin password"
                  className="w-full pl-3.5 pr-11 py-2.5 min-h-[44px] text-base sm:text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-[#0F2744]"
                />
                <button
                  type="button"
                  onClick={() => setShowCurrentPw((v) => !v)}
                  aria-label={showCurrentPw ? 'Hide current password' : 'Show current password'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-slate-500 hover:text-slate-800"
                >
                  {showCurrentPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="admin-new-password"
                className="block text-xs sm:text-sm font-semibold text-slate-700 mb-1.5"
              >
                New Password <span className="text-rose-600">*</span>
              </label>
              <div className="relative">
                <input
                  id="admin-new-password"
                  type={showNewPw ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={pwNew}
                  onChange={(e) => {
                    setPwNew(e.target.value);
                    setPwError(null);
                  }}
                  placeholder="Minimum 8 chars, upper, lower, number, symbol"
                  className="w-full pl-3.5 pr-11 py-2.5 min-h-[44px] text-base sm:text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-[#0F2744]"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPw((v) => !v)}
                  aria-label={showNewPw ? 'Hide new password' : 'Show new password'}
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-slate-500 hover:text-slate-800"
                >
                  {showNewPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>

              <div className="mt-2 grid grid-cols-2 gap-1.5 text-[11px]">
                {[
                  { ok: passwordStrength.checks.minLength, label: '8+ characters' },
                  { ok: passwordStrength.checks.hasUpper, label: 'Uppercase letter' },
                  { ok: passwordStrength.checks.hasLower, label: 'Lowercase letter' },
                  { ok: passwordStrength.checks.hasNumber, label: 'Number (0-9)' },
                  { ok: passwordStrength.checks.hasSpecial, label: 'Special symbol' },
                ].map((item) => (
                  <span
                    key={item.label}
                    className={`inline-flex items-center gap-1 ${
                      item.ok ? 'text-emerald-700 font-semibold' : 'text-slate-500'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    {item.label}
                  </span>
                ))}
              </div>
            </div>

            <div>
              <label
                htmlFor="admin-confirm-password"
                className="block text-xs sm:text-sm font-semibold text-slate-700 mb-1.5"
              >
                Confirm New Password <span className="text-rose-600">*</span>
              </label>
              <div className="relative">
                <input
                  id="admin-confirm-password"
                  type={showConfirmPw ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={pwConfirm}
                  onChange={(e) => {
                    setPwConfirm(e.target.value);
                    setPwError(null);
                  }}
                  placeholder="Re-enter new password"
                  className="w-full pl-3.5 pr-11 py-2.5 min-h-[44px] text-base sm:text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-[#0F2744]"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPw((v) => !v)}
                  aria-label={
                    showConfirmPw ? 'Hide confirmation password' : 'Show confirmation password'
                  }
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-slate-500 hover:text-slate-800"
                >
                  {showConfirmPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={pwLoading}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] rounded-xl bg-[#0F2744] hover:bg-blue-800 text-white text-sm font-semibold disabled:opacity-50"
            >
              <Lock className="w-4 h-4" />
              {pwLoading ? 'Updating Password...' : 'Update Password'}
            </button>
          </form>
        </section>

        {/* 3. CHANGE REGISTERED MOBILE NUMBER */}
        <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-xs space-y-4">
          <div className="pb-3 border-b border-slate-200">
            <h3 className="text-base sm:text-lg font-bold text-[#0F2744] flex items-center gap-2">
              <Phone className="w-5 h-5" />
              Change Registered Mobile Number
            </h3>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
              Verify your current admin password to update the registered mobile number.
            </p>
          </div>

          {mobError && (
            <div
              role="alert"
              className="flex items-start gap-2.5 p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs sm:text-sm text-rose-800"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
              <span>{mobError}</span>
            </div>
          )}

          {mobSuccess && !mobError && (
            <div className="flex items-start gap-2.5 p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs sm:text-sm text-emerald-800">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
              <span>{mobSuccess}</span>
            </div>
          )}

          <form onSubmit={handleRequestMobileConfirm} className="space-y-4">
            <div>
              <label
                htmlFor="mob-current-password"
                className="block text-xs sm:text-sm font-semibold text-slate-700 mb-1.5"
              >
                Current Admin Password <span className="text-rose-600">*</span>
              </label>
              <div className="relative">
                <input
                  id="mob-current-password"
                  type={showMobCurrentPw ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={mobCurrentPw}
                  onChange={(e) => {
                    setMobCurrentPw(e.target.value);
                    setMobError(null);
                  }}
                  placeholder="Enter current admin password"
                  className="w-full pl-3.5 pr-11 py-2.5 min-h-[44px] text-base sm:text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-[#0F2744]"
                />
                <button
                  type="button"
                  onClick={() => setShowMobCurrentPw((v) => !v)}
                  aria-label={
                    showMobCurrentPw ? 'Hide current password' : 'Show current password'
                  }
                  className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-slate-500 hover:text-slate-800"
                >
                  {showMobCurrentPw ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            <div>
              <label
                htmlFor="mob-new-number"
                className="block text-xs sm:text-sm font-semibold text-slate-700 mb-1.5"
              >
                New Mobile Number <span className="text-rose-600">*</span>
              </label>
              <input
                id="mob-new-number"
                type="tel"
                inputMode="numeric"
                autoComplete="tel"
                value={mobNewNumber}
                onChange={(e) => {
                  setMobNewNumber(e.target.value);
                  setMobError(null);
                }}
                placeholder="Enter 10-digit new mobile number"
                className="w-full px-3.5 py-2.5 min-h-[44px] text-base sm:text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:border-[#0F2744] focus:ring-2 focus:ring-blue-600/20"
              />
            </div>

            <button
              type="submit"
              disabled={mobLoading}
              className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 min-h-[44px] rounded-xl bg-[#0F2744] hover:bg-blue-800 text-white text-sm font-semibold disabled:opacity-50"
            >
              <Smartphone className="w-4 h-4" />
              {mobLoading ? 'Updating Mobile...' : 'Update Mobile Number'}
            </button>
          </form>
        </section>
      </div>

      {/* 4. SECURITY INFORMATION */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 shadow-xs space-y-4">
        <h3 className="text-base sm:text-lg font-bold text-[#0F2744] flex items-center gap-2">
          <ShieldCheck className="w-5 h-5" />
          Security Information
        </h3>
        <ul className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs sm:text-sm text-slate-700">
          <li className="flex items-start gap-2.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <span>
              <strong>Admin Role Authorization:</strong> Only authenticated Administrator accounts
              can access or submit password and registered mobile updates, enforced server-side.
            </span>
          </li>
          <li className="flex items-start gap-2.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <span>
              <strong>Server-Side Password Hashing:</strong> Passwords are verified and hashed
              exclusively by the backend authentication provider; hashes and secrets are never
              exposed to the browser.
            </span>
          </li>
          <li className="flex items-start gap-2.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <span>
              <strong>Zero Plaintext Client Storage:</strong> Passwords are never saved in{' '}
              <code className="text-xs font-mono">localStorage</code>,{' '}
              <code className="text-xs font-mono">sessionStorage</code>, or frontend source files.
            </span>
          </li>
          <li className="flex items-start gap-2.5">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
            <span>
              <strong>HTTPS Transport Required:</strong> All credential and mobile update requests
              require a valid <code className="text-xs font-mono">https://</code> backend endpoint.
            </span>
          </li>
        </ul>
      </section>

      {/* Confirmation Dialogs */}
      <ConfirmDialog
        open={confirmPasswordSaveOpen}
        onClose={() => setConfirmPasswordSaveOpen(false)}
        onConfirm={handleConfirmPasswordUpdate}
        title="Confirm Admin Password Change"
        description="Are you sure you want to update the STAR ENTERPRISES Administrator password?"
        confirmLabel="Update Password"
        danger={false}
        loading={pwLoading}
      />

      <ConfirmDialog
        open={confirmMobileSaveOpen}
        onClose={() => setConfirmMobileSaveOpen(false)}
        onConfirm={handleConfirmMobileUpdate}
        title="Confirm Mobile Number Change"
        description={`Update the registered admin mobile number to ${maskMobileNumber(mobNewNumber)}?`}
        confirmLabel="Update Mobile Number"
        danger={false}
        loading={mobLoading}
      />
    </div>
  );
};
