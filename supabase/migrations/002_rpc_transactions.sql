-- ============================================================================
-- STAR ENTERPRISES Cylinder Billing & Inventory ERP — Atomic RPC Functions
-- Migration 002: Transaction-Safe Billing, Stock, Payments, Admin & Migration
-- ============================================================================

-- 1. Resolve active business member email (authenticated + same-business only; never callable by anon)
CREATE OR REPLACE FUNCTION public.rpc_resolve_login_email(p_identifier text)
RETURNS text
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT email
  FROM public.admin_users
  WHERE auth.uid() IS NOT NULL
    AND business_id = public.current_business_id()
    AND active = true
    AND (
      lower(username) = lower(trim(p_identifier))
      OR lower(email) = lower(trim(p_identifier))
    )
    AND email <> ''
  LIMIT 1;
$$;

-- 2. Bootstrap or attach authenticated user to STAR ENTERPRISES business
CREATE OR REPLACE FUNCTION public.rpc_bootstrap_business(
  p_company_name text DEFAULT 'STAR ENTERPRISES',
  p_admin_name text DEFAULT 'STAR ENTERPRISES',
  p_username text DEFAULT 'STAR ENTERPRISES'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email text;
  v_email_confirmed_at timestamptz;
  v_app_meta jsonb;
  v_confirmed_count integer := 0;
  v_biz_id uuid;
  v_profile public.admin_users%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  -- Serialize concurrent first-login attempts
  PERFORM pg_advisory_xact_lock(hashtext('star_enterprises_bootstrap'));

  SELECT email, email_confirmed_at, raw_app_meta_data
  INTO v_email, v_email_confirmed_at, v_app_meta
  FROM auth.users
  WHERE id = v_uid;

  IF v_email IS NULL OR trim(v_email) = '' OR v_email_confirmed_at IS NULL THEN
    RAISE EXCEPTION 'Confirmed email authentication is required before accessing STAR ENTERPRISES.';
  END IF;

  -- Check if already linked
  SELECT * INTO v_profile FROM public.admin_users WHERE auth_user_id = v_uid LIMIT 1;
  IF FOUND THEN
    IF NOT v_profile.active THEN
      RAISE EXCEPTION 'This account is currently disabled by the Administrator.';
    END IF;
    UPDATE public.admin_users SET last_login = now() WHERE id = v_profile.id;
    RETURN jsonb_build_object('business_id', v_profile.business_id, 'user_id', v_profile.id, 'role', v_profile.role);
  END IF;

  -- Match pre-invited active user created in Settings -> User Management by email
  SELECT * INTO v_profile
  FROM public.admin_users
  WHERE lower(email) = lower(v_email) AND auth_user_id IS NULL
  LIMIT 1;
  IF FOUND THEN
    IF NOT v_profile.active THEN
      RAISE EXCEPTION 'This invited account is currently disabled by the Administrator.';
    END IF;
    UPDATE public.admin_users
    SET auth_user_id = v_uid, last_login = now()
    WHERE id = v_profile.id;
    RETURN jsonb_build_object('business_id', v_profile.business_id, 'user_id', v_profile.id, 'role', v_profile.role);
  END IF;

  -- If no business exists yet, allow first-admin initialization ONLY when safe:
  -- either this is the sole confirmed account in auth.users OR explicitly tagged in app_metadata.
  SELECT id INTO v_biz_id FROM public.businesses ORDER BY created_at ASC LIMIT 1;
  IF v_biz_id IS NULL THEN
    SELECT count(*) INTO v_confirmed_count
    FROM auth.users
    WHERE email_confirmed_at IS NOT NULL;

    IF v_confirmed_count > 1 AND COALESCE(v_app_meta->>'star_initial_admin', '') <> 'true' THEN
      RAISE EXCEPTION 'Multiple confirmed auth users exist; automated first-admin bootstrap is blocked for security. Designate the intended admin in SQL or remove extra auth users.';
    END IF;

    INSERT INTO public.businesses (name, slug)
    VALUES (COALESCE(NULLIF(trim(p_company_name), ''), 'STAR ENTERPRISES'), 'star-enterprises')
    RETURNING id INTO v_biz_id;

    INSERT INTO public.business_settings (business_id, company_name, admin_profile)
    VALUES (
      v_biz_id,
      COALESCE(NULLIF(trim(p_company_name), ''), 'STAR ENTERPRISES'),
      jsonb_build_object('name', COALESCE(NULLIF(trim(p_admin_name), ''), 'STAR ENTERPRISES'), 'email', lower(trim(v_email)), 'phone', '')
    );

    INSERT INTO public.cylinder_types (business_id, name, sort_order) VALUES
      (v_biz_id, 'Oxygen', 1),
      (v_biz_id, 'Carbon Dioxide', 2),
      (v_biz_id, 'Nitrogen', 3),
      (v_biz_id, 'Argon', 4),
      (v_biz_id, 'DA', 5);

    INSERT INTO public.cylinder_sizes (business_id, code, name, label) VALUES
      (v_biz_id, 'A', 'Small', 'A - Small'),
      (v_biz_id, 'B', 'Medium', 'B - Medium'),
      (v_biz_id, 'D', 'Large', 'D - Large');

    INSERT INTO public.admin_users (
      id, business_id, auth_user_id, name, username, email, phone, role, active, permissions, last_login
    ) VALUES (
      'USR-ADMIN',
      v_biz_id,
      v_uid,
      COALESCE(NULLIF(trim(p_admin_name), ''), 'STAR ENTERPRISES'),
      COALESCE(NULLIF(trim(p_username), ''), 'STAR ENTERPRISES'),
      lower(trim(v_email)),
      '',
      'Admin',
      true,
      ARRAY[
        'dashboard','billing','customers','cylinders','stock','empty_returns',
        'payments','transport','reports','settings','users','backups',
        'delete_records','reverse_invoice','reverse_payments','admin_stock_correction'
      ],
      now()
    );

    RETURN jsonb_build_object('business_id', v_biz_id, 'user_id', 'USR-ADMIN', 'role', 'Admin');
  END IF;

  RAISE EXCEPTION 'Authenticated user is not provisioned for STAR ENTERPRISES. Ask the Administrator to add your email in User Management.';
END;
$$;

-- 3. Atomic Invoice Creation (Locks cylinders FOR UPDATE, prevents double-issue & duplicates)
CREATE OR REPLACE FUNCTION public.rpc_create_invoice(p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_biz_id uuid := public.current_business_id();
  v_actor public.admin_users%ROWTYPE;
  v_settings public.business_settings%ROWTYPE;
  v_customer public.customers%ROWTYPE;
  v_idempotency_key text := NULLIF(trim(p_payload->>'idempotencyKey'), '');
  v_existing_inv public.invoices%ROWTYPE;
  v_invoice_id text;
  v_bill_number text;
  v_bill_date date := COALESCE((p_payload->>'billDate')::date, CURRENT_DATE);
  v_out_lines jsonb := COALESCE(p_payload->'outLines', '[]'::jsonb);
  v_in_lines jsonb := COALESCE(p_payload->'inLines', '[]'::jsonb);
  v_line jsonb;
  v_num text;
  v_cyl public.cylinders%ROWTYPE;
  v_all_out text[] := '{}'::text[];
  v_all_in text[] := '{}'::text[];
  v_subtotal numeric(12,2) := 0;
  v_transport numeric(12,2) := GREATEST(0, COALESCE((p_payload->>'transportFee')::numeric, 0));
  v_other numeric(12,2) := GREATEST(0, COALESCE((p_payload->>'otherCharges')::numeric, 0));
  v_discount numeric(12,2) := GREATEST(0, COALESCE((p_payload->>'discount')::numeric, 0));
  v_gst_enabled boolean := COALESCE((p_payload->>'gstEnabled')::boolean, false);
  v_gst_rate numeric(5,2) := GREATEST(0, COALESCE((p_payload->>'gstRate')::numeric, 0));
  v_gst_mode text := COALESCE(p_payload->>'gstMode', 'Intra-State (CGST + SGST)');
  v_taxable numeric(12,2);
  v_total_gst numeric(12,2) := 0;
  v_cgst numeric(12,2) := 0;
  v_sgst numeric(12,2) := 0;
  v_igst numeric(12,2) := 0;
  v_grand_total numeric(12,2);
  v_amount_paid numeric(12,2) := GREATEST(0, COALESCE((p_payload->>'amountPaid')::numeric, 0));
  v_balance_due numeric(12,2);
  v_payment_mode text := COALESCE(p_payload->>'paymentMode', 'Cash');
  v_payment_status text;
  v_line_id text;
  v_line_total numeric(12,2);
  v_qty integer;
  v_price numeric(12,2);
  v_receipt_num text;
  v_prev_empty integer := 0;
  v_curr_empty integer := 0;
  v_empty_balances jsonb := COALESCE(p_payload->'emptyBalances', '[]'::jsonb);
BEGIN
  IF v_biz_id IS NULL OR NOT public.has_business_permission('billing') THEN
    RAISE EXCEPTION 'Unauthorized: billing permission required.';
  END IF;

  SELECT * INTO v_actor FROM public.admin_users WHERE auth_user_id = auth.uid() AND business_id = v_biz_id LIMIT 1;

  -- Idempotency check prevents duplicate invoice submissions on retries
  IF v_idempotency_key IS NOT NULL THEN
    SELECT * INTO v_existing_inv
    FROM public.invoices
    WHERE business_id = v_biz_id AND idempotency_key = v_idempotency_key
    LIMIT 1;
    IF FOUND THEN
      RETURN jsonb_build_object('invoiceId', v_existing_inv.id, 'billNumber', v_existing_inv.bill_number, 'duplicate', true);
    END IF;
  END IF;

  SELECT * INTO v_settings FROM public.business_settings WHERE business_id = v_biz_id FOR UPDATE;
  SELECT * INTO v_customer FROM public.customers WHERE id = (p_payload->>'customerId') AND business_id = v_biz_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Customer not found.';
  END IF;

  v_invoice_id := COALESCE(NULLIF(p_payload->>'invoiceId', ''), 'INV-' || to_char(now(), 'YYYYMMDDHH24MISSMS'));
  v_bill_number := v_settings.invoice_prefix || '-' || lpad(v_settings.next_bill_seq::text, 4, '0');
  UPDATE public.business_settings SET next_bill_seq = next_bill_seq + 1, updated_at = now() WHERE id = v_settings.id;

  -- Lock & validate OUT cylinders (Full – Available -> Full – Issued to Customer)
  FOR v_line IN SELECT * FROM jsonb_array_elements(v_out_lines) LOOP
    v_qty := jsonb_array_length(COALESCE(v_line->'cylinderNumbers', '[]'::jsonb));
    v_price := GREATEST(0, COALESCE((v_line->>'pricePerCylinder')::numeric, 0));
    v_line_total := round(v_qty * v_price, 2);
    v_subtotal := v_subtotal + v_line_total;

    FOR v_num IN SELECT jsonb_array_elements_text(v_line->'cylinderNumbers') LOOP
      v_num := upper(trim(v_num));
      IF v_num = ANY(v_all_out) THEN
        RAISE EXCEPTION 'Duplicate OUT cylinder number: %', v_num;
      END IF;
      SELECT * INTO v_cyl FROM public.cylinders WHERE business_id = v_biz_id AND upper(cylinder_number) = v_num FOR UPDATE;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'OUT cylinder % not found in registry.', v_num;
      END IF;
      IF v_cyl.status <> 'Full – Available' THEN
        RAISE EXCEPTION 'Cylinder % is %, not Full – Available.', v_cyl.cylinder_number, v_cyl.status;
      END IF;
      v_all_out := array_append(v_all_out, v_cyl.cylinder_number);
    END LOOP;
  END LOOP;

  -- Lock & validate IN cylinders
  FOR v_line IN SELECT * FROM jsonb_array_elements(v_in_lines) LOOP
    FOR v_num IN SELECT jsonb_array_elements_text(v_line->'cylinderNumbers') LOOP
      v_num := upper(trim(v_num));
      IF v_num = ANY(v_all_in) OR v_num = ANY(v_all_out) THEN
        RAISE EXCEPTION 'Duplicate or conflicting IN cylinder number: %', v_num;
      END IF;
      SELECT * INTO v_cyl FROM public.cylinders WHERE business_id = v_biz_id AND upper(cylinder_number) = v_num FOR UPDATE;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'IN cylinder % not found in registry.', v_num;
      END IF;
      IF v_cyl.status <> 'Full – Issued to Customer' OR v_cyl.current_customer_id IS DISTINCT FROM v_customer.id THEN
        RAISE EXCEPTION 'IN cylinder % is not currently issued to customer %.', v_cyl.cylinder_number, v_customer.name;
      END IF;
      v_all_in := array_append(v_all_in, v_cyl.cylinder_number);
    END LOOP;
  END LOOP;

  IF array_length(v_all_out, 1) IS NULL AND array_length(v_all_in, 1) IS NULL THEN
    RAISE EXCEPTION 'Invoice must include at least one OUT or IN cylinder.';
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
  IF v_payment_mode = 'Credit' THEN
    v_amount_paid := 0;
  ELSIF v_payment_mode IN ('Cash', 'UPI') AND COALESCE((p_payload->>'payFull')::boolean, false) THEN
    v_amount_paid := v_grand_total;
  END IF;
  v_amount_paid := LEAST(v_grand_total, GREATEST(0, v_amount_paid));
  v_balance_due := GREATEST(0, round(v_grand_total - v_amount_paid, 2));

  IF v_balance_due = 0 THEN
    v_payment_status := 'Paid';
  ELSIF v_amount_paid > 0 THEN
    v_payment_status := 'Partially Paid';
  ELSE
    v_payment_status := 'Unpaid / Credit';
  END IF;

  v_prev_empty := COALESCE((p_payload->>'totalPreviousPendingEmpty')::integer, 0);
  v_curr_empty := COALESCE((p_payload->>'totalCurrentPendingEmpty')::integer, GREATEST(0, v_prev_empty + COALESCE(array_length(v_all_out, 1), 0) - COALESCE(array_length(v_all_in, 1), 0)));

  INSERT INTO public.invoices (
    id, business_id, bill_number, idempotency_key, bill_date, customer_id,
    customer_name, customer_mobile, customer_address, customer_type,
    empty_balances, total_previous_pending_empty, total_current_pending_empty,
    subtotal, transport_fee, other_charges, discount,
    gst_enabled, gst_rate, gst_mode, cgst_amount, sgst_amount, igst_amount, total_gst_amount,
    grand_total, amount_paid, balance_due, payment_mode, payment_status, status, notes, created_by
  ) VALUES (
    v_invoice_id, v_biz_id, v_bill_number, v_idempotency_key, v_bill_date, v_customer.id,
    v_customer.name, v_customer.mobile, v_customer.address, v_customer.type,
    v_empty_balances, v_prev_empty, v_curr_empty,
    v_subtotal, v_transport, v_other, v_discount,
    v_gst_enabled, v_gst_rate, v_gst_mode, v_cgst, v_sgst, v_igst, v_total_gst,
    v_grand_total, v_amount_paid, v_balance_due, v_payment_mode, v_payment_status, 'Posted',
    p_payload->>'notes', COALESCE(v_actor.name, 'System')
  );

  -- Insert OUT items and update cylinders + movements
  FOR v_line IN SELECT * FROM jsonb_array_elements(v_out_lines) LOOP
    v_line_id := COALESCE(NULLIF(v_line->>'id', ''), 'OUT-' || gen_random_uuid()::text);
    v_qty := jsonb_array_length(v_line->'cylinderNumbers');
    v_price := GREATEST(0, COALESCE((v_line->>'pricePerCylinder')::numeric, 0));
    INSERT INTO public.invoice_items (
      id, business_id, invoice_id, direction, cylinder_type, cylinder_size, quantity, price_per_cylinder, cylinder_numbers, line_total
    ) VALUES (
      v_line_id, v_biz_id, v_invoice_id, 'OUT', v_line->>'cylinderType', v_line->>'cylinderSize',
      v_qty, v_price, ARRAY(SELECT upper(trim(x)) FROM jsonb_array_elements_text(v_line->'cylinderNumbers') x), round(v_qty * v_price, 2)
    );

    FOR v_num IN SELECT upper(trim(x)) FROM jsonb_array_elements_text(v_line->'cylinderNumbers') x LOOP
      SELECT * INTO v_cyl FROM public.cylinders WHERE business_id = v_biz_id AND upper(cylinder_number) = v_num;
      UPDATE public.cylinders
      SET status = 'Full – Issued to Customer',
          current_customer_id = v_customer.id,
          current_customer_name = v_customer.name,
          last_movement_date = now(),
          version = version + 1,
          updated_at = now()
      WHERE id = v_cyl.id;

      INSERT INTO public.cylinder_movements (
        id, business_id, cylinder_number, cylinder_type, cylinder_size, previous_status, new_status,
        movement_type, reference_number, customer_id, customer_name, remarks, created_by
      ) VALUES (
        'MOV-' || gen_random_uuid()::text, v_biz_id, v_cyl.cylinder_number, v_cyl.type, v_cyl.cylinder_size,
        v_cyl.status, 'Full – Issued to Customer', 'Invoice Issue (Full OUT)', v_bill_number,
        v_customer.id, v_customer.name, 'Full cylinder delivered on ' || v_bill_number, COALESCE(v_actor.name, 'System')
      );

      INSERT INTO public.stock_movements (
        business_id, cylinder_number, cylinder_type, cylinder_size, movement_type, quantity_delta,
        previous_status, new_status, reference_number, remarks, created_by
      ) VALUES (
        v_biz_id, v_cyl.cylinder_number, v_cyl.type, v_cyl.cylinder_size, 'Invoice Issue (Full OUT)', -1,
        v_cyl.status, 'Full – Issued to Customer', v_bill_number, 'Delivered to ' || v_customer.name, COALESCE(v_actor.name, 'System')
      );
    END LOOP;
  END LOOP;

  -- Insert IN items and update cylinders + movements
  FOR v_line IN SELECT * FROM jsonb_array_elements(v_in_lines) LOOP
    v_line_id := COALESCE(NULLIF(v_line->>'id', ''), 'IN-' || gen_random_uuid()::text);
    v_qty := jsonb_array_length(v_line->'cylinderNumbers');
    INSERT INTO public.invoice_items (
      id, business_id, invoice_id, direction, cylinder_type, cylinder_size, quantity, price_per_cylinder, cylinder_numbers, line_total
    ) VALUES (
      v_line_id, v_biz_id, v_invoice_id, 'IN', v_line->>'cylinderType', v_line->>'cylinderSize',
      v_qty, 0, ARRAY(SELECT upper(trim(x)) FROM jsonb_array_elements_text(v_line->'cylinderNumbers') x), 0
    );

    FOR v_num IN SELECT upper(trim(x)) FROM jsonb_array_elements_text(v_line->'cylinderNumbers') x LOOP
      SELECT * INTO v_cyl FROM public.cylinders WHERE business_id = v_biz_id AND upper(cylinder_number) = v_num;
      UPDATE public.cylinders
      SET status = 'Empty – Returned',
          current_customer_id = NULL,
          current_customer_name = NULL,
          last_movement_date = now(),
          version = version + 1,
          updated_at = now()
      WHERE id = v_cyl.id;

      INSERT INTO public.cylinder_movements (
        id, business_id, cylinder_number, cylinder_type, cylinder_size, previous_status, new_status,
        movement_type, reference_number, customer_id, customer_name, remarks, created_by
      ) VALUES (
        'MOV-' || gen_random_uuid()::text, v_biz_id, v_cyl.cylinder_number, v_cyl.type, v_cyl.cylinder_size,
        v_cyl.status, 'Empty – Returned', 'Invoice Return (Empty IN)', v_bill_number,
        v_customer.id, v_customer.name, 'Empty cylinder returned on ' || v_bill_number, COALESCE(v_actor.name, 'System')
      );

      INSERT INTO public.stock_movements (
        business_id, cylinder_number, cylinder_type, cylinder_size, movement_type, quantity_delta,
        previous_status, new_status, reference_number, remarks, created_by
      ) VALUES (
        v_biz_id, v_cyl.cylinder_number, v_cyl.type, v_cyl.cylinder_size, 'Invoice Return (Empty IN)', 1,
        v_cyl.status, 'Empty – Returned', v_bill_number, 'Returned by ' || v_customer.name, COALESCE(v_actor.name, 'System')
      );
    END LOOP;
  END LOOP;

  -- Record initial payment if amount_paid > 0
  IF v_amount_paid > 0 THEN
    v_receipt_num := 'RCPT-' || lpad(v_settings.next_receipt_seq::text, 4, '0');
    UPDATE public.business_settings SET next_receipt_seq = next_receipt_seq + 1 WHERE id = v_settings.id;

    INSERT INTO public.payments (
      id, business_id, receipt_number, invoice_id, bill_number, customer_id, customer_name,
      payment_date, amount, payment_mode, reference, notes, recorded_by
    ) VALUES (
      'PAY-' || gen_random_uuid()::text, v_biz_id, v_receipt_num, v_invoice_id, v_bill_number,
      v_customer.id, v_customer.name, v_bill_date, v_amount_paid,
      CASE WHEN v_payment_mode = 'UPI' THEN 'UPI' ELSE 'Cash' END,
      v_bill_number, 'Payment at billing', COALESCE(v_actor.name, 'System')
    );
  END IF;

  INSERT INTO public.customer_ledger (
    business_id, customer_id, entry_date, entry_type, reference_id, bill_number,
    in_numbers, out_numbers, empty_pending_snapshot, debit_amount, credit_amount, notes
  ) VALUES (
    v_biz_id, v_customer.id, v_bill_date, 'INVOICE', v_invoice_id, v_bill_number,
    v_all_in, v_all_out, v_curr_empty, v_grand_total, v_amount_paid, 'Invoice ' || v_bill_number
  );

  INSERT INTO public.audit_logs (
    business_id, actor_auth_user_id, actor_name, action, entity_type, entity_id, details
  ) VALUES (
    v_biz_id, auth.uid(), COALESCE(v_actor.name, 'System'), 'CREATE_INVOICE', 'invoice', v_invoice_id,
    jsonb_build_object('billNumber', v_bill_number, 'grandTotal', v_grand_total, 'outCount', COALESCE(array_length(v_all_out, 1), 0), 'inCount', COALESCE(array_length(v_all_in, 1), 0))
  );

  RETURN jsonb_build_object('invoiceId', v_invoice_id, 'billNumber', v_bill_number, 'duplicate', false);
END;
$$;

-- 4. Atomic Invoice Reversal (Admin Only)
CREATE OR REPLACE FUNCTION public.rpc_reverse_invoice(p_invoice_id text, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_biz_id uuid := public.current_business_id();
  v_actor public.admin_users%ROWTYPE;
  v_inv public.invoices%ROWTYPE;
  v_item public.invoice_items%ROWTYPE;
  v_num text;
  v_cyl public.cylinders%ROWTYPE;
BEGIN
  IF v_biz_id IS NULL OR NOT public.is_current_business_admin() THEN
    RAISE EXCEPTION 'Unauthorized: Administrator permission required to cancel/reverse invoices.';
  END IF;
  IF trim(COALESCE(p_reason, '')) = '' THEN
    RAISE EXCEPTION 'Cancellation reason is required.';
  END IF;

  SELECT * INTO v_actor FROM public.admin_users WHERE auth_user_id = auth.uid() AND business_id = v_biz_id LIMIT 1;
  SELECT * INTO v_inv FROM public.invoices WHERE id = p_invoice_id AND business_id = v_biz_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice not found.';
  END IF;
  IF v_inv.status = 'Cancelled / Reversed' THEN
    RAISE EXCEPTION 'Invoice is already cancelled/reversed.';
  END IF;

  UPDATE public.invoices
  SET status = 'Cancelled / Reversed',
      reversal_reason = trim(p_reason),
      reversed_by_bill_number = 'REV-' || v_inv.bill_number,
      balance_due = 0
  WHERE id = v_inv.id;

  FOR v_item IN SELECT * FROM public.invoice_items WHERE invoice_id = v_inv.id AND business_id = v_biz_id LOOP
    FOR v_num IN SELECT unnest(v_item.cylinder_numbers) LOOP
      SELECT * INTO v_cyl FROM public.cylinders WHERE business_id = v_biz_id AND cylinder_number = v_num FOR UPDATE;
      IF FOUND THEN
        IF v_item.direction = 'OUT' THEN
          UPDATE public.cylinders
          SET status = 'Full – Available', current_customer_id = NULL, current_customer_name = NULL,
              last_movement_date = now(), version = version + 1, updated_at = now()
          WHERE id = v_cyl.id;

          INSERT INTO public.cylinder_movements (
            id, business_id, cylinder_number, cylinder_type, cylinder_size, previous_status, new_status,
            movement_type, reference_number, customer_id, customer_name, remarks, created_by
          ) VALUES (
            'MOV-' || gen_random_uuid()::text, v_biz_id, v_cyl.cylinder_number, v_cyl.type, v_cyl.cylinder_size,
            v_cyl.status, 'Full – Available', 'Invoice Reversal', 'REV-' || v_inv.bill_number,
            v_inv.customer_id, v_inv.customer_name, 'Reversal: ' || trim(p_reason), COALESCE(v_actor.name, 'Admin')
          );
        ELSE
          UPDATE public.cylinders
          SET status = 'Full – Issued to Customer', current_customer_id = v_inv.customer_id, current_customer_name = v_inv.customer_name,
              last_movement_date = now(), version = version + 1, updated_at = now()
          WHERE id = v_cyl.id;

          INSERT INTO public.cylinder_movements (
            id, business_id, cylinder_number, cylinder_type, cylinder_size, previous_status, new_status,
            movement_type, reference_number, customer_id, customer_name, remarks, created_by
          ) VALUES (
            'MOV-' || gen_random_uuid()::text, v_biz_id, v_cyl.cylinder_number, v_cyl.type, v_cyl.cylinder_size,
            v_cyl.status, 'Full – Issued to Customer', 'Invoice Reversal', 'REV-' || v_inv.bill_number,
            v_inv.customer_id, v_inv.customer_name, 'Reversal: ' || trim(p_reason), COALESCE(v_actor.name, 'Admin')
          );
        END IF;
      END IF;
    END LOOP;
  END LOOP;

  INSERT INTO public.customer_ledger (
    business_id, customer_id, entry_date, entry_type, reference_id, bill_number,
    empty_pending_snapshot, debit_amount, credit_amount, notes
  ) VALUES (
    v_biz_id, v_inv.customer_id, CURRENT_DATE, 'INVOICE_REVERSAL', v_inv.id, 'REV-' || v_inv.bill_number,
    v_inv.total_previous_pending_empty, 0, v_inv.grand_total, trim(p_reason)
  );

  INSERT INTO public.audit_logs (
    business_id, actor_auth_user_id, actor_name, action, entity_type, entity_id, details
  ) VALUES (
    v_biz_id, auth.uid(), COALESCE(v_actor.name, 'Admin'), 'REVERSE_INVOICE', 'invoice', v_inv.id,
    jsonb_build_object('billNumber', v_inv.bill_number, 'reason', trim(p_reason))
  );

  RETURN jsonb_build_object('ok', true, 'invoiceId', v_inv.id);
END;
$$;

-- 5. Atomic Payment Recording
CREATE OR REPLACE FUNCTION public.rpc_record_payment(
  p_invoice_id text,
  p_amount numeric,
  p_payment_date date,
  p_payment_mode text,
  p_reference text DEFAULT '',
  p_notes text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_biz_id uuid := public.current_business_id();
  v_actor public.admin_users%ROWTYPE;
  v_settings public.business_settings%ROWTYPE;
  v_inv public.invoices%ROWTYPE;
  v_pay_id text := 'PAY-' || gen_random_uuid()::text;
  v_receipt text;
  v_new_paid numeric(12,2);
  v_new_bal numeric(12,2);
  v_new_status text;
BEGIN
  IF v_biz_id IS NULL OR NOT public.has_business_permission('payments') THEN
    RAISE EXCEPTION 'Unauthorized: payment permission required.';
  END IF;
  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Payment amount must be greater than zero.';
  END IF;

  SELECT * INTO v_actor FROM public.admin_users WHERE auth_user_id = auth.uid() AND business_id = v_biz_id LIMIT 1;
  SELECT * INTO v_settings FROM public.business_settings WHERE business_id = v_biz_id FOR UPDATE;
  SELECT * INTO v_inv FROM public.invoices WHERE id = p_invoice_id AND business_id = v_biz_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Invoice not found.';
  END IF;
  IF v_inv.status = 'Cancelled / Reversed' THEN
    RAISE EXCEPTION 'Cannot record payment against a cancelled invoice.';
  END IF;
  IF p_amount > v_inv.balance_due THEN
    RAISE EXCEPTION 'Payment exceeds remaining balance due (%).', v_inv.balance_due;
  END IF;

  v_receipt := 'RCPT-' || lpad(v_settings.next_receipt_seq::text, 4, '0');
  UPDATE public.business_settings SET next_receipt_seq = next_receipt_seq + 1 WHERE id = v_settings.id;

  v_new_paid := round(v_inv.amount_paid + p_amount, 2);
  v_new_bal := GREATEST(0, round(v_inv.grand_total - v_new_paid, 2));
  v_new_status := CASE WHEN v_new_bal = 0 THEN 'Paid' ELSE 'Partially Paid' END;

  UPDATE public.invoices
  SET amount_paid = v_new_paid, balance_due = v_new_bal, payment_status = v_new_status
  WHERE id = v_inv.id;

  INSERT INTO public.payments (
    id, business_id, receipt_number, invoice_id, bill_number, customer_id, customer_name,
    payment_date, amount, payment_mode, reference, notes, recorded_by
  ) VALUES (
    v_pay_id, v_biz_id, v_receipt, v_inv.id, v_inv.bill_number, v_inv.customer_id, v_inv.customer_name,
    COALESCE(p_payment_date, CURRENT_DATE), p_amount, p_payment_mode, COALESCE(p_reference, ''), COALESCE(p_notes, ''),
    COALESCE(v_actor.name, 'System')
  );

  INSERT INTO public.customer_ledger (
    business_id, customer_id, entry_date, entry_type, reference_id, bill_number,
    empty_pending_snapshot, debit_amount, credit_amount, notes
  ) VALUES (
    v_biz_id, v_inv.customer_id, COALESCE(p_payment_date, CURRENT_DATE), 'PAYMENT', v_pay_id, v_inv.bill_number,
    v_inv.total_current_pending_empty, 0, p_amount, 'Receipt ' || v_receipt
  );

  INSERT INTO public.audit_logs (
    business_id, actor_auth_user_id, actor_name, action, entity_type, entity_id, details
  ) VALUES (
    v_biz_id, auth.uid(), COALESCE(v_actor.name, 'System'), 'RECORD_PAYMENT', 'payment', v_pay_id,
    jsonb_build_object('receiptNumber', v_receipt, 'billNumber', v_inv.bill_number, 'amount', p_amount)
  );

  RETURN jsonb_build_object('paymentId', v_pay_id, 'receiptNumber', v_receipt);
END;
$$;

-- 6. Atomic Payment Reversal (Admin Only)
CREATE OR REPLACE FUNCTION public.rpc_reverse_payment(p_payment_id text, p_reason text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_biz_id uuid := public.current_business_id();
  v_actor public.admin_users%ROWTYPE;
  v_pay public.payments%ROWTYPE;
  v_inv public.invoices%ROWTYPE;
  v_new_paid numeric(12,2);
  v_new_bal numeric(12,2);
  v_new_status text;
BEGIN
  IF v_biz_id IS NULL OR NOT public.is_current_business_admin() THEN
    RAISE EXCEPTION 'Unauthorized: Administrator permission required to reverse payments.';
  END IF;
  IF trim(COALESCE(p_reason, '')) = '' THEN
    RAISE EXCEPTION 'Reversal reason is required.';
  END IF;

  SELECT * INTO v_actor FROM public.admin_users WHERE auth_user_id = auth.uid() AND business_id = v_biz_id LIMIT 1;
  SELECT * INTO v_pay FROM public.payments WHERE id = p_payment_id AND business_id = v_biz_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Payment not found.';
  END IF;
  IF v_pay.reversed THEN
    RAISE EXCEPTION 'Payment is already reversed.';
  END IF;

  SELECT * INTO v_inv FROM public.invoices WHERE id = v_pay.invoice_id AND business_id = v_biz_id FOR UPDATE;

  UPDATE public.payments
  SET reversed = true, reversal_reason = trim(p_reason), reversed_at = now(), reversed_by = COALESCE(v_actor.name, 'Admin')
  WHERE id = v_pay.id;

  v_new_paid := GREATEST(0, round(v_inv.amount_paid - v_pay.amount, 2));
  v_new_bal := GREATEST(0, round(v_inv.grand_total - v_new_paid, 2));
  v_new_status := CASE WHEN v_new_bal = 0 THEN 'Paid' WHEN v_new_paid > 0 THEN 'Partially Paid' ELSE 'Unpaid / Credit' END;

  UPDATE public.invoices
  SET amount_paid = v_new_paid, balance_due = v_new_bal, payment_status = v_new_status
  WHERE id = v_inv.id;

  INSERT INTO public.customer_ledger (
    business_id, customer_id, entry_date, entry_type, reference_id, bill_number,
    empty_pending_snapshot, debit_amount, credit_amount, notes
  ) VALUES (
    v_biz_id, v_pay.customer_id, CURRENT_DATE, 'PAYMENT_REVERSAL', v_pay.id, v_pay.bill_number,
    v_inv.total_current_pending_empty, v_pay.amount, 0, 'Reversal: ' || trim(p_reason)
  );

  INSERT INTO public.audit_logs (
    business_id, actor_auth_user_id, actor_name, action, entity_type, entity_id, details
  ) VALUES (
    v_biz_id, auth.uid(), COALESCE(v_actor.name, 'Admin'), 'REVERSE_PAYMENT', 'payment', v_pay.id,
    jsonb_build_object('receiptNumber', v_pay.receipt_number, 'reason', trim(p_reason))
  );

  RETURN jsonb_build_object('ok', true, 'paymentId', v_pay.id);
END;
$$;

-- 7. Atomic Stock Movement (Locks cylinders FOR UPDATE to prevent race conditions)
CREATE OR REPLACE FUNCTION public.rpc_perform_stock_movement(
  p_cylinder_numbers text[],
  p_movement_type text,
  p_new_status text,
  p_reference_number text DEFAULT '',
  p_remarks text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_biz_id uuid := public.current_business_id();
  v_actor public.admin_users%ROWTYPE;
  v_num text;
  v_cyl public.cylinders%ROWTYPE;
  v_count integer := 0;
BEGIN
  IF v_biz_id IS NULL OR NOT (public.has_business_permission('stock') OR public.is_current_business_admin()) THEN
    RAISE EXCEPTION 'Unauthorized: stock management permission required.';
  END IF;
  IF p_movement_type = 'Admin Stock Adjustment' AND NOT public.is_current_business_admin() THEN
    RAISE EXCEPTION 'Unauthorized: Admin stock adjustment requires Administrator permission.';
  END IF;

  SELECT * INTO v_actor FROM public.admin_users WHERE auth_user_id = auth.uid() AND business_id = v_biz_id LIMIT 1;

  FOREACH v_num IN ARRAY p_cylinder_numbers LOOP
    v_num := upper(trim(v_num));
    SELECT * INTO v_cyl FROM public.cylinders WHERE business_id = v_biz_id AND upper(cylinder_number) = v_num FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Cylinder % not found.', v_num;
    END IF;
    IF v_cyl.status = 'Full – Issued to Customer' AND p_movement_type <> 'Admin Stock Adjustment' THEN
      RAISE EXCEPTION 'Cylinder % is currently issued to customer %; record Empty IN on an invoice first.', v_cyl.cylinder_number, COALESCE(v_cyl.current_customer_name, '');
    END IF;

    UPDATE public.cylinders
    SET status = p_new_status,
        current_customer_id = CASE WHEN p_new_status = 'Full – Issued to Customer' THEN current_customer_id ELSE NULL END,
        current_customer_name = CASE WHEN p_new_status = 'Full – Issued to Customer' THEN current_customer_name ELSE NULL END,
        last_movement_date = now(),
        version = version + 1,
        updated_at = now()
    WHERE id = v_cyl.id;

    INSERT INTO public.cylinder_movements (
      id, business_id, cylinder_number, cylinder_type, cylinder_size, previous_status, new_status,
      movement_type, reference_number, customer_id, customer_name, remarks, created_by
    ) VALUES (
      'MOV-' || gen_random_uuid()::text, v_biz_id, v_cyl.cylinder_number, v_cyl.type, v_cyl.cylinder_size,
      v_cyl.status, p_new_status, p_movement_type, COALESCE(p_reference_number, ''),
      v_cyl.current_customer_id, v_cyl.current_customer_name, COALESCE(p_remarks, ''), COALESCE(v_actor.name, 'System')
    );

    INSERT INTO public.stock_movements (
      business_id, cylinder_number, cylinder_type, cylinder_size, movement_type, quantity_delta,
      previous_status, new_status, reference_number, remarks, created_by
    ) VALUES (
      v_biz_id, v_cyl.cylinder_number, v_cyl.type, v_cyl.cylinder_size, p_movement_type,
      CASE WHEN p_new_status = 'Full – Available' THEN 1 WHEN v_cyl.status = 'Full – Available' THEN -1 ELSE 0 END,
      v_cyl.status, p_new_status, COALESCE(p_reference_number, ''), COALESCE(p_remarks, ''), COALESCE(v_actor.name, 'System')
    );

    v_count := v_count + 1;
  END LOOP;

  INSERT INTO public.audit_logs (
    business_id, actor_auth_user_id, actor_name, action, entity_type, entity_id, details
  ) VALUES (
    v_biz_id, auth.uid(), COALESCE(v_actor.name, 'System'), 'STOCK_MOVEMENT', 'cylinder_batch', COALESCE(p_reference_number, 'BATCH'),
    jsonb_build_object('movementType', p_movement_type, 'newStatus', p_new_status, 'count', v_count)
  );

  RETURN jsonb_build_object('ok', true, 'updatedCount', v_count);
END;
$$;

-- 8. Admin-Only Registered Mobile Update (Server-verified via auth.uid() + Admin role)
CREATE OR REPLACE FUNCTION public.rpc_update_admin_mobile(p_new_mobile text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_biz_id uuid := public.current_business_id();
  v_actor public.admin_users%ROWTYPE;
  v_clean text := regexp_replace(COALESCE(p_new_mobile, ''), '\D', '', 'g');
BEGIN
  IF v_biz_id IS NULL OR NOT public.is_current_business_admin() THEN
    RAISE EXCEPTION 'Unauthorized: only an authenticated Administrator can update registered mobile.';
  END IF;
  IF length(v_clean) = 12 AND left(v_clean, 2) = '91' THEN
    v_clean := substr(v_clean, 3);
  END IF;
  IF length(v_clean) <> 10 THEN
    RAISE EXCEPTION 'Enter a valid 10-digit mobile number.';
  END IF;

  SELECT * INTO v_actor FROM public.admin_users WHERE auth_user_id = auth.uid() AND business_id = v_biz_id LIMIT 1;

  UPDATE public.admin_users
  SET phone = v_clean, updated_at = now()
  WHERE id = v_actor.id AND business_id = v_biz_id;

  UPDATE public.business_settings
  SET admin_profile = jsonb_set(admin_profile, '{phone}', to_jsonb(v_clean)),
      updated_at = now()
  WHERE business_id = v_biz_id;

  INSERT INTO public.audit_logs (
    business_id, actor_auth_user_id, actor_name, action, entity_type, entity_id, details
  ) VALUES (
    v_biz_id, auth.uid(), v_actor.name, 'UPDATE_ADMIN_MOBILE', 'admin_users', v_actor.id,
    jsonb_build_object('maskedMobile', '******' || right(v_clean, 4))
  );

  RETURN jsonb_build_object(
    'ok', true,
    'normalizedMobile', v_clean,
    'maskedMobile', '******' || right(v_clean, 4),
    'updatedAt', now()
  );
END;
$$;

-- 9. Idempotent Safe Migration of Legacy Local Data (Does not overwrite/delete existing cloud rows)
CREATE OR REPLACE FUNCTION public.rpc_import_local_migration(p_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_biz_id uuid := public.current_business_id();
  v_actor public.admin_users%ROWTYPE;
  v_c jsonb;
  v_cyl jsonb;
  v_inv jsonb;
  v_line jsonb;
  v_pay jsonb;
  v_mov jsonb;
  v_inserted_customers integer := 0;
  v_inserted_cylinders integer := 0;
  v_inserted_invoices integer := 0;
  v_inserted_payments integer := 0;
  v_inserted_movements integer := 0;
BEGIN
  IF v_biz_id IS NULL OR NOT public.is_current_business_admin() THEN
    RAISE EXCEPTION 'Unauthorized: Administrator permission required to import migrated records.';
  END IF;

  SELECT * INTO v_actor FROM public.admin_users WHERE auth_user_id = auth.uid() AND business_id = v_biz_id LIMIT 1;

  -- Customers (skip duplicates by id or mobile)
  FOR v_c IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'customers', '[]'::jsonb)) LOOP
    INSERT INTO public.customers (
      id, business_id, name, mobile, address, type, registration_date, notes, gst_number, state, archived
    ) VALUES (
      v_c->>'id', v_biz_id, v_c->>'name', v_c->>'mobile', COALESCE(v_c->>'address', ''),
      COALESCE(v_c->>'type', 'Domestic'), COALESCE((v_c->>'registrationDate')::date, CURRENT_DATE),
      COALESCE(v_c->>'notes', ''), v_c->>'gstNumber', v_c->>'state', COALESCE((v_c->>'archived')::boolean, false)
    ) ON CONFLICT DO NOTHING;
    IF FOUND THEN v_inserted_customers := v_inserted_customers + 1; END IF;
  END LOOP;

  -- Cylinders (skip duplicates by id or cylinder_number)
  FOR v_cyl IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'cylinders', '[]'::jsonb)) LOOP
    INSERT INTO public.cylinders (
      id, business_id, cylinder_number, type, cylinder_size, status, current_customer_id, current_customer_name, date_added, notes
    ) VALUES (
      v_cyl->>'id', v_biz_id, upper(trim(v_cyl->>'cylinderNumber')), v_cyl->>'type',
      COALESCE(v_cyl->>'cylinderSize', 'B'), v_cyl->>'status', v_cyl->>'currentCustomerId', v_cyl->>'currentCustomerName',
      COALESCE((v_cyl->>'dateAdded')::date, CURRENT_DATE), COALESCE(v_cyl->>'notes', '')
    ) ON CONFLICT DO NOTHING;
    IF FOUND THEN v_inserted_cylinders := v_inserted_cylinders + 1; END IF;
  END LOOP;

  -- Invoices + Items (skip duplicates by id or bill_number)
  FOR v_inv IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'invoices', '[]'::jsonb)) LOOP
    INSERT INTO public.invoices (
      id, business_id, bill_number, bill_date, customer_id, customer_name, customer_mobile, customer_address,
      customer_type, empty_balances, total_previous_pending_empty, total_current_pending_empty, subtotal, transport_fee,
      other_charges, discount, gst_enabled, gst_rate, gst_mode, cgst_amount, sgst_amount, igst_amount, total_gst_amount,
      grand_total, amount_paid, balance_due, payment_mode, payment_status, status, reversal_of_bill_number,
      reversed_by_bill_number, reversal_reason, notes, created_by
    ) VALUES (
      v_inv->>'id', v_biz_id, v_inv->>'billNumber', COALESCE((v_inv->>'billDate')::date, CURRENT_DATE),
      v_inv->>'customerId', v_inv->>'customerName', COALESCE(v_inv->>'customerMobile', ''), COALESCE(v_inv->>'customerAddress', ''),
      COALESCE(v_inv->>'customerType', 'Domestic'), COALESCE(v_inv->'emptyBalances', '[]'::jsonb),
      COALESCE((v_inv->>'totalPreviousPendingEmpty')::integer, 0), COALESCE((v_inv->>'totalCurrentPendingEmpty')::integer, 0),
      COALESCE((v_inv->>'subtotal')::numeric, 0), COALESCE((v_inv->>'transportFee')::numeric, 0),
      COALESCE((v_inv->>'otherCharges')::numeric, 0), COALESCE((v_inv->>'discount')::numeric, 0),
      COALESCE((v_inv->>'gstEnabled')::boolean, false), COALESCE((v_inv->>'gstRate')::numeric, 0),
      COALESCE(v_inv->>'gstMode', 'Intra-State (CGST + SGST)'), COALESCE((v_inv->>'cgstAmount')::numeric, 0),
      COALESCE((v_inv->>'sgstAmount')::numeric, 0), COALESCE((v_inv->>'igstAmount')::numeric, 0),
      COALESCE((v_inv->>'totalGstAmount')::numeric, 0), COALESCE((v_inv->>'grandTotal')::numeric, 0),
      COALESCE((v_inv->>'amountPaid')::numeric, 0), COALESCE((v_inv->>'balanceDue')::numeric, 0),
      COALESCE(v_inv->>'paymentMode', 'Cash'), COALESCE(v_inv->>'paymentStatus', 'Paid'),
      COALESCE(v_inv->>'status', 'Posted'), v_inv->>'reversalOfBillNumber', v_inv->>'reversedByBillNumber',
      v_inv->>'reversalReason', v_inv->>'notes', COALESCE(v_inv->>'createdBy', 'Migration')
    ) ON CONFLICT DO NOTHING;

    IF FOUND THEN
      v_inserted_invoices := v_inserted_invoices + 1;
      FOR v_line IN SELECT * FROM jsonb_array_elements(COALESCE(v_inv->'outLines', '[]'::jsonb)) LOOP
        INSERT INTO public.invoice_items (id, business_id, invoice_id, direction, cylinder_type, cylinder_size, quantity, price_per_cylinder, cylinder_numbers, line_total)
        VALUES (
          COALESCE(v_line->>'id', 'OUT-' || gen_random_uuid()::text), v_biz_id, v_inv->>'id', 'OUT',
          v_line->>'cylinderType', v_line->>'cylinderSize', COALESCE((v_line->>'quantity')::integer, 1),
          COALESCE((v_line->>'pricePerCylinder')::numeric, 0),
          ARRAY(SELECT jsonb_array_elements_text(COALESCE(v_line->'cylinderNumbers', '[]'::jsonb))),
          COALESCE((v_line->>'lineTotal')::numeric, 0)
        ) ON CONFLICT DO NOTHING;
      END LOOP;

      FOR v_line IN SELECT * FROM jsonb_array_elements(COALESCE(v_inv->'inLines', '[]'::jsonb)) LOOP
        INSERT INTO public.invoice_items (id, business_id, invoice_id, direction, cylinder_type, cylinder_size, quantity, price_per_cylinder, cylinder_numbers, line_total)
        VALUES (
          COALESCE(v_line->>'id', 'IN-' || gen_random_uuid()::text), v_biz_id, v_inv->>'id', 'IN',
          v_line->>'cylinderType', v_line->>'cylinderSize', COALESCE((v_line->>'quantity')::integer, 1),
          0, ARRAY(SELECT jsonb_array_elements_text(COALESCE(v_line->'cylinderNumbers', '[]'::jsonb))), 0
        ) ON CONFLICT DO NOTHING;
      END LOOP;
    END IF;
  END LOOP;

  -- Payments
  FOR v_pay IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'payments', '[]'::jsonb)) LOOP
    INSERT INTO public.payments (
      id, business_id, receipt_number, invoice_id, bill_number, customer_id, customer_name,
      payment_date, amount, payment_mode, reference, notes, recorded_by, reversed, reversal_reason, reversed_by
    ) VALUES (
      v_pay->>'id', v_biz_id, v_pay->>'receiptNumber', v_pay->>'invoiceId', v_pay->>'billNumber',
      v_pay->>'customerId', v_pay->>'customerName', COALESCE((v_pay->>'paymentDate')::date, CURRENT_DATE),
      GREATEST(0.01, COALESCE((v_pay->>'amount')::numeric, 0.01)), COALESCE(v_pay->>'paymentMode', 'Cash'),
      COALESCE(v_pay->>'reference', ''), COALESCE(v_pay->>'notes', ''), COALESCE(v_pay->>'recordedBy', 'Migration'),
      COALESCE((v_pay->>'reversed')::boolean, false), v_pay->>'reversalReason', v_pay->>'reversedBy'
    ) ON CONFLICT DO NOTHING;
    IF FOUND THEN v_inserted_payments := v_inserted_payments + 1; END IF;
  END LOOP;

  -- Movements
  FOR v_mov IN SELECT * FROM jsonb_array_elements(COALESCE(p_payload->'movements', '[]'::jsonb)) LOOP
    INSERT INTO public.cylinder_movements (
      id, business_id, cylinder_number, cylinder_type, cylinder_size, previous_status, new_status,
      movement_type, reference_number, customer_id, customer_name, remarks, created_by
    ) VALUES (
      v_mov->>'id', v_biz_id, v_mov->>'cylinderNumber', v_mov->>'cylinderType', COALESCE(v_mov->>'cylinderSize', 'B'),
      v_mov->>'previousStatus', v_mov->>'newStatus', v_mov->>'movementType', COALESCE(v_mov->>'referenceNumber', ''),
      v_mov->>'customerId', v_mov->>'customerName', COALESCE(v_mov->>'remarks', ''), COALESCE(v_mov->>'createdBy', 'Migration')
    ) ON CONFLICT DO NOTHING;
    IF FOUND THEN v_inserted_movements := v_inserted_movements + 1; END IF;
  END LOOP;

  INSERT INTO public.audit_logs (
    business_id, actor_auth_user_id, actor_name, action, entity_type, entity_id, details
  ) VALUES (
    v_biz_id, auth.uid(), COALESCE(v_actor.name, 'Admin'), 'LOCAL_MIGRATION_IMPORT', 'business', v_biz_id::text,
    jsonb_build_object(
      'customers', v_inserted_customers,
      'cylinders', v_inserted_cylinders,
      'invoices', v_inserted_invoices,
      'payments', v_inserted_payments,
      'movements', v_inserted_movements
    )
  );

  RETURN jsonb_build_object(
    'ok', true,
    'customersImported', v_inserted_customers,
    'cylindersImported', v_inserted_cylinders,
    'invoicesImported', v_inserted_invoices,
    'paymentsImported', v_inserted_payments,
    'movementsImported', v_inserted_movements
  );
END;
$$;

-- ============================================================================
-- Restrict SECURITY DEFINER RPC Execution Strictly to Authenticated Users
-- ============================================================================
REVOKE ALL ON FUNCTION public.rpc_resolve_login_email(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_resolve_login_email(text) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_bootstrap_business(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_bootstrap_business(text, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_create_invoice(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_create_invoice(jsonb) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_reverse_invoice(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_reverse_invoice(text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_record_payment(text, numeric, date, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_record_payment(text, numeric, date, text, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_reverse_payment(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_reverse_payment(text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_perform_stock_movement(text[], text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_perform_stock_movement(text[], text, text, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_update_admin_mobile(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_update_admin_mobile(text) TO authenticated;

REVOKE ALL ON FUNCTION public.rpc_import_local_migration(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_import_local_migration(jsonb) TO authenticated;
