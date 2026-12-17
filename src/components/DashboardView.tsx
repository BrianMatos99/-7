import React, { useMemo, useState } from 'react';
import {
  ArrowUpRight,
  MessageCircle,
  AlertCircle,
  CalendarClock,
  PackageOpen,
  ClipboardList,
  Glasses,
  Eye,
  TrendingUp,
} from 'lucide-react';
import {
  Customer,
  Installment,
  OS_STATUS_LABELS,
  OS_STATUS_ORDER,
  PAYMENT_LABELS,
  PRODUCT_IMAGE_MAP,
  Product,
  Sale,
  ServiceOrder,
  formatBRL,
  formatDateBR,
  todayISO,
} from '../types/optical';

interface Props {
  orders: ServiceOrder[];
  products: Product[];
  sales: Sale[];
  customers: Customer[];
  installments: Installment[];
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
  ) => void;
  onOpenNewOS: () => void;
}

function getSaleDate(sale: Sale): Date | null {
  const ts = sale.createdAt as unknown as { toDate?: () => Date; seconds?: number } | undefined;
  if (ts && typeof ts.toDate === 'function') return ts.toDate();
  if (ts && typeof ts.seconds === 'number') return new Date(ts.seconds * 1000);
  return null;
}

export const DashboardView: React.FC<Props> = ({
  orders,
  products,
  sales,
  customers,
  installments,
  activeStoreId,
  onNavigate,
  onOpenNewOS,
}) => {
  const [heroError, setHeroError] = useState(false);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  const filterByStore = <T extends { storeId: string }>(arr: T[]) =>
    activeStoreId === 'all' ? arr : arr.filter((i) => i.storeId === activeStoreId);

  const scopedOrders = filterByStore(orders);
  const scopedProducts = filterByStore(products);
  const scopedSales = filterByStore(sales).filter((s) => s.status !== 'cancelado');
  const scopedInstallments = filterByStore(installments);

  const totalRevenue = scopedSales.reduce((acc, s) => acc + s.totalAmount, 0);
  const avgTicket = scopedSales.length > 0 ? totalRevenue / scopedSales.length : 0;
  const openOrders = scopedOrders.filter(
    (o) => o.status !== 'entregue' && o.status !== 'cancelado'
  );
  const readyOrders = scopedOrders.filter((o) => o.status === 'pronto');
  const lowStockProducts = scopedProducts.filter(
    (p) => p.category !== 'servico' && p.stockQty <= p.minStock
  );

  const today = todayISO();
  const overdueInstallments = scopedInstallments.filter(
    (i) => i.status !== 'pago' && i.dueDate < today
  );
  const openReceivables = scopedInstallments
    .filter((i) => i.status !== 'pago')
    .reduce((acc, i) => acc + i.amount, 0);

  const renewalCandidates = customers.filter((c) => {
    if (!c.lastExamDate) return false;
    const diffDays = (Date.now() - new Date(c.lastExamDate).getTime()) / (1000 * 60 * 60 * 24);
    return diffDays >= 365;
  });

  const currentMonth = String(new Date().getMonth() + 1).padStart(2, '0');
  const birthdayCandidates = customers.filter(
    (c) => c.birthDate?.slice(5, 7) === currentMonth
  );

  // Série real dos últimos 7 dias para gráfico dourado de desempenho
  const weeklyTrend = useMemo(() => {
    const dayLabels = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
    const buckets: { iso: string; label: string; total: number }[] = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
        d.getDate()
      ).padStart(2, '0')}`;
      buckets.push({
        iso,
        label: i === 0 ? 'Hoje' : dayLabels[d.getDay()],
        total: 0,
      });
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

  const weeklyMax = Math.max(100, ...weeklyTrend.map((b) => b.total));
  const chartW = 520;
  const chartH = 148;
  const padX = 24;
  const padTop = 18;
  const padBot = 26;
  const plotW = chartW - padX * 2;
  const plotH = chartH - padTop - padBot;
  const chartCoords = weeklyTrend.map((b, idx) => {
    const x = padX + (idx / Math.max(1, weeklyTrend.length - 1)) * plotW;
    const y = padTop + plotH - (b.total / weeklyMax) * plotH;
    return { x, y, ...b };
  });
  const linePath = chartCoords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ');
  const areaPath =
    chartCoords.length > 0
      ? `${chartCoords[0].x.toFixed(1)},${(padTop + plotH).toFixed(1)} ${linePath} ${chartCoords[
          chartCoords.length - 1
        ].x.toFixed(1)},${(padTop + plotH).toFixed(1)}`
      : '';

  const showcaseItems = [
    {
      key: 'tortoise',
      title:
        scopedProducts.find((p) => p.imageKey === 'tortoise')?.name ||
        'Armação Acetato Tartaruga',
      subtitle:
        scopedProducts.find((p) => p.imageKey === 'tortoise')?.brand ||
        'Linha Grau · Aro 52-18-140',
      price: scopedProducts.find((p) => p.imageKey === 'tortoise')?.salePrice || 480,
      stock: scopedProducts.find((p) => p.imageKey === 'tortoise')?.stockQty,
      img: PRODUCT_IMAGE_MAP.tortoise,
    },
    {
      key: 'titanium',
      title:
        scopedProducts.find((p) => p.imageKey === 'titanium')?.name ||
        'Armação Titânio Dourado',
      subtitle:
        scopedProducts.find((p) => p.imageKey === 'titanium')?.brand ||
        'Leveza & Alta Durabilidade',
      price: scopedProducts.find((p) => p.imageKey === 'titanium')?.salePrice || 690,
      stock: scopedProducts.find((p) => p.imageKey === 'titanium')?.stockQty,
      img: PRODUCT_IMAGE_MAP.titanium,
    },
    {
      key: 'sunglasses',
      title:
        scopedProducts.find((p) => p.imageKey === 'sunglasses')?.name ||
        'Solar Polarizado UV400',
      subtitle:
        scopedProducts.find((p) => p.imageKey === 'sunglasses')?.brand ||
        'Proteção Solar · Compatível com Grau',
      price: scopedProducts.find((p) => p.imageKey === 'sunglasses')?.salePrice || 560,
      stock: scopedProducts.find((p) => p.imageKey === 'sunglasses')?.stockQty,
      img: PRODUCT_IMAGE_MAP.sunglasses,
    },
  ];

  return (
    <div className="space-y-6 ideal-pop">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">
            Painel de Informações &amp; Ateliê
          </h1>
          <p className="text-sm text-slate-400">
            Receitas OD/OE, montagem própria na loja, estoque óptico, cobranças programadas e PDV.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('metas')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-sm font-semibold text-[#FFD000] bg-[#FFD000]/10 border border-[#FFD000]/40 rounded-lg hover:bg-[#FFD000]/18 transition-colors cursor-pointer whitespace-nowrap ideal-pill-pop"
          >
            <span>Metas da Loja</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('relatorios')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-sm font-medium text-slate-200 bg-white/[0.05] border border-white/15 rounded-lg hover:bg-white/[0.1] transition-colors cursor-pointer whitespace-nowrap ideal-pill-pop"
          >
            <span>Relatórios</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('pdv')}
            className="px-4 py-2.5 text-sm font-medium text-slate-200 bg-white/[0.05] border border-white/15 rounded-lg hover:bg-white/[0.1] transition-colors cursor-pointer whitespace-nowrap ideal-pill-pop"
          >
            Abrir Caixa / PDV
          </button>
          <button
            type="button"
            onClick={onOpenNewOS}
            className="px-4 py-2.5 text-sm font-semibold text-[#090B0E] tech-btn-gold rounded-lg transition-all cursor-pointer whitespace-nowrap"
          >
            Nova OS + Receita
          </button>
        </div>
      </div>

      {/* Destaque Temático Ótico */}
      <section className="relative overflow-hidden tech-surface tech-reticle border border-white/10 rounded-xl">
        <div className="grid lg:grid-cols-12 items-stretch">
          <div className="lg:col-span-7 p-5 sm:p-6 flex flex-col justify-between gap-4 relative z-10">
            <div className="space-y-2">
              <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#FFD000]">
                <Eye className="w-4 h-4 text-[#FFD000]" />
                <span>Fluxo Óptico Integrado · Montagem Própria</span>
              </div>
              <h2 className="font-display text-lg sm:text-xl font-bold text-white">
                Do exame de vista à entrega dos óculos sem caderno
              </h2>
              <p className="text-xs sm:text-sm text-slate-400 max-w-xl">
                Registre esférico, cilíndrico, eixo TABO, DNP e altura em segundos, acompanhe a bancada de montagem e envie lembretes anuais de revisão e aniversário.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-4 pt-3 border-t border-white/10 text-xs">
              <button
                type="button"
                onClick={onOpenNewOS}
                className="inline-flex items-center gap-1.5 font-semibold text-[#FFD000] hover:text-[#FFE45E] cursor-pointer"
              >
                <Glasses className="w-4 h-4" />
                <span>Lançar receita + OS</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('clientes')}
                className="inline-flex items-center gap-1.5 font-medium text-slate-300 hover:text-white cursor-pointer"
              >
                <span>Fichas de clientes ({customers.length})</span>
              </button>
              <button
                type="button"
                onClick={() => onNavigate('estoque')}
                className="inline-flex items-center gap-1.5 font-medium text-slate-300 hover:text-white cursor-pointer"
              >
                <span>Vitrine &amp; Etiquetas ({scopedProducts.length})</span>
              </button>
            </div>
          </div>

          <div className="lg:col-span-5 relative min-h-[160px] lg:min-h-[190px] bg-[#08090C] border-t lg:border-t-0 lg:border-l border-white/10">
            {!heroError ? (
              <img
                src="/src/assets/images/optical_atelier_hero_1797452198790.jpg"
                alt="Bancada e vitrine da ótica com armações e lentes de precisão"
                referrerPolicy="no-referrer"
                onError={() => setHeroError(true)}
                className="absolute inset-0 w-full h-full object-cover opacity-80"
              />
            ) : (
              <div className="absolute inset-0 flex items-center justify-center bg-[#0B0D11]">
                <Glasses className="w-12 h-12 text-[#FFD000]/40" />
              </div>
            )}
            <div className="absolute inset-0 bg-gradient-to-t from-[#090B0E]/90 via-[#090B0E]/35 to-transparent" />
            <div className="relative z-10 h-full p-4 flex items-end justify-between text-xs font-mono text-white tabular-nums">
              <span>{openOrders.length} OS em bancada</span>
              <span className="text-[#FFD000] font-semibold">{readyOrders.length} prontos</span>
            </div>
          </div>
        </div>
      </section>

      {/* KPIs Obsidian & Ouro Ideal */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="tech-surface tech-reticle border border-white/10 rounded-xl p-5 ideal-card-pop">
          <p className="text-xs font-medium text-slate-400">Vendas registradas</p>
          <p className="mt-2 font-mono text-2xl font-bold text-[#FFD000] tabular-nums">
            {formatBRL(totalRevenue)}
          </p>
          <p className="mt-1.5 text-xs text-slate-400 tabular-nums">
            {scopedSales.length} {scopedSales.length === 1 ? 'venda' : 'vendas'} · Ticket{' '}
            {formatBRL(avgTicket)}
          </p>
        </div>

        <div className="tech-surface border border-white/10 rounded-xl p-5 ideal-card-pop">
          <p className="text-xs font-medium text-slate-400">OS em andamento</p>
          <p className="mt-2 font-mono text-2xl font-bold text-white tabular-nums">
            {openOrders.length}
          </p>
          <p className="mt-1.5 text-xs text-slate-400 tabular-nums">
            {scopedOrders.filter((o) => o.status === 'montagem').length} em montagem ·{' '}
            {scopedOrders.filter((o) => o.status === 'aprovado' || o.status === 'orcamento').length} aguardando
          </p>
        </div>

        <div className="tech-surface border border-white/10 rounded-xl p-5 ideal-card-pop">
          <p className="text-xs font-medium text-slate-400">Prontos para retirada</p>
          <p className="mt-2 font-mono text-2xl font-bold text-emerald-400 tabular-nums">
            {readyOrders.length}
          </p>
          <p className="mt-1.5 text-xs text-slate-400 tabular-nums">
            {birthdayCandidates.length} aniversariantes · {formatBRL(openReceivables)} a receber
          </p>
        </div>

        <div className="tech-surface border border-white/10 rounded-xl p-5 ideal-card-pop">
          <p className="text-xs font-medium text-slate-400">Estoque baixo / alertas</p>
          <p
            className={`mt-2 font-mono text-2xl font-bold tabular-nums ${
              lowStockProducts.length > 0 || overdueInstallments.length > 0
                ? 'text-amber-300'
                : 'text-white'
            }`}
          >
            {lowStockProducts.length}
          </p>
          <p className="mt-1.5 text-xs text-slate-400 tabular-nums">
            {overdueInstallments.length} parcelas vencidas · {renewalCandidates.length} revisões anuais
          </p>
        </div>
      </div>

      {/* Desempenho Semanal (Curva Dourada) + Fluxo de OS + Alertas */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Desempenho Semanal + Fluxo OS */}
        <div className="lg:col-span-8 space-y-6">
          <div className="tech-surface tech-reticle border border-white/10 rounded-xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <TrendingUp className="w-4 h-4 text-[#FFD000]" />
                <div>
                  <h2 className="font-display text-base font-semibold text-white">
                    Desempenho Semanal de Vendas
                  </h2>
                  <p className="text-xs text-slate-400">
                    Faturamento dos últimos 7 dias em tempo real
                  </p>
                </div>
              </div>
              <span className="font-mono text-xs font-semibold text-[#FFD000] tabular-nums">
                {formatBRL(weeklyTrend.reduce((acc, b) => acc + b.total, 0))} na semana
              </span>
            </div>

            <div className="tech-dot-matrix border border-white/10 rounded-lg p-3">
              <svg viewBox={`0 0 ${chartW} ${chartH}`} className="w-full h-36">
                <defs>
                  <linearGradient id="dashGoldArea" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="rgba(255, 208, 0, 0.34)" />
                    <stop offset="100%" stopColor="rgba(255, 208, 0, 0.02)" />
                  </linearGradient>
                </defs>
                {[0.25, 0.5, 0.75, 1].map((r) => {
                  const y = padTop + plotH - r * plotH;
                  return (
                    <line
                      key={r}
                      x1={padX}
                      y1={y}
                      x2={chartW - padX}
                      y2={y}
                      stroke="rgba(148, 163, 184, 0.14)"
                      strokeDasharray="3 3"
                    />
                  );
                })}
                {areaPath && <polygon fill="url(#dashGoldArea)" points={areaPath} />}
                {linePath && (
                  <polyline
                    fill="none"
                    stroke="#FFD000"
                    strokeWidth="2.5"
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    points={linePath}
                  />
                )}
                {chartCoords.map((pt) => (
                  <g key={pt.iso}>
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={pt.total > 0 ? 4 : 2.5}
                      fill={pt.total > 0 ? '#FFE45E' : '#475569'}
                      stroke="#090B0E"
                      strokeWidth="1.5"
                    />
                    <text
                      x={pt.x}
                      y={chartH - 6}
                      textAnchor="middle"
                      className="fill-slate-400 font-mono"
                      fontSize="10"
                    >
                      {pt.label}
                    </text>
                  </g>
                ))}
              </svg>
            </div>
          </div>

          <div className="tech-surface border border-white/10 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-display text-base font-semibold text-white">
                  Fluxo de Ordens de Serviço
                </h2>
                <p className="text-xs text-slate-400">
                  Acompanhamento de pedidos do orçamento e montagem própria até a entrega
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('os')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#FFD000] hover:text-[#FFE45E] cursor-pointer whitespace-nowrap"
              >
                <span>Ver quadro completo</span>
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="divide-y divide-white/10">
              {OS_STATUS_ORDER.map((status) => {
                const count = scopedOrders.filter((o) => o.status === status).length;
                const pct =
                  scopedOrders.length > 0 ? Math.round((count / scopedOrders.length) * 100) : 0;
                return (
                  <div key={status} className="py-2.5 flex items-center gap-4">
                    <span className="w-36 text-sm text-slate-300 shrink-0">
                      {OS_STATUS_LABELS[status]}
                    </span>
                    <div className="flex-1 h-2.5 tech-inset border border-white/10 rounded-sm overflow-hidden">
                      <div
                        className={`h-full transition-all ${
                          status === 'pronto'
                            ? 'bg-emerald-500'
                            : status === 'entregue'
                            ? 'bg-slate-500'
                            : 'bg-[#FFD000] tech-bar-pattern'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <span className="w-10 text-right font-mono text-sm font-semibold text-white tabular-nums">
                      {count}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Lembretes WhatsApp */}
        <div className="lg:col-span-4 tech-surface border border-white/10 rounded-xl p-5 space-y-4">
          <h2 className="font-display text-base font-semibold text-white">
            Lembretes WhatsApp e Alertas
          </h2>

          <div className="divide-y divide-white/10 text-sm">
            <button
              type="button"
              onClick={() => onNavigate('cobrancas')}
              className="w-full py-3 flex items-start justify-between gap-3 text-left hover:bg-white/[0.04] rounded-lg px-2 transition-colors cursor-pointer"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-rose-400 mt-0.5 shrink-0" />
                <div>
                  <p className="font-medium text-white">Cobranças programadas</p>
                  <p className="text-xs text-slate-400">
                    Parcelas vencidas e disparos agendados no WhatsApp
                  </p>
                </div>
              </div>
              <span className="font-mono text-xs font-semibold text-rose-400 tabular-nums">
                {overdueInstallments.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('clientes')}
              className="w-full py-3 flex items-start justify-between gap-3 text-left hover:bg-white/[0.04] rounded-lg px-2 transition-colors cursor-pointer"
            >
              <div className="flex items-start gap-2.5">
                <MessageCircle className="w-4 h-4 text-emerald-400 mt-0.5 shrink-0" />
                <div>
                  <p className="font-medium text-white">Aniversariantes do mês</p>
                  <p className="text-xs text-slate-400">
                    Enviar mensagem de parabéns no WhatsApp
                  </p>
                </div>
              </div>
              <span className="font-mono text-xs font-semibold text-emerald-400 tabular-nums">
                {birthdayCandidates.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('clientes')}
              className="w-full py-3 flex items-start justify-between gap-3 text-left hover:bg-white/[0.04] rounded-lg px-2 transition-colors cursor-pointer"
            >
              <div className="flex items-start gap-2.5">
                <CalendarClock className="w-4 h-4 text-[#FFD000] mt-0.5 shrink-0" />
                <div>
                  <p className="font-medium text-white">Revisão anual de vista</p>
                  <p className="text-xs text-slate-400">
                    Clientes com receita com 12 meses ou mais
                  </p>
                </div>
              </div>
              <span className="font-mono text-xs font-semibold text-[#FFD000] tabular-nums">
                {renewalCandidates.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('estoque')}
              className="w-full py-3 flex items-start justify-between gap-3 text-left hover:bg-white/[0.04] rounded-lg px-2 transition-colors cursor-pointer"
            >
              <div className="flex items-start gap-2.5">
                <PackageOpen className="w-4 h-4 text-amber-300 mt-0.5 shrink-0" />
                <div>
                  <p className="font-medium text-white">Reposição de estoque</p>
                  <p className="text-xs text-slate-400">
                    Itens iguais ou abaixo do estoque mínimo
                  </p>
                </div>
              </div>
              <span className="font-mono text-xs font-semibold text-amber-300 tabular-nums">
                {lowStockProducts.length}
              </span>
            </button>
          </div>
        </div>
      </div>

      {/* Últimas Vendas e OS Recentes */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="tech-surface border border-white/10 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-white">
              Ordens de Serviço Recentes
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('os')}
              className="text-xs font-semibold text-[#FFD000] hover:text-[#FFE45E] cursor-pointer"
            >
              Gerenciar OS
            </button>
          </div>
          {scopedOrders.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              <ClipboardList className="w-8 h-8 text-slate-600 mx-auto" />
              <p className="text-sm text-slate-400">Nenhuma ordem de serviço cadastrada.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="tech-thead border-b border-white/10 text-xs text-slate-400">
                  <tr>
                    <th className="text-left font-semibold px-4 py-2.5">OS</th>
                    <th className="text-left font-semibold px-4 py-2.5">Cliente</th>
                    <th className="text-left font-semibold px-4 py-2.5">Etapa</th>
                    <th className="text-right font-semibold px-4 py-2.5">Entrega</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {scopedOrders.slice(0, 5).map((order) => (
                    <tr key={order.id} className="hover:bg-white/[0.04]">
                      <td className="px-4 py-2.5 font-mono text-xs font-semibold text-[#FFD000] tabular-nums">
                        {order.orderNumber}
                      </td>
                      <td className="px-4 py-2.5 text-slate-200 truncate max-w-[160px]">
                        {order.customerName}
                      </td>
                      <td className="px-4 py-2.5 text-xs font-medium text-slate-300">
                        {OS_STATUS_LABELS[order.status]}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs text-slate-400 tabular-nums">
                        {formatDateBR(order.dueDate)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="tech-surface border border-white/10 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-white">
              Últimas Vendas no Caixa
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('financeiro')}
              className="text-xs font-semibold text-[#FFD000] hover:text-[#FFE45E] cursor-pointer"
            >
              Ver financeiro
            </button>
          </div>
          {scopedSales.length === 0 ? (
            <div className="p-8 text-center space-y-2">
              <p className="text-sm text-slate-400">Nenhuma venda registrada ainda.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="tech-thead border-b border-white/10 text-xs text-slate-400">
                  <tr>
                    <th className="text-left font-semibold px-4 py-2.5">Venda</th>
                    <th className="text-left font-semibold px-4 py-2.5">Cliente</th>
                    <th className="text-left font-semibold px-4 py-2.5">Pagamento</th>
                    <th className="text-right font-semibold px-4 py-2.5">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {scopedSales.slice(0, 5).map((sale) => (
                    <tr key={sale.id} className="hover:bg-white/[0.04]">
                      <td className="px-4 py-2.5 font-mono text-xs font-semibold text-[#FFD000] tabular-nums">
                        {sale.saleNumber}
                      </td>
                      <td className="px-4 py-2.5 text-slate-200 truncate max-w-[160px]">
                        {sale.customerName}
                      </td>
                      <td className="px-4 py-2.5 text-xs text-slate-400">
                        {PAYMENT_LABELS[sale.paymentMethod]}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono text-xs font-semibold text-white tabular-nums">
                        {formatBRL(sale.totalAmount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Vitrine Rápida de Armações e Solares */}
      <section className="tech-surface border border-white/10 rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-white">
              Vitrine Rápida — Armações e Solares
            </h2>
            <p className="text-xs text-slate-400">
              Destaques de atendimento rápido no balcão com código de barras e estoque integrado.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('estoque')}
            className="inline-flex items-center gap-1 text-xs font-semibold text-[#FFD000] hover:text-[#FFE45E] cursor-pointer whitespace-nowrap"
          >
            <span>Abrir vitrine completa</span>
            <ArrowUpRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {showcaseItems.map((item) => (
            <button
              key={item.key}
              type="button"
              onClick={() => onNavigate('estoque')}
              className="group text-left tech-inset border border-white/10 hover:border-[#FFD000]/50 rounded-xl overflow-hidden transition-colors cursor-pointer ideal-card-pop"
            >
              <div className="h-36 bg-[#0B0D11] border-b border-white/10 relative overflow-hidden">
                {!failedImages[item.key] ? (
                  <img
                    src={item.img}
                    alt={item.title}
                    referrerPolicy="no-referrer"
                    onError={() =>
                      setFailedImages((prev) => ({ ...prev, [item.key]: true }))
                    }
                    className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center">
                    <Glasses className="w-8 h-8 text-slate-500" />
                  </div>
                )}
              </div>
              <div className="p-3.5 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-white truncate">{item.title}</p>
                  <p className="text-xs text-slate-400 truncate">
                    {item.subtitle}
                    {typeof item.stock === 'number' ? ` · ${item.stock} un.` : ''}
                  </p>
                </div>
                <span className="font-mono text-sm font-bold text-[#FFD000] tabular-nums shrink-0">
                  {formatBRL(item.price)}
                </span>
              </div>
            </button>
          ))}
        </div>
      </section>
    </div>
  );
};
