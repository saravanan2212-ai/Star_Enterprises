import React from 'react';

interface BrandLogoProps {
  compact?: boolean;
  dark?: boolean;
  companyName?: string;
  logoUrl?: string;
  size?: 'sm' | 'md' | 'lg';
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
  compact = false,
  dark = false,
  companyName = 'STAR ENTERPRISES',
  logoUrl = '/star-enterprises-logo.jpg',
  size = 'md',
}) => {
  const imgHeightClass =
    size === 'lg' ? 'h-12 sm:h-14' : size === 'sm' ? 'h-8 sm:h-9' : 'h-10 sm:h-11';

  return (
    <div className="flex items-center gap-2.5 sm:gap-3 select-none min-w-0">
      <div className="bg-white rounded-lg px-1.5 py-1 border border-slate-200/80 shadow-xs shrink-0 flex items-center justify-center">
        <img
          src={logoUrl || '/star-enterprises-logo.jpg'}
          alt={`${companyName} Logo`}
          loading="eager"
          decoding="async"
          className={`${imgHeightClass} w-auto object-contain`}
        />
      </div>
      {!compact && (
        <div className="leading-tight min-w-0">
          <div
            className={`font-extrabold tracking-wide text-sm sm:text-base md:text-lg truncate ${
              dark ? 'text-white' : 'text-[#0F2744]'
            }`}
          >
            {companyName}
          </div>
          <div
            className={`text-[11px] sm:text-xs font-medium truncate ${
              dark ? 'text-blue-200' : 'text-slate-500'
            }`}
          >
            Cylinder Billing
          </div>
        </div>
      )}
    </div>
  );
};
