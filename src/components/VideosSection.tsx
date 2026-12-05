import { ExternalLink, Play, RefreshCw, Settings2, VideoOff, X } from 'lucide-react';
import { useState } from 'react';
import type { VideoItem } from '../types/nexus';
import { formatPortugueseDate } from '../utils/nexusLogic';

interface VideosSectionProps {
  videos: VideoItem[];
  loading: boolean;
  configured: boolean;
  reason?: string;
  statusMessage?: string;
  isAdmin: boolean;
  onOpenAdmin: () => void;
  onRefresh?: () => void;
}

export function VideosSection({
  videos,
  loading,
  configured,
  reason,
  statusMessage,
  isAdmin,
  onOpenAdmin,
  onRefresh,
}: VideosSectionProps) {
  const [selectedVideo, setSelectedVideo] = useState<VideoItem | null>(null);

  return (
    <section id="ultimos-videos" aria-labelledby="heading-ultimos-videos" className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-800/80 pb-4">
        <div>
          <p className="text-xs font-medium tracking-wider uppercase text-sky-400">
            Canal Conectado · YouTube Data API v3
          </p>
          <h2
            id="heading-ultimos-videos"
            className="font-display text-3xl sm:text-4xl font-bold uppercase tracking-tight text-white mt-1"
          >
            ÚLTIMOS VÍDEOS
          </h2>
        </div>

        <div className="flex items-center gap-3">
          {onRefresh && (
            <button
              type="button"
              onClick={onRefresh}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900/70 px-3 py-2 text-xs font-medium text-slate-300 hover:text-white hover:border-sky-400/50 transition-colors"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Atualizar</span>
            </button>
          )}
          {isAdmin && (
            <button
              type="button"
              onClick={onOpenAdmin}
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/30 bg-sky-500/10 px-3 py-2 text-xs font-semibold text-sky-300 hover:bg-sky-500/20 transition-colors"
            >
              <Settings2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Configurar Canal</span>
            </button>
          )}
        </div>
      </div>

      {loading ? (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {[1, 2, 3, 4].map((idx) => (
            <div
              key={idx}
              className="nexus-glass-subtle rounded-xl overflow-hidden animate-pulse"
            >
              <div className="aspect-video bg-slate-800/70" />
              <div className="p-4 space-y-3">
                <div className="h-4 w-3/4 rounded bg-slate-800/80" />
                <div className="h-3 w-full rounded bg-slate-800/60" />
                <div className="h-3 w-1/2 rounded bg-slate-800/60" />
              </div>
            </div>
          ))}
        </div>
      ) : videos.length === 0 ? (
        <div className="nexus-glass rounded-xl p-8 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full border border-sky-400/25 bg-sky-500/10 text-sky-400">
            <VideoOff className="h-6 w-6" aria-hidden="true" />
          </div>
          <div className="space-y-1.5 max-w-lg mx-auto">
            <h3 className="text-base font-semibold text-white">
              {!configured && reason === 'missing_api_key'
                ? 'Integração YouTube aguardando chave da API'
                : 'Nenhum vídeo sincronizado ainda'}
            </h3>
            <p className="text-sm text-slate-400 leading-relaxed">
              {statusMessage ||
                'Para exibir automaticamente os 5 vídeos mais recentes sem conteúdo fictício, conecte um canal do YouTube e configure a variável YOUTUBE_API_KEY no servidor.'}
            </p>
          </div>
          {isAdmin && (
            <button
              type="button"
              onClick={onOpenAdmin}
              className="inline-flex items-center gap-2 rounded-lg bg-sky-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-sky-400 transition-colors"
            >
              <Settings2 className="h-4 w-4" aria-hidden="true" />
              <span>Configurar Canal no Painel Admin</span>
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
          {videos.slice(0, 5).map((video, index) => (
            <article
              key={video.youtubeId}
              className={`nexus-glass rounded-xl overflow-hidden flex flex-col justify-between transition-colors hover:border-sky-400/35 ${
                index === 0 ? 'md:col-span-2' : ''
              }`}
            >
              <div>
                <div
                  className={`relative overflow-hidden bg-slate-900 ${
                    index === 0 ? 'aspect-[21/9]' : 'aspect-video'
                  }`}
                >
                  <img
                    src={video.thumbnailUrl}
                    alt={video.title}
                    referrerPolicy="no-referrer"
                    loading="lazy"
                    className="h-full w-full object-cover transition-transform duration-300 hover:scale-[1.02]"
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

                  <h3 className="text-lg font-semibold text-white leading-snug line-clamp-2">
                    {video.title}
                  </h3>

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

      {/* Video Player Modal */}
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
            <div className="flex items-center justify-between gap-4 px-5 py-3 text-xs text-slate-400">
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
    </section>
  );
}
