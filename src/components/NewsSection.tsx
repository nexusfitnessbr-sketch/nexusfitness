import { Clock, ExternalLink, Newspaper, RefreshCw } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { NewsArticleItem } from '../types/nexus';
import { formatPortugueseDate, NEWS_CATEGORIES } from '../utils/nexusLogic';

interface NewsSectionProps {
  articles: NewsArticleItem[];
  loading: boolean;
  lastSyncedAt: string | null;
  nextSyncAt: string | null;
  isAdmin: boolean;
  onManualRefresh?: () => void;
  refreshing?: boolean;
}

export function NewsSection({
  articles,
  loading,
  lastSyncedAt,
  nextSyncAt,
  isAdmin,
  onManualRefresh,
  refreshing,
}: NewsSectionProps) {
  const [sourceFilter, setSourceFilter] = useState<'ALL' | 'G1' | 'CNN Brasil'>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');

  const categoryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const cat of NEWS_CATEGORIES) {
      counts.set(cat, 0);
    }
    for (const item of articles) {
      if (sourceFilter !== 'ALL' && item.sourceName !== sourceFilter) continue;
      counts.set(item.category, (counts.get(item.category) ?? 0) + 1);
    }
    return counts;
  }, [articles, sourceFilter]);

  const filtered = useMemo(() => {
    return articles
      .filter((a) => {
        if (sourceFilter !== 'ALL' && a.sourceName !== sourceFilter) return false;
        if (categoryFilter !== 'ALL' && a.category !== categoryFilter) return false;
        return true;
      })
      .slice(0, 10);
  }, [articles, sourceFilter, categoryFilter]);

  return (
    <section id="nexus-news" aria-labelledby="heading-nexus-news" className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-800/80 pb-5">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold tracking-[0.18em] uppercase text-sky-400">
            Atualização Automática a Cada 6 Horas · Fontes Verificadas
          </p>
          <h1
            id="heading-nexus-news"
            className="font-display text-3xl sm:text-5xl font-bold uppercase tracking-tight text-white"
          >
            NEXUSFIT NEWS
          </h1>
          <p className="text-sm sm:text-base text-slate-300 max-w-2xl">
            As principais notícias do universo fitness, musculação e bodybuilding em um só lugar.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 w-full sm:w-auto">
          <div className="flex flex-1 sm:flex-initial items-center gap-1 rounded-lg bg-slate-900/90 p-1 border border-slate-800">
            {(['ALL', 'G1', 'CNN Brasil'] as const).map((src) => (
              <button
                key={src}
                type="button"
                onClick={() => setSourceFilter(src)}
                className={`flex-1 sm:flex-initial rounded-md px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                  sourceFilter === src
                    ? 'bg-sky-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {src === 'ALL' ? 'Todas Fontes' : src}
              </button>
            ))}
          </div>

          {isAdmin && onManualRefresh && (
            <button
              type="button"
              disabled={refreshing}
              onClick={onManualRefresh}
              className="inline-flex w-full sm:w-auto items-center justify-center gap-1.5 rounded-lg border border-sky-400/30 bg-sky-500/10 px-3 py-2 text-xs font-semibold text-sky-300 hover:bg-sky-500/20 disabled:opacity-60 transition-colors"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{refreshing ? 'Atualizando...' : 'Atualizar Notícias'}</span>
            </button>
          )}
        </div>
      </div>

      {/* 9-Category Filter Bar (mobile horizontal swipe + desktop wrap) */}
      <div
        role="tablist"
        aria-label="Filtrar notícias por categoria"
        className="flex flex-nowrap overflow-x-auto no-scrollbar pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0 gap-2"
      >
        <button
          type="button"
          role="tab"
          aria-selected={categoryFilter === 'ALL'}
          onClick={() => setCategoryFilter('ALL')}
          className={`whitespace-nowrap shrink-0 rounded-lg px-3 py-2 text-xs font-semibold border transition-colors ${
            categoryFilter === 'ALL'
              ? 'bg-sky-500 text-slate-950 border-sky-400'
              : 'border-slate-800 bg-slate-900/70 text-slate-300 hover:border-sky-400/40 hover:text-white'
          }`}
        >
          Todas ({articles.filter((a) => sourceFilter === 'ALL' || a.sourceName === sourceFilter).length})
        </button>

        {NEWS_CATEGORIES.map((cat) => {
          const count = categoryCounts.get(cat) ?? 0;
          const active = categoryFilter === cat;
          return (
            <button
              key={cat}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setCategoryFilter(cat)}
              className={`whitespace-nowrap shrink-0 rounded-lg px-3 py-2 text-xs font-semibold border transition-colors ${
                active
                  ? 'bg-sky-500 text-slate-950 border-sky-400'
                  : 'border-slate-800 bg-slate-900/70 text-slate-300 hover:border-sky-400/40 hover:text-white'
              }`}
            >
              {cat} <span className="font-mono-tabular opacity-75">({count})</span>
            </button>
          );
        })}
      </div>

      {/* Sync Metadata Bar */}
      {lastSyncedAt && (
        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <Clock className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
            <span>Última atualização: {formatPortugueseDate(lastSyncedAt)}</span>
          </span>
          {nextSyncAt && (
            <span className="font-mono-tabular">
              Próximo ciclo automático:{' '}
              {new Date(nextSyncAt).toLocaleTimeString('pt-BR', {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </span>
          )}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3, 4, 5, 6].map((idx) => (
            <div
              key={idx}
              className="nexus-glass-subtle rounded-xl p-5 space-y-3 animate-pulse"
            >
              <div className="aspect-[16/9] rounded-lg bg-slate-800/70" />
              <div className="h-4 w-1/3 rounded bg-slate-800" />
              <div className="h-5 w-5/6 rounded bg-slate-800" />
              <div className="h-14 w-full rounded bg-slate-800/70" />
            </div>
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="nexus-glass rounded-xl p-10 text-center space-y-3">
          <Newspaper className="mx-auto h-10 w-10 text-slate-500" aria-hidden="true" />
          <h2 className="text-base font-semibold text-white">
            Nenhuma matéria encontrada para este filtro
          </h2>
          <p className="text-sm text-slate-400 max-w-md mx-auto">
            As notícias exibidas aqui são coletadas exclusivamente de fontes reais (G1 e CNN Brasil), sem conteúdos inventados.
          </p>
          {categoryFilter !== 'ALL' && (
            <button
              type="button"
              onClick={() => {
                setCategoryFilter('ALL');
                setSourceFilter('ALL');
              }}
              className="inline-flex items-center rounded-lg border border-sky-400/30 bg-sky-500/10 px-4 py-2 text-xs font-semibold text-sky-300 hover:bg-sky-500/20"
            >
              Limpar filtros
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
          {filtered.map((item) => {
            const sourceHome =
              item.sourceName === 'G1'
                ? 'https://g1.globo.com'
                : 'https://www.cnnbrasil.com.br';

            return (
              <article
                key={item.urlHash}
                className="nexus-glass rounded-xl overflow-hidden flex flex-col justify-between transition-colors hover:border-sky-400/35"
              >
                <div>
                  {item.imageUrl && (
                    <div className="aspect-[16/9] w-full overflow-hidden bg-slate-900">
                      <img
                        src={item.imageUrl}
                        alt={item.title}
                        referrerPolicy="no-referrer"
                        loading="lazy"
                        onError={(e) => {
                          (e.currentTarget.parentElement as HTMLElement).style.display =
                            'none';
                        }}
                        className="h-full w-full object-cover"
                      />
                    </div>
                  )}

                  <div className="p-5 space-y-2.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                      <span className="font-semibold text-sky-400">{item.category}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular">
                        {formatPortugueseDate(item.publishedAt)}
                      </span>
                    </div>

                    <h2 className="text-base sm:text-lg font-semibold text-white leading-snug">
                      {item.title}
                    </h2>

                    <p className="text-sm text-slate-300/90 leading-relaxed">
                      {item.summary}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800/80 px-5 py-3.5">
                  <a
                    href={item.sourceUrl || sourceHome}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-xs font-medium text-slate-400 hover:text-sky-300 underline decoration-slate-700 underline-offset-4 transition-colors"
                  >
                    Fonte: {item.sourceName}
                  </a>

                  <a
                    href={item.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500/15 border border-sky-400/30 px-3 py-1.5 text-xs font-bold text-sky-300 hover:bg-sky-500 hover:text-slate-950 transition-colors"
                  >
                    <span>LER NOTÍCIA ORIGINAL</span>
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                  </a>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
