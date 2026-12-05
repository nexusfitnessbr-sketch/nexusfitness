export type UserRole = 'member' | 'admin';

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  role: UserRole;
  banned: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PublicProfile {
  uid: string;
  displayName: string;
  photoURL?: string;
  role: UserRole;
  banned: boolean;
  lastMessageAt?: unknown;
}

export interface ChatMessageItem {
  id: string;
  authorId: string;
  authorName: string;
  authorPhoto?: string;
  authorRole: UserRole;
  text: string;
  createdAtMs: number;
}

export interface VideoCategoryItem {
  id: string;
  slug: string;
  name: string;
  description?: string;
  isDefault: boolean;
  order: number;
}

export interface VideoItem {
  youtubeId: string;
  title: string;
  description: string;
  thumbnailUrl: string;
  channelId: string;
  channelTitle: string;
  publishedAt: string;
  videoUrl: string;
  categories: string[];
  aiClassified: boolean;
  manualOverride: boolean;
}

export interface NewsArticleItem {
  id?: string;
  title: string;
  summary: string;
  sourceName: 'G1' | 'CNN Brasil';
  sourceUrl: string;
  imageUrl?: string;
  category: string;
  publishedAt: string;
  urlHash: string;
}

export interface YoutubeConfig {
  channelId?: string;
  channelName?: string;
  status: 'active' | 'unconfigured' | 'error';
  lastError?: string;
  lastSyncedAt?: string;
}

export type NexusRoute = '/' | '/comunidade' | '/nexus-news' | '/videos' | '/admin';

export interface OfficialPostItem {
  id: string;
  title: string;
  content: string;
  tag: string;
  imageUrls: string[];
  storagePaths: string[];
  authorId: string;
  authorName: string;
  authorPhoto?: string;
  isOfficial: true;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface VerseOfTheDayItem {
  reference: string;
  text: string;
  translation: string;
  date: string;
  passageUrl: string;
  chapterUrl: string;
  sourceName: string;
  fetchedAt: string;
}

export interface VerseOfTheDayState {
  available: boolean;
  item: VerseOfTheDayItem | null;
  isStale: boolean;
  statusNote?: string;
}

export interface StorageDiagnostics {
  bucket: string;
  driver: 'supabase' | 'local_bucket';
  supabaseConfigured: boolean;
  isolatedFromMetaMuse: true;
  maxFileSizeMb: number;
  maxImagesPerPost: number;
}

export interface SyncLogItem {
  id: string;
  type: 'youtube' | 'news' | 'ai' | 'admin' | 'official_channel' | 'votd';
  status: 'success' | 'error';
  message: string;
  itemCount: number;
  actorEmail?: string;
  createdAtMs: number;
}

export interface ServerHealthStatus {
  ok: boolean;
  integrations: {
    geminiConfigured: boolean;
    youtubeConfigured: boolean;
    defaultYoutubeChannelId: string;
  };
  storage?: StorageDiagnostics;
  news: {
    count: number;
    lastSyncedAt: string | null;
    nextSyncAt: string | null;
  };
}
