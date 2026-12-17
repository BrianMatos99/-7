import React, { useMemo, useState } from 'react';
import {
  BellRing,
  Calendar,
  CalendarClock,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  MessageCircle,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import {
  deleteDoc,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { useToast } from '../lib/toast';
import {
  BILLING_SCOPE_LABELS,
  BILLING_TRIGGER_LABELS,
  BillingRule,
  BillingTargetScope,
  BillingTriggerMode,
  Installment,
  Shop,
  addDaysISO,
  buildWhatsAppHref,
  doesRuleMatchInstallmentOnDate,
  formatBRL,
  formatDateBR,
  formatRuleScheduleLabel,
  makeSafeId,
  renderBillingMessage,
  todayISO,
} from '../types/optical';

interface Props {
  uid: string;
  shop: Shop;
  installments: Installment[];
  billingRules: BillingRule[];
  activeStoreId: string;
}

const VARIABLE_TOKENS = [
  { token: '{cliente}', label: 'Primeiro nome' },
  { token: '{parcela}', label: 'Parcela (ex: 1/3)' },
  { token: '{valor}', label: 'Valor (R$)' },
  { token: '{vencimento}', label: 'Vencimento' },
  { token: '{venda}', label: 'Nº Venda' },
  { token: '{otica}', label: 'Nome da ótica' },
];

function nextOccurrenceOfDayOfMonth(day: number): string {
  const now = new Date();
  const clampedDay = Math.max(1, Math.min(28, day));
  let year = now.getFullYear();
  let month = now.getMonth();
  if (now.getDate() > day) {
    month += 1;
    if (month > 11) {
      month = 0;
      year += 1;
    }
  }
  const daysInTargetMonth = new Date(year, month + 1, 0).getDate();
  const finalDay = Math.min(day, daysInTargetMonth, Math.max(clampedDay, day));
  return `${year}-${String(month + 1).padStart(2, '0')}-${String(finalDay).padStart(2, '0')}`;
}

export const CollectionsView: React.FC<Props> = ({
  uid,
  shop,
  installments,
  billingRules,
  activeStoreId,
}) => {
  const { notify } = useToast();
  const today = todayISO();
  const [selectedDate, setSelectedDate] = useState(today);
  const [queueFilter, setQueueFilter] = useState<'scheduled' | 'all_open' | 'overdue'>(
    'scheduled'
  );
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Modal de criação/edição de regra
  const [showRuleModal, setShowRuleModal] = useState(false);
  const [editingRule, setEditingRule] = useState<BillingRule | null>(null);
  const [rTitle, setRTitle] = useState('');
  const [rMode, setRMode] = useState<BillingTriggerMode>('relative_due');
  const [rDayOffset, setRDayOffset] = useState('0');
  const [rDayOfMonth, setRDayOfMonth] = useState('10');
  const [rSpecificDate, setRSpecificDate] = useState(today);
  const [rSendTime, setRSendTime] = useState('09:00');
  const [rScope, setRScope] = useState<BillingTargetScope>('all_open');
  const [rTemplate, setRTemplate] = useState(
    'Olá, {cliente}! Lembrete da parcela {parcela} ({valor}) com vencimento em {vencimento} na {otica}.'
  );
  const [rActive, setRActive] = useState(true);
  const [savingRule, setSavingRule] = useState(false);

  const scopedInstallments = useMemo(
    () =>
      installments
        .filter((i) => activeStoreId === 'all' || i.storeId === activeStoreId)
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate)),
    [installments, activeStoreId]
  );

  const openInstallments = useMemo(
    () => scopedInstallments.filter((i) => i.status !== 'pago'),
    [scopedInstallments]
  );

  const overdueInstallments = useMemo(
    () => openInstallments.filter((i) => i.dueDate < selectedDate),
    [openInstallments, selectedDate]
  );

  // Próximos 14 dias com contagem de disparos programados
  const upcomingCalendarDays = useMemo(() => {
    const days: { iso: string; dayNum: string; weekLabel: string; count: number }[] = [];
    const weekNames = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
    for (let i = 0; i < 14; i++) {
      const iso = addDaysISO(i);
      const [y, m, d] = iso.split('-').map(Number);
      const dateObj = new Date(y, m - 1, d);
      let count = 0;
      for (const inst of openInstallments) {
        if (billingRules.some((r) => doesRuleMatchInstallmentOnDate(r, inst, iso))) {
          count += 1;
        }
      }
      days.push({
        iso,
        dayNum: String(d).padStart(2, '0'),
        weekLabel: i === 0 ? 'Hoje' : weekNames[dateObj.getDay()],
        count,
      });
    }
    return days;
  }, [openInstallments, billingRules]);

  interface QueueEntry {
    installment: Installment;
    matchedRules: BillingRule[];
    primaryRule?: BillingRule;
    message: string;
  }

  const scheduledEntries = useMemo<QueueEntry[]>(() => {
    const entries: QueueEntry[] = [];
    for (const inst of openInstallments) {
      const matched = billingRules.filter((r) =>
        doesRuleMatchInstallmentOnDate(r, inst, selectedDate)
      );
      if (matched.length > 0) {
        const primary = matched[0];
        entries.push({
          installment: inst,
          matchedRules: matched,
          primaryRule: primary,
          message: renderBillingMessage(primary.template, inst, shop.name),
        });
      }
    }
    return entries;
  }, [openInstallments, billingRules, selectedDate, shop.name]);

  const displayedEntries = useMemo<QueueEntry[]>(() => {
    if (queueFilter === 'scheduled') return scheduledEntries;

    const list = queueFilter === 'overdue' ? overdueInstallments : openInstallments;
    const fallbackTemplate =
      billingRules.find((r) => r.active)?.template ||
      'Olá, {cliente}! Lembrete da parcela {parcela} ({valor}) com vencimento em {vencimento} na {otica}.';

    return list.map((inst) => {
      const matched = billingRules.filter((r) =>
        doesRuleMatchInstallmentOnDate(r, inst, selectedDate)
      );
      const primary = matched[0];
      return {
        installment: inst,
        matchedRules: matched,
        primaryRule: primary,
        message: renderBillingMessage(primary?.template || fallbackTemplate, inst, shop.name),
      };
    });
  }, [
    queueFilter,
    scheduledEntries,
    overdueInstallments,
    openInstallments,
    billingRules,
    selectedDate,
    shop.name,
  ]);

  const openReceivableTotal = useMemo(
    () => openInstallments.reduce((acc, i) => acc + i.amount, 0),
    [openInstallments]
  );

  const overdueTotal = useMemo(
    () => overdueInstallments.reduce((acc, i) => acc + i.amount, 0),
    [overdueInstallments]
  );

  const activeRulesCount = useMemo(
    () => billingRules.filter((r) => r.active).length,
    [billingRules]
  );

  const openNewRuleModal = () => {
    setEditingRule(null);
    setRTitle('');
    setRMode('relative_due');
    setRDayOffset('0');
    setRDayOfMonth('10');
    setRSpecificDate(selectedDate);
    setRSendTime('09:00');
    setRScope('all_open');
    setRTemplate(
      'Olá, {cliente}! Lembrete da parcela {parcela} ({valor}) com vencimento em {vencimento} na {otica}. Podemos ajudar com a chave Pix?'
    );
    setRActive(true);
    setShowRuleModal(true);
  };

  const openEditRuleModal = (rule: BillingRule) => {
    setEditingRule(rule);
    setRTitle(rule.title);
    setRMode(rule.triggerMode);
    setRDayOffset(String(rule.dayOffset));
    setRDayOfMonth(String(rule.dayOfMonth));
    setRSpecificDate(rule.specificDate || selectedDate);
    setRSendTime(rule.sendTime || '09:00');
    setRScope(rule.targetScope);
    setRTemplate(rule.template);
    setRActive(rule.active);
    setShowRuleModal(true);
  };

  const handleSaveRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rTitle.trim() || !rTemplate.trim()) return;
    setSavingRule(true);

    const parsedOffset = Math.max(-60, Math.min(180, Math.round(Number(rDayOffset) || 0)));
    const parsedDayMonth = Math.max(1, Math.min(31, Math.round(Number(rDayOfMonth) || 10)));
    const payload = {
      title: rTitle.trim().slice(0, 80),
      triggerMode: rMode,
      dayOffset: parsedOffset,
      dayOfMonth: parsedDayMonth,
      specificDate: (rMode === 'specific_date' ? rSpecificDate : '').slice(0, 12),
      sendTime: (rSendTime || '09:00').slice(0, 8),
      channel: 'whatsapp' as const,
      targetScope: rScope,
      template: rTemplate.trim().slice(0, 500),
      active: rActive,
      updatedAt: serverTimestamp(),
    };

    try {
      if (editingRule) {
        await updateDoc(doc(db, 'shops', shop.id, 'billingRules', editingRule.id), payload);
      } else {
        const ruleId = makeSafeId('rule');
        await setDoc(doc(db, 'shops', shop.id, 'billingRules', ruleId), {
          ownerId: uid,
          ...payload,
          createdAt: serverTimestamp(),
        });
      }
      notify(editingRule ? 'Regra de cobrança atualizada.' : 'Nova regra programada salva!');
      setShowRuleModal(false);
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `shops/${shop.id}/billingRules`);
    } finally {
      setSavingRule(false);
    }
  };

  const toggleRuleActive = async (rule: BillingRule) => {
    try {
      await updateDoc(doc(db, 'shops', shop.id, 'billingRules', rule.id), {
        active: !rule.active,
        updatedAt: serverTimestamp(),
      });
      notify(rule.active ? 'Regra pausada.' : 'Regra ativada!', 'info');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `shops/${shop.id}/billingRules/${rule.id}`);
    }
  };

  const handleDeleteRule = async (rule: BillingRule) => {
    try {
      await deleteDoc(doc(db, 'shops', shop.id, 'billingRules', rule.id));
      notify('Regra removida.', 'info');
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `shops/${shop.id}/billingRules/${rule.id}`);
    }
  };

  const handleBootstrapDefaultRules = async () => {
    setBusyId('bootstrap');
    try {
      const batch = writeBatch(db);
      batch.set(doc(db, 'shops', shop.id, 'billingRules', makeSafeId('rule')), {
        ownerId: uid,
        title: 'Lembrete prévio (2 dias antes)',
        triggerMode: 'relative_due',
        dayOffset: -2,
        dayOfMonth: 10,
        specificDate: '',
        sendTime: '09:00',
        channel: 'whatsapp',
        targetScope: 'upcoming_only',
        template:
          'Olá, {cliente}! Passando para lembrar que a parcela {parcela} ({valor}) na {otica} vence em {vencimento}.',
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'shops', shop.id, 'billingRules', makeSafeId('rule')), {
        ownerId: uid,
        title: 'Aviso no dia do vencimento',
        triggerMode: 'relative_due',
        dayOffset: 0,
        dayOfMonth: 10,
        specificDate: '',
        sendTime: '09:30',
        channel: 'whatsapp',
        targetScope: 'upcoming_only',
        template:
          'Olá, {cliente}! Hoje ({vencimento}) vence sua parcela {parcela} no valor de {valor} na {otica}. Deseja a chave Pix?',
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'shops', shop.id, 'billingRules', makeSafeId('rule')), {
        ownerId: uid,
        title: 'Cobrança fixa todo dia 10 (Vencidas)',
        triggerMode: 'day_of_month',
        dayOffset: 0,
        dayOfMonth: 10,
        specificDate: '',
        sendTime: '10:00',
        channel: 'whatsapp',
        targetScope: 'overdue_only',
        template:
          'Olá, {cliente}! Consta em aberto na {otica} a parcela {parcela} ({valor}), vencida em {vencimento}. Podemos regularizar hoje?',
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      notify('3 regras padrão de cobrança criadas!');
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `shops/${shop.id}/billingRules`);
    } finally {
      setBusyId(null);
    }
  };

  const markNotified = async (inst: Installment) => {
    setBusyId(`notify_${inst.id}`);
    try {
      await updateDoc(doc(db, 'shops', shop.id, 'installments', inst.id), {
        lastNotifiedAt: selectedDate,
        updatedAt: serverTimestamp(),
      });
      notify(`Envio registrado para ${inst.customerName}.`);
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `shops/${shop.id}/installments/${inst.id}`
      );
    } finally {
      setBusyId(null);
    }
  };

  const markPaid = async (inst: Installment) => {
    setBusyId(`pay_${inst.id}`);
    try {
      await updateDoc(doc(db, 'shops', shop.id, 'installments', inst.id), {
        status: 'pago',
        paidDate: todayISO(),
        updatedAt: serverTimestamp(),
      });
      notify(`Parcela de ${inst.customerName} marcada como paga!`);
    } catch (error) {
      handleFirestoreError(
        error,
        OperationType.UPDATE,
        `shops/${shop.id}/installments/${inst.id}`
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleCopy = (id: string, text: string) => {
    navigator.clipboard?.writeText(text);
    setCopiedId(id);
    notify('Mensagem de cobrança copiada.', 'info');
    setTimeout(() => setCopiedId(null), 1800);
  };

  const sampleInstallment: Installment = openInstallments[0] || {
    id: 'preview',
    ownerId: uid,
    saleId: 'sale_preview',
    saleNumber: 'VD-2092',
    customerName: 'Fernanda Oliveira',
    customerPhone: '(11) 99123-4488',
    storeId: 'store_matriz',
    installmentNumber: 1,
    totalInstallments: 3,
    dueDate: selectedDate,
    amount: 260,
    status: 'aberto',
  };

  const modalInputClass =
    'w-full px-3 py-2 text-sm bg-white border border-slate-300 text-slate-900 placeholder:text-slate-400 rounded-lg focus:outline-none focus:border-amber-500';

  return (
    <div className="space-y-6 ideal-pop">
      {/* Cabeçalho */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#090B0E]">
            Cobranças e Mensagens Programadas
          </h1>
          <p className="text-sm text-slate-500">
            Agende lembretes de WhatsApp por dias do vencimento, dias fixos do mês ou datas específicas.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {billingRules.length === 0 && (
            <button
              type="button"
              onClick={handleBootstrapDefaultRules}
              disabled={busyId === 'bootstrap'}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-300 rounded-lg hover:bg-amber-100 cursor-pointer whitespace-nowrap ideal-pill-pop"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{busyId === 'bootstrap' ? 'Criando...' : 'Criar 3 regras padrão'}</span>
            </button>
          )}

          <button
            type="button"
            onClick={openNewRuleModal}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold tech-btn-gold rounded-lg transition-all cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Nova Regra Programada</span>
          </button>
        </div>
      </div>

      {/* KPIs de Cobrança */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="tech-surface tech-reticle border border-slate-200 rounded-xl p-5 ideal-card-pop">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Em aberto (Carnê)</p>
          <p className="mt-2 font-mono text-2xl font-bold text-[#090B0E] tabular-nums">
            {formatBRL(openReceivableTotal)}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
            {openInstallments.length}{' '}
            {openInstallments.length === 1 ? 'parcela ativa' : 'parcelas ativas'}
          </p>
        </div>

        <div className="tech-surface border border-slate-200 rounded-xl p-5 ideal-card-pop">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Vencidas até a data</p>
          <p
            className={`mt-2 font-mono text-2xl font-bold tabular-nums ${
              overdueInstallments.length > 0 ? 'text-rose-600' : 'text-[#090B0E]'
            }`}
          >
            {formatBRL(overdueTotal)}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 tabular-nums">
            {overdueInstallments.length}{' '}
            {overdueInstallments.length === 1 ? 'parcela em atraso' : 'parcelas em atraso'}
          </p>
        </div>

        <div className="tech-surface border border-slate-200 rounded-xl p-5 ideal-card-pop">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Disparos no dia selecionado</p>
          <p className="mt-2 font-mono text-2xl font-bold text-amber-700 tabular-nums">
            {scheduledEntries.length}
          </p>
          <p className="mt-1.5 text-xs text-slate-500 font-mono tabular-nums">
            Data: {formatDateBR(selectedDate)}
          </p>
        </div>

        <div className="tech-surface border border-slate-200 rounded-xl p-5 ideal-card-pop">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">Regras programadas</p>
          <p className="mt-2 font-mono text-2xl font-bold text-emerald-700 tabular-nums">
            {activeRulesCount} / {billingRules.length}
          </p>
          <p className="mt-1.5 text-xs text-slate-500">Regras ativas no WhatsApp</p>
        </div>
      </div>

      {/* Seletor de Data Específica e Agenda de 14 Dias */}
      <div className="tech-surface tech-reticle border border-slate-200 rounded-xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-700">
              <CalendarClock className="w-4 h-4 text-amber-600" />
              <span>Agenda de disparos por dia:</span>
            </div>
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              aria-label="Selecionar data para visualizar cobranças programadas"
              className="px-3 py-1.5 text-xs font-mono bg-white border border-slate-300 text-slate-900 rounded-lg focus:outline-none focus:border-amber-500"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { label: 'Hoje', date: today },
              { label: 'Amanhã', date: addDaysISO(1) },
              { label: 'Dia 05', date: nextOccurrenceOfDayOfMonth(5) },
              { label: 'Dia 10', date: nextOccurrenceOfDayOfMonth(10) },
              { label: 'Dia 15', date: nextOccurrenceOfDayOfMonth(15) },
              { label: 'Dia 20', date: nextOccurrenceOfDayOfMonth(20) },
            ].map((preset) => {
              const active = selectedDate === preset.date;
              return (
                <button
                  key={preset.label}
                  type="button"
                  onClick={() => setSelectedDate(preset.date)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ideal-pill-pop ${
                    active
                      ? 'bg-[#090B0E] text-[#FFD000] border-[#090B0E] font-semibold'
                      : 'bg-white text-slate-600 border-slate-300 hover:text-slate-900 hover:bg-slate-50'
                  }`}
                >
                  {preset.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Faixa de 14 dias */}
        <div className="grid grid-cols-7 lg:grid-cols-14 gap-1.5">
          {upcomingCalendarDays.map((d) => {
            const isSelected = d.iso === selectedDate;
            return (
              <button
                key={d.iso}
                type="button"
                onClick={() => setSelectedDate(d.iso)}
                className={`p-2 rounded-lg border text-center transition-colors cursor-pointer ideal-pill-pop ${
                  isSelected
                    ? 'bg-amber-50 border-amber-500 text-[#090B0E]'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:border-slate-300'
                }`}
              >
                <p className={`text-[10px] ${isSelected ? 'text-amber-700 font-semibold' : 'text-slate-500'}`}>
                  {d.weekLabel}
                </p>
                <p className="font-mono text-xs font-bold tabular-nums mt-0.5">
                  {d.dayNum}
                </p>
                <p
                  className={`font-mono text-[10px] mt-0.5 tabular-nums ${
                    d.count > 0 ? 'text-amber-700 font-bold' : 'text-slate-400'
                  }`}
                >
                  {d.count > 0 ? `${d.count} env.` : '—'}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Área Principal: Fila de Disparos (7 cols) + Regras Programadas (5 cols) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-7 tech-surface border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold text-[#090B0E]">
                Fila de Cobranças — {formatDateBR(selectedDate)}
              </h2>
              <p className="text-xs text-slate-500">
                Mensagens prontas com valores e vencimento preenchidos automaticamente.
              </p>
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-lg w-fit">
              {[
                { id: 'scheduled', label: `Programadas (${scheduledEntries.length})` },
                { id: 'overdue', label: `Vencidas (${overdueInstallments.length})` },
                { id: 'all_open', label: `Em aberto (${openInstallments.length})` },
              ].map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setQueueFilter(tab.id as typeof queueFilter)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ideal-pill-pop ${
                    queueFilter === tab.id
                      ? 'bg-[#090B0E] text-[#FFD000] font-semibold shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {displayedEntries.length === 0 ? (
            <div className="p-10 text-center space-y-2.5">
              <BellRing className="w-8 h-8 text-slate-400 mx-auto" />
              <p className="text-sm font-semibold text-[#090B0E]">
                {queueFilter === 'scheduled'
                  ? `Nenhuma cobrança programada para ${formatDateBR(selectedDate)}.`
                  : 'Nenhuma parcela encontrada nesta visualização.'}
              </p>
              <p className="text-xs text-slate-500 max-w-md mx-auto">
                {openInstallments.length === 0
                  ? 'Quando houver vendas no Crediário / Carnê pelo PDV, as parcelas aparecerão aqui automaticamente.'
                  : 'Selecione outra data no calendário acima, altere o filtro para "Em aberto" ou crie uma regra para este dia.'}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {displayedEntries.map(({ installment: inst, matchedRules, primaryRule, message }) => {
                const isOverdue = inst.dueDate < selectedDate;
                const notifiedToday = inst.lastNotifiedAt === selectedDate;
                return (
                  <div key={inst.id} className="p-4 sm:p-5 space-y-3 hover:bg-slate-50/70">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <span className="font-mono font-semibold text-amber-700 tabular-nums">
                            {inst.saleNumber} · Parcela {inst.installmentNumber}/{inst.totalInstallments}
                          </span>
                          <span className="text-slate-400">·</span>
                          <span
                            className={`font-semibold ${
                              isOverdue ? 'text-rose-600' : 'text-amber-700'
                            }`}
                          >
                            {isOverdue ? 'Vencida em ' : 'Vence em '}
                            <span className="font-mono tabular-nums">
                              {formatDateBR(inst.dueDate)}
                            </span>
                          </span>
                        </div>
                        <p className="mt-1 text-sm font-semibold text-slate-900">
                          {inst.customerName}
                        </p>
                        <p className="text-xs font-mono text-slate-500 tabular-nums">
                          {inst.customerPhone || 'Sem telefone cadastrado'}
                          {inst.lastNotifiedAt
                            ? ` · Último aviso: ${formatDateBR(inst.lastNotifiedAt)}`
                            : ''}
                        </p>
                      </div>

                      <div className="text-right shrink-0">
                        <p className="font-mono text-base font-bold text-[#090B0E] tabular-nums">
                          {formatBRL(inst.amount)}
                        </p>
                        {primaryRule && (
                          <p className="text-[11px] text-slate-500 inline-flex items-center gap-1">
                            <Clock className="w-3 h-3 text-amber-600" />
                            <span>
                              {primaryRule.sendTime} · {primaryRule.title}
                            </span>
                          </p>
                        )}
                      </div>
                    </div>

                    {matchedRules.length > 1 && (
                      <p className="text-[11px] text-slate-500">
                        Regras ativas neste dia: {matchedRules.map((r) => r.title).join(' · ')}
                      </p>
                    )}

                    <div className="tech-inset border border-slate-200 rounded-lg p-3 text-xs text-slate-700 leading-relaxed">
                      {message}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      <div className="flex flex-wrap items-center gap-2">
                        {inst.customerPhone ? (
                          <a
                            href={buildWhatsAppHref(inst.customerPhone, message)}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => markNotified(inst)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 transition-colors ideal-pill-pop"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            <span>Enviar no WhatsApp</span>
                          </a>
                        ) : (
                          <span className="text-xs text-slate-500">
                            Cadastre o WhatsApp do cliente para envio direto
                          </span>
                        )}

                        <button
                          type="button"
                          onClick={() => handleCopy(inst.id, message)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer ideal-pill-pop"
                        >
                          {copiedId === inst.id ? (
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                          ) : (
                            <Copy className="w-3.5 h-3.5 text-slate-500" />
                          )}
                          <span>{copiedId === inst.id ? 'Copiado' : 'Copiar'}</span>
                        </button>

                        {!notifiedToday && (
                          <button
                            type="button"
                            onClick={() => markNotified(inst)}
                            disabled={busyId === `notify_${inst.id}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:border-amber-500 cursor-pointer ideal-pill-pop"
                          >
                            <Check className="w-3.5 h-3.5 text-amber-600" />
                            <span>Marcar avisado</span>
                          </button>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => markPaid(inst)}
                        disabled={busyId === `pay_${inst.id}`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold tech-btn-gold disabled:opacity-60 rounded-lg cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Dar Baixa</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Coluna Direita: Regras Programadas por Dias Específicos */}
        <div className="xl:col-span-5 tech-surface border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <div>
              <h2 className="font-display text-base font-semibold text-[#090B0E]">
                Regras de Envio em Dias Específicos
              </h2>
              <p className="text-xs text-slate-500">
                Ative, pause ou crie dias personalizados de cobrança.
              </p>
            </div>
            <button
              type="button"
              onClick={openNewRuleModal}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-300 rounded-lg hover:bg-amber-100 cursor-pointer whitespace-nowrap ideal-pill-pop"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Regra</span>
            </button>
          </div>

          {billingRules.length === 0 ? (
            <div className="py-8 text-center space-y-3 border border-dashed border-slate-300 rounded-lg p-4">
              <Calendar className="w-7 h-7 text-slate-400 mx-auto" />
              <p className="text-xs text-slate-500">
                Nenhuma regra configurada. Crie uma regra ou carregue o pacote padrão.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {billingRules.map((rule) => (
                <div
                  key={rule.id}
                  className={`tech-inset border rounded-lg p-4 space-y-2.5 transition-colors ${
                    rule.active ? 'border-slate-200' : 'border-slate-200/70 opacity-65'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-900 truncate">
                        {rule.title}
                      </p>
                      <p className="text-xs font-mono font-semibold text-amber-700 mt-0.5">
                        {formatRuleScheduleLabel(rule)}
                      </p>
                      <p className="text-[11px] text-slate-500 mt-0.5">
                        {BILLING_SCOPE_LABELS[rule.targetScope]}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => toggleRuleActive(rule)}
                        className={`px-2 py-1 text-[11px] font-semibold rounded border cursor-pointer ${
                          rule.active
                            ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                            : 'bg-white border-slate-300 text-slate-500'
                        }`}
                      >
                        {rule.active ? 'Ativa' : 'Pausada'}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditRuleModal(rule)}
                        className="p-1.5 text-slate-400 hover:text-amber-700 cursor-pointer"
                        title="Editar regra"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteRule(rule)}
                        className="p-1.5 text-slate-400 hover:text-rose-600 cursor-pointer"
                        title="Excluir regra"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <p className="text-xs text-slate-600 line-clamp-2 border-t border-slate-200 pt-2">
                    {rule.template}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Modal Criar / Editar Regra Programada */}
      {showRuleModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
          <div className="tech-surface tech-reticle border border-slate-200 rounded-xl max-w-xl w-full p-6 space-y-4 my-8 shadow-2xl ideal-pop">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-[#090B0E]">
                {editingRule ? 'Editar Regra de Cobrança' : 'Nova Regra de Mensagem Programada'}
              </h3>
              <button
                type="button"
                onClick={() => setShowRuleModal(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveRule} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Nome da regra *
                </label>
                <input
                  type="text"
                  required
                  maxLength={80}
                  value={rTitle}
                  onChange={(e) => setRTitle(e.target.value)}
                  placeholder="Ex.: Aviso 3 dias após vencimento / Cobrança dia 15"
                  className={modalInputClass}
                />
              </div>

              <div className="space-y-2">
                <label className="block text-xs font-medium text-slate-700">
                  Quando programar o envio?
                </label>
                <div className="grid sm:grid-cols-3 gap-2">
                  {(Object.keys(BILLING_TRIGGER_LABELS) as BillingTriggerMode[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setRMode(mode)}
                      className={`px-3 py-2 text-xs font-medium rounded-lg border text-left transition-colors cursor-pointer ideal-pill-pop ${
                        rMode === mode
                          ? 'bg-amber-50 border-amber-500 text-amber-800 font-semibold'
                          : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {BILLING_TRIGGER_LABELS[mode]}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid sm:grid-cols-3 gap-3">
                {rMode === 'relative_due' && (
                  <div className="sm:col-span-2 space-y-1.5">
                    <label className="block text-xs font-medium text-slate-700">
                      Diferença em dias do vencimento (- antes, 0 no dia, + após)
                    </label>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <input
                        type="number"
                        min="-60"
                        max="180"
                        value={rDayOffset}
                        onChange={(e) => setRDayOffset(e.target.value)}
                        className="w-24 px-3 py-2 text-sm font-mono bg-white border border-slate-300 text-slate-900 rounded-lg focus:outline-none focus:border-amber-500"
                      />
                      {[-3, -2, 0, 3, 7, 15].map((d) => (
                        <button
                          key={d}
                          type="button"
                          onClick={() => setRDayOffset(String(d))}
                          className={`px-2 py-1 text-xs font-mono rounded border cursor-pointer ${
                            Number(rDayOffset) === d
                              ? 'bg-[#090B0E] border-[#090B0E] text-[#FFD000] font-semibold'
                              : 'bg-white border-slate-300 text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {d === 0 ? 'D-0' : d > 0 ? `D+${d}` : `D${d}`}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {rMode === 'day_of_month' && (
                  <div className="sm:col-span-2 space-y-1.5">
                    <label className="block text-xs font-medium text-slate-700">
                      Dia específico de cada mês (1 a 31)
                    </label>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <input
                        type="number"
                        min="1"
                        max="31"
                        value={rDayOfMonth}
                        onChange={(e) => setRDayOfMonth(e.target.value)}
                        className="w-20 px-3 py-2 text-sm font-mono bg-white border border-slate-300 text-slate-900 rounded-lg focus:outline-none focus:border-amber-500"
                      />
                      {[5, 10, 15, 20, 25].map((day) => (
                        <button
                          key={day}
                          type="button"
                          onClick={() => setRDayOfMonth(String(day))}
                          className={`px-2 py-1 text-xs font-mono rounded border cursor-pointer ${
                            Number(rDayOfMonth) === day
                              ? 'bg-[#090B0E] border-[#090B0E] text-[#FFD000] font-semibold'
                              : 'bg-white border-slate-300 text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          Dia {String(day).padStart(2, '0')}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {rMode === 'specific_date' && (
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Data específica do disparo *
                    </label>
                    <input
                      type="date"
                      required
                      value={rSpecificDate}
                      onChange={(e) => setRSpecificDate(e.target.value)}
                      className={`${modalInputClass} font-mono`}
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Horário
                  </label>
                  <input
                    type="time"
                    required
                    value={rSendTime}
                    onChange={(e) => setRSendTime(e.target.value)}
                    className={`${modalInputClass} font-mono`}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Quais parcelas entram nesta regra?
                </label>
                <select
                  value={rScope}
                  onChange={(e) => setRScope(e.target.value as BillingTargetScope)}
                  className={modalInputClass}
                >
                  {(Object.entries(BILLING_SCOPE_LABELS) as [BillingTargetScope, string][]).map(
                    ([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    )
                  )}
                </select>
              </div>

              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-medium text-slate-700">
                    Mensagem de WhatsApp *
                  </label>
                  <span className="text-[11px] text-slate-500">
                    Toque nos campos para inserir
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {VARIABLE_TOKENS.map((v) => (
                    <button
                      key={v.token}
                      type="button"
                      onClick={() => setRTemplate((prev) => `${prev}${prev.endsWith(' ') || !prev ? '' : ' '}${v.token}`)}
                      title={v.label}
                      className="px-2 py-1 text-[11px] font-mono font-semibold text-amber-800 bg-amber-50 border border-amber-300 rounded hover:bg-amber-100 cursor-pointer ideal-pill-pop"
                    >
                      {v.token}
                    </button>
                  ))}
                </div>
                <textarea
                  rows={3}
                  required
                  maxLength={500}
                  value={rTemplate}
                  onChange={(e) => setRTemplate(e.target.value)}
                  className="w-full px-3 py-2 text-xs bg-white border border-slate-300 text-slate-900 rounded-lg focus:outline-none focus:border-amber-500"
                />
                <div className="tech-inset border border-slate-200 rounded-lg p-2.5 text-xs text-slate-700">
                  <span className="font-semibold text-amber-700">Prévia: </span>
                  {renderBillingMessage(rTemplate, sampleInstallment, shop.name)}
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={rActive}
                  onChange={(e) => setRActive(e.target.checked)}
                  className="rounded border-slate-300 bg-white accent-amber-500"
                />
                <span>Regra ativa na agenda de cobranças</span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowRuleModal(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer ideal-pill-pop"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingRule}
                  className="px-4 py-2 text-sm font-semibold tech-btn-gold disabled:opacity-60 rounded-lg cursor-pointer"
                >
                  {savingRule ? 'Salvando...' : 'Salvar Regra'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
