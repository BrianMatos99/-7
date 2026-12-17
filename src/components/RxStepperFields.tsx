import React from 'react';
import { Minus, Plus } from 'lucide-react';

export function stepDiopter(current: string, delta: number, min = -20, max = 20): string {
  const cleaned = current.replace(',', '.').replace(/[^\d.+-]/g, '');
  const num = Number.parseFloat(cleaned);
  const base = Number.isFinite(num) ? num : 0;
  const next = Math.max(min, Math.min(max, Math.round((base + delta) * 100) / 100));
  if (Math.abs(next) < 0.001) return '0,00';
  const sign = next > 0 ? '+' : '-';
  return `${sign}${Math.abs(next).toFixed(2).replace('.', ',')}`;
}

export function stepAxis(current: string, delta: number): string {
  const cleaned = current.replace(/[^\d-]/g, '');
  const num = Number.parseInt(cleaned, 10);
  const base = Number.isFinite(num) ? num : 90;
  let next = base + delta;
  if (next > 180) next = next - 180;
  if (next < 0) next = 180 + next;
  return `${next}°`;
}

export function stepMm(
  current: string,
  delta: number,
  min = 10,
  max = 45,
  fallback = 31
): string {
  const cleaned = current.replace(',', '.').replace(/[^\d.+-]/g, '');
  const num = Number.parseFloat(cleaned);
  const base = Number.isFinite(num) ? num : fallback;
  const next = Math.max(min, Math.min(max, Math.round((base + delta) * 10) / 10));
  const formatted = Number.isInteger(next) ? next.toFixed(0) : next.toFixed(1).replace('.', ',');
  return `${formatted} mm`;
}

interface StepperInputProps {
  label: string;
  value: string;
  onChange: (val: string) => void;
  onMinus: () => void;
  onPlus: () => void;
  placeholder?: string;
  required?: boolean;
  presets?: Array<{ label: string; value: string }>;
  accentClass?: string;
}

const StepperControl: React.FC<StepperInputProps> = ({
  label,
  value,
  onChange,
  onMinus,
  onPlus,
  placeholder,
  required,
  presets,
  accentClass = 'text-slate-400',
}) => {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-1">
        <span className={`text-[11px] font-semibold uppercase tracking-wide ${accentClass}`}>
          {label}
        </span>
        {presets && presets.length > 0 && (
          <div className="flex flex-wrap gap-1 justify-end">
            {presets.map((p) => (
              <button
                key={p.label}
                type="button"
                onClick={() => onChange(p.value)}
                className={`px-1.5 py-0.5 rounded text-[10px] font-mono border cursor-pointer transition-colors ${
                  value === p.value
                    ? 'bg-[#FFD000]/20 text-[#FFD000] border-[#FFD000]/50 font-semibold'
                    : 'bg-white/[0.04] text-slate-400 border-white/10 hover:text-white hover:bg-white/[0.08]'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>
        )}
      </div>

      <div className="flex items-stretch gap-1">
        <button
          type="button"
          onClick={onMinus}
          aria-label={`Diminuir ${label}`}
          className="min-w-[38px] min-h-[38px] px-2 flex items-center justify-center rounded-lg bg-white/[0.06] border border-white/15 text-slate-200 hover:bg-[#FFD000]/15 hover:text-[#FFD000] hover:border-[#FFD000]/45 active:scale-95 transition-all cursor-pointer shrink-0"
        >
          <Minus className="w-3.5 h-3.5" />
        </button>

        <input
          type="text"
          required={required}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className="w-full min-w-0 min-h-[38px] px-2.5 py-1.5 text-center font-mono text-sm font-semibold text-white bg-[#0B0D11] border border-white/15 rounded-lg focus:outline-none focus:border-[#FFD000]"
        />

        <button
          type="button"
          onClick={onPlus}
          aria-label={`Aumentar ${label}`}
          className="min-w-[38px] min-h-[38px] px-2 flex items-center justify-center rounded-lg bg-white/[0.06] border border-white/15 text-slate-200 hover:bg-[#FFD000]/15 hover:text-[#FFD000] hover:border-[#FFD000]/45 active:scale-95 transition-all cursor-pointer shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};

export interface RxEyeValues {
  esf: string;
  cil: string;
  eixo: string;
  add: string;
  dnp: string;
  altura: string;
}

interface RxEyeCardProps {
  eyeLabel: string;
  eyeBadge: 'OD' | 'OE';
  values: RxEyeValues;
  onChange: (field: keyof RxEyeValues, val: string) => void;
  showAdd?: boolean;
}

export const RxEyeCard: React.FC<RxEyeCardProps> = ({
  eyeLabel,
  eyeBadge,
  values,
  onChange,
  showAdd = true,
}) => {
  const isOD = eyeBadge === 'OD';

  return (
    <div
      className={`rounded-xl border p-3.5 space-y-3 ${
        isOD
          ? 'border-[#FFD000]/30 bg-[#14171E]'
          : 'border-white/15 bg-[#12151C]'
      }`}
    >
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-white/10">
        <div className="flex items-center gap-2">
          <span
            className={`px-2 py-0.5 rounded-md text-xs font-bold tracking-wide ${
              isOD
                ? 'bg-[#FFD000] text-[#090B0E]'
                : 'bg-white/15 text-white'
            }`}
          >
            {eyeBadge}
          </span>
          <span className="text-xs font-semibold text-slate-200">{eyeLabel}</span>
        </div>
        <span className="text-[11px] font-mono text-slate-400">
          {values.esf || '0,00'} / {values.cil || '0,00'} {values.eixo ? `· ${values.eixo}` : ''}
        </span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <StepperControl
          label="Esférico (ESF) *"
          required
          value={values.esf}
          onChange={(v) => onChange('esf', v)}
          onMinus={() => onChange('esf', stepDiopter(values.esf, -0.25))}
          onPlus={() => onChange('esf', stepDiopter(values.esf, 0.25))}
          placeholder="-1,50"
          accentClass={isOD ? 'text-[#FFD000]' : 'text-slate-300'}
          presets={[
            { label: '-2,00', value: '-2,00' },
            { label: '-1,00', value: '-1,00' },
            { label: '0,00', value: '0,00' },
            { label: '+1,00', value: '+1,00' },
            { label: '+2,00', value: '+2,00' },
          ]}
        />

        <StepperControl
          label="Cilíndrico (CIL) *"
          required
          value={values.cil}
          onChange={(v) => onChange('cil', v)}
          onMinus={() => onChange('cil', stepDiopter(values.cil, -0.25, -10, 0))}
          onPlus={() => onChange('cil', stepDiopter(values.cil, 0.25, -10, 0))}
          placeholder="-0,50"
          presets={[
            { label: '0,00', value: '0,00' },
            { label: '-0,50', value: '-0,50' },
            { label: '-1,00', value: '-1,00' },
            { label: '-1,50', value: '-1,50' },
          ]}
        />

        <StepperControl
          label="Eixo (0°–180°)"
          value={values.eixo}
          onChange={(v) => onChange('eixo', v)}
          onMinus={() => onChange('eixo', stepAxis(values.eixo, -5))}
          onPlus={() => onChange('eixo', stepAxis(values.eixo, 5))}
          placeholder="90°"
          presets={[
            { label: '0°', value: '0°' },
            { label: '45°', value: '45°' },
            { label: '90°', value: '90°' },
            { label: '180°', value: '180°' },
          ]}
        />

        {showAdd ? (
          <StepperControl
            label="Adição (ADD)"
            value={values.add}
            onChange={(v) => onChange('add', v)}
            onMinus={() => onChange('add', stepDiopter(values.add, -0.25, 0, 4))}
            onPlus={() => onChange('add', stepDiopter(values.add, 0.25, 0, 4))}
            placeholder="+2,00"
            presets={[
              { label: '+1,00', value: '+1,00' },
              { label: '+1,50', value: '+1,50' },
              { label: '+2,00', value: '+2,00' },
              { label: '+2,50', value: '+2,50' },
            ]}
          />
        ) : (
          <div className="hidden sm:block" />
        )}

        <StepperControl
          label="DNP (mm)"
          value={values.dnp}
          onChange={(v) => onChange('dnp', v)}
          onMinus={() => onChange('dnp', stepMm(values.dnp, -0.5, 20, 42, 31))}
          onPlus={() => onChange('dnp', stepMm(values.dnp, 0.5, 20, 42, 31))}
          placeholder="31,5 mm"
          presets={[
            { label: '30 mm', value: '30 mm' },
            { label: '31,5 mm', value: '31,5 mm' },
            { label: '32 mm', value: '32 mm' },
          ]}
        />

        <StepperControl
          label="Altura (mm)"
          value={values.altura}
          onChange={(v) => onChange('altura', v)}
          onMinus={() => onChange('altura', stepMm(values.altura, -0.5, 10, 35, 18))}
          onPlus={() => onChange('altura', stepMm(values.altura, 0.5, 10, 35, 18))}
          placeholder="18 mm"
          presets={[
            { label: '16 mm', value: '16 mm' },
            { label: '18 mm', value: '18 mm' },
            { label: '20 mm', value: '20 mm' },
          ]}
        />
      </div>
    </div>
  );
};
