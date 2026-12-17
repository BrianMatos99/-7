import React, { useEffect, useState } from 'react';
import { reauthenticateWithPopup } from 'firebase/auth';
import { doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import {
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import {
  auth,
  db,
  getFriendlyFirestoreError,
  googleProvider,
  logFirestoreError,
  OperationType,
} from '../lib/firebase';
import {
  createManagerCredentials,
  hasConfiguredManagerCredentials,
  verifyManagerCredentials,
} from '../lib/managerAuth';
import { useToast } from '../lib/toast';
import { Shop } from '../types/optical';

interface GateProps {
  shop: Shop;
  title?: string;
  subtitle?: string;
  defaultLoginSuggestion?: string;
  onUnlocked: () => void;
  onCancel?: () => void;
}

export const ManagerAuthGate: React.FC<GateProps> = ({
  shop,
  title = 'Acesso do Gerente / Dono',
  subtitle,
  defaultLoginSuggestion = 'gerente',
  onUnlocked,
  onCancel,
}) => {
  const { notify } = useToast();
  const isConfigured = hasConfiguredManagerCredentials(shop);

  const [mode, setMode] = useState<'login' | 'setup' | 'recover'>(
    isConfigured ? 'login' : 'setup'
  );
  const [loginInput, setLoginInput] = useState(
    isConfigured ? '' : shop.managerLogin || defaultLoginSuggestion
  );
  const [passwordInput, setPasswordInput] = useState('');
  const [confirmPasswordInput, setConfirmPasswordInput] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [reauthenticating, setReauthenticating] = useState(false);
  const [failedAttempts, setFailedAttempts] = useState(0);
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!isConfigured && mode === 'login') {
      setMode('setup');
    } else if (isConfigured && mode === 'setup') {
      setMode('login');
      setLoginInput('');
    }
  }, [isConfigured, mode]);

  useEffect(() => {
    if (cooldownUntil <= Date.now()) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 500);
    return () => window.clearInterval(timer);
  }, [cooldownUntil]);

  const cooldownRemainingSec = Math.max(0, Math.ceil((cooldownUntil - nowMs) / 1000));

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cooldownRemainingSec > 0) {
      setErrorMsg(`Aguarde ${cooldownRemainingSec}s para tentar novamente.`);
      return;
    }
    setErrorMsg('');
    if (!loginInput.trim() || !passwordInput) {
      setErrorMsg('Preencha o login e a senha do gerente/dono.');
      return;
    }
    setSubmitting(true);
    try {
      const ok = await verifyManagerCredentials(shop, loginInput, passwordInput);
      if (!ok) {
        const nextFails = failedAttempts + 1;
        setFailedAttempts(nextFails);
        if (nextFails >= 5) {
          const until = Date.now() + 15_000;
          setCooldownUntil(until);
          setNowMs(Date.now());
          setErrorMsg('Muitas tentativas incorretas. Aguarde 15 segundos.');
        } else {
          setErrorMsg('Login ou senha do gerente/dono incorretos.');
        }
        return;
      }
      setFailedAttempts(0);
      setPasswordInput('');
      notify('Acesso gerencial liberado nesta sessão.');
      onUnlocked();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao validar acesso.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSetupOrResetSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (loginInput.trim().length < 3) {
      setErrorMsg('O login deve ter pelo menos 3 caracteres.');
      return;
    }
    if (passwordInput.length < 6) {
      setErrorMsg('A senha deve ter pelo menos 6 caracteres.');
      return;
    }
    if (passwordInput !== confirmPasswordInput) {
      setErrorMsg('As senhas digitadas não coincidem.');
      return;
    }

    setSubmitting(true);
    try {
      const creds = await createManagerCredentials(loginInput, passwordInput);
      await updateDoc(doc(db, 'shops', shop.id), {
        ...creds,
        updatedAt: serverTimestamp(),
      });
      setPasswordInput('');
      setConfirmPasswordInput('');
      notify(
        mode === 'recover'
          ? 'Login e senha do gerente redefinidos!'
          : 'Login e senha do gerente/dono configurados!'
      );
      onUnlocked();
    } catch (err) {
      const friendly = getFriendlyFirestoreError(err);
      setErrorMsg(friendly);
      logFirestoreError(err, OperationType.UPDATE, `shops/${shop.id}`);
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoogleRecovery = async () => {
    if (!auth.currentUser) {
      setErrorMsg('Conta Google não conectada.');
      return;
    }
    setErrorMsg('');
    setReauthenticating(true);
    try {
      await reauthenticateWithPopup(auth.currentUser, googleProvider);
      setMode('recover');
      setLoginInput(shop.managerLogin || defaultLoginSuggestion);
      setPasswordInput('');
      setConfirmPasswordInput('');
      notify('Conta Google confirmada. Defina o novo login e senha.', 'info');
    } catch {
      setErrorMsg(
        'Não foi possível confirmar a conta Google conectada. Tente novamente.'
      );
    } finally {
      setReauthenticating(false);
    }
  };

  const inputClass =
    'w-full px-3.5 py-2.5 text-sm bg-[#050506] border border-[#D4AF37]/25 text-slate-100 placeholder:text-slate-500 rounded-lg focus:outline-none focus:border-[#F5C451]';

  const isSetupMode = mode === 'setup' || mode === 'recover';

  return (
    <div className="min-h-[420px] flex items-center justify-center py-6 px-3 ideal-pop">
      <div className="tech-surface gold-rim border rounded-xl max-w-md w-full p-6 sm:p-7 space-y-5 shadow-2xl">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-[#F5C451]">
            {isSetupMode ? (
              <ShieldCheck className="w-5 h-5 shrink-0" />
            ) : (
              <Lock className="w-5 h-5 shrink-0" />
            )}
            <h2 className="font-display text-lg font-bold text-white">
              {mode === 'recover'
                ? 'Redefinir Login e Senha'
                : mode === 'setup'
                  ? 'Definir Login e Senha do Gerente'
                  : title}
            </h2>
          </div>
          <p className="text-xs text-slate-400 leading-relaxed">
            {mode === 'recover'
              ? 'Identidade Google confirmada. Escolha o novo login e senha de acesso restrito.'
              : mode === 'setup'
                ? 'Configure o login e a senha exclusivos para proteger custos, margens, exclusões e a Área do Gerente / Dono.'
                : subtitle ||
                  'Informe o login e a senha do gerente ou dono para liberar custos, margens e governança.'}
          </p>
        </div>

        <form
          onSubmit={isSetupMode ? handleSetupOrResetSubmit : handleLoginSubmit}
          noValidate
          className="space-y-3.5"
        >
          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">
              Login do gerente / dono
            </label>
            <div className="relative">
              <UserCheck className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                autoComplete="username"
                maxLength={60}
                value={loginInput}
                onChange={(e) => setLoginInput(e.target.value)}
                placeholder="Ex.: gerente ou brian.dono"
                className={`${inputClass} pl-9`}
                autoFocus
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-300 mb-1">
              {isSetupMode ? 'Nova senha (mín. 6 caracteres)' : 'Senha'}
            </label>
            <div className="relative">
              <KeyRound className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type={showPass ? 'text' : 'password'}
                autoComplete={isSetupMode ? 'new-password' : 'current-password'}
                maxLength={64}
                value={passwordInput}
                onChange={(e) => setPasswordInput(e.target.value)}
                placeholder="••••••"
                className={`${inputClass} pl-9 pr-10`}
              />
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                aria-label={showPass ? 'Ocultar senha' : 'Mostrar senha'}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {isSetupMode && (
            <div>
              <label className="block text-xs font-medium text-slate-300 mb-1">
                Confirmar senha
              </label>
              <input
                type={showPass ? 'text' : 'password'}
                autoComplete="new-password"
                maxLength={64}
                value={confirmPasswordInput}
                onChange={(e) => setConfirmPasswordInput(e.target.value)}
                placeholder="Repita a senha"
                className={inputClass}
              />
            </div>
          )}

          {errorMsg && (
            <p className="text-xs text-rose-300 bg-rose-500/12 border border-rose-500/35 rounded-lg px-3 py-2">
              {errorMsg}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            {onCancel && (
              <button
                type="button"
                onClick={onCancel}
                className="px-3.5 py-2 text-xs font-medium text-slate-300 bg-white/[0.04] border border-[#D4AF37]/20 rounded-lg hover:bg-white/[0.08] cursor-pointer"
              >
                Voltar
              </button>
            )}
            <button
              type="submit"
              disabled={submitting || (!isSetupMode && cooldownRemainingSec > 0)}
              className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold tech-btn-gold rounded-lg disabled:opacity-60 cursor-pointer"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>
                {submitting
                  ? 'Validando...'
                  : isSetupMode
                    ? 'Salvar e Entrar'
                    : cooldownRemainingSec > 0
                      ? `Aguarde (${cooldownRemainingSec}s)`
                      : 'Entrar'}
              </span>
            </button>
          </div>
        </form>

        {mode === 'login' && (
          <div className="pt-3 border-t border-[#D4AF37]/15 flex items-center justify-between gap-2 text-[11px]">
            <span className="text-slate-500">Esqueceu a senha?</span>
            <button
              type="button"
              disabled={reauthenticating}
              onClick={handleGoogleRecovery}
              className="text-[#F5C451] hover:underline font-medium cursor-pointer disabled:opacity-60"
            >
              {reauthenticating ? 'Confirmando Google...' : 'Redefinir com conta Google'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
