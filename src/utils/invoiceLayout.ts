import type { Invoice } from '../types/index.ts';

export type InvoicePrintDensity = 'airy' | 'standard' | 'compact' | 'tight';

export interface InvoiceDensityConfig {
  density: InvoicePrintDensity;
  score: number;
  logoSize: 'sm' | 'md' | 'lg';
}

/**
 * Computes the print layout density tier from actual invoice content
 * so small bills breathe across a full A4 page while large multi-cylinder
 * bills tighten spacing safely to fit on exactly one A4 portrait page.
 */
export function getInvoiceDensityConfig(invoice: Invoice): InvoiceDensityConfig {
  const outCount = invoice.outLines.length;
  const inCount = invoice.inLines.length;
  const balCount = invoice.emptyBalances.length;
  const lineCount = outCount + inCount + balCount;

  const outSerials = invoice.allOutCylinderNumbers.length;
  const inSerials = invoice.allInCylinderNumbers.length;
  const serialCount = outSerials + inSerials;

  const textLength =
    (invoice.customerName?.length || 0) +
    (invoice.customerAddress?.length || 0) +
    (invoice.notes?.length || 0);

  const wrappedSerialRows =
    invoice.outLines.reduce(
      (sum, l) => sum + Math.max(1, Math.ceil(l.cylinderNumbers.length / 6)),
      0
    ) +
    invoice.inLines.reduce(
      (sum, l) => sum + Math.max(1, Math.ceil(l.cylinderNumbers.length / 6)),
      0
    );

  let score = lineCount + wrappedSerialRows;
  if (invoice.gstEnabled) score += 1.5;
  if (invoice.discount > 0) score += 0.5;
  if (invoice.showAuthorizedSignature) score += 2;
  if (invoice.notes && invoice.notes.trim().length > 0) score += 1;
  if (textLength > 120) score += 1;
  if (textLength > 220) score += 1.5;

  if (score <= 8 && serialCount <= 8) {
    return { density: 'airy', score, logoSize: 'lg' };
  }
  if (score <= 15 && serialCount <= 20) {
    return { density: 'standard', score, logoSize: 'md' };
  }
  if (score <= 24 && serialCount <= 42) {
    return { density: 'compact', score, logoSize: 'md' };
  }
  return { density: 'tight', score, logoSize: 'sm' };
}
