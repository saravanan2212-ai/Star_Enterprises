export type NumericEmptyBehavior = 'preserve-empty' | 'zero' | 'min';

export interface NumericNormalizeOptions {
  allowDecimal?: boolean;
  min?: number;
  max?: number;
  emptyBehavior?: NumericEmptyBehavior;
  fallback?: number;
}

export interface NumericParseOptions {
  fallback?: number;
  min?: number;
  max?: number;
  integerOnly?: boolean;
}

/**
 * Sanitizes a raw numeric text draft while typing:
 * - Preserves empty string `""` so users can erase `0` completely.
 * - Prevents unwanted leading zeros like `"02"` -> `"2"`, `"005"` -> `"5"`.
 * - Preserves valid decimal prefixes like `"0."` and `".5"` -> `"0.5"` when decimals are enabled.
 */
export function sanitizeNumericDraft(raw: string, allowDecimal: boolean): string {
  if (!raw) return '';

  const cleaned = allowDecimal
    ? raw.replace(/[^0-9.]/g, '')
    : raw.replace(/[^0-9]/g, '');

  if (!cleaned) return '';

  if (allowDecimal) {
    const firstDot = cleaned.indexOf('.');
    const singleDot =
      firstDot === -1
        ? cleaned
        : `${cleaned.slice(0, firstDot + 1)}${cleaned.slice(firstDot + 1).replace(/\./g, '')}`;

    const [intRaw, decRaw] = singleDot.split('.');
    const normalizedInt =
      intRaw === ''
        ? '0'
        : intRaw.replace(/^0+(?=\d)/, '');

    return decRaw !== undefined ? `${normalizedInt}.${decRaw}` : normalizedInt;
  }

  return cleaned.replace(/^0+(?=\d)/, '');
}

/**
 * Normalizes a numeric draft string on blur:
 * - Strips trailing decimal dots (`"12."` -> `"12"`) and redundant zeros (`"02"` -> `"2"`, `"5.50"` -> `"5.5"`).
 * - Clamps non-empty numbers within optional `[min, max]`.
 * - Respects `emptyBehavior` when genuinely empty (`""`).
 */
export function normalizeNumericOnBlur(
  raw: string,
  options: NumericNormalizeOptions = {}
): string {
  const {
    allowDecimal = true,
    min,
    max,
    emptyBehavior = 'preserve-empty',
    fallback = 0,
  } = options;

  const trimmed = raw.trim();
  if (!trimmed) {
    if (emptyBehavior === 'min') {
      return String(min !== undefined ? min : fallback);
    }
    if (emptyBehavior === 'zero') {
      return '0';
    }
    return '';
  }

  if (trimmed === '.') {
    return emptyBehavior === 'min' && min !== undefined ? String(min) : '0';
  }

  let parsed = Number(trimmed);
  if (!Number.isFinite(parsed)) {
    return emptyBehavior === 'preserve-empty' ? '' : String(min !== undefined ? min : fallback);
  }

  if (!allowDecimal) {
    parsed = Math.trunc(parsed);
  }
  if (min !== undefined && parsed < min) {
    parsed = min;
  }
  if (max !== undefined && parsed > max) {
    parsed = max;
  }
  if (Object.is(parsed, -0)) {
    parsed = 0;
  }

  return String(parsed);
}

/**
 * Parses string or numeric field input into a finite number for calculations/validation/submission.
 */
export function parseNumericValue(
  raw: string | number | null | undefined,
  options: NumericParseOptions = {}
): number {
  const { fallback = 0, min, max, integerOnly = false } = options;

  let parsed: number;
  if (typeof raw === 'number') {
    parsed = raw;
  } else {
    const trimmed = String(raw ?? '').trim();
    if (!trimmed || trimmed === '.') {
      return fallback;
    }
    parsed = Number(trimmed);
  }

  if (!Number.isFinite(parsed)) {
    return fallback;
  }

  if (integerOnly) {
    parsed = Math.trunc(parsed);
  }
  if (min !== undefined && parsed < min) {
    parsed = min;
  }
  if (max !== undefined && parsed > max) {
    parsed = max;
  }
  return parsed;
}
