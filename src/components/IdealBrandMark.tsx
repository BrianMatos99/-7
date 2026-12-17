import React from 'react';

interface BrandMarkProps {
  shopName?: string;
  compact?: boolean;
  showRays?: boolean;
  className?: string;
}

/**
 * Emblema vetorial fiel ao sistema visual Ideal Ótica (Olho óptico + raios radiais dourados)
 */
export const IdealBrandMark: React.FC<BrandMarkProps> = ({
  shopName = 'IDEAL ÓTICA',
  compact = false,
  showRays = false,
  className = '',
}) => {
  return (
    <div
      className={`relative w-full rounded-xl bg-[#FFD000] border border-[#FFE97A]/70 shadow-[0_6px_20px_-8px_rgba(255,208,0,0.45)] overflow-hidden flex items-center gap-2.5 text-[#090B0E] ${
        compact ? 'h-10 px-2.5 py-1' : 'h-12 px-3 py-1.5'
      } ${className}`}
    >
      {showRays && (
        <svg
          aria-hidden="true"
          viewBox="0 0 120 48"
          className="absolute inset-0 w-full h-full opacity-20 pointer-events-none"
        >
          {Array.from({ length: 16 }).map((_, idx) => {
            const angle = (idx * Math.PI) / 8;
            const x2 = 24 + Math.cos(angle) * 60;
            const y2 = 24 + Math.sin(angle) * 60;
            return (
              <line
                key={idx}
                x1="24"
                y1="24"
                x2={x2}
                y2={y2}
                stroke="#090B0E"
                strokeWidth="0.7"
              />
            );
          })}
        </svg>
      )}

      {/* Olho óptico estilizado Ideal */}
      <svg
        viewBox="0 0 44 30"
        aria-hidden="true"
        className={`shrink-0 ${compact ? 'w-7 h-5' : 'w-8 h-5.5'}`}
      >
        {/* Cílios / raios superiores */}
        <line x1="12" y1="6" x2="10" y2="2" stroke="#090B0E" strokeWidth="1.4" strokeLinecap="round" />
        <line x1="17" y1="4.5" x2="16" y2="1" stroke="#090B0E" strokeWidth="1.4" strokeLinecap="round" />
        <line x1="22" y1="4" x2="22" y2="0.5" stroke="#090B0E" strokeWidth="1.4" strokeLinecap="round" />
        <line x1="27" y1="4.5" x2="28" y2="1" stroke="#090B0E" strokeWidth="1.4" strokeLinecap="round" />
        <line x1="32" y1="6" x2="34" y2="2" stroke="#090B0E" strokeWidth="1.4" strokeLinecap="round" />
        {/* Contorno do olho */}
        <path
          d="M 4 15 Q 22 4 40 15 Q 22 26 4 15 Z"
          fill="none"
          stroke="#090B0E"
          strokeWidth="2.1"
          strokeLinejoin="round"
        />
        {/* Íris e I */}
        <circle cx="22" cy="15" r="5.6" fill="none" stroke="#090B0E" strokeWidth="1.9" />
        <line x1="22" y1="12.2" x2="22" y2="17.8" stroke="#090B0E" strokeWidth="2.1" strokeLinecap="round" />
      </svg>

      <div className="min-w-0 flex-1 leading-tight relative z-10">
        <span className={`block font-display font-extrabold tracking-tight truncate ${compact ? 'text-xs' : 'text-sm'}`}>
          {shopName}
        </span>
        {!compact && (
          <span className="block text-[9.5px] font-semibold tracking-wide opacity-85 truncate">
            O ideal para sua visão.
          </span>
        )}
      </div>
    </div>
  );
};
