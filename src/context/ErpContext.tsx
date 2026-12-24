import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { createInitialDatabaseState } from '../data/mockDatabase';
import {
  addCylinder,
  adminCorrectCylinderStatus,
  archiveCustomer,
  computeDashboardMetrics,
  createCustomer,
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
  type ServiceResult,
} from '../services/erpService';
import { erpRepository, migrateDatabaseState } from '../services/repository';
import {
  formatDateTimeDisplay,
  getNowTimestamp,
  sha256Hex,
} from '../utils/formatters';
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

interface ErpContextValue {
  state: DatabaseState;
  loading: boolean;
  isMockMode: boolean;
  currentUser: AppUser | null;
  isAuthenticated: boolean;
  metrics: DashboardMetrics;
  toasts: ToastMessage[];
  dismissToast: (id: string) => void;
  notify: (type: ToastMessage['type'], text: string) => void;
  loginAsUser: (userId: string) => void;
  loginWithCredentials: (
    username: string,
    password: string
  ) => Promise<{ ok: boolean; error?: string }>;
  logout: () => void;
  hasPermission: (perm: StaffPermissionKey) => boolean;
  resetMockDatabase: () => Promise<void>;

  // Domain actions
  addCustomerAction: (input: Parameters<typeof createCustomer>[1]) => ServiceResult<Customer>;
  editCustomerAction: (
    customerId: string,
    input: Parameters<typeof updateCustomer>[2]
  ) => ServiceResult<Customer>;
  deleteCustomerAction: (customerId: string) => ServiceResult<{ deletedId: string }>;
  archiveCustomerAction: (customerId: string, archived: boolean) => ServiceResult<Customer>;
  addCylinderAction: (input: {
    cylinderNumber: string;
    type: CylinderType;
    cylinderSize: CylinderSizeCode;
    status: CylinderStatus;
    notes?: string;
    referenceNumber?: string;
  }) => ServiceResult<Cylinder>;
  editCylinderAction: (
    cylinderId: string,
    input: {
      cylinderNumber: string;
      type: CylinderType;
      cylinderSize: CylinderSizeCode;
      notes?: string;
    }
  ) => ServiceResult<Cylinder>;
  deleteCylinderAction: (cylinderId: string) => ServiceResult<{ deletedNumber: string }>;
  adminCorrectCylinderStatusAction: (
    cylinderId: string,
    newStatus: CylinderStatus,
    reason: string
  ) => ServiceResult<Cylinder>;
  createInvoiceAction: (draft: CreateInvoiceDraft) => ServiceResult<Invoice>;
  reverseInvoiceAction: (invoiceId: string, reason: string) => ServiceResult<Invoice>;
  performStockMovementAction: (input: {
    cylinderNumbers: string[];
    movementType: MovementType;
    newStatus: CylinderStatus;
    referenceNumber: string;
    remarks: string;
  }) => ServiceResult<CylinderMovement[]>;
  recordPaymentAction: (input: {
    invoiceId: string;
    amount: number;
    paymentDate: string;
    paymentMode: PaymentRecordMode;
    reference: string;
    notes: string;
  }) => ServiceResult<PaymentRecord>;
  reversePaymentAction: (paymentId: string, reason: string) => ServiceResult<PaymentRecord>;
  updateSettingsAction: (nextSettings: AppSettings) => ServiceResult<AppSettings>;
  saveUserAction: (user: AppUser) => ServiceResult<AppUser>;
  exportBackupAction: (note?: string) => string;
  importBackupAction: (rawJson: string) => { ok: boolean; error?: string };
  getLedgerSummary: (customerId: string) => CustomerLedgerSummary | null;
  getCustomerPendingMap: (customerId: string) => Record<string, number>;
}

const ErpContext = createContext<ErpContextValue | null>(null);

export const ErpProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [state, setState] = useState<DatabaseState>(() => createInitialDatabaseState());
  const [loading, setLoading] = useState(true);
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(() => {
    try {
      return window.sessionStorage.getItem('star_enterprises_dev_auth') === '1';
    } catch {
      return false;
    }
  });
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  useEffect(() => {
    let active = true;
    erpRepository.loadState().then((loaded) => {
      if (!active) return;
      setState(loaded);
      setLoading(false);
    });
    return () => {
      active = false;
    };
  }, []);

  const persistState = useCallback((next: DatabaseState) => {
    setState(next);
    void erpRepository.saveState(next);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const notify = useCallback((type: ToastMessage['type'], text: string) => {
    const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev, { id, type, text }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const currentUser = useMemo(() => {
    if (!isAuthenticated) return null;
    return state.users.find((u) => u.id === state.currentUserId) || state.users[0] || null;
  }, [isAuthenticated, state.users, state.currentUserId]);

  const actorName = currentUser?.name || 'System';

  const hasPermission = useCallback(
    (perm: StaffPermissionKey): boolean => {
      if (!currentUser || !currentUser.active) return false;
      if (currentUser.role === 'Admin') return true;
      return currentUser.permissions.includes(perm);
    },
    [currentUser]
  );

  const loginAsUser = useCallback(
    (userId: string) => {
      if (!userHasPermission(currentUser, 'users')) {
        notify('error', 'Only an Administrator can switch user accounts.');
        return;
      }
      const target = state.users.find((u) => u.id === userId && u.active);
      if (!target) {
        notify('error', 'User not found or inactive.');
        return;
      }
      persistState({ ...state, currentUserId: target.id });
      setIsAuthenticated(true);
      try {
        window.sessionStorage.setItem('star_enterprises_dev_auth', '1');
      } catch {
        // ignore
      }
      notify('info', `Signed in as ${target.name} (${target.role})`);
    },
    [currentUser, state, persistState, notify]
  );

  const loginWithCredentials = useCallback(
    async (username: string, password: string): Promise<{ ok: boolean; error?: string }> => {
      const cleanUser = username.trim();
      if (!cleanUser || !password) {
        return { ok: false, error: 'Please enter both Company / Admin Name and Password.' };
      }

      const match = state.users.find(
        (u) => u.username.toLowerCase() === cleanUser.toLowerCase()
      );
      if (!match) {
        return { ok: false, error: 'Invalid admin or staff credentials.' };
      }
      if (!match.active) {
        return { ok: false, error: 'This account is currently disabled.' };
      }

      try {
        const enteredHash = await sha256Hex(password);
        if (!match.devPasswordHash || enteredHash !== match.devPasswordHash) {
          return { ok: false, error: 'Incorrect password. Please try again.' };
        }
      } catch {
        return { ok: false, error: 'Unable to verify credentials in this browser context.' };
      }

      const nextUsers = state.users.map((u) =>
        u.id === match.id ? { ...u, lastLogin: getNowTimestamp() } : u
      );
      persistState({ ...state, users: nextUsers, currentUserId: match.id });
      setIsAuthenticated(true);
      try {
        window.sessionStorage.setItem('star_enterprises_dev_auth', '1');
      } catch {
        // ignore
      }
      notify('success', `Signed in as ${match.name}`);
      return { ok: true };
    },
    [state, persistState, notify]
  );

  const logout = useCallback(() => {
    setIsAuthenticated(false);
    try {
      window.sessionStorage.removeItem('star_enterprises_dev_auth');
    } catch {
      // ignore
    }
    notify('info', 'Signed out of STAR ENTERPRISES.');
  }, [notify]);

  const resetMockDatabase = useCallback(async () => {
    if (!userHasPermission(currentUser, 'backups')) {
      notify('error', 'Only an Administrator can reset data.');
      return;
    }
    const fresh = await erpRepository.resetMockState();
    setState(fresh);
    setIsAuthenticated(true);
    notify('info', 'All local data cleared to empty starting state.');
  }, [currentUser, notify]);

  const runMutation = useCallback(
    <T,>(res: ServiceResult<T>, successMessage?: string): ServiceResult<T> => {
      if (res.ok) {
        persistState(res.state);
        if (successMessage) notify('success', successMessage);
      } else {
        notify('error', res.error);
      }
      return res;
    },
    [persistState, notify]
  );

  const addCustomerAction = useCallback(
    (input: Parameters<typeof createCustomer>[1]) => {
      const res = createCustomer(state, input);
      return runMutation(
        res,
        res.ok ? `Customer ${res.data.name} (${res.data.id}) added.` : undefined
      );
    },
    [state, runMutation]
  );

  const editCustomerAction = useCallback(
    (customerId: string, input: Parameters<typeof updateCustomer>[2]) => {
      const res = updateCustomer(state, customerId, input);
      return runMutation(
        res,
        res.ok ? `Customer ${res.data.name} updated.` : undefined
      );
    },
    [state, runMutation]
  );

  const deleteCustomerAction = useCallback(
    (customerId: string) => {
      const res = deleteCustomer(state, customerId, currentUser);
      return runMutation(res, res.ok ? 'Customer deleted.' : undefined);
    },
    [state, currentUser, runMutation]
  );

  const archiveCustomerAction = useCallback(
    (customerId: string, archived: boolean) => {
      const res = archiveCustomer(state, customerId, archived, currentUser);
      return runMutation(
        res,
        res.ok
          ? `Customer ${res.data.name} ${archived ? 'archived' : 'restored'}.`
          : undefined
      );
    },
    [state, currentUser, runMutation]
  );

  const addCylinderAction = useCallback(
    (input: {
      cylinderNumber: string;
      type: CylinderType;
      cylinderSize: CylinderSizeCode;
      status: CylinderStatus;
      notes?: string;
      referenceNumber?: string;
    }) => {
      const res = addCylinder(state, input, actorName);
      return runMutation(
        res,
        res.ok ? `Cylinder ${res.data.cylinderNumber} registered.` : undefined
      );
    },
    [state, actorName, runMutation]
  );

  const editCylinderAction = useCallback(
    (
      cylinderId: string,
      input: {
        cylinderNumber: string;
        type: CylinderType;
        cylinderSize: CylinderSizeCode;
        notes?: string;
      }
    ) => {
      const res = updateCylinder(state, cylinderId, input);
      return runMutation(
        res,
        res.ok ? `Cylinder ${res.data.cylinderNumber} updated.` : undefined
      );
    },
    [state, runMutation]
  );

  const deleteCylinderAction = useCallback(
    (cylinderId: string) => {
      const res = deleteCylinder(state, cylinderId, currentUser);
      return runMutation(
        res,
        res.ok ? `Cylinder ${res.data.deletedNumber} deleted.` : undefined
      );
    },
    [state, currentUser, runMutation]
  );

  const adminCorrectCylinderStatusAction = useCallback(
    (cylinderId: string, newStatus: CylinderStatus, reason: string) => {
      const res = adminCorrectCylinderStatus(state, cylinderId, newStatus, reason, currentUser);
      return runMutation(
        res,
        res.ok ? `Cylinder ${res.data.cylinderNumber} status corrected.` : undefined
      );
    },
    [state, currentUser, runMutation]
  );

  const createInvoiceAction = useCallback(
    (draft: CreateInvoiceDraft) => {
      const res = createInvoice(state, draft, actorName);
      return runMutation(
        res,
        res.ok ? `Invoice ${res.data.billNumber} created successfully.` : undefined
      );
    },
    [state, actorName, runMutation]
  );

  const reverseInvoiceAction = useCallback(
    (invoiceId: string, reason: string) => {
      if (!userHasPermission(currentUser, 'reverse_invoice')) {
        const denied: ServiceResult<Invoice> = {
          ok: false,
          error: 'Only an authorized Administrator can cancel invoices.',
        };
        notify('error', denied.error);
        return denied;
      }
      const res = reverseInvoice(state, invoiceId, reason, actorName);
      return runMutation(
        res,
        res.ok ? `Invoice ${res.data.billNumber} cancelled and reversed.` : undefined
      );
    },
    [state, currentUser, actorName, runMutation, notify]
  );

  const performStockMovementAction = useCallback(
    (input: {
      cylinderNumbers: string[];
      movementType: MovementType;
      newStatus: CylinderStatus;
      referenceNumber: string;
      remarks: string;
    }) => {
      const res = performStockMovement(state, input, actorName);
      return runMutation(
        res,
        res.ok
          ? `${res.data.length} cylinder stock movement(s) recorded.`
          : undefined
      );
    },
    [state, actorName, runMutation]
  );

  const recordPaymentAction = useCallback(
    (input: {
      invoiceId: string;
      amount: number;
      paymentDate: string;
      paymentMode: PaymentRecordMode;
      reference: string;
      notes: string;
    }) => {
      const res = recordPayment(state, input, actorName);
      return runMutation(
        res,
        res.ok ? `Payment receipt ${res.data.receiptNumber} recorded.` : undefined
      );
    },
    [state, actorName, runMutation]
  );

  const reversePaymentAction = useCallback(
    (paymentId: string, reason: string) => {
      const res = reversePayment(state, paymentId, reason, currentUser);
      return runMutation(
        res,
        res.ok ? `Payment ${res.data.receiptNumber} reversed.` : undefined
      );
    },
    [state, currentUser, runMutation]
  );

  const updateSettingsAction = useCallback(
    (nextSettings: AppSettings) => {
      if (!userHasPermission(currentUser, 'settings')) {
        const denied: ServiceResult<AppSettings> = {
          ok: false,
          error: 'Only an Administrator can update company settings.',
        };
        notify('error', denied.error);
        return denied;
      }
      const res = updateSettings(state, nextSettings);
      return runMutation(res, res.ok ? 'Settings saved.' : undefined);
    },
    [state, currentUser, runMutation, notify]
  );

  const saveUserAction = useCallback(
    (user: AppUser) => {
      if (!userHasPermission(currentUser, 'users')) {
        const denied: ServiceResult<AppUser> = {
          ok: false,
          error: 'Only an Administrator can manage user accounts.',
        };
        notify('error', denied.error);
        return denied;
      }
      const res = saveUser(state, user);
      return runMutation(res, res.ok ? `User ${res.data.name} saved.` : undefined);
    },
    [state, currentUser, runMutation, notify]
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
        note: note?.trim() || `Manual JSON backup (${formatDateTimeDisplay(getNowTimestamp())})`,
        recordCount: state.customers.length + state.cylinders.length + state.invoices.length,
      };
      const nextState: DatabaseState = {
        ...state,
        backupHistory: [entry, ...(state.backupHistory || [])],
      };
      persistState(nextState);
      notify('success', 'Backup exported successfully.');
      // Strip auth hashes from exported JSON backups
      const safeExport = {
        ...nextState,
        users: nextState.users.map(({ devPasswordHash: _omit, ...rest }) => rest),
      };
      return JSON.stringify(safeExport, null, 2);
    },
    [currentUser, state, persistState, notify]
  );

  const importBackupAction = useCallback(
    (rawJson: string): { ok: boolean; error?: string } => {
      if (!userHasPermission(currentUser, 'backups')) {
        return { ok: false, error: 'Only an Administrator can restore backups.' };
      }
      try {
        const parsed = JSON.parse(rawJson) as DatabaseState;
        if (
          !parsed ||
          !Array.isArray(parsed.customers) ||
          !Array.isArray(parsed.cylinders) ||
          !Array.isArray(parsed.invoices) ||
          !parsed.settings
        ) {
          return { ok: false, error: 'Invalid backup file structure.' };
        }
        const entry: BackupRecord = {
          id: `BKP-${Date.now()}`,
          date: getNowTimestamp(),
          type: 'Import',
          note: 'Restored from JSON backup file',
          recordCount: parsed.customers.length + parsed.cylinders.length + parsed.invoices.length,
        };
        const initial = createInitialDatabaseState();
        const migrated = migrateDatabaseState(parsed);
        const existingHashes = new Map(
          state.users.map((u) => [u.id, u.devPasswordHash])
        );
        const mergedUsers = migrated.users.map((u) => ({
          ...u,
          devPasswordHash:
            u.devPasswordHash ||
            existingHashes.get(u.id) ||
            initial.users.find((d) => d.id === u.id)?.devPasswordHash,
        }));
        const restored: DatabaseState = {
          ...migrated,
          users: mergedUsers,
          backupHistory: [entry, ...(migrated.backupHistory || [])],
        };
        persistState(restored);
        notify('success', 'Backup restored successfully.');
        return { ok: true };
      } catch {
        return { ok: false, error: 'Could not read backup file. Please upload a valid JSON file.' };
      }
    },
    [currentUser, state.users, persistState, notify]
  );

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
    isMockMode: erpRepository.isMockMode,
    currentUser,
    isAuthenticated,
    metrics,
    toasts,
    dismissToast,
    notify,
    loginAsUser,
    loginWithCredentials,
    logout,
    hasPermission,
    resetMockDatabase,
    addCustomerAction,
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
    saveUserAction,
    exportBackupAction,
    importBackupAction,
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
