import type { RealtimeChannel } from '@supabase/supabase-js';
import { initialSettings } from '../data/mockDatabase';
import { getSupabaseClient, getSupabaseConfigError, getSupabaseEnvConfig } from '../lib/supabaseClient';
import type {
  AppSettings,
  AppUser,
  Customer,
  Cylinder,
  CylinderMovement,
  CylinderSizeCode,
  CylinderStatus,
  CylinderType,
  DatabaseState,
  EmptyBalanceLine,
  Invoice,
  InvoiceLineIn,
  InvoiceLineOut,
  MovementType,
  PaymentRecord,
  PaymentRecordMode,
  StaffPermissionKey,
} from '../types';
import type { CreateInvoiceDraft, HistoricalCustomerRecordDraft } from './erpService';

export interface CloudSessionInfo {
  authUserId: string;
  email: string;
  businessId: string;
  userId: string;
}

export interface CloudMutationResult<T = unknown> {
  ok: boolean;
  data?: T;
  error?: string;
}

function formatSupabaseError(err: unknown, fallback: string): string {
  if (!err) return fallback;
  if (typeof err === 'string') return err;
  if (typeof err === 'object' && 'message' in err && typeof err.message === 'string') {
    const msg = err.message;
    if (msg.toLowerCase().includes('fetch') || msg.toLowerCase().includes('network')) {
      return 'Network error: unable to reach Supabase cloud server. Check your internet connection and retry.';
    }
    if (msg.toLowerCase().includes('row-level security') || msg.toLowerCase().includes('permission')) {
      return 'Permission denied by server security policy (RLS). Only authorized users can perform this action.';
    }
    if (msg.toLowerCase().includes('duplicate key')) {
      return 'A record with this unique identifier (number/mobile/bill) already exists in the cloud database.';
    }
    return msg;
  }
  return fallback;
}

export async function signInToSupabaseCloud(
  identifier: string,
  password: string
): Promise<CloudMutationResult<CloudSessionInfo>> {
  const client = getSupabaseClient();
  if (!client) {
    return { ok: false, error: getSupabaseConfigError() ?? 'Supabase is not configured.' };
  }

  const trimmed = identifier.trim().toLowerCase();
  if (!trimmed || !password) {
    return { ok: false, error: 'Please enter both Email Address and Password.' };
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
    return {
      ok: false,
      error:
        'Please sign in using your registered Admin or Staff email address (e.g., admin@starenterprises.in).',
    };
  }

  const emailToUse = trimmed;
  const configuredUrl = getSupabaseEnvConfig().url ?? 'configured Supabase URL';

  let authUserId = '';
  let authEmail = emailToUse;
  try {
    const { data: authData, error: authErr } = await client.auth.signInWithPassword({
      email: emailToUse,
      password,
    });
    if (authErr || !authData.user) {
      const rawMsg = authErr?.message || '';
      const lower = rawMsg.toLowerCase();
      if (
        lower.includes('failed to fetch') ||
        lower.includes('network') ||
        lower.includes('load failed') ||
        authErr?.name === 'AuthRetryableFetchError'
      ) {
        return {
          ok: false,
          error: `Unable to reach Supabase Auth (${configuredUrl}). Check your internet connection and verify the Project URL in .env is active and spelled correctly.`,
        };
      }
      return {
        ok: false,
        error: rawMsg || 'Invalid email or password.',
      };
    }
    authUserId = authData.user.id;
    authEmail = authData.user.email || emailToUse;
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : '';
    if (rawMsg.toLowerCase().includes('failed to fetch') || rawMsg.toLowerCase().includes('network')) {
      return {
        ok: false,
        error: `Unable to reach Supabase Auth (${configuredUrl}). Check your internet connection and verify the Project URL in .env is active and spelled correctly.`,
      };
    }
    return {
      ok: false,
      error: formatSupabaseError(err, 'Unable to reach Supabase Auth service.'),
    };
  }

  const { data: boot, error: bootErr } = await client.rpc('rpc_bootstrap_business', {
    p_company_name: 'STAR ENTERPRISES',
    p_admin_name: 'STAR ENTERPRISES',
    p_username: 'STAR ENTERPRISES',
  });
  if (bootErr || !boot) {
    await client.auth.signOut();
    return {
      ok: false,
      error: formatSupabaseError(
        bootErr,
        'Account is not authorized for STAR ENTERPRISES.'
      ),
    };
  }

  const info = boot as { business_id: string; user_id: string };
  return {
    ok: true,
    data: {
      authUserId,
      email: authEmail,
      businessId: info.business_id,
      userId: info.user_id,
    },
  };
}

export async function getActiveCloudSession(): Promise<CloudSessionInfo | null> {
  const client = getSupabaseClient();
  if (!client) return null;

  const { data: sessData } = await client.auth.getSession();
  const user = sessData.session?.user;
  if (!user) return null;

  const { data: boot, error } = await client.rpc('rpc_bootstrap_business', {
    p_company_name: 'STAR ENTERPRISES',
    p_admin_name: 'STAR ENTERPRISES',
    p_username: 'STAR ENTERPRISES',
  });
  if (error || !boot) return null;

  const info = boot as { business_id: string; user_id: string };
  return {
    authUserId: user.id,
    email: user.email || '',
    businessId: info.business_id,
    userId: info.user_id,
  };
}

export async function signOutFromSupabaseCloud(): Promise<void> {
  const client = getSupabaseClient();
  if (!client) return;
  await client.auth.signOut();
}

export async function loadCloudDatabaseState(
  session: CloudSessionInfo
): Promise<{ state: DatabaseState; businessId: string }> {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error(getSupabaseConfigError() ?? 'Supabase is not configured.');
  }

  const bizId = session.businessId;

  const [
    settingsRes,
    usersRes,
    typesRes,
    customersRes,
    cylindersRes,
    invoicesRes,
    itemsRes,
    movementsRes,
    paymentsRes,
  ] = await Promise.all([
    client.from('business_settings').select('*').eq('business_id', bizId).single(),
    client.from('admin_users').select('*').eq('business_id', bizId).order('created_at', { ascending: true }),
    client.from('cylinder_types').select('name').eq('business_id', bizId).eq('active', true).order('sort_order', { ascending: true }),
    client.from('customers').select('*').eq('business_id', bizId).order('registration_date', { ascending: false }),
    client.from('cylinders').select('*').eq('business_id', bizId).order('date_added', { ascending: false }),
    client.from('invoices').select('*').eq('business_id', bizId).order('created_at', { ascending: false }),
    client.from('invoice_items').select('*').eq('business_id', bizId),
    client.from('cylinder_movements').select('*').eq('business_id', bizId).order('movement_at', { ascending: false }),
    client.from('payments').select('*').eq('business_id', bizId).order('created_at', { ascending: false }),
  ]);

  const firstErr =
    settingsRes.error ||
    usersRes.error ||
    typesRes.error ||
    customersRes.error ||
    cylindersRes.error ||
    invoicesRes.error ||
    itemsRes.error ||
    movementsRes.error ||
    paymentsRes.error;

  if (firstErr) {
    throw new Error(formatSupabaseError(firstErr, 'Failed to load business data from Supabase.'));
  }

  const sRow = settingsRes.data as Record<string, unknown>;
  const settings: AppSettings = {
    ...structuredClone(initialSettings),
    companyName: String(sRow.company_name ?? 'STAR ENTERPRISES'),
    companyLogoUrl: String(sRow.company_logo_url ?? '/star-enterprises-logo.jpg'),
    companyTagline: String(sRow.company_tagline ?? ''),
    companyAddress: String(sRow.company_address ?? ''),
    contactNumber: String(sRow.contact_number ?? ''),
    email: String(sRow.email ?? ''),
    gstin: String(sRow.gstin ?? ''),
    stateName: String(sRow.state_name ?? 'Tamil Nadu'),
    invoicePrefix: String(sRow.invoice_prefix ?? 'SE-2026'),
    invoiceFormat: (sRow.invoice_format as AppSettings['invoiceFormat']) ?? 'Standard A4',
    gstDefaultEnabled: Boolean(sRow.gst_default_enabled),
    defaultGstRate: Number(sRow.default_gst_rate ?? 5),
    defaultGstMode: (sRow.default_gst_mode as AppSettings['defaultGstMode']) ?? 'Intra-State (CGST + SGST)',
    defaultTransportFee: Number(sRow.default_transport_fee ?? 0),
    lowStockThreshold: Number(sRow.low_stock_threshold ?? 5),
    cylinderTypes:
      (typesRes.data || []).length > 0
        ? (typesRes.data as Array<{ name: string }>).map((t) => t.name)
        : [...initialSettings.cylinderTypes],
    defaultPrices:
      (sRow.default_prices as Record<string, number>) || initialSettings.defaultPrices,
    adminProfile:
      (sRow.admin_profile as AppSettings['adminProfile']) || initialSettings.adminProfile,
  };

  const users: AppUser[] = (usersRes.data as Array<Record<string, unknown>>).map((u) => ({
    id: String(u.id),
    name: String(u.name),
    username: String(u.username),
    email: String(u.email ?? ''),
    phone: String(u.phone ?? ''),
    role: (u.role as AppUser['role']) ?? 'Staff',
    active: Boolean(u.active),
    permissions: Array.isArray(u.permissions)
      ? (u.permissions as StaffPermissionKey[])
      : [],
    lastLogin: u.last_login ? String(u.last_login).slice(0, 19) : '',
  }));

  const customers: Customer[] = (customersRes.data as Array<Record<string, unknown>>).map((c) => ({
    id: String(c.id),
    name: String(c.name),
    mobile: String(c.mobile),
    address: String(c.address ?? ''),
    type: (c.type as Customer['type']) ?? 'Domestic',
    registrationDate: String(c.registration_date ?? '').slice(0, 10),
    notes: String(c.notes ?? ''),
    gstNumber: c.gst_number ? String(c.gst_number) : undefined,
    state: c.state ? String(c.state) : undefined,
    archived: Boolean(c.archived),
  }));

  const cylinders: Cylinder[] = (cylindersRes.data as Array<Record<string, unknown>>).map((c) => ({
    id: String(c.id),
    cylinderNumber: String(c.cylinder_number),
    type: String(c.type),
    cylinderSize: (c.cylinder_size as CylinderSizeCode) ?? 'B',
    status: c.status as CylinderStatus,
    currentCustomerId: c.current_customer_id ? String(c.current_customer_id) : null,
    currentCustomerName: c.current_customer_name ? String(c.current_customer_name) : null,
    dateAdded: String(c.date_added ?? '').slice(0, 10),
    lastMovementDate: String(c.last_movement_date ?? '').slice(0, 19),
    notes: c.notes ? String(c.notes) : '',
  }));

  const itemsByInvoice = new Map<string, { outLines: InvoiceLineOut[]; inLines: InvoiceLineIn[] }>();
  for (const row of itemsRes.data as Array<Record<string, unknown>>) {
    const invId = String(row.invoice_id);
    if (!itemsByInvoice.has(invId)) {
      itemsByInvoice.set(invId, { outLines: [], inLines: [] });
    }
    const bucket = itemsByInvoice.get(invId)!;
    const nums = Array.isArray(row.cylinder_numbers) ? (row.cylinder_numbers as string[]) : [];
    if (row.direction === 'OUT') {
      bucket.outLines.push({
        id: String(row.id),
        cylinderType: String(row.cylinder_type),
        cylinderSize: (row.cylinder_size as CylinderSizeCode) ?? 'B',
        quantity: Number(row.quantity ?? nums.length),
        pricePerCylinder: Number(row.price_per_cylinder ?? 0),
        cylinderNumbers: nums,
        lineTotal: Number(row.line_total ?? 0),
      });
    } else {
      bucket.inLines.push({
        id: String(row.id),
        cylinderType: String(row.cylinder_type),
        cylinderSize: (row.cylinder_size as CylinderSizeCode) ?? 'B',
        quantity: Number(row.quantity ?? nums.length),
        cylinderNumbers: nums,
      });
    }
  }

  const invoices: Invoice[] = (invoicesRes.data as Array<Record<string, unknown>>).map((inv) => {
    const id = String(inv.id);
    const items = itemsByInvoice.get(id) ?? { outLines: [], inLines: [] };
    return {
      id,
      billNumber: String(inv.bill_number),
      billDate: String(inv.bill_date).slice(0, 10),
      createdAt: String(inv.created_at),
      customerId: String(inv.customer_id),
      customerName: String(inv.customer_name),
      customerMobile: String(inv.customer_mobile ?? ''),
      customerAddress: String(inv.customer_address ?? ''),
      customerType: (inv.customer_type as Invoice['customerType']) ?? 'Domestic',
      outLines: items.outLines,
      inLines: items.inLines,
      allOutCylinderNumbers: items.outLines.flatMap((l) => l.cylinderNumbers),
      allInCylinderNumbers: items.inLines.flatMap((l) => l.cylinderNumbers),
      emptyBalances: Array.isArray(inv.empty_balances)
        ? (inv.empty_balances as EmptyBalanceLine[])
        : [],
      totalPreviousPendingEmpty: Number(inv.total_previous_pending_empty ?? 0),
      totalCurrentPendingEmpty: Number(inv.total_current_pending_empty ?? 0),
      subtotal: Number(inv.subtotal ?? 0),
      transportFee: Number(inv.transport_fee ?? 0),
      otherCharges: Number(inv.other_charges ?? 0),
      discount: Number(inv.discount ?? 0),
      gstEnabled: Boolean(inv.gst_enabled),
      gstRate: Number(inv.gst_rate ?? 0),
      gstMode: (inv.gst_mode as Invoice['gstMode']) ?? 'Intra-State (CGST + SGST)',
      cgstAmount: Number(inv.cgst_amount ?? 0),
      sgstAmount: Number(inv.sgst_amount ?? 0),
      igstAmount: Number(inv.igst_amount ?? 0),
      totalGstAmount: Number(inv.total_gst_amount ?? 0),
      grandTotal: Number(inv.grand_total ?? 0),
      amountPaid: Number(inv.amount_paid ?? 0),
      balanceDue: Number(inv.balance_due ?? 0),
      paymentMode: (inv.payment_mode as Invoice['paymentMode']) ?? 'Cash',
      paymentStatus: (inv.payment_status as Invoice['paymentStatus']) ?? 'Paid',
      status: (inv.status as Invoice['status']) ?? 'Posted',
      reversalOfBillNumber: inv.reversal_of_bill_number ? String(inv.reversal_of_bill_number) : undefined,
      reversedByBillNumber: inv.reversed_by_bill_number ? String(inv.reversed_by_bill_number) : undefined,
      reversalReason: inv.reversal_reason ? String(inv.reversal_reason) : undefined,
      notes: inv.notes ? String(inv.notes) : undefined,
      showAuthorizedSignature: Boolean(inv.show_authorized_signature),
      createdBy: String(inv.created_by ?? 'System'),
      isHistorical: Boolean(inv.is_historical),
      entrySource: inv.entry_source === 'HISTORICAL_MANUAL' ? 'HISTORICAL_MANUAL' : 'LIVE',
    };
  });

  const movements: CylinderMovement[] = (movementsRes.data as Array<Record<string, unknown>>).map((m) => ({
    id: String(m.id),
    date: String(m.movement_at).slice(0, 19),
    cylinderNumber: String(m.cylinder_number),
    cylinderType: String(m.cylinder_type),
    cylinderSize: (m.cylinder_size as CylinderSizeCode) ?? 'B',
    previousStatus: m.previous_status as CylinderMovement['previousStatus'],
    newStatus: m.new_status as CylinderStatus,
    movementType: m.movement_type as MovementType,
    referenceNumber: String(m.reference_number ?? ''),
    customerId: m.customer_id ? String(m.customer_id) : null,
    customerName: m.customer_name ? String(m.customer_name) : null,
    remarks: String(m.remarks ?? ''),
    createdBy: String(m.created_by ?? 'System'),
    isHistorical: Boolean(m.is_historical),
    entrySource: m.entry_source === 'HISTORICAL_MANUAL' ? 'HISTORICAL_MANUAL' : 'LIVE',
  }));

  const payments: PaymentRecord[] = (paymentsRes.data as Array<Record<string, unknown>>).map((p) => ({
    id: String(p.id),
    receiptNumber: String(p.receipt_number),
    invoiceId: String(p.invoice_id),
    billNumber: String(p.bill_number),
    customerId: String(p.customer_id),
    customerName: String(p.customer_name),
    paymentDate: String(p.payment_date).slice(0, 10),
    amount: Number(p.amount ?? 0),
    paymentMode: (p.payment_mode as PaymentRecordMode) ?? 'Cash',
    reference: String(p.reference ?? ''),
    notes: String(p.notes ?? ''),
    recordedBy: String(p.recorded_by ?? 'System'),
    reversed: Boolean(p.reversed),
    reversalReason: p.reversal_reason ? String(p.reversal_reason) : undefined,
    reversedAt: p.reversed_at ? String(p.reversed_at).slice(0, 19) : undefined,
    reversedBy: p.reversed_by ? String(p.reversed_by) : undefined,
    isHistorical: Boolean(p.is_historical),
    entrySource: p.entry_source === 'HISTORICAL_MANUAL' ? 'HISTORICAL_MANUAL' : 'LIVE',
  }));

  return {
    businessId: bizId,
    state: {
      customers,
      cylinders,
      movements,
      invoices,
      payments,
      settings,
      users,
      currentUserId: session.userId,
      backupHistory: [],
    },
  };
}

export async function createCustomerInCloud(
  businessId: string,
  customer: Customer
): Promise<CloudMutationResult<Customer>> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: getSupabaseConfigError() ?? 'Supabase not configured.' };
  const { error } = await client.from('customers').insert({
    id: customer.id,
    business_id: businessId,
    name: customer.name,
    mobile: customer.mobile,
    address: customer.address,
    type: customer.type || 'Domestic',
    registration_date: customer.registrationDate,
    notes: customer.notes,
    gst_number: customer.gstNumber ?? null,
    state: customer.state ?? null,
    archived: Boolean(customer.archived),
  });
  if (error) return { ok: false, error: formatSupabaseError(error, 'Failed to save customer.') };
  return { ok: true, data: customer };
}

export async function updateCustomerInCloud(
  businessId: string,
  customer: Customer
): Promise<CloudMutationResult<Customer>> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: getSupabaseConfigError() ?? 'Supabase not configured.' };
  const { error } = await client
    .from('customers')
    .update({
      name: customer.name,
      mobile: customer.mobile,
      address: customer.address,
      type: customer.type || 'Domestic',
      notes: customer.notes,
      gst_number: customer.gstNumber ?? null,
      state: customer.state ?? null,
      archived: Boolean(customer.archived),
      updated_at: new Date().toISOString(),
    })
    .eq('id', customer.id)
    .eq('business_id', businessId);
  if (error) return { ok: false, error: formatSupabaseError(error, 'Failed to update customer.') };
  return { ok: true, data: customer };
}

export async function deleteCustomerInCloud(
  businessId: string,
  customerId: string
): Promise<CloudMutationResult> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: getSupabaseConfigError() ?? 'Supabase not configured.' };
  const { error } = await client
    .from('customers')
    .delete()
    .eq('id', customerId)
    .eq('business_id', businessId);
  if (error) return { ok: false, error: formatSupabaseError(error, 'Failed to delete customer.') };
  return { ok: true };
}

export async function addCylinderInCloud(
  businessId: string,
  cylinder: Cylinder,
  movement: CylinderMovement
): Promise<CloudMutationResult<Cylinder>> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: getSupabaseConfigError() ?? 'Supabase not configured.' };

  const { error: cylErr } = await client.from('cylinders').insert({
    id: cylinder.id,
    business_id: businessId,
    cylinder_number: cylinder.cylinderNumber,
    type: cylinder.type,
    cylinder_size: cylinder.cylinderSize,
    status: cylinder.status,
    current_customer_id: cylinder.currentCustomerId,
    current_customer_name: cylinder.currentCustomerName,
    date_added: cylinder.dateAdded,
    last_movement_date: new Date().toISOString(),
    notes: cylinder.notes ?? '',
  });
  if (cylErr) return { ok: false, error: formatSupabaseError(cylErr, 'Failed to register cylinder.') };

  const { error: movErr } = await client.from('cylinder_movements').insert({
    id: movement.id,
    business_id: businessId,
    cylinder_number: movement.cylinderNumber,
    cylinder_type: movement.cylinderType,
    cylinder_size: movement.cylinderSize,
    previous_status: movement.previousStatus,
    new_status: movement.newStatus,
    movement_type: movement.movementType,
    reference_number: movement.referenceNumber,
    customer_id: movement.customerId,
    customer_name: movement.customerName,
    remarks: movement.remarks,
    created_by: movement.createdBy,
  });
  if (movErr) {
    return { ok: false, error: formatSupabaseError(movErr, 'Cylinder saved, but movement log failed.') };
  }
  return { ok: true, data: cylinder };
}

export async function updateCylinderInCloud(
  businessId: string,
  cylinder: Cylinder
): Promise<CloudMutationResult<Cylinder>> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: getSupabaseConfigError() ?? 'Supabase not configured.' };
  const { error } = await client
    .from('cylinders')
    .update({
      cylinder_number: cylinder.cylinderNumber,
      type: cylinder.type,
      cylinder_size: cylinder.cylinderSize,
      notes: cylinder.notes ?? '',
      updated_at: new Date().toISOString(),
    })
    .eq('id', cylinder.id)
    .eq('business_id', businessId);
  if (error) return { ok: false, error: formatSupabaseError(error, 'Failed to update cylinder.') };
  return { ok: true, data: cylinder };
}

export async function deleteCylinderInCloud(
  businessId: string,
  cylinderId: string
): Promise<CloudMutationResult> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: getSupabaseConfigError() ?? 'Supabase not configured.' };
  const { error } = await client
    .from('cylinders')
    .delete()
    .eq('id', cylinderId)
    .eq('business_id', businessId);
  if (error) return { ok: false, error: formatSupabaseError(error, 'Failed to delete cylinder.') };
  return { ok: true };
}

export async function addHistoricalCustomerRecordInCloud(
  draft: HistoricalCustomerRecordDraft & {
    generatedCustomerId?: string;
    subtotal: number;
    emptyBalances: EmptyBalanceLine[];
    totalPreviousPendingEmpty: number;
    totalCurrentPendingEmpty: number;
  }
): Promise<CloudMutationResult<{ customerId: string; invoiceId: string; billNumber: string }>> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: getSupabaseConfigError() ?? 'Supabase not configured.' };

  const { data, error } = await client.rpc('rpc_add_historical_customer_record', {
    p_payload: {
      customerId: draft.customerId ?? null,
      customer: draft.customer
        ? {
            id: draft.generatedCustomerId ?? undefined,
            name: draft.customer.name,
            mobile: draft.customer.mobile,
            address: draft.customer.address,
            type: draft.customer.type,
            registrationDate: draft.customer.registrationDate,
            notes: draft.customer.notes,
            state: draft.customer.state,
          }
        : null,
      billNumber: draft.billNumber ?? '',
      billDate: draft.billDate,
      outLines: draft.outLines,
      inLines: draft.inLines,
      subtotal: draft.subtotal,
      transportFee: draft.transportFee,
      otherCharges: 0,
      discount: draft.discount,
      gstEnabled: draft.gstEnabled,
      gstRate: draft.gstRate,
      gstMode: draft.gstMode,
      previousPayments: draft.previousPayments,
      notes: draft.notes ?? '',
      emptyBalances: draft.emptyBalances,
      totalPreviousPendingEmpty: draft.totalPreviousPendingEmpty,
      totalCurrentPendingEmpty: draft.totalCurrentPendingEmpty,
    },
  });

  if (error) {
    return {
      ok: false,
      error: formatSupabaseError(error, 'Failed to save historical customer record to Supabase.'),
    };
  }
  return {
    ok: true,
    data: data as { customerId: string; invoiceId: string; billNumber: string },
  };
}

export async function createInvoiceInCloud(
  draft: CreateInvoiceDraft & {
    idempotencyKey: string;
    emptyBalances: EmptyBalanceLine[];
    totalPreviousPendingEmpty: number;
    totalCurrentPendingEmpty: number;
  }
): Promise<CloudMutationResult<{ invoiceId: string; billNumber: string; duplicate: boolean }>> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: getSupabaseConfigError() ?? 'Supabase not configured.' };

  const { data, error } = await client.rpc('rpc_create_invoice', {
    p_payload: {
      idempotencyKey: draft.idempotencyKey,
      customerId: draft.customerId,
      billDate: draft.billDate,
      outLines: draft.outLines,
      inLines: draft.inLines,
      transportFee: draft.transportFee,
      otherCharges: draft.otherCharges,
      discount: draft.discount,
      gstEnabled: draft.gstEnabled,
      gstRate: draft.gstRate,
      gstMode: draft.gstMode,
      paymentMode: draft.paymentMode,
      amountPaid: draft.amountPaid,
      payFull: draft.paymentMode === 'Cash' || draft.paymentMode === 'UPI',
      notes: draft.notes ?? '',
      showAuthorizedSignature: Boolean(draft.showAuthorizedSignature),
      emptyBalances: draft.emptyBalances,
      totalPreviousPendingEmpty: draft.totalPreviousPendingEmpty,
      totalCurrentPendingEmpty: draft.totalCurrentPendingEmpty,
    },
  });

  if (error) {
    return { ok: false, error: formatSupabaseError(error, 'Failed to save invoice to Supabase.') };
  }
  return {
    ok: true,
    data: data as { invoiceId: string; billNumber: string; duplicate: boolean },
  };
}

export async function reverseInvoiceInCloud(
  invoiceId: string,
  reason: string
): Promise<CloudMutationResult> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: getSupabaseConfigError() ?? 'Supabase not configured.' };
  const { error } = await client.rpc('rpc_reverse_invoice', {
    p_invoice_id: invoiceId,
    p_reason: reason,
  });
  if (error) return { ok: false, error: formatSupabaseError(error, 'Failed to reverse invoice.') };
  return { ok: true };
}

export async function performStockMovementInCloud(input: {
  cylinderNumbers: string[];
  movementType: MovementType;
  newStatus: CylinderStatus;
  referenceNumber: string;
  remarks: string;
}): Promise<CloudMutationResult<{ updatedCount: number }>> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: getSupabaseConfigError() ?? 'Supabase not configured.' };
  const { data, error } = await client.rpc('rpc_perform_stock_movement', {
    p_cylinder_numbers: input.cylinderNumbers,
    p_movement_type: input.movementType,
    p_new_status: input.newStatus,
    p_reference_number: input.referenceNumber,
    p_remarks: input.remarks,
  });
  if (error) {
    return { ok: false, error: formatSupabaseError(error, 'Failed to update stock in Supabase.') };
  }
  return { ok: true, data: data as { updatedCount: number } };
}

export async function recordPaymentInCloud(input: {
  invoiceId: string;
  amount: number;
  paymentDate: string;
  paymentMode: PaymentRecordMode;
  reference: string;
  notes: string;
}): Promise<CloudMutationResult<{ paymentId: string; receiptNumber: string }>> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: getSupabaseConfigError() ?? 'Supabase not configured.' };
  const { data, error } = await client.rpc('rpc_record_payment', {
    p_invoice_id: input.invoiceId,
    p_amount: input.amount,
    p_payment_date: input.paymentDate,
    p_payment_mode: input.paymentMode,
    p_reference: input.reference,
    p_notes: input.notes,
  });
  if (error) return { ok: false, error: formatSupabaseError(error, 'Failed to record payment.') };
  return { ok: true, data: data as { paymentId: string; receiptNumber: string } };
}

export async function reversePaymentInCloud(
  paymentId: string,
  reason: string
): Promise<CloudMutationResult> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: getSupabaseConfigError() ?? 'Supabase not configured.' };
  const { error } = await client.rpc('rpc_reverse_payment', {
    p_payment_id: paymentId,
    p_reason: reason,
  });
  if (error) return { ok: false, error: formatSupabaseError(error, 'Failed to reverse payment.') };
  return { ok: true };
}

export async function saveSettingsInCloud(
  businessId: string,
  settings: AppSettings
): Promise<CloudMutationResult> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: getSupabaseConfigError() ?? 'Supabase not configured.' };

  const { error } = await client
    .from('business_settings')
    .update({
      company_name: settings.companyName,
      company_logo_url: settings.companyLogoUrl,
      company_tagline: settings.companyTagline,
      company_address: settings.companyAddress,
      contact_number: settings.contactNumber,
      email: settings.email,
      gstin: settings.gstin,
      state_name: settings.stateName,
      invoice_prefix: settings.invoicePrefix,
      invoice_format: settings.invoiceFormat,
      gst_default_enabled: settings.gstDefaultEnabled,
      default_gst_rate: settings.defaultGstRate,
      default_gst_mode: settings.defaultGstMode,
      default_transport_fee: settings.defaultTransportFee,
      low_stock_threshold: settings.lowStockThreshold,
      default_prices: settings.defaultPrices,
      updated_at: new Date().toISOString(),
    })
    .eq('business_id', businessId);

  if (error) return { ok: false, error: formatSupabaseError(error, 'Failed to save settings.') };

  // Sync cylinder types cleanly
  for (let i = 0; i < settings.cylinderTypes.length; i++) {
    const tName = settings.cylinderTypes[i] as CylinderType;
    await client.from('cylinder_types').upsert(
      {
        business_id: businessId,
        name: tName,
        active: true,
        sort_order: i + 1,
      },
      { onConflict: 'business_id,name' }
    );
  }

  return { ok: true };
}

export async function saveUserInCloud(
  businessId: string,
  user: AppUser
): Promise<CloudMutationResult> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: getSupabaseConfigError() ?? 'Supabase not configured.' };

  const { error } = await client.from('admin_users').upsert(
    {
      id: user.id,
      business_id: businessId,
      name: user.name.trim(),
      username: user.username.trim(),
      email: user.email.trim().toLowerCase(),
      phone: user.phone.trim(),
      role: user.role,
      active: user.active,
      permissions: user.permissions,
      updated_at: new Date().toISOString(),
    },
    { onConflict: 'id' }
  );

  if (error) return { ok: false, error: formatSupabaseError(error, 'Failed to save user.') };
  return { ok: true };
}

export async function importLegacyMigrationInCloud(
  payload: DatabaseState
): Promise<
  CloudMutationResult<{
    customersImported: number;
    cylindersImported: number;
    invoicesImported: number;
    paymentsImported: number;
    movementsImported: number;
  }>
> {
  const client = getSupabaseClient();
  if (!client) return { ok: false, error: getSupabaseConfigError() ?? 'Supabase not configured.' };

  const { data, error } = await client.rpc('rpc_import_local_migration', {
    p_payload: {
      customers: payload.customers,
      cylinders: payload.cylinders,
      invoices: payload.invoices,
      payments: payload.payments,
      movements: payload.movements,
    },
  });

  if (error) {
    return {
      ok: false,
      error: formatSupabaseError(error, 'Failed to migrate local records to Supabase.'),
    };
  }

  return {
    ok: true,
    data: data as {
      customersImported: number;
      cylindersImported: number;
      invoicesImported: number;
      paymentsImported: number;
      movementsImported: number;
    },
  };
}

export function subscribeToBusinessRealtime(
  businessId: string,
  onRemoteChange: () => void,
  onStatusChange?: (status: string) => void
): () => void {
  const client = getSupabaseClient();
  if (!client || !businessId) return () => {};

  const tables = [
    'business_settings',
    'admin_users',
    'cylinder_types',
    'customers',
    'cylinders',
    'invoices',
    'invoice_items',
    'cylinder_movements',
    'payments',
  ];

  let timer: number | undefined;
  const scheduleRefresh = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      onRemoteChange();
    }, 250);
  };

  let channel: RealtimeChannel = client.channel(`star-erp-sync-${businessId}`);
  for (const table of tables) {
    channel = channel.on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table,
        filter: `business_id=eq.${businessId}`,
      },
      () => {
        scheduleRefresh();
      }
    );
  }

  channel.subscribe((status) => {
    onStatusChange?.(status);
  });

  return () => {
    window.clearTimeout(timer);
    void client.removeChannel(channel);
  };
}
