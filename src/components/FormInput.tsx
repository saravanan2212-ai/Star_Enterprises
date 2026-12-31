import React from 'react';
import type { NumericEmptyBehavior } from '../utils/numericInput.ts';
import { NumericInput } from './NumericInput.tsx';

interface BaseFieldProps {
  label: string;
  required?: boolean;
  error?: string;
  hint?: string;
  className?: string;
}

interface FormInputProps
  extends BaseFieldProps,
    Omit<React.InputHTMLAttributes<HTMLInputElement>, 'className' | 'value' | 'min' | 'max'> {
  value?: string | number | readonly string[];
  min?: number;
  max?: number;
  allowDecimal?: boolean;
  emptyBehavior?: NumericEmptyBehavior;
  onTextChange?: (nextText: string) => void;
  onValueChange?: (nextNumber: number, nextText: string) => void;
}

export const FormInput: React.FC<FormInputProps> = ({
  label,
  required,
  error,
  hint,
  className = '',
  id,
  ...props
}) => {
  const inputId = id || `input-${label.toLowerCase().replace(/\s+/g, '-')}`;
  const fieldClass = `w-full px-3.5 py-2.5 min-h-[44px] text-base sm:text-sm bg-white border rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:bg-slate-100 disabled:text-slate-500 ${
    error
      ? 'border-rose-400 focus:border-rose-500'
      : 'border-slate-300 focus:border-[#0F2744]'
  }`;

  const {
    type,
    value,
    allowDecimal,
    emptyBehavior,
    onTextChange,
    onValueChange,
    min,
    max,
    ...inputRest
  } = props;

  return (
    <div className={className}>
      <label
        htmlFor={inputId}
        className="block text-xs sm:text-sm font-semibold text-slate-700 mb-1.5"
      >
        {label}
        {required && <span className="text-rose-600 ml-0.5">*</span>}
      </label>
      {type === 'number' ? (
        <NumericInput
          id={inputId}
          {...inputRest}
          value={typeof value === 'number' || typeof value === 'string' ? value : ''}
          min={min}
          max={max}
          allowDecimal={allowDecimal}
          emptyBehavior={emptyBehavior}
          onTextChange={onTextChange}
          onValueChange={onValueChange}
          className={fieldClass}
        />
      ) : (
        <input
          id={inputId}
          type={type}
          value={value}
          min={min}
          max={max}
          {...inputRest}
          className={fieldClass}
        />
      )}
      {hint && !error && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
      {error && <p className="mt-1 text-xs text-rose-600 font-medium">{error}</p>}
    </div>
  );
};

interface FormSelectProps
  extends BaseFieldProps,
    Omit<React.SelectHTMLAttributes<HTMLSelectElement>, 'className'> {
  children: React.ReactNode;
}

export const FormSelect: React.FC<FormSelectProps> = ({
  label,
  required,
  error,
  hint,
  className = '',
  id,
  children,
  ...props
}) => {
  const selectId = id || `select-${label.toLowerCase().replace(/\s+/g, '-')}`;
  return (
    <div className={className}>
      <label
        htmlFor={selectId}
        className="block text-xs sm:text-sm font-semibold text-slate-700 mb-1.5"
      >
        {label}
        {required && <span className="text-rose-600 ml-0.5">*</span>}
      </label>
      <select
        id={selectId}
        {...props}
        className={`w-full px-3.5 py-2.5 min-h-[44px] text-base sm:text-sm bg-white border rounded-xl text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:bg-slate-100 ${
          error
            ? 'border-rose-400 focus:border-rose-500'
            : 'border-slate-300 focus:border-[#0F2744]'
        }`}
      >
        {children}
      </select>
      {hint && !error && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
      {error && <p className="mt-1 text-xs text-rose-600 font-medium">{error}</p>}
    </div>
  );
};

interface FormTextareaProps
  extends BaseFieldProps,
    Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'className'> {}

export const FormTextarea: React.FC<FormTextareaProps> = ({
  label,
  required,
  error,
  hint,
  className = '',
  id,
  ...props
}) => {
  const textareaId = id || `textarea-${label.toLowerCase().replace(/\s+/g, '-')}`;
  return (
    <div className={className}>
      <label
        htmlFor={textareaId}
        className="block text-xs sm:text-sm font-semibold text-slate-700 mb-1.5"
      >
        {label}
        {required && <span className="text-rose-600 ml-0.5">*</span>}
      </label>
      <textarea
        id={textareaId}
        {...props}
        className={`w-full px-3.5 py-2.5 text-base sm:text-sm bg-white border rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600/20 ${
          error
            ? 'border-rose-400 focus:border-rose-500'
            : 'border-slate-300 focus:border-[#0F2744]'
        }`}
      />
      {hint && !error && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
      {error && <p className="mt-1 text-xs text-rose-600 font-medium">{error}</p>}
    </div>
  );
};
