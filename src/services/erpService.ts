import type {
  AppSettings,
  AppUser,
  Customer,
  CustomerLedgerSummary,
  CustomerType,
  Cylinder,
  CylinderMovement,
  CylinderSizeCode,
  CylinderStatus,
  CylinderType,
  DatabaseState,
  EmptyBalanceLine,
  GstMode,
  Invoice,
  InvoiceLineIn,
  InvoiceLineOut,
  MovementType,
  PaymentMode,
  PaymentRecord,
  PaymentRecordMode,
  PaymentStatus,
  StaffPermissionKey,
} from '../types';
import { validateMobileNumber } from './adminAuthService.ts';
import { calculateGstBreakup, GST_RATE_PRESETS, type GstBreakup } from './gstUtils.ts';

export { calculateGstBreakup, GST_RATE_PRESETS, type GstBreakup };
import {
  formatCylinderSize,
  getNowTimestamp,
  getTodayISO,
  isValidCylinderSize,
  makePriceKey,
  normalizeCylinderNumber,
  round2,
} from '../utils/formatters.ts';

export type ServiceResult<T> =
  | { ok: true; state: DatabaseState; data: T }
  | { ok: false; error: string };

export function userHasPermission(
  user: AppUser | null | undefined,
  perm: StaffPermissionKey
): boolean {
  if (!user || !user.active) return false;
  if (user.role === 'Admin') return true;
  return user.permissions.includes(perm);
}

export function getNextCustomerId(customers: Customer[]): string {
  const maxNum = customers.reduce((max, c) => {
    const match = c.id.match(/(\d+)$/);
    const num = match ? Number(match[1]) : 1000;
    return Math.max(max, num);
  }, 1000);
  return `CUST-${maxNum + 1}`;
}

export function getNextBillNumber(invoices: Invoice[], prefix: string): string {
  const maxSeq = invoices.reduce((max, inv) => {
    const match = inv.billNumber.match(/(\d+)$/);
    const num = match ? Number(match[1]) : 0;
    return Math.max(max, num);
  }, 0);
  return `${prefix}-${String(maxSeq + 1).padStart(4, '0')}`;
}

export function getNextReceiptNumber(payments: PaymentRecord[]): string {
  const maxSeq = payments.reduce((max, p) => {
    const match = p.receiptNumber.match(/(\d+)$/);
    const num = match ? Number(match[1]) : 0;
    return Math.max(max, num);
  }, 0);
  return `RCPT-2026-${String(maxSeq + 1).padStart(4, '0')}`;
}

export function createCustomer(
  state: DatabaseState,
  input: {
    name: string;
    mobile: string;
    address: string;
    type?: CustomerType;
    notes: string;
    gstNumber?: string;
    state?: string;
  }
): ServiceResult<Customer> {
  const name = input.name.trim();
  const mobile = input.mobile.trim();
  const address = input.address.trim();

  if (!name) return { ok: false, error: 'Please enter the customer name.' };
  if (!mobile || !/^\d{10}$/.test(mobile.replace(/\D/g, '').slice(-10))) {
    return { ok: false, error: 'Please enter a valid 10-digit mobile number.' };
  }

  const normalizedMobile = mobile.replace(/\D/g, '');
  const duplicateMobile = state.customers.find(
    (c) => c.mobile.replace(/\D/g, '') === normalizedMobile
  );
  if (duplicateMobile) {
    return {
      ok: false,
      error: `A customer with mobile ${mobile} already exists (${duplicateMobile.id} - ${duplicateMobile.name}).`,
    };
  }

  const duplicateName = state.customers.find(
    (c) => c.name.toLowerCase() === name.toLowerCase()
  );
  if (duplicateName) {
    return {
      ok: false,
      error: `A customer named "${duplicateName.name}" already exists (${duplicateName.id}). Please select the existing customer or differentiate the name.`,
    };
  }

  const customer: Customer = {
    id: getNextCustomerId(state.customers),
    name,
    mobile,
    address,
    type: input.type || 'Domestic',
    registrationDate: getTodayISO(),
    notes: input.notes.trim(),
    gstNumber: input.gstNumber?.trim() || undefined,
    state: input.state?.trim() || state.settings.stateName,
  };

  return {
    ok: true,
    state: {
      ...state,
      customers: [customer, ...state.customers],
    },
    data: customer,
  };
}

export function updateCustomer(
  state: DatabaseState,
  customerId: string,
  input: Partial<Omit<Customer, 'id' | 'registrationDate'>>
): ServiceResult<Customer> {
  const existing = state.customers.find((c) => c.id === customerId);
  if (!existing) return { ok: false, error: 'Customer not found.' };

  const nextName = (input.name ?? existing.name).trim();
  const nextMobile = (input.mobile ?? existing.mobile).trim();
  const nextAddress = (input.address ?? existing.address).trim();

  if (!nextName) return { ok: false, error: 'Please enter the customer name.' };
  if (!nextMobile || !/^\d{10}$/.test(nextMobile.replace(/\D/g, '').slice(-10))) {
    return { ok: false, error: 'Please enter a valid 10-digit mobile number.' };
  }

  const dupMobile = state.customers.find(
    (c) => c.id !== customerId && c.mobile.replace(/\D/g, '') === nextMobile.replace(/\D/g, '')
  );
  if (dupMobile) {
    return {
      ok: false,
      error: `Mobile number ${nextMobile} is already assigned to ${dupMobile.name} (${dupMobile.id}).`,
    };
  }

  const updated: Customer = {
    ...existing,
    ...input,
    name: nextName,
    mobile: nextMobile,
    address: nextAddress,
    notes: (input.notes ?? existing.notes).trim(),
  };

  return {
    ok: true,
    state: {
      ...state,
      customers: state.customers.map((c) => (c.id === customerId ? updated : c)),
      cylinders: state.cylinders.map((cyl) =>
        cyl.currentCustomerId === customerId
          ? { ...cyl, currentCustomerName: updated.name }
          : cyl
      ),
    },
    data: updated,
  };
}

export function deleteCustomer(
  state: DatabaseState,
  customerId: string,
  actor: AppUser | null
): ServiceResult<{ deletedId: string }> {
  if (!userHasPermission(actor, 'delete_records')) {
    return { ok: false, error: 'Only an authorized Administrator can delete customer records.' };
  }
  const customer = state.customers.find((c) => c.id === customerId);
  if (!customer) return { ok: false, error: 'Customer not found.' };

  const ledger = getCustomerLedgerSummary(state, customerId);
  const issuedCyl = state.cylinders.some((c) => c.currentCustomerId === customerId);
  if ((ledger && ledger.currentPendingEmpty > 0) || issuedCyl) {
    return {
      ok: false,
      error: `Cannot delete ${customer.name}: Customer still has active/pending empty cylinders (${ledger?.currentPendingEmpty || 1}).`,
    };
  }
  if (ledger && ledger.outstandingCredit > 0) {
    return {
      ok: false,
      error: `Cannot delete ${customer.name}: Customer has an outstanding credit balance of ₹${ledger.outstandingCredit.toFixed(2)}.`,
    };
  }

  const hasHistory =
    state.invoices.some((i) => i.customerId === customerId) ||
    state.payments.some((p) => p.customerId === customerId) ||
    state.movements.some((m) => m.customerId === customerId);

  if (hasHistory) {
    return {
      ok: false,
      error: `Cannot permanently delete ${customer.name} because transaction history exists. Use "Archive Customer" to preserve bills and audit history.`,
    };
  }

  return {
    ok: true,
    state: {
      ...state,
      customers: state.customers.filter((c) => c.id !== customerId),
    },
    data: { deletedId: customerId },
  };
}

export function archiveCustomer(
  state: DatabaseState,
  customerId: string,
  archived: boolean,
  actor: AppUser | null
): ServiceResult<Customer> {
  if (!userHasPermission(actor, 'delete_records')) {
    return { ok: false, error: 'Only an authorized Administrator can archive or restore customers.' };
  }
  const customer = state.customers.find((c) => c.id === customerId);
  if (!customer) return { ok: false, error: 'Customer not found.' };

  if (archived) {
    const ledger = getCustomerLedgerSummary(state, customerId);
    if (ledger && ledger.currentPendingEmpty > 0) {
      return {
        ok: false,
        error: `Cannot archive ${customer.name}: ${ledger.currentPendingEmpty} empty cylinder(s) are still pending return.`,
      };
    }
    if (ledger && ledger.outstandingCredit > 0) {
      return {
        ok: false,
        error: `Cannot archive ${customer.name}: Outstanding credit of ₹${ledger.outstandingCredit.toFixed(2)} must be cleared first.`,
      };
    }
  }

  const updated: Customer = { ...customer, archived };
  return {
    ok: true,
    state: {
      ...state,
      customers: state.customers.map((c) => (c.id === customerId ? updated : c)),
    },
    data: updated,
  };
}

export function addCylinder(
  state: DatabaseState,
  input: {
    cylinderNumber: string;
    type: CylinderType;
    cylinderSize: CylinderSizeCode;
    status: CylinderStatus;
    notes?: string;
    referenceNumber?: string;
  },
  actorName: string
): ServiceResult<Cylinder> {
  const normalizedNumber = normalizeCylinderNumber(input.cylinderNumber);
  if (!normalizedNumber || normalizedNumber.length < 3) {
    return {
      ok: false,
      error: 'Please enter the exact engraved/printed Cylinder Number manually (minimum 3 characters).',
    };
  }
  if (!input.type || !input.type.trim()) {
    return { ok: false, error: 'Cylinder Type is mandatory.' };
  }
  if (!isValidCylinderSize(input.cylinderSize)) {
    return { ok: false, error: 'Cylinder Size is mandatory (A - Small, B - Medium, or D - Large).' };
  }

  const duplicate = state.cylinders.find(
    (c) => normalizeCylinderNumber(c.cylinderNumber) === normalizedNumber
  );
  if (duplicate) {
    return {
      ok: false,
      error: `Duplicate Cylinder Number detected: "${normalizedNumber}" already exists in inventory (${duplicate.type} ${formatCylinderSize(duplicate.cylinderSize)} — ${duplicate.status}).`,
    };
  }

  if (input.status === 'Full – Issued to Customer') {
    return {
      ok: false,
      error: 'New cylinders cannot be added directly as "Full – Issued to Customer". Add as Full – Available first, then issue via Billing.',
    };
  }

  const now = getNowTimestamp();
  const today = getTodayISO();
  const cylinder: Cylinder = {
    id: `CYL-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    cylinderNumber: normalizedNumber,
    type: input.type.trim(),
    cylinderSize: input.cylinderSize,
    status: input.status,
    currentCustomerId: null,
    currentCustomerName: null,
    dateAdded: today,
    lastMovementDate: now,
    notes: input.notes?.trim() || undefined,
  };

  const movement: CylinderMovement = {
    id: `MOV-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    date: now,
    cylinderNumber: normalizedNumber,
    cylinderType: input.type.trim(),
    cylinderSize: input.cylinderSize,
    previousStatus: 'New Entry',
    newStatus: input.status,
    movementType: input.status === 'Full – Available' ? 'Supplier Full Stock IN' : 'Initial Stock',
    referenceNumber: input.referenceNumber?.trim() || 'MANUAL-ADD',
    customerId: null,
    customerName: null,
    remarks: input.notes?.trim() || 'Manual cylinder registration',
    createdBy: actorName,
  };

  return {
    ok: true,
    state: {
      ...state,
      cylinders: [cylinder, ...state.cylinders],
      movements: [movement, ...state.movements],
    },
    data: cylinder,
  };
}

export function updateCylinder(
  state: DatabaseState,
  cylinderId: string,
  input: {
    cylinderNumber: string;
    type: CylinderType;
    cylinderSize: CylinderSizeCode;
    notes?: string;
  }
): ServiceResult<Cylinder> {
  const existing = state.cylinders.find((c) => c.id === cylinderId);
  if (!existing) return { ok: false, error: 'Cylinder record not found.' };

  const normalizedNumber = normalizeCylinderNumber(input.cylinderNumber);
  if (!normalizedNumber || normalizedNumber.length < 3) {
    return { ok: false, error: 'Cylinder Number must be at least 3 characters.' };
  }
  if (!input.type || !input.type.trim()) {
    return { ok: false, error: 'Cylinder Type is mandatory.' };
  }
  if (!isValidCylinderSize(input.cylinderSize)) {
    return { ok: false, error: 'Cylinder Size is mandatory.' };
  }

  const dup = state.cylinders.find(
    (c) => c.id !== cylinderId && normalizeCylinderNumber(c.cylinderNumber) === normalizedNumber
  );
  if (dup) {
    return {
      ok: false,
      error: `Cylinder Number "${normalizedNumber}" already exists in inventory.`,
    };
  }

  const updated: Cylinder = {
    ...existing,
    cylinderNumber: normalizedNumber,
    type: input.type.trim(),
    cylinderSize: input.cylinderSize,
    notes: input.notes?.trim() || undefined,
  };

  return {
    ok: true,
    state: {
      ...state,
      cylinders: state.cylinders.map((c) => (c.id === cylinderId ? updated : c)),
    },
    data: updated,
  };
}

export function deleteCylinder(
  state: DatabaseState,
  cylinderId: string,
  actor: AppUser | null
): ServiceResult<{ deletedNumber: string }> {
  if (!userHasPermission(actor, 'delete_records')) {
    return { ok: false, error: 'Only an authorized Administrator can delete cylinder records.' };
  }
  const cyl = state.cylinders.find((c) => c.id === cylinderId);
  if (!cyl) return { ok: false, error: 'Cylinder not found.' };

  if (cyl.status === 'Full – Issued to Customer' || cyl.currentCustomerId) {
    return {
      ok: false,
      error: `Cannot delete cylinder ${cyl.cylinderNumber}: It is currently issued to ${cyl.currentCustomerName || 'a customer'}.`,
    };
  }

  const norm = normalizeCylinderNumber(cyl.cylinderNumber);
  const usedInInvoices = state.invoices.some(
    (inv) =>
      inv.allOutCylinderNumbers.some((n) => normalizeCylinderNumber(n) === norm) ||
      inv.allInCylinderNumbers.some((n) => normalizeCylinderNumber(n) === norm)
  );
  const cylinderMoves = state.movements.filter(
    (m) => normalizeCylinderNumber(m.cylinderNumber) === norm
  );
  const hasRealMovements = cylinderMoves.some(
    (m) => m.previousStatus !== 'New Entry'
  );

  if (usedInInvoices || hasRealMovements) {
    return {
      ok: false,
      error: `Cannot delete cylinder ${cyl.cylinderNumber} because it has transaction/movement history. Use Admin Status Correction if a status fix is needed.`,
    };
  }

  return {
    ok: true,
    state: {
      ...state,
      cylinders: state.cylinders.filter((c) => c.id !== cylinderId),
      movements: state.movements.filter(
        (m) => normalizeCylinderNumber(m.cylinderNumber) !== norm
      ),
    },
    data: { deletedNumber: cyl.cylinderNumber },
  };
}

export function adminCorrectCylinderStatus(
  state: DatabaseState,
  cylinderId: string,
  newStatus: CylinderStatus,
  reason: string,
  actor: AppUser | null
): ServiceResult<Cylinder> {
  if (!userHasPermission(actor, 'admin_stock_correction')) {
    return { ok: false, error: 'Only an authorized Administrator can perform status corrections.' };
  }
  const cyl = state.cylinders.find((c) => c.id === cylinderId);
  if (!cyl) return { ok: false, error: 'Cylinder not found.' };
  if (!reason.trim()) {
    return { ok: false, error: 'A correction reason is required for audit history.' };
  }
  if (newStatus === 'Full – Issued to Customer') {
    return {
      ok: false,
      error: 'Cannot assign "Full – Issued to Customer" manually. Create a Bill to issue a cylinder to a customer.',
    };
  }
  if (cyl.status === newStatus) {
    return { ok: false, error: `Cylinder ${cyl.cylinderNumber} is already "${newStatus}".` };
  }

  const now = getNowTimestamp();
  const movement: CylinderMovement = {
    id: `MOV-${Date.now()}-CORR-${cyl.cylinderNumber}`,
    date: now,
    cylinderNumber: cyl.cylinderNumber,
    cylinderType: cyl.type,
    cylinderSize: cyl.cylinderSize,
    previousStatus: cyl.status,
    newStatus,
    movementType: 'Admin Stock Adjustment',
    referenceNumber: 'ADMIN-CORRECTION',
    customerId: cyl.currentCustomerId,
    customerName: cyl.currentCustomerName,
    remarks: `Admin correction: ${reason.trim()}`,
    createdBy: actor?.name || 'Admin',
  };

  const updated: Cylinder = {
    ...cyl,
    status: newStatus,
    currentCustomerId: null,
    currentCustomerName: null,
    lastMovementDate: now,
  };

  return {
    ok: true,
    state: {
      ...state,
      cylinders: state.cylinders.map((c) => (c.id === cylinderId ? updated : c)),
      movements: [movement, ...state.movements],
    },
    data: updated,
  };
}

/**
 * Computes pending empty balances per (cylinderType::cylinderSize) strictly from
 * chronological Posted invoice transaction history (never naive lifetime totals).
 */
export function getCustomerPendingEmptyByKey(
  invoices: Invoice[],
  customerId: string
): Record<string, number> {
  const postedInvoices = invoices
    .filter((inv) => inv.customerId === customerId && inv.status === 'Posted')
    .slice()
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  const map: Record<string, number> = {};

  for (const inv of postedInvoices) {
    for (const outLine of inv.outLines) {
      const key = makePriceKey(outLine.cylinderType, outLine.cylinderSize);
      map[key] = (map[key] || 0) + outLine.quantity;
    }
    for (const inLine of inv.inLines) {
      const key = makePriceKey(inLine.cylinderType, inLine.cylinderSize);
      map[key] = Math.max(0, (map[key] || 0) - inLine.quantity);
    }
  }

  return map;
}

export function getCustomerLedgerSummary(
  state: DatabaseState,
  customerId: string
): CustomerLedgerSummary | null {
  const customer = state.customers.find((c) => c.id === customerId);
  if (!customer) return null;

  const customerPostedInvoices = state.invoices
    .filter((inv) => inv.customerId === customerId && inv.status === 'Posted')
    .slice()
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  let totalFullReceived = 0;
  let totalEmptyReturned = 0;
  let totalPurchases = 0;
  let totalTransportFees = 0;

  const pendingBySize: Record<string, number> = {};

  for (const inv of customerPostedInvoices) {
    totalPurchases = round2(totalPurchases + inv.grandTotal);
    totalTransportFees = round2(totalTransportFees + inv.transportFee);

    for (const outLine of inv.outLines) {
      totalFullReceived += outLine.quantity;
      const key = makePriceKey(outLine.cylinderType, outLine.cylinderSize);
      pendingBySize[key] = (pendingBySize[key] || 0) + outLine.quantity;
    }
    for (const inLine of inv.inLines) {
      totalEmptyReturned += inLine.quantity;
      const key = makePriceKey(inLine.cylinderType, inLine.cylinderSize);
      pendingBySize[key] = Math.max(0, (pendingBySize[key] || 0) - inLine.quantity);
    }
  }

  const postedInvoiceIds = new Set(customerPostedInvoices.map((i) => i.id));
  const totalPayments = round2(
    state.payments
      .filter(
        (p) =>
          p.customerId === customerId &&
          postedInvoiceIds.has(p.invoiceId) &&
          !p.reversed
      )
      .reduce((sum, p) => sum + p.amount, 0)
  );

  const outstandingCredit = round2(Math.max(0, totalPurchases - totalPayments));
  const currentPendingEmpty = Object.values(pendingBySize).reduce((s, n) => s + n, 0);

  return {
    customer,
    totalFullReceived,
    totalEmptyReturned,
    currentPendingEmpty,
    pendingBySize,
    totalPurchases,
    totalPayments,
    outstandingCredit,
    totalTransportFees,
  };
}

/**
 * Computes the customer's unpaid credit balance prior to the given invoice.
 * Works accurately for both unsaved preview bills and previously posted invoices.
 */
export function getCustomerPreviousPendingBeforeInvoice(
  state: DatabaseState,
  invoice: Invoice
): number {
  if (!invoice.customerId || invoice.customerId === '-') return 0;

  if (invoice.id === 'PREVIEW') {
    const ledger = getCustomerLedgerSummary(state, invoice.customerId);
    return ledger?.outstandingCredit ?? 0;
  }

  const allCustomerPosted = state.invoices
    .filter((i) => i.customerId === invoice.customerId && i.status === 'Posted')
    .slice()
    .sort((a, b) => {
      const byDate = a.billDate.localeCompare(b.billDate);
      if (byDate !== 0) return byDate;
      const byCreated = a.createdAt.localeCompare(b.createdAt);
      if (byCreated !== 0) return byCreated;
      return a.id.localeCompare(b.id);
    });

  const targetIdx = allCustomerPosted.findIndex(
    (i) => i.id === invoice.id && i.billNumber === invoice.billNumber
  );
  const priorInvoices =
    targetIdx >= 0
      ? allCustomerPosted.slice(0, targetIdx)
      : allCustomerPosted.filter(
          (i) =>
            i.id !== invoice.id &&
            (i.billDate < invoice.billDate ||
              (i.billDate === invoice.billDate && i.createdAt < invoice.createdAt))
        );

  if (priorInvoices.length === 0) return 0;

  const priorIds = new Set(priorInvoices.map((i) => i.id));
  const priorPurchases = round2(priorInvoices.reduce((s, i) => s + i.grandTotal, 0));
  const priorPayments = round2(
    state.payments
      .filter(
        (p) =>
          p.customerId === invoice.customerId &&
          !p.reversed &&
          priorIds.has(p.invoiceId) &&
          p.paymentDate <= invoice.billDate
      )
      .reduce((s, p) => s + p.amount, 0)
  );

  return round2(Math.max(0, priorPurchases - priorPayments));
}

export interface CreateInvoiceDraft {
  billDate: string;
  customerId: string;
  outLines: Array<{
    cylinderType: CylinderType;
    cylinderSize: CylinderSizeCode;
    quantity: number;
    pricePerCylinder: number;
    cylinderNumbers: string[];
  }>;
  inLines: Array<{
    cylinderType: CylinderType;
    cylinderSize: CylinderSizeCode;
    quantity: number;
    cylinderNumbers: string[];
  }>;
  transportFee: number;
  otherCharges: number;
  discount: number;
  gstEnabled: boolean;
  gstRate: number;
  gstMode: GstMode;
  paymentMode: PaymentMode;
  amountPaid: number;
  paymentReference?: string;
  notes?: string;
  showAuthorizedSignature?: boolean;
}

export function validateInvoiceDraft(
  state: DatabaseState,
  draft: CreateInvoiceDraft
): { valid: true } | { valid: false; error: string } {
  const customer = state.customers.find((c) => c.id === draft.customerId);
  if (!customer) {
    return { valid: false, error: 'Please select a valid customer.' };
  }

  if (draft.outLines.length === 0 && draft.inLines.length === 0) {
    return {
      valid: false,
      error: 'Add at least one Full OUT line or one Empty IN line.',
    };
  }

  const seenOutNumbers = new Set<string>();
  const seenInNumbers = new Set<string>();

  for (let i = 0; i < draft.outLines.length; i++) {
    const line = draft.outLines[i];
    if (!line.cylinderType) {
      return { valid: false, error: `OUT Line #${i + 1}: Cylinder Type is mandatory.` };
    }
    if (!isValidCylinderSize(line.cylinderSize)) {
      return { valid: false, error: `OUT Line #${i + 1}: Cylinder Size is mandatory.` };
    }
    if (line.quantity <= 0) {
      return { valid: false, error: `OUT Line #${i + 1}: Quantity must be greater than 0.` };
    }
    if (line.pricePerCylinder < 0) {
      return { valid: false, error: `OUT Line #${i + 1}: Price cannot be negative.` };
    }

    const normalizedList = line.cylinderNumbers.map(normalizeCylinderNumber).filter(Boolean);
    if (normalizedList.length !== line.quantity) {
      return {
        valid: false,
        error: `OUT Line #${i + 1} (${line.cylinderType} ${formatCylinderSize(line.cylinderSize)}): Entered ${normalizedList.length} cylinder number(s), but quantity is ${line.quantity}. Cylinder numbers and quantity must match.`,
      };
    }

    for (const num of normalizedList) {
      if (seenOutNumbers.has(num)) {
        return {
          valid: false,
          error: `Duplicate OUT cylinder number "${num}" detected in this invoice.`,
        };
      }
      seenOutNumbers.add(num);

      const cyl = state.cylinders.find((c) => normalizeCylinderNumber(c.cylinderNumber) === num);
      if (!cyl) {
        return {
          valid: false,
          error: `OUT cylinder "${num}" does not exist in inventory. Please add it in Cylinder Stock first.`,
        };
      }
      if (cyl.status !== 'Full – Available') {
        return {
          valid: false,
          error: `OUT cylinder "${num}" is currently "${cyl.status}"${cyl.currentCustomerName ? ` (${cyl.currentCustomerName})` : ''}. Only "Full – Available" cylinders can be billed OUT.`,
        };
      }
      if (cyl.type !== line.cylinderType || cyl.cylinderSize !== line.cylinderSize) {
        return {
          valid: false,
          error: `OUT cylinder "${num}" is registered as ${cyl.type} (${formatCylinderSize(cyl.cylinderSize)}), which does not match line ${line.cylinderType} (${formatCylinderSize(line.cylinderSize)}).`,
        };
      }
    }
  }

  for (let i = 0; i < draft.inLines.length; i++) {
    const line = draft.inLines[i];
    if (!line.cylinderType) {
      return { valid: false, error: `IN Line #${i + 1}: Cylinder Type is mandatory.` };
    }
    if (!isValidCylinderSize(line.cylinderSize)) {
      return { valid: false, error: `IN Line #${i + 1}: Cylinder Size is mandatory.` };
    }
    if (line.quantity <= 0) {
      return { valid: false, error: `IN Line #${i + 1}: Quantity must be greater than 0.` };
    }

    const normalizedList = line.cylinderNumbers.map(normalizeCylinderNumber).filter(Boolean);
    if (normalizedList.length !== line.quantity) {
      return {
        valid: false,
        error: `IN Line #${i + 1} (${line.cylinderType} ${formatCylinderSize(line.cylinderSize)}): Entered ${normalizedList.length} empty cylinder number(s), but quantity is ${line.quantity}. Cylinder numbers and quantity must match.`,
      };
    }

    for (const num of normalizedList) {
      if (seenInNumbers.has(num)) {
        return {
          valid: false,
          error: `Duplicate IN cylinder number "${num}" detected in this invoice.`,
        };
      }
      if (seenOutNumbers.has(num)) {
        return {
          valid: false,
          error: `Cylinder "${num}" cannot be both Full OUT and Empty IN on the same bill.`,
        };
      }
      seenInNumbers.add(num);

      const cyl = state.cylinders.find((c) => normalizeCylinderNumber(c.cylinderNumber) === num);
      if (!cyl) {
        return {
          valid: false,
          error: `Empty IN cylinder "${num}" is not registered in Cylinder Stock.`,
        };
      }
      if (cyl.type !== line.cylinderType || cyl.cylinderSize !== line.cylinderSize) {
        return {
          valid: false,
          error: `Empty IN cylinder "${num}" is recorded as ${cyl.type} (${formatCylinderSize(cyl.cylinderSize)}), which does not match ${line.cylinderType} (${formatCylinderSize(line.cylinderSize)}).`,
        };
      }

      if (cyl.status !== 'Full – Issued to Customer') {
        return {
          valid: false,
          error: `Empty IN cylinder "${num}" has status "${cyl.status}". Only cylinders currently issued to customers ("Full – Issued to Customer") can be returned as Empty IN.`,
        };
      }

      const issuedInHistoryToCustomer = state.movements.some(
        (m) =>
          normalizeCylinderNumber(m.cylinderNumber) === num &&
          m.customerId === customer.id &&
          m.movementType === 'Invoice Issue (Full OUT)'
      );

      if (cyl.currentCustomerId !== customer.id && !issuedInHistoryToCustomer) {
        return {
          valid: false,
          error: `Empty IN cylinder "${num}" belongs to ${cyl.currentCustomerName || 'another customer'} and has no recorded issue history with ${customer.name}.`,
        };
      }

      if (cyl.currentCustomerId && cyl.currentCustomerId !== customer.id) {
        return {
          valid: false,
          error: `Empty IN cylinder "${num}" is currently assigned to another customer (${cyl.currentCustomerName}).`,
        };
      }
    }
  }

  return { valid: true };
}

export function createInvoice(
  state: DatabaseState,
  draft: CreateInvoiceDraft,
  actorName: string
): ServiceResult<Invoice> {
  const validation = validateInvoiceDraft(state, draft);
  if (!validation.valid) {
    return { ok: false, error: validation.error };
  }

  const customer = state.customers.find((c) => c.id === draft.customerId)!;
  const billNumber = getNextBillNumber(state.invoices, state.settings.invoicePrefix);
  const now = getNowTimestamp();

  const outLines: InvoiceLineOut[] = draft.outLines.map((l, idx) => {
    const nums = l.cylinderNumbers.map(normalizeCylinderNumber);
    const lineTotal = round2(l.quantity * l.pricePerCylinder);
    return {
      id: `OL-${Date.now()}-${idx}`,
      cylinderType: l.cylinderType,
      cylinderSize: l.cylinderSize,
      quantity: l.quantity,
      pricePerCylinder: round2(l.pricePerCylinder),
      cylinderNumbers: nums,
      lineTotal,
    };
  });

  const inLines: InvoiceLineIn[] = draft.inLines.map((l, idx) => ({
    id: `IL-${Date.now()}-${idx}`,
    cylinderType: l.cylinderType,
    cylinderSize: l.cylinderSize,
    quantity: l.quantity,
    cylinderNumbers: l.cylinderNumbers.map(normalizeCylinderNumber),
  }));

  // Compute empty cylinder pending balances per (type::cylinderSize)
  const prevPendingMap = getCustomerPendingEmptyByKey(state.invoices, customer.id);
  const touchedKeys = new Set<string>([
    ...Object.keys(prevPendingMap).filter((k) => prevPendingMap[k] > 0),
    ...outLines.map((l) => makePriceKey(l.cylinderType, l.cylinderSize)),
    ...inLines.map((l) => makePriceKey(l.cylinderType, l.cylinderSize)),
  ]);

  const emptyBalances: EmptyBalanceLine[] = Array.from(touchedKeys).map((key) => {
    const [typeStr, sizeStr] = key.split('::');
    const cylinderType = typeStr as CylinderType;
    const cylinderSize = sizeStr as CylinderSizeCode;
    const previousPending = prevPendingMap[key] || 0;
    const fullOutQty = outLines
      .filter((l) => l.cylinderType === cylinderType && l.cylinderSize === cylinderSize)
      .reduce((s, l) => s + l.quantity, 0);
    const emptyInQty = inLines
      .filter((l) => l.cylinderType === cylinderType && l.cylinderSize === cylinderSize)
      .reduce((s, l) => s + l.quantity, 0);

    return {
      cylinderType,
      cylinderSize,
      previousPending,
      fullOutQty,
      emptyInQty,
      currentPending: Math.max(0, previousPending + fullOutQty - emptyInQty),
    };
  });

  const totalPreviousPendingEmpty = emptyBalances.reduce((s, b) => s + b.previousPending, 0);
  const totalCurrentPendingEmpty = emptyBalances.reduce((s, b) => s + b.currentPending, 0);

  const subtotal = round2(outLines.reduce((s, l) => s + l.lineTotal, 0));
  const transportFee = round2(Math.max(0, draft.transportFee));
  const otherCharges = round2(Math.max(0, draft.otherCharges));
  const discount = round2(Math.max(0, draft.discount));

  const taxableAmount = round2(Math.max(0, subtotal + transportFee + otherCharges - discount));

  let cgstAmount = 0;
  let sgstAmount = 0;
  let igstAmount = 0;
  let totalGstAmount = 0;

  if (draft.gstEnabled && draft.gstRate > 0) {
    totalGstAmount = round2((taxableAmount * draft.gstRate) / 100);
    if (draft.gstMode === 'Intra-State (CGST + SGST)') {
      cgstAmount = round2(totalGstAmount / 2);
      sgstAmount = round2(totalGstAmount - cgstAmount);
    } else {
      igstAmount = totalGstAmount;
    }
  }

  const grandTotal = round2(taxableAmount + totalGstAmount);

  let amountPaid = 0;
  if (draft.paymentMode === 'Cash' || draft.paymentMode === 'UPI') {
    amountPaid = grandTotal;
  } else if (draft.paymentMode === 'Credit') {
    amountPaid = 0;
  } else {
    amountPaid = round2(Math.min(grandTotal, Math.max(0, draft.amountPaid)));
  }

  const balanceDue = round2(Math.max(0, grandTotal - amountPaid));
  const paymentStatus: PaymentStatus =
    balanceDue === 0
      ? 'Paid'
      : amountPaid > 0
      ? 'Partially Paid'
      : 'Unpaid / Credit';

  const allOutCylinderNumbers = outLines.flatMap((l) => l.cylinderNumbers);
  const allInCylinderNumbers = inLines.flatMap((l) => l.cylinderNumbers);

  const invoice: Invoice = {
    id: `INV-${Date.now()}-${state.invoices.length + 1}`,
    billNumber,
    billDate: draft.billDate || getTodayISO(),
    createdAt: now,
    customerId: customer.id,
    customerName: customer.name,
    customerMobile: customer.mobile,
    customerAddress: customer.address,
    customerType: customer.type,
    outLines,
    inLines,
    allOutCylinderNumbers,
    allInCylinderNumbers,
    emptyBalances,
    totalPreviousPendingEmpty,
    totalCurrentPendingEmpty,
    subtotal,
    transportFee,
    otherCharges,
    discount,
    gstEnabled: draft.gstEnabled,
    gstRate: draft.gstEnabled ? draft.gstRate : 0,
    gstMode: draft.gstMode,
    cgstAmount,
    sgstAmount,
    igstAmount,
    totalGstAmount,
    grandTotal,
    amountPaid,
    balanceDue,
    paymentMode: draft.paymentMode,
    paymentStatus,
    status: 'Posted',
    notes: draft.notes?.trim() || undefined,
    showAuthorizedSignature: Boolean(draft.showAuthorizedSignature),
    createdBy: actorName,
  };

  const outSet = new Set(allOutCylinderNumbers);
  const inSet = new Set(allInCylinderNumbers);
  const newMovements: CylinderMovement[] = [];

  const updatedCylinders = state.cylinders.map((cyl) => {
    const norm = normalizeCylinderNumber(cyl.cylinderNumber);
    if (outSet.has(norm)) {
      newMovements.push({
        id: `MOV-${Date.now()}-OUT-${norm}`,
        date: now,
        cylinderNumber: cyl.cylinderNumber,
        cylinderType: cyl.type,
        cylinderSize: cyl.cylinderSize,
        previousStatus: cyl.status,
        newStatus: 'Full – Issued to Customer',
        movementType: 'Invoice Issue (Full OUT)',
        referenceNumber: billNumber,
        customerId: customer.id,
        customerName: customer.name,
        remarks: `Issued on bill ${billNumber}`,
        createdBy: actorName,
      });
      return {
        ...cyl,
        status: 'Full – Issued to Customer' as CylinderStatus,
        currentCustomerId: customer.id,
        currentCustomerName: customer.name,
        lastMovementDate: now,
      };
    }

    if (inSet.has(norm)) {
      newMovements.push({
        id: `MOV-${Date.now()}-IN-${norm}`,
        date: now,
        cylinderNumber: cyl.cylinderNumber,
        cylinderType: cyl.type,
        cylinderSize: cyl.cylinderSize,
        previousStatus: cyl.status,
        newStatus: 'Empty – Returned',
        movementType: 'Invoice Return (Empty IN)',
        referenceNumber: billNumber,
        customerId: customer.id,
        customerName: customer.name,
        remarks: `Empty returned on bill ${billNumber}`,
        createdBy: actorName,
      });
      return {
        ...cyl,
        status: 'Empty – Returned' as CylinderStatus,
        currentCustomerId: null,
        currentCustomerName: null,
        lastMovementDate: now,
      };
    }

    return cyl;
  });

  const nextPayments = [...state.payments];
  if (amountPaid > 0) {
    const payMode: PaymentRecordMode =
      draft.paymentMode === 'UPI' ? 'UPI' : 'Cash';
    nextPayments.unshift({
      id: `PAY-${Date.now()}`,
      receiptNumber: getNextReceiptNumber(state.payments),
      invoiceId: invoice.id,
      billNumber: invoice.billNumber,
      customerId: customer.id,
      customerName: customer.name,
      paymentDate: invoice.billDate,
      amount: amountPaid,
      paymentMode: payMode,
      reference: draft.paymentReference?.trim() || (payMode === 'UPI' ? 'UPI-BILL' : 'CASH-BILL'),
      notes: `Payment recorded with invoice ${billNumber}`,
      recordedBy: actorName,
    });
  }

  return {
    ok: true,
    state: {
      ...state,
      invoices: [invoice, ...state.invoices],
      cylinders: updatedCylinders,
      movements: [...newMovements, ...state.movements],
      payments: nextPayments,
    },
    data: invoice,
  };
}

/**
 * Never permanently deletes posted invoices. Creates a cancellation/reversal
 * status and reverses cylinder movements safely.
 */
export function reverseInvoice(
  state: DatabaseState,
  invoiceId: string,
  reason: string,
  actorName: string
): ServiceResult<Invoice> {
  const invoice = state.invoices.find((i) => i.id === invoiceId);
  if (!invoice) return { ok: false, error: 'Invoice not found.' };
  if (invoice.status === 'Cancelled / Reversed') {
    return { ok: false, error: 'Invoice has already been cancelled / reversed.' };
  }
  if (!reason.trim()) {
    return { ok: false, error: 'A reversal reason is required for audit compliance.' };
  }

  const now = getNowTimestamp();
  const outSet = new Set(invoice.allOutCylinderNumbers.map(normalizeCylinderNumber));
  const inSet = new Set(invoice.allInCylinderNumbers.map(normalizeCylinderNumber));
  const reversalMovements: CylinderMovement[] = [];

  // Ensure cylinders can be safely reversed without violating single-location integrity
  for (const outNum of outSet) {
    const cyl = state.cylinders.find((c) => normalizeCylinderNumber(c.cylinderNumber) === outNum);
    if (
      cyl &&
      (cyl.status !== 'Full – Issued to Customer' || cyl.currentCustomerId !== invoice.customerId)
    ) {
      return {
        ok: false,
        error: `Cannot reverse ${invoice.billNumber}: Cylinder ${outNum} has already moved to status "${cyl.status}" (${cyl.currentCustomerName || 'Warehouse'}). Reverse or adjust subsequent movements first.`,
      };
    }
  }

  for (const inNum of inSet) {
    const cyl = state.cylinders.find((c) => normalizeCylinderNumber(c.cylinderNumber) === inNum);
    if (cyl && cyl.status !== 'Empty – Returned') {
      return {
        ok: false,
        error: `Cannot reverse ${invoice.billNumber}: Returned cylinder ${inNum} has already moved to "${cyl.status}".`,
      };
    }
  }

  const updatedCylinders = state.cylinders.map((cyl) => {
    const norm = normalizeCylinderNumber(cyl.cylinderNumber);
    if (outSet.has(norm)) {
      reversalMovements.push({
        id: `MOV-${Date.now()}-REV-OUT-${norm}`,
        date: now,
        cylinderNumber: cyl.cylinderNumber,
        cylinderType: cyl.type,
        cylinderSize: cyl.cylinderSize,
        previousStatus: cyl.status,
        newStatus: 'Full – Available',
        movementType: 'Invoice Reversal',
        referenceNumber: `REV-${invoice.billNumber}`,
        customerId: invoice.customerId,
        customerName: invoice.customerName,
        remarks: `Reversed OUT on ${invoice.billNumber}: ${reason.trim()}`,
        createdBy: actorName,
      });
      return {
        ...cyl,
        status: 'Full – Available' as CylinderStatus,
        currentCustomerId: null,
        currentCustomerName: null,
        lastMovementDate: now,
      };
    }

    if (inSet.has(norm)) {
      reversalMovements.push({
        id: `MOV-${Date.now()}-REV-IN-${norm}`,
        date: now,
        cylinderNumber: cyl.cylinderNumber,
        cylinderType: cyl.type,
        cylinderSize: cyl.cylinderSize,
        previousStatus: cyl.status,
        newStatus: 'Full – Issued to Customer',
        movementType: 'Invoice Reversal',
        referenceNumber: `REV-${invoice.billNumber}`,
        customerId: invoice.customerId,
        customerName: invoice.customerName,
        remarks: `Reversed Empty IN on ${invoice.billNumber}: ${reason.trim()}`,
        createdBy: actorName,
      });
      return {
        ...cyl,
        status: 'Full – Issued to Customer' as CylinderStatus,
        currentCustomerId: invoice.customerId,
        currentCustomerName: invoice.customerName,
        lastMovementDate: now,
      };
    }

    return cyl;
  });

  const updatedInvoice: Invoice = {
    ...invoice,
    status: 'Cancelled / Reversed',
    reversalReason: reason.trim(),
    reversedByBillNumber: `REV-${invoice.billNumber}`,
  };

  return {
    ok: true,
    state: {
      ...state,
      invoices: state.invoices.map((i) => (i.id === invoiceId ? updatedInvoice : i)),
      cylinders: updatedCylinders,
      movements: [...reversalMovements, ...state.movements],
    },
    data: updatedInvoice,
  };
}

export function getAllowedTargetStatuses(
  movementType: MovementType
): CylinderStatus[] {
  switch (movementType) {
    case 'Supplier Full Stock IN':
    case 'Refilled Full Stock IN':
      return ['Full – Available'];
    case 'Empty Stock IN':
      return ['Empty – Returned'];
    case 'Empty Sent for Refill':
      return ['Empty – Waiting for Refill'];
    case 'Damaged Cylinder':
    case 'Maintenance':
      return ['Under Maintenance'];
    case 'Admin Stock Adjustment':
      return [
        'Full – Available',
        'Empty – Returned',
        'Empty – Waiting for Refill',
        'Under Maintenance',
      ];
    default:
      return ['Full – Available'];
  }
}

export function performStockMovement(
  state: DatabaseState,
  input: {
    cylinderNumbers: string[];
    movementType: MovementType;
    newStatus: CylinderStatus;
    referenceNumber: string;
    remarks: string;
  },
  actorName: string
): ServiceResult<CylinderMovement[]> {
  const nums = input.cylinderNumbers.map(normalizeCylinderNumber).filter(Boolean);
  if (nums.length === 0) {
    return { ok: false, error: 'Enter at least one Cylinder Number.' };
  }
  const uniqueNums = Array.from(new Set(nums));
  if (uniqueNums.length !== nums.length) {
    return { ok: false, error: 'Duplicate cylinder numbers detected in stock movement.' };
  }

  const now = getNowTimestamp();
  const movements: CylinderMovement[] = [];
  const nextCylinders = [...state.cylinders];

  for (const num of uniqueNums) {
    const idx = nextCylinders.findIndex((c) => normalizeCylinderNumber(c.cylinderNumber) === num);
    if (idx === -1) {
      return {
        ok: false,
        error: `Cylinder "${num}" does not exist in inventory. Register it manually in Cylinder Management first.`,
      };
    }

    const cyl = nextCylinders[idx];

    if (cyl.status === 'Full – Issued to Customer') {
      return {
        ok: false,
        error: `Cylinder "${num}" is currently issued to customer "${cyl.currentCustomerName}". Return it via Billing (Empty IN) before moving warehouse stock.`,
      };
    }

    // Validate status transitions
    if (input.movementType === 'Empty Sent for Refill' && cyl.status !== 'Empty – Returned') {
      return {
        ok: false,
        error: `Cannot send "${num}" for refill: current status is "${cyl.status}". Only "Empty – Returned" cylinders can be sent for refill.`,
      };
    }

    if (
      input.movementType === 'Refilled Full Stock IN' &&
      cyl.status !== 'Empty – Waiting for Refill' &&
      cyl.status !== 'Empty – Returned'
    ) {
      return {
        ok: false,
        error: `Cannot mark "${num}" as Refilled Full Stock IN: current status is "${cyl.status}".`,
      };
    }

    if (
      input.movementType === 'Supplier Full Stock IN' &&
      cyl.status === 'Full – Available'
    ) {
      return {
        ok: false,
        error: `Cylinder "${num}" is already "Full – Available". Duplicate stock IN prevented.`,
      };
    }

    if (cyl.status === input.newStatus) {
      return {
        ok: false,
        error: `Cylinder "${num}" is already in status "${input.newStatus}".`,
      };
    }

    movements.push({
      id: `MOV-${Date.now()}-${num}`,
      date: now,
      cylinderNumber: cyl.cylinderNumber,
      cylinderType: cyl.type,
      cylinderSize: cyl.cylinderSize,
      previousStatus: cyl.status,
      newStatus: input.newStatus,
      movementType: input.movementType,
      referenceNumber: input.referenceNumber.trim() || 'STOCK-MOV',
      customerId: null,
      customerName: null,
      remarks: input.remarks.trim() || `${input.movementType}`,
      createdBy: actorName,
    });

    nextCylinders[idx] = {
      ...cyl,
      status: input.newStatus,
      currentCustomerId: null,
      currentCustomerName: null,
      lastMovementDate: now,
    };
  }

  return {
    ok: true,
    state: {
      ...state,
      cylinders: nextCylinders,
      movements: [...movements, ...state.movements],
    },
    data: movements,
  };
}

export function recordPayment(
  state: DatabaseState,
  input: {
    invoiceId: string;
    amount: number;
    paymentDate: string;
    paymentMode: PaymentRecordMode;
    reference: string;
    notes: string;
  },
  actorName: string
): ServiceResult<PaymentRecord> {
  const invoice = state.invoices.find((i) => i.id === input.invoiceId);
  if (!invoice) return { ok: false, error: 'Invoice not found.' };
  if (invoice.status !== 'Posted') {
    return { ok: false, error: 'Cannot record payment against a cancelled/reversed invoice.' };
  }

  const amount = round2(input.amount);
  if (amount <= 0) {
    return { ok: false, error: 'Payment amount must be greater than zero.' };
  }
  if (amount > invoice.balanceDue + 0.01) {
    return {
      ok: false,
      error: `Payment amount (${amount}) exceeds invoice balance due (${invoice.balanceDue}).`,
    };
  }

  const payment: PaymentRecord = {
    id: `PAY-${Date.now()}`,
    receiptNumber: getNextReceiptNumber(state.payments),
    invoiceId: invoice.id,
    billNumber: invoice.billNumber,
    customerId: invoice.customerId,
    customerName: invoice.customerName,
    paymentDate: input.paymentDate || getTodayISO(),
    amount,
    paymentMode: input.paymentMode,
    reference: input.reference.trim() || input.paymentMode,
    notes: input.notes.trim(),
    recordedBy: actorName,
  };

  const nextAmountPaid = round2(invoice.amountPaid + amount);
  const nextBalanceDue = round2(Math.max(0, invoice.grandTotal - nextAmountPaid));
  const nextPaymentStatus: PaymentStatus =
    nextBalanceDue === 0 ? 'Paid' : 'Partially Paid';

  const updatedInvoice: Invoice = {
    ...invoice,
    amountPaid: nextAmountPaid,
    balanceDue: nextBalanceDue,
    paymentStatus: nextPaymentStatus,
  };

  return {
    ok: true,
    state: {
      ...state,
      invoices: state.invoices.map((i) => (i.id === invoice.id ? updatedInvoice : i)),
      payments: [payment, ...state.payments],
    },
    data: payment,
  };
}

export function reversePayment(
  state: DatabaseState,
  paymentId: string,
  reason: string,
  actor: AppUser | null
): ServiceResult<PaymentRecord> {
  if (!userHasPermission(actor, 'reverse_payments')) {
    return { ok: false, error: 'Only an authorized Administrator can reverse payments.' };
  }
  const payment = state.payments.find((p) => p.id === paymentId);
  if (!payment) return { ok: false, error: 'Payment record not found.' };
  if (payment.reversed) {
    return { ok: false, error: 'This payment has already been reversed.' };
  }
  if (!reason.trim()) {
    return { ok: false, error: 'A reversal reason is required.' };
  }

  const now = getNowTimestamp();
  const updatedPayment: PaymentRecord = {
    ...payment,
    reversed: true,
    reversalReason: reason.trim(),
    reversedAt: now,
    reversedBy: actor?.name || 'Admin',
  };

  const nextPayments = state.payments.map((p) =>
    p.id === paymentId ? updatedPayment : p
  );

  const invoice = state.invoices.find((i) => i.id === payment.invoiceId);
  const nextInvoices = state.invoices.map((inv) => {
    if (!invoice || inv.id !== invoice.id) return inv;
    const validPaid = round2(
      nextPayments
        .filter((p) => p.invoiceId === inv.id && !p.reversed)
        .reduce((sum, p) => sum + p.amount, 0)
    );
    const nextBalance = round2(Math.max(0, inv.grandTotal - validPaid));
    const nextStatus: PaymentStatus =
      nextBalance === 0
        ? 'Paid'
        : validPaid > 0
        ? 'Partially Paid'
        : 'Unpaid / Credit';
    return {
      ...inv,
      amountPaid: validPaid,
      balanceDue: nextBalance,
      paymentStatus: nextStatus,
    };
  });

  return {
    ok: true,
    state: {
      ...state,
      payments: nextPayments,
      invoices: nextInvoices,
    },
    data: updatedPayment,
  };
}

export interface VerifiedAdminMobileUpdate {
  adminId: string;
  newMobile: string;
  verifiedByServer: boolean;
  updatedAt?: string;
}

export function updateSettings(
  state: DatabaseState,
  nextSettings: AppSettings
): ServiceResult<AppSettings> {
  if (!nextSettings.companyName.trim()) {
    return { ok: false, error: 'Company name cannot be empty.' };
  }
  if (!nextSettings.invoicePrefix.trim()) {
    return { ok: false, error: 'Invoice prefix cannot be empty.' };
  }
  // Never allow client company/bill settings saves to bypass authenticated backend verification
  const safeSettings: AppSettings = {
    ...nextSettings,
    adminProfile: {
      ...nextSettings.adminProfile,
      phone: state.settings.adminProfile.phone,
    },
  };
  return {
    ok: true,
    state: {
      ...state,
      settings: safeSettings,
    },
    data: safeSettings,
  };
}

export function applyVerifiedAdminMobileUpdate(
  state: DatabaseState,
  actor: AppUser | null,
  update: VerifiedAdminMobileUpdate | null | undefined
): ServiceResult<{ mobile: string }> {
  if (!actor || actor.role !== 'Admin') {
    return {
      ok: false,
      error: 'Unauthorized: only an authenticated Administrator can update the registered admin mobile.',
    };
  }
  if (!update || update.verifiedByServer !== true || update.adminId !== actor.id) {
    return {
      ok: false,
      error: 'Backend confirmation is required before updating the registered admin mobile number.',
    };
  }
  const mobileCheck = validateMobileNumber(update.newMobile);
  if (!mobileCheck.valid) {
    return { ok: false, error: mobileCheck.error ?? 'Invalid mobile number.' };
  }

  const nextState: DatabaseState = {
    ...state,
    settings: {
      ...state.settings,
      adminProfile: {
        ...state.settings.adminProfile,
        phone: mobileCheck.normalized,
      },
    },
    users: state.users.map((u) =>
      u.id === actor.id && u.role === 'Admin'
        ? { ...u, phone: mobileCheck.normalized }
        : u
    ),
  };

  return {
    ok: true,
    state: nextState,
    data: { mobile: mobileCheck.normalized },
  };
}

export function saveUser(
  state: DatabaseState,
  user: AppUser
): ServiceResult<AppUser> {
  if (!user.name.trim() || !user.username.trim()) {
    return { ok: false, error: 'Name and username are required.' };
  }
  const cleanEmail = user.email.trim().toLowerCase();
  if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
    return { ok: false, error: 'A valid email address is required for Supabase user linking.' };
  }
  const existing = state.users.find((u) => u.id === user.id);
  if (!existing && user.role === 'Admin') {
    return { ok: false, error: 'Additional Administrator accounts cannot be created here.' };
  }
  const dup = state.users.find(
    (u) => u.id !== user.id && u.username.toLowerCase() === user.username.trim().toLowerCase()
  );
  if (dup) {
    return { ok: false, error: `Username "${user.username}" is already taken.` };
  }
  const dupEmail = state.users.find(
    (u) => u.id !== user.id && u.email.trim().toLowerCase() === cleanEmail
  );
  if (dupEmail) {
    return { ok: false, error: `Email "${cleanEmail}" is already assigned to another user.` };
  }

  // Preserve Admin's verified mobile and role so User Management cannot bypass security controls
  const safeUser: AppUser =
    existing && existing.role === 'Admin'
      ? { ...user, email: cleanEmail, role: 'Admin', phone: existing.phone }
      : { ...user, email: cleanEmail };

  const nextUsers = existing
    ? state.users.map((u) => (u.id === user.id ? safeUser : u))
    : [...state.users, safeUser];

  return {
    ok: true,
    state: {
      ...state,
      users: nextUsers,
    },
    data: safeUser,
  };
}

export interface DashboardMetrics {
  totalCustomers: number;
  totalFullCylinders: number;
  totalEmptyCylinders: number;
  totalCylindersWithCustomers: number;
  totalPendingEmptyReturns: number;
  todaysBillsCount: number;
  todaysSales: number;
  totalOutstandingCredit: number;
  todaysTransportCollection: number;
  lowStockAlerts: Array<{ type: CylinderType; cylinderSize: CylinderSizeCode; count: number }>;
  pendingReturnCustomers: CustomerLedgerSummary[];
  dailySalesSeries: Array<{ date: string; label: string; sales: number; bills: number }>;
  monthlyBillingSummary: {
    monthLabel: string;
    totalBills: number;
    totalSales: number;
    totalGst: number;
    totalTransport: number;
    totalCollected: number;
  };
}

export function computeDashboardMetrics(state: DatabaseState): DashboardMetrics {
  const today = getTodayISO();
  const currentMonthPrefix = today.slice(0, 7);

  const totalCustomers = state.customers.filter((c) => !c.archived).length;
  const totalFullCylinders = state.cylinders.filter(
    (c) => c.status === 'Full – Available'
  ).length;
  const totalEmptyCylinders = state.cylinders.filter(
    (c) => c.status === 'Empty – Returned' || c.status === 'Empty – Waiting for Refill'
  ).length;
  const totalCylindersWithCustomers = state.cylinders.filter(
    (c) => c.status === 'Full – Issued to Customer'
  ).length;

  const postedInvoices = state.invoices.filter((i) => i.status === 'Posted');
  const livePostedInvoices = postedInvoices.filter(
    (i) => !i.isHistorical && i.entrySource !== 'HISTORICAL_MANUAL'
  );
  const todaysInvoices = livePostedInvoices.filter((i) => i.billDate === today);

  const todaysBillsCount = todaysInvoices.length;
  const todaysSales = round2(todaysInvoices.reduce((s, i) => s + i.grandTotal, 0));
  const todaysTransportCollection = round2(
    todaysInvoices.reduce((s, i) => s + i.transportFee, 0)
  );

  // Sum customer pending empty returns & outstanding credit from transaction history
  const customerLedgers = state.customers
    .map((c) => getCustomerLedgerSummary(state, c.id))
    .filter((l): l is CustomerLedgerSummary => l !== null);

  const totalPendingEmptyReturns = customerLedgers.reduce(
    (s, l) => s + l.currentPendingEmpty,
    0
  );
  const totalOutstandingCredit = round2(
    customerLedgers.reduce((s, l) => s + l.outstandingCredit, 0)
  );

  const pendingReturnCustomers = customerLedgers
    .filter((l) => l.currentPendingEmpty > 0)
    .sort((a, b) => b.currentPendingEmpty - a.currentPendingEmpty);

  // Low stock alerts by cylinder type + size
  const threshold = state.settings.lowStockThreshold || 5;
  const stockCombos = new Map<
    string,
    { type: CylinderType; cylinderSize: CylinderSizeCode; count: number }
  >();
  for (const cyl of state.cylinders) {
    const key = makePriceKey(cyl.type, cyl.cylinderSize);
    if (!stockCombos.has(key)) {
      stockCombos.set(key, { type: cyl.type, cylinderSize: cyl.cylinderSize, count: 0 });
    }
    if (cyl.status === 'Full – Available') {
      stockCombos.get(key)!.count += 1;
    }
  }
  const lowStockAlerts = Array.from(stockCombos.values())
    .filter((item) => item.count < threshold)
    .sort((a, b) => a.count - b.count);

  // Last 10 days live sales series (exclude historical manual backfill)
  const dailySalesSeries: Array<{ date: string; label: string; sales: number; bills: number }> = [];
  for (let offset = 9; offset >= 0; offset--) {
    const d = new Date();
    d.setDate(d.getDate() - offset);
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
      d.getDate()
    ).padStart(2, '0')}`;
    const label = d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
    const dayInvs = livePostedInvoices.filter((i) => i.billDate === iso);
    dailySalesSeries.push({
      date: iso,
      label,
      sales: round2(dayInvs.reduce((s, i) => s + i.grandTotal, 0)),
      bills: dayInvs.length,
    });
  }

  const monthInvoices = livePostedInvoices.filter((i) =>
    i.billDate.startsWith(currentMonthPrefix)
  );
  const monthPayments = state.payments.filter(
    (p) =>
      !p.reversed &&
      !p.isHistorical &&
      p.entrySource !== 'HISTORICAL_MANUAL' &&
      p.paymentDate.startsWith(currentMonthPrefix)
  );

  const monthLabel = new Date().toLocaleDateString('en-IN', {
    month: 'long',
    year: 'numeric',
  });

  return {
    totalCustomers,
    totalFullCylinders,
    totalEmptyCylinders,
    totalCylindersWithCustomers,
    totalPendingEmptyReturns,
    todaysBillsCount,
    todaysSales,
    totalOutstandingCredit,
    todaysTransportCollection,
    lowStockAlerts,
    pendingReturnCustomers,
    dailySalesSeries,
    monthlyBillingSummary: {
      monthLabel,
      totalBills: monthInvoices.length,
      totalSales: round2(monthInvoices.reduce((s, i) => s + i.grandTotal, 0)),
      totalGst: round2(monthInvoices.reduce((s, i) => s + i.totalGstAmount, 0)),
      totalTransport: round2(monthInvoices.reduce((s, i) => s + i.transportFee, 0)),
      totalCollected: round2(monthPayments.reduce((s, p) => s + p.amount, 0)),
    },
  };
}

export interface HistoricalPaymentInput {
  paymentDate: string;
  amount: number;
  paymentMode: PaymentRecordMode;
  reference?: string;
  notes?: string;
}

export interface HistoricalCustomerRecordDraft {
  customerId?: string;
  customer?: {
    name: string;
    mobile: string;
    address: string;
    type?: CustomerType;
    registrationDate?: string;
    notes?: string;
    state?: string;
  };
  billNumber?: string;
  billDate: string;
  outLines: Array<{
    cylinderType: CylinderType;
    cylinderSize: CylinderSizeCode;
    quantity: number;
    pricePerCylinder: number;
    cylinderNumbers: string[];
  }>;
  inLines: Array<{
    cylinderType: CylinderType;
    cylinderSize: CylinderSizeCode;
    quantity: number;
    cylinderNumbers: string[];
  }>;
  previousOutstandingSubtotal: number;
  transportFee: number;
  discount: number;
  gstEnabled: boolean;
  gstRate: number;
  gstMode: GstMode;
  previousPayments: HistoricalPaymentInput[];
  notes?: string;
}

/**
 * Validate and build a manually entered historical customer & previous-balance record.
 * Historical entries are explicitly tagged (`isHistorical: true`, `entrySource: 'HISTORICAL_MANUAL'`),
 * never silently overwrite existing cylinders/customers, and never increment live invoice sequences.
 */
export function createHistoricalCustomerRecord(
  state: DatabaseState,
  draft: HistoricalCustomerRecordDraft,
  actorName: string
): ServiceResult<{
  customer: Customer;
  invoice: Invoice;
  payments: PaymentRecord[];
  emptyBalances: EmptyBalanceLine[];
  totalPreviousPendingEmpty: number;
  totalCurrentPendingEmpty: number;
}> {
  let targetCustomer: Customer;
  let nextCustomers = state.customers;

  if (draft.customerId) {
    const found = state.customers.find((c) => c.id === draft.customerId);
    if (!found) return { ok: false, error: 'Selected customer was not found.' };
    targetCustomer = found;
  } else {
    if (!draft.customer) {
      return { ok: false, error: 'Customer details are required.' };
    }
    const cleanName = draft.customer.name.trim();
    const cleanMobile = draft.customer.mobile.replace(/\D/g, '');
    if (!cleanName) return { ok: false, error: 'Please enter the customer name.' };
    if (cleanMobile.length < 10) {
      return { ok: false, error: 'Please enter a valid 10-digit mobile number.' };
    }
    const dupMob = state.customers.find((c) => c.mobile.replace(/\D/g, '') === cleanMobile);
    if (dupMob) {
      return {
        ok: false,
        error: `This mobile number is already saved for "${dupMob.name}". Please select them from the customer list instead.`,
      };
    }

    const seq = nextCustomers.length + 1;
    let candidateId = `CUST-${String(1000 + seq)}`;
    while (nextCustomers.some((c) => c.id === candidateId)) {
      candidateId = `CUST-${Math.floor(1000 + Math.random() * 8999)}`;
    }
    targetCustomer = {
      id: candidateId,
      name: cleanName,
      mobile: cleanMobile,
      address: draft.customer.address.trim(),
      type: draft.customer.type || 'Domestic',
      registrationDate: draft.customer.registrationDate || draft.billDate || getTodayISO(),
      notes: draft.customer.notes?.trim() || 'Manually entered historical customer',
      state: draft.customer.state,
      archived: false,
    };
    nextCustomers = [targetCustomer, ...nextCustomers];
  }

  if (!draft.billDate) {
    return { ok: false, error: 'Historical invoice / record date is required.' };
  }

  const customBill = draft.billNumber?.trim().toUpperCase();
  if (
    customBill &&
    state.invoices.some((i) => i.billNumber.toUpperCase() === customBill)
  ) {
    return {
      ok: false,
      error: `Bill Number "${customBill}" already exists. Enter a unique historical bill number or leave blank for auto-ID.`,
    };
  }

  const seenSerials = new Set<string>();
  const nextCylinders = [...state.cylinders];
  const newMovements: CylinderMovement[] = [];
  const nowTs = `${draft.billDate}T12:00:00`;

  const outLines: InvoiceLineOut[] = [];
  let computedOutSubtotal = 0;

  for (let idx = 0; idx < draft.outLines.length; idx++) {
    const l = draft.outLines[idx];
    if (!l.cylinderType || !isValidCylinderSize(l.cylinderSize)) {
      return { ok: false, error: `OUT line #${idx + 1}: Cylinder Type and Size are required.` };
    }
    if (l.quantity <= 0) {
      return { ok: false, error: `OUT line #${idx + 1}: Quantity must be greater than 0.` };
    }
    const cleanNums = l.cylinderNumbers.map(normalizeCylinderNumber).filter(Boolean);
    if (cleanNums.length > 0 && cleanNums.length !== l.quantity) {
      return {
        ok: false,
        error: `OUT line #${idx + 1}: Entered ${cleanNums.length} cylinder number(s), expected ${l.quantity} (or leave serials empty for count-only historical entry).`,
      };
    }

    for (const num of cleanNums) {
      if (seenSerials.has(num)) {
        return { ok: false, error: `Duplicate historical OUT cylinder number "${num}".` };
      }
      const existingCyl = nextCylinders.find(
        (c) => normalizeCylinderNumber(c.cylinderNumber) === num
      );
      if (existingCyl) {
        return {
          ok: false,
          error: `Cylinder "${num}" already exists in inventory (${existingCyl.type} ${formatCylinderSize(
            existingCyl.cylinderSize
          )} — ${existingCyl.status}). Existing cylinders cannot be overwritten silently.`,
        };
      }
      seenSerials.add(num);
      nextCylinders.unshift({
        id: `CYL-${Date.now()}-${nextCylinders.length + 1}`,
        cylinderNumber: num,
        type: l.cylinderType,
        cylinderSize: l.cylinderSize,
        status: 'Full – Issued to Customer',
        currentCustomerId: targetCustomer.id,
        currentCustomerName: targetCustomer.name,
        dateAdded: draft.billDate,
        lastMovementDate: nowTs,
        notes: 'Historical OUT entry',
      });
      newMovements.push({
        id: `MOV-${Date.now()}-${newMovements.length + 1}`,
        date: nowTs,
        cylinderNumber: num,
        cylinderType: l.cylinderType,
        cylinderSize: l.cylinderSize,
        previousStatus: 'Full – Available',
        newStatus: 'Full – Issued to Customer',
        movementType: 'Invoice Issue (Full OUT)',
        referenceNumber: customBill || `HIST-${draft.billDate}`,
        customerId: targetCustomer.id,
        customerName: targetCustomer.name,
        remarks: 'Historical manual OUT entry',
        createdBy: actorName,
        isHistorical: true,
        entrySource: 'HISTORICAL_MANUAL',
      });
    }

    const lineTotal = round2(l.quantity * Math.max(0, l.pricePerCylinder));
    computedOutSubtotal = round2(computedOutSubtotal + lineTotal);
    outLines.push({
      id: `HIST-OL-${Date.now()}-${idx}`,
      cylinderType: l.cylinderType,
      cylinderSize: l.cylinderSize,
      quantity: l.quantity,
      pricePerCylinder: round2(Math.max(0, l.pricePerCylinder)),
      cylinderNumbers: cleanNums,
      lineTotal,
    });
  }

  const inLines: InvoiceLineIn[] = [];
  for (let idx = 0; idx < draft.inLines.length; idx++) {
    const l = draft.inLines[idx];
    if (!l.cylinderType || !isValidCylinderSize(l.cylinderSize)) {
      return { ok: false, error: `IN line #${idx + 1}: Cylinder Type and Size are required.` };
    }
    if (l.quantity <= 0) {
      return { ok: false, error: `IN line #${idx + 1}: Quantity must be greater than 0.` };
    }
    const cleanNums = l.cylinderNumbers.map(normalizeCylinderNumber).filter(Boolean);
    if (cleanNums.length > 0 && cleanNums.length !== l.quantity) {
      return {
        ok: false,
        error: `IN line #${idx + 1}: Entered ${cleanNums.length} cylinder number(s), expected ${l.quantity} (or leave serials empty for count-only historical entry).`,
      };
    }

    for (const num of cleanNums) {
      const existingIdx = nextCylinders.findIndex(
        (c) => normalizeCylinderNumber(c.cylinderNumber) === num
      );
      if (existingIdx >= 0) {
        const existing = nextCylinders[existingIdx];
        if (existing.currentCustomerId !== targetCustomer.id) {
          return {
            ok: false,
            error: `Cylinder "${num}" already exists under "${existing.status}" and cannot be overwritten silently.`,
          };
        }
        nextCylinders[existingIdx] = {
          ...existing,
          status: 'Empty – Returned',
          currentCustomerId: null,
          currentCustomerName: null,
          lastMovementDate: nowTs,
        };
      } else {
        nextCylinders.unshift({
          id: `CYL-${Date.now()}-${nextCylinders.length + 1}`,
          cylinderNumber: num,
          type: l.cylinderType,
          cylinderSize: l.cylinderSize,
          status: 'Empty – Returned',
          currentCustomerId: null,
          currentCustomerName: null,
          dateAdded: draft.billDate,
          lastMovementDate: nowTs,
          notes: 'Historical IN return',
        });
      }
      newMovements.push({
        id: `MOV-${Date.now()}-${newMovements.length + 1}`,
        date: nowTs,
        cylinderNumber: num,
        cylinderType: l.cylinderType,
        cylinderSize: l.cylinderSize,
        previousStatus: 'Full – Issued to Customer',
        newStatus: 'Empty – Returned',
        movementType: 'Invoice Return (Empty IN)',
        referenceNumber: customBill || `HIST-${draft.billDate}`,
        customerId: targetCustomer.id,
        customerName: targetCustomer.name,
        remarks: 'Historical manual IN return',
        createdBy: actorName,
        isHistorical: true,
        entrySource: 'HISTORICAL_MANUAL',
      });
    }

    inLines.push({
      id: `HIST-IL-${Date.now()}-${idx}`,
      cylinderType: l.cylinderType,
      cylinderSize: l.cylinderSize,
      quantity: l.quantity,
      cylinderNumbers: cleanNums,
    });
  }

  const subtotal = round2(
    draft.previousOutstandingSubtotal > 0
      ? draft.previousOutstandingSubtotal
      : computedOutSubtotal
  );

  if (subtotal <= 0 && outLines.length === 0 && inLines.length === 0) {
    return {
      ok: false,
      error:
        'Please enter a Previous Pending Balance or at least 1 Empty Cylinder pending return.',
    };
  }

  const gst = calculateGstBreakup({
    subtotal,
    transportFee: Math.max(0, draft.transportFee || 0),
    otherCharges: 0,
    discount: Math.max(0, draft.discount || 0),
    gstEnabled: draft.gstEnabled,
    gstRate: draft.gstRate,
    gstMode: draft.gstMode,
  });

  const rawTotalPaid = round2(
    draft.previousPayments.reduce((s, p) => s + Math.max(0, Number(p.amount) || 0), 0)
  );
  if (rawTotalPaid > gst.grandTotal) {
    return {
      ok: false,
      error: `Total previous payments (${rawTotalPaid}) cannot exceed the historical total (${gst.grandTotal}).`,
    };
  }

  const balanceDue = round2(Math.max(0, gst.grandTotal - rawTotalPaid));
  const paymentStatus: PaymentStatus =
    balanceDue === 0
      ? 'Paid'
      : rawTotalPaid > 0
      ? 'Partially Paid'
      : 'Unpaid / Credit';
  const paymentMode: PaymentMode =
    balanceDue === 0
      ? rawTotalPaid > 0
        ? 'Cash'
        : 'Credit'
      : rawTotalPaid > 0
      ? 'Partial Payment'
      : 'Credit';

  const billNumber =
    customBill || `HIST-${draft.billDate.replace(/-/g, '')}-${String(state.invoices.length + 1).padStart(3, '0')}`;
  const invoiceId = `HIST-INV-${Date.now()}`;

  const prevPendingMap = getCustomerPendingEmptyByKey(state.invoices, targetCustomer.id);
  const touchedKeys = new Set<string>([
    ...Object.keys(prevPendingMap).filter((k) => prevPendingMap[k] > 0),
    ...outLines.map((l) => makePriceKey(l.cylinderType, l.cylinderSize)),
    ...inLines.map((l) => makePriceKey(l.cylinderType, l.cylinderSize)),
  ]);

  const emptyBalances: EmptyBalanceLine[] = Array.from(touchedKeys).map((key) => {
    const [cylinderType, sizeCode] = key.split('::');
    const cylinderSize = sizeCode as CylinderSizeCode;
    const previousPending = prevPendingMap[key] || 0;
    const fullOutQty = outLines
      .filter((l) => l.cylinderType === cylinderType && l.cylinderSize === cylinderSize)
      .reduce((s, l) => s + l.quantity, 0);
    const emptyInQty = inLines
      .filter((l) => l.cylinderType === cylinderType && l.cylinderSize === cylinderSize)
      .reduce((s, l) => s + l.quantity, 0);
    return {
      cylinderType,
      cylinderSize,
      previousPending,
      fullOutQty,
      emptyInQty,
      currentPending: Math.max(0, previousPending + fullOutQty - emptyInQty),
    };
  });

  const totalPreviousPendingEmpty = emptyBalances.reduce((s, b) => s + b.previousPending, 0);
  const totalCurrentPendingEmpty = emptyBalances.reduce((s, b) => s + b.currentPending, 0);

  const invoice: Invoice = {
    id: invoiceId,
    billNumber,
    billDate: draft.billDate,
    createdAt: `${draft.billDate}T00:00:00`,
    customerId: targetCustomer.id,
    customerName: targetCustomer.name,
    customerMobile: targetCustomer.mobile,
    customerAddress: targetCustomer.address,
    customerType: targetCustomer.type,
    outLines,
    inLines,
    allOutCylinderNumbers: outLines.flatMap((l) => l.cylinderNumbers),
    allInCylinderNumbers: inLines.flatMap((l) => l.cylinderNumbers),
    emptyBalances,
    totalPreviousPendingEmpty,
    totalCurrentPendingEmpty,
    subtotal,
    transportFee: round2(Math.max(0, draft.transportFee || 0)),
    otherCharges: 0,
    discount: round2(Math.max(0, draft.discount || 0)),
    gstEnabled: draft.gstEnabled,
    gstRate: draft.gstEnabled ? draft.gstRate : 0,
    gstMode: draft.gstMode,
    cgstAmount: gst.cgstAmount,
    sgstAmount: gst.sgstAmount,
    igstAmount: gst.igstAmount,
    totalGstAmount: gst.totalGstAmount,
    grandTotal: gst.grandTotal,
    amountPaid: rawTotalPaid,
    balanceDue,
    paymentMode,
    paymentStatus,
    status: 'Posted',
    notes: draft.notes?.trim() || 'Manually entered historical customer record',
    createdBy: actorName,
    isHistorical: true,
    entrySource: 'HISTORICAL_MANUAL',
  };

  const payments: PaymentRecord[] = draft.previousPayments
    .filter((p) => Number(p.amount) > 0)
    .map((p, idx) => ({
      id: `HIST-PAY-${Date.now()}-${idx}`,
      receiptNumber: `HIST-RCPT-${String(state.payments.length + idx + 1).padStart(4, '0')}`,
      invoiceId,
      billNumber,
      customerId: targetCustomer.id,
      customerName: targetCustomer.name,
      paymentDate: p.paymentDate || draft.billDate,
      amount: round2(p.amount),
      paymentMode: p.paymentMode || 'Cash',
      reference: p.reference?.trim() || billNumber,
      notes: p.notes?.trim() || 'Historical manual payment',
      recordedBy: actorName,
      isHistorical: true,
      entrySource: 'HISTORICAL_MANUAL',
    }));

  return {
    ok: true,
    state: {
      ...state,
      customers: nextCustomers,
      cylinders: nextCylinders,
      movements: [...newMovements, ...state.movements],
      invoices: [invoice, ...state.invoices],
      payments: [...payments, ...state.payments],
    },
    data: {
      customer: targetCustomer,
      invoice,
      payments,
      emptyBalances,
      totalPreviousPendingEmpty,
      totalCurrentPendingEmpty,
    },
  };
}
