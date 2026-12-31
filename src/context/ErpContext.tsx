import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createInitialDatabaseState } from '../data/mockDatabase';
import {
  checkSupabaseAuthReachable,
  getSupabaseClient,
  getSupabaseConfigError,
  isSupabaseConfigured,
} from '../lib/supabaseClient';
import {
  addCylinder,
  adminCorrectCylinderStatus,
  applyVerifiedAdminMobileUpdate,
  archiveCustomer,
  computeDashboardMetrics,
  createCustomer,
  createHistoricalCustomerRecord,
  createInvoice,
  deleteCustomer,
  deleteCylinder,
  getCustomerLedgerSummary,
  getCustomerPendingEmptyByKey,
  performStockMovement,
  recordPayment,
  reverseInvoice,
  reversePayment,
  saveUser,
  updateCustomer,
  updateCylinder,
  updateSettings,
  userHasPermission,
  type CreateInvoiceDraft,
  type DashboardMetrics,
  type HistoricalCustomerRecordDraft,
  type ServiceResult,
  type VerifiedAdminMobileUpdate,
} from '../services/erpService';
import {
  exportLegacyLocalBackupJson,
  inspectLegacyLocalData,
  type LocalLegacyInspection,
} from '../services/migrationService';
import { migrateDatabaseState } from '../services/repository';
import {
  addCylinderInCloud,
  addHistoricalCustomerRecordInCloud,
  createCustomerInCloud,
  createInvoiceInCloud,
  deleteCustomerInCloud,
  deleteCylinderInCloud,
  getActiveCloudSession,
  importLegacyMigrationInCloud,
  loadCloudDatabaseState,
  performStockMovementInCloud,
  recordPaymentInCloud,
  reverseInvoiceInCloud,
  reversePaymentInCloud,
  saveSettingsInCloud,
  saveUserInCloud,
  signInToSupabaseCloud,
  signOutFromSupabaseCloud,
  subscribeToBusinessRealtime,
  updateCustomerInCloud,
  updateCylinderInCloud,
  type CloudSessionInfo,
} from '../services/supabaseRepository';
import { formatDateTimeDisplay, getNowTimestamp } from '../utils/formatters';
import type {
  AppSettings,
  AppUser,
  BackupRecord,
  Customer,
  CustomerLedgerSummary,
  Cylinder,
  CylinderMovement,
  CylinderSizeCode,
  CylinderStatus,
  CylinderType,
  DatabaseState,
  Invoice,
  MovementType,
  PaymentRecord,
  PaymentRecordMode,
  StaffPermissionKey,
} from '../types';

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  text: string;
}

export type CloudSyncStatus =
  | 'connected'
  | 'syncing'
  | 'offline'
  | 'error'
  | 'unconfigured';

interface ErpContextValue {
  state: DatabaseState;
  loading: boolean;
  isMockMode: boolean;
  cloudConfigured: boolean;
  cloudStatus: CloudSyncStatus;
  cloudError: string | null;
  lastSyncedAt: string | null;
  businessId: string | null;
  legacyInspection: LocalLegacyInspection;
  currentUser: AppUser | null;
  isAuthenticated: boolean;
  metrics: DashboardMetrics;
  toasts: ToastMessage[];
  dismissToast: (id: string) => void;
  notify: (type: ToastMessage['type'], text: string) => void;
  syncNow: () => Promise<void>;
  loginWithCredentials: (
    usernameOrEmail: string,
    password: string
  ) => Promise<{ ok: boolean; error?: string }>;
  logout: () => Promise<void>;
  hasPermission: (perm: StaffPermissionKey) => boolean;

  // Cloud-backed Domain actions (async, no silent fallback to localStorage)
  addCustomerAction: (
    input: Parameters<typeof createCustomer>[1]
  ) => Promise<ServiceResult<Customer>>;
  addHistoricalCustomerRecordAction: (
    draft: HistoricalCustomerRecordDraft
  ) => Promise<
    ServiceResult<{
      customer: Customer;
      invoice: Invoice;
      payments: PaymentRecord[];
    }>
  >;
  editCustomerAction: (
    customerId: string,
    input: Parameters<typeof updateCustomer>[2]
  ) => Promise<ServiceResult<Customer>>;
  deleteCustomerAction: (customerId: string) => Promise<ServiceResult<{ deletedId: string }>>;
  archiveCustomerAction: (
    customerId: string,
    archived: boolean
  ) => Promise<ServiceResult<Customer>>;
  addCylinderAction: (input: {
    cylinderNumber: string;
    type: CylinderType;
    cylinderSize: CylinderSizeCode;
    status: CylinderStatus;
    notes?: string;
    referenceNumber?: string;
  }) => Promise<ServiceResult<Cylinder>>;
  editCylinderAction: (
    cylinderId: string,
    input: {
      cylinderNumber: string;
      type: CylinderType;
      cylinderSize: CylinderSizeCode;
      notes?: string;
    }
  ) => Promise<ServiceResult<Cylinder>>;
  deleteCylinderAction: (
    cylinderId: string
  ) => Promise<ServiceResult<{ deletedNumber: string }>>;
  adminCorrectCylinderStatusAction: (
    cylinderId: string,
    newStatus: CylinderStatus,
    reason: string
  ) => Promise<ServiceResult<Cylinder>>;
  createInvoiceAction: (
    draft: CreateInvoiceDraft,
    idempotencyKey?: string
  ) => Promise<ServiceResult<Invoice>>;
  reverseInvoiceAction: (invoiceId: string, reason: string) => Promise<ServiceResult<Invoice>>;
  performStockMovementAction: (input: {
    cylinderNumbers: string[];
    movementType: MovementType;
    newStatus: CylinderStatus;
    referenceNumber: string;
    remarks: string;
  }) => Promise<ServiceResult<CylinderMovement[]>>;
  recordPaymentAction: (input: {
    invoiceId: string;
    amount: number;
    paymentDate: string;
    paymentMode: PaymentRecordMode;
    reference: string;
    notes: string;
  }) => Promise<ServiceResult<PaymentRecord>>;
  reversePaymentAction: (
    paymentId: string,
    reason: string
  ) => Promise<ServiceResult<PaymentRecord>>;
  updateSettingsAction: (nextSettings: AppSettings) => Promise<ServiceResult<AppSettings>>;
  updateAdminRegisteredMobile: (
    update: VerifiedAdminMobileUpdate
  ) => ServiceResult<{ mobile: string }>;
  saveUserAction: (user: AppUser) => Promise<ServiceResult<AppUser>>;
  exportBackupAction: (note?: string) => string;
  importBackupAction: (rawJson: string) => Promise<{ ok: boolean; error?: string }>;
  exportLegacyBackupJson: () => string;
  migrateLegacyDataToCloud: () => Promise<{ ok: boolean; summary?: string; error?: string }>;
  refreshLegacyInspection: () => void;
  getLedgerSummary: (customerId: string) => CustomerLedgerSummary | null;
  getCustomerPendingMap: (customerId: string) => Record<string, number>;
}

const ErpContext = createContext<ErpContextValue | null>(null);

export const ErpProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const cloudConfigured = isSupabaseConfigured();
  const [state, setState] = useState<DatabaseState>(() => createInitialDatabaseState());
  const [session, setSession] = useState<CloudSessionInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [cloudStatus, setCloudStatus] = useState<CloudSyncStatus>(() =>
    cloudConfigured ? 'syncing' : 'unconfigured'
  );
  const [cloudError, setCloudError] = useState<string | null>(() =>
    cloudConfigured ? null : getSupabaseConfigError()
  );
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [legacyInspection, setLegacyInspection] = useState<LocalLegacyInspection>(() =>
    inspectLegacyLocalData()
  );
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const syncingRef = useRef(false);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback((type: ToastMessage['type'], text: string) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { id, type, text }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5000);
  }, []);

  const refreshLegacyInspection = useCallback(() => {
    setLegacyInspection(inspectLegacyLocalData());
  }, []);

  const syncWithSession = useCallback(async (activeSession: CloudSessionInfo) => {
    if (!navigator.onLine) {
      setCloudStatus('offline');
      setCloudError('Device is offline. Reconnect to sync with Supabase.');
      return;
    }
    if (syncingRef.current) return;
    syncingRef.current = true;
    setCloudStatus('syncing');
    try {
      const loaded = await loadCloudDatabaseState(activeSession);
      setState(loaded.state);
      setCloudStatus('connected');
      setCloudError(null);
      setLastSyncedAt(getNowTimestamp());
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to synchronize with Supabase.';
      setCloudStatus(navigator.onLine ? 'error' : 'offline');
      setCloudError(msg);
      notify('error', msg);
    } finally {
      syncingRef.current = false;
    }
  }, [notify]);

  const syncNow = useCallback(async () => {
    if (!cloudConfigured || !session) return;
    await syncWithSession(session);
  }, [cloudConfigured, session, syncWithSession]);

  // Initial Supabase Auth session restore & listener
  useEffect(() => {
    let active = true;
    const client = getSupabaseClient();

    if (!client) {
      setLoading(false);
      setCloudStatus('unconfigured');
      setCloudError(getSupabaseConfigError());
      return () => {
        active = false;
      };
    }

    (async () => {
      try {
        const activeSess = await getActiveCloudSession();
        if (!active) return;
        if (activeSess) {
          setSession(activeSess);
          await syncWithSession(activeSess);
        } else {
          setSession(null);
          const health = await checkSupabaseAuthReachable();
          if (!active) return;
          if (health.reachable) {
            setCloudStatus('connected');
            setCloudError(null);
          } else {
            setCloudStatus(navigator.onLine ? 'error' : 'offline');
            setCloudError(health.error ?? 'Unable to reach Supabase Auth.');
          }
        }
      } catch (err) {
        if (!active) return;
        setCloudStatus(navigator.onLine ? 'error' : 'offline');
        setCloudError(err instanceof Error ? err.message : 'Unable to initialize cloud session.');
      } finally {
        if (active) setLoading(false);
      }
    })();

    const { data: authSub } = client.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') {
        setSession(null);
        setState(createInitialDatabaseState());
      }
    });

    return () => {
      active = false;
      authSub.subscription.unsubscribe();
    };
  }, [syncWithSession]);

  // Multi-device Realtime subscription + online/focus refresh
  useEffect(() => {
    if (!cloudConfigured || !session?.businessId) return;

    const unsubscribeRealtime = subscribeToBusinessRealtime(
      session.businessId,
      () => {
        void syncWithSession(session);
      },
      (status) => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          setCloudStatus(navigator.onLine ? 'error' : 'offline');
        } else if (status === 'SUBSCRIBED') {
          setCloudStatus('connected');
        }
      }
    );

    const handleOnline = () => {
      notify('info', 'Connection restored. Synchronizing with Supabase...');
      void syncWithSession(session);
    };
    const handleOffline = () => {
      setCloudStatus('offline');
      setCloudError('Offline: cloud saving and multi-device sync require internet access.');
      notify('error', 'You are offline. Changes cannot be saved until reconnected.');
    };
    const handleFocus = () => {
      if (navigator.onLine) {
        void syncWithSession(session);
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('focus', handleFocus);

    return () => {
      unsubscribeRealtime();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('focus', handleFocus);
    };
  }, [cloudConfigured, session, syncWithSession, notify]);

  const isAuthenticated = Boolean(session);

  const currentUser = useMemo(() => {
    if (!isAuthenticated || !session) return null;
    return state.users.find((u) => u.id === session.userId) || state.users[0] || null;
  }, [isAuthenticated, session, state.users]);

  const actorName = currentUser?.name || 'System';

  const hasPermission = useCallback(
    (perm: StaffPermissionKey): boolean => {
      if (!currentUser || !currentUser.active) return false;
      if (currentUser.role === 'Admin') return true;
      return currentUser.permissions.includes(perm);
    },
    [currentUser]
  );

  const loginWithCredentials = useCallback(
    async (usernameOrEmail: string, password: string): Promise<{ ok: boolean; error?: string }> => {
      if (!cloudConfigured) {
        return {
          ok: false,
          error:
            getSupabaseConfigError() ??
            'Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.',
        };
      }
      if (!navigator.onLine) {
        return { ok: false, error: 'You are offline. Connect to the internet to sign in.' };
      }

      const res = await signInToSupabaseCloud(usernameOrEmail, password);
      if (!res.ok || !res.data) {
        return { ok: false, error: res.error || 'Sign in failed.' };
      }

      setSession(res.data);
      await syncWithSession(res.data);
      notify('success', 'Signed in and synced with STAR ENTERPRISES cloud database.');
      return { ok: true };
    },
    [cloudConfigured, syncWithSession, notify]
  );

  const logout = useCallback(async () => {
    await signOutFromSupabaseCloud();
    setSession(null);
    setState(createInitialDatabaseState());
    notify('info', 'Signed out of STAR ENTERPRISES.');
  }, [notify]);

  const ensureCloudReady = useCallback(<T,>(): ServiceResult<T> | null => {
    if (!cloudConfigured) {
      const msg = getSupabaseConfigError() ?? 'Supabase backend is not configured.';
      notify('error', msg);
      return { ok: false, error: msg };
    }
    if (!session) {
      const msg = 'Authenticated Supabase session is required.';
      notify('error', msg);
      return { ok: false, error: msg };
    }
    if (!navigator.onLine) {
      const msg = 'Device is offline. Cannot save changes without Supabase connectivity.';
      setCloudStatus('offline');
      setCloudError(msg);
      notify('error', msg);
      return { ok: false, error: msg };
    }
    return null;
  }, [cloudConfigured, session, notify]);

  const addCustomerAction = useCallback(
    async (input: Parameters<typeof createCustomer>[1]): Promise<ServiceResult<Customer>> => {
      const blocked = ensureCloudReady<Customer>();
      if (blocked) return blocked;

      const localCheck = createCustomer(state, input);
      if (!localCheck.ok) {
        notify('error', localCheck.error);
        return localCheck;
      }

      const cloudRes = await createCustomerInCloud(session!.businessId, localCheck.data);
      if (!cloudRes.ok) {
        setCloudError(cloudRes.error || 'Failed to save customer.');
        notify('error', cloudRes.error || 'Failed to save customer.');
        return { ok: false, error: cloudRes.error || 'Failed to save customer.' };
      }

      await syncWithSession(session!);
      notify('success', `Customer ${localCheck.data.name} (${localCheck.data.id}) saved to cloud.`);
      return localCheck;
    },
    [ensureCloudReady, state, session, syncWithSession, notify]
  );

  const addHistoricalCustomerRecordAction = useCallback(
    async (
      draft: HistoricalCustomerRecordDraft
    ): Promise<
      ServiceResult<{ customer: Customer; invoice: Invoice; payments: PaymentRecord[] }>
    > => {
      const blocked = ensureCloudReady<{
        customer: Customer;
        invoice: Invoice;
        payments: PaymentRecord[];
      }>();
      if (blocked) return blocked;

      const localCheck = createHistoricalCustomerRecord(state, draft, actorName);
      if (!localCheck.ok) {
        notify('error', localCheck.error);
        return localCheck;
      }

      const cloudRes = await addHistoricalCustomerRecordInCloud({
        ...draft,
        generatedCustomerId: localCheck.data.customer.id,
        subtotal: localCheck.data.invoice.subtotal,
        emptyBalances: localCheck.data.emptyBalances,
        totalPreviousPendingEmpty: localCheck.data.totalPreviousPendingEmpty,
        totalCurrentPendingEmpty: localCheck.data.totalCurrentPendingEmpty,
      });

      if (!cloudRes.ok || !cloudRes.data) {
        const err = cloudRes.error || 'Failed to save historical customer record.';
        setCloudError(err);
        notify('error', err);
        return { ok: false, error: err };
      }

      await syncWithSession(session!);
      notify(
        'success',
        `Historical record ${cloudRes.data.billNumber} saved for ${localCheck.data.customer.name}.`
      );
      return {
        ok: true,
        state: localCheck.state,
        data: {
          customer: localCheck.data.customer,
          invoice: localCheck.data.invoice,
          payments: localCheck.data.payments,
        },
      };
    },
    [ensureCloudReady, state, actorName, session, syncWithSession, notify]
  );

  const editCustomerAction = useCallback(
    async (
      customerId: string,
      input: Parameters<typeof updateCustomer>[2]
    ): Promise<ServiceResult<Customer>> => {
      const blocked = ensureCloudReady<Customer>();
      if (blocked) return blocked;

      const localCheck = updateCustomer(state, customerId, input);
      if (!localCheck.ok) {
        notify('error', localCheck.error);
        return localCheck;
      }

      const cloudRes = await updateCustomerInCloud(session!.businessId, localCheck.data);
      if (!cloudRes.ok) {
        setCloudError(cloudRes.error || 'Failed to update customer.');
        notify('error', cloudRes.error || 'Failed to update customer.');
        return { ok: false, error: cloudRes.error || 'Failed to update customer.' };
      }

      await syncWithSession(session!);
      notify('success', `Customer ${localCheck.data.name} updated.`);
      return localCheck;
    },
    [ensureCloudReady, state, session, syncWithSession, notify]
  );

  const deleteCustomerAction = useCallback(
    async (customerId: string): Promise<ServiceResult<{ deletedId: string }>> => {
      const blocked = ensureCloudReady<{ deletedId: string }>();
      if (blocked) return blocked;

      const localCheck = deleteCustomer(state, customerId, currentUser);
      if (!localCheck.ok) {
        notify('error', localCheck.error);
        return localCheck;
      }

      const cloudRes = await deleteCustomerInCloud(session!.businessId, customerId);
      if (!cloudRes.ok) {
        notify('error', cloudRes.error || 'Failed to delete customer.');
        return { ok: false, error: cloudRes.error || 'Failed to delete customer.' };
      }

      await syncWithSession(session!);
      notify('info', 'Customer deleted.');
      return localCheck;
    },
    [ensureCloudReady, state, currentUser, session, syncWithSession, notify]
  );

  const archiveCustomerAction = useCallback(
    async (customerId: string, archived: boolean): Promise<ServiceResult<Customer>> => {
      const blocked = ensureCloudReady<Customer>();
      if (blocked) return blocked;

      const localCheck = archiveCustomer(state, customerId, archived, currentUser);
      if (!localCheck.ok) {
        notify('error', localCheck.error);
        return localCheck;
      }

      const cloudRes = await updateCustomerInCloud(session!.businessId, localCheck.data);
      if (!cloudRes.ok) {
        notify('error', cloudRes.error || 'Failed to update archive status.');
        return { ok: false, error: cloudRes.error || 'Failed to update archive status.' };
      }

      await syncWithSession(session!);
      notify('info', archived ? 'Customer archived.' : 'Customer restored from archive.');
      return localCheck;
    },
    [ensureCloudReady, state, currentUser, session, syncWithSession, notify]
  );

  const addCylinderAction = useCallback(
    async (input: {
      cylinderNumber: string;
      type: CylinderType;
      cylinderSize: CylinderSizeCode;
      status: CylinderStatus;
      notes?: string;
      referenceNumber?: string;
    }): Promise<ServiceResult<Cylinder>> => {
      const blocked = ensureCloudReady<Cylinder>();
      if (blocked) return blocked;

      const localCheck = addCylinder(state, input, actorName);
      if (!localCheck.ok) {
        notify('error', localCheck.error);
        return localCheck;
      }

      const movement = localCheck.state.movements[0];
      const cloudRes = await addCylinderInCloud(session!.businessId, localCheck.data, movement);
      if (!cloudRes.ok) {
        notify('error', cloudRes.error || 'Failed to register cylinder.');
        return { ok: false, error: cloudRes.error || 'Failed to register cylinder.' };
      }

      await syncWithSession(session!);
      notify('success', `Cylinder ${localCheck.data.cylinderNumber} added to cloud stock.`);
      return localCheck;
    },
    [ensureCloudReady, state, actorName, session, syncWithSession, notify]
  );

  const editCylinderAction = useCallback(
    async (
      cylinderId: string,
      input: {
        cylinderNumber: string;
        type: CylinderType;
        cylinderSize: CylinderSizeCode;
        notes?: string;
      }
    ): Promise<ServiceResult<Cylinder>> => {
      const blocked = ensureCloudReady<Cylinder>();
      if (blocked) return blocked;

      const localCheck = updateCylinder(state, cylinderId, input);
      if (!localCheck.ok) {
        notify('error', localCheck.error);
        return localCheck;
      }

      const cloudRes = await updateCylinderInCloud(session!.businessId, localCheck.data);
      if (!cloudRes.ok) {
        notify('error', cloudRes.error || 'Failed to update cylinder.');
        return { ok: false, error: cloudRes.error || 'Failed to update cylinder.' };
      }

      await syncWithSession(session!);
      notify('success', `Cylinder ${localCheck.data.cylinderNumber} updated.`);
      return localCheck;
    },
    [ensureCloudReady, state, session, syncWithSession, notify]
  );

  const deleteCylinderAction = useCallback(
    async (cylinderId: string): Promise<ServiceResult<{ deletedNumber: string }>> => {
      const blocked = ensureCloudReady<{ deletedNumber: string }>();
      if (blocked) return blocked;

      const localCheck = deleteCylinder(state, cylinderId, currentUser);
      if (!localCheck.ok) {
        notify('error', localCheck.error);
        return localCheck;
      }

      const cloudRes = await deleteCylinderInCloud(session!.businessId, cylinderId);
      if (!cloudRes.ok) {
        notify('error', cloudRes.error || 'Failed to delete cylinder.');
        return { ok: false, error: cloudRes.error || 'Failed to delete cylinder.' };
      }

      await syncWithSession(session!);
      notify('info', `Cylinder ${localCheck.data.deletedNumber} deleted.`);
      return localCheck;
    },
    [ensureCloudReady, state, currentUser, session, syncWithSession, notify]
  );

  const adminCorrectCylinderStatusAction = useCallback(
    async (
      cylinderId: string,
      newStatus: CylinderStatus,
      reason: string
    ): Promise<ServiceResult<Cylinder>> => {
      const blocked = ensureCloudReady<Cylinder>();
      if (blocked) return blocked;

      const localCheck = adminCorrectCylinderStatus(state, cylinderId, newStatus, reason, currentUser);
      if (!localCheck.ok) {
        notify('error', localCheck.error);
        return localCheck;
      }

      const cloudRes = await performStockMovementInCloud({
        cylinderNumbers: [localCheck.data.cylinderNumber],
        movementType: 'Admin Stock Adjustment',
        newStatus,
        referenceNumber: `ADMIN-ADJ-${Date.now().toString().slice(-5)}`,
        remarks: reason.trim(),
      });
      if (!cloudRes.ok) {
        notify('error', cloudRes.error || 'Failed to adjust cylinder status.');
        return { ok: false, error: cloudRes.error || 'Failed to adjust cylinder status.' };
      }

      await syncWithSession(session!);
      notify('success', `Cylinder ${localCheck.data.cylinderNumber} status corrected.`);
      return localCheck;
    },
    [ensureCloudReady, state, currentUser, session, syncWithSession, notify]
  );

  const createInvoiceAction = useCallback(
    async (
      draft: CreateInvoiceDraft,
      idempotencyKey?: string
    ): Promise<ServiceResult<Invoice>> => {
      const blocked = ensureCloudReady<Invoice>();
      if (blocked) return blocked;

      const localCheck = createInvoice(state, draft, actorName);
      if (!localCheck.ok) {
        notify('error', localCheck.error);
        return localCheck;
      }

      const cloudRes = await createInvoiceInCloud({
        ...draft,
        idempotencyKey:
          idempotencyKey ||
          `IDEMP-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        emptyBalances: localCheck.data.emptyBalances,
        totalPreviousPendingEmpty: localCheck.data.totalPreviousPendingEmpty,
        totalCurrentPendingEmpty: localCheck.data.totalCurrentPendingEmpty,
      });

      if (!cloudRes.ok || !cloudRes.data) {
        const err = cloudRes.error || 'Cloud invoice transaction failed.';
        setCloudError(err);
        notify('error', err);
        return { ok: false, error: err };
      }

      // Authoritative reload from Supabase so server-assigned sequential bill number is reflected
      const fresh = await loadCloudDatabaseState(session!);
      setState(fresh.state);
      setCloudStatus('connected');
      setCloudError(null);
      setLastSyncedAt(getNowTimestamp());

      const committed =
        fresh.state.invoices.find((i) => i.id === cloudRes.data!.invoiceId) ??
        ({
          ...localCheck.data,
          id: cloudRes.data.invoiceId,
          billNumber: cloudRes.data.billNumber,
        } satisfies Invoice);

      notify('success', `Invoice ${committed.billNumber} saved to cloud.`);
      return { ok: true, state: fresh.state, data: committed };
    },
    [ensureCloudReady, state, actorName, session, notify]
  );

  const reverseInvoiceAction = useCallback(
    async (invoiceId: string, reason: string): Promise<ServiceResult<Invoice>> => {
      const blocked = ensureCloudReady<Invoice>();
      if (blocked) return blocked;

      if (!userHasPermission(currentUser, 'reverse_invoice')) {
        const denied: ServiceResult<Invoice> = {
          ok: false,
          error: 'Only an authorized Administrator can cancel or reverse invoices.',
        };
        notify('error', denied.error);
        return denied;
      }

      const localCheck = reverseInvoice(state, invoiceId, reason, actorName);
      if (!localCheck.ok) {
        notify('error', localCheck.error);
        return localCheck;
      }

      const cloudRes = await reverseInvoiceInCloud(invoiceId, reason);
      if (!cloudRes.ok) {
        notify('error', cloudRes.error || 'Failed to cancel/reverse invoice.');
        return { ok: false, error: cloudRes.error || 'Failed to cancel/reverse invoice.' };
      }

      await syncWithSession(session!);
      notify('info', `Invoice ${localCheck.data.billNumber} cancelled & reversed.`);
      return localCheck;
    },
    [ensureCloudReady, state, currentUser, actorName, session, syncWithSession, notify]
  );

  const performStockMovementAction = useCallback(
    async (input: {
      cylinderNumbers: string[];
      movementType: MovementType;
      newStatus: CylinderStatus;
      referenceNumber: string;
      remarks: string;
    }): Promise<ServiceResult<CylinderMovement[]>> => {
      const blocked = ensureCloudReady<CylinderMovement[]>();
      if (blocked) return blocked;

      if (
        input.movementType === 'Admin Stock Adjustment' &&
        !userHasPermission(currentUser, 'admin_stock_correction')
      ) {
        const denied: ServiceResult<CylinderMovement[]> = {
          ok: false,
          error: 'Only an Administrator can apply stock adjustments.',
        };
        notify('error', denied.error);
        return denied;
      }

      const localCheck = performStockMovement(state, input, actorName);
      if (!localCheck.ok) {
        notify('error', localCheck.error);
        return localCheck;
      }

      const cloudRes = await performStockMovementInCloud(input);
      if (!cloudRes.ok) {
        notify('error', cloudRes.error || 'Stock movement failed in cloud.');
        return { ok: false, error: cloudRes.error || 'Stock movement failed in cloud.' };
      }

      await syncWithSession(session!);
      notify('success', `${localCheck.data.length} cylinder movement(s) saved.`);
      return localCheck;
    },
    [ensureCloudReady, state, actorName, currentUser, session, syncWithSession, notify]
  );

  const recordPaymentAction = useCallback(
    async (input: {
      invoiceId: string;
      amount: number;
      paymentDate: string;
      paymentMode: PaymentRecordMode;
      reference: string;
      notes: string;
    }): Promise<ServiceResult<PaymentRecord>> => {
      const blocked = ensureCloudReady<PaymentRecord>();
      if (blocked) return blocked;

      const localCheck = recordPayment(state, input, actorName);
      if (!localCheck.ok) {
        notify('error', localCheck.error);
        return localCheck;
      }

      const cloudRes = await recordPaymentInCloud(input);
      if (!cloudRes.ok || !cloudRes.data) {
        notify('error', cloudRes.error || 'Failed to record payment.');
        return { ok: false, error: cloudRes.error || 'Failed to record payment.' };
      }

      await syncWithSession(session!);
      notify('success', `Payment receipt ${cloudRes.data.receiptNumber} recorded.`);
      return localCheck;
    },
    [ensureCloudReady, state, actorName, session, syncWithSession, notify]
  );

  const reversePaymentAction = useCallback(
    async (paymentId: string, reason: string): Promise<ServiceResult<PaymentRecord>> => {
      const blocked = ensureCloudReady<PaymentRecord>();
      if (blocked) return blocked;

      const localCheck = reversePayment(state, paymentId, reason, currentUser);
      if (!localCheck.ok) {
        notify('error', localCheck.error);
        return localCheck;
      }

      const cloudRes = await reversePaymentInCloud(paymentId, reason);
      if (!cloudRes.ok) {
        notify('error', cloudRes.error || 'Failed to reverse payment.');
        return { ok: false, error: cloudRes.error || 'Failed to reverse payment.' };
      }

      await syncWithSession(session!);
      notify('info', `Payment ${localCheck.data.receiptNumber} reversed.`);
      return localCheck;
    },
    [ensureCloudReady, state, currentUser, session, syncWithSession, notify]
  );

  const updateSettingsAction = useCallback(
    async (nextSettings: AppSettings): Promise<ServiceResult<AppSettings>> => {
      const blocked = ensureCloudReady<AppSettings>();
      if (blocked) return blocked;

      if (!userHasPermission(currentUser, 'settings')) {
        const denied: ServiceResult<AppSettings> = {
          ok: false,
          error: 'Only an Administrator can update company settings.',
        };
        notify('error', denied.error);
        return denied;
      }

      const localCheck = updateSettings(state, nextSettings);
      if (!localCheck.ok) {
        notify('error', localCheck.error);
        return localCheck;
      }

      const cloudRes = await saveSettingsInCloud(session!.businessId, localCheck.data);
      if (!cloudRes.ok) {
        notify('error', cloudRes.error || 'Failed to save settings.');
        return { ok: false, error: cloudRes.error || 'Failed to save settings.' };
      }

      await syncWithSession(session!);
      notify('success', 'Settings saved to Supabase.');
      return localCheck;
    },
    [ensureCloudReady, state, currentUser, session, syncWithSession, notify]
  );

  const updateAdminRegisteredMobile = useCallback(
    (update: VerifiedAdminMobileUpdate): ServiceResult<{ mobile: string }> => {
      const res = applyVerifiedAdminMobileUpdate(state, currentUser, update);
      if (res.ok) {
        setState(res.state);
      }
      return res;
    },
    [currentUser, state]
  );

  const saveUserAction = useCallback(
    async (user: AppUser): Promise<ServiceResult<AppUser>> => {
      const blocked = ensureCloudReady<AppUser>();
      if (blocked) return blocked;

      if (!userHasPermission(currentUser, 'users')) {
        const denied: ServiceResult<AppUser> = {
          ok: false,
          error: 'Only an Administrator can manage user accounts.',
        };
        notify('error', denied.error);
        return denied;
      }

      const localCheck = saveUser(state, user);
      if (!localCheck.ok) {
        notify('error', localCheck.error);
        return localCheck;
      }

      const cloudRes = await saveUserInCloud(session!.businessId, localCheck.data);
      if (!cloudRes.ok) {
        notify('error', cloudRes.error || 'Failed to save user.');
        return { ok: false, error: cloudRes.error || 'Failed to save user.' };
      }

      await syncWithSession(session!);
      notify('success', `User ${localCheck.data.name} saved.`);
      return localCheck;
    },
    [ensureCloudReady, state, currentUser, session, syncWithSession, notify]
  );

  const exportBackupAction = useCallback(
    (note?: string) => {
      if (!userHasPermission(currentUser, 'backups')) {
        notify('error', 'Only an Administrator can export backups.');
        return '';
      }
      const entry: BackupRecord = {
        id: `BKP-${Date.now()}`,
        date: getNowTimestamp(),
        type: 'Export',
        note: note?.trim() || `Cloud JSON backup (${formatDateTimeDisplay(getNowTimestamp())})`,
        recordCount: state.customers.length + state.cylinders.length + state.invoices.length,
      };
      const safeExport = {
        ...state,
        backupHistory: [entry, ...(state.backupHistory || [])],
        users: state.users.map(({ devPasswordHash: _omit, ...rest }) => rest),
      };
      notify('success', 'Backup JSON exported.');
      return JSON.stringify(safeExport, null, 2);
    },
    [currentUser, state, notify]
  );

  const importBackupAction = useCallback(
    async (rawJson: string): Promise<{ ok: boolean; error?: string }> => {
      if (!userHasPermission(currentUser, 'backups')) {
        return { ok: false, error: 'Only an Administrator can restore backups.' };
      }
      const blocked = ensureCloudReady();
      if (blocked && !blocked.ok) return { ok: false, error: blocked.error };

      try {
        const parsed = JSON.parse(rawJson) as DatabaseState;
        if (
          !parsed ||
          !Array.isArray(parsed.customers) ||
          !Array.isArray(parsed.cylinders) ||
          !Array.isArray(parsed.invoices)
        ) {
          return { ok: false, error: 'Invalid backup file structure.' };
        }
        const migrated = migrateDatabaseState(parsed);
        const cloudRes = await importLegacyMigrationInCloud(migrated);
        if (!cloudRes.ok || !cloudRes.data) {
          return { ok: false, error: cloudRes.error || 'Cloud import failed.' };
        }
        await syncWithSession(session!);
        notify(
          'success',
          `Imported ${cloudRes.data.customersImported} customers, ${cloudRes.data.cylindersImported} cylinders, ${cloudRes.data.invoicesImported} invoices safely (duplicates skipped).`
        );
        return { ok: true };
      } catch {
        return { ok: false, error: 'Could not read backup file. Please upload a valid JSON file.' };
      }
    },
    [ensureCloudReady, currentUser, session, syncWithSession, notify]
  );

  const exportLegacyBackupJson = useCallback(() => {
    const inspection = inspectLegacyLocalData();
    if (!inspection.payload) return '';
    return exportLegacyLocalBackupJson(inspection.payload);
  }, []);

  const migrateLegacyDataToCloud = useCallback(async () => {
    if (!userHasPermission(currentUser, 'backups')) {
      return { ok: false, error: 'Only an Administrator can migrate legacy data.' };
    }
    const blocked = ensureCloudReady();
    if (blocked && !blocked.ok) return { ok: false, error: blocked.error };

    const inspection = inspectLegacyLocalData();
    if (!inspection.payload || !inspection.hasGenuineRecords) {
      return { ok: false, error: 'No genuine local records found to migrate.' };
    }

    const res = await importLegacyMigrationInCloud(inspection.payload);
    if (!res.ok || !res.data) {
      return { ok: false, error: res.error || 'Migration failed.' };
    }

    await syncWithSession(session!);
    const summary = `Migrated ${res.data.customersImported} customers, ${res.data.cylindersImported} cylinders, ${res.data.invoicesImported} invoices, ${res.data.paymentsImported} payments, and ${res.data.movementsImported} movements (duplicates skipped safely).`;
    notify('success', summary);
    return { ok: true, summary };
  }, [ensureCloudReady, currentUser, session, syncWithSession, notify]);

  const getLedgerSummary = useCallback(
    (customerId: string) => getCustomerLedgerSummary(state, customerId),
    [state]
  );

  const getCustomerPendingMap = useCallback(
    (customerId: string) => getCustomerPendingEmptyByKey(state.invoices, customerId),
    [state.invoices]
  );

  const metrics = useMemo(() => computeDashboardMetrics(state), [state]);

  const value: ErpContextValue = {
    state,
    loading,
    isMockMode: false,
    cloudConfigured,
    cloudStatus,
    cloudError,
    lastSyncedAt,
    businessId: session?.businessId ?? null,
    legacyInspection,
    currentUser,
    isAuthenticated,
    metrics,
    toasts,
    dismissToast,
    notify,
    syncNow,
    loginWithCredentials,
    logout,
    hasPermission,
    addCustomerAction,
    addHistoricalCustomerRecordAction,
    editCustomerAction,
    deleteCustomerAction,
    archiveCustomerAction,
    addCylinderAction,
    editCylinderAction,
    deleteCylinderAction,
    adminCorrectCylinderStatusAction,
    createInvoiceAction,
    reverseInvoiceAction,
    performStockMovementAction,
    recordPaymentAction,
    reversePaymentAction,
    updateSettingsAction,
    updateAdminRegisteredMobile,
    saveUserAction,
    exportBackupAction,
    importBackupAction,
    exportLegacyBackupJson,
    migrateLegacyDataToCloud,
    refreshLegacyInspection,
    getLedgerSummary,
    getCustomerPendingMap,
  };

  return <ErpContext.Provider value={value}>{children}</ErpContext.Provider>;
};

export function useErp(): ErpContextValue {
  const ctx = useContext(ErpContext);
  if (!ctx) throw new Error('useErp must be used within ErpProvider');
  return ctx;
}
