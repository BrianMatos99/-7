import React, { useMemo, useState } from 'react';

export interface Empirical3DBarDatum {
  id: string;
  label: string;
  value: number;
  formattedValue: string;
  sublabel?: string;
  accent?: 'gold' | 'emerald' | 'rose' | 'slate';
}

interface Props {
  title: string;
  subtitle?: string;
  data: Empirical3DBarDatum[];
  height?: number;
}

const ACCENT_PALETTE: Record<
  NonNullable<Empirical3DBarDatum['accent']>,
  { top: string; front: string; side: string; stroke: string; text: string }
> = {
  gold: {
    top: '#FFF1A8',
    front: '#F5C451',
    side: '#9A781E',
    stroke: 'rgba(255, 241, 168, 0.55)',
    text: '#FFF1A8',
  },
  emerald: {
    top: '#6EE7B7',
    front: '#10B981',
    side: '#065F46',
    stroke: 'rgba(110, 231, 183, 0.45)',
    text: '#6EE7B7',
  },
  rose: {
    top: '#FDA4AF',
    front: '#F43F5E',
    side: '#881337',
    stroke: 'rgba(253, 164, 175, 0.45)',
    text: '#FDA4AF',
  },
  slate: {
    top: '#CBD5E1',
    front: '#64748B',
    side: '#1E293B',
    stroke: 'rgba(203, 213, 225, 0.35)',
    text: '#CBD5E1',
  },
};

export const Empirical3DChart: React.FC<Props> = ({
  title,
  subtitle,
  data,
  height = 220,
}) => {
  const [hoveredId, setHoveredId] = useState<string | null>(null);

  const maxValue = useMemo(
    () => Math.max(1, ...data.map((d) => Math.max(0, d.value))),
    [data]
  );

  const activeDatum =
    data.find((d) => d.id === hoveredId) ||
    data.reduce<Empirical3DBarDatum | null>(
      (best, cur) => (!best || cur.value > best.value ? cur : best),
      null
    );

  const svgW = 560;
  const svgH = height;
  const padL = 26;
  const padR = 26;
  const baseBottomY = svgH - 38;
  const maxBarH = Math.max(60, svgH - 84);
  const count = Math.max(1, data.length);
  const slotW = (svgW - padL - padR) / count;
  const barW = Math.min(46, Math.max(24, slotW * 0.44));
  const dx = 12; // Profundidade axonométrica X
  const dy = -9; // Profundidade axonométrica Y

  return (
    <div className="tech-surface empirical-3d-plate border border-[#D4AF37]/20 rounded-xl p-5 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-xs font-bold uppercase tracking-wider text-white">{title}</h3>
          {subtitle && <p className="text-xs text-slate-400 mt-0.5">{subtitle}</p>}
        </div>
        {activeDatum && (
          <div className="text-right font-mono tabular-nums">
            <p className="text-sm font-bold text-[#F5C451]">{activeDatum.formattedValue}</p>
            <p className="text-[11px] text-slate-400">
              {activeDatum.label}
              {activeDatum.sublabel ? ` · ${activeDatum.sublabel}` : ''}
            </p>
          </div>
        )}
      </div>

      <div className="w-full overflow-hidden">
        <svg viewBox={`0 0 ${svgW} ${svgH}`} className="w-full h-auto select-none">
          {/* Plano de base axonométrico e linhas calibradas */}
          {[0.25, 0.5, 0.75, 1].map((ratio) => {
            const y = baseBottomY - ratio * maxBarH;
            return (
              <line
                key={ratio}
                x1={padL}
                y1={y}
                x2={svgW - padR}
                y2={y}
                stroke="rgba(212, 175, 55, 0.1)"
                strokeDasharray="3 4"
              />
            );
          })}
          <polygon
            points={`${padL - 8},${baseBottomY + 4} ${svgW - padR - 4},${baseBottomY + 4} ${
              svgW - padR + dx + 4
            },${baseBottomY + dy} ${padL + dx},${baseBottomY + dy}`}
            fill="rgba(245, 196, 81, 0.04)"
            stroke="rgba(212, 175, 55, 0.2)"
            strokeWidth="1"
          />

          {data.map((item, idx) => {
            const safeVal = Math.max(0, item.value);
            const h = safeVal > 0 ? Math.max(8, (safeVal / maxValue) * maxBarH) : 3;
            const centerX = padL + slotW * idx + slotW / 2;
            const x = centerX - barW / 2 - dx / 2;
            const yTop = baseBottomY - h;
            const palette = ACCENT_PALETTE[item.accent || 'gold'];
            const isHovered = hoveredId === item.id;

            // Faces do prisma 3D empírico: Frente, Topo e Lateral Direita
            const frontPoints = `${x},${yTop} ${x + barW},${yTop} ${x + barW},${baseBottomY} ${x},${baseBottomY}`;
            const topPoints = `${x},${yTop} ${x + dx},${yTop + dy} ${x + barW + dx},${
              yTop + dy
            } ${x + barW},${yTop}`;
            const sidePoints = `${x + barW},${yTop} ${x + barW + dx},${yTop + dy} ${
              x + barW + dx
            },${baseBottomY + dy} ${x + barW},${baseBottomY}`;

            return (
              <g
                key={item.id}
                onMouseEnter={() => setHoveredId(item.id)}
                onMouseLeave={() => setHoveredId(null)}
                className="cursor-pointer"
                style={{
                  opacity: hoveredId && !isHovered ? 0.65 : 1,
                  transition: 'opacity 160ms ease',
                }}
              >
                <polygon
                  points={sidePoints}
                  fill={palette.side}
                  stroke={palette.stroke}
                  strokeWidth="0.7"
                />
                <polygon
                  points={frontPoints}
                  fill={palette.front}
                  fillOpacity={isHovered ? 0.96 : 0.85}
                  stroke={palette.stroke}
                  strokeWidth="0.7"
                />
                <polygon
                  points={topPoints}
                  fill={palette.top}
                  stroke={palette.stroke}
                  strokeWidth="0.8"
                />

                {/* Valor numérico empírico acima do topo do prisma */}
                <text
                  x={x + barW / 2 + dx / 2}
                  y={yTop + dy - 7}
                  textAnchor="middle"
                  fill={palette.text}
                  fontSize="10"
                  className="font-mono font-semibold tabular-nums"
                >
                  {item.formattedValue}
                </text>

                {/* Rótulo no eixo horizontal */}
                <text
                  x={centerX}
                  y={baseBottomY + 19}
                  textAnchor="middle"
                  fill={isHovered ? '#FFFFFF' : '#94A3B8'}
                  fontSize="10"
                  className="font-sans font-medium"
                >
                  {item.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
};
