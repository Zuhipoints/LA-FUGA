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
      message: error.message || 'Ocurrió un error inesperado.',
    };
  }

  render() {
    if (this.state.hasError) {
      let friendly = 'Ocurrió un error al sincronizar la partida.';
      try {
        const parsed = JSON.parse(this.state.message) as { error?: string };
        if (parsed?.error?.includes('Quota exceeded')) {
          friendly =
            'Se alcanzó el límite diario gratuito de base de datos. Inténtalo mañana después de medianoche (hora del Pacífico).';
        } else if (parsed?.error) {
          friendly = parsed.error;
        }
      } catch {
        friendly = this.state.message;
      }

      return (
        <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-slate-900 border border-white/15 rounded-2xl p-6 space-y-4 text-center shadow-2xl">
            <h2 className="text-lg font-bold font-display text-amber-400">
              LA FUGA · Error de Conexión
            </h2>
            <p className="text-sm text-slate-300 leading-relaxed break-words">{friendly}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-semibold text-xs rounded-xl transition-colors"
            >
              Recargar Juego
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
