import React, { useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Percent,
  Printer,
  Save,
  Sparkles,
  Trash2,
  Wallet,
  X,
} from 'lucide-react';
import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db, getFriendlyFirestoreError, logFirestoreError, OperationType } from '../lib/firebase';
import { triggerSmartPrint } from '../lib/printHelper';
import { getOpticalRepository } from '../repositories/localAndPostgresRepositories';
import type { RepositoryMode } from '../repositories/opticalRepository';
import { useToast } from '../lib/toast';
import {
  CommissionBasis,
  CommissionPayout,
  PAYMENT_LABELS,
  Product,
  ROLE_LABELS,
  Sale,
  ServiceOrder,
  Shop,
  StaffMember,
  StoreUnit,
  addDaysToISO,
  currentMonthKey,
  formatBRL,
  formatDateBR,
  getTimestampISODate,
  makeSafeId,
  todayISO,
} from '../types/optical';

interface Props {
  uid: string;
  shop: Shop;
  stores: StoreUnit[];
  staff: StaffMember[];
  sales: Sale[];
  orders: ServiceOrder[];
  products: Product[];
  commissionPayouts: CommissionPayout[];
  activeStoreId: string;
  repoMode: RepositoryMode;
  onAskGemini?: (prompt: string) => void;
}

type PeriodPreset = 'month' | 'today' | 'last30' | 'all' | 'custom';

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

interface SellerSummaryRow {
  key: string;
  staffMember: StaffMember | null;
  staffId: string;
  name: string;
  roleLabel: string;
  storeId: string;
  commissionRate: number;
  salesCount: number;
  revenue: number;
  recordedCommission: number;
  marginCalculatedCommission: number;
  activeCommission: number;
  paidAmount: number;
  pendingPayoutAmount: number;
  balanceDue: number;
}

export const ManagerCommissionsPanel: React.FC<Props> = ({
  uid,
  shop,
  stores,
  staff,
  sales,
  orders,
  products,
  commissionPayouts,
  activeStoreId,
  repoMode,
  onAskGemini,
}) => {
  const { notify } = useToast();
  const today = todayISO();
  const monthStart = `${currentMonthKey()}-01`;
  const sheetRef = useRef<HTMLDivElement>(null);

  const [preset, setPreset] = useState<PeriodPreset>('month');
  const [customStart, setCustomStart] = useState(monthStart);
  const [customEnd, setCustomEnd] = useState(today);
  const [basis, setBasis] = useState<CommissionBasis>('faturamento');
  const [selectedSellerKey, setSelectedSellerKey] = useState<string>('all');
  const [rateDrafts, setRateDrafts] = useState<Record<string, string>>({});
  const [savingRateId, setSavingRateId] = useState<string | null>(null);

  // Modal de fechamento / pagamento
  const [closingTarget, setClosingTarget] = useState<SellerSummaryRow | null>(null);
  const [bonusInput, setBonusInput] = useState('0');
  const [deductionInput, setDeductionInput] = useState('0');
  const [payoutNotes, setPayoutNotes] = useState('');
  const [alsoCreatePayable, setAlsoCreatePayable] = useState(true);
  const [savingPayout, setSavingPayout] = useState(false);

  const { rangeStart, rangeEnd } = useMemo(() => {
    if (preset === 'today') return { rangeStart: today, rangeEnd: today };
    if (preset === 'month') return { rangeStart: monthStart, rangeEnd: today };
    if (preset === 'last30') return { rangeStart: addDaysToISO(today, -29), rangeEnd: today };
    if (preset === 'custom') {
      return {
        rangeStart: customStart || monthStart,
        rangeEnd: customEnd || today,
      };
    }
    return { rangeStart: '2000-01-01', rangeEnd: today };
  }, [preset, today, monthStart, customStart, customEnd]);

  const filterByStore = <T extends { storeId: string }>(list: T[]) =>
    activeStoreId === 'all' ? list : list.filter((i) => i.storeId === activeStoreId);

  const productCostMap = useMemo(
    () => new Map(products.map((p) => [p.id, p.costPrice || 0])),
    [products]
  );

  const orderMap = useMemo(() => new Map(orders.map((o) => [o.id, o])), [orders]);

  const scopedSalesInPeriod = useMemo(() => {
    return filterByStore(sales)
      .filter((s) => s.status !== 'cancelado')
      .filter((s) => {
        if (preset === 'all') return true;
        const iso = getTimestampISODate(s.createdAt);
        if (!iso) return preset === 'month';
        return iso >= rangeStart && iso <= rangeEnd;
      });
  }, [sales, activeStoreId, preset, rangeStart, rangeEnd]);

  const scopedPayouts = useMemo(() => {
    return filterByStore(commissionPayouts).filter((p) => {
      if (preset === 'all') return true;
      return p.periodEnd >= rangeStart && p.periodStart <= rangeEnd;
    });
  }, [commissionPayouts, activeStoreId, preset, rangeStart, rangeEnd]);

  const sellerRows: SellerSummaryRow[] = useMemo(() => {
    const map = new Map<string, SellerSummaryRow>();

    const relevantStaff = staff.filter(
      (m) =>
        (activeStoreId === 'all' || m.storeId === activeStoreId) &&
        (m.role === 'vendedor' || m.role === 'gerente' || m.commissionRate > 0)
    );

    for (const member of relevantStaff) {
      map.set(member.id, {
        key: member.id,
        staffMember: member,
        staffId: member.id,
        name: member.name,
        roleLabel: ROLE_LABELS[member.role],
        storeId: member.storeId,
        commissionRate: member.commissionRate,
        salesCount: 0,
        revenue: 0,
        recordedCommission: 0,
        marginCalculatedCommission: 0,
        activeCommission: 0,
        paidAmount: 0,
        pendingPayoutAmount: 0,
        balanceDue: 0,
      });
    }

    for (const sale of scopedSalesInPeriod) {
      const matchedMember =
        staff.find((m) => m.id === sale.sellerId) ||
        staff.find((m) => m.name === sale.sellerName);
      const key = matchedMember?.id || sale.sellerId || sale.sellerName || 'balcao';

      const existing = map.get(key) || {
        key,
        staffMember: matchedMember || null,
        staffId: matchedMember?.id || sale.sellerId || 'balcao',
        name: matchedMember?.name || sale.sellerName || 'Balcão (Sem vendedor)',
        roleLabel: matchedMember ? ROLE_LABELS[matchedMember.role] : 'Venda direta',
        storeId: matchedMember?.storeId || sale.storeId || stores[0]?.id || 'store_matriz',
        commissionRate: matchedMember?.commissionRate ?? sale.commissionRate ?? 0,
        salesCount: 0,
        revenue: 0,
        recordedCommission: 0,
        marginCalculatedCommission: 0,
        activeCommission: 0,
        paidAmount: 0,
        pendingPayoutAmount: 0,
        balanceDue: 0,
      };

      const linkedOrder = sale.serviceOrderId ? orderMap.get(sale.serviceOrderId) : undefined;
      const estimatedCost =
        linkedOrder?.frameProductId ? productCostMap.get(linkedOrder.frameProductId) || 0 : 0;
      const estimatedMarginBase = Math.max(0, sale.totalAmount - estimatedCost);
      const rate = existing.commissionRate || sale.commissionRate || 0;
      const marginComm = Number(((estimatedMarginBase * rate) / 100).toFixed(2));

      existing.salesCount += 1;
      existing.revenue += sale.totalAmount;
      existing.recordedCommission += sale.commissionAmount || 0;
      existing.marginCalculatedCommission += marginComm;
      map.set(key, existing);
    }

    for (const payout of scopedPayouts) {
      const row = map.get(payout.staffId);
      if (row) {
        if (payout.status === 'pago') {
          row.paidAmount += payout.commissionAmount || payout.netAmount || 0;
        } else {
          row.pendingPayoutAmount += payout.commissionAmount || payout.netAmount || 0;
        }
      }
    }

    return Array.from(map.values())
      .map((row) => {
        const activeCommission =
          basis === 'faturamento' ? row.recordedCommission : row.marginCalculatedCommission;
        const balanceDue = Math.max(0, Number((activeCommission - row.paidAmount).toFixed(2)));
        return {
          ...row,
          activeCommission,
          balanceDue,
        };
      })
      .sort((a, b) => b.revenue - a.revenue || b.activeCommission - a.activeCommission);
  }, [
    staff,
    scopedSalesInPeriod,
    scopedPayouts,
    activeStoreId,
    stores,
    orderMap,
    productCostMap,
    basis,
  ]);

  const totals = useMemo(() => {
    const revenue = sellerRows.reduce((a, r) => a + r.revenue, 0);
    const accrued = sellerRows.reduce((a, r) => a + r.activeCommission, 0);
    const paid = sellerRows.reduce((a, r) => a + r.paidAmount, 0);
    const pending = sellerRows.reduce((a, r) => a + r.balanceDue, 0);
    const avgRate = revenue > 0 ? (accrued / revenue) * 100 : 0;
    return { revenue, accrued, paid, pending, avgRate };
  }, [sellerRows]);

  const drilldownSales = useMemo(() => {
    if (selectedSellerKey === 'all') return scopedSalesInPeriod.slice(0, 40);
    const target = sellerRows.find((r) => r.key === selectedSellerKey);
    if (!target) return [];
    return scopedSalesInPeriod.filter(
      (s) =>
        s.sellerId === target.staffId ||
        (s.sellerName && s.sellerName === target.name) ||
        (!s.sellerId && !s.sellerName && target.key === 'balcao')
    );
  }, [scopedSalesInPeriod, selectedSellerKey, sellerRows]);

  const handleSaveRate = async (row: SellerSummaryRow) => {
    if (!row.staffMember) return;
    const raw = rateDrafts[row.staffMember.id];
    const parsed = raw !== undefined ? Number(raw.replace(',', '.')) : row.commissionRate;
    const nextRate = Math.max(0, Math.min(50, Number.isFinite(parsed) ? parsed : row.commissionRate));
    setSavingRateId(row.staffMember.id);
    try {
      const res = await getOpticalRepository(repoMode).mutateStaff({
        uid,
        shopId: shop.id,
        action: 'update',
        staffId: row.staffMember.id,
        data: { commissionRate: nextRate },
      });
      if (res.ok) {
        notify(`Comissão de ${row.name} ajustada para ${nextRate}%.`, 'success');
      } else {
        notify(res.errorMessage || 'Falha ao atualizar percentual.', 'error');
      }
    } finally {
      setSavingRateId(null);
    }
  };

  const openClosingModal = (row: SellerSummaryRow) => {
    setClosingTarget(row);
    setBonusInput('0');
    setDeductionInput('0');
    setPayoutNotes('');
    setAlsoCreatePayable(true);
  };

  const handleConfirmPayout = async (status: 'pendente' | 'pago') => {
    if (!closingTarget || savingPayout) return;
    const baseCommission = Math.max(0, Number(closingTarget.balanceDue.toFixed(2)));
    const bonus = Math.max(0, Number(bonusInput.replace(',', '.')) || 0);
    const deduction = Math.max(0, Number(deductionInput.replace(',', '.')) || 0);
    const netAmount = Math.max(0, Number((baseCommission + bonus - deduction).toFixed(2)));

    if (netAmount <= 0 && baseCommission <= 0) {
      notify('Informe um saldo de comissão ou bônus maior que zero para fechar.', 'error');
      return;
    }

    const resolvedStoreId =
      activeStoreId !== 'all'
        ? activeStoreId
        : closingTarget.storeId || stores[0]?.id || 'store_matriz';

    setSavingPayout(true);
    const payoutId = makeSafeId('compay');
    try {
      await setDoc(doc(db, 'shops', shop.id, 'commissionPayouts', payoutId), {
        ownerId: uid,
        storeId: resolvedStoreId,
        staffId: closingTarget.staffId.slice(0, 128),
        staffName: closingTarget.name.slice(0, 80),
        periodStart: rangeStart.slice(0, 12),
        periodEnd: rangeEnd.slice(0, 12),
        basis,
        salesCount: closingTarget.salesCount,
        salesTotal: Number(closingTarget.revenue.toFixed(2)),
        commissionRate: closingTarget.commissionRate,
        commissionAmount: baseCommission,
        bonusAmount: Number(bonus.toFixed(2)),
        deductionAmount: Number(deduction.toFixed(2)),
        netAmount,
        status,
        paidDate: status === 'pago' ? today : '',
        notes: payoutNotes.trim().slice(0, 300),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (status === 'pago' && alsoCreatePayable && netAmount > 0) {
        const payableId = makeSafeId('pay');
        await setDoc(doc(db, 'shops', shop.id, 'payables', payableId), {
          ownerId: uid,
          storeId: resolvedStoreId,
          description: `Comissão ${closingTarget.name} (${formatDateBR(rangeStart)} a ${formatDateBR(rangeEnd)})`.slice(0, 120),
          supplierName: closingTarget.name.slice(0, 80),
          category: 'despesa_fixa',
          dueDate: today,
          amount: netAmount,
          status: 'pago',
          paidDate: today,
          notes: `Fechamento automático de comissão (${payoutId})`.slice(0, 300),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      notify(
        status === 'pago'
          ? `Pagamento de ${formatBRL(netAmount)} registrado para ${closingTarget.name}!`
          : `Pré-fechamento de ${formatBRL(netAmount)} salvo como pendente.`,
        'success'
      );
      setClosingTarget(null);
    } catch (error) {
      notify(getFriendlyFirestoreError(error), 'error');
      logFirestoreError(error, OperationType.CREATE, `shops/${shop.id}/commissionPayouts`);
    } finally {
      setSavingPayout(false);
    }
  };

  const handleMarkPayoutPaid = async (payout: CommissionPayout) => {
    try {
      await updateDoc(doc(db, 'shops', shop.id, 'commissionPayouts', payout.id), {
        status: 'pago',
        paidDate: today,
        updatedAt: serverTimestamp(),
      });
      notify(`Comissão de ${payout.staffName} marcada como paga!`, 'success');
    } catch (error) {
      notify(getFriendlyFirestoreError(error), 'error');
      logFirestoreError(error, OperationType.UPDATE, `shops/${shop.id}/commissionPayouts/${payout.id}`);
    }
  };

  const handleDeletePayout = async (payout: CommissionPayout) => {
    try {
      await deleteDoc(doc(db, 'shops', shop.id, 'commissionPayouts', payout.id));
      notify('Registro de fechamento removido.', 'info');
    } catch (error) {
      notify(getFriendlyFirestoreError(error), 'error');
      logFirestoreError(error, OperationType.DELETE, `shops/${shop.id}/commissionPayouts/${payout.id}`);
    }
  };

  const handleExportCommissionsCsv = () => {
    downloadCsv(
      `ideal-comissoes-${rangeStart}-a-${rangeEnd}.csv`,
      [
        'Vendedor',
        'Cargo',
        'Taxa (%)',
        'Vendas',
        'Volume Vendido',
        'Comissao Apurada',
        'Ja Pago',
        'Saldo Pendente',
      ],
      sellerRows.map((r) => [
        r.name,
        r.roleLabel,
        r.commissionRate,
        r.salesCount,
        r.revenue.toFixed(2),
        r.activeCommission.toFixed(2),
        r.paidAmount.toFixed(2),
        r.balanceDue.toFixed(2),
      ])
    );
    notify('Planilha de comissões exportada em CSV.', 'success');
  };

  const handleAskGeminiCommissions = () => {
    if (!onAskGemini) return;
    const rankingLines = sellerRows
      .slice(0, 8)
      .map(
        (r) =>
          `- ${r.name} (${r.commissionRate}%): ${r.salesCount} vendas, ${formatBRL(r.revenue)} vendidos, comissão ${formatBRL(r.activeCommission)}, saldo a pagar ${formatBRL(r.balanceDue)}`
      )
      .join('\n');
    onAskGemini(
      `Analise a gestão de comissões de vendedores no período de ${formatDateBR(rangeStart)} a ${formatDateBR(rangeEnd)} (base: ${basis}):\nTotal vendido: ${formatBRL(totals.revenue)} | Comissões apuradas: ${formatBRL(totals.accrued)} (${totals.avgRate.toFixed(1)}%) | Já pago: ${formatBRL(totals.paid)} | Saldo pendente: ${formatBRL(totals.pending)}\n\nDesempenho por vendedor:\n${rankingLines || 'Sem vendas no período.'}\n\nSugira metas de incentivo, ajustes de faixa de comissão ou ações para elevar o ticket médio.`
    );
  };

  return (
    <div ref={sheetRef} className="space-y-5">
      {/* Filtros de Período e Base */}
      <div className="tech-surface border border-[#D4AF37]/25 rounded-xl p-4 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-3 no-print">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-[#050506] border border-[#D4AF37]/20 rounded-lg">
            {(
              [
                { id: 'month', label: 'Este Mês' },
                { id: 'today', label: 'Hoje' },
                { id: 'last30', label: '30 Dias' },
                { id: 'all', label: 'Todo Histórico' },
                { id: 'custom', label: 'Personalizado' },
              ] as { id: PeriodPreset; label: string }[]
            ).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setPreset(item.id)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
                  preset === item.id
                    ? 'tech-nav-active font-semibold'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {preset === 'custom' && (
            <div className="flex items-center gap-1.5 text-xs">
              <input
                type="date"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                aria-label="Data inicial"
                className="px-2 py-1.5 bg-[#050506] border border-[#D4AF37]/25 text-white rounded-lg font-mono"
              />
              <span className="text-slate-400">até</span>
              <input
                type="date"
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                aria-label="Data final"
                className="px-2 py-1.5 bg-[#050506] border border-[#D4AF37]/25 text-white rounded-lg font-mono"
              />
            </div>
          )}

          <div className="flex items-center gap-1.5 bg-[#050506] border border-[#D4AF37]/20 rounded-lg px-2.5 py-1.5 text-xs">
            <Percent className="w-3.5 h-3.5 text-[#F5C451]" />
            <span className="text-slate-400">Base:</span>
            <select
              value={basis}
              onChange={(e) => setBasis(e.target.value as CommissionBasis)}
              aria-label="Base de cálculo da comissão"
              className="bg-transparent text-white font-medium focus:outline-none cursor-pointer"
            >
              <option value="faturamento" className="bg-[#0B0A09]">
                Faturamento Bruto
              </option>
              <option value="margem" className="bg-[#0B0A09]">
                Margem Estimada (Venda - CMV)
              </option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onAskGemini && (
            <button
              type="button"
              onClick={handleAskGeminiCommissions}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#FFF1A8] bg-[#F5C451]/12 border border-[#D4AF37]/45 rounded-lg hover:bg-[#F5C451]/22 cursor-pointer whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#F5C451]" />
              <span>Analisar com Gemini</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleExportCommissionsCsv}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-white/[0.04] border border-white/15 rounded-lg hover:border-[#F5C451]/50 cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-[#F5C451]" />
            <span>CSV Comissões</span>
          </button>
          <button
            type="button"
            onClick={() =>
              triggerSmartPrint({
                element: sheetRef.current,
                title: `Comissões de Vendedores — ${shop.name}`,
                filenameBase: `comissoes-${rangeStart}-${rangeEnd}`,
                onNotify: notify,
              })
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold tech-btn-gold rounded-lg cursor-pointer whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Imprimir Folha</span>
          </button>
        </div>
      </div>

      {/* KPIs Consolidados de Comissão */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="tech-surface gold-rim border rounded-xl p-5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Comissões Apuradas
          </p>
          <p className="mt-2 font-display text-2xl font-bold gold-foil-text tabular-nums">
            {formatBRL(totals.accrued)}
          </p>
          <p className="mt-1 text-xs text-slate-400 tabular-nums">
            Sobre {formatBRL(totals.revenue)} em vendas ({totals.avgRate.toFixed(1)}% média)
          </p>
        </div>

        <div className="tech-surface border border-emerald-500/25 rounded-xl p-5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Já Pago no Período
          </p>
          <p className="mt-2 font-display text-2xl font-bold text-emerald-300 tabular-nums">
            {formatBRL(totals.paid)}
          </p>
          <p className="mt-1 text-xs text-slate-400 tabular-nums">
            {scopedPayouts.filter((p) => p.status === 'pago').length} fechamento(s) quitado(s)
          </p>
        </div>

        <div className="tech-surface border border-amber-500/25 rounded-xl p-5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Saldo Pendente a Pagar
          </p>
          <p className="mt-2 font-display text-2xl font-bold text-[#FFF1A8] tabular-nums">
            {formatBRL(totals.pending)}
          </p>
          <p className="mt-1 text-xs text-slate-400 tabular-nums">
            Disponível para fechamento individual
          </p>
        </div>

        <div className="tech-surface border border-white/10 rounded-xl p-5">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Vendedores Ativos no Ranking
          </p>
          <p className="mt-2 font-display text-2xl font-bold text-white tabular-nums">
            {sellerRows.filter((r) => r.salesCount > 0).length} / {sellerRows.length}
          </p>
          <p className="mt-1 text-xs text-slate-400 tabular-nums">
            Período: {preset === 'all' ? 'Todo histórico' : `${formatDateBR(rangeStart)} a ${formatDateBR(rangeEnd)}`}
          </p>
        </div>
      </div>

      {/* Tabela Gerencial de Comissões por Vendedor */}
      <div className="tech-surface border border-white/10 rounded-xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-xs font-bold uppercase tracking-wider text-white">
              Gerenciamento de Taxas, Saldo e Fechamento por Vendedor
            </h2>
            <p className="text-xs text-slate-400 mt-0.5">
              Ajuste o percentual de comissão de cada colaborador e registre o pagamento do período.
            </p>
          </div>
          <select
            value={selectedSellerKey}
            onChange={(e) => setSelectedSellerKey(e.target.value)}
            aria-label="Filtrar detalhamento por vendedor"
            className="px-3 py-1.5 text-xs bg-[#050506] border border-[#D4AF37]/25 text-white rounded-lg focus:outline-none focus:border-[#F5C451] no-print"
          >
            <option value="all">Detalhar todos os vendedores</option>
            {sellerRows.map((r) => (
              <option key={r.key} value={r.key}>
                {r.name} ({r.salesCount} vendas)
              </option>
            ))}
          </select>
        </div>

        {sellerRows.length === 0 ? (
          <p className="text-sm text-slate-400 py-4">
            Nenhum vendedor ou venda encontrado no escopo atual.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs sm:text-sm">
              <thead>
                <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-slate-400">
                  <th className="text-left py-2.5 pr-3">Colaborador</th>
                  <th className="text-right py-2.5 px-2">% Taxa</th>
                  <th className="text-right py-2.5 px-3">Vendas</th>
                  <th className="text-right py-2.5 px-3">Volume Vendido</th>
                  <th className="text-right py-2.5 px-3">Comissão Apurada</th>
                  <th className="text-right py-2.5 px-3">Já Pago</th>
                  <th className="text-right py-2.5 px-3">Saldo a Pagar</th>
                  <th className="text-right py-2.5 pl-3 no-print">Fechamento</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {sellerRows.map((row) => (
                  <tr key={row.key} className="hover:bg-white/[0.02]">
                    <td className="py-3 pr-3">
                      <p className="font-semibold text-white">{row.name}</p>
                      <p className="text-[11px] text-slate-400">{row.roleLabel}</p>
                    </td>
                    <td className="py-3 px-2 text-right">
                      {row.staffMember ? (
                        <div className="inline-flex items-center gap-1 justify-end">
                          <input
                            type="number"
                            step="0.5"
                            min={0}
                            max={50}
                            value={rateDrafts[row.staffMember.id] ?? String(row.commissionRate)}
                            onChange={(e) =>
                              setRateDrafts((prev) => ({
                                ...prev,
                                [row.staffMember!.id]: e.target.value,
                              }))
                            }
                            aria-label={`Comissão de ${row.name}`}
                            className="w-16 px-2 py-1 text-right font-mono text-xs bg-[#050506] text-white border border-[#D4AF37]/25 rounded"
                          />
                          <button
                            type="button"
                            disabled={savingRateId === row.staffMember.id}
                            onClick={() => handleSaveRate(row)}
                            title="Salvar novo percentual"
                            className="p-1.5 bg-[#F5C451]/15 text-[#FFF1A8] border border-[#D4AF37]/35 rounded hover:bg-[#F5C451]/25 cursor-pointer no-print disabled:opacity-50"
                          >
                            <Save className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ) : (
                        <span className="font-mono text-slate-400 tabular-nums">
                          {row.commissionRate}%
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-slate-300 tabular-nums">
                      {row.salesCount}
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-white tabular-nums">
                      {formatBRL(row.revenue)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono font-semibold text-[#F5C451] tabular-nums">
                      {formatBRL(row.activeCommission)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono text-emerald-300 tabular-nums">
                      {formatBRL(row.paidAmount)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono font-bold text-white tabular-nums">
                      {formatBRL(row.balanceDue)}
                    </td>
                    <td className="py-3 pl-3 text-right no-print whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openClosingModal(row)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold tech-btn-gold rounded-lg cursor-pointer"
                      >
                        <Wallet className="w-3.5 h-3.5" />
                        <span>Fechar / Pagar</span>
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Histórico de Fechamentos & Pagamentos */}
      <div className="tech-surface border border-[#D4AF37]/20 rounded-xl p-5 space-y-3">
        <h2 className="text-xs font-bold uppercase tracking-wider text-white">
          Histórico de Fechamentos e Pagamentos ({scopedPayouts.length})
        </h2>

        {scopedPayouts.length === 0 ? (
          <p className="text-sm text-slate-400 py-3">
            Nenhum fechamento registrado para este filtro ainda. Clique em &ldquo;Fechar / Pagar&rdquo; na tabela acima para liquidar ou agendar o pagamento.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-slate-400">
                  <th className="text-left py-2 pr-3">Colaborador</th>
                  <th className="text-left py-2 px-3">Período</th>
                  <th className="text-right py-2 px-3">Comissão</th>
                  <th className="text-right py-2 px-3">Bônus / Desc.</th>
                  <th className="text-right py-2 px-3">Líquido</th>
                  <th className="text-left py-2 px-3">Status</th>
                  <th className="text-right py-2 pl-3 no-print">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {scopedPayouts.map((payout) => (
                  <tr key={payout.id}>
                    <td className="py-2.5 pr-3">
                      <p className="font-semibold text-white">{payout.staffName}</p>
                      {payout.notes && (
                        <p className="text-[11px] text-slate-400 truncate max-w-[200px]">
                          {payout.notes}
                        </p>
                      )}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-300 tabular-nums whitespace-nowrap">
                      {formatDateBR(payout.periodStart)} → {formatDateBR(payout.periodEnd)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-slate-200 tabular-nums whitespace-nowrap">
                      {formatBRL(payout.commissionAmount)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono text-slate-400 tabular-nums whitespace-nowrap">
                      +{formatBRL(payout.bonusAmount)} / -{formatBRL(payout.deductionAmount)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-semibold text-[#F5C451] tabular-nums whitespace-nowrap">
                      {formatBRL(payout.netAmount)}
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      {payout.status === 'pago' ? (
                        <span className="text-emerald-300 font-semibold">
                          Pago {payout.paidDate ? `em ${formatDateBR(payout.paidDate)}` : ''}
                        </span>
                      ) : (
                        <span className="text-amber-300 font-semibold">Pendente</span>
                      )}
                    </td>
                    <td className="py-2.5 pl-3 text-right no-print whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5 justify-end">
                        {payout.status === 'pendente' && (
                          <button
                            type="button"
                            onClick={() => handleMarkPayoutPaid(payout)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-emerald-300 bg-emerald-500/12 border border-emerald-500/35 rounded hover:bg-emerald-500/20 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Quitar</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDeletePayout(payout)}
                          title="Excluir registro de fechamento"
                          className="p-1 text-slate-400 hover:text-rose-300 rounded cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Detalhamento de Vendas do Período */}
      <div className="tech-surface border border-white/10 rounded-xl p-5 space-y-3">
        <h2 className="text-xs font-bold uppercase tracking-wider text-white">
          Auditoria Venda a Venda ({drilldownSales.length})
        </h2>
        {drilldownSales.length === 0 ? (
          <p className="text-sm text-slate-400 py-3">Nenhuma venda para o filtro selecionado.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-slate-400">
                  <th className="text-left py-2 pr-2">Data</th>
                  <th className="text-left py-2 px-2">Venda</th>
                  <th className="text-left py-2 px-2">Vendedor</th>
                  <th className="text-left py-2 px-2">Cliente</th>
                  <th className="text-left py-2 px-2">Meio</th>
                  <th className="text-right py-2 px-2">Venda (R$)</th>
                  <th className="text-right py-2 pl-2">Comissão</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {drilldownSales.map((s) => (
                  <tr key={s.id}>
                    <td className="py-2 pr-2 font-mono text-slate-400 tabular-nums whitespace-nowrap">
                      {formatDateBR(getTimestampISODate(s.createdAt) || today)}
                    </td>
                    <td className="py-2 px-2 font-mono text-[#F5C451] font-semibold whitespace-nowrap">
                      {s.saleNumber}
                    </td>
                    <td className="py-2 px-2 text-white whitespace-nowrap">
                      {s.sellerName || 'Balcão'}
                    </td>
                    <td className="py-2 px-2 text-slate-300 truncate max-w-[160px]">
                      {s.customerName}
                    </td>
                    <td className="py-2 px-2 text-slate-400 whitespace-nowrap">
                      {PAYMENT_LABELS[s.paymentMethod]}
                    </td>
                    <td className="py-2 px-2 text-right font-mono text-white tabular-nums whitespace-nowrap">
                      {formatBRL(s.totalAmount)}
                    </td>
                    <td className="py-2 pl-2 text-right font-mono font-semibold text-[#F5C451] tabular-nums whitespace-nowrap">
                      {formatBRL(s.commissionAmount || 0)} ({s.commissionRate}%)
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal Fechamento / Pagamento de Comissão */}
      {closingTarget && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 no-print">
          <div className="tech-surface gold-rim border rounded-xl max-w-md w-full p-6 space-y-4 shadow-2xl ideal-pop">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-bold text-white">
                  Fechar Comissão · {closingTarget.name}
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Período {formatDateBR(rangeStart)} a {formatDateBR(rangeEnd)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setClosingTarget(null)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-3.5 rounded-lg tech-inset border border-white/10 space-y-1.5 text-xs tabular-nums">
              <div className="flex justify-between text-slate-300">
                <span>Vendas consideradas ({closingTarget.salesCount}x)</span>
                <span className="font-mono text-white">{formatBRL(closingTarget.revenue)}</span>
              </div>
              <div className="flex justify-between text-slate-300">
                <span>Comissão apurada ({closingTarget.commissionRate}%)</span>
                <span className="font-mono text-[#F5C451]">{formatBRL(closingTarget.activeCommission)}</span>
              </div>
              <div className="flex justify-between text-slate-300">
                <span>Já pago neste período</span>
                <span className="font-mono text-emerald-300">-{formatBRL(closingTarget.paidAmount)}</span>
              </div>
              <div className="pt-1.5 border-t border-white/10 flex justify-between font-semibold text-white">
                <span>Saldo base da comissão</span>
                <span className="font-mono text-[#FFF1A8]">{formatBRL(closingTarget.balanceDue)}</span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-300 mb-1">Bônus / Meta (R$)</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={bonusInput}
                  onChange={(e) => setBonusInput(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono bg-[#050506] text-white border border-[#D4AF37]/25 rounded-lg focus:outline-none focus:border-[#F5C451]"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">Adiantamento / Desc. (R$)</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={deductionInput}
                  onChange={(e) => setDeductionInput(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono bg-[#050506] text-white border border-[#D4AF37]/25 rounded-lg focus:outline-none focus:border-[#F5C451]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1">Observações do fechamento</label>
              <input
                type="text"
                maxLength={300}
                value={payoutNotes}
                onChange={(e) => setPayoutNotes(e.target.value)}
                placeholder="Ex.: Pagamento via Pix + prêmio meta mensal"
                className="w-full px-3 py-2 text-sm bg-[#050506] text-white border border-[#D4AF37]/25 rounded-lg focus:outline-none focus:border-[#F5C451]"
              />
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={alsoCreatePayable}
                onChange={(e) => setAlsoCreatePayable(e.target.checked)}
                className="accent-[#F5C451]"
              />
              <span>Ao quitar agora, lançar também em Contas a Pagar (Pago)</span>
            </label>

            <div className="p-3 rounded-lg bg-[#F5C451]/10 border border-[#D4AF37]/40 flex items-center justify-between text-sm font-semibold">
              <span className="text-white">Valor Líquido a Pagar</span>
              <span className="font-mono text-[#FFF1A8] tabular-nums">
                {formatBRL(
                  Math.max(
                    0,
                    closingTarget.balanceDue +
                      (Number(bonusInput.replace(',', '.')) || 0) -
                      (Number(deductionInput.replace(',', '.')) || 0)
                  )
                )}
              </span>
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={savingPayout}
                onClick={() => handleConfirmPayout('pendente')}
                className="px-3.5 py-2 text-xs font-medium text-slate-200 bg-white/[0.05] border border-white/15 rounded-lg hover:bg-white/[0.1] cursor-pointer disabled:opacity-50"
              >
                Salvar Pendente
              </button>
              <button
                type="button"
                disabled={savingPayout}
                onClick={() => handleConfirmPayout('pago')}
                className="px-4 py-2 text-xs font-semibold tech-btn-gold rounded-lg cursor-pointer disabled:opacity-50"
              >
                {savingPayout ? 'Registrando...' : 'Registrar como Pago'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
