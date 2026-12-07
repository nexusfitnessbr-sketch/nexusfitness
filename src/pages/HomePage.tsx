import { ArrowRight, Dumbbell, Megaphone, MessageSquare, Newspaper } from 'lucide-react';
import { CategoriesSection } from '../components/CategoriesSection';
import { HeroSection } from '../components/HeroSection';
import { PalavraDoDiaCard } from '../components/PalavraDoDiaCard';
import { VideosSection } from '../components/VideosSection';
import type {
  NexusRoute,
  VerseOfTheDayState,
  VideoCategoryItem,
  VideoItem,
} from '../types/nexus';

interface HomePageProps {
  onNavigate: (route: NexusRoute) => void;
  onOpenAuth: () => void;
  categories: VideoCategoryItem[];
  videos: VideoItem[];
  videosLoading: boolean;
  youtubeConfigured: boolean;
  youtubeReason?: string;
  youtubeStatusMsg?: string;
  isAdmin: boolean;
  onRefreshVideos: () => void;
  votd: VerseOfTheDayState;
  votdLoading: boolean;
  onRetryVotd: () => void;
}

export function HomePage({
  onNavigate,
  onOpenAuth,
  categories,
  videos,
  videosLoading,
  youtubeConfigured,
  youtubeReason,
  youtubeStatusMsg,
  isAdmin,
  onRefreshVideos,
  votd,
  votdLoading,
  onRetryVotd,
}: HomePageProps) {
  return (
    <>
      <HeroSection
        onOpenAuth={onOpenAuth}
        onOpenCommunity={() => onNavigate('/comunidade')}
        onExploreContent={() =>
          document
            .querySelector('#ultimos-videos')
            ?.scrollIntoView({ behavior: 'smooth' })
        }
      />

      <div className="mx-auto max-w-[1440px] px-4 py-8 sm:py-12 sm:px-6 lg:px-8 space-y-12 sm:space-y-16">
        {/* Latest 5 YouTube Videos */}
        <VideosSection
          videos={videos}
          loading={videosLoading}
          configured={youtubeConfigured}
          reason={youtubeReason}
          statusMessage={youtubeStatusMsg}
          isAdmin={isAdmin}
          onOpenAdmin={() => onNavigate('/admin')}
          onRefresh={onRefreshVideos}
        />

        {/* Video Categories (TREINAMENTO, NUTRIÇÃO, MARKETING) */}
        <CategoriesSection categories={categories} videos={videos} />

        {/* Palavra do Dia — Bible Gateway */}
        <PalavraDoDiaCard
          votd={votd}
          loading={votdLoading}
          onRetry={onRetryVotd}
        />

        {/* Dedicated Portals to Independent Pages */}
        <section
          aria-labelledby="heading-portais-nexus"
          className="space-y-5 sm:space-y-6 border-t border-slate-800/80 pt-10 sm:pt-12"
        >
          <div>
            <p className="text-xs font-semibold tracking-[0.18em] uppercase text-sky-400">
              Ecossistema NEXUSFIT
            </p>
            <h2
              id="heading-portais-nexus"
              className="font-display text-2xl sm:text-4xl font-bold uppercase tracking-tight text-white mt-1"
            >
              ACESSE OS AMBIENTES DEDICADOS
            </h2>
          </div>

          <div className="grid grid-cols-1 gap-5 sm:gap-6 lg:grid-cols-3">
            {/* Portal Card: Central Fitness */}
            <div className="nexus-glass rounded-2xl p-5 sm:p-8 flex flex-col justify-between gap-5 sm:gap-6 border-sky-400/30 hover:border-sky-400/50 transition-colors">
              <div className="space-y-3">
                <div className="flex items-center gap-3 text-sky-400">
                  <Dumbbell className="h-5 w-5" aria-hidden="true" />
                  <span className="text-xs font-semibold uppercase tracking-wider">
                    Performance, Saúde e Negócios
                  </span>
                </div>
                <h3 className="font-display text-2xl sm:text-3xl font-bold uppercase text-white">
                  CENTRAL FITNESS
                </h3>
                <p className="text-sm text-slate-300 leading-relaxed">
                  Treinamento, Nutrição e Digital Fitness com fichas personalizadas, evolução física comparativa, planos alimentares e mentorias.
                </p>
              </div>

              <div>
                <a
                  href="/central-fitness"
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate('/central-fitness');
                  }}
                  className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-lg bg-sky-500 px-5 py-3 text-xs font-bold uppercase tracking-wider text-slate-950 hover:bg-sky-400 transition-colors"
                >
                  <span>Abrir Central Fitness</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </a>
              </div>
            </div>

            {/* Portal Card: Comunidade */}
            <div className="nexus-glass rounded-2xl p-5 sm:p-8 flex flex-col justify-between gap-5 sm:gap-6 hover:border-sky-400/35 transition-colors">
              <div className="space-y-3">
                <div className="flex items-center gap-3 text-sky-400">
                  <MessageSquare className="h-5 w-5" aria-hidden="true" />
                  <Megaphone className="h-5 w-5" aria-hidden="true" />
                  <span className="text-xs font-semibold uppercase tracking-wider">
                    Área Exclusiva de Membros
                  </span>
                </div>
                <h3 className="font-display text-2xl sm:text-3xl font-bold uppercase text-white">
                  Comunidade NEXUSFIT
                </h3>
                <p className="text-sm text-slate-300 leading-relaxed">
                  Participe do Chat Geral em tempo real com atletas, treinadores e empreendedores, e acompanhe os comunicados e fotos exclusivas no Canal Oficial NEXUSFIT.
                </p>
              </div>

              <div>
                <a
                  href="/comunidade"
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate('/comunidade');
                  }}
                  className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-lg border border-sky-400/35 bg-sky-500/15 px-5 py-3 text-xs font-bold uppercase tracking-wider text-sky-300 hover:bg-sky-500 hover:text-slate-950 transition-colors"
                >
                  <span>Abrir Comunidade</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </a>
              </div>
            </div>

            {/* Portal Card: NEXUS NEWS */}
            <div className="nexus-glass rounded-2xl p-5 sm:p-8 flex flex-col justify-between gap-5 sm:gap-6 hover:border-sky-400/35 transition-colors">
              <div className="space-y-3">
                <div className="flex items-center gap-3 text-sky-400">
                  <Newspaper className="h-5 w-5" aria-hidden="true" />
                  <span className="text-xs font-semibold uppercase tracking-wider">
                    Atualização a Cada 6 Horas · G1 &amp; CNN Brasil
                  </span>
                </div>
                <h3 className="font-display text-2xl sm:text-3xl font-bold uppercase text-white">
                  NEXUSFIT NEWS
                </h3>
                <p className="text-sm text-slate-300 leading-relaxed">
                  As principais notícias do universo fitness, musculação, fisiculturismo, competições, suplementação e mercado fitness organizadas por categoria.
                </p>
              </div>

              <div>
                <a
                  href="/nexus-news"
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate('/nexus-news');
                  }}
                  className="inline-flex w-full sm:w-auto items-center justify-center gap-2 rounded-lg border border-sky-400/35 bg-sky-500/15 px-5 py-3 text-xs font-bold uppercase tracking-wider text-sky-300 hover:bg-sky-500 hover:text-slate-950 transition-colors"
                >
                  <span>Explorar NEXUS NEWS</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </a>
              </div>
            </div>
          </div>
        </section>
      </div>
    </>
  );
}
