import React from 'react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'Ocorreu um erro inesperado na interface.',
    };
  }

  componentDidCatch(error: Error) {
    console.error('NEXUSFIT ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#050810] text-slate-100 flex items-center justify-center p-6">
          <div className="nexus-glass max-w-md w-full rounded-xl p-6 space-y-4">
            <h1 className="font-display text-2xl font-bold tracking-wide text-white">
              Algo interrompeu esta visualização
            </h1>
            <p className="text-sm text-slate-300 leading-relaxed">
              Não foi possível concluir a operação solicitada. Tente recarregar a página para restaurar a sessão.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 rounded-lg bg-sky-500 hover:bg-sky-400 text-slate-950 text-sm font-semibold transition-colors"
            >
              Recarregar plataforma
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
