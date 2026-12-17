import React, { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import {
  collection,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import {
  AlertTriangle,
  BellRing,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Clock,
  Eye,
  Film,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Percent,
  Plus,
  ScanLine,
  Search,
  Settings,
  ShieldCheck,
  ShoppingCart,
  Sparkles,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { doc, serverTimestamp, setDoc } from 'firebase/firestore';
import {
  auth,
  db,
  getFriendlyFirestoreError,
  logFirestoreError,
  OperationType,
} from './lib/firebase';
import { ToastProvider } from './lib/toast';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LoginScreen } from './components/LoginScreen';
import { OnboardingView } from './components/OnboardingView';
import { DashboardView } from './components/DashboardView';
import { CustomersView } from './components/CustomersView';
import { ServiceOrdersView } from './components/ServiceOrdersView';
import { InventoryView } from './components/InventoryView';
import { PosFinanceView } from './components/PosFinanceView';
import { CollectionsView } from './components/CollectionsView';
import { SettingsView } from './components/SettingsView';
import { GoalsView } from './components/GoalsView';
import { PromotionsView } from './components/PromotionsView';
import { AppointmentsView } from './components/AppointmentsView';
import { PostSaleView } from './components/PostSaleView';
import { MarketingView } from './components/MarketingView';
import { ReportsView } from './components/ReportsView';
import { OpticalShowcaseView } from './components/OpticalShowcaseView';
import { ManagerPortalView } from './components/ManagerPortalView';
import { GeminiAssistantDrawer } from './components/GeminiAssistantDrawer';
import { IdealBrandMark } from './components/IdealBrandMark';
import { SystemIntroVideo } from './components/SystemIntroVideo';
import { useSyncQueueState } from './lib/syncQueue';
import {
  Appointment,
  AuditActionType,
  AuditLogEntry,
  BillingRule,
  CashRegisterSession,
  CommissionPayout,
  Customer,
  CustomerDocument,
  Installment,
  PayableBill,
  PostSaleFollowup,
  Prescription,
  Product,
  ProductMedia,
  Promotion,
  ROLE_LABELS,
  Sale,
  SalesGoal,
  ServiceOrder,
  Shop,
  StaffGoal,
  StaffMember,
  StoreUnit,
  formatBRL,
  makeSafeId,
} from './types/optical';

export const BRAND_LOGO_URL =
  '/assets/aistudio/Gemini_Generated_Image_8fcb827af480ce7d_e362f12e.jpeg';

type NavTab =
  | 'dashboard'
  | 'lancar_os'
  | 'os'
  | 'pedidos'
  | 'etapas'
  | 'pdv'
  | 'bip'
  | 'financeiro'
  | 'clientes'
  | 'demonstrador'
  | 'atendimentos'
  | 'pos_venda'
  | 'cobrancas'
  | 'estoque'
  | 'metas'
  | 'relatorios'
  | 'promocoes'
  | 'marketing'
  | 'gerente'
  | 'config';

interface NavItem {
  id: NavTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface NavSection {
  title: string;
  items: NavItem[];
}

const NAV_SECTIONS: NavSection[] = [
  {
    title: 'Operação',
    items: [
      { id: 'pdv', label: 'Vendas / Caixa (PDV)', icon: ShoppingCart },
      { id: 'os', label: 'Ordens de Serviço', icon: ClipboardList },
      { id: 'clientes', label: 'Clientes', icon: Users },
    ],
  },
  {
    title: 'Atendimento',
    items: [
      { id: 'demonstrador', label: 'Demonstrador de Lentes', icon: Eye },
      { id: 'atendimentos', label: 'Agenda e Pós-Venda', icon: CalendarClock },
      { id: 'cobrancas', label: 'Cobranças WhatsApp', icon: BellRing },
    ],
  },
  {
    title: 'Estoque',
    items: [
      { id: 'estoque', label: 'Produtos e Estoque', icon: Package },
      { id: 'bip', label: 'Leitor Bip', icon: ScanLine },
    ],
  },
  {
    title: 'Gestão',
    items: [
      { id: 'dashboard', label: 'Visão Geral', icon: LayoutDashboard },
      { id: 'financeiro', label: 'Financeiro e Carnê', icon: Wallet },
      { id: 'promocoes', label: 'Promoções e Marketing', icon: Percent },
      { id: 'gerente', label: 'Área do Gerente', icon: ShieldCheck },
      { id: 'config', label: 'Lojas e Equipe', icon: Settings },
    ],
  },
];

function isNavItemActive(itemId: NavTab, current: NavTab): boolean {
  if (itemId === 'pdv') return current === 'pdv' || current === 'lancar_os';
  if (itemId === 'os') return current === 'os' || current === 'pedidos' || current === 'etapas';
  if (itemId === 'atendimentos') return current === 'atendimentos' || current === 'pos_venda';
  if (itemId === 'dashboard') {
    return current === 'dashboard' || current === 'metas' || current === 'relatorios';
  }
  if (itemId === 'promocoes') return current === 'promocoes' || current === 'marketing';
  return current === itemId;
}

function MainWorkspace() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [shopLoading, setShopLoading] = useState(true);
  const [shop, setShop] = useState<Shop | null>(null);

  const [stores, setStores] = useState<StoreUnit[]>([]);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [customerDocuments, setCustomerDocuments] = useState<CustomerDocument[]>([]);
  const [prescriptions, setPrescriptions] = useState<Prescription[]>([]);
  const [orders, setOrders] = useState<ServiceOrder[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [productMedia, setProductMedia] = useState<ProductMedia[]>([]);
  const [sales, setSales] = useState<Sale[]>([]);
  const [installments, setInstallments] = useState<Installment[]>([]);
  const [billingRules, setBillingRules] = useState<BillingRule[]>([]);
  const [promotions, setPromotions] = useState<Promotion[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [salesGoals, setSalesGoals] = useState<SalesGoal[]>([]);
  const [staffGoals, setStaffGoals] = useState<StaffGoal[]>([]);
  const [postSales, setPostSales] = useState<PostSaleFollowup[]>([]);
  const [cashRegisters, setCashRegisters] = useState<CashRegisterSession[]>([]);
  const [payables, setPayables] = useState<PayableBill[]>([]);
  const [commissionPayouts, setCommissionPayouts] = useState<CommissionPayout[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);

  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [activeStoreId, setActiveStoreId] = useState<string>('all');
  const [activeStaffId, setActiveStaffId] = useState<string>('');
  const [managerUnlocked, setManagerUnlocked] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [showIntro, setShowIntro] = useState<boolean>(() => {
    try {
      return sessionStorage.getItem('ideal_intro_seen') !== '1';
    } catch {
      return true;
    }
  });
  const [manualReplayIntro, setManualReplayIntro] = useState(false);
  const [introExiting, setIntroExiting] = useState(false);
  const [showQuickSearch, setShowQuickSearch] = useState(false);
  const [quickSearchQuery, setQuickSearchQuery] = useState('');

  const [prefillOrder, setPrefillOrder] = useState<{
    customer: Customer;
    prescription?: Prescription;
  } | null>(null);
  const [openNewOSSignal, setOpenNewOSSignal] = useState(0);
  const [prefillPOS, setPrefillPOS] = useState<ServiceOrder | null>(null);
  const [prefillPromo, setPrefillPromo] = useState<Promotion | null>(null);
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [syncError, setSyncError] = useState('');
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [assistantPrompt, setAssistantPrompt] = useState<string | null>(null);
  const syncState = useSyncQueueState();

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  const uid = user?.uid;

  useEffect(() => {
    if (!authReady || !uid) {
      setShop(null);
      setProductMedia([]);
      setManagerUnlocked(false);
      setShopLoading(false);
      return;
    }

    setShopLoading(true);
    const q = query(collection(db, 'shops'), where('ownerId', '==', uid), limit(1));
    const unsub = onSnapshot(
      q,
      (snap) => {
        setSyncError('');
        if (snap.empty) {
          setShop(null);
        } else {
          const d = snap.docs[0];
          setShop({ id: d.id, ...(d.data() as Omit<Shop, 'id'>) });
        }
        setShopLoading(false);
      },
      (err) => {
        setShopLoading(false);
        logFirestoreError(err, OperationType.LIST, 'shops');
        setSyncError(getFriendlyFirestoreError(err));
      }
    );
    return unsub;
  }, [authReady, uid, refreshTrigger]);

  const shopId = shop?.id;

  useEffect(() => {
    if (!shopId || !uid) return;

    const subscribeCol = <T extends { id: string }>(
      colName: string,
      setter: React.Dispatch<React.SetStateAction<T[]>>,
      sortField?: string
    ) => {
      const colQuery = query(
        collection(db, 'shops', shopId, colName),
        where('ownerId', '==', uid),
        limit(500)
      );
      return onSnapshot(
        colQuery,
        (snap) => {
          const list = snap.docs.map(
            (d) =>
              ({
                id: d.id,
                ...(d.data() as Omit<T, 'id'>),
              }) as T
          );
          if (sortField) {
            list.sort((a, b) => {
              const av = (a as Record<string, unknown>)[sortField];
              const bv = (b as Record<string, unknown>)[sortField];
              const at = (av as { seconds?: number } | undefined)?.seconds || 0;
              const bt = (bv as { seconds?: number } | undefined)?.seconds || 0;
              return bt - at;
            });
          }
          setter(list);
        },
        (err) => {
          logFirestoreError(err, OperationType.LIST, `shops/${shopId}/${colName}`);
          setSyncError(getFriendlyFirestoreError(err));
        }
      );
    };

    const unsubs = [
      subscribeCol<StoreUnit>('stores', setStores),
      subscribeCol<StaffMember>('staff', setStaff),
      subscribeCol<Customer>('customers', setCustomers, 'createdAt'),
      subscribeCol<CustomerDocument>('customerDocuments', setCustomerDocuments, 'createdAt'),
      subscribeCol<Prescription>('prescriptions', setPrescriptions, 'createdAt'),
      subscribeCol<ServiceOrder>('serviceOrders', setOrders, 'createdAt'),
      subscribeCol<Product>('products', setProducts, 'createdAt'),
      subscribeCol<ProductMedia>('productMedia', setProductMedia),
      subscribeCol<Sale>('sales', setSales, 'createdAt'),
      subscribeCol<Installment>('installments', setInstallments),
      subscribeCol<BillingRule>('billingRules', setBillingRules),
      subscribeCol<Promotion>('promotions', setPromotions, 'createdAt'),
      subscribeCol<Appointment>('appointments', setAppointments),
      subscribeCol<SalesGoal>('salesGoals', setSalesGoals),
      subscribeCol<StaffGoal>('staffGoals', setStaffGoals),
      subscribeCol<PostSaleFollowup>('postSales', setPostSales),
      subscribeCol<CashRegisterSession>('cashRegisters', setCashRegisters, 'createdAt'),
      subscribeCol<PayableBill>('payables', setPayables, 'createdAt'),
      subscribeCol<CommissionPayout>('commissionPayouts', setCommissionPayouts, 'createdAt'),
      subscribeCol<AuditLogEntry>('auditLogs', setAuditLogs, 'createdAt'),
    ];

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [shopId, uid]);

  const productMediaMap = useMemo(() => {
    const map: Record<string, string> = {};
    productMedia.forEach((item) => {
      const key = item.productId || item.id;
      if (key && item.dataUrl) {
        map[key] = item.dataUrl;
      }
    });
    return map;
  }, [productMedia]);

  useEffect(() => {
    if (staff.length > 0 && !activeStaffId) {
      const firstActive = staff.find((s) => s.active) || staff[0];
      if (firstActive) setActiveStaffId(firstActive.id);
    }
  }, [staff, activeStaffId]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShowQuickSearch((prev) => !prev);
        return;
      }
      if (e.key === '/' && !isInput && !showIntro) {
        e.preventDefault();
        setShowQuickSearch(true);
        return;
      }
      if (e.key === 'Escape' && showQuickSearch) {
        setShowQuickSearch(false);
        return;
      }
      if (e.key === 'F2' && !showIntro) {
        e.preventDefault();
        setActiveTab('pdv');
        return;
      }
      if (e.key === 'F4' && !showIntro) {
        e.preventDefault();
        setActiveTab('lancar_os');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showQuickSearch, showIntro]);

  if (!authReady || shopLoading) {
    return (
      <div className="min-h-screen tech-canvas flex items-center justify-center">
        <div className="tech-surface gold-rim border rounded-xl px-6 py-5 flex items-center gap-3 shadow-2xl">
          <div className="w-4 h-4 border-2 border-[#F5C451] border-t-transparent rounded-full animate-spin" />
          <p className="text-sm font-medium text-[#F5F2EB]">Carregando sistema...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return <LoginScreen />;
  }

  if (!shop) {
    return (
      <OnboardingView
        uid={user.uid}
        onCreated={() => setRefreshTrigger((n) => n + 1)}
      />
    );
  }

  const activeStaff = staff.find((s) => s.id === activeStaffId);
  const openGeminiWithPrompt = (prompt?: string) => {
    if (prompt) setAssistantPrompt(prompt);
    setAssistantOpen(true);
  };
  const currentHeaderTitle =
    activeTab === 'gerente'
      ? 'Área do Gerente & Governança'
      : NAV_SECTIONS.flatMap((s) => s.items).find((i) => isNavItemActive(i.id, activeTab))?.label ||
        'Visão Geral';

  const logAuditEvent = async (params: {
    action: AuditActionType;
    targetType: string;
    targetLabel: string;
    details: string;
    storeId?: string;
  }) => {
    if (!shop || !user) return;
    const storeIdToSave =
      params.storeId && params.storeId !== 'all'
        ? params.storeId
        : activeStoreId !== 'all'
        ? activeStoreId
        : stores[0]?.id || 'store_matriz';
    const actorName = (activeStaff?.name || user.displayName || user.email || 'Operador').slice(0, 80);
    const actorRole = (activeStaff ? ROLE_LABELS[activeStaff.role] : 'Gerente').slice(0, 40);
    const id = makeSafeId('aud');
    try {
      await setDoc(doc(db, 'shops', shop.id, 'auditLogs', id), {
        ownerId: user.uid,
        storeId: storeIdToSave,
        action: params.action,
        actorName,
        actorRole,
        targetType: params.targetType.slice(0, 40),
        targetLabel: params.targetLabel.slice(0, 120),
        details: params.details.slice(0, 400),
        createdAtISO: new Date().toISOString().slice(0, 19),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      logFirestoreError(error, OperationType.CREATE, `shops/${shop.id}/auditLogs`);
    }
  };

  const quickQuery = quickSearchQuery.trim().toLowerCase();
  const quickCustomers = quickQuery
    ? customers
        .filter(
          (c) =>
            c.name.toLowerCase().includes(quickQuery) ||
            c.phone.toLowerCase().includes(quickQuery) ||
            (c.cpf || '').toLowerCase().includes(quickQuery)
        )
        .slice(0, 4)
    : [];
  const quickOrders = quickQuery
    ? orders
        .filter(
          (o) =>
            o.orderNumber.toLowerCase().includes(quickQuery) ||
            o.customerName.toLowerCase().includes(quickQuery) ||
            o.frameDescription.toLowerCase().includes(quickQuery)
        )
        .slice(0, 4)
    : [];
  const quickProducts = quickQuery
    ? products
        .filter(
          (p) =>
            p.name.toLowerCase().includes(quickQuery) ||
            p.sku.toLowerCase().includes(quickQuery) ||
            p.barcode.toLowerCase().includes(quickQuery)
        )
        .slice(0, 4)
    : [];

  const workspaceTransitionClass = showIntro
    ? introExiting
      ? 'ideal-system-enter'
      : 'opacity-0 pointer-events-none'
    : '';

  return (
    <div className="min-h-screen tech-canvas text-[#F5F2EB] flex">
      {showIntro && (
        <SystemIntroVideo
          manualReplay={manualReplayIntro}
          onTransitionStart={() => setIntroExiting(true)}
          onFinish={() => {
            try {
              sessionStorage.setItem('ideal_intro_seen', '1');
            } catch {
              // Ignore storage block
            }
            setShowIntro(false);
            setManualReplayIntro(false);
            setIntroExiting(false);
          }}
        />
      )}

      {/* Sidebar Preto Piano & Dourado Reluzente */}
      <aside className={`hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 tech-sidebar no-print ${workspaceTransitionClass}`}>
        <div className="px-4 py-4 border-b border-[#D4AF37]/20">
          <IdealBrandMark shopName={shop.name} variant="navy" />
        </div>

        <nav aria-label="Menu principal" className="flex-1 px-3 py-3 space-y-4 overflow-y-auto">
          {NAV_SECTIONS.map((section) => (
            <div key={section.title} className="space-y-1">
              <p className="px-3 pb-0.5 text-[10px] font-bold uppercase tracking-wider text-[#F5C451]/90">
                {section.title}
              </p>
              {section.items.map((item) => {
                const Icon = item.icon;
                const active = isNavItemActive(item.id, activeTab);
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    aria-current={active ? 'page' : undefined}
                    className={`w-full min-h-[36px] flex items-center gap-2.5 px-3 py-1.5 rounded-lg text-[13px] font-medium ideal-pill-pop cursor-pointer whitespace-nowrap transition-colors ${
                      active
                        ? 'tech-nav-active font-semibold'
                        : 'text-slate-300 hover:bg-[#F5C451]/10 hover:text-white'
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        active ? 'text-[#050506]' : 'text-slate-400'
                      }`}
                    />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </nav>

        <div className="p-4 border-t border-[#D4AF37]/20 space-y-2.5 bg-[#030304]/90">
          <div className="text-xs">
            <p className="font-semibold text-white truncate">{user.displayName || user.email}</p>
            <p className="text-slate-400 truncate text-[11px]">{user.email}</p>
          </div>
          <button
            type="button"
            onClick={() => signOut(auth)}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-1.5 text-xs font-medium text-slate-200 bg-white/[0.04] border border-[#D4AF37]/25 rounded-lg hover:bg-[#F5C451]/10 hover:border-[#F5C451]/50 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5 text-[#F5C451]" />
            <span>Sair da conta</span>
          </button>
        </div>
      </aside>

      {/* Drawer Mobile */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div
            className="fixed inset-0 bg-black/75 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-68 max-w-full tech-sidebar h-full flex flex-col shadow-2xl ideal-pop">
            <div className="px-4 py-3.5 flex items-center justify-between gap-2 border-b border-[#D4AF37]/20">
              <IdealBrandMark shopName={shop.name} compact variant="navy" />
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-white/[0.08]"
                aria-label="Fechar menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav aria-label="Menu mobile" className="flex-1 p-3 space-y-4 overflow-y-auto">
              {NAV_SECTIONS.map((section) => (
                <div key={section.title} className="space-y-1">
                  <p className="px-3 pb-0.5 text-[10px] font-bold uppercase tracking-wider text-[#F5C451]/90">
                    {section.title}
                  </p>
                  {section.items.map((item) => {
                    const Icon = item.icon;
                    const active = isNavItemActive(item.id, activeTab);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setActiveTab(item.id);
                          setMobileMenuOpen(false);
                        }}
                        className={`w-full min-h-[40px] flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium ${
                          active
                            ? 'tech-nav-active font-semibold'
                            : 'text-slate-300 hover:bg-[#F5C451]/10 hover:text-white'
                        }`}
                      >
                        <Icon
                          className={`w-4 h-4 shrink-0 ${
                            active ? 'text-[#050506]' : 'text-slate-400'
                          }`}
                        />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              ))}
            </nav>
            <div className="p-4 border-t border-[#D4AF37]/20">
              <button
                type="button"
                onClick={() => signOut(auth)}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-200 bg-white/[0.04] border border-[#D4AF37]/25 rounded-lg hover:bg-[#F5C451]/10"
              >
                <LogOut className="w-3.5 h-3.5 text-[#F5C451]" />
                <span>Sair</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Área Principal Dark Textured */}
      <div className={`flex-1 lg:pl-64 flex flex-col min-w-0 pb-16 md:pb-0 ${workspaceTransitionClass}`}>
        {/* Top Header */}
        <header className="h-14 sm:h-16 tech-header px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-30 no-print backdrop-blur-md">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 text-slate-300 hover:text-white rounded-lg border border-[#D4AF37]/25 bg-[#0B0A09]"
              aria-label="Abrir menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="lg:hidden shrink-0">
              <IdealBrandMark shopName={shop.name} compact variant="navy" />
            </div>
            <span className="hidden lg:inline text-sm font-semibold text-[#F5F2EB] truncate">
              {currentHeaderTitle}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setShowQuickSearch(true)}
              title="Busca instantânea por CPF, cliente, O.S. ou código de barras (Ctrl+K)"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-300 bg-[#0B0A09] border border-[#D4AF37]/22 rounded-lg hover:bg-[#F5C451]/10 hover:border-[#F5C451]/55 hover:text-white cursor-pointer"
            >
              <Search className="w-3.5 h-3.5 text-[#F5C451]" />
              <span className="hidden xl:inline">Buscar</span>
              <span className="hidden sm:inline font-mono text-[10px] text-slate-400">Ctrl+K</span>
            </button>

            <button
              type="button"
              onClick={() => openGeminiWithPrompt()}
              title="Abrir Assistente Gemini da Ótica"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#FFF0A5] bg-[#0B0A09] border border-[#D4AF37]/35 rounded-lg hover:bg-[#F5C451]/15 hover:border-[#F5C451]/70 cursor-pointer whitespace-nowrap"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#F5C451]" />
              <span className="hidden sm:inline">Assistente IA</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setIntroExiting(false);
                setManualReplayIntro(true);
                setShowIntro(true);
              }}
              title="Assistir vídeo de abertura do sistema"
              className="hidden md:inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-300 bg-[#0B0A09] border border-[#D4AF37]/22 rounded-lg hover:bg-[#F5C451]/10 hover:border-[#F5C451]/55 hover:text-white cursor-pointer"
            >
              <Film className="w-3.5 h-3.5 text-[#F5C451]" />
              <span className="hidden 2xl:inline">Abertura</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('gerente')}
              title="Status da sincronização e logs — Abrir Área do Gerente"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border cursor-pointer tabular-nums transition-colors ${
                syncState.overallStatus === 'error'
                  ? 'bg-rose-500/12 border-rose-500/40 text-rose-200 hover:bg-rose-500/20'
                  : syncState.overallStatus === 'pending'
                  ? 'bg-amber-500/12 border-amber-500/40 text-amber-200 hover:bg-amber-500/20'
                  : 'bg-[#0B0A09] border-[#D4AF37]/22 text-emerald-300 hover:bg-[#F5C451]/10 hover:border-[#F5C451]/55'
              }`}
            >
              {syncState.overallStatus === 'error' ? (
                <>
                  <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                  <span className="hidden sm:inline">{syncState.queue.length} Erro(s)</span>
                </>
              ) : syncState.overallStatus === 'pending' ? (
                <>
                  <Clock className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  <span className="hidden sm:inline">{syncState.queue.length} Pendente(s)</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span className="hidden 2xl:inline">Sincronizado</span>
                </>
              )}
            </button>

            {stores.length > 1 ? (
              <select
                value={activeStoreId}
                onChange={(e) => setActiveStoreId(e.target.value)}
                aria-label="Selecionar unidade"
                className="px-2.5 py-1.5 text-xs font-medium text-slate-200 bg-[#0B0A09] border border-[#D4AF37]/25 rounded-lg max-w-[145px] focus:outline-none focus:border-[#F5C451]"
              >
                <option value="all">Todas unidades ({stores.length})</option>
                {stores.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            ) : (
              <span className="hidden xl:inline text-xs font-medium text-slate-400 whitespace-nowrap">
                {stores[0]?.name || shop.name}
              </span>
            )}

            {staff.length > 0 && (
              <select
                value={activeStaffId}
                onChange={(e) => setActiveStaffId(e.target.value)}
                aria-label="Operador ativo"
                className="px-2.5 py-1.5 text-xs font-medium text-slate-200 bg-[#0B0A09] border border-[#D4AF37]/25 rounded-lg max-w-[110px] sm:max-w-[165px] focus:outline-none focus:border-[#F5C451]"
              >
                {staff
                  .filter((m) => m.active)
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} ({ROLE_LABELS[m.role]})
                    </option>
                  ))}
              </select>
            )}

            {activeTab !== 'lancar_os' && activeTab !== 'pdv' && (
              <button
                type="button"
                onClick={() => setActiveTab('lancar_os')}
                title="Atalho F4"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold tech-btn-gold rounded-lg cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Nova O.S. / Caixa</span>
              </button>
            )}
          </div>
        </header>

        {/* Conteúdo */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {syncError && (
            <div className="mb-4 px-4 py-3 rounded-xl bg-rose-500/12 border border-rose-500/35 flex flex-wrap items-center justify-between gap-3 text-xs text-rose-200 no-print">
              <span>{syncError}</span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setSyncError('');
                    setRefreshTrigger((n) => n + 1);
                  }}
                  className="px-2.5 py-1 rounded bg-rose-500/20 border border-rose-400/40 text-rose-100 font-semibold hover:bg-rose-500/30 cursor-pointer"
                >
                  Reconectar
                </button>
                <button
                  type="button"
                  onClick={() => setSyncError('')}
                  className="px-2 py-1 text-rose-300 hover:text-white cursor-pointer"
                  aria-label="Dispensar aviso"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {(activeTab === 'dashboard' || activeTab === 'metas' || activeTab === 'relatorios') && (
            <div className="space-y-5">
              <div className="flex items-center gap-1 p-1 tech-surface border border-[#D4AF37]/25 rounded-lg w-fit overflow-x-auto max-w-full no-print">
                {(
                  [
                    { id: 'dashboard', label: 'Visão Geral' },
                    { id: 'metas', label: 'Metas da Loja' },
                    { id: 'relatorios', label: 'Relatórios' },
                  ] as { id: NavTab; label: string }[]
                ).map((sub) => (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => setActiveTab(sub.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
                      activeTab === sub.id
                        ? 'tech-nav-active font-semibold'
                        : 'text-slate-300 hover:text-white hover:bg-[#F5C451]/10'
                    }`}
                  >
                    {sub.label}
                  </button>
                ))}
              </div>

              {activeTab === 'dashboard' && (
                <DashboardView
                  shop={shop}
                  orders={orders}
                  products={products}
                  sales={sales}
                  customers={customers}
                  prescriptions={prescriptions}
                  installments={installments}
                  salesGoals={salesGoals}
                  activeStoreId={activeStoreId}
                  onNavigate={(tab) => setActiveTab(tab)}
                  onOpenNewOS={() => setActiveTab('lancar_os')}
                  onAskGemini={openGeminiWithPrompt}
                />
              )}

              {activeTab === 'metas' && (
                <GoalsView
                  uid={user.uid}
                  shop={shop}
                  stores={stores}
                  staff={staff}
                  sales={sales}
                  salesGoals={salesGoals}
                  staffGoals={staffGoals}
                  activeStoreId={activeStoreId}
                />
              )}

              {activeTab === 'relatorios' && (
                <ReportsView
                  shop={shop}
                  sales={sales}
                  orders={orders}
                  products={products}
                  installments={installments}
                  activeStoreId={activeStoreId}
                />
              )}
            </div>
          )}

          {activeTab === 'demonstrador' && (
            <OpticalShowcaseView onStartOrder={() => setActiveTab('lancar_os')} />
          )}

          {activeTab === 'clientes' && (
            <CustomersView
              uid={user.uid}
              shop={shop}
              stores={stores}
              staff={staff}
              customers={customers}
              prescriptions={prescriptions}
              customerDocuments={customerDocuments}
              sales={sales}
              orders={orders}
              activeStoreId={activeStoreId}
              onCreateOrderFromPrescription={(customer, rx) => {
                setPrefillOrder({ customer, prescription: rx });
                setActiveTab('os');
              }}
            />
          )}

          {(activeTab === 'os' || activeTab === 'pedidos' || activeTab === 'etapas') && (
            <ServiceOrdersView
              uid={user.uid}
              shop={shop}
              stores={stores}
              staff={staff}
              customers={customers}
              prescriptions={prescriptions}
              products={products}
              orders={orders}
              sales={sales}
              activeStaff={activeStaff}
              activeStoreId={activeStoreId}
              initialViewMode={activeTab === 'pedidos' ? 'table' : 'pipeline'}
              prefillOrder={prefillOrder}
              openNewWorkbenchSignal={openNewOSSignal}
              onClearPrefill={() => setPrefillOrder(null)}
              onLogAudit={logAuditEvent}
              onSendOrderToPOS={(order) => {
                setPrefillPOS(order);
                setActiveTab('pdv');
              }}
            />
          )}

          {activeTab === 'estoque' && (
            <InventoryView
              uid={user.uid}
              shop={shop}
              stores={stores}
              products={products}
              productMediaMap={productMediaMap}
              orders={orders}
              sales={sales}
              activeStaff={activeStaff}
              activeStoreId={activeStoreId}
              managerUnlocked={managerUnlocked}
              onUnlockManager={() => setManagerUnlocked(true)}
              onLockManager={() => setManagerUnlocked(false)}
              onLogAudit={logAuditEvent}
            />
          )}

          {(activeTab === 'promocoes' || activeTab === 'marketing') && (
            <div className="space-y-5">
              <div className="flex items-center gap-1 p-1 tech-surface border border-[#D4AF37]/25 rounded-lg w-fit overflow-x-auto max-w-full no-print">
                {(
                  [
                    { id: 'promocoes', label: 'Promoções e Combos' },
                    { id: 'marketing', label: 'Campanhas WhatsApp' },
                  ] as { id: NavTab; label: string }[]
                ).map((sub) => (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => setActiveTab(sub.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
                      activeTab === sub.id
                        ? 'tech-nav-active font-semibold'
                        : 'text-slate-300 hover:text-white hover:bg-[#F5C451]/10'
                    }`}
                  >
                    {sub.label}
                  </button>
                ))}
              </div>

              {activeTab === 'promocoes' && (
                <PromotionsView
                  uid={user.uid}
                  shop={shop}
                  promotions={promotions}
                  onApplyInPDV={(promo) => {
                    setPrefillPromo(promo);
                    setActiveTab('pdv');
                  }}
                />
              )}

              {activeTab === 'marketing' && (
                <MarketingView
                  shop={shop}
                  customers={customers}
                  promotions={promotions}
                  activeStoreId={activeStoreId}
                  onOpenPromotions={() => setActiveTab('promocoes')}
                  onOpenAppointments={() => setActiveTab('atendimentos')}
                />
              )}
            </div>
          )}

          {(activeTab === 'atendimentos' || activeTab === 'pos_venda') && (
            <div className="space-y-5">
              <div className="flex items-center gap-1 p-1 tech-surface border border-[#D4AF37]/25 rounded-lg w-fit overflow-x-auto max-w-full no-print">
                {(
                  [
                    { id: 'atendimentos', label: 'Agenda e Exames' },
                    { id: 'pos_venda', label: 'Pós-Venda e Garantias' },
                  ] as { id: NavTab; label: string }[]
                ).map((sub) => (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => setActiveTab(sub.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
                      activeTab === sub.id
                        ? 'tech-nav-active font-semibold'
                        : 'text-slate-300 hover:text-white hover:bg-[#F5C451]/10'
                    }`}
                  >
                    {sub.label}
                  </button>
                ))}
              </div>

              {activeTab === 'atendimentos' && (
                <AppointmentsView
                  uid={user.uid}
                  shop={shop}
                  stores={stores}
                  staff={staff}
                  customers={customers}
                  appointments={appointments}
                  activeStoreId={activeStoreId}
                  onStartOSForCustomer={(customer) => {
                    const latestRx = prescriptions.find((rx) => rx.customerId === customer.id);
                    setPrefillOrder({ customer, prescription: latestRx });
                    setActiveTab('os');
                  }}
                />
              )}

              {activeTab === 'pos_venda' && (
                <PostSaleView
                  uid={user.uid}
                  shop={shop}
                  stores={stores}
                  customers={customers}
                  orders={orders}
                  postSales={postSales}
                  activeStoreId={activeStoreId}
                />
              )}
            </div>
          )}

          {(activeTab === 'pdv' || activeTab === 'lancar_os' || activeTab === 'bip' || activeTab === 'financeiro') && (
            <PosFinanceView
              uid={user.uid}
              shop={shop}
              stores={stores}
              staff={activeStaff ? [activeStaff, ...staff.filter((s) => s.id !== activeStaff.id)] : staff}
              activeStaff={activeStaff}
              customers={customers}
              prescriptions={prescriptions}
              customerDocuments={customerDocuments}
              products={products}
              productMediaMap={productMediaMap}
              orders={orders}
              sales={sales}
              installments={installments}
              promotions={promotions}
              cashRegisters={cashRegisters}
              payables={payables}
              auditLogs={auditLogs}
              activeStoreId={activeStoreId}
              initialSubTab={
                activeTab === 'financeiro'
                  ? 'crediario'
                  : activeTab === 'bip'
                  ? 'bip'
                  : 'pdv'
              }
              initialPdvMode={activeTab === 'lancar_os' ? 'nova_os' : 'caixa'}
              onPdvModeChange={(mode) => setActiveTab(mode === 'nova_os' ? 'lancar_os' : 'pdv')}
              prefillOS={prefillPOS}
              prefillPromo={prefillPromo}
              onClearPrefillOS={() => setPrefillPOS(null)}
              onClearPrefillPromo={() => setPrefillPromo(null)}
              onLogAudit={logAuditEvent}
              onNavigateTab={(tab) => setActiveTab(tab)}
            />
          )}

          {activeTab === 'cobrancas' && (
            <CollectionsView
              uid={user.uid}
              shop={shop}
              installments={installments}
              billingRules={billingRules}
              activeStoreId={activeStoreId}
            />
          )}

          {activeTab === 'config' && (
            <SettingsView
              uid={user.uid}
              shop={shop}
              stores={stores}
              staff={staff}
              onOpenManagerPortal={() => setActiveTab('gerente')}
            />
          )}

          {activeTab === 'gerente' && (
            <ManagerPortalView
              uid={user.uid}
              shop={shop}
              stores={stores}
              staff={staff}
              activeStaff={activeStaff}
              customers={customers}
              products={products}
              orders={orders}
              sales={sales}
              installments={installments}
              payables={payables}
              cashRegisters={cashRegisters}
              commissionPayouts={commissionPayouts}
              auditLogs={auditLogs}
              activeStoreId={activeStoreId}
              managerUnlocked={managerUnlocked}
              onUnlockManager={() => setManagerUnlocked(true)}
              onLockManager={() => setManagerUnlocked(false)}
              onNavigateToSettings={() => setActiveTab('config')}
              onAskGemini={openGeminiWithPrompt}
            />
          )}
        </main>

        {/* Modal Busca Rápida Balcão (Ctrl+K) */}
        {showQuickSearch && (
          <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-start justify-center p-4 pt-16 sm:pt-24 no-print">
            <div className="tech-surface gold-rim border rounded-xl max-w-xl w-full shadow-2xl overflow-hidden ideal-pop">
              <div className="flex items-center gap-2.5 px-4 py-3 border-b border-[#D4AF37]/20 bg-[#050506]">
                <Search className="w-4 h-4 text-[#F5C451] shrink-0" />
                <input
                  type="text"
                  autoFocus
                  value={quickSearchQuery}
                  onChange={(e) => setQuickSearchQuery(e.target.value)}
                  placeholder="Digite nome do cliente, CPF, telefone, nº O.S. ou código de barras..."
                  className="flex-1 bg-transparent text-sm text-[#F5F2EB] placeholder:text-slate-500 focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => setShowQuickSearch(false)}
                  className="text-xs text-slate-400 hover:text-white px-2 py-1 rounded border border-[#D4AF37]/25 bg-white/[0.04] cursor-pointer"
                >
                  ESC
                </button>
              </div>
              <div className="max-h-96 overflow-y-auto p-3 space-y-3 text-xs">
                {!quickQuery ? (
                  <div className="py-6 text-center space-y-2 text-slate-400">
                    <p>Atalhos rápidos de balcão:</p>
                    <div className="flex flex-wrap justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab('lancar_os');
                          setShowQuickSearch(false);
                        }}
                        className="px-3 py-1.5 rounded-lg tech-btn-gold font-semibold cursor-pointer"
                      >
                        F4 · Nova O.S. / Caixa (PDV)
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab('pdv');
                          setShowQuickSearch(false);
                        }}
                        className="px-3 py-1.5 rounded-lg border border-[#D4AF37]/30 bg-white/[0.04] text-slate-200 font-semibold hover:bg-[#F5C451]/10 cursor-pointer"
                      >
                        F2 · Abrir Caixa (PDV)
                      </button>
                    </div>
                  </div>
                ) : quickCustomers.length === 0 && quickOrders.length === 0 && quickProducts.length === 0 ? (
                  <p className="py-8 text-center text-slate-400">
                    Nenhum resultado encontrado para &ldquo;{quickSearchQuery}&rdquo;.
                  </p>
                ) : (
                  <>
                    {quickCustomers.length > 0 && (
                      <div className="space-y-1">
                        <p className="px-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          Clientes
                        </p>
                        {quickCustomers.map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => {
                              setActiveTab('clientes');
                              setShowQuickSearch(false);
                            }}
                            className="w-full text-left px-3 py-2 rounded-lg hover:bg-[#F5C451]/12 flex items-center justify-between gap-2 cursor-pointer"
                          >
                            <span className="font-semibold text-slate-100">{c.name}</span>
                            <span className="font-mono text-slate-400">
                              {c.phone} {c.cpf ? `· ${c.cpf}` : ''}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                    {quickOrders.length > 0 && (
                      <div className="space-y-1">
                        <p className="px-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          Ordens de Serviço
                        </p>
                        {quickOrders.map((o) => (
                          <button
                            key={o.id}
                            type="button"
                            onClick={() => {
                              setActiveTab('os');
                              setShowQuickSearch(false);
                            }}
                            className="w-full text-left px-3 py-2 rounded-lg hover:bg-[#F5C451]/12 flex items-center justify-between gap-2 cursor-pointer"
                          >
                            <span className="font-semibold text-slate-100">
                              <span className="font-mono text-[#F5C451]">{o.orderNumber}</span> · {o.customerName}
                            </span>
                            <span className="font-mono font-semibold text-slate-300">
                              {formatBRL(o.totalAmount)}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                    {quickProducts.length > 0 && (
                      <div className="space-y-1">
                        <p className="px-2 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          Produtos e Estoque
                        </p>
                        {quickProducts.map((p) => (
                          <button
                            key={p.id}
                            type="button"
                            onClick={() => {
                              setActiveTab('estoque');
                              setShowQuickSearch(false);
                            }}
                            className="w-full text-left px-3 py-2 rounded-lg hover:bg-[#F5C451]/12 flex items-center justify-between gap-2 cursor-pointer"
                          >
                            <span className="font-semibold text-slate-100">{p.name}</span>
                            <span className="font-mono text-slate-400">
                              {p.sku} · {formatBRL(p.salePrice)}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Barra inferior rápida para Celular */}
        <nav
          aria-label="Atalhos mobile"
          className="md:hidden fixed bottom-0 inset-x-0 h-14 bg-[#050506]/95 backdrop-blur-md border-t border-[#D4AF37]/25 grid grid-cols-5 z-30 no-print"
        >
          {[
            { id: 'dashboard' as NavTab, label: 'Geral', icon: LayoutDashboard },
            { id: 'pdv' as NavTab, label: 'Caixa / OS', icon: ShoppingCart },
            { id: 'os' as NavTab, label: 'Ordens', icon: ClipboardList },
            { id: 'clientes' as NavTab, label: 'Clientes', icon: Users },
            { id: 'estoque' as NavTab, label: 'Estoque', icon: Package },
          ].map((item) => {
            const Icon = item.icon;
            const active = isNavItemActive(item.id, activeTab);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
                  active ? 'text-[#F5C451] font-semibold' : 'text-slate-400'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <GeminiAssistantDrawer
          open={assistantOpen}
          onClose={() => setAssistantOpen(false)}
          initialPrompt={assistantPrompt}
          onConsumeInitialPrompt={() => setAssistantPrompt(null)}
          shop={shop}
          stores={stores}
          activeStoreId={activeStoreId}
          activeStaff={activeStaff}
          staff={staff}
          customers={customers}
          products={products}
          orders={orders}
          sales={sales}
          installments={installments}
          commissionPayouts={commissionPayouts}
        />
      </div>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <ToastProvider>
        <MainWorkspace />
      </ToastProvider>
    </ErrorBoundary>
  );
}
