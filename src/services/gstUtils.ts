export type GstTaxMode = 'Intra-State (CGST + SGST)' | 'Inter-State (IGST)';

export const GST_RATE_PRESETS = [0, 5, 12, 18, 28] as const;

export interface GstBreakup {
  taxableAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  totalGstAmount: number;
  grandTotal: number;
}

const round2 = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * Shared configurable GST breakup helper.
 * Supports 0%, 5%, 12%, 18%, 28%, and custom rates without hardcoding any percentage.
 */
export function calculateGstBreakup(params: {
  subtotal: number;
  transportFee: number;
  otherCharges: number;
  discount: number;
  gstEnabled: boolean;
  gstRate: number;
  gstMode: GstTaxMode;
}): GstBreakup {
  const taxableAmount = round2(
    Math.max(0, params.subtotal + params.transportFee + params.otherCharges - params.discount)
  );
  const safeRate = Math.max(0, Math.min(100, Number(params.gstRate) || 0));

  if (!params.gstEnabled || safeRate <= 0) {
    return {
      taxableAmount,
      cgstAmount: 0,
      sgstAmount: 0,
      igstAmount: 0,
      totalGstAmount: 0,
      grandTotal: taxableAmount,
    };
  }

  const totalGstAmount = round2((taxableAmount * safeRate) / 100);
  if (params.gstMode === 'Inter-State (IGST)') {
    return {
      taxableAmount,
      cgstAmount: 0,
      sgstAmount: 0,
      igstAmount: totalGstAmount,
      totalGstAmount,
      grandTotal: round2(taxableAmount + totalGstAmount),
    };
  }

  const cgstAmount = round2(totalGstAmount / 2);
  const sgstAmount = round2(totalGstAmount - cgstAmount);
  return {
    taxableAmount,
    cgstAmount,
    sgstAmount,
    igstAmount: 0,
    totalGstAmount,
    grandTotal: round2(taxableAmount + totalGstAmount),
  };
}
