import React, { useMemo, useRef, useState } from 'react';
import { Download, PenLine, Printer, X } from 'lucide-react';
import type { AppSettings, Invoice } from '../types';
import { formatCurrency, formatCylinderSize, formatDateDisplay } from '../utils/formatters';
import { getInvoiceDensityConfig } from '../utils/invoiceLayout.ts';
import { BrandLogo } from './BrandLogo';
import { StatusBadge } from './StatusBadge';

interface InvoicePreviewProps {
  invoice: Invoice;
  settings: AppSettings;
  previousPendingAmount?: number;
  showActions?: boolean;
}

const formatHalfRate = (rate: number): string => {
  const half = Math.round((rate / 2) * 100) / 100;
  return Number.isInteger(half) ? String(half) : String(half);
};

const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

export const InvoicePreview: React.FC<InvoicePreviewProps> = ({
  invoice,
  settings,
  previousPendingAmount = 0,
  showActions = true,
}) => {
  const [sigPanelOpen, setSigPanelOpen] = useState(false);
  const [optionalSigText, setOptionalSigText] = useState(invoice.signatureText || '');
  const [optionalSigUrl, setOptionalSigUrl] = useState(invoice.signatureUrl || '');
  const sigFileRef = useRef<HTMLInputElement | null>(null);

  const handlePrint = () => {
    window.print();
  };

  const handleSigFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setOptionalSigUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const activeSigUrl = optionalSigUrl || invoice.signatureUrl || '';
  const activeSigText = optionalSigText.trim() || invoice.signatureText?.trim() || '';
  const showSignatureSection = Boolean(invoice.showAuthorizedSignature);

  const densityConfig = useMemo(() => getInvoiceDensityConfig(invoice), [invoice]);
  const { density, logoSize } = densityConfig;

  const isCompactFormat = settings.invoiceFormat === 'Compact Receipt';
  const isHistorical = Boolean(invoice.isHistorical || invoice.entrySource === 'HISTORICAL_MANUAL');
  const prevPendingCredit = round2(Math.max(0, previousPendingAmount));
  const netPayableTotal = round2(prevPendingCredit + invoice.balanceDue);

  const totalOutQty = invoice.outLines.reduce((s, l) => s + l.quantity, 0);
  const totalInQty = invoice.inLines.reduce((s, l) => s + l.quantity, 0);

  const chipClass =
    density === 'tight'
      ? 'px-1.5 py-0.5 print:px-1 print:py-0 text-[10px] print:text-[8.5px]'
      : density === 'compact'
      ? 'px-1.5 py-0.5 print:px-1 print:py-0 text-[10.5px] print:text-[9px]'
      : density === 'standard'
      ? 'px-1.5 py-0.5 text-[11px] print:text-[9.5px]'
      : 'px-2 py-0.5 text-xs print:text-[10.5px]';

  const cardPadClass =
    density === 'tight'
      ? 'p-2.5 print:p-1.5'
      : density === 'compact'
      ? 'p-3 print:p-2'
      : density === 'standard'
      ? 'p-3.5 print:p-2.5'
      : 'p-4 print:p-3.5';

  const sectionGapClass =
    density === 'tight'
      ? 'gap-3 print:gap-1'
      : density === 'compact'
      ? 'gap-3.5 print:gap-1.5'
      : density === 'standard'
      ? 'gap-4 print:gap-2.5'
      : 'gap-5 print:gap-4';

  return (
    <div className="space-y-3 print:space-y-0">
      {(showSignatureSection || showActions) && (
        <div
          className={`flex flex-wrap items-center ${
            showSignatureSection ? 'justify-between' : 'justify-end'
          } gap-2 no-print`}
        >
          {showSignatureSection && (
            <button
              type="button"
              onClick={() => setSigPanelOpen((prev) => !prev)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-xl transition-colors"
            >
              <PenLine className="w-3.5 h-3.5" />
              {activeSigUrl || activeSigText ? 'Edit Signature (Optional)' : '+ Signature (Optional)'}
            </button>
          )}

          {showActions && (
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handlePrint}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0F2744] hover:bg-blue-800 rounded-xl shadow-xs transition-colors"
              >
                <Printer className="w-4 h-4" />
                Print Single-Page Bill (A4)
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
        </div>
      )}

      {showSignatureSection && sigPanelOpen && (
        <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 flex flex-wrap items-end gap-3 text-xs no-print">
          <div className="flex-1 min-w-[180px]">
            <label
              htmlFor="optional-signature-name"
              className="block font-semibold text-slate-700 mb-1"
            >
              Signatory Name (Optional)
            </label>
            <input
              id="optional-signature-name"
              type="text"
              value={optionalSigText}
              onChange={(e) => setOptionalSigText(e.target.value)}
              placeholder="Leave blank for handwritten signature area"
              className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#0F2744]"
            />
          </div>
          <div>
            <input
              ref={sigFileRef}
              type="file"
              accept="image/*"
              onChange={handleSigFile}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => sigFileRef.current?.click()}
              className="px-3.5 py-2 font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg"
            >
              {optionalSigUrl ? 'Change Signature Image' : 'Upload Signature Image (Optional)'}
            </button>
          </div>
          {(optionalSigUrl || optionalSigText) && (
            <button
              type="button"
              onClick={() => {
                setOptionalSigText('');
                setOptionalSigUrl('');
              }}
              className="inline-flex items-center gap-1 px-3 py-2 font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg"
            >
              <X className="w-3.5 h-3.5" />
              Clear Signature
            </button>
          )}
        </div>
      )}

      {/* A4 Full-Page Portrait Sheet */}
      <div
        data-density={density}
        className={`bg-white border border-slate-200 rounded-2xl shadow-xs print-container a4-invoice-sheet text-slate-900 mx-auto flex flex-col justify-between ${sectionGapClass} ${
          isCompactFormat
            ? 'max-w-xl p-4 sm:p-5'
            : 'p-5 sm:p-8 lg:min-h-[960px] print:min-h-[278mm]'
        }`}
      >
        {/* TOP BAND: Company Branding, Bill Header & Customer Details */}
        <div className="space-y-3 print:space-y-2">
          {/* Header with Official STAR ENTERPRISES Logo */}
          <div
            className={`flex flex-col sm:flex-row print:flex-row sm:items-start print:items-start justify-between gap-3 border-b-2 border-[#0F2744] ${
              density === 'tight'
                ? 'pb-2 print:pb-1.5'
                : density === 'compact'
                ? 'pb-2.5 print:pb-2'
                : 'pb-4 print:pb-3'
            }`}
          >
            <div className="space-y-1 print:space-y-0.5">
              <BrandLogo
                companyName={settings.companyName}
                logoUrl={settings.companyLogoUrl}
                size={logoSize}
              />
              <div
                className={`${
                  density === 'tight' ? 'text-[11px] print:text-[9px]' : 'text-xs print:text-[10px]'
                } text-slate-600 space-y-0.5 max-w-md leading-snug`}
              >
                <p>{settings.companyAddress}</p>
                <p>
                  Phone:{' '}
                  <span className="font-semibold text-slate-800">{settings.contactNumber}</span>
                  {settings.gstin && (
                    <>
                      {' '}
                      • GSTIN:{' '}
                      <span className="font-mono font-semibold text-slate-800">
                        {settings.gstin}
                      </span>
                    </>
                  )}
                </p>
              </div>
            </div>

            <div className="sm:text-right print:text-right space-y-1 print:space-y-0.5 shrink-0">
              <div className="flex sm:justify-end print:justify-end items-center gap-1.5 flex-wrap">
                <span className="inline-block px-2.5 py-0.5 rounded bg-[#0F2744] text-white text-[11px] font-bold uppercase tracking-wider">
                  {invoice.gstEnabled ? 'Tax Invoice' : 'Cylinder Bill'}
                </span>
                {isHistorical && <StatusBadge status="Historical Record" />}
              </div>
              <div className="text-xl print:text-lg font-extrabold font-mono text-[#0F2744]">
                {invoice.billNumber}
              </div>
              <div className="text-xs print:text-[10.5px] text-slate-600">
                Date:{' '}
                <span className="font-semibold text-slate-900">
                  {formatDateDisplay(invoice.billDate)}
                </span>
              </div>
              <div className="flex sm:justify-end print:justify-end gap-1.5 pt-0.5">
                <StatusBadge status={invoice.paymentStatus} />
                {invoice.status === 'Cancelled / Reversed' && (
                  <StatusBadge status={invoice.status} />
                )}
              </div>
            </div>
          </div>

          {invoice.status === 'Cancelled / Reversed' && (
            <div className="p-2 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">
              <strong>CANCELLED / REVERSED:</strong> {invoice.reversalReason || 'Bill reversed.'}
            </div>
          )}

          {/* Customer Details & Bill/Payment Status Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-3 print:gap-2.5 text-xs">
            <div
              className={`bg-slate-50 rounded-xl print:rounded-lg border border-slate-200 space-y-0.5 ${cardPadClass}`}
            >
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Customer Details
              </div>
              <div
                className={`${
                  density === 'airy' ? 'text-base print:text-sm' : 'text-sm print:text-xs'
                } font-bold text-slate-900 break-words`}
              >
                {invoice.customerName}
              </div>
              <div className="text-slate-700">
                ID: <span className="font-mono font-semibold">{invoice.customerId}</span> • Ph:{' '}
                <span className="font-semibold">{invoice.customerMobile}</span>
              </div>
              {invoice.customerAddress && (
                <div className="text-slate-600 leading-snug break-words whitespace-normal">
                  {invoice.customerAddress}
                </div>
              )}
            </div>

            <div
              className={`bg-slate-50 rounded-xl print:rounded-lg border border-slate-200 space-y-1 print:space-y-0.5 ${cardPadClass}`}
            >
              <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Payment &amp; Pending Overview
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-600">Payment Mode:</span>
                <span className="font-semibold text-slate-900">{invoice.paymentMode}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-600">GST Applied:</span>
                <span className="font-semibold text-slate-900">
                  {invoice.gstEnabled
                    ? `${invoice.gstRate}% (${
                        invoice.gstMode === 'Inter-State (IGST)' ? 'IGST' : 'CGST + SGST'
                      })`
                    : 'No GST'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-blue-700 font-semibold">Previous Pending:</span>
                <span className="font-bold text-blue-700">{formatCurrency(prevPendingCredit)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-600">Empty Pending After Bill:</span>
                <span className="font-bold text-amber-700">
                  {invoice.totalCurrentPendingEmpty} Cylinder(s)
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* MIDDLE BAND (Flex-Grow): OUT, IN, & Empty Cylinder Balance */}
        <div
          className={`invoice-middle-band flex-1 flex flex-col justify-start ${
            density === 'airy'
              ? 'space-y-4 print:space-y-0'
              : density === 'standard'
              ? 'space-y-3 print:space-y-0'
              : 'space-y-2 print:space-y-0'
          }`}
        >
          {/* 1. OUT – Full Cylinders Given To Customer (Minimal neutral border, GREEN heading & numbers) */}
          <div>
            <div className="flex items-center justify-between px-0.5 pb-1 print:pb-0.5">
              <h4 className="text-xs print:text-[11px] font-bold tracking-wide text-emerald-700">
                OUT – Full Cylinders Given To Customer
              </h4>
              <span className="text-[11px] print:text-[10px] font-semibold text-slate-600">
                Total Qty: {totalOutQty}
              </span>
            </div>
            {invoice.outLines.length === 0 ? (
              <div className="border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-500 italic bg-white">
                No full cylinders given on this bill.
              </div>
            ) : (
              <div className="border border-slate-200 rounded-lg bg-white overflow-hidden">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="bg-slate-50 text-slate-700 border-b border-slate-200">
                    <tr>
                      <th className="px-2.5 py-1.5 font-bold">Cylinder Type</th>
                      <th className="px-2.5 py-1.5 font-bold">Size</th>
                      <th className="px-2.5 py-1.5 font-bold">OUT Cylinder Numbers</th>
                      <th className="px-2.5 py-1.5 font-bold text-right">Qty</th>
                      <th className="px-2.5 py-1.5 font-bold text-right">Rate</th>
                      <th className="px-2.5 py-1.5 font-bold text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {invoice.outLines.map((line) => (
                      <tr key={line.id}>
                        <td className="px-2.5 py-1.5 font-semibold text-slate-900 whitespace-nowrap">
                          {line.cylinderType}
                        </td>
                        <td className="px-2.5 py-1.5 font-medium text-slate-700 whitespace-nowrap">
                          {formatCylinderSize(line.cylinderSize)}
                        </td>
                        <td className="px-2.5 py-1.5">
                          {line.cylinderNumbers.length > 0 ? (
                            <div className="flex flex-wrap gap-1 print:gap-0.5">
                              {line.cylinderNumbers.map((num) => (
                                <span
                                  key={num}
                                  className={`inline-block rounded bg-slate-50 border border-slate-200 font-mono font-bold text-emerald-700 break-all ${chipClass}`}
                                >
                                  {num}
                                </span>
                              ))}
                            </div>
                          ) : (
                            <span className="text-emerald-700 font-medium italic">
                              Opening / count entry ({line.quantity})
                            </span>
                          )}
                        </td>
                        <td className="px-2.5 py-1.5 text-right font-bold text-emerald-700 whitespace-nowrap">
                          {line.quantity}
                        </td>
                        <td className="px-2.5 py-1.5 text-right whitespace-nowrap">
                          {formatCurrency(line.pricePerCylinder)}
                        </td>
                        <td className="px-2.5 py-1.5 text-right font-bold text-slate-900 whitespace-nowrap">
                          {formatCurrency(line.lineTotal)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* 2. IN – Empty Cylinders Received From Customers (Minimal neutral border, RED heading & numbers) */}
          <div>
            <div className="flex items-center justify-between px-0.5 pb-1 print:pb-0.5">
              <h4 className="text-xs print:text-[11px] font-bold tracking-wide text-rose-700">
                IN – Empty Cylinders Received From Customers
              </h4>
              <span className="text-[11px] print:text-[10px] font-semibold text-slate-600">
                Total Qty: {totalInQty}
              </span>
            </div>
            {invoice.inLines.length === 0 ? (
              <div className="border border-slate-200 rounded-lg px-3 py-2 text-xs text-slate-500 italic bg-white">
                No empty cylinders returned on this bill.
              </div>
            ) : (
              <div className="border border-slate-200 rounded-lg bg-white overflow-hidden">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="bg-slate-50 text-slate-700 border-b border-slate-200">
                    <tr>
                      <th className="px-2.5 py-1.5 font-bold">Cylinder Type</th>
                      <th className="px-2.5 py-1.5 font-bold">Size</th>
                      <th className="px-2.5 py-1.5 font-bold">IN Cylinder Numbers</th>
                      <th className="px-2.5 py-1.5 font-bold text-right">Returned Qty</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {invoice.inLines.map((line) => (
                      <tr key={line.id}>
                        <td className="px-2.5 py-1.5 font-semibold text-slate-900 whitespace-nowrap">
                          {line.cylinderType}
                        </td>
                        <td className="px-2.5 py-1.5 font-medium text-slate-700 whitespace-nowrap">
                          {formatCylinderSize(line.cylinderSize)}
                        </td>
                        <td className="px-2.5 py-1.5">
                          {line.cylinderNumbers.length > 0 ? (
                            <div className="flex flex-wrap gap-1 print:gap-0.5">
                              {line.cylinderNumbers.map((num) => (
                                <span
                                  key={num}
                                  className={`inline-block rounded bg-slate-50 border border-slate-200 font-mono font-bold text-rose-700 break-all ${chipClass}`}
                                >
                                  {num}
                                </span>
                              ))}
                            </div>
                          ) : (
                            <span className="text-rose-700 font-medium italic">
                              Count entry ({line.quantity})
                            </span>
                          )}
                        </td>
                        <td className="px-2.5 py-1.5 text-right font-bold text-rose-700 whitespace-nowrap">
                          {line.quantity}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* EMPTY CYLINDER BALANCE SUMMARY */}
          {invoice.emptyBalances.length > 0 && (
            <div>
              <h4 className="text-[11px] print:text-[10px] font-bold uppercase tracking-wide text-slate-800 mb-1 print:mb-0.5">
                Empty Cylinder Balance Summary
              </h4>
              <div className="border border-slate-200 rounded-lg overflow-hidden">
                <table className="w-full text-xs text-left border-collapse">
                  <thead className="bg-slate-50 text-slate-700 border-b border-slate-200">
                    <tr>
                      <th className="px-2.5 py-1.5 font-bold">Cylinder Type &amp; Size</th>
                      <th className="px-2.5 py-1.5 font-bold text-right text-blue-700">
                        Previous Pending
                      </th>
                      <th className="px-2.5 py-1.5 font-bold text-right text-emerald-700">
                        + Full OUT
                      </th>
                      <th className="px-2.5 py-1.5 font-bold text-right text-rose-700">
                        - Empty IN
                      </th>
                      <th className="px-2.5 py-1.5 font-bold text-right text-[#0F2744]">
                        Current Pending
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {invoice.emptyBalances.map((bal) => (
                      <tr key={`${bal.cylinderType}-${bal.cylinderSize}`}>
                        <td className="px-2.5 py-1.5 font-medium">
                          {bal.cylinderType} — {formatCylinderSize(bal.cylinderSize)}
                        </td>
                        <td className="px-2.5 py-1.5 text-right font-bold text-blue-700">
                          {bal.previousPending}
                        </td>
                        <td className="px-2.5 py-1.5 text-right text-emerald-700 font-semibold">
                          +{bal.fullOutQty}
                        </td>
                        <td className="px-2.5 py-1.5 text-right text-rose-700 font-semibold">
                          -{bal.emptyInQty}
                        </td>
                        <td className="px-2.5 py-1.5 text-right font-extrabold text-[#0F2744]">
                          {bal.currentPending}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* BOTTOM BAND (Anchored to Footer on A4): Financial Summary, Optional Signature & Footer */}
        <div className="invoice-bottom-band mt-auto pt-2 print:pt-1 space-y-3 print:space-y-2">
          <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-3 print:gap-3 items-stretch text-xs">
            <div className="text-slate-600 flex flex-col justify-between gap-2 print:gap-1.5">
              {invoice.notes && (
                <div className={`bg-slate-50 border border-slate-200 rounded-xl print:rounded-lg ${cardPadClass}`}>
                  <span className="font-bold text-slate-800 block mb-0.5">Remarks / Notes:</span>
                  <div className="break-words whitespace-normal leading-snug">{invoice.notes}</div>
                </div>
              )}
              <div
                className={`bg-slate-50/80 border border-slate-200 rounded-xl print:rounded-lg leading-snug text-slate-600 flex-1 flex flex-col justify-center ${cardPadClass} ${
                  density === 'tight' ? 'text-[10px] print:text-[8.8px]' : 'text-[11px] print:text-[9.5px]'
                }`}
              >
                <strong className="text-slate-800 block mb-1">Terms &amp; Colour Guide:</strong>
                <div className="space-y-0.5">
                  <div>
                    • <span className="font-bold text-emerald-700">Green</span>: OUT Cylinders •{' '}
                    <span className="font-bold text-rose-700">Red</span>: IN Returned •{' '}
                    <span className="font-bold text-blue-700">Blue</span>: Previous Pending
                  </div>
                  <div>• Verify cylinder serial numbers cleanly at the time of delivery.</div>
                  <div>• Return empty cylinders promptly in undamaged condition.</div>
                </div>
              </div>
            </div>

            <div
              className={`bg-slate-50 border border-slate-200 rounded-xl print:rounded-lg space-y-1.5 print:space-y-1 text-xs flex flex-col justify-between ${cardPadClass}`}
            >
              {/* Prominent Previous Pending Amount in BLUE */}
              <div className="flex justify-between items-center px-2.5 py-1.5 print:py-1 rounded-md bg-blue-50 border border-blue-200 text-blue-700">
                <span className="font-bold">Previous Pending</span>
                <span className="font-extrabold">{formatCurrency(prevPendingCredit)}</span>
              </div>

              <div className="space-y-1 print:space-y-0.5">
                <div className="flex justify-between">
                  <span className="text-slate-600">Cylinder Amount</span>
                  <span className="font-semibold">{formatCurrency(invoice.subtotal)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-600">Transport Charges</span>
                  <span className="font-semibold">{formatCurrency(invoice.transportFee)}</span>
                </div>
                {invoice.discount > 0 && (
                  <div className="flex justify-between text-emerald-700">
                    <span>Discount</span>
                    <span className="font-semibold">-{formatCurrency(invoice.discount)}</span>
                  </div>
                )}
                {invoice.gstEnabled && (
                  <>
                    {invoice.gstMode === 'Inter-State (IGST)' ? (
                      <div className="flex justify-between text-slate-700">
                        <span>IGST ({invoice.gstRate}%)</span>
                        <span className="font-semibold">{formatCurrency(invoice.igstAmount)}</span>
                      </div>
                    ) : (
                      <>
                        <div className="flex justify-between text-slate-700">
                          <span>CGST ({formatHalfRate(invoice.gstRate)}%)</span>
                          <span className="font-semibold">{formatCurrency(invoice.cgstAmount)}</span>
                        </div>
                        <div className="flex justify-between text-slate-700">
                          <span>SGST ({formatHalfRate(invoice.gstRate)}%)</span>
                          <span className="font-semibold">{formatCurrency(invoice.sgstAmount)}</span>
                        </div>
                      </>
                    )}
                    <div className="flex justify-between text-slate-800 font-semibold border-t border-slate-200 pt-0.5">
                      <span>Total GST ({invoice.gstRate}%)</span>
                      <span>{formatCurrency(invoice.totalGstAmount)}</span>
                    </div>
                  </>
                )}
              </div>

              <div className="space-y-1 print:space-y-0.5 pt-1.5 border-t border-slate-300">
                <div className="flex justify-between text-sm print:text-xs font-extrabold text-[#0F2744]">
                  <span>Current Bill Amount</span>
                  <span>{formatCurrency(invoice.grandTotal)}</span>
                </div>
                <div className="flex justify-between text-emerald-700 font-bold">
                  <span>Current Payment Paid</span>
                  <span>{formatCurrency(invoice.amountPaid)}</span>
                </div>
                <div className="flex justify-between text-rose-700 font-bold">
                  <span>Current Bill Balance Due</span>
                  <span>{formatCurrency(invoice.balanceDue)}</span>
                </div>
                {prevPendingCredit > 0 && (
                  <div className="pt-1 border-t border-blue-200 flex justify-between text-xs font-extrabold text-[#0F2744]">
                    <span>Total Balance Due (Prev + Current)</span>
                    <span>{formatCurrency(netPayableTotal)}</span>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* FOOTER & OPTIONAL AUTHORIZED SIGNATURE (aligned bottom-right only when enabled) */}
          <div className="border-t border-slate-300 pt-2.5 print:pt-2 invoice-signature-block">
            {showSignatureSection ? (
              <div className="flex items-end justify-between gap-6">
                <div className="text-[11px] print:text-[9.5px] text-slate-500 space-y-0.5 pb-1">
                  <div className="font-semibold text-slate-700">
                    Thank you for your business — {settings.companyName}
                  </div>
                  <div>
                    Bill: <span className="font-mono font-semibold">{invoice.billNumber}</span> •{' '}
                    Payment Mode: <span className="font-semibold">{invoice.paymentMode}</span>
                  </div>
                </div>

                <div className="text-right flex flex-col items-end shrink-0">
                  <div
                    className={`border-b border-dashed border-slate-600 w-56 flex items-end justify-center pb-1 overflow-hidden ${
                      density === 'tight' ? 'h-10 print:h-9' : 'h-14 print:h-12'
                    }`}
                  >
                    {activeSigUrl ? (
                      <img
                        src={activeSigUrl}
                        alt="Authorized Signature"
                        className="max-h-12 print:max-h-10 max-w-[190px] object-contain"
                      />
                    ) : activeSigText ? (
                      <span className="font-semibold italic text-[#0F2744] text-sm print:text-xs truncate max-w-[210px]">
                        {activeSigText}
                      </span>
                    ) : null}
                  </div>
                  <div className="font-bold text-[#0F2744] text-xs print:text-[10.5px] mt-1">
                    For {settings.companyName}
                  </div>
                  <div className="text-[10px] print:text-[9.5px] font-semibold text-slate-600">
                    Authorized Signature
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] print:text-[9.5px] text-slate-500">
                <span className="font-semibold text-slate-700">
                  Thank you for your business — {settings.companyName}
                </span>
                <span>
                  Bill: <span className="font-mono font-semibold">{invoice.billNumber}</span> •{' '}
                  {formatDateDisplay(invoice.billDate)}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
