import React, { useEffect, useState } from 'react';
import { Building2, Users, MessageCircle, Plus, Check, Pencil, Trash2, X, ShieldCheck } from 'lucide-react';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { db, getFriendlyFirestoreError, logFirestoreError, OperationType } from '../lib/firebase';
import { getOpticalRepository } from '../repositories/localAndPostgresRepositories';
import { useToast } from '../lib/toast';
import {
  ROLE_LABELS,
  Shop,
  StaffMember,
  StaffRole,
  StoreUnit,
  makeSafeId,
} from '../types/optical';

interface Props {
  uid: string;
  shop: Shop;
  stores: StoreUnit[];
  staff: StaffMember[];
  onOpenManagerPortal?: () => void;
}

export const SettingsView: React.FC<Props> = ({ uid, shop, stores, staff, onOpenManagerPortal }) => {
  const { notify } = useToast();
  const [shopName, setShopName] = useState(shop.name);
  const [cnpj, setCnpj] = useState(shop.cnpj || '');
  const [phone, setPhone] = useState(shop.phone || '');
  const [tplReady, setTplReady] = useState(shop.whatsappTemplateReady || '');
  const [tplBirthday, setTplBirthday] = useState(shop.whatsappTemplateBirthday || '');
  const [tplRenewal, setTplRenewal] = useState(shop.whatsappTemplateRenewal || '');
  const [savedFlag, setSavedFlag] = useState(false);

  const [newStoreName, setNewStoreName] = useState('');
  const [newStoreCity, setNewStoreCity] = useState('');
  const [newStoreAddress, setNewStoreAddress] = useState('');

  const [newStaffName, setNewStaffName] = useState('');
  const [newStaffRole, setNewStaffRole] = useState<StaffRole>('vendedor');
  const [newStaffStore, setNewStaffStore] = useState(stores[0]?.id || 'store_matriz');
  const [newStaffComm, setNewStaffComm] = useState('5');
  const [savingStaff, setSavingStaff] = useState(false);

  const [editingStaffId, setEditingStaffId] = useState<string | null>(null);
  const [editStaffName, setEditStaffName] = useState('');
  const [editStaffRole, setEditStaffRole] = useState<StaffRole>('vendedor');
  const [editStaffStore, setEditStaffStore] = useState('');
  const [editStaffComm, setEditStaffComm] = useState('5');
  const [confirmDeleteStaffId, setConfirmDeleteStaffId] = useState<string | null>(null);

  useEffect(() => {
    if (stores.length > 0 && !stores.some((s) => s.id === newStaffStore)) {
      setNewStaffStore(stores[0].id);
    } else if (stores.length === 0 && !newStaffStore) {
      setNewStaffStore('store_matriz');
    }
  }, [stores, newStaffStore]);

  const parseCommissionRate = (raw: string): number | null => {
    const normalized = raw.trim().replace(',', '.');
    if (!normalized) return 0;
    const num = Number(normalized);
    if (!Number.isFinite(num) || num < 0 || num > 100) return null;
    return Number(num.toFixed(2));
  };

  const handleSaveShop = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shopName.trim()) {
      notify('Informe o nome da ótica.', 'error');
      return;
    }
    try {
      await updateDoc(doc(db, 'shops', shop.id), {
        name: shopName.trim().slice(0, 80) || 'IDEAL ÓTICA',
        cnpj: cnpj.trim().slice(0, 24),
        phone: phone.trim().slice(0, 24),
        whatsappTemplateReady: tplReady.trim().slice(0, 400),
        whatsappTemplateBirthday: tplBirthday.trim().slice(0, 400),
        whatsappTemplateRenewal: tplRenewal.trim().slice(0, 400),
        updatedAt: serverTimestamp(),
      });
      setSavedFlag(true);
      notify('Configurações da ótica salvas!');
      setTimeout(() => setSavedFlag(false), 2000);
    } catch (error) {
      notify(getFriendlyFirestoreError(error), 'error');
      logFirestoreError(error, OperationType.UPDATE, `shops/${shop.id}`);
    }
  };

  const handleAddStore = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newStoreName.trim()) {
      notify('Informe o nome da filial.', 'error');
      return;
    }
    const storeId = makeSafeId('store');
    const res = await getOpticalRepository().mutateStore({
      uid,
      shopId: shop.id,
      action: 'create',
      storeId,
      data: {
        name: newStoreName.trim().slice(0, 80),
        city: newStoreCity.trim().slice(0, 80),
        address: newStoreAddress.trim().slice(0, 160),
        phone: '',
        isMatrix: stores.length === 0,
      },
    });
    if (res.ok) {
      notify('Unidade adicionada!');
      setNewStoreName('');
      setNewStoreCity('');
      setNewStoreAddress('');
    } else {
      notify(res.errorMessage || 'Erro ao adicionar unidade.', 'error');
    }
  };

  const handleAddStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingStaff) return;
    if (!newStaffName.trim()) {
      notify('Informe o nome do colaborador.', 'error');
      return;
    }
    const parsedRate = parseCommissionRate(newStaffComm);
    if (parsedRate === null) {
      notify('Informe uma comissão válida entre 0% e 100% (ex.: 3,5).', 'error');
      return;
    }
    const resolvedStoreId = (newStaffStore || stores[0]?.id || 'store_matriz').slice(0, 128);
    const staffId = makeSafeId('staff');
    setSavingStaff(true);
    try {
      const res = await getOpticalRepository().mutateStaff({
        uid,
        shopId: shop.id,
        action: 'create',
        staffId,
        data: {
          name: newStaffName.trim().slice(0, 80),
          role: newStaffRole,
          storeId: resolvedStoreId,
          commissionRate: parsedRate,
          active: true,
        },
      });
      if (res.ok) {
        notify(`Colaborador "${newStaffName.trim()}" adicionado!`);
        setNewStaffName('');
        setNewStaffComm('5');
      } else {
        notify(res.errorMessage || 'Erro ao adicionar colaborador.', 'error');
      }
    } finally {
      setSavingStaff(false);
    }
  };

  const startEditStaff = (member: StaffMember) => {
    setEditingStaffId(member.id);
    setEditStaffName(member.name);
    setEditStaffRole(member.role);
    setEditStaffStore(member.storeId || stores[0]?.id || 'store_matriz');
    setEditStaffComm(String(member.commissionRate).replace('.', ','));
    setConfirmDeleteStaffId(null);
  };

  const handleSaveEditStaff = async (member: StaffMember) => {
    if (!editStaffName.trim()) {
      notify('Informe o nome do colaborador.', 'error');
      return;
    }
    const parsedRate = parseCommissionRate(editStaffComm);
    if (parsedRate === null) {
      notify('Informe uma comissão válida entre 0% e 100%.', 'error');
      return;
    }
    const resolvedStoreId = (editStaffStore || stores[0]?.id || 'store_matriz').slice(0, 128);
    setSavingStaff(true);
    try {
      const res = await getOpticalRepository().mutateStaff({
        uid,
        shopId: shop.id,
        action: 'update',
        staffId: member.id,
        data: {
          name: editStaffName.trim().slice(0, 80),
          role: editStaffRole,
          storeId: resolvedStoreId,
          commissionRate: parsedRate,
        },
      });
      if (res.ok) {
        notify(`Dados de "${editStaffName.trim()}" atualizados!`);
        setEditingStaffId(null);
      } else {
        notify(res.errorMessage || 'Erro ao atualizar colaborador.', 'error');
      }
    } finally {
      setSavingStaff(false);
    }
  };

  const handleDeleteStaff = async (member: StaffMember) => {
    const res = await getOpticalRepository().mutateStaff({
      uid,
      shopId: shop.id,
      action: 'delete',
      staffId: member.id,
    });
    if (res.ok) {
      notify(`Colaborador "${member.name}" removido.`, 'info');
      setConfirmDeleteStaffId(null);
    } else {
      notify(res.errorMessage || 'Erro ao remover colaborador.', 'error');
    }
  };

  const toggleStaffActive = async (member: StaffMember) => {
    const res = await getOpticalRepository().mutateStaff({
      uid,
      shopId: shop.id,
      action: 'update',
      staffId: member.id,
      data: {
        active: !member.active,
      },
    });
    if (res.ok) {
      notify(member.active ? 'Colaborador inativado.' : 'Colaborador reativado.', 'info');
    } else {
      notify(res.errorMessage || 'Erro ao atualizar status.', 'error');
    }
  };

  const inputClass =
    'w-full px-3 py-2 text-sm bg-[#050506] text-slate-100 border border-[#D4AF37]/25 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]';

  return (
    <div className="space-y-6 ideal-pop">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">
            Lojas, Equipe e Configurações
          </h1>
          <p className="text-sm text-slate-400">
            Gerencie unidade, funções dos colaboradores, comissões e mensagens de WhatsApp.
          </p>
        </div>
        {onOpenManagerPortal && (
          <button
            type="button"
            onClick={onOpenManagerPortal}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold tech-surface border border-[#D4AF37]/35 text-[#F5C451] hover:border-[#F5C451] rounded-lg cursor-pointer whitespace-nowrap"
          >
            <ShieldCheck className="w-4 h-4" />
            <span>Área do Gerente e Backup</span>
          </button>
        )}
      </div>

      {/* Dados da Ótica & Modelos WhatsApp */}
      <form
        onSubmit={handleSaveShop}
        noValidate
        className="tech-surface tech-reticle border border-[#D4AF37]/20 rounded-xl p-6 space-y-5"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <MessageCircle className="w-4 h-4 text-[#F5C451]" />
            <h2 className="font-display text-base font-semibold text-white">
              Dados da Ótica e Modelos de WhatsApp
            </h2>
          </div>
          <button
            type="submit"
            className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold tech-btn-gold rounded-lg cursor-pointer whitespace-nowrap"
          >
            {savedFlag && <Check className="w-4 h-4" />}
            <span>{savedFlag ? 'Salvo' : 'Salvar Alterações'}</span>
          </button>
        </div>

        <div className="grid sm:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">
              Nome da ótica
            </label>
            <input
              required
              maxLength={80}
              value={shopName}
              onChange={(e) => setShopName(e.target.value)}
              className={inputClass}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">CNPJ</label>
            <input
              maxLength={24}
              value={cnpj}
              onChange={(e) => setCnpj(e.target.value)}
              className={`${inputClass} font-mono`}
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">
              WhatsApp principal
            </label>
            <input
              maxLength={24}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className={`${inputClass} font-mono`}
            />
          </div>
        </div>

        <div className="space-y-2">
          <p className="text-xs text-slate-400">
            Mensagens automáticas principais no WhatsApp: <strong className="text-white">Aniversário</strong> e <strong className="text-white">Revisão Anual</strong>.
          </p>
          <div className="grid sm:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Aniversário ({'{cliente}'}, {'{otica}'})
              </label>
              <textarea
                rows={3}
                maxLength={400}
                value={tplBirthday}
                onChange={(e) => setTplBirthday(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-[#050506] text-slate-100 border border-[#D4AF37]/25 rounded-lg focus:outline-none focus:border-[#F5C451]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Revisão Anual ({'{cliente}'}, {'{otica}'})
              </label>
              <textarea
                rows={3}
                maxLength={400}
                value={tplRenewal}
                onChange={(e) => setTplRenewal(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-[#050506] text-slate-100 border border-[#D4AF37]/25 rounded-lg focus:outline-none focus:border-[#F5C451]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                OS Pronta (Opcional) ({'{cliente}'}, {'{os}'}, {'{loja}'}, {'{saldo}'})
              </label>
              <textarea
                rows={3}
                maxLength={400}
                value={tplReady}
                onChange={(e) => setTplReady(e.target.value)}
                className="w-full px-3 py-2 text-xs bg-[#050506] text-slate-100 border border-[#D4AF37]/25 rounded-lg focus:outline-none focus:border-[#F5C451]"
              />
            </div>
          </div>
        </div>
      </form>

      {/* Unidades & Equipe */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="tech-surface border border-[#D4AF37]/20 rounded-xl p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-[#F5C451]" />
            <h2 className="font-display text-base font-semibold text-white">
              Unidade / Loja ({stores.length})
            </h2>
          </div>

          <div className="divide-y divide-white/10">
            {stores.map((st) => (
              <div key={st.id} className="py-2.5 flex items-center justify-between text-sm">
                <div>
                  <p className="font-semibold text-white">
                    {st.name} {st.isMatrix ? '· Matriz' : ''}
                  </p>
                  <p className="text-xs text-slate-400">
                    {st.address || st.city || 'Loja única'}
                  </p>
                </div>
              </div>
            ))}
          </div>

          <form onSubmit={handleAddStore} noValidate className="pt-3 border-t border-[#D4AF37]/20 space-y-2.5">
            <p className="text-xs font-medium text-slate-300">Adicionar nova unidade (se expandir)</p>
            <div className="grid sm:grid-cols-2 gap-2">
              <input
                required
                maxLength={80}
                value={newStoreName}
                onChange={(e) => setNewStoreName(e.target.value)}
                placeholder="Nome da filial"
                className={inputClass}
              />
              <input
                maxLength={80}
                value={newStoreCity}
                onChange={(e) => setNewStoreCity(e.target.value)}
                placeholder="Cidade / UF"
                className={inputClass}
              />
            </div>
            <div className="flex gap-2">
              <input
                maxLength={160}
                value={newStoreAddress}
                onChange={(e) => setNewStoreAddress(e.target.value)}
                placeholder="Endereço completo"
                className="flex-1 px-3 py-2 text-sm bg-[#050506] text-slate-100 border border-[#D4AF37]/25 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 px-3.5 py-2 text-sm font-semibold tech-btn-gold rounded-lg cursor-pointer shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>Incluir</span>
              </button>
            </div>
          </form>
        </div>

        <div className="tech-surface border border-[#D4AF37]/20 rounded-xl p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-[#F5C451]" />
              <h2 className="font-display text-base font-semibold text-white">
                Equipe e Funções ({staff.length})
              </h2>
            </div>
            <span className="text-[11px] text-slate-400">
              {staff.filter((m) => m.active).length} ativo(s)
            </span>
          </div>

          {staff.length === 0 ? (
            <div className="py-5 px-4 text-center text-xs text-slate-400 border border-dashed border-[#D4AF37]/25 rounded-lg tech-inset">
              Nenhum colaborador cadastrado ainda. Adicione abaixo gerentes, vendedores, caixa, montadores ou optometristas.
            </div>
          ) : (
            <div className="divide-y divide-white/10">
              {staff.map((m) => {
                const storeLabel =
                  stores.find((s) => s.id === m.storeId)?.name || shop.name || 'Matriz';
                const isEditing = editingStaffId === m.id;
                const isConfirmDelete = confirmDeleteStaffId === m.id;
                return (
                  <div key={m.id} className="py-2.5 space-y-2.5 text-sm">
                    {isEditing ? (
                      <div className="p-3 rounded-lg tech-inset border border-[#F5C451]/40 space-y-2.5 ideal-pop">
                        <div className="grid sm:grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[11px] font-medium text-slate-300 mb-1">
                              Nome
                            </label>
                            <input
                              type="text"
                              maxLength={80}
                              autoComplete="off"
                              value={editStaffName}
                              onChange={(e) => setEditStaffName(e.target.value)}
                              className={inputClass}
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] font-medium text-slate-300 mb-1">
                              Função
                            </label>
                            <select
                              value={editStaffRole}
                              onChange={(e) => setEditStaffRole(e.target.value as StaffRole)}
                              className={inputClass}
                            >
                              {Object.entries(ROLE_LABELS).map(([k, label]) => (
                                <option key={k} value={k}>
                                  {label}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                          <div className="sm:col-span-6">
                            <label className="block text-[11px] font-medium text-slate-300 mb-1">
                              Unidade / Loja
                            </label>
                            <select
                              value={editStaffStore}
                              onChange={(e) => setEditStaffStore(e.target.value)}
                              className={inputClass}
                            >
                              {stores.length === 0 ? (
                                <option value="store_matriz">
                                  {shop.name || 'Loja Principal (Matriz)'}
                                </option>
                              ) : (
                                stores.map((st) => (
                                  <option key={st.id} value={st.id}>
                                    {st.name}
                                  </option>
                                ))
                              )}
                            </select>
                          </div>
                          <div className="sm:col-span-3">
                            <label className="block text-[11px] font-medium text-slate-300 mb-1">
                              Comissão (%)
                            </label>
                            <div className="relative">
                              <input
                                type="text"
                                inputMode="decimal"
                                value={editStaffComm}
                                onChange={(e) => setEditStaffComm(e.target.value)}
                                className={`${inputClass} font-mono pr-7`}
                              />
                              <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs font-mono text-slate-400">
                                %
                              </span>
                            </div>
                          </div>
                          <div className="sm:col-span-3 flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleSaveEditStaff(m)}
                              disabled={savingStaff}
                              className="px-3 py-2 text-xs font-semibold tech-btn-gold rounded-lg cursor-pointer"
                            >
                              Salvar
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingStaffId(null)}
                              className="p-2 text-slate-400 hover:text-white bg-white/[0.04] border border-[#D4AF37]/20 rounded-lg cursor-pointer"
                              aria-label="Cancelar edição"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p
                              className={`font-semibold truncate ${
                                m.active ? 'text-white' : 'text-slate-500 line-through'
                              }`}
                            >
                              {m.name}
                            </p>
                            <span className="px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide rounded bg-[#F5C451]/12 text-[#F5C451] border border-[#D4AF37]/30">
                              {ROLE_LABELS[m.role]}
                            </span>
                            {!m.active && (
                              <span className="px-1.5 py-0.5 text-[10px] font-medium rounded bg-white/[0.05] text-slate-400">
                                Inativo
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-400 mt-0.5">
                            {storeLabel} · Comissão{' '}
                            <span className="font-mono text-slate-200">
                              {String(m.commissionRate).replace('.', ',')}%
                            </span>
                          </p>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => startEditStaff(m)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-300 hover:text-[#F5C451] bg-white/[0.03] border border-[#D4AF37]/20 rounded-md cursor-pointer"
                            title="Editar colaborador"
                          >
                            <Pencil className="w-3 h-3" />
                            <span>Editar</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleStaffActive(m)}
                            className="px-2 py-1 text-xs font-semibold text-slate-400 hover:text-[#F5C451] cursor-pointer"
                          >
                            {m.active ? 'Inativar' : 'Reativar'}
                          </button>
                          {isConfirmDelete ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleDeleteStaff(m)}
                                className="px-2 py-1 text-xs font-semibold text-rose-200 bg-rose-500/20 border border-rose-500/40 rounded-md hover:bg-rose-500/30 cursor-pointer"
                              >
                                Confirmar
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteStaffId(null)}
                                className="px-1.5 py-1 text-xs text-slate-400 hover:text-white cursor-pointer"
                              >
                                Não
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteStaffId(m.id)}
                              className="p-1 text-slate-500 hover:text-rose-400 cursor-pointer"
                              aria-label={`Remover ${m.name}`}
                              title="Remover colaborador"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <form onSubmit={handleAddStaff} noValidate className="pt-4 border-t border-[#D4AF37]/20 space-y-3">
            <p className="text-xs font-semibold text-[#F5C451] uppercase tracking-wider">
              Adicionar colaborador
            </p>
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-300 mb-1">
                  Nome completo *
                </label>
                <input
                  required
                  maxLength={80}
                  autoComplete="off"
                  value={newStaffName}
                  onChange={(e) => setNewStaffName(e.target.value)}
                  placeholder="Ex.: Brian Matos"
                  className={inputClass}
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-300 mb-1">
                  Função / Cargo
                </label>
                <select
                  value={newStaffRole}
                  onChange={(e) => setNewStaffRole(e.target.value as StaffRole)}
                  className={inputClass}
                >
                  {Object.entries(ROLE_LABELS).map(([k, label]) => (
                    <option key={k} value={k}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
              <div className="sm:col-span-6">
                <label className="block text-[11px] font-medium text-slate-300 mb-1">
                  Unidade / Loja
                </label>
                <select
                  value={newStaffStore}
                  onChange={(e) => setNewStaffStore(e.target.value)}
                  aria-label="Unidade do colaborador"
                  className={inputClass}
                >
                  {stores.length === 0 ? (
                    <option value="store_matriz">
                      {shop.name || 'Loja Principal (Matriz)'}
                    </option>
                  ) : (
                    stores.map((st) => (
                      <option key={st.id} value={st.id}>
                        {st.name}
                      </option>
                    ))
                  )}
                </select>
              </div>
              <div className="sm:col-span-3">
                <label className="block text-[11px] font-medium text-slate-300 mb-1">
                  Comissão (%)
                </label>
                <div className="relative">
                  <input
                    type="text"
                    inputMode="decimal"
                    value={newStaffComm}
                    onChange={(e) => setNewStaffComm(e.target.value)}
                    placeholder="5"
                    aria-label="Percentual de comissão"
                    className={`${inputClass} font-mono pr-7`}
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-mono text-slate-400 pointer-events-none">
                    %
                  </span>
                </div>
              </div>
              <div className="sm:col-span-3">
                <button
                  type="submit"
                  disabled={savingStaff}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-sm font-semibold tech-btn-gold disabled:opacity-60 rounded-lg cursor-pointer whitespace-nowrap"
                >
                  <Plus className="w-4 h-4" />
                  <span>{savingStaff ? 'Salvando...' : 'Incluir'}</span>
                </button>
              </div>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
