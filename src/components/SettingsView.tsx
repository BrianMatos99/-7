import React, { useEffect, useState } from 'react';
import { Building2, Users, MessageCircle, Plus, Check } from 'lucide-react';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db, getFriendlyFirestoreError, logFirestoreError, OperationType } from '../lib/firebase';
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
}

export const SettingsView: React.FC<Props> = ({ uid, shop, stores, staff }) => {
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

  useEffect(() => {
    if (stores.length > 0 && !stores.some((s) => s.id === newStaffStore)) {
      setNewStaffStore(stores[0].id);
    }
  }, [stores, newStaffStore]);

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
    try {
      await setDoc(doc(db, 'shops', shop.id, 'stores', storeId), {
        ownerId: uid,
        name: newStoreName.trim().slice(0, 80),
        city: newStoreCity.trim().slice(0, 80),
        address: newStoreAddress.trim().slice(0, 160),
        phone: '',
        isMatrix: stores.length === 0,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      notify('Unidade adicionada!');
      setNewStoreName('');
      setNewStoreCity('');
      setNewStoreAddress('');
    } catch (error) {
      notify(getFriendlyFirestoreError(error), 'error');
      logFirestoreError(error, OperationType.CREATE, `shops/${shop.id}/stores`);
    }
  };

  const handleAddStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newStaffName.trim()) {
      notify('Informe o nome do colaborador.', 'error');
      return;
    }
    const staffId = makeSafeId('staff');
    try {
      await setDoc(doc(db, 'shops', shop.id, 'staff', staffId), {
        ownerId: uid,
        name: newStaffName.trim().slice(0, 80),
        role: newStaffRole,
        storeId: newStaffStore,
        commissionRate: Math.max(0, Math.min(100, Number(newStaffComm) || 0)),
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      notify('Colaborador adicionado!');
      setNewStaffName('');
      setNewStaffComm('5');
    } catch (error) {
      notify(getFriendlyFirestoreError(error), 'error');
      logFirestoreError(error, OperationType.CREATE, `shops/${shop.id}/staff`);
    }
  };

  const toggleStaffActive = async (member: StaffMember) => {
    try {
      await updateDoc(doc(db, 'shops', shop.id, 'staff', member.id), {
        active: !member.active,
        updatedAt: serverTimestamp(),
      });
      notify(member.active ? 'Colaborador inativado.' : 'Colaborador reativado.', 'info');
    } catch (error) {
      notify(getFriendlyFirestoreError(error), 'error');
      logFirestoreError(error, OperationType.UPDATE, `shops/${shop.id}/staff/${member.id}`);
    }
  };

  const inputClass =
    'w-full px-3 py-2 text-sm bg-[#050506] text-slate-100 border border-[#D4AF37]/25 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]';

  return (
    <div className="space-y-6 ideal-pop">
      <div>
        <h1 className="font-display text-2xl font-bold text-white">
          Lojas, Equipe e Configurações
        </h1>
        <p className="text-sm text-slate-400">
          Gerencie unidade, funções dos colaboradores, comissões e mensagens de WhatsApp.
        </p>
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
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-[#F5C451]" />
            <h2 className="font-display text-base font-semibold text-white">
              Equipe e Funções ({staff.length})
            </h2>
          </div>

          <div className="divide-y divide-white/10">
            {staff.map((m) => (
              <div key={m.id} className="py-2.5 flex items-center justify-between text-sm">
                <div>
                  <p className={`font-semibold ${m.active ? 'text-white' : 'text-slate-500 line-through'}`}>
                    {m.name}
                  </p>
                  <p className="text-xs text-slate-400">
                    {ROLE_LABELS[m.role]} · Comissão {m.commissionRate}%
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => toggleStaffActive(m)}
                  className="text-xs font-semibold text-slate-400 hover:text-[#F5C451] cursor-pointer"
                >
                  {m.active ? 'Inativar' : 'Reativar'}
                </button>
              </div>
            ))}
          </div>

          <form onSubmit={handleAddStaff} noValidate className="pt-3 border-t border-[#D4AF37]/20 space-y-2.5">
            <p className="text-xs font-medium text-slate-300">Adicionar colaborador</p>
            <div className="grid sm:grid-cols-2 gap-2">
              <input
                required
                maxLength={80}
                value={newStaffName}
                onChange={(e) => setNewStaffName(e.target.value)}
                placeholder="Nome do colaborador"
                className={inputClass}
              />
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
            <div className="flex gap-2">
              <select
                value={newStaffStore}
                onChange={(e) => setNewStaffStore(e.target.value)}
                className="flex-1 px-3 py-2 text-sm bg-[#050506] text-slate-100 border border-[#D4AF37]/25 rounded-lg focus:outline-none focus:border-[#F5C451]"
              >
                {stores.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.name}
                  </option>
                ))}
              </select>
              <input
                type="number"
                min="0"
                max="100"
                step="0.5"
                value={newStaffComm}
                onChange={(e) => setNewStaffComm(e.target.value)}
                placeholder="% Com."
                className="w-24 px-3 py-2 text-sm font-mono bg-[#050506] text-slate-100 border border-[#D4AF37]/25 rounded-lg focus:outline-none focus:border-[#F5C451]"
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
      </div>
    </div>
  );
};
