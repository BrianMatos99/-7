import React, { useMemo, useState } from 'react';
import {
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  MessageCircle,
  Plus,
  X,
} from 'lucide-react';
import { doc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { db, getFriendlyFirestoreError, logFirestoreError, OperationType } from '../lib/firebase';
import { useToast } from '../lib/toast';
import {
  APPOINTMENT_STATUS_LABELS,
  APPOINTMENT_TYPE_LABELS,
  Appointment,
  AppointmentServiceType,
  AppointmentStatus,
  Customer,
  Shop,
  StaffMember,
  StoreUnit,
  buildWhatsAppHref,
  formatDateBR,
  makeSafeId,
  todayISO,
} from '../types/optical';

interface Props {
  uid: string;
  shop: Shop;
  stores: StoreUnit[];
  staff: StaffMember[];
  customers: Customer[];
  appointments: Appointment[];
  activeStoreId: string;
  onStartOSForCustomer: (customer: Customer) => void;
}

export const AppointmentsView: React.FC<Props> = ({
  uid,
  shop,
  stores,
  staff,
  customers,
  appointments,
  activeStoreId,
  onStartOSForCustomer,
}) => {
  const { notify } = useToast();
  const [filterDate, setFilterDate] = useState(todayISO());
  const [statusFilter, setStatusFilter] = useState<'all' | AppointmentStatus>('all');
  const [showAllDates, setShowAllDates] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [saving, setSaving] = useState(false);

  const defaultStoreId =
    activeStoreId === 'all' ? stores[0]?.id || 'store_matriz' : activeStoreId;

  const [customerId, setCustomerId] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [staffId, setStaffId] = useState(staff[0]?.id || '');
  const [serviceType, setServiceType] = useState<AppointmentServiceType>('exame_vista');
  const [date, setDate] = useState(todayISO());
  const [time, setTime] = useState('10:00');
  const [notes, setNotes] = useState('');

  const scoped = useMemo(() => {
    return appointments
      .filter((a) => activeStoreId === 'all' || a.storeId === activeStoreId)
      .filter((a) => showAllDates || a.date === filterDate)
      .filter((a) => statusFilter === 'all' || a.status === statusFilter)
      .sort((a, b) => `${a.date} ${a.time}`.localeCompare(`${b.date} ${b.time}`));
  }, [appointments, activeStoreId, showAllDates, filterDate, statusFilter]);

  const selectExistingCustomer = (id: string) => {
    setCustomerId(id);
    const c = customers.find((item) => item.id === id);
    if (c) {
      setCustomerName(c.name);
      setCustomerPhone(c.phone);
    }
  };

  const openNew = () => {
    setCustomerId('');
    setCustomerName('');
    setCustomerPhone('');
    setStaffId(staff[0]?.id || '');
    setServiceType('exame_vista');
    setDate(filterDate || todayISO());
    setTime('10:00');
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
    const assigned = staff.find((s) => s.id === staffId);
    const apptId = makeSafeId('appt');
    try {
      await setDoc(doc(db, 'shops', shop.id, 'appointments', apptId), {
        ownerId: uid,
        storeId: defaultStoreId,
        customerId,
        customerName: customerName.trim().slice(0, 100),
        customerPhone: customerPhone.trim().slice(0, 24),
        staffId: assigned?.id || '',
        staffName: (assigned?.name || '').slice(0, 80),
        serviceType,
        date: date.slice(0, 12),
        time: time.slice(0, 8),
        status: 'agendado',
        notes: notes.trim().slice(0, 400),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      notify(`Atendimento agendado para ${customerName.trim()}!`);
      setShowModal(false);
    } catch (error) {
      notify(getFriendlyFirestoreError(error), 'error');
      logFirestoreError(error, OperationType.CREATE, `shops/${shop.id}/appointments`);
    } finally {
      setSaving(false);
    }
  };

  const updateStatus = async (appt: Appointment, nextStatus: AppointmentStatus) => {
    try {
      await updateDoc(doc(db, 'shops', shop.id, 'appointments', appt.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });
      notify(
        `${appt.customerName}: ${APPOINTMENT_STATUS_LABELS[nextStatus]}.`,
        'info'
      );
    } catch (error) {
      notify(getFriendlyFirestoreError(error), 'error');
      logFirestoreError(
        error,
        OperationType.UPDATE,
        `shops/${shop.id}/appointments/${appt.id}`
      );
    }
  };

  const handleConvertToOS = (appt: Appointment) => {
    const existing = customers.find((c) => c.id === appt.customerId);
    if (existing) {
      onStartOSForCustomer(existing);
      return;
    }
    onStartOSForCustomer({
      id: appt.customerId || makeSafeId('cust'),
      ownerId: uid,
      name: appt.customerName,
      phone: appt.customerPhone || '',
      storeId: appt.storeId,
    });
  };

  const modalInputClass =
    'w-full px-3 py-2 text-sm bg-[#050506] border border-[#D4AF37]/25 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]';

  return (
    <div className="space-y-6 ideal-pop">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-white">
            Atendimentos e Fila de Exames
          </h1>
          <p className="text-sm text-slate-400">
            Organize exames de vista, recepção no balcão, ajustes de oficina e entregas.
          </p>
        </div>

        <button
          type="button"
          onClick={openNew}
          className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold tech-btn-gold rounded-lg cursor-pointer whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>Novo Atendimento</span>
        </button>
      </div>

      {/* Controles de Filtro */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setShowAllDates((v) => !v)}
            className={`px-3 py-2 text-xs font-medium rounded-lg border cursor-pointer ideal-pill-pop ${
              showAllDates
                ? 'bg-[#F5C451]/15 border-[#F5C451]/45 text-[#F5C451] font-semibold'
                : 'tech-surface border-[#D4AF37]/25 text-slate-300 hover:bg-white/[0.06]'
            }`}
          >
            {showAllDates ? 'Todas as datas' : 'Filtrando por dia'}
          </button>

          {!showAllDates && (
            <input
              type="date"
              value={filterDate}
              onChange={(e) => setFilterDate(e.target.value)}
              className="px-3 py-1.5 text-xs font-mono bg-[#050506] border border-[#D4AF37]/25 text-slate-100 rounded-lg focus:outline-none focus:border-[#F5C451]"
            />
          )}
        </div>

        <div className="flex items-center gap-1 p-1 tech-surface border border-[#D4AF37]/20 rounded-lg overflow-x-auto w-fit max-w-full">
          <button
            type="button"
            onClick={() => setStatusFilter('all')}
            className={`px-2.5 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap border ideal-pill-pop ${
              statusFilter === 'all'
                ? 'tech-nav-active border-[#F5C451] font-semibold'
                : 'text-slate-400 hover:text-white hover:bg-white/[0.06] border-transparent'
            }`}
          >
            Todos ({appointments.length})
          </button>
          {(Object.entries(APPOINTMENT_STATUS_LABELS) as [AppointmentStatus, string][]).map(
            ([st, label]) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-2.5 py-1.5 text-xs font-medium rounded-md cursor-pointer whitespace-nowrap border ideal-pill-pop ${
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
      </div>

      {/* Lista de Atendimentos */}
      <div className="tech-surface tech-reticle border border-[#D4AF37]/20 rounded-xl overflow-hidden">
        {scoped.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <CalendarClock className="w-8 h-8 text-slate-500 mx-auto" />
            <p className="text-sm text-slate-400">
              Nenhum atendimento agendado nesta seleção.
            </p>
            <button
              type="button"
              onClick={openNew}
              className="px-4 py-2 text-xs font-semibold tech-btn-gold rounded-lg cursor-pointer"
            >
              Agendar primeiro atendimento
            </button>
          </div>
        ) : (
          <div className="divide-y divide-white/10">
            {scoped.map((appt) => (
              <div
                key={appt.id}
                className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 hover:bg-white/[0.04]"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono font-semibold text-[#F5C451] tabular-nums">
                      {formatDateBR(appt.date)} · {appt.time}
                    </span>
                    <span className="text-slate-600">·</span>
                    <span className="text-slate-200 font-medium">
                      {APPOINTMENT_TYPE_LABELS[appt.serviceType]}
                    </span>
                    <span className="text-slate-600">·</span>
                    <span
                      className={
                        appt.status === 'concluido'
                          ? 'text-emerald-400 font-medium'
                          : appt.status === 'cancelado'
                          ? 'text-slate-500'
                          : appt.status === 'em_atendimento'
                          ? 'text-[#F5C451] font-medium'
                          : 'text-slate-300 font-medium'
                      }
                    >
                      {APPOINTMENT_STATUS_LABELS[appt.status]}
                    </span>
                  </div>

                  <p className="text-base font-semibold text-white truncate">
                    {appt.customerName}
                  </p>
                  <p className="text-xs text-slate-400">
                    {appt.customerPhone || 'Sem telefone'}
                    {appt.staffName ? ` · Responsável: ${appt.staffName}` : ''}
                    {appt.notes ? ` · ${appt.notes}` : ''}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {appt.status === 'agendado' && (
                    <button
                      type="button"
                      onClick={() => updateStatus(appt, 'aguardando')}
                      className="px-3 py-1.5 text-xs font-medium text-[#F5C451] bg-[#F5C451]/12 border border-[#F5C451]/35 rounded-lg hover:bg-[#F5C451]/20 cursor-pointer ideal-pill-pop"
                    >
                      Chegou na loja
                    </button>
                  )}
                  {(appt.status === 'agendado' || appt.status === 'aguardando') && (
                    <button
                      type="button"
                      onClick={() => updateStatus(appt, 'em_atendimento')}
                      className="px-3 py-1.5 text-xs font-medium text-slate-200 bg-white/[0.06] border border-[#D4AF37]/25 rounded-lg hover:bg-white/[0.12] cursor-pointer ideal-pill-pop"
                    >
                      Atender agora
                    </button>
                  )}
                  {appt.status !== 'concluido' && appt.status !== 'cancelado' && (
                    <button
                      type="button"
                      onClick={() => updateStatus(appt, 'concluido')}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-emerald-300 bg-emerald-500/12 border border-emerald-500/35 rounded-lg hover:bg-emerald-500/20 cursor-pointer ideal-pill-pop"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Concluir</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleConvertToOS(appt)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold tech-btn-gold rounded-lg cursor-pointer"
                  >
                    <ClipboardList className="w-3.5 h-3.5" />
                    <span>Abrir OS</span>
                  </button>
                  {appt.customerPhone && (
                    <a
                      href={buildWhatsAppHref(
                        appt.customerPhone,
                        `Olá, ${appt.customerName.split(' ')[0]}! Confirmando seu horário na ${shop.name} em ${formatDateBR(appt.date)} às ${appt.time}.`
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="p-2 text-emerald-400 bg-[#050506] border border-[#D4AF37]/25 rounded-lg hover:border-emerald-500/45 hover:bg-emerald-500/15 ideal-pill-pop"
                      title="Confirmar via WhatsApp"
                    >
                      <MessageCircle className="w-4 h-4" />
                    </a>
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
                Novo Atendimento / Exame de Vista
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
                  Selecionar cliente já cadastrado (opcional)
                </label>
                <select
                  value={customerId}
                  onChange={(e) => selectExistingCustomer(e.target.value)}
                  className={modalInputClass}
                >
                  <option value="">Digitar nome avulso / novo cliente...</option>
                  {customers.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} · {c.phone}
                    </option>
                  ))}
                </select>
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
                    placeholder="(11) 99999-0000"
                    className={modalInputClass}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Tipo de atendimento
                  </label>
                  <select
                    value={serviceType}
                    onChange={(e) => setServiceType(e.target.value as AppointmentServiceType)}
                    className={modalInputClass}
                  >
                    {Object.entries(APPOINTMENT_TYPE_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Profissional / Vendedor
                  </label>
                  <select
                    value={staffId}
                    onChange={(e) => setStaffId(e.target.value)}
                    className={modalInputClass}
                  >
                    <option value="">Qualquer atendente</option>
                    {staff
                      .filter((s) => s.active)
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Data *
                  </label>
                  <input
                    type="date"
                    required
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className={`${modalInputClass} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1">
                    Horário *
                  </label>
                  <input
                    type="time"
                    required
                    value={time}
                    onChange={(e) => setTime(e.target.value)}
                    className={`${modalInputClass} font-mono`}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1">
                  Observações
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
                  {saving ? 'Salvando...' : 'Agendar Atendimento'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
