import { createInitialDatabaseState } from '../data/mockDatabase';
import { getSupabaseConfigError, isSupabaseConfigured } from '../lib/supabaseClient';
import {
  CYLINDER_TYPES,
  type CylinderSizeCode,
  type DatabaseState,
} from '../types';

const UI_PREF_SIDEBAR_KEY = 'star_enterprises_ui_sidebar_collapsed';

function mapLegacyCapacityToSize(raw: {
  cylinderSize?: unknown;
  capacity?: unknown;
}): CylinderSizeCode {
  if (raw.cylinderSize === 'A' || raw.cylinderSize === 'B' || raw.cylinderSize === 'D') {
    return raw.cylinderSize;
  }
  const cap = String(raw.capacity || '').toUpperCase();
  if (cap.includes('5') || cap.includes('14') || cap.includes('SMALL') || cap === 'A') {
    return 'A';
  }
  if (cap.includes('35') || cap.includes('47') || cap.includes('LARGE') || cap === 'D') {
    return 'D';
  }
  return 'B';
}

/**
 * Normalizes imported JSON backups or legacy localStorage payloads into the
 * Cylinder Type + Cylinder Size model without losing any business history.
 */
export function migrateDatabaseState(rawState: unknown): DatabaseState {
  const defaults = createInitialDatabaseState();
  if (!rawState || typeof rawState !== 'object') return defaults;

  const parsed = rawState as Record<string, unknown>;
  const customers = Array.isArray(parsed.customers)
    ? (parsed.customers as DatabaseState['customers'])
    : defaults.customers;

  const cylinders = Array.isArray(parsed.cylinders)
    ? (parsed.cylinders as Array<Record<string, unknown>>).map((c) => {
        const { capacity: _legacyCap, ...rest } = c;
        return {
          ...rest,
          cylinderSize: mapLegacyCapacityToSize(c),
        } as DatabaseState['cylinders'][number];
      })
    : defaults.cylinders;

  const movements = Array.isArray(parsed.movements)
    ? (parsed.movements as Array<Record<string, unknown>>).map((m) => {
        const { capacity: _legacyCap, ...rest } = m;
        return {
          ...rest,
          cylinderSize: mapLegacyCapacityToSize(m),
        } as DatabaseState['movements'][number];
      })
    : defaults.movements;

  const invoices = Array.isArray(parsed.invoices)
    ? (parsed.invoices as Array<Record<string, unknown>>).map((inv) => {
        const outLines = Array.isArray(inv.outLines)
          ? (inv.outLines as Array<Record<string, unknown>>).map((l) => {
              const { capacity: _lc, ...rest } = l;
              return { ...rest, cylinderSize: mapLegacyCapacityToSize(l) };
            })
          : [];
        const inLines = Array.isArray(inv.inLines)
          ? (inv.inLines as Array<Record<string, unknown>>).map((l) => {
              const { capacity: _lc, ...rest } = l;
              return { ...rest, cylinderSize: mapLegacyCapacityToSize(l) };
            })
          : [];
        const emptyBalances = Array.isArray(inv.emptyBalances)
          ? (inv.emptyBalances as Array<Record<string, unknown>>).map((b) => {
              const { capacity: _lc, ...rest } = b;
              return { ...rest, cylinderSize: mapLegacyCapacityToSize(b) };
            })
          : [];
        return {
          ...inv,
          outLines,
          inLines,
          emptyBalances,
        } as DatabaseState['invoices'][number];
      })
    : defaults.invoices;

  const payments = Array.isArray(parsed.payments)
    ? (parsed.payments as DatabaseState['payments'])
    : defaults.payments;

  const rawSettings = (parsed.settings || {}) as Record<string, unknown>;
  const { cylinderCapacities: _legacyCaps, ...cleanSettings } = rawSettings;
  const legacyTypes = Array.isArray(rawSettings.cylinderTypes)
    ? (rawSettings.cylinderTypes as string[])
    : [];
  const hasOnlyLegacyDomesticCommercial =
    legacyTypes.length > 0 &&
    legacyTypes.every((t) => t === 'Domestic' || t === 'Commercial');

  const mergedSettings = {
    ...defaults.settings,
    ...cleanSettings,
    companyLogoUrl:
      (typeof rawSettings.companyLogoUrl === 'string' && rawSettings.companyLogoUrl) ||
      '/star-enterprises-logo.jpg',
    invoiceFormat:
      (rawSettings.invoiceFormat as DatabaseState['settings']['invoiceFormat']) || 'Standard A4',
    cylinderTypes:
      legacyTypes.length === 0 || hasOnlyLegacyDomesticCommercial
        ? [...CYLINDER_TYPES]
        : legacyTypes,
    defaultPrices: {
      ...defaults.settings.defaultPrices,
      ...((rawSettings.defaultPrices as Record<string, number>) || {}),
    },
  };

  return {
    ...defaults,
    customers,
    cylinders,
    movements,
    invoices,
    payments,
    settings: mergedSettings,
    users: Array.isArray(parsed.users)
      ? (parsed.users as DatabaseState['users'])
      : defaults.users,
    currentUserId:
      typeof parsed.currentUserId === 'string'
        ? parsed.currentUserId
        : defaults.currentUserId,
    backupHistory: Array.isArray(parsed.backupHistory)
      ? (parsed.backupHistory as DatabaseState['backupHistory'])
      : defaults.backupHistory,
  };
}

/** Non-sensitive UI preference helpers only (never store business records in localStorage). */
export function loadSidebarCollapsedPref(): boolean {
  try {
    return window.localStorage.getItem(UI_PREF_SIDEBAR_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveSidebarCollapsedPref(collapsed: boolean): void {
  try {
    window.localStorage.setItem(UI_PREF_SIDEBAR_KEY, collapsed ? '1' : '0');
  } catch {
    // Ignore storage access errors
  }
}

export interface ErpCloudStatusSummary {
  isCloudConfigured: boolean;
  configError: string | null;
}

export function getErpCloudStatus(): ErpCloudStatusSummary {
  return {
    isCloudConfigured: isSupabaseConfigured(),
    configError: getSupabaseConfigError(),
  };
}
