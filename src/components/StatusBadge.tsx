import React from 'react';

type BadgeVariant = 'green' | 'orange' | 'red' | 'blue' | 'navy' | 'slate';

const VARIANT_CLASSES: Record<BadgeVariant, string> = {
  green: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  orange: 'bg-amber-50 text-amber-700 border-amber-200',
  red: 'bg-rose-50 text-rose-700 border-rose-200',
  blue: 'bg-blue-50 text-blue-700 border-blue-200',
  navy: 'bg-slate-800 text-white border-slate-700',
  slate: 'bg-slate-100 text-slate-700 border-slate-200',
};

const STATUS_TO_VARIANT: Record<string, BadgeVariant> = {
  // Cylinder statuses
  'Full – Available': 'green',
  'Full – Issued to Customer': 'blue',
  'Empty – Returned': 'green',
  'Empty – Waiting for Refill': 'orange',
  'Under Maintenance': 'red',

  // Payment statuses
  Paid: 'green',
  'Partially Paid': 'orange',
  'Unpaid / Credit': 'red',

  // Invoice statuses
  Posted: 'green',
  'Cancelled / Reversed': 'red',
  'Historical Record': 'orange',

  // Customer / Cylinder types
  Commercial: 'navy',
  Domestic: 'blue',

  // Payment modes
  Cash: 'green',
  UPI: 'blue',
  'Bank Transfer': 'blue',
  Credit: 'red',
  'Partial Payment': 'orange',

  // User states
  Active: 'green',
  Inactive: 'red',
  Admin: 'navy',
  Staff: 'blue',
};

interface StatusBadgeProps {
  status: string;
  variant?: BadgeVariant;
  className?: string;
}

export const StatusBadge: React.FC<StatusBadgeProps> = ({
  status,
  variant,
  className = '',
}) => {
  const resolvedVariant = variant || STATUS_TO_VARIANT[status] || 'slate';
  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border whitespace-nowrap ${VARIANT_CLASSES[resolvedVariant]} ${className}`}
    >
      {status}
    </span>
  );
};
