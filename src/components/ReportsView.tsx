import React, { useMemo } from 'react';
import { BarChart3, Download, Printer } from 'lucide-react';
import {
  CATEGORY_LABELS,
  Installment,
  OS_STATUS_LABELS,
  OS_STATUS_ORDER,
  PAYMENT_LABELS,
  PaymentMethod,
  Product,
  ProductCategory,
  Sale,
  ServiceOrder,
  Shop,
  formatBRL,
  todayISO,
} from '../types/optical';

interface Props {
  shop: Shop;
  sales: Sale[];
  orders: ServiceOrder[];
  products: Product[];
  installments: Installment[];
  activeStoreId: string;
}

export const ReportsView: React.FC<Props> = ({
  shop,
  sales,
  orders,
  products,
  installments,
  activeStoreId,
}) => {
  const scopedSales = useMemo(
    () =>
      sales.filter(
        (s) =>
          s.status !== 'cancelado' &&
          (activeStoreId === 'all' || s.storeId === activeStoreId)
      ),
    [sales, activeStoreId]
  );

  const scopedOrders = useMemo(
    () =>
      orders.filter((o) => activeStoreId === 'all' || o.storeId === activeStoreId),
    [orders, activeStoreId]
  );

  const scopedProducts = useMemo(
    () =>
      products.filter((p) => activeStoreId === 'all' || p.storeId === activeStoreId),
    [products, activeStoreId]
  );

  const scopedInstallments = useMemo(
    () =>
      installments.filter(
        (i) => activeStoreId === 'all' || i.storeId === activeStoreId
      ),
    [installments, activeStoreId]
  );

  const totalRevenue = scopedSales.reduce((acc, s) => acc + s.totalAmount, 0);
  const totalCommissions = scopedSales.reduce((acc, s) => acc + s.commissionAmount, 0);
  const totalDiscounts = scopedSales.reduce((acc, s) => acc + s.discountAmount, 0);

  const paymentBreakdown = useMemo(() => {
    const keys = Object.keys(PAYMENT_LABELS) as PaymentMethod[];
    return keys
      .map((method) => {
        const list = scopedSales.filter((s) => s.paymentMethod === method);
        const total = list.reduce((acc, s) => acc + s.totalAmount, 0);
        return {
          method,
          label: PAYMENT_LABELS[method],
          count: list.length,
          total,
          pct: totalRevenue > 0 ? Math.round((total / totalRevenue) * 100) : 0,
        };
      })
      .sort((a, b) => b.total - a.total);
  }, [scopedSales, totalRevenue]);

  const inventoryBreakdown = useMemo(() => {
    const cats = Object.keys(CATEGORY_LABELS) as ProductCategory[];
    return cats.map((cat) => {
      const items = scopedProducts.filter((p) => p.category === cat);
      const units = items.reduce((acc, p) => acc + p.stockQty, 0);
      const costVal = items.reduce((acc, p) => acc + p.costPrice * p.stockQty, 0);
      const saleVal = items.reduce((acc, p) => acc + p.salePrice * p.stockQty, 0);
      return {
        cat,
        label: CATEGORY_LABELS[cat],
        skus: items.length,
        units,
        costVal,
        saleVal,
      };
    });
  }, [scopedProducts]);

  const totalStockSaleValue = inventoryBreakdown.reduce((a, b) => a + b.saleVal, 0);
  const totalStockCostValue = inventoryBreakdown.reduce((a, b) => a + b.costVal, 0);

  const ownAssemblyCount = scopedOrders.filter(
    (o) => o.assemblyType === 'montagem_propria'
  ).length;
  const externalLabCount = scopedOrders.filter(
    (o) => o.assemblyType === 'lab_externo'
  ).length;

  const today = todayISO();
  const overdueTotal = scopedInstallments
    .filter((i) => i.status !== 'pago' && i.dueDate < today)
    .reduce((acc, i) => acc + i.amount, 0);
  const openFutureTotal = scopedInstallments
    .filter((i) => i.status !== 'pago' && i.dueDate >= today)
    .reduce((acc, i) => acc + i.amount, 0);
  const paidInstallmentsTotal = scopedInstallments
    .filter((i) => i.status === 'pago')
    .reduce((acc, i) => acc + i.amount, 0);

  const exportReportCSV = () => {
    const lines = [
      `Relatorio Gerencial;${shop.name};${todayISO()}`,
      `Faturamento Bruto;${totalRevenue.toFixed(2)}`,
      `Comissoes Totais;${totalCommissions.toFixed(2)}`,
      `Descontos Concedidos;${totalDiscounts.toFixed(2)}`,
      '',
      'Forma de Pagamento;Qtd Vendas;Total (R$);Participacao (%)',
      ...paymentBreakdown.map((p) => `${p.label};${p.count};${p.total.toFixed(2)};${p.pct}%`),
      '',
      'Categoria Estoque;SKUs;Unidades;Valor Custo (R$);Valor Venda (R$)',
      ...inventoryBreakdown.map(
        (c) => `${c.label};${c.skus};${c.units};${c.costVal.toFixed(2)};${c.saleVal.toFixed(2)}`
      ),
    ];
    const blob = new Blob(['\uFEFF' + lines.join('\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `relatorio-${todayISO()}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6 ideal-pop">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 no-print">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#090B0E]">
            Relatórios Gerenciais
          </h1>
          <p className="text-sm text-slate-500">
            Indicadores consolidados de vendas, formas de pagamento, oficina e valorização de estoque.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={exportReportCSV}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer ideal-pill-pop"
          >
            <Download className="w-3.5 h-3.5 text-amber-600" />
            <span>Exportar CSV</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold tech-btn-gold rounded-lg cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Imprimir Relatório</span>
          </button>
        </div>
      </div>

      {/* KPIs Resumo */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="tech-surface tech-reticle border border-slate-200 rounded-xl p-5 ideal-card-pop">
          <p className="text-xs text-slate-500">Receita de vendas</p>
          <p className="mt-2 font-mono text-2xl font-bold text-amber-700 tabular-nums">
            {formatBRL(totalRevenue)}
          </p>
          <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
            {scopedSales.length} vendas · Descontos {formatBRL(totalDiscounts)}
          </p>
        </div>

        <div className="tech-surface border border-slate-200 rounded-xl p-5 ideal-card-pop">
          <p className="text-xs text-slate-500">Comissões apuradas</p>
          <p className="mt-2 font-mono text-2xl font-bold text-[#090B0E] tabular-nums">
            {formatBRL(totalCommissions)}
          </p>
          <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
            {totalRevenue > 0
              ? `${((totalCommissions / totalRevenue) * 100).toFixed(1)}% da receita`
              : '0,0% da receita'}
          </p>
        </div>

        <div className="tech-surface border border-slate-200 rounded-xl p-5 ideal-card-pop">
          <p className="text-xs text-slate-500">Produção na oficina</p>
          <p className="mt-2 font-mono text-2xl font-bold text-[#090B0E] tabular-nums">
            {ownAssemblyCount} / {scopedOrders.length}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Montagem própria · {externalLabCount} lab externo
          </p>
        </div>

        <div className="tech-surface border border-slate-200 rounded-xl p-5 ideal-card-pop">
          <p className="text-xs text-slate-500">Potencial do estoque</p>
          <p className="mt-2 font-mono text-2xl font-bold text-emerald-600 tabular-nums">
            {formatBRL(totalStockSaleValue)}
          </p>
          <p className="mt-1 text-xs text-slate-500 font-mono tabular-nums">
            Custo: {formatBRL(totalStockCostValue)}
          </p>
        </div>
      </div>

      {/* Receita por Forma de Pagamento + Saúde do Crediário */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 tech-surface border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
            <BarChart3 className="w-4 h-4 text-amber-600" />
            <h2 className="font-display text-base font-semibold text-[#090B0E]">
              Vendas por Forma de Pagamento
            </h2>
          </div>

          <div className="space-y-3">
            {paymentBreakdown.map((item) => (
              <div key={item.method} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-700">
                    {item.label}{' '}
                    <span className="text-slate-500 font-mono tabular-nums">
                      ({item.count}x)
                    </span>
                  </span>
                  <span className="font-mono font-semibold text-amber-700 tabular-nums">
                    {formatBRL(item.total)} ({item.pct}%)
                  </span>
                </div>
                <div className="h-2.5 bg-slate-100 border border-slate-200 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-[#FFD000] rounded-full"
                    style={{ width: `${item.pct}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-5 tech-surface border border-slate-200 rounded-xl p-5 space-y-4">
          <h2 className="font-display text-base font-semibold text-[#090B0E] border-b border-slate-200 pb-3">
            Resumo do Crediário e Etapas O.S.
          </h2>

          <div className="space-y-2.5 text-xs">
            <div className="tech-inset border border-slate-200 rounded-lg p-3 flex justify-between">
              <span className="text-slate-700">Parcelas já recebidas</span>
              <span className="font-mono font-semibold text-emerald-700 tabular-nums">
                {formatBRL(paidInstallmentsTotal)}
              </span>
            </div>
            <div className="tech-inset border border-slate-200 rounded-lg p-3 flex justify-between">
              <span className="text-slate-700">Parcelas a vencer</span>
              <span className="font-mono font-semibold text-amber-700 tabular-nums">
                {formatBRL(openFutureTotal)}
              </span>
            </div>
            <div className="tech-inset border border-slate-200 rounded-lg p-3 flex justify-between">
              <span className="text-slate-700">Parcelas vencidas (em atraso)</span>
              <span className="font-mono font-semibold text-rose-600 tabular-nums">
                {formatBRL(overdueTotal)}
              </span>
            </div>
          </div>

          <div className="pt-2 border-t border-slate-200 space-y-1.5">
            <p className="text-xs font-medium text-slate-700 mb-2">
              Distribuição atual das O.S.
            </p>
            <div className="grid grid-cols-2 gap-1.5 text-xs">
              {OS_STATUS_ORDER.map((st) => (
                <div
                  key={st}
                  className="tech-inset border border-slate-200 rounded px-2.5 py-1.5 flex items-center justify-between"
                >
                  <span className="text-slate-600 truncate">{OS_STATUS_LABELS[st]}</span>
                  <span className="font-mono font-semibold text-[#090B0E] tabular-nums">
                    {scopedOrders.filter((o) => o.status === st).length}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Estoque por Categoria */}
      <div className="tech-surface border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200">
          <h2 className="font-display text-base font-semibold text-[#090B0E]">
            Posição Financeira do Estoque por Categoria
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="tech-thead border-b border-slate-200 text-xs text-slate-500">
              <tr>
                <th className="text-left font-medium px-4 py-2.5">Categoria</th>
                <th className="text-right font-medium px-4 py-2.5">SKUs</th>
                <th className="text-right font-medium px-4 py-2.5">Unidades</th>
                <th className="text-right font-medium px-4 py-2.5">Custo Total</th>
                <th className="text-right font-medium px-4 py-2.5">Venda Potencial</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {inventoryBreakdown.map((row) => (
                <tr key={row.cat} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5 font-medium text-slate-900">{row.label}</td>
                  <td className="px-4 py-2.5 text-right font-mono text-xs text-slate-600 tabular-nums">
                    {row.skus}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono text-xs text-slate-600 tabular-nums">
                    {row.units}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono text-xs text-slate-500 tabular-nums">
                    {formatBRL(row.costVal)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono text-xs font-semibold text-amber-700 tabular-nums">
                    {formatBRL(row.saleVal)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
