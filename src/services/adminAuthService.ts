/**
 * Admin Authentication & Account Security Service — STAR ENTERPRISES
 *
 * Security model:
 * - All admin credential & registered-mobile updates call `VITE_AUTH_API_BASE_URL` over HTTPS (`https://`).
 * - Current admin password verification, Admin role authorization, password hashing,
 *   and mobile persistence MUST execute strictly server-side via the backend auth provider.
 * - Never store plaintext passwords, password hashes, or auth secrets in localStorage,
 *   sessionStorage, or frontend source code.
 * - Never fake success responses when the backend is unavailable or unconfigured.
 */

import { isSupabaseConfigured } from '../lib/supabaseClient.ts';
import { supabaseAdminAuth } from './supabaseAdminAuth.ts';

export type AuthErrorCode =
  | 'BACKEND_NOT_CONNECTED'
  | 'INSECURE_TRANSPORT'
  | 'UNAUTHORIZED'
  | 'INVALID_INPUT'
  | 'INVALID_CREDENTIALS'
  | 'RATE_LIMITED'
  | 'NETWORK_ERROR';

export interface UpdateAdminPasswordRequest {
  adminId: string;
  currentPassword: string;
  newPassword: string;
}

export interface UpdateAdminMobileNumberRequest {
  adminId: string;
  currentPassword: string;
  newMobile: string;
}

export interface PasswordUpdateResult {
  ok: boolean;
  code?: AuthErrorCode;
  message: string;
  updatedAt?: string;
}

export interface MobileUpdateResult {
  ok: boolean;
  code?: AuthErrorCode;
  message: string;
  maskedMobile?: string;
  normalizedMobile?: string;
  verifiedByServer?: boolean;
  updatedAt?: string;
}

export interface AdminAuthApi {
  readonly isBackendConfigured: boolean;
  readonly configuredBaseUrl: string | null;
  updateAdminPassword(req: UpdateAdminPasswordRequest): Promise<PasswordUpdateResult>;
  updateAdminMobileNumber(req: UpdateAdminMobileNumberRequest): Promise<MobileUpdateResult>;
}

/** Normalize a mobile number to digits-only (last 10 digits if prefixed with 91/0). */
export function normalizeMobileNumber(input: string): string {
  const digits = input.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return digits.slice(1);
  }
  return digits;
}

/** Validate 10-digit mobile number format. */
export function validateMobileNumber(input: string): {
  valid: boolean;
  normalized: string;
  error?: string;
} {
  const normalized = normalizeMobileNumber(input);
  if (!normalized) {
    return { valid: false, normalized, error: 'Please enter a mobile number.' };
  }
  if (!/^\d{10}$/.test(normalized)) {
    return { valid: false, normalized, error: 'Enter a valid 10-digit mobile number.' };
  }
  return { valid: true, normalized };
}

/** Mask registered mobile number in ******4321 format. */
export function maskMobileNumber(mobile?: string | null): string {
  const normalized = normalizeMobileNumber(mobile ?? '');
  if (!normalized) return 'Not registered';
  if (normalized.length <= 4) return '*'.repeat(normalized.length);
  const visible = normalized.slice(-4);
  return `${'*'.repeat(Math.max(6, normalized.length - 4))}${visible}`;
}

export interface PasswordStrengthCheck {
  valid: boolean;
  score: number;
  checks: {
    minLength: boolean;
    hasUpper: boolean;
    hasLower: boolean;
    hasNumber: boolean;
    hasSpecial: boolean;
  };
  error?: string;
}

/** Enforce strong admin password rules without exposing any secrets. */
export function validatePasswordStrength(password: string): PasswordStrengthCheck {
  const checks = {
    minLength: password.length >= 8,
    hasUpper: /[A-Z]/.test(password),
    hasLower: /[a-z]/.test(password),
    hasNumber: /\d/.test(password),
    hasSpecial: /[^A-Za-z0-9]/.test(password),
  };
  const score = Object.values(checks).filter(Boolean).length;
  const valid = Object.values(checks).every(Boolean);

  let error: string | undefined;
  if (!checks.minLength) error = 'Password must be at least 8 characters long.';
  else if (!checks.hasUpper) error = 'Password must contain at least one uppercase letter.';
  else if (!checks.hasLower) error = 'Password must contain at least one lowercase letter.';
  else if (!checks.hasNumber) error = 'Password must contain at least one number.';
  else if (!checks.hasSpecial) error = 'Password must contain at least one special character.';

  return { valid, score, checks, error };
}

export const BACKEND_UNAVAILABLE_MESSAGE =
  'Backend authentication service is unavailable. Connect an HTTPS authentication API (VITE_AUTH_API_BASE_URL) to update admin credentials or registered mobile number.';

export const INSECURE_TRANSPORT_MESSAGE =
  'Blocked insecure authentication endpoint: VITE_AUTH_API_BASE_URL must be a valid HTTPS (https://) URL.';

export interface AuthUrlValidationResult {
  configured: boolean;
  validHttps: boolean;
  baseUrl: string | null;
  errorCode?: 'BACKEND_NOT_CONNECTED' | 'INSECURE_TRANSPORT';
  errorMessage?: string;
}

export function validateAuthApiBaseUrl(rawUrl?: string | null): AuthUrlValidationResult {
  const trimmed = rawUrl?.trim();
  if (!trimmed) {
    return {
      configured: false,
      validHttps: false,
      baseUrl: null,
      errorCode: 'BACKEND_NOT_CONNECTED',
      errorMessage: BACKEND_UNAVAILABLE_MESSAGE,
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      configured: true,
      validHttps: false,
      baseUrl: null,
      errorCode: 'INSECURE_TRANSPORT',
      errorMessage: INSECURE_TRANSPORT_MESSAGE,
    };
  }

  if (parsed.protocol !== 'https:') {
    return {
      configured: true,
      validHttps: false,
      baseUrl: null,
      errorCode: 'INSECURE_TRANSPORT',
      errorMessage: INSECURE_TRANSPORT_MESSAGE,
    };
  }

  return {
    configured: true,
    validHttps: true,
    baseUrl: trimmed.replace(/\/+$/, ''),
  };
}

function readEnvAuthBaseUrl(): string | undefined {
  const env = (import.meta as { env?: Record<string, string | undefined> }).env;
  return env?.VITE_AUTH_API_BASE_URL;
}

export interface CreateAdminAuthServiceOptions {
  baseUrl?: string | null;
  fetchImpl?: typeof fetch;
}

/**
 * Create an AdminAuthApi client bound to an explicit or env-configured `VITE_AUTH_API_BASE_URL`.
 * Enforces HTTPS transport, validates inputs client-side, and relies strictly on the
 * backend authentication provider for password verification, hashing, and Admin authorization.
 */
export function createAdminAuthService(options: CreateAdminAuthServiceOptions = {}): AdminAuthApi {
  const resolveRawUrl = () =>
    options.baseUrl !== undefined ? options.baseUrl : readEnvAuthBaseUrl();

  const resolveFetch = (): typeof fetch => options.fetchImpl ?? fetch;

  async function postHttpsAuth<
    TResponse extends { ok: boolean; code?: AuthErrorCode; message: string }
  >(path: string, payload: unknown): Promise<TResponse> {
    const check = validateAuthApiBaseUrl(resolveRawUrl());
    if (!check.validHttps || !check.baseUrl) {
      return {
        ok: false,
        code: check.errorCode ?? 'BACKEND_NOT_CONNECTED',
        message: check.errorMessage ?? BACKEND_UNAVAILABLE_MESSAGE,
      } as TResponse;
    }

    try {
      const response = await resolveFetch()(`${check.baseUrl}${path}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        credentials: 'include',
        body: JSON.stringify(payload),
      });

      const data = (await response.json().catch(() => null)) as TResponse | null;
      if (!response.ok) {
        if (data && typeof data.message === 'string') {
          return {
            ...data,
            ok: false,
            code:
              data.code ??
              (response.status === 429
                ? 'RATE_LIMITED'
                : response.status === 401
                ? 'INVALID_CREDENTIALS'
                : response.status === 403
                ? 'UNAUTHORIZED'
                : 'NETWORK_ERROR'),
          };
        }
        return {
          ok: false,
          code:
            response.status === 429
              ? 'RATE_LIMITED'
              : response.status === 401
              ? 'INVALID_CREDENTIALS'
              : response.status === 403
              ? 'UNAUTHORIZED'
              : 'NETWORK_ERROR',
          message: `Authentication service returned status ${response.status}.`,
        } as TResponse;
      }

      if (!data || typeof data.ok !== 'boolean') {
        return {
          ok: false,
          code: 'NETWORK_ERROR',
          message: 'Invalid response received from authentication service.',
        } as TResponse;
      }

      return data;
    } catch {
      return {
        ok: false,
        code: 'NETWORK_ERROR',
        message: 'Unable to reach the HTTPS authentication service.',
      } as TResponse;
    }
  }

  return {
    get isBackendConfigured(): boolean {
      return validateAuthApiBaseUrl(resolveRawUrl()).validHttps;
    },

    get configuredBaseUrl(): string | null {
      return validateAuthApiBaseUrl(resolveRawUrl()).baseUrl;
    },

    async updateAdminPassword(req: UpdateAdminPasswordRequest): Promise<PasswordUpdateResult> {
      const adminId = req.adminId.trim();
      if (!adminId) {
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

      return postHttpsAuth<PasswordUpdateResult>('/admin/password/update', {
        adminId,
        currentPassword: req.currentPassword,
        newPassword: req.newPassword,
      });
    },

    async updateAdminMobileNumber(
      req: UpdateAdminMobileNumberRequest
    ): Promise<MobileUpdateResult> {
      const adminId = req.adminId.trim();
      if (!adminId) {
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

      const res = await postHttpsAuth<MobileUpdateResult>('/admin/mobile/update', {
        adminId,
        currentPassword: req.currentPassword,
        newMobile: check.normalized,
      });

      if (!res.ok) return res;

      return {
        ...res,
        normalizedMobile: res.normalizedMobile ?? check.normalized,
        maskedMobile: res.maskedMobile ?? maskMobileNumber(check.normalized),
        verifiedByServer: true,
      };
    },
  };
}

export const adminAuthService: AdminAuthApi = {
  get isBackendConfigured(): boolean {
    if (isSupabaseConfigured()) return supabaseAdminAuth.isBackendConfigured;
    return createAdminAuthService().isBackendConfigured;
  },
  get configuredBaseUrl(): string | null {
    if (isSupabaseConfigured()) return supabaseAdminAuth.configuredBaseUrl;
    return createAdminAuthService().configuredBaseUrl;
  },
  updateAdminPassword(req: UpdateAdminPasswordRequest): Promise<PasswordUpdateResult> {
    if (isSupabaseConfigured()) {
      return supabaseAdminAuth.updateAdminPassword(req);
    }
    return createAdminAuthService().updateAdminPassword(req);
  },
  updateAdminMobileNumber(req: UpdateAdminMobileNumberRequest): Promise<MobileUpdateResult> {
    if (isSupabaseConfigured()) {
      return supabaseAdminAuth.updateAdminMobileNumber(req);
    }
    return createAdminAuthService().updateAdminMobileNumber(req);
  },
};

export function updateAdminPassword(req: UpdateAdminPasswordRequest): Promise<PasswordUpdateResult> {
  return adminAuthService.updateAdminPassword(req);
}

export function updateAdminMobileNumber(
  req: UpdateAdminMobileNumberRequest
): Promise<MobileUpdateResult> {
  return adminAuthService.updateAdminMobileNumber(req);
}
