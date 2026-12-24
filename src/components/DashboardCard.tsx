import React from 'react';
import type { LucideIcon } from 'lucide-react';

interface DashboardCardProps {
  title: string;
  value: string | number;
  subtitle?: string;
  icon: LucideIcon;
  tone?: 'navy' | 'blue' | 'green' | 'orange' | 'red';
  onClick?: () => void;
}

const TONE_STYLES: Record<
  NonNullable<DashboardCardProps['tone']>,
  { iconBg: string; iconText: string; borderHover: string }
> = {
  navy: {
    iconBg: 'bg-[#0F2744]/10',
    iconText: 'text-[#0F2744]',
    borderHover: 'hover:border-[#0F2744]/40',
  },
  blue: {
    iconBg: 'bg-blue-50',
    iconText: 'text-blue-700',
    borderHover: 'hover:border-blue-300',
  },
  green: {
    iconBg: 'bg-emerald-50',
    iconText: 'text-emerald-700',
    borderHover: 'hover:border-emerald-300',
  },
  orange: {
    iconBg: 'bg-amber-50',
    iconText: 'text-amber-700',
    borderHover: 'hover:border-amber-300',
  },
  red: {
    iconBg: 'bg-rose-50',
    iconText: 'text-rose-700',
    borderHover: 'hover:border-rose-300',
  },
};

export const DashboardCard: React.FC<DashboardCardProps> = ({
  title,
  value,
  subtitle,
  icon: Icon,
  tone = 'navy',
  onClick,
}) => {
  const style = TONE_STYLES[tone];
  return (
    <div
      onClick={onClick}
      className={`bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 shadow-xs transition-colors ${
        style.borderHover
      } ${onClick ? 'cursor-pointer hover:bg-slate-50/60' : ''}`}
    >
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-slate-600 truncate">{title}</p>
          <p className="mt-2 text-3xl font-extrabold text-[#0F2744] tracking-tight truncate">
            {value}
          </p>
          {subtitle && (
            <p className="mt-1.5 text-xs text-slate-500 truncate">{subtitle}</p>
          )}
        </div>
        <div className={`p-3 rounded-xl shrink-0 ${style.iconBg} ${style.iconText}`}>
          <Icon className="w-6 h-6" />
        </div>
      </div>
    </div>
  );
};
