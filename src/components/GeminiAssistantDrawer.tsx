import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Bot,
  Check,
  Copy,
  RotateCcw,
  Send,
  Sparkles,
  X,
} from 'lucide-react';
import {
  CommissionPayout,
  Customer,
  Installment,
  OS_STATUS_LABELS,
  Product,
  ROLE_LABELS,
  Sale,
  ServiceOrder,
  Shop,
  StaffMember,
  StoreUnit,
  currentMonthKey,
  formatBRL,
  getAvailableProductQty,
  getBirthdayStatus,
  getTimestampISODate,
  todayISO,
} from '../types/optical';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  createdAt: string;
}

interface Props {
  open: boolean;
  onClose: () => void;
  initialPrompt?: string | null;
  onConsumeInitialPrompt?: () => void;
  shop: Shop;
  stores: StoreUnit[];
  activeStoreId: string;
  activeStaff?: StaffMember;
  staff: StaffMember[];
  customers: Customer[];
  products: Product[];
  orders: ServiceOrder[];
  sales: Sale[];
  installments: Installment[];
  commissionPayouts: CommissionPayout[];
}

const QUICK_PROMPTS = [
  {
    label: 'Resumo operacional de hoje',
    prompt:
      'Faça um resumo executivo da operação de hoje na ótica: vendas, ordens de serviço em aberto/atrasadas, estoque crítico, inadimplência e pontos de atenção imediatos.',
  },
  {
    label: 'Analisar comissões e metas',
    prompt:
      'Analise o desempenho comercial da equipe neste mês, destaque os vendedores com maior faturamento, comissões estimadas e sugira ações práticas para bater a meta.',
  },
  {
    label: 'Sugerir lente para receita',
    prompt:
      'Quais argumentos comerciais objetivos posso usar no balcão para recomendar lente antirreflexo, filtro azul ou multifocal digital conforme o perfil de uso do cliente?',
  },
  {
    label: 'Mensagens de aniversário WhatsApp',
    prompt:
      'Crie 3 modelos curtos e acolhedores de WhatsApp para os aniversariantes de hoje e desta semana, incluindo um convite gentil para limpeza e ajuste gratuito dos óculos na ótica.',
  },
];

export const GeminiAssistantDrawer: React.FC<Props> = ({
  open,
  onClose,
  initialPrompt,
  onConsumeInitialPrompt,
  shop,
  stores,
  activeStoreId,
  activeStaff,
  staff,
  customers,
  products,
  orders,
  sales,
  installments,
  commissionPayouts,
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [modelName, setModelName] = useState('gemini-4-hydrogen');

  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const activeAbortRef = useRef<AbortController | null>(null);

  const today = todayISO();
  const monthKey = currentMonthKey();

  const storeName = useMemo(() => {
    if (activeStoreId === 'all') {
      return `Todas as unidades (${stores.length || 1})`;
    }
    return stores.find((s) => s.id === activeStoreId)?.name || shop.name;
  }, [activeStoreId, stores, shop.name]);

  const operationalContext = useMemo(() => {
    const scopeFilter = <T extends { storeId?: string }>(items: T[]) =>
      activeStoreId === 'all' ? items : items.filter((item) => item.storeId === activeStoreId);

    const scopedSales = scopeFilter(sales).filter((s) => s.status !== 'cancelado');
    const scopedOrders = scopeFilter(orders);
    const scopedProducts = scopeFilter(products);
    const scopedCustomers = scopeFilter(customers);
    const scopedInstallments = scopeFilter(installments);
    const scopedStaff = staff.filter((s) => s.active);
    const scopedPayouts = scopeFilter(commissionPayouts);

    const getSaleDate = (s: Sale) => getTimestampISODate(s.createdAt);

    const todaySales = scopedSales.filter((s) => getSaleDate(s) === today);
    const todayRevenue = todaySales.reduce((acc, s) => acc + (s.totalAmount || 0), 0);
    const monthSales = scopedSales.filter((s) => getSaleDate(s).startsWith(monthKey));
    const monthRevenue = monthSales.reduce((acc, s) => acc + (s.totalAmount || 0), 0);

    const openOrders = scopedOrders.filter(
      (o) => o.status !== 'entregue' && o.status !== 'cancelado'
    );
    const overdueOrders = openOrders.filter((o) => o.dueDate && o.dueDate < today);
    const readyOrders = openOrders.filter((o) => o.status === 'pronto');

    const statusBreakdown = openOrders.reduce<Record<string, number>>((acc, o) => {
      const label = OS_STATUS_LABELS[o.status] || o.status;
      acc[label] = (acc[label] || 0) + 1;
      return acc;
    }, {});

    const lowStockProducts = scopedProducts.filter(
      (p) => p.category !== 'servico' && getAvailableProductQty(p) <= (p.minStock ?? 2)
    );

    const openInstallments = scopedInstallments.filter((i) => i.status !== 'pago');
    const overdueInstallments = openInstallments.filter(
      (i) => i.dueDate < today || i.status === 'atrasado'
    );
    const overdueTotal = overdueInstallments.reduce((acc, i) => acc + (i.amount || 0), 0);

    const sellerStats = new Map<string, { name: string; count: number; total: number; rate: number }>();
    scopedStaff.forEach((m) => {
      sellerStats.set(m.id, {
        name: m.name,
        count: 0,
        total: 0,
        rate: m.commissionRate ?? 5,
      });
    });
    monthSales.forEach((s) => {
      const key = s.sellerId || s.sellerName || 'sem_vendedor';
      const existing = sellerStats.get(key);
      if (existing) {
        existing.count += 1;
        existing.total += s.totalAmount || 0;
      } else {
        sellerStats.set(key, {
          name: s.sellerName || 'Operador',
          count: 1,
          total: s.totalAmount || 0,
          rate: s.commissionRate ?? 5,
        });
      }
    });

    const topSellersText = Array.from(sellerStats.values())
      .filter((item) => item.count > 0)
      .sort((a, b) => b.total - a.total)
      .slice(0, 6)
      .map(
        (s) =>
          `- ${s.name}: ${s.count} venda(s), ${formatBRL(s.total)}, comissão base ${s.rate}% (${formatBRL(
            (s.total * s.rate) / 100
          )})`
      )
      .join('\n');

    const pendingPayouts = scopedPayouts.filter((p) => p.status === 'pendente');
    const pendingPayoutsTotal = pendingPayouts.reduce((acc, p) => acc + (p.netAmount || 0), 0);

    const birthdayEntries = scopedCustomers
      .map((c) => ({
        customer: c,
        status: getBirthdayStatus(c.birthDate, today),
      }))
      .filter((item) => item.status.isValid && (item.status.isToday || item.status.isUpcoming7Days))
      .sort((a, b) => a.status.daysUntil - b.status.daysUntil);

    const birthdaysText =
      birthdayEntries.length > 0
        ? birthdayEntries
            .slice(0, 10)
            .map(
              ({ customer, status }) =>
                `- ${customer.name} (${status.dayMonthLabel}${
                  status.isToday ? ' - HOJE' : ` - em ${status.daysUntil}d`
                }, tel: ${customer.phone || 'sem telefone'})`
            )
            .join('\n')
        : 'Nenhum aniversariante hoje ou nos próximos 7 dias.';

    const osBreakdownText =
      Object.entries(statusBreakdown)
        .map(([k, v]) => `${k}: ${v}`)
        .join(', ') || 'Nenhuma OS em aberto';

    const lines = [
      `Data de hoje: ${today} | Mês atual: ${monthKey}`,
      `Vendas hoje: ${todaySales.length} venda(s) | Faturamento hoje: ${formatBRL(todayRevenue)}`,
      `Vendas no mês: ${monthSales.length} venda(s) | Faturamento mensal: ${formatBRL(monthRevenue)}`,
      `Ordens de Serviço em aberto: ${openOrders.length} (${osBreakdownText})`,
      `O.S. prontas para retirada: ${readyOrders.length} | O.S. com entrega atrasada: ${overdueOrders.length}`,
      `Clientes cadastrados: ${scopedCustomers.length} | Produtos no estoque: ${scopedProducts.length} (${lowStockProducts.length} com estoque baixo/zerado)`,
      `Crediário em aberto: ${openInstallments.length} parcela(s) | Vencidas: ${overdueInstallments.length} (${formatBRL(overdueTotal)})`,
      `Repasses de comissão pendentes: ${pendingPayouts.length} (${formatBRL(pendingPayoutsTotal)})`,
      `Desempenho vendedores no mês:\n${topSellersText || 'Sem vendas atribuídas neste mês.'}`,
      `Aniversariantes (hoje e próximos 7 dias):\n${birthdaysText}`,
    ];

    return lines.join('\n').slice(0, 5200);
  }, [
    activeStoreId,
    commissionPayouts,
    customers,
    installments,
    monthKey,
    orders,
    products,
    sales,
    staff,
    today,
  ]);

  const sendMessage = async (textToSend: string) => {
    const trimmed = textToSend.trim();
    if (!trimmed || loading) return;

    const userMsg: ChatMessage = {
      id: `usr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      role: 'user',
      text: trimmed,
      createdAt: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
    };

    const historySnapshot = messages.slice(-12).map((m) => ({
      role: m.role,
      text: m.text,
    }));

    setMessages((prev) => [...prev, userMsg]);
    setInput('');
    setErrorMsg('');
    setLoading(true);

    const controller = new AbortController();
    activeAbortRef.current = controller;

    try {
      const res = await fetch('/api/assistant/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        signal: controller.signal,
        body: JSON.stringify({
          message: trimmed,
          history: historySnapshot,
          context: {
            shopName: shop.name,
            storeName,
            activeStaffName: activeStaff?.name || 'Operador',
            activeStaffRole: activeStaff ? ROLE_LABELS[activeStaff.role] : 'Gerente',
            todayDate: today,
            summaryText: operationalContext,
          },
        }),
      });

      const payload = (await res.json().catch(() => ({}))) as {
        reply?: string;
        model?: string;
        error?: string;
      };

      if (!res.ok || !payload.reply) {
        setErrorMsg(
          payload.error ||
            `Erro ${res.status} ao consultar o Assistente Gemini. Verifique a configuração do servidor.`
        );
        return;
      }

      if (payload.model) {
        setModelName(payload.model);
      }

      const botMsg: ChatMessage = {
        id: `ast_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        role: 'assistant',
        text: payload.reply,
        createdAt: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
      };

      setMessages((prev) => [...prev, botMsg]);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      setErrorMsg(
        'Não foi possível conectar ao servidor do Assistente Gemini (/api/assistant/chat).'
      );
    } finally {
      activeAbortRef.current = null;
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open && initialPrompt && initialPrompt.trim()) {
      const prompt = initialPrompt.trim();
      onConsumeInitialPrompt?.();
      void sendMessage(prompt);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialPrompt]);

  useEffect(() => {
    if (open) {
      scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, loading, open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useEffect(() => {
    return () => {
      activeAbortRef.current?.abort();
    };
  }, []);

  if (!open) return null;

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => {
        setCopiedId((curr) => (curr === id ? null : curr));
      }, 1800);
    } catch {
      // Clipboard blocked
    }
  };

  const handleReset = () => {
    activeAbortRef.current?.abort();
    setLoading(false);
    setMessages([]);
    setErrorMsg('');
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end no-print">
      <div
        className="fixed inset-0 bg-black/75 backdrop-blur-xs"
        onClick={onClose}
        aria-hidden="true"
      />

      <aside
        role="dialog"
        aria-label="Assistente Gemini da Ótica"
        className="relative w-full max-w-lg h-full bg-[#060608] border-l border-[#D4AF37]/30 shadow-2xl flex flex-col ideal-pop"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-[#D4AF37]/25 bg-[#0A0908] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-lg bg-[#F5C451]/15 border border-[#F5C451]/45 flex items-center justify-center shrink-0">
              <Sparkles className="w-4 h-4 text-[#F5C451]" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-[#F5F2EB] truncate">
                Assistente Gemini
              </h2>
              <p className="text-[11px] text-slate-400 truncate">
                {storeName} · Modelo <span className="font-mono text-[#F5C451]">{modelName}</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {messages.length > 0 && (
              <button
                type="button"
                onClick={handleReset}
                title="Nova conversa"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-300 bg-white/[0.04] border border-[#D4AF37]/20 rounded-lg hover:bg-[#F5C451]/10 hover:text-white cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5 text-[#F5C451]" />
                <span>Limpar</span>
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar assistente"
              className="p-1.5 text-slate-400 hover:text-white rounded-lg hover:bg-white/[0.08] cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Messages / Empty State */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {messages.length === 0 && (
            <div className="space-y-4">
              <div className="rounded-xl bg-[#0D0C0A] border border-[#D4AF37]/25 p-4 space-y-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#F5C451]">
                  <Bot className="w-4 h-4" />
                  <span>Consultor conectado aos dados da loja</span>
                </div>
                <p className="text-xs text-slate-300 leading-relaxed">
                  Pergunte sobre faturamento diário, comissões dos vendedores, metas, ordens de serviço em atraso, recomendação comercial de lentes ou peça mensagens prontas para WhatsApp de aniversário e cobrança.
                </p>
              </div>

              <div className="space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Sugestões rápidas
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {QUICK_PROMPTS.map((item) => (
                    <button
                      key={item.label}
                      type="button"
                      disabled={loading}
                      onClick={() => void sendMessage(item.prompt)}
                      className="text-left p-3 rounded-lg bg-[#0B0A09] border border-[#D4AF37]/20 hover:border-[#F5C451]/60 hover:bg-[#F5C451]/10 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      <span className="block text-xs font-semibold text-[#F5F2EB]">
                        {item.label}
                      </span>
                      <span className="block text-[11px] text-slate-400 mt-0.5 line-clamp-2">
                        {item.prompt}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {messages.map((msg) => {
            const isUser = msg.role === 'user';
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[92%] rounded-xl px-4 py-3 text-xs leading-relaxed ${
                    isUser
                      ? 'bg-[#F5C451] text-[#050506] font-medium'
                      : 'bg-[#0E0D0B] border border-[#D4AF37]/25 text-[#F5F2EB]'
                  }`}
                >
                  <div className="whitespace-pre-wrap break-words">{msg.text}</div>
                </div>
                <div className="mt-1 flex items-center gap-2 px-1 text-[10px] text-slate-500">
                  <span>
                    {isUser ? activeStaff?.name || 'Você' : 'Gemini'} · {msg.createdAt}
                  </span>
                  {!isUser && (
                    <button
                      type="button"
                      onClick={() => void handleCopy(msg.id, msg.text)}
                      className="inline-flex items-center gap-1 text-slate-400 hover:text-[#F5C451] cursor-pointer"
                    >
                      {copiedId === msg.id ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-400" />
                          <span className="text-emerald-400">Copiado</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>Copiar</span>
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>
            );
          })}

          {loading && (
            <div className="flex items-start">
              <div className="rounded-xl px-4 py-3 bg-[#0E0D0B] border border-[#D4AF37]/25 text-xs text-slate-300 flex items-center gap-2.5">
                <div className="w-3.5 h-3.5 border-2 border-[#F5C451] border-t-transparent rounded-full animate-spin shrink-0" />
                <span>Analisando dados da ótica com Gemini...</span>
              </div>
            </div>
          )}

          {errorMsg && (
            <div className="rounded-xl p-3.5 bg-rose-500/12 border border-rose-500/35 text-xs text-rose-200 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-semibold text-rose-100">Falha na consulta ao assistente</p>
                <p className="text-rose-200/90 leading-relaxed">{errorMsg}</p>
              </div>
            </div>
          )}

          <div ref={scrollEndRef} />
        </div>

        {/* Input Form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendMessage(input);
          }}
          className="p-4 border-t border-[#D4AF37]/25 bg-[#0A0908] space-y-2 shrink-0"
        >
          <div className="flex items-end gap-2">
            <textarea
              ref={textareaRef}
              rows={2}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void sendMessage(input);
                }
              }}
              placeholder="Pergunte sobre vendas, comissões, receitas, estoque ou peça textos para WhatsApp..."
              className="flex-1 resize-none rounded-lg bg-[#050506] border border-[#D4AF37]/30 px-3 py-2 text-xs text-[#F5F2EB] placeholder:text-slate-500 focus:outline-none focus:border-[#F5C451]"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="h-10 px-4 rounded-lg tech-btn-gold text-xs font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer shrink-0"
            >
              <Send className="w-3.5 h-3.5" />
              <span>Enviar</span>
            </button>
          </div>
          <p className="text-[10px] text-slate-500">
            Enter para enviar · Shift+Enter para nova linha · Contexto em tempo real da unidade ativa
          </p>
        </form>
      </aside>
    </div>
  );
};
