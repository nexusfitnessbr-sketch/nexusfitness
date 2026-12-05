import { ExternalLink, FolderOpen, Play } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { VideoCategoryItem, VideoItem } from '../types/nexus';
import { DEFAULT_CATEGORIES, formatPortugueseDate } from '../utils/nexusLogic';

interface CategoriesSectionProps {
  categories: VideoCategoryItem[];
  videos: VideoItem[];
}

const CORE_CATEGORIES: VideoCategoryItem[] = DEFAULT_CATEGORIES.map((c) => ({
  id: c.slug,
  slug: c.slug,
  name: c.name,
  description: c.description,
  isDefault: true,
  order: c.order,
}));

function mapVideoCategoryToCore(rawCat: string): string {
  const upper = rawCat.toUpperCase();
  if (
    upper.includes('NUTRI') ||
    upper.includes('SUPLEMENT') ||
    upper.includes('DIETA')
  ) {
    return 'NUTRIÇÃO';
  }
  if (
    upper.includes('MARKETING') ||
    upper.includes('EMPREEND') ||
    upper.includes('NEGÓCIO')
  ) {
    return 'MARKETING';
  }
  return 'TREINAMENTO';
}

export function CategoriesSection({ categories, videos }: CategoriesSectionProps) {
  const [selectedCategoryName, setSelectedCategoryName] = useState<string>('ALL');

  // Keep only TREINAMENTO, NUTRIÇÃO and MARKETING in Explore por Categoria
  const visibleCategories = useMemo(() => {
    const bySlug = new Map(categories.map((c) => [c.slug, c]));
    return CORE_CATEGORIES.map((core) => bySlug.get(core.slug) ?? core);
  }, [categories]);

  const categoryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const cat of visibleCategories) {
      counts.set(cat.name.toUpperCase(), 0);
    }
    for (const video of videos) {
      const mappedSet = new Set(video.categories.map(mapVideoCategoryToCore));
      for (const key of mappedSet) {
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    }
    return counts;
  }, [visibleCategories, videos]);

  const filteredVideos = useMemo(() => {
    if (selectedCategoryName === 'ALL') return videos;
    const target = selectedCategoryName.toUpperCase();
    return videos.filter((v) =>
      v.categories.some((c) => mapVideoCategoryToCore(c) === target)
    );
  }, [selectedCategoryName, videos]);

  return (
    <section id="categorias" aria-labelledby="heading-categorias" className="space-y-5 sm:space-y-6">
      <div className="border-b border-slate-800/80 pb-4">
        <p className="text-xs font-medium tracking-wider uppercase text-sky-400">
          Organização Inteligente por Assunto
        </p>
        <h2
          id="heading-categorias"
          className="font-display text-2xl sm:text-4xl font-bold uppercase tracking-tight text-white mt-1"
        >
          EXPLORE POR CATEGORIA
        </h2>
      </div>

      {/* Interactive Filter Tabs */}
      <div
        role="tablist"
        aria-label="Filtrar vídeos por categoria"
        className="flex flex-wrap gap-2"
      >
        <button
          type="button"
          role="tab"
          aria-selected={selectedCategoryName === 'ALL'}
          onClick={() => setSelectedCategoryName('ALL')}
          className={`whitespace-nowrap shrink-0 rounded-lg px-3.5 py-2 text-xs font-semibold border transition-colors ${
            selectedCategoryName === 'ALL'
              ? 'bg-sky-500 text-slate-950 border-sky-400'
              : 'border-slate-800 bg-slate-900/70 text-slate-300 hover:border-sky-400/40 hover:text-white'
          }`}
        >
          TODAS ({videos.length})
        </button>

        {visibleCategories.map((cat) => {
          const upper = cat.name.toUpperCase();
          const count = categoryCounts.get(upper) ?? 0;
          const isActive = selectedCategoryName === upper;
          return (
            <button
              key={cat.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setSelectedCategoryName(upper)}
              className={`whitespace-nowrap shrink-0 rounded-lg px-3.5 py-2 text-xs font-semibold border transition-colors ${
                isActive
                  ? 'bg-sky-500 text-slate-950 border-sky-400'
                  : 'border-slate-800 bg-slate-900/70 text-slate-300 hover:border-sky-400/40 hover:text-white'
              }`}
            >
              {cat.name} <span className="font-mono-tabular opacity-75">({count})</span>
            </button>
          );
        })}
      </div>

      {/* Category Cards (3 core pillars) or Filtered Video List */}
      {videos.length === 0 ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          {visibleCategories
            .filter(
              (cat) =>
                selectedCategoryName === 'ALL' ||
                cat.name.toUpperCase() === selectedCategoryName
            )
            .map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() =>
                  setSelectedCategoryName(
                    selectedCategoryName === cat.name.toUpperCase()
                      ? 'ALL'
                      : cat.name.toUpperCase()
                  )
                }
                className="nexus-glass-subtle rounded-xl p-5 text-left flex flex-col justify-between gap-2.5 hover:border-sky-400/35 transition-colors"
              >
                <div className="flex items-start justify-between gap-2 w-full">
                  <h3 className="text-sm sm:text-base font-bold tracking-wide text-white">
                    {cat.name}
                  </h3>
                  <span className="font-mono-tabular text-xs text-slate-400 whitespace-nowrap shrink-0">
                    0 vídeos
                  </span>
                </div>
                {cat.description && (
                  <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">
                    {cat.description}
                  </p>
                )}
              </button>
            ))}
        </div>
      ) : filteredVideos.length === 0 ? (
        <div className="nexus-glass-subtle rounded-xl p-8 text-center space-y-2">
          <FolderOpen className="mx-auto h-8 w-8 text-slate-500" aria-hidden="true" />
          <p className="text-sm font-medium text-slate-300">
            Nenhum vídeo classificado em {selectedCategoryName} até o momento.
          </p>
          <p className="text-xs text-slate-500">
            Novos vídeos do canal conectado são classificados automaticamente pela inteligência artificial.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {filteredVideos.map((video) => (
            <article
              key={`${selectedCategoryName}-${video.youtubeId}`}
              className="nexus-glass-subtle rounded-xl p-4 flex flex-col sm:flex-row gap-4 items-start hover:border-sky-400/35 transition-colors"
            >
              <a
                href={video.videoUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="relative aspect-video w-full sm:h-24 sm:w-36 shrink-0 overflow-hidden rounded-lg bg-slate-900 group"
              >
                <img
                  src={video.thumbnailUrl}
                  alt={video.title}
                  referrerPolicy="no-referrer"
                  loading="lazy"
                  className="h-full w-full object-cover"
                />
                <div className="absolute inset-0 flex items-center justify-center bg-black/35 opacity-0 group-hover:opacity-100 transition-opacity">
                  <Play className="h-6 w-6 text-white fill-current" aria-hidden="true" />
                </div>
              </a>

              <div className="min-w-0 w-full flex-1 space-y-1.5">
                <p className="text-[11px] font-medium text-sky-400 truncate">
                  {Array.from(new Set(video.categories.map(mapVideoCategoryToCore))).join(' · ')}
                </p>
                <h3 className="text-sm font-semibold text-white line-clamp-2 leading-snug">
                  {video.title}
                </h3>
                <div className="flex items-center justify-between gap-2 pt-1 text-xs text-slate-400">
                  <span className="font-mono-tabular">
                    {formatPortugueseDate(video.publishedAt)}
                  </span>
                  <a
                    href={video.videoUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-sky-400 hover:text-sky-300 font-medium"
                  >
                    <span>Assistir</span>
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
