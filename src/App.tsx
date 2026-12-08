import { useCallback, useEffect, useState } from 'react';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { AdminPanel } from './components/AdminPanel';
import { AuthModal } from './components/AuthModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { Footer } from './components/Footer';
import { Header } from './components/Header';
import { RequireAuth } from './components/RequireAuth';
import { AuthProvider, useAuth } from './context/AuthContext';
import { db } from './lib/firebase';
import { CentralFitnessHubPage } from './pages/CentralFitnessHubPage';
import { CentralMarketingPage } from './pages/CentralMarketingPage';
import { CentralNutricaoPage } from './pages/CentralNutricaoPage';
import { CentralTreinamentoPage } from './pages/CentralTreinamentoPage';
import { CommunityPage } from './pages/CommunityPage';
import { HomePage } from './pages/HomePage';
import { NewsPage } from './pages/NewsPage';
import { UserProfilePage } from './pages/UserProfilePage';
import { VideosPage } from './pages/VideosPage';
import type {
  NewsArticleItem,
  NexusRoute,
  VerseOfTheDayState,
  VideoCategoryItem,
  VideoItem,
  YoutubeConfig,
} from './types/nexus';
import { DEFAULT_CATEGORIES } from './utils/nexusLogic';

const FALLBACK_CATEGORY_ITEMS: VideoCategoryItem[] = DEFAULT_CATEGORIES.map((c) => ({
  id: c.slug,
  slug: c.slug,
  name: c.name,
  description: c.description,
  isDefault: c.isDefault,
  order: c.order,
}));

function normalizeRoutePath(pathname: string): NexusRoute {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/comunidade') return '/comunidade';
  if (clean === '/central-fitness') return '/central-fitness';
  if (clean === '/central-fitness/treinamento') return '/central-fitness/treinamento';
  if (clean === '/central-fitness/nutricao') return '/central-fitness/nutricao';
  if (clean === '/central-fitness/marketing') return '/central-fitness/marketing';
  if (clean === '/nexus-news') return '/nexus-news';
  if (clean === '/videos') return '/videos';
  if (clean === '/perfil') return '/perfil';
  if (clean === '/admin') return '/admin';
  return '/';
}

const ROUTE_TITLES: Record<NexusRoute, string> = {
  '/': 'NEXUSFIT — Universo Fitness, Musculação, Nutrição e Comunidade',
  '/comunidade': 'Comunidade NEXUSFIT — Canal Oficial e Chat Geral',
  '/central-fitness': 'CENTRAL FITNESS — Performance, Saúde e Negócios | NEXUSFIT',
  '/central-fitness/treinamento': 'Treinamento — Central Fitness NEXUSFIT',
  '/central-fitness/nutricao': 'Nutrição — Central Fitness NEXUSFIT',
  '/central-fitness/marketing': 'Digital Fitness — Central Fitness NEXUSFIT',
  '/nexus-news': 'NEXUSFIT NEWS — Notícias de Musculação, Saúde e Fitness',
  '/videos': 'Biblioteca de Vídeos — NEXUSFIT',
  '/perfil': 'Meu Perfil e Planos — NEXUSFIT',
  '/admin': 'Painel Administrativo — NEXUSFIT',
};

function NexusFitContent() {
  const { isAdmin, getIdToken } = useAuth();

  const [currentRoute, setCurrentRoute] = useState<NexusRoute>(() =>
    normalizeRoutePath(window.location.pathname)
  );
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const [categories, setCategories] = useState<VideoCategoryItem[]>(
    FALLBACK_CATEGORY_ITEMS
  );
  const [videos, setVideos] = useState<VideoItem[]>([]);
  const [videosLoading, setVideosLoading] = useState(true);
  const [youtubeConfigured, setYoutubeConfigured] = useState(false);
  const [youtubeReason, setYoutubeReason] = useState<string | undefined>(undefined);
  const [youtubeStatusMsg, setYoutubeStatusMsg] = useState<string | undefined>(undefined);
  const [youtubeConfig, setYoutubeConfig] = useState<YoutubeConfig>({
    status: 'unconfigured',
  });

  const [news, setNews] = useState<NewsArticleItem[]>([]);
  const [newsLoading, setNewsLoading] = useState(true);
  const [newsRefreshing, setNewsRefreshing] = useState(false);
  const [lastNewsSyncAt, setLastNewsSyncAt] = useState<string | null>(null);
  const [nextNewsSyncAt, setNextNewsSyncAt] = useState<string | null>(null);

  const [votd, setVotd] = useState<VerseOfTheDayState>({
    available: false,
    item: null,
    isStale: false,
  });
  const [votdLoading, setVotdLoading] = useState(true);

  const navigate = useCallback((route: NexusRoute) => {
    const normalized = normalizeRoutePath(route);
    if (window.location.pathname !== normalized) {
      window.history.pushState({}, '', normalized);
    }
    setCurrentRoute(normalized);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setCurrentRoute(normalizeRoutePath(window.location.pathname));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    document.title = ROUTE_TITLES[currentRoute] || ROUTE_TITLES['/'];
  }, [currentRoute]);

  const fetchVotd = useCallback(async () => {
    setVotdLoading(true);
    try {
      const res = await fetch('/api/votd');
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('application/json')) {
        const data = (await res.json()) as VerseOfTheDayState;
        setVotd(data);
      } else {
        setVotd({
          available: false,
          item: null,
          isStale: true,
          statusNote: 'Não foi possível carregar o versículo do dia neste momento.',
        });
      }
    } catch {
      setVotd({
        available: false,
        item: null,
        isStale: true,
        statusNote: 'Não foi possível carregar o versículo do dia neste momento.',
      });
    } finally {
      setVotdLoading(false);
    }
  }, []);

  const loadAllData = useCallback(async () => {
    setVideosLoading(true);
    setNewsLoading(true);

    let activeChannelId = '';
    let activeCatNames = DEFAULT_CATEGORIES.map((c) => c.name);

    try {
      const [catSnap, cfgSnap, vidSnap, newsSnap] = await Promise.all([
        getDocs(query(collection(db, 'categories'), orderBy('order', 'asc'), limit(50))),
        getDoc(doc(db, 'config', 'youtube')),
        getDocs(query(collection(db, 'videos'), orderBy('publishedAt', 'desc'), limit(25))),
        getDocs(query(collection(db, 'news'), orderBy('publishedAt', 'desc'), limit(10))),
      ]);

      if (!catSnap.empty) {
        const legacyDefaultSlugs = new Set([
          'musculacao-e-treinamento',
          'nutricao-esportiva',
          'suplementacao',
          'emagrecimento',
          'hipertrofia',
          'saude-e-bem-estar',
          'educacao-fisica',
          'marketing-fitness',
          'empreendedorismo-fitness',
        ]);
        const customCats: VideoCategoryItem[] = [];
        const activeCoreSlugs = new Set(DEFAULT_CATEGORIES.map((c) => c.slug));
        const loadedCore: VideoCategoryItem[] = [];

        catSnap.forEach((d) => {
          const data = d.data();
          const slug = String(data.slug || d.id);
          const item: VideoCategoryItem = {
            id: d.id,
            slug,
            name: String(data.name || ''),
            description: data.description ? String(data.description) : undefined,
            isDefault: Boolean(data.isDefault),
            order: Number(data.order || 0),
          };
          if (activeCoreSlugs.has(slug)) {
            loadedCore.push(item);
          } else if (!legacyDefaultSlugs.has(slug) && !item.isDefault) {
            customCats.push(item);
          }
        });

        const finalCore =
          loadedCore.length === DEFAULT_CATEGORIES.length
            ? loadedCore
            : FALLBACK_CATEGORY_ITEMS;
        const mergedCats = [...finalCore, ...customCats];
        setCategories(mergedCats);
        activeCatNames = mergedCats.map((c) => c.name);
      }

      if (cfgSnap.exists()) {
        const cfg = cfgSnap.data() as YoutubeConfig;
        setYoutubeConfig(cfg);
        activeChannelId = cfg.channelId || '';
      }

      if (!vidSnap.empty) {
        const loadedVideos: VideoItem[] = [];
        vidSnap.forEach((d) => loadedVideos.push(d.data() as VideoItem));
        setVideos(loadedVideos);
        setYoutubeConfigured(true);
      }

      if (!newsSnap.empty) {
        const loadedNews: NewsArticleItem[] = [];
        newsSnap.forEach((d) =>
          loadedNews.push({ ...(d.data() as NewsArticleItem), id: d.id })
        );
        setNews(loadedNews);
      }
    } catch (err) {
      console.error('Erro ao ler dados públicos do Firestore:', err);
    }

    try {
      const params = new URLSearchParams();
      if (activeChannelId) params.set('channelId', activeChannelId);
      params.set('categories', activeCatNames.join(','));
      const ytRes = await fetch(`/api/youtube/videos?${params.toString()}`);
      const ytType = ytRes.headers.get('content-type') || '';
      if (ytRes.ok && ytType.includes('application/json')) {
        const ytData = (await ytRes.json()) as {
          configured: boolean;
          reason?: string;
          message?: string;
          videos: VideoItem[];
        };
        setYoutubeConfigured(ytData.configured);
        setYoutubeReason(ytData.reason);
        setYoutubeStatusMsg(ytData.message);
        if (ytData.videos && ytData.videos.length > 0) {
          setVideos(ytData.videos);
        }
      }
    } catch {
      // Keep cached Firestore videos
    } finally {
      setVideosLoading(false);
    }

    try {
      const newsRes = await fetch('/api/news');
      const newsType = newsRes.headers.get('content-type') || '';
      if (newsRes.ok && newsType.includes('application/json')) {
        const newsData = (await newsRes.json()) as {
          items: NewsArticleItem[];
          lastSyncedAt: string | null;
          nextSyncAt: string | null;
        };
        if (Array.isArray(newsData.items) && newsData.items.length > 0) {
          setNews(newsData.items);
        }
        setLastNewsSyncAt(newsData.lastSyncedAt);
        setNextNewsSyncAt(newsData.nextSyncAt);
      }
    } catch {
      // Keep cached Firestore news
    } finally {
      setNewsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAllData();
    void fetchVotd();
  }, [fetchVotd, loadAllData]);

  // Seed default 9 video categories in Firestore once when an admin signs in
  useEffect(() => {
    if (!isAdmin) return;
    const ensureDefaultCategories = async () => {
      try {
        const snap = await getDocs(query(collection(db, 'categories'), limit(1)));
        if (snap.empty) {
          const batch = writeBatch(db);
          for (const cat of DEFAULT_CATEGORIES) {
            batch.set(doc(db, 'categories', cat.slug), {
              ...cat,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
          await batch.commit();
          setCategories(FALLBACK_CATEGORY_ITEMS);
        }
      } catch {
        // Ignore if already seeded
      }
    };
    void ensureDefaultCategories();
  }, [isAdmin]);

  const handleManualNewsRefresh = async () => {
    if (!isAdmin) return;
    setNewsRefreshing(true);
    try {
      const token = await getIdToken();
      if (!token) return;
      const res = await fetch('/api/admin/news/sync', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        const data = (await res.json()) as {
          items: NewsArticleItem[];
          lastSyncedAt: string | null;
          nextSyncAt: string | null;
        };
        if (data.items.length > 0) {
          setNews(data.items);
        }
        setLastNewsSyncAt(data.lastSyncedAt);
        setNextNewsSyncAt(data.nextSyncAt);
      }
    } finally {
      setNewsRefreshing(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#050810] text-slate-100">
      <Header
        currentRoute={currentRoute}
        onNavigate={navigate}
        onOpenAuth={() => setAuthModalOpen(true)}
      />

      <main className="flex-1">
        {currentRoute === '/admin' ? (
          <AdminPanel
            categories={categories}
            videos={videos}
            news={news}
            youtubeConfig={youtubeConfig}
            onRefreshAllData={loadAllData}
            onNewsUpdatedFromServer={(items, lastAt, nextAt) => {
              setNews(items);
              setLastNewsSyncAt(lastAt);
              setNextNewsSyncAt(nextAt);
            }}
            onVideosUpdatedFromServer={(synced) => {
              setVideos(synced);
              setYoutubeConfigured(true);
            }}
          />
        ) : currentRoute === '/comunidade' ? (
          <RequireAuth onOpenAuth={() => setAuthModalOpen(true)} title="Comunidade NEXUSFIT">
            <CommunityPage
              onOpenAuth={() => setAuthModalOpen(true)}
              onNavigate={navigate}
            />
          </RequireAuth>
        ) : currentRoute === '/central-fitness' ? (
          <RequireAuth onOpenAuth={() => setAuthModalOpen(true)} title="Central Fitness">
            <CentralFitnessHubPage
              onNavigate={navigate}
              onOpenAuth={() => setAuthModalOpen(true)}
            />
          </RequireAuth>
        ) : currentRoute === '/central-fitness/treinamento' ? (
          <RequireAuth onOpenAuth={() => setAuthModalOpen(true)} title="Central Fitness · Treinamento">
            <CentralTreinamentoPage
              onNavigate={navigate}
              onOpenAuth={() => setAuthModalOpen(true)}
            />
          </RequireAuth>
        ) : currentRoute === '/central-fitness/nutricao' ? (
          <RequireAuth onOpenAuth={() => setAuthModalOpen(true)} title="Central Fitness · Nutrição">
            <CentralNutricaoPage
              onNavigate={navigate}
              onOpenAuth={() => setAuthModalOpen(true)}
            />
          </RequireAuth>
        ) : currentRoute === '/central-fitness/marketing' ? (
          <RequireAuth onOpenAuth={() => setAuthModalOpen(true)} title="Central Fitness · Digital Fitness">
            <CentralMarketingPage
              onNavigate={navigate}
              onOpenAuth={() => setAuthModalOpen(true)}
            />
          </RequireAuth>
        ) : currentRoute === '/nexus-news' ? (
          <NewsPage
            articles={news}
            loading={newsLoading}
            lastSyncedAt={lastNewsSyncAt}
            nextSyncAt={nextNewsSyncAt}
            isAdmin={isAdmin}
            onManualRefresh={() => void handleManualNewsRefresh()}
            refreshing={newsRefreshing}
          />
        ) : currentRoute === '/perfil' ? (
          <UserProfilePage
            onNavigate={navigate}
            onOpenAuth={() => setAuthModalOpen(true)}
          />
        ) : currentRoute === '/videos' ? (
          <VideosPage
            videos={videos}
            categories={categories}
            loading={videosLoading}
            configured={youtubeConfigured}
            reason={youtubeReason}
            statusMessage={youtubeStatusMsg}
            isAdmin={isAdmin}
            onNavigate={navigate}
            onRefresh={() => void loadAllData()}
          />
        ) : (
          <HomePage
            onNavigate={navigate}
            onOpenAuth={() => setAuthModalOpen(true)}
            categories={categories}
            videos={videos}
            videosLoading={videosLoading}
            youtubeConfigured={youtubeConfigured}
            youtubeReason={youtubeReason}
            youtubeStatusMsg={youtubeStatusMsg}
            isAdmin={isAdmin}
            onRefreshVideos={() => void loadAllData()}
            votd={votd}
            votdLoading={votdLoading}
            onRetryVotd={() => void fetchVotd()}
          />
        )}
      </main>

      <Footer onNavigate={navigate} />

      <AuthModal
        isOpen={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <NexusFitContent />
      </AuthProvider>
    </ErrorBoundary>
  );
}
