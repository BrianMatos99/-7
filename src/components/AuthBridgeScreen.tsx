import React, { useEffect, useRef, useState } from 'react';
import {
  getRedirectResult,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  signOut,
} from 'firebase/auth';
import { ArrowRight } from 'lucide-react';
import { auth, googleProvider } from '../lib/firebase';
import { IdealBrandMark } from './IdealBrandMark';

const PENDING_KEY = 'ideal_auth_pending';

export const AuthBridgeScreen: React.FC = () => {
  const startedRef = useRef(false);
  const [status, setStatus] = useState('Conectando com a conta Google...');
  const [error, setError] = useState('');
  const [showManualButton, setShowManualButton] = useState(false);

  const sendCredential = (idToken?: string, accessToken?: string) => {
    if (!idToken && !accessToken) {
      setError('Não foi possível obter a credencial do Google.');
      setShowManualButton(true);
      return;
    }
    window.idealAuthBridge?.complete({
      idToken: idToken || '',
      accessToken: accessToken || '',
    });
  };

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;

    const run = async () => {
      const pending = sessionStorage.getItem(PENDING_KEY) === '1';
      if (pending) {
        sessionStorage.removeItem(PENDING_KEY);
        setStatus('Validando autenticação...');
        try {
          const result = await getRedirectResult(auth);
          if (result) {
            const cred = GoogleAuthProvider.credentialFromResult(result);
            sendCredential(cred?.idToken, cred?.accessToken);
            return;
          }
          setStatus('Clique abaixo para entrar com sua conta Google.');
          setShowManualButton(true);
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Erro ao concluir login.');
          setShowManualButton(true);
        }
        return;
      }

      try {
        await signOut(auth).catch(() => {});
        sessionStorage.setItem(PENDING_KEY, '1');
        googleProvider.setCustomParameters({ prompt: 'select_account' });
        await signInWithRedirect(auth, googleProvider);
      } catch (err) {
        sessionStorage.removeItem(PENDING_KEY);
        setError(err instanceof Error ? err.message : 'Erro ao abrir login Google.');
        setShowManualButton(true);
      }
    };

    void run();
  }, []);

  const handleManualPopup = async () => {
    setError('');
    setStatus('Abrindo seleção de conta Google...');
    try {
      googleProvider.setCustomParameters({ prompt: 'select_account' });
      const result = await signInWithPopup(auth, googleProvider);
      const cred = GoogleAuthProvider.credentialFromResult(result);
      sendCredential(cred?.idToken, cred?.accessToken);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível concluir o login.');
    }
  };

  return (
    <div className="min-h-screen tech-canvas text-slate-900 flex items-center justify-center p-6">
      <div className="max-w-sm w-full tech-surface border border-slate-200 rounded-xl p-6 space-y-5 text-center shadow-sm">
        <div className="flex justify-center">
          <IdealBrandMark shopName="IDEAL ÓTICA" variant="light" />
        </div>

        <p className="text-sm text-slate-600">{status}</p>

        {!showManualButton && !error && (
          <div className="w-7 h-7 border-2 border-[#EAB308] border-t-transparent rounded-full animate-spin mx-auto" />
        )}

        {error && (
          <p className="text-xs text-rose-700 bg-rose-50 border border-rose-200 rounded-lg p-3 break-words">
            {error}
          </p>
        )}

        {showManualButton && (
          <button
            type="button"
            onClick={handleManualPopup}
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-2.5 tech-btn-gold text-sm font-semibold rounded-lg cursor-pointer"
          >
            <span>Entrar com Google</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
};
