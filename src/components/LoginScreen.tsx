import React, { useState } from 'react';
import { GoogleAuthProvider, signInWithCredential, signInWithPopup } from 'firebase/auth';
import { CheckCircle2, ArrowRight, PlayCircle } from 'lucide-react';
import { auth, googleProvider } from '../lib/firebase';
import { IdealBrandMark } from './IdealBrandMark';
import { SYSTEM_INTRO_VIDEO_SRC } from './SystemIntroVideo';

interface Props {
  onReplayIntro?: () => void;
}

export const LoginScreen: React.FC<Props> = ({ onReplayIntro }) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [unauthorizedHost, setUnauthorizedHost] = useState('');
  const [copiedHost, setCopiedHost] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);

  const handleGoogleSignIn = async () => {
    setLoading(true);
    setError('');
    setUnauthorizedHost('');
    setCopiedHost(false);
    try {
      if (typeof window !== 'undefined' && window.idealDesktop?.signInWithGoogle) {
        const res = await window.idealDesktop.signInWithGoogle();
        if (res?.cancelled) {
          return;
        }
        if (res?.error) {
          throw new Error(res.error);
        }
        if (!res?.idToken && !res?.accessToken) {
          throw new Error('Não foi possível concluir o login com o Google.');
        }
        const credential = GoogleAuthProvider.credential(
          res.idToken || null,
          res.accessToken || null
        );
        await signInWithCredential(auth, credential);
      } else {
        await signInWithPopup(auth, googleProvider);
      }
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
    <div className="min-h-screen tech-canvas text-[#F5F2EB] flex flex-col lg:flex-row">
      {/* Coluna Esquerda: Apresentação e Acesso */}
      <div className="flex-1 flex flex-col justify-between p-8 sm:p-12 lg:p-16 max-w-2xl tech-surface border-r border-[#D4AF37]/25 ideal-pop">
        <div className="flex items-center justify-between gap-3">
          <IdealBrandMark shopName="IDEAL ÓTICA" variant="navy" />
          {onReplayIntro && (
            <button
              type="button"
              onClick={onReplayIntro}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-200 bg-white/[0.05] hover:bg-[#F5C451]/10 border border-[#D4AF37]/25 hover:border-[#F5C451]/60 rounded-lg cursor-pointer transition-colors whitespace-nowrap"
            >
              <PlayCircle className="w-3.5 h-3.5 text-[#F5C451]" />
              <span>Ver abertura</span>
            </button>
          )}
        </div>

        <div className="my-12 space-y-6">
          <div className="space-y-3">
            <p className="text-xs font-semibold text-[#F5C451] tracking-wide uppercase">
              Sistema Ideal Vision · Balcão, Laboratório &amp; Financeiro
            </p>
            <h1 className="font-display text-3xl sm:text-4xl font-bold text-white leading-tight text-balance">
              Vendas, receitas, laboratório com lensômetro e cobranças em um só lugar.
            </h1>
            <p className="text-base text-slate-300 leading-relaxed max-w-lg">
              ERP e PDV óptico de alta precisão para atendimento rápido no balcão, rastreio completo de montagem, controle de estoque e caixa diário.
            </p>
          </div>

          <ul className="space-y-2.5 text-sm text-slate-200">
            <li className="flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-[#F5C451] shrink-0" />
              <span>Dashboard executivo com conversão de orçamentos, atrasos no lab e funil de OS</span>
            </li>
            <li className="flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-[#F5C451] shrink-0" />
              <span>Receitas OD/OE completas (DNP longe/perto, altura, prisma, anexos e alerta 12 meses)</span>
            </li>
            <li className="flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-[#F5C451] shrink-0" />
              <span>Checklist obrigatório no Lensômetro, reserva de armações e 9 formas de pagamento</span>
            </li>
            <li className="flex items-center gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-[#F5C451] shrink-0" />
              <span>Caixa por operador, contas a pagar/receber, comissões e log de auditoria</span>
            </li>
          </ul>

          <div className="pt-2 space-y-3">
            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={loading}
              className="inline-flex items-center justify-center gap-3 px-6 py-3 tech-btn-gold disabled:opacity-60 text-sm font-semibold rounded-lg cursor-pointer whitespace-nowrap"
            >
              <span>{loading ? 'Conectando...' : 'Entrar com Google'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            {error && (
              <div className="p-3 rounded-lg bg-rose-500/12 border border-rose-500/35 space-y-2">
                <p className="text-xs sm:text-sm text-rose-200 font-medium">{error}</p>
                {unauthorizedHost && (
                  <div className="flex flex-wrap items-center gap-2">
                    <code className="text-[11px] font-mono text-slate-200 bg-[#050506] border border-[#D4AF37]/25 px-2 py-1 rounded break-all">
                      {unauthorizedHost}
                    </code>
                    <button
                      type="button"
                      onClick={handleCopyHost}
                      className="px-2.5 py-1 text-xs font-semibold tech-btn-gold rounded cursor-pointer"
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
          Seus dados ficam sincronizados em nuvem com segurança por conta Google.
        </p>
      </div>

      {/* Coluna Direita: Palco Piano Black com Vídeo de Abertura Ideal Vision */}
      <div className="hidden lg:flex lg:w-1/2 relative bg-[#030304] overflow-hidden flex-col items-center justify-center p-10">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_40%,rgba(245,196,81,0.16),transparent_58%)]"
        />

        {!videoFailed ? (
          <div className="relative w-full max-w-xl aspect-video rounded-2xl overflow-hidden border border-[#D4AF37]/35 shadow-[0_24px_70px_rgba(0,0,0,0.85),0_0_40px_-16px_rgba(245,196,81,0.3)] bg-[#030304]">
            <video
              src={SYSTEM_INTRO_VIDEO_SRC}
              autoPlay
              muted
              loop
              playsInline
              onError={() => setVideoFailed(true)}
              className="w-full h-full object-contain"
            />
          </div>
        ) : (
          <div className="relative w-full max-w-xl aspect-video rounded-2xl border border-[#D4AF37]/35 bg-[#0B0A09] flex flex-col items-center justify-center text-white p-10">
            <div className="w-16 h-16 rounded-xl bg-gradient-to-br from-[#FFF1A8] via-[#F5C451] to-[#D4AF37] text-[#050506] flex items-center justify-center font-display font-bold text-xl mb-3 shadow-[0_0_24px_-4px_rgba(245,196,81,0.55)]">
              IDEAL
            </div>
            <span className="font-display text-lg font-semibold">IDEAL ÓTICA</span>
          </div>
        )}

        <div className="relative mt-8 tech-surface gold-rim border rounded-xl p-5 max-w-xl w-full space-y-1.5 shadow-xl">
          <p className="text-xs font-semibold text-[#F5C451] uppercase tracking-wide">
            Ideal Ótica · O ideal para sua visão
          </p>
          <p className="font-display text-base font-semibold leading-snug text-white">
            Atendimento consultivo no balcão integrado ao laboratório, estoque de armações e controle financeiro completo.
          </p>
        </div>
      </div>
    </div>
  );
};
