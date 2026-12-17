import React, { useMemo, useState } from 'react';
import {
  Cake,
  CalendarClock,
  Check,
  Copy,
  MessageCircle,
  Percent,
} from 'lucide-react';
import { useToast } from '../lib/toast';
import {
  Customer,
  Promotion,
  Shop,
  buildWhatsAppHref,
  diffDaysISO,
  formatDateBR,
  todayISO,
} from '../types/optical';

interface Props {
  shop: Shop;
  customers: Customer[];
  promotions: Promotion[];
  activeStoreId: string;
  onOpenPromotions: () => void;
  onOpenAppointments: () => void;
}

export const MarketingView: React.FC<Props> = ({
  shop,
  customers,
  activeStoreId,
  onOpenPromotions,
  onOpenAppointments,
}) => {
  const { notify } = useToast();
  const [segment, setSegment] = useState<'renewal' | 'birthday'>('renewal');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const scopedCustomers = useMemo(
    () =>
      customers.filter(
        (c) => activeStoreId === 'all' || c.storeId === activeStoreId
      ),
    [customers, activeStoreId]
  );

  const today = todayISO();
  const currentMonth = today.slice(5, 7);

  const birthdayList = useMemo(
    () => scopedCustomers.filter((c) => c.birthDate?.slice(5, 7) === currentMonth),
    [scopedCustomers, currentMonth]
  );

  const renewalList = useMemo(
    () =>
      scopedCustomers.filter((c) => {
        if (!c.lastExamDate) return false;
        const diffDays = diffDaysISO(c.lastExamDate, today);
        return Number.isFinite(diffDays) && diffDays >= 365;
      }),
    [scopedCustomers, today]
  );

  const getMessage = (c: Customer) => {
    const first = c.name.trim().split(' ')[0] || c.name;
    if (segment === 'birthday') {
      const tpl =
        shop.whatsappTemplateBirthday ||
        'Parabéns, {cliente}! A {otica} deseja um feliz aniversário!';
      return tpl.replaceAll('{cliente}', first).replaceAll('{otica}', shop.name);
    }
    const tpl =
      shop.whatsappTemplateRenewal ||
      'Olá, {cliente}! Já faz 12 meses desde seu último exame de vista na {otica}. Vamos agendar sua revisão anual?';
    return tpl.replaceAll('{cliente}', first).replaceAll('{otica}', shop.name);
  };

  const targetList = segment === 'birthday' ? birthdayList : renewalList;

  const copyText = (id: string, text: string) => {
    navigator.clipboard?.writeText(text);
    setCopiedId(id);
    notify('Mensagem copiada para WhatsApp.', 'info');
    setTimeout(() => setCopiedId(null), 1600);
  };

  return (
    <div className="space-y-6 ideal-pop">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[#090B0E]">
            WhatsApp: Aniversário e Revisão Anual
          </h1>
          <p className="text-sm text-slate-500">
            Regra POP-001: disparos de WhatsApp restritos a alertas de aniversário e revisão anual (12 meses).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenPromotions}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:border-amber-500 hover:text-amber-700 cursor-pointer whitespace-nowrap ideal-pill-pop"
          >
            <Percent className="w-3.5 h-3.5" />
            <span>Promoções no PDV</span>
          </button>
          <button
            type="button"
            onClick={onOpenAppointments}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold tech-btn-gold rounded-lg cursor-pointer whitespace-nowrap"
          >
            <CalendarClock className="w-3.5 h-3.5" />
            <span>Agenda de Exames</span>
          </button>
        </div>
      </div>

      {/* 2 Públicos Permitidos no WhatsApp: Revisão Anual (12 meses) e Aniversariantes */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <button
          type="button"
          onClick={() => setSegment('renewal')}
          className={`text-left tech-surface border rounded-xl p-5 transition-colors cursor-pointer ideal-card-pop ${
            segment === 'renewal'
              ? 'border-amber-500 ring-2 ring-amber-500/15 tech-reticle'
              : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Revisão anual de vista (12 meses)</span>
            <CalendarClock className="w-4 h-4 text-amber-600" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-amber-700 tabular-nums">
            {renewalList.length}
          </p>
          <p className="mt-1 text-xs text-slate-500">Clientes com receita vencida (365 dias ou mais)</p>
        </button>

        <button
          type="button"
          onClick={() => setSegment('birthday')}
          className={`text-left tech-surface border rounded-xl p-5 transition-colors cursor-pointer ideal-card-pop ${
            segment === 'birthday'
              ? 'border-emerald-500 ring-2 ring-emerald-500/15 tech-reticle'
              : 'border-slate-200 hover:border-slate-300'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Aniversariantes do mês</span>
            <Cake className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-emerald-600 tabular-nums">
            {birthdayList.length}
          </p>
          <p className="mt-1 text-xs text-slate-500">Prontos para parabéns no WhatsApp</p>
        </button>
      </div>

      {/* Lista de Contatos */}
      <div className="tech-surface border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
          <h2 className="font-display text-sm font-semibold text-[#090B0E]">
            {segment === 'renewal' ? 'Lista de Revisão Anual (12 meses)' : 'Aniversariantes do Mês'}
          </h2>
          <span className="font-mono text-xs text-slate-500 tabular-nums">
            {targetList.length} {targetList.length === 1 ? 'cliente' : 'clientes'}
          </span>
        </div>

        {targetList.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-500">
            Nenhum cliente encontrado para este alerta neste momento.
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {targetList.map((c) => {
              const msg = getMessage(c);
              return (
                <div
                  key={c.id}
                  className="p-4 sm:p-5 space-y-2.5 hover:bg-slate-50"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-[#090B0E]">{c.name}</p>
                      <p className="text-xs font-mono text-slate-500 tabular-nums">
                        {c.phone}
                        {c.birthDate ? ` · Nasc. ${formatDateBR(c.birthDate)}` : ''}
                        {c.lastExamDate ? ` · Últ. exame ${formatDateBR(c.lastExamDate)}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => copyText(c.id, msg)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer ideal-pill-pop"
                      >
                        {copiedId === c.id ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedId === c.id ? 'Copiado' : 'Copiar'}</span>
                      </button>
                      <a
                        href={buildWhatsAppHref(c.phone, msg)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 ideal-pill-pop"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>Enviar WhatsApp</span>
                      </a>
                    </div>
                  </div>
                  <p className="tech-inset border border-slate-200 rounded-lg p-2.5 text-xs text-slate-700">
                    {msg}
                  </p>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
