-- ============================================================================
-- STAR ENTERPRISES Cylinder Billing & Inventory ERP
-- Migration 003: Historical Customer Records RPC & Configurable 18% GST Default
-- Safe & Additive: Does NOT drop, truncate, or overwrite existing records.
-- ============================================================================

-- 1. Set default GST rate to 18% for newly created businesses and allow custom rates (0-100%)
ALTER TABLE public.business_settings
  ALTER COLUMN default_gst_rate SET DEFAULT 18.00;

DO $$
DECLARE
  v_con text;
BEGIN
  SELECT c.conname INTO v_con
  FROM pg_constraint c
  JOIN pg_class t ON c.conrelid = t.oid
  WHERE t.relname = 'business_settings'
    AND c.contype = 'c'
    AND pg_get_constraintdef(c.oid) ILIKE '%default_gst_rate%';
  IF v_con IS NOT NULL THEN
    EXECUTE format('ALTER TABLE public.business_settings DROP CONSTRAINT %I', v_con);
  END IF;
END $$;

ALTER TABLE public.business_settings
  ADD CONSTRAINT business_settings_default_gst_rate_check
  CHECK (default_gst_rate >= 0 AND default_gst_rate <= 100);

-- 2. Tag historical manual entries separately from live daily billing transactions
ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS is_historical boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS entry_source text NOT NULL DEFAULT 'LIVE'
    CHECK (entry_source IN ('LIVE', 'HISTORICAL_MANUAL'));

ALTER TABLE public.payments
  ADD COLUMN IF NOT EXISTS is_historical boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS entry_source text NOT NULL DEFAULT 'LIVE'
    CHECK (entry_source IN ('LIVE', 'HISTORICAL_MANUAL'));

ALTER TABLE public.cylinder_movements
  ADD COLUMN IF NOT EXISTS is_historical boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS entry_source text NOT NULL DEFAULT 'LIVE'
    CHECK (entry_source IN ('LIVE', 'HISTORICAL_MANUAL'));

ALTER TABLE public.stock_movements
  ADD COLUMN IF NOT EXISTS is_historical boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS entry_source text NOT NULL DEFAULT 'LIVE'
    CHECK (entry_source IN ('LIVE', 'HISTORICAL_MANUAL'));

ALTER TABLE public.customer_ledger
  ADD COLUMN IF NOT EXISTS is_historical boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS entry_source text NOT NULL DEFAULT 'LIVE'
    CHECK (entry_source IN ('LIVE', 'HISTORICAL_MANUAL'));

-- Allow 0 quantity line items only when a historical summary line has no cylinders, or keep qty > 0
CREATE INDEX IF NOT EXISTS idx_invoices_biz_historical ON public.invoices(business_id, is_historical, bill_date DESC);

-- 3. Update bootstrap default settings for future new businesses to 18% GST
CREATE OR REPLACE FUNCTION public.rpc_add_historical_customer_record(p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_biz_id uuid := public.current_business_id();
  v_actor public.admin_users%ROWTYPE;
  v_customer_id text := NULLIF(trim(p_payload->>'customerId'), '');
  v_cust_payload jsonb := COALESCE(p_payload->'customer', '{}'::jsonb);
  v_customer public.customers%ROWTYPE;
  v_cust_name text;
  v_cust_mobile text;
  v_cust_address text;
  v_cust_type text;
  v_cust_reg_date date;
  v_cust_notes text;
  v_invoice_id text;
  v_bill_number text;
  v_bill_date date := COALESCE((p_payload->>'billDate')::date, CURRENT_DATE);
  v_subtotal numeric(12,2) := GREATEST(0, COALESCE((p_payload->>'subtotal')::numeric, 0));
  v_transport numeric(12,2) := GREATEST(0, COALESCE((p_payload->>'transportFee')::numeric, 0));
  v_other numeric(12,2) := GREATEST(0, COALESCE((p_payload->>'otherCharges')::numeric, 0));
  v_discount numeric(12,2) := GREATEST(0, COALESCE((p_payload->>'discount')::numeric, 0));
  v_gst_enabled boolean := COALESCE((p_payload->>'gstEnabled')::boolean, false);
  v_gst_rate numeric(5,2) := GREATEST(0, LEAST(100, COALESCE((p_payload->>'gstRate')::numeric, 0)));
  v_gst_mode text := COALESCE(p_payload->>'gstMode', 'Intra-State (CGST + SGST)');
  v_taxable numeric(12,2);
  v_total_gst numeric(12,2) := 0;
  v_cgst numeric(12,2) := 0;
  v_sgst numeric(12,2) := 0;
  v_igst numeric(12,2) := 0;
  v_grand_total numeric(12,2);
  v_out_lines jsonb := COALESCE(p_payload->'outLines', '[]'::jsonb);
  v_in_lines jsonb := COALESCE(p_payload->'inLines', '[]'::jsonb);
  v_prev_payments jsonb := COALESCE(p_payload->'previousPayments', '[]'::jsonb);
  v_line jsonb;
  v_pay jsonb;
  v_num text;
  v_cyl public.cylinders%ROWTYPE;
  v_all_out text[] := '{}'::text[];
  v_all_in text[] := '{}'::text[];
  v_qty integer;
  v_price numeric(12,2);
  v_line_total numeric(12,2);
  v_out_computed_subtotal numeric(12,2) := 0;
  v_total_paid numeric(12,2) := 0;
  v_balance_due numeric(12,2);
  v_payment_mode text;
  v_payment_status text;
  v_pay_id text;
  v_receipt text;
  v_pay_amt numeric(12,2);
  v_pay_date date;
  v_pay_mode text;
  v_prev_empty integer := GREATEST(0, COALESCE((p_payload->>'totalPreviousPendingEmpty')::integer, 0));
  v_curr_empty integer := GREATEST(0, COALESCE((p_payload->>'totalCurrentPendingEmpty')::integer, 0));
  v_empty_balances jsonb := COALESCE(p_payload->'emptyBalances', '[]'::jsonb);
  v_out_qty_sum integer := 0;
  v_in_qty_sum integer := 0;
  v_suffix text := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 5));
BEGIN
  IF v_biz_id IS NULL OR NOT public.has_business_permission('customers') THEN
    RAISE EXCEPTION 'Unauthorized: customer management permission required.';
  END IF;

  SELECT * INTO v_actor FROM public.admin_users WHERE auth_user_id = auth.uid() AND business_id = v_biz_id LIMIT 1;

  -- Resolve or create customer safely (never silently overwrite an existing customer)
  IF v_customer_id IS NOT NULL THEN
    SELECT * INTO v_customer FROM public.customers WHERE id = v_customer_id AND business_id = v_biz_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Selected customer not found.';
    END IF;
  ELSE
    v_cust_name := trim(COALESCE(v_cust_payload->>'name', ''));
    v_cust_mobile := regexp_replace(COALESCE(v_cust_payload->>'mobile', ''), '\D', '', 'g');
    IF length(v_cust_mobile) = 12 AND left(v_cust_mobile, 2) = '91' THEN
      v_cust_mobile := substr(v_cust_mobile, 3);
    END IF;
    v_cust_address := trim(COALESCE(v_cust_payload->>'address', ''));
    v_cust_type := COALESCE(NULLIF(v_cust_payload->>'type', ''), 'Domestic');
    v_cust_reg_date := COALESCE((v_cust_payload->>'registrationDate')::date, v_bill_date);
    v_cust_notes := trim(COALESCE(v_cust_payload->>'notes', ''));

    IF v_cust_name = '' OR length(v_cust_mobile) < 10 THEN
      RAISE EXCEPTION 'Customer name and valid 10-digit mobile number are required.';
    END IF;

    SELECT * INTO v_customer FROM public.customers WHERE business_id = v_biz_id AND mobile = v_cust_mobile;
    IF FOUND THEN
      RAISE EXCEPTION 'Customer with mobile % already exists (% — %). Select the existing customer instead.', v_cust_mobile, v_customer.name, v_customer.id;
    END IF;

    v_customer_id := COALESCE(NULLIF(trim(v_cust_payload->>'id'), ''), 'CUST-' || v_suffix);
    INSERT INTO public.customers (
      id, business_id, name, mobile, address, type, registration_date, notes, gst_number, state, archived
    ) VALUES (
      v_customer_id, v_biz_id, v_cust_name, v_cust_mobile, v_cust_address, v_cust_type,
      v_cust_reg_date,
      CASE WHEN v_cust_notes = '' THEN 'Manually entered historical customer' ELSE v_cust_notes END,
      NULLIF(trim(v_cust_payload->>'gstNumber'), ''),
      NULLIF(trim(v_cust_payload->>'state'), ''),
      false
    )
    RETURNING * INTO v_customer;
  END IF;

  -- Sum OUT line values if provided
  FOR v_line IN SELECT * FROM jsonb_array_elements(v_out_lines) LOOP
    v_qty := GREATEST(0, COALESCE((v_line->>'quantity')::integer, jsonb_array_length(COALESCE(v_line->'cylinderNumbers', '[]'::jsonb))));
    v_price := GREATEST(0, COALESCE((v_line->>'pricePerCylinder')::numeric, 0));
    v_out_qty_sum := v_out_qty_sum + v_qty;
    v_out_computed_subtotal := v_out_computed_subtotal + round(v_qty * v_price, 2);
  END LOOP;

  FOR v_line IN SELECT * FROM jsonb_array_elements(v_in_lines) LOOP
    v_qty := GREATEST(0, COALESCE((v_line->>'quantity')::integer, jsonb_array_length(COALESCE(v_line->'cylinderNumbers', '[]'::jsonb))));
    v_in_qty_sum := v_in_qty_sum + v_qty;
  END LOOP;

  IF v_subtotal = 0 AND v_out_computed_subtotal > 0 THEN
    v_subtotal := v_out_computed_subtotal;
  END IF;

  v_taxable := GREATEST(0, v_subtotal + v_transport + v_other - v_discount);
  IF v_gst_enabled AND v_gst_rate > 0 THEN
    v_total_gst := round((v_taxable * v_gst_rate) / 100.0, 2);
    IF v_gst_mode = 'Inter-State (IGST)' THEN
      v_igst := v_total_gst;
    ELSE
      v_cgst := round(v_total_gst / 2.0, 2);
      v_sgst := round(v_total_gst - v_cgst, 2);
    END IF;
  END IF;

  v_grand_total := round(v_taxable + v_total_gst, 2);

  -- Calculate total historical payments
  FOR v_pay IN SELECT * FROM jsonb_array_elements(v_prev_payments) LOOP
    v_pay_amt := GREATEST(0, COALESCE((v_pay->>'amount')::numeric, 0));
    v_total_paid := v_total_paid + v_pay_amt;
  END LOOP;

  v_total_paid := LEAST(v_grand_total, round(v_total_paid, 2));
  v_balance_due := GREATEST(0, round(v_grand_total - v_total_paid, 2));

  IF v_balance_due = 0 THEN
    v_payment_status := 'Paid';
    v_payment_mode := CASE WHEN v_total_paid > 0 THEN 'Cash' ELSE 'Credit' END;
  ELSIF v_total_paid > 0 THEN
    v_payment_status := 'Partially Paid';
    v_payment_mode := 'Partial Payment';
  ELSE
    v_payment_status := 'Unpaid / Credit';
    v_payment_mode := 'Credit';
  END IF;

  v_invoice_id := COALESCE(NULLIF(trim(p_payload->>'invoiceId'), ''), 'HIST-INV-' || to_char(now(), 'YYYYMMDDHH24MISSMS') || '-' || v_suffix);
  v_bill_number := COALESCE(NULLIF(upper(trim(p_payload->>'billNumber')), ''), 'HIST-' || to_char(v_bill_date, 'YYYYMMDD') || '-' || v_suffix);

  IF v_curr_empty = 0 AND (v_prev_empty > 0 OR v_out_qty_sum > 0 OR v_in_qty_sum > 0) THEN
    v_curr_empty := GREATEST(0, v_prev_empty + v_out_qty_sum - v_in_qty_sum);
  END IF;

  INSERT INTO public.invoices (
    id, business_id, bill_number, bill_date, customer_id,
    customer_name, customer_mobile, customer_address, customer_type,
    empty_balances, total_previous_pending_empty, total_current_pending_empty,
    subtotal, transport_fee, other_charges, discount,
    gst_enabled, gst_rate, gst_mode, cgst_amount, sgst_amount, igst_amount, total_gst_amount,
    grand_total, amount_paid, balance_due, payment_mode, payment_status, status, notes, created_by,
    is_historical, entry_source
  ) VALUES (
    v_invoice_id, v_biz_id, v_bill_number, v_bill_date, v_customer.id,
    v_customer.name, v_customer.mobile, v_customer.address, v_customer.type,
    v_empty_balances, v_prev_empty, v_curr_empty,
    v_subtotal, v_transport, v_other, v_discount,
    v_gst_enabled, v_gst_rate, v_gst_mode, v_cgst, v_sgst, v_igst, v_total_gst,
    v_grand_total, v_total_paid, v_balance_due, v_payment_mode, v_payment_status, 'Posted',
    COALESCE(NULLIF(trim(p_payload->>'notes'), ''), 'Manually entered historical record'),
    COALESCE(v_actor.name, 'Admin'),
    true, 'HISTORICAL_MANUAL'
  );

  -- Process historical OUT lines and optional manual cylinder serial numbers
  FOR v_line IN SELECT * FROM jsonb_array_elements(v_out_lines) LOOP
    v_qty := GREATEST(1, COALESCE((v_line->>'quantity')::integer, jsonb_array_length(COALESCE(v_line->'cylinderNumbers', '[]'::jsonb))));
    v_price := GREATEST(0, COALESCE((v_line->>'pricePerCylinder')::numeric, 0));
    v_line_total := round(v_qty * v_price, 2);

    INSERT INTO public.invoice_items (
      id, business_id, invoice_id, direction, cylinder_type, cylinder_size, quantity, price_per_cylinder, cylinder_numbers, line_total
    ) VALUES (
      'HIST-OUT-' || gen_random_uuid()::text, v_biz_id, v_invoice_id, 'OUT',
      v_line->>'cylinderType', v_line->>'cylinderSize', v_qty, v_price,
      ARRAY(SELECT upper(trim(x)) FROM jsonb_array_elements_text(COALESCE(v_line->'cylinderNumbers', '[]'::jsonb)) x),
      v_line_total
    );

    FOR v_num IN SELECT upper(trim(x)) FROM jsonb_array_elements_text(COALESCE(v_line->'cylinderNumbers', '[]'::jsonb)) x LOOP
      IF v_num = '' THEN CONTINUE; END IF;
      v_all_out := array_append(v_all_out, v_num);
      SELECT * INTO v_cyl FROM public.cylinders WHERE business_id = v_biz_id AND upper(cylinder_number) = v_num FOR UPDATE;
      IF FOUND THEN
        RAISE EXCEPTION 'Duplicate cylinder number: % already exists in inventory (% — %). Existing cylinders are never overwritten silently.', v_cyl.cylinder_number, v_cyl.type, v_cyl.status;
      END IF;
      INSERT INTO public.cylinders (
        id, business_id, cylinder_number, type, cylinder_size, status,
        current_customer_id, current_customer_name, date_added, last_movement_date, notes
      ) VALUES (
        'CYL-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
        v_biz_id, v_num, v_line->>'cylinderType', v_line->>'cylinderSize',
        'Full – Issued to Customer', v_customer.id, v_customer.name,
        v_bill_date, v_bill_date::timestamptz, 'Historical OUT entry (' || v_bill_number || ')'
      );

      INSERT INTO public.cylinder_movements (
        id, business_id, movement_at, cylinder_number, cylinder_type, cylinder_size, previous_status, new_status,
        movement_type, reference_number, customer_id, customer_name, remarks, created_by, is_historical, entry_source
      ) VALUES (
        'MOV-' || gen_random_uuid()::text, v_biz_id, v_bill_date::timestamptz, v_num,
        v_line->>'cylinderType', v_line->>'cylinderSize', 'Full – Available', 'Full – Issued to Customer',
        'Invoice Issue (Full OUT)', v_bill_number, v_customer.id, v_customer.name,
        'Historical manual OUT entry', COALESCE(v_actor.name, 'Admin'), true, 'HISTORICAL_MANUAL'
      );
    END LOOP;
  END LOOP;

  -- Process historical IN lines and optional manual cylinder serial numbers
  FOR v_line IN SELECT * FROM jsonb_array_elements(v_in_lines) LOOP
    v_qty := GREATEST(1, COALESCE((v_line->>'quantity')::integer, jsonb_array_length(COALESCE(v_line->'cylinderNumbers', '[]'::jsonb))));

    INSERT INTO public.invoice_items (
      id, business_id, invoice_id, direction, cylinder_type, cylinder_size, quantity, price_per_cylinder, cylinder_numbers, line_total
    ) VALUES (
      'HIST-IN-' || gen_random_uuid()::text, v_biz_id, v_invoice_id, 'IN',
      v_line->>'cylinderType', v_line->>'cylinderSize', v_qty, 0,
      ARRAY(SELECT upper(trim(x)) FROM jsonb_array_elements_text(COALESCE(v_line->'cylinderNumbers', '[]'::jsonb)) x),
      0
    );

    FOR v_num IN SELECT upper(trim(x)) FROM jsonb_array_elements_text(COALESCE(v_line->'cylinderNumbers', '[]'::jsonb)) x LOOP
      IF v_num = '' THEN CONTINUE; END IF;
      v_all_in := array_append(v_all_in, v_num);
      SELECT * INTO v_cyl FROM public.cylinders WHERE business_id = v_biz_id AND upper(cylinder_number) = v_num FOR UPDATE;
      IF FOUND THEN
        IF v_cyl.current_customer_id IS DISTINCT FROM v_customer.id THEN
          RAISE EXCEPTION 'Cylinder % already exists with status "%" and is not issued to customer %.', v_cyl.cylinder_number, v_cyl.status, v_customer.name;
        END IF;
        UPDATE public.cylinders
        SET status = 'Empty – Returned',
            current_customer_id = NULL,
            current_customer_name = NULL,
            last_movement_date = v_bill_date::timestamptz,
            version = version + 1,
            updated_at = now()
        WHERE id = v_cyl.id;
      ELSE
        INSERT INTO public.cylinders (
          id, business_id, cylinder_number, type, cylinder_size, status,
          current_customer_id, current_customer_name, date_added, last_movement_date, notes
        ) VALUES (
          'CYL-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
          v_biz_id, v_num, v_line->>'cylinderType', v_line->>'cylinderSize',
          'Empty – Returned', NULL, NULL,
          v_bill_date, v_bill_date::timestamptz, 'Historical IN return (' || v_bill_number || ')'
        );
      END IF;

      INSERT INTO public.cylinder_movements (
        id, business_id, movement_at, cylinder_number, cylinder_type, cylinder_size, previous_status, new_status,
        movement_type, reference_number, customer_id, customer_name, remarks, created_by, is_historical, entry_source
      ) VALUES (
        'MOV-' || gen_random_uuid()::text, v_biz_id, v_bill_date::timestamptz, v_num,
        v_line->>'cylinderType', v_line->>'cylinderSize', 'Full – Issued to Customer', 'Empty – Returned',
        'Invoice Return (Empty IN)', v_bill_number, v_customer.id, v_customer.name,
        'Historical manual IN return', COALESCE(v_actor.name, 'Admin'), true, 'HISTORICAL_MANUAL'
      );
    END LOOP;
  END LOOP;

  -- Record historical payments
  FOR v_pay IN SELECT * FROM jsonb_array_elements(v_prev_payments) LOOP
    v_pay_amt := round(COALESCE((v_pay->>'amount')::numeric, 0), 2);
    IF v_pay_amt <= 0 THEN CONTINUE; END IF;
    v_pay_date := COALESCE((v_pay->>'paymentDate')::date, v_bill_date);
    v_pay_mode := COALESCE(NULLIF(v_pay->>'paymentMode', ''), 'Cash');
    v_pay_id := 'HIST-PAY-' || gen_random_uuid()::text;
    v_receipt := COALESCE(NULLIF(upper(trim(v_pay->>'receiptNumber')), ''), 'HIST-RCPT-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 5)));

    INSERT INTO public.payments (
      id, business_id, receipt_number, invoice_id, bill_number, customer_id, customer_name,
      payment_date, amount, payment_mode, reference, notes, recorded_by, is_historical, entry_source
    ) VALUES (
      v_pay_id, v_biz_id, v_receipt, v_invoice_id, v_bill_number, v_customer.id, v_customer.name,
      v_pay_date, v_pay_amt, v_pay_mode,
      COALESCE(v_pay->>'reference', v_bill_number),
      COALESCE(NULLIF(trim(v_pay->>'notes'), ''), 'Historical manual payment entry'),
      COALESCE(v_actor.name, 'Admin'), true, 'HISTORICAL_MANUAL'
    );
  END LOOP;

  INSERT INTO public.customer_ledger (
    business_id, customer_id, entry_date, entry_type, reference_id, bill_number,
    in_numbers, out_numbers, empty_pending_snapshot, debit_amount, credit_amount, notes, is_historical, entry_source
  ) VALUES (
    v_biz_id, v_customer.id, v_bill_date, 'INVOICE', v_invoice_id, v_bill_number,
    v_all_in, v_all_out, v_curr_empty, v_grand_total, v_total_paid,
    'Historical manual entry: ' || v_bill_number, true, 'HISTORICAL_MANUAL'
  );

  INSERT INTO public.audit_logs (
    business_id, actor_auth_user_id, actor_name, action, entity_type, entity_id, details
  ) VALUES (
    v_biz_id, auth.uid(), COALESCE(v_actor.name, 'Admin'), 'ADD_HISTORICAL_CUSTOMER_RECORD', 'customer', v_customer.id,
    jsonb_build_object(
      'customerId', v_customer.id,
      'billNumber', v_bill_number,
      'billDate', v_bill_date,
      'grandTotal', v_grand_total,
      'totalPaid', v_total_paid,
      'balanceDue', v_balance_due,
      'pendingEmpty', v_curr_empty
    )
  );

  RETURN jsonb_build_object(
    'ok', true,
    'customerId', v_customer.id,
    'invoiceId', v_invoice_id,
    'billNumber', v_bill_number
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_add_historical_customer_record(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_add_historical_customer_record(jsonb) TO authenticated;
