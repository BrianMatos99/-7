import React, { useState } from 'react';
import { Building2, Sparkles, ArrowRight } from 'lucide-react';
import { createDemoShop, createEmptyShop } from '../lib/seedData';
import { IdealBrandMark } from './IdealBrandMark';

const BRAND_LOGO = '/assets/aistudio/WhatsApp_Image_2026-12-16_at_22.21.41_5755ed45.jpeg';

interface Props {
  uid: string;
  onCreated: () => void;
}

export const OnboardingView: React.FC<Props> = ({ uid, onCreated }) => {
  const [shopName, setShopName] = useState('IDEAL ÓTICA');
  const [storeName, setStoreName] = useState('IDEAL ÓTICA — Loja Única');
  const [city, setCity] = useState('');
  const [phone, setPhone] = useState('');
  const [managerName, setManagerName] = useState('Gerente');
  const [sellerName, setSellerName] = useState('Vendedor(a)');
  const [cashierName, setCashierName] = useState('Caixa');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [logoFailed, setLogoFailed] = useState(false);

  const handleBlankSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shopName.trim()) {
      setError('Informe o nome da sua ótica.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await createEmptyShop({
        uid,
        shopName,
        storeName,
        city,
        phone,
        managerName,
        sellerName,
        cashierName,
      });
      onCreated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao configurar ótica.');
    } finally {
      setBusy(false);
    }
  };

  const handleDemo = async () => {
    setBusy(true);
    setError('');
    try {
      await createDemoShop(uid);
      onCreated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erro ao criar base de exemplo.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen tech-canvas flex items-center justify-center p-4 sm:p-6">
      <div className="max-w-2xl w-full tech-surface tech-reticle border border-white/10 rounded-xl p-6 sm:p-8 space-y-6 ideal-pop">
        <div className="flex flex-col sm:flex-row sm:items-center gap-4">
          {!logoFailed ? (
            <div className="h-14 w-48 rounded-xl bg-[#FFD000] border border-[#FFE97A]/70 shadow-xs px-2 py-1 flex items-center justify-center shrink-0">
              <img
                src={BRAND_LOGO}
                alt="Logomarca Ideal Ótica"
                referrerPolicy="no-referrer"
                onError={() => setLogoFailed(true)}
                className="w-full h-full object-contain"
              />
            </div>
          ) : (
            <div className="w-48 shrink-0">
              <IdealBrandMark shopName={shopName || 'IDEAL ÓTICA'} showRays />
            </div>
          )}
          <div>
            <h1 className="font-display text-xl font-bold text-white">
              Configurar IDEAL ÓTICA (Começar do Zero)
            </h1>
            <p className="text-sm text-slate-400">
              Loja única com 3 perfis prontos (Gerente, Vendedor e Caixa) para celular e notebook.
            </p>
          </div>
        </div>

        <form onSubmit={handleBlankSubmit} className="space-y-4">
          <div className="grid sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Nome da ótica *
              </label>
              <input
                type="text"
                required
                maxLength={80}
                value={shopName}
                onChange={(e) => setShopName(e.target.value)}
                className="w-full px-3 py-2.5 text-sm bg-[#0B0D11] text-white border border-white/15 rounded-lg focus:outline-none focus:border-[#FFD000]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                WhatsApp da loja
              </label>
              <input
                type="text"
                maxLength={24}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="(00) 90000-0000"
                className="w-full px-3 py-2.5 text-sm bg-[#0B0D11] text-white border border-white/15 rounded-lg focus:outline-none focus:border-[#FFD000]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Nome da unidade *
              </label>
              <input
                type="text"
                required
                maxLength={80}
                value={storeName}
                onChange={(e) => setStoreName(e.target.value)}
                className="w-full px-3 py-2.5 text-sm bg-[#0B0D11] text-white border border-white/15 rounded-lg focus:outline-none focus:border-[#FFD000]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Cidade / UF
              </label>
              <input
                type="text"
                maxLength={80}
                value={city}
                onChange={(e) => setCity(e.target.value)}
                placeholder="Ex.: Goiânia - GO"
                className="w-full px-3 py-2.5 text-sm bg-[#0B0D11] text-white border border-white/15 rounded-lg focus:outline-none focus:border-[#FFD000]"
              />
            </div>
          </div>

          <div className="border-t border-white/10 pt-4 space-y-2.5">
            <p className="text-xs font-medium text-slate-300">
              Equipe da loja (3 usuários iniciais)
            </p>
            <div className="grid sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Gerente</label>
                <input
                  type="text"
                  maxLength={80}
                  value={managerName}
                  onChange={(e) => setManagerName(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-[#0B0D11] text-white border border-white/15 rounded-lg focus:outline-none focus:border-[#FFD000]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Vendedor(a)</label>
                <input
                  type="text"
                  maxLength={80}
                  value={sellerName}
                  onChange={(e) => setSellerName(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-[#0B0D11] text-white border border-white/15 rounded-lg focus:outline-none focus:border-[#FFD000]"
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Caixa</label>
                <input
                  type="text"
                  maxLength={80}
                  value={cashierName}
                  onChange={(e) => setCashierName(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-[#0B0D11] text-white border border-white/15 rounded-lg focus:outline-none focus:border-[#FFD000]"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-2">
            <button
              type="button"
              onClick={handleDemo}
              disabled={busy}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-white/[0.05] border border-white/15 hover:bg-white/[0.1] disabled:opacity-60 text-slate-200 text-xs font-medium rounded-lg ideal-pill-pop cursor-pointer"
            >
              <Sparkles className="w-4 h-4 text-[#FFD000]" />
              <span>Testar com dados de exemplo</span>
            </button>

            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 tech-btn-gold disabled:opacity-60 text-[#090B0E] text-sm font-semibold rounded-lg cursor-pointer"
            >
              <Building2 className="w-4 h-4" />
              <span>{busy ? 'Criando sistema...' : 'Iniciar IDEAL ÓTICA do Zero'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </form>

        {error && <p className="text-sm text-rose-400 font-medium">{error}</p>}
      </div>
    </div>
  );
};
