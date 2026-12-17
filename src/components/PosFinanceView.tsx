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
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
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
      setCustomerId(prefillOS.customerId);
      setSellerId(prefillOS.sellerId || '');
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
      handleFirestoreError(error, OperationType.UPDATE, `shops/${shop.id}/products/${target.id}`);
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

  const loadOrderObjIntoCart = (os: ServiceOrder) => {
    if (isOrderPaidInFinance(os, sales)) {
      notify(
        `${os.orderNumber} já teve pagamento e comissão registrados no Financeiro.`,
        'error'
      );
      setSelectedOSId('');
      return;
    }
    const remaining = Math.max(0, os.totalAmount - os.depositAmount);
    const chargeValue = remaining > 0 ? remaining : os.totalAmount;
    setSelectedOSId(os.id);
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

  const loadOSIntoCart = (osId: string) => {
    if (!osId) {
      setSelectedOSId('');
      return;
    }
    const os = orders.find((o) => o.id === osId);
    if (!os) return;
    loadOrderObjIntoCart(os);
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
    const orderNumber = `OS-${1001 + orders.length + 1}`;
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
        customerName: targetCustomer.name.slice(0, 100),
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

      batch.set(doc(db, 'shops', shop.id, 'serviceOrders', osId), osPayload);

      if (shouldReserve && stockFrame) {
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
      handleFirestoreError(error, OperationType.WRITE, `shops/${shop.id}/serviceOrders`);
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
      handleFirestoreError(error, OperationType.WRITE, `shops/${shop.id}/cashRegisters`);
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
      handleFirestoreError(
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
    const saleNumber = `VD-${2091 + sales.length + 1}`;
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
        if (!prod) return;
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
      handleFirestoreError(error, OperationType.WRITE, `shops/${shop.id}/sales`);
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
      handleFirestoreError(error, OperationType.UPDATE, `shops/${shop.id}/sales/${sale.id}`);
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
      handleFirestoreError(error, OperationType.WRITE, `shops/${shop.id}/payables`);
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
      handleFirestoreError(error, OperationType.UPDATE, `shops/${shop.id}/payables/${bill.id}`);
    }
  };

  const deletePayableBill = async (bill: PayableBill) => {
    try {
      await deleteDoc(doc(db, 'shops', shop.id, 'payables', bill.id));
      notify('Lançamento removido.', 'info');
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `shops/${shop.id}/payables/${bill.id}`);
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
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `shops/${shop.id}/installments/${inst.id}`
      );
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
      handleFirestoreError(error, OperationType.UPDATE, `shops/${shop.id}/sales/${sale.id}`);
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
    if (!sName.trim()) return;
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
      handleFirestoreError(error, OperationType.WRITE, `shops/${shop.id}/staff`);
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
      handleFirestoreError(error, OperationType.UPDATE, `shops/${shop.id}/staff/${member.id}`);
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
    const activeCount = staff.filter((m) => m.active).length;
    const avgRate =
      activeCount > 0
        ? staff.filter((m) => m.active).reduce((acc, m) => acc + m.commissionRate, 0) / activeCount
        : 0;
    return {
      totalSold,
      totalComm,
      totalCount,
      avgTicket: totalCount > 0 ? totalSold / totalCount : 0,
      activeCount,
      totalStaff: staff.length,
      avgRate,
    };
  }, [periodFilteredSales, staff, commissionMode, products]);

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

  const payableSummary = useMemo(() => {
    const open = payables.filter((p) => p.status !== 'pago');
    return {
      openTotal: open.reduce((acc, p) => acc + p.amount, 0),
      overdueCount: open.filter((p) => p.dueDate < today).length,
      paidTotal: payables
        .filter((p) => p.status === 'pago')
        .reduce((acc, p) => acc + p.amount, 0),
    };
  }, [payables, today]);

  return (
    <div className="space-y-6 ideal-pop">
      {/* Cabeçalho unificado Caixa e Financeiro */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 no-print">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#090B0E]">
            Caixa, Financeiro e Auditoria
          </h1>
          <p className="text-sm text-slate-500">
            Abertura/fechamento de caixa, vendas e OS, crediário, contas a pagar, comissões e auditoria.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 tech-surface border border-slate-200 rounded-lg overflow-x-auto w-fit max-w-full">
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
                  ? 'bg-[#090B0E] text-[#FFD000] border border-[#090B0E] font-semibold'
                  : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50 border border-transparent'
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
          <div className="tech-surface tech-reticle border border-amber-500/40 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex items-center gap-2 text-sm font-semibold text-[#090B0E]">
                <ScanLine className="w-4 h-4 text-amber-600" />
                <span>Leitor de Código de Barras Pronto</span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSoundEnabled((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                >
                  {soundEnabled ? (
                    <Volume2 className="w-3.5 h-3.5 text-amber-600" />
                  ) : (
                    <VolumeX className="w-3.5 h-3.5 text-slate-400" />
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
                <div className="flex items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-lg">
                  <button
                    type="button"
                    onClick={() => setBipMode('venda')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ideal-pill-pop ${
                      bipMode === 'venda'
                        ? 'bg-[#090B0E] text-[#FFD000] border border-[#090B0E] font-semibold'
                        : 'text-slate-600 hover:text-slate-900 border border-transparent'
                    }`}
                  >
                    Bipar para Venda
                  </button>
                  <button
                    type="button"
                    onClick={() => setBipMode('conferencia')}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ideal-pill-pop ${
                      bipMode === 'conferencia'
                        ? 'bg-[#090B0E] text-[#FFD000] border border-[#090B0E] font-semibold'
                        : 'text-slate-600 hover:text-slate-900 border border-transparent'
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
                  className="px-3 py-2 text-xs font-mono font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:border-amber-500 hover:text-amber-700 cursor-pointer whitespace-nowrap"
                >
                  Focar leitor (F2)
                </button>
              </div>
            </div>

            <div className="relative">
              <Barcode className="w-5 h-5 text-amber-600 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                ref={barcodeInputRef}
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                onKeyDown={handleBarcodeEnter}
                placeholder="Bipe o código de barras (EAN), SKU ou digite o nome do produto + Enter..."
                className="w-full pl-11 pr-4 py-3 text-base font-mono bg-white border border-slate-300 text-slate-900 placeholder:font-sans placeholder:text-sm placeholder:text-slate-400 rounded-xl focus:outline-none focus:border-amber-500"
              />
            </div>

            {lastScanned && (
              <div className="tech-inset border border-slate-200 rounded-lg px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="min-w-0 space-y-0.5">
                  <p className="text-emerald-700 font-medium truncate">
                    Último bipado: <strong className="text-[#090B0E]">{lastScanned.name}</strong>
                  </p>
                  <p className="font-mono text-slate-500 tabular-nums">
                    EAN: {lastScanned.barcode} · SKU: {lastScanned.sku} · Estoque: {lastScanned.stockQty} un.
                  </p>
                </div>

                <div className="flex items-center gap-3 shrink-0">
                  <span className="font-mono text-base font-bold text-[#090B0E] tabular-nums">
                    {formatBRL(lastScanned.price)}
                  </span>
                  {bipMode === 'conferencia' && lastScanned.category !== 'servico' && (
                    <div className="inline-flex items-center gap-1 border border-slate-300 rounded-lg bg-white px-1.5 py-1">
                      <button
                        type="button"
                        onClick={() => adjustScannedStock(lastScanned.productId, -1)}
                        className="px-2 py-0.5 text-xs font-mono text-slate-600 hover:text-slate-900 cursor-pointer"
                      >
                        -1 est.
                      </button>
                      <button
                        type="button"
                        onClick={() => adjustScannedStock(lastScanned.productId, 1)}
                        className="px-2 py-0.5 text-xs font-mono text-amber-700 font-semibold hover:text-[#090B0E] cursor-pointer"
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
            <div className="lg:col-span-8 tech-surface border border-slate-200 rounded-xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
                <div className="flex items-center gap-1 overflow-x-auto max-w-full">
                  <button
                    type="button"
                    onClick={() => setPdvCategory('all')}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer border ideal-pill-pop ${
                      pdvCategory === 'all'
                        ? 'bg-[#090B0E] text-[#FFD000] border-[#090B0E] font-semibold'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50 border-transparent'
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
                          ? 'bg-[#090B0E] text-[#FFD000] border-[#090B0E] font-semibold'
                          : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50 border-transparent'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="divide-y divide-slate-200 max-h-[520px] overflow-y-auto">
                {scopedProducts.length === 0 ? (
                  <div className="py-10 text-center text-sm text-slate-500">
                    Nenhum produto encontrado para &ldquo;{searchTerm}&rdquo;.
                  </div>
                ) : (
                  scopedProducts.map((p) => {
                    const imgSrc = p.imageKey ? PRODUCT_IMAGE_MAP[p.imageKey] : undefined;
                    return (
                      <div
                        key={p.id}
                        className="py-2.5 flex items-center justify-between gap-3 hover:bg-slate-50 px-2 rounded-lg transition-colors"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-10 h-9 rounded-md bg-slate-100 border border-slate-200 overflow-hidden shrink-0 flex items-center justify-center">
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
                              <Glasses className="w-4 h-4 text-slate-400" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-slate-900 truncate">{p.name}</p>
                            <p className="text-xs font-mono text-slate-500 tabular-nums truncate">
                              {p.barcode} · {p.sku} · Disp.: {getAvailableProductQty(p)}
                            </p>
                          </div>
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                          <span className="font-mono text-sm font-bold text-[#090B0E] tabular-nums">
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
                <div className="tech-surface border border-slate-200 rounded-xl p-5 space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-display text-base font-semibold text-[#090B0E]">
                      Cesta para o Caixa
                    </h2>
                    {cart.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setCart([])}
                        className="text-xs text-slate-500 hover:text-rose-600 cursor-pointer"
                      >
                        Limpar tudo
                      </button>
                    )}
                  </div>

                  {cart.length === 0 ? (
                    <p className="text-xs text-slate-500 py-6 text-center border border-dashed border-slate-300 rounded-lg bg-slate-50">
                      Bipe um código de barras acima para enviar produtos ao fechamento da venda.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-200 tech-inset border border-slate-200 rounded-lg px-3 max-h-[260px] overflow-y-auto">
                      {cart.map((item) => (
                        <div key={item.id} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                          <div className="min-w-0">
                            <p className="font-medium text-slate-900 truncate">{item.name}</p>
                            <p className="font-mono text-slate-500 tabular-nums">
                              {item.qty}x {formatBRL(item.price)}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => updateCartQty(item.id, -1)}
                              className="p-1 text-slate-600 hover:text-slate-900 bg-white border border-slate-300 rounded cursor-pointer"
                              aria-label="Diminuir quantidade"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <span className="font-mono text-slate-900 w-5 text-center tabular-nums">
                              {item.qty}
                            </span>
                            <button
                              type="button"
                              onClick={() => updateCartQty(item.id, 1)}
                              className="p-1 text-slate-600 hover:text-slate-900 bg-white border border-slate-300 rounded cursor-pointer"
                              aria-label="Aumentar quantidade"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex items-center justify-between pt-2 border-t border-slate-200 text-sm">
                    <span className="text-slate-500">Subtotal bipado</span>
                    <span className="font-mono font-bold text-[#090B0E] tabular-nums">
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
                <div className="tech-surface border border-slate-200 rounded-xl p-5 space-y-3">
                  <div className="flex items-center gap-2">
                    <PackageCheck className="w-4 h-4 text-amber-600" />
                    <h2 className="font-display text-base font-semibold text-[#090B0E]">
                      Modo Conferência de Estoque
                    </h2>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Os códigos bipados neste modo consultam preço e saldo sem alterar a cesta de vendas. Use os botões{' '}
                    <span className="font-mono font-semibold text-[#090B0E]">-1 / +1 est.</span> no leitor para ajustar unidades.
                  </p>
                </div>
              )}

              <div className="tech-surface border border-slate-200 rounded-xl p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-sm font-semibold text-[#090B0E]">
                    Histórico de Bipagem
                  </h3>
                  {scanHistory.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setScanHistory([])}
                      className="text-[11px] text-slate-500 hover:text-slate-900 cursor-pointer"
                    >
                      Limpar
                    </button>
                  )}
                </div>

                {scanHistory.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4 text-center">
                    Nenhuma leitura realizada nesta sessão.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-200 max-h-[260px] overflow-y-auto">
                    {scanHistory.map((entry) => (
                      <div key={entry.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <p className="text-slate-900 font-medium truncate">{entry.name}</p>
                          <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                            {entry.time} · {entry.barcode}
                          </p>
                        </div>
                        <span className="font-mono font-semibold text-[#090B0E] tabular-nums shrink-0">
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
          <div className="tech-surface border border-slate-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3 text-xs">
              <div
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-semibold ${
                  openCashRegister
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-amber-50 text-amber-800 border border-amber-200'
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
                <div className="flex flex-wrap items-center gap-3 text-slate-600 font-mono tabular-nums">
                  <span>Op.: {openCashRegister.operatorName}</span>
                  <span>Fundo: {formatBRL(openCashRegister.openingBalance)}</span>
                  <span>Dinheiro: {formatBRL(openCashRegister.cashSalesTotal)}</span>
                  <span>Pix/Cartão: {formatBRL(openCashRegister.pixCardTotal)}</span>
                  <span className="font-bold text-[#090B0E]">
                    Gaveta:{' '}
                    {formatBRL(openCashRegister.openingBalance + openCashRegister.cashSalesTotal)}
                  </span>
                </div>
              ) : (
                <span className="text-slate-500">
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
                className="px-3 py-1.5 text-xs font-semibold text-[#090B0E] bg-amber-50 border border-amber-400 rounded-lg hover:bg-amber-100 cursor-pointer whitespace-nowrap"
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
              <div className="tech-surface border border-slate-200 rounded-xl p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <ClipboardPlus className="w-4 h-4 text-amber-600 shrink-0" />
                      <h2 className="font-display text-base font-semibold text-[#090B0E]">
                        Adicionar O.S.
                      </h2>
                    </div>
                    <p className="text-xs text-slate-500 truncate mt-0.5">
                      {selectedCustomerObj
                        ? `Cliente: ${selectedCustomerObj.name}`
                        : 'Crie um pedido rápido antes de fechar a venda'}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setShowFullOSModal(true)}
                      className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:border-amber-500 hover:text-amber-700 cursor-pointer whitespace-nowrap ideal-pill-pop"
                    >
                      O.S. Completa
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowQuickOSCard((v) => !v)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-[#090B0E] bg-amber-50 border border-amber-400 rounded-lg hover:bg-amber-100 cursor-pointer whitespace-nowrap ideal-pill-pop"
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
                  <div className="space-y-3 pt-3 border-t border-slate-200">
                    <div className="grid sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-700 mb-1">
                          Cliente da O.S. *
                        </label>
                        <select
                          value={customerId}
                          onChange={(e) => setCustomerId(e.target.value)}
                          className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 text-slate-900 rounded-lg focus:outline-none focus:border-amber-500"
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
                        <label className="block text-[11px] font-medium text-slate-700 mb-1">
                          Receita vinculada {!osIsSolarNoRx ? '*' : ''}
                        </label>
                        <select
                          value={osRxId}
                          onChange={(e) => setOsRxId(e.target.value)}
                          disabled={osIsSolarNoRx || selectedCustomerRxList.length === 0}
                          className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 text-slate-900 rounded-lg focus:outline-none focus:border-amber-500 disabled:opacity-50"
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

                    <label className="inline-flex items-center gap-2 text-[11px] text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={osIsSolarNoRx}
                        onChange={(e) => setOsIsSolarNoRx(e.target.checked)}
                        className="accent-amber-600"
                      />
                      <span>Óculos Solar sem Grau (dispensa receita obrigatória)</span>
                    </label>

                    <div className="grid sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-700 mb-1">
                          Armação do estoque (opcional)
                        </label>
                        <select
                          value={osFrameProductId}
                          onChange={(e) => handleSelectOSFrame(e.target.value)}
                          className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 text-slate-900 rounded-lg focus:outline-none focus:border-amber-500"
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
                        <label className="block text-[11px] font-medium text-slate-700 mb-1">
                          Descrição da armação *
                        </label>
                        <input
                          type="text"
                          maxLength={120}
                          value={osFrameDesc}
                          onChange={(e) => setOsFrameDesc(e.target.value)}
                          placeholder="Ex.: Acetato Tartaruga 52mm"
                          className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 text-slate-900 placeholder:text-slate-400 rounded-lg focus:outline-none focus:border-amber-500"
                        />
                      </div>
                    </div>

                    <div className="grid sm:grid-cols-12 gap-2.5">
                      <div className="sm:col-span-7">
                        <label className="block text-[11px] font-medium text-slate-700 mb-1">
                          Lente oftálmica e tratamentos *
                        </label>
                        <input
                          type="text"
                          maxLength={160}
                          value={osLensDesc}
                          onChange={(e) => setOsLensDesc(e.target.value)}
                          placeholder="Ex.: Multifocal Digital 1.67 + AR"
                          className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 text-slate-900 placeholder:text-slate-400 rounded-lg focus:outline-none focus:border-amber-500"
                        />
                      </div>

                      <div className="sm:col-span-5">
                        <label className="block text-[11px] font-medium text-slate-700 mb-1">
                          Montagem / Lab
                        </label>
                        <select
                          value={osAssemblyType}
                          onChange={(e) => setOsAssemblyType(e.target.value as AssemblyType)}
                          className="w-full px-2.5 py-2 text-xs bg-white border border-slate-300 text-slate-900 rounded-lg focus:outline-none focus:border-amber-500"
                        >
                          <option value="montagem_propria">Oficina Própria</option>
                          <option value="lab_externo">Lab Externo</option>
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-medium text-slate-700 mb-1">
                          Total O.S. (R$)
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={osTotal}
                          onChange={(e) => setOsTotal(e.target.value)}
                          className="w-full px-2.5 py-2 text-xs font-mono bg-white border border-slate-300 text-slate-900 rounded-lg focus:outline-none focus:border-amber-500 tabular-nums"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-medium text-slate-700 mb-1">
                          Entrada (R$)
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={osDeposit}
                          onChange={(e) => setOsDeposit(e.target.value)}
                          className="w-full px-2.5 py-2 text-xs font-mono bg-white border border-slate-300 text-slate-900 rounded-lg focus:outline-none focus:border-amber-500 tabular-nums"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] font-medium text-slate-700 mb-1">
                          Previsão entrega
                        </label>
                        <input
                          type="date"
                          value={osDueDate}
                          onChange={(e) => setOsDueDate(e.target.value)}
                          className="w-full px-2 py-2 text-xs font-mono bg-white border border-slate-300 text-slate-900 rounded-lg focus:outline-none focus:border-amber-500"
                        />
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleQuickCreateOS}
                      disabled={savingQuickOS}
                      className="w-full py-2.5 text-xs font-semibold text-[#090B0E] bg-amber-50 border border-amber-400 rounded-lg hover:bg-amber-100 disabled:opacity-50 cursor-pointer inline-flex items-center justify-center gap-2 ideal-pill-pop"
                    >
                      <ClipboardPlus className="w-3.5 h-3.5 text-amber-700" />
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
                className="tech-surface tech-reticle border border-slate-200 rounded-xl p-5 space-y-4"
              >
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display text-base font-semibold text-[#090B0E]">
                    Fechamento da Venda
                  </h2>
                  <button
                    type="button"
                    onClick={() => setSubTab('comissoes')}
                    className="text-xs font-semibold text-amber-700 hover:text-[#090B0E] cursor-pointer whitespace-nowrap"
                  >
                    Ver comissões da equipe
                  </button>
                </div>

                <div className="space-y-2">
                  <div className="flex gap-1.5">
                    <div className="relative flex-1">
                      <Barcode className="w-3.5 h-3.5 text-amber-600 absolute left-2.5 top-1/2 -translate-y-1/2" />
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
                        className="w-full pl-8 pr-2.5 py-2 text-xs font-mono bg-white border border-slate-300 text-slate-900 placeholder:text-slate-400 rounded-lg focus:outline-none focus:border-amber-500"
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
                    className="w-full px-3 py-2 text-xs bg-white border border-slate-300 text-slate-900 rounded-lg focus:outline-none focus:border-amber-500"
                  >
                    <option value="">Importar Ordem de Serviço para recebimento...</option>
                    {orders
                      .filter((o) => o.status !== 'cancelado')
                      .map((o) => {
                        const alreadyPaid = isOrderPaidInFinance(o, sales);
                        return (
                          <option key={o.id} value={o.id} disabled={alreadyPaid}>
                            {o.orderNumber} · {o.customerName} (Saldo:{' '}
                            {formatBRL(Math.max(0, o.totalAmount - o.depositAmount))})
                            {alreadyPaid ? ' [Já paga no Caixa]' : ''}
                          </option>
                        );
                      })}
                  </select>

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setShowCustomItem((v) => !v)}
                      className="text-xs font-semibold text-amber-700 hover:text-[#090B0E] cursor-pointer whitespace-nowrap"
                    >
                      {showCustomItem ? 'Fechar item avulso' : '+ Item / Serviço avulso'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSubTab('bip');
                        onNavigateTab?.('bip');
                      }}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-[#090B0E] cursor-pointer whitespace-nowrap"
                    >
                      <ScanLine className="w-3.5 h-3.5 text-amber-600" />
                      <span>Abrir área de bipagem</span>
                    </button>
                  </div>
                </div>

                {showCustomItem && (
                  <div className="grid sm:grid-cols-12 gap-2 p-3 tech-inset border border-slate-200 rounded-lg ideal-pop">
                    <input
                      type="text"
                      maxLength={80}
                      value={customItemName}
                      onChange={(e) => setCustomItemName(e.target.value)}
                      placeholder="Ex.: Ajuste de haste / Solda simples"
                      className="sm:col-span-6 px-2.5 py-1.5 text-xs bg-white border border-slate-300 text-slate-900 placeholder:text-slate-400 rounded-lg focus:outline-none focus:border-amber-500"
                    />
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      value={customItemPrice}
                      onChange={(e) => setCustomItemPrice(e.target.value)}
                      placeholder="Valor (R$)"
                      className="sm:col-span-3 px-2.5 py-1.5 text-xs font-mono bg-white border border-slate-300 text-slate-900 placeholder:text-slate-400 rounded-lg focus:outline-none focus:border-amber-500"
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
                  <div className="py-6 px-4 text-center space-y-2 border border-dashed border-slate-300 rounded-lg bg-slate-50">
                    <p className="text-xs text-slate-500">
                      Importe uma O.S., adicione um serviço avulso ou envie produtos pela área individual de bipagem.
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200 tech-inset border border-slate-200 rounded-lg px-3">
                    {cart.map((item) => (
                      <div key={item.id} className="py-2.5 flex items-center justify-between gap-2 text-sm">
                        <div className="min-w-0">
                          <p className="font-medium text-slate-900 truncate">{item.name}</p>
                          <p className="text-xs font-mono text-slate-500 tabular-nums">
                            {item.qty}x {formatBRL(item.price)}
                          </p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <div className="inline-flex items-center border border-slate-300 rounded-md bg-white">
                            <button
                              type="button"
                              onClick={() => updateCartQty(item.id, -1)}
                              className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
                              aria-label="Diminuir quantidade"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <span className="px-1.5 text-xs font-mono text-slate-900 tabular-nums">
                              {item.qty}
                            </span>
                            <button
                              type="button"
                              onClick={() => updateCartQty(item.id, 1)}
                              className="p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
                              aria-label="Aumentar quantidade"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>
                          <span className="font-mono text-xs font-bold text-[#090B0E] tabular-nums w-20 text-right">
                            {formatBRL(item.price * item.qty)}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setCart((prev) => prev.filter((i) => i.id !== item.id))
                            }
                            className="text-slate-400 hover:text-rose-600 cursor-pointer"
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
                <div className="tech-inset border border-slate-200 rounded-lg p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-semibold text-slate-700">
                      Funcionário responsável pela venda
                    </label>
                    <button
                      type="button"
                      onClick={openNewStaffModal}
                      className="text-[11px] font-semibold text-amber-700 hover:text-[#090B0E] cursor-pointer whitespace-nowrap"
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
                          ? 'bg-[#090B0E] text-[#FFD000] border-[#090B0E] font-semibold'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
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
                              ? 'bg-[#090B0E] text-[#FFD000] border-[#090B0E] font-semibold'
                              : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                          }`}
                        >
                          {emp.name} · {emp.commissionRate}%
                        </button>
                      );
                    })}
                  </div>

                  {selectedSeller && (
                    <div className="flex items-center justify-between gap-3 pt-1 border-t border-slate-200 text-xs">
                      <span className="text-slate-600">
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
                          className="w-16 px-2 py-1 text-right font-mono text-xs bg-white border border-slate-300 text-slate-900 rounded focus:outline-none focus:border-amber-500"
                        />
                        <span className="text-slate-500 font-mono">%</span>
                      </div>
                    </div>
                  )}
                </div>

                <div className="grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Cliente (busca rápida CPF / Nome)
                    </label>
                    <div className="relative mb-1.5">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={checkoutCustomerSearch}
                        onChange={(e) => setCheckoutCustomerSearch(e.target.value)}
                        placeholder="Filtrar por nome, CPF ou WhatsApp..."
                        className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-white border border-slate-300 text-slate-900 placeholder:text-slate-400 rounded-lg focus:outline-none focus:border-amber-500"
                      />
                    </div>
                    <select
                      value={customerId}
                      onChange={(e) => setCustomerId(e.target.value)}
                      className="w-full px-2.5 py-2 text-sm bg-white border border-slate-300 text-slate-900 rounded-lg focus:outline-none focus:border-amber-500"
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
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Forma de pagamento
                    </label>
                    <select
                      value={paymentMethod}
                      onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                      className="w-full px-2.5 py-2 text-sm bg-white border border-slate-300 text-slate-900 rounded-lg focus:outline-none focus:border-amber-500"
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
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Campanha / Promoção Ativa
                      </label>
                      <select
                        value={selectedPromoId}
                        onChange={(e) => applyPromoSelection(e.target.value)}
                        className="w-full px-2.5 py-2 text-sm bg-white border border-slate-300 text-slate-900 rounded-lg focus:outline-none focus:border-amber-500"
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
                    <label className="block text-xs font-medium text-slate-700 mb-1">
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
                      className="w-full px-2.5 py-2 text-sm font-mono bg-white border border-slate-300 text-slate-900 rounded-lg focus:outline-none focus:border-amber-500"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Documento Fiscal
                    </label>
                    <select
                      value={fiscalType}
                      onChange={(e) => setFiscalType(e.target.value as FiscalType)}
                      className="w-full px-2.5 py-2 text-sm bg-white border border-slate-300 text-slate-900 rounded-lg focus:outline-none focus:border-amber-500"
                    >
                      <option value="nfce">NFC-e (Cupom Fiscal)</option>
                      <option value="nfe">NF-e (Nota Grande)</option>
                      <option value="nenhuma">Apenas recibo interno</option>
                    </select>
                  </div>

                  {exceedsRoleLimit && (
                    <div className="sm:col-span-2 p-2.5 rounded-lg bg-amber-50 border border-amber-300 text-xs space-y-1.5">
                      <p className="font-semibold text-amber-900">
                        Desconto de {discountCheck.percent}% excede o teto de{' '}
                        {ROLE_DISCOUNT_LIMITS[operatorRole]}% ({ROLE_LABELS[operatorRole]}).
                      </p>
                      <label className="inline-flex items-center gap-2 text-amber-900 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={managerDiscountOverride}
                          onChange={(e) => setManagerDiscountOverride(e.target.checked)}
                          className="accent-amber-600"
                        />
                        <span>Autorização do Gerente concedida (registrar na Auditoria)</span>
                      </label>
                    </div>
                  )}

                  {(paymentMethod === 'credito' ||
                    paymentMethod === 'crediario' ||
                    paymentMethod === 'link_pagamento' ||
                    paymentMethod === 'boleto') && (
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-medium text-slate-700 mb-1">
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
                        className="w-full px-2.5 py-2 text-sm font-mono bg-white border border-slate-300 text-slate-900 rounded-lg focus:outline-none focus:border-amber-500"
                      >
                        {[1, 2, 3, 4, 5, 6, 8, 10, 12].map((n) => (
                          <option key={n} value={n}>
                            {n}x de {formatBRL(finalTotal / n)}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {paymentMethod === 'dinheiro' && (
                    <div className="sm:col-span-2 grid grid-cols-2 gap-3 p-3 tech-inset border border-slate-200 rounded-lg">
                      <div>
                        <label className="block text-xs font-medium text-slate-700 mb-1">
                          Valor recebido (R$)
                        </label>
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          value={cashReceived}
                          onChange={(e) => setCashReceived(e.target.value)}
                          placeholder={finalTotal.toFixed(2)}
                          className="w-full px-2.5 py-1.5 text-sm font-mono bg-white border border-slate-300 text-slate-900 placeholder:text-slate-400 rounded-lg focus:outline-none focus:border-amber-500"
                        />
                      </div>
                      <div className="flex flex-col justify-center">
                        <span className="text-[11px] text-slate-500">Troco calculado</span>
                        <span className="font-mono text-base font-bold text-emerald-600 tabular-nums">
                          {formatBRL(trocoAmount)}
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                <div className="border-t border-slate-200 pt-3 space-y-1.5 text-sm">
                  <div className="flex justify-between text-slate-500">
                    <span>Subtotal</span>
                    <span className="font-mono tabular-nums text-slate-800">{formatBRL(subtotal)}</span>
                  </div>
                  {selectedSeller && (
                    <div className="flex justify-between text-xs text-slate-600">
                      <span>
                        Comissão {selectedSeller.name} ({commissionRate}%)
                      </span>
                      <span className="font-mono font-semibold text-amber-700 tabular-nums">
                        {formatBRL(commissionAmount)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between text-base font-bold text-[#090B0E]">
                    <span>Total a pagar</span>
                    <span className="font-mono text-[#090B0E] tabular-nums">{formatBRL(finalTotal)}</span>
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
              <div className="flex items-center gap-1 p-1 tech-surface border border-slate-200 rounded-lg">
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
                        ? 'bg-[#090B0E] text-[#FFD000] border border-[#090B0E] font-semibold'
                        : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50 border border-transparent'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1 p-1 tech-surface border border-slate-200 rounded-lg">
                <button
                  type="button"
                  onClick={() => setCommissionMode('faturamento')}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                    commissionMode === 'faturamento'
                      ? 'bg-[#090B0E] text-[#FFD000] font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Base: Faturamento
                </button>
                <button
                  type="button"
                  onClick={() => setCommissionMode('margem')}
                  className={`px-2.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                    commissionMode === 'margem'
                      ? 'bg-[#090B0E] text-[#FFD000] font-semibold'
                      : 'text-slate-600 hover:text-slate-900'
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
                className="px-3 py-2 text-xs bg-white border border-slate-300 text-slate-900 placeholder:text-slate-400 rounded-lg focus:outline-none focus:border-amber-500 w-52"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={handleExportCommissionsCSV}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 tech-surface border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap ideal-pill-pop"
              >
                <Download className="w-3.5 h-3.5 text-amber-600" />
                <span>Exportar CSV</span>
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 tech-surface border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer whitespace-nowrap ideal-pill-pop"
              >
                <Printer className="w-3.5 h-3.5 text-amber-600" />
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
            <div className="tech-surface ideal-card-pop border border-slate-200 rounded-xl p-4 space-y-1">
              <p className="text-xs text-slate-500">Faturamento no período</p>
              <p className="font-mono text-xl font-bold text-[#090B0E] tabular-nums">
                {formatBRL(commissionKPIs.totalSold)}
              </p>
              <p className="text-xs text-slate-500 font-mono tabular-nums">
                {commissionKPIs.totalCount} {commissionKPIs.totalCount === 1 ? 'venda válida' : 'vendas válidas'}
              </p>
            </div>

            <div className="tech-surface ideal-card-pop border border-slate-200 rounded-xl p-4 space-y-1">
              <p className="text-xs text-slate-500">
                Comissões ({commissionMode === 'faturamento' ? 's/ Faturamento' : 's/ Margem'})
              </p>
              <p className="font-mono text-xl font-bold text-amber-700 tabular-nums">
                {formatBRL(commissionKPIs.totalComm)}
              </p>
              <p className="text-xs text-slate-500 font-mono tabular-nums">
                {commissionKPIs.totalSold > 0
                  ? `${((commissionKPIs.totalComm / commissionKPIs.totalSold) * 100).toFixed(1)}% sobre vendas`
                  : '0,0% sobre vendas'}
              </p>
            </div>

            <div className="tech-surface ideal-card-pop border border-slate-200 rounded-xl p-4 space-y-1">
              <p className="text-xs text-slate-500">Ticket médio geral</p>
              <p className="font-mono text-xl font-bold text-[#090B0E] tabular-nums">
                {formatBRL(commissionKPIs.avgTicket)}
              </p>
              <p className="text-xs text-slate-500">Por atendimento concluído</p>
            </div>

            <div className="tech-surface ideal-card-pop border border-slate-200 rounded-xl p-4 space-y-1">
              <p className="text-xs text-slate-500">Equipe organizada</p>
              <p className="font-mono text-xl font-bold text-[#090B0E] tabular-nums">
                {commissionKPIs.activeCount} / {commissionKPIs.totalStaff}
              </p>
              <p className="text-xs text-slate-500 font-mono tabular-nums">
                Taxa média {commissionKPIs.avgRate.toFixed(1)}%
              </p>
            </div>
          </div>

          <div className="tech-surface border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-amber-600" />
                <h2 className="font-display text-sm font-semibold text-[#090B0E]">
                  Ranking de Funcionários e Cálculo de Comissões
                </h2>
              </div>
              <span className="text-xs text-slate-500">
                Clique em um funcionário para abrir o extrato de vendas
              </span>
            </div>

            {employeeCommissionRows.length === 0 ? (
              <div className="p-10 text-center space-y-3">
                <p className="text-sm text-slate-500">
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
                  <thead className="tech-thead border-b border-slate-200 text-xs text-slate-500">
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
                  <tbody className="divide-y divide-slate-200">
                    {employeeCommissionRows.map((row) => {
                      const isSelected = selectedEmployeeRow?.key === row.key;
                      return (
                        <tr
                          key={row.key}
                          onClick={() => setSelectedEmployeeKey(row.key)}
                          className={`cursor-pointer transition-colors ${
                            isSelected ? 'bg-amber-50/70' : 'hover:bg-slate-50'
                          }`}
                        >
                          <td className="px-4 py-3">
                            <p
                              className={`font-medium ${
                                row.active ? 'text-slate-900' : 'text-slate-400 line-through'
                              }`}
                            >
                              {row.name}
                            </p>
                            <p className="text-xs text-slate-500">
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
                                  className="w-16 px-2 py-1 text-right font-mono text-xs bg-white border border-slate-300 text-slate-900 rounded focus:outline-none focus:border-amber-500 tabular-nums"
                                />
                                <span className="text-xs font-mono text-slate-500">%</span>
                              </div>
                            ) : (
                              <span className="font-mono text-xs text-slate-400 tabular-nums">—</span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs text-slate-700 tabular-nums">
                            {row.salesCount}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs text-slate-900 tabular-nums">
                            {formatBRL(row.salesTotal)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs text-slate-500 tabular-nums">
                            {formatBRL(row.avgTicket)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs font-bold text-amber-700 tabular-nums">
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
                                className="text-xs font-semibold text-amber-700 hover:text-[#090B0E] cursor-pointer whitespace-nowrap"
                              >
                                Extrato
                              </button>
                              {row.member && (
                                <button
                                  type="button"
                                  onClick={() => openEditStaffModal(row.member!)}
                                  className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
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
            <div className="tech-surface border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div>
                  <h3 className="font-display text-base font-semibold text-[#090B0E]">
                    Extrato de Vendas — {selectedEmployeeRow.name}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {selectedEmployeeRow.roleLabel} · {selectedEmployeeRow.salesCount}{' '}
                    {selectedEmployeeRow.salesCount === 1 ? 'venda' : 'vendas'} · Vendido{' '}
                    <span className="font-mono font-semibold text-slate-900 tabular-nums">
                      {formatBRL(selectedEmployeeRow.salesTotal)}
                    </span>{' '}
                    · Comissão acumulada{' '}
                    <span className="font-mono text-amber-700 font-bold tabular-nums">
                      {formatBRL(selectedEmployeeRow.commissionTotal)}
                    </span>
                  </p>
                </div>
                {selectedEmployeeRow.member && (
                  <button
                    type="button"
                    onClick={() => openEditStaffModal(selectedEmployeeRow.member!)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer w-fit no-print whitespace-nowrap ideal-pill-pop"
                  >
                    <Pencil className="w-3.5 h-3.5 text-amber-600" />
                    <span>Configurar taxa / cargo</span>
                  </button>
                )}
              </div>

              {selectedEmployeeRow.sales.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500">
                  Nenhuma venda atribuída a {selectedEmployeeRow.name} no período selecionado.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="tech-thead border-b border-slate-200 text-xs text-slate-500">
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
                    <tbody className="divide-y divide-slate-200">
                      {selectedEmployeeRow.sales.map((sale) => (
                        <tr key={sale.id} className="hover:bg-slate-50">
                          <td className="px-4 py-2.5">
                            <p className="font-mono text-xs font-bold text-[#090B0E] tabular-nums">
                              {sale.saleNumber}
                            </p>
                            <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                              {formatDateTimeBR(getSaleDate(sale))}
                            </p>
                          </td>
                          <td className="px-4 py-2.5 max-w-xs">
                            <p className="text-sm font-medium text-slate-900">
                              {sale.customerName}
                            </p>
                            <p className="text-xs text-slate-500 truncate">{sale.itemsSummary}</p>
                          </td>
                          <td className="px-4 py-2.5 text-xs text-slate-600">
                            {PAYMENT_LABELS[sale.paymentMethod]}
                            {sale.installmentsCount > 1 ? ` (${sale.installmentsCount}x)` : ''}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono text-xs text-slate-900 tabular-nums">
                            {formatBRL(sale.totalAmount)}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono text-xs text-slate-500 tabular-nums">
                            {sale.commissionRate}%
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono text-xs font-bold text-amber-700 tabular-nums">
                            {formatBRL(computeSaleCommissionByMode(sale))}
                          </td>
                          <td className="px-4 py-2.5 text-right no-print">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setReceiptSale(sale)}
                                className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
                                title="Ver comprovante"
                              >
                                <Receipt className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleRefundSale(sale)}
                                className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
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
        <div className="tech-surface border border-slate-200 rounded-xl overflow-hidden ideal-pop">
          {scopedSales.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              Nenhuma venda registrada ainda.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="tech-thead border-b border-slate-200 text-xs text-slate-500">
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
                <tbody className="divide-y divide-slate-200">
                  {scopedSales.map((sale) => {
                    const isCancelled = sale.status === 'cancelado';
                    return (
                      <tr
                        key={sale.id}
                        className={isCancelled ? 'bg-rose-50/40 opacity-75' : 'hover:bg-slate-50'}
                      >
                        <td className="px-4 py-3 font-mono text-xs font-bold text-[#090B0E] tabular-nums">
                          <p>{sale.saleNumber}</p>
                          {isCancelled && (
                            <span className="text-[10px] font-sans font-semibold text-rose-600">
                              Estornada
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 max-w-xs">
                          <p className="font-medium text-slate-900">{sale.customerName}</p>
                          <p className="text-xs text-slate-500 truncate">{sale.itemsSummary}</p>
                        </td>
                        <td className="px-4 py-3 text-xs">
                          <p className="font-medium text-slate-700">{sale.sellerName || 'Balcão'}</p>
                          <p className="font-mono font-semibold text-amber-700 tabular-nums">
                            {sale.commissionRate}% · {formatBRL(sale.commissionAmount)}
                          </p>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600">
                          {PAYMENT_LABELS[sale.paymentMethod]}
                          {sale.installmentsCount > 1 ? ` (${sale.installmentsCount}x)` : ''}
                        </td>
                        <td className="px-4 py-3 text-xs">
                          {sale.fiscalStatus === 'emitida' ? (
                            <span className="font-mono font-medium text-emerald-700">
                              {sale.fiscalNumber || 'Emitida'}
                            </span>
                          ) : (
                            <span className="text-slate-500">
                              {FISCAL_STATUS_LABELS[sale.fiscalStatus]}
                            </span>
                          )}
                        </td>
                        <td
                          className={`px-4 py-3 text-right font-mono text-xs font-semibold tabular-nums ${
                            isCancelled ? 'line-through text-rose-600' : 'text-slate-900'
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
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-[#090B0E] border border-amber-400 bg-amber-50 rounded hover:bg-amber-100 cursor-pointer whitespace-nowrap"
                                >
                                  <FileCheck2 className="w-3.5 h-3.5 text-amber-700" />
                                  <span>NFC-e</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => emitFiscalDoc(sale, 'nfe')}
                                  className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                                >
                                  <span>NF-e</span>
                                </button>
                              </>
                            )}
                            {!isCancelled && (
                              <button
                                type="button"
                                onClick={() => handleRefundSale(sale)}
                                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded hover:bg-rose-100 cursor-pointer whitespace-nowrap"
                                title="Estornar venda / garantia"
                              >
                                <RotateCcw className="w-3 h-3" />
                                <span>Estornar</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setReceiptSale(sale)}
                              className="p-1 text-slate-400 hover:text-slate-700 cursor-pointer"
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
        <div className="tech-surface border border-slate-200 rounded-xl overflow-hidden ideal-pop">
          {scopedInstallments.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500">
              Nenhuma parcela de crediário ou carnê registrada.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="tech-thead border-b border-slate-200 text-xs text-slate-500">
                  <tr>
                    <th className="text-left font-medium px-4 py-2.5">Venda / Parcela</th>
                    <th className="text-left font-medium px-4 py-2.5">Cliente</th>
                    <th className="text-left font-medium px-4 py-2.5">Vencimento</th>
                    <th className="text-right font-medium px-4 py-2.5">Valor</th>
                    <th className="text-left font-medium px-4 py-2.5">Situação</th>
                    <th className="text-right font-medium px-4 py-2.5">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {scopedInstallments.map((inst) => {
                    const isOverdue = inst.status !== 'pago' && inst.dueDate < today;
                    return (
                      <tr key={inst.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3 font-mono text-xs font-bold text-[#090B0E] tabular-nums">
                          {inst.saleNumber} · {inst.installmentNumber}/{inst.totalInstallments}
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-medium text-slate-900">{inst.customerName}</p>
                          <p className="text-xs font-mono text-slate-500">{inst.customerPhone}</p>
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-600 tabular-nums">
                          {formatDateBR(inst.dueDate)}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-slate-900 tabular-nums">
                          {formatBRL(inst.amount)}
                        </td>
                        <td className="px-4 py-3 text-xs font-semibold">
                          {inst.status === 'pago' ? (
                            <span className="text-emerald-700">
                              Pago em {formatDateBR(inst.paidDate)}
                            </span>
                          ) : isOverdue ? (
                            <span className="text-rose-600">Vencida</span>
                          ) : (
                            <span className="text-amber-700">Em aberto</span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-2">
                            {inst.status !== 'pago' && inst.customerPhone && (
                              <a
                                href={buildWhatsAppHref(
                                  inst.customerPhone,
                                  `Olá, ${inst.customerName.split(' ')[0]}! Lembrete da parcela ${inst.installmentNumber}/${inst.totalInstallments} (${formatBRL(inst.amount)}) com vencimento em ${formatDateBR(inst.dueDate)} na ${shop.name}.`
                                )}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded hover:bg-emerald-100"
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

      {/* ABA 5: CONTAS A PAGAR */}
      {subTab === 'pagar' && (
        <div className="space-y-4 ideal-pop">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="tech-surface border border-slate-200 rounded-xl p-4 space-y-1">
              <p className="text-xs text-slate-500">Total a pagar em aberto</p>
              <p className="font-mono text-xl font-bold text-[#090B0E] tabular-nums">
                {formatBRL(payableSummary.openTotal)}
              </p>
              <p className="text-xs text-rose-600 font-medium">
                {payableSummary.overdueCount} vencida(s)
              </p>
            </div>
            <div className="tech-surface border border-slate-200 rounded-xl p-4 space-y-1">
              <p className="text-xs text-slate-500">Total pago acumulado</p>
              <p className="font-mono text-xl font-bold text-emerald-700 tabular-nums">
                {formatBRL(payableSummary.paidTotal)}
              </p>
              <p className="text-xs text-slate-500">Fornecedores, laboratórios e fixas</p>
            </div>
            <div className="tech-surface border border-slate-200 rounded-xl p-4 flex items-center justify-between">
              <div className="space-y-1">
                <p className="text-xs font-semibold text-[#090B0E]">Novo Compromisso</p>
                <p className="text-xs text-slate-500">Armações, blocos/lentes ou aluguel</p>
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

          <div className="flex items-center gap-1 p-1 tech-surface border border-slate-200 rounded-lg w-fit">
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
                    ? 'bg-[#090B0E] text-[#FFD000] font-semibold'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {st.label}
              </button>
            ))}
          </div>

          <div className="tech-surface border border-slate-200 rounded-xl overflow-hidden">
            {scopedPayables.length === 0 ? (
              <div className="p-10 text-center space-y-2 text-sm text-slate-500">
                <Wallet className="w-7 h-7 text-slate-400 mx-auto" />
                <p>Nenhuma conta a pagar cadastrada neste filtro.</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="tech-thead border-b border-slate-200 text-xs text-slate-500">
                    <tr>
                      <th className="text-left font-medium px-4 py-2.5">Descrição / Categoria</th>
                      <th className="text-left font-medium px-4 py-2.5">Fornecedor / Lab</th>
                      <th className="text-left font-medium px-4 py-2.5">Vencimento</th>
                      <th className="text-right font-medium px-4 py-2.5">Valor</th>
                      <th className="text-left font-medium px-4 py-2.5">Status</th>
                      <th className="text-right font-medium px-4 py-2.5">Ações</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {scopedPayables.map((bill) => {
                      const overdue = bill.status !== 'pago' && bill.dueDate < today;
                      return (
                        <tr key={bill.id} className="hover:bg-slate-50">
                          <td className="px-4 py-3">
                            <p className="font-medium text-slate-900">{bill.description}</p>
                            <p className="text-xs text-slate-500">
                              {PAYABLE_CATEGORY_LABELS[bill.category]}
                            </p>
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-700">{bill.supplierName}</td>
                          <td className="px-4 py-3 font-mono text-xs text-slate-700 tabular-nums">
                            {formatDateBR(bill.dueDate)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-[#090B0E] tabular-nums">
                            {formatBRL(bill.amount)}
                          </td>
                          <td className="px-4 py-3 text-xs font-semibold">
                            {bill.status === 'pago' ? (
                              <span className="text-emerald-700">
                                Pago {bill.paidDate ? `em ${formatDateBR(bill.paidDate)}` : ''}
                              </span>
                            ) : overdue ? (
                              <span className="text-rose-600">Vencida</span>
                            ) : (
                              <span className="text-amber-700">Em aberto</span>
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
                                className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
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
              <ShieldAlert className="w-4 h-4 text-amber-600" />
              <p className="text-xs text-slate-600">
                Rastreabilidade automática de alterações de preço, descontos acima do teto, cancelamentos de O.S. e estornos.
              </p>
            </div>
            <select
              value={auditFilterAction}
              onChange={(e) => setAuditFilterAction(e.target.value as 'all' | AuditActionType)}
              className="px-3 py-1.5 text-xs bg-white border border-slate-300 text-slate-900 rounded-lg focus:outline-none focus:border-amber-500"
            >
              <option value="all">Todos os eventos ({auditLogs.length})</option>
              {Object.entries(AUDIT_ACTION_LABELS).map(([k, label]) => (
                <option key={k} value={k}>
                  {label}
                </option>
              ))}
            </select>
          </div>

          <div className="tech-surface border border-slate-200 rounded-xl overflow-hidden">
            {scopedAuditLogs.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">
                Nenhum evento crítico registrado nesta loja até o momento.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="tech-thead border-b border-slate-200 text-xs text-slate-500">
                    <tr>
                      <th className="text-left font-medium px-4 py-2.5">Data / Hora</th>
                      <th className="text-left font-medium px-4 py-2.5">Evento</th>
                      <th className="text-left font-medium px-4 py-2.5">Operador</th>
                      <th className="text-left font-medium px-4 py-2.5">Alvo</th>
                      <th className="text-left font-medium px-4 py-2.5">Detalhes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {scopedAuditLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3 font-mono text-xs text-slate-500 whitespace-nowrap">
                          {log.createdAtISO}
                        </td>
                        <td className="px-4 py-3 text-xs font-semibold text-[#090B0E]">
                          {AUDIT_ACTION_LABELS[log.action] || log.action}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-700">
                          {log.actorName} ({log.actorRole})
                        </td>
                        <td className="px-4 py-3 text-xs font-mono text-[#090B0E]">
                          {log.targetType}: {log.targetLabel}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600">{log.details}</td>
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
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="tech-surface border border-slate-200 rounded-xl max-w-sm w-full p-6 space-y-4 shadow-2xl ideal-pop">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-[#090B0E]">Abertura de Caixa</h3>
              <button
                type="button"
                onClick={() => setShowOpenRegisterModal(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleOpenRegisterSubmit} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Fundo de troco inicial (R$) *
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  value={openingBalanceInput}
                  onChange={(e) => setOpeningBalanceInput(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 text-slate-900 rounded-lg focus:outline-none focus:border-amber-500"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowOpenRegisterModal(false)}
                  className="px-4 py-2 text-sm text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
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
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="tech-surface border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4 shadow-2xl ideal-pop">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-[#090B0E]">Fechamento de Caixa</h3>
              <button
                type="button"
                onClick={() => setShowCloseRegisterModal(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs space-y-1 font-mono tabular-nums">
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
              <div className="flex justify-between font-bold text-[#090B0E] border-t border-slate-200 pt-1">
                <span>Esperado em Dinheiro na Gaveta:</span>
                <span>
                  {formatBRL(openCashRegister.openingBalance + openCashRegister.cashSalesTotal)}
                </span>
              </div>
            </div>
            <form onSubmit={handleCloseRegisterSubmit} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Dinheiro conferido na gaveta (R$) *
                </label>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  value={countedBalanceInput}
                  onChange={(e) => setCountedBalanceInput(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 text-slate-900 rounded-lg focus:outline-none focus:border-amber-500"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Observações do fechamento
                </label>
                <input
                  type="text"
                  maxLength={400}
                  value={registerCloseNotes}
                  onChange={(e) => setRegisterCloseNotes(e.target.value)}
                  placeholder="Ex.: Sangria efetuada ou troco conferido"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 text-slate-900 rounded-lg focus:outline-none focus:border-amber-500"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCloseRegisterModal(false)}
                  className="px-4 py-2 text-sm text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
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
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="tech-surface border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4 shadow-2xl ideal-pop">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-[#090B0E]">Nova Conta a Pagar</h3>
              <button
                type="button"
                onClick={() => setShowPayableModal(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSavePayable} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Descrição *
                </label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={pDesc}
                  onChange={(e) => setPDesc(e.target.value)}
                  placeholder="Ex.: Fatura Laboratório Lentes / Aluguel"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 text-slate-900 rounded-lg focus:outline-none focus:border-amber-500"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Fornecedor / Lab *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={80}
                    value={pSupplier}
                    onChange={(e) => setPSupplier(e.target.value)}
                    placeholder="Ex.: Lab Hoya / Safilo"
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 text-slate-900 rounded-lg focus:outline-none focus:border-amber-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Categoria
                  </label>
                  <select
                    value={pCategory}
                    onChange={(e) => setPCategory(e.target.value as PayableCategory)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 text-slate-900 rounded-lg focus:outline-none focus:border-amber-500"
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
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Vencimento *
                  </label>
                  <input
                    type="date"
                    required
                    value={pDueDate}
                    onChange={(e) => setPDueDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 text-slate-900 rounded-lg focus:outline-none focus:border-amber-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Valor (R$) *
                  </label>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    required
                    value={pAmount}
                    onChange={(e) => setPAmount(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 text-slate-900 rounded-lg focus:outline-none focus:border-amber-500"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Observações
                </label>
                <input
                  type="text"
                  maxLength={300}
                  value={pNotes}
                  onChange={(e) => setPNotes(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 text-slate-900 rounded-lg focus:outline-none focus:border-amber-500"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowPayableModal(false)}
                  className="px-4 py-2 text-sm text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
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
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4 no-print">
          <div className="tech-surface tech-reticle border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4 shadow-2xl ideal-pop">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-[#090B0E]">
                {editingStaff ? 'Editar Funcionário e Comissão' : 'Novo Funcionário'}
              </h3>
              <button
                type="button"
                onClick={() => setShowStaffModal(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveStaff} className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nome do colaborador *
                </label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={sName}
                  onChange={(e) => setSName(e.target.value)}
                  placeholder="Ex.: Mariana Souza"
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 text-slate-900 placeholder:text-slate-400 rounded-lg focus:outline-none focus:border-amber-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Cargo / Função
                  </label>
                  <select
                    value={sRole}
                    onChange={(e) => setSRole(e.target.value as StaffRole)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 text-slate-900 rounded-lg focus:outline-none focus:border-amber-500"
                  >
                    {Object.entries(ROLE_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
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
                    className="w-full px-3 py-2 text-sm font-mono bg-white border border-slate-300 text-slate-900 rounded-lg focus:outline-none focus:border-amber-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Unidade
                </label>
                <select
                  value={sStoreId}
                  onChange={(e) => setSStoreId(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 text-slate-900 rounded-lg focus:outline-none focus:border-amber-500"
                >
                  {stores.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.name}
                    </option>
                  ))}
                </select>
              </div>

              <label className="flex items-center gap-2 pt-1 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={sActive}
                  onChange={(e) => setSActive(e.target.checked)}
                  className="rounded border-slate-300 bg-white accent-amber-600"
                />
                <span>Colaborador ativo no PDV</span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowStaffModal(false)}
                  className="px-4 py-2 text-sm text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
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
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="tech-surface tech-reticle border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4 shadow-2xl ideal-pop">
            <div className="flex items-center justify-between no-print">
              <h3 className="font-display text-lg font-bold text-[#090B0E]">
                Comprovante — {receiptSale.saleNumber}
              </h3>
              <button
                type="button"
                onClick={() => setReceiptSale(null)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="bg-white text-slate-900 border border-slate-300 rounded-lg p-4 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2 border-b border-slate-200 pb-2.5">
                <div className="flex items-center gap-2.5">
                  {!logoError ? (
                    <div className="w-11 h-11 rounded-lg bg-[#FFD000] border border-[#EAB308]/70 shrink-0 flex items-center justify-center overflow-hidden">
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
                      ? ` em ${receiptSale.installmentsCount}x`
                      : ''}
                  </p>
                </div>
                <QrCodeSvg
                  value={`IDEAL:${receiptSale.saleNumber}|TOT:${receiptSale.totalAmount.toFixed(2)}`}
                  size={64}
                />
              </div>
              <p className="font-mono font-bold text-sm text-slate-900 pt-2 border-t border-slate-200">
                Total: {formatBRL(receiptSale.totalAmount)}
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
                className="px-4 py-2 text-sm text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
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
        <div className="fixed inset-0 z-50 bg-[#090B0E]/60 backdrop-blur-md overflow-y-auto p-4 sm:p-6 lg:p-8 no-print">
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
