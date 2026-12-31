export function getTodayISO(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getNowTimestamp(): string {
  const now = new Date();
  const date = getTodayISO();
  const hh = String(now.getHours()).padStart(2, '0');
  const mm = String(now.getMinutes()).padStart(2, '0');
  const ss = String(now.getSeconds()).padStart(2, '0');
  return `${date}T${hh}:${mm}:${ss}`;
}

export function daysAgoISO(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount || 0);
}

export function formatDateDisplay(isoDate: string): string {
  if (!isoDate) return '-';
  const datePart = isoDate.split('T')[0];
  const [y, m, d] = datePart.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  const date = new Date(y, m - 1, d);
  return date.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatDateTimeDisplay(isoDateTime: string): string {
  if (!isoDateTime) return '-';
  if (!isoDateTime.includes('T')) return formatDateDisplay(isoDateTime);
  const [datePart, timePart] = isoDateTime.split('T');
  const [hh, mm] = (timePart || '00:00').split(':');
  return `${formatDateDisplay(datePart)}, ${hh}:${mm}`;
}

export function normalizeCylinderNumber(value: string): string {
  return value.trim().toUpperCase().replace(/\s+/g, '');
}

export function parseCylinderNumbersInput(raw: string): string[] {
  return raw
    .split(/[\n,;]+/)
    .map((item) => normalizeCylinderNumber(item))
    .filter(Boolean);
}

export function round2(val: number): number {
  return Math.round((val + Number.EPSILON) * 100) / 100;
}

import { CYLINDER_SIZES, type CylinderSizeCode } from '../types/index.ts';

export function makePriceKey(type: string, cylinderSize: string): string {
  return `${type}::${cylinderSize}`;
}

export function formatCylinderSize(size: string | undefined): string {
  if (!size) return '-';
  const match = CYLINDER_SIZES.find((s) => s.code === size);
  return match ? match.label : size;
}

export function formatTypeAndSizeKey(key: string): string {
  const [type, size] = key.split('::');
  return `${type} (${formatCylinderSize(size)})`;
}

export function isValidCylinderSize(value: string): value is CylinderSizeCode {
  return value === 'A' || value === 'B' || value === 'D';
}

export async function sha256Hex(text: string): Promise<string> {
  if (typeof window !== 'undefined' && window.crypto?.subtle) {
    const data = new TextEncoder().encode(text);
    const hashBuffer = await window.crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(hashBuffer))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  throw new Error('Secure WebCrypto API is required for password verification.');
}
