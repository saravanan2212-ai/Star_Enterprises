import React, { useMemo, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { useErp } from '../context/ErpContext';
import { exportToCSV } from '../utils/csvExport';
import {
  daysAgoISO,
  formatCurrency,
  formatCylinderSize,
  formatDateDisplay,
  formatDateTimeDisplay,
  formatTypeAndSizeKey,
  getTodayISO,
  round2,
} from '../utils/formatters';

type ReportKey =
  | 'daily_sales'
  | 'weekly_sales'
  | 'monthly_sales'
  | 'customer_wise'
  | 'full_stock'
  | 'empty_stock'
  | 'pending_empty'
  | 'cylinder_movement'
  | 'transport'
  | 'gst'
  | 'credit_outstanding'
  | 'payment_collection';

const REPORT_TABS: Array<{ key: ReportKey; label: string }> = [
  { key: 'daily_sales', label: 'Daily Sales Report' },
  { key: 'weekly_sales', label: 'Weekly Sales Report' },
  { key: 'monthly_sales', label: 'Monthly Sales Report' },
  { key: 'customer_wise', label: 'Customer-wise Report' },
  { key: 'full_stock', label: 'Full Cylinder Stock' },
  { key: 'empty_stock', label: 'Empty Cylinder Stock' },
  { key: 'pending_empty', label: 'Pending Empty Return' },
  { key: 'cylinder_movement', label: 'Cylinder Movement' },
  { key: 'transport', label: 'Transport Collection' },
  { key: 'gst', label: 'GST Report' },
  { key: 'credit_outstanding', label: 'Credit / Outstanding' },
  { key: 'payment_collection', label: 'Payment Collection' },
];

export const ReportsPage: React.FC = () => {
  const { state, getLedgerSummary } = useErp();

  const [activeReport, setActiveReport] = useState<ReportKey>('daily_sales');
  const [dateFrom, setDateFrom] = useState(daysAgoISO(30));
  const [dateTo, setDateTo] = useState(getTodayISO());

  const today = getTodayISO();
  const weekAgo = daysAgoISO(7);
  const monthPrefix = today.slice(0, 7);

  const postedInvoices = useMemo(
    () => state.invoices.filter((i) => i.status === 'Posted'),
    [state.invoices]
  );

  const reportPayload = useMemo((): {
    title: string;
    headers: string[];
    rows: Array<Array<string | number>>;
  } => {
    const inRange = (d: string) => {
      const part = d.split('T')[0];
      if (dateFrom && part < dateFrom) return false;
      if (dateTo && part > dateTo) return false;
      return true;
    };

    switch (activeReport) {
      case 'daily_sales': {
        const list = postedInvoices.filter((i) => i.billDate === today);
        return {
          title: `Daily Sales Report (${formatDateDisplay(today)})`,
          headers: ['Bill #', 'Date', 'Customer', 'Cyl OUT', 'Cyl IN', 'Subtotal', 'Transport', 'GST', 'Grand Total', 'Paid', 'Balance'],
          rows: list.map((i) => [
            i.billNumber,
            i.billDate,
            i.customerName,
            i.allOutCylinderNumbers.join(' '),
            i.allInCylinderNumbers.join(' '),
            i.subtotal,
            i.transportFee,
            i.totalGstAmount,
            i.grandTotal,
            i.amountPaid,
            i.balanceDue,
          ]),
        };
      }
      case 'weekly_sales': {
        const list = postedInvoices.filter((i) => i.billDate >= weekAgo && i.billDate <= today);
        return {
          title: `Weekly Sales Report (${formatDateDisplay(weekAgo)} – ${formatDateDisplay(today)})`,
          headers: ['Bill #', 'Date', 'Customer', 'Type', 'Grand Total', 'Paid', 'Balance Due'],
          rows: list.map((i) => [
            i.billNumber,
            i.billDate,
            i.customerName,
            i.customerType,
            i.grandTotal,
            i.amountPaid,
            i.balanceDue,
          ]),
        };
      }
      case 'monthly_sales': {
        const list = postedInvoices.filter((i) => i.billDate.startsWith(monthPrefix));
        return {
          title: `Monthly Sales Report (${monthPrefix})`,
          headers: ['Bill #', 'Date', 'Customer', 'Subtotal', 'Transport', 'GST', 'Grand Total', 'Payment Status'],
          rows: list.map((i) => [
            i.billNumber,
            i.billDate,
            i.customerName,
            i.subtotal,
            i.transportFee,
            i.totalGstAmount,
            i.grandTotal,
            i.paymentStatus,
          ]),
        };
      }
      case 'customer_wise': {
        const ledgers = state.customers
          .map((c) => getLedgerSummary(c.id))
          .filter((l): l is NonNullable<typeof l> => Boolean(l));
        return {
          title: 'Customer-wise Summary Report',
          headers: ['Customer ID', 'Name', 'Type', 'Mobile', 'Full Received', 'Empty Returned', 'Pending Empty', 'Total Purchases', 'Total Paid', 'Credit Due'],
          rows: ledgers.map((l) => [
            l.customer.id,
            l.customer.name,
            l.customer.type,
            l.customer.mobile,
            l.totalFullReceived,
            l.totalEmptyReturned,
            l.currentPendingEmpty,
            l.totalPurchases,
            l.totalPayments,
            l.outstandingCredit,
          ]),
        };
      }
      case 'full_stock': {
        const list = state.cylinders.filter((c) => c.status === 'Full – Available');
        return {
          title: 'Full Cylinder Stock Report (Available)',
          headers: ['Cylinder Number', 'Cylinder Type', 'Cylinder Size', 'Status', 'Date Added'],
          rows: list.map((c) => [
            c.cylinderNumber,
            c.type,
            formatCylinderSize(c.cylinderSize),
            c.status,
            c.dateAdded,
          ]),
        };
      }
      case 'empty_stock': {
        const list = state.cylinders.filter(
          (c) => c.status === 'Empty – Returned' || c.status === 'Empty – Waiting for Refill'
        );
        return {
          title: 'Empty Cylinder Stock Report',
          headers: ['Cylinder Number', 'Cylinder Type', 'Cylinder Size', 'Status', 'Last Movement'],
          rows: list.map((c) => [
            c.cylinderNumber,
            c.type,
            formatCylinderSize(c.cylinderSize),
            c.status,
            formatDateTimeDisplay(c.lastMovementDate),
          ]),
        };
      }
      case 'pending_empty': {
        const ledgers = state.customers
          .map((c) => getLedgerSummary(c.id))
          .filter((l): l is NonNullable<typeof l> => Boolean(l && l.currentPendingEmpty > 0));
        return {
          title: 'Pending Empty Return Report',
          headers: ['Customer ID', 'Customer Name', 'Mobile', 'Full Received', 'Empty Returned', 'Pending Empty', 'Breakdown'],
          rows: ledgers.map((l) => [
            l.customer.id,
            l.customer.name,
            l.customer.mobile,
            l.totalFullReceived,
            l.totalEmptyReturned,
            l.currentPendingEmpty,
            Object.entries(l.pendingBySize)
              .filter(([, q]) => q > 0)
              .map(([k, q]) => `${formatTypeAndSizeKey(k)}: ${q}`)
              .join('; '),
          ]),
        };
      }
      case 'cylinder_movement': {
        const list = state.movements.filter((m) => inRange(m.date));
        return {
          title: 'Cylinder Movement Report',
          headers: ['Date', 'Cylinder #', 'Cylinder Type', 'Cylinder Size', 'Previous Status', 'New Status', 'Movement', 'Reference #', 'Customer'],
          rows: list.map((m) => [
            formatDateTimeDisplay(m.date),
            m.cylinderNumber,
            m.cylinderType,
            formatCylinderSize(m.cylinderSize),
            m.previousStatus,
            m.newStatus,
            m.movementType,
            m.referenceNumber,
            m.customerName || '-',
          ]),
        };
      }
      case 'transport': {
        const list = postedInvoices.filter((i) => inRange(i.billDate));
        return {
          title: 'Transport Collection Report',
          headers: ['Bill #', 'Date', 'Customer', 'Cylinders OUT', 'Transport Fee'],
          rows: list.map((i) => [
            i.billNumber,
            i.billDate,
            i.customerName,
            i.allOutCylinderNumbers.length,
            i.transportFee,
          ]),
        };
      }
      case 'gst': {
        const list = postedInvoices.filter((i) => i.gstEnabled && inRange(i.billDate));
        return {
          title: 'GST Tax Report',
          headers: ['Bill #', 'Date', 'Customer', 'Tax Mode', 'GST %', 'CGST', 'SGST', 'IGST', 'Total GST', 'Invoice Total'],
          rows: list.map((i) => [
            i.billNumber,
            i.billDate,
            i.customerName,
            i.gstMode,
            i.gstRate,
            i.cgstAmount,
            i.sgstAmount,
            i.igstAmount,
            i.totalGstAmount,
            i.grandTotal,
          ]),
        };
      }
      case 'credit_outstanding': {
        const list = postedInvoices.filter((i) => i.balanceDue > 0 && inRange(i.billDate));
        return {
          title: 'Credit / Outstanding Invoices Report',
          headers: ['Bill #', 'Date', 'Customer', 'Mobile', 'Grand Total', 'Amount Paid', 'Balance Due', 'Status'],
          rows: list.map((i) => [
            i.billNumber,
            i.billDate,
            i.customerName,
            i.customerMobile,
            i.grandTotal,
            i.amountPaid,
            i.balanceDue,
            i.paymentStatus,
          ]),
        };
      }
      case 'payment_collection': {
        const list = state.payments.filter((p) => !p.reversed && inRange(p.paymentDate));
        return {
          title: 'Payment Collection Report',
          headers: ['Receipt #', 'Payment Date', 'Bill #', 'Customer', 'Mode', 'Reference', 'Amount Collected'],
          rows: list.map((p) => [
            p.receiptNumber,
            p.paymentDate,
            p.billNumber,
            p.customerName,
            p.paymentMode,
            p.reference,
            p.amount,
          ]),
        };
      }
    }
  }, [activeReport, dateFrom, dateTo, postedInvoices, state.customers, state.cylinders, state.movements, state.payments, today, weekAgo, monthPrefix, getLedgerSummary]);

  const numericTotalHint = useMemo(() => {
    if (activeReport === 'daily_sales' || activeReport === 'weekly_sales' || activeReport === 'monthly_sales') {
      const idx = reportPayload.headers.indexOf('Grand Total');
      if (idx !== -1) {
        return formatCurrency(
          round2(reportPayload.rows.reduce((s, r) => s + Number(r[idx] || 0), 0))
        );
      }
    }
    if (activeReport === 'transport') {
      return formatCurrency(
        round2(reportPayload.rows.reduce((s, r) => s + Number(r[4] || 0), 0))
      );
    }
    if (activeReport === 'gst') {
      return formatCurrency(
        round2(reportPayload.rows.reduce((s, r) => s + Number(r[8] || 0), 0))
      );
    }
    if (activeReport === 'credit_outstanding') {
      return formatCurrency(
        round2(reportPayload.rows.reduce((s, r) => s + Number(r[6] || 0), 0))
      );
    }
    if (activeReport === 'payment_collection') {
      return formatCurrency(
        round2(reportPayload.rows.reduce((s, r) => s + Number(r[6] || 0), 0))
      );
    }
    return null;
  }, [activeReport, reportPayload]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 no-print">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Business & Inventory Reports</h2>
          <p className="text-xs text-slate-500">
            12 operational, tax, stock, and financial reports with date filtering and CSV export.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() =>
              exportToCSV(
                `star-enterprises-${activeReport}-${today}`,
                reportPayload.headers,
                reportPayload.rows
              )
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg"
          >
            <Printer className="w-3.5 h-3.5" />
            Print
          </button>
        </div>
      </div>

      {/* Report Tabs */}
      <div className="bg-white rounded-xl border border-slate-200 p-3 flex flex-wrap gap-1.5 no-print">
        {REPORT_TABS.map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setActiveReport(tab.key)}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
              activeReport === tab.key
                ? 'bg-[#0F2744] text-white'
                : 'bg-slate-50 text-slate-700 hover:bg-slate-100 border border-slate-200'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Date Range Filters */}
      <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-4 no-print">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2 text-xs">
            <span className="font-semibold text-slate-600">From:</span>
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs"
            />
          </div>
          <div className="flex items-center gap-2 text-xs">
            <span className="font-semibold text-slate-600">To:</span>
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="px-2.5 py-1.5 border border-slate-300 rounded-lg text-xs"
            />
          </div>
        </div>
        {numericTotalHint && (
          <div className="text-xs font-semibold text-slate-600">
            Report Total:{' '}
            <span className="text-sm font-extrabold text-[#0F2744]">{numericTotalHint}</span>
          </div>
        )}
      </div>

      {/* Report Table */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-xs overflow-hidden print-container">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-[#0F2744]">{reportPayload.title}</h3>
            <p className="text-xs text-slate-500">
              {state.settings.companyName} • {reportPayload.rows.length} row(s)
            </p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left border-collapse">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 uppercase">
              <tr>
                {reportPayload.headers.map((h) => (
                  <th key={h} className="px-4 py-2.5 font-bold whitespace-nowrap">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {reportPayload.rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={reportPayload.headers.length}
                    className="px-4 py-8 text-center text-slate-500"
                  >
                    No records found for the selected report & date range.
                  </td>
                </tr>
              ) : (
                reportPayload.rows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-slate-50/70">
                    {row.map((cell, cIdx) => (
                      <td key={cIdx} className="px-4 py-2.5 text-slate-700 whitespace-nowrap">
                        {typeof cell === 'number' &&
                        (reportPayload.headers[cIdx].includes('Total') ||
                          reportPayload.headers[cIdx].includes('Amount') ||
                          reportPayload.headers[cIdx].includes('Paid') ||
                          reportPayload.headers[cIdx].includes('Due') ||
                          reportPayload.headers[cIdx].includes('Fee') ||
                          reportPayload.headers[cIdx].includes('GST') ||
                          reportPayload.headers[cIdx].includes('Subtotal') ||
                          reportPayload.headers[cIdx].includes('Purchases') ||
                          reportPayload.headers[cIdx].includes('Transport') ||
                          reportPayload.headers[cIdx].includes('Balance'))
                          ? formatCurrency(cell)
                          : cell}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
