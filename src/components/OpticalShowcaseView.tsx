import React, { useRef, useState } from 'react';
import { ArrowLeftRight, Eye, Glasses, Ruler, SlidersHorizontal, ArrowRight } from 'lucide-react';
import { Optical3DEmpiricalCanvas } from './Optical3DEmpiricalCanvas';

interface Props {
  onStartOrder: () => void;
}

type DemoTab = 'tratamentos' | 'grau' | 'centragem';
type TreatmentKey = 'comum' | 'antirreflexo' | 'filtro_azul' | 'fotossensivel' | 'alto_indice';
type VisionErrorKey = 'normal' | 'miopia' | 'astigmatismo' | 'presbiopia';

const STREET_SCENE_IMG = '/src/assets/images/lens_demo_street_1797495022094.jpg';

const TREATMENTS: Record<
  TreatmentKey,
  {
    name: string;
    subtitle: string;
    benefit: string;
    overlayClass: string;
    filterStyle: string;
  }
> = {
  comum: {
    name: 'Lente Comum',
    subtitle: 'Sem tratamento antirreflexo',
    benefit: 'Apresenta reflexos de luz branca, faróis e telas no campo visual.',
    overlayClass: 'bg-white/25',
    filterStyle: 'contrast(0.92) brightness(1.06)',
  },
  antirreflexo: {
    name: 'Antirreflexo HD',
    subtitle: 'Transparência e direção noturna',
    benefit: 'Elimina reflexos incômodos de faróis, letreiros e iluminação interna.',
    overlayClass: 'bg-transparent',
    filterStyle: 'contrast(1.12) saturate(1.06) brightness(1.02)',
  },
  filtro_azul: {
    name: 'Filtro Luz Azul',
    subtitle: 'Conforto em telas e celulares',
    benefit: 'Suaviza a emissão azul de monitores e LED, reduzindo fadiga ocular.',
    overlayClass: 'bg-amber-100/20',
    filterStyle: 'sepia(0.14) contrast(1.04) brightness(0.99)',
  },
  fotossensivel: {
    name: 'Fotossensível',
    subtitle: 'Escurece automaticamente ao sol',
    benefit: 'Proteção 100% UV com conforto solar externo e clareza em ambientes internos.',
    overlayClass: 'bg-slate-900/38',
    filterStyle: 'contrast(1.08) brightness(0.76) saturate(0.94)',
  },
  alto_indice: {
    name: 'Alto Índice (1.67)',
    subtitle: 'Lentes mais finas e leves',
    benefit: 'Reduz em até 35% a espessura das bordas para graus médios e altos.',
    overlayClass: 'bg-amber-50/10',
    filterStyle: 'contrast(1.1) saturate(1.05)',
  },
};

const VISION_SIMULATIONS: Record<
  VisionErrorKey,
  { label: string; description: string }
> = {
  normal: {
    label: 'Visão Corrigida (20/20)',
    description: 'Foco nítido para longe, perto e placas de trânsito.',
  },
  miopia: {
    label: 'Miopia (Dificuldade p/ longe)',
    description: 'Objetos distantes ficam embaçados enquanto a leitura de perto segue nítida.',
  },
  astigmatismo: {
    label: 'Astigmatismo (Distorção)',
    description: 'Contornos e letreiros sofrem arrasto direcional e perda de definição.',
  },
  presbiopia: {
    label: 'Presbiopia (Vista cansada p/ perto)',
    description: 'Dificuldade para focar letras pequenas e celulares a curta distância.',
  },
};

export const OpticalShowcaseView: React.FC<Props> = ({ onStartOrder }) => {
  const [activeTab, setActiveTab] = useState<DemoTab>('tratamentos');
  const [treatment, setTreatment] = useState<TreatmentKey>('antirreflexo');
  const [splitPos, setSplitPos] = useState(55);
  const [visionMode, setVisionMode] = useState<VisionErrorKey>('miopia');
  const [diopterLevel, setDiopterLevel] = useState(2);
  const [lensDiopter, setLensDiopter] = useState(-4.0);
  const [lensIndex, setLensIndex] = useState<number>(1.67);
  const [imgFailed, setImgFailed] = useState(false);
  const splitContainerRef = useRef<HTMLDivElement>(null);
  const draggingSplitRef = useRef(false);

  const updateSplitFromClientX = (clientX: number) => {
    const rect = splitContainerRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const pct = Math.round(((clientX - rect.left) / rect.width) * 100);
    setSplitPos(Math.max(10, Math.min(90, pct)));
  };

  // Centragem rápida
  const [dnpOd, setDnpOd] = useState(31.5);
  const [dnpOe, setDnpOe] = useState(31.5);
  const [alturaCentro, setAlturaCentro] = useState(18);
  const [ponte, setPonte] = useState(18);

  const selectedTreatment = TREATMENTS[treatment];

  const empiricalRayDiopter =
    visionMode === 'normal'
      ? 0
      : visionMode === 'presbiopia'
        ? diopterLevel
        : visionMode === 'astigmatismo'
          ? -diopterLevel * 0.75
          : -diopterLevel;

  const getBlurStyle = (): React.CSSProperties => {
    if (visionMode === 'normal') return {};
    if (visionMode === 'miopia') {
      return { filter: `blur(${(diopterLevel * 1.15).toFixed(1)}px)` };
    }
    if (visionMode === 'astigmatismo') {
      return {
        filter: `blur(${(diopterLevel * 0.7).toFixed(1)}px) drop-shadow(${(
          diopterLevel * 2
        ).toFixed(0)}px 1px 1px rgba(15,23,42,0.45))`,
      };
    }
    return {};
  };

  return (
    <div className="space-y-5 ideal-pop">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-lg sm:text-xl font-bold uppercase tracking-wide text-white">
            Demonstrador de Lentes &amp; Centragem
          </h1>
          <p className="text-sm text-slate-400">
            Mostre ao cliente o efeito dos tratamentos, graus e medidas pupilares no balcão.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 tech-surface border border-[#D4AF37]/25 rounded-lg w-fit">
          {[
            { id: 'tratamentos', label: 'Tratamentos', icon: Glasses },
            { id: 'grau', label: 'Simulador de Grau', icon: Eye },
            { id: 'centragem', label: 'Centragem (DNP)', icon: Ruler },
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id as DemoTab)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap ${
                  activeTab === t.id
                    ? 'tech-nav-active font-semibold'
                    : 'text-slate-300 hover:text-white hover:bg-[#F5C451]/10'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* 1. Demonstrador Comparativo de Tratamentos */}
      {activeTab === 'tratamentos' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-4 tech-surface border border-[#D4AF37]/20 rounded-xl p-4 space-y-2.5">
            <p className="text-xs font-bold uppercase tracking-wider text-white">
              Escolha o tratamento
            </p>
            {(Object.keys(TREATMENTS) as TreatmentKey[]).map((key) => {
              const item = TREATMENTS[key];
              const active = treatment === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setTreatment(key);
                    if (key === 'alto_indice') setLensIndex(1.67);
                    else if (key === 'comum') setLensIndex(1.5);
                  }}
                  className={`w-full text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#F5C451]/12 border-[#F5C451]/55 text-white'
                      : 'tech-inset border-[#D4AF37]/15 text-slate-300 hover:border-[#D4AF37]/40 hover:text-white'
                  }`}
                >
                  <p className="text-sm font-semibold">{item.name}</p>
                  <p className="text-xs text-slate-400 mt-0.5">{item.subtitle}</p>
                </button>
              );
            })}

            <button
              type="button"
              onClick={onStartOrder}
              className="w-full mt-2 inline-flex items-center justify-center gap-2 py-2.5 tech-btn-gold text-xs font-semibold rounded-lg cursor-pointer"
            >
              <span>Incluir em Nova O.S.</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="lg:col-span-8 tech-surface border border-[#D4AF37]/20 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-bold text-white">
                  Comparação visual: Lente Comum vs. {selectedTreatment.name}
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">{selectedTreatment.benefit}</p>
              </div>
              <div className="flex items-center gap-2 text-xs text-slate-300">
                <SlidersHorizontal className="w-3.5 h-3.5 text-[#F5C451]" />
                <input
                  type="range"
                  min={10}
                  max={90}
                  value={splitPos}
                  onChange={(e) => setSplitPos(Number(e.target.value))}
                  aria-label="Divisor de comparação visual"
                  className="w-28 accent-[#F5C451]"
                />
              </div>
            </div>

            <div
              ref={splitContainerRef}
              onPointerDown={(e) => {
                draggingSplitRef.current = true;
                e.currentTarget.setPointerCapture(e.pointerId);
                updateSplitFromClientX(e.clientX);
              }}
              onPointerMove={(e) => {
                if (!draggingSplitRef.current) return;
                updateSplitFromClientX(e.clientX);
              }}
              onPointerUp={(e) => {
                draggingSplitRef.current = false;
                if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                  e.currentTarget.releasePointerCapture(e.pointerId);
                }
              }}
              onPointerCancel={() => {
                draggingSplitRef.current = false;
              }}
              className="relative h-72 sm:h-96 rounded-xl overflow-hidden border border-[#D4AF37]/30 bg-[#050506] select-none touch-none cursor-ew-resize"
            >
              {/* Lado direito: Tratamento selecionado */}
              {!imgFailed ? (
                <img
                  src={STREET_SCENE_IMG}
                  alt="Cenário urbano com tratamento óptico aplicado"
                  referrerPolicy="no-referrer"
                  onError={() => setImgFailed(true)}
                  style={{ filter: selectedTreatment.filterStyle }}
                  className="absolute inset-0 w-full h-full object-cover pointer-events-none"
                />
              ) : (
                <div className="absolute inset-0 flex items-center justify-center bg-[#050506] text-slate-400 text-sm">
                  Demonstração Óptica Interativa
                </div>
              )}
              <div className={`absolute inset-0 ${selectedTreatment.overlayClass} pointer-events-none`} />

              {/* Lado esquerdo: Sem tratamento (com reflexo) — alinhado pixel-a-pixel com clip-path */}
              <div
                className="absolute inset-0 pointer-events-none"
                style={{ clipPath: `inset(0 ${100 - splitPos}% 0 0)` }}
              >
                {!imgFailed && (
                  <img
                    src={STREET_SCENE_IMG}
                    alt="Visão com lente comum sem tratamento"
                    referrerPolicy="no-referrer"
                    style={{ filter: 'contrast(0.88) brightness(1.1)' }}
                    className="w-full h-full object-cover"
                  />
                )}
                <div
                  className="absolute inset-0 pointer-events-none"
                  style={{
                    background:
                      'linear-gradient(125deg, rgba(255,255,255,0.45) 0%, rgba(255,255,255,0.08) 45%, rgba(255,255,255,0.38) 78%, rgba(255,255,255,0.05) 100%)',
                  }}
                />
              </div>

              {/* Linha divisória e pegador interativo */}
              <div
                className="absolute inset-y-0 w-0.5 bg-[#F5C451] shadow-md pointer-events-none"
                style={{ left: `${splitPos}%` }}
              >
                <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-7 h-7 rounded-full bg-[#0B0A09] border border-[#F5C451] shadow-lg flex items-center justify-center">
                  <ArrowLeftRight className="w-3.5 h-3.5 text-[#F5C451]" />
                </div>
              </div>

              <span className="absolute top-3 left-3 px-2.5 py-1 text-[11px] font-semibold bg-black/85 text-white border border-white/15 rounded-md pointer-events-none">
                Sem tratamento (Reflexo)
              </span>
              <span className="absolute top-3 right-3 px-2.5 py-1 text-[11px] font-semibold tech-nav-active rounded-md pointer-events-none">
                {selectedTreatment.name}
              </span>
            </div>

            {treatment === 'alto_indice' && (
              <div className="grid sm:grid-cols-2 gap-3 pt-1">
                <div className="p-3.5 rounded-lg tech-inset border border-white/10 flex items-center justify-between">
                  <div>
                    <p className="text-xs font-semibold text-slate-200">Lente 1.56 Padrão (-4,00)</p>
                    <p className="text-[11px] text-slate-400">Borda mais espessa e pesada</p>
                  </div>
                  <div className="w-16 h-6 rounded-sm bg-slate-700 border border-slate-500" />
                </div>
                <div className="p-3.5 rounded-lg bg-[#F5C451]/10 border border-[#D4AF37]/45 flex items-center justify-between">
                  <div>
                    <p className="text-xs font-semibold text-white">Lente 1.67 Alto Índice</p>
                    <p className="text-[11px] text-[#F5C451]">Perfil até 35% mais fino</p>
                  </div>
                  <div className="w-16 h-3 rounded-sm bg-[#F5C451]/35 border border-[#F5C451]" />
                </div>
              </div>
            )}

            <div className="pt-2 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-white">
                    Bancada Óptica Empírica 3D (Bloco 1.50 vs {lensIndex.toFixed(2)})
                  </p>
                  <p className="text-[11px] text-slate-400">
                    Espessura calculada por sagitta real em função do grau e do índice de refração
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="text-slate-400">Grau:</span>
                    <input
                      type="range"
                      min={-8}
                      max={6}
                      step={0.5}
                      value={lensDiopter}
                      onChange={(e) => setLensDiopter(Number(e.target.value))}
                      className="w-24 accent-[#F5C451]"
                      aria-label="Dioptria empírica 3D"
                    />
                    <span className="font-mono font-semibold text-[#F5C451] tabular-nums w-14 text-right">
                      {lensDiopter > 0 ? `+${lensDiopter.toFixed(2)}` : lensDiopter.toFixed(2)} D
                    </span>
                  </div>

                  <div className="flex items-center gap-1 bg-[#050506] border border-[#D4AF37]/20 rounded-lg p-0.5">
                    {[1.5, 1.56, 1.6, 1.67, 1.74].map((idxVal) => (
                      <button
                        key={idxVal}
                        type="button"
                        onClick={() => setLensIndex(idxVal)}
                        className={`px-2 py-1 text-[11px] font-mono tabular-nums rounded cursor-pointer ${
                          lensIndex === idxVal
                            ? 'bg-[#F5C451]/18 text-[#FFF1A8] font-semibold'
                            : 'text-slate-400 hover:text-white'
                        }`}
                      >
                        {idxVal.toFixed(2)}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              <Optical3DEmpiricalCanvas
                mode="lens_physics"
                treatment={treatment}
                diopter={lensDiopter}
                refractiveIndex={lensIndex}
              />
            </div>
          </div>
        </div>
      )}

      {/* 2. Simulador de Grau */}
      {activeTab === 'grau' && (
        <div className="tech-surface border border-white/10 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {(Object.keys(VISION_SIMULATIONS) as VisionErrorKey[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setVisionMode(key)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-lg border cursor-pointer ${
                    visionMode === key
                      ? 'tech-nav-active border-[#D4AF37] font-semibold'
                      : 'tech-inset border-white/10 text-slate-300 hover:border-[#D4AF37]/40 hover:text-white'
                  }`}
                >
                  {VISION_SIMULATIONS[key].label}
                </button>
              ))}
            </div>

            {visionMode !== 'normal' && (
              <div className="flex items-center gap-2 text-xs text-slate-300">
                <span>Intensidade:</span>
                <input
                  type="range"
                  min={1}
                  max={4}
                  step={0.5}
                  value={diopterLevel}
                  onChange={(e) => setDiopterLevel(Number(e.target.value))}
                  className="w-28 accent-[#F5C451]"
                />
                <span className="font-mono font-semibold text-[#F5C451] tabular-nums">
                  {diopterLevel.toFixed(2).replace('.', ',')} D
                </span>
              </div>
            )}
          </div>

          <p className="text-xs text-slate-400">{VISION_SIMULATIONS[visionMode].description}</p>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-4">
            <div className="md:col-span-8 relative h-72 rounded-xl overflow-hidden border border-[#D4AF37]/25 bg-[#050506]">
              {!imgFailed && (
                <img
                  src={STREET_SCENE_IMG}
                  alt="Simulação visual de nitidez para longe"
                  referrerPolicy="no-referrer"
                  style={getBlurStyle()}
                  className="w-full h-full object-cover transition-all duration-200"
                />
              )}
              <span className="absolute bottom-3 left-3 px-2.5 py-1 text-[11px] font-semibold bg-black/85 text-white border border-white/15 rounded-md">
                Visão de Longe
              </span>
            </div>

            <div className="md:col-span-4 rounded-xl border border-[#D4AF37]/20 tech-inset p-5 flex flex-col justify-between">
              <div className="space-y-3">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#F5C451]">
                  Teste de Leitura (Perto)
                </p>
                <div
                  className="space-y-2 transition-all duration-200"
                  style={
                    visionMode === 'presbiopia'
                      ? { filter: `blur(${(diopterLevel * 0.95).toFixed(1)}px)` }
                      : {}
                  }
                >
                  <p className="text-lg font-bold text-white">E F P T O Z</p>
                  <p className="text-sm text-slate-200">
                    Bula e mensagens no celular a 35 cm de distância ficam nítidas com a adição correta.
                  </p>
                  <p className="text-xs text-slate-400">
                    Texto fino 10pt para conferência de leitura de perto e multifocal.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onStartOrder}
                className="w-full mt-4 py-2 tech-btn-gold text-xs font-semibold rounded-lg cursor-pointer"
              >
                Lançar Receita e Pedido
              </button>
            </div>
          </div>

          <div className="pt-1 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold uppercase tracking-wider text-white">
                Trajetória Óptica 3D &amp; Convergência Retiniana
              </p>
              <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                {VISION_SIMULATIONS[visionMode].label} ·{' '}
                {empiricalRayDiopter > 0
                  ? `+${empiricalRayDiopter.toFixed(2)}`
                  : empiricalRayDiopter.toFixed(2)}{' '}
                D
              </span>
            </div>
            <Optical3DEmpiricalCanvas
              mode="refraction_ray"
              treatment={treatment}
              diopter={empiricalRayDiopter}
              refractiveIndex={lensIndex}
            />
          </div>
        </div>
      )}

      {/* 3. Centragem Digital (DNP / Altura) */}
      {activeTab === 'centragem' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <div className="lg:col-span-5 tech-surface border border-[#D4AF37]/20 rounded-xl p-5 space-y-4">
            <h2 className="text-sm font-bold text-white">Medidas Pupilares</h2>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-300 mb-1">DNP OD (mm)</label>
                <input
                  type="number"
                  step="0.5"
                  min={22}
                  max={42}
                  value={dnpOd}
                  onChange={(e) => setDnpOd(Number(e.target.value) || 31.5)}
                  className="w-full px-3 py-2 text-sm font-mono bg-[#050506] text-[#F5F2EB] border border-[#D4AF37]/25 rounded-lg focus:outline-none focus:border-[#F5C451]"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">DNP OE (mm)</label>
                <input
                  type="number"
                  step="0.5"
                  min={22}
                  max={42}
                  value={dnpOe}
                  onChange={(e) => setDnpOe(Number(e.target.value) || 31.5)}
                  className="w-full px-3 py-2 text-sm font-mono bg-[#050506] text-[#F5F2EB] border border-[#D4AF37]/25 rounded-lg focus:outline-none focus:border-[#F5C451]"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">Altura Óptica (mm)</label>
                <input
                  type="number"
                  step="0.5"
                  min={10}
                  max={35}
                  value={alturaCentro}
                  onChange={(e) => setAlturaCentro(Number(e.target.value) || 18)}
                  className="w-full px-3 py-2 text-sm font-mono bg-[#050506] text-[#F5F2EB] border border-[#D4AF37]/25 rounded-lg focus:outline-none focus:border-[#F5C451]"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">Ponte (mm)</label>
                <input
                  type="number"
                  step="1"
                  min={12}
                  max={24}
                  value={ponte}
                  onChange={(e) => setPonte(Number(e.target.value) || 18)}
                  className="w-full px-3 py-2 text-sm font-mono bg-[#050506] text-[#F5F2EB] border border-[#D4AF37]/25 rounded-lg focus:outline-none focus:border-[#F5C451]"
                />
              </div>
            </div>

            <div className="p-3.5 rounded-lg tech-inset border border-[#D4AF37]/20 flex items-center justify-between text-xs">
              <span className="text-slate-300">DP Binocular Total</span>
              <span className="font-mono text-base font-bold text-[#F5C451] tabular-nums">
                {(dnpOd + dnpOe).toFixed(1).replace('.', ',')} mm
              </span>
            </div>
          </div>

          <div className="lg:col-span-7 tech-surface border border-[#D4AF37]/20 rounded-xl p-5 space-y-3">
            <h2 className="text-sm font-bold text-white">Mapa de Centragem</h2>
            <svg viewBox="0 0 420 180" className="w-full bg-[#050506] border border-[#D4AF37]/20 rounded-lg">
              {/* Linha nasal central */}
              <line x1="210" y1="12" x2="210" y2="168" stroke="rgba(212, 175, 55, 0.3)" strokeDasharray="4 4" />
              {/* Aros OD e OE */}
              <rect
                x={210 - ponte * 1.5 - 120}
                y="42"
                width="120"
                height="86"
                rx="22"
                fill="#110E09"
                stroke="#F5C451"
                strokeWidth="2.2"
              />
              <rect
                x={210 + ponte * 1.5}
                y="42"
                width="120"
                height="86"
                rx="22"
                fill="#110E09"
                stroke="#F5C451"
                strokeWidth="2.2"
              />
              {/* Ponte */}
              <path
                d={`M ${210 - ponte * 1.5} 75 Q 210 66 ${210 + ponte * 1.5} 75`}
                fill="none"
                stroke="#F5C451"
                strokeWidth="2.2"
              />
              {/* Cruz pupilar OD */}
              <circle cx={210 - dnpOd * 2.2} cy={128 - alturaCentro * 2} r="5" fill="#FFF1A8" />
              <line
                x1={210 - dnpOd * 2.2 - 12}
                y1={128 - alturaCentro * 2}
                x2={210 - dnpOd * 2.2 + 12}
                y2={128 - alturaCentro * 2}
                stroke="#F5C451"
                strokeWidth="1.2"
              />
              {/* Cruz pupilar OE */}
              <circle cx={210 + dnpOe * 2.2} cy={128 - alturaCentro * 2} r="5" fill="#FFF1A8" />
              <line
                x1={210 + dnpOe * 2.2 - 12}
                y1={128 - alturaCentro * 2}
                x2={210 + dnpOe * 2.2 + 12}
                y2={128 - alturaCentro * 2}
                stroke="#F5C451"
                strokeWidth="1.2"
              />
              <text x="120" y="156" textAnchor="middle" fontSize="11" fill="#94A3B8" className="font-mono">
                OD {dnpOd} mm · Alt {alturaCentro} mm
              </text>
              <text x="300" y="156" textAnchor="middle" fontSize="11" fill="#94A3B8" className="font-mono">
                OE {dnpOe} mm · Alt {alturaCentro} mm
              </text>
            </svg>

            <div className="pt-2 space-y-2">
              <p className="text-xs font-bold uppercase tracking-wider text-white">
                Metrologia 3D da Armação e Eixo Pupilar
              </p>
              <Optical3DEmpiricalCanvas
                mode="frame_metrology"
                dnpOd={dnpOd}
                dnpOe={dnpOe}
                alturaCentro={alturaCentro}
                ponte={ponte}
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
