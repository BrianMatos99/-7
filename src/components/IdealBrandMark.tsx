import React, { useState } from 'react';

export const IDEAL_LOGO_SRC =
  '/assets/aistudio/Gemini_Generated_Image_8fcb827af480ce7d_e362f12e.jpeg';

interface BrandMarkProps {
  shopName?: string;
  compact?: boolean;
  variant?: 'navy' | 'light';
  showRays?: boolean;
  className?: string;
}

/**
 * Marca oficial Ideal Ótica exibida na parte superior da navegação, login e documentos.
 */
export const IdealBrandMark: React.FC<BrandMarkProps> = ({
  shopName = 'IDEAL ÓTICA',
  compact = false,
  variant = 'navy',
  className = '',
}) => {
  const isLight = variant === 'light';
  const [imgFailed, setImgFailed] = useState(false);

  return (
    <div
      className={`flex items-center gap-3 min-w-0 ${
        compact ? 'py-0.5' : 'py-0.5'
      } ${className}`}
    >
      <div
        className={`shrink-0 overflow-hidden bg-[#FFD000] flex items-center justify-center ${
          compact
            ? 'w-9 h-9 rounded-lg border border-[#EAB308]/70 shadow-xs'
            : 'w-11 h-11 rounded-xl border border-[#EAB308]/70 shadow-sm'
        }`}
      >
        {!imgFailed ? (
          <img
            src={IDEAL_LOGO_SRC}
            alt={shopName}
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover"
          />
        ) : (
          <span className="font-display font-bold text-xs text-[#090B0E]">
            IDEAL
          </span>
        )}
      </div>

      <div className="min-w-0 leading-tight">
        <span
          className={`block font-display font-bold tracking-wide truncate ${
            compact ? 'text-sm' : 'text-[15px]'
          } ${isLight ? 'text-[#090B0E]' : 'text-white'}`}
        >
          {shopName}
        </span>
        {!compact && (
          <span
            className={`block text-[10px] font-medium truncate mt-0.5 ${
              isLight ? 'text-amber-700' : 'text-[#FFD000]/90'
            }`}
          >
            O ideal para sua visão.
          </span>
        )}
      </div>
    </div>
  );
};
