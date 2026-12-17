import React from 'react';
import { LENS_TYPE_LABELS, LensType } from '../types/optical';

interface EyeSpecs {
  esf: string;
  cil: string;
  eixo?: string;
  add?: string;
  dnp?: string;
  altura?: string;
}

interface Props {
  od: EyeSpecs;
  oe: EyeSpecs;
  lensType?: LensType;
  medidaAro?: string;
  prisma?: string;
  compact?: boolean;
}

function parseAxisDegrees(raw?: string): number | null {
  if (!raw) return null;
  const cleaned = Number(raw.replace(/[^\d.-]/g, ''));
  if (!Number.isFinite(cleaned)) return null;
  return Math.max(0, Math.min(180, cleaned));
}

function parseDiopterNumber(raw?: string): number {
  if (!raw) return 0;
  const val = Number(raw.replace(',', '.').replace(/[^\d.-]/g, ''));
  return Number.isFinite(val) ? val : 0;
}

const LensProtractorSvg: React.FC<{
  label: 'OD' | 'OE';
  eye: EyeSpecs;
  compact?: boolean;
}> = ({ label, eye, compact }) => {
  const axis = parseAxisDegrees(eye.eixo);
  const cilNum = parseDiopterNumber(eye.cil);
  const esfNum = parseDiopterNumber(eye.esf);
  const hasAstigmatism = Math.abs(cilNum) > 0 || axis !== null;
  const angle = axis ?? 0;

  // TABO standard: 0° right, 90° top, 180° left -> SVG y is inverted
  const rad = (-angle * Math.PI) / 180;
  const r = 34;
  const x1 = 50 + Math.cos(rad) * r;
  const y1 = 50 + Math.sin(rad) * r;
  const x2 = 50 - Math.cos(rad) * r;
  const y2 = 50 - Math.sin(rad) * r;

  const isPlus = esfNum > 0;
  const isMinus = esfNum < 0;

  return (
    <div className="flex flex-col items-center gap-1.5">
      <div className="flex items-center justify-between w-full px-1 text-[11px]">
        <span className="font-display font-bold text-[#FFD000]">
          {label} · {label === 'OD' ? 'Olho Direito' : 'Olho Esquerdo'}
        </span>
        <span className="font-mono text-slate-300 tabular-nums">
          {eye.dnp ? `DNP ${eye.dnp}` : 'DNP —'}
          {eye.altura ? ` · Alt ${eye.altura}` : ''}
        </span>
      </div>

      <svg
        viewBox="0 0 100 100"
        className={compact ? 'w-24 h-24' : 'w-28 h-28 sm:w-32 sm:h-32'}
        role="img"
        aria-label={`Diagrama óptico ${label}: Esférico ${eye.esf || '0,00'}, Cilíndrico ${eye.cil || '0,00'}, Eixo ${eye.eixo || '0'} graus`}
      >
        <defs>
          <radialGradient id={`lensGrad_${label}`} cx="42%" cy="38%" r="65%">
            <stop offset="0%" stopColor="#1B1F28" />
            <stop offset="68%" stopColor="#12151C" />
            <stop offset="100%" stopColor="#090B0E" />
          </radialGradient>
        </defs>

        {/* Aro externo escuro de lente oftálmica */}
        <circle
          cx="50"
          cy="50"
          r="43"
          fill={`url(#lensGrad_${label})`}
          stroke={hasAstigmatism || isPlus || isMinus ? '#FFD000' : 'rgba(255, 255, 255, 0.25)'}
          strokeWidth="1.5"
        />

        {/* Anéis de graduação TABO */}
        <circle
          cx="50"
          cy="50"
          r="34"
          fill="none"
          stroke="rgba(255, 208, 0, 0.28)"
          strokeDasharray="2 3"
          strokeWidth="0.75"
        />

        {/* Marcações cardeais 0°, 90°, 180° */}
        <line x1="10" y1="50" x2="90" y2="50" stroke="rgba(255, 208, 0, 0.2)" strokeWidth="0.7" />
        <line x1="50" y1="10" x2="50" y2="90" stroke="rgba(255, 255, 255, 0.16)" strokeWidth="0.7" />

        {/* Ticks do transferidor TABO (a cada 30° no hemisfério superior) */}
        {[0, 30, 60, 90, 120, 150, 180].map((deg) => {
          const tRad = (-deg * Math.PI) / 180;
          const ix = 50 + Math.cos(tRad) * 39;
          const iy = 50 + Math.sin(tRad) * 39;
          const ox = 50 + Math.cos(tRad) * 43;
          const oy = 50 + Math.sin(tRad) * 43;
          return (
            <line
              key={deg}
              x1={ix}
              y1={iy}
              x2={ox}
              y2={oy}
              stroke="#FFD000"
              strokeWidth="0.95"
            />
          );
        })}

        {/* Meridiano do Eixo Cilíndrico (TABO) */}
        {hasAstigmatism && (
          <g>
            <line
              x1={x1}
              y1={y1}
              x2={x2}
              y2={y2}
              stroke="#FFD000"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
            <circle cx={x1} cy={y1} r="2.4" fill="#FFE875" />
            <circle cx={x2} cy={y2} r="2.4" fill="#FFE875" />
          </g>
        )}

        {/* Centro Óptico (Cruz DNP / Altura) */}
        <line x1="45" y1="50" x2="55" y2="50" stroke="#F8FAFC" strokeWidth="1.1" />
        <line x1="50" y1="45" x2="50" y2="55" stroke="#F8FAFC" strokeWidth="1.1" />
        <circle cx="50" cy="50" r="1.6" fill="#FFD000" />

        {/* Zona de Adição (Multifocal / Bifocal) */}
        {eye.add && (
          <path
            d="M 32 69 Q 50 61 68 69"
            fill="none"
            stroke="#34D399"
            strokeWidth="1.35"
            strokeDasharray="2 2"
          />
        )}

        <text x="50" y="9" textAnchor="middle" fill="#94A3B8" fontSize="6" fontFamily="monospace">
          90°
        </text>
        <text x="95" y="52" textAnchor="middle" fill="#94A3B8" fontSize="5.5" fontFamily="monospace">
          0°
        </text>
        <text x="5" y="52" textAnchor="middle" fill="#94A3B8" fontSize="5.5" fontFamily="monospace">
          180°
        </text>
      </svg>

      <div className="w-full text-center font-mono text-[11px] text-slate-200 tabular-nums">
        <span>{eye.esf || '0,00'}</span>
        <span className="text-slate-500"> · </span>
        <span className="text-[#FFD000] font-semibold">{eye.cil || '0,00'}</span>
        {eye.eixo ? <span className="text-slate-400"> ({eye.eixo})</span> : null}
      </div>
      {eye.add && (
        <span className="font-mono text-[10px] text-emerald-400 font-medium tabular-nums">
          ADD {eye.add}
        </span>
      )}
    </div>
  );
};

export const OpticalRxDiagram: React.FC<Props> = ({
  od,
  oe,
  lensType,
  medidaAro,
  prisma,
  compact = false,
}) => {
  return (
    <div
      className={`tech-dot-matrix tech-reticle border border-white/10 rounded-lg ${
        compact ? 'p-3' : 'p-4'
      } space-y-3`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] border-b border-white/10 pb-2">
        <span className="font-display font-semibold text-white">
          Calibração Óptica OD / OE & DNP
        </span>
        <span className="font-mono text-slate-300 tabular-nums">
          {lensType ? LENS_TYPE_LABELS[lensType] : 'Receita'}
          {medidaAro ? ` · Aro ${medidaAro}` : ''}
          {prisma ? ` · ${prisma}` : ''}
        </span>
      </div>

      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 sm:gap-4">
        <LensProtractorSvg label="OD" eye={od} compact={compact} />

        {/* Ponte nasal conectando OD e OE */}
        <div className="flex flex-col items-center justify-center gap-1 px-1">
          <div className="w-6 sm:w-8 h-3 border-t-2 border-x border-[#FFD000]/75 rounded-t-full" />
          <span className="font-mono text-[10px] text-slate-400 uppercase">Ponte</span>
        </div>

        <LensProtractorSvg label="OE" eye={oe} compact={compact} />
      </div>
    </div>
  );
};
