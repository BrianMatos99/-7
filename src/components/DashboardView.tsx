import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Cake,
  ClipboardList,
  MessageCircle,
  PackageOpen,
  Plus,
  Sparkles,
} from 'lucide-react';
import {
  Customer,
  Installment,
  OS_STATUS_LABELS,
  PAYMENT_LABELS,
  PaymentMethod,
  Prescription,
  Product,
  Sale,
  SalesGoal,
  ServiceOrder,
  ServiceOrderStatus,
  Shop,
  buildWhatsAppHref,
  formatBRL,
  getAvailableProductQty,
  getBirthdayStatus,
  todayISO,
} from '../types/optical';
import { Empirical3DChart, type Empirical3DBarDatum } from './Empirical3DChart';

interface Props {
  shop?: Shop;
  orders: ServiceOrder[];
  products: Product[];
  sales: Sale[];
  customers: Customer[];
  prescriptions?: Prescription[];
  installments: Installment[];
  salesGoals?: SalesGoal[];
  activeStoreId: string;
  onNavigate: (
    tab:
      | 'clientes'
      | 'os'
      | 'pedidos'
      | 'etapas'
      | 'estoque'
      | 'pdv'
      | 'financeiro'
      | 'cobrancas'
      | 'metas'
      | 'relatorios'
      | 'atendimentos'
      | 'promocoes'
      | 'marketing'
      | 'pos_venda'
      | 'demonstrador'
  ) => void;
  onOpenNewOS: () => void;
  onAskGemini?: (prompt: string) => void;
}

function getSaleDate(sale: Sale): Date | null {
  const ts = sale.createdAt as unknown as { toDate?: () => Date; seconds?: number } | undefined;
  if (ts && typeof ts.toDate === 'function') return ts.toDate();
  if (ts && typeof ts.seconds === 'number') return new Date(ts.seconds * 1000);
  return null;
}

function getOrderStatusStyle(status: ServiceOrderStatus): string {
  switch (status) {
    case 'entregue':
      return 'bg-emerald-500/12 text-emerald-300 border-emerald-500/35';
    case 'pronto':
      return 'bg-[#F5C451]/14 text-[#FFF0A5] border-[#D4AF37]/45';
    case 'conferencia':
      return 'bg-[#F5C451]/18 text-[#F5C451] border-[#F5C451]/50';
    case 'montagem':
    case 'laboratorio':
    case 'lente_chegou':
      return 'bg-[#050506] text-[#F5C451] border-[#D4AF37]/40';
    case 'aprovado':
      return 'bg-white/[0.06] text-slate-200 border-[#D4AF37]/20';
    case 'garantia':
    case 'cancelado':
      return 'bg-rose-500/12 text-rose-300 border-rose-500/35';
    default:
      return 'bg-amber-500/12 text-amber-200 border-amber-500/35';
  }
}

export const DashboardView: React.FC<Props> = ({
  shop,
  orders,
  products,
  sales,
  customers,
  prescriptions = [],
  installments,
  salesGoals = [],
  activeStoreId,
  onNavigate,
  onOpenNewOS,
  onAskGemini,
}) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const filterByStore = <T extends { storeId: string }>(arr: T[]) =>
    activeStoreId === 'all' ? arr : arr.filter((i) => i.storeId === activeStoreId);

  const scopedOrders = filterByStore(orders);
  const scopedProducts = filterByStore(products);
  const scopedSales = filterByStore(sales).filter((s) => s.status !== 'cancelado');
  const scopedInstallments = filterByStore(installments);
  const scopedCustomers = filterByStore(customers);

  const today = todayISO();
  const currentMonthKey = today.slice(0, 7);
  const currentMonthNum = today.slice(5, 7);

  const { todayRevenue, monthRevenue } = useMemo(() => {
    let todaySum = 0;
    let monthSum = 0;
    for (const s of scopedSales) {
      const dt = getSaleDate(s);
      if (dt) {
        const y = dt.getFullYear();
        const m = String(dt.getMonth() + 1).padStart(2, '0');
        const d = String(dt.getDate()).padStart(2, '0');
        const iso = `${y}-${m}-${d}`;
        const ym = `${y}-${m}`;
        if (iso === today) todaySum += s.totalAmount;
        if (ym === currentMonthKey) monthSum += s.totalAmount;
      } else {
        monthSum += s.totalAmount;
      }
    }
    return { todayRevenue: todaySum, monthRevenue: monthSum };
  }, [scopedSales, today, currentMonthKey]);

  const totalRevenue = scopedSales.reduce((acc, s) => acc + s.totalAmount, 0);
  const displayRevenue = monthRevenue > 0 ? monthRevenue : totalRevenue;
  const avgTicket = scopedSales.length > 0 ? displayRevenue / scopedSales.length : 0;

  const nonCanceledOrders = scopedOrders.filter((o) => o.status !== 'cancelado');
  const openOrders = nonCanceledOrders.filter((o) => o.status !== 'entregue');
  const convertedOrders = nonCanceledOrders.filter((o) => o.status !== 'orcamento');
  const conversionRate =
    nonCanceledOrders.length > 0
      ? Math.round((convertedOrders.length / nonCanceledOrders.length) * 100)
      : 0;

  const overdueOrders = openOrders.filter(
    (o) => o.status !== 'orcamento' && Boolean(o.dueDate) && o.dueDate! < today
  );

  const birthdayReminders = useMemo(() => {
    const withStatus = scopedCustomers
      .map((c) => ({ customer: c, status: getBirthdayStatus(c.birthDate, today) }))
      .filter((item) => item.status.isValid);
    const todayList = withStatus.filter((i) => i.status.isToday);
    const upcomingList = withStatus
      .filter((i) => i.status.isUpcoming7Days)
      .sort((a, b) => a.status.daysUntil - b.status.daysUntil);
    const monthList = withStatus.filter((i) => i.status.isThisMonth);
    return { todayList, upcomingList, monthList };
  }, [scopedCustomers, today]);

  const birthdayTodayCount = birthdayReminders.todayList.length;
  const birthdayCount = birthdayReminders.monthList.length;

  const renewalCount = useMemo(() => {
    const expiredCustomerIds = new Set<string>();
    for (const c of scopedCustomers) {
      if (c.lastExamDate) {
        const diffDays =
          (Date.now() - new Date(c.lastExamDate).getTime()) / (1000 * 60 * 60 * 24);
        if (diffDays >= 365) expiredCustomerIds.add(c.id);
      }
    }
    for (const rx of prescriptions) {
      if (rx.expiryDate && rx.expiryDate <= today) {
        expiredCustomerIds.add(rx.customerId);
      }
    }
    return expiredCustomerIds.size;
  }, [scopedCustomers, prescriptions, today]);

  const openReceivables = scopedInstallments
    .filter((i) => i.status !== 'pago')
    .reduce((acc, i) => acc + i.amount, 0);

  const funnelStages = useMemo(() => {
    const stages: { key: string; label: string; count: number; highlight?: boolean }[] = [
      {
        key: 'aprovado',
        label: 'Aguardando Lab',
        count: nonCanceledOrders.filter((o) =>
          ['aprovado', 'laboratorio', 'lente_chegou'].includes(o.status)
        ).length,
      },
      {
        key: 'montagem',
        label: 'Em Montagem',
        count: nonCanceledOrders.filter((o) => o.status === 'montagem').length,
      },
      {
        key: 'conferencia',
        label: 'Conferência',
        count: nonCanceledOrders.filter((o) => o.status === 'conferencia').length,
        highlight: true,
      },
      {
        key: 'pronto',
        label: 'Pronto p/ Retirada',
        count: nonCanceledOrders.filter((o) => o.status === 'pronto').length,
      },
      {
        key: 'entregue',
        label: 'Entregue',
        count: nonCanceledOrders.filter((o) => o.status === 'entregue').length,
      },
    ];
    return stages;
  }, [nonCanceledOrders]);

  const lowStockProducts = useMemo(() => {
    const physical = scopedProducts.filter((p) => p.category !== 'servico');
    const critical = physical.filter((p) => getAvailableProductQty(p) <= p.minStock);
    if (critical.length > 0) return critical.slice(0, 5);
    return [...physical]
      .sort((a, b) => getAvailableProductQty(a) - getAvailableProductQty(b))
      .slice(0, 5);
  }, [scopedProducts]);

  const monthlyTarget = useMemo(() => {
    const matchingGoals = salesGoals.filter(
      (g) =>
        g.monthKey === currentMonthKey &&
        (activeStoreId === 'all' || g.storeId === activeStoreId)
    );
    const sum = matchingGoals.reduce((acc, g) => acc + (g.storeTarget || 0), 0);
    return sum > 0 ? sum : 20000;
  }, [salesGoals, currentMonthKey, activeStoreId]);

  const goalPercent = Math.min(
    100,
    monthlyTarget > 0 ? Math.round((displayRevenue / monthlyTarget) * 100) : 0
  );

  // Série dos últimos 30 dias em Obsidian + Optical Gold
  const thirtyDayTrend = useMemo(() => {
    const buckets: { iso: string; label: string; total: number }[] = [];
    for (let i = 29; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
        d.getDate()
      ).padStart(2, '0')}`;
      const label = `${String(d.getDate()).padStart(2, '0')}/${String(
        d.getMonth() + 1
      ).padStart(2, '0')}`;
      buckets.push({ iso, label, total: 0 });
    }
    for (const sale of scopedSales) {
      const dt = getSaleDate(sale);
      if (!dt) continue;
      const iso = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(
        dt.getDate()
      ).padStart(2, '0')}`;
      const bucket = buckets.find((b) => b.iso === iso);
      if (bucket) bucket.total += sale.totalAmount;
    }
    return buckets;
  }, [scopedSales]);

  const maxDaily = Math.max(400, ...thirtyDayTrend.map((b) => b.total));
  const chartW = 580;
  const chartH = 166;
  const padL = 44;
  const padR = 16;
  const padTop = 26;
  const padBot = 26;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padTop - padBot;

  const chartPoints = thirtyDayTrend.map((b, idx) => {
    const x = padL + (idx / Math.max(1, thirtyDayTrend.length - 1)) * plotW;
    const y = padTop + plotH - (b.total / maxDaily) * plotH;
    return { x, y, idx, ...b };
  });

  const linePath = chartPoints.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const areaPath =
    chartPoints.length > 0
      ? `${chartPoints[0].x.toFixed(1)},${(padTop + plotH).toFixed(1)} ${linePath} ${chartPoints[
          chartPoints.length - 1
        ].x.toFixed(1)},${(padTop + plotH).toFixed(1)}`
      : '';

  const peakIdx = chartPoints.reduce(
    (best, pt, idx) => (pt.total > chartPoints[best].total ? idx : best),
    chartPoints.length - 1
  );
  const activePointIdx = hoveredIdx !== null ? hoveredIdx : peakIdx;
  const activePoint = chartPoints[activePointIdx];

  const payment3DBars: Empirical3DBarDatum[] = useMemo(() => {
    const methods: PaymentMethod[] = ['pix', 'credito', 'debito', 'dinheiro', 'crediario'];
    return methods.map((method) => {
      const matching = scopedSales.filter((s) => s.paymentMethod === method);
      const sum = matching.reduce((acc, s) => acc + s.totalAmount, 0);
      return {
        id: method,
        label:
          method === 'credito'
            ? 'Crédito'
            : method === 'debito'
              ? 'Débito'
              : method === 'crediario'
                ? 'Carnê'
                : PAYMENT_LABELS[method],
        value: sum,
        formattedValue: formatBRL(sum),
        sublabel: `${matching.length} venda(s)`,
        accent: method === 'pix' ? 'emerald' : method === 'crediario' ? 'slate' : 'gold',
      };
    });
  }, [scopedSales]);

  return (
    <div className="space-y-5 ideal-pop">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <h1 className="font-display text-lg sm:text-xl font-bold tracking-wide uppercase text-white">
          Visão Geral Executiva
        </h1>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('demonstrador')}
            className="px-3.5 py-2 text-xs font-semibold text-slate-200 bg-white/[0.04] border border-[#D4AF37]/30 hover:border-[#F5C451]/65 hover:bg-[#F5C451]/10 hover:text-white rounded-lg transition-colors cursor-pointer whitespace-nowrap"
          >
            Demonstrador de Lentes
          </button>
          <button
            type="button"
            onClick={onOpenNewOS}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold tech-btn-gold rounded-lg cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Nova Venda / O.S.</span>
          </button>
        </div>
      </div>

      {/* Linha 1: Indicadores Executivos em Tempo Real */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 empirical-3d-stage">
        <button
          type="button"
          onClick={() => onNavigate('pdv')}
          className="text-left tech-surface tech-reticle gold-rim empirical-3d-plate border rounded-xl p-5 ideal-card-pop cursor-pointer"
        >
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Faturamento Mês / Hoje
          </p>
          <p className="mt-2 font-display text-2xl sm:text-3xl font-bold gold-foil-text tabular-nums">
            {formatBRL(displayRevenue)}
          </p>
          <p className="mt-1 text-xs text-slate-400 tabular-nums">
            Hoje: <strong className="text-white">{formatBRL(todayRevenue)}</strong> · Ticket médio{' '}
            <strong className="text-white">{formatBRL(avgTicket)}</strong>
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('os')}
          className="text-left tech-surface empirical-3d-plate border border-white/10 rounded-xl p-5 ideal-card-pop cursor-pointer"
        >
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Conversão Orçamento → OS
          </p>
          <p className="mt-2 font-display text-2xl sm:text-3xl font-bold text-white tabular-nums">
            {conversionRate}%
          </p>
          <p className="mt-1 text-xs text-slate-400 tabular-nums">
            {convertedOrders.length} convertidas de {nonCanceledOrders.length} ({openOrders.length} em aberto)
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('os')}
          className="text-left tech-surface empirical-3d-plate border border-white/10 rounded-xl p-5 ideal-card-pop cursor-pointer"
        >
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            OS Atrasadas no Lab
          </p>
          <p
            className={`mt-2 font-display text-2xl sm:text-3xl font-bold tabular-nums ${
              overdueOrders.length > 0 ? 'text-rose-400' : 'text-white'
            }`}
          >
            {overdueOrders.length}
          </p>
          <p className="mt-1 text-xs text-slate-400 flex items-center gap-1">
            {overdueOrders.length > 0 ? (
              <>
                <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                <span className="text-rose-300 font-medium">Prazo de entrega excedido</span>
              </>
            ) : (
              <span>Prazos de laboratório em dia</span>
            )}
          </p>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('clientes')}
          className="text-left tech-surface empirical-3d-plate border border-white/10 rounded-xl p-5 ideal-card-pop cursor-pointer"
        >
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Retornos & Aniversariantes
          </p>
          <p className="mt-2 font-display text-2xl sm:text-3xl font-bold text-white tabular-nums">
            {renewalCount + birthdayCount}
          </p>
          <p className="mt-1 text-xs text-slate-400 flex items-center gap-1.5 tabular-nums">
            <Cake className="w-3.5 h-3.5 text-[#F5C451] shrink-0" />
            <span>
              {birthdayTodayCount > 0 ? (
                <strong className="text-[#FFF1A8]">{birthdayTodayCount} hoje · </strong>
              ) : null}
              {birthdayCount} no mês · {renewalCount} receitas ≥ 12m
            </span>
          </p>
        </button>
      </div>

      {/* Lembretes de Aniversário */}
      {(birthdayReminders.todayList.length > 0 || birthdayReminders.upcomingList.length > 0 || birthdayReminders.monthList.length > 0) && (
        <div className="tech-surface gold-rim border rounded-xl p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Cake className="w-4 h-4 text-[#F5C451]" />
              <h2 className="text-xs font-bold uppercase tracking-wider text-white">
                Lembretes de Aniversário
              </h2>
              <span className="text-xs text-slate-400 tabular-nums">
                · {birthdayTodayCount} hoje · {birthdayReminders.upcomingList.length} próximos 7 dias · {birthdayCount} no mês
              </span>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              {onAskGemini && (
                <button
                  type="button"
                  onClick={() => {
                    const names = [...birthdayReminders.todayList, ...birthdayReminders.upcomingList]
                      .slice(0, 5)
                      .map((i) => `${i.customer.name} (${i.status.isToday ? 'hoje' : `em ${i.status.daysUntil}d`})`)
                      .join(', ');
                    onAskGemini(
                      `Crie 3 mensagens curtas, elegantes e acolhedoras para enviar no WhatsApp aos clientes aniversariantes da ótica (${names || `${birthdayCount} clientes do mês`}), oferecendo revisão gratuita da armação e condição especial de aniversário.`
                    );
                  }}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#FFF1A8] hover:underline cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#F5C451]" />
                  <span>Gerar mensagens com Gemini</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => onNavigate('clientes')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#F5C451] hover:underline cursor-pointer"
              >
                <span>Ver todos</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2.5">
            {(birthdayReminders.todayList.length > 0 || birthdayReminders.upcomingList.length > 0
              ? [...birthdayReminders.todayList, ...birthdayReminders.upcomingList]
              : birthdayReminders.monthList
            )
              .slice(0, 4)
              .map(({ customer, status }) => {
                const firstName = customer.name.trim().split(' ')[0] || customer.name;
                const shopName = shop?.name || 'nossa ótica';
                const msg = (
                  shop?.whatsappTemplateBirthday ||
                  'Parabéns, {cliente}! A {otica} deseja um feliz aniversário com uma condição especial neste mês!'
                )
                  .replaceAll('{cliente}', firstName)
                  .replaceAll('{otica}', shopName);
                return (
                  <div
                    key={customer.id}
                    className="p-3 rounded-lg bg-[#050506] border border-[#D4AF37]/20 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-white truncate">{customer.name}</p>
                      <p className="text-[11px] font-mono tabular-nums mt-0.5">
                        <span className={status.isToday ? 'text-[#FFF1A8] font-bold' : 'text-[#F5C451]'}>
                          {status.isToday
                            ? `Hoje (${status.dayMonthLabel})`
                            : status.isUpcoming7Days
                              ? `Em ${status.daysUntil}d (${status.dayMonthLabel})`
                              : `Dia ${status.dayMonthLabel}`}
                        </span>
                        {status.ageTurning ? (
                          <span className="text-slate-400"> · {status.ageTurning}a</span>
                        ) : null}
                      </p>
                    </div>
                    <a
                      href={buildWhatsAppHref(customer.phone, msg)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-300 bg-emerald-500/12 border border-emerald-500/35 rounded-lg hover:bg-emerald-500/20 shrink-0 whitespace-nowrap"
                    >
                      <MessageCircle className="w-3 h-3" />
                      <span>Parabéns</span>
                    </a>
                  </div>
                );
              })}
          </div>
        </div>
      )}

      {/* Funil Visual de Status das Ordens de Serviço */}
      <div className="tech-surface border border-[#D4AF37]/20 rounded-xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-xs font-bold uppercase tracking-wider text-white">
              Funil das Ordens de Serviço e Laboratório
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Acompanhamento do balcão até a conferência óptica e entrega
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs text-slate-400 tabular-nums">
            <span>
              A receber em carnês:{' '}
              <strong className="font-mono text-[#F5C451]">{formatBRL(openReceivables)}</strong>
            </span>
            <button
              type="button"
              onClick={() => onNavigate('os')}
              className="inline-flex items-center gap-1 font-semibold text-[#F5C451] hover:underline cursor-pointer"
            >
              <span>Abrir quadro Kanban</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
          {funnelStages.map((stage, idx) => {
            const totalActive = Math.max(1, nonCanceledOrders.length);
            const pct = Math.round((stage.count / totalActive) * 100);
            return (
              <button
                key={stage.key}
                type="button"
                onClick={() => onNavigate('os')}
                className={`text-left rounded-xl p-3.5 border transition-colors cursor-pointer ${
                  stage.highlight && stage.count > 0
                    ? 'bg-[#F5C451]/[0.09] border-[#D4AF37]/50 hover:border-[#F5C451]'
                    : 'bg-[#050506] border-[#D4AF37]/15 hover:border-[#D4AF37]/40'
                }`}
              >
                <div className="flex items-center justify-between gap-1 text-[11px] font-semibold text-slate-300">
                  <span className="truncate">
                    {idx + 1}. {stage.label}
                  </span>
                  <span className="font-mono tabular-nums text-slate-400">{pct}%</span>
                </div>
                <p className="mt-1.5 font-display text-2xl font-bold text-white tabular-nums">
                  {stage.count}
                </p>
                <div className="mt-2 h-1.5 w-full bg-white/10 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      stage.key === 'entregue'
                        ? 'bg-emerald-500'
                        : stage.key === 'pronto'
                        ? 'bg-[#FFF0A5]'
                        : stage.key === 'conferencia'
                        ? 'bg-gradient-to-r from-[#D4AF37] via-[#F5C451] to-[#FFF0A5]'
                        : 'bg-[#D4AF37]'
                    }`}
                    style={{ width: `${Math.max(stage.count > 0 ? 12 : 0, pct)}%` }}
                  />
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* Linha 2: Meta do Mês + Vendas Últimos 30 Dias */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        <div className="lg:col-span-5 tech-surface border border-[#D4AF37]/20 rounded-xl p-5 flex flex-col justify-between gap-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-xs font-bold uppercase tracking-wider text-white">
                Meta do mês
              </h2>
              <p className="mt-1 text-xs text-slate-400">
                Progresso da meta de faturamento da ótica
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('metas')}
              className="text-xs font-semibold text-[#F5C451] hover:underline cursor-pointer shrink-0"
            >
              Ajustar
            </button>
          </div>

          <div className="space-y-3">
            <div className="flex items-end justify-between gap-3">
              <span className="font-display text-2xl sm:text-3xl font-bold gold-foil-text tabular-nums">
                {goalPercent}%
              </span>
              <div className="text-right leading-tight">
                <p className="text-sm font-semibold text-white tabular-nums">
                  {formatBRL(monthlyTarget)}
                </p>
                <p className="text-[11px] text-slate-400">Meta</p>
              </div>
            </div>

            <div className="h-2.5 w-full bg-[#050506] border border-[#D4AF37]/20 rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-[#B8860B] via-[#F5C451] to-[#FFF1A8] rounded-full transition-all duration-300"
                style={{ width: `${goalPercent}%` }}
              />
            </div>

            <p className="text-xs text-slate-400 tabular-nums">
              Realizado: <strong className="text-white">{formatBRL(displayRevenue)}</strong>
            </p>
          </div>
        </div>

        <div className="lg:col-span-7 tech-surface border border-[#D4AF37]/20 rounded-xl p-5 flex flex-col justify-between gap-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-xs font-bold uppercase tracking-wider text-white">
              Vendas — Últimos 30 dias
            </h2>
            <span className="text-xs font-semibold text-[#F5C451] tabular-nums font-mono">
              {formatBRL(thirtyDayTrend.reduce((acc, b) => acc + b.total, 0))}
            </span>
          </div>

          <div className="w-full overflow-hidden">
            <svg viewBox={`0 0 ${chartW} ${chartH}`} className="w-full h-44">
              <defs>
                <linearGradient id="idealGoldArea" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="rgba(245, 196, 81, 0.34)" />
                  <stop offset="55%" stopColor="rgba(212, 175, 55, 0.12)" />
                  <stop offset="100%" stopColor="rgba(212, 175, 55, 0.01)" />
                </linearGradient>
                <linearGradient id="idealGoldStroke" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="#D4AF37" />
                  <stop offset="50%" stopColor="#FFF1A8" />
                  <stop offset="100%" stopColor="#F5C451" />
                </linearGradient>
              </defs>

              {[0, 0.25, 0.5, 0.75, 1].map((r) => {
                const y = padTop + plotH - r * plotH;
                const val = maxDaily * r;
                const label =
                  val >= 1000 ? `${(val / 1000).toFixed(0)}K` : `${Math.round(val)}`;
                return (
                  <g key={r}>
                    <line
                      x1={padL}
                      y1={y}
                      x2={chartW - padR}
                      y2={y}
                      stroke="rgba(212,175,55,0.12)"
                      strokeWidth="1"
                    />
                    <text
                      x={padL - 8}
                      y={y + 3}
                      textAnchor="end"
                      className="fill-slate-400 font-mono"
                      fontSize="9"
                    >
                      {label}
                    </text>
                  </g>
                );
              })}

              {areaPath && <polygon fill="url(#idealGoldArea)" points={areaPath} />}
              {linePath && (
                <polyline
                  fill="none"
                  stroke="url(#idealGoldStroke)"
                  strokeWidth="2.4"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  points={linePath}
                />
              )}

              {chartPoints.map((pt) => {
                const isKeyLabel =
                  pt.idx === 0 ||
                  pt.idx === 7 ||
                  pt.idx === 14 ||
                  pt.idx === 21 ||
                  pt.idx === chartPoints.length - 1;
                const isSelected = pt.idx === activePointIdx;
                return (
                  <g
                    key={pt.iso}
                    onMouseEnter={() => setHoveredIdx(pt.idx)}
                    onMouseLeave={() => setHoveredIdx(null)}
                    className="cursor-pointer"
                  >
                    <circle cx={pt.x} cy={pt.y} r="9" fill="transparent" />
                    {(pt.total > 0 || isSelected || isKeyLabel) && (
                      <circle
                        cx={pt.x}
                        cy={pt.y}
                        r={isSelected ? 4.5 : 2.8}
                        fill={isSelected ? '#FFF1A8' : '#050506'}
                        stroke="#F5C451"
                        strokeWidth="2"
                      />
                    )}
                    {isKeyLabel && (
                      <text
                        x={pt.x}
                        y={chartH - 6}
                        textAnchor="middle"
                        className="fill-slate-400 font-mono"
                        fontSize="9"
                      >
                        {pt.label}
                      </text>
                    )}
                  </g>
                );
              })}

              {activePoint && activePoint.total > 0 && (
                <g
                  transform={`translate(${Math.min(
                    Math.max(activePoint.x - 44, padL),
                    chartW - 92
                  )}, ${Math.max(activePoint.y - 24, 2)})`}
                >
                  <rect
                    width="84"
                    height="19"
                    rx="5"
                    fill="#050506"
                    stroke="rgba(245,196,81,0.6)"
                    strokeWidth="1"
                  />
                  <text
                    x="42"
                    y="12.5"
                    textAnchor="middle"
                    fill="#FFF1A8"
                    className="font-mono font-semibold"
                    fontSize="9.5"
                  >
                    {formatBRL(activePoint.total)}
                  </text>
                </g>
              )}
            </svg>
          </div>
        </div>
      </div>

      {/* Linha 2B: Prisma Axonométrico 3D por Canal de Pagamento */}
      <Empirical3DChart
        title="Receita por Forma de Pagamento (Visão Axonométrica 3D)"
        subtitle="Distribuição empírica das vendas ativas na unidade selecionada"
        data={payment3DBars}
        height={210}
      />

      {/* Linha 3: Últimas Ordens de Serviço + Estoque Baixo */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        <div className="lg:col-span-7 tech-surface border border-white/10 rounded-xl p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <h2 className="text-xs font-bold uppercase tracking-wider text-white">
              Últimas Ordens de Serviço
            </h2>

            {scopedOrders.length === 0 ? (
              <div className="py-10 text-center space-y-2">
                <ClipboardList className="w-8 h-8 text-slate-600 mx-auto" />
                <p className="text-sm text-slate-400">Nenhuma ordem de serviço registrada.</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-white/10 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      <th className="text-left py-2 pr-3">#</th>
                      <th className="text-left py-2 px-3">Cliente</th>
                      <th className="text-left py-2 px-3">Status</th>
                      <th className="text-right py-2 pl-3">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10">
                    {scopedOrders.slice(0, 5).map((order) => (
                      <tr key={order.id} className="hover:bg-white/[0.04] transition-colors">
                        <td className="py-2.5 pr-3 font-mono text-xs text-[#F5C451] font-semibold tabular-nums whitespace-nowrap">
                          {order.orderNumber}
                        </td>
                        <td className="py-2.5 px-3 font-medium text-white truncate max-w-[180px]">
                          {order.customerName}
                        </td>
                        <td className="py-2.5 px-3 whitespace-nowrap">
                          <span
                            className={`inline-block px-2 py-0.5 text-[11px] font-medium rounded-full border ${getOrderStatusStyle(
                              order.status
                            )}`}
                          >
                            {OS_STATUS_LABELS[order.status]}
                          </span>
                        </td>
                        <td className="py-2.5 pl-3 text-right font-mono text-xs sm:text-sm font-semibold text-white tabular-nums whitespace-nowrap">
                          {formatBRL(order.totalAmount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => onNavigate('os')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F5C451] hover:underline cursor-pointer w-fit"
          >
            <span>Ver todas as ordens</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="lg:col-span-5 tech-surface border border-[#D4AF37]/20 rounded-xl p-5 flex flex-col justify-between gap-4">
          <div className="space-y-3">
            <h2 className="text-xs font-bold uppercase tracking-wider text-white">
              Estoque Crítico / Disponível
            </h2>

            {lowStockProducts.length === 0 ? (
              <div className="py-10 text-center space-y-2">
                <PackageOpen className="w-8 h-8 text-slate-600 mx-auto" />
                <p className="text-sm text-slate-400">Nenhum produto cadastrado no estoque.</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-[#D4AF37]/15 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      <th className="text-left py-2 pr-3">Produto</th>
                      <th className="text-right py-2 pl-3">Disp. (Res.)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10">
                    {lowStockProducts.map((prod) => {
                      const avail = getAvailableProductQty(prod);
                      return (
                        <tr key={prod.id} className="hover:bg-[#F5C451]/[0.04] transition-colors">
                          <td className="py-2.5 pr-3 font-medium text-slate-200 truncate max-w-[210px]">
                            {prod.name}
                          </td>
                          <td
                            className={`py-2.5 pl-3 text-right font-mono font-semibold tabular-nums whitespace-nowrap ${
                              avail <= prod.minStock ? 'text-rose-400' : 'text-slate-200'
                            }`}
                          >
                            {avail}
                            {(prod.reservedQty || 0) > 0 ? (
                              <span className="text-[11px] text-[#F5C451] ml-1">
                                ({prod.reservedQty} res.)
                              </span>
                            ) : null}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => onNavigate('estoque')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F5C451] hover:underline cursor-pointer w-fit"
          >
            <span>Ver todo o estoque e giro</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};

