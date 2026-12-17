import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Plus,
  Search,
  Printer,
  ArrowLeft,
  ArrowRight,
  ShoppingBag,
  X,
  Clock,
  AlertTriangle,
  Trash2,
  ShieldAlert,
  CheckCircle2,
  Banknote,
  MessageCircle,
  ShieldCheck,
  RotateCcw,
  Ban,
} from 'lucide-react';
import { deleteDoc, doc, serverTimestamp, updateDoc, writeBatch } from 'firebase/firestore';
import { db, getFriendlyFirestoreError, logFirestoreError, OperationType } from '../lib/firebase';
import { useToast } from '../lib/toast';
import { triggerSmartPrint } from '../lib/printHelper';
import { BRAND_LOGO_URL } from '../App';
import { IdealBrandMark } from './IdealBrandMark';
import { NewOrderWorkbench } from './NewOrderWorkbench';
import { QrCodeSvg } from './QrCodeSvg';
import {
  AssemblyType,
  AuditActionType,
  Customer,
  LENS_TYPE_LABELS,
  OS_STATUS_LABELS,
  OS_STATUS_ORDER,
  Prescription,
  Product,
  Sale,
  ServiceOrder,
  ServiceOrderStatus,
  Shop,
  StaffMember,
  StoreUnit,
  addDaysISO,
  appendStageHistory,
  buildWhatsAppHref,
  formatBRL,
  formatDateBR,
  isOrderPaidInFinance,
  isValidWhatsAppPhone,
  nowTimeBR,
  parseStageHistory,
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
  orders: ServiceOrder[];
  sales: Sale[];
  activeStaff?: StaffMember;
  activeStoreId: string;
  initialViewMode?: 'pipeline' | 'table';
  prefillOrder?: { customer: Customer; prescription?: Prescription } | null;
  openNewWorkbenchSignal?: number;
  onClearPrefill: () => void;
  onSendOrderToPOS: (order: ServiceOrder) => void;
  onLogAudit?: (params: {
    action: AuditActionType;
    targetType: string;
    targetLabel: string;
    details: string;
    storeId?: string;
  }) => Promise<void> | void;
}

const NEXT_STAGE_SHORT_LABEL: Partial<Record<ServiceOrderStatus, string>> = {
  orcamento: 'Converter em OS',
  aprovado: 'Em Montagem',
  laboratorio: 'Em Montagem',
  lente_chegou: 'Em Montagem',
  montagem: 'Conferência',
  conferencia: 'Pronto (Conferir)',
  pronto: 'Entregue',
};

const FINANCE_REQUIRED_STAGES: ServiceOrderStatus[] = [
  'montagem',
  'conferencia',
  'pronto',
  'entregue',
];

function getNextStage(status: ServiceOrderStatus): ServiceOrderStatus | null {
  if (status === 'laboratorio' || status === 'lente_chegou') {
    return 'montagem';
  }
  const idx = OS_STATUS_ORDER.indexOf(status);
  if (idx === -1 || idx >= OS_STATUS_ORDER.length - 1) return null;
  return OS_STATUS_ORDER[idx + 1];
}

const OsBarcodeSvg: React.FC<{ code: string }> = ({ code }) => {
  const bars: { x: number; w: number }[] = [];
  let cursor = 2;
  const normalized = (code || 'OS-0000').slice(0, 18);
  for (let i = 0; i < normalized.length; i++) {
    const c = normalized.charCodeAt(i);
    const w1 = (c % 2) + 1;
    const g1 = ((c >> 2) % 2) + 1;
    const w2 = ((c >> 3) % 2) + 1;
    bars.push({ x: cursor, w: w1 });
    cursor += w1 + g1;
    bars.push({ x: cursor, w: w2 });
    cursor += w2 + 2;
  }
  return (
    <svg
      viewBox={`0 0 ${Math.max(100, cursor + 2)} 28`}
      className="w-36 h-7 text-slate-900"
      aria-label={`Código de barras ${code}`}
    >
      {bars.map((b, i) => (
        <rect key={i} x={b.x} y={2} width={b.w} height={22} fill="currentColor" />
      ))}
    </svg>
  );
};

export const ServiceOrdersView: React.FC<Props> = ({
  uid,
  shop,
  stores,
  staff,
  customers,
  prescriptions,
  products,
  orders,
  sales,
  activeStaff,
  activeStoreId,
  initialViewMode = 'pipeline',
  prefillOrder,
  openNewWorkbenchSignal,
  onClearPrefill,
  onSendOrderToPOS,
  onLogAudit,
}) => {
  const { notify } = useToast();
  const actionLockRef = useRef(false);
  const [creatingNew, setCreatingNew] = useState(false);
  const [initialCustomer, setInitialCustomer] = useState<Customer | null>(null);
  const [initialRx, setInitialRx] = useState<Prescription | null>(null);

  const [viewMode, setViewMode] = useState<'pipeline' | 'table'>(initialViewMode);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [editingOrder, setEditingOrder] = useState<ServiceOrder | null>(null);
  const [deleteConfirmOrder, setDeleteConfirmOrder] = useState<ServiceOrder | null>(null);
  const [deletingOrder, setDeletingOrder] = useState(false);
  const [printOrder, setPrintOrder] = useState<ServiceOrder | null>(null);
  const printSheetRef = useRef<HTMLDivElement>(null);
  const [logoError, setLogoError] = useState(false);
  const [saving, setSaving] = useState(false);

  // Modal obrigatório de Conferência Técnica (Lensômetro) antes de liberar "Pronto"
  const [lensometryOrder, setLensometryOrder] = useState<ServiceOrder | null>(null);
  const [chkGrau, setChkGrau] = useState(false);
  const [chkEixo, setChkEixo] = useState(false);
  const [chkDnpAltura, setChkDnpAltura] = useState(false);
  const [chkAlinhamento, setChkAlinhamento] = useState(false);
  const [chkSemRiscos, setChkSemRiscos] = useState(false);
  const [chkBy, setChkBy] = useState(activeStaff?.name || 'Oficina Própria');
  const [chkNotes, setChkNotes] = useState('');

  const isManager = activeStaff?.role === 'gerente';
  const sellers = staff.filter((s) => s.active && (s.role === 'vendedor' || s.role === 'gerente'));
  const assemblers = staff.filter((s) => s.active && s.role === 'montador');

  const [oStoreId, setOStoreId] = useState(stores[0]?.id || 'store_matriz');
  const [oRxId, setORxId] = useState('');
  const [oSellerId, setOSellerId] = useState('');
  const [oAssemblerName, setOAssemblerName] = useState('');
  const [oFrameDesc, setOFrameDesc] = useState('');
  const [oLensDesc, setOLensDesc] = useState('');
  const [oTreatments, setOTreatments] = useState('');
  const [oAssemblyType, setOAssemblyType] = useState<AssemblyType>('montagem_propria');
  const [oLabName, setOLabName] = useState('Oficina Própria');
  const [oLabCode, setOLabCode] = useState('');
  const [oDueDate, setODueDate] = useState(addDaysISO(5));
  const [oStatus, setOStatus] = useState<ServiceOrderStatus>('orcamento');
  const [oTotal, setOTotal] = useState('0');
  const [oDeposit, setODeposit] = useState('0');
  const [oNotes, setONotes] = useState('');

  useEffect(() => {
    if (prefillOrder) {
      setInitialCustomer(prefillOrder.customer);
      setInitialRx(prefillOrder.prescription || null);
      setCreatingNew(true);
      onClearPrefill();
    }
  }, [prefillOrder, onClearPrefill]);

  useEffect(() => {
    setViewMode(initialViewMode);
  }, [initialViewMode]);

  useEffect(() => {
    if (openNewWorkbenchSignal && openNewWorkbenchSignal > 0) {
      setInitialCustomer(null);
      setInitialRx(null);
      setCreatingNew(true);
    }
  }, [openNewWorkbenchSignal]);

  const filteredOrders = useMemo(() => {
    return orders
      .filter((o) => activeStoreId === 'all' || o.storeId === activeStoreId)
      .filter((o) => statusFilter === 'all' || o.status === statusFilter)
      .filter((o) => {
        const q = search.trim().toLowerCase();
        if (!q) return true;
        return (
          o.orderNumber.toLowerCase().includes(q) ||
          o.customerName.toLowerCase().includes(q) ||
          (o.labOrderCode || '').toLowerCase().includes(q) ||
          o.frameDescription.toLowerCase().includes(q)
        );
      });
  }, [orders, activeStoreId, statusFilter, search]);

  const openEditModal = (o: ServiceOrder) => {
    setEditingOrder(o);
    setOStoreId(o.storeId);
    setORxId(o.prescriptionId || '');
    setOSellerId(o.sellerId || '');
    setOAssemblerName(o.assemblerName || assemblers[0]?.name || '');
    setOFrameDesc(o.frameDescription);
    setOLensDesc(o.lensDescription);
    setOTreatments(o.treatments || '');
    setOAssemblyType(o.assemblyType);
    setOLabName(o.labName || 'Oficina Própria');
    setOLabCode(o.labOrderCode || '');
    setODueDate(o.dueDate || addDaysISO(5));
    setOStatus(o.status);
    setOTotal(String(o.totalAmount));
    setODeposit(String(o.depositAmount));
    setONotes(o.notes || '');
  };

  const openLensometryModal = (order: ServiceOrder) => {
    setLensometryOrder(order);
    setChkGrau(false);
    setChkEixo(false);
    setChkDnpAltura(false);
    setChkAlinhamento(false);
    setChkSemRiscos(false);
    setChkBy(activeStaff?.name || order.assemblerName || 'Oficina Própria');
    setChkNotes('');
  };

  const handleConfirmLensometry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lensometryOrder || actionLockRef.current) return;
    if (!chkGrau || !chkEixo || !chkDnpAltura || !chkAlinhamento || !chkSemRiscos) {
      notify('Marque todos os 5 itens obrigatórios do lensômetro antes de liberar para retirada.', 'error');
      return;
    }
    const checker = chkBy.trim().slice(0, 80) || activeStaff?.name || 'Conferente';
    const nextHistory = appendStageHistory(lensometryOrder.stageHistory, {
      stage: 'pronto',
      at: `${todayISO()} ${nowTimeBR()}`,
      by: checker,
      note: 'Conferência óptica aprovada',
    });
    const summary = `Conferência OK (Grau, Eixo, DNP/Altura, Alinhamento, Sem riscos)${chkNotes.trim() ? ` · ${chkNotes.trim()}` : ''}`.slice(0, 300);

    actionLockRef.current = true;
    setSaving(true);
    try {
      await updateDoc(doc(db, 'shops', shop.id, 'serviceOrders', lensometryOrder.id), {
        status: 'pronto',
        stageHistory: nextHistory,
        lensometryChecked: true,
        lensometrySummary: summary,
        lensometryCheckedBy: checker,
        updatedAt: serverTimestamp(),
      });
      notify(`${lensometryOrder.orderNumber} aprovada na conferência óptica e pronta p/ retirada!`);
      setLensometryOrder(null);
    } catch (err) {
      notify(getFriendlyFirestoreError(err), 'error');
      logFirestoreError(
        err,
        OperationType.UPDATE,
        `shops/${shop.id}/serviceOrders/${lensometryOrder.id}`
      );
    } finally {
      setSaving(false);
      actionLockRef.current = false;
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingOrder || actionLockRef.current) return;

    if (editingOrder.status === 'entregue' && oStatus !== 'garantia') {
      notify(
        'O.S. já entregue está bloqueada para alteração. Para retrabalho, selecione a etapa "Garantia / Refação".',
        'error'
      );
      return;
    }

    if (!oFrameDesc.trim() || !oLensDesc.trim()) {
      notify('Informe a descrição da armação e da lente antes de salvar.', 'error');
      return;
    }

    const totalNum = Math.max(0, Number(oTotal) || 0);
    const depositNum = Math.max(0, Number(oDeposit) || 0);
    if (depositNum > totalNum && totalNum > 0) {
      notify('A entrada não pode ser maior que o valor total da O.S.', 'error');
      return;
    }

    if (oStatus === 'pronto' && !editingOrder.lensometryChecked) {
      notify('Para mover para "Pronto p/ Retirada", conclua o checklist obrigatório do lensômetro.', 'error');
      const target = editingOrder;
      setEditingOrder(null);
      openLensometryModal(target);
      return;
    }

    if (FINANCE_REQUIRED_STAGES.includes(oStatus) && !isOrderPaidInFinance(editingOrder, sales)) {
      notify(
        'Pagamento ou crediário não registrado no Financeiro. Confirme no Caixa antes de enviar para Em Montagem.',
        'error'
      );
      return;
    }

    const resolvedStoreId = oStoreId || stores[0]?.id || 'store_matriz';
    const seller = staff.find((s) => s.id === oSellerId);
    const nextHistory =
      oStatus !== editingOrder.status
        ? appendStageHistory(editingOrder.stageHistory, {
            stage: oStatus,
            at: `${todayISO()} ${nowTimeBR()}`,
            by: activeStaff?.name || seller?.name || 'Balcão',
          })
        : editingOrder.stageHistory || '';

    actionLockRef.current = true;
    setSaving(true);
    try {
      await updateDoc(doc(db, 'shops', shop.id, 'serviceOrders', editingOrder.id), {
        storeId: resolvedStoreId,
        prescriptionId: oRxId,
        prescriptionSummary: editingOrder.prescriptionSummary || '',
        sellerId: seller?.id || '',
        sellerName: (seller?.name || '').slice(0, 80),
        assemblerName: oAssemblerName.trim().slice(0, 80),
        frameDescription: (oFrameDesc.trim() || 'Armação própria').slice(0, 120),
        frameProductId: editingOrder.frameProductId || '',
        lensDescription: (oLensDesc.trim() || 'Lente oftálmica').slice(0, 160),
        treatments: oTreatments.trim().slice(0, 120),
        assemblyType: oAssemblyType,
        labName: oLabName.trim().slice(0, 80),
        labOrderCode: oLabCode.trim().slice(0, 40),
        dueDate: oDueDate.slice(0, 12),
        status: oStatus,
        stageHistory: nextHistory,
        totalAmount: totalNum,
        depositAmount: depositNum,
        whatsappNotified: editingOrder.whatsappNotified,
        notes: oNotes.trim().slice(0, 400),
        updatedAt: serverTimestamp(),
      });
      notify(`${editingOrder.orderNumber} atualizada!`);
      setEditingOrder(null);
    } catch (error) {
      notify(getFriendlyFirestoreError(error), 'error');
      logFirestoreError(
        error,
        OperationType.UPDATE,
        `shops/${shop.id}/serviceOrders/${editingOrder.id}`
      );
    } finally {
      setSaving(false);
      actionLockRef.current = false;
    }
  };

  const advanceStatus = async (order: ServiceOrder) => {
    if (actionLockRef.current) return;
    const nextStatus = getNextStage(order.status);
    if (!nextStatus) return;

    if (
      FINANCE_REQUIRED_STAGES.includes(nextStatus) &&
      !isOrderPaidInFinance(order, sales)
    ) {
      notify(
        'Pagamento ou crediário não registrado no Financeiro. Confirme no Caixa antes de enviar para Em Montagem.',
        'error'
      );
      return;
    }

    if (nextStatus === 'pronto' && !order.lensometryChecked) {
      openLensometryModal(order);
      return;
    }

    const nextHistory = appendStageHistory(order.stageHistory, {
      stage: nextStatus,
      at: `${todayISO()} ${nowTimeBR()}`,
      by: activeStaff?.name || 'Balcão',
    });

    actionLockRef.current = true;
    try {
      if (nextStatus === 'entregue') {
        const batch = writeBatch(db);
        const prod = order.frameProductId
          ? products.find((p) => p.id === order.frameProductId)
          : undefined;
        batch.update(doc(db, 'shops', shop.id, 'serviceOrders', order.id), {
          status: 'entregue',
          stageHistory: nextHistory,
          stockDeducted: true,
          frameReserved: false,
          updatedAt: serverTimestamp(),
        });
        if (
          prod &&
          prod.category !== 'servico' &&
          prod.createdAt &&
          prod.barcode &&
          prod.sku &&
          prod.storeId
        ) {
          const nextStock = !order.stockDeducted
            ? Math.max(0, prod.stockQty - 1)
            : prod.stockQty;
          const nextReserved = order.frameReserved
            ? Math.max(0, (prod.reservedQty || 0) - 1)
            : prod.reservedQty || 0;
          batch.update(doc(db, 'shops', shop.id, 'products', prod.id), {
            stockQty: nextStock,
            reservedQty: nextReserved,
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      } else {
        await updateDoc(doc(db, 'shops', shop.id, 'serviceOrders', order.id), {
          status: nextStatus,
          stageHistory: nextHistory,
          updatedAt: serverTimestamp(),
        });
      }
      notify(
        order.status === 'orcamento'
          ? `Orçamento ${order.orderNumber} convertido em Ordem de Serviço!`
          : `${order.orderNumber} movida para "${OS_STATUS_LABELS[nextStatus]}".`
      );
    } catch (error) {
      notify(getFriendlyFirestoreError(error), 'error');
      logFirestoreError(
        error,
        OperationType.UPDATE,
        `shops/${shop.id}/serviceOrders/${order.id}`
      );
    } finally {
      actionLockRef.current = false;
    }
  };

  const revertStatus = async (order: ServiceOrder) => {
    if (actionLockRef.current) return;
    const idx = OS_STATUS_ORDER.indexOf(order.status);
    if (idx <= 0) return;
    const prevStatus = OS_STATUS_ORDER[idx - 1];
    const nextHistory = appendStageHistory(order.stageHistory, {
      stage: prevStatus,
      at: `${todayISO()} ${nowTimeBR()}`,
      by: activeStaff?.name || 'Balcão',
      note: 'Retorno de etapa',
    });
    actionLockRef.current = true;
    try {
      await updateDoc(doc(db, 'shops', shop.id, 'serviceOrders', order.id), {
        status: prevStatus,
        stageHistory: nextHistory,
        updatedAt: serverTimestamp(),
      });
      notify(`${order.orderNumber} retornada para "${OS_STATUS_LABELS[prevStatus]}".`, 'info');
    } catch (error) {
      notify(getFriendlyFirestoreError(error), 'error');
      logFirestoreError(
        error,
        OperationType.UPDATE,
        `shops/${shop.id}/serviceOrders/${order.id}`
      );
    } finally {
      actionLockRef.current = false;
    }
  };

  const markWhatsappNotified = async (order: ServiceOrder) => {
    if (order.whatsappNotified) return;
    try {
      await updateDoc(doc(db, 'shops', shop.id, 'serviceOrders', order.id), {
        whatsappNotified: true,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // ignora erro secundário de flag ao abrir link externo
    }
  };

  const handleOpenWarranty = async (order: ServiceOrder) => {
    if (actionLockRef.current) return;
    actionLockRef.current = true;
    try {
      const nextHistory = appendStageHistory(order.stageHistory, {
        stage: 'garantia',
        at: `${todayISO()} ${nowTimeBR()}`,
        by: activeStaff?.name || 'Balcão',
        note: 'Garantia / Refação acionada',
      });
      await updateDoc(doc(db, 'shops', shop.id, 'serviceOrders', order.id), {
        status: 'garantia',
        stageHistory: nextHistory,
        updatedAt: serverTimestamp(),
      });
      notify(`${order.orderNumber} marcada como Garantia / Refação.`, 'info');
    } catch (err) {
      notify(getFriendlyFirestoreError(err), 'error');
      logFirestoreError(err, OperationType.UPDATE, `shops/${shop.id}/serviceOrders/${order.id}`);
    } finally {
      actionLockRef.current = false;
    }
  };

  const handleCancelOrder = async (order: ServiceOrder) => {
    if (actionLockRef.current || order.status === 'entregue' || order.status === 'cancelado') return;
    actionLockRef.current = true;
    setSaving(true);
    try {
      const batch = writeBatch(db);
      const nextHistory = appendStageHistory(order.stageHistory, {
        stage: 'cancelado',
        at: `${todayISO()} ${nowTimeBR()}`,
        by: activeStaff?.name || 'Balcão',
        note: 'O.S. cancelada',
      });
      batch.update(doc(db, 'shops', shop.id, 'serviceOrders', order.id), {
        status: 'cancelado',
        stageHistory: nextHistory,
        updatedAt: serverTimestamp(),
      });
      if (order.frameProductId && order.frameReserved && !order.stockDeducted) {
        const prod = products.find((p) => p.id === order.frameProductId);
        if (
          prod &&
          prod.category !== 'servico' &&
          prod.createdAt &&
          prod.barcode &&
          prod.sku &&
          prod.storeId
        ) {
          batch.update(doc(db, 'shops', shop.id, 'products', prod.id), {
            reservedQty: Math.max(0, (prod.reservedQty || 0) - 1),
            updatedAt: serverTimestamp(),
          });
        }
      }
      await batch.commit();
      await onLogAudit?.({
        action: 'cancelamento_os',
        targetType: 'serviceOrder',
        targetLabel: order.orderNumber,
        details: `O.S. de ${order.customerName} (${formatBRL(order.totalAmount)}) cancelada.`,
        storeId: order.storeId,
      });
      notify(`${order.orderNumber} cancelada e reserva liberada.`, 'info');
      setEditingOrder(null);
    } catch (err) {
      notify(getFriendlyFirestoreError(err), 'error');
      logFirestoreError(err, OperationType.UPDATE, `shops/${shop.id}/serviceOrders/${order.id}`);
    } finally {
      setSaving(false);
      actionLockRef.current = false;
    }
  };

  const handleConfirmDeleteOrder = async () => {
    if (!deleteConfirmOrder || !isManager || actionLockRef.current) return;
    actionLockRef.current = true;
    setDeletingOrder(true);
    try {
      if (
        deleteConfirmOrder.frameProductId &&
        deleteConfirmOrder.frameReserved &&
        !deleteConfirmOrder.stockDeducted
      ) {
        const prod = products.find((p) => p.id === deleteConfirmOrder.frameProductId);
        if (
          prod &&
          prod.category !== 'servico' &&
          prod.createdAt &&
          prod.barcode &&
          prod.sku &&
          prod.storeId
        ) {
          await updateDoc(doc(db, 'shops', shop.id, 'products', prod.id), {
            reservedQty: Math.max(0, (prod.reservedQty || 0) - 1),
            updatedAt: serverTimestamp(),
          }).catch(() => undefined);
        }
      }
      await deleteDoc(doc(db, 'shops', shop.id, 'serviceOrders', deleteConfirmOrder.id));
      await onLogAudit?.({
        action: 'exclusao_os',
        targetType: 'serviceOrder',
        targetLabel: deleteConfirmOrder.orderNumber,
        details: `O.S. de ${deleteConfirmOrder.customerName} (${formatBRL(deleteConfirmOrder.totalAmount)}) excluída pelo gerente.`,
        storeId: deleteConfirmOrder.storeId,
      });
      notify(`${deleteConfirmOrder.orderNumber} excluída pelo gerente.`, 'info');
      setDeleteConfirmOrder(null);
    } catch (error) {
      notify(getFriendlyFirestoreError(error), 'error');
      logFirestoreError(
        error,
        OperationType.DELETE,
        `shops/${shop.id}/serviceOrders/${deleteConfirmOrder.id}`
      );
    } finally {
      setDeletingOrder(false);
      actionLockRef.current = false;
    }
  };

  const today = todayISO();

  const printRx = useMemo(
    () =>
      printOrder?.prescriptionId
        ? prescriptions.find((p) => p.id === printOrder.prescriptionId) || null
        : null,
    [printOrder, prescriptions]
  );

  const printFrameProduct = useMemo(
    () =>
      printOrder?.frameProductId
        ? products.find((p) => p.id === printOrder.frameProductId) || null
        : null,
    [printOrder, products]
  );

  if (creatingNew) {
    return (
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
        initialCustomer={initialCustomer}
        initialPrescription={initialRx}
        onCancel={() => setCreatingNew(false)}
        onCreated={() => setCreatingNew(false)}
        onLogAudit={onLogAudit}
      />
    );
  }

  return (
    <div className="space-y-6 ideal-pop">
      {/* Cabeçalho */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 no-print">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">
            {viewMode === 'table'
              ? 'Pedidos e Ordens de Serviço'
              : 'Etapas O.S., Laboratório & Lensômetro'}
          </h1>
          <p className="text-sm text-slate-400">
            Fluxo ótico: Orçamento → Aguardando Lab → Em Montagem → Conferência Técnica → Pronto p/ Retirada → Entregue.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setInitialCustomer(null);
            setInitialRx(null);
            setCreatingNew(true);
          }}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold tech-btn-gold rounded-lg transition-all cursor-pointer whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>Nova OS + Receita</span>
        </button>
      </div>

      {/* Filtros e Modo de Visualização */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 no-print">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <div className="relative flex-1 min-w-[220px] max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar OS, cliente, armação ou cód..."
              className="w-full pl-9 pr-3 py-2 text-sm bg-[#050506] text-slate-100 border border-[#D4AF37]/25 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-3 py-2 text-sm bg-[#050506] text-slate-100 border border-[#D4AF37]/25 rounded-lg focus:outline-none focus:border-[#F5C451]"
          >
            <option value="all">Todas as etapas</option>
            {OS_STATUS_ORDER.map((st) => (
              <option key={st} value={st}>
                {OS_STATUS_LABELS[st]}
              </option>
            ))}
            <option value="garantia">{OS_STATUS_LABELS.garantia}</option>
            <option value="cancelado">{OS_STATUS_LABELS.cancelado}</option>
          </select>
        </div>

        <div className="flex items-center gap-1 p-1 tech-surface border border-[#D4AF37]/20 rounded-lg w-fit">
          <button
            type="button"
            onClick={() => setViewMode('pipeline')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ideal-pill-pop ${
              viewMode === 'pipeline'
                ? 'tech-nav-active font-semibold shadow-xs'
                : 'text-slate-300 hover:text-white hover:bg-white/[0.05]'
            }`}
          >
            Quadro por Etapas (6)
          </button>
          <button
            type="button"
            onClick={() => setViewMode('table')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ideal-pill-pop ${
              viewMode === 'table'
                ? 'tech-nav-active font-semibold shadow-xs'
                : 'text-slate-300 hover:text-white hover:bg-white/[0.05]'
            }`}
          >
            Lista Detalhada
          </button>
        </div>
      </div>

      {/* Visualização Pipeline / Quadro (6 etapas POP + Conferência Técnica) */}
      {viewMode === 'pipeline' ? (
        <div className="space-y-4 no-print">
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3.5">
            {OS_STATUS_ORDER.map((stage) => {
              const stageOrders = filteredOrders.filter((o) =>
                stage === 'aprovado'
                  ? o.status === 'aprovado' || o.status === 'laboratorio' || o.status === 'lente_chegou'
                  : o.status === stage
              );
              const isTerminal = stage === 'entregue';
              return (
                <div
                  key={stage}
                  className="tech-surface tech-reticle border border-[#D4AF37]/20 rounded-xl p-3 space-y-3"
                >
                  <div className="flex items-center justify-between border-b border-[#D4AF37]/20 pb-2">
                    <span className="font-display text-xs font-bold uppercase tracking-wide text-white">
                      {OS_STATUS_LABELS[stage]}
                    </span>
                    <span className="font-mono text-xs font-bold text-[#F5C451] tabular-nums">
                      {stageOrders.length}
                    </span>
                  </div>

                  {stageOrders.length === 0 ? (
                    <p className="text-xs text-slate-500 py-4 text-center">Sem pedidos</p>
                  ) : (
                    <div className="space-y-2.5">
                      {stageOrders.map((order) => {
                        const remaining = Math.max(0, order.totalAmount - order.depositAmount);
                        const stageIdx = OS_STATUS_ORDER.indexOf(order.status);
                        const isPaid = isOrderPaidInFinance(order, sales);
                        const nextStage = getNextStage(order.status);
                        const nextShort = NEXT_STAGE_SHORT_LABEL[order.status];
                        const needsPaymentFirst =
                          nextStage !== null &&
                          FINANCE_REQUIRED_STAGES.includes(nextStage) &&
                          !isPaid;
                        const isOverdue = !isTerminal && Boolean(order.dueDate) && order.dueDate! < today;
                        const isDueToday = !isTerminal && order.dueDate === today;

                        return (
                          <div
                            key={order.id}
                            className="tech-inset border border-[#D4AF37]/20 rounded-lg p-2.5 space-y-2 hover:border-[#F5C451]/50 transition-colors ideal-card-pop"
                          >
                            <div className="flex items-center justify-between gap-1 text-[11px]">
                              <span className="font-mono font-bold text-[#F5C451] tabular-nums">
                                {order.orderNumber}
                              </span>
                              <span
                                className={`inline-flex items-center gap-1 font-mono tabular-nums ${
                                  isOverdue
                                    ? 'text-rose-400 font-semibold'
                                    : isDueToday
                                    ? 'text-[#F5C451] font-semibold'
                                    : 'text-slate-400'
                                }`}
                              >
                                {isOverdue ? (
                                  <AlertTriangle className="w-3 h-3" />
                                ) : isDueToday ? (
                                  <Clock className="w-3 h-3" />
                                ) : null}
                                {isOverdue
                                  ? `Atrasada · ${formatDateBR(order.dueDate)}`
                                  : isDueToday
                                  ? 'Entrega hoje'
                                  : formatDateBR(order.dueDate)}
                              </span>
                            </div>

                            <div>
                              <p className="text-xs font-semibold text-white truncate">
                                {order.customerName}
                              </p>
                              <p className="text-[11px] text-slate-300 truncate">
                                {order.frameDescription}
                                {order.frameReserved && !order.stockDeducted ? ' · Res.' : ''}
                              </p>
                              <p className="text-[11px] text-slate-400 truncate">
                                {order.lensDescription}
                              </p>
                              {order.prescriptionSummary && (
                                <p className="text-[10px] font-mono text-slate-400 truncate mt-0.5">
                                  {order.prescriptionSummary}
                                </p>
                              )}
                            </div>

                            <div className="text-[11px] text-slate-400 flex items-center justify-between">
                              <span className="truncate">
                                {order.assemblyType === 'montagem_propria'
                                  ? 'Oficina própria'
                                  : `Lab: ${order.labName || 'Externo'}`}
                              </span>
                              <span className="font-mono font-semibold text-white tabular-nums">
                                {formatBRL(order.totalAmount)}
                              </span>
                            </div>

                            <div className="flex items-center justify-between gap-1 text-[10px]">
                              {isPaid ? (
                                <span className="inline-flex items-center gap-1 text-emerald-400 font-medium">
                                  <CheckCircle2 className="w-3 h-3" />
                                  Financeiro OK
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-[#F5C451] font-medium">
                                  <Banknote className="w-3 h-3" />
                                  Caixa Pend.
                                </span>
                              )}
                              {remaining > 0 && (
                                <span className="font-mono text-[#F5C451] tabular-nums">
                                  Saldo {formatBRL(remaining)}
                                </span>
                              )}
                            </div>

                            {order.paymentMethod === 'crediario' && (
                              <div className="text-[10px] font-mono text-slate-300 bg-[#F5C451]/10 border border-[#F5C451]/30 rounded px-1.5 py-0.5 tabular-nums">
                                Crediário {order.installmentsCount || 1}x · Completo{' '}
                                <strong className="text-[#F5C451]">{formatBRL(order.totalAmount)}</strong>
                              </div>
                            )}

                            {order.lensometryChecked && (
                              <div className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-300 bg-emerald-500/12 border border-emerald-500/35 rounded px-1.5 py-0.5">
                                <ShieldCheck className="w-3 h-3" />
                                <span>Lensômetro OK</span>
                              </div>
                            )}

                            <div className="flex flex-wrap items-center gap-1 pt-2 border-t border-[#D4AF37]/20">
                              {stageIdx > 0 && !isTerminal && (
                                <button
                                  type="button"
                                  onClick={() => revertStatus(order)}
                                  title="Recuar para etapa anterior"
                                  aria-label={`Recuar etapa da ${order.orderNumber}`}
                                  className="p-1 text-xs text-slate-300 hover:text-white bg-white/[0.04] border border-[#D4AF37]/25 rounded hover:bg-white/[0.08] cursor-pointer"
                                >
                                  <ArrowLeft className="w-3 h-3" />
                                </button>
                              )}
                              {!isTerminal && nextStage && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    needsPaymentFirst ? onSendOrderToPOS(order) : advanceStatus(order)
                                  }
                                  title={
                                    needsPaymentFirst
                                      ? 'Confirme o pagamento ou crediário no Caixa antes de montar'
                                      : `Avançar para ${OS_STATUS_LABELS[nextStage]}`
                                  }
                                  className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded cursor-pointer ${
                                    needsPaymentFirst
                                      ? 'bg-[#F5C451]/12 text-[#F5C451] border border-[#F5C451]/40 hover:bg-[#F5C451]/20'
                                      : 'tech-btn-gold'
                                  }`}
                                >
                                  <span>
                                    {needsPaymentFirst
                                      ? 'Pagar no Caixa'
                                      : order.status === 'orcamento'
                                      ? 'Converter em OS'
                                      : `→ ${nextShort}`}
                                  </span>
                                  <ArrowRight className="w-3 h-3" />
                                </button>
                              )}
                              {stage === 'pronto' && isValidWhatsAppPhone(order.customerPhone) && (
                                <a
                                  href={buildWhatsAppHref(
                                    order.customerPhone,
                                    `Olá, ${order.customerName.split(' ')[0]}! Seus óculos da ${order.orderNumber} já passaram pela conferência técnica na ${shop.name} e estão prontos para retirada!`
                                  )}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={() => markWhatsappNotified(order)}
                                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-emerald-300 bg-emerald-500/12 border border-emerald-500/35 rounded hover:bg-emerald-500/20"
                                  title="Notificar cliente no WhatsApp que está pronto"
                                >
                                  <MessageCircle className="w-3 h-3" />
                                  <span>{order.whatsappNotified ? 'Reavisar' : 'Avisar Pronto'}</span>
                                </a>
                              )}
                              {isTerminal && (
                                <button
                                  type="button"
                                  onClick={() => handleOpenWarranty(order)}
                                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#F5C451] bg-[#F5C451]/12 border border-[#F5C451]/35 rounded hover:bg-[#F5C451]/20 cursor-pointer"
                                  title="Acionar Garantia / Refação"
                                >
                                  <RotateCcw className="w-3 h-3" />
                                  <span>Garantia</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => openEditModal(order)}
                                className="px-1.5 py-1 text-[11px] font-medium text-slate-300 hover:text-white cursor-pointer"
                              >
                                Detalhes
                              </button>
                              <button
                                type="button"
                                onClick={() => setPrintOrder(order)}
                                title="Imprimir Ficha de Montagem"
                                aria-label={`Imprimir ${order.orderNumber}`}
                                className="p-1 text-slate-400 hover:text-white cursor-pointer"
                              >
                                <Printer className="w-3.5 h-3.5" />
                              </button>
                              {!isPaid && !isTerminal && (
                                <button
                                  type="button"
                                  onClick={() => onSendOrderToPOS(order)}
                                  title="Cobrar no PDV"
                                  aria-label={`Cobrar ${order.orderNumber} no PDV`}
                                  className="p-1 text-[#F5C451] hover:text-white cursor-pointer"
                                >
                                  <ShoppingBag className="w-3.5 h-3.5" />
                                </button>
                              )}
                              {isManager && (
                                <button
                                  type="button"
                                  onClick={() => setDeleteConfirmOrder(order)}
                                  title="Excluir OS (somente Gerente)"
                                  aria-label={`Excluir ${order.orderNumber}`}
                                  className="p-1 text-slate-500 hover:text-rose-400 cursor-pointer ml-auto"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Garantias e Cancelamentos */}
          {filteredOrders.some((o) => o.status === 'garantia' || o.status === 'cancelado') && (
            <div className="tech-surface border border-[#D4AF37]/20 rounded-xl p-4 space-y-2.5">
              <h3 className="font-display text-xs font-bold uppercase tracking-wider text-slate-300">
                Garantia / Refação e Canceladas
              </h3>
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {filteredOrders
                  .filter((o) => o.status === 'garantia' || o.status === 'cancelado')
                  .map((order) => (
                    <div
                      key={order.id}
                      className="flex items-center justify-between gap-2 p-2.5 rounded-lg border border-[#D4AF37]/20 tech-inset text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-mono font-bold text-white">
                          {order.orderNumber} · {OS_STATUS_LABELS[order.status]}
                        </p>
                        <p className="text-slate-400 truncate">
                          {order.customerName} · {order.frameDescription}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => openEditModal(order)}
                        className="px-2 py-1 text-[11px] font-medium text-slate-200 bg-white/[0.05] border border-[#D4AF37]/25 rounded hover:bg-white/[0.1] cursor-pointer shrink-0"
                      >
                        Ver
                      </button>
                    </div>
                  ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        /* Visualização Lista */
        <div className="tech-surface border border-[#D4AF37]/20 rounded-xl overflow-hidden no-print">
          {filteredOrders.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-400">
              Nenhuma ordem de serviço encontrada.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="tech-thead border-b border-[#D4AF37]/20 text-xs text-slate-400">
                  <tr>
                    <th className="text-left font-semibold px-4 py-2.5">OS</th>
                    <th className="text-left font-semibold px-4 py-2.5">Cliente</th>
                    <th className="text-left font-semibold px-4 py-2.5">Armação / Lente</th>
                    <th className="text-left font-semibold px-4 py-2.5">Financeiro</th>
                    <th className="text-left font-semibold px-4 py-2.5">Etapa</th>
                    <th className="text-right font-semibold px-4 py-2.5">Total</th>
                    <th className="text-right font-semibold px-4 py-2.5">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {filteredOrders.map((order) => {
                    const isPaid = isOrderPaidInFinance(order, sales);
                    const nextStage = getNextStage(order.status);
                    const nextShort = NEXT_STAGE_SHORT_LABEL[order.status];
                    const needsPaymentFirst =
                      nextStage !== null &&
                      FINANCE_REQUIRED_STAGES.includes(nextStage) &&
                      !isPaid;
                    return (
                      <tr key={order.id} className="hover:bg-white/[0.03]">
                        <td className="px-4 py-3 font-mono text-xs font-bold text-[#F5C451] tabular-nums">
                          {order.orderNumber}
                        </td>
                        <td className="px-4 py-3">
                          <p className="font-semibold text-white">{order.customerName}</p>
                          <p className="text-xs font-mono text-slate-400 tabular-nums">
                            Entrega {formatDateBR(order.dueDate)}
                          </p>
                        </td>
                        <td className="px-4 py-3 max-w-xs">
                          <p className="text-slate-200 truncate">{order.frameDescription}</p>
                          <p className="text-xs text-slate-400 truncate">{order.lensDescription}</p>
                        </td>
                        <td className="px-4 py-3 text-xs">
                          {isPaid ? (
                            <span className="inline-flex items-center gap-1 text-emerald-400 font-medium">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Registrado
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[#F5C451] font-medium">
                              <Banknote className="w-3.5 h-3.5" />
                              Pendente
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-xs font-medium text-slate-300">
                          {OS_STATUS_LABELS[order.status]}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-white tabular-nums">
                          {formatBRL(order.totalAmount)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-2">
                            {order.status === 'pronto' && isValidWhatsAppPhone(order.customerPhone) && (
                              <a
                                href={buildWhatsAppHref(
                                  order.customerPhone,
                                  `Olá, ${order.customerName.split(' ')[0]}! Seus óculos da ${order.orderNumber} estão prontos para retirada na ${shop.name}!`
                                )}
                                target="_blank"
                                rel="noopener noreferrer"
                                onClick={() => markWhatsappNotified(order)}
                                className="inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold text-emerald-300 bg-emerald-500/12 border border-emerald-500/35 rounded"
                              >
                                <MessageCircle className="w-3 h-3" />
                                <span>Avisar</span>
                              </a>
                            )}
                            {nextStage && order.status !== 'cancelado' && (
                              <button
                                type="button"
                                onClick={() =>
                                  needsPaymentFirst ? onSendOrderToPOS(order) : advanceStatus(order)
                                }
                                className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold rounded cursor-pointer whitespace-nowrap ${
                                  needsPaymentFirst
                                    ? 'bg-[#F5C451]/12 text-[#F5C451] border border-[#F5C451]/40'
                                    : 'tech-btn-gold'
                                }`}
                              >
                                <span>
                                  {needsPaymentFirst
                                    ? 'Caixa'
                                    : order.status === 'orcamento'
                                    ? 'Converter em OS'
                                    : `→ ${nextShort}`}
                                </span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => openEditModal(order)}
                              className="text-xs font-medium text-slate-300 hover:text-white cursor-pointer"
                            >
                              Editar
                            </button>
                            <button
                              type="button"
                              onClick={() => setPrintOrder(order)}
                              title="Imprimir Ficha"
                              className="p-1 text-slate-400 hover:text-white cursor-pointer"
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </button>
                            {isManager && (
                              <button
                                type="button"
                                onClick={() => setDeleteConfirmOrder(order)}
                                title="Excluir OS (Gerente)"
                                className="p-1 text-slate-500 hover:text-rose-400 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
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

      {/* Modal Editar OS */}
      {editingOrder && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto no-print">
          <div className="tech-surface tech-reticle border border-[#D4AF37]/25 rounded-xl max-w-xl w-full p-6 space-y-4 my-8 shadow-2xl ideal-pop">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-white">
                Editar {editingOrder.orderNumber} — {editingOrder.customerName}
              </h3>
              <button
                type="button"
                onClick={() => setEditingOrder(null)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {editingOrder.frameDamageChecklist && (
              <div className="p-2.5 rounded-lg bg-[#F5C451]/10 border border-[#F5C451]/35 text-xs text-slate-200">
                <strong className="text-[#F5C451]">Estado da armação própria:</strong> {editingOrder.frameDamageChecklist}
              </div>
            )}

            {editingOrder.lensometrySummary && (
              <div className="p-2.5 rounded-lg bg-emerald-500/12 border border-emerald-500/35 text-xs text-emerald-200">
                <strong className="text-emerald-300">Conferência Óptica ({editingOrder.lensometryCheckedBy || 'Bancada'}):</strong>{' '}
                {editingOrder.lensometrySummary}
              </div>
            )}

            {/* Banner de status financeiro obrigatório antes da montagem */}
            {isOrderPaidInFinance(editingOrder, sales) ? (
              <div className="p-3 rounded-lg bg-emerald-500/12 border border-emerald-500/35 flex items-center gap-2 text-xs text-emerald-300">
                <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
                <span>Pagamento / crediário registrado no Financeiro. Liberação para Em Montagem permitida.</span>
              </div>
            ) : (
              <div className="p-3 rounded-lg bg-[#F5C451]/10 border border-[#F5C451]/35 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-200">
                <div className="flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0 text-[#F5C451]" />
                  <span>
                    Pagamento pendente no Caixa. Pela trava financeira, a O.S. não avança para Em Montagem sem registro no Caixa.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const target = editingOrder;
                    setEditingOrder(null);
                    onSendOrderToPOS(target);
                  }}
                  className="px-2.5 py-1 text-xs font-semibold tech-btn-gold rounded cursor-pointer"
                >
                  Ir para o Caixa
                </button>
              </div>
            )}

            {editingOrder.status === 'entregue' && (
              <div className="p-2.5 rounded-lg tech-inset border border-[#D4AF37]/25 text-xs text-slate-300">
                Esta O.S. já foi <strong className="text-white">Entregue</strong>. Pela regra de auditoria, ela não pode mais ser editada diretamente — para retrabalho ou refação, altere a etapa para <strong className="text-[#F5C451]">Garantia / Refação</strong>.
              </div>
            )}

            {editingOrder.paymentMethod === 'crediario' && (
              <div className="p-2.5 rounded-lg bg-[#F5C451]/10 border border-[#F5C451]/35 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-200 font-mono tabular-nums">
                <span>
                  Crediário ({editingOrder.installmentsCount || 1}x) · Valor completo da O.S.:{' '}
                  <strong className="text-[#F5C451]">{formatBRL(editingOrder.totalAmount)}</strong>
                </span>
                {editingOrder.depositAmount > 0 && (
                  <span>
                    Entrada {formatBRL(editingOrder.depositAmount)} · Saldo{' '}
                    <strong className="text-white">{formatBRL(Math.max(0, editingOrder.totalAmount - editingOrder.depositAmount))}</strong>
                  </span>
                )}
              </div>
            )}

            <form onSubmit={handleSaveEdit} noValidate className="space-y-3">
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Armação
                  </label>
                  <input
                    required
                    maxLength={120}
                    value={oFrameDesc}
                    onChange={(e) => setOFrameDesc(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-[#050506] text-slate-100 border border-[#D4AF37]/25 rounded-lg focus:outline-none focus:border-[#F5C451]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Lente oftálmica
                  </label>
                  <input
                    required
                    maxLength={160}
                    value={oLensDesc}
                    onChange={(e) => setOLensDesc(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-[#050506] text-slate-100 border border-[#D4AF37]/25 rounded-lg focus:outline-none focus:border-[#F5C451]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Tratamentos
                  </label>
                  <input
                    maxLength={120}
                    value={oTreatments}
                    onChange={(e) => setOTreatments(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-[#050506] text-slate-100 border border-[#D4AF37]/25 rounded-lg focus:outline-none focus:border-[#F5C451]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Etapa
                  </label>
                  <select
                    value={oStatus}
                    onChange={(e) => setOStatus(e.target.value as ServiceOrderStatus)}
                    disabled={editingOrder.status === 'cancelado'}
                    className="w-full px-3 py-2 text-sm bg-[#050506] text-slate-100 border border-[#D4AF37]/25 rounded-lg focus:outline-none focus:border-[#F5C451]"
                  >
                    {OS_STATUS_ORDER.map((st) => (
                      <option key={st} value={st}>
                        {OS_STATUS_LABELS[st]}
                      </option>
                    ))}
                    <option value="garantia">{OS_STATUS_LABELS.garantia}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Vendedor
                  </label>
                  <select
                    value={oSellerId}
                    onChange={(e) => setOSellerId(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-[#050506] text-slate-100 border border-[#D4AF37]/25 rounded-lg focus:outline-none focus:border-[#F5C451]"
                  >
                    <option value="">Balcão</option>
                    {sellers.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Previsão entrega
                  </label>
                  <input
                    type="date"
                    value={oDueDate}
                    onChange={(e) => setODueDate(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-[#050506] text-slate-100 border border-[#D4AF37]/25 rounded-lg focus:outline-none focus:border-[#F5C451]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Laboratório / Montagem
                  </label>
                  <input
                    maxLength={80}
                    value={oLabName}
                    onChange={(e) => setOLabName(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-[#050506] text-slate-100 border border-[#D4AF37]/25 rounded-lg focus:outline-none focus:border-[#F5C451]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Pedido no Lab
                  </label>
                  <input
                    maxLength={40}
                    value={oLabCode}
                    onChange={(e) => setOLabCode(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono bg-[#050506] text-slate-100 border border-[#D4AF37]/25 rounded-lg focus:outline-none focus:border-[#F5C451]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Total (R$)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={oTotal}
                    onChange={(e) => setOTotal(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono bg-[#050506] text-slate-100 border border-[#D4AF37]/25 rounded-lg focus:outline-none focus:border-[#F5C451]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Entrada (R$)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={oDeposit}
                    onChange={(e) => setODeposit(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono bg-[#050506] text-slate-100 border border-[#D4AF37]/25 rounded-lg focus:outline-none focus:border-[#F5C451]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Observações
                  </label>
                  <textarea
                    rows={2}
                    maxLength={400}
                    value={oNotes}
                    onChange={(e) => setONotes(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-[#050506] text-slate-100 border border-[#D4AF37]/25 rounded-lg focus:outline-none focus:border-[#F5C451]"
                  />
                </div>
              </div>

              {parseStageHistory(editingOrder.stageHistory).length > 0 && (
                <div className="p-2.5 rounded-lg tech-inset border border-[#D4AF37]/20 space-y-1">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                    Linha do Tempo / Auditoria de Etapas
                  </p>
                  <div className="space-y-1 max-h-28 overflow-y-auto text-[11px] text-slate-300">
                    {parseStageHistory(editingOrder.stageHistory).map((entry, idx) => (
                      <div key={idx} className="flex items-center justify-between gap-2">
                        <span>
                          <strong className="text-white">
                            {OS_STATUS_LABELS[entry.stage as ServiceOrderStatus] || entry.stage}
                          </strong>
                          {entry.by ? ` · ${entry.by}` : ''}
                          {entry.note ? ` (${entry.note})` : ''}
                        </span>
                        <span className="font-mono text-slate-400 shrink-0">{entry.at}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                <div>
                  {editingOrder.status !== 'entregue' && editingOrder.status !== 'cancelado' && (
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => handleCancelOrder(editingOrder)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-rose-300 bg-rose-500/12 border border-rose-500/35 rounded-lg hover:bg-rose-500/20 cursor-pointer"
                    >
                      <Ban className="w-3.5 h-3.5" />
                      <span>Cancelar O.S.</span>
                    </button>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingOrder(null)}
                    className="px-4 py-2 text-sm font-medium text-slate-200 bg-white/[0.05] border border-[#D4AF37]/25 rounded-lg hover:bg-white/[0.1] cursor-pointer ideal-pill-pop"
                  >
                    Fechar
                  </button>
                  <button
                    type="submit"
                    disabled={saving || editingOrder.status === 'cancelado'}
                    className="px-4 py-2 text-sm font-semibold tech-btn-gold rounded-lg disabled:opacity-60 cursor-pointer"
                  >
                    {saving ? 'Salvando...' : 'Salvar Alterações'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Obrigatório de Conferência Óptica (Lensômetro) */}
      {lensometryOrder && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto no-print">
          <div className="tech-surface tech-reticle border border-[#F5C451]/40 rounded-xl max-w-lg w-full p-6 space-y-4 my-8 shadow-2xl ideal-pop">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-[#F5C451]" />
                <h3 className="font-display text-lg font-bold text-white">
                  Conferência Técnica (Lensômetro) — {lensometryOrder.orderNumber}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setLensometryOrder(null)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-slate-300">
              Antes de liberar os óculos de <strong className="text-white">{lensometryOrder.customerName}</strong> para retirada, confirme todos os itens abaixo no lensômetro:
            </p>

            <form onSubmit={handleConfirmLensometry} noValidate className="space-y-3">
              <div className="space-y-2 text-xs text-slate-200 tech-inset border border-[#D4AF37]/20 rounded-lg p-3">
                {[
                  { checked: chkGrau, set: setChkGrau, label: 'Grau Esférico e Cilíndrico conferidos no lensômetro (OD/OE)' },
                  { checked: chkEixo, set: setChkEixo, label: 'Eixo do astigmatismo dentro da tolerância óptica' },
                  { checked: chkDnpAltura, set: setChkDnpAltura, label: 'DNP e Altura de montagem conferidos na peça' },
                  { checked: chkAlinhamento, set: setChkAlinhamento, label: 'Alinhamento de hastes, ponte e plaquetas verificado' },
                  { checked: chkSemRiscos, set: setChkSemRiscos, label: 'Lentes e armação limpas, sem riscos ou tensões de borda' },
                ].map((item, idx) => (
                  <label key={idx} className="flex items-start gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={item.checked}
                      onChange={(e) => item.set(e.target.checked)}
                      className="mt-0.5 accent-[#F5C451]"
                    />
                    <span>{item.label}</span>
                  </label>
                ))}
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Conferente responsável *
                  </label>
                  <input
                    required
                    maxLength={80}
                    value={chkBy}
                    onChange={(e) => setChkBy(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-[#050506] text-slate-100 border border-[#D4AF37]/25 rounded-lg focus:outline-none focus:border-[#F5C451]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Observação técnica
                  </label>
                  <input
                    maxLength={140}
                    value={chkNotes}
                    onChange={(e) => setChkNotes(e.target.value)}
                    placeholder="Opcional..."
                    className="w-full px-3 py-2 text-sm bg-[#050506] text-slate-100 border border-[#D4AF37]/25 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setLensometryOrder(null)}
                  className="px-4 py-2 text-sm font-medium text-slate-200 bg-white/[0.05] border border-[#D4AF37]/25 rounded-lg hover:bg-white/[0.1] cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-sm font-semibold tech-btn-gold rounded-lg disabled:opacity-60 cursor-pointer"
                >
                  {saving ? 'Aprovando...' : 'Aprovar e Marcar Pronto'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Confirmar Exclusão (somente Gerente) */}
      {deleteConfirmOrder && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 no-print">
          <div className="tech-surface tech-reticle border border-rose-500/35 rounded-xl max-w-md w-full p-6 space-y-4 shadow-2xl ideal-pop">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5 text-rose-400">
                <ShieldAlert className="w-5 h-5 shrink-0" />
                <h3 className="font-display text-base font-bold text-white">
                  Excluir {deleteConfirmOrder.orderNumber}?
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDeleteConfirmOrder(null)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-sm text-slate-300">
              Esta ação remove definitivamente a Ordem de Serviço de{' '}
              <span className="font-semibold text-white">{deleteConfirmOrder.customerName}</span>.
              Apenas o perfil Gerente possui autorização.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteConfirmOrder(null)}
                className="px-4 py-2 text-sm font-medium text-slate-200 bg-white/[0.05] border border-[#D4AF37]/25 rounded-lg hover:bg-white/[0.1] cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={deletingOrder}
                onClick={handleConfirmDeleteOrder}
                className="px-4 py-2 text-sm font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg disabled:opacity-60 cursor-pointer"
              >
                {deletingOrder ? 'Excluindo...' : 'Confirmar Exclusão'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Espelho / Ficha Limpa de Montagem para Bancada */}
      {printOrder && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto print-sheet-overlay">
          <div className="tech-surface tech-reticle border border-[#D4AF37]/25 rounded-xl max-w-2xl w-full p-5 sm:p-6 space-y-4 shadow-2xl my-6 ideal-pop print-sheet-card">
            <div className="flex items-center justify-between no-print">
              <h3 className="font-display text-lg font-bold text-white">
                Ficha de Montagem e Cupom da Bancada
              </h3>
              <button
                type="button"
                onClick={() => setPrintOrder(null)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div
              ref={printSheetRef}
              className="bg-white text-slate-900 border border-slate-300 rounded-lg p-5 space-y-4 text-xs sm:text-sm"
            >
              {/* Cabeçalho da Ficha */}
              <div className="flex flex-wrap justify-between items-start gap-3 border-b-2 border-slate-300 pb-3">
                <div className="flex items-center gap-3">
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
                    <IdealBrandMark shopName={shop.name} compact variant="navy" className="w-28 shrink-0" />
                  )}
                  <div>
                    <p className="font-display font-bold text-base text-slate-900">{shop.name}</p>
                    <p className="text-xs text-slate-600">
                      {stores.find((s) => s.id === printOrder.storeId)?.name || 'Matriz'}
                    </p>
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-700 mt-0.5">
                      {printOrder.assemblyType === 'montagem_propria'
                        ? 'FICHA DE MONTAGEM PRÓPRIA — BANCADA'
                        : `ORDEM DE SERVIÇO — LAB: ${printOrder.labName || 'EXTERNO'}`}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <div className="text-right font-mono">
                    <p className="text-base font-bold text-slate-900">{printOrder.orderNumber}</p>
                    <p className="text-xs text-slate-700">
                      Entrega: {formatDateBR(printOrder.dueDate)}
                    </p>
                    <p className="text-[11px] font-semibold text-slate-700">
                      Etapa: {OS_STATUS_LABELS[printOrder.status]}
                    </p>
                    <OsBarcodeSvg code={printOrder.orderNumber} />
                  </div>
                  <QrCodeSvg
                    value={`IDEAL:${printOrder.orderNumber}|CLI:${printOrder.customerName}`}
                    size={64}
                  />
                </div>
              </div>

              {/* Cliente & Responsáveis */}
              <div className="grid sm:grid-cols-2 gap-2 bg-slate-50 border border-slate-200 rounded p-2.5 text-xs">
                <div>
                  <p>
                    <span className="font-semibold text-slate-700">Cliente:</span>{' '}
                    {printOrder.customerName}
                  </p>
                  <p>
                    <span className="font-semibold text-slate-700">WhatsApp:</span>{' '}
                    {printOrder.customerPhone || '—'}
                  </p>
                </div>
                <div>
                  <p>
                    <span className="font-semibold text-slate-700">Vendedor:</span>{' '}
                    {printOrder.sellerName || 'Balcão'}
                  </p>
                  <p>
                    <span className="font-semibold text-slate-700">Montador / Bancada:</span>{' '}
                    {printOrder.assemblerName || 'Oficina Própria'}
                  </p>
                </div>
              </div>

              {/* Tabela Completa da Receita (OD / OE) */}
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-800 uppercase tracking-wide">
                    Parâmetros Ópticos da Receita
                  </span>
                  {printRx && (
                    <span className="font-mono text-slate-600">
                      {LENS_TYPE_LABELS[printRx.lensType]} · Exame {formatDateBR(printRx.examDate)}
                    </span>
                  )}
                </div>

                {printRx ? (
                  <>
                    <div className="overflow-x-auto border border-slate-300 rounded">
                      <table className="w-full text-xs font-mono text-center border-collapse">
                        <thead className="bg-slate-100 text-slate-700 border-b border-slate-300">
                          <tr>
                            <th className="py-1.5 px-2 text-left">Olho</th>
                            <th className="py-1.5 px-2">ESF</th>
                            <th className="py-1.5 px-2">CIL</th>
                            <th className="py-1.5 px-2">EIXO</th>
                            <th className="py-1.5 px-2">ADD</th>
                            <th className="py-1.5 px-2">DNP</th>
                            <th className="py-1.5 px-2">ALT</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                          <tr>
                            <td className="py-1.5 px-2 text-left font-bold">OD (Dir.)</td>
                            <td className="py-1.5 px-2">{printRx.odEsf || '0,00'}</td>
                            <td className="py-1.5 px-2">{printRx.odCil || '0,00'}</td>
                            <td className="py-1.5 px-2">{printRx.odEixo || '—'}</td>
                            <td className="py-1.5 px-2">{printRx.odAdd || '—'}</td>
                            <td className="py-1.5 px-2">{printRx.odDnp || '—'}</td>
                            <td className="py-1.5 px-2">{printRx.odAltura || '—'}</td>
                          </tr>
                          <tr>
                            <td className="py-1.5 px-2 text-left font-bold">OE (Esq.)</td>
                            <td className="py-1.5 px-2">{printRx.oeEsf || '0,00'}</td>
                            <td className="py-1.5 px-2">{printRx.oeCil || '0,00'}</td>
                            <td className="py-1.5 px-2">{printRx.oeEixo || '—'}</td>
                            <td className="py-1.5 px-2">{printRx.oeAdd || '—'}</td>
                            <td className="py-1.5 px-2">{printRx.oeDnp || '—'}</td>
                            <td className="py-1.5 px-2">{printRx.oeAltura || '—'}</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                    <div className="flex flex-wrap gap-3 text-[11px] font-mono text-slate-700 pt-1">
                      {printRx.dpTotal && <span>DP Total: {printRx.dpTotal}</span>}
                      {printRx.prisma && <span>Prisma: {printRx.prisma}</span>}
                      {printRx.medidaAro && <span>Aro/Ponte/Haste: {printRx.medidaAro}</span>}
                      {printRx.notes && <span>Obs. Receita: {printRx.notes}</span>}
                    </div>
                  </>
                ) : (
                  <p className="font-mono text-xs text-slate-700 bg-slate-50 border border-slate-200 rounded p-2">
                    {printOrder.prescriptionSummary || 'Sem receita vinculada'}
                  </p>
                )}
              </div>

              {/* Armação, Lente & Checklist da Bancada */}
              <div className="grid sm:grid-cols-2 gap-3 text-xs border-t border-slate-200 pt-3">
                <div className="space-y-1">
                  <p>
                    <span className="font-semibold text-slate-700">Armação:</span>{' '}
                    {printOrder.frameDescription}
                  </p>
                  {printFrameProduct && (
                    <p className="font-mono text-[11px] text-slate-600">
                      SKU: {printFrameProduct.sku} · Cód. Barras: {printFrameProduct.barcode}
                    </p>
                  )}
                  <p>
                    <span className="font-semibold text-slate-700">Lente:</span>{' '}
                    {printOrder.lensDescription}
                  </p>
                  {printOrder.treatments && (
                    <p>
                      <span className="font-semibold text-slate-700">Tratamentos:</span>{' '}
                      {printOrder.treatments}
                    </p>
                  )}
                  {printOrder.notes && (
                    <p>
                      <span className="font-semibold text-slate-700">Obs. O.S.:</span>{' '}
                      {printOrder.notes}
                    </p>
                  )}
                </div>

                <div className="bg-slate-50 border border-slate-200 rounded p-2.5 space-y-1 text-[11px]">
                  <p className="font-bold text-slate-800 uppercase">Checklist da Bancada</p>
                  {printOrder.frameDamageChecklist && (
                    <p className="text-amber-900 font-medium">
                      Armação cliente: {printOrder.frameDamageChecklist}
                    </p>
                  )}
                  {printOrder.lensometryChecked ? (
                    <p className="text-emerald-800 font-semibold">
                      [OK] {printOrder.lensometrySummary} ({printOrder.lensometryCheckedBy})
                    </p>
                  ) : (
                    <>
                      <p>[ ] Conferência de grau OD / OE no lensômetro</p>
                      <p>[ ] Marcação de DNP e Altura óptica</p>
                      <p>[ ] Corte, bisotagem e montagem na armação</p>
                      <p>[ ] Ajuste final, plaquetas e limpeza</p>
                    </>
                  )}
                </div>
              </div>

              {/* Resumo Financeiro */}
              <div className="border-t-2 border-slate-300 pt-3 flex flex-wrap items-center justify-between gap-2 font-mono text-xs tabular-nums">
                <div className="flex flex-wrap gap-3">
                  <span>Valor Completo: {formatBRL(printOrder.totalAmount)}</span>
                  <span>Entrada/Pago: {formatBRL(printOrder.depositAmount)}</span>
                  <span className="font-bold">
                    Saldo: {formatBRL(Math.max(0, printOrder.totalAmount - printOrder.depositAmount))}
                  </span>
                  {printOrder.paymentMethod === 'crediario' && (
                    <span className="font-semibold text-amber-800">
                      Crediário {printOrder.installmentsCount || 1}x
                    </span>
                  )}
                </div>
                <span
                  className={`px-2 py-0.5 rounded font-sans font-bold text-[11px] border ${
                    isOrderPaidInFinance(printOrder, sales)
                      ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                      : 'bg-amber-50 text-amber-800 border-amber-300'
                  }`}
                >
                  {isOrderPaidInFinance(printOrder, sales)
                    ? 'PAGO / CREDIÁRIO REGISTRADO'
                    : 'PAGAMENTO PENDENTE NO CAIXA'}
                </span>
              </div>
            </div>

            <div className="flex justify-end gap-2 no-print">
              <button
                type="button"
                onClick={() => setPrintOrder(null)}
                className="px-4 py-2 text-sm font-medium text-slate-200 bg-white/[0.05] border border-[#D4AF37]/25 rounded-lg hover:bg-white/[0.1] cursor-pointer"
              >
                Fechar
              </button>
              <button
                type="button"
                onClick={() =>
                  triggerSmartPrint({
                    element: printSheetRef.current,
                    title: `Ficha ${printOrder.orderNumber} — ${shop.name}`,
                    filenameBase: `ficha-${printOrder.orderNumber}`,
                    onNotify: notify,
                  })
                }
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold tech-btn-gold rounded-lg cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>Imprimir Ficha da Bancada</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
