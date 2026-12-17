import React, { useMemo, useState } from 'react';
import {
  CheckSquare,
  SlidersHorizontal,
  Square,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db, getFriendlyFirestoreError, logFirestoreError, OperationType } from '../lib/firebase';
import { useToast } from '../lib/toast';
import {
  ROLE_LABELS,
  Sale,
  SalesGoal,
  Shop,
  StaffGoal,
  StaffMember,
  StoreUnit,
  currentMonthKey,
  formatBRL,
  formatMonthYearLabel,
} from '../types/optical';

interface Props {
  uid: string;
  shop: Shop;
  stores: StoreUnit[];
  staff: StaffMember[];
  sales: Sale[];
  salesGoals: SalesGoal[];
  staffGoals: StaffGoal[];
  activeStoreId: string;
}

function getSaleDateObj(sale: Sale): Date {
  const ts = sale.createdAt as unknown as { toDate?: () => Date; seconds?: number } | undefined;
  if (ts && typeof ts.toDate === 'function') return ts.toDate();
  if (ts && typeof ts.seconds === 'number') return new Date(ts.seconds * 1000);
  return new Date();
}

export const GoalsView: React.FC<Props> = ({
  uid,
  shop,
  stores,
  staff,
  sales,
  salesGoals,
  staffGoals,
  activeStoreId,
}) => {
  const { notify } = useToast();
  const [monthKey, setMonthKey] = useState(currentMonthKey());
  const [showConfigDrawer, setShowConfigDrawer] = useState(false);
  const [hoverDay, setHoverDay] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);

  const targetStoreId =
    activeStoreId === 'all' ? stores[0]?.id || 'store_matriz' : activeStoreId;

  const currentGoalDoc = useMemo(
    () =>
      salesGoals.find(
        (g) => g.monthKey === monthKey && (activeStoreId === 'all' || g.storeId === activeStoreId)
      ) || salesGoals.find((g) => g.monthKey === monthKey && g.storeId === targetStoreId),
    [salesGoals, monthKey, activeStoreId, targetStoreId]
  );

  const activeStaff = useMemo(
    () =>
      staff.filter(
        (m) => m.active && (activeStoreId === 'all' || m.storeId === activeStoreId)
      ),
    [staff, activeStoreId]
  );

  const storeTarget = currentGoalDoc?.storeTarget ?? 30000;
  const splitEqually = currentGoalDoc?.splitEqually ?? true;

  // Vendas válidas do mês selecionado
  const [selYear, selMonth] = monthKey.split('-').map(Number);
  const daysInMonth = useMemo(() => {
    if (!selYear || !selMonth) return 30;
    return new Date(selYear, selMonth, 0).getDate();
  }, [selYear, selMonth]);

  const monthSales = useMemo(() => {
    return sales.filter((s) => {
      if (s.status === 'cancelado') return false;
      if (activeStoreId !== 'all' && s.storeId !== activeStoreId) return false;
      const d = getSaleDateObj(s);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      return key === monthKey;
    });
  }, [sales, activeStoreId, monthKey]);

  const realizedTotal = useMemo(
    () => monthSales.reduce((acc, s) => acc + s.totalAmount, 0),
    [monthSales]
  );

  const now = new Date();
  const isCurrentMonth =
    now.getFullYear() === selYear && now.getMonth() + 1 === selMonth;
  const isFutureMonth =
    selYear > now.getFullYear() ||
    (selYear === now.getFullYear() && selMonth > now.getMonth() + 1);
  const elapsedDays = isFutureMonth
    ? 0
    : isCurrentMonth
    ? Math.max(1, now.getDate())
    : daysInMonth;

  const expectedAccumulated =
    storeTarget > 0 ? (storeTarget * elapsedDays) / daysInMonth : 0;
  const expectedPct =
    storeTarget > 0 ? Math.round((expectedAccumulated / storeTarget) * 100) : 0;
  const reachedPct =
    storeTarget > 0 ? Math.round((realizedTotal / storeTarget) * 100) : 0;
  const remainingToForecast = expectedAccumulated - realizedTotal;

  // Série diária cumulativa Realizado vs Previsto
  const dailySeries = useMemo(() => {
    const byDay = new Array<number>(daysInMonth + 1).fill(0);
    for (const s of monthSales) {
      const day = getSaleDateObj(s).getDate();
      if (day >= 1 && day <= daysInMonth) {
        byDay[day] += s.totalAmount;
      }
    }

    const points: { day: number; realized: number | null; expected: number }[] = [];
    let running = 0;
    for (let d = 1; d <= daysInMonth; d++) {
      running += byDay[d];
      const expected = storeTarget > 0 ? (storeTarget * d) / daysInMonth : 0;
      const showRealized = d <= elapsedDays;
      points.push({
        day: d,
        realized: showRealized ? running : null,
        expected,
      });
    }
    return points;
  }, [monthSales, daysInMonth, storeTarget, elapsedDays]);

  // Metas e vendas individuais dos funcionários
  const staffCards = useMemo(() => {
    const savedMap = new Map<string, StaffGoal>();
    for (const sg of staffGoals) {
      if (
        sg.monthKey === monthKey &&
        (activeStoreId === 'all' || sg.storeId === activeStoreId)
      ) {
        savedMap.set(sg.staffId, sg);
      }
    }

    const defaultParticipantCount = Math.max(1, activeStaff.length);

    return activeStaff.map((member) => {
      const saved = savedMap.get(member.id);
      const participating = saved ? saved.participating : true;
      const individualTarget = saved
        ? saved.targetAmount
        : splitEqually && participating
        ? Number((storeTarget / defaultParticipantCount).toFixed(2))
        : 0;

      const memberSales = monthSales.filter((s) => s.sellerId === member.id);
      const sold = memberSales.reduce((acc, s) => acc + s.totalAmount, 0);
      const pct =
        individualTarget > 0 ? Math.round((sold / individualTarget) * 100) : 0;

      return {
        member,
        participating,
        target: individualTarget,
        sold,
        salesCount: memberSales.length,
        pct,
      };
    });
  }, [activeStaff, staffGoals, monthKey, activeStoreId, splitEqually, storeTarget, monthSales]);

  const [cfgStoreTarget, setCfgStoreTarget] = useState(String(storeTarget));
  const [cfgSplitEqually, setCfgSplitEqually] = useState(splitEqually);
  const [cfgParticipants, setCfgParticipants] = useState<
    Record<string, { participating: boolean; target: string }>
  >({});

  const openConfigModal = () => {
    setCfgStoreTarget(String(storeTarget));
    setCfgSplitEqually(splitEqually);
    const map: Record<string, { participating: boolean; target: string }> = {};
    for (const card of staffCards) {
      map[card.member.id] = {
        participating: card.participating,
        target: card.target.toFixed(2),
      };
    }
    setCfgParticipants(map);
    setShowConfigDrawer(true);
  };

  const recomputeEqualSplit = (
    nextStoreTargetStr: string,
    nextSplit: boolean,
    nextMap: Record<string, { participating: boolean; target: string }>
  ) => {
    if (!nextSplit) return nextMap;
    const total = Math.max(0, Number(nextStoreTargetStr) || 0);
    const activeIds = Object.keys(nextMap).filter((id) => nextMap[id].participating);
    const perPerson = activeIds.length > 0 ? total / activeIds.length : 0;
    const updated: Record<string, { participating: boolean; target: string }> = {};
    for (const id of Object.keys(nextMap)) {
      updated[id] = {
        participating: nextMap[id].participating,
        target: nextMap[id].participating ? perPerson.toFixed(2) : '0.00',
      };
    }
    return updated;
  };

  const handleSaveGoals = async (e: React.FormEvent) => {
    e.preventDefault();
    const numericTarget = Math.max(0, Number(cfgStoreTarget) || 0);
    setSaving(true);

    try {
      const batch = writeBatch(db);
      const goalDocId = `goal_${targetStoreId}_${monthKey}`;
      batch.set(doc(db, 'shops', shop.id, 'salesGoals', goalDocId), {
        ownerId: uid,
        storeId: targetStoreId,
        monthKey,
        storeTarget: numericTarget,
        splitEqually: cfgSplitEqually,
        createdAt: currentGoalDoc?.createdAt || serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const participantIds = activeStaff.filter(
        (m) => cfgParticipants[m.id]?.participating ?? true
      );
      const equalShare =
        participantIds.length > 0
          ? Number((numericTarget / participantIds.length).toFixed(2))
          : 0;

      for (const member of activeStaff) {
        const entry = cfgParticipants[member.id];
        const participating = entry ? entry.participating : true;
        const targetAmt = !participating
          ? 0
          : cfgSplitEqually
          ? equalShare
          : Math.max(0, Number(entry?.target) || 0);

        const sgId = `sgoal_${targetStoreId}_${monthKey}_${member.id}`;
        const existingSg = staffGoals.find((sg) => sg.id === sgId);
        batch.set(doc(db, 'shops', shop.id, 'staffGoals', sgId), {
          ownerId: uid,
          storeId: targetStoreId,
          monthKey,
          staffId: member.id,
          staffName: member.name.slice(0, 80),
          participating,
          targetAmount: targetAmt,
          createdAt: existingSg?.createdAt || serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit();
      notify(`Metas de ${formatMonthYearLabel(monthKey)} salvas!`);
      setShowConfigDrawer(false);
    } catch (error) {
      notify(getFriendlyFirestoreError(error), 'error');
      logFirestoreError(error, OperationType.WRITE, `shops/${shop.id}/salesGoals`);
    } finally {
      setSaving(false);
    }
  };

  // Geometria do SVG Circular Gauge
  const gaugeRadius = 74;
  const gaugeCircumference = 2 * Math.PI * gaugeRadius;
  const clampedPct = Math.max(0, Math.min(100, reachedPct));
  const gaugeOffset = gaugeCircumference * (1 - clampedPct / 100);
  const expectedAngleRad = ((-90 + Math.min(100, expectedPct) * 3.6) * Math.PI) / 180;
  const expectedMarkerX = 96 + gaugeRadius * Math.cos(expectedAngleRad);
  const expectedMarkerY = 96 + gaugeRadius * Math.sin(expectedAngleRad);

  // Geometria do Gráfico Evolução SVG
  const chartW = 620;
  const chartH = 225;
  const padL = 78;
  const padR = 16;
  const padT = 18;
  const padB = 28;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;
  const yMax = Math.max(storeTarget, realizedTotal, 1000);

  const xForDay = (day: number) =>
    padL + ((day - 1) / Math.max(1, daysInMonth - 1)) * plotW;
  const yForVal = (val: number) => padT + plotH - (val / yMax) * plotH;

  const expectedLinePoints = dailySeries
    .map((p) => `${xForDay(p.day).toFixed(1)},${yForVal(p.expected).toFixed(1)}`)
    .join(' ');

  const realizedValidPoints = dailySeries.filter((p) => p.realized !== null);
  const realizedLinePoints = realizedValidPoints
    .map((p) => `${xForDay(p.day).toFixed(1)},${yForVal(p.realized!).toFixed(1)}`)
    .join(' ');

  const realizedAreaPoints =
    realizedValidPoints.length > 0
      ? `${xForDay(1).toFixed(1)},${yForVal(0).toFixed(1)} ${realizedLinePoints} ${xForDay(
          realizedValidPoints[realizedValidPoints.length - 1].day
        ).toFixed(1)},${yForVal(0).toFixed(1)}`
      : '';

  const activePoint =
    hoverDay !== null
      ? dailySeries.find((p) => p.day === hoverDay) || null
      : realizedValidPoints[realizedValidPoints.length - 1] || null;

  return (
    <div className="space-y-6 ideal-pop">
      {/* Cabeçalho */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">
            Metas de Vendas
          </h1>
          <p className="text-sm text-slate-400">
            Acompanhamento mensal em tempo real da ótica e distribuição por funcionário.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <input
            type="month"
            value={monthKey}
            onChange={(e) => setMonthKey(e.target.value || currentMonthKey())}
            aria-label="Selecionar mês de referência das metas"
            className="px-3 py-2 text-xs font-mono bg-[#050506] border border-[#D4AF37]/25 text-[#F5F2EB] rounded-lg focus:outline-none focus:border-[#F5C451]"
          />
          <button
            type="button"
            onClick={openConfigModal}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold tech-btn-gold rounded-lg cursor-pointer whitespace-nowrap"
          >
            <SlidersHorizontal className="w-4 h-4" />
            <span>Configurar metas</span>
          </button>
        </div>
      </div>

      {/* Visão Geral das Metas */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-base font-semibold text-white">
            Visão geral das metas ·{' '}
            <span className="text-[#F5C451]">{formatMonthYearLabel(monthKey)}</span>
          </h2>
          <span className="text-xs font-mono text-slate-400 tabular-nums">
            {monthSales.length} {monthSales.length === 1 ? 'venda contabilizada' : 'vendas contabilizadas'}
          </span>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          {/* Card 1: Status da Meta (Gauge Circular) */}
          <div className="lg:col-span-5 tech-surface tech-reticle gold-rim border rounded-xl p-6 flex flex-col justify-between gap-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-white">
                Status da meta
              </h3>
              <span className="font-mono text-xs text-slate-400 tabular-nums">
                Dia {elapsedDays}/{daysInMonth}
              </span>
            </div>

            <div className="flex items-center justify-center py-2">
              <svg viewBox="0 0 192 192" className="w-48 h-48">
                <circle
                  cx="96"
                  cy="96"
                  r={gaugeRadius}
                  fill="none"
                  stroke="rgba(255,255,255,0.08)"
                  strokeWidth="12"
                />
                <circle
                  cx="96"
                  cy="96"
                  r={gaugeRadius - 12}
                  fill="none"
                  stroke="rgba(212,175,55,0.28)"
                  strokeWidth="1"
                  strokeDasharray="2 5"
                />
                <circle
                  cx="96"
                  cy="96"
                  r={gaugeRadius}
                  fill="none"
                  stroke="url(#goldGaugeGrad)"
                  strokeWidth="12"
                  strokeLinecap="round"
                  strokeDasharray={gaugeCircumference}
                  strokeDashoffset={gaugeOffset}
                  transform="rotate(-90 96 96)"
                />
                <circle
                  cx={expectedMarkerX}
                  cy={expectedMarkerY}
                  r="4.5"
                  fill="#050506"
                  stroke="#FFF1A8"
                  strokeWidth="2"
                />
                <defs>
                  <linearGradient id="goldGaugeGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#FFF1A8" />
                    <stop offset="50%" stopColor="#F5C451" />
                    <stop offset="100%" stopColor="#B8860B" />
                  </linearGradient>
                </defs>
                <text
                  x="96"
                  y="82"
                  textAnchor="middle"
                  className="fill-[#F5C451] font-mono font-bold"
                  fontSize="28"
                >
                  {reachedPct}%
                </text>
                <text
                  x="96"
                  y="104"
                  textAnchor="middle"
                  className="fill-white font-mono font-semibold"
                  fontSize="12"
                >
                  {formatBRL(realizedTotal)}
                </text>
                <text
                  x="96"
                  y="122"
                  textAnchor="middle"
                  className="fill-slate-400 font-sans"
                  fontSize="11"
                >
                  de {formatBRL(storeTarget)}
                </text>
              </svg>
            </div>

            <div className="tech-inset border border-white/10 rounded-lg p-3.5 space-y-2 text-xs">
              <p className="text-slate-300">
                {remainingToForecast > 0 ? (
                  <>
                    Ainda faltam{' '}
                    <span className="font-mono font-semibold text-[#F5C451] tabular-nums">
                      {formatBRL(remainingToForecast)}
                    </span>{' '}
                    para alcançar a previsão até hoje.
                  </>
                ) : (
                  <>
                    Previsão do dia superada em{' '}
                    <span className="font-mono font-semibold text-emerald-400 tabular-nums">
                      {formatBRL(Math.abs(remainingToForecast))}
                    </span>
                    .
                  </>
                )}
              </p>
              <p className="text-slate-400 font-mono tabular-nums">
                Acumulado previsto: {formatBRL(expectedAccumulated)} ({expectedPct}%)
              </p>
            </div>
          </div>

          {/* Card 2: Evolução Diária (Gráfico SVG Realizado vs Previsto) */}
          <div className="lg:col-span-7 tech-surface border border-[#D4AF37]/20 rounded-xl p-6 flex flex-col justify-between gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-sm font-semibold text-white">
                  Evolução — {formatMonthYearLabel(monthKey)}
                </h3>
                <p className="text-xs text-slate-400">
                  Comparativo diário acumulado entre faturamento realizado e meta prevista.
                </p>
              </div>
              <div className="flex items-center gap-4 text-xs">
                <span className="inline-flex items-center gap-1.5 text-slate-200 font-medium">
                  <span className="w-4 h-0.5 bg-[#F5C451] inline-block" />
                  <span>Realizado</span>
                </span>
                <span className="inline-flex items-center gap-1.5 text-slate-400">
                  <span className="w-4 border-t border-dashed border-slate-500 inline-block" />
                  <span>Previsto</span>
                </span>
              </div>
            </div>

            <div className="tech-dot-matrix border border-[#D4AF37]/20 rounded-lg p-3 overflow-x-auto">
              <svg
                viewBox={`0 0 ${chartW} ${chartH}`}
                className="w-full min-w-[440px] h-56"
                onMouseLeave={() => setHoverDay(null)}
              >
                <defs>
                  <linearGradient id="goldAreaFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="rgba(245, 196, 81, 0.30)" />
                    <stop offset="100%" stopColor="rgba(212, 175, 55, 0.02)" />
                  </linearGradient>
                  <linearGradient id="goldLineStroke" x1="0" y1="0" x2="1" y2="0">
                    <stop offset="0%" stopColor="#D4AF37" />
                    <stop offset="50%" stopColor="#FFF1A8" />
                    <stop offset="100%" stopColor="#F5C451" />
                  </linearGradient>
                </defs>

                {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
                  const val = yMax * ratio;
                  const y = yForVal(val);
                  return (
                    <g key={ratio}>
                      <line
                        x1={padL}
                        y1={y}
                        x2={chartW - padR}
                        y2={y}
                        stroke="rgba(212,175,55,0.12)"
                        strokeDasharray="3 3"
                      />
                      <text
                        x={padL - 8}
                        y={y + 4}
                        textAnchor="end"
                        className="fill-slate-400 font-mono"
                        fontSize="10"
                      >
                        {formatBRL(val)}
                      </text>
                    </g>
                  );
                })}

                <polyline
                  fill="none"
                  stroke="#64748B"
                  strokeWidth="1.8"
                  strokeDasharray="4 4"
                  points={expectedLinePoints}
                />

                {realizedAreaPoints && (
                  <polygon fill="url(#goldAreaFill)" points={realizedAreaPoints} />
                )}
                {realizedLinePoints && (
                  <polyline
                    fill="none"
                    stroke="url(#goldLineStroke)"
                    strokeWidth="2.6"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    points={realizedLinePoints}
                  />
                )}

                {dailySeries.map((pt) => (
                  <rect
                    key={pt.day}
                    x={xForDay(pt.day) - plotW / daysInMonth / 2}
                    y={padT}
                    width={plotW / daysInMonth}
                    height={plotH}
                    fill="transparent"
                    onMouseEnter={() => setHoverDay(pt.day)}
                  />
                ))}

                {activePoint && (
                  <g>
                    <line
                      x1={xForDay(activePoint.day)}
                      y1={padT}
                      x2={xForDay(activePoint.day)}
                      y2={padT + plotH}
                      stroke="rgba(245,196,81,0.5)"
                      strokeDasharray="2 2"
                    />
                    {activePoint.realized !== null && (
                      <circle
                        cx={xForDay(activePoint.day)}
                        cy={yForVal(activePoint.realized)}
                        r="4.5"
                        fill="#FFF1A8"
                        stroke="#050506"
                        strokeWidth="2"
                      />
                    )}
                  </g>
                )}

                {[1, 8, 15, 22, daysInMonth].map((d) => (
                  <text
                    key={d}
                    x={xForDay(d)}
                    y={chartH - 8}
                    textAnchor="middle"
                    className="fill-slate-400 font-mono"
                    fontSize="10"
                  >
                    {d}
                  </text>
                ))}
              </svg>
            </div>

            {activePoint && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs tech-inset border border-white/10 rounded-lg px-3.5 py-2">
                <span className="font-mono text-slate-200 font-medium tabular-nums">
                  Dia {String(activePoint.day).padStart(2, '0')}
                </span>
                <div className="flex items-center gap-4 font-mono tabular-nums">
                  <span className="text-[#F5C451] font-semibold">
                    Realizado:{' '}
                    {activePoint.realized !== null ? formatBRL(activePoint.realized) : '—'}
                  </span>
                  <span className="text-slate-400">
                    Previsto: {formatBRL(activePoint.expected)}
                  </span>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Detalhe dos Funcionários */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-[#F5C451]" />
            <h2 className="font-display text-base font-semibold text-white">
              Detalhe dos funcionários
            </h2>
          </div>
          <button
            type="button"
            onClick={openConfigModal}
            className="text-xs font-medium text-[#F5C451] hover:text-[#FFF1A8] cursor-pointer"
          >
            Ajustar distribuição
          </button>
        </div>

        {staffCards.length === 0 ? (
          <div className="tech-surface border border-[#D4AF37]/20 rounded-xl p-8 text-center text-sm text-slate-400">
            Nenhum colaborador ativo encontrado para esta unidade.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {staffCards.map((card) => {
              const barWidth = Math.min(100, Math.max(0, card.pct));
              return (
                <div
                  key={card.member.id}
                  className="tech-surface border border-[#D4AF37]/20 rounded-xl p-5 space-y-3 ideal-card-pop"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-display text-sm font-semibold text-white">
                        {card.member.name}
                      </p>
                      <p className="text-xs text-slate-400">
                        {ROLE_LABELS[card.member.role]} ·{' '}
                        {card.participating ? 'Participa da meta' : 'Não participa'}
                      </p>
                    </div>
                    <span className="font-mono text-xs font-bold text-[#F5C451] tabular-nums">
                      {card.pct}%
                    </span>
                  </div>

                  <div className="text-xs text-slate-400 font-mono tabular-nums">
                    Vendeu{' '}
                    <span className="font-semibold text-white">{formatBRL(card.sold)}</span>{' '}
                    de{' '}
                    <span className="text-[#F5C451] font-medium">{formatBRL(card.target)}</span>
                  </div>

                  <div className="h-2.5 bg-[#050506] border border-[#D4AF37]/20 rounded-full overflow-hidden">
                    <div
                      className={`h-full transition-all rounded-full ${
                        card.pct >= 100
                          ? 'bg-emerald-500'
                          : 'bg-gradient-to-r from-[#B8860B] via-[#F5C451] to-[#FFF1A8]'
                      }`}
                      style={{ width: `${barWidth}%` }}
                    />
                  </div>

                  <div className="flex items-center justify-between text-[11px] text-slate-400 font-mono tabular-nums pt-1 border-t border-white/10">
                    <span>{card.salesCount} vendas no mês</span>
                    <span>
                      Falta{' '}
                      {formatBRL(Math.max(0, card.target - card.sold))}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Slide-Over / Modal Configurar Metas */}
      {showConfigDrawer && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex justify-end">
          <div className="w-full max-w-md h-full tech-surface border-l border-[#D4AF37]/30 p-6 flex flex-col justify-between overflow-y-auto shadow-2xl ideal-pop">
            <form onSubmit={handleSaveGoals} noValidate className="space-y-6 flex-1 flex flex-col">
              <div className="flex items-center justify-between border-b border-[#D4AF37]/20 pb-4">
                <div className="flex items-center gap-2">
                  <TrendingUp className="w-4 h-4 text-[#F5C451]" />
                  <h3 className="font-display text-lg font-bold text-white">
                    Configurar metas
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowConfigDrawer(false)}
                  className="text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-4 flex-1">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    Meta mensal da loja ({formatMonthYearLabel(monthKey)})
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 font-mono text-xs text-slate-400">
                      R$
                    </span>
                    <input
                      type="number"
                      min="0"
                      step="100"
                      required
                      value={cfgStoreTarget}
                      onChange={(e) => {
                        const val = e.target.value;
                        setCfgStoreTarget(val);
                        setCfgParticipants((prev) =>
                          recomputeEqualSplit(val, cfgSplitEqually, prev)
                        );
                      }}
                      className="w-full pl-9 pr-3 py-2.5 text-sm font-mono bg-[#050506] border border-[#D4AF37]/25 text-[#F5F2EB] rounded-lg focus:outline-none focus:border-[#F5C451]"
                    />
                  </div>
                </div>

                <label className="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={cfgSplitEqually}
                    onChange={(e) => {
                      const nextSplit = e.target.checked;
                      setCfgSplitEqually(nextSplit);
                      setCfgParticipants((prev) =>
                        recomputeEqualSplit(cfgStoreTarget, nextSplit, prev)
                      );
                    }}
                    className="rounded border-white/20 bg-[#050506] accent-[#F5C451]"
                  />
                  <span>Dividir meta igualmente entre funcionários</span>
                </label>

                <div className="space-y-2.5 pt-2">
                  <p className="text-xs font-medium text-slate-300">
                    Funcionários que participam da meta:
                  </p>

                  {activeStaff.map((member) => {
                    const entry = cfgParticipants[member.id] || {
                      participating: true,
                      target: '0.00',
                    };
                    return (
                      <div
                        key={member.id}
                        className="tech-inset border border-white/10 rounded-lg p-3 flex items-center justify-between gap-3"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            const nextMap = {
                              ...cfgParticipants,
                              [member.id]: {
                                ...entry,
                                participating: !entry.participating,
                              },
                            };
                            setCfgParticipants(
                              recomputeEqualSplit(cfgStoreTarget, cfgSplitEqually, nextMap)
                            );
                          }}
                          className="flex items-center gap-2.5 text-left min-w-0 cursor-pointer"
                        >
                          {entry.participating ? (
                            <CheckSquare className="w-4 h-4 text-[#F5C451] shrink-0" />
                          ) : (
                            <Square className="w-4 h-4 text-slate-500 shrink-0" />
                          )}
                          <div className="min-w-0">
                            <p
                              className={`text-sm font-medium truncate ${
                                entry.participating ? 'text-white' : 'text-slate-500'
                              }`}
                            >
                              {member.name}
                            </p>
                            <p className="text-[11px] text-slate-400">
                              {ROLE_LABELS[member.role]}
                            </p>
                          </div>
                        </button>

                        <div className="flex items-center gap-1 shrink-0">
                          <span className="text-xs font-mono text-slate-400">R$</span>
                          <input
                            type="number"
                            min="0"
                            step="50"
                            disabled={!entry.participating || cfgSplitEqually}
                            value={entry.target}
                            onChange={(e) => {
                              const nextVal = e.target.value;
                              setCfgParticipants((prev) => ({
                                ...prev,
                                [member.id]: {
                                  ...entry,
                                  target: nextVal,
                                },
                              }));
                            }}
                            className="w-24 px-2 py-1.5 text-right font-mono text-xs bg-[#050506] border border-[#D4AF37]/25 text-[#F5F2EB] rounded disabled:opacity-60 focus:outline-none focus:border-[#F5C451]"
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => setShowConfigDrawer(false)}
                  className="px-4 py-2 text-sm text-slate-200 bg-white/[0.05] border border-white/15 rounded-lg hover:bg-white/[0.1] cursor-pointer ideal-pill-pop"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-sm font-semibold tech-btn-gold rounded-lg disabled:opacity-60 cursor-pointer"
                >
                  {saving ? 'Salvando...' : 'Salvar alterações'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
