import React from 'react';

interface Props {
  value: string;
  size?: number;
  className?: string;
}

/**
 * Deterministic visual QR-style verification matrix for OS / POS printed tickets.
 * Encodes finder patterns in 3 corners + data cells derived from the payload hash.
 */
export const QrCodeSvg: React.FC<Props> = ({ value, size = 64, className = '' }) => {
  const grid = 21;
  const cells: boolean[][] = Array.from({ length: grid }, () =>
    Array.from({ length: grid }, () => false)
  );

  const drawFinder = (r0: number, c0: number) => {
    for (let r = 0; r < 7; r++) {
      for (let c = 0; c < 7; c++) {
        const isBorder = r === 0 || r === 6 || c === 0 || c === 6;
        const isInner = r >= 2 && r <= 4 && c >= 2 && c <= 4;
        cells[r0 + r][c0 + c] = isBorder || isInner;
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, grid - 7);
  drawFinder(grid - 7, 0);

  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  for (let r = 0; r < grid; r++) {
    for (let c = 0; c < grid; c++) {
      const inTopLeft = r < 8 && c < 8;
      const inTopRight = r < 8 && c >= grid - 8;
      const inBottomLeft = r >= grid - 8 && c < 8;
      if (inTopLeft || inTopRight || inBottomLeft) continue;

      if (r === 6 || c === 6) {
        cells[r][c] = (r + c) % 2 === 0;
        continue;
      }

      const bitSeed = (hash ^ (r * 31 + c * 17 + (value.charCodeAt((r + c) % Math.max(1, value.length)) || 7))) >>> 0;
      cells[r][c] = (bitSeed & 1) === 1;
    }
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${grid} ${grid}`}
      className={`bg-white p-1 border border-slate-300 rounded ${className}`}
      role="img"
      aria-label={`QR Code ${value}`}
    >
      {cells.map((row, r) =>
        row.map((filled, c) =>
          filled ? (
            <rect key={`${r}-${c}`} x={c} y={r} width={1} height={1} fill="#090B0E" />
          ) : null
        )
      )}
    </svg>
  );
};
