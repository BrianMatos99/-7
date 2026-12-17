import React, { useMemo, useRef, useState } from 'react';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Download,
  Printer,
  Sparkles,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { triggerSmartPrint } from '../lib/printHelper';
import { useToast } from '../lib/toast';
import {
  CashRegisterSession,
  Installment,
  OS_STATUS_LABELS,
  PAYMENT_LABELS,
  PayableBill,
  PaymentMethod,
  Product,
  Sale,
  ServiceOrder,
  Shop,
  StoreUnit,
  addDaysToISO,
  formatBRL,
  formatDateBR,
  getTimestampISODate,
  todayISO,
} from '../types/optical';

interface Props {
  shop: Shop;
  stores: StoreUnit[];
  orders: ServiceOrder[];
  sales: Sale[];
  installments: Installment[];
  payables: PayableBill[];
  cashRegisters: CashRegisterSession[];
  products: Product[];
  activeStoreId: string;
  onAskGemini?: (prompt: string) => void;
}

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '').replace(/\r?\n/g, ' ');
  return `"${str.replace(/"/g, '""')}"`;
}

function downloadCsv(filename: string, headers: string[], rows: unknown[][]) {
  const headerLine = headers.map(escapeCsvCell).join(';');
  const bodyLines = rows.map((row) => row.map(escapeCsvCell).join(';'));
  const csv = `\uFEFF${[headerLine, ...bodyLines].join('\n')}`;
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

function getSaleTimestampTime(sale: Sale): string {
  const ts = sale.createdAt as unknown as { toDate?: () => Date; seconds?: number } | undefined;
  let dt: Date | null = null;
  if (ts && typeof ts.toDate === 'function') dt = ts.toDate();
  else if (ts && typeof ts.seconds === 'number') dt = new Date(ts.seconds * 1000);
  if (!dt || Number.isNaN(dt.getTime())) return '—';
  return `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
}

export const ManagerDailyReportsPanel: React.FC<Props> = ({
  shop,
  stores,
  orders,
  sales,
  installments,
  payables,
  cashRegisters,
  products,
  activeStoreId,
  onAskGemini,
}) => {
  const { notify } = useToast();
  const today = todayISO();
  const [reportDate, setReportDate] = useState<string>(today);
  const sheetRef = useRef<HTMLDivElement>(null);

  const prevDate = useMemo(() => addDaysToISO(reportDate, -1), [reportDate]);
  const storeName =
    activeStoreId === 'all'
      ? `Todas as unidades (${stores.length})`
      : stores.find((s) => s.id === activeStoreId)?.name || shop.name;

  const filterByStore = <T extends { storeId: string }>(list: T[]) =>
    activeStoreId === 'all' ? list : list.filter((i) => i.storeId === activeStoreId);

  const dailyData = useMemo(() => {
    const scopedSales = filterByStore(sales).filter((s) => s.status !== 'cancelado');
    const scopedOrders = filterByStore(orders);
    const scopedInstallments = filterByStore(installments);
    const scopedPayables = filterByStore(payables);
    const scopedRegisters = filterByStore(cashRegisters);

    const salesOfDay = scopedSales.filter(
      (s) => getTimestampISODate(s.createdAt) === reportDate
    );
    const salesPrevDay = scopedSales.filter(
      (s) => getTimestampISODate(s.createdAt) === prevDate
    );

    const revenueDay = salesOfDay.reduce((acc, s) => acc + s.totalAmount, 0);
    const revenuePrevDay = salesPrevDay.reduce((acc, s) => acc + s.totalAmount, 0);
    const avgTicketDay = salesOfDay.length > 0 ? revenueDay / salesOfDay.length : 0;
    const discountsDay = salesOfDay.reduce((acc, s) => acc + (s.discountAmount || 0), 0);
    const commissionsDay = salesOfDay.reduce((acc, s) => acc + (s.commissionAmount || 0), 0);

    const paidInstallmentsDay = scopedInstallments.filter(
      (i) => i.status === 'pago' && i.paidDate === reportDate
    );
    const installmentsReceivedDay = paidInstallmentsDay.reduce((acc, i) => acc + i.amount, 0);

    const ordersCreatedDay = scopedOrders.filter(
      (o) => o.status !== 'cancelado' && getTimestampISODate(o.createdAt) === reportDate
    );
    const ordersDeliveredDay = scopedOrders.filter(
      (o) => o.status === 'entregue' && getTimestampISODate(o.updatedAt) === reportDate
    );
    const unrecordedDepositsDay = ordersCreatedDay
      .filter((o) => !o.paymentRecorded && (o.depositAmount || 0) > 0)
      .reduce((acc, o) => acc + (o.depositAmount || 0), 0);

    const payablesPaidDay = scopedPayables.filter(
      (p) => p.status === 'pago' && p.paidDate === reportDate
    );
    const expensesPaidDay = payablesPaidDay.reduce((acc, p) => acc + p.amount, 0);

    const productCostMap = new Map(products.map((p) => [p.id, p.costPrice || 0]));
    const estimatedCmvDay = ordersCreatedDay
      .filter((o) => o.status !== 'orcamento' && o.frameProductId)
      .reduce((acc, o) => acc + (productCostMap.get(o.frameProductId!) || 0), 0);

    const grossCashInDay =
      salesOfDay
        .filter((s) => s.status === 'pago')
        .reduce((acc, s) => acc + s.totalAmount, 0) +
      installmentsReceivedDay +
      unrecordedDepositsDay;

    const netDayResult =
      revenueDay + installmentsReceivedDay - commissionsDay - expensesPaidDay - estimatedCmvDay;

    const paymentRows = (Object.keys(PAYMENT_LABELS) as PaymentMethod[])
      .map((method) => {
        const list = salesOfDay.filter((s) => s.paymentMethod === method);
        return {
          method,
          label: PAYMENT_LABELS[method],
          count: list.length,
          total: list.reduce((acc, s) => acc + s.totalAmount, 0),
        };
      })
      .filter((r) => r.count > 0)
      .sort((a, b) => b.total - a.total);

    const sellerMap = new Map<
      string,
      { name: string; count: number; revenue: number; commission: number }
    >();
    for (const s of salesOfDay) {
      const key = s.sellerId || s.sellerName || 'balcao';
      const cur = sellerMap.get(key) || {
        name: s.sellerName || 'Balcão',
        count: 0,
        revenue: 0,
        commission: 0,
      };
      cur.count += 1;
      cur.revenue += s.totalAmount;
      cur.commission += s.commissionAmount || 0;
      sellerMap.set(key, cur);
    }
    const sellerRows = Array.from(sellerMap.values()).sort((a, b) => b.revenue - a.revenue);

    const registersOfDay = scopedRegisters.filter(
      (r) =>
        r.openedAtISO.startsWith(reportDate) ||
        (r.closedAtISO && r.closedAtISO.startsWith(reportDate))
    );

    const revenueDeltaPct =
      revenuePrevDay > 0
        ? Math.round(((revenueDay - revenuePrevDay) / revenuePrevDay) * 100)
        : null;

    return {
      salesOfDay,
      revenueDay,
      revenuePrevDay,
      revenueDeltaPct,
      avgTicketDay,
      discountsDay,
      commissionsDay,
      paidInstallmentsDay,
      installmentsReceivedDay,
      ordersCreatedDay,
      ordersDeliveredDay,
      unrecordedDepositsDay,
      expensesPaidDay,
      estimatedCmvDay,
      grossCashInDay,
      netDayResult,
      paymentRows,
      sellerRows,
      registersOfDay,
    };
  }, [
    sales,
    orders,
    installments,
    payables,
    cashRegisters,
    products,
    activeStoreId,
    reportDate,
    prevDate,
  ]);

  const handleExportDailyCsv = () => {
    downloadCsv(
      `ideal-relatorio-diario-${reportDate}.csv`,
      [
        'Data',
        'Venda',
        'Hora',
        'Cliente',
        'Vendedor',
        'Pagamento',
        'Parcelas',
        'Desconto',
        'Total',
        'Comissao',
        'Status',
      ],
      dailyData.salesOfDay.map((s) => [
        formatDateBR(reportDate),
        s.saleNumber,
        getSaleTimestampTime(s),
        s.customerName,
        s.sellerName || 'Balcão',
        PAYMENT_LABELS[s.paymentMethod],
        s.installmentsCount,
        s.discountAmount.toFixed(2),
        s.totalAmount.toFixed(2),
        (s.commissionAmount || 0).toFixed(2),
        s.status,
      ])
    );
    notify(`Relatório diário de ${formatDateBR(reportDate)} exportado em CSV.`, 'success');
  };

  const handleAnalyzeDayWithGemini = () => {
    if (!onAskGemini) return;
    const prompt = [
      `Faça uma análise gerencial objetiva do dia ${formatDateBR(reportDate)} (${storeName}):`,
      `- Faturamento em vendas: ${formatBRL(dailyData.revenueDay)} (${dailyData.salesOfDay.length} vendas, ticket médio ${formatBRL(dailyData.avgTicketDay)})`,
      `- Comparativo dia anterior (${formatDateBR(prevDate)}): ${formatBRL(dailyData.revenuePrevDay)}`,
      `- Recebimentos de carnê no dia: ${formatBRL(dailyData.installmentsReceivedDay)} (${dailyData.paidInstallmentsDay.length} parcelas)`,
      `- Sinais de O.S. sem venda vinculada: ${formatBRL(dailyData.unrecordedDepositsDay)}`,
      `- O.S. abertas no dia: ${dailyData.ordersCreatedDay.length} | Entregues no dia: ${dailyData.ordersDeliveredDay.length}`,
      `- Comissões apuradas: ${formatBRL(dailyData.commissionsDay)} | Descontos concedidos: ${formatBRL(dailyData.discountsDay)}`,
      `- Despesas pagas no dia: ${formatBRL(dailyData.expensesPaidDay)} | Resultado líquido estimado: ${formatBRL(dailyData.netDayResult)}`,
      'Destaque pontos fortes, alertas e 3 ações práticas para o próximo turno.',
    ].join('\n');
    onAskGemini(prompt);
  };

  return (
    <div ref={sheetRef} className="space-y-5">
      {/* Barra de Data e Ações */}
      <div className="tech-surface border border-[#D4AF37]/25 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 no-print">
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-[#F5C451]" />
            <span className="text-xs font-bold uppercase tracking-wider text-white">
              Relatório Diário
            </span>
          </div>

          <div className="flex items-center gap-1 bg-[#050506] border border-[#D4AF37]/25 rounded-lg p-1">
            <button
              type="button"
              onClick={() => setReportDate(addDaysToISO(reportDate, -1))}
              className="p-1.5 text-slate-300 hover:text-white hover:bg-white/[0.06] rounded cursor-pointer"
              title="Dia anterior"
              aria-label="Dia anterior"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <input
              type="date"
              value={reportDate}
              onChange={(e) => e.target.value && setReportDate(e.target.value)}
              aria-label="Data do relatório diário"
              className="bg-transparent text-xs font-mono text-white px-1.5 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setReportDate(addDaysToISO(reportDate, 1))}
              className="p-1.5 text-slate-300 hover:text-white hover:bg-white/[0.06] rounded cursor-pointer"
              title="Próximo dia"
              aria-label="Próximo dia"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setReportDate(today)}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border cursor-pointer whitespace-nowrap ${
                reportDate === today
                  ? 'bg-[#F5C451]/15 border-[#F5C451]/50 text-[#FFF1A8]'
                  : 'bg-white/[0.03] border-white/10 text-slate-300 hover:text-white'
              }`}
            >
              Hoje
            </button>
            <button
              type="button"
              onClick={() => setReportDate(addDaysToISO(today, -1))}
              className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border cursor-pointer whitespace-nowrap ${
                reportDate === addDaysToISO(today, -1)
                  ? 'bg-[#F5C451]/15 border-[#F5C451]/50 text-[#FFF1A8]'
                  : 'bg-white/[0.03] border-white/10 text-slate-300 hover:text-white'
              }`}
            >
              Ontem
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onAskGemini && (
            <button
              type="button"
              onClick={handleAnalyzeDayWithGemini}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#FFF1A8] bg-[#F5C451]/12 border border-[#D4AF37]/45 rounded-lg hover:bg-[#F5C451]/22 cursor-pointer whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#F5C451]" />
              <span>Analisar Dia com Gemini</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleExportDailyCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-white/[0.04] border border-white/15 rounded-lg hover:border-[#F5C451]/50 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-[#F5C451]" />
            <span>CSV do Dia</span>
          </button>
          <button
            type="button"
            onClick={() =>
              triggerSmartPrint({
                element: sheetRef.current,
                title: `Relatório Diário ${formatDateBR(reportDate)} — ${shop.name}`,
                filenameBase: `relatorio-diario-${reportDate}`,
                onNotify: notify,
              })
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold tech-btn-gold rounded-lg cursor-pointer whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Imprimir Fechamento</span>
          </button>
        </div>
      </div>

      {/* Cabeçalho visível na impressão */}
      <div className="hidden print:block border-b border-slate-300 pb-3 mb-3">
        <h2 className="text-lg font-bold">
          {shop.name} — Fechamento Diário ({formatDateBR(reportDate)})
        </h2>
        <p className="text-xs text-slate-600">Unidade: {storeName}</p>
      </div>

      {/* KPIs do Dia */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="tech-surface gold-rim border rounded-xl p-5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Faturamento do Dia
          </p>
          <p className="mt-2 font-display text-2xl font-bold gold-foil-text tabular-nums">
            {formatBRL(dailyData.revenueDay)}
          </p>
          <p className="mt-1 text-xs text-slate-400 tabular-nums">
            {dailyData.salesOfDay.length} venda(s) · Ticket {formatBRL(dailyData.avgTicketDay)}
            {dailyData.revenueDeltaPct !== null && (
              <span
                className={`ml-1.5 font-mono ${
                  dailyData.revenueDeltaPct >= 0 ? 'text-emerald-300' : 'text-rose-300'
                }`}
              >
                ({dailyData.revenueDeltaPct >= 0 ? '+' : ''}
                {dailyData.revenueDeltaPct}% vs ontem)
              </span>
            )}
          </p>
        </div>

        <div className="tech-surface border border-emerald-500/25 rounded-xl p-5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Caixa Realizado no Dia
          </p>
          <p className="mt-2 font-display text-2xl font-bold text-emerald-300 tabular-nums">
            {formatBRL(dailyData.grossCashInDay)}
          </p>
          <p className="mt-1 text-xs text-slate-400 tabular-nums">
            Carnês: {formatBRL(dailyData.installmentsReceivedDay)} ({dailyData.paidInstallmentsDay.length}x)
            {dailyData.unrecordedDepositsDay > 0
              ? ` · Sinais O.S.: ${formatBRL(dailyData.unrecordedDepositsDay)}`
              : ''}
          </p>
        </div>

        <div className="tech-surface border border-white/10 rounded-xl p-5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Ordens de Serviço no Dia
          </p>
          <p className="mt-2 font-display text-2xl font-bold text-white tabular-nums">
            {dailyData.ordersCreatedDay.length} abertas · {dailyData.ordersDeliveredDay.length} entregues
          </p>
          <p className="mt-1 text-xs text-slate-400 tabular-nums">
            Total em O.S. abertas:{' '}
            {formatBRL(dailyData.ordersCreatedDay.reduce((a, o) => a + o.totalAmount, 0))}
          </p>
        </div>

        <div className="tech-surface border border-white/10 rounded-xl p-5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Comissões &amp; Resultado Est.
          </p>
          <p
            className={`mt-2 font-display text-2xl font-bold tabular-nums ${
              dailyData.netDayResult >= 0 ? 'text-white' : 'text-rose-300'
            }`}
          >
            {formatBRL(dailyData.netDayResult)}
          </p>
          <p className="mt-1 text-xs text-slate-400 tabular-nums">
            Comissões: {formatBRL(dailyData.commissionsDay)} · Descontos:{' '}
            {formatBRL(dailyData.discountsDay)}
          </p>
        </div>
      </div>

      {/* Formas de Pagamento + Vendedores do Dia */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-6 tech-surface border border-white/10 rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Wallet className="w-4 h-4 text-[#F5C451]" />
            <h2 className="text-xs font-bold uppercase tracking-wider text-white">
              Meios de Pagamento em {formatDateBR(reportDate)}
            </h2>
          </div>

          {dailyData.paymentRows.length === 0 ? (
            <p className="text-sm text-slate-400 py-4">
              Nenhuma venda registrada nesta data.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-slate-400">
                    <th className="text-left py-2 pr-3">Pagamento</th>
                    <th className="text-right py-2 px-3">Qtd.</th>
                    <th className="text-right py-2 pl-3">Volume</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {dailyData.paymentRows.map((row) => (
                    <tr key={row.method}>
                      <td className="py-2 pr-3 font-medium text-white">{row.label}</td>
                      <td className="py-2 px-3 text-right font-mono text-slate-300 tabular-nums">
                        {row.count}
                      </td>
                      <td className="py-2 pl-3 text-right font-mono font-semibold text-[#F5C451] tabular-nums">
                        {formatBRL(row.total)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="lg:col-span-6 tech-surface border border-white/10 rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-[#F5C451]" />
            <h2 className="text-xs font-bold uppercase tracking-wider text-white">
              Desempenho por Vendedor no Dia
            </h2>
          </div>

          {dailyData.sellerRows.length === 0 ? (
            <p className="text-sm text-slate-400 py-4">
              Sem vendas atribuídas a vendedores nesta data.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-slate-400">
                    <th className="text-left py-2 pr-3">Vendedor</th>
                    <th className="text-right py-2 px-3">Vendas</th>
                    <th className="text-right py-2 px-3">Faturado</th>
                    <th className="text-right py-2 pl-3">Comissão</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {dailyData.sellerRows.map((row) => (
                    <tr key={row.name}>
                      <td className="py-2 pr-3 font-medium text-white">{row.name}</td>
                      <td className="py-2 px-3 text-right font-mono text-slate-300 tabular-nums">
                        {row.count}
                      </td>
                      <td className="py-2 px-3 text-right font-mono text-white tabular-nums">
                        {formatBRL(row.revenue)}
                      </td>
                      <td className="py-2 pl-3 text-right font-mono font-semibold text-[#F5C451] tabular-nums">
                        {formatBRL(row.commission)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Sessões de Caixa do Dia */}
      {dailyData.registersOfDay.length > 0 && (
        <div className="tech-surface border border-[#D4AF37]/20 rounded-xl p-5 space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-white">
            Caixas Abertos / Fechados em {formatDateBR(reportDate)}
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-slate-400">
                  <th className="text-left py-2 pr-3">Operador</th>
                  <th className="text-left py-2 px-3">Status</th>
                  <th className="text-right py-2 px-3">Abertura</th>
                  <th className="text-right py-2 px-3">Dinheiro</th>
                  <th className="text-right py-2 px-3">Pix / Cartão</th>
                  <th className="text-right py-2 pl-3">Diferença</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {dailyData.registersOfDay.map((reg) => (
                  <tr key={reg.id}>
                    <td className="py-2 pr-3 font-medium text-white">{reg.operatorName}</td>
                    <td className="py-2 px-3 text-xs">
                      <span className={reg.status === 'aberto' ? 'text-emerald-300' : 'text-slate-300'}>
                        {reg.status === 'aberto' ? 'Aberto' : 'Fechado'}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-right font-mono text-slate-300 tabular-nums">
                      {formatBRL(reg.openingBalance)}
                    </td>
                    <td className="py-2 px-3 text-right font-mono text-white tabular-nums">
                      {formatBRL(reg.cashSalesTotal)}
                    </td>
                    <td className="py-2 px-3 text-right font-mono text-[#F5C451] tabular-nums">
                      {formatBRL(reg.pixCardTotal)}
                    </td>
                    <td
                      className={`py-2 pl-3 text-right font-mono font-semibold tabular-nums ${
                        (reg.differenceAmount || 0) < 0
                          ? 'text-rose-300'
                          : (reg.differenceAmount || 0) > 0
                            ? 'text-emerald-300'
                            : 'text-slate-300'
                      }`}
                    >
                      {reg.status === 'fechado' ? formatBRL(reg.differenceAmount || 0) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Vendas Detalhadas do Dia + O.S. do Dia */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 tech-surface border border-white/10 rounded-xl p-5 space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-white">
            Vendas Registradas em {formatDateBR(reportDate)} ({dailyData.salesOfDay.length})
          </h2>

          {dailyData.salesOfDay.length === 0 ? (
            <p className="text-sm text-slate-400 py-4">
              Nenhuma venda encontrada para {formatDateBR(reportDate)}.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-slate-400">
                    <th className="text-left py-2 pr-2">Hora</th>
                    <th className="text-left py-2 px-2">Venda</th>
                    <th className="text-left py-2 px-2">Cliente</th>
                    <th className="text-left py-2 px-2">Vendedor</th>
                    <th className="text-left py-2 px-2">Meio</th>
                    <th className="text-right py-2 pl-2">Valor</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {dailyData.salesOfDay.map((sale) => (
                    <tr key={sale.id}>
                      <td className="py-2 pr-2 font-mono text-slate-400 tabular-nums whitespace-nowrap">
                        {getSaleTimestampTime(sale)}
                      </td>
                      <td className="py-2 px-2 font-mono text-[#F5C451] font-semibold whitespace-nowrap">
                        {sale.saleNumber}
                      </td>
                      <td className="py-2 px-2 text-white truncate max-w-[140px]">
                        {sale.customerName}
                      </td>
                      <td className="py-2 px-2 text-slate-300 truncate max-w-[110px]">
                        {sale.sellerName || 'Balcão'}
                      </td>
                      <td className="py-2 px-2 text-slate-300 whitespace-nowrap">
                        {PAYMENT_LABELS[sale.paymentMethod]}
                      </td>
                      <td className="py-2 pl-2 text-right font-mono font-semibold text-white tabular-nums whitespace-nowrap">
                        {formatBRL(sale.totalAmount)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 tech-surface border border-white/10 rounded-xl p-5 space-y-3">
          <div className="flex items-center gap-2">
            <ClipboardList className="w-4 h-4 text-[#F5C451]" />
            <h2 className="text-xs font-bold uppercase tracking-wider text-white">
              O.S. Abertas no Dia ({dailyData.ordersCreatedDay.length})
            </h2>
          </div>

          {dailyData.ordersCreatedDay.length === 0 ? (
            <p className="text-sm text-slate-400 py-4">
              Nenhuma O.S. aberta em {formatDateBR(reportDate)}.
            </p>
          ) : (
            <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
              {dailyData.ordersCreatedDay.map((order) => (
                <div
                  key={order.id}
                  className="p-3 rounded-lg tech-inset border border-white/10 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-semibold text-white truncate">
                      <span className="font-mono text-[#F5C451]">{order.orderNumber}</span> ·{' '}
                      {order.customerName}
                    </p>
                    <p className="text-[11px] text-slate-400 truncate mt-0.5">
                      {OS_STATUS_LABELS[order.status]} · {order.frameDescription}
                    </p>
                  </div>
                  <span className="font-mono font-semibold text-white tabular-nums shrink-0">
                    {formatBRL(order.totalAmount)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
