import React, { useState } from 'react';
import { signInWithPopup } from 'firebase/auth';
import { Glasses, CheckCircle2, ArrowRight } from 'lucide-react';
import { auth, googleProvider } from '../lib/firebase';
import { IdealBrandMark } from './IdealBrandMark';

const HERO_IMG = '/src/assets/images/optical_atelier_hero_1797452198790.jpg';
const BRAND_LOGO = '/assets/aistudio/WhatsApp_Image_2026-12-16_at_22.21.41_5755ed45.jpeg';

export const LoginScreen: React.FC = () => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [unauthorizedHost, setUnauthorizedHost] = useState('');
  const [copiedHost, setCopiedHost] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const [logoFailed, setLogoFailed] = useState(false);

  const handleGoogleSignIn = async () => {
    setLoading(true);
    setError('');
    setUnauthorizedHost('');
    setCopiedHost(false);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Não foi possível concluir o login.';
      if (msg.includes('auth/unauthorized-domain')) {
        const host = typeof window !== 'undefined' ? window.location.hostname : '';
        setUnauthorizedHost(host);
        setError(
          `Domínio não autorizado no projeto Firebase configurado. Adicione "${host}" em Authentication → Settings → Authorized domains no Console do Firebase.`
        );
      } else {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleCopyHost = () => {
    if (!unauthorizedHost || typeof navigator === 'undefined') return;
    navigator.clipboard?.writeText(unauthorizedHost);
    setCopiedHost(true);
    window.setTimeout(() => setCopiedHost(false), 1800);
  };

  return (
    <div className="min-h-screen tech-canvas text-slate-100 flex flex-col lg:flex-row">
      {/* Coluna Esquerda: Apresentação e Acesso */}
      <div className="flex-1 flex flex-col justify-between p-8 sm:p-12 lg:p-16 max-w-2xl ideal-pop">
        <div className="flex items-center gap-3">
          {!logoFailed ? (
            <div className="h-14 w-56 rounded-xl bg-[#FFD000] border border-[#FFE97A]/70 shadow-[0_6px_22px_-8px_rgba(255,208,0,0.45)] px-2 py-1 flex items-center justify-center">
              <img
                src={BRAND_LOGO}
                alt="Logomarca Ideal Ótica"
                referrerPolicy="no-referrer"
                onError={() => setLogoFailed(true)}
                className="w-full h-full object-contain"
              />
            </div>
          ) : (
            <div className="w-56">
              <IdealBrandMark shopName="IDEAL ÓTICA" showRays />
            </div>
          )}
        </div>

        <div className="my-12 space-y-6">
          <div className="space-y-3">
            <p className="text-xs font-semibold text-[#FFD000] tracking-wide uppercase">
              Sistema Ideal Vision · Celular e Notebook
            </p>
            <h1 className="font-display text-3xl sm:text-4xl font-bold text-white leading-tight text-balance">
              Vendas, receitas, montagem própria e cobranças em um só lugar.
            </h1>
            <p className="text-base text-slate-400 leading-relaxed max-w-lg">
              Gestão óptica com precisão e elegância para vendedor, caixa e gerente trabalharem rápido no balcão ou laboratório.
            </p>
          </div>

          <ul className="space-y-2.5 text-sm text-slate-300">
            <li className="flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-[#FFD000] shrink-0" />
              <span>Nova OS integrada à Receita Ótica (OD/OE, DNP, Altura, Prisma e Extras)</span>
            </li>
            <li className="flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-[#FFD000] shrink-0" />
              <span>Cobranças programadas por dias específicos e alertas de aniversário/revisão</span>
            </li>
            <li className="flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-[#FFD000] shrink-0" />
              <span>PDV com Pix, cartão, crediário/carnê, convênios, comissão e ficheiro de clientes</span>
            </li>
            <li className="flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-[#FFD000] shrink-0" />
              <span>Estoque completo com SKU, código de barras e impressão de etiquetas</span>
            </li>
          </ul>

          <div className="pt-2 space-y-3">
            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={loading}
              className="inline-flex items-center justify-center gap-3 px-6 py-3 tech-btn-gold disabled:opacity-60 text-[#090B0E] text-sm font-semibold rounded-lg cursor-pointer whitespace-nowrap"
            >
              <span>{loading ? 'Conectando...' : 'Entrar com Google'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            {error && (
              <div className="p-3 rounded-lg bg-rose-500/10 border border-rose-500/30 space-y-2">
                <p className="text-xs sm:text-sm text-rose-300 font-medium">{error}</p>
                {unauthorizedHost && (
                  <div className="flex flex-wrap items-center gap-2">
                    <code className="text-[11px] font-mono text-slate-200 bg-[#0B0D11] border border-white/15 px-2 py-1 rounded break-all">
                      {unauthorizedHost}
                    </code>
                    <button
                      type="button"
                      onClick={handleCopyHost}
                      className="px-2.5 py-1 text-xs font-semibold text-[#090B0E] tech-btn-gold rounded cursor-pointer"
                    >
                      {copiedHost ? 'Domínio copiado!' : 'Copiar domínio'}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        <p className="text-xs text-slate-500">
          Seus dados ficam salvos em nuvem com isolamento por conta autenticada.
        </p>
      </div>

      {/* Coluna Direita: Imagem Arquitetônica da Ótica */}
      <div className="hidden lg:block lg:w-1/2 relative bg-[#0B0D10] border-l border-white/10 overflow-hidden">
        {!imgFailed ? (
          <img
            src={HERO_IMG}
            alt="Interior de uma ótica moderna com armações expostas"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover opacity-75"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center text-slate-400 p-12 tech-dot-matrix">
            <Glasses className="w-16 h-16 mb-3 text-[#FFD000]" />
            <span className="font-display text-lg font-medium text-white">IDEAL ÓTICA</span>
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-[#090B0E] via-[#090B0E]/65 to-transparent flex items-end p-12">
          <div className="tech-surface tech-reticle border border-white/10 rounded-xl p-5 max-w-md space-y-1.5 backdrop-blur-md">
            <p className="text-xs font-semibold text-[#FFD000]">
              Operação completa do balcão à oficina
            </p>
            <p className="font-display text-lg font-semibold leading-snug text-white">
              Controle de vendas, receitas OD/OE, montagem própria, crediário e cobranças programadas.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
