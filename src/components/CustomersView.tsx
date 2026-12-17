import React, { useMemo, useRef, useState } from 'react';
import {
  Plus,
  Search,
  Upload,
  Eye,
  MessageCircle,
  X,
  FileText,
  UserPlus,
  Check,
  Copy,
  ChevronDown,
  ChevronUp,
  AlertTriangle,
  Cake,
  Paperclip,
  ExternalLink,
} from 'lucide-react';
import {
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, getFriendlyFirestoreError, logFirestoreError, OperationType } from '../lib/firebase';
import { useToast } from '../lib/toast';
import { customerSchema, prescriptionSchema } from '../lib/validation';
import { OpticalRxDiagram } from './OpticalRxDiagram';
import { RxCompactGrid, RxEyeValues } from './RxStepperFields';
import { CustomerDossierPanel } from './CustomerDossierPanel';
import {
  Customer,
  CustomerDocument,
  FIELD_LIMITS,
  LENS_TYPE_LABELS,
  LensType,
  Prescription,
  PrescriptionOrigin,
  Sale,
  ServiceOrder,
  Shop,
  StaffMember,
  StoreUnit,
  addDaysISO,
  addDaysToISO,
  buildWhatsAppHref,
  formatDateBR,
  getBirthdayStatus,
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
  customerDocuments?: CustomerDocument[];
  sales?: Sale[];
  orders?: ServiceOrder[];
  activeStoreId: string;
  onCreateOrderFromPrescription: (customer: Customer, rx?: Prescription) => void;
}

export const CustomersView: React.FC<Props> = ({
  uid,
  shop,
  stores,
  staff,
  customers,
  prescriptions,
  customerDocuments = [],
  sales = [],
  orders = [],
  activeStoreId,
  onCreateOrderFromPrescription,
}) => {
  const { notify } = useToast();
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'birthday_today' | 'birthday' | 'renewal'>('all');
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [showCustomerModal, setShowCustomerModal] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [showRxModal, setShowRxModal] = useState(false);
  const [showCsvModal, setShowCsvModal] = useState(false);
  const [csvText, setCsvText] = useState(
    'Nome;Telefone;CPF;Nascimento;Convenio\nJoão Silva;(11) 99888-1122;123.456.789-00;1990-05-14;Particular'
  );
  const [saving, setSaving] = useState(false);
  const saveLockRef = useRef(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Form Cliente
  const defaultStoreId =
    activeStoreId === 'all' ? stores[0]?.id || 'store_matriz' : activeStoreId;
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

  // Form Receita
  const optometristas = staff.filter((s) => s.role === 'optometrista' && s.active);
  const [rxOrigin, setRxOrigin] = useState<PrescriptionOrigin>('otica_optometrista');
  const [rxProfName, setRxProfName] = useState(optometristas[0]?.name || '');
  const [rxProfCrm, setRxProfCrm] = useState('');
  const [rxExamDate, setRxExamDate] = useState(todayISO());
  const [rxExpiryDate, setRxExpiryDate] = useState(addDaysISO(365));
  const [rxLensType, setRxLensType] = useState<LensType>('visao_simples');
  const [odEsf, setOdEsf] = useState('0,00');
  const [odCil, setOdCil] = useState('0,00');
  const [odEixo, setOdEixo] = useState('');
  const [odAdd, setOdAdd] = useState('');
  const [odDnp, setOdDnp] = useState('');
  const [odDnpPerto, setOdDnpPerto] = useState('');
  const [odAltura, setOdAltura] = useState('');
  const [oeEsf, setOeEsf] = useState('0,00');
  const [oeCil, setOeCil] = useState('0,00');
  const [oeEixo, setOeEixo] = useState('');
  const [oeAdd, setOeAdd] = useState('');
  const [oeDnp, setOeDnp] = useState('');
  const [oeDnpPerto, setOeDnpPerto] = useState('');
  const [oeAltura, setOeAltura] = useState('');
  const [dpTotal, setDpTotal] = useState('');
  const [prisma, setPrisma] = useState('');
  const [prismaBase, setPrismaBase] = useState('');
  const [medidaAro, setMedidaAro] = useState('');
  const [queixa, setQueixa] = useState('');
  const [rxFileName, setRxFileName] = useState('');
  const [rxFileUrl, setRxFileUrl] = useState('');
  const [rxNotes, setRxNotes] = useState('');
  const [showRxExtras, setShowRxExtras] = useState(false);
  const [expandedDiagramRxId, setExpandedDiagramRxId] = useState<string | null>(null);

  const copyOdToOe = () => {
    setOeEsf(odEsf);
    setOeCil(odCil);
    setOeEixo(odEixo);
    setOeAdd(odAdd);
    setOeDnp(odDnp);
    setOeDnpPerto(odDnpPerto);
    setOeAltura(odAltura);
  };

  const today = todayISO();

  const scopedCustomersList = useMemo(
    () => customers.filter((c) => activeStoreId === 'all' || c.storeId === activeStoreId),
    [customers, activeStoreId]
  );

  const birthdayReminders = useMemo(() => {
    const withStatus = scopedCustomersList
      .map((c) => ({ customer: c, status: getBirthdayStatus(c.birthDate, today) }))
      .filter((item) => item.status.isValid);
    const todayList = withStatus.filter((i) => i.status.isToday);
    const upcomingList = withStatus
      .filter((i) => i.status.isUpcoming7Days)
      .sort((a, b) => a.status.daysUntil - b.status.daysUntil);
    const monthList = withStatus.filter((i) => i.status.isThisMonth);
    return { todayList, upcomingList, monthList };
  }, [scopedCustomersList, today]);

  const birthdayTodayCount = birthdayReminders.todayList.length;
  const birthdayCount = birthdayReminders.monthList.length;

  const renewalCount = useMemo(
    () =>
      scopedCustomersList.filter((c) => {
        if (!c.lastExamDate) return false;
        const diffDays =
          (Date.now() - new Date(c.lastExamDate).getTime()) / (1000 * 60 * 60 * 24);
        return diffDays >= 365;
      }).length,
    [scopedCustomersList]
  );

  const filteredCustomers = useMemo(() => {
    return scopedCustomersList
      .filter((c) => {
        if (filterMode === 'birthday_today') {
          return getBirthdayStatus(c.birthDate, today).isToday;
        }
        if (filterMode === 'birthday') {
          return getBirthdayStatus(c.birthDate, today).isThisMonth;
        }
        if (filterMode === 'renewal') {
          if (!c.lastExamDate) return false;
          const diffDays =
            (Date.now() - new Date(c.lastExamDate).getTime()) / (1000 * 60 * 60 * 24);
          return diffDays >= 365;
        }
        return true;
      })
      .filter((c) => {
        const q = search.trim().toLowerCase();
        if (!q) return true;
        return (
          c.name.toLowerCase().includes(q) ||
          c.phone.toLowerCase().includes(q) ||
          (c.cpf || '').toLowerCase().includes(q)
        );
      });
  }, [scopedCustomersList, filterMode, search, today]);

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === selectedCustomerId) || null,
    [customers, selectedCustomerId]
  );

  const selectedCustomerRx = useMemo(
    () => prescriptions.filter((p) => p.customerId === selectedCustomer?.id),
    [prescriptions, selectedCustomer]
  );

  const openNewCustomer = () => {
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
    setShowCustomerModal(true);
  };

  const openEditCustomer = (c: Customer) => {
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
    setShowCustomerModal(true);
  };

  const handleSaveCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saveLockRef.current) return;
    const parsed = customerSchema.safeParse({
      name: cName,
      phone: cPhone,
      birthDate: cBirth,
      cpf: cCpf,
      address: cAddress,
      allergies: cAllergies,
      preferences: cPreferences,
    });
    if (!parsed.success) {
      notify(parsed.error.issues[0]?.message || 'Verifique os dados do cliente.', 'error');
      return;
    }
    saveLockRef.current = true;
    setSaving(true);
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
        setSelectedCustomerId(newId);
      }
      notify(editingCustomer ? 'Dados do cliente atualizados.' : 'Cliente cadastrado com sucesso!');
      setShowCustomerModal(false);
    } catch (error) {
      notify(getFriendlyFirestoreError(error), 'error');
      logFirestoreError(error, OperationType.WRITE, `shops/${shop.id}/customers`);
    } finally {
      saveLockRef.current = false;
      setSaving(false);
    }
  };

  const handleSavePrescription = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCustomer || saveLockRef.current) return;
    const parsedRx = prescriptionSchema.safeParse({
      examDate: rxExamDate,
      odEsf: odEsf.trim() || '0,00',
      odCil: odCil.trim() || '0,00',
      odEixo,
      oeEsf: oeEsf.trim() || '0,00',
      oeCil: oeCil.trim() || '0,00',
      oeEixo,
    });
    if (!parsedRx.success) {
      notify(parsedRx.error.issues[0]?.message || 'Verifique os graus da receita.', 'error');
      return;
    }
    saveLockRef.current = true;
    setSaving(true);
    const rxId = makeSafeId('rx');
    try {
      await setDoc(doc(db, 'shops', shop.id, 'prescriptions', rxId), {
        ownerId: uid,
        customerId: selectedCustomer.id,
        customerName: selectedCustomer.name.slice(0, 100),
        origin: rxOrigin,
        professionalName: rxProfName.trim().slice(0, 80),
        professionalCrm: rxProfCrm.trim().slice(0, 30),
        examDate: rxExamDate.slice(0, 12),
        expiryDate: rxExpiryDate.slice(0, 12),
        lensType: rxLensType,
        odEsf: odEsf.trim().slice(0, 12) || '0,00',
        odCil: odCil.trim().slice(0, 12) || '0,00',
        odEixo: odEixo.trim().slice(0, 8),
        odAdd: odAdd.trim().slice(0, 12),
        odDnp: odDnp.trim().slice(0, 12),
        odDnpPerto: odDnpPerto.trim().slice(0, 12),
        odAltura: odAltura.trim().slice(0, 12),
        oeEsf: oeEsf.trim().slice(0, 12) || '0,00',
        oeCil: oeCil.trim().slice(0, 12) || '0,00',
        oeEixo: oeEixo.trim().slice(0, 8),
        oeAdd: oeAdd.trim().slice(0, 12),
        oeDnp: oeDnp.trim().slice(0, 12),
        oeDnpPerto: oeDnpPerto.trim().slice(0, 12),
        oeAltura: oeAltura.trim().slice(0, 12),
        dpTotal: dpTotal.trim().slice(0, 16),
        prisma: prisma.trim().slice(0, 24),
        prismaBase: prismaBase.trim().slice(0, 24),
        medidaAro: medidaAro.trim().slice(0, 24),
        queixa: queixa.trim().slice(0, 160),
        fileName: rxFileName.trim().slice(0, 120),
        fileUrl: rxFileUrl.trim().slice(0, 300),
        notes: rxNotes.trim().slice(0, 400),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await updateDoc(doc(db, 'shops', shop.id, 'customers', selectedCustomer.id), {
        lastExamDate: rxExamDate.slice(0, 12),
        updatedAt: serverTimestamp(),
      }).catch(() => undefined);
      notify('Receita oftalmológica registrada!');
      setShowRxModal(false);
    } catch (error) {
      notify(getFriendlyFirestoreError(error), 'error');
      logFirestoreError(error, OperationType.CREATE, `shops/${shop.id}/prescriptions`);
    } finally {
      saveLockRef.current = false;
      setSaving(false);
    }
  };

  const handleCsvImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saveLockRef.current) return;
    const lines = csvText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) {
      notify('Cole ao menos uma linha no formato CSV.', 'error');
      return;
    }

    const startIdx = lines[0].toLowerCase().includes('nome') ? 1 : 0;
    const rows = lines.slice(startIdx, startIdx + 50);
    if (rows.length === 0) {
      notify('Adicione os dados dos clientes abaixo do cabeçalho CSV.', 'error');
      return;
    }

    saveLockRef.current = true;
    setSaving(true);
    try {
      const batch = writeBatch(db);
      let importedCount = 0;
      let skippedCount = 0;
      for (const line of rows) {
        const sep = line.includes(';') ? ';' : ',';
        const cols = line.split(sep).map((c) => c.trim());
        const name = cols[0];
        const phone = cols[1] || '';
        const birthDate = cols[3] || '';
        if (!name || !isValidWhatsAppPhone(phone) || !birthDate) {
          skippedCount += 1;
          continue;
        }
        const cid = makeSafeId('cust');
        batch.set(doc(db, 'shops', shop.id, 'customers', cid), {
          ownerId: uid,
          name: name.slice(0, 100),
          phone: phone.slice(0, 24),
          cpf: (cols[2] || '').slice(0, 20),
          birthDate: birthDate.slice(0, 12),
          convenio: (cols[4] || '').slice(0, 60),
          email: '',
          storeId: defaultStoreId,
          notes: 'Importado via CSV',
          lastExamDate: '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        importedCount += 1;
      }
      if (importedCount === 0) {
        notify('Nenhuma linha válida encontrada. Nome, WhatsApp (DDD) e Nascimento (AAAA-MM-DD) são obrigatórios.', 'error');
        return;
      }
      await batch.commit();
      notify(
        skippedCount > 0
          ? `${importedCount} clientes importados (${skippedCount} ignorados por faltar WhatsApp ou nascimento).`
          : `${importedCount} registros importados para clientes!`
      );
      setShowCsvModal(false);
    } catch (error) {
      notify(getFriendlyFirestoreError(error), 'error');
      logFirestoreError(error, OperationType.WRITE, `shops/${shop.id}/customers`);
    } finally {
      saveLockRef.current = false;
      setSaving(false);
    }
  };

  const buildCustomerMessage = (customer: Customer, type: 'birthday' | 'renewal') => {
    const template =
      type === 'birthday'
        ? shop.whatsappTemplateBirthday ||
          'Parabéns, {cliente}! A {otica} deseja um feliz aniversário!'
        : shop.whatsappTemplateRenewal ||
          'Olá, {cliente}! Já faz 1 ano desde seu último exame de vista na {otica}. Vamos agendar sua revisão?';
    return template
      .replaceAll('{cliente}', customer.name.split(' ')[0])
      .replaceAll('{otica}', shop.name);
  };

  const copyMessage = (key: string, msg: string) => {
    navigator.clipboard?.writeText(msg);
    setCopiedKey(key);
    notify('Mensagem copiada para a área de transferência.', 'info');
    setTimeout(() => setCopiedKey(null), 1800);
  };

  return (
    <div className="space-y-6 ideal-pop">
      {/* Cabeçalho */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">
            Clientes e Receitas
          </h1>
          <p className="text-sm text-slate-400">
            Histórico de clientes, alergias/preferências, exames optométricos e lembretes de vencimento (12 meses).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowCsvModal(true)}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-sm font-medium text-slate-200 bg-white/[0.04] border border-[#D4AF37]/20 rounded-lg hover:bg-white/[0.08] cursor-pointer whitespace-nowrap ideal-pill-pop"
          >
            <Upload className="w-4 h-4 text-[#F5C451]" />
            <span>Importar CSV</span>
          </button>
          <button
            type="button"
            onClick={openNewCustomer}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold tech-btn-gold rounded-lg cursor-pointer whitespace-nowrap"
          >
            <UserPlus className="w-4 h-4" />
            <span>Novo Cliente</span>
          </button>
        </div>
      </div>

      {/* Lembretes de Aniversário */}
      {(birthdayReminders.todayList.length > 0 || birthdayReminders.upcomingList.length > 0) && (
        <div className="tech-surface gold-rim border rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Cake className="w-4 h-4 text-[#F5C451]" />
              <h2 className="text-xs font-bold uppercase tracking-wider text-white">
                Lembretes de Aniversário
              </h2>
              <span className="text-xs text-slate-400">
                · {birthdayReminders.todayList.length} hoje · {birthdayReminders.upcomingList.length} nos próximos 7 dias
              </span>
            </div>
            <button
              type="button"
              onClick={() => setFilterMode(birthdayTodayCount > 0 ? 'birthday_today' : 'birthday')}
              className="text-xs font-semibold text-[#F5C451] hover:underline cursor-pointer"
            >
              Filtrar lista
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {[...birthdayReminders.todayList, ...birthdayReminders.upcomingList]
              .slice(0, 6)
              .map(({ customer, status }) => (
                <div
                  key={customer.id}
                  className="p-3 rounded-lg tech-inset border border-[#D4AF37]/25 flex items-center justify-between gap-2.5"
                >
                  <button
                    type="button"
                    onClick={() => setSelectedCustomerId(customer.id)}
                    className="text-left min-w-0 flex-1 cursor-pointer"
                  >
                    <p className="text-xs font-semibold text-white truncate">{customer.name}</p>
                    <p className="text-[11px] font-mono tabular-nums mt-0.5">
                      <span className={status.isToday ? 'text-[#FFF1A8] font-bold' : 'text-[#F5C451]'}>
                        {status.isToday
                          ? `Hoje (${status.dayMonthLabel})`
                          : `Em ${status.daysUntil}d (${status.dayMonthLabel})`}
                      </span>
                      {status.ageTurning ? (
                        <span className="text-slate-400"> · {status.ageTurning} anos</span>
                      ) : null}
                    </p>
                  </button>
                  <div className="flex items-center gap-1 shrink-0">
                    <a
                      href={buildWhatsAppHref(
                        customer.phone,
                        buildCustomerMessage(customer, 'birthday')
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                      title="Enviar parabéns no WhatsApp"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-300 bg-emerald-500/12 border border-emerald-500/35 rounded-lg hover:bg-emerald-500/20 whitespace-nowrap"
                    >
                      <MessageCircle className="w-3 h-3" />
                      <span>Parabéns</span>
                    </a>
                  </div>
                </div>
              ))}
          </div>
        </div>
      )}

      {/* Filtros e Busca */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por nome, telefone ou CPF..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-[#050506] border border-[#D4AF37]/25 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]"
          />
        </div>

        <div className="flex items-center gap-1 p-1 tech-surface border border-[#D4AF37]/20 rounded-lg w-fit overflow-x-auto">
          {[
            { id: 'all', label: `Todos (${scopedCustomersList.length})` },
            { id: 'birthday_today', label: `Hoje (${birthdayTodayCount})` },
            { id: 'birthday', label: `Anivers. Mês (${birthdayCount})` },
            { id: 'renewal', label: `Revisão 12m (${renewalCount})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterMode(tab.id as typeof filterMode)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md ideal-pill-pop whitespace-nowrap shrink-0 cursor-pointer ${
                filterMode === tab.id
                  ? 'tech-nav-active font-semibold shadow-xs'
                  : 'text-slate-300 hover:text-white hover:bg-white/[0.04]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Layout Principal: Lista + Ficha do Cliente */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Tabela de Clientes */}
        <div className="lg:col-span-6 tech-surface border border-[#D4AF37]/20 rounded-xl overflow-hidden">
          {filteredCustomers.length === 0 ? (
            <div className="p-10 text-center space-y-3">
              <p className="text-sm text-slate-400">
                Nenhum cliente encontrado para este filtro.
              </p>
              <button
                type="button"
                onClick={openNewCustomer}
                className="px-4 py-2 text-xs font-semibold tech-btn-gold rounded-lg cursor-pointer"
              >
                Cadastrar primeiro cliente
              </button>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="tech-thead border-b border-[#D4AF37]/20 text-xs text-slate-400">
                  <tr>
                    <th className="text-left font-semibold px-4 py-2.5 whitespace-nowrap">Cliente</th>
                    <th className="text-left font-semibold px-4 py-2.5 whitespace-nowrap">Nascimento / WhatsApp</th>
                    <th className="text-right font-semibold px-4 py-2.5 whitespace-nowrap">Último exame</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {filteredCustomers.map((c) => {
                    const isSelected = c.id === selectedCustomer?.id;
                    const rxCount = prescriptions.filter((p) => p.customerId === c.id).length;
                    const bStatus = getBirthdayStatus(c.birthDate, today);
                    return (
                      <tr
                        key={c.id}
                        onClick={() => setSelectedCustomerId(c.id)}
                        className={`cursor-pointer transition-colors ${
                          isSelected ? 'bg-[#F5C451]/10' : 'hover:bg-white/[0.04]'
                        }`}
                      >
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-1.5">
                            <p className="font-semibold text-white">{c.name}</p>
                            {bStatus.isToday && (
                              <span className="text-[11px] font-semibold text-[#F5C451]">
                                · Aniv. hoje
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-400">
                            {rxCount} {rxCount === 1 ? 'receita' : 'receitas'}
                            {c.convenio ? ` · ${c.convenio}` : ''}
                          </p>
                        </td>
                        <td className="px-4 py-3 font-mono text-xs tabular-nums whitespace-nowrap">
                          <p className={bStatus.isToday ? 'text-[#FFF1A8] font-semibold' : 'text-slate-300'}>
                            {c.birthDate ? formatDateBR(c.birthDate) : 'Sem nasc.'}
                          </p>
                          <p className="text-slate-400">{c.phone}</p>
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs text-slate-400 tabular-nums whitespace-nowrap">
                          {formatDateBR(c.lastExamDate)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Painel de Detalhes + Receitas */}
        <div className="lg:col-span-6 tech-surface tech-reticle border border-[#D4AF37]/20 rounded-xl p-6 space-y-6">
          {!selectedCustomer ? (
            <div className="py-12 text-center space-y-2">
              <Eye className="w-8 h-8 text-[#F5C451]/80 mx-auto" />
              <p className="text-sm font-semibold text-white">
                Selecione um cliente na lista
              </p>
              <p className="text-xs text-slate-400">
                Visualize receitas oftalmológicas, alergias/preferências, medidas de DNP e envie lembretes via WhatsApp.
              </p>
            </div>
          ) : (
            <>
              <div className="flex items-start justify-between gap-4 border-b border-[#D4AF37]/20 pb-4">
                <div>
                  <h2 className="font-display text-lg font-bold text-white">
                    {selectedCustomer.name}
                  </h2>
                  <p className="text-xs text-slate-400 mt-1">
                    {selectedCustomer.phone}
                    {selectedCustomer.cpf ? ` · CPF ${selectedCustomer.cpf}` : ''}
                    {selectedCustomer.rg ? ` · RG ${selectedCustomer.rg}` : ''}
                    {selectedCustomer.birthDate
                      ? ` · Nasc. ${formatDateBR(selectedCustomer.birthDate)}`
                      : ''}
                  </p>
                  {selectedCustomer.address && (
                    <p className="text-xs text-slate-300 mt-1">{selectedCustomer.address}</p>
                  )}
                  {(selectedCustomer.allergies || selectedCustomer.preferences) && (
                    <div className="flex flex-wrap gap-2 mt-2 text-[11px]">
                      {selectedCustomer.allergies && (
                        <span className="px-2 py-0.5 rounded bg-rose-500/12 text-rose-300 border border-rose-500/35 font-medium">
                          Alergias: {selectedCustomer.allergies}
                        </span>
                      )}
                      {selectedCustomer.preferences && (
                        <span className="px-2 py-0.5 rounded bg-[#F5C451]/12 text-[#F5C451] border border-[#F5C451]/35 font-medium">
                          Pref.: {selectedCustomer.preferences}
                        </span>
                      )}
                    </div>
                  )}
                  {selectedCustomer.notes && (
                    <p className="text-xs text-slate-300 mt-1">{selectedCustomer.notes}</p>
                  )}
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => openEditCustomer(selectedCustomer)}
                    className="px-3 py-1.5 text-xs font-medium text-slate-200 bg-white/[0.04] border border-[#D4AF37]/20 rounded-lg hover:bg-white/[0.08] cursor-pointer ideal-pill-pop"
                  >
                    Editar
                  </button>
                  <button
                    type="button"
                    onClick={() => onCreateOrderFromPrescription(selectedCustomer, selectedCustomerRx[0])}
                    className="px-3 py-1.5 text-xs font-semibold tech-btn-gold rounded-lg cursor-pointer whitespace-nowrap"
                  >
                    Abrir OS
                  </button>
                </div>
              </div>

              {/* Ações rápidas de WhatsApp */}
              <div className="flex flex-wrap items-center gap-2">
                <a
                  href={buildWhatsAppHref(
                    selectedCustomer.phone,
                    buildCustomerMessage(selectedCustomer, 'renewal')
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-300 bg-emerald-500/12 border border-emerald-500/35 rounded-lg hover:bg-emerald-500/20 transition-colors"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>WhatsApp Revisão Anual</span>
                </a>
                <button
                  type="button"
                  onClick={() =>
                    copyMessage(
                      'renewal',
                      buildCustomerMessage(selectedCustomer, 'renewal')
                    )
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-200 bg-white/[0.04] border border-[#D4AF37]/20 rounded-lg hover:bg-white/[0.08] cursor-pointer"
                >
                  {copiedKey === 'renewal' ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5 text-slate-400" />
                  )}
                  <span>{copiedKey === 'renewal' ? 'Copiado' : 'Copiar texto'}</span>
                </button>
                <a
                  href={buildWhatsAppHref(
                    selectedCustomer.phone,
                    buildCustomerMessage(selectedCustomer, 'birthday')
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-white/[0.04] border border-[#D4AF37]/20 rounded-lg hover:bg-white/[0.08] transition-colors"
                >
                  <MessageCircle className="w-3.5 h-3.5 text-[#F5C451]" />
                  <span>Feliz Aniversário</span>
                </a>
              </div>

              {/* Receitas */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="font-display text-sm font-semibold text-white">
                    Receitas e Exames ({selectedCustomerRx.length})
                  </h3>
                  <button
                    type="button"
                    onClick={() => setShowRxModal(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#F5C451] bg-[#F5C451]/12 border border-[#F5C451]/35 rounded-lg hover:bg-[#F5C451]/20 cursor-pointer whitespace-nowrap ideal-pill-pop"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Nova Receita / Exame</span>
                  </button>
                </div>

                {selectedCustomerRx.length === 0 ? (
                  <p className="text-xs text-slate-400 py-4 border border-dashed border-[#D4AF37]/25 rounded-lg text-center">
                    Nenhuma receita registrada para este cliente.
                  </p>
                ) : (
                  <div className="space-y-4">
                    {selectedCustomerRx.map((rx) => {
                      const isExpired = Boolean(rx.expiryDate && rx.expiryDate <= todayISO());
                      return (
                        <div
                          key={rx.id}
                          className={`tech-inset border rounded-lg p-4 space-y-3 ${
                            isExpired ? 'border-rose-500/35 bg-rose-500/5' : 'border-[#D4AF37]/20'
                          }`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="text-slate-400">
                              <span className="font-semibold text-white">
                                {LENS_TYPE_LABELS[rx.lensType]}
                              </span>
                              {' · '}
                              <span>
                                {rx.origin === 'otica_optometrista'
                                  ? 'Exame na Ótica'
                                  : 'Receita Externa'}
                              </span>
                              {rx.professionalName ? ` · ${rx.professionalName}` : ''}
                              {rx.professionalCrm ? ` (${rx.professionalCrm})` : ''}
                            </div>
                            <span className="font-mono text-slate-400 tabular-nums">
                              {formatDateBR(rx.examDate)}
                              {rx.expiryDate ? ` → Val. ${formatDateBR(rx.expiryDate)}` : ''}
                            </span>
                          </div>

                          {isExpired && (
                            <div className="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-md bg-rose-500/12 border border-rose-500/35 text-xs text-rose-300">
                              <span className="inline-flex items-center gap-1.5 font-semibold">
                                <AlertTriangle className="w-3.5 h-3.5" />
                                Receita vencida (&gt;= 12 meses)
                              </span>
                              <a
                                href={buildWhatsAppHref(
                                  selectedCustomer.phone,
                                  buildCustomerMessage(selectedCustomer, 'renewal')
                                )}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 font-semibold text-emerald-300 hover:underline"
                              >
                                <MessageCircle className="w-3.5 h-3.5" />
                                Convidar p/ revisão
                              </a>
                            </div>
                          )}

                          <div className="overflow-x-auto">
                            <table className="w-full text-xs font-mono tabular-nums border-collapse">
                              <thead>
                                <tr className="text-slate-400 border-b border-[#D4AF37]/20">
                                  <th className="text-left py-1.5 pr-2 font-sans font-semibold">Olho</th>
                                  <th className="text-right py-1.5 px-2">ESF</th>
                                  <th className="text-right py-1.5 px-2">CIL</th>
                                  <th className="text-right py-1.5 px-2">EIXO</th>
                                  <th className="text-right py-1.5 px-2">ADD</th>
                                  <th className="text-right py-1.5 px-2">DNP L/P</th>
                                  <th className="text-right py-1.5 pl-2">ALT</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-white/10 text-slate-200">
                                <tr>
                                  <td className="py-1.5 pr-2 font-sans font-bold text-[#F5C451]">OD</td>
                                  <td className="text-right py-1.5 px-2">{rx.odEsf}</td>
                                  <td className="text-right py-1.5 px-2">{rx.odCil}</td>
                                  <td className="text-right py-1.5 px-2">{rx.odEixo || '—'}</td>
                                  <td className="text-right py-1.5 px-2">{rx.odAdd || '—'}</td>
                                  <td className="text-right py-1.5 px-2">
                                    {rx.odDnp || '—'}
                                    {rx.odDnpPerto ? ` / ${rx.odDnpPerto}` : ''}
                                  </td>
                                  <td className="text-right py-1.5 pl-2">{rx.odAltura || '—'}</td>
                                </tr>
                                <tr>
                                  <td className="py-1.5 pr-2 font-sans font-bold text-[#F5C451]">OE</td>
                                  <td className="text-right py-1.5 px-2">{rx.oeEsf}</td>
                                  <td className="text-right py-1.5 px-2">{rx.oeCil}</td>
                                  <td className="text-right py-1.5 px-2">{rx.oeEixo || '—'}</td>
                                  <td className="text-right py-1.5 px-2">{rx.oeAdd || '—'}</td>
                                  <td className="text-right py-1.5 px-2">
                                    {rx.oeDnp || '—'}
                                    {rx.oeDnpPerto ? ` / ${rx.oeDnpPerto}` : ''}
                                  </td>
                                  <td className="text-right py-1.5 pl-2">{rx.oeAltura || '—'}</td>
                                </tr>
                              </tbody>
                            </table>
                          </div>

                          {expandedDiagramRxId === rx.id && (
                            <OpticalRxDiagram
                              compact
                              od={{
                                esf: rx.odEsf,
                                cil: rx.odCil,
                                eixo: rx.odEixo,
                                add: rx.odAdd,
                                dnp: rx.odDnp,
                                altura: rx.odAltura,
                              }}
                              oe={{
                                esf: rx.oeEsf,
                                cil: rx.oeCil,
                                eixo: rx.oeEixo,
                                add: rx.oeAdd,
                                dnp: rx.oeDnp,
                                altura: rx.oeAltura,
                              }}
                              lensType={rx.lensType}
                              medidaAro={rx.medidaAro}
                              prisma={rx.prisma}
                            />
                          )}

                          {(rx.dpTotal || rx.prisma || rx.prismaBase || rx.medidaAro || rx.queixa || rx.fileName || rx.fileUrl) && (
                            <div className="grid sm:grid-cols-2 gap-1.5 text-xs text-slate-300 tech-surface border border-[#D4AF37]/20 rounded-md p-2.5">
                              {rx.dpTotal && (
                                <p>
                                  <span className="font-medium text-slate-400">DP Total:</span>{' '}
                                  <span className="font-mono text-white">{rx.dpTotal}</span>
                                </p>
                              )}
                              {(rx.prisma || rx.prismaBase) && (
                                <p>
                                  <span className="font-medium text-slate-400">Prisma / Base:</span>{' '}
                                  <span className="font-mono text-white">
                                    {[rx.prisma, rx.prismaBase].filter(Boolean).join(' · ')}
                                  </span>
                                </p>
                              )}
                              {rx.medidaAro && (
                                <p>
                                  <span className="font-medium text-slate-400">Aro / Ponte / Haste:</span>{' '}
                                  <span className="font-mono text-white">{rx.medidaAro}</span>
                                </p>
                              )}
                              {rx.queixa && (
                                <p>
                                  <span className="font-medium text-slate-400">Queixa:</span>{' '}
                                  <span className="text-white">{rx.queixa}</span>
                                </p>
                              )}
                              {(rx.fileName || rx.fileUrl) && (
                                <p className="sm:col-span-2 flex items-center gap-1.5">
                                  <Paperclip className="w-3 h-3 text-[#F5C451] shrink-0" />
                                  <span className="font-mono text-slate-200 truncate">
                                    {rx.fileName || 'Receita anexada'}
                                  </span>
                                  {rx.fileUrl && /^https?:\/\//i.test(rx.fileUrl) && (
                                    <a
                                      href={rx.fileUrl}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 text-[#F5C451] font-semibold hover:underline ml-1"
                                    >
                                      <ExternalLink className="w-3 h-3" />
                                      <span>Abrir</span>
                                    </a>
                                  )}
                                </p>
                              )}
                            </div>
                          )}

                          {rx.notes && (
                            <p className="text-xs text-slate-400">{rx.notes}</p>
                          )}

                          <div className="flex items-center justify-between gap-2">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedDiagramRxId((curr) => (curr === rx.id ? null : rx.id))
                              }
                              className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-white cursor-pointer"
                            >
                              {expandedDiagramRxId === rx.id ? (
                                <ChevronUp className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5" />
                              )}
                              <span>{expandedDiagramRxId === rx.id ? 'Ocultar diagrama' : 'Ver diagrama'}</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => onCreateOrderFromPrescription(selectedCustomer, rx)}
                              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F5C451] hover:text-white cursor-pointer"
                            >
                              <FileText className="w-3.5 h-3.5" />
                              <span>Gerar OS com esta receita</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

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
                selectedCustomerId={selectedCustomer.id}
                onSelectCustomerId={(id) => setSelectedCustomerId(id)}
                showCustomerSelectorAndForm={false}
              />
            </>
          )}
        </div>
      </div>

      {/* Modal Cliente */}
      {showCustomerModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="tech-surface tech-reticle border border-[#D4AF37]/20 rounded-xl max-w-lg w-full p-6 space-y-4 my-8 shadow-2xl ideal-pop">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-white">
                {editingCustomer ? 'Editar Cliente' : 'Novo Cliente'}
              </h3>
              <button
                type="button"
                onClick={() => setShowCustomerModal(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <form onSubmit={handleSaveCustomer} noValidate className="space-y-3">
              <div className="grid sm:grid-cols-2 gap-3">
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
                    className="w-full px-3 py-2 text-sm bg-[#050506] border border-[#D4AF37]/25 text-slate-100 rounded-lg focus:outline-none focus:border-[#F5C451]"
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
                    placeholder="(11) 99999-0000"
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
                    className="w-full px-3 py-2 text-sm bg-[#050506] border border-[#D4AF37]/25 text-slate-100 rounded-lg focus:outline-none focus:border-[#F5C451]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">RG</label>
                  <input
                    type="text"
                    maxLength={FIELD_LIMITS.rg}
                    value={cRg}
                    onChange={(e) => setCRg(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-[#050506] border border-[#D4AF37]/25 text-slate-100 rounded-lg focus:outline-none focus:border-[#F5C451]"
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
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Convênio / Parceria
                  </label>
                  <input
                    type="text"
                    maxLength={60}
                    value={cConvenio}
                    onChange={(e) => setCConvenio(e.target.value)}
                    placeholder="Opcional"
                    className="w-full px-3 py-2 text-sm bg-[#050506] border border-[#D4AF37]/25 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    E-mail
                  </label>
                  <input
                    type="email"
                    maxLength={100}
                    value={cEmail}
                    onChange={(e) => setCEmail(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-[#050506] border border-[#D4AF37]/25 text-slate-100 rounded-lg focus:outline-none focus:border-[#F5C451]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Unidade de atendimento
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
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Preferências de armação / lentes
                  </label>
                  <input
                    type="text"
                    maxLength={200}
                    value={cPreferences}
                    onChange={(e) => setCPreferences(e.target.value)}
                    placeholder="Ex.: Armação leve em titânio, filtro azul..."
                    className="w-full px-3 py-2 text-sm bg-[#050506] border border-[#D4AF37]/25 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]"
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
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Observações gerais
                  </label>
                  <textarea
                    rows={2}
                    maxLength={FIELD_LIMITS.notes}
                    value={cNotes}
                    onChange={(e) => setCNotes(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-[#050506] border border-[#D4AF37]/25 text-slate-100 rounded-lg focus:outline-none focus:border-[#F5C451]"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCustomerModal(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-200 bg-white/[0.04] border border-[#D4AF37]/20 rounded-lg hover:bg-white/[0.08] cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-sm font-semibold tech-btn-gold rounded-lg disabled:opacity-60 cursor-pointer"
                >
                  {saving ? 'Salvando...' : 'Salvar Cliente'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Nova Receita */}
      {showRxModal && selectedCustomer && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="tech-surface border border-[#D4AF37]/20 rounded-xl max-w-3xl w-full p-5 sm:p-6 space-y-4 my-8 shadow-2xl ideal-pop">
            <div className="flex items-center justify-between gap-3 pb-3 border-b border-[#D4AF37]/20">
              <div>
                <h3 className="font-display text-base sm:text-lg font-bold text-white">
                  Registrar Receita
                </h3>
                <p className="text-xs text-slate-400">{selectedCustomer.name}</p>
              </div>
              <button
                type="button"
                onClick={() => setShowRxModal(false)}
                className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-white/[0.06] cursor-pointer"
                aria-label="Fechar modal"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSavePrescription} noValidate className="space-y-4">
              <div className="grid sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Origem</label>
                  <select
                    value={rxOrigin}
                    onChange={(e) => setRxOrigin(e.target.value as PrescriptionOrigin)}
                    className="w-full px-3 py-2 text-sm bg-[#050506] border border-[#D4AF37]/25 text-slate-100 rounded-lg focus:outline-none focus:border-[#F5C451]"
                  >
                    <option value="otica_optometrista">Exame na Ótica</option>
                    <option value="receita_externa">Receita Externa</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">Tipo de lente</label>
                  <select
                    value={rxLensType}
                    onChange={(e) => setRxLensType(e.target.value as LensType)}
                    className="w-full px-3 py-2 text-sm bg-[#050506] border border-[#D4AF37]/25 text-slate-100 rounded-lg focus:outline-none focus:border-[#F5C451]"
                  >
                    {Object.entries(LENS_TYPE_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Data do exame *
                  </label>
                  <input
                    type="date"
                    required
                    value={rxExamDate}
                    onChange={(e) => {
                      const val = e.target.value;
                      setRxExamDate(val);
                      if (val) setRxExpiryDate(addDaysToISO(val, 365));
                    }}
                    className="w-full px-3 py-2 text-sm bg-[#050506] border border-[#D4AF37]/25 text-slate-100 rounded-lg focus:outline-none focus:border-[#F5C451]"
                  />
                </div>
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
                onOdChange={(field: keyof RxEyeValues, val: string) => {
                  if (field === 'esf') setOdEsf(val);
                  if (field === 'cil') setOdCil(val);
                  if (field === 'eixo') setOdEixo(val);
                  if (field === 'add') setOdAdd(val);
                  if (field === 'dnp') setOdDnp(val);
                  if (field === 'altura') setOdAltura(val);
                }}
                onOeChange={(field: keyof RxEyeValues, val: string) => {
                  if (field === 'esf') setOeEsf(val);
                  if (field === 'cil') setOeCil(val);
                  if (field === 'eixo') setOeEixo(val);
                  if (field === 'add') setOeAdd(val);
                  if (field === 'dnp') setOeDnp(val);
                  if (field === 'altura') setOeAltura(val);
                }}
                onCopyOdToOe={copyOdToOe}
              />

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowRxExtras((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs text-slate-300 hover:text-[#F5C451] cursor-pointer"
                >
                  {showRxExtras ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {showRxExtras
                      ? 'Ocultar dados extras'
                      : 'DNP perto, Prisma/Base, Médico/CRM e foto/PDF da receita'}
                  </span>
                </button>
                <span className="text-xs text-slate-400">
                  Validade (12m): <strong className="font-mono text-white">{formatDateBR(rxExpiryDate)}</strong>
                </span>
              </div>

              {showRxExtras && (
                <div className="space-y-3 pt-3 border-t border-[#D4AF37]/20 ideal-pop">
                  <div className="grid sm:grid-cols-3 gap-2.5">
                    <input
                      type="text"
                      maxLength={12}
                      value={odDnpPerto}
                      onChange={(e) => setOdDnpPerto(e.target.value)}
                      placeholder="OD DNP Perto (mm)"
                      className="w-full px-3 py-2 text-sm font-mono bg-[#050506] border border-[#D4AF37]/25 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]"
                    />
                    <input
                      type="text"
                      maxLength={12}
                      value={oeDnpPerto}
                      onChange={(e) => setOeDnpPerto(e.target.value)}
                      placeholder="OE DNP Perto (mm)"
                      className="w-full px-3 py-2 text-sm font-mono bg-[#050506] border border-[#D4AF37]/25 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]"
                    />
                    <input
                      maxLength={24}
                      value={prismaBase}
                      onChange={(e) => setPrismaBase(e.target.value)}
                      placeholder="Base do Prisma (ex.: Nasal/Temporal)"
                      className="w-full px-3 py-2 text-sm font-mono bg-[#050506] border border-[#D4AF37]/25 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]"
                    />
                    <input
                      type="text"
                      maxLength={80}
                      value={rxProfName}
                      onChange={(e) => setRxProfName(e.target.value)}
                      placeholder="Nome do médico / optometrista"
                      className="w-full px-3 py-2 text-sm bg-[#050506] border border-[#D4AF37]/25 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]"
                    />
                    <input
                      type="text"
                      maxLength={30}
                      value={rxProfCrm}
                      onChange={(e) => setRxProfCrm(e.target.value)}
                      placeholder="CRM / Registro"
                      className="w-full px-3 py-2 text-sm bg-[#050506] border border-[#D4AF37]/25 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]"
                    />
                    <input
                      type="date"
                      value={rxExpiryDate}
                      onChange={(e) => setRxExpiryDate(e.target.value)}
                      aria-label="Data de validade"
                      className="w-full px-3 py-2 text-sm bg-[#050506] border border-[#D4AF37]/25 text-slate-100 rounded-lg focus:outline-none focus:border-[#F5C451]"
                    />
                    <input
                      maxLength={16}
                      value={dpTotal}
                      onChange={(e) => setDpTotal(e.target.value)}
                      placeholder="DP Total (ex.: 63/61 mm)"
                      className="w-full px-3 py-2 text-sm font-mono bg-[#050506] border border-[#D4AF37]/25 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]"
                    />
                    <input
                      maxLength={24}
                      value={prisma}
                      onChange={(e) => setPrisma(e.target.value)}
                      placeholder="Prisma (dioptria)"
                      className="w-full px-3 py-2 text-sm font-mono bg-[#050506] border border-[#D4AF37]/25 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]"
                    />
                    <input
                      maxLength={24}
                      value={medidaAro}
                      onChange={(e) => setMedidaAro(e.target.value)}
                      placeholder="Aro-Ponte-Haste (52-18-140)"
                      className="w-full px-3 py-2 text-sm font-mono bg-[#050506] border border-[#D4AF37]/25 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]"
                    />
                  </div>
                  <div className="grid sm:grid-cols-2 gap-2.5">
                    <div className="flex items-center gap-2">
                      <label className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-white/[0.04] border border-[#D4AF37]/20 rounded-lg hover:bg-white/[0.08] cursor-pointer shrink-0">
                        <Paperclip className="w-3.5 h-3.5 text-[#F5C451]" />
                        <span>Foto / PDF</span>
                        <input
                          type="file"
                          accept=".pdf,.jpg,.jpeg,.png,.webp"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) setRxFileName(f.name.slice(0, 120));
                          }}
                          className="hidden"
                        />
                      </label>
                      <input
                        type="text"
                        maxLength={120}
                        value={rxFileName}
                        onChange={(e) => setRxFileName(e.target.value)}
                        placeholder="Nome do arquivo da receita"
                        className="w-full px-3 py-2 text-xs font-mono bg-[#050506] border border-[#D4AF37]/25 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]"
                      />
                    </div>
                    <input
                      type="url"
                      maxLength={300}
                      value={rxFileUrl}
                      onChange={(e) => setRxFileUrl(e.target.value)}
                      placeholder="URL externa da receita (Drive/Nuvem opcional)"
                      className="w-full px-3 py-2 text-xs bg-[#050506] border border-[#D4AF37]/25 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]"
                    />
                  </div>
                  <input
                    maxLength={160}
                    value={queixa}
                    onChange={(e) => setQueixa(e.target.value)}
                    placeholder="Queixa principal (ex.: leitura, fotofobia, telas)"
                    className="w-full px-3 py-2 text-sm bg-[#050506] border border-[#D4AF37]/25 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]"
                  />
                  <textarea
                    rows={2}
                    maxLength={400}
                    value={rxNotes}
                    onChange={(e) => setRxNotes(e.target.value)}
                    placeholder="Observações técnicas ou recomendações..."
                    className="w-full px-3 py-2 text-sm bg-[#050506] border border-[#D4AF37]/25 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]"
                  />
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-[#D4AF37]/20">
                <button
                  type="button"
                  onClick={() => setShowRxModal(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-200 bg-white/[0.04] border border-[#D4AF37]/20 rounded-lg hover:bg-white/[0.08] cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-sm font-semibold tech-btn-gold rounded-lg disabled:opacity-60 cursor-pointer"
                >
                  {saving ? 'Salvando...' : 'Salvar Receita'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Importar CSV */}
      {showCsvModal && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="tech-surface tech-reticle border border-[#D4AF37]/20 rounded-xl max-w-lg w-full p-6 space-y-4 shadow-2xl ideal-pop">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-white">
                Importar Clientes de Planilha (CSV)
              </h3>
              <button
                type="button"
                onClick={() => setShowCsvModal(false)}
                className="text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <p className="text-xs text-slate-400">
              Cole linhas no formato <span className="font-mono font-semibold text-[#F5C451]">Nome;Telefone;CPF;Nascimento;Convenio</span> (máximo 50 linhas por lote).
            </p>
            <form onSubmit={handleCsvImport} noValidate className="space-y-3">
              <textarea
                rows={6}
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono bg-[#050506] border border-[#D4AF37]/25 text-slate-100 rounded-lg focus:outline-none focus:border-[#F5C451]"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCsvModal(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-200 bg-white/[0.04] border border-[#D4AF37]/20 rounded-lg hover:bg-white/[0.08] cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 text-sm font-semibold tech-btn-gold rounded-lg disabled:opacity-60 cursor-pointer"
                >
                  {saving ? 'Importando...' : 'Importar Clientes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
