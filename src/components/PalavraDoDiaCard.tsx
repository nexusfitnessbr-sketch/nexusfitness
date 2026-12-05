import { BookOpen, ExternalLink, RefreshCw } from 'lucide-react';
import type { VerseOfTheDayState } from '../types/nexus';
import { formatPortugueseDate } from '../utils/nexusLogic';

interface PalavraDoDiaCardProps {
  votd: VerseOfTheDayState;
  loading: boolean;
  onRetry?: () => void;
}

export function PalavraDoDiaCard({
  votd,
  loading,
  onRetry,
}: PalavraDoDiaCardProps) {
  const item = votd.item;

  return (
    <section
      id="palavra-do-dia"
      aria-labelledby="heading-palavra-do-dia"
      className="relative overflow-hidden rounded-2xl border border-sky-400/20 bg-gradient-to-b from-[#0b1528]/95 via-[#070e1c]/95 to-[#050912]/95 px-4 py-8 sm:px-12 sm:py-12"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 left-1/2 h-56 w-80 -translate-x-1/2 rounded-full bg-sky-500/12 blur-[90px]"
      />

      <div className="relative mx-auto max-w-3xl text-center space-y-4 sm:space-y-5">
        <div className="inline-flex items-center justify-center gap-2 text-sky-400">
          <BookOpen className="h-5 w-5" aria-hidden="true" />
          <h2
            id="heading-palavra-do-dia"
            className="font-display text-lg sm:text-2xl font-bold uppercase tracking-[0.18em] text-sky-300"
          >
            PALAVRA DO DIA
          </h2>
        </div>

        {loading ? (
          <div className="mx-auto max-w-2xl space-y-3 py-4 animate-pulse">
            <div className="mx-auto h-5 w-40 rounded bg-slate-800" />
            <div className="mx-auto h-6 w-full rounded bg-slate-800/80" />
            <div className="mx-auto h-6 w-4/5 rounded bg-slate-800/70" />
          </div>
        ) : item ? (
          <>
            <p className="font-display text-2xl sm:text-3xl font-bold tracking-wide text-white">
              {item.reference}
            </p>

            <blockquote className="text-base sm:text-xl font-normal leading-relaxed text-slate-100/95">
              “{item.text.replace(/^[“"'\s]+|[”"'\s]+$/g, '')}”
            </blockquote>

            <div className="flex flex-wrap items-center justify-center gap-2 text-xs text-slate-400">
              <span className="font-semibold text-sky-300">{item.translation}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono-tabular">
                {formatPortugueseDate(item.date)}
              </span>
              <span aria-hidden="true">·</span>
              <span>{item.sourceName}</span>
            </div>

            {votd.isStale && votd.statusNote && (
              <p className="text-xs text-amber-300/90">{votd.statusNote}</p>
            )}

            <div className="pt-2">
              <a
                href={item.chapterUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-lg border border-sky-400/35 bg-sky-500/15 px-5 py-3 sm:py-2.5 text-xs font-bold uppercase tracking-wider text-sky-300 hover:bg-sky-500 hover:text-slate-950 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
              >
                <span>LER CAPÍTULO COMPLETO</span>
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </div>
          </>
        ) : (
          <div className="space-y-3 py-2">
            <p className="text-sm text-slate-300">
              {votd.statusNote ||
                'Não foi possível carregar o versículo do dia do Bible Gateway agora.'}
            </p>
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900/80 px-4 py-2 text-xs font-semibold text-slate-200 hover:border-sky-400/40"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Tentar Novamente</span>
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
