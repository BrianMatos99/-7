import React, { useEffect, useState } from 'react';
import { onAuthStateChanged, signOut, type User } from 'firebase/auth';
import {
  collection,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import {
  BarChart3,
  BellRing,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  ClipboardPlus,
  HeartHandshake,
  Kanban,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  Package,
  Percent,
  Plus,
  ReceiptText,
  ScanLine,
  Settings,
  ShoppingCart,
  TrendingUp,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { auth, db, handleFirestoreError, OperationType } from './lib/firebase';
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
import { NewOrderWorkbench } from './components/NewOrderWorkbench';
import { IdealBrandMark } from './components/IdealBrandMark';
import {
  Appointment,
  BillingRule,
  Customer,
  CustomerDocument,
  Installment,
  PostSaleFollowup,
  Prescription,
  Product,
  Promotion,
  ROLE_LABELS,
  Sale,
  SalesGoal,
  ServiceOrder,
  Shop,
  StaffGoal,
  StaffMember,
  StoreUnit,
} from './types/optical';

export const BRAND_LOGO_URL =
  '/assets/aistudio/WhatsApp_Image_2026-12-16_at_22.21.41_5755ed45.jpeg';

type NavTab =
  | 'lancar_os'
  | 'pdv'
  | 'bip'
  | 'os'
  | 'pedidos'
  | 'etapas'
  | 'clientes'
  | 'atendimentos'
  | 'metas'
  | 'pos_venda'
  | 'estoque'
  | 'promocoes'
  | 'marketing'
  | 'dashboard'
  | 'relatorios'
  | 'financeiro'
  | 'cobrancas'
  | 'config';

interface NavItem {
  id: NavTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const CORE_NAV_ITEMS: NavItem[] = [
  { id: 'lancar_os', label: 'Lançar Pedido (O.S.)', icon: ClipboardPlus },
  { id: 'pdv', label: 'Caixa e Clientes', icon: ShoppingCart },
  { id: 'bip', label: 'Ler Código (Bip)', icon: ScanLine },
  { id: 'os', label: 'Acompanhar O.S.', icon: ClipboardList },
  { id: 'clientes', label: 'Clientes e Receitas', icon: Users },
  { id: 'estoque', label: 'Produtos / Estoque', icon: Package },
];

const MORE_NAV_ITEMS: NavItem[] = [
  { id: 'pedidos', label: 'Lista de Pedidos', icon: ReceiptText },
  { id: 'etapas', label: 'Etapas da Montagem', icon: Kanban },
  { id: 'atendimentos', label: 'Agenda / Exames', icon: CalendarClock },
  { id: 'pos_venda', label: 'Pós-Venda', icon: HeartHandshake },
  { id: 'financeiro', label: 'Financeiro / Comissões', icon: Wallet },
  { id: 'cobrancas', label: 'Cobranças', icon: BellRing },
  { id: 'metas', label: 'Metas da Loja', icon: TrendingUp },
  { id: 'promocoes', label: 'Promoções', icon: Percent },
  { id: 'marketing', label: 'Marketing', icon: Megaphone },
  { id: 'dashboard', label: 'Painel de Resumo', icon: LayoutDashboard },
  { id: 'relatorios', label: 'Relatórios', icon: BarChart3 },
  { id: 'config', label: 'Lojas e Equipe', icon: Settings },
];

const NAV_ITEMS = [...CORE_NAV_ITEMS, ...MORE_NAV_ITEMS];

const BrandLogoBanner: React.FC<{ shopName: string; compact?: boolean }> = ({
  shopName,
  compact = false,
}) => {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return <IdealBrandMark shopName={shopName} compact={compact} showRays />;
  }

  return (
    <div
      className={`w-full rounded-xl bg-[#FFD000] border border-[#FFE97A]/70 shadow-[0_6px_18px_-8px_rgba(255,208,0,0.4)] overflow-hidden flex items-center justify-center ${
        compact ? 'h-10 px-1.5 py-0.5' : 'h-12 px-2 py-1'
      }`}
    >
      <img
        src={BRAND_LOGO_URL}
        alt={`Logomarca ${shopName}`}
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
        className="w-full h-full object-contain"
      />
    </div>
  );
};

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
  const [sales, setSales] = useState<Sale[]>([]);
  const [installments, setInstallments] = useState<Installment[]>([]);
  const [billingRules, setBillingRules] = useState<BillingRule[]>([]);
  const [promotions, setPromotions] = useState<Promotion[]>([]);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [salesGoals, setSalesGoals] = useState<SalesGoal[]>([]);
  const [staffGoals, setStaffGoals] = useState<StaffGoal[]>([]);
  const [postSales, setPostSales] = useState<PostSaleFollowup[]>([]);

  const [activeTab, setActiveTab] = useState<NavTab>('lancar_os');
  const [activeStoreId, setActiveStoreId] = useState<string>('all');
  const [activeStaffId, setActiveStaffId] = useState<string>('');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);

  const [prefillOrder, setPrefillOrder] = useState<{
    customer: Customer;
    prescription?: Prescription;
  } | null>(null);
  const [openNewOSSignal, setOpenNewOSSignal] = useState(0);
  const [prefillPOS, setPrefillPOS] = useState<ServiceOrder | null>(null);
  const [prefillPromo, setPrefillPromo] = useState<Promotion | null>(null);
  const [refreshTrigger, setRefreshTrigger] = useState(0);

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
      setShopLoading(false);
      return;
    }

    setShopLoading(true);
    const q = query(collection(db, 'shops'), where('ownerId', '==', uid), limit(1));
    const unsub = onSnapshot(
      q,
      (snap) => {
        if (snap.empty) {
          setShop(null);
        } else {
          const d = snap.docs[0];
          setShop({ id: d.id, ...(d.data() as Omit<Shop, 'id'>) });
        }
        setShopLoading(false);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, 'shops');
      }
    );
    return unsub;
  }, [authReady, uid, refreshTrigger]);

  const shopId = shop?.id;

  useEffect(() => {
    if (!authReady || !uid || !shopId) return;

    const subscribe = <T extends { id: string }>(
      subName: string,
      setter: React.Dispatch<React.SetStateAction<T[]>>,
      maxDocs = 100
    ) => {
      const path = `shops/${shopId}/${subName}`;
      const q = query(collection(db, path), where('ownerId', '==', uid), limit(maxDocs));
      return onSnapshot(
        q,
        (snap) => {
          setter(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as T));
        },
        (error) => {
          handleFirestoreError(error, OperationType.LIST, path);
        }
      );
    };

    const unsubs = [
      subscribe<StoreUnit>('stores', setStores, 25),
      subscribe<StaffMember>('staff', setStaff, 50),
      subscribe<Customer>('customers', setCustomers, 100),
      subscribe<CustomerDocument>('customerDocuments', setCustomerDocuments, 100),
      subscribe<Prescription>('prescriptions', setPrescriptions, 100),
      subscribe<ServiceOrder>('serviceOrders', setOrders, 100),
      subscribe<Product>('products', setProducts, 100),
      subscribe<Sale>('sales', setSales, 100),
      subscribe<Installment>('installments', setInstallments, 100),
      subscribe<BillingRule>('billingRules', setBillingRules, 50),
      subscribe<Promotion>('promotions', setPromotions, 50),
      subscribe<Appointment>('appointments', setAppointments, 100),
      subscribe<SalesGoal>('salesGoals', setSalesGoals, 25),
      subscribe<StaffGoal>('staffGoals', setStaffGoals, 100),
      subscribe<PostSaleFollowup>('postSales', setPostSales, 100),
    ];

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [authReady, uid, shopId]);

  useEffect(() => {
    if (staff.length > 0 && !activeStaffId) {
      setActiveStaffId(staff[0].id);
    }
  }, [staff, activeStaffId]);

  if (!authReady) {
    return (
      <div className="min-h-screen tech-canvas flex items-center justify-center">
        <div className="space-y-3 text-center ideal-pop">
          <div className="w-8 h-8 border-2 border-[#FFD000] border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm text-slate-400">Carregando sistema...</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return <LoginScreen />;
  }

  if (shopLoading) {
    return (
      <div className="min-h-screen tech-canvas flex items-center justify-center">
        <div className="space-y-3 text-center ideal-pop">
          <div className="w-8 h-8 border-2 border-[#FFD000] border-t-transparent rounded-full animate-spin mx-auto" />
          <p className="text-sm text-slate-400">Sincronizando dados da ótica...</p>
        </div>
      </div>
    );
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

  return (
    <div className="min-h-screen tech-canvas text-slate-100 flex">
      {/* Sidebar Desktop */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 tech-sidebar border-r border-white/10 no-print">
        <div className="p-3.5 border-b border-white/10">
          <BrandLogoBanner shopName={shop.name} />
        </div>

        <nav aria-label="Menu principal" className="flex-1 p-3 space-y-1.5 overflow-y-auto">
          <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
            Dia a dia
          </p>
          {CORE_NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`w-full min-h-[42px] flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium ideal-pill-pop cursor-pointer whitespace-nowrap border ${
                  active
                    ? 'bg-[#FFD000]/12 text-[#FFD000] border-[#FFD000]/45 font-semibold shadow-[0_0_18px_-8px_rgba(255,208,0,0.45)]'
                    : 'text-slate-300 border-transparent hover:bg-white/[0.05] hover:text-white'
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    active ? 'text-[#FFD000]' : 'text-slate-500'
                  }`}
                />
                <span>{item.label}</span>
              </button>
            );
          })}

          <div className="pt-3 border-t border-white/10 mt-3 space-y-1">
            <button
              type="button"
              onClick={() => setShowMoreMenu((v) => !v)}
              className="w-full min-h-[38px] flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium text-slate-400 hover:text-white hover:bg-white/[0.04] cursor-pointer"
            >
              <span>Mais ferramentas</span>
              {showMoreMenu || MORE_NAV_ITEMS.some((i) => i.id === activeTab) ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>

            {(showMoreMenu || MORE_NAV_ITEMS.some((i) => i.id === activeTab)) && (
              <div className="space-y-1 pt-1">
                {MORE_NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setActiveTab(item.id)}
                      aria-current={active ? 'page' : undefined}
                      className={`w-full min-h-[38px] flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium ideal-pill-pop cursor-pointer whitespace-nowrap border ${
                        active
                          ? 'bg-[#FFD000]/12 text-[#FFD000] border-[#FFD000]/45 font-semibold'
                          : 'text-slate-400 border-transparent hover:bg-white/[0.05] hover:text-white'
                      }`}
                    >
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          active ? 'text-[#FFD000]' : 'text-slate-500'
                        }`}
                      />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </nav>

        <div className="p-4 border-t border-white/10 space-y-3 bg-[#090B0E]/80">
          <div className="text-xs">
            <p className="font-semibold text-slate-100 truncate">{user.displayName || user.email}</p>
            <p className="text-slate-400 truncate">{user.email}</p>
          </div>
          <button
            type="button"
            onClick={() => signOut(auth)}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-200 bg-white/[0.04] border border-white/10 rounded-lg hover:bg-white/[0.09] hover:border-white/20 cursor-pointer ideal-pill-pop"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sair da conta</span>
          </button>
        </div>
      </aside>

      {/* Drawer Mobile */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex no-print">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-xs"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-68 max-w-full tech-sidebar h-full flex flex-col border-r border-white/10 shadow-2xl ideal-pop">
            <div className="p-3 flex items-center gap-2 border-b border-white/10">
              <div className="flex-1 min-w-0">
                <BrandLogoBanner shopName={shop.name} compact />
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-white/[0.08]"
                aria-label="Fechar menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav aria-label="Menu mobile" className="flex-1 p-3 space-y-1.5 overflow-y-auto">
              <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Dia a dia
              </p>
              {CORE_NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full min-h-[44px] flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium border ideal-pill-pop ${
                      active
                        ? 'bg-[#FFD000]/12 text-[#FFD000] border-[#FFD000]/45 font-semibold'
                        : 'text-slate-300 border-transparent hover:bg-white/[0.05] hover:text-white'
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        active ? 'text-[#FFD000]' : 'text-slate-500'
                      }`}
                    />
                    <span>{item.label}</span>
                  </button>
                );
              })}

              <div className="pt-3 border-t border-white/10 mt-3 space-y-1">
                <p className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  Mais ferramentas
                </p>
                {MORE_NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setActiveTab(item.id);
                        setMobileMenuOpen(false);
                      }}
                      className={`w-full min-h-[40px] flex items-center gap-3 px-3 py-2 rounded-lg text-xs font-medium border ideal-pill-pop ${
                        active
                          ? 'bg-[#FFD000]/12 text-[#FFD000] border-[#FFD000]/45 font-semibold'
                          : 'text-slate-400 border-transparent hover:bg-white/[0.05] hover:text-white'
                      }`}
                    >
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          active ? 'text-[#FFD000]' : 'text-slate-500'
                        }`}
                      />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </nav>
            <div className="p-4 border-t border-white/10">
              <button
                type="button"
                onClick={() => signOut(auth)}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-200 bg-white/[0.04] border border-white/10 rounded-lg hover:bg-white/[0.09]"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sair</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Área Principal */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0 pb-16 md:pb-0">
        {/* Top Header */}
        <header className="h-14 sm:h-16 tech-header border-b border-white/10 px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-30 no-print backdrop-blur-md">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 text-slate-300 hover:text-[#FFD000] rounded-lg border border-white/10 bg-white/[0.04]"
              aria-label="Abrir menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="lg:hidden w-32 shrink-0">
              <BrandLogoBanner shopName={shop.name} compact />
            </div>
            <span className="text-sm font-semibold text-slate-100 truncate">
              {NAV_ITEMS.find((i) => i.id === activeTab)?.label}
            </span>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {stores.length > 1 ? (
              <select
                value={activeStoreId}
                onChange={(e) => setActiveStoreId(e.target.value)}
                aria-label="Selecionar unidade"
                className="px-2.5 py-1.5 text-xs font-medium text-slate-100 bg-[#14171D] border border-white/15 rounded-lg max-w-[155px] focus:outline-none focus:border-[#FFD000]"
              >
                <option value="all">Todas as unidades ({stores.length})</option>
                {stores.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            ) : (
              <span className="hidden sm:inline text-xs font-medium text-slate-400 whitespace-nowrap">
                {stores[0]?.name || shop.name}
              </span>
            )}

            {staff.length > 0 && (
              <select
                value={activeStaffId}
                onChange={(e) => setActiveStaffId(e.target.value)}
                aria-label="Operador ativo"
                className="px-2 py-1.5 text-xs font-medium text-slate-100 bg-[#14171D] border border-white/15 rounded-lg max-w-[125px] sm:max-w-[165px] focus:outline-none focus:border-[#FFD000]"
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

            {activeTab !== 'lancar_os' && (
              <button
                type="button"
                onClick={() => setActiveTab('lancar_os')}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#0B0D10] tech-btn-gold rounded-lg transition-all cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Nova OS</span>
              </button>
            )}
          </div>
        </header>

        {/* Conteúdo */}
        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {activeTab === 'lancar_os' && (
            <NewOrderWorkbench
              uid={user.uid}
              shop={shop}
              stores={stores}
              staff={activeStaff ? [activeStaff, ...staff.filter((s) => s.id !== activeStaff.id)] : staff}
              customers={customers}
              prescriptions={prescriptions}
              products={products}
              ordersCount={orders.length}
              activeStoreId={activeStoreId}
              isHomeView
              onCancel={() => setActiveTab('os')}
              onCreated={() => {}}
              onSendCreatedToPOS={(order) => {
                setPrefillPOS(order);
                setActiveTab('pdv');
              }}
              onOpenPOS={() => setActiveTab('pdv')}
            />
          )}

          {activeTab === 'dashboard' && (
            <DashboardView
              orders={orders}
              products={products}
              sales={sales}
              customers={customers}
              installments={installments}
              activeStoreId={activeStoreId}
              onNavigate={(tab) => setActiveTab(tab)}
              onOpenNewOS={() => setActiveTab('lancar_os')}
            />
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
              activeStoreId={activeStoreId}
            />
          )}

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

          {(activeTab === 'pdv' || activeTab === 'bip' || activeTab === 'financeiro') && (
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
              orders={orders}
              sales={sales}
              installments={installments}
              promotions={promotions}
              activeStoreId={activeStoreId}
              initialSubTab={
                activeTab === 'financeiro'
                  ? 'crediario'
                  : activeTab === 'bip'
                  ? 'bip'
                  : 'pdv'
              }
              prefillOS={prefillPOS}
              prefillPromo={prefillPromo}
              onClearPrefillOS={() => setPrefillPOS(null)}
              onClearPrefillPromo={() => setPrefillPromo(null)}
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
            <SettingsView uid={user.uid} shop={shop} stores={stores} staff={staff} />
          )}
        </main>

        {/* Barra inferior rápida para Celular */}
        <nav
          aria-label="Atalhos mobile"
          className="md:hidden fixed bottom-0 inset-x-0 h-14 tech-header border-t border-white/10 grid grid-cols-5 z-30 no-print backdrop-blur-md"
        >
          {[
            { id: 'lancar_os' as NavTab, label: 'Novo Pedido', icon: ClipboardPlus },
            { id: 'pdv' as NavTab, label: 'Caixa', icon: ShoppingCart },
            { id: 'bip' as NavTab, label: 'Bip', icon: ScanLine },
            { id: 'os' as NavTab, label: 'Pedidos', icon: ClipboardList },
            { id: 'clientes' as NavTab, label: 'Clientes', icon: Users },
          ].map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium ${
                  active ? 'text-[#FFD000] font-semibold' : 'text-slate-400'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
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
