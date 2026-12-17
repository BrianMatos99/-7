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
        className={`shrink-0 overflow-hidden bg-gradient-to-br from-[#FFF1A8] via-[#F5C451] to-[#D4AF37] flex items-center justify-center ${
          compact
            ? 'w-9 h-9 rounded-lg border border-[#D4AF37] shadow-[0_0_16px_-4px_rgba(245,196,81,0.55)]'
            : 'w-11 h-11 rounded-xl border border-[#D4AF37] shadow-[0_0_20px_-4px_rgba(245,196,81,0.55)]'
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
          <span className="font-display font-bold text-xs text-[#050506]">
            IDEAL
          </span>
        )}
      </div>

      <div className="min-w-0 leading-tight">
        <span
          className={`block font-display font-bold tracking-wide truncate ${
            compact ? 'text-sm' : 'text-[15px]'
          } ${isLight ? 'text-[#050506]' : 'text-white'}`}
        >
          {shopName}
        </span>
        {!compact && (
          <span
            className={`block text-[10px] font-medium truncate mt-0.5 ${
              isLight ? 'text-amber-700' : 'text-[#F5C451]/95'
            }`}
          >
            O ideal para sua visão.
          </span>
        )}
      </div>
    </div>
  );
};
