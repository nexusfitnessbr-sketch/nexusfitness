// Portão de autenticação: Comunidade e Central Fitness só existem para
// usuário logado. Visitante não vê opções, planos nem checkout —
// primeiro faz login, depois acessa.
import { Loader2, Lock } from 'lucide-react';
import type { ReactNode } from 'react';
import { useAuth } from '../context/AuthContext';

interface RequireAuthProps {
  onOpenAuth: () => void;
  title?: string;
  children: ReactNode;
}

export function RequireAuth({ onOpenAuth, title = 'Área exclusiva para membros', children }: RequireAuthProps) {
  const { user, authReady } = useAuth();

  if (!authReady) {
    return (
      <div className="mx-auto flex max-w-xl flex-col items-center gap-3 px-4 py-24 text-center">
        <Loader2 className="h-8 w-8 animate-spin text-emerald-400" aria-hidden="true" />
        <p className="text-sm text-slate-400">Verificando sua sessão…</p>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto max-w-xl px-4 py-16">
        <div className="nexus-glass rounded-2xl p-8 text-center space-y-4">
          <Lock className="mx-auto h-10 w-10 text-emerald-400" aria-hidden="true" />
          <h1 className="font-display text-2xl font-bold uppercase text-white">{title}</h1>
          <p className="text-sm text-slate-300">
            Faça login para acessar a Comunidade e a Central Fitness.
            Os planos e o checkout ficam disponíveis somente após a autenticação.
          </p>
          <button
            type="button"
            onClick={onOpenAuth}
            className="w-full rounded-xl bg-emerald-500 px-4 py-3 text-sm font-bold uppercase tracking-wider text-slate-950 hover:bg-emerald-400"
          >
            Entrar / Criar conta
          </button>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
