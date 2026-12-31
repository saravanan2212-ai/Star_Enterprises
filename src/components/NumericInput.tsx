import React, { useState } from 'react';
import {
  normalizeNumericOnBlur,
  parseNumericValue,
  sanitizeNumericDraft,
  type NumericEmptyBehavior,
} from '../utils/numericInput.ts';

export interface NumericInputProps
  extends Omit<
    React.InputHTMLAttributes<HTMLInputElement>,
    'type' | 'value' | 'onChange' | 'min' | 'max'
  > {
  value: string | number;
  onTextChange?: (nextText: string) => void;
  onValueChange?: (nextNumber: number, nextText: string) => void;
  onChange?: React.ChangeEventHandler<HTMLInputElement>;
  allowDecimal?: boolean;
  emptyBehavior?: NumericEmptyBehavior;
  min?: number;
  max?: number;
}

const formatInitialNumber = (val: number, emptyWhenZero?: boolean): string => {
  if (!Number.isFinite(val)) return '';
  if (val === 0 && emptyWhenZero) return '';
  return String(val);
};

export const NumericInput: React.FC<NumericInputProps> = ({
  value,
  onTextChange,
  onValueChange,
  onChange,
  allowDecimal,
  emptyBehavior = 'preserve-empty',
  min,
  max,
  step,
  onFocus,
  onBlur,
  className = '',
  inputMode,
  ...rest
}) => {
  const isDecimal = allowDecimal ?? (step !== 1 && step !== '1');
  const isStringControlled = typeof value === 'string';

  const [isFocused, setIsFocused] = useState(false);
  const [keptEmpty, setKeptEmpty] = useState(false);
  const [prevNumericProp, setPrevNumericProp] = useState<number>(() =>
    typeof value === 'number' ? value : 0
  );
  const [draft, setDraft] = useState<string>(() =>
    typeof value === 'string' ? value : formatInitialNumber(value, emptyBehavior === 'preserve-empty' && value === 0)
  );

  // Sync external number updates cleanly when not actively editing
  if (!isStringControlled && !isFocused && value !== prevNumericProp) {
    setPrevNumericProp(value);
    if (value !== 0) {
      setKeptEmpty(false);
      setDraft(String(value));
    } else if (!keptEmpty) {
      setDraft('0');
    }
  }

  const displayedValue = isStringControlled ? value : draft;

  const emitChangeEvent = (
    originalEvent: React.SyntheticEvent<HTMLInputElement>,
    nextText: string,
    nextNum: number
  ) => {
    onTextChange?.(nextText);
    onValueChange?.(nextNum, nextText);
    if (onChange) {
      const target = originalEvent.currentTarget;
      const syntheticTarget = Object.create(target, {
        value: { value: nextText, configurable: true },
        valueAsNumber: { value: nextNum, configurable: true },
      });
      const syntheticEvent = Object.assign({}, originalEvent, {
        target: syntheticTarget,
        currentTarget: syntheticTarget,
      }) as React.ChangeEvent<HTMLInputElement>;
      onChange(syntheticEvent);
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const sanitized = sanitizeNumericDraft(e.target.value, isDecimal);
    if (!isStringControlled) {
      setDraft(sanitized);
      setKeptEmpty(sanitized === '');
    }
    const numeric = parseNumericValue(sanitized, {
      fallback: 0,
      integerOnly: !isDecimal,
    });
    emitChangeEvent(e, sanitized, numeric);
  };

  const handleFocus = (e: React.FocusEvent<HTMLInputElement>) => {
    setIsFocused(true);
    if (!isStringControlled) {
      setDraft(displayedValue);
    }
    onFocus?.(e);
  };

  const handleBlur = (e: React.FocusEvent<HTMLInputElement>) => {
    setIsFocused(false);
    const currentRaw = isStringControlled ? value : draft;
    const normalized = normalizeNumericOnBlur(currentRaw, {
      allowDecimal: isDecimal,
      min,
      max,
      emptyBehavior,
    });

    if (!isStringControlled) {
      setDraft(normalized);
      setKeptEmpty(normalized === '');
    }

    const numeric = parseNumericValue(normalized, {
      fallback: emptyBehavior === 'min' && min !== undefined ? min : 0,
      min,
      max,
      integerOnly: !isDecimal,
    });

    if (normalized !== currentRaw || !isStringControlled) {
      if (!isStringControlled) {
        setPrevNumericProp(numeric);
      }
      emitChangeEvent(e, normalized, numeric);
    }
    onBlur?.(e);
  };

  return (
    <input
      {...rest}
      type="text"
      inputMode={inputMode ?? (isDecimal ? 'decimal' : 'numeric')}
      value={displayedValue}
      onChange={handleChange}
      onFocus={handleFocus}
      onBlur={handleBlur}
      className={className}
    />
  );
};
