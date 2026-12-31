import assert from 'node:assert/strict';
import test from 'node:test';
import {
  normalizeNumericOnBlur,
  parseNumericValue,
  sanitizeNumericDraft,
} from '../src/utils/numericInput.ts';

test('sanitizeNumericDraft allows clearing 0 completely and blocks leading zeros like 02', () => {
  // Clearing completely returns empty string instead of snapping back to 0
  assert.equal(sanitizeNumericDraft('', true), '');
  assert.equal(sanitizeNumericDraft('', false), '');

  // Leading zero removal while typing
  assert.equal(sanitizeNumericDraft('0', true), '0');
  assert.equal(sanitizeNumericDraft('00', true), '0');
  assert.equal(sanitizeNumericDraft('02', true), '2');
  assert.equal(sanitizeNumericDraft('02', false), '2');
  assert.equal(sanitizeNumericDraft('005', false), '5');
  assert.equal(sanitizeNumericDraft('025', true), '25');

  // Decimal support
  assert.equal(sanitizeNumericDraft('0.', true), '0.');
  assert.equal(sanitizeNumericDraft('.', true), '0.');
  assert.equal(sanitizeNumericDraft('.5', true), '0.5');
  assert.equal(sanitizeNumericDraft('0.50', true), '0.50');
  assert.equal(sanitizeNumericDraft('02.5', true), '2.5');
  assert.equal(sanitizeNumericDraft('12.3.4', true), '12.34');

  // Integer mode strips dots & non-digits
  assert.equal(sanitizeNumericDraft('12.5', false), '125');
  assert.equal(sanitizeNumericDraft('abc10xy', false), '10');
});

test('normalizeNumericOnBlur normalizes valid entries, clamps bounds, and handles genuinely empty fields', () => {
  // Valid normalization
  assert.equal(normalizeNumericOnBlur('02', { allowDecimal: true }), '2');
  assert.equal(normalizeNumericOnBlur('00', { allowDecimal: false }), '0');
  assert.equal(normalizeNumericOnBlur('12.', { allowDecimal: true }), '12');
  assert.equal(normalizeNumericOnBlur('12.50', { allowDecimal: true }), '12.5');
  assert.equal(normalizeNumericOnBlur('.', { allowDecimal: true }), '0');

  // Clamping min/max
  assert.equal(normalizeNumericOnBlur('0', { allowDecimal: false, min: 1 }), '1');
  assert.equal(normalizeNumericOnBlur('150', { allowDecimal: true, max: 100 }), '100');

  // Empty handling by business rule
  assert.equal(
    normalizeNumericOnBlur('', { allowDecimal: true, emptyBehavior: 'preserve-empty' }),
    ''
  );
  assert.equal(
    normalizeNumericOnBlur('', { allowDecimal: false, min: 1, emptyBehavior: 'preserve-empty' }),
    ''
  );
  assert.equal(
    normalizeNumericOnBlur('', { allowDecimal: false, min: 1, emptyBehavior: 'min' }),
    '1'
  );
  assert.equal(
    normalizeNumericOnBlur('', { allowDecimal: true, emptyBehavior: 'zero' }),
    '0'
  );
});

test('parseNumericValue safely converts string drafts at validation/calculation/submit time', () => {
  assert.equal(parseNumericValue(''), 0);
  assert.equal(parseNumericValue('', { fallback: 1 }), 1);
  assert.equal(parseNumericValue('.'), 0);
  assert.equal(parseNumericValue('02'), 2);
  assert.equal(parseNumericValue('18.5'), 18.5);
  assert.equal(parseNumericValue('18.9', { integerOnly: true }), 18);
  assert.equal(parseNumericValue('150', { max: 100 }), 100);
  assert.equal(parseNumericValue('0', { min: 1 }), 1);
});
