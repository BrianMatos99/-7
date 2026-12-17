import React, { useMemo, useState } from 'react';
import { Percent, Plus, ShoppingCart, Trash2, X, Pencil } from 'lucide-react';
import { deleteDoc, doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db, getFriendlyFirestoreError, logFirestoreError, OperationType } from '../lib/firebase';
import { useToast } from '../lib/toast';
import {
  CATEGORY_LABELS,
  DiscountType,
  FIELD_LIMITS,
  ProductCategory,
  Promotion,
  PromotionScope,
  Shop,
  formatBRL,
  formatDateBR,
  makeSafeId,
  todayISO,
  addDaysISO,
} from '../types/optical';

interface Props {
  uid: string;
  shop: Shop;
  promotions: Promotion[];
  onApplyInPDV: (promo: Promotion) => void;
}

export const PromotionsView: React.FC<Props> = ({
  uid,
  shop,
  promotions,
  onApplyInPDV,
}) => {
  const { notify } = useToast();
  const [filterStatus, setFilterStatus] = useState<'all' | 'active' | 'paused'>('all');
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<Promotion | null>(null);
  const [saving, setSaving] = useState(false);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [discountType, setDiscountType] = useState<DiscountType>('percent');
  const [discountValue, setDiscountValue] = useState('10');
  const [categoryScope, setCategoryScope] = useState<PromotionScope>('all');
  const [startDate, setStartDate] = useState(todayISO());
  const [endDate, setEndDate] = useState(addDaysISO(30));
  const [active, setActive] = useState(true);

  const filtered = useMemo(() => {
    return promotions.filter((p) => {
      if (filterStatus === 'active') return p.active;
      if (filterStatus === 'paused') return !p.active;
      return true;
    });
  }, [promotions, filterStatus]);

  const openNew = () => {
    setEditing(null);
    setTitle('');
    setDescription('');
    setDiscountType('percent');
    setDiscountValue('10');
    setCategoryScope('all');
    setStartDate(todayISO());
    setEndDate(addDaysISO(30));
    setActive(true);
    setShowModal(true);
  };

  const openEdit = (p: Promotion) => {
    setEditing(p);
    setTitle(p.title);
    setDescription(p.description || '');
    setDiscountType(p.discountType);
    setDiscountValue(String(p.discountValue));
    setCategoryScope(p.categoryScope);
    setStartDate(p.startDate || '');
    setEndDate(p.endDate || '');
    setActive(p.active);
    setShowModal(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      notify('Informe o nome da campanha.', 'error');
      return;
    }
    setSaving(true);
    const val = Math.max(0, Number(discountValue) || 0);
    const safeVal = discountType === 'percent' ? Math.min(100, val) : val;

    const payload = {
      title: title.trim().slice(0, FIELD_LIMITS.promoTitle),
      description: description.trim().slice(0, 240),
      discountType,
      discountValue: safeVal,
      categoryScope,
      startDate: startDate.slice(0, 12),
      endDate: endDate.slice(0, 12),
      active,
      updatedAt: serverTimestamp(),
    };

    try {
      if (editing) {
        await updateDoc(doc(db, 'shops', shop.id, 'promotions', editing.id), payload);
      } else {
        const promoId = makeSafeId('promo');
        await setDoc(doc(db, 'shops', shop.id, 'promotions', promoId), {
          ownerId: uid,
          ...payload,
          createdAt: serverTimestamp(),
        });
      }
      notify(editing ? 'Promoção atualizada.' : 'Promoção cadastrada!');
      setShowModal(false);
    } catch (error) {
      notify(getFriendlyFirestoreError(error), 'error');
      logFirestoreError(error, OperationType.WRITE, `shops/${shop.id}/promotions`);
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (p: Promotion) => {
    try {
      await updateDoc(doc(db, 'shops', shop.id, 'promotions', p.id), {
        active: !p.active,
        updatedAt: serverTimestamp(),
      });
      notify(p.active ? 'Campanha pausada.' : 'Campanha ativada!', 'info');
    } catch (error) {
      notify(getFriendlyFirestoreError(error), 'error');
      logFirestoreError(error, OperationType.UPDATE, `shops/${shop.id}/promotions/${p.id}`);
    }
  };

  const handleDelete = async (p: Promotion) => {
    try {
      await deleteDoc(doc(db, 'shops', shop.id, 'promotions', p.id));
      notify('Promoção excluída.', 'info');
    } catch (error) {
      notify(getFriendlyFirestoreError(error), 'error');
      logFirestoreError(error, OperationType.DELETE, `shops/${shop.id}/promotions/${p.id}`);
    }
  };

  const modalInputClass =
    'w-full px-3 py-2 text-sm bg-[#050506] border border-[#D4AF37]/25 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]';

  return (
    <div className="space-y-6 ideal-pop">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">
            Promoções e Campanhas
          </h1>
          <p className="text-sm text-slate-400">
            Descontos por categoria para aplicar com um clique no fechamento do PDV.
          </p>
        </div>

        <button
          type="button"
          onClick={openNew}
          className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold tech-btn-gold rounded-lg cursor-pointer whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>Nova Promoção</span>
        </button>
      </div>

      {/* Filtro */}
      <div className="flex items-center gap-1 p-1 tech-surface border border-[#D4AF37]/20 rounded-lg w-fit">
        {[
          { id: 'all', label: `Todas (${promotions.length})` },
          { id: 'active', label: `Ativas (${promotions.filter((p) => p.active).length})` },
          { id: 'paused', label: `Pausadas (${promotions.filter((p) => !p.active).length})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setFilterStatus(t.id as typeof filterStatus)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer border ideal-pill-pop ${
              filterStatus === t.id
                ? 'tech-nav-active border-[#F5C451] font-semibold'
                : 'text-slate-400 hover:text-white hover:bg-white/[0.06] border-transparent'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <div className="tech-surface border border-[#D4AF37]/20 rounded-xl p-10 text-center space-y-3">
          <Percent className="w-8 h-8 text-slate-500 mx-auto" />
          <p className="text-sm text-slate-400">Nenhuma campanha promocional neste filtro.</p>
          <button
            type="button"
            onClick={openNew}
            className="px-4 py-2 text-xs font-semibold tech-btn-gold rounded-lg cursor-pointer"
          >
            Criar primeira promoção
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((promo) => (
            <div
              key={promo.id}
              className={`tech-surface tech-reticle border border-[#D4AF37]/20 rounded-xl p-5 flex flex-col justify-between gap-4 ideal-card-pop ${
                promo.active ? '' : 'opacity-70'
              }`}
            >
              <div className="space-y-2.5">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs text-slate-400">
                      {promo.categoryScope === 'all'
                        ? 'Toda a ótica'
                        : CATEGORY_LABELS[promo.categoryScope as ProductCategory]}
                    </p>
                    <h2 className="font-display text-base font-bold text-white truncate">
                      {promo.title}
                    </h2>
                  </div>
                  <span className="font-mono text-lg font-bold text-[#F5C451] tabular-nums shrink-0">
                    {promo.discountType === 'percent'
                      ? `${promo.discountValue}% OFF`
                      : `-${formatBRL(promo.discountValue)}`}
                  </span>
                </div>

                {promo.description && (
                  <p className="text-xs text-slate-300 leading-relaxed">
                    {promo.description}
                  </p>
                )}

                <p className="text-[11px] font-mono text-slate-400 tabular-nums">
                  {promo.startDate || promo.endDate
                    ? `Vigência: ${formatDateBR(promo.startDate)} até ${formatDateBR(promo.endDate)}`
                    : 'Sem prazo final definido'}
                </p>
              </div>

              <div className="pt-3 border-t border-[#D4AF37]/20 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => toggleActive(promo)}
                    className={`px-2.5 py-1 text-xs font-medium rounded border cursor-pointer ${
                      promo.active
                        ? 'bg-emerald-500/12 border-emerald-500/35 text-emerald-300'
                        : 'bg-white/[0.05] border-[#D4AF37]/25 text-slate-400'
                    }`}
                  >
                    {promo.active ? 'Ativa' : 'Pausada'}
                  </button>
                  <button
                    type="button"
                    onClick={() => openEdit(promo)}
                    className="p-1.5 text-slate-400 hover:text-[#F5C451] cursor-pointer"
                    title="Editar promoção"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(promo)}
                    className="p-1.5 text-slate-400 hover:text-rose-400 cursor-pointer"
                    title="Excluir promoção"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

                {promo.active && (
                  <button
                    type="button"
                    onClick={() => onApplyInPDV(promo)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold tech-btn-gold rounded-lg cursor-pointer"
                  >
                    <ShoppingCart className="w-3.5 h-3.5" />
                    <span>Aplicar no PDV</span>
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {showModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="tech-surface tech-reticle border border-[#D4AF37]/25 rounded-xl max-w-lg w-full p-6 space-y-4 shadow-2xl ideal-pop">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-white">
                {editing ? 'Editar Promoção' : 'Nova Campanha Promocional'}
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
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Nome da campanha *
                </label>
                <input
                  required
                  maxLength={FIELD_LIMITS.promoTitle}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Ex.: Semana do Solar Polarizado 15% OFF"
                  className={modalInputClass}
                />
              </div>

              <div className="grid sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Tipo de desconto
                  </label>
                  <select
                    value={discountType}
                    onChange={(e) => setDiscountType(e.target.value as DiscountType)}
                    className={modalInputClass}
                  >
                    <option value="percent">Percentual (%)</option>
                    <option value="fixed">Valor fixo (R$)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Valor *
                  </label>
                  <input
                    type="number"
                    required
                    min="0"
                    step="0.01"
                    value={discountValue}
                    onChange={(e) => setDiscountValue(e.target.value)}
                    className={`${modalInputClass} font-mono`}
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Categoria alvo
                  </label>
                  <select
                    value={categoryScope}
                    onChange={(e) => setCategoryScope(e.target.value as PromotionScope)}
                    className={modalInputClass}
                  >
                    <option value="all">Toda a loja</option>
                    {Object.entries(CATEGORY_LABELS).map(([k, label]) => (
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
                    Data inicial
                  </label>
                  <input
                    type="date"
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className={`${modalInputClass} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Data final
                  </label>
                  <input
                    type="date"
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className={`${modalInputClass} font-mono`}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Regra / Observação interna
                </label>
                <textarea
                  rows={2}
                  maxLength={240}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className={modalInputClass}
                />
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={active}
                  onChange={(e) => setActive(e.target.checked)}
                  className="rounded border-white/20 bg-[#050506] accent-[#F5C451]"
                />
                <span>Promoção ativa para aplicação no PDV</span>
              </label>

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
                  {saving ? 'Salvando...' : 'Salvar Promoção'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
