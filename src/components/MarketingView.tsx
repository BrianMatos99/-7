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
          <h1 className="font-display text-2xl font-bold text-white">
            WhatsApp: Aniversário e Revisão Anual
          </h1>
          <p className="text-sm text-slate-400">
            Regra POP-001: disparos de WhatsApp restritos a alertas de aniversário e revisão anual (12 meses).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenPromotions}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-200 bg-white/[0.05] border border-[#D4AF37]/25 rounded-lg hover:border-[#F5C451]/50 hover:text-[#F5C451] cursor-pointer whitespace-nowrap ideal-pill-pop"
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
              ? 'border-[#F5C451] ring-2 ring-[#F5C451]/20 tech-reticle'
              : 'border-[#D4AF37]/20 hover:border-white/25'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Revisão anual de vista (12 meses)</span>
            <CalendarClock className="w-4 h-4 text-[#F5C451]" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-[#F5C451] tabular-nums">
            {renewalList.length}
          </p>
          <p className="mt-1 text-xs text-slate-400">Clientes com receita vencida (365 dias ou mais)</p>
        </button>

        <button
          type="button"
          onClick={() => setSegment('birthday')}
          className={`text-left tech-surface border rounded-xl p-5 transition-colors cursor-pointer ideal-card-pop ${
            segment === 'birthday'
              ? 'border-emerald-500 ring-2 ring-emerald-500/20 tech-reticle'
              : 'border-[#D4AF37]/20 hover:border-white/25'
          }`}
        >
          <div className="flex items-center justify-between text-xs text-slate-400">
            <span>Aniversariantes do mês</span>
            <Cake className="w-4 h-4 text-emerald-400" />
          </div>
          <p className="mt-2 font-mono text-2xl font-bold text-emerald-400 tabular-nums">
            {birthdayList.length}
          </p>
          <p className="mt-1 text-xs text-slate-400">Prontos para parabéns no WhatsApp</p>
        </button>
      </div>

      {/* Lista de Contatos */}
      <div className="tech-surface border border-[#D4AF37]/20 rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#D4AF37]/20 flex items-center justify-between">
          <h2 className="font-display text-sm font-semibold text-white">
            {segment === 'renewal' ? 'Lista de Revisão Anual (12 meses)' : 'Aniversariantes do Mês'}
          </h2>
          <span className="font-mono text-xs text-slate-400 tabular-nums">
            {targetList.length} {targetList.length === 1 ? 'cliente' : 'clientes'}
          </span>
        </div>

        {targetList.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-400">
            Nenhum cliente encontrado para este alerta neste momento.
          </div>
        ) : (
          <div className="divide-y divide-white/10">
            {targetList.map((c) => {
              const msg = getMessage(c);
              return (
                <div
                  key={c.id}
                  className="p-4 sm:p-5 space-y-2.5 hover:bg-white/[0.04]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-white">{c.name}</p>
                      <p className="text-xs font-mono text-slate-400 tabular-nums">
                        {c.phone}
                        {c.birthDate ? ` · Nasc. ${formatDateBR(c.birthDate)}` : ''}
                        {c.lastExamDate ? ` · Últ. exame ${formatDateBR(c.lastExamDate)}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => copyText(c.id, msg)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs text-slate-200 bg-white/[0.05] border border-[#D4AF37]/25 rounded-lg hover:bg-white/[0.1] cursor-pointer ideal-pill-pop"
                      >
                        {copiedId === c.id ? (
                          <Check className="w-3.5 h-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        <span>{copiedId === c.id ? 'Copiado' : 'Copiar'}</span>
                      </button>
                      <a
                        href={buildWhatsAppHref(c.phone, msg)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-300 bg-emerald-500/12 border border-emerald-500/35 rounded-lg hover:bg-emerald-500/20 ideal-pill-pop"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        <span>Enviar WhatsApp</span>
                      </a>
                    </div>
                  </div>
                  <p className="tech-inset border border-[#D4AF37]/20 rounded-lg p-2.5 text-xs text-slate-300">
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
