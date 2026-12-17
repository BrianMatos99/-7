import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  Glasses,
  ScanLine,
  Search,
  ShoppingCart,
  UserPlus,
  Wrench,
} from 'lucide-react';
import { doc, serverTimestamp, writeBatch } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { useToast } from '../lib/toast';
import { OpticalRxDiagram } from './OpticalRxDiagram';
import { RxEyeCard, RxEyeValues } from './RxStepperFields';
import {
  AssemblyType,
  Customer,
  LENS_TYPE_LABELS,
  LensType,
  OS_STATUS_LABELS,
  Prescription,
  PrescriptionOrigin,
  Product,
  ServiceOrder,
  ServiceOrderStatus,
  Shop,
  StaffMember,
  StoreUnit,
  addDaysISO,
  addDaysToISO,
  formatBRL,
  formatDateBR,
  isValidWhatsAppPhone,
  makeSafeId,
  todayISO,
} from '../types/optical';

interface Props {
  uid: string;
  shop: Shop;
  stores: StoreUnit[];
  staff: StaffMember[];
  customers: Customer[];
  prescriptions: Prescription[];
  products: Product[];
  ordersCount: number;
  activeStoreId: string;
  initialCustomer?: Customer | null;
  initialPrescription?: Prescription | null;
  isHomeView?: boolean;
  onCancel: () => void;
  onCreated: (order: ServiceOrder) => void;
  onSendCreatedToPOS?: (order: ServiceOrder) => void;
  onOpenPOS?: () => void;
}

export const NewOrderWorkbench: React.FC<Props> = ({
  uid,
  shop,
  stores,
  staff,
  customers,
  prescriptions,
  products,
  ordersCount,
  activeStoreId,
  initialCustomer,
  initialPrescription,
  isHomeView = false,
  onCancel,
  onCreated,
  onSendCreatedToPOS,
  onOpenPOS,
}) => {
  const { notify } = useToast();
  const [lastCreatedOrder, setLastCreatedOrder] = useState<ServiceOrder | null>(null);
  const sendToPOSAfterSaveRef = useRef(false);
  const submitLockRef = useRef(false);
  const defaultStoreId =
    activeStoreId === 'all' ? stores[0]?.id || 'store_matriz' : activeStoreId;
  const sellers = staff.filter(
    (s) => s.active && (s.role === 'vendedor' || s.role === 'gerente')
  );
  const frames = products.filter(
    (p) => p.category === 'armacao_grau' || p.category === 'solar'
  );

  // Cliente (existente ou rápido)
  const [customerMode, setCustomerMode] = useState<'existing' | 'quick'>(
    initialCustomer || customers.length > 0 ? 'existing' : 'quick'
  );
  const [customerSearch, setCustomerSearch] = useState('');
  const [customerId, setCustomerId] = useState(
    initialCustomer?.id || customers[0]?.id || ''
  );
  const [qName, setQName] = useState('');
  const [qPhone, setQPhone] = useState('');
  const [qBirth, setQBirth] = useState('');
  const [qConvenio, setQConvenio] = useState('');

  // Receita Ótica (OD/OE)
  const [includePrescription, setIncludePrescription] = useState(true);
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
  const [sellerId, setSellerId] = useState(sellers[0]?.id || '');
  const [frameProductId, setFrameProductId] = useState('');
  const [frameBarcodeInput, setFrameBarcodeInput] = useState('');
  const [frameDescription, setFrameDescription] = useState('');
  const [lensDescription, setLensDescription] = useState('');
  const [treatments, setTreatments] = useState('Antirreflexo');
  const [assemblyType, setAssemblyType] = useState<AssemblyType>('montagem_propria');
  const [labName, setLabName] = useState('Oficina Própria');
  const [labOrderCode, setLabOrderCode] = useState('');
  const [dueDate, setDueDate] = useState(addDaysISO(4));
  const [status, setStatus] = useState<ServiceOrderStatus>('orcamento');
  const [totalAmount, setTotalAmount] = useState('0');
  const [depositAmount, setDepositAmount] = useState('0');
  const [orderNotes, setOrderNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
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
  const depositNum = Math.max(0, Number(depositAmount) || 0);
  const balanceNum = Math.max(0, totalNum - depositNum);
  const computedExpiryISO = addDaysToISO(examDate, 365);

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

  const handleSelectFrame = (pid: string) => {
    setFrameProductId(pid);
    const prod = products.find((p) => p.id === pid);
    if (prod) {
      setFrameDescription(`${prod.name}${prod.brand ? ` (${prod.brand})` : ''}`);
      if (totalNum === 0) {
        setTotalAmount(String(prod.salePrice));
      }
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
      notify(`Nenhuma armação/produto encontrado para o código "${frameBarcodeInput.trim()}".`, 'error');
      return;
    }
    if (match.category !== 'servico' && match.stockQty <= 0) {
      notify(`Atenção: "${match.name}" está com estoque zerado.`, 'error');
    } else {
      notify(`Armação selecionada: ${match.name} (${match.sku})`);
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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitLockRef.current) return;
    setError('');

    let resolvedCustomerId = customerId;
    let resolvedCustomerName = '';
    let resolvedCustomerPhone = '';

    if (customerMode === 'quick') {
      if (!qName.trim()) {
        setError('Informe o nome completo do cliente.');
        return;
      }
      if (!isValidWhatsAppPhone(qPhone)) {
        setError('Informe um WhatsApp válido com DDD (mínimo 10 dígitos).');
        return;
      }
      if (!qBirth.trim()) {
        setError('A data de nascimento do cliente é obrigatória (para alertas de aniversário).');
        return;
      }
      resolvedCustomerId = makeSafeId('cust');
      resolvedCustomerName = qName.trim().slice(0, 100);
      resolvedCustomerPhone = qPhone.trim().slice(0, 24);
    } else {
      const found = customers.find((c) => c.id === customerId);
      if (!found) {
        setError('Selecione um cliente ou cadastre um novo.');
        return;
      }
      if (!isValidWhatsAppPhone(found.phone) || !found.birthDate?.trim()) {
        setError(
          `Complete WhatsApp e data de nascimento de "${found.name}" na aba Clientes antes de salvar a OS.`
        );
        return;
      }
      resolvedCustomerId = found.id;
      resolvedCustomerName = found.name;
      resolvedCustomerPhone = found.phone;
    }

    if (!frameDescription.trim() || !lensDescription.trim()) {
      setError('Informe a armação e a lente oftálmica para gerar a OS.');
      return;
    }

    if (depositNum > totalNum && totalNum > 0) {
      setError('O sinal / entrada não pode ser maior que o valor total da OS.');
      return;
    }

    submitLockRef.current = true;
    setSaving(true);
    try {
      const batch = writeBatch(db);

      if (customerMode === 'quick') {
        batch.set(doc(db, 'shops', shop.id, 'customers', resolvedCustomerId), {
          ownerId: uid,
          name: resolvedCustomerName,
          cpf: '',
          phone: resolvedCustomerPhone,
          birthDate: qBirth.slice(0, 12),
          email: '',
          convenio: qConvenio.trim().slice(0, 60),
          storeId,
          notes: '',
          lastExamDate: includePrescription ? examDate.slice(0, 12) : '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      let resolvedRxId = selectedRxId === 'new' ? '' : selectedRxId;
      let rxSummary = '';

      if (includePrescription) {
        rxSummary = `OD ${odEsf} ${odCil} ${odEixo} | OE ${oeEsf} ${oeCil} ${oeEixo}`.trim();
        if (selectedRxId === 'new' || customerMode === 'quick') {
          resolvedRxId = makeSafeId('rx');
          batch.set(doc(db, 'shops', shop.id, 'prescriptions', resolvedRxId), {
            ownerId: uid,
            customerId: resolvedCustomerId,
            customerName: resolvedCustomerName,
            origin,
            professionalName: profName.trim().slice(0, 80),
            professionalCrm: profCrm.trim().slice(0, 30),
            examDate: examDate.slice(0, 12),
            expiryDate: addDaysToISO(examDate, 365),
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
            dpTotal: '',
            prisma: prisma.trim().slice(0, 24),
            medidaAro: medidaAro.trim().slice(0, 24),
            queixa: '',
            notes: extraDetails.trim().slice(0, 400),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });

          if (customerMode === 'existing') {
            batch.update(doc(db, 'shops', shop.id, 'customers', resolvedCustomerId), {
              lastExamDate: examDate.slice(0, 12),
              updatedAt: serverTimestamp(),
            });
          }
        }
      }

      const osId = makeSafeId('os');
      const orderNumber = `OS-${1001 + ordersCount + 1}`;
      const osPayload = {
        ownerId: uid,
        orderNumber,
        storeId,
        customerId: resolvedCustomerId,
        customerName: resolvedCustomerName,
        customerPhone: resolvedCustomerPhone,
        prescriptionId: resolvedRxId,
        prescriptionSummary: rxSummary.slice(0, 200),
        sellerId: selectedSeller?.id || '',
        sellerName: (selectedSeller?.name || '').slice(0, 80),
        assemblerName: assemblyType === 'montagem_propria' ? 'Oficina Própria' : '',
        frameDescription: frameDescription.trim().slice(0, 120),
        frameProductId,
        lensDescription: lensDescription.trim().slice(0, 160),
        treatments: treatments.trim().slice(0, 120),
        assemblyType,
        labName: labName.trim().slice(0, 80),
        labOrderCode: labOrderCode.trim().slice(0, 40),
        dueDate: dueDate.slice(0, 12),
        status: status === 'aprovado' ? 'aprovado' : 'orcamento',
        totalAmount: totalNum,
        depositAmount: depositNum,
        paymentRecorded: false,
        stockDeducted: false,
        commissionRecorded: false,
        whatsappNotified: false,
        notes: orderNotes.trim().slice(0, 400),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };

      batch.set(doc(db, 'shops', shop.id, 'serviceOrders', osId), osPayload);
      await batch.commit();
      const createdOrder: ServiceOrder = {
        id: osId,
        ...(osPayload as unknown as Omit<ServiceOrder, 'id'>),
      };
      notify(`${orderNumber} gravada para ${resolvedCustomerName}!`);
      if (sendToPOSAfterSaveRef.current && onSendCreatedToPOS) {
        sendToPOSAfterSaveRef.current = false;
        onSendCreatedToPOS(createdOrder);
        return;
      }
      sendToPOSAfterSaveRef.current = false;
      if (isHomeView) {
        setLastCreatedOrder(createdOrder);
        setFrameProductId('');
        setFrameDescription('');
        setLensDescription('');
        setLabOrderCode('');
        setTotalAmount('0');
        setDepositAmount('0');
        setOrderNotes('');
        setStatus('orcamento');
      }
      onCreated(createdOrder);
    } catch (err) {
      sendToPOSAfterSaveRef.current = false;
      handleFirestoreError(err, OperationType.WRITE, `shops/${shop.id}/serviceOrders`);
    } finally {
      submitLockRef.current = false;
      setSaving(false);
    }
  };

  const inputClass =
    'w-full px-3 py-2.5 text-sm bg-[#0B0D11] text-white border border-white/15 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#FFD000]';
  const compactInputClass =
    'w-full px-2 py-1.5 font-mono bg-[#0B0D11] text-white border border-white/15 placeholder:text-slate-500 rounded focus:outline-none focus:border-[#FFD000]';

  return (
    <form onSubmit={handleSubmit} className="space-y-6 ideal-pop">
      {/* Barra superior da tela */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3">
          {!isHomeView && (
            <button
              type="button"
              onClick={onCancel}
              className="p-2 rounded-lg tech-surface border border-white/15 text-slate-300 hover:text-white hover:border-[#FFD000]/50 cursor-pointer ideal-pill-pop"
              aria-label="Voltar para lista de OS"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
          )}
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-bold text-white">
              {isHomeView
                ? 'Novo Pedido (Ordem de Serviço)'
                : 'Nova Ordem de Serviço'}
            </h1>
            <p className="text-xs sm:text-sm text-slate-400">
              Siga os 4 passos simples: cliente, grau (se tiver), óculos e valor.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {isHomeView && onOpenPOS && (
            <button
              type="button"
              onClick={onOpenPOS}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-200 tech-surface border border-white/15 rounded-lg hover:bg-white/[0.06] cursor-pointer whitespace-nowrap ideal-pill-pop"
            >
              <ShoppingCart className="w-3.5 h-3.5 text-[#FFD000]" />
              <span>Ir para o Caixa</span>
            </button>
          )}
        </div>
      </div>

      {lastCreatedOrder && (
        <div className="tech-inset border border-emerald-500/40 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs ideal-pop">
          <p className="text-emerald-300 font-medium">
            <strong className="font-mono text-white">{lastCreatedOrder.orderNumber}</strong> salva para{' '}
            <strong className="text-white">{lastCreatedOrder.customerName}</strong> ({formatBRL(lastCreatedOrder.totalAmount)}).
          </p>
          <div className="flex flex-wrap items-center gap-2">
            {onSendCreatedToPOS && (
              <button
                type="button"
                onClick={() => onSendCreatedToPOS(lastCreatedOrder)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#FFD000] bg-[#FFD000]/15 border border-[#FFD000]/45 rounded-lg hover:bg-[#FFD000]/25 cursor-pointer whitespace-nowrap"
              >
                <span>Receber no Caixa</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={onCancel}
              className="px-3 py-1.5 text-xs font-medium text-slate-200 bg-white/[0.06] border border-white/15 rounded-lg hover:bg-white/[0.12] cursor-pointer whitespace-nowrap"
            >
              Acompanhar Pedidos
            </button>
          </div>
        </div>
      )}

      {error && (
        <div role="alert" className="bg-rose-500/15 border border-rose-500/40 text-rose-300 text-sm rounded-lg px-4 py-3">
          {error}
        </div>
      )}

      {/* Barra simples de 4 passos */}
      <nav
        aria-label="Passos do pedido"
        className="grid grid-cols-2 sm:grid-cols-4 gap-2 tech-surface border border-white/10 rounded-xl p-2"
      >
        {[
          { href: '#os-step-1', num: '1', title: 'Cliente', done: customerMode === 'existing' ? Boolean(customerId) : Boolean(qName.trim() && qPhone.trim()) },
          { href: '#os-step-2', num: '2', title: 'Grau / Receita', done: !includePrescription || Boolean(odEsf || oeEsf) },
          { href: '#os-step-3', num: '3', title: 'Armação e Lente', done: Boolean(frameDescription.trim() && lensDescription.trim()) },
          { href: '#os-step-4', num: '4', title: 'Valor e Entrega', done: totalNum > 0 },
        ].map((step) => (
          <a
            key={step.num}
            href={step.href}
            className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium transition-colors border ${
              step.done
                ? 'bg-[#FFD000]/15 border-[#FFD000]/45 text-white font-semibold'
                : 'bg-[#0B0D11] border-white/10 text-slate-400 hover:text-white'
            }`}
          >
            <span className={`font-mono font-bold tabular-nums ${step.done ? 'text-[#FFD000]' : 'text-slate-500'}`}>
              {step.num}.
            </span>
            <span className="truncate">{step.title}</span>
          </a>
        ))}
      </nav>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Coluna Esquerda (8 cols): Cliente + Receita OD/OE + Armação/Lentes */}
        <div className="xl:col-span-8 space-y-6">
          {/* Bloco 1: Cliente */}
          <section id="os-step-1" className="tech-surface border border-white/10 rounded-xl p-5 space-y-4 scroll-mt-20">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-base font-semibold text-white">
                1. Quem é o cliente?
              </h2>
              <div className="flex items-center gap-1 p-1 tech-inset border border-white/10 rounded-lg">
                <button
                  type="button"
                  onClick={() => setCustomerMode('existing')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer border ideal-pill-pop ${
                    customerMode === 'existing'
                      ? 'bg-[#FFD000]/15 text-[#FFD000] border-[#FFD000]/45 font-semibold'
                      : 'text-slate-400 hover:text-white border-transparent'
                  }`}
                >
                  Já é cliente
                </button>
                <button
                  type="button"
                  onClick={() => setCustomerMode('quick')}
                  className={`inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer border ideal-pill-pop ${
                    customerMode === 'quick'
                      ? 'bg-[#FFD000]/15 text-[#FFD000] border-[#FFD000]/45 font-semibold'
                      : 'text-slate-400 hover:text-white border-transparent'
                  }`}
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Novo cliente</span>
                </button>
              </div>
            </div>

            {customerMode === 'existing' ? (
              <div className="space-y-3">
                <div className="grid sm:grid-cols-12 gap-3">
                  <div className="sm:col-span-5">
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Busca instantânea (Nome, CPF ou WhatsApp)
                    </label>
                    <div className="relative">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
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
                        placeholder="Digite nome ou CPF..."
                        className={`${inputClass} pl-9`}
                      />
                    </div>
                  </div>
                  <div className="sm:col-span-4">
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Cliente * ({filteredCustomers.length})
                    </label>
                    <select
                      value={customerId}
                      onChange={(e) => {
                        setCustomerId(e.target.value);
                        setSelectedRxId('new');
                      }}
                      className={inputClass}
                    >
                      <option value="">Escolher cliente...</option>
                      {filteredCustomers.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} · {c.phone}
                          {c.cpf ? ` · ${c.cpf}` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="sm:col-span-3">
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Vendedor(a)
                    </label>
                    <select
                      value={sellerId}
                      onChange={(e) => setSellerId(e.target.value)}
                      className={inputClass}
                    >
                      <option value="">Sem vendedor (Balcão)</option>
                      {sellers.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {customerSearch.trim() && filteredCustomers.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {filteredCustomers.slice(0, 6).map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          setCustomerId(c.id);
                          setSelectedRxId('new');
                        }}
                        className={`px-2.5 py-1.5 text-xs rounded-lg border cursor-pointer transition-colors ${
                          customerId === c.id
                            ? 'bg-[#FFD000]/15 border-[#FFD000]/45 text-[#FFD000] font-semibold'
                            : 'bg-white/[0.04] border-white/10 text-slate-300 hover:text-white'
                        }`}
                      >
                        {c.name} {c.cpf ? `· ${c.cpf}` : ''}
                      </button>
                    ))}
                  </div>
                )}

                {selectedCustomer && (!selectedCustomer.birthDate || !isValidWhatsAppPhone(selectedCustomer.phone)) && (
                  <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-amber-500/10 border border-amber-500/35 text-xs text-amber-200">
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                    <span>
                      Cadastro incompleto: preencha{' '}
                      {!selectedCustomer.birthDate ? 'data de nascimento' : ''}
                      {!selectedCustomer.birthDate && !isValidWhatsAppPhone(selectedCustomer.phone) ? ' e ' : ''}
                      {!isValidWhatsAppPhone(selectedCustomer.phone) ? 'WhatsApp válido' : ''} na aba Clientes para salvar esta OS.
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Nome completo *
                    </label>
                    <input
                      required
                      maxLength={100}
                      value={qName}
                      onChange={(e) => setQName(e.target.value)}
                      placeholder="Ex.: Maria Silva"
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      WhatsApp (com DDD) *
                    </label>
                    <input
                      required
                      maxLength={24}
                      value={qPhone}
                      onChange={(e) => setQPhone(e.target.value)}
                      placeholder="(11) 99999-0000"
                      className={`${inputClass} font-mono`}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Data de nascimento *
                    </label>
                    <input
                      type="date"
                      required
                      value={qBirth}
                      onChange={(e) => setQBirth(e.target.value)}
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Vendedor(a)
                    </label>
                    <select
                      value={sellerId}
                      onChange={(e) => setSellerId(e.target.value)}
                      className={inputClass}
                    >
                      <option value="">Sem vendedor (Balcão)</option>
                      {sellers.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="sm:max-w-xs">
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Convênio / Parceria (opcional)
                  </label>
                  <input
                    maxLength={60}
                    value={qConvenio}
                    onChange={(e) => setQConvenio(e.target.value)}
                    placeholder="Particular ou convênio"
                    className={inputClass}
                  />
                </div>
              </div>
            )}
          </section>

          {/* Bloco 2: Grau dos Óculos (Receita) */}
          <section id="os-step-2" className="tech-surface border border-white/10 rounded-xl p-5 space-y-4 scroll-mt-20">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Eye className="w-4 h-4 text-[#FFD000]" />
                <h2 className="font-display text-base font-semibold text-white">
                  2. Grau dos óculos (Receita)
                </h2>
              </div>

              <div className="flex items-center gap-1 p-1 tech-inset border border-white/10 rounded-lg">
                <button
                  type="button"
                  onClick={() => setIncludePrescription(true)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md border cursor-pointer ideal-pill-pop ${
                    includePrescription
                      ? 'bg-[#FFD000]/15 border-[#FFD000]/45 text-[#FFD000] font-semibold'
                      : 'border-transparent text-slate-400 hover:text-white'
                  }`}
                >
                  Tem receita / grau
                </button>
                <button
                  type="button"
                  onClick={() => setIncludePrescription(false)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md border cursor-pointer ideal-pill-pop ${
                    !includePrescription
                      ? 'bg-[#FFD000]/15 border-[#FFD000]/45 text-[#FFD000] font-semibold'
                      : 'border-transparent text-slate-400 hover:text-white'
                  }`}
                >
                  Sem grau (Solar / Ajuste)
                </button>
              </div>
            </div>

            {includePrescription && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-end justify-between gap-3">
                  {customerMode === 'existing' && customerRxList.length > 0 && (
                    <div className="flex-1 min-w-[220px] max-w-md">
                      <label className="block text-xs font-medium text-slate-300 mb-1">
                        Usar receita já salva do cliente
                      </label>
                      <select
                        value={selectedRxId}
                        onChange={(e) => applyExistingRx(e.target.value)}
                        className="w-full px-3 py-2 text-sm bg-[#0B0D11] text-white border border-white/15 rounded-lg focus:outline-none focus:border-[#FFD000]"
                      >
                        <option value="new">Digitar nova receita</option>
                        {customerRxList.map((rx) => (
                          <option key={rx.id} value={rx.id}>
                            {formatDateBR(rx.examDate)} · Direito {rx.odEsf} | Esquerdo {rx.oeEsf}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  <div>
                    <span className="block text-xs font-medium text-slate-300 mb-1">
                      Onde foi feito o exame?
                    </span>
                    <div className="inline-flex items-center gap-1 p-1 tech-inset border border-white/10 rounded-lg">
                      <button
                        type="button"
                        onClick={() => setOrigin('otica_optometrista')}
                        className={`px-3 py-1.5 text-xs font-medium rounded-md border cursor-pointer whitespace-nowrap ideal-pill-pop ${
                          origin === 'otica_optometrista'
                            ? 'bg-[#FFD000]/15 border-[#FFD000]/45 text-[#FFD000] font-semibold'
                            : 'border-transparent text-slate-400 hover:text-white'
                        }`}
                      >
                        Exame na Ótica
                      </button>
                      <button
                        type="button"
                        onClick={() => setOrigin('receita_externa')}
                        className={`px-3 py-1.5 text-xs font-medium rounded-md border cursor-pointer whitespace-nowrap ideal-pill-pop ${
                          origin === 'receita_externa'
                            ? 'bg-[#FFD000]/15 border-[#FFD000]/45 text-[#FFD000] font-semibold'
                            : 'border-transparent text-slate-400 hover:text-white'
                        }`}
                      >
                        Receita Externa
                      </button>
                    </div>
                  </div>
                </div>

                {/* Tipo de lente + copiar grau */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap gap-1.5">
                    {Object.entries(LENS_TYPE_LABELS).map(([k, label]) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() => setLensType(k as LensType)}
                        className={`px-3 py-1.5 text-xs font-medium rounded-lg border cursor-pointer transition-colors ideal-pill-pop ${
                          lensType === k
                            ? 'bg-[#FFD000]/15 border-[#FFD000]/45 text-[#FFD000] font-semibold'
                            : 'bg-white/[0.04] border-white/10 text-slate-300 hover:text-white'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={copyOdToOe}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-[#FFD000] bg-[#FFD000]/12 border border-[#FFD000]/40 rounded-lg hover:bg-[#FFD000]/20 cursor-pointer ideal-pill-pop"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    <span>Copiar Direito → Esquerdo</span>
                  </button>
                </div>

                {/* Cartões OD / OE com botões rápidos +/- e seletores */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <RxEyeCard
                    eyeLabel="Olho Direito"
                    eyeBadge="OD"
                    values={{
                      esf: odEsf,
                      cil: odCil,
                      eixo: odEixo,
                      add: odAdd,
                      dnp: odDnp,
                      altura: odAltura,
                    }}
                    onChange={handleOdChange}
                  />
                  <RxEyeCard
                    eyeLabel="Olho Esquerdo"
                    eyeBadge="OE"
                    values={{
                      esf: oeEsf,
                      cil: oeCil,
                      eixo: oeEixo,
                      add: oeAdd,
                      dnp: oeDnp,
                      altura: oeAltura,
                    }}
                    onChange={handleOeChange}
                  />
                </div>

                {/* Revisão automática +365 dias */}
                <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-lg bg-[#FFD000]/10 border border-[#FFD000]/30 text-xs">
                  <span className="text-slate-200">
                    Exame em <strong className="font-mono text-white">{formatDateBR(examDate)}</strong>
                  </span>
                  <span className="font-semibold text-[#FFD000]">
                    Revisão anual automática (+365 dias):{' '}
                    <span className="font-mono text-white">{formatDateBR(computedExpiryISO)}</span>
                  </span>
                </div>

                {/* Medidas técnicas e anotações extras */}
                <button
                  type="button"
                  onClick={() => setShowAdvancedRx((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 hover:text-[#FFD000] cursor-pointer"
                >
                  {showAdvancedRx ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {showAdvancedRx
                      ? 'Ocultar diagrama e observações extras da receita'
                      : '+ Diagrama OD/OE, aro/prisma, optometrista e observações extras'}
                  </span>
                </button>

                {showAdvancedRx && (
                  <div className="space-y-4 pt-2 border-t border-white/10 ideal-pop">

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

                    <div className="grid sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-300 mb-1">
                          Optometrista / Médico
                        </label>
                        <input
                          maxLength={80}
                          value={profName}
                          onChange={(e) => setProfName(e.target.value)}
                          placeholder="Nome ou CRM/CBO"
                          className="w-full px-3 py-2 text-xs bg-[#0B0D11] text-white border border-white/15 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#FFD000]"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-300 mb-1">
                          Data do exame
                        </label>
                        <input
                          type="date"
                          value={examDate}
                          onChange={(e) => setExamDate(e.target.value)}
                          className="w-full px-3 py-2 text-xs bg-[#0B0D11] text-white border border-white/15 rounded-lg focus:outline-none focus:border-[#FFD000]"
                        />
                      </div>
                    </div>

                    <div className="grid sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-medium text-slate-300 mb-1">
                          Medidas Armação (Aro-Ponte-Haste)
                        </label>
                        <input
                          maxLength={24}
                          value={medidaAro}
                          onChange={(e) => setMedidaAro(e.target.value)}
                          placeholder="Ex.: 52-18-140"
                          className={`${inputClass} font-mono py-2`}
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-300 mb-1">
                          Prisma / Base
                        </label>
                        <input
                          maxLength={24}
                          value={prisma}
                          onChange={(e) => setPrisma(e.target.value)}
                          placeholder="Ex.: 2Δ Base Nasal"
                          className={`${inputClass} font-mono py-2`}
                        />
                      </div>
                    </div>

                    <div className="space-y-2">
                      <label className="block text-xs font-medium text-slate-300">
                        Informações extras da receita (toque para preencher sem digitar)
                      </label>
                      <div className="flex flex-wrap gap-1.5">
                        {[
                          'Cansaço visual',
                          'Uso no computador',
                          'Direção noturna',
                          'Dificuldade p/ perto',
                          'Lente anterior riscada',
                          'Troca de plaquetas / ajuste',
                        ].map((obs) => {
                          const active = extraDetails.includes(obs);
                          return (
                            <button
                              key={obs}
                              type="button"
                              onClick={() =>
                                setExtraDetails((prev) => {
                                  const parts = prev
                                    .split(' · ')
                                    .map((s) => s.trim())
                                    .filter(Boolean);
                                  if (parts.includes(obs)) {
                                    return parts.filter((s) => s !== obs).join(' · ');
                                  }
                                  return [...parts, obs].join(' · ');
                                })
                              }
                              className={`px-2.5 py-1 text-[11px] font-medium rounded border cursor-pointer ideal-pill-pop ${
                                active
                                  ? 'bg-[#FFD000]/15 text-[#FFD000] border-[#FFD000]/45 font-semibold'
                                  : 'bg-white/[0.05] text-slate-300 border-white/15 hover:text-white'
                              }`}
                            >
                              {active ? '✓ ' : '+ '}
                              {obs}
                            </button>
                          );
                        })}
                      </div>
                      <textarea
                        rows={2}
                        maxLength={400}
                        value={extraDetails}
                        onChange={(e) => setExtraDetails(e.target.value)}
                        placeholder="Outras anotações sobre adaptação, grau ou observação do cliente..."
                        className={`${inputClass} py-2`}
                      />
                    </div>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Bloco 3: Armação e Lentes */}
          <section id="os-step-3" className="tech-surface border border-white/10 rounded-xl p-5 space-y-4 scroll-mt-20">
            <div className="flex items-center gap-2">
              <Glasses className="w-4 h-4 text-[#FFD000]" />
              <h2 className="font-display text-base font-semibold text-white">
                3. Armação e Lentes
              </h2>
            </div>

            {/* Leitor rápido de código de barras / SKU */}
            <div className="tech-inset border border-[#FFD000]/25 rounded-lg p-3 space-y-2">
              <label className="block text-xs font-semibold text-[#FFD000]">
                Leitor rápido de Código de Barras ou SKU da Armação
              </label>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <ScanLine className="w-4 h-4 text-[#FFD000] absolute left-3 top-1/2 -translate-y-1/2" />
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
                    placeholder="Bipe o código de barras ou digite SKU (ex.: ARM-TOR-01) + Enter..."
                    className={`${inputClass} pl-9 font-mono`}
                  />
                </div>
                <button
                  type="button"
                  onClick={handleBarcodeFrameLookup}
                  className="px-3.5 py-2 text-xs font-semibold text-[#090B0E] tech-btn-gold rounded-lg cursor-pointer shrink-0"
                >
                  Buscar SKU
                </button>
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Escolher armação do estoque
                </label>
                <select
                  value={frameProductId}
                  onChange={(e) => handleSelectFrame(e.target.value)}
                  className={inputClass}
                >
                  <option value="">Armação própria do cliente / digitar ao lado</option>
                  {frames.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.sku} · {f.name} ({formatBRL(f.salePrice)} · {f.stockQty} un.)
                    </option>
                  ))}
                </select>
                {selectedFrameProduct && selectedFrameProduct.stockQty <= 0 && (
                  <p className="text-[11px] text-rose-400 mt-1 font-medium">
                    Atenção: armação sem saldo em estoque ({selectedFrameProduct.stockQty} un.).
                  </p>
                )}
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Qual é a armação? *
                </label>
                <input
                  required
                  maxLength={120}
                  value={frameDescription}
                  onChange={(e) => setFrameDescription(e.target.value)}
                  placeholder="Toque abaixo ou digite..."
                  className={inputClass}
                />
                <div className="flex flex-wrap gap-1.5 mt-1.5">
                  {[
                    'Armação Própria do Cliente',
                    'Armação Acetato',
                    'Armação Metal / Titânio',
                    'Óculos Solar',
                    'Conserto / Ajuste',
                  ].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => {
                        setFrameProductId('');
                        setFrameDescription(preset);
                      }}
                      className={`px-2 py-1 text-[11px] font-medium rounded border cursor-pointer ideal-pill-pop ${
                        frameDescription === preset
                          ? 'bg-[#FFD000]/15 text-[#FFD000] border-[#FFD000]/45 font-semibold'
                          : 'bg-white/[0.05] text-slate-300 border-white/15 hover:text-white'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Qual é a lente? *
                </label>
                <input
                  required
                  maxLength={160}
                  value={lensDescription}
                  onChange={(e) => setLensDescription(e.target.value)}
                  placeholder="Toque abaixo ou digite..."
                  className={inputClass}
                />
                <div className="flex flex-wrap gap-1.5 mt-1.5">
                  {[
                    'Visão Simples 1.56',
                    'Visão Simples Fina 1.67',
                    'Multifocal Digital',
                    'Bifocal',
                    'Solar c/ Grau',
                    'Lente de Contato',
                    'Solda / Troca de Plaqueta',
                  ].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setLensDescription(preset)}
                      className={`px-2 py-1 text-[11px] font-medium rounded border cursor-pointer ideal-pill-pop ${
                        lensDescription === preset
                          ? 'bg-[#FFD000]/15 text-[#FFD000] border-[#FFD000]/45 font-semibold'
                          : 'bg-white/[0.05] text-slate-300 border-white/15 hover:text-white'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Tratamentos (toque para marcar ou remover)
                </label>
                <input
                  maxLength={120}
                  value={treatments}
                  onChange={(e) => setTreatments(e.target.value)}
                  className={inputClass}
                />
                <div className="flex flex-wrap gap-1.5 mt-1.5">
                  {['Antirreflexo', 'Filtro Azul', 'Fotossensível', 'Polarizado', 'Anti-risco'].map(
                    (tag) => {
                      const active = treatments.includes(tag);
                      return (
                        <button
                          key={tag}
                          type="button"
                          onClick={() =>
                            setTreatments((prev) => {
                              const parts = prev
                                .split(' + ')
                                .map((s) => s.trim())
                                .filter(Boolean);
                              if (parts.includes(tag)) {
                                return parts.filter((s) => s !== tag).join(' + ');
                              }
                              return [...parts, tag].join(' + ');
                            })
                          }
                          className={`px-2 py-1 text-[11px] font-medium rounded border cursor-pointer ideal-pill-pop ${
                            active
                              ? 'bg-[#FFD000]/15 text-[#FFD000] border-[#FFD000]/45 font-semibold'
                              : 'bg-white/[0.06] text-slate-200 border-white/15 hover:text-[#FFD000]'
                          }`}
                        >
                          {active ? '✓ ' : '+ '}
                          {tag}
                        </button>
                      );
                    }
                  )}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowLabDetails((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-400 hover:text-[#FFD000] cursor-pointer"
            >
              {showLabDetails ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
              <span>
                {showLabDetails
                  ? 'Ocultar dados de laboratório e montagem'
                  : 'Onde será montado? (Oficina própria / Laboratório externo)'}
              </span>
            </button>

            {showLabDetails && (
              <div className="grid sm:grid-cols-3 gap-3 pt-2 border-t border-white/10 ideal-pop">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Montagem
                  </label>
                  <select
                    value={assemblyType}
                    onChange={(e) => {
                      const val = e.target.value as AssemblyType;
                      setAssemblyType(val);
                      if (val === 'montagem_propria') setLabName('Oficina Própria');
                    }}
                    className="w-full px-3 py-2 text-xs bg-[#0B0D11] text-white border border-white/15 rounded-lg focus:outline-none focus:border-[#FFD000]"
                  >
                    <option value="montagem_propria">Montagem na própria loja</option>
                    <option value="lab_externo">Laboratório externo</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Nome do laboratório
                  </label>
                  <input
                    maxLength={80}
                    value={labName}
                    onChange={(e) => setLabName(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-[#0B0D11] text-white border border-white/15 rounded-lg focus:outline-none focus:border-[#FFD000]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Código no laboratório
                  </label>
                  <input
                    maxLength={40}
                    value={labOrderCode}
                    onChange={(e) => setLabOrderCode(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono bg-[#0B0D11] text-white border border-white/15 rounded-lg focus:outline-none focus:border-[#FFD000]"
                  />
                </div>
              </div>
            )}
          </section>
        </div>

        {/* Coluna Direita (4 cols): Valor, Prazo e Botão Salvar */}
        <aside id="os-step-4" className="xl:col-span-4 tech-surface tech-reticle border border-white/10 rounded-xl p-5 space-y-5 xl:sticky xl:top-20 scroll-mt-20">
          <div className="flex items-center gap-2">
            <Wrench className="w-4 h-4 text-[#FFD000]" />
            <h2 className="font-display text-base font-semibold text-white">
              4. Valor e Entrega
            </h2>
          </div>

          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Valor Total (R$) *
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={totalAmount}
                  onChange={(e) => setTotalAmount(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm font-mono bg-[#0B0D11] text-white border border-white/15 rounded-lg focus:outline-none focus:border-[#FFD000]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Sinal pago hoje (R$)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={depositAmount}
                  onChange={(e) => setDepositAmount(e.target.value)}
                  className="w-full px-3 py-2.5 text-sm font-mono bg-[#0B0D11] text-white border border-white/15 rounded-lg focus:outline-none focus:border-[#FFD000]"
                />
              </div>
            </div>

            {totalNum > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {[
                  { label: 'Sem sinal', val: 0 },
                  { label: 'Sinal 50%', val: Number((totalNum / 2).toFixed(2)) },
                  { label: 'Pago total', val: totalNum },
                ].map((opt) => (
                  <button
                    key={opt.label}
                    type="button"
                    onClick={() => setDepositAmount(String(opt.val))}
                    className="px-2 py-1 text-[11px] font-medium text-slate-300 bg-white/[0.05] hover:text-[#FFD000] border border-white/15 rounded cursor-pointer ideal-pill-pop"
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}

            <div className="space-y-1.5">
              <label className="block text-xs font-medium text-slate-300">
                Data prevista para entrega
              </label>
              <input
                type="date"
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-[#0B0D11] text-white border border-white/15 rounded-lg focus:outline-none focus:border-[#FFD000]"
              />
              <div className="flex flex-wrap gap-1.5">
                {[
                  { label: 'Hoje', days: 0 },
                  { label: '2 dias', days: 2 },
                  { label: '4 dias', days: 4 },
                  { label: '7 dias', days: 7 },
                ].map((d) => {
                  const iso = addDaysISO(d.days);
                  return (
                    <button
                      key={d.label}
                      type="button"
                      onClick={() => setDueDate(iso)}
                      className={`px-2 py-1 text-[11px] font-medium rounded border cursor-pointer ideal-pill-pop ${
                        dueDate === iso
                          ? 'bg-[#FFD000]/15 text-[#FFD000] border-[#FFD000]/45 font-semibold'
                          : 'bg-white/[0.05] text-slate-300 border-white/15 hover:text-white'
                      }`}
                    >
                      {d.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowOrderExtras((v) => !v)}
              className="inline-flex items-center gap-1 text-xs font-medium text-slate-400 hover:text-[#FFD000] cursor-pointer"
            >
              {showOrderExtras ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
              <span>{showOrderExtras ? 'Ocultar opções extras' : 'Observações, loja e etapa inicial'}</span>
            </button>

            {showOrderExtras && (
              <div className="space-y-3 pt-1 border-t border-white/10 ideal-pop">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Etapa inicial
                  </label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as ServiceOrderStatus)}
                    className="w-full px-2.5 py-2 text-xs bg-[#0B0D11] text-white border border-white/15 rounded-lg focus:outline-none focus:border-[#FFD000]"
                  >
                    <option value="orcamento">{OS_STATUS_LABELS.orcamento}</option>
                    <option value="aprovado">{OS_STATUS_LABELS.aprovado}</option>
                  </select>
                  <p className="text-[11px] text-slate-400 mt-1">
                    Para enviar para <strong className="text-white">Em Montagem</strong>, confirme o pagamento ou crediário no Caixa.
                  </p>
                </div>

                {stores.length > 1 && (
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Unidade
                    </label>
                    <select
                      value={storeId}
                      onChange={(e) => setStoreId(e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-[#0B0D11] text-white border border-white/15 rounded-lg focus:outline-none focus:border-[#FFD000]"
                    >
                      {stores.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Observações do pedido
                  </label>
                  <textarea
                    rows={2}
                    maxLength={400}
                    value={orderNotes}
                    onChange={(e) => setOrderNotes(e.target.value)}
                    placeholder="Ajuste de haste, entrega urgente..."
                    className="w-full px-3 py-2 text-xs bg-[#0B0D11] text-white border border-white/15 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#FFD000]"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="border-t border-white/10 pt-4 space-y-2 text-sm">
            <div className="flex justify-between text-slate-400">
              <span>Total do pedido</span>
              <span className="font-mono font-medium text-white tabular-nums">
                {formatBRL(totalNum)}
              </span>
            </div>
            <div className="flex justify-between text-slate-400">
              <span>Sinal pago hoje</span>
              <span className="font-mono font-medium text-emerald-400 tabular-nums">
                {formatBRL(depositNum)}
              </span>
            </div>
            <div className="flex justify-between text-base font-bold text-white pt-1 border-t border-white/10">
              <span>Falta pagar na entrega</span>
              <span className="font-mono text-[#FFD000] tabular-nums">
                {formatBRL(balanceNum)}
              </span>
            </div>
          </div>

          <div className="space-y-2">
            <button
              type="submit"
              disabled={saving}
              onClick={() => {
                sendToPOSAfterSaveRef.current = false;
              }}
              className="w-full py-3 tech-btn-gold disabled:opacity-60 text-[#090B0E] text-sm font-semibold rounded-lg transition-all cursor-pointer"
            >
              {saving ? 'Salvando...' : 'Salvar Pedido (O.S.)'}
            </button>
            {onSendCreatedToPOS && (
              <button
                type="submit"
                disabled={saving}
                onClick={() => {
                  sendToPOSAfterSaveRef.current = true;
                }}
                className="w-full py-2.5 bg-[#FFD000]/15 border border-[#FFD000]/45 hover:bg-[#FFD000]/25 text-[#FFD000] text-xs font-semibold rounded-lg transition-colors cursor-pointer"
              >
                Salvar e Receber no Caixa
              </button>
            )}
            <button
              type="button"
              onClick={onCancel}
              className="w-full py-2 bg-transparent hover:bg-white/[0.05] text-slate-400 hover:text-white text-xs font-medium rounded-lg transition-colors cursor-pointer"
            >
              {isHomeView ? 'Ver pedidos em andamento' : 'Cancelar'}
            </button>
          </div>
        </aside>
      </div>
    </form>
  );
};
