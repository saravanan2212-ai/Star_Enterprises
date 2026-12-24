import { migrateDatabaseState } from './repository';
import type { DatabaseState } from '../types';

export const LEGACY_LOCAL_STORAGE_KEY = 'star_enterprises_erp_mock_db_v2';

export interface LocalLegacyInspection {
  found: boolean;
  customerCount: number;
  cylinderCount: number;
  invoiceCount: number;
  paymentCount: number;
  movementCount: number;
  hasGenuineRecords: boolean;
  demoExcludedCount: number;
  payload: DatabaseState | null;
}

const KNOWN_DEMO_NAMES = new Set([
  'demo customer',
  'test customer',
  'sample customer',
  'example customer',
]);

/**
 * Inspect legacy localStorage records safely without overwriting or deleting data.
 * Filters out obvious demo/test records so only genuine business records are queued for Supabase import.
 */
export function inspectLegacyLocalData(): LocalLegacyInspection {
  try {
    const raw = window.localStorage.getItem(LEGACY_LOCAL_STORAGE_KEY);
    if (!raw) {
      return {
        found: false,
        customerCount: 0,
        cylinderCount: 0,
        invoiceCount: 0,
        paymentCount: 0,
        movementCount: 0,
        hasGenuineRecords: false,
        demoExcludedCount: 0,
        payload: null,
      };
    }

    const parsed = migrateDatabaseState(JSON.parse(raw));
    const genuineCustomers = parsed.customers.filter(
      (c) => !KNOWN_DEMO_NAMES.has(c.name.trim().toLowerCase()) && !c.id.startsWith('DEMO-')
    );
    const genuineCustIds = new Set(genuineCustomers.map((c) => c.id));
    const genuineCylinders = parsed.cylinders.filter((c) => !c.id.startsWith('DEMO-'));
    const genuineInvoices = parsed.invoices.filter(
      (i) => !i.id.startsWith('DEMO-') && (genuineCustIds.size === 0 || genuineCustIds.has(i.customerId))
    );
    const genuinePayments = parsed.payments.filter((p) => !p.id.startsWith('DEMO-'));
    const genuineMovements = parsed.movements.filter((m) => !m.id.startsWith('DEMO-'));

    const demoExcludedCount =
      parsed.customers.length -
      genuineCustomers.length +
      (parsed.cylinders.length - genuineCylinders.length) +
      (parsed.invoices.length - genuineInvoices.length) +
      (parsed.payments.length - genuinePayments.length);

    const total =
      genuineCustomers.length +
      genuineCylinders.length +
      genuineInvoices.length +
      genuinePayments.length +
      genuineMovements.length;

    return {
      found: true,
      customerCount: genuineCustomers.length,
      cylinderCount: genuineCylinders.length,
      invoiceCount: genuineInvoices.length,
      paymentCount: genuinePayments.length,
      movementCount: genuineMovements.length,
      hasGenuineRecords: total > 0,
      demoExcludedCount,
      payload: {
        ...parsed,
        customers: genuineCustomers,
        cylinders: genuineCylinders,
        invoices: genuineInvoices,
        payments: genuinePayments,
        movements: genuineMovements,
      },
    };
  } catch {
    return {
      found: false,
      customerCount: 0,
      cylinderCount: 0,
      invoiceCount: 0,
      paymentCount: 0,
      movementCount: 0,
      hasGenuineRecords: false,
      demoExcludedCount: 0,
      payload: null,
    };
  }
}

export function exportLegacyLocalBackupJson(state: DatabaseState): string {
  const safe = {
    exportedAt: new Date().toISOString(),
    source: 'legacy_browser_local_storage',
    ...state,
    users: state.users.map(({ devPasswordHash: _omit, ...rest }) => rest),
  };
  return JSON.stringify(safe, null, 2);
}

export function clearLegacyLocalDatabaseAfterVerifiedMigration(): void {
  try {
    window.localStorage.removeItem(LEGACY_LOCAL_STORAGE_KEY);
  } catch {
    // Ignore storage access errors
  }
}
