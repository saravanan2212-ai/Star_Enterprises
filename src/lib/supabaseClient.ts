import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export interface SupabaseEnvConfig {
  url: string | null;
  anonKey: string | null;
  configured: boolean;
  error: string | null;
}

function readViteEnv(): Record<string, string | undefined> {
  return (import.meta as { env?: Record<string, string | undefined> }).env ?? {};
}

export function getSupabaseEnvConfig(
  overrides?: { url?: string | null; anonKey?: string | null }
): SupabaseEnvConfig {
  const env = readViteEnv();
  const rawUrl = (overrides?.url !== undefined ? overrides.url : env.VITE_SUPABASE_URL)?.trim() ?? '';
  const rawKey =
    (overrides?.anonKey !== undefined
      ? overrides.anonKey
      : env.VITE_SUPABASE_ANON_KEY || env.VITE_SUPABASE_PUBLISHABLE_KEY
    )?.trim() ?? '';

  if (!rawUrl || !rawKey) {
    return {
      url: null,
      anonKey: null,
      configured: false,
      error:
        'Supabase cloud backend is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in your environment.',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return {
      url: null,
      anonKey: null,
      configured: false,
      error: 'Invalid VITE_SUPABASE_URL format.',
    };
  }

  const isProd = env.PROD === 'true' || env.MODE === 'production';
  if (isProd && parsed.protocol !== 'https:') {
    return {
      url: null,
      anonKey: null,
      configured: false,
      error: 'VITE_SUPABASE_URL must use HTTPS in production.',
    };
  }

  return {
    url: rawUrl.replace(/\/+$/, ''),
    anonKey: rawKey,
    configured: true,
    error: null,
  };
}

let cachedClient: SupabaseClient | null = null;
let cachedKey = '';

export function isSupabaseConfigured(): boolean {
  return getSupabaseEnvConfig().configured;
}

export function getSupabaseConfigError(): string | null {
  return getSupabaseEnvConfig().error;
}

export function getSupabaseClient(): SupabaseClient | null {
  const cfg = getSupabaseEnvConfig();
  if (!cfg.configured || !cfg.url || !cfg.anonKey) {
    return null;
  }
  const cacheSig = `${cfg.url}|${cfg.anonKey}`;
  if (!cachedClient || cachedKey !== cacheSig) {
    cachedClient = createClient(cfg.url, cfg.anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
      realtime: {
        params: {
          eventsPerSecond: 10,
        },
      },
    });
    cachedKey = cacheSig;
  }
  return cachedClient;
}

export interface SupabaseHealthResult {
  reachable: boolean;
  status?: number;
  error?: string;
}

export async function checkSupabaseAuthReachable(
  opts?: { url?: string | null; anonKey?: string | null; fetchImpl?: typeof fetch }
): Promise<SupabaseHealthResult> {
  const cfg = getSupabaseEnvConfig(opts);
  if (!cfg.configured || !cfg.url || !cfg.anonKey) {
    return { reachable: false, error: cfg.error ?? 'Supabase is not configured.' };
  }

  const doFetch = opts?.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timeout = globalThis.setTimeout(() => controller.abort(), 5000);
  try {
    const res = await doFetch(`${cfg.url}/auth/v1/health`, {
      method: 'GET',
      headers: { apikey: cfg.anonKey },
      signal: controller.signal,
    });
    if (res.status >= 500) {
      return {
        reachable: false,
        status: res.status,
        error: `Supabase Auth returned status ${res.status}. Your project may be paused or restarting.`,
      };
    }
    return { reachable: true, status: res.status };
  } catch {
    return {
      reachable: false,
      error: `Cannot reach Supabase server (${cfg.url}). Verify your internet connection and check that VITE_SUPABASE_URL is active and spelled correctly.`,
    };
  } finally {
    globalThis.clearTimeout(timeout);
  }
}
