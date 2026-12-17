import React, { useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  AlertTriangle,
  ExternalLink,
  FileArchive,
  FileText,
  FolderOpen,
  Paperclip,
  Pencil,
  Plus,
  Printer,
  Search,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import {
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { db, getFriendlyFirestoreError, logFirestoreError, OperationType } from '../lib/firebase';
import { useToast } from '../lib/toast';
import { triggerSmartPrint } from '../lib/printHelper';
import {
  CUSTOMER_DOC_STATUS_LABELS,
  CUSTOMER_DOC_TYPE_LABELS,
  Customer,
  CustomerDocument,
  CustomerDocumentStatus,
  CustomerDocumentType,
  FIELD_LIMITS,
  LENS_TYPE_LABELS,
  PAYMENT_LABELS,
  Prescription,
  Sale,
  ServiceOrder,
  Shop,
  StoreUnit,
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
  customers: Customer[];
  prescriptions: Prescription[];
  customerDocuments: CustomerDocument[];
  sales?: Sale[];
  orders?: ServiceOrder[];
  activeStoreId: string;
  selectedCustomerId: string;
  onSelectCustomerId: (id: string) => void;
  /** Quando true, exibe seletor + cadastro rápido + ficheiro compacto para a tela inicial */
  showCustomerSelectorAndForm?: boolean;
}

function isSafeHttpUrl(url?: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export const CustomerDossierPanel: React.FC<Props> = ({
  uid,
  shop,
  stores,
  customers,
  prescriptions,
  customerDocuments,
  sales = [],
  orders = [],
  activeStoreId,
  selectedCustomerId,
  onSelectCustomerId,
  showCustomerSelectorAndForm = true,
}) => {
  const { notify } = useToast();
  const defaultStoreId =
    activeStoreId === 'all' ? stores[0]?.id || 'store_matriz' : activeStoreId;

  const [customerSearch, setCustomerSearch] = useState('');
  const [dossierTab, setDossierTab] = useState<'documentos' | 'historico'>('documentos');

  // Formulário inline de Cadastro / Edição de Cliente
  const [showCustomerForm, setShowCustomerForm] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [cName, setCName] = useState('');
  const [cPhone, setCPhone] = useState('');
  const [cCpf, setCCpf] = useState('');
  const [cRg, setCRg] = useState('');
  const [cBirth, setCBirth] = useState('');
  const [cEmail, setCEmail] = useState('');
  const [cAddress, setCAddress] = useState('');
  const [cConvenio, setCConvenio] = useState('');
  const [cStoreId, setCStoreId] = useState(defaultStoreId);
  const [cAllergies, setCAllergies] = useState('');
  const [cPreferences, setCPreferences] = useState('');
  const [cNotes, setCNotes] = useState('');
  const [savingCustomer, setSavingCustomer] = useState(false);
  const saveCustomerLockRef = useRef(false);
  const dossierSheetRef = useRef<HTMLDivElement>(null);

  // Formulário inline de Novo Documento no Ficheiro
  const [showDocForm, setShowDocForm] = useState(false);
  const [docTitle, setDocTitle] = useState('');
  const [docType, setDocType] = useState<CustomerDocumentType>('receita_medica');
  const [docNumber, setDocNumber] = useState('');
  const [docIssueDate, setDocIssueDate] = useState(todayISO());
  const [docExpiryDate, setDocExpiryDate] = useState('');
  const [docFileName, setDocFileName] = useState('');
  const [docFileUrl, setDocFileUrl] = useState('');
  const [docStatus, setDocStatus] = useState<CustomerDocumentStatus>('valido');
  const [docNotes, setDocNotes] = useState('');
  const [savingDoc, setSavingDoc] = useState(false);
  const [pendingSessionFileUrl, setPendingSessionFileUrl] = useState<string | null>(null);
  const [sessionPreviews, setSessionPreviews] = useState<Record<string, string>>({});

  // Impressão da Ficha Completa
  const [showPrintDossier, setShowPrintDossier] = useState(false);

  const filteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    return customers
      .filter((c) => activeStoreId === 'all' || c.storeId === activeStoreId)
      .filter((c) => {
        if (!q) return true;
        return (
          c.name.toLowerCase().includes(q) ||
          c.phone.toLowerCase().includes(q) ||
          (c.cpf || '').toLowerCase().includes(q) ||
          (c.rg || '').toLowerCase().includes(q)
        );
      });
  }, [customers, activeStoreId, customerSearch]);

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === selectedCustomerId) || null,
    [customers, selectedCustomerId]
  );

  const selectedDocs = useMemo(
    () =>
      customerDocuments.filter(
        (d) => selectedCustomer && d.customerId === selectedCustomer.id
      ),
    [customerDocuments, selectedCustomer]
  );

  const selectedRx = useMemo(
    () =>
      prescriptions.filter(
        (p) => selectedCustomer && p.customerId === selectedCustomer.id
      ),
    [prescriptions, selectedCustomer]
  );

  const selectedSales = useMemo(
    () =>
      sales.filter(
        (s) => selectedCustomer && s.customerId === selectedCustomer.id
      ),
    [sales, selectedCustomer]
  );

  const selectedOrders = useMemo(
    () =>
      orders.filter(
        (o) => selectedCustomer && o.customerId === selectedCustomer.id
      ),
    [orders, selectedCustomer]
  );

  const openNewCustomerForm = () => {
    setEditingCustomer(null);
    setCName('');
    setCPhone('');
    setCCpf('');
    setCRg('');
    setCBirth('');
    setCEmail('');
    setCAddress('');
    setCConvenio('');
    setCStoreId(defaultStoreId);
    setCAllergies('');
    setCPreferences('');
    setCNotes('');
    setShowCustomerForm(true);
  };

  const openEditCustomerForm = (c: Customer) => {
    setEditingCustomer(c);
    setCName(c.name);
    setCPhone(c.phone);
    setCCpf(c.cpf || '');
    setCRg(c.rg || '');
    setCBirth(c.birthDate || '');
    setCEmail(c.email || '');
    setCAddress(c.address || '');
    setCConvenio(c.convenio || '');
    setCStoreId(c.storeId);
    setCAllergies(c.allergies || '');
    setCPreferences(c.preferences || '');
    setCNotes(c.notes || '');
    setShowCustomerForm(true);
  };

  const handleSaveCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saveCustomerLockRef.current) return;
    if (!cName.trim()) {
      notify('Informe o nome completo do cliente.', 'error');
      return;
    }
    if (!isValidWhatsAppPhone(cPhone)) {
      notify('Informe um WhatsApp válido com DDD (mínimo 10 dígitos).', 'error');
      return;
    }
    if (!cBirth.trim()) {
      notify('A data de nascimento é obrigatória (para alertas de aniversário).', 'error');
      return;
    }
    saveCustomerLockRef.current = true;
    setSavingCustomer(true);
    try {
      if (editingCustomer) {
        await updateDoc(doc(db, 'shops', shop.id, 'customers', editingCustomer.id), {
          name: cName.trim().slice(0, FIELD_LIMITS.customerName),
          phone: cPhone.trim().slice(0, FIELD_LIMITS.phone),
          cpf: cCpf.trim().slice(0, 20),
          rg: cRg.trim().slice(0, FIELD_LIMITS.rg),
          birthDate: cBirth.trim().slice(0, 12),
          email: cEmail.trim().slice(0, 100),
          address: cAddress.trim().slice(0, FIELD_LIMITS.address),
          convenio: cConvenio.trim().slice(0, 60),
          storeId: cStoreId,
          allergies: cAllergies.trim().slice(0, 200),
          preferences: cPreferences.trim().slice(0, 200),
          notes: cNotes.trim().slice(0, FIELD_LIMITS.notes),
          updatedAt: serverTimestamp(),
        });
        notify('Cadastro do cliente atualizado!');
      } else {
        const newId = makeSafeId('cust');
        await setDoc(doc(db, 'shops', shop.id, 'customers', newId), {
          ownerId: uid,
          name: cName.trim().slice(0, FIELD_LIMITS.customerName),
          phone: cPhone.trim().slice(0, FIELD_LIMITS.phone),
          cpf: cCpf.trim().slice(0, 20),
          rg: cRg.trim().slice(0, FIELD_LIMITS.rg),
          birthDate: cBirth.trim().slice(0, 12),
          email: cEmail.trim().slice(0, 100),
          address: cAddress.trim().slice(0, FIELD_LIMITS.address),
          convenio: cConvenio.trim().slice(0, 60),
          storeId: cStoreId,
          allergies: cAllergies.trim().slice(0, 200),
          preferences: cPreferences.trim().slice(0, 200),
          notes: cNotes.trim().slice(0, FIELD_LIMITS.notes),
          lastExamDate: '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        onSelectCustomerId(newId);
        notify('Cliente cadastrado e vinculado à venda!');
      }
      setShowCustomerForm(false);
    } catch (error) {
      notify(getFriendlyFirestoreError(error), 'error');
      logFirestoreError(error, OperationType.WRITE, `shops/${shop.id}/customers`);
    } finally {
      saveCustomerLockRef.current = false;
      setSavingCustomer(false);
    }
  };

  const handleFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setDocFileName(file.name.slice(0, FIELD_LIMITS.docFileName));
    if (!docTitle.trim()) {
      const baseTitle = file.name.replace(/\.[^/.]+$/, '');
      setDocTitle(baseTitle.slice(0, FIELD_LIMITS.docTitle));
    }
    const objUrl = URL.createObjectURL(file);
    setPendingSessionFileUrl(objUrl);
  };

  const handleSaveDocument = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCustomer || !docTitle.trim()) return;
    setSavingDoc(true);
    const docId = makeSafeId('cdoc');
    try {
      await setDoc(doc(db, 'shops', shop.id, 'customerDocuments', docId), {
        ownerId: uid,
        customerId: selectedCustomer.id,
        customerName: selectedCustomer.name.slice(0, FIELD_LIMITS.customerName),
        storeId: selectedCustomer.storeId || defaultStoreId,
        title: docTitle.trim().slice(0, FIELD_LIMITS.docTitle),
        docType,
        docNumber: docNumber.trim().slice(0, FIELD_LIMITS.docNumber),
        issueDate: docIssueDate.trim().slice(0, 12),
        expiryDate: docExpiryDate.trim().slice(0, 12),
        fileName: docFileName.trim().slice(0, FIELD_LIMITS.docFileName),
        fileUrl: docFileUrl.trim().slice(0, FIELD_LIMITS.docFileUrl),
        status: docStatus,
        notes: docNotes.trim().slice(0, FIELD_LIMITS.docNotes),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      if (pendingSessionFileUrl) {
        setSessionPreviews((prev) => ({ ...prev, [docId]: pendingSessionFileUrl }));
      }
      setDocTitle('');
      setDocNumber('');
      setDocExpiryDate('');
      setDocFileName('');
      setDocFileUrl('');
      setDocNotes('');
      setDocStatus('valido');
      setPendingSessionFileUrl(null);
      setShowDocForm(false);
      notify('Documento arquivado no ficheiro do cliente!');
    } catch (error) {
      notify(getFriendlyFirestoreError(error), 'error');
      logFirestoreError(
        error,
        OperationType.CREATE,
        `shops/${shop.id}/customerDocuments`
      );
    } finally {
      setSavingDoc(false);
    }
  };

  const cycleDocumentStatus = async (item: CustomerDocument) => {
    const next: CustomerDocumentStatus =
      item.status === 'valido'
        ? 'pendente'
        : item.status === 'pendente'
        ? 'vencido'
        : 'valido';
    try {
      await updateDoc(doc(db, 'shops', shop.id, 'customerDocuments', item.id), {
        status: next,
        updatedAt: serverTimestamp(),
      });
      notify(`Situação de "${item.title}" atualizada para ${CUSTOMER_DOC_STATUS_LABELS[next]}.`, 'info');
    } catch (error) {
      notify(getFriendlyFirestoreError(error), 'error');
      logFirestoreError(
        error,
        OperationType.UPDATE,
        `shops/${shop.id}/customerDocuments/${item.id}`
      );
    }
  };

  const handleDeleteDocument = async (item: CustomerDocument) => {
    try {
      await deleteDoc(doc(db, 'shops', shop.id, 'customerDocuments', item.id));
      notify(`Documento "${item.title}" removido do ficheiro.`, 'info');
    } catch (error) {
      notify(getFriendlyFirestoreError(error), 'error');
      logFirestoreError(
        error,
        OperationType.DELETE,
        `shops/${shop.id}/customerDocuments/${item.id}`
      );
    }
  };

  const renderStatusIndicator = (status: CustomerDocumentStatus) => {
    if (status === 'valido') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-400">
          <CheckCircle2 className="w-3.5 h-3.5" />
          <span>{CUSTOMER_DOC_STATUS_LABELS[status]}</span>
        </span>
      );
    }
    if (status === 'pendente') {
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#F5C451]">
          <Clock className="w-3.5 h-3.5" />
          <span>{CUSTOMER_DOC_STATUS_LABELS[status]}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-400">
        <AlertTriangle className="w-3.5 h-3.5" />
        <span>{CUSTOMER_DOC_STATUS_LABELS[status]}</span>
      </span>
    );
  };

  return (
    <div className="space-y-4">
      {/* Área de Seleção e Cadastro Rápido de Clientes (exibida no Início / PDV) */}
      {showCustomerSelectorAndForm && (
        <div className="tech-surface tech-reticle border border-[#D4AF37]/20 rounded-xl p-5 space-y-4 ideal-pop">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold text-white">
                Cadastro de Clientes & Ficheiro de Documentos
              </h2>
              <p className="text-xs text-slate-400">
                Busque ou cadastre o cliente para vincular à venda e acesse seus documentos e receitas.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {selectedCustomer && (
                <button
                  type="button"
                  onClick={() => openEditCustomerForm(selectedCustomer)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-white/[0.04] border border-[#D4AF37]/20 rounded-lg hover:bg-white/[0.08] cursor-pointer whitespace-nowrap ideal-pill-pop"
                >
                  <Pencil className="w-3.5 h-3.5 text-[#F5C451]" />
                  <span>Editar Cliente</span>
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  showCustomerForm ? setShowCustomerForm(false) : openNewCustomerForm()
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold tech-btn-gold rounded-lg cursor-pointer whitespace-nowrap"
              >
                {showCustomerForm ? (
                  <>
                    <X className="w-3.5 h-3.5" />
                    <span>Fechar Cadastro</span>
                  </>
                ) : (
                  <>
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>Cadastrar Cliente</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Busca + Select sincronizado com o Fechamento da Venda */}
          <div className="grid sm:grid-cols-12 gap-2.5">
            <div className="relative sm:col-span-5">
              <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={customerSearch}
                onChange={(e) => setCustomerSearch(e.target.value)}
                placeholder="Filtrar cliente por nome, telefone, CPF ou RG..."
                className="w-full pl-9 pr-3 py-2 text-sm bg-[#050506] border border-[#D4AF37]/25 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]"
              />
            </div>

            <select
              value={selectedCustomerId}
              onChange={(e) => onSelectCustomerId(e.target.value)}
              aria-label="Selecionar cliente para ficha e venda"
              className="sm:col-span-7 w-full px-3 py-2 text-sm bg-[#050506] border border-[#D4AF37]/25 text-slate-100 rounded-lg focus:outline-none focus:border-[#F5C451]"
            >
              <option value="">Consumidor Balcão (sem ficha selecionada)</option>
              {filteredCustomers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} · {c.phone}
                  {c.cpf ? ` · CPF ${c.cpf}` : ''}
                </option>
              ))}
            </select>
          </div>

          {/* Formulário Inline de Novo / Editar Cliente */}
          {showCustomerForm && (
            <form
              onSubmit={handleSaveCustomer}
              noValidate
              className="tech-inset border border-[#F5C451]/35 rounded-xl p-4 space-y-3 ideal-pop"
            >
              <div className="flex items-center justify-between">
                <p className="font-display text-sm font-semibold text-white">
                  {editingCustomer ? `Editando: ${editingCustomer.name}` : 'Novo Cadastro de Cliente'}
                </p>
                <span className="text-xs text-slate-400">Campos com * são obrigatórios</span>
              </div>

              <div className="grid sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Nome completo *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={FIELD_LIMITS.customerName}
                    value={cName}
                    onChange={(e) => setCName(e.target.value)}
                    placeholder="Ex.: Ana Paula Ferreira"
                    className="w-full px-3 py-2 text-sm bg-[#050506] border border-[#D4AF37]/25 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    WhatsApp / Telefone *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={FIELD_LIMITS.phone}
                    value={cPhone}
                    onChange={(e) => setCPhone(e.target.value)}
                    placeholder="(00) 90000-0000"
                    className="w-full px-3 py-2 text-sm bg-[#050506] border border-[#D4AF37]/25 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">CPF</label>
                  <input
                    type="text"
                    maxLength={20}
                    value={cCpf}
                    onChange={(e) => setCCpf(e.target.value)}
                    placeholder="000.000.000-00"
                    className="w-full px-3 py-2 text-sm font-mono bg-[#050506] border border-[#D4AF37]/25 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">RG</label>
                  <input
                    type="text"
                    maxLength={FIELD_LIMITS.rg}
                    value={cRg}
                    onChange={(e) => setCRg(e.target.value)}
                    placeholder="SSP / UF"
                    className="w-full px-3 py-2 text-sm font-mono bg-[#050506] border border-[#D4AF37]/25 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Data de nascimento *
                  </label>
                  <input
                    type="date"
                    required
                    value={cBirth}
                    onChange={(e) => setCBirth(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-[#050506] border border-[#D4AF37]/25 text-slate-100 rounded-lg focus:outline-none focus:border-[#F5C451]"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Endereço completo
                  </label>
                  <input
                    type="text"
                    maxLength={FIELD_LIMITS.address}
                    value={cAddress}
                    onChange={(e) => setCAddress(e.target.value)}
                    placeholder="Rua, número, bairro e cidade"
                    className="w-full px-3 py-2 text-sm bg-[#050506] border border-[#D4AF37]/25 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Convênio / Parceria
                  </label>
                  <input
                    type="text"
                    maxLength={60}
                    value={cConvenio}
                    onChange={(e) => setCConvenio(e.target.value)}
                    placeholder="Particular / Empresa"
                    className="w-full px-3 py-2 text-sm bg-[#050506] border border-[#D4AF37]/25 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">E-mail</label>
                  <input
                    type="email"
                    maxLength={100}
                    value={cEmail}
                    onChange={(e) => setCEmail(e.target.value)}
                    placeholder="cliente@email.com"
                    className="w-full px-3 py-2 text-sm bg-[#050506] border border-[#D4AF37]/25 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Unidade
                  </label>
                  <select
                    value={cStoreId}
                    onChange={(e) => setCStoreId(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-[#050506] border border-[#D4AF37]/25 text-slate-100 rounded-lg focus:outline-none focus:border-[#F5C451]"
                  >
                    {stores.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Alergias / Sensibilidades
                  </label>
                  <input
                    type="text"
                    maxLength={200}
                    value={cAllergies}
                    onChange={(e) => setCAllergies(e.target.value)}
                    placeholder="Ex.: Níquel, látex..."
                    className="w-full px-3 py-2 text-sm bg-[#050506] border border-[#D4AF37]/25 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]"
                  />
                </div>
                <div className="sm:col-span-3 grid sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Preferências de armação / lentes
                    </label>
                    <input
                      type="text"
                      maxLength={200}
                      value={cPreferences}
                      onChange={(e) => setCPreferences(e.target.value)}
                      placeholder="Ex.: Titânio leve, filtro azul..."
                      className="w-full px-3 py-2 text-sm bg-[#050506] border border-[#D4AF37]/25 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1">
                      Observações
                    </label>
                    <input
                      type="text"
                      maxLength={FIELD_LIMITS.notes}
                      value={cNotes}
                      onChange={(e) => setCNotes(e.target.value)}
                      placeholder="Histórico ou observações gerais"
                      className="w-full px-3 py-2 text-sm bg-[#050506] border border-[#D4AF37]/25 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]"
                    />
                  </div>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowCustomerForm(false)}
                  className="px-3.5 py-2 text-xs font-medium text-slate-200 bg-white/[0.04] border border-[#D4AF37]/20 rounded-lg hover:bg-white/[0.08] cursor-pointer ideal-pill-pop"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingCustomer}
                  className="px-4 py-2 text-xs font-semibold tech-btn-gold rounded-lg disabled:opacity-60 cursor-pointer"
                >
                  {savingCustomer
                    ? 'Salvando...'
                    : editingCustomer
                    ? 'Atualizar Cliente'
                    : 'Salvar e Vincular à Venda'}
                </button>
              </div>
            </form>
          )}

          {/* Resumo Cadastral + Ficheiro de Documentos do Cliente Selecionado */}
          {!selectedCustomer ? (
            <div className="py-4 px-4 border border-dashed border-[#D4AF37]/25 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3 tech-inset">
              <div className="flex items-center gap-3">
                <FolderOpen className="w-5 h-5 text-[#F5C451]/80 shrink-0" />
                <p className="text-xs text-slate-400">
                  Selecione um cliente acima ou clique em <strong className="text-white">Cadastrar Cliente</strong> para abrir o ficheiro de documentos e vincular o cadastro ao fechamento da venda.
                </p>
              </div>
            </div>
          ) : (
            <div className="border-t border-[#D4AF37]/20 pt-4 space-y-4 ideal-pop">
              {/* Cabeçalho da Ficha Cadastral */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="font-display font-bold text-white">
                      {selectedCustomer.name}
                    </span>
                    <span className="text-xs font-mono font-semibold text-[#F5C451] tabular-nums">
                      {selectedCustomer.phone}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-400">
                    <span>{selectedCustomer.cpf ? `CPF ${selectedCustomer.cpf}` : 'CPF não informado'}</span>
                    {selectedCustomer.rg && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>RG {selectedCustomer.rg}</span>
                      </>
                    )}
                    {selectedCustomer.birthDate && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Nasc. {formatDateBR(selectedCustomer.birthDate)}</span>
                      </>
                    )}
                    {selectedCustomer.convenio && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>Convênio {selectedCustomer.convenio}</span>
                      </>
                    )}
                    {selectedCustomer.address && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="truncate max-w-xs">{selectedCustomer.address}</span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setShowPrintDossier(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-white/[0.04] border border-[#D4AF37]/20 rounded-lg hover:bg-white/[0.08] cursor-pointer whitespace-nowrap ideal-pill-pop"
                  >
                    <Printer className="w-3.5 h-3.5 text-[#F5C451]" />
                    <span>Imprimir Ficha</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowDocForm((v) => !v)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#F5C451] bg-[#F5C451]/12 border border-[#F5C451]/35 rounded-lg hover:bg-[#F5C451]/20 cursor-pointer whitespace-nowrap ideal-pill-pop"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{showDocForm ? 'Fechar Anexo' : 'Arquivar Documento'}</span>
                  </button>
                </div>
              </div>

              {/* Abas do Ficheiro: Documentos vs Receitas & Histórico */}
              <div className="flex items-center gap-1 p-1 tech-inset border border-[#D4AF37]/20 rounded-lg w-fit">
                <button
                  type="button"
                  onClick={() => setDossierTab('documentos')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ideal-pill-pop ${
                    dossierTab === 'documentos'
                      ? 'tech-nav-active font-semibold shadow-xs'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Ficheiro de Documentos ({selectedDocs.length})
                </button>
                <button
                  type="button"
                  onClick={() => setDossierTab('historico')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ideal-pill-pop ${
                    dossierTab === 'historico'
                      ? 'tech-nav-active font-semibold shadow-xs'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  Receitas e Histórico ({selectedRx.length + selectedOrders.length + selectedSales.length})
                </button>
              </div>

              {dossierTab === 'documentos' && (
                <div className="space-y-3">
                  {showDocForm && (
                    <form
                      onSubmit={handleSaveDocument}
                      noValidate
                      className="tech-inset border border-[#D4AF37]/20 rounded-lg p-3.5 space-y-3 ideal-pop"
                    >
                      <div className="grid sm:grid-cols-3 gap-2.5">
                        <div className="sm:col-span-2">
                          <label className="block text-xs font-medium text-slate-300 mb-1">
                            Título do documento / arquivo *
                          </label>
                          <input
                            type="text"
                            required
                            maxLength={FIELD_LIMITS.docTitle}
                            value={docTitle}
                            onChange={(e) => setDocTitle(e.target.value)}
                            placeholder="Ex.: Receita Dr. Marcos, CNH Digital, Carnê Assinado"
                            className="w-full px-2.5 py-1.5 text-xs bg-[#050506] border border-[#D4AF37]/25 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-300 mb-1">
                            Categoria
                          </label>
                          <select
                            value={docType}
                            onChange={(e) => setDocType(e.target.value as CustomerDocumentType)}
                            className="w-full px-2.5 py-1.5 text-xs bg-[#050506] border border-[#D4AF37]/25 text-slate-100 rounded-lg focus:outline-none focus:border-[#F5C451]"
                          >
                            {Object.entries(CUSTOMER_DOC_TYPE_LABELS).map(([k, label]) => (
                              <option key={k} value={k}>
                                {label}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block text-xs font-medium text-slate-300 mb-1">
                            Nº Documento / Protocolo
                          </label>
                          <input
                            type="text"
                            maxLength={FIELD_LIMITS.docNumber}
                            value={docNumber}
                            onChange={(e) => setDocNumber(e.target.value)}
                            placeholder="Opcional"
                            className="w-full px-2.5 py-1.5 text-xs font-mono bg-[#050506] border border-[#D4AF37]/25 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-300 mb-1">
                            Data emissão
                          </label>
                          <input
                            type="date"
                            value={docIssueDate}
                            onChange={(e) => setDocIssueDate(e.target.value)}
                            className="w-full px-2.5 py-1.5 text-xs bg-[#050506] border border-[#D4AF37]/25 text-slate-100 rounded-lg focus:outline-none focus:border-[#F5C451]"
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-medium text-slate-300 mb-1">
                            Validade
                          </label>
                          <input
                            type="date"
                            value={docExpiryDate}
                            onChange={(e) => setDocExpiryDate(e.target.value)}
                            className="w-full px-2.5 py-1.5 text-xs bg-[#050506] border border-[#D4AF37]/25 text-slate-100 rounded-lg focus:outline-none focus:border-[#F5C451]"
                          />
                        </div>

                        <div className="sm:col-span-2">
                          <label className="block text-xs font-medium text-slate-300 mb-1">
                            Selecionar arquivo (PDF / Imagem / Documento) ou informar nome
                          </label>
                          <div className="flex items-center gap-2">
                            <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-200 bg-white/[0.04] border border-[#D4AF37]/20 rounded-lg hover:bg-white/[0.08] cursor-pointer shrink-0">
                              <Paperclip className="w-3.5 h-3.5 text-[#F5C451]" />
                              <span>Anexar arquivo</span>
                              <input
                                type="file"
                                accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx"
                                onChange={handleFilePick}
                                className="hidden"
                              />
                            </label>
                            <input
                              type="text"
                              maxLength={FIELD_LIMITS.docFileName}
                              value={docFileName}
                              onChange={(e) => setDocFileName(e.target.value)}
                              placeholder="Nome do arquivo (ex.: receita_2026.pdf)"
                              className="w-full px-2.5 py-1.5 text-xs font-mono bg-[#050506] border border-[#D4AF37]/25 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-medium text-slate-300 mb-1">
                            Situação
                          </label>
                          <select
                            value={docStatus}
                            onChange={(e) => setDocStatus(e.target.value as CustomerDocumentStatus)}
                            className="w-full px-2.5 py-1.5 text-xs bg-[#050506] border border-[#D4AF37]/25 text-slate-100 rounded-lg focus:outline-none focus:border-[#F5C451]"
                          >
                            {Object.entries(CUSTOMER_DOC_STATUS_LABELS).map(([k, label]) => (
                              <option key={k} value={k}>
                                {label}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="sm:col-span-2">
                          <label className="block text-xs font-medium text-slate-300 mb-1">
                            Link externo (Drive / Nuvem, opcional)
                          </label>
                          <input
                            type="url"
                            maxLength={FIELD_LIMITS.docFileUrl}
                            value={docFileUrl}
                            onChange={(e) => setDocFileUrl(e.target.value)}
                            placeholder="https://..."
                            className="w-full px-2.5 py-1.5 text-xs bg-[#050506] border border-[#D4AF37]/25 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-medium text-slate-300 mb-1">
                            Observações
                          </label>
                          <input
                            type="text"
                            maxLength={FIELD_LIMITS.docNotes}
                            value={docNotes}
                            onChange={(e) => setDocNotes(e.target.value)}
                            placeholder="Pasta física, gaveta ou detalhes"
                            className="w-full px-2.5 py-1.5 text-xs bg-[#050506] border border-[#D4AF37]/25 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]"
                          />
                        </div>
                      </div>

                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setShowDocForm(false)}
                          className="px-3 py-1.5 text-xs font-medium text-slate-200 bg-white/[0.04] border border-[#D4AF37]/20 rounded-lg hover:bg-white/[0.08] cursor-pointer"
                        >
                          Cancelar
                        </button>
                        <button
                          type="submit"
                          disabled={savingDoc}
                          className="px-3.5 py-1.5 text-xs font-semibold tech-btn-gold rounded-lg disabled:opacity-60 cursor-pointer"
                        >
                          {savingDoc ? 'Arquivando...' : 'Salvar no Ficheiro'}
                        </button>
                      </div>
                    </form>
                  )}

                  {selectedDocs.length === 0 ? (
                    <div className="py-5 px-4 text-center border border-dashed border-[#D4AF37]/25 rounded-lg space-y-2">
                      <FileArchive className="w-6 h-6 text-slate-500 mx-auto" />
                      <p className="text-xs text-slate-400">
                        Nenhum documento arquivado no ficheiro de {selectedCustomer.name}.
                      </p>
                      {!showDocForm && (
                        <button
                          type="button"
                          onClick={() => setShowDocForm(true)}
                          className="text-xs font-semibold text-[#F5C451] hover:text-white cursor-pointer"
                        >
                          + Arquivar primeiro documento
                        </button>
                      )}
                    </div>
                  ) : (
                    <div className="divide-y divide-white/10 border border-[#D4AF37]/20 rounded-lg tech-inset">
                      {selectedDocs.map((item) => {
                        const previewHref =
                          sessionPreviews[item.id] ||
                          (isSafeHttpUrl(item.fileUrl) ? item.fileUrl : undefined);
                        return (
                          <div
                            key={item.id}
                            className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 hover:bg-white/[0.04] transition-colors"
                          >
                            <div className="min-w-0 space-y-0.5">
                              <div className="flex flex-wrap items-center gap-2">
                                <FileText className="w-3.5 h-3.5 text-[#F5C451] shrink-0" />
                                <span className="text-sm font-medium text-white truncate">
                                  {item.title}
                                </span>
                                <span className="text-xs text-slate-400">
                                  · {CUSTOMER_DOC_TYPE_LABELS[item.docType]}
                                </span>
                              </div>
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-400">
                                {item.docNumber && (
                                  <span className="font-mono text-slate-300">
                                    Nº {item.docNumber}
                                  </span>
                                )}
                                {item.fileName && (
                                  <span className="font-mono text-slate-300">
                                    · {item.fileName}
                                  </span>
                                )}
                                {item.issueDate && (
                                  <span className="font-mono tabular-nums">
                                    · Emissão {formatDateBR(item.issueDate)}
                                  </span>
                                )}
                                {item.expiryDate && (
                                  <span className="font-mono tabular-nums">
                                    · Validade {formatDateBR(item.expiryDate)}
                                  </span>
                                )}
                                {item.notes && <span>· {item.notes}</span>}
                              </div>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              <button
                                type="button"
                                onClick={() => cycleDocumentStatus(item)}
                                title="Clique para alternar situação (Válido / Pendente / Vencido)"
                                className="px-2 py-1 rounded bg-white/[0.04] border border-[#D4AF37]/20 hover:bg-white/[0.08] cursor-pointer"
                              >
                                {renderStatusIndicator(item.status)}
                              </button>

                              {previewHref && (
                                <a
                                  href={previewHref}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-[#F5C451] bg-[#F5C451]/12 border border-[#F5C451]/35 rounded hover:bg-[#F5C451]/20"
                                >
                                  <ExternalLink className="w-3 h-3" />
                                  <span>Abrir</span>
                                </a>
                              )}

                              <button
                                type="button"
                                onClick={() => handleDeleteDocument(item)}
                                className="p-1 text-slate-400 hover:text-rose-400 cursor-pointer"
                                aria-label={`Remover documento ${item.title}`}
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {dossierTab === 'historico' && (
                <div className="space-y-3 text-xs">
                  {selectedRx.length === 0 &&
                  selectedOrders.length === 0 &&
                  selectedSales.length === 0 ? (
                    <p className="text-slate-400 py-5 text-center border border-dashed border-[#D4AF37]/25 rounded-lg">
                      Nenhuma receita, O.S. ou venda registrada para este cliente ainda.
                    </p>
                  ) : (
                    <div className="grid sm:grid-cols-2 gap-3">
                      <div className="border border-[#D4AF37]/20 rounded-lg p-3 tech-inset space-y-2">
                        <p className="font-semibold text-white">
                          Receitas ({selectedRx.length})
                        </p>
                        {selectedRx.slice(0, 3).map((rx) => (
                          <div
                            key={rx.id}
                            className="text-slate-400 border-t border-[#D4AF37]/20 pt-1.5 space-y-0.5"
                          >
                            <p className="font-medium text-slate-200">
                              {LENS_TYPE_LABELS[rx.lensType]} · {formatDateBR(rx.examDate)}
                            </p>
                            <p className="font-mono text-[11px] text-[#F5C451] tabular-nums">
                              OD {rx.odEsf}/{rx.odCil} · OE {rx.oeEsf}/{rx.oeCil}
                            </p>
                          </div>
                        ))}
                      </div>

                      <div className="border border-[#D4AF37]/20 rounded-lg p-3 tech-inset space-y-2">
                        <p className="font-semibold text-white">
                          Compras e O.S. ({selectedSales.length + selectedOrders.length})
                        </p>
                        {selectedSales.slice(0, 3).map((sale) => (
                          <div
                            key={sale.id}
                            className="text-slate-400 border-t border-[#D4AF37]/20 pt-1.5 flex items-center justify-between gap-2"
                          >
                            <span className="truncate">
                              <strong className="font-mono text-[#F5C451]">
                                {sale.saleNumber}
                              </strong>{' '}
                              · {PAYMENT_LABELS[sale.paymentMethod]}
                            </span>
                            <span className="font-mono font-semibold text-white tabular-nums shrink-0">
                              {formatBRL(sale.totalAmount)}
                            </span>
                          </div>
                        ))}
                        {selectedOrders.slice(0, 2).map((os) => (
                          <div
                            key={os.id}
                            className="text-slate-400 border-t border-[#D4AF37]/20 pt-1.5 flex items-center justify-between gap-2"
                          >
                            <span className="truncate">
                              <strong className="font-mono text-slate-200">
                                {os.orderNumber}
                              </strong>{' '}
                              · {os.frameDescription}
                            </span>
                            <span className="font-mono text-slate-300 tabular-nums shrink-0">
                              {formatBRL(os.totalAmount)}
                            </span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Modo integrado dentro de CustomersView (somente Ficheiro de Documentos do cliente já selecionado) */}
      {!showCustomerSelectorAndForm && selectedCustomer && (
        <div className="space-y-3 border-t border-[#D4AF37]/20 pt-5">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-sm font-semibold text-white">
              Ficheiro de Documentos do Cliente ({selectedDocs.length})
            </h3>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowPrintDossier(true)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-200 bg-white/[0.04] border border-[#D4AF37]/20 rounded-lg hover:bg-white/[0.08] cursor-pointer whitespace-nowrap ideal-pill-pop"
              >
                <Printer className="w-3.5 h-3.5 text-[#F5C451]" />
                <span>Imprimir Ficha</span>
              </button>
              <button
                type="button"
                onClick={() => setShowDocForm((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#F5C451] bg-[#F5C451]/12 border border-[#F5C451]/35 rounded-lg hover:bg-[#F5C451]/20 cursor-pointer whitespace-nowrap ideal-pill-pop"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{showDocForm ? 'Fechar' : 'Arquivar Documento'}</span>
              </button>
            </div>
          </div>

          {showDocForm && (
            <form
              onSubmit={handleSaveDocument}
              noValidate
              className="tech-inset border border-[#D4AF37]/20 rounded-lg p-3.5 space-y-3 ideal-pop"
            >
              <div className="grid sm:grid-cols-3 gap-2.5">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Título do documento *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={FIELD_LIMITS.docTitle}
                    value={docTitle}
                    onChange={(e) => setDocTitle(e.target.value)}
                    placeholder="Ex.: RG / CNH, Receita externa, Contrato de Crediário"
                    className="w-full px-2.5 py-1.5 text-xs bg-[#050506] border border-[#D4AF37]/25 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Categoria
                  </label>
                  <select
                    value={docType}
                    onChange={(e) => setDocType(e.target.value as CustomerDocumentType)}
                    className="w-full px-2.5 py-1.5 text-xs bg-[#050506] border border-[#D4AF37]/25 text-slate-100 rounded-lg focus:outline-none focus:border-[#F5C451]"
                  >
                    {Object.entries(CUSTOMER_DOC_TYPE_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Nº / Protocolo
                  </label>
                  <input
                    type="text"
                    maxLength={FIELD_LIMITS.docNumber}
                    value={docNumber}
                    onChange={(e) => setDocNumber(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono bg-[#050506] border border-[#D4AF37]/25 text-slate-100 rounded-lg focus:outline-none focus:border-[#F5C451]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Emissão
                  </label>
                  <input
                    type="date"
                    value={docIssueDate}
                    onChange={(e) => setDocIssueDate(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs bg-[#050506] border border-[#D4AF37]/25 text-slate-100 rounded-lg focus:outline-none focus:border-[#F5C451]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Validade
                  </label>
                  <input
                    type="date"
                    value={docExpiryDate}
                    onChange={(e) => setDocExpiryDate(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs bg-[#050506] border border-[#D4AF37]/25 text-slate-100 rounded-lg focus:outline-none focus:border-[#F5C451]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Arquivo anexado
                  </label>
                  <div className="flex items-center gap-2">
                    <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-200 bg-white/[0.04] border border-[#D4AF37]/20 rounded-lg hover:bg-white/[0.08] cursor-pointer shrink-0">
                      <Paperclip className="w-3.5 h-3.5 text-[#F5C451]" />
                      <span>Selecionar</span>
                      <input
                        type="file"
                        accept=".pdf,.jpg,.jpeg,.png,.webp,.doc,.docx"
                        onChange={handleFilePick}
                        className="hidden"
                      />
                    </label>
                    <input
                      type="text"
                      maxLength={FIELD_LIMITS.docFileName}
                      value={docFileName}
                      onChange={(e) => setDocFileName(e.target.value)}
                      placeholder="Nome do arquivo..."
                      className="w-full px-2.5 py-1.5 text-xs font-mono bg-[#050506] border border-[#D4AF37]/25 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Situação
                  </label>
                  <select
                    value={docStatus}
                    onChange={(e) => setDocStatus(e.target.value as CustomerDocumentStatus)}
                    className="w-full px-2.5 py-1.5 text-xs bg-[#050506] border border-[#D4AF37]/25 text-slate-100 rounded-lg focus:outline-none focus:border-[#F5C451]"
                  >
                    {Object.entries(CUSTOMER_DOC_STATUS_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-3">
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Observações / Link externo
                  </label>
                  <input
                    type="text"
                    maxLength={FIELD_LIMITS.docNotes}
                    value={docNotes}
                    onChange={(e) => setDocNotes(e.target.value)}
                    placeholder="Detalhes do arquivamento"
                    className="w-full px-2.5 py-1.5 text-xs bg-[#050506] border border-[#D4AF37]/25 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowDocForm(false)}
                  className="px-3 py-1.5 text-xs font-medium text-slate-200 bg-white/[0.04] border border-[#D4AF37]/20 rounded-lg hover:bg-white/[0.08] cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingDoc}
                  className="px-3.5 py-1.5 text-xs font-semibold tech-btn-gold rounded-lg disabled:opacity-60 cursor-pointer"
                >
                  {savingDoc ? 'Salvando...' : 'Salvar Documento'}
                </button>
              </div>
            </form>
          )}

          {selectedDocs.length === 0 ? (
            <p className="text-xs text-slate-400 py-4 border border-dashed border-[#D4AF37]/25 rounded-lg text-center">
              Nenhum documento arquivado para este cliente.
            </p>
          ) : (
            <div className="divide-y divide-white/10 border border-[#D4AF37]/20 rounded-lg tech-inset">
              {selectedDocs.map((item) => {
                const previewHref =
                  sessionPreviews[item.id] ||
                  (isSafeHttpUrl(item.fileUrl) ? item.fileUrl : undefined);
                return (
                  <div
                    key={item.id}
                    className="p-3 flex items-center justify-between gap-3 hover:bg-white/[0.04]"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-white truncate">
                        {item.title}{' '}
                        <span className="font-normal text-slate-400">
                          · {CUSTOMER_DOC_TYPE_LABELS[item.docType]}
                        </span>
                      </p>
                      <p className="text-[11px] text-slate-400 truncate">
                        {item.docNumber ? `Nº ${item.docNumber} · ` : ''}
                        {item.fileName ? `${item.fileName} · ` : ''}
                        {item.issueDate ? `Emissão ${formatDateBR(item.issueDate)}` : ''}
                        {item.expiryDate ? ` · Val. ${formatDateBR(item.expiryDate)}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => cycleDocumentStatus(item)}
                        className="px-2 py-1 rounded bg-white/[0.04] border border-[#D4AF37]/20 hover:bg-white/[0.08] cursor-pointer"
                      >
                        {renderStatusIndicator(item.status)}
                      </button>
                      {previewHref && (
                        <a
                          href={previewHref}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="p-1 text-[#F5C451] hover:text-white"
                          title="Abrir arquivo"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeleteDocument(item)}
                        className="p-1 text-slate-400 hover:text-rose-400 cursor-pointer"
                        aria-label={`Excluir ${item.title}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Modal Ficha / Dossiê para Impressão */}
      {showPrintDossier && selectedCustomer && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 print-sheet-overlay">
          <div className="tech-surface tech-reticle border border-[#D4AF37]/20 rounded-xl max-w-2xl w-full p-6 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto ideal-pop print-sheet-card">
            <div className="flex items-center justify-between no-print">
              <h3 className="font-display text-lg font-bold text-white">
                Ficha Cadastral & Ficheiro — {selectedCustomer.name}
              </h3>
              <button
                type="button"
                onClick={() => setShowPrintDossier(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div
              ref={dossierSheetRef}
              className="bg-white border border-slate-300 rounded-lg p-5 space-y-4 text-xs text-slate-800"
            >
              <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                <div>
                  <p className="font-display text-base font-bold text-slate-900">
                    {shop.name} — Ficha de Cliente
                  </p>
                  <p className="text-slate-500">Emitido em {formatDateBR(todayISO())}</p>
                </div>
                <span className="font-mono text-slate-600">ID {selectedCustomer.id}</span>
              </div>

              <div className="grid sm:grid-cols-2 gap-2">
                <p><strong>Nome:</strong> {selectedCustomer.name}</p>
                <p><strong>Telefone / WhatsApp:</strong> {selectedCustomer.phone}</p>
                <p><strong>CPF:</strong> {selectedCustomer.cpf || '—'}</p>
                <p><strong>RG:</strong> {selectedCustomer.rg || '—'}</p>
                <p><strong>Nascimento:</strong> {formatDateBR(selectedCustomer.birthDate)}</p>
                <p><strong>Convênio:</strong> {selectedCustomer.convenio || 'Particular'}</p>
                <p className="sm:col-span-2"><strong>E-mail:</strong> {selectedCustomer.email || '—'}</p>
                <p className="sm:col-span-2"><strong>Endereço:</strong> {selectedCustomer.address || '—'}</p>
                {selectedCustomer.notes && (
                  <p className="sm:col-span-2"><strong>Observações:</strong> {selectedCustomer.notes}</p>
                )}
              </div>

              <div className="border-t border-slate-200 pt-3 space-y-2">
                <p className="font-semibold text-slate-900">
                  Documentos Arquivados ({selectedDocs.length})
                </p>
                {selectedDocs.length === 0 ? (
                  <p className="text-slate-500">Nenhum documento arquivado.</p>
                ) : (
                  <ul className="space-y-1">
                    {selectedDocs.map((d) => (
                      <li key={d.id} className="flex justify-between gap-2 border-b border-slate-100 py-1">
                        <span>
                          {d.title} ({CUSTOMER_DOC_TYPE_LABELS[d.docType]})
                          {d.docNumber ? ` · Nº ${d.docNumber}` : ''}
                        </span>
                        <span className="font-mono">
                          {CUSTOMER_DOC_STATUS_LABELS[d.status]}
                          {d.expiryDate ? ` · Val. ${formatDateBR(d.expiryDate)}` : ''}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>

            <div className="flex justify-end gap-2 no-print">
              <button
                type="button"
                onClick={() => setShowPrintDossier(false)}
                className="px-4 py-2 text-sm font-medium text-slate-200 bg-white/[0.04] border border-[#D4AF37]/20 rounded-lg hover:bg-white/[0.08] cursor-pointer"
              >
                Fechar
              </button>
              <button
                type="button"
                onClick={() =>
                  triggerSmartPrint({
                    element: dossierSheetRef.current,
                    title: `Ficha ${selectedCustomer.name} — ${shop.name}`,
                    filenameBase: `ficha-${selectedCustomer.name}`,
                    onNotify: notify,
                  })
                }
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold tech-btn-gold rounded-lg cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                <span>Imprimir Ficha</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
