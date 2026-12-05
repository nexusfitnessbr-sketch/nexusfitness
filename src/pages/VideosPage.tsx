import { ExternalLink, Play, RefreshCw, Search, Settings2, VideoOff, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { NexusRoute, VideoCategoryItem, VideoItem } from '../types/nexus';
import { formatPortugueseDate } from '../utils/nexusLogic';

interface VideosPageProps {
  videos: VideoItem[];
  categories: VideoCategoryItem[];
  loading: boolean;
  configured: boolean;
  reason?: string;
  statusMessage?: string;
  isAdmin: boolean;
  onNavigate: (route: NexusRoute) => void;
  onRefresh: () => void;
}

export function VideosPage({
  videos,
  categories,
  loading,
  configured,
  reason,
  statusMessage,
  isAdmin,
  onNavigate,
  onRefresh,
}: VideosPageProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [selectedVideo, setSelectedVideo] = useState<VideoItem | null>(null);

  const filteredVideos = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return videos.filter((v) => {
      if (selectedCategory !== 'ALL') {
        const matchesCat = v.categories.some(
          (c) => c.toUpperCase() === selectedCategory.toUpperCase()
        );
        if (!matchesCat) return false;
      }
      if (!q) return true;
      return (
        v.title.toLowerCase().includes(q) ||
        v.description.toLowerCase().includes(q) ||
        v.channelTitle.toLowerCase().includes(q) ||
        v.categories.some((c) => c.toLowerCase().includes(q))
      );
    });
  }, [searchQuery, selectedCategory, videos]);

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-8 sm:px-6 lg:px-8 space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-800/80 pb-5">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold tracking-[0.18em] uppercase text-sky-400">
            Acervo YouTube Data API v3 · Curadoria Inteligente
          </p>
          <h1 className="font-display text-3xl sm:text-5xl font-bold uppercase tracking-tight text-white">
            BIBLIOTECA DE VÍDEOS
          </h1>
          <p className="text-sm sm:text-base text-slate-300 max-w-2xl">
            Pesquise conteúdos técnicos sobre treinamento, nutrição, suplementação e negócios fitness.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onRefresh}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900/70 px-3.5 py-2 text-xs font-medium text-slate-300 hover:text-white hover:border-sky-400/50 transition-colors"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Atualizar</span>
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={() => onNavigate('/admin')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/30 bg-sky-500/10 px-3.5 py-2 text-xs font-semibold text-sky-300 hover:bg-sky-500/20 transition-colors"
            >
              <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Configurar Canal</span>
            </button>
          )}
        </div>
      </div>

      {/* Search Bar & Category Filter */}
      <div className="space-y-4">
        <div className="relative max-w-xl">
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
            aria-hidden="true"
          />
          <label htmlFor="videos-search-input" className="sr-only">
            Pesquisar vídeos por título ou tema
          </label>
          <input
            id="videos-search-input"
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Pesquisar vídeos por título ou tema..."
            className="w-full rounded-xl border border-slate-700/80 bg-slate-900/80 py-3 pl-10 pr-4 text-sm text-white placeholder-slate-500 focus:border-sky-400 focus:outline-none focus:ring-1 focus:ring-sky-400"
          />
        </div>

        <div
          role="tablist"
          aria-label="Filtrar biblioteca por categoria"
          className="flex flex-wrap gap-2"
        >
          <button
            type="button"
            role="tab"
            aria-selected={selectedCategory === 'ALL'}
            onClick={() => setSelectedCategory('ALL')}
            className={`whitespace-nowrap shrink-0 rounded-lg px-3.5 py-2 text-xs font-semibold border transition-colors ${
              selectedCategory === 'ALL'
                ? 'bg-sky-500 text-slate-950 border-sky-400'
                : 'border-slate-800 bg-slate-900/70 text-slate-300 hover:border-sky-400/40 hover:text-white'
            }`}
          >
            TODOS ({videos.length})
          </button>

          {categories.map((cat) => {
            const active = selectedCategory.toUpperCase() === cat.name.toUpperCase();
            return (
              <button
                key={cat.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSelectedCategory(cat.name)}
                className={`whitespace-nowrap shrink-0 rounded-lg px-3.5 py-2 text-xs font-semibold border transition-colors ${
                  active
                    ? 'bg-sky-500 text-slate-950 border-sky-400'
                    : 'border-slate-800 bg-slate-900/70 text-slate-300 hover:border-sky-400/40 hover:text-white'
                }`}
              >
                {cat.name}
              </button>
            );
          })}
        </div>
      </div>

      {/* Results */}
      {loading ? (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((idx) => (
            <div
              key={idx}
              className="nexus-glass-subtle rounded-xl overflow-hidden animate-pulse"
            >
              <div className="aspect-video bg-slate-800/70" />
              <div className="p-4 space-y-3">
                <div className="h-4 w-3/4 rounded bg-slate-800/80" />
                <div className="h-3 w-full rounded bg-slate-800/60" />
              </div>
            </div>
          ))}
        </div>
      ) : filteredVideos.length === 0 ? (
        <div className="nexus-glass rounded-xl p-10 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-sky-400/25 bg-sky-500/10 text-sky-400">
            <VideoOff className="h-6 w-6" aria-hidden="true" />
          </div>
          <div className="space-y-1.5 max-w-lg mx-auto">
            <h2 className="text-base font-semibold text-white">
              {videos.length === 0 && !configured && reason === 'missing_api_key'
                ? 'Integração YouTube aguardando chave da API'
                : videos.length === 0
                ? 'Nenhum vídeo sincronizado ainda'
                : 'Nenhum vídeo encontrado para sua busca'}
            </h2>
            <p className="text-sm text-slate-400 leading-relaxed">
              {videos.length === 0
                ? statusMessage ||
                  'Conecte um canal do YouTube e configure YOUTUBE_API_KEY no servidor para listar os vídeos reais aqui.'
                : 'Tente outro termo de pesquisa ou limpe o filtro de categoria.'}
            </p>
          </div>
          {isAdmin && videos.length === 0 && (
            <button
              type="button"
              onClick={() => onNavigate('/admin')}
              className="inline-flex items-center gap-2 rounded-lg bg-sky-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-sky-400"
            >
              <Settings2 className="h-4 w-4" aria-hidden="true" />
              <span>Configurar Canal no Painel Admin</span>
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
          {filteredVideos.map((video) => (
            <article
              key={video.youtubeId}
              className="nexus-glass rounded-xl overflow-hidden flex flex-col justify-between transition-colors hover:border-sky-400/35"
            >
              <div>
                <div className="relative aspect-video overflow-hidden bg-slate-900">
                  <img
                    src={video.thumbnailUrl}
                    alt={video.title}
                    referrerPolicy="no-referrer"
                    loading="lazy"
                    className="h-full w-full object-cover"
                  />
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#050810]/85 via-transparent to-transparent" />
                </div>

                <div className="p-5 space-y-2.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                    <span className="font-medium text-sky-400">{video.channelTitle}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-tabular">
                      {formatPortugueseDate(video.publishedAt)}
                    </span>
                  </div>

                  <h2 className="text-base sm:text-lg font-semibold text-white leading-snug line-clamp-2">
                    {video.title}
                  </h2>

                  <p className="text-xs text-sky-300/90 truncate">
                    {video.categories.join(' · ')}
                  </p>

                  <p className="text-sm text-slate-300/90 leading-relaxed line-clamp-2">
                    {video.description}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800/80 px-5 py-3.5">
                <button
                  type="button"
                  onClick={() => setSelectedVideo(video)}
                  className="inline-flex items-center gap-2 rounded-lg bg-sky-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-sky-400 transition-colors"
                >
                  <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                  <span>Assistir</span>
                </button>

                <a
                  href={video.videoUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-300 hover:text-sky-300 transition-colors"
                >
                  <span>Abrir no YouTube</span>
                  <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                </a>
              </div>
            </article>
          ))}
        </div>
      )}

      {selectedVideo && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Assistindo ${selectedVideo.title}`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-4xl overflow-hidden rounded-2xl border border-sky-400/25 bg-[#080f1e] shadow-2xl">
            <div className="flex items-center justify-between gap-4 border-b border-slate-800 px-5 py-3.5">
              <div className="min-w-0">
                <p className="text-xs font-medium text-sky-400">
                  {selectedVideo.channelTitle}
                </p>
                <h3 className="truncate text-base font-semibold text-white">
                  {selectedVideo.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedVideo(null)}
                aria-label="Fechar reprodutor de vídeo"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="aspect-video w-full bg-black">
              <iframe
                title={selectedVideo.title}
                src={`https://www.youtube.com/embed/${encodeURIComponent(
                  selectedVideo.youtubeId
                )}?autoplay=1`}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                className="h-full w-full border-0"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-3 text-xs text-slate-400">
              <span>Publicado em {formatPortugueseDate(selectedVideo.publishedAt)}</span>
              <a
                href={selectedVideo.videoUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 font-semibold text-sky-400 hover:text-sky-300"
              >
                <span>Ver vídeo original no YouTube</span>
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
