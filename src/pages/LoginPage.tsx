import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertCircle, Cloud, Eye, EyeOff, Lock, ShieldCheck } from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo';
import { FormInput } from '../components/FormInput';
import { useErp } from '../context/ErpContext';

export const LoginPage: React.FC = () => {
  const { state, cloudConfigured, cloudStatus, cloudError, loginWithCredentials } = useErp();
  const navigate = useNavigate();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await loginWithCredentials(identifier, password);
      if (!res.ok) {
        setError(res.error || 'Sign in failed');
        return;
      }
      navigate('/');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-white rounded-2xl shadow-lg border border-slate-200 overflow-hidden">
        <div className="bg-[#0F2744] px-6 py-6 text-white">
          <BrandLogo
            dark
            companyName={state.settings.companyName}
            logoUrl={state.settings.companyLogoUrl}
            size="lg"
          />
          <p className="mt-3 text-xs text-blue-200">
            Cylinder Billing & Stock Management System
          </p>
        </div>

        <div className="p-6 space-y-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-sm font-bold text-[#0F2744]">
              <ShieldCheck className="w-4 h-4 text-blue-700" />
              <span>Cloud Account Sign In</span>
            </div>
            <span
              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                !cloudConfigured
                  ? 'bg-amber-50 text-amber-700 border-amber-200'
                  : cloudStatus === 'connected'
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : cloudStatus === 'syncing'
                  ? 'bg-blue-50 text-blue-700 border-blue-200'
                  : 'bg-rose-50 text-rose-700 border-rose-200'
              }`}
            >
              <Cloud className="w-3 h-3" />
              {!cloudConfigured
                ? 'Setup Required'
                : cloudStatus === 'connected'
                ? 'Supabase Connected'
                : cloudStatus === 'syncing'
                ? 'Checking...'
                : 'Supabase Unreachable'}
            </span>
          </div>

          {!cloudConfigured && (
            <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <strong>Supabase Not Configured: </strong>
                {cloudError ||
                  'Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to connect your shared Supabase database.'}
              </div>
            </div>
          )}

          {cloudConfigured && (cloudStatus === 'error' || cloudStatus === 'offline') && cloudError && (
            <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <strong>Connection Issue: </strong>
                {cloudError}
              </div>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700 font-medium">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <FormInput
              label="Admin / Staff Email"
              type="email"
              required
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="admin@starenterprises.in"
              autoComplete="email"
            />

            <div>
              <label
                htmlFor="login-password"
                className="block text-xs font-semibold text-slate-700 mb-1.5"
              >
                Password <span className="text-rose-600">*</span>
              </label>
              <div className="relative">
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  autoComplete="current-password"
                  className="w-full px-3 py-2 pr-10 text-sm bg-white border border-slate-300 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600 transition"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1"
                >
                  {showPassword ? (
                    <EyeOff className="w-4 h-4" />
                  ) : (
                    <Eye className="w-4 h-4" />
                  )}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting || !cloudConfigured}
              className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl bg-[#0F2744] hover:bg-blue-800 text-white text-sm font-semibold transition-colors disabled:opacity-50"
            >
              <Lock className="w-4 h-4" />
              {submitting ? 'Signing in...' : 'Sign In'}
            </button>
          </form>

          <p className="text-[11px] text-slate-500 text-center pt-2 border-t border-slate-100">
            Secured by Supabase Authentication & PostgreSQL Row-Level Security (RLS).
          </p>
        </div>
      </div>
    </div>
  );
};
