-- =============================================================================
-- STAR ENTERPRISES — Optional Invoice Authorized Signature Visibility
-- Safe, non-destructive additive migration.
-- Existing invoices retain false (signature hidden by default).
-- =============================================================================

ALTER TABLE public.invoices
  ADD COLUMN IF NOT EXISTS show_authorized_signature boolean NOT NULL DEFAULT false;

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
  v_show_sig boolean := COALESCE((p_payload->>'showAuthorizedSignature')::boolean, false);
BEGIN
  IF v_biz_id IS NULL OR NOT public.has_business_permission('billing') THEN
    RAISE EXCEPTION 'Unauthorized: billing permission required.';
  END IF;

  SELECT * INTO v_actor FROM public.admin_users WHERE auth_user_id = auth.uid() AND business_id = v_biz_id LIMIT 1;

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
    grand_total, amount_paid, balance_due, payment_mode, payment_status, status, notes, created_by,
    show_authorized_signature
  ) VALUES (
    v_invoice_id, v_biz_id, v_bill_number, v_idempotency_key, v_bill_date, v_customer.id,
    v_customer.name, v_customer.mobile, v_customer.address, v_customer.type,
    v_empty_balances, v_prev_empty, v_curr_empty,
    v_subtotal, v_transport, v_other, v_discount,
    v_gst_enabled, v_gst_rate, v_gst_mode, v_cgst, v_sgst, v_igst, v_total_gst,
    v_grand_total, v_amount_paid, v_balance_due, v_payment_mode, v_payment_status, 'Posted',
    p_payload->>'notes', COALESCE(v_actor.name, 'System'),
    v_show_sig
  );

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

REVOKE ALL ON FUNCTION public.rpc_create_invoice(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.rpc_create_invoice(jsonb) TO authenticated;
