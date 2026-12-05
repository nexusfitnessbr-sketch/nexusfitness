import { AlertCircle, CheckCircle2, Lock, Mail, User, X } from 'lucide-react';
import React, { useState } from 'react';
import { translateFirebaseAuthError, useAuth } from '../context/AuthContext';
import { validateEmail, validatePassword } from '../utils/nexusLogic';

interface AuthModalProps {
  isOpen: boolean;
  onClose: () => void;
}

type AuthMode = 'login' | 'register' | 'reset';

export function AuthModal({ isOpen, onClose }: AuthModalProps) {
  const { signInWithGoogle, signInWithEmail, registerWithEmail, sendPasswordReset } =
    useAuth();

  const [mode, setMode] = useState<AuthMode>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  if (!isOpen) return null;

  const clearFeedback = () => {
    setErrorMsg('');
    setSuccessMsg('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();

    if (!validateEmail(email)) {
      setErrorMsg('Informe um endereço de e-mail válido.');
      return;
    }

    if (mode === 'reset') {
      setLoading(true);
      try {
        await sendPasswordReset(email);
        setSuccessMsg(
          'Enviamos um link de recuperação de senha para o seu e-mail. Verifique sua caixa de entrada.'
        );
      } catch (err) {
        setErrorMsg(translateFirebaseAuthError(err));
      } finally {
        setLoading(false);
      }
      return;
    }

    const pwdCheck = validatePassword(password);
    if (!pwdCheck.valid) {
      setErrorMsg(pwdCheck.message || 'Senha inválida.');
      return;
    }

    if (mode === 'register' && name.trim().length < 2) {
      setErrorMsg('Informe seu nome com pelo menos 2 caracteres.');
      return;
    }

    setLoading(true);
    try {
      if (mode === 'login') {
        await signInWithEmail(email, password, rememberMe);
        onClose();
      } else {
        await registerWithEmail(name, email, password);
        setSuccessMsg(
          'Conta criada! Enviamos um e-mail de verificação para confirmar sua identidade e liberar o chat.'
        );
      }
    } catch (err) {
      setErrorMsg(translateFirebaseAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    clearFeedback();
    setLoading(true);
    try {
      await signInWithGoogle(rememberMe);
      onClose();
    } catch (err) {
      setErrorMsg(translateFirebaseAuthError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="nexus-auth-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-[#02050c]/85 backdrop-blur-md overflow-y-auto"
    >
      <div className="relative w-full max-w-md max-h-[92dvh] overflow-y-auto nexus-scroll rounded-2xl border border-sky-400/20 bg-gradient-to-b from-[#0b1528] to-[#060a14] p-5 sm:p-8 shadow-2xl">
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar janela de autenticação"
          className="absolute right-4 top-4 rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white transition-colors"
        >
          <X className="h-5 w-5" />
        </button>

        {/* Brand Identity */}
        <div className="flex flex-col items-center text-center mb-6">
          <img
            src="/assets/aistudio/logonexus_84780210.jpg"
            alt="NEXUSFIT"
            className="h-16 w-16 rounded-full object-cover ring-2 ring-sky-400/50 mb-3"
          />
          <h2
            id="nexus-auth-title"
            className="font-display text-3xl font-bold tracking-wider text-white"
          >
            NEXUSFIT
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            {mode === 'login' && 'Acesse sua conta para participar da comunidade'}
            {mode === 'register' && 'Crie sua conta na plataforma fitness'}
            {mode === 'reset' && 'Recupere o acesso à sua conta'}
          </p>
        </div>

        {/* Mode Switcher */}
        <div className="mb-5 grid grid-cols-3 gap-1 rounded-lg bg-slate-900/90 p-1 border border-slate-800">
          <button
            type="button"
            onClick={() => {
              setMode('login');
              clearFeedback();
            }}
            className={`rounded-md py-1.5 text-xs font-semibold transition-colors ${
              mode === 'login'
                ? 'bg-sky-500 text-slate-950'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            Entrar
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('register');
              clearFeedback();
            }}
            className={`rounded-md py-1.5 text-xs font-semibold transition-colors ${
              mode === 'register'
                ? 'bg-sky-500 text-slate-950'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            Criar Conta
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('reset');
              clearFeedback();
            }}
            className={`rounded-md py-1.5 text-xs font-semibold transition-colors ${
              mode === 'reset'
                ? 'bg-sky-500 text-slate-950'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            Recuperar
          </button>
        </div>

        {/* Real Google OAuth 2.0 */}
        {mode !== 'reset' && (
          <>
            <button
              type="button"
              disabled={loading}
              onClick={() => void handleGoogleSignIn()}
              className="flex w-full items-center justify-center gap-3 rounded-lg border border-slate-700 bg-white px-4 py-2.5 text-sm font-semibold text-slate-900 hover:bg-slate-100 disabled:opacity-60 transition-colors"
            >
              <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden="true">
                <path
                  fill="#4285F4"
                  d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                />
                <path
                  fill="#34A853"
                  d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                />
                <path
                  fill="#EA4335"
                  d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                />
              </svg>
              <span>Continuar com Google</span>
            </button>

            <div className="my-5 flex items-center gap-3 text-xs text-slate-500">
              <div className="h-px flex-1 bg-slate-800" />
              <span>ou com e-mail</span>
              <div className="h-px flex-1 bg-slate-800" />
            </div>
          </>
        )}

        {errorMsg && (
          <div
            role="alert"
            className="mb-4 flex items-start gap-2.5 rounded-lg border border-red-500/40 bg-red-950/40 p-3 text-xs text-red-200"
          >
            <AlertCircle className="h-4 w-4 shrink-0 text-red-400 mt-0.5" aria-hidden="true" />
            <span>{errorMsg}</span>
          </div>
        )}

        {successMsg && (
          <div
            role="status"
            className="mb-4 flex items-start gap-2.5 rounded-lg border border-emerald-500/40 bg-emerald-950/40 p-3 text-xs text-emerald-200"
          >
            <CheckCircle2
              className="h-4 w-4 shrink-0 text-emerald-400 mt-0.5"
              aria-hidden="true"
            />
            <span>{successMsg}</span>
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          {mode === 'register' && (
            <div>
              <label
                htmlFor="auth-name"
                className="mb-1.5 block text-xs font-medium text-slate-300"
              >
                Nome completo
              </label>
              <div className="relative">
                <User
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  id="auth-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Seu nome na comunidade"
                  required
                  minLength={2}
                  maxLength={60}
                  className="w-full rounded-lg border border-slate-700/80 bg-slate-900/90 py-2.5 pl-9 pr-3 text-sm text-white placeholder-slate-500 focus:border-sky-400 focus:outline-none focus:ring-1 focus:ring-sky-400"
                />
              </div>
            </div>
          )}

          <div>
            <label
              htmlFor="auth-email"
              className="mb-1.5 block text-xs font-medium text-slate-300"
            >
              E-mail
            </label>
            <div className="relative">
              <Mail
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                aria-hidden="true"
              />
              <input
                id="auth-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="voce@exemplo.com.br"
                required
                className="w-full rounded-lg border border-slate-700/80 bg-slate-900/90 py-2.5 pl-9 pr-3 text-sm text-white placeholder-slate-500 focus:border-sky-400 focus:outline-none focus:ring-1 focus:ring-sky-400"
              />
            </div>
          </div>

          {mode !== 'reset' && (
            <div>
              <label
                htmlFor="auth-password"
                className="mb-1.5 block text-xs font-medium text-slate-300"
              >
                Senha
              </label>
              <div className="relative">
                <Lock
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  id="auth-password"
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Mínimo de 6 caracteres"
                  required
                  minLength={6}
                  className="w-full rounded-lg border border-slate-700/80 bg-slate-900/90 py-2.5 pl-9 pr-3 text-sm text-white placeholder-slate-500 focus:border-sky-400 focus:outline-none focus:ring-1 focus:ring-sky-400"
                />
              </div>
            </div>
          )}

          {mode === 'login' && (
            <div className="flex items-center justify-between text-xs">
              <label className="inline-flex items-center gap-2 text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-600 bg-slate-800 text-sky-500 focus:ring-sky-400"
                />
                <span>Permanecer conectado</span>
              </label>

              <button
                type="button"
                onClick={() => {
                  setMode('reset');
                  clearFeedback();
                }}
                className="text-sky-400 hover:text-sky-300 font-medium"
              >
                Esqueceu a senha?
              </button>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-sky-500 py-2.5 text-sm font-bold text-slate-950 hover:bg-sky-400 disabled:opacity-60 transition-colors"
          >
            {loading
              ? 'Processando...'
              : mode === 'login'
              ? 'Entrar'
              : mode === 'register'
              ? 'Criar Conta'
              : 'Enviar link de recuperação'}
          </button>
        </form>
      </div>
    </div>
  );
}
