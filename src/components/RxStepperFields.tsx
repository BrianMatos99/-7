import React from 'react';
import { ChevronDown, ChevronUp, Copy, Minus, Plus } from 'lucide-react';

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

export interface RxEyeValues {
  esf: string;
  cil: string;
  eixo: string;
  add: string;
  dnp: string;
  altura: string;
}

interface CompactCellProps {
  label: string;
  value: string;
  onChange: (val: string) => void;
  onStepUp: () => void;
  onStepDown: () => void;
  placeholder?: string;
  required?: boolean;
  disabled?: boolean;
}

const CompactStepperCell: React.FC<CompactCellProps> = ({
  label,
  value,
  onChange,
  onStepUp,
  onStepDown,
  placeholder,
  disabled,
}) => {
  return (
    <div
      className={`flex items-stretch bg-[#050506] border border-[#D4AF37]/25 rounded-lg overflow-hidden focus-within:border-[#F5C451] transition-colors ${
        disabled ? 'opacity-50' : ''
      }`}
    >
      <input
        type="text"
        aria-label={label}
        disabled={disabled}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowUp') {
            e.preventDefault();
            onStepUp();
          } else if (e.key === 'ArrowDown') {
            e.preventDefault();
            onStepDown();
          }
        }}
        placeholder={placeholder}
        className="w-full min-w-0 px-2 py-1.5 text-center font-mono tabular-nums text-xs sm:text-sm font-semibold text-white placeholder:text-slate-600 bg-transparent focus:outline-none"
      />
      <div className="flex flex-col border-l border-[#D4AF37]/20 w-5 shrink-0 bg-[#0B1018]">
        <button
          type="button"
          tabIndex={-1}
          disabled={disabled}
          onClick={onStepUp}
          aria-label={`Aumentar ${label}`}
          className="flex-1 flex items-center justify-center text-slate-400 hover:text-[#F5C451] hover:bg-[#F5C451]/15 cursor-pointer disabled:cursor-not-allowed"
        >
          <ChevronUp className="w-3 h-3" />
        </button>
        <button
          type="button"
          tabIndex={-1}
          disabled={disabled}
          onClick={onStepDown}
          aria-label={`Diminuir ${label}`}
          className="flex-1 flex items-center justify-center border-t border-[#D4AF37]/20 text-slate-400 hover:text-[#F5C451] hover:bg-[#F5C451]/15 cursor-pointer disabled:cursor-not-allowed"
        >
          <ChevronDown className="w-3 h-3" />
        </button>
      </div>
    </div>
  );
};

interface RxCompactGridProps {
  od: RxEyeValues;
  oe: RxEyeValues;
  onOdChange: (field: keyof RxEyeValues, val: string) => void;
  onOeChange: (field: keyof RxEyeValues, val: string) => void;
  onCopyOdToOe?: () => void;
  showAdd?: boolean;
}

const EYE_FIELDS: Array<{
  key: keyof RxEyeValues;
  short: string;
  required?: boolean;
  placeholder: string;
  stepUp: (v: string) => string;
  stepDown: (v: string) => string;
}> = [
  {
    key: 'esf',
    short: 'ESF *',
    required: true,
    placeholder: '0,00',
    stepUp: (v) => stepDiopter(v, 0.25),
    stepDown: (v) => stepDiopter(v, -0.25),
  },
  {
    key: 'cil',
    short: 'CIL *',
    required: true,
    placeholder: '0,00',
    stepUp: (v) => stepDiopter(v, 0.25, -10, 0),
    stepDown: (v) => stepDiopter(v, -0.25, -10, 0),
  },
  {
    key: 'eixo',
    short: 'EIXO',
    placeholder: '90°',
    stepUp: (v) => stepAxis(v, 5),
    stepDown: (v) => stepAxis(v, -5),
  },
  {
    key: 'add',
    short: 'ADD',
    placeholder: '+2,00',
    stepUp: (v) => stepDiopter(v, 0.25, 0, 4),
    stepDown: (v) => stepDiopter(v, -0.25, 0, 4),
  },
  {
    key: 'dnp',
    short: 'DNP',
    placeholder: '31,5 mm',
    stepUp: (v) => stepMm(v, 0.5, 20, 42, 31),
    stepDown: (v) => stepMm(v, -0.5, 20, 42, 31),
  },
  {
    key: 'altura',
    short: 'ALT',
    placeholder: '18 mm',
    stepUp: (v) => stepMm(v, 0.5, 10, 35, 18),
    stepDown: (v) => stepMm(v, -0.5, 10, 35, 18),
  },
];

export const RxCompactGrid: React.FC<RxCompactGridProps> = ({
  od,
  oe,
  onOdChange,
  onOeChange,
  onCopyOdToOe,
  showAdd = true,
}) => {
  const visibleFields = showAdd ? EYE_FIELDS : EYE_FIELDS.filter((f) => f.key !== 'add');

  const renderEyeMobile = (
    eyeCode: 'OD' | 'OE',
    eyeLabel: string,
    values: RxEyeValues,
    onChange: (field: keyof RxEyeValues, val: string) => void
  ) => (
    <div className="tech-inset border border-[#D4AF37]/20 rounded-lg p-3 space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-white">
          <strong className={eyeCode === 'OD' ? 'text-[#F5C451]' : 'text-slate-200'}>{eyeCode}</strong> · {eyeLabel}
        </span>
        <span className="text-[11px] font-mono tabular-nums text-slate-400">
          {values.esf || '0,00'} / {values.cil || '0,00'}
        </span>
      </div>
      <div className="grid grid-cols-3 gap-2">
        {visibleFields.map((f) => (
          <div key={f.key} className="space-y-1">
            <label className="block text-[10px] font-medium text-slate-400">
              {f.short}
            </label>
            <CompactStepperCell
              label={`${eyeCode} ${f.short}`}
              required={f.required}
              value={values[f.key]}
              onChange={(val) => onChange(f.key, val)}
              onStepUp={() => onChange(f.key, f.stepUp(values[f.key]))}
              onStepDown={() => onChange(f.key, f.stepDown(values[f.key]))}
              placeholder={f.placeholder}
            />
          </div>
        ))}
      </div>
    </div>
  );

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-slate-400">
          Digite os graus ou use as setas ↑↓
        </span>
        {onCopyOdToOe && (
          <button
            type="button"
            onClick={onCopyOdToOe}
            className="inline-flex items-center gap-1 text-xs font-semibold text-[#F5C451] hover:underline cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" />
            <span>Copiar OD → OE</span>
          </button>
        )}
      </div>

      {/* Tabela enxuta Desktop */}
      <div className="hidden md:block tech-inset border border-[#D4AF37]/20 rounded-lg p-3">
        <div
          className={`grid gap-2 items-center ${
            showAdd
              ? 'grid-cols-[44px_repeat(6,minmax(0,1fr))]'
              : 'grid-cols-[44px_repeat(5,minmax(0,1fr))]'
          }`}
        >
          <span className="text-[11px] font-semibold text-slate-400">Olho</span>
          {visibleFields.map((f) => (
            <span
              key={f.key}
              className="text-[11px] font-semibold uppercase tracking-wide text-slate-400 text-center"
            >
              {f.short}
            </span>
          ))}

          {/* Linha OD */}
          <span className="text-xs font-bold text-[#F5C451]">OD</span>
          {visibleFields.map((f) => (
            <CompactStepperCell
              key={`od-${f.key}`}
              label={`OD ${f.short}`}
              required={f.required}
              value={od[f.key]}
              onChange={(val) => onOdChange(f.key, val)}
              onStepUp={() => onOdChange(f.key, f.stepUp(od[f.key]))}
              onStepDown={() => onOdChange(f.key, f.stepDown(od[f.key]))}
              placeholder={f.placeholder}
            />
          ))}

          {/* Linha OE */}
          <span className="text-xs font-bold text-slate-200">OE</span>
          {visibleFields.map((f) => (
            <CompactStepperCell
              key={`oe-${f.key}`}
              label={`OE ${f.short}`}
              required={f.required}
              value={oe[f.key]}
              onChange={(val) => onOeChange(f.key, val)}
              onStepUp={() => onOeChange(f.key, f.stepUp(oe[f.key]))}
              onStepDown={() => onOeChange(f.key, f.stepDown(oe[f.key]))}
              placeholder={f.placeholder}
            />
          ))}
        </div>
      </div>

      {/* Versão compacta Mobile */}
      <div className="md:hidden space-y-2.5">
        {renderEyeMobile('OD', 'Olho Direito', od, onOdChange)}
        {renderEyeMobile('OE', 'Olho Esquerdo', oe, onOeChange)}
      </div>
    </div>
  );
};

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
  const fields = showAdd ? EYE_FIELDS : EYE_FIELDS.filter((f) => f.key !== 'add');

  return (
    <div className="rounded-lg border border-[#D4AF37]/20 tech-inset p-3 space-y-2.5">
      <div className="flex items-center justify-between border-b border-[#D4AF37]/20 pb-1.5">
        <span className="text-xs font-semibold text-white">
          <strong className={eyeBadge === 'OD' ? 'text-[#F5C451]' : 'text-slate-200'}>
            {eyeBadge}
          </strong>{' '}
          · {eyeLabel}
        </span>
        <span className="text-[11px] font-mono tabular-nums text-slate-400">
          {values.esf || '0,00'} / {values.cil || '0,00'}
        </span>
      </div>

      <div className="grid grid-cols-3 gap-2">
        {fields.map((f) => (
          <div key={f.key} className="space-y-1">
            <div className="flex items-center justify-between">
              <label className="text-[10px] font-medium text-slate-400">{f.short}</label>
              <div className="flex items-center gap-0.5">
                <button
                  type="button"
                  onClick={() => onChange(f.key, f.stepDown(values[f.key]))}
                  aria-label={`Diminuir ${eyeBadge} ${f.short}`}
                  className="p-0.5 text-slate-400 hover:text-[#F5C451] cursor-pointer"
                >
                  <Minus className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => onChange(f.key, f.stepUp(values[f.key]))}
                  aria-label={`Aumentar ${eyeBadge} ${f.short}`}
                  className="p-0.5 text-slate-400 hover:text-[#F5C451] cursor-pointer"
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>
            </div>
            <input
              type="text"
              value={values[f.key]}
              onChange={(e) => onChange(f.key, e.target.value)}
              placeholder={f.placeholder}
              className="w-full px-2 py-1.5 text-center font-mono tabular-nums text-xs font-semibold text-white bg-[#050506] border border-[#D4AF37]/25 placeholder:text-slate-600 rounded-md focus:outline-none focus:border-[#F5C451]"
            />
          </div>
        ))}
      </div>
    </div>
  );
};
