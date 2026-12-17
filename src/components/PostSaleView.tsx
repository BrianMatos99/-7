import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  HeartHandshake,
  MessageCircle,
  Plus,
  Star,
  X,
} from 'lucide-react';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db, getFriendlyFirestoreError, logFirestoreError, OperationType } from '../lib/firebase';
import { useToast } from '../lib/toast';
import {
  Customer,
  POST_SALE_REASON_LABELS,
  POST_SALE_STATUS_LABELS,
  PostSaleFollowup,
  PostSaleReason,
  PostSaleStatus,
  ServiceOrder,
  Shop,
  StoreUnit,
  addDaysISO,
  buildWhatsAppHref,
  diffDaysISO,
  formatDateBR,
  makeSafeId,
  todayISO,
} from '../types/optical';

interface Props {
  uid: string;
  shop: Shop;
  stores: StoreUnit[];
  customers: Customer[];
  orders: ServiceOrder[];
  postSales: PostSaleFollowup[];
  activeStoreId: string;
}

export const PostSaleView: React.FC<Props> = ({
  uid,
  shop,
  stores,
  customers,
  orders,
  postSales,
  activeStoreId,
}) => {
  const { notify } = useToast();
  const [statusFilter, setStatusFilter] = useState<'all' | PostSaleStatus>('all');
  const [showModal, setShowModal] = useState(false);
  const [saving, setSaving] = useState(false);

  const defaultStoreId =
    activeStoreId === 'all' ? stores[0]?.id || 'store_matriz' : activeStoreId;

  const [selectedOrderId, setSelectedOrderId] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [reason, setReason] = useState<PostSaleReason>('adaptacao_lente');
  const [dueDate, setDueDate] = useState(addDaysISO(7));
  const [notes, setNotes] = useState('');

  const scoped = useMemo(() => {
    return postSales
      .filter((p) => activeStoreId === 'all' || p.storeId === activeStoreId)
      .filter((p) => statusFilter === 'all' || p.status === statusFilter)
      .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  }, [postSales, activeStoreId, statusFilter]);

  const ratedItems = scoped.filter((p) => p.rating > 0);
  const avgRating =
    ratedItems.length > 0
      ? ratedItems.reduce((acc, p) => acc + p.rating, 0) / ratedItems.length
      : 0;

  const selectOrder = (osId: string) => {
    setSelectedOrderId(osId);
    const os = orders.find((o) => o.id === osId);
    if (os) {
      setCustomerId(os.customerId);
      setCustomerName(os.customerName);
      setCustomerPhone(os.customerPhone || '');
    }
  };

  const selectCustomer = (cid: string) => {
    setCustomerId(cid);
    const c = customers.find((item) => item.id === cid);
    if (c) {
      setCustomerName(c.name);
      setCustomerPhone(c.phone);
    }
  };

  const openNew = () => {
    setSelectedOrderId('');
    setCustomerId('');
    setCustomerName('');
    setCustomerPhone('');
    setReason('adaptacao_lente');
    setDueDate(addDaysISO(7));
    setNotes('');
    setShowModal(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customerName.trim()) {
      notify('Informe o nome do cliente.', 'error');
      return;
    }
    setSaving(true);
    const os = orders.find((o) => o.id === selectedOrderId);
    const psId = makeSafeId('ps');
    try {
      await setDoc(doc(db, 'shops', shop.id, 'postSales', psId), {
        ownerId: uid,
        storeId: os?.storeId || defaultStoreId,
        customerId,
        customerName: customerName.trim().slice(0, 100),
        customerPhone: customerPhone.trim().slice(0, 24),
        serviceOrderId: os?.id || '',
        orderNumber: os?.orderNumber || '',
        reason,
        dueDate: dueDate.slice(0, 12),
        status: 'pendente',
        rating: 0,
        notes: notes.trim().slice(0, 400),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      notify(`Acompanhamento de pós-venda criado para ${customerName.trim()}!`);
      setShowModal(false);
    } catch (error) {
      notify(getFriendlyFirestoreError(error), 'error');
      logFirestoreError(error, OperationType.CREATE, `shops/${shop.id}/postSales`);
    } finally {
      setSaving(false);
    }
  };

  const updateStatus = async (item: PostSaleFollowup, nextStatus: PostSaleStatus) => {
    try {
      await updateDoc(doc(db, 'shops', shop.id, 'postSales', item.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      notify(`${item.customerName}: ${POST_SALE_STATUS_LABELS[nextStatus]}.`, 'info');
    } catch (error) {
      notify(getFriendlyFirestoreError(error), 'error');
      logFirestoreError(error, OperationType.UPDATE, `shops/${shop.id}/postSales/${item.id}`);
    }
  };

  const updateRating = async (item: PostSaleFollowup, stars: number) => {
    try {
      await updateDoc(doc(db, 'shops', shop.id, 'postSales', item.id), {
        rating: stars,
        updatedAt: serverTimestamp(),
      });
      notify(`Avaliação ${stars}/5 registrada para ${item.customerName}.`);
    } catch (error) {
      notify(getFriendlyFirestoreError(error), 'error');
      logFirestoreError(error, OperationType.UPDATE, `shops/${shop.id}/postSales/${item.id}`);
    }
  };

  const today = todayISO();
  const currentMonth = today.slice(5, 7);

  const getAllowedWhatsAppAlert = (item: PostSaleFollowup): { label: string; message: string } | null => {
    const cust = customers.find((c) => c.id === item.customerId);
    if (!cust) return null;
    const first = (cust.name || item.customerName).trim().split(' ')[0] || item.customerName;

    if (cust.birthDate?.slice(5, 7) === currentMonth) {
      const tpl =
        shop.whatsappTemplateBirthday ||
        'Parabéns, {cliente}! A {otica} deseja um feliz aniversário!';
      return {
        label: 'WhatsApp Aniversário',
        message: tpl.replaceAll('{cliente}', first).replaceAll('{otica}', shop.name),
      };
    }

    if (cust.lastExamDate) {
      const days = diffDaysISO(cust.lastExamDate, today);
      if (Number.isFinite(days) && days >= 365) {
        const tpl =
          shop.whatsappTemplateRenewal ||
          'Olá, {cliente}! Já faz 12 meses desde seu último exame de vista na {otica}. Vamos agendar sua revisão anual?';
        return {
          label: 'WhatsApp Revisão Anual',
          message: tpl.replaceAll('{cliente}', first).replaceAll('{otica}', shop.name),
        };
      }
    }

    return null;
  };

  const modalInputClass =
    'w-full px-3 py-2 text-sm bg-[#050506] border border-[#D4AF37]/25 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]';

  return (
    <div className="space-y-6 ideal-pop">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">
            Pós-Venda e Adaptação Visual
          </h1>
          <p className="text-sm text-slate-400">
            Acompanhe adaptação de lentes multifocais, retornos pós-entrega e satisfação do cliente.
          </p>
        </div>

        <button
          type="button"
          onClick={openNew}
          className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold tech-btn-gold rounded-lg cursor-pointer whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>Novo Pós-Venda</span>
        </button>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="tech-surface border border-[#D4AF37]/20 rounded-xl p-5 ideal-card-pop">
          <p className="text-xs text-slate-400">Retornos pendentes</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-[#F5C451] tabular-nums">
            {scoped.filter((p) => p.status === 'pendente').length}
          </p>
          <p className="mt-1 text-xs text-slate-400">Contatos de adaptação e garantia</p>
        </div>

        <div className="tech-surface border border-[#D4AF37]/20 rounded-xl p-5 ideal-card-pop">
          <p className="text-xs text-slate-400">Concluídos / Resolvidos</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-emerald-400 tabular-nums">
            {scoped.filter((p) => p.status === 'resolvido').length}
          </p>
          <p className="mt-1 text-xs text-slate-400">Clientes satisfeitos após entrega</p>
        </div>

        <div className="tech-surface tech-reticle border border-[#D4AF37]/20 rounded-xl p-5 ideal-card-pop">
          <p className="text-xs text-slate-400">Nota média de satisfação</p>
          <p className="mt-2 font-mono text-2xl font-semibold text-white tabular-nums">
            {ratedItems.length > 0 ? `${avgRating.toFixed(1)} / 5` : '—'}
          </p>
          <p className="mt-1 text-xs text-slate-400">
            Baseado em {ratedItems.length}{' '}
            {ratedItems.length === 1 ? 'avaliação' : 'avaliações'}
          </p>
        </div>
      </div>

      {/* Filtro */}
      <div className="flex items-center gap-1 p-1 tech-surface border border-[#D4AF37]/20 rounded-lg w-fit overflow-x-auto">
        <button
          type="button"
          onClick={() => setStatusFilter('all')}
          className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer border ideal-pill-pop ${
            statusFilter === 'all'
              ? 'tech-nav-active border-[#F5C451] font-semibold'
              : 'text-slate-400 hover:text-white hover:bg-white/[0.06] border-transparent'
          }`}
        >
          Todos ({postSales.length})
        </button>
        {(Object.entries(POST_SALE_STATUS_LABELS) as [PostSaleStatus, string][]).map(
          ([st, label]) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer border ideal-pill-pop ${
                statusFilter === st
                  ? 'tech-nav-active border-[#F5C451] font-semibold'
                  : 'text-slate-400 hover:text-white hover:bg-white/[0.06] border-transparent'
              }`}
            >
              {label}
            </button>
          )
        )}
      </div>

      <div className="tech-surface tech-reticle border border-[#D4AF37]/20 rounded-xl overflow-hidden">
        {scoped.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <HeartHandshake className="w-8 h-8 text-slate-500 mx-auto" />
            <p className="text-sm text-slate-400">
              Nenhum registro de pós-venda neste filtro.
            </p>
            <button
              type="button"
              onClick={openNew}
              className="px-4 py-2 text-xs font-semibold tech-btn-gold rounded-lg cursor-pointer"
            >
              Registrar acompanhamento
            </button>
          </div>
        ) : (
          <div className="divide-y divide-white/10">
            {scoped.map((item) => (
              <div
                key={item.id}
                className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-white/[0.04]"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono font-semibold text-[#F5C451] tabular-nums">
                      Previsto {formatDateBR(item.dueDate)}
                    </span>
                    <span className="text-slate-600">·</span>
                    <span className="text-slate-200 font-medium">
                      {POST_SALE_REASON_LABELS[item.reason]}
                    </span>
                    {item.orderNumber && (
                      <>
                        <span className="text-slate-600">·</span>
                        <span className="font-mono text-slate-400">{item.orderNumber}</span>
                      </>
                    )}
                    <span className="text-slate-600">·</span>
                    <span
                      className={
                        item.status === 'resolvido'
                          ? 'text-emerald-400 font-medium'
                          : item.status === 'contatado'
                          ? 'text-[#F5C451] font-medium'
                          : 'text-slate-300 font-medium'
                      }
                    >
                      {POST_SALE_STATUS_LABELS[item.status]}
                    </span>
                  </div>

                  <p className="text-base font-semibold text-white truncate">
                    {item.customerName}
                  </p>
                  {item.notes && <p className="text-xs text-slate-400">{item.notes}</p>}
                </div>

                <div className="flex flex-wrap items-center gap-3 shrink-0">
                  {/* Avaliação por estrelas */}
                  <div className="flex items-center gap-0.5 tech-inset border border-[#D4AF37]/20 rounded-lg px-2 py-1">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button
                        key={star}
                        type="button"
                        onClick={() => updateRating(item, star)}
                        aria-label={`Avaliar com ${star} estrelas`}
                        className="p-0.5 cursor-pointer"
                      >
                        <Star
                          className={`w-3.5 h-3.5 ${
                            star <= item.rating
                              ? 'text-[#F5C451] fill-[#F5C451]'
                              : 'text-slate-600 hover:text-slate-400'
                          }`}
                        />
                      </button>
                    ))}
                  </div>

                  {(() => {
                    const waAlert = item.customerPhone ? getAllowedWhatsAppAlert(item) : null;
                    if (waAlert) {
                      return (
                        <a
                          href={buildWhatsAppHref(item.customerPhone, waAlert.message)}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={() => {
                            if (item.status === 'pendente') updateStatus(item, 'contatado');
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-emerald-300 bg-emerald-500/12 border border-emerald-500/35 rounded-lg hover:bg-emerald-500/20 ideal-pill-pop"
                        >
                          <MessageCircle className="w-3.5 h-3.5" />
                          <span>{waAlert.label}</span>
                        </a>
                      );
                    }
                    if (item.status === 'pendente') {
                      return (
                        <button
                          type="button"
                          onClick={() => updateStatus(item, 'contatado')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-200 bg-white/[0.05] border border-[#D4AF37]/25 rounded-lg hover:bg-white/[0.1] cursor-pointer ideal-pill-pop"
                        >
                          <span>Marcar Contatado</span>
                        </button>
                      );
                    }
                    return null;
                  })()}

                  {item.status !== 'resolvido' && (
                    <button
                      type="button"
                      onClick={() => updateStatus(item, 'resolvido')}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold tech-btn-gold rounded-lg cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Concluir</span>
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {showModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="tech-surface tech-reticle border border-[#D4AF37]/25 rounded-xl max-w-lg w-full p-6 space-y-4 shadow-2xl ideal-pop">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-white">
                Novo Acompanhamento de Pós-Venda
              </h3>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} noValidate className="space-y-3">
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Vincular Ordem de Serviço (opcional)
                  </label>
                  <select
                    value={selectedOrderId}
                    onChange={(e) => selectOrder(e.target.value)}
                    className={modalInputClass}
                  >
                    <option value="">Selecionar OS...</option>
                    {orders.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.orderNumber} · {o.customerName}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Ou escolher cliente
                  </label>
                  <select
                    value={customerId}
                    onChange={(e) => selectCustomer(e.target.value)}
                    className={modalInputClass}
                  >
                    <option value="">Selecionar cliente...</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Nome do cliente *
                  </label>
                  <input
                    required
                    maxLength={100}
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    className={modalInputClass}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    WhatsApp
                  </label>
                  <input
                    maxLength={24}
                    value={customerPhone}
                    onChange={(e) => setCustomerPhone(e.target.value)}
                    className={modalInputClass}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Motivo do retorno
                  </label>
                  <select
                    value={reason}
                    onChange={(e) => setReason(e.target.value as PostSaleReason)}
                    className={modalInputClass}
                  >
                    {Object.entries(POST_SALE_REASON_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Data do contato *
                  </label>
                  <input
                    type="date"
                    required
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className={`${modalInputClass} font-mono`}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Observações de adaptação / garantia
                </label>
                <textarea
                  rows={2}
                  maxLength={400}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className={modalInputClass}
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 text-sm text-slate-200 bg-white/[0.05] border border-[#D4AF37]/25 rounded-lg hover:bg-white/[0.1] cursor-pointer ideal-pill-pop"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-sm font-semibold tech-btn-gold rounded-lg disabled:opacity-60 cursor-pointer"
                >
                  {saving ? 'Salvando...' : 'Salvar Pós-Venda'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
