-- ============================================================================
-- STAR ENTERPRISES Cylinder Billing & Inventory ERP — Supabase PostgreSQL Schema
-- Migration 001: Core Tables, Constraints, Indexes, RLS Policies & Realtime
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Businesses (Tenant isolation root)
CREATE TABLE IF NOT EXISTS public.businesses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 2. Business Settings
CREATE TABLE IF NOT EXISTS public.business_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL UNIQUE REFERENCES public.businesses(id) ON DELETE CASCADE,
  company_name text NOT NULL DEFAULT 'STAR ENTERPRISES',
  company_logo_url text NOT NULL DEFAULT '/star-enterprises-logo.jpg',
  company_tagline text NOT NULL DEFAULT 'Industrial & Medical Gas Cylinder Distribution',
  company_address text NOT NULL DEFAULT '',
  contact_number text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  gstin text NOT NULL DEFAULT '',
  state_name text NOT NULL DEFAULT 'Tamil Nadu',
  invoice_prefix text NOT NULL DEFAULT 'SE-2026',
  invoice_format text NOT NULL DEFAULT 'Standard A4' CHECK (invoice_format IN ('Standard A4', 'Compact Receipt')),
  gst_default_enabled boolean NOT NULL DEFAULT false,
  default_gst_rate numeric(5,2) NOT NULL DEFAULT 5.00 CHECK (default_gst_rate >= 0 AND default_gst_rate <= 28),
  default_gst_mode text NOT NULL DEFAULT 'Intra-State (CGST + SGST)' CHECK (default_gst_mode IN ('Intra-State (CGST + SGST)', 'Inter-State (IGST)')),
  default_transport_fee numeric(12,2) NOT NULL DEFAULT 0 CHECK (default_transport_fee >= 0),
  low_stock_threshold integer NOT NULL DEFAULT 5 CHECK (low_stock_threshold >= 0),
  default_prices jsonb NOT NULL DEFAULT '{}'::jsonb,
  admin_profile jsonb NOT NULL DEFAULT '{"name":"STAR ENTERPRISES","email":"","phone":""}'::jsonb,
  next_bill_seq integer NOT NULL DEFAULT 1,
  next_receipt_seq integer NOT NULL DEFAULT 1,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3. Admin Users & Staff Profiles (linked to Supabase auth.users)
CREATE TABLE IF NOT EXISTS public.admin_users (
  id text PRIMARY KEY,
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  auth_user_id uuid UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL,
  name text NOT NULL,
  username text NOT NULL,
  email text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  role text NOT NULL CHECK (role IN ('Admin', 'Staff')),
  active boolean NOT NULL DEFAULT true,
  permissions text[] NOT NULL DEFAULT '{}'::text[],
  last_login timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, username)
);

-- 4. Cylinder Types
CREATE TABLE IF NOT EXISTS public.cylinder_types (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, name)
);

-- 5. Cylinder Sizes (A-Small, B-Medium, D-Large)
CREATE TABLE IF NOT EXISTS public.cylinder_sizes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  code text NOT NULL CHECK (code IN ('A', 'B', 'D')),
  name text NOT NULL,
  label text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, code)
);

-- 6. Customers
CREATE TABLE IF NOT EXISTS public.customers (
  id text PRIMARY KEY,
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  name text NOT NULL,
  mobile text NOT NULL,
  address text NOT NULL DEFAULT '',
  type text NOT NULL CHECK (type IN ('Domestic', 'Commercial')),
  registration_date date NOT NULL DEFAULT CURRENT_DATE,
  notes text NOT NULL DEFAULT '',
  gst_number text,
  state text,
  archived boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, mobile)
);

-- 7. Cylinders (Manual engraved/printed cylinder numbers only)
CREATE TABLE IF NOT EXISTS public.cylinders (
  id text PRIMARY KEY,
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  cylinder_number text NOT NULL,
  type text NOT NULL,
  cylinder_size text NOT NULL CHECK (cylinder_size IN ('A', 'B', 'D')),
  status text NOT NULL CHECK (status IN (
    'Full – Available',
    'Full – Issued to Customer',
    'Empty – Returned',
    'Empty – Waiting for Refill',
    'Under Maintenance'
  )),
  current_customer_id text REFERENCES public.customers(id) ON DELETE RESTRICT,
  current_customer_name text,
  date_added date NOT NULL DEFAULT CURRENT_DATE,
  last_movement_date timestamptz NOT NULL DEFAULT now(),
  notes text NOT NULL DEFAULT '',
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, cylinder_number)
);

-- 8. Invoices
CREATE TABLE IF NOT EXISTS public.invoices (
  id text PRIMARY KEY,
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  bill_number text NOT NULL,
  idempotency_key text,
  bill_date date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  customer_id text NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
  customer_name text NOT NULL,
  customer_mobile text NOT NULL DEFAULT '',
  customer_address text NOT NULL DEFAULT '',
  customer_type text NOT NULL CHECK (customer_type IN ('Domestic', 'Commercial')),
  empty_balances jsonb NOT NULL DEFAULT '[]'::jsonb,
  total_previous_pending_empty integer NOT NULL DEFAULT 0,
  total_current_pending_empty integer NOT NULL DEFAULT 0,
  subtotal numeric(12,2) NOT NULL DEFAULT 0,
  transport_fee numeric(12,2) NOT NULL DEFAULT 0,
  other_charges numeric(12,2) NOT NULL DEFAULT 0,
  discount numeric(12,2) NOT NULL DEFAULT 0,
  gst_enabled boolean NOT NULL DEFAULT false,
  gst_rate numeric(5,2) NOT NULL DEFAULT 0,
  gst_mode text NOT NULL CHECK (gst_mode IN ('Intra-State (CGST + SGST)', 'Inter-State (IGST)')),
  cgst_amount numeric(12,2) NOT NULL DEFAULT 0,
  sgst_amount numeric(12,2) NOT NULL DEFAULT 0,
  igst_amount numeric(12,2) NOT NULL DEFAULT 0,
  total_gst_amount numeric(12,2) NOT NULL DEFAULT 0,
  grand_total numeric(12,2) NOT NULL DEFAULT 0,
  amount_paid numeric(12,2) NOT NULL DEFAULT 0,
  balance_due numeric(12,2) NOT NULL DEFAULT 0,
  payment_mode text NOT NULL CHECK (payment_mode IN ('Cash', 'UPI', 'Credit', 'Partial Payment')),
  payment_status text NOT NULL CHECK (payment_status IN ('Paid', 'Partially Paid', 'Unpaid / Credit')),
  status text NOT NULL DEFAULT 'Posted' CHECK (status IN ('Posted', 'Cancelled / Reversed')),
  reversal_of_bill_number text,
  reversed_by_bill_number text,
  reversal_reason text,
  notes text,
  created_by text NOT NULL,
  UNIQUE (business_id, bill_number),
  UNIQUE (business_id, idempotency_key)
);

-- 9. Invoice Items (OUT and IN lines)
CREATE TABLE IF NOT EXISTS public.invoice_items (
  id text PRIMARY KEY,
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  invoice_id text NOT NULL REFERENCES public.invoices(id) ON DELETE RESTRICT,
  direction text NOT NULL CHECK (direction IN ('OUT', 'IN')),
  cylinder_type text NOT NULL,
  cylinder_size text NOT NULL CHECK (cylinder_size IN ('A', 'B', 'D')),
  quantity integer NOT NULL CHECK (quantity > 0),
  price_per_cylinder numeric(12,2) NOT NULL DEFAULT 0,
  cylinder_numbers text[] NOT NULL DEFAULT '{}'::text[],
  line_total numeric(12,2) NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 10. Cylinder Movements (Immutable per-cylinder audit trail)
CREATE TABLE IF NOT EXISTS public.cylinder_movements (
  id text PRIMARY KEY,
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  movement_at timestamptz NOT NULL DEFAULT now(),
  cylinder_number text NOT NULL,
  cylinder_type text NOT NULL,
  cylinder_size text NOT NULL CHECK (cylinder_size IN ('A', 'B', 'D')),
  previous_status text NOT NULL,
  new_status text NOT NULL,
  movement_type text NOT NULL,
  reference_number text NOT NULL DEFAULT '',
  customer_id text REFERENCES public.customers(id) ON DELETE RESTRICT,
  customer_name text,
  remarks text NOT NULL DEFAULT '',
  created_by text NOT NULL
);

-- 11. Stock Movements (Summary inventory movement log)
CREATE TABLE IF NOT EXISTS public.stock_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  movement_at timestamptz NOT NULL DEFAULT now(),
  cylinder_number text NOT NULL,
  cylinder_type text NOT NULL,
  cylinder_size text NOT NULL CHECK (cylinder_size IN ('A', 'B', 'D')),
  movement_type text NOT NULL,
  quantity_delta integer NOT NULL DEFAULT 0,
  previous_status text NOT NULL,
  new_status text NOT NULL,
  reference_number text NOT NULL DEFAULT '',
  remarks text NOT NULL DEFAULT '',
  created_by text NOT NULL
);

-- 12. Payments
CREATE TABLE IF NOT EXISTS public.payments (
  id text PRIMARY KEY,
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  receipt_number text NOT NULL,
  invoice_id text NOT NULL REFERENCES public.invoices(id) ON DELETE RESTRICT,
  bill_number text NOT NULL,
  customer_id text NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
  customer_name text NOT NULL,
  payment_date date NOT NULL,
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  payment_mode text NOT NULL CHECK (payment_mode IN ('Cash', 'UPI', 'Bank Transfer', 'Reversal Adjustment')),
  reference text NOT NULL DEFAULT '',
  notes text NOT NULL DEFAULT '',
  recorded_by text NOT NULL,
  reversed boolean NOT NULL DEFAULT false,
  reversal_reason text,
  reversed_at timestamptz,
  reversed_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (business_id, receipt_number)
);

-- 13. Customer Ledger (Immutable financial + empty balance statement entries)
CREATE TABLE IF NOT EXISTS public.customer_ledger (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  customer_id text NOT NULL REFERENCES public.customers(id) ON DELETE RESTRICT,
  entry_date date NOT NULL,
  entry_type text NOT NULL CHECK (entry_type IN ('INVOICE', 'INVOICE_REVERSAL', 'PAYMENT', 'PAYMENT_REVERSAL')),
  reference_id text NOT NULL,
  bill_number text NOT NULL DEFAULT '',
  in_numbers text[] NOT NULL DEFAULT '{}'::text[],
  out_numbers text[] NOT NULL DEFAULT '{}'::text[],
  empty_pending_snapshot integer NOT NULL DEFAULT 0,
  debit_amount numeric(12,2) NOT NULL DEFAULT 0,
  credit_amount numeric(12,2) NOT NULL DEFAULT 0,
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 14. Audit Logs
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES public.businesses(id) ON DELETE CASCADE,
  actor_auth_user_id uuid,
  actor_name text NOT NULL,
  action text NOT NULL,
  entity_type text NOT NULL,
  entity_id text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- ============================================================================
-- Performance Indexes
-- ============================================================================
CREATE INDEX IF NOT EXISTS idx_admin_users_biz_auth ON public.admin_users(business_id, auth_user_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_admin_users_biz_email ON public.admin_users(business_id, lower(email)) WHERE email <> '';
CREATE INDEX IF NOT EXISTS idx_customers_biz_name ON public.customers(business_id, name);
CREATE INDEX IF NOT EXISTS idx_cylinders_biz_status ON public.cylinders(business_id, status);
CREATE INDEX IF NOT EXISTS idx_cylinders_biz_customer ON public.cylinders(business_id, current_customer_id);
CREATE INDEX IF NOT EXISTS idx_invoices_biz_date ON public.invoices(business_id, bill_date DESC);
CREATE INDEX IF NOT EXISTS idx_invoices_biz_customer ON public.invoices(business_id, customer_id);
CREATE INDEX IF NOT EXISTS idx_invoice_items_invoice ON public.invoice_items(invoice_id);
CREATE INDEX IF NOT EXISTS idx_cylinder_movements_biz_at ON public.cylinder_movements(business_id, movement_at DESC);
CREATE INDEX IF NOT EXISTS idx_payments_biz_invoice ON public.payments(business_id, invoice_id);
CREATE INDEX IF NOT EXISTS idx_customer_ledger_biz_cust ON public.customer_ledger(business_id, customer_id, entry_date DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_biz_at ON public.audit_logs(business_id, created_at DESC);

-- ============================================================================
-- Authorization Helper Functions (Server-Side RLS Enforcement)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.current_business_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT business_id
  FROM public.admin_users
  WHERE auth_user_id = auth.uid()
    AND active = true
  LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.is_current_business_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.admin_users
    WHERE auth_user_id = auth.uid()
      AND active = true
      AND role = 'Admin'
  );
$$;

CREATE OR REPLACE FUNCTION public.has_business_permission(p_perm text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.admin_users
    WHERE auth_user_id = auth.uid()
      AND active = true
      AND (role = 'Admin' OR p_perm = ANY(permissions))
  );
$$;

REVOKE ALL ON FUNCTION public.current_business_id() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_business_id() TO authenticated;

REVOKE ALL ON FUNCTION public.is_current_business_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_current_business_admin() TO authenticated;

REVOKE ALL ON FUNCTION public.has_business_permission(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_business_permission(text) TO authenticated;

-- ============================================================================
-- Enable Row Level Security (RLS) on All Tables
-- ============================================================================
ALTER TABLE public.businesses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.business_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cylinder_types ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cylinder_sizes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cylinders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invoice_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cylinder_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_movements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

-- Businesses: member can read their business
DROP POLICY IF EXISTS businesses_select ON public.businesses;
CREATE POLICY businesses_select ON public.businesses
  FOR SELECT TO authenticated
  USING (id = public.current_business_id());

-- Business Settings: members can read, only Admin can update
DROP POLICY IF EXISTS settings_select ON public.business_settings;
CREATE POLICY settings_select ON public.business_settings
  FOR SELECT TO authenticated
  USING (business_id = public.current_business_id());

DROP POLICY IF EXISTS settings_update_admin ON public.business_settings;
CREATE POLICY settings_update_admin ON public.business_settings
  FOR UPDATE TO authenticated
  USING (business_id = public.current_business_id() AND public.is_current_business_admin())
  WITH CHECK (business_id = public.current_business_id() AND public.is_current_business_admin());

-- Admin Users / Profiles: same-business read, Admin-only insert/update
DROP POLICY IF EXISTS admin_users_select ON public.admin_users;
CREATE POLICY admin_users_select ON public.admin_users
  FOR SELECT TO authenticated
  USING (business_id = public.current_business_id());

DROP POLICY IF EXISTS admin_users_insert_admin ON public.admin_users;
CREATE POLICY admin_users_insert_admin ON public.admin_users
  FOR INSERT TO authenticated
  WITH CHECK (business_id = public.current_business_id() AND public.is_current_business_admin());

DROP POLICY IF EXISTS admin_users_update_admin ON public.admin_users;
CREATE POLICY admin_users_update_admin ON public.admin_users
  FOR UPDATE TO authenticated
  USING (business_id = public.current_business_id() AND public.is_current_business_admin())
  WITH CHECK (business_id = public.current_business_id() AND public.is_current_business_admin());

-- Cylinder Types & Sizes: same-business read, Admin write
DROP POLICY IF EXISTS cylinder_types_select ON public.cylinder_types;
CREATE POLICY cylinder_types_select ON public.cylinder_types
  FOR SELECT TO authenticated
  USING (business_id = public.current_business_id());

DROP POLICY IF EXISTS cylinder_types_admin_write ON public.cylinder_types;
CREATE POLICY cylinder_types_admin_write ON public.cylinder_types
  FOR ALL TO authenticated
  USING (business_id = public.current_business_id() AND public.is_current_business_admin())
  WITH CHECK (business_id = public.current_business_id() AND public.is_current_business_admin());

DROP POLICY IF EXISTS cylinder_sizes_select ON public.cylinder_sizes;
CREATE POLICY cylinder_sizes_select ON public.cylinder_sizes
  FOR SELECT TO authenticated
  USING (business_id = public.current_business_id());

DROP POLICY IF EXISTS cylinder_sizes_admin_write ON public.cylinder_sizes;
CREATE POLICY cylinder_sizes_admin_write ON public.cylinder_sizes
  FOR ALL TO authenticated
  USING (business_id = public.current_business_id() AND public.is_current_business_admin())
  WITH CHECK (business_id = public.current_business_id() AND public.is_current_business_admin());

-- Customers: authorized business users read/insert/update, Admin-only delete
DROP POLICY IF EXISTS customers_select ON public.customers;
CREATE POLICY customers_select ON public.customers
  FOR SELECT TO authenticated
  USING (business_id = public.current_business_id());

DROP POLICY IF EXISTS customers_insert ON public.customers;
CREATE POLICY customers_insert ON public.customers
  FOR INSERT TO authenticated
  WITH CHECK (business_id = public.current_business_id() AND public.has_business_permission('customers'));

DROP POLICY IF EXISTS customers_update ON public.customers;
CREATE POLICY customers_update ON public.customers
  FOR UPDATE TO authenticated
  USING (business_id = public.current_business_id() AND public.has_business_permission('customers'))
  WITH CHECK (business_id = public.current_business_id() AND public.has_business_permission('customers'));

DROP POLICY IF EXISTS customers_delete_admin ON public.customers;
CREATE POLICY customers_delete_admin ON public.customers
  FOR DELETE TO authenticated
  USING (business_id = public.current_business_id() AND public.is_current_business_admin());

-- Cylinders: authorized business users read/insert/update, Admin-only delete
DROP POLICY IF EXISTS cylinders_select ON public.cylinders;
CREATE POLICY cylinders_select ON public.cylinders
  FOR SELECT TO authenticated
  USING (business_id = public.current_business_id());

DROP POLICY IF EXISTS cylinders_insert ON public.cylinders;
CREATE POLICY cylinders_insert ON public.cylinders
  FOR INSERT TO authenticated
  WITH CHECK (business_id = public.current_business_id() AND (public.has_business_permission('stock') OR public.has_business_permission('cylinders')));

DROP POLICY IF EXISTS cylinders_update ON public.cylinders;
CREATE POLICY cylinders_update ON public.cylinders
  FOR UPDATE TO authenticated
  USING (business_id = public.current_business_id() AND (public.has_business_permission('stock') OR public.has_business_permission('billing')))
  WITH CHECK (business_id = public.current_business_id());

DROP POLICY IF EXISTS cylinders_delete_admin ON public.cylinders;
CREATE POLICY cylinders_delete_admin ON public.cylinders
  FOR DELETE TO authenticated
  USING (business_id = public.current_business_id() AND public.is_current_business_admin());

-- Invoices, Invoice Items, Movements, Payments, Ledger, Audit Logs:
-- Read scoped strictly to business_id. Direct client DELETE blocked; mutations run through atomic RPCs.
DROP POLICY IF EXISTS invoices_select ON public.invoices;
CREATE POLICY invoices_select ON public.invoices
  FOR SELECT TO authenticated
  USING (business_id = public.current_business_id());

DROP POLICY IF EXISTS invoice_items_select ON public.invoice_items;
CREATE POLICY invoice_items_select ON public.invoice_items
  FOR SELECT TO authenticated
  USING (business_id = public.current_business_id());

DROP POLICY IF EXISTS cylinder_movements_select ON public.cylinder_movements;
CREATE POLICY cylinder_movements_select ON public.cylinder_movements
  FOR SELECT TO authenticated
  USING (business_id = public.current_business_id());

DROP POLICY IF EXISTS stock_movements_select ON public.stock_movements;
CREATE POLICY stock_movements_select ON public.stock_movements
  FOR SELECT TO authenticated
  USING (business_id = public.current_business_id());

DROP POLICY IF EXISTS payments_select ON public.payments;
CREATE POLICY payments_select ON public.payments
  FOR SELECT TO authenticated
  USING (business_id = public.current_business_id());

DROP POLICY IF EXISTS customer_ledger_select ON public.customer_ledger;
CREATE POLICY customer_ledger_select ON public.customer_ledger
  FOR SELECT TO authenticated
  USING (business_id = public.current_business_id());

DROP POLICY IF EXISTS audit_logs_select ON public.audit_logs;
CREATE POLICY audit_logs_select ON public.audit_logs
  FOR SELECT TO authenticated
  USING (business_id = public.current_business_id() AND public.is_current_business_admin());

-- ============================================================================
-- Enable Supabase Realtime Publication for Multi-Device Sync
-- ============================================================================
DO $$
DECLARE
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'business_settings',
    'admin_users',
    'cylinder_types',
    'cylinder_sizes',
    'customers',
    'cylinders',
    'invoices',
    'invoice_items',
    'cylinder_movements',
    'stock_movements',
    'payments',
    'customer_ledger'
  ]
  LOOP
    BEGIN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', t);
    EXCEPTION WHEN duplicate_object THEN
      NULL;
    END;
  END LOOP;
END $$;
