import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Barcode,
  ChevronDown,
  ChevronUp,
  ClipboardPlus,
  Plus,
  Minus,
  Trash2,
  CheckCircle2,
  Receipt,
  MessageCircle,
  FileCheck2,
  Printer,
  X,
  Users,
  Download,
  UserPlus,
  Pencil,
  Glasses,
  PackageCheck,
  ScanLine,
  Search,
  Volume2,
  VolumeX,
  Lock,
  Unlock,
  ShieldAlert,
  RotateCcw,
  Wallet,
} from 'lucide-react';
import {
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, getFriendlyFirestoreError, logFirestoreError, OperationType } from '../lib/firebase';
import { useToast } from '../lib/toast';
import { payableSchema, validateDiscountByRole } from '../lib/validation';
import { BRAND_LOGO_URL } from '../App';
import { CustomerDossierPanel } from './CustomerDossierPanel';
import { IdealBrandMark } from './IdealBrandMark';
import { NewOrderWorkbench } from './NewOrderWorkbench';
import { QrCodeSvg } from './QrCodeSvg';
import {
  AUDIT_ACTION_LABELS,
  AssemblyType,
  AuditActionType,
  AuditLogEntry,
  CATEGORY_LABELS,
  CashRegisterSession,
  Customer,
  CustomerDocument,
  FISCAL_STATUS_LABELS,
  FiscalType,
  Installment,
  PAYABLE_CATEGORY_LABELS,
  PAYMENT_LABELS,
  PRODUCT_IMAGE_MAP,
  PayableBill,
  PayableCategory,
  PaymentMethod,
  Prescription,
  Product,
  ProductCategory,
  Promotion,
  ROLE_DISCOUNT_LIMITS,
  ROLE_LABELS,
  Sale,
  ServiceOrder,
  Shop,
  StaffMember,
  StaffRole,
  StoreUnit,
  addDaysISO,
  appendStageHistory,
  buildWhatsAppHref,
  formatBRL,
  formatDateBR,
  getAvailableProductQty,
  isOrderPaidInFinance,
  isValidWhatsAppPhone,
  makeSafeId,
  nowTimeBR,
  todayISO,
} from '../types/optical';

interface CartItem {
  id: string;
  productId?: string;
  name: string;
  price: number;
  qty: number;
}

type CommissionPeriod = 'today' | '7d' | 'month' | 'all';
type PosSubTab =
  | 'pdv'
  | 'bip'
  | 'crediario'
  | 'pagar'
  | 'vendas'
  | 'comissoes'
  | 'auditoria';

interface Props {
  uid: string;
  shop: Shop;
  stores: StoreUnit[];
  staff: StaffMember[];
  activeStaff?: StaffMember;
  customers: Customer[];
  prescriptions?: Prescription[];
  customerDocuments?: CustomerDocument[];
  products: Product[];
  orders: ServiceOrder[];
  sales: Sale[];
  installments: Installment[];
  promotions?: Promotion[];
  cashRegisters?: CashRegisterSession[];
  payables?: PayableBill[];
  auditLogs?: AuditLogEntry[];
  activeStoreId: string;
  initialSubTab: PosSubTab;
  prefillOS?: ServiceOrder | null;
  prefillPromo?: Promotion | null;
  onClearPrefillOS: () => void;
  onClearPrefillPromo?: () => void;
  onLogAudit?: (params: {
    action: AuditActionType;
    targetType: string;
    targetLabel: string;
    details: string;
    storeId?: string;
  }) => Promise<void> | void;
  onNavigateTab?: (tab: 'pdv' | 'bip' | 'os') => void;
}

const ROLE_PRIORITY: Record<StaffRole, number> = {
  vendedor: 0,
  gerente: 1,
  caixa: 2,
  optometrista: 3,
  montador: 4,
};

function getSaleDate(sale: Sale): Date | null {
  const ts = sale.createdAt as unknown as { toDate?: () => Date; seconds?: number } | undefined;
  if (!ts) return null;
  if (typeof ts.toDate === 'function') {
    return ts.toDate();
  }
  if (typeof ts.seconds === 'number') {
    return new Date(ts.seconds * 1000);
  }
  return null;
}

function formatDateTimeBR(date: Date | null): string {
  if (!date) return 'Hoje';
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export const PosFinanceView: React.FC<Props> = ({
  uid,
  shop,
  stores,
  staff,
  activeStaff,
  customers,
  prescriptions = [],
  customerDocuments = [],
  products,
  orders,
  sales,
  installments,
  promotions = [],
  cashRegisters = [],
  payables = [],
  auditLogs = [],
  activeStoreId,
  initialSubTab,
  prefillOS,
  prefillPromo,
  onClearPrefillOS,
  onClearPrefillPromo,
  onLogAudit,
  onNavigateTab,
}) => {
  const { notify } = useToast();
  const barcodeInputRef = useRef<HTMLInputElement>(null);
  const checkoutLockRef = useRef(false);
  const quickOSLockRef = useRef(false);
  const [subTab, setSubTab] = useState<PosSubTab>(initialSubTab);
  const [bipMode, setBipMode] = useState<'venda' | 'conferencia'>('venda');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [pdvCategory, setPdvCategory] = useState<'all' | ProductCategory>('all');
  const [lastScanned, setLastScanned] = useState<{
    productId: string;
    name: string;
    price: number;
    barcode: string;
    sku: string;
    stockQty: number;
    category: ProductCategory;
  } | null>(null);
  const [scanHistory, setScanHistory] = useState<
    {
      id: string;
      time: string;
      productId: string;
      barcode: string;
      name: string;
      price: number;
      mode: 'venda' | 'conferencia';
    }[]
  >([]);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});
  const [logoError, setLogoError] = useState(false);
  const [cart, setCart] = useState<CartItem[]>([]);
  const [customItemName, setCustomItemName] = useState('');
  const [customItemPrice, setCustomItemPrice] = useState('');
  const [showCustomItem, setShowCustomItem] = useState(false);

  const [selectedOSId, setSelectedOSId] = useState('');
  const [selectedPromoId, setSelectedPromoId] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [checkoutCustomerSearch, setCheckoutCustomerSearch] = useState('');
  const [quickCheckoutBarcode, setQuickCheckoutBarcode] = useState('');
  const [sellerId, setSellerId] = useState(() =>
    activeStaff && (activeStaff.role === 'vendedor' || activeStaff.role === 'gerente')
      ? activeStaff.id
      : ''
  );
  const [customCommRate, setCustomCommRate] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('pix');
  const [installmentsCount, setInstallmentsCount] = useState(1);
  const [discount, setDiscount] = useState('0');
  const [managerDiscountOverride, setManagerDiscountOverride] = useState(false);
  const [cashReceived, setCashReceived] = useState('');
  const [fiscalType, setFiscalType] = useState<FiscalType>('nfce');
  const [saving, setSaving] = useState(false);
  const [receiptSale, setReceiptSale] = useState<Sale | null>(null);
  const [chargeFullOrderAmount, setChargeFullOrderAmount] = useState(false);
  const [crediarioSearch, setCrediarioSearch] = useState('');
  const [crediarioFilter, setCrediarioFilter] = useState<'all' | 'open' | 'overdue' | 'paid'>('all');
  const [crediarioViewMode, setCrediarioViewMode] = useState<'contracts' | 'installments'>('contracts');

  // Estado Caixa Diário (Abertura / Fechamento)
  const [showOpenRegisterModal, setShowOpenRegisterModal] = useState(false);
  const [openingBalanceInput, setOpeningBalanceInput] = useState('150');
  const [showCloseRegisterModal, setShowCloseRegisterModal] = useState(false);
  const [countedBalanceInput, setCountedBalanceInput] = useState('');
  const [registerCloseNotes, setRegisterCloseNotes] = useState('');
  const [savingRegister, setSavingRegister] = useState(false);

  // Estado Contas a Pagar
  const [showPayableModal, setShowPayableModal] = useState(false);
  const [payStatusFilter, setPayStatusFilter] = useState<'all' | 'aberto' | 'pago'>('all');
  const [pDesc, setPDesc] = useState('');
  const [pSupplier, setPSupplier] = useState('');
  const [pCategory, setPCategory] = useState<PayableCategory>('laboratorio');
  const [pDueDate, setPDueDate] = useState(() => addDaysISO(15));
  const [pAmount, setPAmount] = useState('');
  const [pNotes, setPNotes] = useState('');
  const [savingPayable, setSavingPayable] = useState(false);

  // Estado Auditoria
  const [auditFilterAction, setAuditFilterAction] = useState<'all' | AuditActionType>('all');

  // Estado Comissões (Faturamento vs Margem)
  const [commissionMode, setCommissionMode] = useState<'faturamento' | 'margem'>('faturamento');

  // Estado do bloco "Adicionar O.S." (antes do Fechamento da Venda)
  const [showQuickOSCard, setShowQuickOSCard] = useState(false);
  const [showFullOSModal, setShowFullOSModal] = useState(false);
  const [osFrameProductId, setOsFrameProductId] = useState('');
  const [osFrameDesc, setOsFrameDesc] = useState('');
  const [osLensDesc, setOsLensDesc] = useState('');
  const [osAssemblyType, setOsAssemblyType] = useState<AssemblyType>('montagem_propria');
  const [osRxId, setOsRxId] = useState('');
  const [osIsSolarNoRx, setOsIsSolarNoRx] = useState(false);
  const [osDueDate, setOsDueDate] = useState(() => addDaysISO(4));
  const [osTotal, setOsTotal] = useState('0');
  const [osDeposit, setOsDeposit] = useState('0');
  const [savingQuickOS, setSavingQuickOS] = useState(false);

  // Estado da aba Funcionários & Comissões
  const [commPeriod, setCommPeriod] = useState<CommissionPeriod>('month');
  const [selectedEmployeeKey, setSelectedEmployeeKey] = useState<string | null>(null);
  const [staffFilterText, setStaffFilterText] = useState('');
  const [showStaffModal, setShowStaffModal] = useState(false);
  const [editingStaff, setEditingStaff] = useState<StaffMember | null>(null);
  const [sName, setSName] = useState('');
  const [sRole, setSRole] = useState<StaffRole>('vendedor');
  const [sStoreId, setSStoreId] = useState(stores[0]?.id || 'store_matriz');
  const [sCommRate, setSCommRate] = useState('5');
  const [sActive, setSActive] = useState(true);
  const [savingStaff, setSavingStaff] = useState(false);

  useEffect(() => {
    setSubTab(initialSubTab);
  }, [initialSubTab]);

  useEffect(() => {
    if (subTab === 'bip') {
      const id = window.setTimeout(() => {
        barcodeInputRef.current?.focus();
      }, 60);
      return () => window.clearTimeout(id);
    }
  }, [subTab]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (subTab === 'bip' && e.key === 'F2') {
        e.preventDefault();
        barcodeInputRef.current?.focus();
        barcodeInputRef.current?.select();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [subTab]);

  useEffect(() => {
    if (prefillOS) {
      setSubTab('pdv');
      if (isOrderPaidInFinance(prefillOS, sales)) {
        notify(`${prefillOS.orderNumber} já teve pagamento/comissão registrada no Financeiro.`, 'info');
        onClearPrefillOS();
        return;
      }
      const remaining = Math.max(0, prefillOS.totalAmount - prefillOS.depositAmount);
      setSelectedOSId(prefillOS.id);
      setChargeFullOrderAmount(false);
      setCustomerId(prefillOS.customerId);
      setSellerId(prefillOS.sellerId || '');
      if (prefillOS.paymentMethod) {
        setPaymentMethod(prefillOS.paymentMethod);
      }
      if (prefillOS.installmentsCount && prefillOS.installmentsCount >= 1) {
        setInstallmentsCount(Math.min(12, prefillOS.installmentsCount));
      }
      setCustomCommRate('');
      setCart([
        {
          id: `os_${prefillOS.id}`,
          name: `${prefillOS.orderNumber} · ${prefillOS.frameDescription}`,
          price: remaining > 0 ? remaining : prefillOS.totalAmount,
          qty: 1,
        },
      ]);
      onClearPrefillOS();
    }
  }, [prefillOS, onClearPrefillOS, sales, notify]);

  const activePromos = useMemo(
    () => promotions.filter((p) => p.active),
    [promotions]
  );

  const applyPromoSelection = (promoId: string) => {
    setSelectedPromoId(promoId);
    const promo = activePromos.find((p) => p.id === promoId);
    if (!promo) return;
    const baseSub = cart.reduce((acc, i) => acc + i.price * i.qty, 0);
    const computed =
      promo.discountType === 'percent'
        ? Number(((baseSub * promo.discountValue) / 100).toFixed(2))
        : promo.discountValue;
    setDiscount(String(Math.max(0, computed)));
    notify(`Promoção "${promo.title}" aplicada!`);
  };

  useEffect(() => {
    if (prefillPromo) {
      setSubTab('pdv');
      setSelectedPromoId(prefillPromo.id);
      const baseSub = cart.reduce((acc, i) => acc + i.price * i.qty, 0);
      const computed =
        prefillPromo.discountType === 'percent'
          ? baseSub > 0
            ? Number(((baseSub * prefillPromo.discountValue) / 100).toFixed(2))
            : prefillPromo.discountValue
          : prefillPromo.discountValue;
      setDiscount(String(Math.max(0, computed)));
      notify(`Campanha "${prefillPromo.title}" pronta no caixa!`);
      onClearPrefillPromo?.();
    }
  }, [prefillPromo, onClearPrefillPromo, cart, notify]);

  const defaultStoreId =
    activeStoreId === 'all' ? stores[0]?.id || 'store_matriz' : activeStoreId;

  const openCashRegister = useMemo(
    () =>
      cashRegisters.find(
        (r) => r.status === 'aberto' && (activeStoreId === 'all' || r.storeId === activeStoreId)
      ) || null,
    [cashRegisters, activeStoreId]
  );

  const activeEmployees = useMemo(() => {
    return staff
      .filter((s) => s.active)
      .filter((s) => activeStoreId === 'all' || s.storeId === activeStoreId)
      .sort((a, b) => ROLE_PRIORITY[a.role] - ROLE_PRIORITY[b.role]);
  }, [staff, activeStoreId]);

  const scopedProducts = useMemo(() => {
    return products
      .filter((p) => activeStoreId === 'all' || p.storeId === activeStoreId)
      .filter((p) => pdvCategory === 'all' || p.category === pdvCategory)
      .filter((p) => {
        const q = searchTerm.trim().toLowerCase();
        if (!q) return true;
        return (
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          p.barcode.toLowerCase().includes(q) ||
          (p.brand || '').toLowerCase().includes(q)
        );
      });
  }, [products, activeStoreId, pdvCategory, searchTerm]);

  const playBeepTone = (ok = true) => {
    if (!soundEnabled || typeof window === 'undefined') return;
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(ok ? 1320 : 320, ctx.currentTime);
      gain.gain.setValueAtTime(0.06, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + (ok ? 0.09 : 0.18));
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + (ok ? 0.1 : 0.2));
      osc.onended = () => {
        ctx.close().catch(() => undefined);
      };
    } catch {
      // ignora restrição de áudio do navegador
    }
  };

  const addProductToCart = (p: Product, fromScanner = false) => {
    setCart((prev) => {
      const existing = prev.find((i) => i.productId === p.id);
      if (existing) {
        return prev.map((i) => (i.productId === p.id ? { ...i, qty: i.qty + 1 } : i));
      }
      return [
        ...prev,
        {
          id: `item_${p.id}`,
          productId: p.id,
          name: p.name,
          price: p.salePrice,
          qty: 1,
        },
      ];
    });
    if (fromScanner) {
      notify(`Bipado para venda: 1x ${p.name} (${formatBRL(p.salePrice)})`);
    }
  };

  const handleScanProduct = (p: Product) => {
    playBeepTone(true);
    const nowTime = new Intl.DateTimeFormat('pt-BR', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).format(new Date());

    setLastScanned({
      productId: p.id,
      name: p.name,
      price: p.salePrice,
      barcode: p.barcode,
      sku: p.sku,
      stockQty: p.stockQty,
      category: p.category,
    });
    setScanHistory((prev) => [
      {
        id: `${p.id}_${Date.now()}`,
        time: nowTime,
        productId: p.id,
        barcode: p.barcode,
        name: p.name,
        price: p.salePrice,
        mode: bipMode,
      },
      ...prev.slice(0, 14),
    ]);

    if (bipMode === 'venda') {
      addProductToCart(p, true);
    } else {
      notify(`Conferido: ${p.name} · Estoque: ${p.stockQty} un. · ${formatBRL(p.salePrice)}`, 'info');
    }
  };

  const adjustScannedStock = async (productId: string, delta: number) => {
    const target = products.find((item) => item.id === productId);
    if (!target) return;
    const nextQty = Math.max(0, target.stockQty + delta);
    try {
      await updateDoc(doc(db, 'shops', shop.id, 'products', target.id), {
        stockQty: nextQty,
        updatedAt: serverTimestamp(),
      });
      await onLogAudit?.({
        action: 'ajuste_estoque',
        targetType: 'Produto',
        targetLabel: `${target.sku} · ${target.name}`,
        details: `Ajuste via Leitor Bip (${delta > 0 ? `+${delta}` : delta}): ${target.stockQty} -> ${nextQty} un.`,
        storeId: target.storeId,
      });
      setLastScanned((prev) =>
        prev && prev.productId === productId ? { ...prev, stockQty: nextQty } : prev
      );
      notify(`Estoque de ${target.name}: ${nextQty} un.`, 'info');
    } catch (error) {
      notify(getFriendlyFirestoreError(error), 'error');
      logFirestoreError(error, OperationType.UPDATE, `shops/${shop.id}/products/${target.id}`);
    }
  };

  const handleAddCustomItem = (e?: React.SyntheticEvent) => {
    e?.preventDefault();
    const price = Math.max(0, Number(customItemPrice) || 0);
    if (!customItemName.trim() || price <= 0) return;
    setCart((prev) => [
      ...prev,
      {
        id: makeSafeId('custom'),
        name: customItemName.trim().slice(0, 80),
        price,
        qty: 1,
      },
    ]);
    setCustomItemName('');
    setCustomItemPrice('');
    setShowCustomItem(false);
  };

  const updateCartQty = (id: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) => (item.id === id ? { ...item, qty: item.qty + delta } : item))
        .filter((item) => item.qty > 0)
    );
  };

  const handleBarcodeEnter = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const q = searchTerm.trim().toLowerCase();
    if (!q) return;
    const exact = products.find(
      (p) => p.barcode.toLowerCase() === q || p.sku.toLowerCase() === q
    );
    if (exact) {
      handleScanProduct(exact);
      setSearchTerm('');
      barcodeInputRef.current?.focus();
      return;
    }
    if (scopedProducts.length === 1) {
      handleScanProduct(scopedProducts[0]);
      setSearchTerm('');
      barcodeInputRef.current?.focus();
      return;
    }
    playBeepTone(false);
    notify(`Código "${searchTerm.trim()}" não encontrado no estoque.`, 'error');
  };

  const framesForOS = useMemo(
    () =>
      products.filter(
        (p) =>
          (activeStoreId === 'all' || p.storeId === activeStoreId) &&
          (p.category === 'armacao_grau' || p.category === 'solar')
      ),
    [products, activeStoreId]
  );

  const selectedCustomerObj = useMemo(
    () => customers.find((c) => c.id === customerId) || null,
    [customers, customerId]
  );

  const selectedCustomerRxList = useMemo(
    () => prescriptions.filter((rx) => rx.customerId === customerId),
    [prescriptions, customerId]
  );

  const filteredCheckoutCustomers = useMemo(() => {
    const q = checkoutCustomerSearch.trim().toLowerCase();
    const digits = checkoutCustomerSearch.replace(/\D/g, '');
    if (!q) return customers;
    return customers.filter((c) => {
      if (c.name.toLowerCase().includes(q)) return true;
      if (digits && (c.cpf || '').replace(/\D/g, '').includes(digits)) return true;
      if (digits && (c.phone || '').replace(/\D/g, '').includes(digits)) return true;
      return false;
    });
  }, [customers, checkoutCustomerSearch]);

  useEffect(() => {
    setOsRxId(selectedCustomerRxList[0]?.id || '');
  }, [customerId, selectedCustomerRxList]);

  const loadOrderObjIntoCart = (os: ServiceOrder, forceFullAmount = false) => {
    if (isOrderPaidInFinance(os, sales)) {
      notify(
        `${os.orderNumber} já teve pagamento e comissão registrados no Financeiro.`,
        'error'
      );
      setSelectedOSId('');
      setChargeFullOrderAmount(false);
      return;
    }
    const remaining = Math.max(0, os.totalAmount - os.depositAmount);
    const chargeValue = forceFullAmount
      ? os.totalAmount
      : remaining > 0
        ? remaining
        : os.totalAmount;
    setSelectedOSId(os.id);
    setChargeFullOrderAmount(forceFullAmount);
    setCustomerId(os.customerId);
    if (os.paymentMethod) {
      setPaymentMethod(os.paymentMethod);
    }
    if (os.installmentsCount && os.installmentsCount >= 1) {
      setInstallmentsCount(Math.min(12, os.installmentsCount));
    }
    if (os.sellerId) {
      setSellerId(os.sellerId);
      setCustomCommRate('');
    }
    setCart((prev) => {
      const nonOSItems = prev.filter((i) => !i.id.startsWith('os_'));
      return [
        ...nonOSItems,
        {
          id: `os_${os.id}`,
          name: `${os.orderNumber} · ${os.frameDescription} + ${os.lensDescription}`,
          price: chargeValue,
          qty: 1,
        },
      ];
    });
  };

  const toggleOrderFullAmountInCart = (os: ServiceOrder) => {
    const nextFull = !chargeFullOrderAmount;
    const remaining = Math.max(0, os.totalAmount - os.depositAmount);
    const nextPrice = nextFull ? os.totalAmount : remaining > 0 ? remaining : os.totalAmount;
    setChargeFullOrderAmount(nextFull);
    setCart((prev) =>
      prev.map((item) =>
        item.id === `os_${os.id}` ? { ...item, price: nextPrice } : item
      )
    );
  };

  const loadOSIntoCart = (osId: string) => {
    if (!osId) {
      setSelectedOSId('');
      setChargeFullOrderAmount(false);
      setCart((prev) => prev.filter((i) => !i.id.startsWith('os_')));
      return;
    }
    const os = orders.find((o) => o.id === osId);
    if (!os) return;
    loadOrderObjIntoCart(os, false);
  };

  const handleQuickCheckoutBarcodeSubmit = () => {
    const q = quickCheckoutBarcode.trim().toLowerCase();
    if (!q) return;
    const match = products.find(
      (p) => p.barcode.toLowerCase() === q || p.sku.toLowerCase() === q
    );
    if (!match) {
      playBeepTone(false);
      notify(`Código/SKU "${quickCheckoutBarcode.trim()}" não encontrado no estoque.`, 'error');
      return;
    }
    playBeepTone(true);
    addProductToCart(match, true);
    setQuickCheckoutBarcode('');
  };

  const handleSelectOSFrame = (pid: string) => {
    setOsFrameProductId(pid);
    const prod = products.find((p) => p.id === pid);
    if (prod) {
      setOsFrameDesc(`${prod.name}${prod.brand ? ` (${prod.brand})` : ''}`);
      if ((Number(osTotal) || 0) === 0) {
        setOsTotal(String(prod.salePrice));
      }
    }
  };

  const handleQuickCreateOS = async () => {
    if (quickOSLockRef.current) return;
    const targetCustomer = selectedCustomerObj;
    if (!targetCustomer) {
      notify('Selecione ou cadastre um cliente antes de adicionar a O.S.', 'error');
      return;
    }
    if (!targetCustomer.birthDate?.trim() || !isValidWhatsAppPhone(targetCustomer.phone)) {
      notify(
        'Cliente com cadastro incompleto: preencha Data de Nascimento e WhatsApp antes de abrir O.S.',
        'error'
      );
      return;
    }
    const linkedRx = selectedCustomerRxList.find((r) => r.id === osRxId);
    if (!osIsSolarNoRx && !linkedRx) {
      notify(
        'Regra obrigatória: selecione uma Receita do cliente ou marque "Óculos Solar sem Grau".',
        'error'
      );
      return;
    }
    if (!osFrameDesc.trim() || !osLensDesc.trim()) {
      notify('Informe a armação e a lente da O.S.', 'error');
      return;
    }
    const totalNum = Math.max(0, Number(osTotal) || 0);
    const depositNum = Math.max(0, Number(osDeposit) || 0);
    if (depositNum > totalNum && totalNum > 0) {
      notify('A entrada não pode ser maior que o valor total da O.S.', 'error');
      return;
    }

    const rxSummary = osIsSolarNoRx
      ? 'Óculos Solar sem Grau'
      : linkedRx
        ? `OD ${linkedRx.odEsf} ${linkedRx.odCil} ${linkedRx.odEixo || ''} | OE ${linkedRx.oeEsf} ${linkedRx.oeCil} ${linkedRx.oeEixo || ''}`.trim()
        : '';
    const activeSeller = staff.find((s) => s.id === sellerId);
    const osId = makeSafeId('os');
    const maxOsNum = orders.reduce(
      (max, o) => Math.max(max, parseInt(o.orderNumber.replace(/\D/g, ''), 10) || 0),
      1001 + orders.length
    );
    const orderNumber = `OS-${maxOsNum + 1}`;
    const stockFrame = osFrameProductId
      ? products.find((p) => p.id === osFrameProductId)
      : undefined;
    const shouldReserve = Boolean(stockFrame && stockFrame.category !== 'servico');

    quickOSLockRef.current = true;
    setSavingQuickOS(true);
    try {
      const batch = writeBatch(db);
      const osPayload = {
        ownerId: uid,
        orderNumber,
        storeId: defaultStoreId,
        customerId: targetCustomer.id,
        customerName: (targetCustomer.name || 'Cliente').trim().slice(0, 100) || 'Cliente',
        customerPhone: (targetCustomer.phone || '').slice(0, 24),
        prescriptionId: osIsSolarNoRx ? '' : linkedRx?.id || '',
        prescriptionSummary: rxSummary.slice(0, 200),
        isSolarNoRx: osIsSolarNoRx,
        isCustomerFrame: false,
        frameDamageChecklist: '',
        sellerId: activeSeller?.id || '',
        sellerName: (activeSeller?.name || '').slice(0, 80),
        assemblerName: osAssemblyType === 'montagem_propria' ? 'Oficina Própria' : '',
        frameDescription: osFrameDesc.trim().slice(0, 120),
        frameProductId: osFrameProductId,
        frameReserved: shouldReserve,
        lensDescription: osLensDesc.trim().slice(0, 160),
        treatments: 'Antirreflexo',
        assemblyType: osAssemblyType,
        labName: osAssemblyType === 'montagem_propria' ? 'Oficina Própria' : 'Laboratório Externo',
        labOrderCode: '',
        dueDate: osDueDate.slice(0, 12),
        status: 'aprovado' as const,
        stageHistory: appendStageHistory(undefined, {
          stage: 'aprovado',
          at: `${todayISO()} ${nowTimeBR()}`,
          by: activeStaff?.name || activeSeller?.name || 'Balcão',
          note: 'O.S. rápida criada no PDV',
        }),
        lensometryChecked: false,
        lensometrySummary: '',
        lensometryCheckedBy: '',
        totalAmount: totalNum,
        discountAmount: 0,
        discountPercent: 0,
        depositAmount: depositNum,
        paymentRecorded: false,
        paidSaleId: '',
        stockDeducted: false,
        commissionRecorded: false,
        whatsappNotified: false,
        notes: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      const canBatchReserve = Boolean(
        shouldReserve &&
          stockFrame &&
          stockFrame.ownerId === uid &&
          stockFrame.createdAt &&
          stockFrame.barcode &&
          stockFrame.sku &&
          stockFrame.storeId &&
          typeof stockFrame.costPrice === 'number' &&
          typeof stockFrame.salePrice === 'number' &&
          typeof stockFrame.stockQty === 'number' &&
          typeof stockFrame.minStock === 'number'
      );

      batch.set(doc(db, 'shops', shop.id, 'serviceOrders', osId), {
        ...osPayload,
        frameReserved: canBatchReserve,
      });

      if (canBatchReserve && stockFrame) {
        batch.update(doc(db, 'shops', shop.id, 'products', stockFrame.id), {
          reservedQty: (stockFrame.reservedQty || 0) + 1,
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit();
      loadOrderObjIntoCart({ id: osId, ...(osPayload as unknown as Omit<ServiceOrder, 'id'>) });
      setOsFrameProductId('');
      setOsFrameDesc('');
      setOsLensDesc('');
      setOsIsSolarNoRx(false);
      setOsTotal('0');
      setOsDeposit('0');
      notify(`${orderNumber} adicionada e enviada para o Fechamento da Venda!`);
    } catch (error) {
      notify(getFriendlyFirestoreError(error), 'error');
      logFirestoreError(error, OperationType.WRITE, `shops/${shop.id}/serviceOrders`);
    } finally {
      setSavingQuickOS(false);
      quickOSLockRef.current = false;
    }
  };

  const handleSelectEmployeeForSale = (empId: string) => {
    setSellerId(empId);
    setCustomCommRate('');
  };

  const subtotal = cart.reduce((acc, i) => acc + i.price * i.qty, 0);
  const discountValue = Math.max(0, Number(discount) || 0);
  const finalTotal = Math.max(0, subtotal - discountValue);
  const cashReceivedNum = Number(cashReceived) || 0;
  const trocoAmount = Math.max(0, cashReceivedNum - finalTotal);

  const selectedSeller = staff.find((s) => s.id === sellerId);
  const operatorRole: StaffRole = selectedSeller?.role || activeStaff?.role || 'vendedor';
  const discountCheck = validateDiscountByRole({
    subtotal,
    discountAmount: discountValue,
    role: operatorRole,
    managerAuthorized: managerDiscountOverride,
  });
  const exceedsRoleLimit =
    subtotal > 0 &&
    discountValue > 0 &&
    discountCheck.percent > (ROLE_DISCOUNT_LIMITS[operatorRole] ?? 10);

  const baseCommissionRate = selectedSeller?.commissionRate || 0;
  const commissionRate =
    selectedSeller && customCommRate.trim() !== ''
      ? Math.max(0, Math.min(100, Number(customCommRate) || 0))
      : baseCommissionRate;
  const commissionAmount = Number(((finalTotal * commissionRate) / 100).toFixed(2));

  const handleOpenRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const balance = Math.max(0, Number(openingBalanceInput) || 0);
    const sid = makeSafeId('cx');
    setSavingRegister(true);
    try {
      await setDoc(doc(db, 'shops', shop.id, 'cashRegisters', sid), {
        ownerId: uid,
        storeId: defaultStoreId,
        operatorId: activeStaff?.id || '',
        operatorName: (activeStaff?.name || 'Operador Balcão').slice(0, 80),
        openedAtISO: `${todayISO()} ${nowTimeBR()}`,
        openingBalance: balance,
        cashSalesTotal: 0,
        pixCardTotal: 0,
        status: 'aberto',
        notes: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      notify(`Caixa aberto com fundo inicial de ${formatBRL(balance)}!`);
      setShowOpenRegisterModal(false);
    } catch (error) {
      notify(getFriendlyFirestoreError(error), 'error');
      logFirestoreError(error, OperationType.WRITE, `shops/${shop.id}/cashRegisters`);
    } finally {
      setSavingRegister(false);
    }
  };

  const handleCloseRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!openCashRegister) return;
    const expectedCash =
      openCashRegister.openingBalance + openCashRegister.cashSalesTotal;
    const counted = Math.max(0, Number(countedBalanceInput) || 0);
    const diff = Number((counted - expectedCash).toFixed(2));
    setSavingRegister(true);
    try {
      await updateDoc(doc(db, 'shops', shop.id, 'cashRegisters', openCashRegister.id), {
        closedAtISO: `${todayISO()} ${nowTimeBR()}`,
        countedBalance: counted,
        differenceAmount: diff,
        status: 'fechado',
        notes: registerCloseNotes.trim().slice(0, 400),
        updatedAt: serverTimestamp(),
      });
      notify(
        diff === 0
          ? 'Caixa fechado sem divergências!'
          : `Caixa fechado (diferença de ${formatBRL(diff)}).`,
        diff === 0 ? 'success' : 'info'
      );
      setShowCloseRegisterModal(false);
      setCountedBalanceInput('');
      setRegisterCloseNotes('');
    } catch (error) {
      notify(getFriendlyFirestoreError(error), 'error');
      logFirestoreError(
        error,
        OperationType.UPDATE,
        `shops/${shop.id}/cashRegisters/${openCashRegister.id}`
      );
    } finally {
      setSavingRegister(false);
    }
  };

  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (checkoutLockRef.current || cart.length === 0) return;

    if (!discountCheck.ok) {
      notify(discountCheck.reason || 'Desconto acima do limite do perfil.', 'error');
      return;
    }

    const linkedOS = selectedOSId ? orders.find((o) => o.id === selectedOSId) : undefined;
    if (linkedOS && isOrderPaidInFinance(linkedOS, sales)) {
      notify(
        `${linkedOS.orderNumber} já teve pagamento, baixa de estoque e comissão registrados. Operação bloqueada para evitar duplicidade.`,
        'error'
      );
      return;
    }

    const customer = customers.find((c) => c.id === customerId);
    const customerName = customer?.name || 'Consumidor Balcão';
    const saleId = makeSafeId('sale');
    const maxSaleNum = sales.reduce(
      (max, s) => Math.max(max, parseInt(s.saleNumber.replace(/\D/g, ''), 10) || 0),
      2091 + sales.length
    );
    const saleNumber = `VD-${maxSaleNum + 1}`;
    const supportsInstallments =
      paymentMethod === 'crediario' ||
      paymentMethod === 'credito' ||
      paymentMethod === 'link_pagamento' ||
      paymentMethod === 'boleto';
    const count = supportsInstallments
      ? Math.max(1, Math.min(12, installmentsCount))
      : 1;

    checkoutLockRef.current = true;
    setSaving(true);
    try {
      const batch = writeBatch(db);
      const itemsSummary = cart
        .map((i) => `${i.qty}x ${i.name}`)
        .join(' · ')
        .slice(0, 400);

      const salePayload = {
        ownerId: uid,
        saleNumber,
        storeId: defaultStoreId,
        customerId: customer?.id || '',
        customerName: customerName.slice(0, 100),
        serviceOrderId: selectedOSId,
        sellerId: selectedSeller?.id || '',
        sellerName: (selectedSeller?.name || 'Balcão').slice(0, 80),
        commissionRate,
        commissionAmount,
        paymentMethod,
        installmentsCount: count,
        totalAmount: finalTotal,
        discountAmount: discountValue,
        fiscalStatus: fiscalType === 'nenhuma' ? 'nao_solicitada' : 'pendente',
        fiscalType,
        fiscalNumber: '',
        itemsSummary,
        status:
          paymentMethod === 'crediario' || paymentMethod === 'boleto'
            ? 'crediario'
            : 'pago',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      batch.set(doc(db, 'shops', shop.id, 'sales', saleId), salePayload);

      // Agrega baixas de estoque uma única vez e libera reserva da O.S. quando aplicável
      const stockDeductionMap = new Map<string, number>();
      for (const item of cart) {
        if (!item.productId) continue;
        const prod = products.find((p) => p.id === item.productId);
        if (prod && prod.category !== 'servico') {
          stockDeductionMap.set(prod.id, (stockDeductionMap.get(prod.id) || 0) + item.qty);
        }
      }

      if (linkedOS?.frameProductId && !linkedOS.stockDeducted) {
        const frameProd = products.find((p) => p.id === linkedOS.frameProductId);
        if (frameProd && frameProd.category !== 'servico' && !stockDeductionMap.has(frameProd.id)) {
          stockDeductionMap.set(frameProd.id, 1);
        }
      }

      stockDeductionMap.forEach((qtyToDeduct, prodId) => {
        const prod = products.find((p) => p.id === prodId);
        if (!prod || !prod.createdAt || !prod.barcode || !prod.sku || !prod.storeId) return;
        const releaseReserved =
          linkedOS?.frameProductId === prod.id && linkedOS.frameReserved ? 1 : 0;
        if (releaseReserved > 0) {
          batch.update(doc(db, 'shops', shop.id, 'products', prod.id), {
            stockQty: Math.max(0, prod.stockQty - qtyToDeduct),
            reservedQty: Math.max(0, (prod.reservedQty || 0) - releaseReserved),
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.update(doc(db, 'shops', shop.id, 'products', prod.id), {
            stockQty: Math.max(0, prod.stockQty - qtyToDeduct),
            updatedAt: serverTimestamp(),
          });
        }
      });

      // Atualiza O.S. vinculada de forma atômica
      if (linkedOS) {
        const nextOrderStatus =
          linkedOS.status === 'orcamento' ||
          linkedOS.status === 'aprovado' ||
          linkedOS.status === 'laboratorio' ||
          linkedOS.status === 'lente_chegou'
            ? 'montagem'
            : linkedOS.status;
        batch.update(doc(db, 'shops', shop.id, 'serviceOrders', linkedOS.id), {
          depositAmount: Math.min(linkedOS.totalAmount, linkedOS.depositAmount + finalTotal),
          paymentRecorded: true,
          paidSaleId: saleId,
          stockDeducted: true,
          commissionRecorded: true,
          status: nextOrderStatus,
          stageHistory: appendStageHistory(linkedOS.stageHistory, {
            stage: nextOrderStatus,
            at: `${todayISO()} ${nowTimeBR()}`,
            by: selectedSeller?.name || activeStaff?.name || 'Caixa',
            note: `Recebimento PDV (${saleNumber})`,
          }),
          frameReserved: false,
          updatedAt: serverTimestamp(),
        });
      }

      // Atualiza sessão de caixa aberta
      if (openCashRegister) {
        const isCash = paymentMethod === 'dinheiro';
        batch.update(doc(db, 'shops', shop.id, 'cashRegisters', openCashRegister.id), {
          cashSalesTotal: openCashRegister.cashSalesTotal + (isCash ? finalTotal : 0),
          pixCardTotal: openCashRegister.pixCardTotal + (!isCash ? finalTotal : 0),
          updatedAt: serverTimestamp(),
        });
      }

      // Gera parcelas se for crediário próprio / carnê ou boleto
      if (paymentMethod === 'crediario' || paymentMethod === 'boleto') {
        const baseAmt = Number((finalTotal / count).toFixed(2));
        for (let idx = 1; idx <= count; idx++) {
          const instId = makeSafeId(`inst_${idx}`);
          const amount =
            idx === count
              ? Number((finalTotal - baseAmt * (count - 1)).toFixed(2))
              : baseAmt;
          batch.set(doc(db, 'shops', shop.id, 'installments', instId), {
            ownerId: uid,
            saleId,
            saleNumber,
            customerId: customer?.id || '',
            customerName: customerName.slice(0, 100),
            customerPhone: (customer?.phone || '').slice(0, 24),
            storeId: defaultStoreId,
            installmentNumber: idx,
            totalInstallments: count,
            dueDate: addDaysISO(idx * 30),
            amount,
            status: 'aberto',
            paidDate: '',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }

      await batch.commit();

      if (exceedsRoleLimit && managerDiscountOverride) {
        await onLogAudit?.({
          action: 'desconto_acima_limite',
          targetType: 'Venda',
          targetLabel: saleNumber,
          details: `Desconto de ${discountCheck.percent}% (${formatBRL(discountValue)}) liberado pelo gerente sobre ${formatBRL(subtotal)}.`,
          storeId: defaultStoreId,
        });
      }

      setCart([]);
      setSelectedOSId('');
      setChargeFullOrderAmount(false);
      setSelectedPromoId('');
      setDiscount('0');
      setManagerDiscountOverride(false);
      setCashReceived('');
      setCustomCommRate('');
      notify(
        linkedOS
          ? `Venda ${saleNumber} registrada e ${linkedOS.orderNumber} liberada para Em Montagem!`
          : `Venda ${saleNumber} registrada (${formatBRL(finalTotal)})!`
      );
      setReceiptSale({ id: saleId, ...(salePayload as unknown as Omit<Sale, 'id'>) });
    } catch (error) {
      notify(getFriendlyFirestoreError(error), 'error');
      logFirestoreError(error, OperationType.WRITE, `shops/${shop.id}/sales`);
    } finally {
      setSaving(false);
      checkoutLockRef.current = false;
    }
  };

  const handleRefundSale = async (sale: Sale) => {
    if (sale.status === 'cancelado') return;
    try {
      await updateDoc(doc(db, 'shops', shop.id, 'sales', sale.id), {
        status: 'cancelado',
        updatedAt: serverTimestamp(),
      });
      await onLogAudit?.({
        action: 'estorno_venda',
        targetType: 'Venda',
        targetLabel: sale.saleNumber,
        details: `Estorno/Garantia de ${formatBRL(sale.totalAmount)} (${sale.customerName})`,
        storeId: sale.storeId,
      });
      notify(`Venda ${sale.saleNumber} estornada e registrada na auditoria.`, 'info');
    } catch (error) {
      notify(getFriendlyFirestoreError(error), 'error');
      logFirestoreError(error, OperationType.UPDATE, `shops/${shop.id}/sales/${sale.id}`);
    }
  };

  const handleSavePayable = async (e: React.FormEvent) => {
    e.preventDefault();
    const amountNum = Number(pAmount) || 0;
    const parsed = payableSchema.safeParse({
      description: pDesc,
      supplierName: pSupplier,
      dueDate: pDueDate,
      amount: amountNum,
    });
    if (!parsed.success) {
      notify(parsed.error.issues[0]?.message || 'Verifique os campos da conta.', 'error');
      return;
    }
    setSavingPayable(true);
    try {
      const pid = makeSafeId('pay');
      await setDoc(doc(db, 'shops', shop.id, 'payables', pid), {
        ownerId: uid,
        storeId: defaultStoreId,
        description: pDesc.trim().slice(0, 120),
        supplierName: pSupplier.trim().slice(0, 80),
        category: pCategory,
        dueDate: pDueDate.slice(0, 12),
        amount: amountNum,
        status: 'aberto',
        paidDate: '',
        notes: pNotes.trim().slice(0, 300),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      notify('Conta a pagar lançada!');
      setShowPayableModal(false);
      setPDesc('');
      setPSupplier('');
      setPAmount('');
      setPNotes('');
    } catch (error) {
      notify(getFriendlyFirestoreError(error), 'error');
      logFirestoreError(error, OperationType.WRITE, `shops/${shop.id}/payables`);
    } finally {
      setSavingPayable(false);
    }
  };

  const markPayablePaid = async (bill: PayableBill) => {
    try {
      await updateDoc(doc(db, 'shops', shop.id, 'payables', bill.id), {
        status: 'pago',
        paidDate: todayISO(),
        updatedAt: serverTimestamp(),
      });
      notify(`Conta "${bill.description}" baixada como paga!`);
    } catch (error) {
      notify(getFriendlyFirestoreError(error), 'error');
      logFirestoreError(error, OperationType.UPDATE, `shops/${shop.id}/payables/${bill.id}`);
    }
  };

  const deletePayableBill = async (bill: PayableBill) => {
    try {
      await deleteDoc(doc(db, 'shops', shop.id, 'payables', bill.id));
      notify('Lançamento removido.', 'info');
    } catch (error) {
      notify(getFriendlyFirestoreError(error), 'error');
      logFirestoreError(error, OperationType.DELETE, `shops/${shop.id}/payables/${bill.id}`);
    }
  };

  const markInstallmentPaid = async (inst: Installment) => {
    try {
      await updateDoc(doc(db, 'shops', shop.id, 'installments', inst.id), {
        status: 'pago',
        paidDate: todayISO(),
        updatedAt: serverTimestamp(),
      });
      notify(`Parcela ${inst.installmentNumber}/${inst.totalInstallments} de ${inst.customerName} baixada!`);
    } catch (error) {
      notify(getFriendlyFirestoreError(error), 'error');
      logFirestoreError(
        error,
        OperationType.UPDATE,
        `shops/${shop.id}/installments/${inst.id}`
      );
    }
  };

  const markContractRemainingPaid = async (openList: Installment[], customerName: string, saleNumber: string) => {
    if (openList.length === 0) return;
    try {
      const batch = writeBatch(db);
      const paidDate = todayISO();
      for (const inst of openList) {
        batch.update(doc(db, 'shops', shop.id, 'installments', inst.id), {
          status: 'pago',
          paidDate,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      notify(`Carnê ${saleNumber} (${customerName}) quitado integralmente!`);
    } catch (error) {
      notify(getFriendlyFirestoreError(error), 'error');
      logFirestoreError(error, OperationType.WRITE, `shops/${shop.id}/installments`);
    }
  };

  const emitFiscalDoc = async (sale: Sale, targetType?: 'nfce' | 'nfe') => {
    const resolvedType =
      targetType || (sale.fiscalType === 'nfe' ? 'nfe' : 'nfce');
    const prefix = resolvedType === 'nfe' ? 'NF-e' : 'NFC-e';
    const docNum = `${prefix} ${String(Math.floor(100000 + Math.random() * 899999))}`;
    try {
      await updateDoc(doc(db, 'shops', shop.id, 'sales', sale.id), {
        fiscalStatus: 'emitida',
        fiscalType: resolvedType,
        fiscalNumber: docNum,
        updatedAt: serverTimestamp(),
      });
      notify(`${docNum} emitida com sucesso!`);
    } catch (error) {
      notify(getFriendlyFirestoreError(error), 'error');
      logFirestoreError(error, OperationType.UPDATE, `shops/${shop.id}/sales/${sale.id}`);
    }
  };

  // Cadastro / Edição de Funcionário direto do PDV
  const openNewStaffModal = () => {
    setEditingStaff(null);
    setSName('');
    setSRole('vendedor');
    setSStoreId(defaultStoreId);
    setSCommRate('5');
    setSActive(true);
    setShowStaffModal(true);
  };

  const openEditStaffModal = (member: StaffMember) => {
    setEditingStaff(member);
    setSName(member.name);
    setSRole(member.role);
    setSStoreId(member.storeId);
    setSCommRate(String(member.commissionRate));
    setSActive(member.active);
    setShowStaffModal(true);
  };

  const handleSaveStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sName.trim()) {
      notify('Informe o nome do colaborador.', 'error');
      return;
    }
    setSavingStaff(true);
    const rate = Math.max(0, Math.min(100, Number(sCommRate) || 0));
    try {
      if (editingStaff) {
        await updateDoc(doc(db, 'shops', shop.id, 'staff', editingStaff.id), {
          name: sName.trim().slice(0, 80),
          role: sRole,
          storeId: sStoreId,
          commissionRate: rate,
          active: sActive,
          updatedAt: serverTimestamp(),
        });
      } else {
        const staffId = makeSafeId('staff');
        await setDoc(doc(db, 'shops', shop.id, 'staff', staffId), {
          ownerId: uid,
          name: sName.trim().slice(0, 80),
          role: sRole,
          storeId: sStoreId,
          commissionRate: rate,
          active: sActive,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      notify(editingStaff ? 'Dados do funcionário atualizados.' : 'Funcionário cadastrado!');
      setShowStaffModal(false);
    } catch (error) {
      notify(getFriendlyFirestoreError(error), 'error');
      logFirestoreError(error, OperationType.WRITE, `shops/${shop.id}/staff`);
    } finally {
      setSavingStaff(false);
    }
  };

  const quickUpdateCommissionRate = async (member: StaffMember, nextRate: number) => {
    const safeRate = Math.max(0, Math.min(100, nextRate));
    if (safeRate === member.commissionRate) return;
    try {
      await updateDoc(doc(db, 'shops', shop.id, 'staff', member.id), {
        commissionRate: safeRate,
        updatedAt: serverTimestamp(),
      });
      notify(`Comissão de ${member.name} ajustada para ${safeRate}%.`, 'info');
    } catch (error) {
      notify(getFriendlyFirestoreError(error), 'error');
      logFirestoreError(error, OperationType.UPDATE, `shops/${shop.id}/staff/${member.id}`);
    }
  };

  const scopedSales = useMemo(
    () => sales.filter((s) => activeStoreId === 'all' || s.storeId === activeStoreId),
    [sales, activeStoreId]
  );

  const scopedInstallments = useMemo(
    () => installments.filter((i) => activeStoreId === 'all' || i.storeId === activeStoreId),
    [installments, activeStoreId]
  );

  const scopedPayables = useMemo(
    () =>
      payables
        .filter((p) => activeStoreId === 'all' || p.storeId === activeStoreId)
        .filter((p) => payStatusFilter === 'all' || p.status === payStatusFilter)
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
    [payables, activeStoreId, payStatusFilter]
  );

  const scopedAuditLogs = useMemo(
    () =>
      auditLogs
        .filter((a) => activeStoreId === 'all' || a.storeId === activeStoreId)
        .filter((a) => auditFilterAction === 'all' || a.action === auditFilterAction),
    [auditLogs, activeStoreId, auditFilterAction]
  );

  const periodFilteredSales = useMemo(() => {
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOf7d = new Date(startOfToday);
    startOf7d.setDate(startOf7d.getDate() - 6);
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);

    return scopedSales.filter((s) => {
      if (s.status === 'cancelado') return false;
      if (commPeriod === 'all') return true;
      const d = getSaleDate(s);
      if (!d) return true;
      if (commPeriod === 'today') return d >= startOfToday;
      if (commPeriod === '7d') return d >= startOf7d;
      if (commPeriod === 'month') return d >= startOfMonth;
      return true;
    });
  }, [scopedSales, commPeriod]);

  const computeSaleCommissionByMode = (sale: Sale): number => {
    if (commissionMode === 'faturamento') return sale.commissionAmount;
    const summaryLower = sale.itemsSummary.toLowerCase();
    const matchedCost = products.reduce((sum, p) => {
      if (
        summaryLower.includes(p.name.toLowerCase()) ||
        (p.sku && summaryLower.includes(p.sku.toLowerCase()))
      ) {
        return sum + p.costPrice;
      }
      return sum;
    }, 0);
    const estCost = matchedCost > 0 ? Math.min(sale.totalAmount, matchedCost) : sale.totalAmount * 0.4;
    const marginBase = Math.max(0, sale.totalAmount - estCost);
    return Number(((marginBase * sale.commissionRate) / 100).toFixed(2));
  };

  interface EmployeeCommissionRow {
    key: string;
    member?: StaffMember;
    name: string;
    roleLabel: string;
    commissionRate: number;
    active: boolean;
    salesCount: number;
    salesTotal: number;
    commissionTotal: number;
    avgTicket: number;
    sales: Sale[];
  }

  const employeeCommissionRows = useMemo(() => {
    const rowsMap = new Map<string, EmployeeCommissionRow>();

    staff
      .filter((m) => activeStoreId === 'all' || m.storeId === activeStoreId)
      .forEach((m) => {
        rowsMap.set(m.id, {
          key: m.id,
          member: m,
          name: m.name,
          roleLabel: ROLE_LABELS[m.role],
          commissionRate: m.commissionRate,
          active: m.active,
          salesCount: 0,
          salesTotal: 0,
          commissionTotal: 0,
          avgTicket: 0,
          sales: [],
        });
      });

    for (const s of periodFilteredSales) {
      const targetKey =
        s.sellerId && rowsMap.has(s.sellerId)
          ? s.sellerId
          : s.sellerName && s.sellerName !== 'Balcão'
            ? `name_${s.sellerName}`
            : 'balcao';
      const commVal = computeSaleCommissionByMode(s);

      const existing = rowsMap.get(targetKey);
      if (existing) {
        existing.salesCount += 1;
        existing.salesTotal += s.totalAmount;
        existing.commissionTotal += commVal;
        existing.sales.push(s);
      } else {
        rowsMap.set(targetKey, {
          key: targetKey,
          name: targetKey === 'balcao' ? 'Balcão (Sem funcionário)' : s.sellerName || 'Balcão',
          roleLabel: targetKey === 'balcao' ? 'Venda direta' : 'Colaborador',
          commissionRate: s.commissionRate || 0,
          active: true,
          salesCount: 1,
          salesTotal: s.totalAmount,
          commissionTotal: commVal,
          avgTicket: s.totalAmount,
          sales: [s],
        });
      }
    }

    const list = Array.from(rowsMap.values()).map((r) => ({
      ...r,
      avgTicket: r.salesCount > 0 ? r.salesTotal / r.salesCount : 0,
    }));

    const q = staffFilterText.trim().toLowerCase();
    return list
      .filter((r) => !q || r.name.toLowerCase().includes(q) || r.roleLabel.toLowerCase().includes(q))
      .sort((a, b) => {
        if (a.key === 'balcao') return 1;
        if (b.key === 'balcao') return -1;
        if (b.commissionTotal !== a.commissionTotal) return b.commissionTotal - a.commissionTotal;
        return b.salesTotal - a.salesTotal;
      });
  }, [staff, activeStoreId, periodFilteredSales, staffFilterText, commissionMode, products]);

  const commissionKPIs = useMemo(() => {
    let totalSold = 0;
    let totalComm = 0;
    let totalCount = 0;
    for (const s of periodFilteredSales) {
      totalSold += s.totalAmount;
      totalComm += computeSaleCommissionByMode(s);
      totalCount += 1;
    }
    const scopedStaff = staff.filter((m) => activeStoreId === 'all' || m.storeId === activeStoreId);
    const activeScoped = scopedStaff.filter((m) => m.active);
    const activeCount = activeScoped.length;
    const avgRate =
      activeCount > 0
        ? activeScoped.reduce((acc, m) => acc + m.commissionRate, 0) / activeCount
        : 0;
    return {
      totalSold,
      totalComm,
      totalCount,
      avgTicket: totalCount > 0 ? totalSold / totalCount : 0,
      activeCount,
      totalStaff: scopedStaff.length,
      avgRate,
    };
  }, [periodFilteredSales, staff, activeStoreId, commissionMode, products]);

  const selectedEmployeeRow = useMemo(() => {
    if (selectedEmployeeKey) {
      const found = employeeCommissionRows.find((r) => r.key === selectedEmployeeKey);
      if (found) return found;
    }
    return employeeCommissionRows.find((r) => r.salesCount > 0) || employeeCommissionRows[0] || null;
  }, [employeeCommissionRows, selectedEmployeeKey]);

  const handleExportCommissionsCSV = () => {
    const header =
      'Funcionario;Funcao;Status;Taxa_Comissao_%;Qtd_Vendas;Total_Vendido;Ticket_Medio;Comissao_A_Pagar';
    const lines = employeeCommissionRows.map((r) =>
      [
        r.name,
        r.roleLabel,
        r.active ? 'Ativo' : 'Inativo',
        r.commissionRate.toFixed(1),
        r.salesCount,
        r.salesTotal.toFixed(2),
        r.avgTicket.toFixed(2),
        r.commissionTotal.toFixed(2),
      ].join(';')
    );
    const csvContent = '\uFEFF' + [header, ...lines].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `comissoes-${todayISO()}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const today = todayISO();

  const activeCrediarioInstallments = useMemo(() => {
    return scopedInstallments.filter((inst) => {
      const sale = sales.find((s) => s.id === inst.saleId);
      return !sale || sale.status !== 'cancelado';
    });
  }, [scopedInstallments, sales]);

  const crediarioContracts = useMemo(() => {
    const grouped = new Map<string, Installment[]>();
    for (const inst of activeCrediarioInstallments) {
      const list = grouped.get(inst.saleId) || [];
      list.push(inst);
      grouped.set(inst.saleId, list);
    }

    return Array.from(grouped.entries())
      .map(([saleId, items]) => {
        const sorted = [...items].sort((a, b) => a.installmentNumber - b.installmentNumber);
        const first = sorted[0];
        const saleObj = sales.find((s) => s.id === saleId);
        const linkedOrder = saleObj?.serviceOrderId
          ? orders.find((o) => o.id === saleObj.serviceOrderId)
          : undefined;
        const installmentsSum = sorted.reduce((acc, i) => acc + i.amount, 0);
        const contractTotal = saleObj?.totalAmount ?? installmentsSum;
        const paidTotal = sorted
          .filter((i) => i.status === 'pago')
          .reduce((acc, i) => acc + i.amount, 0);
        const remainingTotal = sorted
          .filter((i) => i.status !== 'pago')
          .reduce((acc, i) => acc + i.amount, 0);
        const overdueTotal = sorted
          .filter((i) => i.status !== 'pago' && i.dueDate < today)
          .reduce((acc, i) => acc + i.amount, 0);
        const openItems = sorted.filter((i) => i.status !== 'pago');
        const paidCount = sorted.length - openItems.length;
        const nextDueDate = openItems[0]?.dueDate || sorted[sorted.length - 1]?.dueDate || '';

        return {
          saleId,
          saleNumber: first.saleNumber,
          customerName: first.customerName,
          customerPhone: first.customerPhone || '',
          saleObj,
          linkedOrder,
          installments: sorted,
          openItems,
          installmentsSum,
          contractTotal,
          paidTotal,
          remainingTotal,
          overdueTotal,
          paidCount,
          totalCount: sorted.length,
          nextDueDate,
          hasOverdue: overdueTotal > 0,
          isFullyPaid: openItems.length === 0,
        };
      })
      .sort((a, b) => {
        if (a.isFullyPaid !== b.isFullyPaid) return a.isFullyPaid ? 1 : -1;
        return a.nextDueDate.localeCompare(b.nextDueDate);
      });
  }, [activeCrediarioInstallments, sales, orders, today]);

  const crediarioKPIs = useMemo(() => {
    let fullContractTotal = 0;
    let paidTotal = 0;
    let remainingTotal = 0;
    let overdueTotal = 0;
    for (const c of crediarioContracts) {
      fullContractTotal += c.contractTotal;
      paidTotal += c.paidTotal;
      remainingTotal += c.remainingTotal;
      overdueTotal += c.overdueTotal;
    }
    return {
      fullContractTotal,
      paidTotal,
      remainingTotal,
      overdueTotal,
      contractsCount: crediarioContracts.length,
    };
  }, [crediarioContracts]);

  const filteredCrediarioContracts = useMemo(() => {
    const q = crediarioSearch.trim().toLowerCase();
    return crediarioContracts
      .filter((c) => {
        if (crediarioFilter === 'open') return !c.isFullyPaid;
        if (crediarioFilter === 'overdue') return c.hasOverdue;
        if (crediarioFilter === 'paid') return c.isFullyPaid;
        return true;
      })
      .filter((c) => {
        if (!q) return true;
        return (
          c.customerName.toLowerCase().includes(q) ||
          c.saleNumber.toLowerCase().includes(q) ||
          (c.linkedOrder?.orderNumber || '').toLowerCase().includes(q)
        );
      });
  }, [crediarioContracts, crediarioFilter, crediarioSearch]);

  const filteredCrediarioInstallments = useMemo(() => {
    const q = crediarioSearch.trim().toLowerCase();
    return activeCrediarioInstallments
      .filter((inst) => {
        if (crediarioFilter === 'open') return inst.status !== 'pago';
        if (crediarioFilter === 'overdue') return inst.status !== 'pago' && inst.dueDate < today;
        if (crediarioFilter === 'paid') return inst.status === 'pago';
        return true;
      })
      .filter((inst) => {
        if (!q) return true;
        return (
          inst.customerName.toLowerCase().includes(q) ||
          inst.saleNumber.toLowerCase().includes(q)
        );
      });
  }, [activeCrediarioInstallments, crediarioFilter, crediarioSearch, today]);

  const payableSummary = useMemo(() => {
    const storePayables = payables.filter(
      (p) => activeStoreId === 'all' || p.storeId === activeStoreId
    );
    const open = storePayables.filter((p) => p.status !== 'pago');
    return {
      openTotal: open.reduce((acc, p) => acc + p.amount, 0),
      overdueCount: open.filter((p) => p.dueDate < today).length,
      paidTotal: storePayables
        .filter((p) => p.status === 'pago')
        .reduce((acc, p) => acc + p.amount, 0),
    };
  }, [payables, activeStoreId, today]);

  return (
    <div className="space-y-6 ideal-pop">
      {/* Cabeçalho unificado Caixa e Financeiro */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 no-print">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">
            Caixa, Financeiro e Auditoria
          </h1>
          <p className="text-sm text-slate-400">
            Abertura/fechamento de caixa, vendas e OS, crediário, contas a pagar, comissões e auditoria.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 tech-surface border border-[#D4AF37]/20 rounded-lg overflow-x-auto w-fit max-w-full">
          {[
            { id: 'pdv', label: 'Caixa (PDV)' },
            { id: 'bip', label: 'Leitor Bip' },
            { id: 'crediario', label: 'Receber / Carnê' },
            { id: 'pagar', label: 'Contas a Pagar' },
            { id: 'vendas', label: 'Vendas e Notas' },
            { id: 'comissoes', label: 'Comissões' },
            { id: 'auditoria', label: 'Auditoria' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id as PosSubTab)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer ideal-pill-pop ${
                subTab === tab.id
                  ? 'tech-nav-active border border-[#F5C451] font-semibold'
                  : 'text-slate-300 hover:text-white hover:bg-white/[0.04] border border-transparent'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* ÁREA INDIVIDUAL: BIPAGEM / LEITOR DE CÓDIGO DE BARRAS */}
      {subTab === 'bip' && (
        <div className="space-y-6 ideal-pop">
          <div className="tech-surface tech-reticle border border-[#F5C451]/35 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex items-center gap-2 text-sm font-semibold text-white">
                <ScanLine className="w-4 h-4 text-[#F5C451]" />
                <span>Leitor de Código de Barras Pronto</span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSoundEnabled((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-white/[0.04] border border-[#D4AF37]/20 rounded-lg hover:bg-white/[0.08] cursor-pointer whitespace-nowrap"
                >
                  {soundEnabled ? (
                    <Volume2 className="w-3.5 h-3.5 text-[#F5C451]" />
                  ) : (
                    <VolumeX className="w-3.5 h-3.5 text-slate-500" />
                  )}
                  <span>{soundEnabled ? 'Som ativo' : 'Silenciado'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSubTab('pdv');
                    onNavigateTab?.('pdv');
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold tech-btn-gold rounded-lg cursor-pointer whitespace-nowrap"
                >
                  <span>
                    Ir para o Caixa
                    {cart.length > 0 ? ` (${cart.reduce((acc, i) => acc + i.qty, 0)})` : ''}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
                <div className="flex items-center gap-1 p-1 tech-inset border border-[#D4AF37]/20 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setBipMode('venda')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ideal-pill-pop ${
                      bipMode === 'venda'
                        ? 'tech-nav-active border border-[#F5C451] font-semibold'
                        : 'text-slate-300 hover:text-white border border-transparent'
                    }`}
                  >
                    Bipar para Venda
                  </button>
                  <button
                    type="button"
                    onClick={() => setBipMode('conferencia')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ideal-pill-pop ${
                      bipMode === 'conferencia'
                        ? 'tech-nav-active border border-[#F5C451] font-semibold'
                        : 'text-slate-300 hover:text-white border border-transparent'
                    }`}
                  >
                    Conferência de Estoque
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    barcodeInputRef.current?.focus();
                    barcodeInputRef.current?.select();
                  }}
                  className="px-3 py-2 text-xs font-mono font-medium text-slate-200 bg-white/[0.04] border border-[#D4AF37]/20 rounded-lg hover:border-[#F5C451]/50 hover:text-[#F5C451] cursor-pointer whitespace-nowrap"
                >
                  Focar leitor (F2)
                </button>
              </div>
            </div>

            <div className="relative">
              <Barcode className="w-5 h-5 text-[#F5C451] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                ref={barcodeInputRef}
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                onKeyDown={handleBarcodeEnter}
                placeholder="Bipe o código de barras (EAN), SKU ou digite o nome do produto + Enter..."
                className="w-full pl-11 pr-4 py-3 text-base font-mono bg-[#050506] border border-[#D4AF37]/25 text-slate-100 placeholder:font-sans placeholder:text-sm placeholder:text-slate-500 rounded-xl focus:outline-none focus:border-[#F5C451]"
              />
            </div>

            {lastScanned && (
              <div className="tech-inset border border-[#D4AF37]/20 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="min-w-0 space-y-0.5">
                  <p className="text-emerald-400 font-medium truncate">
                    Último bipado: <strong className="text-white">{lastScanned.name}</strong>
                  </p>
                  <p className="font-mono text-slate-400 tabular-nums">
                    EAN: {lastScanned.barcode} · SKU: {lastScanned.sku} · Estoque: {lastScanned.stockQty} un.
                  </p>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <span className="font-mono text-base font-bold text-[#F5C451] tabular-nums">
                    {formatBRL(lastScanned.price)}
                  </span>
                  {bipMode === 'conferencia' && lastScanned.category !== 'servico' && (
                    <div className="inline-flex items-center gap-1 border border-[#D4AF37]/20 rounded-lg bg-[#050506] px-1.5 py-1">
                      <button
                        type="button"
                        onClick={() => adjustScannedStock(lastScanned.productId, -1)}
                        className="px-2 py-0.5 text-xs font-mono text-slate-400 hover:text-white cursor-pointer"
                      >
                        -1 est.
                      </button>
                      <button
                        type="button"
                        onClick={() => adjustScannedStock(lastScanned.productId, 1)}
                        className="px-2 py-0.5 text-xs font-mono text-[#F5C451] font-semibold hover:text-white cursor-pointer"
                      >
                        +1 est.
                      </button>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-8 tech-surface border border-[#D4AF37]/20 rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D4AF37]/20 pb-3">
                <div className="flex items-center gap-1 overflow-x-auto max-w-full">
                  <button
                    type="button"
                    onClick={() => setPdvCategory('all')}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer border ideal-pill-pop ${
                      pdvCategory === 'all'
                        ? 'tech-nav-active border-[#F5C451] font-semibold'
                        : 'text-slate-300 hover:text-white hover:bg-white/[0.04] border-transparent'
                    }`}
                  >
                    Todos ({products.filter((p) => activeStoreId === 'all' || p.storeId === activeStoreId).length})
                  </button>
                  {Object.entries(CATEGORY_LABELS).map(([k, label]) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => setPdvCategory(k as ProductCategory)}
                      className={`px-2.5 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer border ideal-pill-pop ${
                        pdvCategory === k
                          ? 'tech-nav-active border-[#F5C451] font-semibold'
                          : 'text-slate-300 hover:text-white hover:bg-white/[0.04] border-transparent'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="divide-y divide-white/10 max-h-[520px] overflow-y-auto">
                {scopedProducts.length === 0 ? (
                  <div className="py-10 text-center text-sm text-slate-400">
                    Nenhum produto encontrado para &ldquo;{searchTerm}&rdquo;.
                  </div>
                ) : (
                  scopedProducts.map((p) => {
                    const imgSrc = p.imageKey ? PRODUCT_IMAGE_MAP[p.imageKey] : undefined;
                    return (
                      <div
                        key={p.id}
                        className="py-2.5 flex items-center justify-between gap-3 hover:bg-white/[0.04] px-2 rounded-lg transition-colors"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-10 h-9 rounded-md bg-white/[0.06] border border-[#D4AF37]/20 overflow-hidden shrink-0 flex items-center justify-center">
                            {imgSrc && !failedImages[p.id] ? (
                              <img
                                src={imgSrc}
                                alt={p.name}
                                referrerPolicy="no-referrer"
                                onError={() =>
                                  setFailedImages((prev) => ({ ...prev, [p.id]: true }))
                                }
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <Glasses className="w-4 h-4 text-slate-500" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-white truncate">{p.name}</p>
                            <p className="text-xs font-mono text-slate-400 tabular-nums truncate">
                              {p.barcode} · {p.sku} · Disp.: {getAvailableProductQty(p)}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                          <span className="font-mono text-sm font-bold text-[#F5C451] tabular-nums">
                            {formatBRL(p.salePrice)}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleScanProduct(p)}
                            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold tech-btn-gold rounded-lg cursor-pointer whitespace-nowrap"
                          >
                            <ScanLine className="w-3.5 h-3.5" />
                            <span>{bipMode === 'venda' ? 'Bipar' : 'Conferir'}</span>
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            <div className="lg:col-span-4 space-y-6">
              {bipMode === 'venda' ? (
                <div className="tech-surface border border-[#D4AF37]/20 rounded-xl p-5 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-display text-base font-semibold text-white">
                      Cesta para o Caixa
                    </h2>
                    {cart.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setCart([])}
                        className="text-xs text-slate-400 hover:text-rose-400 cursor-pointer"
                      >
                        Limpar tudo
                      </button>
                    )}
                  </div>

                  {cart.length === 0 ? (
                    <p className="text-xs text-slate-400 py-6 text-center border border-dashed border-[#D4AF37]/25 rounded-lg tech-inset">
                      Bipe um código de barras acima para enviar produtos ao fechamento da venda.
                    </p>
                  ) : (
                    <div className="divide-y divide-white/10 tech-inset border border-[#D4AF37]/20 rounded-lg px-3 max-h-[260px] overflow-y-auto">
                      {cart.map((item) => (
                        <div key={item.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <p className="font-medium text-white truncate">{item.name}</p>
                            <p className="font-mono text-slate-400 tabular-nums">
                              {item.qty}x {formatBRL(item.price)}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => updateCartQty(item.id, -1)}
                              className="p-1 text-slate-300 hover:text-white bg-white/[0.04] border border-[#D4AF37]/20 rounded cursor-pointer"
                              aria-label="Diminuir quantidade"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <span className="font-mono text-white w-5 text-center tabular-nums">
                              {item.qty}
                            </span>
                            <button
                              type="button"
                              onClick={() => updateCartQty(item.id, 1)}
                              className="p-1 text-slate-300 hover:text-white bg-white/[0.04] border border-[#D4AF37]/20 rounded cursor-pointer"
                              aria-label="Aumentar quantidade"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex items-center justify-between pt-2 border-t border-[#D4AF37]/20 text-sm">
                    <span className="text-slate-400">Subtotal bipado</span>
                    <span className="font-mono font-bold text-[#F5C451] tabular-nums">
                      {formatBRL(subtotal)}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setSubTab('pdv');
                      onNavigateTab?.('pdv');
                    }}
                    className="w-full py-2.5 tech-btn-gold text-xs font-semibold rounded-lg cursor-pointer inline-flex items-center justify-center gap-2"
                  >
                    <span>Fechar Venda no Caixa</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <div className="tech-surface border border-[#D4AF37]/20 rounded-xl p-5 space-y-3">
                  <div className="flex items-center gap-2">
                    <PackageCheck className="w-4 h-4 text-[#F5C451]" />
                    <h2 className="font-display text-base font-semibold text-white">
                      Modo Conferência de Estoque
                    </h2>
                  </div>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    Os códigos bipados neste modo consultam preço e saldo sem alterar a cesta de vendas. Use os botões{' '}
                    <span className="font-mono font-semibold text-[#F5C451]">-1 / +1 est.</span> no leitor para ajustar unidades.
                  </p>
                </div>
              )}

              <div className="tech-surface border border-[#D4AF37]/20 rounded-xl p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-sm font-semibold text-white">
                    Histórico de Bipagem
                  </h3>
                  {scanHistory.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setScanHistory([])}
                      className="text-[11px] text-slate-400 hover:text-white cursor-pointer"
                    >
                      Limpar
                    </button>
                  )}
                </div>

                {scanHistory.length === 0 ? (
                  <p className="text-xs text-slate-400 py-4 text-center">
                    Nenhuma leitura realizada nesta sessão.
                  </p>
                ) : (
                  <div className="divide-y divide-white/10 max-h-[260px] overflow-y-auto">
                    {scanHistory.map((entry) => (
                      <div key={entry.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <p className="text-slate-200 font-medium truncate">{entry.name}</p>
                          <p className="font-mono text-[11px] text-slate-400 tabular-nums">
                            {entry.time} · {entry.barcode}
                          </p>
                        </div>
                        <span className="font-mono font-semibold text-[#F5C451] tabular-nums shrink-0">
                          {formatBRL(entry.price)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ABA 1: CAIXA DIÁRIO + FICHEIRO + ADICIONAR O.S. + FECHAMENTO */}
      {subTab === 'pdv' && (
        <div className="space-y-5">
          {/* Barra de Controle de Caixa Diário */}
          <div className="tech-surface border border-[#D4AF37]/20 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <div
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-semibold ${
                  openCashRegister
                    ? 'bg-emerald-500/12 text-emerald-300 border border-emerald-500/35'
                    : 'bg-[#F5C451]/12 text-[#F5C451] border border-[#F5C451]/35'
                }`}
              >
                {openCashRegister ? (
                  <Unlock className="w-3.5 h-3.5" />
                ) : (
                  <Lock className="w-3.5 h-3.5" />
                )}
                <span>{openCashRegister ? 'Caixa Aberto' : 'Caixa Fechado'}</span>
              </div>

              {openCashRegister ? (
                <div className="flex flex-wrap items-center gap-3 text-slate-400 font-mono tabular-nums">
                  <span>Op.: {openCashRegister.operatorName}</span>
                  <span>Fundo: {formatBRL(openCashRegister.openingBalance)}</span>
                  <span>Dinheiro: {formatBRL(openCashRegister.cashSalesTotal)}</span>
                  <span>Pix/Cartão: {formatBRL(openCashRegister.pixCardTotal)}</span>
                  <span className="font-bold text-[#F5C451]">
                    Gaveta:{' '}
                    {formatBRL(openCashRegister.openingBalance + openCashRegister.cashSalesTotal)}
                  </span>
                </div>
              ) : (
                <span className="text-slate-400">
                  Abra o caixa do turno para somar entradas em dinheiro, Pix e cartão automaticamente.
                </span>
              )}
            </div>

            {openCashRegister ? (
              <button
                type="button"
                onClick={() => {
                  setCountedBalanceInput(
                    String(
                      (openCashRegister.openingBalance + openCashRegister.cashSalesTotal).toFixed(2)
                    )
                  );
                  setShowCloseRegisterModal(true);
                }}
                className="px-3 py-1.5 text-xs font-semibold text-[#F5C451] bg-[#F5C451]/12 border border-[#F5C451]/35 rounded-lg hover:bg-[#F5C451]/20 cursor-pointer whitespace-nowrap"
              >
                Fechar Caixa
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setShowOpenRegisterModal(true)}
                className="px-3.5 py-1.5 text-xs font-semibold tech-btn-gold rounded-lg cursor-pointer whitespace-nowrap"
              >
                Abrir Caixa
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Coluna Esquerda: Cadastro & Ficheiro de Clientes */}
            <div className="lg:col-span-7">
              <CustomerDossierPanel
                uid={uid}
                shop={shop}
                stores={stores}
                customers={customers}
                prescriptions={prescriptions}
                customerDocuments={customerDocuments}
                sales={sales}
                orders={orders}
                activeStoreId={activeStoreId}
                selectedCustomerId={customerId}
                onSelectCustomerId={setCustomerId}
                showCustomerSelectorAndForm={true}
              />
            </div>

            {/* Coluna Direita: 1. Adicionar O.S. -> 2. Fechamento da Venda */}
            <div className="lg:col-span-5 space-y-6">
              <div className="tech-surface border border-[#D4AF37]/20 rounded-xl p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <ClipboardPlus className="w-4 h-4 text-[#F5C451] shrink-0" />
                      <h2 className="font-display text-base font-semibold text-white">
                        Adicionar O.S.
                      </h2>
                    </div>
                    <p className="text-xs text-slate-400 truncate mt-0.5">
                      {selectedCustomerObj
                        ? `Cliente: ${selectedCustomerObj.name}`
                        : 'Crie um pedido rápido antes de fechar a venda'}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setShowFullOSModal(true)}
                      className="px-2.5 py-1.5 text-xs font-medium text-slate-200 bg-white/[0.04] border border-[#D4AF37]/20 rounded-lg hover:border-[#F5C451]/50 hover:text-[#F5C451] cursor-pointer whitespace-nowrap ideal-pill-pop"
                    >
                      O.S. Completa
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowQuickOSCard((v) => !v)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-[#F5C451] bg-[#F5C451]/12 border border-[#F5C451]/35 rounded-lg hover:bg-[#F5C451]/20 cursor-pointer whitespace-nowrap ideal-pill-pop"
                    >
                      <span>{showQuickOSCard ? 'Fechar' : '+ Criar O.S. rápida'}</span>
                      {showQuickOSCard ? (
                        <ChevronUp className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>
                  </div>
                </div>

                {showQuickOSCard && (
                  <div className="space-y-3 pt-3 border-t border-[#D4AF37]/20">
                    <div className="grid sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-300 mb-1">
                          Cliente da O.S. *
                        </label>
                        <select
                          value={customerId}
                          onChange={(e) => setCustomerId(e.target.value)}
                          className="w-full px-2.5 py-2 text-xs bg-[#050506] border border-[#D4AF37]/25 text-slate-100 rounded-lg focus:outline-none focus:border-[#F5C451]"
                        >
                          <option value="">Selecionar cliente...</option>
                          {customers.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] font-medium text-slate-300 mb-1">
                          Receita vinculada {!osIsSolarNoRx ? '*' : ''}
                        </label>
                        <select
                          value={osRxId}
                          onChange={(e) => setOsRxId(e.target.value)}
                          disabled={osIsSolarNoRx || selectedCustomerRxList.length === 0}
                          className="w-full px-2.5 py-2 text-xs bg-[#050506] border border-[#D4AF37]/25 text-slate-100 rounded-lg focus:outline-none focus:border-[#F5C451] disabled:opacity-50"
                        >
                          {selectedCustomerRxList.length === 0 ? (
                            <option value="">Sem receita cadastrada</option>
                          ) : (
                            <>
                              <option value="">Selecionar receita...</option>
                              {selectedCustomerRxList.map((rx) => (
                                <option key={rx.id} value={rx.id}>
                                  {formatDateBR(rx.examDate)} · OD {rx.odEsf} / OE {rx.oeEsf}
                                </option>
                              ))}
                            </>
                          )}
                        </select>
                      </div>
                    </div>

                    <label className="inline-flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={osIsSolarNoRx}
                        onChange={(e) => setOsIsSolarNoRx(e.target.checked)}
                        className="accent-[#F5C451]"
                      />
                      <span>Óculos Solar sem Grau (dispensa receita obrigatória)</span>
                    </label>

                    <div className="grid sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-300 mb-1">
                          Armação do estoque (opcional)
                        </label>
                        <select
                          value={osFrameProductId}
                          onChange={(e) => handleSelectOSFrame(e.target.value)}
                          className="w-full px-2.5 py-2 text-xs bg-[#050506] border border-[#D4AF37]/25 text-slate-100 rounded-lg focus:outline-none focus:border-[#F5C451]"
                        >
                          <option value="">Selecionar ou digitar...</option>
                          {framesForOS.map((f) => (
                            <option key={f.id} value={f.id}>
                              {f.name} · {formatBRL(f.salePrice)} (Disp. {getAvailableProductQty(f)})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[11px] font-medium text-slate-300 mb-1">
                          Descrição da armação *
                        </label>
                        <input
                          type="text"
                          maxLength={120}
                          value={osFrameDesc}
                          onChange={(e) => setOsFrameDesc(e.target.value)}
                          placeholder="Ex.: Acetato Tartaruga 52mm"
                          className="w-full px-2.5 py-2 text-xs bg-[#050506] border border-[#D4AF37]/25 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]"
                        />
                      </div>
                    </div>

                    <div className="grid sm:grid-cols-12 gap-2.5">
                      <div className="sm:col-span-7">
                        <label className="block text-[11px] font-medium text-slate-300 mb-1">
                          Lente oftálmica e tratamentos *
                        </label>
                        <input
                          type="text"
                          maxLength={160}
                          value={osLensDesc}
                          onChange={(e) => setOsLensDesc(e.target.value)}
                          placeholder="Ex.: Multifocal Digital 1.67 + AR"
                          className="w-full px-2.5 py-2 text-xs bg-[#050506] border border-[#D4AF37]/25 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]"
                        />
                      </div>

                      <div className="sm:col-span-5">
                        <label className="block text-[11px] font-medium text-slate-300 mb-1">
                          Montagem / Lab
                        </label>
                        <select
                          value={osAssemblyType}
                          onChange={(e) => setOsAssemblyType(e.target.value as AssemblyType)}
                          className="w-full px-2.5 py-2 text-xs bg-[#050506] border border-[#D4AF37]/25 text-slate-100 rounded-lg focus:outline-none focus:border-[#F5C451]"
                        >
                          <option value="montagem_propria">Oficina Própria</option>
                          <option value="lab_externo">Lab Externo</option>
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-300 mb-1">
                          Total O.S. (R$)
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={osTotal}
                          onChange={(e) => setOsTotal(e.target.value)}
                          className="w-full px-2.5 py-2 text-xs font-mono bg-[#050506] border border-[#D4AF37]/25 text-slate-100 rounded-lg focus:outline-none focus:border-[#F5C451] tabular-nums"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-medium text-slate-300 mb-1">
                          Entrada (R$)
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={osDeposit}
                          onChange={(e) => setOsDeposit(e.target.value)}
                          className="w-full px-2.5 py-2 text-xs font-mono bg-[#050506] border border-[#D4AF37]/25 text-slate-100 rounded-lg focus:outline-none focus:border-[#F5C451] tabular-nums"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-medium text-slate-300 mb-1">
                          Previsão entrega
                        </label>
                        <input
                          type="date"
                          value={osDueDate}
                          onChange={(e) => setOsDueDate(e.target.value)}
                          className="w-full px-2 py-2 text-xs font-mono bg-[#050506] border border-[#D4AF37]/25 text-slate-100 rounded-lg focus:outline-none focus:border-[#F5C451]"
                        />
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleQuickCreateOS}
                      disabled={savingQuickOS}
                      className="w-full py-2.5 text-xs font-semibold text-[#F5C451] bg-[#F5C451]/12 border border-[#F5C451]/35 rounded-lg hover:bg-[#F5C451]/20 disabled:opacity-50 cursor-pointer inline-flex items-center justify-center gap-2 ideal-pill-pop"
                    >
                      <ClipboardPlus className="w-3.5 h-3.5 text-[#F5C451]" />
                      <span>
                        {savingQuickOS
                          ? 'Gravando O.S...'
                          : 'Adicionar O.S. (Reservar Armação) e Enviar ao Caixa'}
                      </span>
                    </button>
                  </div>
                )}
              </div>

              {/* Fechamento da Venda */}
              <form
                onSubmit={handleCheckout}
                noValidate
                className="tech-surface tech-reticle border border-[#D4AF37]/20 rounded-xl p-5 space-y-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display text-base font-semibold text-white">
                    Fechamento da Venda
                  </h2>
                  <button
                    type="button"
                    onClick={() => setSubTab('comissoes')}
                    className="text-xs font-semibold text-[#F5C451] hover:text-amber-300 cursor-pointer whitespace-nowrap"
                  >
                    Ver comissões da equipe
                  </button>
                </div>

                <div className="space-y-2">
                  <div className="flex gap-1.5">
                    <div className="relative flex-1">
                      <Barcode className="w-3.5 h-3.5 text-[#F5C451] absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={quickCheckoutBarcode}
                        onChange={(e) => setQuickCheckoutBarcode(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleQuickCheckoutBarcodeSubmit();
                          }
                        }}
                        placeholder="Bipar código de barras ou SKU rápido..."
                        className="w-full pl-8 pr-2.5 py-2 text-xs font-mono bg-[#050506] border border-[#D4AF37]/25 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={handleQuickCheckoutBarcodeSubmit}
                      className="px-3 py-2 text-xs font-semibold tech-btn-gold rounded-lg cursor-pointer whitespace-nowrap"
                    >
                      Adicionar
                    </button>
                  </div>

                  <select
                    value={selectedOSId}
                    onChange={(e) => loadOSIntoCart(e.target.value)}
                    aria-label="Importar Ordem de Serviço"
                    className="w-full px-3 py-2 text-xs bg-[#050506] border border-[#D4AF37]/25 text-slate-100 rounded-lg focus:outline-none focus:border-[#F5C451]"
                  >
                    <option value="">Importar Ordem de Serviço para recebimento...</option>
                    {orders
                      .filter((o) => o.status !== 'cancelado')
                      .map((o) => {
                        const alreadyPaid = isOrderPaidInFinance(o, sales);
                        const remaining = Math.max(0, o.totalAmount - o.depositAmount);
                        return (
                          <option key={o.id} value={o.id} disabled={alreadyPaid}>
                            {o.orderNumber} · {o.customerName} · Completo {formatBRL(o.totalAmount)}
                            {o.depositAmount > 0 ? ` (Saldo ${formatBRL(remaining)})` : ''}
                            {alreadyPaid ? ' [Já paga no Caixa]' : ''}
                          </option>
                        );
                      })}
                  </select>

                  {(() => {
                    const activeLinkedOS = selectedOSId
                      ? orders.find((o) => o.id === selectedOSId)
                      : undefined;
                    if (!activeLinkedOS) return null;
                    const remaining = Math.max(
                      0,
                      activeLinkedOS.totalAmount - activeLinkedOS.depositAmount
                    );
                    return (
                      <div className="p-2.5 rounded-lg bg-[#F5C451]/[0.08] border border-[#F5C451]/35 text-xs space-y-1.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 font-mono tabular-nums">
                          <span className="text-slate-300">
                            O.S. {activeLinkedOS.orderNumber} · Valor completo:{' '}
                            <strong className="text-[#F5C451]">
                              {formatBRL(activeLinkedOS.totalAmount)}
                            </strong>
                          </span>
                          {activeLinkedOS.depositAmount > 0 && (
                            <span className="text-amber-200">
                              Entrada abatida: {formatBRL(activeLinkedOS.depositAmount)} · Saldo:{' '}
                              <strong className="text-white">{formatBRL(remaining)}</strong>
                            </span>
                          )}
                        </div>
                        {activeLinkedOS.depositAmount > 0 && remaining > 0 && (
                          <div className="flex items-center justify-between gap-2 pt-1 border-t border-[#F5C451]/25">
                            <span className="text-[11px] text-amber-200">
                              {chargeFullOrderAmount
                                ? 'Cobrando valor completo da O.S. nesta venda.'
                                : 'Cobrando apenas o saldo restante (descontando a entrada).'}
                            </span>
                            <button
                              type="button"
                              onClick={() => toggleOrderFullAmountInCart(activeLinkedOS)}
                              className="px-2 py-1 text-[11px] font-semibold text-[#F5C451] bg-[#050506] border border-[#F5C451]/45 rounded hover:bg-[#F5C451]/15 cursor-pointer shrink-0"
                            >
                              {chargeFullOrderAmount
                                ? 'Cobrar só o saldo'
                                : 'Cobrar valor completo'}
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setShowCustomItem((v) => !v)}
                      className="text-xs font-semibold text-[#F5C451] hover:text-amber-300 cursor-pointer whitespace-nowrap"
                    >
                      {showCustomItem ? 'Fechar item avulso' : '+ Item / Serviço avulso'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSubTab('bip');
                        onNavigateTab?.('bip');
                      }}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 hover:text-white cursor-pointer whitespace-nowrap"
                    >
                      <ScanLine className="w-3.5 h-3.5 text-[#F5C451]" />
                      <span>Abrir área de bipagem</span>
                    </button>
                  </div>
                </div>

                {showCustomItem && (
                  <div className="grid sm:grid-cols-12 gap-2 p-3 tech-inset border border-[#D4AF37]/20 rounded-lg ideal-pop">
                    <input
                      type="text"
                      maxLength={80}
                      value={customItemName}
                      onChange={(e) => setCustomItemName(e.target.value)}
                      placeholder="Ex.: Ajuste de haste / Solda simples"
                      className="sm:col-span-6 px-2.5 py-1.5 text-xs bg-[#050506] border border-[#D4AF37]/25 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]"
                    />
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      value={customItemPrice}
                      onChange={(e) => setCustomItemPrice(e.target.value)}
                      placeholder="Valor (R$)"
                      className="sm:col-span-3 px-2.5 py-1.5 text-xs font-mono bg-[#050506] border border-[#D4AF37]/25 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]"
                    />
                    <button
                      type="button"
                      onClick={handleAddCustomItem}
                      className="sm:col-span-3 px-3 py-1.5 text-xs font-semibold tech-btn-gold rounded-lg cursor-pointer whitespace-nowrap"
                    >
                      Incluir
                    </button>
                  </div>
                )}

                {cart.length === 0 ? (
                  <div className="py-6 px-4 text-center space-y-2 border border-dashed border-[#D4AF37]/25 rounded-lg bg-[#050506]/60">
                    <p className="text-xs text-slate-400">
                      Importe uma O.S., adicione um serviço avulso ou envie produtos pela área individual de bipagem.
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-white/10 tech-inset border border-[#D4AF37]/20 rounded-lg px-3">
                    {cart.map((item) => (
                      <div key={item.id} className="py-2.5 flex items-center justify-between gap-2 text-sm">
                        <div className="min-w-0">
                          <p className="font-medium text-white truncate">{item.name}</p>
                          <p className="text-xs font-mono text-slate-400 tabular-nums">
                            {item.qty}x {formatBRL(item.price)}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <div className="inline-flex items-center border border-[#D4AF37]/25 rounded-md bg-[#050506]">
                            <button
                              type="button"
                              onClick={() => updateCartQty(item.id, -1)}
                              className="p-1 text-slate-400 hover:text-white cursor-pointer"
                              aria-label="Diminuir quantidade"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <span className="px-1.5 text-xs font-mono text-white tabular-nums">
                              {item.qty}
                            </span>
                            <button
                              type="button"
                              onClick={() => updateCartQty(item.id, 1)}
                              className="p-1 text-slate-400 hover:text-white cursor-pointer"
                              aria-label="Aumentar quantidade"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>
                          <span className="font-mono text-xs font-bold text-[#F5C451] tabular-nums w-20 text-right">
                            {formatBRL(item.price * item.qty)}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setCart((prev) => prev.filter((i) => i.id !== item.id))
                            }
                            className="text-slate-400 hover:text-rose-400 cursor-pointer"
                            aria-label="Remover item"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Seleção rápida do Funcionário Responsável */}
                <div className="tech-inset border border-[#D4AF37]/20 rounded-lg p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-slate-200">
                      Funcionário responsável pela venda
                    </label>
                    <button
                      type="button"
                      onClick={openNewStaffModal}
                      className="text-[11px] font-semibold text-[#F5C451] hover:text-amber-300 cursor-pointer whitespace-nowrap"
                    >
                      + Novo funcionário
                    </button>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleSelectEmployeeForSale('')}
                      className={`px-2.5 py-1.5 text-xs font-medium rounded-md border ideal-pill-pop cursor-pointer whitespace-nowrap ${
                        sellerId === ''
                          ? 'tech-nav-active border-[#F5C451] font-semibold'
                          : 'bg-[#050506] text-slate-300 border-[#D4AF37]/25 hover:text-white hover:bg-white/[0.06]'
                      }`}
                    >
                      Balcão (0%)
                    </button>
                    {activeEmployees.map((emp) => {
                      const selected = sellerId === emp.id;
                      return (
                        <button
                          key={emp.id}
                          type="button"
                          onClick={() => handleSelectEmployeeForSale(emp.id)}
                          className={`px-2.5 py-1.5 text-xs font-medium rounded-md border ideal-pill-pop cursor-pointer whitespace-nowrap ${
                            selected
                              ? 'tech-nav-active border-[#F5C451] font-semibold'
                              : 'bg-[#050506] text-slate-300 border-[#D4AF37]/25 hover:text-white hover:bg-white/[0.06]'
                          }`}
                        >
                          {emp.name} · {emp.commissionRate}%
                        </button>
                      );
                    })}
                  </div>

                  {selectedSeller && (
                    <div className="flex items-center justify-between gap-3 pt-1 border-t border-[#D4AF37]/20 text-xs">
                      <span className="text-slate-400">
                        {ROLE_LABELS[selectedSeller.role]} · Ajuste % nesta venda:
                      </span>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          min="0"
                          max="100"
                          step="0.5"
                          value={customCommRate !== '' ? customCommRate : String(baseCommissionRate)}
                          onChange={(e) => setCustomCommRate(e.target.value)}
                          className="w-16 px-2 py-1 text-right font-mono text-xs bg-[#050506] border border-[#D4AF37]/25 text-slate-100 rounded focus:outline-none focus:border-[#F5C451]"
                        />
                        <span className="text-slate-400 font-mono">%</span>
                      </div>
                    </div>
                  )}
                </div>

                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Cliente (busca rápida CPF / Nome)
                    </label>
                    <div className="relative mb-1.5">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={checkoutCustomerSearch}
                        onChange={(e) => setCheckoutCustomerSearch(e.target.value)}
                        placeholder="Filtrar por nome, CPF ou WhatsApp..."
                        className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-[#050506] border border-[#D4AF37]/25 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]"
                      />
                    </div>
                    <select
                      value={customerId}
                      onChange={(e) => setCustomerId(e.target.value)}
                      className="w-full px-2.5 py-2 text-sm bg-[#050506] border border-[#D4AF37]/25 text-slate-100 rounded-lg focus:outline-none focus:border-[#F5C451]"
                    >
                      <option value="">Consumidor Balcão</option>
                      {filteredCheckoutCustomers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                          {c.cpf ? ` · ${c.cpf}` : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Forma de pagamento
                    </label>
                    <select
                      value={paymentMethod}
                      onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                      className="w-full px-2.5 py-2 text-sm bg-[#050506] border border-[#D4AF37]/25 text-slate-100 rounded-lg focus:outline-none focus:border-[#F5C451]"
                    >
                      {Object.entries(PAYMENT_LABELS).map(([k, label]) => (
                        <option key={k} value={k}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </div>

                  {activePromos.length > 0 && (
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-slate-300 mb-1">
                        Campanha / Promoção Ativa
                      </label>
                      <select
                        value={selectedPromoId}
                        onChange={(e) => applyPromoSelection(e.target.value)}
                        className="w-full px-2.5 py-2 text-sm bg-[#050506] border border-[#D4AF37]/25 text-slate-100 rounded-lg focus:outline-none focus:border-[#F5C451]"
                      >
                        <option value="">Sem promoção selecionada...</option>
                        {activePromos.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.title} ({p.discountType === 'percent' ? `${p.discountValue}%` : formatBRL(p.discountValue)})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Desconto (R$) · Limite {ROLE_DISCOUNT_LIMITS[operatorRole]}%
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={discount}
                      onChange={(e) => {
                        setDiscount(e.target.value);
                        setSelectedPromoId('');
                      }}
                      className="w-full px-2.5 py-2 text-sm font-mono bg-[#050506] border border-[#D4AF37]/25 text-slate-100 rounded-lg focus:outline-none focus:border-[#F5C451]"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Documento Fiscal
                    </label>
                    <select
                      value={fiscalType}
                      onChange={(e) => setFiscalType(e.target.value as FiscalType)}
                      className="w-full px-2.5 py-2 text-sm bg-[#050506] border border-[#D4AF37]/25 text-slate-100 rounded-lg focus:outline-none focus:border-[#F5C451]"
                    >
                      <option value="nfce">NFC-e (Cupom Fiscal)</option>
                      <option value="nfe">NF-e (Nota Grande)</option>
                      <option value="nenhuma">Apenas recibo interno</option>
                    </select>
                  </div>

                  {exceedsRoleLimit && (
                    <div className="sm:col-span-2 p-2.5 rounded-lg bg-[#F5C451]/10 border border-[#F5C451]/40 text-xs space-y-1.5">
                      <p className="font-semibold text-[#F5C451]">
                        Desconto de {discountCheck.percent}% excede o teto de{' '}
                        {ROLE_DISCOUNT_LIMITS[operatorRole]}% ({ROLE_LABELS[operatorRole]}).
                      </p>
                      <label className="inline-flex items-center gap-2 text-amber-200 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={managerDiscountOverride}
                          onChange={(e) => setManagerDiscountOverride(e.target.checked)}
                          className="accent-[#F5C451]"
                        />
                        <span>Autorização do Gerente concedida (registrar na Auditoria)</span>
                      </label>
                    </div>
                  )}

                  {(paymentMethod === 'credito' ||
                    paymentMethod === 'crediario' ||
                    paymentMethod === 'link_pagamento' ||
                    paymentMethod === 'boleto') && (
                    <div className="sm:col-span-2 space-y-2">
                      <div>
                        <label className="block text-xs font-medium text-slate-300 mb-1">
                          Parcelas (
                          {paymentMethod === 'crediario'
                            ? 'Carnê mensal'
                            : paymentMethod === 'boleto'
                              ? 'Boleto mensal'
                              : paymentMethod === 'link_pagamento'
                                ? 'Link de pagamento'
                                : 'Cartão'}
                          )
                        </label>
                        <select
                          value={installmentsCount}
                          onChange={(e) => setInstallmentsCount(Number(e.target.value))}
                          className="w-full px-2.5 py-2 text-sm font-mono bg-[#050506] border border-[#D4AF37]/25 text-slate-100 rounded-lg focus:outline-none focus:border-[#F5C451]"
                        >
                          {[1, 2, 3, 4, 5, 6, 8, 10, 12].map((n) => (
                            <option key={n} value={n}>
                              {n}x de {formatBRL(finalTotal / n)} · Completo {formatBRL(finalTotal)}
                            </option>
                          ))}
                        </select>
                      </div>

                      {(paymentMethod === 'crediario' || paymentMethod === 'boleto') && (
                        <div className="p-3 rounded-lg bg-[#050506] border border-[#F5C451]/35 text-white text-xs space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-slate-300">Valor completo do carnê</span>
                            <span className="font-mono text-sm font-bold text-[#F5C451] tabular-nums">
                              {formatBRL(finalTotal)}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-2 text-[11px] text-slate-400 font-mono tabular-nums">
                            <span>
                              Parcelamento: {installmentsCount}x de{' '}
                              {formatBRL(finalTotal / Math.max(1, installmentsCount))}
                            </span>
                            <span>1º vencimento: {formatDateBR(addDaysISO(30))}</span>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {paymentMethod === 'dinheiro' && (
                    <div className="sm:col-span-2 grid grid-cols-2 gap-3 p-3 tech-inset border border-[#D4AF37]/20 rounded-lg">
                      <div>
                        <label className="block text-xs font-medium text-slate-300 mb-1">
                          Valor recebido (R$)
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={cashReceived}
                          onChange={(e) => setCashReceived(e.target.value)}
                          placeholder={finalTotal.toFixed(2)}
                          className="w-full px-2.5 py-1.5 text-sm font-mono bg-[#050506] border border-[#D4AF37]/25 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]"
                        />
                      </div>
                      <div className="flex flex-col justify-center">
                        <span className="text-[11px] text-slate-400">Troco calculado</span>
                        <span className="font-mono text-base font-bold text-emerald-400 tabular-nums">
                          {formatBRL(trocoAmount)}
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                <div className="border-t border-[#D4AF37]/20 pt-3 space-y-1.5 text-sm">
                  <div className="flex justify-between text-slate-400">
                    <span>Subtotal</span>
                    <span className="font-mono tabular-nums text-slate-200">{formatBRL(subtotal)}</span>
                  </div>
                  {selectedSeller && (
                    <div className="flex justify-between text-xs text-slate-400">
                      <span>
                        Comissão {selectedSeller.name} ({commissionRate}%)
                      </span>
                      <span className="font-mono font-semibold text-[#F5C451] tabular-nums">
                        {formatBRL(commissionAmount)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between text-base font-bold text-white">
                    <span>Total a pagar</span>
                    <span className="font-mono text-[#F5C451] tabular-nums">{formatBRL(finalTotal)}</span>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={saving || cart.length === 0 || !discountCheck.ok}
                  className="w-full py-2.5 tech-btn-gold disabled:opacity-50 text-sm font-semibold rounded-lg cursor-pointer"
                >
                  {saving ? 'Registrando venda...' : 'Finalizar Venda'}
                </button>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* ABA 2: FUNCIONÁRIOS E COMISSÕES POR VENDA */}
      {subTab === 'comissoes' && (
        <div className="space-y-6 ideal-pop">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 no-print">
            <div className="flex flex-wrap items-center gap-3">
              <div className="flex items-center gap-1 p-1 tech-surface border border-[#D4AF37]/20 rounded-lg">
                {[
                  { id: 'today', label: 'Hoje' },
                  { id: '7d', label: '7 dias' },
                  { id: 'month', label: 'Este mês' },
                  { id: 'all', label: 'Todo período' },
                ].map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setCommPeriod(p.id as CommissionPeriod)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ideal-pill-pop ${
                      commPeriod === p.id
                        ? 'tech-nav-active border border-[#F5C451] font-semibold'
                        : 'text-slate-400 hover:text-white hover:bg-white/[0.05] border border-transparent'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1 p-1 tech-surface border border-[#D4AF37]/20 rounded-lg">
                <button
                  type="button"
                  onClick={() => setCommissionMode('faturamento')}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                    commissionMode === 'faturamento'
                      ? 'tech-nav-active font-semibold'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Base: Faturamento
                </button>
                <button
                  type="button"
                  onClick={() => setCommissionMode('margem')}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                    commissionMode === 'margem'
                      ? 'tech-nav-active font-semibold'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  Base: Margem
                </button>
              </div>

              <input
                type="text"
                value={staffFilterText}
                onChange={(e) => setStaffFilterText(e.target.value)}
                placeholder="Filtrar funcionário ou função..."
                className="px-3 py-2 text-xs bg-[#050506] border border-[#D4AF37]/25 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451] w-52"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={handleExportCommissionsCSV}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 tech-surface border border-[#D4AF37]/25 rounded-lg hover:bg-white/[0.08] cursor-pointer whitespace-nowrap ideal-pill-pop"
              >
                <Download className="w-3.5 h-3.5 text-[#F5C451]" />
                <span>Exportar CSV</span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 tech-surface border border-[#D4AF37]/25 rounded-lg hover:bg-white/[0.08] cursor-pointer whitespace-nowrap ideal-pill-pop"
              >
                <Printer className="w-3.5 h-3.5 text-[#F5C451]" />
                <span>Imprimir Fechamento</span>
              </button>
              <button
                type="button"
                onClick={openNewStaffModal}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold tech-btn-gold rounded-lg cursor-pointer whitespace-nowrap"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Novo Funcionário</span>
              </button>
            </div>
          </div>

          {/* KPIs */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="tech-surface ideal-card-pop border border-[#D4AF37]/20 rounded-xl p-4 space-y-1">
              <p className="text-xs text-slate-400">Faturamento no período</p>
              <p className="font-mono text-xl font-bold text-white tabular-nums">
                {formatBRL(commissionKPIs.totalSold)}
              </p>
              <p className="text-xs text-slate-400 font-mono tabular-nums">
                {commissionKPIs.totalCount} {commissionKPIs.totalCount === 1 ? 'venda válida' : 'vendas válidas'}
              </p>
            </div>

            <div className="tech-surface ideal-card-pop border border-[#D4AF37]/20 rounded-xl p-4 space-y-1">
              <p className="text-xs text-slate-400">
                Comissões ({commissionMode === 'faturamento' ? 's/ Faturamento' : 's/ Margem'})
              </p>
              <p className="font-mono text-xl font-bold text-[#F5C451] tabular-nums">
                {formatBRL(commissionKPIs.totalComm)}
              </p>
              <p className="text-xs text-slate-400 font-mono tabular-nums">
                {commissionKPIs.totalSold > 0
                  ? `${((commissionKPIs.totalComm / commissionKPIs.totalSold) * 100).toFixed(1)}% sobre vendas`
                  : '0,0% sobre vendas'}
              </p>
            </div>

            <div className="tech-surface ideal-card-pop border border-[#D4AF37]/20 rounded-xl p-4 space-y-1">
              <p className="text-xs text-slate-400">Ticket médio geral</p>
              <p className="font-mono text-xl font-bold text-white tabular-nums">
                {formatBRL(commissionKPIs.avgTicket)}
              </p>
              <p className="text-xs text-slate-400">Por atendimento concluído</p>
            </div>

            <div className="tech-surface ideal-card-pop border border-[#D4AF37]/20 rounded-xl p-4 space-y-1">
              <p className="text-xs text-slate-400">Equipe organizada</p>
              <p className="font-mono text-xl font-bold text-white tabular-nums">
                {commissionKPIs.activeCount} / {commissionKPIs.totalStaff}
              </p>
              <p className="text-xs text-slate-400 font-mono tabular-nums">
                Taxa média {commissionKPIs.avgRate.toFixed(1)}%
              </p>
            </div>
          </div>

          <div className="tech-surface border border-[#D4AF37]/20 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#D4AF37]/20 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-[#F5C451]" />
                <h2 className="font-display text-sm font-semibold text-white">
                  Ranking de Funcionários e Cálculo de Comissões
                </h2>
              </div>
              <span className="text-xs text-slate-400">
                Clique em um funcionário para abrir o extrato de vendas
              </span>
            </div>

            {employeeCommissionRows.length === 0 ? (
              <div className="p-10 text-center space-y-3">
                <p className="text-sm text-slate-400">
                  Nenhum funcionário cadastrado para exibir comissões.
                </p>
                <button
                  type="button"
                  onClick={openNewStaffModal}
                  className="px-4 py-2 text-xs font-semibold tech-btn-gold rounded-lg cursor-pointer"
                >
                  Cadastrar primeiro funcionário
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="tech-thead border-b border-[#D4AF37]/20 text-xs text-slate-400">
                    <tr>
                      <th className="text-left font-medium px-4 py-2.5">Funcionário</th>
                      <th className="text-right font-medium px-4 py-2.5">Taxa (%)</th>
                      <th className="text-right font-medium px-4 py-2.5">Vendas</th>
                      <th className="text-right font-medium px-4 py-2.5">Total Vendido</th>
                      <th className="text-right font-medium px-4 py-2.5">Ticket Médio</th>
                      <th className="text-right font-medium px-4 py-2.5">Comissão</th>
                      <th className="text-right font-medium px-4 py-2.5 no-print">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10">
                    {employeeCommissionRows.map((row) => {
                      const isSelected = selectedEmployeeRow?.key === row.key;
                      return (
                        <tr
                          key={row.key}
                          onClick={() => setSelectedEmployeeKey(row.key)}
                          className={`cursor-pointer transition-colors ${
                            isSelected ? 'bg-[#F5C451]/[0.08]' : 'hover:bg-white/[0.04]'
                          }`}
                        >
                          <td className="px-4 py-3">
                            <p
                              className={`font-medium ${
                                row.active ? 'text-white' : 'text-slate-500 line-through'
                              }`}
                            >
                              {row.name}
                            </p>
                            <p className="text-xs text-slate-400">
                              {row.roleLabel}
                              {!row.active ? ' · Inativo' : ''}
                            </p>
                          </td>
                          <td
                            className="px-4 py-3 text-right"
                            onClick={(e) => e.stopPropagation()}
                          >
                            {row.member ? (
                              <div className="inline-flex items-center justify-end gap-1">
                                <input
                                  type="number"
                                  min="0"
                                  max="100"
                                  step="0.5"
                                  defaultValue={row.member.commissionRate}
                                  key={`${row.member.id}_${row.member.commissionRate}`}
                                  onBlur={(e) =>
                                    quickUpdateCommissionRate(
                                      row.member!,
                                      Number(e.target.value) || 0
                                    )
                                  }
                                  aria-label={`Comissão de ${row.name}`}
                                  className="w-16 px-2 py-1 text-right font-mono text-xs bg-[#050506] border border-[#D4AF37]/25 text-slate-100 rounded focus:outline-none focus:border-[#F5C451] tabular-nums"
                                />
                                <span className="text-xs font-mono text-slate-400">%</span>
                              </div>
                            ) : (
                              <span className="font-mono text-xs text-slate-500 tabular-nums">—</span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs text-slate-300 tabular-nums">
                            {row.salesCount}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs text-white tabular-nums">
                            {formatBRL(row.salesTotal)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs text-slate-400 tabular-nums">
                            {formatBRL(row.avgTicket)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs font-bold text-[#F5C451] tabular-nums">
                            {formatBRL(row.commissionTotal)}
                          </td>
                          <td
                            className="px-4 py-3 text-right no-print"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setSelectedEmployeeKey(row.key)}
                                className="text-xs font-semibold text-[#F5C451] hover:text-amber-300 cursor-pointer whitespace-nowrap"
                              >
                                Extrato
                              </button>
                              {row.member && (
                                <button
                                  type="button"
                                  onClick={() => openEditStaffModal(row.member!)}
                                  className="p-1 text-slate-400 hover:text-white cursor-pointer"
                                  title="Editar funcionário"
                                >
                                  <Pencil className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Extrato Individual */}
          {selectedEmployeeRow && (
            <div className="tech-surface border border-[#D4AF37]/20 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-[#D4AF37]/20 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div>
                  <h3 className="font-display text-base font-semibold text-white">
                    Extrato de Vendas — {selectedEmployeeRow.name}
                  </h3>
                  <p className="text-xs text-slate-400">
                    {selectedEmployeeRow.roleLabel} · {selectedEmployeeRow.salesCount}{' '}
                    {selectedEmployeeRow.salesCount === 1 ? 'venda' : 'vendas'} · Vendido{' '}
                    <span className="font-mono font-semibold text-white tabular-nums">
                      {formatBRL(selectedEmployeeRow.salesTotal)}
                    </span>{' '}
                    · Comissão acumulada{' '}
                    <span className="font-mono text-[#F5C451] font-bold tabular-nums">
                      {formatBRL(selectedEmployeeRow.commissionTotal)}
                    </span>
                  </p>
                </div>
                {selectedEmployeeRow.member && (
                  <button
                    type="button"
                    onClick={() => openEditStaffModal(selectedEmployeeRow.member!)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-white/[0.05] border border-[#D4AF37]/25 rounded-lg hover:bg-white/[0.1] cursor-pointer w-fit no-print whitespace-nowrap ideal-pill-pop"
                  >
                    <Pencil className="w-3.5 h-3.5 text-[#F5C451]" />
                    <span>Configurar taxa / cargo</span>
                  </button>
                )}
              </div>

              {selectedEmployeeRow.sales.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-400">
                  Nenhuma venda atribuída a {selectedEmployeeRow.name} no período selecionado.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="tech-thead border-b border-[#D4AF37]/20 text-xs text-slate-400">
                      <tr>
                        <th className="text-left font-medium px-4 py-2.5">Venda / Data</th>
                        <th className="text-left font-medium px-4 py-2.5">Cliente / Itens</th>
                        <th className="text-left font-medium px-4 py-2.5">Pagamento</th>
                        <th className="text-right font-medium px-4 py-2.5">Valor Venda</th>
                        <th className="text-right font-medium px-4 py-2.5">%</th>
                        <th className="text-right font-medium px-4 py-2.5">Comissão</th>
                        <th className="text-right font-medium px-4 py-2.5 no-print">Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/10">
                      {selectedEmployeeRow.sales.map((sale) => (
                        <tr key={sale.id} className="hover:bg-white/[0.04]">
                          <td className="px-4 py-2.5">
                            <p className="font-mono text-xs font-bold text-[#F5C451] tabular-nums">
                              {sale.saleNumber}
                            </p>
                            <p className="font-mono text-[11px] text-slate-400 tabular-nums">
                              {formatDateTimeBR(getSaleDate(sale))}
                            </p>
                          </td>
                          <td className="px-4 py-2.5 max-w-xs">
                            <p className="text-sm font-medium text-white">
                              {sale.customerName}
                            </p>
                            <p className="text-xs text-slate-400 truncate">{sale.itemsSummary}</p>
                          </td>
                          <td className="px-4 py-2.5 text-xs text-slate-300">
                            {PAYMENT_LABELS[sale.paymentMethod]}
                            {sale.installmentsCount > 1 ? ` (${sale.installmentsCount}x)` : ''}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono text-xs text-white tabular-nums">
                            {formatBRL(sale.totalAmount)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono text-xs text-slate-400 tabular-nums">
                            {sale.commissionRate}%
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono text-xs font-bold text-[#F5C451] tabular-nums">
                            {formatBRL(computeSaleCommissionByMode(sale))}
                          </td>
                          <td className="px-4 py-2.5 text-right no-print">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setReceiptSale(sale)}
                                className="p-1 text-slate-400 hover:text-white cursor-pointer"
                                title="Ver comprovante"
                              >
                                <Receipt className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRefundSale(sale)}
                                className="p-1 text-slate-400 hover:text-rose-400 cursor-pointer"
                                title="Estornar venda"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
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
          )}
        </div>
      )}

      {/* ABA 3: VENDAS & NOTAS FISCAIS */}
      {subTab === 'vendas' && (
        <div className="tech-surface border border-[#D4AF37]/20 rounded-xl overflow-hidden ideal-pop">
          {scopedSales.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-400">
              Nenhuma venda registrada ainda.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="tech-thead border-b border-[#D4AF37]/20 text-xs text-slate-400">
                  <tr>
                    <th className="text-left font-medium px-4 py-2.5">Venda</th>
                    <th className="text-left font-medium px-4 py-2.5">Cliente / Itens</th>
                    <th className="text-left font-medium px-4 py-2.5">Funcionário / Com.</th>
                    <th className="text-left font-medium px-4 py-2.5">Pagamento</th>
                    <th className="text-left font-medium px-4 py-2.5">Fiscal (NFC-e / NF-e)</th>
                    <th className="text-right font-medium px-4 py-2.5">Total</th>
                    <th className="text-right font-medium px-4 py-2.5">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {scopedSales.map((sale) => {
                    const isCancelled = sale.status === 'cancelado';
                    return (
                      <tr
                        key={sale.id}
                        className={isCancelled ? 'bg-rose-500/[0.06] opacity-75' : 'hover:bg-white/[0.04]'}
                      >
                        <td className="px-4 py-3 font-mono text-xs font-bold text-[#F5C451] tabular-nums">
                          <p>{sale.saleNumber}</p>
                          {isCancelled && (
                            <span className="text-[10px] font-sans font-semibold text-rose-400">
                              Estornada
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 max-w-xs">
                          <p className="font-medium text-white">{sale.customerName}</p>
                          <p className="text-xs text-slate-400 truncate">{sale.itemsSummary}</p>
                        </td>
                        <td className="px-4 py-3 text-xs">
                          <p className="font-medium text-slate-200">{sale.sellerName || 'Balcão'}</p>
                          <p className="font-mono font-semibold text-[#F5C451] tabular-nums">
                            {sale.commissionRate}% · {formatBRL(sale.commissionAmount)}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-300">
                          {PAYMENT_LABELS[sale.paymentMethod]}
                          {sale.installmentsCount > 1 ? ` (${sale.installmentsCount}x)` : ''}
                        </td>
                        <td className="px-4 py-3 text-xs">
                          {sale.fiscalStatus === 'emitida' ? (
                            <span className="font-mono font-medium text-emerald-400">
                              {sale.fiscalNumber || 'Emitida'}
                            </span>
                          ) : (
                            <span className="text-slate-400">
                              {FISCAL_STATUS_LABELS[sale.fiscalStatus]}
                            </span>
                          )}
                        </td>
                        <td
                          className={`px-4 py-3 text-right font-mono text-xs font-semibold tabular-nums ${
                            isCancelled ? 'line-through text-rose-400' : 'text-white'
                          }`}
                        >
                          {formatBRL(sale.totalAmount)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {!isCancelled && sale.fiscalStatus !== 'emitida' && (
                              <>
                                <button
                                  type="button"
                                  onClick={() => emitFiscalDoc(sale, 'nfce')}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#F5C451] border border-[#F5C451]/35 bg-[#F5C451]/12 rounded hover:bg-[#F5C451]/20 cursor-pointer whitespace-nowrap"
                                >
                                  <FileCheck2 className="w-3.5 h-3.5 text-[#F5C451]" />
                                  <span>NFC-e</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => emitFiscalDoc(sale, 'nfe')}
                                  className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-200 bg-white/[0.05] border border-[#D4AF37]/25 rounded hover:bg-white/[0.1] cursor-pointer whitespace-nowrap"
                                >
                                  <span>NF-e</span>
                                </button>
                              </>
                            )}
                            {!isCancelled && (
                              <button
                                type="button"
                                onClick={() => handleRefundSale(sale)}
                                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-rose-300 bg-rose-500/12 border border-rose-500/35 rounded hover:bg-rose-500/20 cursor-pointer whitespace-nowrap"
                                title="Estornar venda / garantia"
                              >
                                <RotateCcw className="w-3 h-3" />
                                <span>Estornar</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setReceiptSale(sale)}
                              className="p-1 text-slate-400 hover:text-white cursor-pointer"
                              title="Ver recibo / espelho fiscal"
                            >
                              <Receipt className="w-4 h-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ABA 4: CONTAS A RECEBER / CARNÊ */}
      {subTab === 'crediario' && (
        <div className="space-y-4 ideal-pop">
          {/* Resumo Completo do Crediário */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="tech-surface border border-[#F5C451]/40 bg-[#F5C451]/[0.06] rounded-xl p-4 space-y-1">
              <p className="text-xs font-medium text-slate-300">Valor Completo em Carnês</p>
              <p className="font-mono text-xl font-bold text-[#F5C451] tabular-nums">
                {formatBRL(crediarioKPIs.fullContractTotal)}
              </p>
              <p className="text-[11px] text-slate-400">
                {crediarioKPIs.contractsCount} contrato(s) de crediário ativo(s)
              </p>
            </div>
            <div className="tech-surface border border-[#D4AF37]/20 rounded-xl p-4 space-y-1">
              <p className="text-xs font-medium text-slate-400">Total Já Recebido</p>
              <p className="font-mono text-xl font-bold text-emerald-400 tabular-nums">
                {formatBRL(crediarioKPIs.paidTotal)}
              </p>
              <p className="text-[11px] text-slate-400">Parcelas baixadas no carnê</p>
            </div>
            <div className="tech-surface border border-[#D4AF37]/20 rounded-xl p-4 space-y-1">
              <p className="text-xs font-medium text-slate-400">Saldo a Receber</p>
              <p className="font-mono text-xl font-bold text-[#F5C451] tabular-nums">
                {formatBRL(crediarioKPIs.remainingTotal)}
              </p>
              <p className="text-[11px] text-slate-400">Parcelas futuras e em aberto</p>
            </div>
            <div className="tech-surface border border-[#D4AF37]/20 rounded-xl p-4 space-y-1">
              <p className="text-xs font-medium text-slate-400">Em Atraso</p>
              <p className="font-mono text-xl font-bold text-rose-400 tabular-nums">
                {formatBRL(crediarioKPIs.overdueTotal)}
              </p>
              <p className="text-[11px] text-slate-400">Vencidas antes de hoje</p>
            </div>
          </div>

          {/* Filtros e Alternância Carnês / Parcelas */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-[220px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={crediarioSearch}
                  onChange={(e) => setCrediarioSearch(e.target.value)}
                  placeholder="Buscar cliente, venda ou O.S..."
                  className="w-full pl-9 pr-3 py-2 text-xs bg-[#050506] border border-[#D4AF37]/25 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]"
                />
              </div>

              <div className="flex items-center gap-1 p-1 tech-surface border border-[#D4AF37]/20 rounded-lg">
                {[
                  { id: 'all', label: 'Todos' },
                  { id: 'open', label: 'Em aberto' },
                  { id: 'overdue', label: 'Vencidos' },
                  { id: 'paid', label: 'Quitados' },
                ].map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setCrediarioFilter(f.id as typeof crediarioFilter)}
                    className={`px-2.5 py-1 text-xs font-medium rounded cursor-pointer ${
                      crediarioFilter === f.id
                        ? 'tech-nav-active font-semibold'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-1 p-1 tech-surface border border-[#D4AF37]/20 rounded-lg w-fit">
              <button
                type="button"
                onClick={() => setCrediarioViewMode('contracts')}
                className={`px-3 py-1.5 text-xs font-medium rounded cursor-pointer ${
                  crediarioViewMode === 'contracts'
                    ? 'tech-nav-active font-semibold'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Por Carnê (Valor Completo)
              </button>
              <button
                type="button"
                onClick={() => setCrediarioViewMode('installments')}
                className={`px-3 py-1.5 text-xs font-medium rounded cursor-pointer ${
                  crediarioViewMode === 'installments'
                    ? 'tech-nav-active font-semibold'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                Todas as Parcelas
              </button>
            </div>
          </div>

          {crediarioViewMode === 'contracts' ? (
            filteredCrediarioContracts.length === 0 ? (
              <div className="tech-surface border border-[#D4AF37]/20 rounded-xl p-10 text-center text-sm text-slate-400">
                Nenhum carnê ou crediário encontrado para este filtro.
              </div>
            ) : (
              <div className="space-y-4">
                {filteredCrediarioContracts.map((contract) => (
                  <div
                    key={contract.saleId}
                    className="tech-surface border border-[#D4AF37]/20 rounded-xl overflow-hidden"
                  >
                    <div className="px-5 py-4 bg-white/[0.03] border-b border-[#D4AF37]/20 flex flex-wrap items-center justify-between gap-4">
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-mono font-bold text-[#F5C451] tabular-nums">
                            {contract.saleNumber}
                          </span>
                          {contract.linkedOrder && (
                            <span className="font-mono text-[#F5C451] bg-[#F5C451]/12 border border-[#F5C451]/35 px-1.5 py-0.5 rounded">
                              {contract.linkedOrder.orderNumber}
                            </span>
                          )}
                          <span className="text-slate-400">
                            {contract.paidCount}/{contract.totalCount} parcelas pagas
                          </span>
                          {contract.isFullyPaid ? (
                            <span className="px-2 py-0.5 rounded bg-emerald-500/12 border border-emerald-500/35 text-emerald-300 font-semibold">
                              Carnê Quitado
                            </span>
                          ) : contract.hasOverdue ? (
                            <span className="px-2 py-0.5 rounded bg-rose-500/12 border border-rose-500/35 text-rose-300 font-semibold">
                              Com Parcela Vencida
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded bg-[#F5C451]/12 border border-[#F5C451]/35 text-[#F5C451] font-semibold">
                              Em Aberto
                            </span>
                          )}
                        </div>
                        <p className="text-base font-bold text-white truncate">
                          {contract.customerName}
                        </p>
                        {contract.customerPhone && (
                          <p className="text-xs font-mono text-slate-400">
                            {contract.customerPhone}
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-4">
                        <div className="grid grid-cols-3 gap-3 text-right font-mono tabular-nums">
                          <div className="bg-[#050506] border border-[#F5C451]/45 rounded-lg px-3 py-1.5">
                            <p className="text-[10px] font-sans text-slate-400 uppercase">
                              Valor Completo
                            </p>
                            <p className="text-sm font-bold text-[#F5C451]">
                              {formatBRL(contract.contractTotal)}
                            </p>
                          </div>
                          <div className="bg-[#050506] border border-[#D4AF37]/20 rounded-lg px-3 py-1.5">
                            <p className="text-[10px] font-sans text-slate-400 uppercase">
                              Pago
                            </p>
                            <p className="text-sm font-bold text-emerald-400">
                              {formatBRL(contract.paidTotal)}
                            </p>
                          </div>
                          <div className="bg-[#050506] border border-[#D4AF37]/20 rounded-lg px-3 py-1.5">
                            <p className="text-[10px] font-sans text-slate-400 uppercase">
                              Restante
                            </p>
                            <p className="text-sm font-bold text-amber-300">
                              {formatBRL(contract.remainingTotal)}
                            </p>
                          </div>
                        </div>

                        {!contract.isFullyPaid && (
                          <button
                            type="button"
                            onClick={() =>
                              markContractRemainingPaid(
                                contract.openItems,
                                contract.customerName,
                                contract.saleNumber
                              )
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold tech-btn-gold rounded-lg cursor-pointer whitespace-nowrap"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Quitar Restante ({formatBRL(contract.remainingTotal)})</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {contract.linkedOrder &&
                      contract.linkedOrder.totalAmount > contract.contractTotal && (
                        <div className="px-5 py-2 bg-[#F5C451]/[0.07] border-b border-[#F5C451]/25 text-xs font-mono text-amber-200 flex flex-wrap gap-4 tabular-nums">
                          <span>
                            Valor total da {contract.linkedOrder.orderNumber}:{' '}
                            <strong className="text-white">
                              {formatBRL(contract.linkedOrder.totalAmount)}
                            </strong>
                          </span>
                          <span>
                            Entrada abatida:{' '}
                            <strong className="text-white">
                              {formatBRL(contract.linkedOrder.totalAmount - contract.contractTotal)}
                            </strong>
                          </span>
                          <span>
                            Financiado no carnê:{' '}
                            <strong className="text-[#F5C451]">
                              {formatBRL(contract.contractTotal)}
                            </strong>
                          </span>
                        </div>
                      )}

                    <div className="overflow-x-auto">
                      <table className="w-full text-xs">
                        <thead className="tech-thead border-b border-[#D4AF37]/20 text-slate-400">
                          <tr>
                            <th className="text-left font-medium px-4 py-2">Parcela</th>
                            <th className="text-left font-medium px-4 py-2">Vencimento</th>
                            <th className="text-right font-medium px-4 py-2">Valor da Parcela</th>
                            <th className="text-left font-medium px-4 py-2">Situação</th>
                            <th className="text-right font-medium px-4 py-2">Ações</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-white/10">
                          {contract.installments.map((inst) => {
                            const isOverdue = inst.status !== 'pago' && inst.dueDate < today;
                            return (
                              <tr key={inst.id} className="hover:bg-white/[0.04]">
                                <td className="px-4 py-2.5 font-mono font-bold text-white tabular-nums">
                                  {inst.installmentNumber}/{inst.totalInstallments}
                                </td>
                                <td className="px-4 py-2.5 font-mono text-slate-300 tabular-nums">
                                  {formatDateBR(inst.dueDate)}
                                </td>
                                <td className="px-4 py-2.5 text-right font-mono font-semibold text-white tabular-nums">
                                  {formatBRL(inst.amount)}
                                </td>
                                <td className="px-4 py-2.5 font-semibold">
                                  {inst.status === 'pago' ? (
                                    <span className="text-emerald-400">
                                      Pago em {formatDateBR(inst.paidDate)}
                                    </span>
                                  ) : isOverdue ? (
                                    <span className="text-rose-400">Vencida</span>
                                  ) : (
                                    <span className="text-[#F5C451]">Em aberto</span>
                                  )}
                                </td>
                                <td className="px-4 py-2.5 text-right">
                                  <div className="inline-flex items-center gap-2">
                                    {inst.status !== 'pago' && inst.customerPhone && (
                                      <a
                                        href={buildWhatsAppHref(
                                          inst.customerPhone,
                                          `Olá, ${inst.customerName.split(' ')[0]}! Lembrete da parcela ${inst.installmentNumber}/${inst.totalInstallments} (${formatBRL(inst.amount)}) do carnê completo de ${formatBRL(contract.contractTotal)} com vencimento em ${formatDateBR(inst.dueDate)} na ${shop.name}.`
                                        )}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-emerald-300 bg-emerald-500/12 border border-emerald-500/35 rounded hover:bg-emerald-500/20"
                                      >
                                        <MessageCircle className="w-3.5 h-3.5" />
                                        <span>Cobrar</span>
                                      </a>
                                    )}
                                    {inst.status !== 'pago' && (
                                      <button
                                        type="button"
                                        onClick={() => markInstallmentPaid(inst)}
                                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold tech-btn-gold rounded cursor-pointer"
                                      >
                                        <CheckCircle2 className="w-3.5 h-3.5" />
                                        <span>Dar Baixa</span>
                                      </button>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : (
            <div className="tech-surface border border-[#D4AF37]/20 rounded-xl overflow-hidden">
              {filteredCrediarioInstallments.length === 0 ? (
                <div className="p-10 text-center text-sm text-slate-400">
                  Nenhuma parcela de crediário ou carnê encontrada.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="tech-thead border-b border-[#D4AF37]/20 text-xs text-slate-400">
                      <tr>
                        <th className="text-left font-medium px-4 py-2.5">Venda / Parcela</th>
                        <th className="text-left font-medium px-4 py-2.5">Cliente</th>
                        <th className="text-left font-medium px-4 py-2.5">Vencimento</th>
                        <th className="text-right font-medium px-4 py-2.5">Parcela</th>
                        <th className="text-right font-medium px-4 py-2.5">Valor Completo</th>
                        <th className="text-left font-medium px-4 py-2.5">Situação</th>
                        <th className="text-right font-medium px-4 py-2.5">Ações</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/10">
                      {filteredCrediarioInstallments.map((inst) => {
                        const isOverdue = inst.status !== 'pago' && inst.dueDate < today;
                        const contract = crediarioContracts.find((c) => c.saleId === inst.saleId);
                        const fullVal = contract?.contractTotal ?? inst.amount * inst.totalInstallments;
                        return (
                          <tr key={inst.id} className="hover:bg-white/[0.04]">
                            <td className="px-4 py-3 font-mono text-xs font-bold text-[#F5C451] tabular-nums">
                              {inst.saleNumber} · {inst.installmentNumber}/{inst.totalInstallments}
                            </td>
                            <td className="px-4 py-3">
                              <p className="font-medium text-white">{inst.customerName}</p>
                              <p className="text-xs font-mono text-slate-400">{inst.customerPhone}</p>
                            </td>
                            <td className="px-4 py-3 font-mono text-xs text-slate-300 tabular-nums">
                              {formatDateBR(inst.dueDate)}
                            </td>
                            <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-white tabular-nums">
                              {formatBRL(inst.amount)}
                            </td>
                            <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                              <p className="font-bold text-[#F5C451]">{formatBRL(fullVal)}</p>
                              {contract && (
                                <p className="text-[11px] text-slate-400">
                                  Resta {formatBRL(contract.remainingTotal)}
                                </p>
                              )}
                            </td>
                            <td className="px-4 py-3 text-xs font-semibold">
                              {inst.status === 'pago' ? (
                                <span className="text-emerald-400">
                                  Pago em {formatDateBR(inst.paidDate)}
                                </span>
                              ) : isOverdue ? (
                                <span className="text-rose-400">Vencida</span>
                              ) : (
                                <span className="text-[#F5C451]">Em aberto</span>
                              )}
                            </td>
                            <td className="px-4 py-3 text-right">
                              <div className="inline-flex items-center gap-2">
                                {inst.status !== 'pago' && inst.customerPhone && (
                                  <a
                                    href={buildWhatsAppHref(
                                      inst.customerPhone,
                                      `Olá, ${inst.customerName.split(' ')[0]}! Lembrete da parcela ${inst.installmentNumber}/${inst.totalInstallments} (${formatBRL(inst.amount)}) do carnê completo de ${formatBRL(fullVal)} com vencimento em ${formatDateBR(inst.dueDate)} na ${shop.name}.`
                                    )}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-emerald-300 bg-emerald-500/12 border border-emerald-500/35 rounded hover:bg-emerald-500/20"
                                  >
                                    <MessageCircle className="w-3.5 h-3.5" />
                                    <span>Cobrar</span>
                                  </a>
                                )}
                                {inst.status !== 'pago' && (
                                  <button
                                    type="button"
                                    onClick={() => markInstallmentPaid(inst)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold tech-btn-gold rounded cursor-pointer"
                                  >
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    <span>Dar Baixa</span>
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ABA 5: CONTAS A PAGAR */}
      {subTab === 'pagar' && (
        <div className="space-y-4 ideal-pop">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="tech-surface border border-[#D4AF37]/20 rounded-xl p-4 space-y-1">
              <p className="text-xs text-slate-400">Total a pagar em aberto</p>
              <p className="font-mono text-xl font-bold text-white tabular-nums">
                {formatBRL(payableSummary.openTotal)}
              </p>
              <p className="text-xs text-rose-400 font-medium">
                {payableSummary.overdueCount} vencida(s)
              </p>
            </div>
            <div className="tech-surface border border-[#D4AF37]/20 rounded-xl p-4 space-y-1">
              <p className="text-xs text-slate-400">Total pago acumulado</p>
              <p className="font-mono text-xl font-bold text-emerald-400 tabular-nums">
                {formatBRL(payableSummary.paidTotal)}
              </p>
              <p className="text-xs text-slate-400">Fornecedores, laboratórios e fixas</p>
            </div>
            <div className="tech-surface border border-[#D4AF37]/20 rounded-xl p-4 flex items-center justify-between">
              <div className="space-y-1">
                <p className="text-xs font-semibold text-white">Novo Compromisso</p>
                <p className="text-xs text-slate-400">Armações, blocos/lentes ou aluguel</p>
              </div>
              <button
                type="button"
                onClick={() => setShowPayableModal(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold tech-btn-gold rounded-lg cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Lançar Conta</span>
              </button>
            </div>
          </div>

          <div className="flex items-center gap-1 p-1 tech-surface border border-[#D4AF37]/20 rounded-lg w-fit">
            {[
              { id: 'all', label: 'Todas' },
              { id: 'aberto', label: 'Em aberto' },
              { id: 'pago', label: 'Pagas' },
            ].map((st) => (
              <button
                key={st.id}
                type="button"
                onClick={() => setPayStatusFilter(st.id as 'all' | 'aberto' | 'pago')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                  payStatusFilter === st.id
                    ? 'tech-nav-active font-semibold'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>

          <div className="tech-surface border border-[#D4AF37]/20 rounded-xl overflow-hidden">
            {scopedPayables.length === 0 ? (
              <div className="p-10 text-center space-y-2 text-sm text-slate-400">
                <Wallet className="w-7 h-7 text-slate-500 mx-auto" />
                <p>Nenhuma conta a pagar cadastrada neste filtro.</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="tech-thead border-b border-[#D4AF37]/20 text-xs text-slate-400">
                    <tr>
                      <th className="text-left font-medium px-4 py-2.5">Descrição / Categoria</th>
                      <th className="text-left font-medium px-4 py-2.5">Fornecedor / Lab</th>
                      <th className="text-left font-medium px-4 py-2.5">Vencimento</th>
                      <th className="text-right font-medium px-4 py-2.5">Valor</th>
                      <th className="text-left font-medium px-4 py-2.5">Status</th>
                      <th className="text-right font-medium px-4 py-2.5">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10">
                    {scopedPayables.map((bill) => {
                      const overdue = bill.status !== 'pago' && bill.dueDate < today;
                      return (
                        <tr key={bill.id} className="hover:bg-white/[0.04]">
                          <td className="px-4 py-3">
                            <p className="font-medium text-white">{bill.description}</p>
                            <p className="text-xs text-slate-400">
                              {PAYABLE_CATEGORY_LABELS[bill.category]}
                            </p>
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-300">{bill.supplierName}</td>
                          <td className="px-4 py-3 font-mono text-xs text-slate-300 tabular-nums">
                            {formatDateBR(bill.dueDate)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-white tabular-nums">
                            {formatBRL(bill.amount)}
                          </td>
                          <td className="px-4 py-3 text-xs font-semibold">
                            {bill.status === 'pago' ? (
                              <span className="text-emerald-400">
                                Pago {bill.paidDate ? `em ${formatDateBR(bill.paidDate)}` : ''}
                              </span>
                            ) : overdue ? (
                              <span className="text-rose-400">Vencida</span>
                            ) : (
                              <span className="text-[#F5C451]">Em aberto</span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <div className="inline-flex items-center gap-2">
                              {bill.status !== 'pago' && (
                                <button
                                  type="button"
                                  onClick={() => markPayablePaid(bill)}
                                  className="px-2.5 py-1 text-xs font-semibold tech-btn-gold rounded cursor-pointer"
                                >
                                  Pagar / Baixar
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => deletePayableBill(bill)}
                                className="p-1 text-slate-400 hover:text-rose-400 cursor-pointer"
                                title="Excluir lançamento"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ABA 6: AUDITORIA CRÍTICA */}
      {subTab === 'auditoria' && (
        <div className="space-y-4 ideal-pop">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-[#F5C451]" />
              <p className="text-xs text-slate-300">
                Rastreabilidade automática de alterações de preço, descontos acima do teto, cancelamentos de O.S. e estornos.
              </p>
            </div>
            <select
              value={auditFilterAction}
              onChange={(e) => setAuditFilterAction(e.target.value as 'all' | AuditActionType)}
              className="px-3 py-1.5 text-xs bg-[#050506] border border-[#D4AF37]/25 text-slate-100 rounded-lg focus:outline-none focus:border-[#F5C451]"
            >
              <option value="all">Todos os eventos ({auditLogs.length})</option>
              {Object.entries(AUDIT_ACTION_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          <div className="tech-surface border border-[#D4AF37]/20 rounded-xl overflow-hidden">
            {scopedAuditLogs.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-400">
                Nenhum evento crítico registrado nesta loja até o momento.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="tech-thead border-b border-[#D4AF37]/20 text-xs text-slate-400">
                    <tr>
                      <th className="text-left font-medium px-4 py-2.5">Data / Hora</th>
                      <th className="text-left font-medium px-4 py-2.5">Evento</th>
                      <th className="text-left font-medium px-4 py-2.5">Operador</th>
                      <th className="text-left font-medium px-4 py-2.5">Alvo</th>
                      <th className="text-left font-medium px-4 py-2.5">Detalhes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/10">
                    {scopedAuditLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-white/[0.04]">
                        <td className="px-4 py-3 font-mono text-xs text-slate-400 whitespace-nowrap">
                          {log.createdAtISO}
                        </td>
                        <td className="px-4 py-3 text-xs font-semibold text-[#F5C451]">
                          {AUDIT_ACTION_LABELS[log.action] || log.action}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-300">
                          {log.actorName} ({log.actorRole})
                        </td>
                        <td className="px-4 py-3 text-xs font-mono text-white">
                          {log.targetType}: {log.targetLabel}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-400">{log.details}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal Abrir Caixa */}
      {showOpenRegisterModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="tech-surface border border-[#D4AF37]/25 rounded-xl max-w-sm w-full p-6 space-y-4 shadow-2xl ideal-pop">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-white">Abertura de Caixa</h3>
              <button
                type="button"
                onClick={() => setShowOpenRegisterModal(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleOpenRegisterSubmit} noValidate className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Fundo de troco inicial (R$) *
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  value={openingBalanceInput}
                  onChange={(e) => setOpeningBalanceInput(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono bg-[#050506] border border-[#D4AF37]/25 text-slate-100 rounded-lg focus:outline-none focus:border-[#F5C451]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowOpenRegisterModal(false)}
                  className="px-4 py-2 text-sm text-slate-200 bg-white/[0.05] border border-[#D4AF37]/25 rounded-lg hover:bg-white/[0.1] cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingRegister}
                  className="px-4 py-2 text-sm font-semibold tech-btn-gold rounded-lg cursor-pointer"
                >
                  {savingRegister ? 'Abrindo...' : 'Confirmar Abertura'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Fechar Caixa */}
      {showCloseRegisterModal && openCashRegister && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="tech-surface border border-[#D4AF37]/25 rounded-xl max-w-md w-full p-6 space-y-4 shadow-2xl ideal-pop">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-white">Fechamento de Caixa</h3>
              <button
                type="button"
                onClick={() => setShowCloseRegisterModal(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="tech-inset border border-[#D4AF37]/20 rounded-lg p-3 text-xs text-slate-300 space-y-1 font-mono tabular-nums">
              <div className="flex justify-between">
                <span>Fundo inicial:</span>
                <span>{formatBRL(openCashRegister.openingBalance)}</span>
              </div>
              <div className="flex justify-between">
                <span>Entradas em Dinheiro:</span>
                <span>{formatBRL(openCashRegister.cashSalesTotal)}</span>
              </div>
              <div className="flex justify-between">
                <span>Pix / Cartões / Outros:</span>
                <span>{formatBRL(openCashRegister.pixCardTotal)}</span>
              </div>
              <div className="flex justify-between font-bold text-[#F5C451] border-t border-[#D4AF37]/20 pt-1">
                <span>Esperado em Dinheiro na Gaveta:</span>
                <span>
                  {formatBRL(openCashRegister.openingBalance + openCashRegister.cashSalesTotal)}
                </span>
              </div>
            </div>
            <form onSubmit={handleCloseRegisterSubmit} noValidate className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Dinheiro conferido na gaveta (R$) *
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  value={countedBalanceInput}
                  onChange={(e) => setCountedBalanceInput(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono bg-[#050506] border border-[#D4AF37]/25 text-slate-100 rounded-lg focus:outline-none focus:border-[#F5C451]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Observações do fechamento
                </label>
                <input
                  type="text"
                  maxLength={400}
                  value={registerCloseNotes}
                  onChange={(e) => setRegisterCloseNotes(e.target.value)}
                  placeholder="Ex.: Sangria efetuada ou troco conferido"
                  className="w-full px-3 py-2 text-sm bg-[#050506] border border-[#D4AF37]/25 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCloseRegisterModal(false)}
                  className="px-4 py-2 text-sm text-slate-200 bg-white/[0.05] border border-[#D4AF37]/25 rounded-lg hover:bg-white/[0.1] cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingRegister}
                  className="px-4 py-2 text-sm font-semibold tech-btn-gold rounded-lg cursor-pointer"
                >
                  {savingRegister ? 'Fechando...' : 'Encerrar Turno'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Nova Conta a Pagar */}
      {showPayableModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="tech-surface border border-[#D4AF37]/25 rounded-xl max-w-md w-full p-6 space-y-4 shadow-2xl ideal-pop">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-white">Nova Conta a Pagar</h3>
              <button
                type="button"
                onClick={() => setShowPayableModal(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSavePayable} noValidate className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Descrição *
                </label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={pDesc}
                  onChange={(e) => setPDesc(e.target.value)}
                  placeholder="Ex.: Fatura Laboratório Lentes / Aluguel"
                  className="w-full px-3 py-2 text-sm bg-[#050506] border border-[#D4AF37]/25 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Fornecedor / Lab *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={pSupplier}
                    onChange={(e) => setPSupplier(e.target.value)}
                    placeholder="Ex.: Lab Hoya / Safilo"
                    className="w-full px-3 py-2 text-sm bg-[#050506] border border-[#D4AF37]/25 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Categoria
                  </label>
                  <select
                    value={pCategory}
                    onChange={(e) => setPCategory(e.target.value as PayableCategory)}
                    className="w-full px-3 py-2 text-sm bg-[#050506] border border-[#D4AF37]/25 text-slate-100 rounded-lg focus:outline-none focus:border-[#F5C451]"
                  >
                    {Object.entries(PAYABLE_CATEGORY_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Vencimento *
                  </label>
                  <input
                    type="date"
                    required
                    value={pDueDate}
                    onChange={(e) => setPDueDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono bg-[#050506] border border-[#D4AF37]/25 text-slate-100 rounded-lg focus:outline-none focus:border-[#F5C451]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Valor (R$) *
                  </label>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    required
                    value={pAmount}
                    onChange={(e) => setPAmount(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono bg-[#050506] border border-[#D4AF37]/25 text-slate-100 rounded-lg focus:outline-none focus:border-[#F5C451]"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Observações
                </label>
                <input
                  type="text"
                  maxLength={300}
                  value={pNotes}
                  onChange={(e) => setPNotes(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-[#050506] border border-[#D4AF37]/25 text-slate-100 rounded-lg focus:outline-none focus:border-[#F5C451]"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowPayableModal(false)}
                  className="px-4 py-2 text-sm text-slate-200 bg-white/[0.05] border border-[#D4AF37]/25 rounded-lg hover:bg-white/[0.1] cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingPayable}
                  className="px-4 py-2 text-sm font-semibold tech-btn-gold rounded-lg cursor-pointer"
                >
                  {savingPayable ? 'Salvando...' : 'Salvar Conta'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Cadastro / Edição de Funcionário */}
      {showStaffModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 no-print">
          <div className="tech-surface tech-reticle border border-[#D4AF37]/25 rounded-xl max-w-md w-full p-6 space-y-4 shadow-2xl ideal-pop">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-white">
                {editingStaff ? 'Editar Funcionário e Comissão' : 'Novo Funcionário'}
              </h3>
              <button
                type="button"
                onClick={() => setShowStaffModal(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveStaff} noValidate className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Nome do colaborador *
                </label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={sName}
                  onChange={(e) => setSName(e.target.value)}
                  placeholder="Ex.: Mariana Souza"
                  className="w-full px-3 py-2 text-sm bg-[#050506] border border-[#D4AF37]/25 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Cargo / Função
                  </label>
                  <select
                    value={sRole}
                    onChange={(e) => setSRole(e.target.value as StaffRole)}
                    className="w-full px-3 py-2 text-sm bg-[#050506] border border-[#D4AF37]/25 text-slate-100 rounded-lg focus:outline-none focus:border-[#F5C451]"
                  >
                    {Object.entries(ROLE_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Comissão padrão (%)
                  </label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.5"
                    required
                    value={sCommRate}
                    onChange={(e) => setSCommRate(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono bg-[#050506] border border-[#D4AF37]/25 text-slate-100 rounded-lg focus:outline-none focus:border-[#F5C451]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Unidade
                </label>
                <select
                  value={sStoreId}
                  onChange={(e) => setSStoreId(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-[#050506] border border-[#D4AF37]/25 text-slate-100 rounded-lg focus:outline-none focus:border-[#F5C451]"
                >
                  {stores.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.name}
                    </option>
                  ))}
                </select>
              </div>

              <label className="flex items-center gap-2 pt-1 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={sActive}
                  onChange={(e) => setSActive(e.target.checked)}
                  className="rounded border-white/20 bg-[#050506] accent-[#F5C451]"
                />
                <span>Colaborador ativo no PDV</span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowStaffModal(false)}
                  className="px-4 py-2 text-sm text-slate-200 bg-white/[0.05] border border-[#D4AF37]/25 rounded-lg hover:bg-white/[0.1] cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingStaff}
                  className="px-4 py-2 text-sm font-semibold tech-btn-gold rounded-lg disabled:opacity-60 cursor-pointer"
                >
                  {savingStaff ? 'Salvando...' : 'Salvar Funcionário'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Comprovante de Venda */}
      {receiptSale && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="tech-surface tech-reticle border border-[#D4AF37]/25 rounded-xl max-w-md w-full p-6 space-y-4 shadow-2xl ideal-pop">
            <div className="flex items-center justify-between no-print">
              <h3 className="font-display text-lg font-bold text-white">
                Comprovante — {receiptSale.saleNumber}
              </h3>
              <button
                type="button"
                onClick={() => setReceiptSale(null)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="bg-white text-slate-900 border border-slate-300 rounded-lg p-4 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
                <div className="flex items-center gap-2.5">
                  {!logoError ? (
                    <div className="w-11 h-11 rounded-lg bg-[#F5C451] border border-[#EAB308]/70 shrink-0 flex items-center justify-center overflow-hidden">
                      <img
                        src={BRAND_LOGO_URL}
                        alt={shop.name}
                        referrerPolicy="no-referrer"
                        onError={() => setLogoError(true)}
                        className="w-full h-full object-cover"
                      />
                    </div>
                  ) : (
                    <div className="w-28 shrink-0">
                      <IdealBrandMark shopName={shop.name} compact variant="navy" />
                    </div>
                  )}
                  <div>
                    <p className="font-display font-bold text-sm text-slate-900">{shop.name}</p>
                    {shop.cnpj && <p className="font-mono text-slate-500">CNPJ {shop.cnpj}</p>}
                  </div>
                </div>
                <span className="font-mono text-slate-700 font-semibold shrink-0">
                  {receiptSale.fiscalStatus === 'emitida'
                    ? receiptSale.fiscalNumber
                    : 'Recibo Interno'}
                </span>
              </div>
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1 flex-1 min-w-0">
                  <p className="text-slate-700">Cliente: {receiptSale.customerName}</p>
                  <p className="text-slate-700">
                    Funcionário: {receiptSale.sellerName || 'Balcão'}
                    {receiptSale.commissionRate > 0 ? ` (${receiptSale.commissionRate}%)` : ''}
                  </p>
                  <p className="text-slate-700">Itens: {receiptSale.itemsSummary}</p>
                  <p className="text-slate-700">
                    Pagamento: {PAYMENT_LABELS[receiptSale.paymentMethod]}
                    {receiptSale.installmentsCount > 1
                      ? ` em ${receiptSale.installmentsCount}x de ${formatBRL(receiptSale.totalAmount / receiptSale.installmentsCount)}`
                      : ''}
                  </p>
                  {receiptSale.serviceOrderId && (() => {
                    const origOS = orders.find((o) => o.id === receiptSale.serviceOrderId);
                    if (!origOS || origOS.totalAmount <= receiptSale.totalAmount) return null;
                    return (
                      <p className="text-[11px] font-mono text-slate-600">
                        Valor completo {origOS.orderNumber}: {formatBRL(origOS.totalAmount)} · Entrada anterior:{' '}
                        {formatBRL(origOS.totalAmount - receiptSale.totalAmount)}
                      </p>
                    );
                  })()}
                </div>
                <QrCodeSvg
                  value={`IDEAL:${receiptSale.saleNumber}|TOT:${receiptSale.totalAmount.toFixed(2)}`}
                  size={64}
                />
              </div>
              <p className="font-mono font-bold text-sm text-slate-900 pt-2 border-t border-slate-200">
                Valor Completo ({PAYMENT_LABELS[receiptSale.paymentMethod]}): {formatBRL(receiptSale.totalAmount)}
              </p>
              {receiptSale.fiscalStatus !== 'emitida' && (
                <p className="text-[11px] text-slate-500 pt-1">
                  Emissão fiscal preparada para integração com certificado digital A1 / SEFAZ.
                </p>
              )}
            </div>

            <div className="flex justify-end gap-2 no-print">
              <button
                type="button"
                onClick={() => setReceiptSale(null)}
                className="px-4 py-2 text-sm text-slate-200 bg-white/[0.05] border border-[#D4AF37]/25 rounded-lg hover:bg-white/[0.1] cursor-pointer"
              >
                Fechar
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold tech-btn-gold rounded-lg cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>Imprimir</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal O.S. Completa */}
      {showFullOSModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md overflow-y-auto p-4 sm:p-6 lg:p-8 no-print">
          <div className="max-w-6xl mx-auto">
            <NewOrderWorkbench
              uid={uid}
              shop={shop}
              stores={stores}
              staff={staff}
              activeStaff={activeStaff}
              customers={customers}
              prescriptions={prescriptions}
              products={products}
              ordersCount={orders.length}
              existingOrderNumbers={orders.map((o) => o.orderNumber)}
              activeStoreId={activeStoreId}
              initialCustomer={selectedCustomerObj}
              initialPrescription={selectedCustomerRxList[0] || null}
              onLogAudit={onLogAudit}
              onCancel={() => setShowFullOSModal(false)}
              onCreated={(createdOrder) => {
                setShowFullOSModal(false);
                loadOrderObjIntoCart(createdOrder);
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
};
