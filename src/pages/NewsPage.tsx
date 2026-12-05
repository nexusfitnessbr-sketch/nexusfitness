import { NewsSection } from '../components/NewsSection';
import type { NewsArticleItem } from '../types/nexus';

interface NewsPageProps {
  articles: NewsArticleItem[];
  loading: boolean;
  lastSyncedAt: string | null;
  nextSyncAt: string | null;
  isAdmin: boolean;
  onManualRefresh: () => void;
  refreshing: boolean;
}

export function NewsPage({
  articles,
  loading,
  lastSyncedAt,
  nextSyncAt,
  isAdmin,
  onManualRefresh,
  refreshing,
}: NewsPageProps) {
  return (
    <div className="mx-auto max-w-[1440px] px-4 py-8 sm:px-6 lg:px-8">
      <NewsSection
        articles={articles}
        loading={loading}
        lastSyncedAt={lastSyncedAt}
        nextSyncAt={nextSyncAt}
        isAdmin={isAdmin}
        onManualRefresh={onManualRefresh}
        refreshing={refreshing}
      />
    </div>
  );
}
