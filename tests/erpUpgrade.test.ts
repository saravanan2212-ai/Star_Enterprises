import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  addCylinder,
  computeDashboardMetrics,
  createCustomer,
  createHistoricalCustomerRecord,
  createInvoice,
  getCustomerLedgerSummary,
  getCustomerPreviousPendingBeforeInvoice,
  updateCustomer,
  updateSettings,
} from '../src/services/erpService.ts';
import { calculateGstBreakup, GST_RATE_PRESETS } from '../src/services/gstUtils.ts';
import { getInvoiceDensityConfig } from '../src/utils/invoiceLayout.ts';
import type { DatabaseState, Invoice } from '../src/types/index.ts';

function makeBaseState(defaultGstRate = 18): DatabaseState {
  return {
    settings: {
      companyName: 'STAR ENTERPRISES',
      companyLogoUrl: '/company-logo.jpg',
      companyTagline: 'Industrial & Domestic Gas Cylinders',
      companyAddress: 'No. 42, Industrial Estate, Cheyyar',
      contactNumber: '+91 98423 11022',
      email: 'admin@starenterprises.in',
      gstin: '33AAACS0000A1Z5',
      stateName: 'Tamil Nadu',
      invoicePrefix: 'SE',
      invoiceFormat: 'Standard A4',
      gstDefaultEnabled: false,
      defaultGstRate,
      defaultGstMode: 'Intra-State (CGST + SGST)',
      defaultTransportFee: 100,
      lowStockThreshold: 5,
      cylinderTypes: ['Oxygen', 'Carbon Dioxide', 'Nitrogen', 'Argon', 'DA'],
      defaultPrices: {},
      adminProfile: {
        name: 'STAR ENTERPRISES',
        email: 'admin@starenterprises.in',
        phone: '9842311022',
      },
    },
    users: [],
    customers: [],
    cylinders: [],
    invoices: [],
    movements: [],
    payments: [],
    auditLogs: [],
    backupHistory: [],
  };
}

test('GST calculation supports 0%, 5%, 12%, 18%, 28% and custom rates cleanly for Intra-State and Inter-State', () => {
  assert.deepEqual([...GST_RATE_PRESETS], [0, 5, 12, 18, 28]);

  const g18 = calculateGstBreakup({
    subtotal: 1000,
    transportFee: 200,
    otherCharges: 0,
    discount: 100,
    gstEnabled: true,
    gstRate: 18,
    gstMode: 'Intra-State (CGST + SGST)',
  });
  // taxable = 1000 + 200 - 100 = 1100; 18% = 198 -> 99 + 99
  assert.equal(g18.taxableAmount, 1100);
  assert.equal(g18.totalGstAmount, 198);
  assert.equal(g18.cgstAmount, 99);
  assert.equal(g18.sgstAmount, 99);
  assert.equal(g18.igstAmount, 0);
  assert.equal(g18.grandTotal, 1298);

  const g5Inter = calculateGstBreakup({
    subtotal: 1000,
    transportFee: 0,
    otherCharges: 0,
    discount: 0,
    gstEnabled: true,
    gstRate: 5,
    gstMode: 'Inter-State (IGST)',
  });
  assert.equal(g5Inter.totalGstAmount, 50);
  assert.equal(g5Inter.igstAmount, 50);
  assert.equal(g5Inter.cgstAmount, 0);
  assert.equal(g5Inter.grandTotal, 1050);

  const gCustom = calculateGstBreakup({
    subtotal: 1000,
    transportFee: 0,
    otherCharges: 0,
    discount: 0,
    gstEnabled: true,
    gstRate: 14.5,
    gstMode: 'Intra-State (CGST + SGST)',
  });
  assert.equal(gCustom.totalGstAmount, 145);
  assert.equal(gCustom.cgstAmount, 72.5);
  assert.equal(gCustom.sgstAmount, 72.5);
  assert.equal(gCustom.grandTotal, 1145);

  const gDisabled = calculateGstBreakup({
    subtotal: 1000,
    transportFee: 100,
    otherCharges: 0,
    discount: 0,
    gstEnabled: false,
    gstRate: 18,
    gstMode: 'Intra-State (CGST + SGST)',
  });
  assert.equal(gDisabled.totalGstAmount, 0);
  assert.equal(gDisabled.grandTotal, 1100);
});

test('Previously created invoices keep their original GST rate & totals after Admin Settings GST rate changes', () => {
  let state = makeBaseState(18);
  const custRes = createCustomer(state, {
    name: 'Kaveri Welding',
    mobile: '9876543210',
    address: 'Cheyyar',
    type: 'Commercial',
    notes: '',
  });
  assert.equal(custRes.ok, true);
  state = custRes.state;

  const cylRes = addCylinder(
    state,
    {
      cylinderNumber: 'OXY-1001',
      type: 'Oxygen',
      cylinderSize: 'D',
      status: 'Full – Available',
    },
    'Admin'
  );
  assert.equal(cylRes.ok, true);
  state = cylRes.state;

  const invRes = createInvoice(
    state,
    {
      billDate: '2026-12-20',
      customerId: custRes.data.id,
      outLines: [
        {
          cylinderType: 'Oxygen',
          cylinderSize: 'D',
          quantity: 1,
          pricePerCylinder: 1000,
          cylinderNumbers: ['OXY-1001'],
        },
      ],
      inLines: [],
      transportFee: 0,
      otherCharges: 0,
      discount: 0,
      gstEnabled: true,
      gstRate: state.settings.defaultGstRate,
      gstMode: 'Intra-State (CGST + SGST)',
      paymentMode: 'Cash',
      amountPaid: 1180,
    },
    'Admin'
  );
  assert.equal(invRes.ok, true);
  state = invRes.state;

  const settingsRes = updateSettings(state, { ...state.settings, defaultGstRate: 12 });
  assert.equal(settingsRes.ok, true);
  state = settingsRes.state;

  assert.equal(state.settings.defaultGstRate, 12);
  assert.equal(state.invoices[0].gstRate, 18);
  assert.equal(state.invoices[0].grandTotal, 1180);
});

test('Manual cylinder registration prevents duplicates and never overwrites existing records', () => {
  let state = makeBaseState(18);
  const first = addCylinder(
    state,
    {
      cylinderNumber: 'da-202',
      type: 'DA',
      cylinderSize: 'B',
      status: 'Full – Available',
    },
    'Admin'
  );
  assert.equal(first.ok, true);
  state = first.state;

  const dup = addCylinder(
    state,
    {
      cylinderNumber: 'DA-202',
      type: 'Oxygen',
      cylinderSize: 'D',
      status: 'Full – Available',
    },
    'Admin'
  );
  assert.equal(dup.ok, false);
  assert.match(dup.error, /already registered|Duplicate/i);
  assert.equal(state.cylinders.length, 1);
  assert.equal(state.cylinders[0].type, 'DA');
});

test('Historical manual customer record tags data cleanly, updates ledger/stock, and does not inflate today sales', () => {
  const today = new Date();
  const todayISO = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(
    2,
    '0'
  )}-${String(today.getDate()).padStart(2, '0')}`;

  let state = makeBaseState(18);
  const res = createHistoricalCustomerRecord(
    state,
    {
      customer: {
        name: 'Balaji Engineering',
        mobile: '9123456789',
        address: 'Vandavasi Road',
        type: 'Commercial',
      },
      billDate: todayISO,
      billNumber: 'OLD-2025-88',
      outLines: [
        {
          cylinderType: 'Oxygen',
          cylinderSize: 'D',
          quantity: 2,
          pricePerCylinder: 500,
          cylinderNumbers: ['OLD-OX-01', 'OLD-OX-02'],
        },
      ],
      inLines: [
        {
          cylinderType: 'Oxygen',
          cylinderSize: 'D',
          quantity: 1,
          cylinderNumbers: [],
        },
      ],
      previousOutstandingSubtotal: 2500,
      transportFee: 0,
      discount: 0,
      gstEnabled: true,
      gstRate: 18,
      gstMode: 'Intra-State (CGST + SGST)',
      previousPayments: [
        {
          paymentDate: '2026-10-01',
          amount: 1000,
          paymentMode: 'Cash',
          reference: 'OLD-RCPT-1',
        },
      ],
    },
    'Admin'
  );

  assert.equal(res.ok, true);
  state = res.state;

  // Verify historical tags
  assert.equal(res.data.invoice.isHistorical, true);
  assert.equal(res.data.invoice.entrySource, 'HISTORICAL_MANUAL');
  assert.equal(res.data.invoice.grandTotal, 2950); // 2500 + 18% GST (450)
  assert.equal(res.data.invoice.amountPaid, 1000);
  assert.equal(res.data.invoice.balanceDue, 1950);
  assert.equal(res.data.payments[0].isHistorical, true);
  assert.equal(res.data.payments[0].entrySource, 'HISTORICAL_MANUAL');

  // Verify ledger & pending empties (2 OUT - 1 IN = 1 pending)
  const ledger = getCustomerLedgerSummary(state, res.data.customer.id);
  assert.ok(ledger);
  assert.equal(ledger.currentPendingEmpty, 1);
  assert.equal(ledger.outstandingCredit, 1950);

  // Verify live dashboard metrics include customer balance/pending empties, NOT today's live sales
  const metrics = computeDashboardMetrics(state);
  assert.equal(metrics.totalCustomers, 1);
  assert.equal(metrics.totalOutstandingCredit, 1950);
  assert.equal(metrics.totalPendingEmptyReturns, 1);
  assert.equal(metrics.totalCylindersWithCustomers, 2);
  assert.equal(metrics.todaysBillsCount, 0);
  assert.equal(metrics.todaysSales, 0);

  // Duplicate existing cylinder number in another historical entry must fail safely
  const dupHist = createHistoricalCustomerRecord(
    state,
    {
      customer: {
        name: 'Another Workshop',
        mobile: '9988776655',
        address: 'Cheyyar',
        type: 'Commercial',
      },
      billDate: '2026-10-05',
      outLines: [
        {
          cylinderType: 'Oxygen',
          cylinderSize: 'D',
          quantity: 1,
          pricePerCylinder: 500,
          cylinderNumbers: ['OLD-OX-01'],
        },
      ],
      inLines: [],
      previousOutstandingSubtotal: 500,
      transportFee: 0,
      discount: 0,
      gstEnabled: false,
      gstRate: 18,
      gstMode: 'Intra-State (CGST + SGST)',
      previousPayments: [],
    },
    'Admin'
  );
  assert.equal(dupHist.ok, false);
  assert.match(dupHist.error, /already exists|never overwritten/i);
});

test('Migration 003, default settings, and single-page A4 print layout match upgrade requirements', () => {
  const root = path.resolve(import.meta.dirname, '..');
  const mig003 = fs.readFileSync(
    path.join(root, 'supabase', 'migrations', '003_historical_records_and_gst18.sql'),
    'utf8'
  );
  assert.match(mig003, /SET DEFAULT 18\.00/i);
  assert.match(mig003, /CREATE OR REPLACE FUNCTION public\.rpc_add_historical_customer_record/i);
  assert.match(mig003, /REVOKE ALL ON FUNCTION public\.rpc_add_historical_customer_record\(jsonb\) FROM PUBLIC, anon;/i);
  assert.match(mig003, /GRANT EXECUTE ON FUNCTION public\.rpc_add_historical_customer_record\(jsonb\) TO authenticated;/i);
  assert.match(mig003, /Duplicate cylinder number/i);

  const mockDb = fs.readFileSync(path.join(root, 'src', 'data', 'mockDatabase.ts'), 'utf8');
  assert.match(mockDb, /defaultGstRate:\s*18/);

  const invoicePreview = fs.readFileSync(
    path.join(root, 'src', 'components', 'InvoicePreview.tsx'),
    'utf8'
  );
  assert.match(invoicePreview, /a4-invoice-sheet/);
  assert.match(invoicePreview, /invoice-signature-block/);
  assert.match(invoicePreview, /Authorized Signature/);
  assert.doesNotMatch(invoicePreview, /optional-signature-name"[\s\S]*?required/);
  assert.match(invoicePreview, /CGST/);
  assert.match(invoicePreview, /SGST/);
  assert.match(invoicePreview, /IGST/);
});

test('Simple Old Customer opening balance & 5-gas A/B/D empty return balances count once and chain with live billing', () => {
  const today = new Date();
  const todayISO = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(
    2,
    '0'
  )}-${String(today.getDate()).padStart(2, '0')}`;

  let state = makeBaseState(18);

  // 1. Add stock cylinders for a subsequent live invoice (stock must remain accurate)
  for (const num of ['OX-1', 'OX-2', 'OX-3']) {
    const cRes = addCylinder(
      state,
      { cylinderNumber: num, type: 'Oxygen', cylinderSize: 'D', status: 'Full – Available' },
      'Admin'
    );
    assert.equal(cRes.ok, true);
    state = cRes.state;
  }

  // 2. Old customer entered via simplified screen: Name + Mobile + ₹0 balance + multiple gas pending empties
  const emptyOnlyRes = createHistoricalCustomerRecord(
    state,
    {
      customer: {
        name: 'Cheyyar Fabrication',
        mobile: '9443322110',
        address: '',
        type: 'Commercial',
      },
      billDate: todayISO,
      outLines: [
        { cylinderType: 'Oxygen', cylinderSize: 'A', quantity: 1, pricePerCylinder: 0, cylinderNumbers: [] },
        { cylinderType: 'Carbon Dioxide', cylinderSize: 'B', quantity: 2, pricePerCylinder: 0, cylinderNumbers: [] },
        { cylinderType: 'Nitrogen', cylinderSize: 'D', quantity: 1, pricePerCylinder: 0, cylinderNumbers: [] },
        { cylinderType: 'Argon', cylinderSize: 'B', quantity: 1, pricePerCylinder: 0, cylinderNumbers: [] },
        { cylinderType: 'DA', cylinderSize: 'D', quantity: 2, pricePerCylinder: 0, cylinderNumbers: [] },
      ],
      inLines: [],
      previousOutstandingSubtotal: 0,
      transportFee: 0,
      discount: 0,
      gstEnabled: false,
      gstRate: 18,
      gstMode: 'Intra-State (CGST + SGST)',
      previousPayments: [],
    },
    'Staff'
  );
  assert.equal(emptyOnlyRes.ok, true);
  state = emptyOnlyRes.state;

  const emptyOnlyLedger = getCustomerLedgerSummary(state, emptyOnlyRes.data.customer.id);
  assert.ok(emptyOnlyLedger);
  assert.equal(emptyOnlyLedger.outstandingCredit, 0);
  assert.equal(emptyOnlyLedger.currentPendingEmpty, 7);
  assert.equal(emptyOnlyLedger.pendingBySize['Oxygen::A'], 1);
  assert.equal(emptyOnlyLedger.pendingBySize['Carbon Dioxide::B'], 2);
  assert.equal(emptyOnlyLedger.pendingBySize['Nitrogen::D'], 1);
  assert.equal(emptyOnlyLedger.pendingBySize['Argon::B'], 1);
  assert.equal(emptyOnlyLedger.pendingBySize['DA::D'], 2);

  // Stock cylinders count unchanged (still 3 Full – Available)
  assert.equal(
    state.cylinders.filter((c) => c.status === 'Full – Available').length,
    3
  );

  // 3. Old customer with ₹2,000 Pending Balance AND 3 Oxygen D Pending Empties
  const cust2Res = createHistoricalCustomerRecord(
    state,
    {
      customer: {
        name: 'Kaveri Lathes',
        mobile: '9887766554',
        address: 'Arni Road',
        type: 'Commercial',
      },
      billDate: todayISO,
      outLines: [
        { cylinderType: 'Oxygen', cylinderSize: 'D', quantity: 3, pricePerCylinder: 0, cylinderNumbers: [] },
      ],
      inLines: [],
      previousOutstandingSubtotal: 2000,
      transportFee: 0,
      discount: 0,
      gstEnabled: false,
      gstRate: 18,
      gstMode: 'Intra-State (CGST + SGST)',
      previousPayments: [],
    },
    'Staff'
  );
  assert.equal(cust2Res.ok, true);
  state = cust2Res.state;

  // Allow editing customer later even when address is empty
  const editRes = updateCustomer(state, emptyOnlyRes.data.customer.id, {
    name: 'Cheyyar Fabrication Works',
    address: '',
  });
  assert.equal(editRes.ok, true);
  state = editRes.state;

  // Duplicate mobile must be rejected cleanly
  const dupMobileRes = createHistoricalCustomerRecord(
    state,
    {
      customer: {
        name: 'Duplicate Shop',
        mobile: '9887766554',
        address: '',
        type: 'Commercial',
      },
      billDate: todayISO,
      outLines: [],
      inLines: [],
      previousOutstandingSubtotal: 500,
      transportFee: 0,
      discount: 0,
      gstEnabled: false,
      gstRate: 18,
      gstMode: 'Intra-State (CGST + SGST)',
      previousPayments: [],
    },
    'Staff'
  );
  assert.equal(dupMobileRes.ok, false);
  assert.match(dupMobileRes.error, /already saved/i);

  // 4. Subsequent live invoice for Kaveri Lathes: issue 1 Oxygen D (₹500 credit)
  const liveBillRes = createInvoice(
    state,
    {
      billDate: todayISO,
      customerId: cust2Res.data.customer.id,
      outLines: [
        {
          cylinderType: 'Oxygen',
          cylinderSize: 'D',
          quantity: 1,
          pricePerCylinder: 500,
          cylinderNumbers: ['OX-1'],
        },
      ],
      inLines: [],
      transportFee: 0,
      otherCharges: 0,
      discount: 0,
      gstEnabled: false,
      gstRate: 18,
      gstMode: 'Intra-State (CGST + SGST)',
      paymentMode: 'Credit',
      amountPaid: 0,
    },
    'Staff'
  );
  assert.equal(liveBillRes.ok, true);
  state = liveBillRes.state;

  // Opening balance counted exact ONCE: 2000 + 500 = 2500; Empty: 3 + 1 = 4
  const kaveriLedger = getCustomerLedgerSummary(state, cust2Res.data.customer.id);
  assert.ok(kaveriLedger);
  assert.equal(kaveriLedger.outstandingCredit, 2500);
  assert.equal(kaveriLedger.currentPendingEmpty, 4);

  // Dashboard metrics: Today's Sales must reflect ONLY ₹500 live bill, NOT ₹2000 historical opening balance
  const metrics = computeDashboardMetrics(state);
  assert.equal(metrics.todaysBillsCount, 1);
  assert.equal(metrics.todaysSales, 500);
  assert.equal(metrics.totalOutstandingCredit, 2500);
  assert.equal(metrics.totalPendingEmptyReturns, 11); // 7 + 4
});

test('Customers can be created without selecting Customer Type while preserving existing customer records', () => {
  let state = makeBaseState(18);
  const res = createCustomer(state, {
    name: 'Sri Amman Stores',
    mobile: '9876501234',
    address: '',
    notes: '',
  });
  assert.equal(res.ok, true);
  assert.equal(res.data.name, 'Sri Amman Stores');
  assert.ok(res.data.type === 'Domestic' || res.data.type === 'Commercial');
  state = res.state;

  const histRes = createHistoricalCustomerRecord(
    state,
    {
      customer: {
        name: 'Vellore Metals',
        mobile: '9876505678',
        address: '',
      },
      billDate: '2026-12-20',
      outLines: [],
      inLines: [],
      previousOutstandingSubtotal: 750,
      transportFee: 0,
      discount: 0,
      gstEnabled: false,
      gstRate: 18,
      gstMode: 'Intra-State (CGST + SGST)',
      previousPayments: [],
    },
    'Staff'
  );
  assert.equal(histRes.ok, true);
  assert.equal(histRes.data.invoice.balanceDue, 750);
  assert.ok(histRes.data.customer.type === 'Domestic' || histRes.data.customer.type === 'Commercial');
});

test('InvoicePrint layout includes exact green OUT, red IN, blue Previous Pending, and A4 single-page CSS', () => {
  const root = path.resolve(import.meta.dirname, '..');
  const preview = fs.readFileSync(
    path.join(root, 'src', 'components', 'InvoicePreview.tsx'),
    'utf8'
  );
  const indexCss = fs.readFileSync(path.join(root, 'src', 'index.css'), 'utf8');
  const layout = fs.readFileSync(
    path.join(root, 'src', 'layouts', 'MainLayout.tsx'),
    'utf8'
  );

  // Exact headings & colour treatments
  assert.match(preview, /OUT – Full Cylinders Given To Customer/);
  assert.match(preview, /IN – Empty Cylinders Received From Customers/);
  assert.match(preview, /Previous Pending/);
  assert.match(preview, /text-emerald-700/); // Green OUT cylinder numbers & heading
  assert.match(preview, /text-rose-700/); // Red IN cylinder numbers & heading
  assert.match(preview, /text-blue-700/); // Blue Previous Pending

  // Signature visibility defaults hidden unless enabled for this invoice
  assert.match(preview, /showSignatureSection\s*=\s*Boolean\(invoice\.showAuthorizedSignature\)/);
  assert.match(preview, /\{showSignatureSection \?/);
  assert.match(indexCss, /min-height:\s*278mm/);
  assert.match(indexCss, /data-density="airy"/);
  assert.match(indexCss, /data-density="tight"/);

  const newBilling = fs.readFileSync(
    path.join(root, 'src', 'pages', 'NewBillingPage.tsx'),
    'utf8'
  );
  assert.match(newBilling, /Show Authorized Signature on Invoice/);

  const mig004 = fs.readFileSync(
    path.join(root, 'supabase', 'migrations', '004_invoice_signature_visibility.sql'),
    'utf8'
  );
  assert.match(mig004, /show_authorized_signature boolean NOT NULL DEFAULT false/i);
  assert.match(mig004, /REVOKE ALL ON FUNCTION public\.rpc_create_invoice\(jsonb\) FROM PUBLIC, anon;/i);
  assert.match(mig004, /GRANT EXECUTE ON FUNCTION public\.rpc_create_invoice\(jsonb\) TO authenticated;/i);

  const cylSections = preview.slice(
    preview.indexOf('OUT – Full Cylinders Given To Customer'),
    preview.indexOf('Empty Cylinder Balance Summary')
  );
  assert.doesNotMatch(cylSections, /border-emerald-|border-rose-|bg-emerald-|bg-rose-/);

  // A4 portrait single-page print rules & sidebar padding reset
  assert.match(indexCss, /size:\s*A4\s+portrait/);
  assert.match(indexCss, /print-color-adjust:\s*exact/);
  assert.match(layout, /print:pl-0/);
  assert.match(layout, /print:p-0/);
});

test('getCustomerPreviousPendingBeforeInvoice calculates prior pending balance accurately across bills', () => {
  let state = makeBaseState(18);
  const custRes = createCustomer(state, {
    name: 'Arni Engineering',
    mobile: '9944112233',
    address: 'Arni Main Road',
    notes: '',
  });
  assert.equal(custRes.ok, true);
  state = custRes.state;

  const c1 = addCylinder(
    state,
    { cylinderNumber: 'AR-01', type: 'Oxygen', cylinderSize: 'D', status: 'Full – Available' },
    'Staff'
  );
  state = c1.state;
  const c2 = addCylinder(
    state,
    { cylinderNumber: 'AR-02', type: 'Oxygen', cylinderSize: 'D', status: 'Full – Available' },
    'Staff'
  );
  state = c2.state;

  // Bill 1 on 2026-12-10: ₹1000 Credit (Previous Pending = ₹0)
  const inv1 = createInvoice(
    state,
    {
      billDate: '2026-12-10',
      customerId: custRes.data.id,
      outLines: [
        {
          cylinderType: 'Oxygen',
          cylinderSize: 'D',
          quantity: 1,
          pricePerCylinder: 1000,
          cylinderNumbers: ['AR-01'],
        },
      ],
      inLines: [],
      transportFee: 0,
      otherCharges: 0,
      discount: 0,
      gstEnabled: false,
      gstRate: 18,
      gstMode: 'Intra-State (CGST + SGST)',
      paymentMode: 'Credit',
      amountPaid: 0,
    },
    'Staff'
  );
  assert.equal(inv1.ok, true);
  state = inv1.state;

  assert.equal(getCustomerPreviousPendingBeforeInvoice(state, inv1.data), 0);

  // Bill 2 on 2026-12-20: ₹800 Partial Payment ₹300 -> Previous Pending before Bill 2 must be ₹1000
  const inv2 = createInvoice(
    state,
    {
      billDate: '2026-12-20',
      customerId: custRes.data.id,
      outLines: [
        {
          cylinderType: 'Oxygen',
          cylinderSize: 'D',
          quantity: 1,
          pricePerCylinder: 800,
          cylinderNumbers: ['AR-02'],
        },
      ],
      inLines: [],
      transportFee: 0,
      otherCharges: 0,
      discount: 0,
      gstEnabled: false,
      gstRate: 18,
      gstMode: 'Intra-State (CGST + SGST)',
      paymentMode: 'Partial Payment',
      amountPaid: 300,
    },
    'Staff'
  );
  assert.equal(inv2.ok, true);
  state = inv2.state;

  assert.equal(getCustomerPreviousPendingBeforeInvoice(state, inv2.data), 1000);
  assert.equal(inv1.data.showAuthorizedSignature, false);
  assert.equal(inv2.data.showAuthorizedSignature, false);

  // Invoice 3 with Show Authorized Signature enabled preserves its preference while old bills stay false
  const c3 = addCylinder(
    state,
    { cylinderNumber: 'AR-03', type: 'Oxygen', cylinderSize: 'D', status: 'Full – Available' },
    'Staff'
  );
  state = c3.state;
  const inv3 = createInvoice(
    state,
    {
      billDate: '2026-12-21',
      customerId: custRes.data.id,
      outLines: [
        {
          cylinderType: 'Oxygen',
          cylinderSize: 'D',
          quantity: 1,
          pricePerCylinder: 600,
          cylinderNumbers: ['AR-03'],
        },
      ],
      inLines: [],
      transportFee: 0,
      otherCharges: 0,
      discount: 0,
      gstEnabled: false,
      gstRate: 18,
      gstMode: 'Intra-State (CGST + SGST)',
      paymentMode: 'Cash',
      amountPaid: 600,
      showAuthorizedSignature: true,
    },
    'Staff'
  );
  assert.equal(inv3.ok, true);
  assert.equal(inv3.data.showAuthorizedSignature, true);
  assert.equal(inv1.data.showAuthorizedSignature, false);
  // Preview before Bill 4 should show ₹1000 + ₹500 = ₹1500 total outstanding prior pending
  assert.equal(
    getCustomerPreviousPendingBeforeInvoice(inv3.state, { ...inv3.data, id: 'PREVIEW' }),
    1500
  );
});

test('getInvoiceDensityConfig adapts spacing dynamically from small airy bills to large tight bills', () => {
  const baseInv: Invoice = {
    id: 'INV-DENS',
    billNumber: 'SE-2026-0001',
    billDate: '2026-12-31',
    createdAt: '2026-12-31T10:00:00',
    customerId: 'CUST-1001',
    customerName: 'Sri Murugan Workshop',
    customerMobile: '9876543210',
    customerAddress: 'Cheyyar',
    customerType: 'Commercial',
    outLines: [
      {
        id: 'ol-1',
        cylinderType: 'Oxygen',
        cylinderSize: 'D',
        quantity: 2,
        pricePerCylinder: 650,
        cylinderNumbers: ['OX-101', 'OX-102'],
        lineTotal: 1300,
      },
    ],
    inLines: [],
    allOutCylinderNumbers: ['OX-101', 'OX-102'],
    allInCylinderNumbers: [],
    emptyBalances: [
      {
        cylinderType: 'Oxygen',
        cylinderSize: 'D',
        previousPending: 0,
        fullOutQty: 2,
        emptyInQty: 0,
        currentPending: 2,
      },
    ],
    totalPreviousPendingEmpty: 0,
    totalCurrentPendingEmpty: 2,
    subtotal: 1300,
    transportFee: 100,
    otherCharges: 0,
    discount: 0,
    gstEnabled: false,
    gstRate: 18,
    gstMode: 'Intra-State (CGST + SGST)',
    cgstAmount: 0,
    sgstAmount: 0,
    igstAmount: 0,
    totalGstAmount: 0,
    grandTotal: 1400,
    amountPaid: 1400,
    balanceDue: 0,
    paymentMode: 'Cash',
    paymentStatus: 'Paid',
    status: 'Posted',
    createdBy: 'Staff',
    showAuthorizedSignature: false,
  };

  assert.equal(getInvoiceDensityConfig(baseInv).density, 'airy');

  const mediumOut = Array.from({ length: 12 }, (_, i) => `OX-${200 + i}`);
  const mediumIn = Array.from({ length: 6 }, (_, i) => `CO-${300 + i}`);
  const mediumInv: Invoice = {
    ...baseInv,
    outLines: [
      { ...baseInv.outLines[0], quantity: 12, cylinderNumbers: mediumOut, lineTotal: 7800 },
      { id: 'ol-2', cylinderType: 'Carbon Dioxide', cylinderSize: 'B', quantity: 2, pricePerCylinder: 500, cylinderNumbers: ['C-1', 'C-2'], lineTotal: 1000 },
    ],
    inLines: [
      { id: 'il-1', cylinderType: 'Carbon Dioxide', cylinderSize: 'B', quantity: 6, cylinderNumbers: mediumIn },
    ],
    allOutCylinderNumbers: [...mediumOut, 'C-1', 'C-2'],
    allInCylinderNumbers: mediumIn,
    gstEnabled: true,
    showAuthorizedSignature: true,
  };
  assert.equal(getInvoiceDensityConfig(mediumInv).density, 'standard');

  const largeOut = Array.from({ length: 34 }, (_, i) => `OX-${1000 + i}`);
  const largeIn = Array.from({ length: 16 }, (_, i) => `IN-${2000 + i}`);
  const largeInv: Invoice = {
    ...mediumInv,
    customerName: 'Sri Mahalakshmi Industrial Engineering & Fabrication Enterprises Private Limited',
    customerAddress:
      'Plot No. 48/B, SIDCO Industrial Estate Phase II, Vandavasi High Road, Cheyyar, Thiruvannamalai District, Tamil Nadu - 604407',
    notes: 'Deliver both morning and afternoon batch cylinders to Gate 2 and collect returned empty shells with gate pass.',
    outLines: [
      { id: 'ol-1', cylinderType: 'Oxygen', cylinderSize: 'D', quantity: 14, pricePerCylinder: 650, cylinderNumbers: largeOut.slice(0, 14), lineTotal: 9100 },
      { id: 'ol-2', cylinderType: 'Carbon Dioxide', cylinderSize: 'B', quantity: 10, pricePerCylinder: 500, cylinderNumbers: largeOut.slice(14, 24), lineTotal: 5000 },
      { id: 'ol-3', cylinderType: 'Nitrogen', cylinderSize: 'D', quantity: 10, pricePerCylinder: 700, cylinderNumbers: largeOut.slice(24, 34), lineTotal: 7000 },
    ],
    inLines: [
      { id: 'il-1', cylinderType: 'Oxygen', cylinderSize: 'D', quantity: 8, cylinderNumbers: largeIn.slice(0, 8) },
      { id: 'il-2', cylinderType: 'Carbon Dioxide', cylinderSize: 'B', quantity: 8, cylinderNumbers: largeIn.slice(8, 16) },
    ],
    emptyBalances: [
      { cylinderType: 'Oxygen', cylinderSize: 'D', previousPending: 4, fullOutQty: 14, emptyInQty: 8, currentPending: 10 },
      { cylinderType: 'Carbon Dioxide', cylinderSize: 'B', previousPending: 2, fullOutQty: 10, emptyInQty: 8, currentPending: 4 },
      { cylinderType: 'Nitrogen', cylinderSize: 'D', previousPending: 0, fullOutQty: 10, emptyInQty: 0, currentPending: 10 },
    ],
    allOutCylinderNumbers: largeOut,
    allInCylinderNumbers: largeIn,
  };
  assert.equal(getInvoiceDensityConfig(largeInv).density, 'tight');
});
