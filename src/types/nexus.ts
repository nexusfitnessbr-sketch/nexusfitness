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

export type NexusRoute =
  | '/'
  | '/comunidade'
  | '/central-fitness'
  | '/central-fitness/treinamento'
  | '/central-fitness/nutricao'
  | '/central-fitness/marketing'
  | '/nexus-news'
  | '/videos'
  | '/perfil'
  | '/admin';

export type CentralAreaKey = 'treinamento' | 'nutricao' | 'marketing';

export type UserAccessStatus = 'Ativo' | 'Expirado' | 'Pendente' | 'VIP';

export type UserAccessType = 'Pagamento único' | 'Assinatura' | 'Acesso VIP' | 'Acesso Manual';

export type NotificationScope = 'general' | 'category' | 'private';

export type ManualGrantType =
  | 'cortesia'
  | 'parceria'
  | 'convite'
  | 'bonificacao'
  | 'especial';

export type CategoryMemberOrigin = 'pagamento' | 'manual' | 'vip';

export interface PlatformNotificationItem {
  id: string;
  scope: NotificationScope;
  category: CentralAreaKey | null;
  recipientUid: string | null;
  recipientEmail: string | null;
  recipientName: string | null;
  title: string;
  message: string;
  linkRoute: NexusRoute | null;
  linkLabel: string | null;
  senderUid: string;
  senderEmail: string;
  senderName: string;
  createdAt: string;
  read: boolean;
  readAt: string | null;
}

export interface NotificationsFeedResponse {
  notifications: PlatformNotificationItem[];
  unreadCount: number;
  activeCategories: CentralAreaKey[];
  expiredCategories: CentralAreaKey[];
  isVip: boolean;
  supabaseConnected: boolean;
}

export interface ManualCategoryAccessItem {
  id: string;
  userId: string;
  userEmail: string;
  userName: string;
  category: CentralAreaKey;
  grantType: ManualGrantType;
  reason: string;
  grantedByUid: string;
  grantedByEmail: string;
  grantedByName: string;
  active: boolean;
  grantedAt: string;
  expiresAt: string | null;
  revokedAt?: string | null;
  revokedByEmail?: string | null;
  revocationReason?: string | null;
}

export interface CategoryAccessLogItem {
  id: string;
  userId: string;
  userEmail: string;
  userName: string;
  category: CentralAreaKey;
  action: 'grant' | 'update' | 'revoke' | 'expire';
  grantType: ManualGrantType | null;
  reason: string | null;
  actorUid: string;
  actorEmail: string;
  actorName: string;
  expiresAt: string | null;
  createdAt: string;
}

export interface CategoryMemberSummaryItem {
  uid: string;
  displayName: string;
  email: string;
  photoURL?: string;
  category: CentralAreaKey;
  hasActiveAccess: boolean;
  origins: CategoryMemberOrigin[];
  primaryOrigin: CategoryMemberOrigin | null;
  paidActive: boolean;
  manualActive: boolean;
  vipActive: boolean;
  statusLabel: 'Ativo' | 'VIP' | 'Expirado' | 'Pendente' | 'Sem acesso';
  expiresAt: string | null;
  manualGrant: ManualCategoryAccessItem | null;
  paidSummary?: string | null;
}

export interface VipAccessRecord {
  uid: string;
  active: boolean;
  areas: CentralAreaKey[]; // empty = all areas when allAreas is true, or selected areas
  allAreas: boolean;
  grantedBy: string;
  note?: string;
  grantedAtMs?: number;
  expiresAt: string | null; // ISO string or null (no expiration)
  updatedAtMs?: number;
}

export interface UserCategoryAccessItem {
  area: CentralAreaKey;
  label: string;
  route: NexusRoute;
  status: 'Ativo' | 'VIP' | 'Expirado' | 'Pendente';
  sourceLabel: string;
  expiresAt: string | null;
}

export interface NexusUserDirectoryEntry {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  role: UserRole;
  treinamentoEnabled?: boolean;
  nutricaoEnabled?: boolean;
  marketingEnabled?: boolean;
  isVip?: boolean;
}

export interface UserPlanPaymentItem {
  id: string;
  serviceName: string;
  area: CentralAreaKey | 'vip' | 'geral';
  areaLabel: string;
  amountPaid: number | null;
  currency: 'BRL';
  purchasedAt: string | null;
  expiresAt: string | null;
  accessStatus: UserAccessStatus;
  accessType: UserAccessType;
  installmentCount?: number | null;
  billingMethod?: string | null;
  invoiceUrl?: string | null;
  source: 'supabase_order' | 'supabase_subscription' | 'vip_grant' | 'manual_grant';
}

export interface ProfileOverviewResponse {
  uid: string;
  isVip: boolean;
  vipStatus: 'VIP' | 'Expirado' | 'Inativo';
  vipRecord: VipAccessRecord | null;
  categories: UserCategoryAccessItem[];
  plansAndPayments: UserPlanPaymentItem[];
  syncedAt: string;
  supabaseConnected: boolean;
}

export interface CentralMembershipItem {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  goal?: string;
  treinamentoEnabled: boolean;
  nutricaoEnabled: boolean;
  marketingEnabled: boolean;
  active: boolean;
  updatedBy?: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface TrainingProtocolItem {
  id: string;
  studentUid: string;
  studentName: string;
  studentEmail?: string;
  title: string;
  objective: string;
  splitLabel: string;
  weeklyFrequency: string;
  exercisesText: string;
  professionalNotes?: string;
  status: 'active' | 'archived';
  leadEmail?: string;
  authorId: string;
  senderName?: string;
  senderEmail?: string;
  sentAtMs?: number;
  createdAtMs: number;
  updatedAtMs: number;
  source?: 'supabase' | 'firestore';
}

export type EvolutionPoseLabel = 'Frente' | 'Costas' | 'Lateral' | 'Outro';

export interface EvolutionEntryItem {
  id: string;
  studentUid: string;
  studentName: string;
  recordedDate: string;
  poseLabel: EvolutionPoseLabel;
  weightKg?: number;
  bodyFatPct?: number;
  waistCm?: number;
  chestCm?: number;
  armCm?: number;
  thighCm?: number;
  photoUrl: string;
  storagePath: string;
  studentNotes?: string;
  professionalNotes?: string;
  reviewedBy?: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export type NutritionContentType = 'plano_alimentar' | 'orientacao' | 'material';

export interface NutritionPlanItem {
  id: string;
  studentUid: string;
  studentName: string;
  studentEmail?: string;
  contentType?: NutritionContentType;
  title: string;
  caloriesTarget: number;
  proteinGrams: number;
  carbsGrams: number;
  fatsGrams: number;
  hydrationLiters: number;
  mealsText: string;
  guidelinesText?: string;
  supplementsText?: string;
  professionalNotes?: string;
  status: 'active' | 'archived';
  leadEmail?: string;
  authorId: string;
  senderName?: string;
  senderEmail?: string;
  sentAtMs?: number;
  createdAtMs: number;
  updatedAtMs: number;
  source?: 'supabase' | 'firestore';
}

export type MarketingFormat = 'Aula' | 'Framework' | 'Roteiro' | 'Checklist' | 'Mentoria';

export interface MarketingMaterialItem {
  id: string;
  title: string;
  topic: string;
  format: MarketingFormat;
  summary: string;
  content: string;
  resourceUrl?: string;
  visibility: 'enrolled' | 'public';
  leadEmail: string;
  authorId: string;
  createdAtMs: number;
  updatedAtMs: number;
}

export interface MeetConsultationItem {
  id: string;
  area: CentralAreaKey;
  studentUid: string;
  studentName: string;
  title: string;
  scheduledFor: string;
  durationMinutes: number;
  meetUrl?: string;
  status: 'scheduled' | 'completed' | 'cancelled';
  notes?: string;
  leadEmail: string;
  authorId: string;
  createdAtMs: number;
  updatedAtMs: number;
}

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
