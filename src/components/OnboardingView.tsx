import React, { useState } from 'react';
import { Building2, Sparkles, ArrowRight } from 'lucide-react';
import { getFriendlyFirestoreError } from '../lib/firebase';
import { createDemoShop, createEmptyShop } from '../lib/seedData';
import { IdealBrandMark } from './IdealBrandMark';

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

  const handleBlankSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shopName.trim()) {
      setError('Informe o nome da sua ótica.');
      return;
    }
    if (!storeName.trim()) {
      setError('Informe o nome da unidade.');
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
      setError(getFriendlyFirestoreError(err));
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
      setError(getFriendlyFirestoreError(err));
    } finally {
      setBusy(false);
    }
  };

  const inputClass =
    'w-full px-3 py-2.5 text-sm bg-[#050506] text-slate-100 placeholder:text-slate-500 border border-[#D4AF37]/25 rounded-lg focus:outline-none focus:border-[#F5C451]';

  return (
    <div className="min-h-screen tech-canvas flex items-center justify-center p-4 sm:p-6">
      <div className="max-w-2xl w-full tech-surface border border-[#D4AF37]/20 rounded-xl p-6 sm:p-8 space-y-6 shadow-2xl ideal-pop">
        <div className="space-y-2 pb-4 border-b border-[#D4AF37]/20">
          <IdealBrandMark shopName={shopName || 'IDEAL ÓTICA'} variant="navy" />
          <h1 className="font-display text-xl font-bold text-white">
            Configurar sua ótica
          </h1>
          <p className="text-sm text-slate-400">
            Loja única com 3 perfis prontos (Gerente, Vendedor e Caixa) para computador ou celular.
          </p>
        </div>

        <form onSubmit={handleBlankSubmit} noValidate className="space-y-4">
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
                className={inputClass}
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
                className={inputClass}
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
                className={inputClass}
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
                className={inputClass}
              />
            </div>
          </div>

          <div className="border-t border-[#D4AF37]/20 pt-4 space-y-2.5">
            <p className="text-xs font-medium text-slate-300">
              Equipe inicial da loja
            </p>
            <div className="grid sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Gerente</label>
                <input
                  type="text"
                  maxLength={80}
                  value={managerName}
                  onChange={(e) => setManagerName(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Vendedor(a)</label>
                <input
                  type="text"
                  maxLength={80}
                  value={sellerName}
                  onChange={(e) => setSellerName(e.target.value)}
                  className={inputClass}
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Caixa</label>
                <input
                  type="text"
                  maxLength={80}
                  value={cashierName}
                  onChange={(e) => setCashierName(e.target.value)}
                  className={inputClass}
                />
              </div>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-2">
            <button
              type="button"
              onClick={handleDemo}
              disabled={busy}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-white/[0.05] border border-[#D4AF37]/25 hover:bg-white/[0.1] disabled:opacity-60 text-slate-200 text-xs font-medium rounded-lg ideal-pill-pop cursor-pointer"
            >
              <Sparkles className="w-4 h-4 text-[#F5C451]" />
              <span>Testar com dados de exemplo</span>
            </button>

            <button
              type="submit"
              disabled={busy}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 tech-btn-gold disabled:opacity-60 text-sm font-semibold rounded-lg cursor-pointer"
            >
              <Building2 className="w-4 h-4" />
              <span>{busy ? 'Criando sistema...' : 'Iniciar Sistema do Zero'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </form>

        {error && (
          <p className="text-sm text-rose-300 bg-rose-500/12 border border-rose-500/35 rounded-lg px-3 py-2 font-medium">
            {error}
          </p>
        )}
      </div>
    </div>
  );
};
