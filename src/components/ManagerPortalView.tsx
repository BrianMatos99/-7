import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Clock,
  Database,
  Download,
  FileJson,
  Glasses,
  KeyRound,
  Lock,
  Percent,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db, getFriendlyFirestoreError, logFirestoreError, OperationType } from '../lib/firebase';
import { createManagerCredentials, verifyManagerCredentials } from '../lib/managerAuth';
import {
  AUDIT_ACTION_LABELS,
  AuditActionType,
  AuditLogEntry,
  CashRegisterSession,
  CommissionPayout,
  Customer,
  Installment,
  OS_STATUS_LABELS,
  PAYMENT_LABELS,
  PayableBill,
  PaymentMethod,
  Product,
  ROLE_DISCOUNT_LIMITS,
  ROLE_LABELS,
  Sale,
  ServiceOrder,
  Shop,
  StaffMember,
  StaffRole,
  StoreUnit,
  formatBRL,
  makeSafeId,
  todayISO,
} from '../types/optical';
import {
  clearErrorHistory,
  formatShortTimeFromISO,
  removeQueuedOperation,
  useSyncQueueState,
} from '../lib/syncQueue';
import {
  getOpticalRepository,
  getRepositoryMode,
  setRepositoryMode,
} from '../repositories/localAndPostgresRepositories';
import type { RepositoryMode } from '../repositories/opticalRepository';
import { Empirical3DChart, type Empirical3DBarDatum } from './Empirical3DChart';
import { Eyewear3DShowcase } from './Eyewear3DShowcase';
import { ManagerAuthGate } from './ManagerAuthGate';
import { ManagerCommissionsPanel } from './ManagerCommissionsPanel';
import { ManagerDailyReportsPanel } from './ManagerDailyReportsPanel';
import { useToast } from '../lib/toast';

interface Props {
  uid: string;
  shop: Shop;
  stores: StoreUnit[];
  staff: StaffMember[];
  activeStaff?: StaffMember;
  customers: Customer[];
  products: Product[];
  orders: ServiceOrder[];
  sales: Sale[];
  installments: Installment[];
  payables: PayableBill[];
  cashRegisters: CashRegisterSession[];
  commissionPayouts: CommissionPayout[];
  auditLogs: AuditLogEntry[];
  activeStoreId: string;
  managerUnlocked: boolean;
  onUnlockManager: () => void;
  onLockManager: () => void;
  onNavigateToSettings?: () => void;
  onAskGemini?: (prompt: string) => void;
}

type ManagerSubTab =
  | 'capital'
  | 'relatorios_diarios'
  | 'comissoes'
  | 'expositor'
  | 'sync'
  | 'equipe'
  | 'auditoria';

function downloadTextFile(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '').replace(/\r?\n/g, ' ');
  return `"${str.replace(/"/g, '""')}"`;
}

function exportCsvWithBom(filename: string, headers: string[], rows: unknown[][]) {
  const headerLine = headers.map(escapeCsvCell).join(';');
  const bodyLines = rows.map((row) => row.map(escapeCsvCell).join(';'));
  const csv = `\uFEFF${[headerLine, ...bodyLines].join('\n')}`;
  downloadTextFile(filename, csv, 'text/csv;charset=utf-8;');
}

const REPO_MODE_LABELS: Record<RepositoryMode, string> = {
  firestore: 'Firestore (Nuvem)',
  local: 'Local (Teste Offline)',
  postgres: 'PostgreSQL API (SQL)',
};

export const ManagerPortalView: React.FC<Props> = ({
  uid,
  shop,
  stores,
  staff,
  activeStaff,
  customers,
  products,
  orders,
  sales,
  installments,
  payables,
  cashRegisters,
  commissionPayouts,
  auditLogs,
  activeStoreId,
  managerUnlocked,
  onUnlockManager,
  onLockManager,
  onNavigateToSettings,
  onAskGemini,
}) => {
  const toast = useToast();
  const syncState = useSyncQueueState();
  const [subTab, setSubTab] = useState<ManagerSubTab>('capital');
  const [repoMode, setRepoMode] = useState<RepositoryMode>(() => getRepositoryMode());
  const [retryingOpId, setRetryingOpId] = useState<string | null>(null);
  const [syncingAll, setSyncingAll] = useState(false);

  // Troca de credenciais do gerente/dono
  const [showCredsModal, setShowCredsModal] = useState(false);
  const [currentCredsPass, setCurrentCredsPass] = useState('');
  const [nextCredsLogin, setNextCredsLogin] = useState(shop.managerLogin || 'gerente');
  const [nextCredsPass, setNextCredsPass] = useState('');
  const [nextCredsConfirm, setNextCredsConfirm] = useState('');
  const [savingCreds, setSavingCreds] = useState(false);

  // Equipe rápida
  const [newStaffName, setNewStaffName] = useState('');
  const [newStaffRole, setNewStaffRole] = useState<StaffRole>('vendedor');
  const [newStaffStoreId, setNewStaffStoreId] = useState(stores[0]?.id || 'matriz');
  const [newStaffCommission, setNewStaffCommission] = useState('4');
  const [savingStaff, setSavingStaff] = useState(false);
  const [commissionDrafts, setCommissionDrafts] = useState<Record<string, string>>({});

  // Auditoria
  const [auditFilterAction, setAuditFilterAction] = useState<'all' | AuditActionType>('all');
  const [auditSearch, setAuditSearch] = useState('');

  const filterByStore = <T extends { storeId: string }>(list: T[]) =>
    activeStoreId === 'all' ? list : list.filter((i) => i.storeId === activeStoreId);

  const scopedOrders = useMemo(() => filterByStore(orders), [orders, activeStoreId]);
  const scopedSales = useMemo(
    () => filterByStore(sales).filter((s) => s.status !== 'cancelado'),
    [sales, activeStoreId]
  );
  const scopedInstallments = useMemo(
    () => filterByStore(installments),
    [installments, activeStoreId]
  );
  const scopedPayables = useMemo(() => filterByStore(payables), [payables, activeStoreId]);
  const scopedCustomers = useMemo(() => filterByStore(customers), [customers, activeStoreId]);
  const scopedProducts = useMemo(() => filterByStore(products), [products, activeStoreId]);
  const scopedAuditLogs = useMemo(() => filterByStore(auditLogs), [auditLogs, activeStoreId]);

  const today = todayISO();

  // Métricas empíricas de capital
  const capitalMetrics = useMemo(() => {
    const directPaidSales = scopedSales
      .filter((s) => s.status === 'pago')
      .reduce((acc, s) => acc + s.totalAmount, 0);

    const paidInstallmentsTotal = scopedInstallments
      .filter((i) => i.status === 'pago')
      .reduce((acc, i) => acc + i.amount, 0);

    const unrecordedOsDeposits = scopedOrders
      .filter((o) => o.status !== 'cancelado' && !o.paymentRecorded && (o.depositAmount || 0) > 0)
      .reduce((acc, o) => acc + (o.depositAmount || 0), 0);

    const realizedInflow = directPaidSales + paidInstallmentsTotal + unrecordedOsDeposits;

    const openInstallmentsTotal = scopedInstallments
      .filter((i) => i.status !== 'pago')
      .reduce((acc, i) => acc + i.amount, 0);

    const openOsBalance = scopedOrders
      .filter((o) => o.status !== 'cancelado' && o.status !== 'orcamento' && !o.paymentRecorded)
      .reduce((acc, o) => acc + Math.max(0, o.totalAmount - (o.depositAmount || 0)), 0);

    const totalReceivables = openInstallmentsTotal + openOsBalance;

    const payablesTotal = scopedPayables.reduce((acc, p) => acc + p.amount, 0);
    const totalCommissions = scopedSales.reduce((acc, s) => acc + (s.commissionAmount || 0), 0);

    // CMV aproximado baseado nos produtos vinculados a O.S. convertidas
    const productCostMap = new Map(products.map((p) => [p.id, p.costPrice || 0]));
    const estimatedFrameCmv = scopedOrders
      .filter((o) => o.status !== 'cancelado' && o.status !== 'orcamento' && o.frameProductId)
      .reduce((acc, o) => acc + (productCostMap.get(o.frameProductId!) || 0), 0);

    const totalCostsAndCommissions = payablesTotal + totalCommissions + estimatedFrameCmv;
    const estimatedNetMargin = realizedInflow - totalCostsAndCommissions;

    return {
      realizedInflow,
      totalReceivables,
      totalCostsAndCommissions,
      estimatedNetMargin,
      payablesTotal,
      totalCommissions,
      estimatedFrameCmv,
      openInstallmentsTotal,
      openOsBalance,
    };
  }, [scopedSales, scopedInstallments, scopedOrders, scopedPayables, products]);

  const capital3DBars: Empirical3DBarDatum[] = useMemo(
    () => [
      {
        id: 'inflow',
        label: 'Entradas',
        value: capitalMetrics.realizedInflow,
        formattedValue: formatBRL(capitalMetrics.realizedInflow),
        sublabel: 'Vendas + carnês quitados',
        accent: 'emerald',
      },
      {
        id: 'receivable',
        label: 'A Receber',
        value: capitalMetrics.totalReceivables,
        formattedValue: formatBRL(capitalMetrics.totalReceivables),
        sublabel: 'Carnê + saldo de O.S.',
        accent: 'gold',
      },
      {
        id: 'costs',
        label: 'Custos/Comiss.',
        value: capitalMetrics.totalCostsAndCommissions,
        formattedValue: formatBRL(capitalMetrics.totalCostsAndCommissions),
        sublabel: 'Despesas + comissões + CMV',
        accent: 'rose',
      },
      {
        id: 'margin',
        label: 'Margem Líq.',
        value: Math.max(0, capitalMetrics.estimatedNetMargin),
        formattedValue: formatBRL(capitalMetrics.estimatedNetMargin),
        sublabel: capitalMetrics.estimatedNetMargin >= 0 ? 'Resultado positivo' : 'Déficit',
        accent: capitalMetrics.estimatedNetMargin >= 0 ? 'gold' : 'rose',
      },
    ],
    [capitalMetrics]
  );

  const paymentBreakdown = useMemo(() => {
    const methods = Object.keys(PAYMENT_LABELS) as PaymentMethod[];
    return methods
      .map((method) => {
        const list = scopedSales.filter((s) => s.paymentMethod === method);
        return {
          method,
          label: PAYMENT_LABELS[method],
          count: list.length,
          total: list.reduce((acc, s) => acc + s.totalAmount, 0),
        };
      })
      .filter((row) => row.count > 0 || row.total > 0)
      .sort((a, b) => b.total - a.total);
  }, [scopedSales]);

  const receivablesAging = useMemo(() => {
    const open = scopedInstallments.filter((i) => i.status !== 'pago');
    const todayMs = new Date(`${today}T00:00:00`).getTime();
    let overdue = 0;
    let d30 = 0;
    let d60 = 0;
    let dMore = 0;
    for (const inst of open) {
      const dueMs = new Date(`${inst.dueDate}T00:00:00`).getTime();
      const diffDays = Math.floor((dueMs - todayMs) / (1000 * 60 * 60 * 24));
      if (diffDays < 0) overdue += inst.amount;
      else if (diffDays <= 30) d30 += inst.amount;
      else if (diffDays <= 60) d60 += inst.amount;
      else dMore += inst.amount;
    }
    return [
      { label: 'Vencidas', value: overdue, tone: overdue > 0 ? 'text-rose-300' : 'text-slate-300' },
      { label: 'Próximos 30 dias', value: d30, tone: 'text-[#F5C451]' },
      { label: '31 a 60 dias', value: d60, tone: 'text-slate-200' },
      { label: 'Acima de 60 dias', value: dMore, tone: 'text-slate-300' },
    ];
  }, [scopedInstallments, today]);

  const staffCommissionRanking = useMemo(() => {
    const map = new Map<string, { name: string; salesCount: number; revenue: number; commission: number }>();
    for (const sale of scopedSales) {
      const key = sale.sellerId || sale.sellerName || 'balcao';
      const cur = map.get(key) || {
        name: sale.sellerName || 'Balcão',
        salesCount: 0,
        revenue: 0,
        commission: 0,
      };
      cur.salesCount += 1;
      cur.revenue += sale.totalAmount;
      cur.commission += sale.commissionAmount || 0;
      map.set(key, cur);
    }
    return Array.from(map.values()).sort((a, b) => b.revenue - a.revenue);
  }, [scopedSales]);

  const filteredAuditLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return scopedAuditLogs.filter((entry) => {
      if (auditFilterAction !== 'all' && entry.action !== auditFilterAction) return false;
      if (!q) return true;
      return `${entry.actorName} ${entry.targetLabel} ${entry.details}`
        .toLowerCase()
        .includes(q);
    });
  }, [scopedAuditLogs, auditFilterAction, auditSearch]);

  const handleModeChange = (nextMode: RepositoryMode) => {
    setRepositoryMode(nextMode);
    setRepoMode(nextMode);
    toast.notify(`Modo de persistência alterado para ${REPO_MODE_LABELS[nextMode]}.`, 'success');
  };

  const handleRetryOp = async (opId: string) => {
    setRetryingOpId(opId);
    try {
      const res = await getOpticalRepository(repoMode).retryQueuedOperation(opId);
      if (res.ok) {
        toast.notify('Operação sincronizada com sucesso.', 'success');
      } else {
        toast.notify(res.errorMessage || 'Falha ao reprocessar operação.', 'error');
      }
    } finally {
      setRetryingOpId(null);
    }
  };

  const handleSyncAll = async () => {
    if (syncState.queue.length === 0) return;
    setSyncingAll(true);
    try {
      const result = await getOpticalRepository(repoMode).syncAllQueuedOperations();
      if (result.failed === 0) {
        toast.notify(`${result.synced} operação(ões) sincronizada(s).`, 'success');
      } else {
        toast.notify(`${result.synced} sincronizada(s), ${result.failed} ainda com falha.`, 'error');
      }
    } finally {
      setSyncingAll(false);
    }
  };

  const handleAddQuickStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newStaffName.trim()) {
      toast.notify('Informe o nome do colaborador.', 'error');
      return;
    }
    setSavingStaff(true);
    try {
      const id = makeSafeId('stf');
      const res = await getOpticalRepository(repoMode).mutateStaff({
        uid,
        shopId: shop.id,
        action: 'create',
        staffId: id,
        data: {
          name: newStaffName.trim(),
          role: newStaffRole,
          storeId: newStaffStoreId || stores[0]?.id || 'matriz',
          commissionRate: Math.max(0, Math.min(50, Number(newStaffCommission) || 0)),
          active: true,
        },
      });
      if (!res.ok) {
        toast.notify(res.errorMessage || 'Não foi possível cadastrar colaborador.', 'error');
        return;
      }
      setNewStaffName('');
      toast.notify('Colaborador salvo no banco de dados.', 'success');
    } finally {
      setSavingStaff(false);
    }
  };

  const handleSaveStaffCommission = async (member: StaffMember) => {
    const raw = commissionDrafts[member.id];
    const parsed = raw !== undefined ? Number(raw.replace(',', '.')) : member.commissionRate;
    const rate = Math.max(0, Math.min(50, Number.isFinite(parsed) ? parsed : member.commissionRate));
    const res = await getOpticalRepository(repoMode).mutateStaff({
      uid,
      shopId: shop.id,
      action: 'update',
      staffId: member.id,
      data: {
        commissionRate: rate,
      },
    });
    if (res.ok) {
      toast.notify(`Comissão de ${member.name} atualizada para ${rate}%.`, 'success');
    } else {
      toast.notify(res.errorMessage || 'Erro ao atualizar comissão.', 'error');
    }
  };

  const handleExportFullJsonBackup = () => {
    const payload = {
      exportedAtISO: new Date().toISOString(),
      schemaVersion: 'ideal-otica-sql-v1',
      shop: { id: shop.id, name: shop.name, cnpj: shop.cnpj || null, phone: shop.phone || null },
      stores,
      staff,
      customers: scopedCustomers,
      products: scopedProducts,
      serviceOrders: scopedOrders,
      sales: scopedSales,
      installments: scopedInstallments,
      payables: scopedPayables,
      auditLogs: scopedAuditLogs,
    };
    downloadTextFile(
      `ideal-otica-backup-${today}.json`,
      JSON.stringify(payload, null, 2),
      'application/json;charset=utf-8;'
    );
    toast.notify('Backup JSON completo gerado para download.', 'success');
  };

  const handleUpdateManagerCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentCredsPass) {
      toast.notify('Informe a senha atual para confirmar.', 'error');
      return;
    }
    if (nextCredsLogin.trim().length < 3) {
      toast.notify('O novo login deve ter ao menos 3 caracteres.', 'error');
      return;
    }
    if (nextCredsPass.length < 6) {
      toast.notify('A nova senha deve ter ao menos 6 caracteres.', 'error');
      return;
    }
    if (nextCredsPass !== nextCredsConfirm) {
      toast.notify('As novas senhas não coincidem.', 'error');
      return;
    }

    setSavingCreds(true);
    try {
      const currentValid = await verifyManagerCredentials(
        shop,
        shop.managerLogin || '',
        currentCredsPass
      );
      if (!currentValid) {
        toast.notify('Senha atual incorreta.', 'error');
        return;
      }
      const creds = await createManagerCredentials(nextCredsLogin, nextCredsPass);
      await updateDoc(doc(db, 'shops', shop.id), {
        ...creds,
        updatedAt: serverTimestamp(),
      });
      setCurrentCredsPass('');
      setNextCredsPass('');
      setNextCredsConfirm('');
      setShowCredsModal(false);
      toast.notify('Login e senha do gerente/dono atualizados.', 'success');
    } catch (error) {
      toast.notify(getFriendlyFirestoreError(error), 'error');
      logFirestoreError(error, OperationType.UPDATE, `shops/${shop.id}`);
    } finally {
      setSavingCreds(false);
    }
  };

  if (!managerUnlocked) {
    return (
      <ManagerAuthGate
        shop={shop}
        title="Área do Gerente / Dono"
        subtitle="Acesso protegido por login e senha exclusivos. Entre para visualizar capital consolidado, logs do banco, comissões e auditoria."
        defaultLoginSuggestion={activeStaff?.role === 'gerente' ? activeStaff.name : 'gerente'}
        onUnlocked={onUnlockManager}
      />
    );
  }

  return (
    <div className="space-y-5 ideal-pop">
      {/* Cabeçalho da Área do Gerente */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-[#F5C451]" />
            <h1 className="font-display text-lg sm:text-xl font-bold uppercase tracking-wide text-white">
              Área do Gerente &amp; Governança
            </h1>
          </div>
          <p className="text-xs sm:text-sm text-slate-400 mt-0.5">
            Capital consolidado, diagnósticos de sincronização, equipe, auditoria e backup SQL/JSON.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Status de Sincronização */}
          <button
            type="button"
            onClick={() => setSubTab('sync')}
            className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-medium cursor-pointer whitespace-nowrap ${
              syncState.overallStatus === 'error'
                ? 'bg-rose-500/12 border-rose-500/40 text-rose-300'
                : syncState.overallStatus === 'pending'
                  ? 'bg-amber-500/12 border-amber-500/40 text-amber-200'
                  : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
            }`}
          >
            {syncState.overallStatus === 'error' ? (
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            ) : syncState.overallStatus === 'pending' ? (
              <Clock className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            )}
            <span className="tabular-nums">
              {syncState.overallStatus === 'error'
                ? `${syncState.queue.length} Erro(s) na Fila`
                : syncState.overallStatus === 'pending'
                  ? `${syncState.queue.length} Pendente(s)`
                  : 'Banco Sincronizado'}
            </span>
          </button>

          {/* Seletor de Modo de Persistência */}
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg tech-surface border border-[#D4AF37]/25 text-xs">
            <Database className="w-3.5 h-3.5 text-[#F5C451] shrink-0" />
            <label htmlFor="manager-repo-mode" className="text-slate-400 hidden sm:inline">
              Persistência:
            </label>
            <select
              id="manager-repo-mode"
              value={repoMode}
              onChange={(e) => handleModeChange(e.target.value as RepositoryMode)}
              className="bg-transparent text-white font-medium focus:outline-none cursor-pointer"
            >
              <option value="firestore" className="bg-[#0B0A09]">
                Firestore (Nuvem)
              </option>
              <option value="local" className="bg-[#0B0A09]">
                Local (Teste Offline)
              </option>
              <option value="postgres" className="bg-[#0B0A09]">
                PostgreSQL API (SQL)
              </option>
            </select>
          </div>

          <button
            type="button"
            onClick={() => {
              setNextCredsLogin(shop.managerLogin || 'gerente');
              setCurrentCredsPass('');
              setNextCredsPass('');
              setNextCredsConfirm('');
              setShowCredsModal(true);
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg tech-surface border border-[#D4AF37]/25 text-xs font-medium text-slate-200 hover:border-[#F5C451] cursor-pointer whitespace-nowrap"
          >
            <KeyRound className="w-3.5 h-3.5 text-[#F5C451]" />
            <span>Login e Senha</span>
          </button>

          <button
            type="button"
            onClick={() => {
              onLockManager();
              toast.notify('Área do gerente bloqueada.', 'info');
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/[0.04] border border-white/15 text-xs font-medium text-slate-300 hover:text-white hover:border-[#F5C451]/40 cursor-pointer whitespace-nowrap"
          >
            <Lock className="w-3.5 h-3.5 text-[#F5C451]" />
            <span>Bloquear</span>
          </button>
        </div>
      </div>

      {/* Aviso contextual não-bloqueante quando operador ativo não é gerente */}
      {activeStaff && activeStaff.role !== 'gerente' && (
        <div className="p-3.5 rounded-xl bg-[#F5C451]/10 border border-[#D4AF37]/35 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="text-slate-200">
            Operador selecionado no balcão:{' '}
            <strong className="text-white">{activeStaff.name}</strong> ({ROLE_LABELS[activeStaff.role]}). Acesso gerencial liberado para a conta proprietária autenticada.
          </div>
          {onNavigateToSettings && (
            <button
              type="button"
              onClick={onNavigateToSettings}
              className="text-[#F5C451] font-semibold hover:underline cursor-pointer"
            >
              Trocar perfil em Lojas e Equipe
            </button>
          )}
        </div>
      )}

      {/* Sub-abas */}
      <div className="flex flex-wrap items-center gap-1.5 p-1 tech-surface border border-[#D4AF37]/25 rounded-xl w-fit">
        {[
          { id: 'capital', label: 'Painel de Capital', icon: Wallet },
          { id: 'relatorios_diarios', label: 'Relatórios Diários', icon: BarChart3 },
          { id: 'comissoes', label: 'Comissões de Vendedores', icon: Percent },
          { id: 'expositor', label: 'Expositor 3D de Óculos', icon: Glasses },
          { id: 'sync', label: 'Sincronização & Logs do Banco', icon: Database },
          { id: 'equipe', label: 'Equipe & Descontos', icon: Users },
          { id: 'auditoria', label: 'Auditoria & Exportação', icon: Download },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id as ManagerSubTab)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg cursor-pointer whitespace-nowrap ${
                active
                  ? 'tech-nav-active font-semibold'
                  : 'text-slate-300 hover:text-white hover:bg-[#F5C451]/10'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{tab.label}</span>
              {tab.id === 'sync' && syncState.queue.length > 0 && (
                <span className="font-mono text-[10px] text-[#FFF1A8] tabular-nums">
                  ({syncState.queue.length})
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* 1. PAINEL DE CAPITAL */}
      {subTab === 'capital' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 empirical-3d-stage">
            <div className="tech-surface empirical-3d-plate border border-emerald-500/25 rounded-xl p-5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Entradas Realizadas
              </p>
              <p className="mt-2 font-display text-2xl font-bold text-emerald-300 tabular-nums">
                {formatBRL(capitalMetrics.realizedInflow)}
              </p>
              <p className="mt-1 text-xs text-slate-400 tabular-nums">
                Vendas pagas + parcelas recebidas
              </p>
            </div>

            <div className="tech-surface empirical-3d-plate gold-rim border rounded-xl p-5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Capital a Receber
              </p>
              <p className="mt-2 font-display text-2xl font-bold gold-foil-text tabular-nums">
                {formatBRL(capitalMetrics.totalReceivables)}
              </p>
              <p className="mt-1 text-xs text-slate-400 tabular-nums">
                Carnê: {formatBRL(capitalMetrics.openInstallmentsTotal)} · Saldo O.S.:{' '}
                {formatBRL(capitalMetrics.openOsBalance)}
              </p>
            </div>

            <div className="tech-surface empirical-3d-plate border border-rose-500/25 rounded-xl p-5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Custos &amp; Comissões
              </p>
              <p className="mt-2 font-display text-2xl font-bold text-rose-300 tabular-nums">
                {formatBRL(capitalMetrics.totalCostsAndCommissions)}
              </p>
              <p className="mt-1 text-xs text-slate-400 tabular-nums">
                Contas: {formatBRL(capitalMetrics.payablesTotal)} · Comissões:{' '}
                {formatBRL(capitalMetrics.totalCommissions)}
              </p>
            </div>

            <div className="tech-surface empirical-3d-plate border border-[#D4AF37]/25 rounded-xl p-5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Margem Líquida Estimada
              </p>
              <p
                className={`mt-2 font-display text-2xl font-bold tabular-nums ${
                  capitalMetrics.estimatedNetMargin >= 0 ? 'text-white' : 'text-rose-400'
                }`}
              >
                {formatBRL(capitalMetrics.estimatedNetMargin)}
              </p>
              <p className="mt-1 text-xs text-slate-400 tabular-nums">
                CMV estimado armações: {formatBRL(capitalMetrics.estimatedFrameCmv)}
              </p>
            </div>
          </div>

          <Empirical3DChart
            title="Estrutura Empírica de Capital da Loja (3D)"
            subtitle="Comparação direta entre caixa realizado, recebíveis e compromissos"
            data={capital3DBars}
            height={225}
          />

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-7 tech-surface border border-white/10 rounded-xl p-5 space-y-3">
              <h2 className="text-xs font-bold uppercase tracking-wider text-white">
                Receita por Meio de Pagamento
              </h2>
              {paymentBreakdown.length === 0 ? (
                <p className="text-sm text-slate-400 py-4">Nenhuma venda registrada neste filtro.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs sm:text-sm">
                    <thead>
                      <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-slate-400">
                        <th className="text-left py-2 pr-3">Meio</th>
                        <th className="text-right py-2 px-3">Qtd.</th>
                        <th className="text-right py-2 pl-3">Volume</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/10">
                      {paymentBreakdown.map((row) => (
                        <tr key={row.method}>
                          <td className="py-2.5 pr-3 font-medium text-white">{row.label}</td>
                          <td className="py-2.5 px-3 text-right font-mono text-slate-300 tabular-nums">
                            {row.count}
                          </td>
                          <td className="py-2.5 pl-3 text-right font-mono font-semibold text-[#F5C451] tabular-nums">
                            {formatBRL(row.total)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="lg:col-span-5 tech-surface border border-white/10 rounded-xl p-5 space-y-3">
              <h2 className="text-xs font-bold uppercase tracking-wider text-white">
                Projeção de Carnês por Vencimento
              </h2>
              <div className="space-y-2.5">
                {receivablesAging.map((bucket) => (
                  <div
                    key={bucket.label}
                    className="p-3 rounded-lg tech-inset border border-white/10 flex items-center justify-between text-xs sm:text-sm"
                  >
                    <span className="text-slate-300">{bucket.label}</span>
                    <span className={`font-mono font-semibold tabular-nums ${bucket.tone}`}>
                      {formatBRL(bucket.value)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 2. SINCRONIZAÇÃO & LOGS DO BANCO */}
      {subTab === 'sync' && (
        <div className="space-y-5">
          {/* Último erro destacado */}
          {syncState.lastError ? (
            <div className="p-5 rounded-xl bg-rose-950/30 border border-rose-500/40 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
                  <div>
                    <h2 className="text-sm font-bold text-rose-200">
                      Última Falha Capturada no Banco de Dados
                    </h2>
                    <p className="text-xs text-rose-300/90 mt-0.5">
                      {syncState.lastError.friendlyMessage}
                    </p>
                  </div>
                </div>
                <span className="font-mono text-[11px] text-rose-300 tabular-nums">
                  {formatShortTimeFromISO(syncState.lastError.timestampISO)} ·{' '}
                  {syncState.lastError.code}
                </span>
              </div>

              <div className="grid sm:grid-cols-3 gap-2.5 text-xs font-mono">
                <div className="p-2.5 rounded-lg bg-black/40 border border-rose-500/20">
                  <span className="text-slate-400 block text-[10px]">Coleção / Operação</span>
                  <span className="text-white">
                    {syncState.lastError.collection} · {syncState.lastError.operationType}
                  </span>
                </div>
                <div className="p-2.5 rounded-lg bg-black/40 border border-rose-500/20">
                  <span className="text-slate-400 block text-[10px]">Etapa da Falha</span>
                  <span className="text-amber-200">
                    {syncState.lastError.stageLabel || 'Escrita direta'}
                  </span>
                </div>
                <div className="p-2.5 rounded-lg bg-black/40 border border-rose-500/20 truncate">
                  <span className="text-slate-400 block text-[10px]">Caminho</span>
                  <span className="text-slate-200">{syncState.lastError.path || '—'}</span>
                </div>
              </div>

              <div className="text-xs text-slate-300 font-mono bg-black/50 border border-white/10 rounded-lg p-3 overflow-x-auto">
                <div>Mensagem bruta: {syncState.lastError.message}</div>
                {syncState.lastError.payloadSummary && (
                  <pre className="mt-2 text-[11px] text-slate-400 whitespace-pre-wrap">
                    {JSON.stringify(syncState.lastError.payloadSummary, null, 2)}
                  </pre>
                )}
              </div>
            </div>
          ) : (
            <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-between text-xs text-emerald-200">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>Nenhuma falha recente registrada no banco de dados.</span>
              </div>
              {syncState.lastSyncedAtISO && (
                <span className="font-mono tabular-nums text-emerald-300/80">
                  Última sincronização · {formatShortTimeFromISO(syncState.lastSyncedAtISO)}
                </span>
              )}
            </div>
          )}

          {/* Fila de Operações Pendentes */}
          <div className="tech-surface border border-[#D4AF37]/20 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-xs font-bold uppercase tracking-wider text-white">
                  Fila Local de Reprocessamento ({syncState.queue.length})
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Operações salvas localmente quando há falha de permissão, rede ou transação.
                </p>
              </div>
              {syncState.queue.length > 0 && (
                <button
                  type="button"
                  disabled={syncingAll}
                  onClick={handleSyncAll}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 tech-btn-gold text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncingAll ? 'animate-spin' : ''}`} />
                  <span>{syncingAll ? 'Sincronizando...' : 'Sincronizar tudo'}</span>
                </button>
              )}
            </div>

            {syncState.queue.length === 0 ? (
              <p className="text-sm text-slate-400 py-4">
                Nenhuma operação pendente na fila local.
              </p>
            ) : (
              <div className="space-y-2.5">
                {syncState.queue.map((op) => (
                  <div
                    key={op.id}
                    className="p-3.5 rounded-lg tech-inset border border-white/10 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span
                          className={`font-semibold ${
                            op.status === 'error' ? 'text-rose-300' : 'text-amber-200'
                          }`}
                        >
                          {op.status === 'error' ? 'Erro' : 'Pendente'}
                        </span>
                        <span className="text-slate-600">·</span>
                        <span className="font-semibold text-white truncate">{op.label}</span>
                        <span className="text-slate-600">·</span>
                        <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                          {formatShortTimeFromISO(op.createdAtISO)} ({op.attempts}x)
                        </span>
                      </div>
                      {op.failedStage && (
                        <p className="text-[11px] font-mono text-amber-300">{op.failedStage}</p>
                      )}
                      {op.lastError && (
                        <p className="text-xs text-rose-300/90 break-words">{op.lastError}</p>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={retryingOpId === op.id}
                        onClick={() => handleRetryOp(op.id)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#F5C451]/15 hover:bg-[#F5C451]/25 text-[#FFF1A8] border border-[#D4AF37]/40 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-60"
                      >
                        <RefreshCw
                          className={`w-3 h-3 ${retryingOpId === op.id ? 'animate-spin' : ''}`}
                        />
                        <span>Tentar novamente</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          removeQueuedOperation(op.id);
                          toast.notify('Item removido da fila local.', 'info');
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-slate-400 hover:text-rose-300 border border-white/10 rounded-lg text-xs cursor-pointer"
                        title="Descartar da fila"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Descartar</span>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Histórico de Erros */}
          <div className="tech-surface border border-white/10 rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-xs font-bold uppercase tracking-wider text-white">
                Histórico Recente de Logs ({syncState.errorHistory.length})
              </h2>
              {syncState.errorHistory.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    clearErrorHistory();
                    toast.notify('Histórico local de logs limpo.', 'info');
                  }}
                  className="text-xs text-slate-400 hover:text-white cursor-pointer"
                >
                  Limpar histórico
                </button>
              )}
            </div>

            {syncState.errorHistory.length === 0 ? (
              <p className="text-sm text-slate-400 py-3">Sem ocorrências registradas.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-slate-400">
                      <th className="text-left py-2 pr-3">Hora</th>
                      <th className="text-left py-2 px-3">Coleção / Etapa</th>
                      <th className="text-left py-2 px-3">Código</th>
                      <th className="text-left py-2 pl-3">Resumo</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10">
                    {syncState.errorHistory.map((err) => (
                      <tr key={err.id}>
                        <td className="py-2 pr-3 font-mono text-slate-400 tabular-nums whitespace-nowrap">
                          {formatShortTimeFromISO(err.timestampISO)}
                        </td>
                        <td className="py-2 px-3 font-mono text-slate-200 whitespace-nowrap">
                          {err.stageLabel || `${err.collection} (${err.operationType})`}
                        </td>
                        <td className="py-2 px-3 font-mono text-rose-300 whitespace-nowrap">
                          {err.code}
                        </td>
                        <td className="py-2 pl-3 text-slate-300">{err.friendlyMessage}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 3. EQUIPE, COMISSÕES E DESCONTOS */}
      {subTab === 'equipe' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            <form
              onSubmit={handleAddQuickStaff}
              className="lg:col-span-5 tech-surface border border-[#D4AF37]/20 rounded-xl p-5 space-y-3"
            >
              <div className="flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-[#F5C451]" />
                <h2 className="text-xs font-bold uppercase tracking-wider text-white">
                  Cadastro Rápido de Colaborador
                </h2>
              </div>

              <div className="space-y-2.5">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Nome completo</label>
                  <input
                    type="text"
                    value={newStaffName}
                    onChange={(e) => setNewStaffName(e.target.value)}
                    placeholder="Ex.: Mariana Silva"
                    className="w-full px-3 py-2 text-sm bg-[#050506] text-white border border-[#D4AF37]/25 rounded-lg focus:outline-none focus:border-[#F5C451]"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-xs text-slate-300 mb-1">Função</label>
                    <select
                      value={newStaffRole}
                      onChange={(e) => setNewStaffRole(e.target.value as StaffRole)}
                      className="w-full px-3 py-2 text-sm bg-[#050506] text-white border border-[#D4AF37]/25 rounded-lg focus:outline-none focus:border-[#F5C451]"
                    >
                      {(Object.keys(ROLE_LABELS) as StaffRole[]).map((role) => (
                        <option key={role} value={role}>
                          {ROLE_LABELS[role]}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs text-slate-300 mb-1">Comissão (%)</label>
                    <input
                      type="number"
                      step="0.5"
                      min={0}
                      max={50}
                      value={newStaffCommission}
                      onChange={(e) => setNewStaffCommission(e.target.value)}
                      className="w-full px-3 py-2 text-sm font-mono bg-[#050506] text-white border border-[#D4AF37]/25 rounded-lg focus:outline-none focus:border-[#F5C451]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs text-slate-300 mb-1">Unidade</label>
                  <select
                    value={newStaffStoreId}
                    onChange={(e) => setNewStaffStoreId(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-[#050506] text-white border border-[#D4AF37]/25 rounded-lg focus:outline-none focus:border-[#F5C451]"
                  >
                    {stores.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <button
                type="submit"
                disabled={savingStaff}
                className="w-full py-2.5 tech-btn-gold text-xs font-semibold rounded-lg cursor-pointer disabled:opacity-60"
              >
                {savingStaff ? 'Salvando...' : 'Adicionar Colaborador'}
              </button>
            </form>

            <div className="lg:col-span-7 tech-surface border border-white/10 rounded-xl p-5 space-y-3">
              <h2 className="text-xs font-bold uppercase tracking-wider text-white">
                Limites de Desconto por Cargo (Autorização PDV / O.S.)
              </h2>
              <div className="overflow-x-auto">
                <table className="w-full text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-slate-400">
                      <th className="text-left py-2 pr-3">Cargo</th>
                      <th className="text-right py-2 px-3">Limite Autônomo</th>
                      <th className="text-left py-2 pl-3">Regra</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10">
                    {(Object.keys(ROLE_DISCOUNT_LIMITS) as StaffRole[]).map((role) => (
                      <tr key={role}>
                        <td className="py-2 pr-3 font-medium text-white">{ROLE_LABELS[role]}</td>
                        <td className="py-2 px-3 text-right font-mono font-semibold text-[#F5C451] tabular-nums">
                          {ROLE_DISCOUNT_LIMITS[role]}%
                        </td>
                        <td className="py-2 pl-3 text-xs text-slate-400">
                          {role === 'gerente'
                            ? 'Alçada total gerencial + auditoria'
                            : 'Acima deste limite exige registro de auditoria'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* Lista de Equipe + Edição Inline de Comissão */}
          <div className="tech-surface border border-white/10 rounded-xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xs font-bold uppercase tracking-wider text-white">
                Equipe Cadastrada ({staff.length}) &amp; Ajuste Rápido de Comissão
              </h2>
              {onNavigateToSettings && (
                <button
                  type="button"
                  onClick={onNavigateToSettings}
                  className="text-xs font-semibold text-[#F5C451] hover:underline cursor-pointer"
                >
                  Gerenciar lojas e permissões completas
                </button>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs sm:text-sm">
                <thead>
                  <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-slate-400">
                    <th className="text-left py-2 pr-3">Colaborador</th>
                    <th className="text-left py-2 px-3">Cargo</th>
                    <th className="text-left py-2 px-3">Status</th>
                    <th className="text-right py-2 pl-3">Comissão (%)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {staff.map((m) => (
                    <tr key={m.id}>
                      <td className="py-2.5 pr-3 font-medium text-white">{m.name}</td>
                      <td className="py-2.5 px-3 text-slate-300">{ROLE_LABELS[m.role]}</td>
                      <td className="py-2.5 px-3">
                        <span className={m.active ? 'text-emerald-300' : 'text-slate-500'}>
                          {m.active ? 'Ativo' : 'Inativo'}
                        </span>
                      </td>
                      <td className="py-2.5 pl-3 text-right">
                        <div className="inline-flex items-center gap-1.5 justify-end">
                          <input
                            type="number"
                            step="0.5"
                            min={0}
                            max={50}
                            value={commissionDrafts[m.id] ?? String(m.commissionRate)}
                            onChange={(e) =>
                              setCommissionDrafts((prev) => ({ ...prev, [m.id]: e.target.value }))
                            }
                            className="w-16 px-2 py-1 text-right font-mono text-xs bg-[#050506] text-white border border-[#D4AF37]/25 rounded"
                          />
                          <button
                            type="button"
                            onClick={() => handleSaveStaffCommission(m)}
                            className="px-2.5 py-1 text-xs font-semibold bg-[#F5C451]/15 text-[#FFF1A8] border border-[#D4AF37]/35 rounded hover:bg-[#F5C451]/25 cursor-pointer"
                          >
                            Salvar
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {/* Ranking de Comissões */}
          {staffCommissionRanking.length > 0 && (
            <div className="tech-surface border border-white/10 rounded-xl p-5 space-y-3">
              <h2 className="text-xs font-bold uppercase tracking-wider text-white">
                Apuração de Vendas &amp; Comissões por Vendedor
              </h2>
              <div className="overflow-x-auto">
                <table className="w-full text-xs sm:text-sm">
                  <thead>
                    <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-slate-400">
                      <th className="text-left py-2 pr-3">Vendedor</th>
                      <th className="text-right py-2 px-3">Vendas</th>
                      <th className="text-right py-2 px-3">Volume Vendido</th>
                      <th className="text-right py-2 pl-3">Comissão Apurada</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10">
                    {staffCommissionRanking.map((row) => (
                      <tr key={row.name}>
                        <td className="py-2 pr-3 font-medium text-white">{row.name}</td>
                        <td className="py-2 px-3 text-right font-mono text-slate-300 tabular-nums">
                          {row.salesCount}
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
            </div>
          )}
        </div>
      )}

      {/* 4. AUDITORIA & EXPORTAÇÃO */}
      {subTab === 'auditoria' && (
        <div className="space-y-5">
          {/* Central de Backup e Exportação */}
          <div className="tech-surface border border-[#D4AF37]/25 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-xs font-bold uppercase tracking-wider text-white">
                  Backup Completo &amp; Exportação Compatível SQL / Planilha
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  Baixe todos os registros normalizados em JSON ou relatórios individuais em CSV (UTF-8).
                </p>
              </div>
              <button
                type="button"
                onClick={handleExportFullJsonBackup}
                className="inline-flex items-center gap-2 px-4 py-2 tech-btn-gold text-xs font-semibold rounded-lg cursor-pointer"
              >
                <FileJson className="w-4 h-4" />
                <span>Backup Completo JSON (Compatível SQL)</span>
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              <button
                type="button"
                onClick={() =>
                  exportCsvWithBom(
                    `ideal-vendas-${today}.csv`,
                    ['Numero', 'Cliente', 'Vendedor', 'Meio', 'Parcelas', 'Total', 'Desconto', 'Fiscal', 'Status'],
                    scopedSales.map((s) => [
                      s.saleNumber,
                      s.customerName,
                      s.sellerName || '',
                      PAYMENT_LABELS[s.paymentMethod],
                      s.installmentsCount,
                      s.totalAmount.toFixed(2),
                      s.discountAmount.toFixed(2),
                      s.fiscalNumber || s.fiscalStatus,
                      s.status,
                    ])
                  )
                }
                className="px-3 py-2 tech-inset border border-white/10 hover:border-[#D4AF37]/45 rounded-lg text-xs text-slate-200 hover:text-white cursor-pointer text-left"
              >
                CSV Vendas ({scopedSales.length})
              </button>

              <button
                type="button"
                onClick={() =>
                  exportCsvWithBom(
                    `ideal-ordens-${today}.csv`,
                    ['OS', 'Cliente', 'Armacao', 'Lente', 'Status', 'Total', 'Sinal', 'Entrega'],
                    scopedOrders.map((o) => [
                      o.orderNumber,
                      o.customerName,
                      o.frameDescription,
                      o.lensDescription,
                      OS_STATUS_LABELS[o.status],
                      o.totalAmount.toFixed(2),
                      (o.depositAmount || 0).toFixed(2),
                      o.dueDate || '',
                    ])
                  )
                }
                className="px-3 py-2 tech-inset border border-white/10 hover:border-[#D4AF37]/45 rounded-lg text-xs text-slate-200 hover:text-white cursor-pointer text-left"
              >
                CSV Ordens ({scopedOrders.length})
              </button>

              <button
                type="button"
                onClick={() =>
                  exportCsvWithBom(
                    `ideal-crediario-${today}.csv`,
                    ['Venda', 'Cliente', 'Parcela', 'Vencimento', 'Valor', 'Status', 'PagoEm'],
                    scopedInstallments.map((i) => [
                      i.saleNumber,
                      i.customerName,
                      `${i.installmentNumber}/${i.totalInstallments}`,
                      i.dueDate,
                      i.amount.toFixed(2),
                      i.status,
                      i.paidDate || '',
                    ])
                  )
                }
                className="px-3 py-2 tech-inset border border-white/10 hover:border-[#D4AF37]/45 rounded-lg text-xs text-slate-200 hover:text-white cursor-pointer text-left"
              >
                CSV Carnê ({scopedInstallments.length})
              </button>

              <button
                type="button"
                onClick={() =>
                  exportCsvWithBom(
                    `ideal-clientes-${today}.csv`,
                    ['Nome', 'Telefone', 'CPF', 'Nascimento', 'Convenio', 'UltimoExame'],
                    scopedCustomers.map((c) => [
                      c.name,
                      c.phone,
                      c.cpf || '',
                      c.birthDate || '',
                      c.convenio || '',
                      c.lastExamDate || '',
                    ])
                  )
                }
                className="px-3 py-2 tech-inset border border-white/10 hover:border-[#D4AF37]/45 rounded-lg text-xs text-slate-200 hover:text-white cursor-pointer text-left"
              >
                CSV Clientes ({scopedCustomers.length})
              </button>

              <button
                type="button"
                onClick={() =>
                  exportCsvWithBom(
                    `ideal-estoque-${today}.csv`,
                    ['SKU', 'CodigoBarras', 'Produto', 'Categoria', 'Custo', 'Venda', 'Estoque', 'Reservado'],
                    scopedProducts.map((p) => [
                      p.sku,
                      p.barcode,
                      p.name,
                      p.category,
                      p.costPrice.toFixed(2),
                      p.salePrice.toFixed(2),
                      p.stockQty,
                      p.reservedQty || 0,
                    ])
                  )
                }
                className="px-3 py-2 tech-inset border border-white/10 hover:border-[#D4AF37]/45 rounded-lg text-xs text-slate-200 hover:text-white cursor-pointer text-left"
              >
                CSV Estoque ({scopedProducts.length})
              </button>

              <button
                type="button"
                onClick={() =>
                  exportCsvWithBom(
                    `ideal-auditoria-${today}.csv`,
                    ['DataISO', 'Acao', 'Autor', 'Cargo', 'Alvo', 'Detalhes'],
                    scopedAuditLogs.map((a) => [
                      a.createdAtISO,
                      AUDIT_ACTION_LABELS[a.action] || a.action,
                      a.actorName,
                      a.actorRole,
                      a.targetLabel,
                      a.details,
                    ])
                  )
                }
                className="px-3 py-2 tech-inset border border-white/10 hover:border-[#D4AF37]/45 rounded-lg text-xs text-slate-200 hover:text-white cursor-pointer text-left"
              >
                CSV Auditoria ({scopedAuditLogs.length})
              </button>
            </div>
          </div>

          {/* Trilha de Auditoria */}
          <div className="tech-surface border border-white/10 rounded-xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-xs font-bold uppercase tracking-wider text-white">
                Trilha de Auditoria Gerencial ({filteredAuditLogs.length})
              </h2>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={auditFilterAction}
                  onChange={(e) => setAuditFilterAction(e.target.value as 'all' | AuditActionType)}
                  className="px-3 py-1.5 text-xs bg-[#050506] text-white border border-[#D4AF37]/25 rounded-lg focus:outline-none focus:border-[#F5C451]"
                >
                  <option value="all">Todas as ações</option>
                  {(Object.keys(AUDIT_ACTION_LABELS) as AuditActionType[]).map((action) => (
                    <option key={action} value={action}>
                      {AUDIT_ACTION_LABELS[action]}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  value={auditSearch}
                  onChange={(e) => setAuditSearch(e.target.value)}
                  placeholder="Filtrar autor, O.S. ou detalhe..."
                  className="px-3 py-1.5 text-xs bg-[#050506] text-white border border-[#D4AF37]/25 rounded-lg focus:outline-none focus:border-[#F5C451]"
                />
              </div>
            </div>

            {filteredAuditLogs.length === 0 ? (
              <p className="text-sm text-slate-400 py-4">Nenhum evento de auditoria encontrado.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-white/10 text-[11px] uppercase tracking-wider text-slate-400">
                      <th className="text-left py-2 pr-3">Data / Hora</th>
                      <th className="text-left py-2 px-3">Ação</th>
                      <th className="text-left py-2 px-3">Autor</th>
                      <th className="text-left py-2 px-3">Alvo</th>
                      <th className="text-left py-2 pl-3">Detalhes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10">
                    {filteredAuditLogs.slice(0, 60).map((entry) => (
                      <tr key={entry.id}>
                        <td className="py-2 pr-3 font-mono text-slate-400 tabular-nums whitespace-nowrap">
                          {entry.createdAtISO?.slice(0, 16).replace('T', ' ')}
                        </td>
                        <td className="py-2 px-3 font-semibold text-[#F5C451] whitespace-nowrap">
                          {AUDIT_ACTION_LABELS[entry.action] || entry.action}
                        </td>
                        <td className="py-2 px-3 text-white whitespace-nowrap">
                          {entry.actorName} ({entry.actorRole})
                        </td>
                        <td className="py-2 px-3 font-mono text-slate-200 whitespace-nowrap">
                          {entry.targetLabel}
                        </td>
                        <td className="py-2 pl-3 text-slate-300">{entry.details}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 1B. RELATÓRIOS DIÁRIOS */}
      {subTab === 'relatorios_diarios' && (
        <ManagerDailyReportsPanel
          shop={shop}
          stores={stores}
          orders={orders}
          sales={sales}
          installments={installments}
          payables={payables}
          cashRegisters={cashRegisters}
          products={products}
          activeStoreId={activeStoreId}
          onAskGemini={onAskGemini}
        />
      )}

      {/* 1C. GESTÃO DE COMISSÕES DE VENDEDORES */}
      {subTab === 'comissoes' && (
        <ManagerCommissionsPanel
          uid={uid}
          shop={shop}
          stores={stores}
          staff={staff}
          sales={sales}
          orders={orders}
          products={products}
          commissionPayouts={commissionPayouts}
          activeStoreId={activeStoreId}
          repoMode={repoMode}
          onAskGemini={onAskGemini}
        />
      )}

      {/* 1D. EXPOSITOR 3D DE ÓCULOS (EXCLUSIVO GERENTE & DONO) */}
      {subTab === 'expositor' && (
        <Eyewear3DShowcase shopName={shop.name} products={scopedProducts} />
      )}

      {/* Modal Alterar Login e Senha do Gerente/Dono */}
      {showCredsModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="tech-surface gold-rim border rounded-xl max-w-md w-full p-6 space-y-4 shadow-2xl ideal-pop">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-[#F5C451]" />
                <h3 className="font-display text-base font-bold text-white">
                  Alterar Login e Senha do Gerente
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowCredsModal(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleUpdateManagerCredentials} noValidate className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Senha atual *
                </label>
                <input
                  type="password"
                  autoComplete="current-password"
                  value={currentCredsPass}
                  onChange={(e) => setCurrentCredsPass(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-[#050506] border border-[#D4AF37]/25 text-white rounded-lg focus:outline-none focus:border-[#F5C451]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Novo login *
                </label>
                <input
                  type="text"
                  maxLength={60}
                  value={nextCredsLogin}
                  onChange={(e) => setNextCredsLogin(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-[#050506] border border-[#D4AF37]/25 text-white rounded-lg focus:outline-none focus:border-[#F5C451]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Nova senha (mín. 6 caracteres) *
                </label>
                <input
                  type="password"
                  autoComplete="new-password"
                  maxLength={64}
                  value={nextCredsPass}
                  onChange={(e) => setNextCredsPass(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-[#050506] border border-[#D4AF37]/25 text-white rounded-lg focus:outline-none focus:border-[#F5C451]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Confirmar nova senha *
                </label>
                <input
                  type="password"
                  autoComplete="new-password"
                  maxLength={64}
                  value={nextCredsConfirm}
                  onChange={(e) => setNextCredsConfirm(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-[#050506] border border-[#D4AF37]/25 text-white rounded-lg focus:outline-none focus:border-[#F5C451]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCredsModal(false)}
                  className="px-3.5 py-2 text-xs font-medium text-slate-300 bg-white/[0.04] border border-white/15 rounded-lg hover:bg-white/[0.08] cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingCreds}
                  className="px-4 py-2 text-xs font-semibold tech-btn-gold rounded-lg disabled:opacity-60 cursor-pointer"
                >
                  {savingCreds ? 'Salvando...' : 'Atualizar Acesso'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
