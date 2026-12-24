import React from 'react';
import { Download, Printer } from 'lucide-react';
import type { AppSettings, Invoice } from '../types';
import { formatCurrency, formatCylinderSize, formatDateDisplay } from '../utils/formatters';
import { BrandLogo } from './BrandLogo';
import { StatusBadge } from './StatusBadge';

interface InvoicePreviewProps {
  invoice: Invoice;
  settings: AppSettings;
  showActions?: boolean;
}

export const InvoicePreview: React.FC<InvoicePreviewProps> = ({
  invoice,
  settings,
  showActions = true,
}) => {
  const handlePrint = () => {
    window.print();
  };

  const isCompact = settings.invoiceFormat === 'Compact Receipt';

  return (
    <div className="space-y-4">
      {showActions && (
        <div className="flex flex-wrap items-center justify-end gap-3 no-print">
          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0F2744] hover:bg-blue-800 rounded-xl shadow-xs transition-colors"
          >
            <Printer className="w-4 h-4" />
            Print Bill
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-[#0F2744] bg-white border border-slate-300 hover:bg-slate-50 rounded-xl transition-colors"
          >
            <Download className="w-4 h-4" />
            Download PDF
          </button>
        </div>
      )}

      <div
        className={`bg-white border border-slate-200 rounded-2xl shadow-xs print-container text-slate-900 mx-auto ${
          isCompact ? 'max-w-xl p-5' : 'p-6 sm:p-8'
        }`}
      >
        {/* Header with Original Company Logo */}
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-5 border-b-2 border-[#0F2744]">
          <div className="space-y-2">
            <BrandLogo
              companyName={settings.companyName}
              logoUrl={settings.companyLogoUrl}
              size="lg"
            />
            <div className="text-sm text-slate-600 space-y-0.5 max-w-md">
              <p>{settings.companyAddress}</p>
              <p>
                Phone: <span className="font-semibold text-slate-800">{settings.contactNumber}</span>
              </p>
              {settings.gstin && (
                <p>
                  GSTIN: <span className="font-mono font-semibold">{settings.gstin}</span>
                </p>
              )}
            </div>
          </div>

          <div className="sm:text-right space-y-1.5">
            <div className="inline-block px-3 py-1 rounded-md bg-[#0F2744] text-white text-xs font-bold uppercase tracking-wider">
              {invoice.gstEnabled ? 'Tax Invoice' : 'Cylinder Bill'}
            </div>
            <div className="text-xl font-extrabold font-mono text-[#0F2744]">
              {invoice.billNumber}
            </div>
            <div className="text-sm text-slate-600">
              Date:{' '}
              <span className="font-semibold text-slate-900">
                {formatDateDisplay(invoice.billDate)}
              </span>
            </div>
            <div className="flex sm:justify-end gap-2 pt-1">
              <StatusBadge status={invoice.paymentStatus} />
              {invoice.status === 'Cancelled / Reversed' && (
                <StatusBadge status={invoice.status} />
              )}
            </div>
          </div>
        </div>

        {invoice.status === 'Cancelled / Reversed' && (
          <div className="mt-4 p-3 rounded-xl bg-rose-50 border border-rose-200 text-sm text-rose-800">
            <strong>CANCELLED / REVERSED:</strong> {invoice.reversalReason || 'Bill reversed.'}
          </div>
        )}

        {/* Customer Info */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 py-4 border-b border-slate-200 text-sm">
          <div className="bg-slate-50 rounded-xl p-4 border border-slate-200">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">
              Customer Details
            </div>
            <div className="text-base font-bold text-slate-900">{invoice.customerName}</div>
            <div className="text-slate-600 mt-0.5">
              ID: <span className="font-mono font-semibold">{invoice.customerId}</span> •{' '}
              {invoice.customerType}
            </div>
            <div className="text-slate-600 mt-0.5">Mobile: {invoice.customerMobile}</div>
            <div className="text-slate-600 mt-0.5">{invoice.customerAddress}</div>
          </div>

          <div className="bg-slate-50 rounded-xl p-4 border border-slate-200 space-y-1.5">
            <div className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-1">
              Payment Info
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600">Payment Mode:</span>
              <span className="font-semibold text-slate-900">{invoice.paymentMode}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600">GST Applied:</span>
              <span className="font-semibold text-slate-900">
                {invoice.gstEnabled ? `Yes (${invoice.gstRate}%)` : 'No'}
              </span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600">Empty Pending After Bill:</span>
              <span className="font-bold text-amber-700">
                {invoice.totalCurrentPendingEmpty} Cylinder(s)
              </span>
            </div>
          </div>
        </div>

        {/* FULL CYLINDERS OUT */}
        <div className="mt-5">
          <h4 className="text-sm font-bold text-[#0F2744] mb-2">
            OUT — Full Cylinders Given to Customer
          </h4>
          {invoice.outLines.length === 0 ? (
            <p className="text-sm text-slate-500 italic py-1">No full cylinders given.</p>
          ) : (
            <div className="overflow-x-auto border border-slate-200 rounded-xl">
              <table className="w-full text-sm text-left border-collapse">
                <thead className="bg-slate-100 text-slate-700">
                  <tr>
                    <th className="px-3.5 py-2.5 font-bold">Cylinder Type</th>
                    <th className="px-3.5 py-2.5 font-bold">Cylinder Size</th>
                    <th className="px-3.5 py-2.5 font-bold">OUT Cylinder Numbers</th>
                    <th className="px-3.5 py-2.5 font-bold text-right">Qty</th>
                    <th className="px-3.5 py-2.5 font-bold text-right">Price</th>
                    <th className="px-3.5 py-2.5 font-bold text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {invoice.outLines.map((line) => (
                    <tr key={line.id}>
                      <td className="px-3.5 py-2.5 font-semibold text-slate-900 whitespace-nowrap">
                        {line.cylinderType}
                      </td>
                      <td className="px-3.5 py-2.5 font-medium text-slate-700 whitespace-nowrap">
                        {formatCylinderSize(line.cylinderSize)}
                      </td>
                      <td className="px-3.5 py-2.5 font-mono text-blue-800 font-semibold">
                        {line.cylinderNumbers.join(', ')}
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-semibold">{line.quantity}</td>
                      <td className="px-3.5 py-2.5 text-right">
                        {formatCurrency(line.pricePerCylinder)}
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-bold text-slate-900">
                        {formatCurrency(line.lineTotal)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* EMPTY CYLINDERS IN */}
        <div className="mt-5">
          <h4 className="text-sm font-bold text-emerald-800 mb-2">
            IN — Empty Cylinders Received from Customer
          </h4>
          {invoice.inLines.length === 0 ? (
            <p className="text-sm text-slate-500 italic py-1">
              No empty cylinders returned on this bill.
            </p>
          ) : (
            <div className="overflow-x-auto border border-emerald-200 rounded-xl bg-emerald-50/30">
              <table className="w-full text-sm text-left border-collapse">
                <thead className="bg-emerald-50 text-emerald-900">
                  <tr>
                    <th className="px-3.5 py-2.5 font-bold">Cylinder Type</th>
                    <th className="px-3.5 py-2.5 font-bold">Cylinder Size</th>
                    <th className="px-3.5 py-2.5 font-bold">IN Cylinder Numbers</th>
                    <th className="px-3.5 py-2.5 font-bold text-right">Returned Qty</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-emerald-100">
                  {invoice.inLines.map((line) => (
                    <tr key={line.id}>
                      <td className="px-3.5 py-2.5 font-semibold text-slate-900 whitespace-nowrap">
                        {line.cylinderType}
                      </td>
                      <td className="px-3.5 py-2.5 font-medium text-slate-700 whitespace-nowrap">
                        {formatCylinderSize(line.cylinderSize)}
                      </td>
                      <td className="px-3.5 py-2.5 font-mono text-emerald-800 font-semibold">
                        {line.cylinderNumbers.join(', ')}
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-bold text-emerald-800">
                        {line.quantity}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* EMPTY PENDING SUMMARY */}
        <div className="mt-5">
          <h4 className="text-sm font-bold text-slate-800 mb-2">
            Empty Cylinder Balance
          </h4>
          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-sm text-left border-collapse">
              <thead className="bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3.5 py-2 font-bold">Cylinder Type & Size</th>
                  <th className="px-3.5 py-2 font-bold text-right">Previous Pending</th>
                  <th className="px-3.5 py-2 font-bold text-right">+ Full OUT</th>
                  <th className="px-3.5 py-2 font-bold text-right">- Empty IN</th>
                  <th className="px-3.5 py-2 font-bold text-right">Current Pending</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {invoice.emptyBalances.map((bal) => (
                  <tr key={`${bal.cylinderType}-${bal.cylinderSize}`}>
                    <td className="px-3.5 py-2 font-medium">
                      {bal.cylinderType} — {formatCylinderSize(bal.cylinderSize)}
                    </td>
                    <td className="px-3.5 py-2 text-right">{bal.previousPending}</td>
                    <td className="px-3.5 py-2 text-right text-blue-700 font-semibold">
                      +{bal.fullOutQty}
                    </td>
                    <td className="px-3.5 py-2 text-right text-emerald-700 font-semibold">
                      -{bal.emptyInQty}
                    </td>
                    <td className="px-3.5 py-2 text-right font-bold text-[#0F2744]">
                      {bal.currentPending}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* TOTALS */}
        <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-6 items-start">
          <div className="text-sm text-slate-600 space-y-2">
            {invoice.notes && (
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl">
                <span className="font-bold text-slate-800 block mb-0.5">Notes:</span>
                {invoice.notes}
              </div>
            )}
          </div>

          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-slate-600">Cylinder Amount</span>
              <span className="font-semibold">{formatCurrency(invoice.subtotal)}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-slate-600">Transport Fee</span>
              <span className="font-semibold">{formatCurrency(invoice.transportFee)}</span>
            </div>
            {invoice.discount > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>Discount</span>
                <span className="font-semibold">-{formatCurrency(invoice.discount)}</span>
              </div>
            )}
            {invoice.gstEnabled && (
              <div className="flex justify-between">
                <span className="text-slate-600">
                  GST ({invoice.gstRate}% {invoice.gstMode === 'Inter-State (IGST)' ? 'IGST' : 'CGST+SGST'})
                </span>
                <span className="font-semibold">{formatCurrency(invoice.totalGstAmount)}</span>
              </div>
            )}
            <div className="pt-2 border-t border-slate-300 flex justify-between text-base font-extrabold text-[#0F2744]">
              <span>Grand Total</span>
              <span>{formatCurrency(invoice.grandTotal)}</span>
            </div>
            <div className="flex justify-between text-emerald-700 font-semibold">
              <span>Amount Paid</span>
              <span>{formatCurrency(invoice.amountPaid)}</span>
            </div>
            <div className="flex justify-between text-rose-700 font-bold">
              <span>Remaining Balance</span>
              <span>{formatCurrency(invoice.balanceDue)}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
