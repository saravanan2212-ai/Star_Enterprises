import { getSupabaseClient, getSupabaseConfigError } from '../lib/supabaseClient.ts';
import type { AdminAuthApi } from './adminAuthService.ts';
import {
  normalizeMobileNumber,
  validateMobileNumber,
  validatePasswordStrength,
  maskMobileNumber,
  type PasswordUpdateResult,
  type MobileUpdateResult,
  type UpdateAdminPasswordRequest,
  type UpdateAdminMobileNumberRequest,
} from './adminAuthService.ts';

export interface SupabaseAuthBridge {
  readonly isConfigured: boolean;
  getAuthenticatedUser(): Promise<{
    userId: string;
    email: string;
  } | null>;
  verifyCurrentPassword(email: string, password: string): Promise<{ ok: boolean; message?: string }>;
  updatePassword(newPassword: string): Promise<{ ok: boolean; message?: string }>;
  updateAdminMobileRpc(normalizedMobile: string): Promise<{
    ok: boolean;
    message?: string;
    normalizedMobile?: string;
    maskedMobile?: string;
    updatedAt?: string;
  }>;
}

/**
 * Supabase-backed Admin Authentication & Account Security implementation.
 * - Verifies current password directly against Supabase Auth (`signInWithPassword`).
 * - Updates password via `supabase.auth.updateUser` (server-hashed, zero client secrets).
 * - Updates registered mobile via server-enforced RPC `rpc_update_admin_mobile` (checks `auth.uid()` + `Admin` role).
 */
export function createSupabaseAdminAuthService(bridge: SupabaseAuthBridge): AdminAuthApi {
  return {
    get isBackendConfigured(): boolean {
      return bridge.isConfigured;
    },

    get configuredBaseUrl(): string | null {
      return bridge.isConfigured ? 'supabase-auth' : null;
    },

    async updateAdminPassword(req: UpdateAdminPasswordRequest): Promise<PasswordUpdateResult> {
      if (!bridge.isConfigured) {
        return {
          ok: false,
          code: 'BACKEND_NOT_CONNECTED',
          message:
            'Supabase cloud authentication is not connected. Configure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.',
        };
      }
      if (!req.adminId.trim()) {
        return {
          ok: false,
          code: 'UNAUTHORIZED',
          message: 'Authenticated administrator session is required.',
        };
      }
      if (!req.currentPassword.trim()) {
        return {
          ok: false,
          code: 'INVALID_INPUT',
          message: 'Please enter your current admin password.',
        };
      }
      const strength = validatePasswordStrength(req.newPassword);
      if (!strength.valid) {
        return {
          ok: false,
          code: 'INVALID_INPUT',
          message: strength.error ?? 'New password does not meet security requirements.',
        };
      }

      const authUser = await bridge.getAuthenticatedUser();
      if (!authUser || !authUser.email) {
        return {
          ok: false,
          code: 'UNAUTHORIZED',
          message: 'Active Supabase administrator session with an email address is required.',
        };
      }

      const verified = await bridge.verifyCurrentPassword(authUser.email, req.currentPassword);
      if (!verified.ok) {
        return {
          ok: false,
          code: 'INVALID_CREDENTIALS',
          message: verified.message || 'Current admin password is incorrect.',
        };
      }

      const updated = await bridge.updatePassword(req.newPassword);
      if (!updated.ok) {
        return {
          ok: false,
          code: 'NETWORK_ERROR',
          message: updated.message || 'Failed to update password via Supabase Auth.',
        };
      }

      return {
        ok: true,
        message: 'Admin password updated securely via Supabase Auth.',
        updatedAt: new Date().toISOString(),
      };
    },

    async updateAdminMobileNumber(
      req: UpdateAdminMobileNumberRequest
    ): Promise<MobileUpdateResult> {
      if (!bridge.isConfigured) {
        return {
          ok: false,
          code: 'BACKEND_NOT_CONNECTED',
          message:
            'Supabase cloud authentication is not connected. Configure VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.',
        };
      }
      if (!req.adminId.trim()) {
        return {
          ok: false,
          code: 'UNAUTHORIZED',
          message: 'Authenticated administrator session is required.',
        };
      }
      if (!req.currentPassword.trim()) {
        return {
          ok: false,
          code: 'INVALID_INPUT',
          message: 'Please enter your current admin password.',
        };
      }
      const check = validateMobileNumber(req.newMobile);
      if (!check.valid) {
        return {
          ok: false,
          code: 'INVALID_INPUT',
          message: check.error ?? 'Invalid mobile number.',
        };
      }

      const authUser = await bridge.getAuthenticatedUser();
      if (!authUser || !authUser.email) {
        return {
          ok: false,
          code: 'UNAUTHORIZED',
          message: 'Active Supabase administrator session with an email address is required.',
        };
      }

      const verified = await bridge.verifyCurrentPassword(authUser.email, req.currentPassword);
      if (!verified.ok) {
        return {
          ok: false,
          code: 'INVALID_CREDENTIALS',
          message: verified.message || 'Current admin password is incorrect.',
        };
      }

      const rpcRes = await bridge.updateAdminMobileRpc(check.normalized);
      if (!rpcRes.ok) {
        return {
          ok: false,
          code: rpcRes.message?.toLowerCase().includes('unauthorized')
            ? 'UNAUTHORIZED'
            : 'NETWORK_ERROR',
          message: rpcRes.message || 'Failed to update registered mobile number in Supabase.',
        };
      }

      const normalized = normalizeMobileNumber(rpcRes.normalizedMobile || check.normalized);
      return {
        ok: true,
        normalizedMobile: normalized,
        maskedMobile: rpcRes.maskedMobile || maskMobileNumber(normalized),
        verifiedByServer: true,
        updatedAt: rpcRes.updatedAt || new Date().toISOString(),
        message: `Registered mobile updated to ${maskMobileNumber(normalized)}.`,
      };
    },
  };
}

export const supabaseAdminAuth = createSupabaseAdminAuthService({
  get isConfigured(): boolean {
    return Boolean(getSupabaseClient());
  },
  async getAuthenticatedUser() {
    const client = getSupabaseClient();
    if (!client) return null;
    const { data, error } = await client.auth.getUser();
    if (error || !data.user || !data.user.email) return null;
    return { userId: data.user.id, email: data.user.email };
  },
  async verifyCurrentPassword(email: string, password: string) {
    const client = getSupabaseClient();
    if (!client) return { ok: false, message: getSupabaseConfigError() ?? 'Supabase not configured.' };
    const { error } = await client.auth.signInWithPassword({ email, password });
    if (error) {
      return { ok: false, message: 'Current admin password is incorrect.' };
    }
    return { ok: true };
  },
  async updatePassword(newPassword: string) {
    const client = getSupabaseClient();
    if (!client) return { ok: false, message: getSupabaseConfigError() ?? 'Supabase not configured.' };
    const { error } = await client.auth.updateUser({ password: newPassword });
    if (error) {
      return { ok: false, message: error.message || 'Failed to update password.' };
    }
    return { ok: true };
  },
  async updateAdminMobileRpc(normalizedMobile: string) {
    const client = getSupabaseClient();
    if (!client) return { ok: false, message: getSupabaseConfigError() ?? 'Supabase not configured.' };
    const { data, error } = await client.rpc('rpc_update_admin_mobile', {
      p_new_mobile: normalizedMobile,
    });
    if (error) {
      return { ok: false, message: error.message || 'Failed to update mobile number.' };
    }
    const res = (data || {}) as {
      ok?: boolean;
      normalizedMobile?: string;
      maskedMobile?: string;
      updatedAt?: string;
    };
    return {
      ok: Boolean(res.ok),
      normalizedMobile: res.normalizedMobile,
      maskedMobile: res.maskedMobile,
      updatedAt: res.updatedAt,
    };
  },
});
