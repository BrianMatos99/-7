import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Clock,
  RefreshCw,
  ScanLine,
  Search,
  ShoppingCart,
  UserPlus,
} from 'lucide-react';
import {
  draftStorage,
  formatShortTimeFromISO,
  removeQueuedOperation,
} from '../lib/syncQueue';
import { getOpticalRepository } from '../repositories/localAndPostgresRepositories';
import type { SaveOrderTransactionInput } from '../repositories/opticalRepository';
import { useToast } from '../lib/toast';
import { OpticalRxDiagram } from './OpticalRxDiagram';
import { RxCompactGrid, RxEyeValues } from './RxStepperFields';
import { validateDiscountByRole, prescriptionSchema, serviceOrderBusinessSchema } from '../lib/validation';
import {
  AssemblyType,
  AuditActionType,
  CashRegisterSession,
  Customer,
  FiscalType,
  LENS_TYPE_LABELS,
  LensType,
  OS_STATUS_LABELS,
  PAYMENT_LABELS,
  PaymentMethod,
  Prescription,
  PrescriptionOrigin,
  Product,
  ROLE_DISCOUNT_LIMITS,
  Sale,
  ServiceOrder,
  ServiceOrderStatus,
  Shop,
  StaffMember,
  StoreUnit,
  addDaysISO,
  addDaysToISO,
  appendStageHistory,
  formatBRL,
  formatDateBR,
  getAvailableProductQty,
  isValidWhatsAppPhone,
  makeSafeId,
  nowTimeBR,
  todayISO,
} from '../types/optical';

export interface EmbeddedOrderDraft {
  frameDescription: string;
  lensDescription: string;
  frameProductId: string;
  isSolarNoRx: boolean;
  isCustomerFrame: boolean;
  hasContent: boolean;
}

export interface EmbeddedOrderCheckoutParams {
  mode: 'quote' | 'close_sale';
  osGrossSubtotal: number;
  discountAmount: number;
  depositAmount: number;
  chargeFullAmount: boolean;
  paymentMethod: PaymentMethod;
  installmentsCount: number;
  dueDate: string;
  status: ServiceOrderStatus;
  orderNotes: string;
  storeId: string;
  sellerId: string;
  commissionRate: number;
  fiscalType: FiscalType;
  managerDiscountOverride: boolean;
  extraCartItems: { id: string; productId?: string; name: string; price: number; qty: number }[];
  salesCount: number;
  existingSaleNumbers: string[];
  openCashRegister?: CashRegisterSession;
  onSaleCompleted?: (sale: Sale) => void;
  onQuoteCompleted?: (order: ServiceOrder) => void;
}

const TREATMENT_OPTIONS = [
  'Antirreflexo',
  'Fotossensível',
  'Filtro Azul',
  'Alto Índice',
] as const;

const DAMAGE_CHECKLIST_OPTIONS = [
  'Sem avarias aparentes',
  'Riscos prévios na armação',
  'Haste folgada / empenada',
  'Plaquetas / charneira desgastadas',
  'Acetato ressecado / microtrinca',
] as const;

interface Props {
  uid: string;
  shop: Shop;
  stores: StoreUnit[];
  staff: StaffMember[];
  activeStaff?: StaffMember;
  customers: Customer[];
  prescriptions: Prescription[];
  products: Product[];
  ordersCount: number;
  existingOrderNumbers?: string[];
  activeStoreId: string;
  initialCustomer?: Customer | null;
  initialPrescription?: Prescription | null;
  isHomeView?: boolean;
  embeddedInPOS?: boolean;
  externalCustomerId?: string;
  externalSellerId?: string;
  onExternalSellerChange?: (sellerId: string) => void;
  embeddedActionRef?: React.MutableRefObject<
    ((params: EmbeddedOrderCheckoutParams) => Promise<void>) | null
  >;
  onEmbeddedDraftChange?: (draft: EmbeddedOrderDraft) => void;
  onEmbeddedSuggestPrice?: (price: number) => void;
  onEmbeddedSavingChange?: (saving: boolean) => void;
  onCancel: () => void;
  onCreated: (order: ServiceOrder) => void;
  onSendCreatedToPOS?: (order: ServiceOrder) => void;
  onOpenPOS?: () => void;
  onLogAudit?: (params: {
    action: AuditActionType;
    targetType: string;
    targetLabel: string;
    details: string;
    storeId?: string;
  }) => Promise<void> | void;
}

export const NewOrderWorkbench: React.FC<Props> = ({
  uid,
  shop,
  stores,
  staff,
  activeStaff,
  customers,
  prescriptions,
  products,
  ordersCount,
  existingOrderNumbers = [],
  activeStoreId,
  initialCustomer,
  initialPrescription,
  isHomeView = false,
  embeddedInPOS = false,
  externalCustomerId,
  externalSellerId,
  onExternalSellerChange: _onExternalSellerChange,
  embeddedActionRef,
  onEmbeddedDraftChange,
  onEmbeddedSuggestPrice,
  onEmbeddedSavingChange,
  onCancel,
  onCreated,
  onSendCreatedToPOS,
  onOpenPOS,
  onLogAudit,
}) => {
  const { notify } = useToast();
  const activeOperator = activeStaff || staff[0];
  const [lastCreatedOrder, setLastCreatedOrder] = useState<ServiceOrder | null>(null);
  const sendToPOSAfterSaveRef = useRef(false);
  const submitLockRef = useRef(false);
  const userToggledCustomerModeRef = useRef(false);
  const hasAutoInitCustomerModeRef = useRef(false);
  const defaultStoreId =
    activeStoreId === 'all' ? stores[0]?.id || 'store_matriz' : activeStoreId;
  const sellers = staff.filter(
    (s) => s.active && (s.role === 'vendedor' || s.role === 'gerente')
  );
  const frames = products.filter(
    (p) => p.category === 'armacao_grau' || p.category === 'solar'
  );

  // Cliente
  const [customerMode, setCustomerMode] = useState<'existing' | 'quick'>(
    embeddedInPOS || initialCustomer || customers.length > 0 ? 'existing' : 'quick'
  );
  const [customerSearch, setCustomerSearch] = useState('');
  const [customerId, setCustomerId] = useState(
    externalCustomerId !== undefined
      ? externalCustomerId
      : initialCustomer?.id || customers[0]?.id || ''
  );
  const [qName, setQName] = useState('');
  const [qPhone, setQPhone] = useState('');
  const [qBirth, setQBirth] = useState('');
  const [qConvenio, setQConvenio] = useState('');
  const [inlinePhone, setInlinePhone] = useState('');
  const [inlineBirth, setInlineBirth] = useState('');

  // Receita Ótica (OD/OE) — obrigatória exceto Óculos Solar sem Grau (Regra Crítica #1)
  const [includePrescription, setIncludePrescription] = useState(true);
  const [isSolarNoRx, setIsSolarNoRx] = useState(false);
  const [selectedRxId, setSelectedRxId] = useState(initialPrescription?.id || 'new');
  const [origin, setOrigin] = useState<PrescriptionOrigin>(
    initialPrescription?.origin || 'otica_optometrista'
  );
  const [profName, setProfName] = useState(initialPrescription?.professionalName || '');
  const [profCrm, setProfCrm] = useState(initialPrescription?.professionalCrm || '');
  const [examDate, setExamDate] = useState(initialPrescription?.examDate || todayISO());
  const [lensType, setLensType] = useState<LensType>(
    initialPrescription?.lensType || 'visao_simples'
  );

  const [odEsf, setOdEsf] = useState(initialPrescription?.odEsf || '0,00');
  const [odCil, setOdCil] = useState(initialPrescription?.odCil || '0,00');
  const [odEixo, setOdEixo] = useState(initialPrescription?.odEixo || '');
  const [odAdd, setOdAdd] = useState(initialPrescription?.odAdd || '');
  const [odDnp, setOdDnp] = useState(initialPrescription?.odDnp || '');
  const [odAltura, setOdAltura] = useState(initialPrescription?.odAltura || '');

  const [oeEsf, setOeEsf] = useState(initialPrescription?.oeEsf || '0,00');
  const [oeCil, setOeCil] = useState(initialPrescription?.oeCil || '0,00');
  const [oeEixo, setOeEixo] = useState(initialPrescription?.oeEixo || '');
  const [oeAdd, setOeAdd] = useState(initialPrescription?.oeAdd || '');
  const [oeDnp, setOeDnp] = useState(initialPrescription?.oeDnp || '');
  const [oeAltura, setOeAltura] = useState(initialPrescription?.oeAltura || '');

  const [extraDetails, setExtraDetails] = useState(
    initialPrescription?.notes || ''
  );
  const [prisma, setPrisma] = useState(initialPrescription?.prisma || '');
  const [medidaAro, setMedidaAro] = useState(initialPrescription?.medidaAro || '');

  // Armação, Lente, Montagem e Valores
  const [storeId, setStoreId] = useState(defaultStoreId);
  const [sellerId, setSellerId] = useState(
    externalSellerId !== undefined ? externalSellerId : sellers[0]?.id || ''
  );
  const [isCustomerFrame, setIsCustomerFrame] = useState(false);
  const [selectedDamageFlags, setSelectedDamageFlags] = useState<string[]>([]);
  const [damageNotes, setDamageNotes] = useState('');
  const [frameProductId, setFrameProductId] = useState('');
  const [frameBarcodeInput, setFrameBarcodeInput] = useState('');
  const [frameDescription, setFrameDescription] = useState('');
  const [lensDescription, setLensDescription] = useState('');
  const [selectedTreatments, setSelectedTreatments] = useState<string[]>(['Antirreflexo']);
  const [extraTreatment, setExtraTreatment] = useState('');
  const [assemblyType, setAssemblyType] = useState<AssemblyType>('montagem_propria');
  const [labName, setLabName] = useState('Oficina Própria');
  const [labOrderCode, setLabOrderCode] = useState('');
  const [dueDate, setDueDate] = useState(addDaysISO(4));
  const [status, setStatus] = useState<ServiceOrderStatus>('orcamento');
  const [totalAmount, setTotalAmount] = useState('0');
  const [discountAmount, setDiscountAmount] = useState('0');
  const [managerOverride, setManagerOverride] = useState(false);
  const [depositAmount, setDepositAmount] = useState('0');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('pix');
  const [installmentsCount, setInstallmentsCount] = useState(1);
  const [orderNotes, setOrderNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [failedStage, setFailedStage] = useState('');
  const [lastQueuedOpId, setLastQueuedOpId] = useState<string | null>(null);
  const [retryingQueued, setRetryingQueued] = useState(false);
  const [keptInQueueBanner, setKeptInQueueBanner] = useState(false);
  const lastEmbeddedParamsRef = useRef<EmbeddedOrderCheckoutParams | undefined>(undefined);

  const draftScopeKey = `os:${shop.id}:${embeddedInPOS ? 'pos' : 'standalone'}`;
  const [lastDraftSavedAt, setLastDraftSavedAt] = useState('');
  const [restoredDraftAt, setRestoredDraftAt] = useState('');
  const draftLoadedRef = useRef(false);

  // Opções secundárias recolhidas para manter a tela limpa
  const [showAdvancedRx, setShowAdvancedRx] = useState(false);
  const [showLabDetails, setShowLabDetails] = useState(false);
  const [showOrderExtras, setShowOrderExtras] = useState(false);

  const filteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    const digits = q.replace(/\D/g, '');
    return customers.filter((c) => {
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        (c.cpf || '').toLowerCase().includes(q) ||
        (digits.length >= 2 &&
          ((c.cpf || '').replace(/\D/g, '').includes(digits) ||
            c.phone.replace(/\D/g, '').includes(digits)))
      );
    });
  }, [customers, customerSearch]);

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === customerId) || null,
    [customers, customerId]
  );

  const customerRxList = useMemo(
    () => prescriptions.filter((p) => p.customerId === customerId),
    [prescriptions, customerId]
  );

  const selectedSeller = staff.find((s) => s.id === sellerId);
  const selectedFrameProduct = products.find((p) => p.id === frameProductId);
  const totalNum = Math.max(0, Number(totalAmount) || 0);
  const discountNum = Math.max(0, Number(discountAmount) || 0);
  const netTotalNum = Math.max(0, totalNum - discountNum);
  const depositNum = Math.max(0, Number(depositAmount) || 0);
  const balanceNum = Math.max(0, netTotalNum - depositNum);
  const financedBase = depositNum > 0 ? balanceNum : netTotalNum;
  const computedExpiryISO = addDaysToISO(examDate, 365);

  useEffect(() => {
    setStoreId(defaultStoreId);
  }, [defaultStoreId]);

  useEffect(() => {
    if (embeddedInPOS && externalSellerId !== undefined) {
      setSellerId(externalSellerId);
    }
  }, [embeddedInPOS, externalSellerId]);

  useEffect(() => {
    if (!embeddedInPOS && externalSellerId === undefined && !sellerId && sellers.length > 0) {
      setSellerId(sellers[0].id);
    }
  }, [embeddedInPOS, externalSellerId, sellerId, sellers]);

  useEffect(() => {
    if (embeddedInPOS && externalCustomerId !== undefined) {
      hasAutoInitCustomerModeRef.current = true;
      setCustomerMode('existing');
      setCustomerId(externalCustomerId);
      setSelectedRxId('new');
      return;
    }
    if (initialCustomer) {
      hasAutoInitCustomerModeRef.current = true;
      setCustomerMode('existing');
      setCustomerId(initialCustomer.id);
    }
  }, [embeddedInPOS, externalCustomerId, initialCustomer]);

  useEffect(() => {
    if (embeddedInPOS && externalCustomerId !== undefined) return;
    if (customers.length === 0) return;

    if (
      !userToggledCustomerModeRef.current &&
      !hasAutoInitCustomerModeRef.current &&
      customerMode === 'quick' &&
      !qName.trim() &&
      !qPhone.trim() &&
      !qBirth.trim()
    ) {
      hasAutoInitCustomerModeRef.current = true;
      setCustomerMode('existing');
      if (!customerId) {
        setCustomerId(customers[0].id);
      }
      return;
    }

    hasAutoInitCustomerModeRef.current = true;
    if (customerMode === 'existing' && !customerId) {
      setCustomerId(customers[0].id);
    }
  }, [embeddedInPOS, externalCustomerId, customers, customerMode, customerId, qName, qPhone, qBirth]);

  useEffect(() => {
    if (selectedCustomer) {
      setInlinePhone(selectedCustomer.phone || '');
      setInlineBirth(selectedCustomer.birthDate || '');
    } else {
      setInlinePhone('');
      setInlineBirth('');
    }
  }, [selectedCustomer]);

  useEffect(() => {
    if (initialPrescription) {
      setSelectedRxId(initialPrescription.id);
    }
  }, [initialPrescription]);

  // Restauração automática de rascunho local da O.S.
  useEffect(() => {
    if (draftLoadedRef.current || initialCustomer || initialPrescription) return;
    draftLoadedRef.current = true;
    const saved = draftStorage.load<Record<string, unknown>>(draftScopeKey);
    if (!saved || !saved.data) return;
    const d = saved.data;
    const hasMeaningful = Boolean(
      (typeof d.frameDescription === 'string' && d.frameDescription.trim()) ||
        (typeof d.lensDescription === 'string' && d.lensDescription.trim()) ||
        (typeof d.qName === 'string' && d.qName.trim()) ||
        (typeof d.orderNotes === 'string' && d.orderNotes.trim()) ||
        (typeof d.totalAmount === 'string' && Number(d.totalAmount) > 0)
    );
    if (!hasMeaningful) return;

    if (d.customerMode === 'existing' || d.customerMode === 'quick') {
      userToggledCustomerModeRef.current = true;
      setCustomerMode(d.customerMode);
    }
    if (typeof d.qName === 'string') setQName(d.qName);
    if (typeof d.qPhone === 'string') setQPhone(d.qPhone);
    if (typeof d.qBirth === 'string') setQBirth(d.qBirth);
    if (typeof d.qConvenio === 'string') setQConvenio(d.qConvenio);
    if (typeof d.isSolarNoRx === 'boolean') setIsSolarNoRx(d.isSolarNoRx);
    if (typeof d.odEsf === 'string') setOdEsf(d.odEsf);
    if (typeof d.odCil === 'string') setOdCil(d.odCil);
    if (typeof d.odEixo === 'string') setOdEixo(d.odEixo);
    if (typeof d.odAdd === 'string') setOdAdd(d.odAdd);
    if (typeof d.odDnp === 'string') setOdDnp(d.odDnp);
    if (typeof d.odAltura === 'string') setOdAltura(d.odAltura);
    if (typeof d.oeEsf === 'string') setOeEsf(d.oeEsf);
    if (typeof d.oeCil === 'string') setOeCil(d.oeCil);
    if (typeof d.oeEixo === 'string') setOeEixo(d.oeEixo);
    if (typeof d.oeAdd === 'string') setOeAdd(d.oeAdd);
    if (typeof d.oeDnp === 'string') setOeDnp(d.oeDnp);
    if (typeof d.oeAltura === 'string') setOeAltura(d.oeAltura);
    if (typeof d.extraDetails === 'string') setExtraDetails(d.extraDetails);
    if (typeof d.isCustomerFrame === 'boolean') setIsCustomerFrame(d.isCustomerFrame);
    if (Array.isArray(d.selectedDamageFlags)) {
      setSelectedDamageFlags(d.selectedDamageFlags.filter((x): x is string => typeof x === 'string'));
    }
    if (typeof d.damageNotes === 'string') setDamageNotes(d.damageNotes);
    if (typeof d.frameProductId === 'string') setFrameProductId(d.frameProductId);
    if (typeof d.frameDescription === 'string') setFrameDescription(d.frameDescription);
    if (typeof d.lensDescription === 'string') setLensDescription(d.lensDescription);
    if (Array.isArray(d.selectedTreatments)) {
      setSelectedTreatments(d.selectedTreatments.filter((x): x is string => typeof x === 'string'));
    }
    if (typeof d.totalAmount === 'string') setTotalAmount(d.totalAmount);
    if (typeof d.discountAmount === 'string') setDiscountAmount(d.discountAmount);
    if (typeof d.depositAmount === 'string') setDepositAmount(d.depositAmount);
    if (typeof d.orderNotes === 'string') setOrderNotes(d.orderNotes);
    const shortTime = formatShortTimeFromISO(saved.savedAtISO);
    setRestoredDraftAt(shortTime);
    setLastDraftSavedAt(shortTime);
  }, [draftScopeKey, initialCustomer, initialPrescription]);

  // Auto-save debounced (~400ms) para nunca perder dados digitados
  useEffect(() => {
    const hasMeaningful = Boolean(
      frameDescription.trim() ||
        lensDescription.trim() ||
        qName.trim() ||
        orderNotes.trim() ||
        Number(totalAmount) > 0
    );
    if (!hasMeaningful) return;
    const timer = window.setTimeout(() => {
      const iso = draftStorage.save(draftScopeKey, {
        customerMode,
        qName,
        qPhone,
        qBirth,
        qConvenio,
        isSolarNoRx,
        odEsf,
        odCil,
        odEixo,
        odAdd,
        odDnp,
        odAltura,
        oeEsf,
        oeCil,
        oeEixo,
        oeAdd,
        oeDnp,
        oeAltura,
        extraDetails,
        isCustomerFrame,
        selectedDamageFlags,
        damageNotes,
        frameProductId,
        frameDescription,
        lensDescription,
        selectedTreatments,
        totalAmount,
        discountAmount,
        depositAmount,
        orderNotes,
      });
      setLastDraftSavedAt(formatShortTimeFromISO(iso));
    }, 400);
    return () => window.clearTimeout(timer);
  }, [
    draftScopeKey,
    customerMode,
    qName,
    qPhone,
    qBirth,
    qConvenio,
    isSolarNoRx,
    odEsf,
    odCil,
    odEixo,
    odAdd,
    odDnp,
    odAltura,
    oeEsf,
    oeCil,
    oeEixo,
    oeAdd,
    oeDnp,
    oeAltura,
    extraDetails,
    isCustomerFrame,
    selectedDamageFlags,
    damageNotes,
    frameProductId,
    frameDescription,
    lensDescription,
    selectedTreatments,
    totalAmount,
    discountAmount,
    depositAmount,
    orderNotes,
  ]);

  const operatorRole = activeOperator?.role || selectedSeller?.role || 'vendedor';
  const discountCheck = validateDiscountByRole({
    subtotal: totalNum,
    discountAmount: discountNum,
    role: operatorRole,
    managerAuthorized: managerOverride,
  });

  const combinedTreatments = [...selectedTreatments, extraTreatment.trim()]
    .filter(Boolean)
    .join(', ')
    .slice(0, 120);

  const combinedDamageChecklist = [...selectedDamageFlags, damageNotes.trim()]
    .filter(Boolean)
    .join(' · ')
    .slice(0, 300);

  const toggleTreatment = (label: string) => {
    setSelectedTreatments((prev) =>
      prev.includes(label) ? prev.filter((item) => item !== label) : [...prev, label]
    );
  };

  const toggleDamageFlag = (flag: string) => {
    setSelectedDamageFlags((prev) =>
      prev.includes(flag) ? prev.filter((item) => item !== flag) : [...prev, flag]
    );
  };

  const applyExistingRx = (rxId: string) => {
    setSelectedRxId(rxId);
    if (rxId === 'new') return;
    const rx = prescriptions.find((p) => p.id === rxId);
    if (!rx) return;
    setOrigin(rx.origin);
    setProfName(rx.professionalName || '');
    setProfCrm(rx.professionalCrm || '');
    setExamDate(rx.examDate);
    setLensType(rx.lensType);
    setOdEsf(rx.odEsf);
    setOdCil(rx.odCil);
    setOdEixo(rx.odEixo || '');
    setOdAdd(rx.odAdd || '');
    setOdDnp(rx.odDnp || '');
    setOdAltura(rx.odAltura || '');
    setOeEsf(rx.oeEsf);
    setOeCil(rx.oeCil);
    setOeEixo(rx.oeEixo || '');
    setOeAdd(rx.oeAdd || '');
    setOeDnp(rx.oeDnp || '');
    setOeAltura(rx.oeAltura || '');
    setPrisma(rx.prisma || '');
    setMedidaAro(rx.medidaAro || '');
    setExtraDetails(rx.notes || '');
  };

  const copyOdToOe = () => {
    setOeEsf(odEsf);
    setOeCil(odCil);
    setOeEixo(odEixo);
    setOeAdd(odAdd);
    setOeDnp(odDnp);
    setOeAltura(odAltura);
  };

  useEffect(() => {
    onEmbeddedSavingChange?.(saving);
  }, [saving, onEmbeddedSavingChange]);

  useEffect(() => {
    onEmbeddedDraftChange?.({
      frameDescription: frameDescription.trim(),
      lensDescription: lensDescription.trim(),
      frameProductId,
      isSolarNoRx,
      isCustomerFrame,
      hasContent: Boolean(
        frameDescription.trim() || lensDescription.trim() || frameProductId || isCustomerFrame
      ),
    });
  }, [
    frameDescription,
    lensDescription,
    frameProductId,
    isSolarNoRx,
    isCustomerFrame,
    onEmbeddedDraftChange,
  ]);

  const handleSelectFrame = (pid: string) => {
    setFrameProductId(pid);
    if (pid) {
      setIsCustomerFrame(false);
    }
    const prod = products.find((p) => p.id === pid);
    if (prod) {
      setFrameDescription(`${prod.name}${prod.brand ? ` (${prod.brand})` : ''}`);
      if (totalNum === 0) {
        setTotalAmount(String(prod.salePrice));
      }
      onEmbeddedSuggestPrice?.(prod.salePrice);
    }
  };

  const handleBarcodeFrameLookup = () => {
    const code = frameBarcodeInput.trim().toLowerCase();
    if (!code) return;
    const match = products.find(
      (p) =>
        p.barcode.trim().toLowerCase() === code ||
        p.sku.trim().toLowerCase() === code
    );
    if (!match) {
      notify(
        `Nenhuma armação/produto encontrado para "${frameBarcodeInput.trim()}".`,
        'error'
      );
      return;
    }
    const available = getAvailableProductQty(match);
    if (match.category !== 'servico' && available <= 0) {
      notify(
        `Atenção: "${match.name}" está sem saldo disponível (${match.reservedQty || 0} reservada(s)).`,
        'error'
      );
    } else {
      notify(`Armação selecionada: ${match.name} (${match.sku}) · Disp.: ${available}`);
    }
    handleSelectFrame(match.id);
    setFrameBarcodeInput('');
  };

  const handleOdChange = (field: keyof RxEyeValues, val: string) => {
    if (field === 'esf') setOdEsf(val);
    if (field === 'cil') setOdCil(val);
    if (field === 'eixo') setOdEixo(val);
    if (field === 'add') setOdAdd(val);
    if (field === 'dnp') setOdDnp(val);
    if (field === 'altura') setOdAltura(val);
  };

  const handleOeChange = (field: keyof RxEyeValues, val: string) => {
    if (field === 'esf') setOeEsf(val);
    if (field === 'cil') setOeCil(val);
    if (field === 'eixo') setOeEixo(val);
    if (field === 'add') setOeAdd(val);
    if (field === 'dnp') setOeDnp(val);
    if (field === 'altura') setOeAltura(val);
  };

  const failValidation = (msg: string) => {
    setError(msg);
    notify(msg, 'error');
  };

  const executeOrderAction = async (embeddedParams?: EmbeddedOrderCheckoutParams) => {
    if (submitLockRef.current) return;
    setError('');

    const isCloseSale = embeddedParams?.mode === 'close_sale';
    const effectiveStoreId = (
      embeddedParams?.storeId ||
      (storeId && storeId !== 'all' ? storeId : stores[0]?.id || 'store_matriz')
    ).slice(0, 128);
    const effectiveSellerId = embeddedParams ? embeddedParams.sellerId : sellerId;
    const effectiveSeller = staff.find((s) => s.id === effectiveSellerId);
    const effectiveOperatorRole =
      effectiveSeller?.role || activeOperator?.role || 'vendedor';

    const effectiveGrossOs = embeddedParams
      ? Math.max(0, embeddedParams.osGrossSubtotal)
      : totalNum;
    const extraCartItems = embeddedParams?.extraCartItems || [];
    const extraSubtotal = extraCartItems.reduce((acc, i) => acc + i.price * i.qty, 0);
    const combinedGross = effectiveGrossOs + extraSubtotal;

    const effectiveDiscountTotal = embeddedParams
      ? Math.min(combinedGross, Math.max(0, embeddedParams.discountAmount))
      : discountNum;
    const effectiveManagerOverride = embeddedParams
      ? embeddedParams.managerDiscountOverride
      : managerOverride;

    const effectiveDiscountCheck = validateDiscountByRole({
      subtotal: combinedGross,
      discountAmount: effectiveDiscountTotal,
      role: effectiveOperatorRole,
      managerAuthorized: effectiveManagerOverride,
    });

    const osDiscountShare =
      embeddedParams && combinedGross > 0 && effectiveGrossOs > 0
        ? extraSubtotal === 0
          ? effectiveDiscountTotal
          : Number(((effectiveDiscountTotal * effectiveGrossOs) / combinedGross).toFixed(2))
        : effectiveDiscountTotal;

    const effectiveOsNetTotal = Math.max(0, effectiveGrossOs - osDiscountShare);
    const combinedNetTotal = Math.max(0, combinedGross - effectiveDiscountTotal);
    const extraNetTotal = Math.max(0, combinedNetTotal - effectiveOsNetTotal);

    const rawDeposit = embeddedParams ? Math.max(0, embeddedParams.depositAmount) : depositNum;
    const effectiveDeposit = Math.min(effectiveOsNetTotal, rawDeposit);
    const effectivePaymentMethod = embeddedParams
      ? embeddedParams.paymentMethod
      : paymentMethod;
    const effectiveInstallmentsCount = embeddedParams
      ? embeddedParams.installmentsCount
      : installmentsCount;
    const effectiveDueDate = (embeddedParams ? embeddedParams.dueDate : dueDate).slice(0, 12);
    const effectiveStatus = embeddedParams ? embeddedParams.status : status;
    const effectiveOrderNotes = (embeddedParams ? embeddedParams.orderNotes : orderNotes)
      .trim()
      .slice(0, 400);

    let resolvedCustomerId = customerId.slice(0, 128);
    let resolvedCustomerName = '';
    let resolvedCustomerPhone = '';
    let existingCustomerObj: Customer | undefined;
    let existingCustomerNeedsUpdate = false;
    let existingCustomerFinalBirth = '';

    if (customerMode === 'quick') {
      if (!qName.trim()) {
        failValidation('Informe o nome completo do cliente.');
        return;
      }
      if (!isValidWhatsAppPhone(qPhone)) {
        failValidation('Informe um WhatsApp válido com DDD (mínimo 10 dígitos).');
        return;
      }
      if (!qBirth.trim()) {
        failValidation(
          'A data de nascimento do cliente é obrigatória (para alertas de aniversário).'
        );
        return;
      }
      resolvedCustomerId = makeSafeId('cust').slice(0, 128);
      resolvedCustomerName = qName.trim().slice(0, 100);
      resolvedCustomerPhone = qPhone.trim().slice(0, 24);
    } else {
      const found = customers.find((c) => c.id === customerId);
      if (!found) {
        failValidation(
          embeddedInPOS
            ? 'Selecione ou cadastre um cliente no bloco "1 · Cliente" acima.'
            : 'Selecione um cliente ou cadastre um novo.'
        );
        return;
      }
      existingCustomerObj = found;
      const finalPhone = (inlinePhone || found.phone || '').trim();
      const finalBirth = (inlineBirth || found.birthDate || '').trim();
      if (!isValidWhatsAppPhone(finalPhone) || !finalBirth) {
        failValidation(
          `Complete WhatsApp com DDD e data de nascimento de "${found.name}" para salvar a O.S.`
        );
        return;
      }
      existingCustomerNeedsUpdate =
        finalPhone !== (found.phone || '').trim() ||
        finalBirth !== (found.birthDate || '').trim();
      existingCustomerFinalBirth = finalBirth;
      resolvedCustomerId = found.id.slice(0, 128);
      resolvedCustomerName = (found.name || 'Cliente').trim().slice(0, 100) || 'Cliente';
      resolvedCustomerPhone = finalPhone.slice(0, 24);
    }

    let hasValidRx = false;
    const matchedSavedRx =
      selectedRxId !== 'new'
        ? prescriptions.find((p) => p.id === selectedRxId)
        : undefined;

    if (!isSolarNoRx) {
      if (matchedSavedRx) {
        hasValidRx = true;
      } else {
        const parsedRx = prescriptionSchema.safeParse({
          examDate,
          odEsf,
          odCil,
          odEixo,
          oeEsf,
          oeCil,
          oeEixo,
        });
        if (!parsedRx.success) {
          setIncludePrescription(true);
          failValidation(parsedRx.error.issues[0]?.message || 'Verifique os campos da receita.');
          return;
        }
        hasValidRx = true;
      }
    }

    const businessCheck = serviceOrderBusinessSchema.safeParse({
      frameDescription: frameDescription.trim(),
      lensDescription: lensDescription.trim(),
      totalAmount: effectiveOsNetTotal,
      depositAmount: effectiveDeposit,
      isSolarNoRx,
      hasValidPrescription: hasValidRx,
      isCustomerFrame,
      frameDamageChecklist: combinedDamageChecklist,
    });

    if (!businessCheck.success) {
      failValidation(
        businessCheck.error.issues[0]?.message || 'Revise os campos obrigatórios da O.S.'
      );
      return;
    }

    if (effectiveDiscountTotal > combinedGross && combinedGross > 0) {
      failValidation('O desconto não pode ser maior que o valor total.');
      return;
    }

    if (!effectiveDiscountCheck.ok) {
      failValidation(
        effectiveDiscountCheck.reason || 'Desconto acima do limite permitido para este perfil.'
      );
      return;
    }

    if (
      !isCustomerFrame &&
      selectedFrameProduct &&
      selectedFrameProduct.category !== 'servico' &&
      getAvailableProductQty(selectedFrameProduct) <= 0
    ) {
      failValidation(
        `A armação "${selectedFrameProduct.name}" não possui saldo disponível (Disponível: ${getAvailableProductQty(selectedFrameProduct)} un.).`
      );
      return;
    }

    const isPartialDepositSale =
      isCloseSale &&
      effectiveDeposit > 0 &&
      effectiveDeposit < effectiveOsNetTotal &&
      !embeddedParams?.chargeFullAmount;
    const amountChargedNow = isPartialDepositSale
      ? Number((effectiveDeposit + extraNetTotal).toFixed(2))
      : combinedNetTotal;

    if (isCloseSale && amountChargedNow <= 0) {
      failValidation('Informe o valor da O.S. (ou adicione itens) para fechar a venda no Caixa.');
      return;
    }

    submitLockRef.current = true;
    setSaving(true);
    setFailedStage('');
    setKeptInQueueBanner(false);
    lastEmbeddedParamsRef.current = embeddedParams;

    try {
      let resolvedRxId = matchedSavedRx ? matchedSavedRx.id.slice(0, 128) : '';
      let createdNewRxForExisting = false;
      const shouldPersistRx =
        !isSolarNoRx && includePrescription && (!matchedSavedRx || customerMode === 'quick');
      if (shouldPersistRx) {
        resolvedRxId = makeSafeId('rx').slice(0, 128);
        createdNewRxForExisting = customerMode === 'existing';
      }

      const osId = makeSafeId('os');
      const maxOsNumber = existingOrderNumbers.reduce(
        (max, num) => Math.max(max, parseInt(num.replace(/\D/g, ''), 10) || 0),
        1001 + ordersCount
      );
      const orderNumber = `OS-${maxOsNumber + 1}`.slice(0, 24);

      const shouldReserveFrame =
        !isCloseSale &&
        !isCustomerFrame &&
        Boolean(selectedFrameProduct) &&
        selectedFrameProduct!.category !== 'servico';

      const supportsInstallments =
        effectivePaymentMethod === 'credito' ||
        effectivePaymentMethod === 'crediario' ||
        effectivePaymentMethod === 'link_pagamento' ||
        effectivePaymentMethod === 'boleto';
      const normalizedInstallments = supportsInstallments
        ? Math.max(1, Math.min(36, Math.round(effectiveInstallmentsCount) || 1))
        : 1;

      const resolvedOsStatus: ServiceOrderStatus = isCloseSale
        ? 'montagem'
        : effectiveStatus === 'aprovado'
          ? 'aprovado'
          : 'orcamento';

      let saleId = '';
      let saleNumber = '';
      let salePayloadInput: SaveOrderTransactionInput['sale'];

      if (isCloseSale && embeddedParams) {
        saleId = makeSafeId('sale');
        const maxSaleNum = embeddedParams.existingSaleNumbers.reduce(
          (max, num) => Math.max(max, parseInt(num.replace(/\D/g, ''), 10) || 0),
          2091 + embeddedParams.salesCount
        );
        saleNumber = `VD-${maxSaleNum + 1}`.slice(0, 24);
        const commRate = Math.max(0, Math.min(100, Number(embeddedParams.commissionRate) || 0));
        const commAmount = Number(((amountChargedNow * commRate) / 100).toFixed(2));
        const osItemDesc = `${orderNumber} · ${frameDescription.trim()} + ${lensDescription.trim()}`;
        const itemsSummary = [
          osItemDesc,
          ...extraCartItems.map((i) => `${i.qty}x ${i.name}`),
        ]
          .join(' · ')
          .slice(0, 400);

        const productSnapshots: NonNullable<SaveOrderTransactionInput['sale']>['productSnapshots'] = {};
        const addProdSnap = (prod: Product) => {
          productSnapshots[prod.id] = {
            id: prod.id,
            ownerId: prod.ownerId,
            barcode: prod.barcode,
            sku: prod.sku,
            name: prod.name,
            category: prod.category,
            storeId: prod.storeId,
            stockQty: prod.stockQty,
            reservedQty: prod.reservedQty,
            hasTimestamps: Boolean(prod.createdAt && prod.updatedAt),
          };
        };
        for (const item of extraCartItems) {
          if (!item.productId) continue;
          const prod = products.find((p) => p.id === item.productId);
          if (prod && prod.category !== 'servico') addProdSnap(prod);
        }
        if (!isCustomerFrame && selectedFrameProduct && selectedFrameProduct.category !== 'servico') {
          addProdSnap(selectedFrameProduct);
        }

        const instDueDates: string[] = [];
        const instAmounts: number[] = [];
        if (effectivePaymentMethod === 'crediario' || effectivePaymentMethod === 'boleto') {
          const instCount = Math.min(12, normalizedInstallments);
          const baseAmt = Number((amountChargedNow / instCount).toFixed(2));
          for (let idx = 1; idx <= instCount; idx++) {
            instDueDates.push(addDaysISO(idx * 30));
            instAmounts.push(
              idx === instCount
                ? Number((amountChargedNow - baseAmt * (instCount - 1)).toFixed(2))
                : baseAmt
            );
          }
        }

        salePayloadInput = {
          saleId,
          saleNumber,
          commissionRate: commRate,
          commissionAmount: commAmount,
          amountChargedNow,
          discountTotal: effectiveDiscountTotal,
          fiscalType: embeddedParams.fiscalType,
          itemsSummary,
          extraCartItems,
          productSnapshots,
          ...(embeddedParams.openCashRegister
            ? {
                openCashRegister: {
                  id: embeddedParams.openCashRegister.id,
                  cashSalesTotal: embeddedParams.openCashRegister.cashSalesTotal,
                  pixCardTotal: embeddedParams.openCashRegister.pixCardTotal,
                },
              }
            : {}),
          installmentDueDates: instDueDates,
          installmentAmounts: instAmounts,
        };
      }

      const stageHistory = appendStageHistory(undefined, {
        stage: resolvedOsStatus,
        at: `${todayISO()} ${nowTimeBR()}`,
        by: effectiveSeller?.name || activeOperator?.name || 'Balcão',
        ...(isCloseSale ? { note: `Fechamento PDV (${saleNumber})` } : {}),
      });

      const txInput: SaveOrderTransactionInput = {
        uid,
        shopId: shop.id,
        storeId: effectiveStoreId,
        actorName: effectiveSeller?.name || activeOperator?.name || 'Balcão',
        actorRole: effectiveOperatorRole,
        mode: embeddedParams?.mode || 'standalone',
        isCloseSale,
        customerMode,
        customerId: resolvedCustomerId,
        customerName: resolvedCustomerName,
        customerPhone: resolvedCustomerPhone,
        customerBirthDate: qBirth.slice(0, 12),
        customerConvenio: qConvenio.trim().slice(0, 60),
        existingCustomerNeedsUpdate: Boolean(
          customerMode === 'existing' && existingCustomerObj && existingCustomerNeedsUpdate
        ),
        existingCustomerFinalBirth: existingCustomerFinalBirth.slice(0, 12),
        isSolarNoRx,
        includePrescription,
        matchedSavedRxId: matchedSavedRx?.id.slice(0, 128),
        createdNewRxForExisting,
        ...(shouldPersistRx
          ? {
              prescriptionData: {
                rxId: resolvedRxId,
                origin,
                professionalName: profName.trim().slice(0, 80),
                professionalCrm: profCrm.trim().slice(0, 30),
                examDate: examDate.slice(0, 12),
                expiryDate: addDaysToISO(examDate, 365).slice(0, 12),
                lensType,
                odEsf: odEsf.trim().slice(0, 12) || '0,00',
                odCil: odCil.trim().slice(0, 12) || '0,00',
                odEixo: odEixo.trim().slice(0, 8),
                odAdd: odAdd.trim().slice(0, 12),
                odDnp: odDnp.trim().slice(0, 12),
                odAltura: odAltura.trim().slice(0, 12),
                oeEsf: oeEsf.trim().slice(0, 12) || '0,00',
                oeCil: oeCil.trim().slice(0, 12) || '0,00',
                oeEixo: oeEixo.trim().slice(0, 8),
                oeAdd: oeAdd.trim().slice(0, 12),
                oeDnp: oeDnp.trim().slice(0, 12),
                oeAltura: oeAltura.trim().slice(0, 12),
                prisma: prisma.trim().slice(0, 24),
                medidaAro: medidaAro.trim().slice(0, 24),
                notes: extraDetails.trim().slice(0, 400),
              },
            }
          : {}),
        orderId: osId,
        orderNumber,
        isCustomerFrame,
        frameDamageChecklist: isCustomerFrame ? combinedDamageChecklist : '',
        sellerId: (effectiveSeller?.id || '').slice(0, 128),
        sellerName: (effectiveSeller?.name || '').slice(0, 80),
        frameDescription: frameDescription.trim().slice(0, 120),
        frameProductId: isCustomerFrame ? '' : frameProductId.slice(0, 128),
        shouldReserveFrame,
        ...(selectedFrameProduct
          ? {
              frameProductSnapshot: {
                id: selectedFrameProduct.id,
                ownerId: selectedFrameProduct.ownerId,
                barcode: selectedFrameProduct.barcode,
                sku: selectedFrameProduct.sku,
                name: selectedFrameProduct.name,
                category: selectedFrameProduct.category,
                storeId: selectedFrameProduct.storeId,
                costPrice: selectedFrameProduct.costPrice,
                salePrice: selectedFrameProduct.salePrice,
                stockQty: selectedFrameProduct.stockQty,
                reservedQty: selectedFrameProduct.reservedQty,
                minStock: selectedFrameProduct.minStock,
                hasTimestamps: Boolean(
                  selectedFrameProduct.createdAt && selectedFrameProduct.updatedAt
                ),
              },
            }
          : {}),
        lensDescription: lensDescription.trim().slice(0, 160),
        treatments: combinedTreatments || 'Sem tratamento',
        assemblyType,
        labName: labName.trim().slice(0, 80),
        labOrderCode: labOrderCode.trim().slice(0, 40),
        dueDate: effectiveDueDate,
        initialStatus: effectiveStatus,
        resolvedOsStatus,
        stageHistory,
        osNetTotal: effectiveOsNetTotal,
        osDiscountShare,
        discountPercent: Number(
          Math.min(100, Math.max(0, effectiveDiscountCheck.percent || 0)).toFixed(2)
        ),
        depositAmount: isCloseSale
          ? isPartialDepositSale
            ? effectiveDeposit
            : effectiveOsNetTotal
          : effectiveDeposit,
        paymentMethod: effectivePaymentMethod,
        installmentsCount: normalizedInstallments,
        notes: effectiveOrderNotes,
        ...(salePayloadInput ? { sale: salePayloadInput } : {}),
      };

      const res = await getOpticalRepository().saveOrderTransaction(txInput, {
        operationLabel: isCloseSale
          ? `Venda ${saleNumber} + ${orderNumber} (${resolvedCustomerName})`
          : `${orderNumber} (${resolvedCustomerName})`,
      });

      if (!res.ok || !res.data) {
        sendToPOSAfterSaveRef.current = false;
        const msg = res.errorMessage || 'Falha ao salvar a O.S. no banco de dados.';
        setError(msg);
        setFailedStage(res.failedStage || '');
        if (res.queuedOperation) {
          setLastQueuedOpId(res.queuedOperation.id);
        }
        notify(msg, 'error');
        return;
      }

      if (lastQueuedOpId) {
        removeQueuedOperation(lastQueuedOpId);
        setLastQueuedOpId(null);
      }
      draftStorage.clear(draftScopeKey);
      setRestoredDraftAt('');
      setLastDraftSavedAt('');

      if (
        effectiveManagerOverride &&
        effectiveDiscountCheck.percent > effectiveDiscountCheck.maxAllowedPercent
      ) {
        await onLogAudit?.({
          action: 'desconto_acima_limite',
          targetType: isCloseSale ? 'sale' : 'serviceOrder',
          targetLabel: isCloseSale ? `${saleNumber} (${orderNumber})` : orderNumber,
          details: `Desconto de ${effectiveDiscountCheck.percent.toFixed(1)}% (${formatBRL(effectiveDiscountTotal)}) liberado acima do teto de ${effectiveDiscountCheck.maxAllowedPercent}% (${effectiveOperatorRole}) para ${resolvedCustomerName}.`,
          storeId: effectiveStoreId,
        });
      }

      const createdOrder = res.data.order;
      const createdSaleObj = res.data.sale;

      const resetOrderFormFields = () => {
        setFrameProductId('');
        setIsCustomerFrame(false);
        setSelectedDamageFlags([]);
        setDamageNotes('');
        setFrameDescription('');
        setLensDescription('');
        setLabOrderCode('');
        setTotalAmount('0');
        setDiscountAmount('0');
        setManagerOverride(false);
        setDepositAmount('0');
        setPaymentMethod('pix');
        setInstallmentsCount(1);
        setOrderNotes('');
        setStatus('orcamento');
      };

      if (isCloseSale && createdSaleObj) {
        notify(
          `Venda ${saleNumber} (${orderNumber}) fechada no Caixa — ${formatBRL(amountChargedNow)}!`
        );
        resetOrderFormFields();
        embeddedParams?.onSaleCompleted?.(createdSaleObj);
        onCreated(createdOrder);
        return;
      }

      notify(
        shouldReserveFrame
          ? `${orderNumber} salva como orçamento com reserva da armação!`
          : `${orderNumber} salva para ${resolvedCustomerName}!`
      );

      if (embeddedParams) {
        resetOrderFormFields();
        embeddedParams.onQuoteCompleted?.(createdOrder);
        onCreated(createdOrder);
        return;
      }

      if (sendToPOSAfterSaveRef.current && onSendCreatedToPOS) {
        sendToPOSAfterSaveRef.current = false;
        if (embeddedInPOS) {
          resetOrderFormFields();
        }
        onSendCreatedToPOS(createdOrder);
        return;
      }
      sendToPOSAfterSaveRef.current = false;
      if (isHomeView || embeddedInPOS) {
        setLastCreatedOrder(createdOrder);
        resetOrderFormFields();
        if (!embeddedInPOS && typeof window !== 'undefined') {
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }
      }
      onCreated(createdOrder);
    } finally {
      submitLockRef.current = false;
      setSaving(false);
    }
  };

  useEffect(() => {
    if (embeddedActionRef) {
      embeddedActionRef.current = (params: EmbeddedOrderCheckoutParams) =>
        executeOrderAction(params);
    }
    return () => {
      if (embeddedActionRef) {
        embeddedActionRef.current = null;
      }
    };
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await executeOrderAction();
  };

  const inputClass =
    'w-full px-3 py-2 text-sm bg-[#050506] text-slate-100 border border-[#D4AF37]/25 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]';

  return (
    <form
      noValidate
      onSubmit={handleSubmit}
      className={`${embeddedInPOS ? 'w-full' : 'max-w-5xl mx-auto'} space-y-5 ideal-pop`}
    >
      {/* Cabeçalho minimalista */}
      {!embeddedInPOS && (
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            {!isHomeView && (
              <button
                type="button"
                onClick={onCancel}
                className="p-2 rounded-lg tech-surface border border-[#D4AF37]/25 text-slate-300 hover:text-[#F5C451] hover:border-[#F5C451]/60 cursor-pointer"
                aria-label="Voltar para lista de OS"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
            )}
            <h1 className="font-display text-lg sm:text-xl font-bold uppercase tracking-wide text-white truncate">
              {isHomeView ? 'Vendas / Novo Orçamento & OS' : 'Nova Ordem de Serviço'}
            </h1>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {isHomeView && onOpenPOS && (
              <button
                type="button"
                onClick={onOpenPOS}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 tech-surface hover:text-white border border-[#D4AF37]/25 rounded-lg hover:border-[#F5C451]/60 cursor-pointer whitespace-nowrap"
              >
                <ShoppingCart className="w-3.5 h-3.5 text-[#F5C451]" />
                <span>Abrir Caixa</span>
              </button>
            )}
          </div>
        </div>
      )}

      {lastCreatedOrder && (
        <div className="bg-emerald-500/12 border border-emerald-500/35 rounded-lg px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs ideal-pop">
          <p className="text-emerald-300">
            <strong className="font-mono text-white">{lastCreatedOrder.orderNumber}</strong> salva —{' '}
            {lastCreatedOrder.customerName} ({formatBRL(lastCreatedOrder.totalAmount)})
          </p>
          <div className="flex items-center gap-3">
            {onSendCreatedToPOS && (
              <button
                type="button"
                onClick={() => onSendCreatedToPOS(lastCreatedOrder)}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#F5C451] hover:underline cursor-pointer whitespace-nowrap"
              >
                <span>Receber no Caixa</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={onCancel}
              className="text-xs text-slate-300 hover:text-white cursor-pointer whitespace-nowrap"
            >
              Ver pedidos
            </button>
          </div>
        </div>
      )}

      {(restoredDraftAt || lastDraftSavedAt) && (
        <div className="px-3.5 py-2 rounded-lg tech-inset border border-[#D4AF37]/20 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 text-slate-300 font-mono tabular-nums">
            <Clock className="w-3.5 h-3.5 text-[#F5C451] shrink-0" />
            <span>
              {restoredDraftAt
                ? `Rascunho restaurado · ${restoredDraftAt}`
                : `Rascunho salvo · ${lastDraftSavedAt}`}
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              draftStorage.clear(draftScopeKey);
              setRestoredDraftAt('');
              setLastDraftSavedAt('');
              setFrameProductId('');
              setIsCustomerFrame(false);
              setSelectedDamageFlags([]);
              setDamageNotes('');
              setFrameDescription('');
              setLensDescription('');
              setTotalAmount('0');
              setDiscountAmount('0');
              setDepositAmount('0');
              setOrderNotes('');
            }}
            className="text-xs text-slate-400 hover:text-rose-300 cursor-pointer"
          >
            Descartar rascunho
          </button>
        </div>
      )}

      {keptInQueueBanner && (
        <div className="px-3.5 py-2 rounded-lg bg-amber-500/12 border border-amber-500/35 text-xs text-amber-200 flex items-center justify-between gap-2">
          <span>
            Pedido preservado na fila local de sincronização. Reenvie na Área do Gerente quando a conexão estiver estável.
          </span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="bg-rose-500/12 border border-rose-500/35 text-rose-200 text-xs sm:text-sm rounded-lg px-4 py-3 space-y-2"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="space-y-1">
              <p className="font-semibold">{error}</p>
              {failedStage && (
                <p className="font-mono text-[11px] text-amber-300">
                  Etapa da falha: {failedStage}
                </p>
              )}
            </div>
          </div>

          {lastQueuedOpId && (
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                disabled={retryingQueued || saving}
                onClick={async () => {
                  setRetryingQueued(true);
                  try {
                    const res = await getOpticalRepository().retryQueuedOperation(lastQueuedOpId);
                    if (res.ok) {
                      setLastQueuedOpId(null);
                      setError('');
                      setFailedStage('');
                      draftStorage.clear(draftScopeKey);
                      setRestoredDraftAt('');
                      setLastDraftSavedAt('');
                      notify('Operação sincronizada com sucesso!');
                    } else {
                      setError(res.errorMessage || 'Ainda não foi possível sincronizar.');
                      setFailedStage(res.failedStage || failedStage);
                    }
                  } finally {
                    setRetryingQueued(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#F5C451]/18 hover:bg-[#F5C451]/28 text-[#FFF1A8] border border-[#D4AF37]/45 rounded-lg text-xs font-semibold cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${retryingQueued ? 'animate-spin' : ''}`} />
                <span>{retryingQueued ? 'Reenviando...' : 'Tentar novamente'}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setKeptInQueueBanner(true);
                }}
                className="px-3 py-1.5 bg-white/[0.05] hover:bg-white/[0.1] text-slate-200 border border-white/15 rounded-lg text-xs cursor-pointer"
              >
                Manter na fila para depois
              </button>
            </div>
          )}
        </div>
      )}

      <div className={embeddedInPOS ? 'space-y-4' : 'grid grid-cols-1 lg:grid-cols-12 gap-6 items-start'}>
        {/* Coluna Esquerda: Cliente (somente standalone), Produto/Lente e Grau opcional */}
        <div
          className={`${
            embeddedInPOS ? '' : 'lg:col-span-8'
          } tech-surface border border-[#D4AF37]/20 rounded-xl divide-y divide-white/10`}
        >
          {embeddedInPOS ? (
            !selectedCustomer ? (
              <div className="px-4 py-3 bg-[#F5C451]/10 border-b border-[#F5C451]/30 rounded-t-xl flex items-center gap-2 text-xs text-amber-200">
                <AlertTriangle className="w-4 h-4 text-[#F5C451] shrink-0" />
                <span>
                  Selecione ou cadastre um cliente no bloco <strong className="text-white">1 · Cliente</strong> acima para lançar a O.S.
                </span>
              </div>
            ) : !selectedCustomer.birthDate || !isValidWhatsAppPhone(selectedCustomer.phone) ? (
              <div className="p-4 bg-[#F5C451]/10 space-y-2.5 text-xs text-slate-200 rounded-t-xl">
                <div className="flex items-center gap-2 font-medium text-[#F5C451]">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Complete os dados obrigatórios de {selectedCustomer.name} para salvar a O.S.:
                  </span>
                </div>
                <div className="grid sm:grid-cols-2 gap-2">
                  {!isValidWhatsAppPhone(selectedCustomer.phone) && (
                    <input
                      type="text"
                      maxLength={24}
                      value={inlinePhone}
                      onChange={(e) => setInlinePhone(e.target.value)}
                      placeholder="WhatsApp com DDD *"
                      aria-label="Completar WhatsApp do cliente"
                      className={`${inputClass} font-mono`}
                    />
                  )}
                  {!selectedCustomer.birthDate && (
                    <input
                      type="date"
                      value={inlineBirth}
                      onChange={(e) => setInlineBirth(e.target.value)}
                      aria-label="Completar data de nascimento do cliente"
                      className={inputClass}
                    />
                  )}
                </div>
              </div>
            ) : null
          ) : (
            /* 1. Cliente (modo standalone) */
            <section className="p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-white">Cliente</h2>
                <div className="inline-flex items-center gap-1 p-0.5 tech-inset border border-[#D4AF37]/20 rounded-lg">
                <button
                  type="button"
                  onClick={() => {
                    userToggledCustomerModeRef.current = true;
                    setCustomerMode('existing');
                  }}
                  className={`px-2.5 py-1 text-xs rounded-md cursor-pointer ${
                    customerMode === 'existing'
                      ? 'tech-nav-active font-semibold'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Cadastrado
                </button>
                <button
                  type="button"
                  onClick={() => {
                    userToggledCustomerModeRef.current = true;
                    const term = customerSearch.trim();
                    if (term) {
                      const digits = term.replace(/\D/g, '');
                      if (
                        digits.length >= 8 &&
                        digits.length === term.replace(/[\s()+-]/g, '').length &&
                        !qPhone.trim()
                      ) {
                        setQPhone(term);
                      } else if (!qName.trim() && !/^\d+$/.test(term)) {
                        setQName(term);
                      }
                    }
                    setCustomerMode('quick');
                  }}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs rounded-md cursor-pointer ${
                    customerMode === 'quick'
                      ? 'tech-nav-active font-semibold'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <UserPlus className="w-3 h-3" />
                  <span>Novo</span>
                </button>
              </div>
            </div>

            {customerMode === 'existing' ? (
              <div className="space-y-2.5">
                <div className="grid sm:grid-cols-12 gap-2.5">
                  <div className="sm:col-span-4">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={customerSearch}
                        onChange={(e) => {
                          const val = e.target.value;
                          setCustomerSearch(val);
                          const q = val.trim().toLowerCase();
                          if (q) {
                            const firstMatch = customers.find(
                              (c) =>
                                c.name.toLowerCase().includes(q) ||
                                (c.cpf || '').toLowerCase().includes(q) ||
                                c.phone.toLowerCase().includes(q)
                            );
                            if (firstMatch) {
                              setCustomerId(firstMatch.id);
                              setSelectedRxId('new');
                            }
                          }
                        }}
                        placeholder="Buscar nome ou CPF..."
                        aria-label="Buscar cliente por nome, CPF ou WhatsApp"
                        className={`${inputClass} pl-8`}
                      />
                    </div>
                  </div>
                  <div className="sm:col-span-5">
                    <select
                      value={customerId}
                      onChange={(e) => {
                        setCustomerId(e.target.value);
                        setSelectedRxId('new');
                      }}
                      aria-label="Selecionar cliente"
                      className={inputClass}
                    >
                      <option value="">Selecionar cliente ({filteredCustomers.length})...</option>
                      {filteredCustomers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} · {c.phone}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-3">
                    <select
                      value={sellerId}
                      onChange={(e) => setSellerId(e.target.value)}
                      aria-label="Vendedor"
                      className={inputClass}
                    >
                      <option value="">Balcão</option>
                      {sellers.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {filteredCustomers.length === 0 && customerSearch.trim() && (
                  <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-[#F5C451]/10 border border-[#F5C451]/30 text-xs text-slate-200">
                    <span>
                      Nenhum cliente encontrado para{' '}
                      <strong className="text-white">&ldquo;{customerSearch.trim()}&rdquo;</strong>.
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        userToggledCustomerModeRef.current = true;
                        const term = customerSearch.trim();
                        const digits = term.replace(/\D/g, '');
                        if (
                          digits.length >= 8 &&
                          digits.length === term.replace(/[\s()+-]/g, '').length
                        ) {
                          setQPhone(term);
                        } else {
                          setQName(term);
                        }
                        setCustomerMode('quick');
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md tech-btn-gold text-xs font-semibold cursor-pointer whitespace-nowrap"
                    >
                      <UserPlus className="w-3 h-3" />
                      <span>Cadastrar &ldquo;{customerSearch.trim()}&rdquo;</span>
                    </button>
                  </div>
                )}

                {selectedCustomer &&
                  (!selectedCustomer.birthDate ||
                    !isValidWhatsAppPhone(selectedCustomer.phone)) && (
                    <div className="p-3 rounded-lg bg-[#F5C451]/10 border border-[#F5C451]/35 space-y-2.5 text-xs text-slate-200">
                      <div className="flex items-center gap-2 font-medium text-[#F5C451]">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          Complete os dados obrigatórios de {selectedCustomer.name} abaixo para salvar a O.S.:
                        </span>
                      </div>
                      <div className="grid sm:grid-cols-2 gap-2">
                        {!isValidWhatsAppPhone(selectedCustomer.phone) && (
                          <input
                            type="text"
                            maxLength={24}
                            value={inlinePhone}
                            onChange={(e) => setInlinePhone(e.target.value)}
                            placeholder="WhatsApp com DDD *"
                            aria-label="Completar WhatsApp do cliente"
                            className={`${inputClass} font-mono`}
                          />
                        )}
                        {!selectedCustomer.birthDate && (
                          <input
                            type="date"
                            value={inlineBirth}
                            onChange={(e) => setInlineBirth(e.target.value)}
                            aria-label="Completar data de nascimento do cliente"
                            className={inputClass}
                          />
                        )}
                      </div>
                    </div>
                  )}
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="grid sm:grid-cols-12 gap-2.5 items-end">
                  <div className="sm:col-span-5">
                    <label className="block text-[11px] font-medium text-slate-400 mb-1">
                      Nome completo *
                    </label>
                    <input
                      required
                      maxLength={100}
                      value={qName}
                      onChange={(e) => setQName(e.target.value)}
                      placeholder="Nome completo *"
                      aria-label="Nome completo do cliente"
                      className={inputClass}
                    />
                  </div>
                  <div className="sm:col-span-4">
                    <label className="block text-[11px] font-medium text-slate-400 mb-1">
                      WhatsApp com DDD *
                    </label>
                    <input
                      required
                      maxLength={24}
                      value={qPhone}
                      onChange={(e) => setQPhone(e.target.value)}
                      placeholder="(11) 99999-0000"
                      aria-label="WhatsApp do cliente"
                      className={`${inputClass} font-mono`}
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-[11px] font-medium text-slate-400 mb-1">
                      Data de nascimento *
                    </label>
                    <input
                      type="date"
                      required
                      value={qBirth}
                      onChange={(e) => setQBirth(e.target.value)}
                      aria-label="Data de nascimento"
                      title="Data de nascimento *"
                      className={inputClass}
                    />
                  </div>
                </div>
                <div className="grid sm:grid-cols-2 gap-2.5">
                  <select
                    value={sellerId}
                    onChange={(e) => setSellerId(e.target.value)}
                    aria-label="Vendedor"
                    className={inputClass}
                  >
                    <option value="">Sem vendedor (Balcão)</option>
                    {sellers.map((s) => (
                      <option key={s.id} value={s.id}>
                        Vendedor: {s.name}
                      </option>
                    ))}
                  </select>
                  <input
                    maxLength={60}
                    value={qConvenio}
                    onChange={(e) => setQConvenio(e.target.value)}
                    placeholder="Convênio (opcional)"
                    aria-label="Convênio"
                    className={inputClass}
                  />
                </div>
              </div>
            )}
            </section>
          )}

          {/* 2. Óculos (Armação e Lente) */}
          <section className="p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-white">Armação e Lente</h2>
              <div className="inline-flex items-center gap-1 p-0.5 tech-inset border border-[#D4AF37]/20 rounded-lg">
                <button
                  type="button"
                  onClick={() => setIsCustomerFrame(false)}
                  className={`px-2.5 py-1 text-xs rounded-md cursor-pointer ${
                    !isCustomerFrame
                      ? 'tech-nav-active font-semibold'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Armação do Estoque
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsCustomerFrame(true);
                    setFrameProductId('');
                    if (!frameDescription.trim()) {
                      setFrameDescription('Armação Própria do Cliente');
                    }
                  }}
                  className={`px-2.5 py-1 text-xs rounded-md cursor-pointer ${
                    isCustomerFrame
                      ? 'tech-nav-active font-semibold'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Armação do Cliente
                </button>
              </div>
            </div>

            {!isCustomerFrame ? (
              <>
                <div className="grid sm:grid-cols-2 gap-2.5">
                  <div className="flex gap-1.5">
                    <div className="relative flex-1">
                      <ScanLine className="w-3.5 h-3.5 text-[#F5C451] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={frameBarcodeInput}
                        onChange={(e) => setFrameBarcodeInput(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleBarcodeFrameLookup();
                          }
                        }}
                        placeholder="Código de barras ou SKU + Enter"
                        aria-label="Código de barras ou SKU da armação"
                        className={`${inputClass} pl-8 font-mono`}
                      />
                    </div>
                    <button
                      type="button"
                      onClick={handleBarcodeFrameLookup}
                      className="px-3 py-2 text-xs font-semibold tech-btn-gold rounded-lg cursor-pointer shrink-0"
                    >
                      Bip
                    </button>
                  </div>

                  <select
                    value={frameProductId}
                    onChange={(e) => handleSelectFrame(e.target.value)}
                    aria-label="Armação do estoque"
                    className={inputClass}
                  >
                    <option value="">Escolher do estoque (reserva automática)...</option>
                    {frames.map((f) => {
                      const avail = getAvailableProductQty(f);
                      return (
                        <option key={f.id} value={f.id}>
                          {f.sku} · {f.name} ({formatBRL(f.salePrice)} · Disp. {avail}
                          {(f.reservedQty || 0) > 0 ? ` / Res. ${f.reservedQty}` : ''})
                        </option>
                      );
                    })}
                  </select>
                </div>

                {selectedFrameProduct &&
                  selectedFrameProduct.category !== 'servico' &&
                  getAvailableProductQty(selectedFrameProduct) <= 0 && (
                    <p className="text-[11px] text-rose-400 font-medium">
                      Atenção: armação sem saldo disponível para reserva ({selectedFrameProduct.reservedQty || 0} reservada(s)).
                    </p>
                  )}
              </>
            ) : (
              <div className="p-3.5 rounded-lg bg-[#F5C451]/10 border border-[#F5C451]/35 space-y-2.5 ideal-pop">
                <p className="text-xs font-semibold text-[#F5C451]">
                  Checklist obrigatório de avarias pré-existentes (Armação do Cliente)
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {DAMAGE_CHECKLIST_OPTIONS.map((opt) => {
                    const active = selectedDamageFlags.includes(opt);
                    return (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => toggleDamageFlag(opt)}
                        className={`px-2.5 py-1 text-[11px] rounded-md border cursor-pointer ${
                          active
                            ? 'tech-nav-active border-[#EAB308] font-semibold'
                            : 'bg-[#050506] text-slate-300 border-[#D4AF37]/25 hover:border-[#F5C451]/50'
                        }`}
                      >
                        {opt}
                      </button>
                    );
                  })}
                </div>
                <input
                  maxLength={140}
                  value={damageNotes}
                  onChange={(e) => setDamageNotes(e.target.value)}
                  placeholder="Detalhe riscos, charneira ou termo de responsabilidade da peça..."
                  className={inputClass}
                />
              </div>
            )}

            <div className="grid sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs text-slate-300 mb-1">
                  Armação / Produto *
                </label>
                <input
                  required
                  maxLength={120}
                  list="ideal-frame-presets"
                  value={frameDescription}
                  onChange={(e) => setFrameDescription(e.target.value)}
                  placeholder="Ex.: Armação Acetato ou Própria"
                  className={inputClass}
                />
                <datalist id="ideal-frame-presets">
                  <option value="Armação Própria do Cliente" />
                  <option value="Armação Acetato" />
                  <option value="Armação Metal / Titânio" />
                  <option value="Óculos Solar" />
                  <option value="Conserto / Ajuste" />
                </datalist>
              </div>

              <div>
                <label className="block text-xs text-slate-300 mb-1">
                  Lente / Serviço *
                </label>
                <input
                  required
                  maxLength={160}
                  list="ideal-lens-presets"
                  value={lensDescription}
                  onChange={(e) => setLensDescription(e.target.value)}
                  placeholder="Ex.: Visão Simples 1.56 ou Solar"
                  className={inputClass}
                />
                <datalist id="ideal-lens-presets">
                  <option value="Visão Simples 1.56" />
                  <option value="Visão Simples Fina 1.67" />
                  <option value="Multifocal Digital" />
                  <option value="Bifocal" />
                  <option value="Solar sem Grau" />
                  <option value="Solar c/ Grau" />
                  <option value="Lente de Contato" />
                  <option value="Solda / Troca de Plaqueta" />
                </datalist>
              </div>
            </div>

            {/* Tratamentos da lente */}
            <div className="space-y-2 pt-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-300">Tratamentos da Lente:</span>
                <button
                  type="button"
                  onClick={() => setShowLabDetails((v) => !v)}
                  className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-[#F5C451] cursor-pointer"
                >
                  {showLabDetails ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                  <span>
                    Montagem ({assemblyType === 'montagem_propria' ? 'Oficina própria' : labName || 'Lab externo'})
                  </span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {TREATMENT_OPTIONS.map((t) => {
                  const active = selectedTreatments.includes(t);
                  return (
                    <button
                      key={t}
                      type="button"
                      onClick={() => toggleTreatment(t)}
                      className={`px-2.5 py-1 text-xs rounded-md border cursor-pointer ${
                        active
                          ? 'tech-nav-active border-[#EAB308] font-semibold'
                          : 'bg-[#050506] text-slate-300 border-[#D4AF37]/25 hover:border-white/30'
                      }`}
                    >
                      {t}
                    </button>
                  );
                })}
                <input
                  maxLength={50}
                  value={extraTreatment}
                  onChange={(e) => setExtraTreatment(e.target.value)}
                  placeholder="Outro tratamento..."
                  className="px-2.5 py-1 text-xs bg-[#050506] text-slate-100 border border-[#D4AF37]/25 placeholder:text-slate-500 rounded-md focus:outline-none focus:border-[#F5C451] min-w-[140px]"
                />
              </div>
            </div>

            {showLabDetails && (
              <div className="space-y-3 pt-2 border-t border-[#D4AF37]/20 ideal-pop">
                <div className="grid sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-xs text-slate-300 mb-1">Montagem</label>
                    <select
                      value={assemblyType}
                      onChange={(e) => {
                        const val = e.target.value as AssemblyType;
                        setAssemblyType(val);
                        if (val === 'montagem_propria') setLabName('Oficina Própria');
                      }}
                      className={inputClass}
                    >
                      <option value="montagem_propria">Oficina própria</option>
                      <option value="lab_externo">Laboratório externo</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs text-slate-300 mb-1">Laboratório</label>
                    <input
                      maxLength={80}
                      value={labName}
                      onChange={(e) => setLabName(e.target.value)}
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-300 mb-1">Código Lab</label>
                    <input
                      maxLength={40}
                      value={labOrderCode}
                      onChange={(e) => setLabOrderCode(e.target.value)}
                      className={`${inputClass} font-mono`}
                    />
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* 3. Receita / Grau (Obrigatória p/ Grau; dispensada em Óculos Solar sem Grau) */}
          <section className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-white">
                  Receita / Grau (OD e OE)
                </h2>
                <p className="text-[11px] text-slate-400">
                  Obrigatória para óculos com grau · Dispensada apenas para solar sem grau
                </p>
              </div>
              <div className="inline-flex items-center gap-1 p-0.5 tech-inset border border-[#D4AF37]/20 rounded-lg">
                <button
                  type="button"
                  onClick={() => {
                    setIsSolarNoRx(false);
                    setIncludePrescription(true);
                  }}
                  className={`px-2.5 py-1 text-xs rounded-md cursor-pointer ${
                    !isSolarNoRx
                      ? 'tech-nav-active font-semibold'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Informar / Vincular Receita
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsSolarNoRx(true);
                    setIncludePrescription(false);
                  }}
                  className={`px-2.5 py-1 text-xs rounded-md cursor-pointer ${
                    isSolarNoRx
                      ? 'tech-nav-active font-semibold'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Óculos Solar sem Grau
                </button>
              </div>
            </div>

            {!isSolarNoRx && includePrescription && (
              <div className="space-y-4 ideal-pop">
                <div className="grid sm:grid-cols-3 gap-2.5">
                  {customerMode === 'existing' && customerRxList.length > 0 && (
                    <select
                      value={selectedRxId}
                      onChange={(e) => applyExistingRx(e.target.value)}
                      aria-label="Receita salva"
                      className={inputClass}
                    >
                      <option value="new">Nova receita</option>
                      {customerRxList.map((rx) => (
                        <option key={rx.id} value={rx.id}>
                          {formatDateBR(rx.examDate)} · {rx.odEsf} / {rx.oeEsf}
                        </option>
                      ))}
                    </select>
                  )}
                  <select
                    value={origin}
                    onChange={(e) => setOrigin(e.target.value as PrescriptionOrigin)}
                    aria-label="Origem da receita"
                    className={inputClass}
                  >
                    <option value="otica_optometrista">Exame na Ótica</option>
                    <option value="receita_externa">Receita Externa</option>
                  </select>
                  <select
                    value={lensType}
                    onChange={(e) => setLensType(e.target.value as LensType)}
                    aria-label="Tipo de lente"
                    className={inputClass}
                  >
                    {Object.entries(LENS_TYPE_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>

                <RxCompactGrid
                  od={{
                    esf: odEsf,
                    cil: odCil,
                    eixo: odEixo,
                    add: odAdd,
                    dnp: odDnp,
                    altura: odAltura,
                  }}
                  oe={{
                    esf: oeEsf,
                    cil: oeCil,
                    eixo: oeEixo,
                    add: oeAdd,
                    dnp: oeDnp,
                    altura: oeAltura,
                  }}
                  onOdChange={handleOdChange}
                  onOeChange={handleOeChange}
                  onCopyOdToOe={copyOdToOe}
                />

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
                  <button
                    type="button"
                    onClick={() => setShowAdvancedRx((v) => !v)}
                    className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-[#F5C451] cursor-pointer"
                  >
                    {showAdvancedRx ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {showAdvancedRx
                        ? 'Ocultar diagrama e detalhes'
                        : 'Diagrama, médico/CRM, aro e observações'}
                    </span>
                  </button>
                  <span>
                    Revisão anual:{' '}
                    <strong className="font-mono text-slate-200">{formatDateBR(computedExpiryISO)}</strong>
                  </span>
                </div>

                {showAdvancedRx && (
                  <div className="space-y-3 pt-2 border-t border-[#D4AF37]/20 ideal-pop">
                    <OpticalRxDiagram
                      od={{
                        esf: odEsf,
                        cil: odCil,
                        eixo: odEixo,
                        add: odAdd,
                        dnp: odDnp,
                        altura: odAltura,
                      }}
                      oe={{
                        esf: oeEsf,
                        cil: oeCil,
                        eixo: oeEixo,
                        add: oeAdd,
                        dnp: oeDnp,
                        altura: oeAltura,
                      }}
                      lensType={lensType}
                      medidaAro={medidaAro}
                      prisma={prisma}
                    />
                    <div className="grid sm:grid-cols-2 gap-2.5">
                      <input
                        maxLength={80}
                        value={profName}
                        onChange={(e) => setProfName(e.target.value)}
                        placeholder="Optometrista / Médico (nome ou CRM)"
                        className={inputClass}
                      />
                      <input
                        type="date"
                        value={examDate}
                        onChange={(e) => setExamDate(e.target.value)}
                        aria-label="Data do exame"
                        className={inputClass}
                      />
                      <input
                        maxLength={24}
                        value={medidaAro}
                        onChange={(e) => setMedidaAro(e.target.value)}
                        placeholder="Aro-Ponte-Haste (ex.: 52-18-140)"
                        className={`${inputClass} font-mono`}
                      />
                      <input
                        maxLength={24}
                        value={prisma}
                        onChange={(e) => setPrisma(e.target.value)}
                        placeholder="Prisma / Base"
                        className={`${inputClass} font-mono`}
                      />
                    </div>
                    <textarea
                      rows={2}
                      maxLength={400}
                      value={extraDetails}
                      onChange={(e) => setExtraDetails(e.target.value)}
                      placeholder="Observações sobre adaptação ou grau..."
                      className={inputClass}
                    />
                  </div>
                )}
              </div>
            )}
          </section>
        </div>

        {/* Coluna Direita (somente modo standalone — no modo unificado vive dentro do Caixa PDV) */}
        {!embeddedInPOS && (
        <aside className="lg:col-span-4 tech-surface border border-[#D4AF37]/20 rounded-xl p-5 space-y-4 lg:sticky lg:top-20">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-white">Valor e Entrega</h2>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Subtotal (R$) *</label>
              <input
                type="number"
                step="0.01"
                min="0"
                required
                value={totalAmount}
                onChange={(e) => setTotalAmount(e.target.value)}
                className={`${inputClass} font-mono`}
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">
                Desconto (R$) · Teto {ROLE_DISCOUNT_LIMITS[operatorRole]}%
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                value={discountAmount}
                onChange={(e) => setDiscountAmount(e.target.value)}
                className={`${inputClass} font-mono`}
              />
            </div>
          </div>

          {discountNum > 0 && (
            <div
              className={`rounded-lg px-3 py-2 text-xs border ${
                !discountCheck.ok
                  ? 'bg-rose-500/12 border-rose-500/35 text-rose-200'
                  : 'tech-inset border-[#D4AF37]/20 text-slate-200'
              }`}
            >
              <div className="flex items-center justify-between font-mono tabular-nums">
                <span>Desconto aplicado:</span>
                <strong>
                  {discountCheck.percent.toFixed(1)}% · Líquido {formatBRL(netTotalNum)}
                </strong>
              </div>
              {discountCheck.percent > discountCheck.maxAllowedPercent && (
                <label className="mt-2 flex items-start gap-2 text-[11px] font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={managerOverride}
                    onChange={(e) => setManagerOverride(e.target.checked)}
                    className="mt-0.5 accent-[#F5C451]"
                  />
                  <span>
                    Autorização do Gerente (acima de {discountCheck.maxAllowedPercent}% — gera log de auditoria)
                  </span>
                </label>
              )}
            </div>
          )}

          <div>
            <label className="block text-xs text-slate-300 mb-1">Entrada hoje (R$)</label>
            <input
              type="number"
              step="0.01"
              min="0"
              value={depositAmount}
              onChange={(e) => setDepositAmount(e.target.value)}
              className={`${inputClass} font-mono`}
            />
          </div>

          <div className="space-y-2">
            <label className="block text-xs text-slate-300">Forma de pagamento</label>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  ['pix', 'Pix'],
                  ['dinheiro', 'Dinheiro'],
                  ['debito', 'Débito'],
                  ['credito', 'Crédito'],
                  ['crediario', 'Crediário'],
                  ['convenio', 'Convênio'],
                  ['link_pagamento', 'Link Pag.'],
                  ['transferencia', 'TED / Transf.'],
                  ['boleto', 'Boleto'],
                ] as [PaymentMethod, string][]
              ).map(([method, shortLabel]) => (
                <button
                  key={method}
                  type="button"
                  title={PAYMENT_LABELS[method]}
                  onClick={() => {
                    setPaymentMethod(method);
                    if (
                      method !== 'credito' &&
                      method !== 'crediario' &&
                      method !== 'link_pagamento' &&
                      method !== 'boleto'
                    ) {
                      setInstallmentsCount(1);
                    }
                  }}
                  className={`px-2 py-1.5 text-[11px] rounded-lg border cursor-pointer truncate ${
                    paymentMethod === method
                      ? 'tech-nav-active border-[#D4AF37] font-semibold'
                      : 'bg-[#050506] border-[#D4AF37]/20 text-slate-300 hover:border-[#D4AF37]/45 hover:text-white'
                  }`}
                >
                  {shortLabel}
                </button>
              ))}
            </div>

            {(paymentMethod === 'credito' ||
              paymentMethod === 'crediario' ||
              paymentMethod === 'link_pagamento' ||
              paymentMethod === 'boleto') && (
              <div className="space-y-2">
                <select
                  value={installmentsCount}
                  onChange={(e) => setInstallmentsCount(Number(e.target.value))}
                  aria-label="Parcelas"
                  className={`${inputClass} font-mono`}
                >
                  {[1, 2, 3, 4, 5, 6, 8, 10, 12].map((n) => (
                    <option key={n} value={n}>
                      {n}x de {formatBRL(financedBase / n)} · Total {formatBRL(financedBase)}
                    </option>
                  ))}
                </select>
                <div className="rounded-lg bg-[#F5C451]/10 border border-[#F5C451]/35 px-3 py-2 text-[11px] space-y-1 text-slate-200">
                  <div className="flex items-center justify-between">
                    <span>Valor completo da O.S.:</span>
                    <strong className="font-mono text-white tabular-nums">
                      {formatBRL(netTotalNum)}
                    </strong>
                  </div>
                  {depositNum > 0 && (
                    <div className="flex items-center justify-between text-emerald-300">
                      <span>Entrada abatida:</span>
                      <strong className="font-mono tabular-nums">-{formatBRL(depositNum)}</strong>
                    </div>
                  )}
                  <div className="flex items-center justify-between border-t border-[#F5C451]/25 pt-1 text-white">
                    <span>
                      Total no {PAYMENT_LABELS[paymentMethod]} ({installmentsCount}x):
                    </span>
                    <strong className="font-mono text-[#F5C451] tabular-nums">
                      {formatBRL(financedBase)}
                    </strong>
                  </div>
                </div>
              </div>
            )}
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs text-slate-300">Entrega prevista</label>
              <div className="flex items-center gap-2 text-[11px]">
                {[
                  { label: 'Hoje', days: 0 },
                  { label: '+2d', days: 2 },
                  { label: '+4d', days: 4 },
                  { label: '+7d', days: 7 },
                ].map((d) => {
                  const iso = addDaysISO(d.days);
                  return (
                    <button
                      key={d.label}
                      type="button"
                      onClick={() => setDueDate(iso)}
                      className={`cursor-pointer ${
                        dueDate === iso
                          ? 'text-[#F5C451] font-semibold'
                          : 'text-slate-400 hover:text-white'
                      }`}
                    >
                      {d.label}
                    </button>
                  );
                })}
              </div>
            </div>
            <input
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              className={inputClass}
            />
          </div>

          <button
            type="button"
            onClick={() => setShowOrderExtras((v) => !v)}
            className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-[#F5C451] cursor-pointer"
          >
            {showOrderExtras ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
            <span>{showOrderExtras ? 'Ocultar opções' : 'Observações e etapa inicial'}</span>
          </button>

          {showOrderExtras && (
            <div className="space-y-2.5 pt-2 border-t border-[#D4AF37]/20 ideal-pop">
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as ServiceOrderStatus)}
                aria-label="Etapa inicial"
                className={inputClass}
              >
                <option value="orcamento">{OS_STATUS_LABELS.orcamento}</option>
                <option value="aprovado">{OS_STATUS_LABELS.aprovado}</option>
              </select>

              {stores.length > 1 && (
                <select
                  value={storeId}
                  onChange={(e) => setStoreId(e.target.value)}
                  aria-label="Unidade"
                  className={inputClass}
                >
                  {stores.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              )}

              <textarea
                rows={2}
                maxLength={400}
                value={orderNotes}
                onChange={(e) => setOrderNotes(e.target.value)}
                placeholder="Observações do pedido..."
                className={inputClass}
              />
            </div>
          )}

          <div className="border-t border-[#D4AF37]/20 pt-3 space-y-1.5 text-sm">
            <div className="flex justify-between text-xs text-slate-400">
              <span>Valor completo (líquido)</span>
              <span className="font-mono text-white font-semibold tabular-nums">
                {formatBRL(netTotalNum)}
              </span>
            </div>
            <div className="flex justify-between text-xs text-slate-400">
              <span>Entrada</span>
              <span className="font-mono text-emerald-400 font-semibold tabular-nums">
                {formatBRL(depositNum)}
              </span>
            </div>
            <div className="flex justify-between font-semibold text-white">
              <span>{paymentMethod === 'crediario' ? 'Total no crediário' : 'Saldo restante'}</span>
              <span className="font-mono text-[#F5C451] tabular-nums">
                {formatBRL(balanceNum)}
              </span>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="bg-rose-500/12 border border-rose-500/35 text-rose-200 text-xs rounded-lg px-3 py-2"
            >
              {error}
            </div>
          )}

          <div className="space-y-2 pt-1">
            <button
              type="submit"
              disabled={saving}
              onClick={() => {
                sendToPOSAfterSaveRef.current = false;
              }}
              className="w-full py-2.5 tech-btn-gold disabled:opacity-60 text-sm font-semibold rounded-lg transition-all cursor-pointer"
            >
              {saving ? 'Salvando...' : status === 'orcamento' ? 'Salvar Orçamento / OS' : 'Salvar Pedido (OS)'}
            </button>
            {onSendCreatedToPOS && (
              <button
                type="submit"
                disabled={saving}
                onClick={() => {
                  sendToPOSAfterSaveRef.current = true;
                }}
                className="w-full py-2 bg-white/[0.04] border border-[#D4AF37]/25 hover:border-[#F5C451]/60 text-slate-200 hover:text-white text-xs font-medium rounded-lg transition-colors cursor-pointer"
              >
                Salvar e Receber no Caixa
              </button>
            )}
          </div>
        </aside>
        )}
      </div>
    </form>
  );
};
