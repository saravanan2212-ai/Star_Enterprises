import React, { useState } from 'react';
import { AlertCircle, CheckCircle2, Keyboard, Plus, X } from 'lucide-react';
import type { Cylinder, CylinderSizeCode, CylinderType } from '../types';
import {
  formatCylinderSize,
  normalizeCylinderNumber,
  parseCylinderNumbersInput,
} from '../utils/formatters';

interface CylinderNumberInputProps {
  label: string;
  mode: 'OUT' | 'IN' | 'STOCK';
  values: string[];
  onChange: (nextValues: string[]) => void;
  expectedQuantity?: number;
  cylinderType?: CylinderType;
  cylinderSize?: CylinderSizeCode;
  allCylinders: Cylinder[];
  selectedCustomerId?: string;
  suggestions?: Cylinder[];
  placeholder?: string;
}

export const CylinderNumberInput: React.FC<CylinderNumberInputProps> = ({
  label,
  mode,
  values,
  onChange,
  expectedQuantity,
  cylinderType,
  cylinderSize,
  allCylinders,
  selectedCustomerId,
  suggestions = [],
  placeholder = 'Enter cylinder number...',
}) => {
  const [draftInput, setDraftInput] = useState('');
  const [inlineError, setInlineError] = useState('');
  const [numericKeypad, setNumericKeypad] = useState(true);

  const validateSingle = (num: string): { valid: boolean; reason?: string } => {
    const norm = normalizeCylinderNumber(num);
    const cyl = allCylinders.find((c) => normalizeCylinderNumber(c.cylinderNumber) === norm);
    if (!cyl) {
      return { valid: false, reason: 'Not in inventory' };
    }
    if (cylinderType && cyl.type !== cylinderType) {
      return { valid: false, reason: `Type is ${cyl.type}` };
    }
    if (cylinderSize && cyl.cylinderSize !== cylinderSize) {
      return { valid: false, reason: `Size is ${formatCylinderSize(cyl.cylinderSize)}` };
    }
    if (mode === 'OUT') {
      if (cyl.status !== 'Full – Available') {
        return { valid: false, reason: cyl.status };
      }
      return { valid: true };
    }
    if (mode === 'IN') {
      if (cyl.status !== 'Full – Issued to Customer') {
        return { valid: false, reason: cyl.status };
      }
      if (
        selectedCustomerId &&
        cyl.currentCustomerId &&
        cyl.currentCustomerId !== selectedCustomerId
      ) {
        return { valid: false, reason: `Issued to ${cyl.currentCustomerName}` };
      }
      return { valid: true };
    }
    return { valid: true };
  };

  const addNumbers = (raw: string) => {
    setInlineError('');
    const parsed = parseCylinderNumbersInput(raw);
    if (parsed.length === 0) {
      setInlineError('Please enter a cylinder number before adding.');
      return;
    }

    const existingSet = new Set(values.map(normalizeCylinderNumber));
    const next = [...values];
    const duplicates: string[] = [];

    for (const num of parsed) {
      if (existingSet.has(num)) {
        duplicates.push(num);
        continue;
      }
      existingSet.add(num);
      next.push(num);
    }

    if (duplicates.length > 0 && next.length === values.length) {
      setInlineError(`Duplicate cylinder number: ${duplicates.join(', ')} already added.`);
      return;
    }

    if (duplicates.length > 0) {
      setInlineError(`Skipped duplicate: ${duplicates.join(', ')}`);
    }

    onChange(next);
    setDraftInput('');
  };

  const removeNumber = (num: string) => {
    setInlineError('');
    onChange(values.filter((v) => v !== num));
  };

  const qtyMismatch =
    typeof expectedQuantity === 'number' && values.length !== expectedQuantity;

  const unusedSuggestions = suggestions.filter(
    (s) => !values.includes(normalizeCylinderNumber(s.cylinderNumber))
  );

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label className="text-sm font-semibold text-slate-800">
          {label} <span className="text-rose-600">*</span>
        </label>
        {typeof expectedQuantity === 'number' && (
          <span
            className={`text-xs font-bold px-2.5 py-1 rounded-full ${
              qtyMismatch
                ? 'bg-amber-50 text-amber-800 border border-amber-200'
                : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
            }`}
          >
            {values.length} / {expectedQuantity} Entered
          </span>
        )}
      </div>

      {/* Touch-friendly manual cylinder entry row */}
      <div className="flex flex-col sm:flex-row gap-2">
        <div className="flex flex-1 gap-1.5">
          <input
            type="text"
            inputMode={numericKeypad ? 'numeric' : 'text'}
            value={draftInput}
            onChange={(e) => {
              setInlineError('');
              setDraftInput(e.target.value.toUpperCase());
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ',') {
                e.preventDefault();
                addNumbers(draftInput);
              }
            }}
            placeholder={placeholder}
            className="flex-1 min-w-0 px-3.5 py-2.5 min-h-[44px] text-base sm:text-sm font-mono bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-[#0F2744]"
          />
          <button
            type="button"
            onClick={() => setNumericKeypad((prev) => !prev)}
            title={
              numericKeypad
                ? 'Switch to full ABC keyboard'
                : 'Switch to 123 numeric keyboard'
            }
            className="px-2.5 py-2 min-h-[44px] rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-xs font-bold text-slate-700 inline-flex items-center gap-1 shrink-0"
          >
            <Keyboard className="w-3.5 h-3.5" />
            <span>{numericKeypad ? '123' : 'ABC'}</span>
          </button>
        </div>
        <button
          type="button"
          onClick={() => addNumbers(draftInput)}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 min-h-[44px] text-sm font-semibold text-white bg-[#0F2744] hover:bg-blue-800 rounded-xl transition-colors shrink-0"
        >
          <Plus className="w-4 h-4" />
          Add Number
        </button>
      </div>

      {inlineError && (
        <p className="text-xs font-semibold text-rose-600 flex items-center gap-1.5">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>{inlineError}</span>
        </p>
      )}

      {values.length > 0 && (
        <div className="flex flex-wrap gap-2 p-3 bg-slate-50 border border-slate-200 rounded-xl">
          {values.map((num) => {
            const check = validateSingle(num);
            return (
              <span
                key={num}
                title={check.reason || 'Valid'}
                className={`inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1.5 min-h-[36px] rounded-lg text-xs font-mono font-semibold border ${
                  check.valid
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : 'bg-rose-50 text-rose-800 border-rose-200'
                }`}
              >
                {check.valid ? (
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                ) : (
                  <AlertCircle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
                )}
                <span>{num}</span>
                {!check.valid && check.reason && (
                  <span className="font-sans font-normal text-[11px] text-rose-700">
                    ({check.reason})
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => removeNumber(num)}
                  className="p-1 rounded hover:bg-black/10 text-slate-600 hover:text-slate-900 min-w-[24px] min-h-[24px] flex items-center justify-center"
                  aria-label={`Remove ${num}`}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </span>
            );
          })}
        </div>
      )}

      {unusedSuggestions.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-600">
          <span className="font-semibold">
            {mode === 'OUT'
              ? 'Available:'
              : mode === 'IN'
              ? 'With Customer:'
              : 'Quick Pick:'}
          </span>
          {unusedSuggestions.slice(0, 6).map((cyl) => (
            <button
              key={cyl.id}
              type="button"
              onClick={() => addNumbers(cyl.cylinderNumber)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-blue-50 hover:border-blue-300 hover:text-[#0F2744] font-mono font-semibold"
            >
              + {cyl.cylinderNumber}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
