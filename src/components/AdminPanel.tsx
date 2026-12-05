import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Edit3,
  FolderPlus,
  HardDrive,
  Megaphone,
  MessageSquare,
  Newspaper,
  Plus,
  RefreshCw,
  Save,
  Shield,
  Sparkles,
  Trash2,
  Users,
  Youtube,
} from 'lucide-react';
import React, { useCallback, useEffect, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { useAuth } from '../context/AuthContext';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import type {
  ChatMessageItem,
  NewsArticleItem,
  OfficialPostItem,
  StorageDiagnostics,
  SyncLogItem,
  UserProfile,
  VideoCategoryItem,
  VideoItem,
  YoutubeConfig,
} from '../types/nexus';
import {
  extractYoutubeChannelInput,
  formatPortugueseDate,
  slugifyCategory,
} from '../utils/nexusLogic';
import { OfficialPostEditorModal } from './OfficialPostEditorModal';

interface AdminPanelProps {
  categories: VideoCategoryItem[];
  videos: VideoItem[];
  news: NewsArticleItem[];
  youtubeConfig: YoutubeConfig;
  onRefreshAllData: () => Promise<void>;
  onNewsUpdatedFromServer: (
    items: NewsArticleItem[],
    lastSyncedAt: string | null,
    nextSyncAt: string | null
  ) => void;
  onVideosUpdatedFromServer: (videos: VideoItem[]) => void;
}

type AdminTab =
  | 'overview'
  | 'official'
  | 'youtube'
  | 'categories'
  | 'news'
  | 'chat'
  | 'users';

interface ServerAdminStatus {
  geminiConfigured: boolean;
  youtubeConfigured: boolean;
  defaultYoutubeChannelId: string;
  storage?: StorageDiagnostics;
  lastNewsSyncAt: string | null;
  nextNewsSyncAt: string | null;
  history: Array<{
    type: string;
    status: string;
    message: string;
    itemCount: number;
    createdAt: string;
  }>;
}

export function AdminPanel({
  categories,
  videos,
  news,
  youtubeConfig,
  onRefreshAllData,
  onNewsUpdatedFromServer,
  onVideosUpdatedFromServer,
}: AdminPanelProps) {
  const { user, isAdmin, getIdToken } = useAuth();
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');

  const [channelInput, setChannelInput] = useState(youtubeConfig.channelId || '');
  const [syncingYoutube, setSyncingYoutube] = useState(false);
  const [syncingNews, setSyncingNews] = useState(false);
  const [runningAI, setRunningAI] = useState(false);

  const [newCategoryName, setNewCategoryName] = useState('');
  const [newCategoryDesc, setNewCategoryDesc] = useState('');
  const [suggestedCategories, setSuggestedCategories] = useState<
    Array<{ name: string; slug: string; description: string }>
  >([]);

  const [officialPosts, setOfficialPosts] = useState<OfficialPostItem[]>([]);
  const [officialModalOpen, setOfficialModalOpen] = useState(false);
  const [editingOfficialPost, setEditingOfficialPost] = useState<OfficialPostItem | null>(null);

  const [usersList, setUsersList] = useState<UserProfile[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessageItem[]>([]);
  const [syncLogs, setSyncLogs] = useState<SyncLogItem[]>([]);
  const [serverStatus, setServerStatus] = useState<ServerAdminStatus | null>(null);

  const [bannerMessage, setBannerMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    setChannelInput(youtubeConfig.channelId || '');
  }, [youtubeConfig.channelId]);

  const recordSyncLog = useCallback(
    async (
      type: SyncLogItem['type'],
      status: 'success' | 'error',
      message: string,
      itemCount: number
    ) => {
      try {
        const logRef = doc(collection(db, 'syncLogs'));
        await setDoc(logRef, {
          type,
          status,
          message: message.slice(0, 390),
          itemCount,
          actorEmail: user?.email || 'admin',
          createdAt: serverTimestamp(),
        });
      } catch {
        // Non-blocking audit log write
      }
    },
    [user?.email]
  );

  const loadAdminResources = useCallback(async () => {
    if (!isAdmin) return;
    try {
      const token = await getIdToken();
      if (token) {
        const statusRes = await fetch('/api/admin/server-status', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (statusRes.ok) {
          setServerStatus((await statusRes.json()) as ServerAdminStatus);
        }
      }

      const [usersSnap, logsSnap, chatSnap, officialSnap] = await Promise.all([
        getDocs(query(collection(db, 'users'), limit(80))),
        getDocs(
          query(collection(db, 'syncLogs'), orderBy('createdAt', 'desc'), limit(30))
        ),
        getDocs(
          query(collection(db, 'chatMessages'), orderBy('createdAt', 'desc'), limit(40))
        ),
        getDocs(
          query(collection(db, 'officialPosts'), orderBy('createdAt', 'desc'), limit(30))
        ),
      ]);

      const loadedUsers: UserProfile[] = [];
      usersSnap.forEach((d) => loadedUsers.push(d.data() as UserProfile));
      setUsersList(loadedUsers);

      const loadedLogs: SyncLogItem[] = [];
      logsSnap.forEach((d) => {
        const data = d.data();
        loadedLogs.push({
          id: d.id,
          type: data.type,
          status: data.status,
          message: String(data.message || ''),
          itemCount: Number(data.itemCount || 0),
          actorEmail: data.actorEmail ? String(data.actorEmail) : undefined,
          createdAtMs:
            data.createdAt && typeof data.createdAt.toMillis === 'function'
              ? data.createdAt.toMillis()
              : Date.now(),
        });
      });
      setSyncLogs(loadedLogs);

      const loadedChat: ChatMessageItem[] = [];
      chatSnap.forEach((d) => {
        const data = d.data();
        loadedChat.push({
          id: d.id,
          authorId: String(data.authorId || ''),
          authorName: String(data.authorName || ''),
          authorPhoto: data.authorPhoto ? String(data.authorPhoto) : undefined,
          authorRole: data.authorRole === 'admin' ? 'admin' : 'member',
          text: String(data.text || ''),
          createdAtMs:
            data.createdAt && typeof data.createdAt.toMillis === 'function'
              ? data.createdAt.toMillis()
              : Date.now(),
        });
      });
      setChatMessages(loadedChat);

      const loadedOfficial: OfficialPostItem[] = [];
      officialSnap.forEach((d) => {
        const data = d.data();
        const createdMs =
          data.createdAt && typeof data.createdAt.toMillis === 'function'
            ? data.createdAt.toMillis()
            : Date.now();
        const updatedMs =
          data.updatedAt && typeof data.updatedAt.toMillis === 'function'
            ? data.updatedAt.toMillis()
            : createdMs;
        loadedOfficial.push({
          id: d.id,
          title: String(data.title || ''),
          content: String(data.content || ''),
          tag: String(data.tag || 'Comunicado'),
          imageUrls: Array.isArray(data.imageUrls)
            ? data.imageUrls.map((u) => String(u))
            : [],
          storagePaths: Array.isArray(data.storagePaths)
            ? data.storagePaths.map((p) => String(p))
            : [],
          authorId: String(data.authorId || ''),
          authorName: String(data.authorName || 'Administração NEXUSFIT'),
          authorPhoto: data.authorPhoto ? String(data.authorPhoto) : undefined,
          isOfficial: true,
          createdAtMs: createdMs,
          updatedAtMs: updatedMs,
        });
      });
      setOfficialPosts(loadedOfficial);
    } catch (error) {
      console.error('Erro ao carregar dados do painel admin:', error);
    }
  }, [getIdToken, isAdmin]);

  useEffect(() => {
    void loadAdminResources();
  }, [loadAdminResources]);

  if (!isAdmin) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 text-center">
        <div className="nexus-glass rounded-2xl p-8 space-y-3">
          <Shield className="mx-auto h-10 w-10 text-red-400" aria-hidden="true" />
          <h1 className="font-display text-2xl font-bold text-white">
            Acesso Restrito à Administração
          </h1>
          <p className="text-sm text-slate-400">
            Somente contas autorizadas da NEXUSFIT podem acessar esta área.
          </p>
        </div>
      </div>
    );
  }

  const handleSaveAndSyncYoutube = async (e: React.FormEvent) => {
    e.preventDefault();
    setBannerMessage(null);
    const parsed = extractYoutubeChannelInput(channelInput);
    if (parsed.type === 'invalid') {
      setBannerMessage({
        type: 'error',
        text: 'Informe um ID de canal válido (ex: UC...) ou @handle do YouTube.',
      });
      return;
    }

    setSyncingYoutube(true);
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Sessão expirada. Entre novamente.');

      const res = await fetch('/api/admin/youtube/sync', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          channelId: parsed.value,
          categories: categories.map((c) => c.name),
          forceRefresh: true,
        }),
      });

      const data = (await res.json()) as {
        configured: boolean;
        reason?: string;
        message?: string;
        channelId?: string;
        channelTitle?: string;
        videos: VideoItem[];
        suggestedCategories?: Array<{ name: string; slug: string; description: string }>;
      };

      const configRef = doc(db, 'config', 'youtube');
      await setDoc(configRef, {
        channelId: data.channelId || parsed.value,
        channelName: data.channelTitle || parsed.value,
        status: data.videos.length > 0 ? 'active' : data.reason === 'api_error' ? 'error' : 'unconfigured',
        lastError: data.message ? data.message.slice(0, 290) : '',
        lastSyncedAt: new Date().toISOString(),
        updatedAt: serverTimestamp(),
      });

      if (data.videos.length > 0) {
        const batch = writeBatch(db);
        for (const v of data.videos) {
          batch.set(doc(db, 'videos', v.youtubeId), {
            ...v,
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
        onVideosUpdatedFromServer(data.videos);
      }

      if (data.suggestedCategories && data.suggestedCategories.length > 0) {
        setSuggestedCategories(data.suggestedCategories);
      }

      await recordSyncLog(
        'youtube',
        data.videos.length > 0 ? 'success' : 'error',
        data.message || `${data.videos.length} vídeos sincronizados de ${data.channelTitle || parsed.value}.`,
        data.videos.length
      );

      setBannerMessage({
        type: data.videos.length > 0 ? 'success' : 'error',
        text:
          data.videos.length > 0
            ? `Canal "${data.channelTitle}" sincronizado com ${data.videos.length} vídeos recentes.`
            : data.message || 'Configuração salva, mas nenhum vídeo foi retornado.',
      });

      await Promise.all([onRefreshAllData(), loadAdminResources()]);
    } catch (err) {
      setBannerMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao sincronizar YouTube.',
      });
    } finally {
      setSyncingYoutube(false);
    }
  };

  const handleManualNewsSync = async () => {
    setBannerMessage(null);
    setSyncingNews(true);
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Sessão expirada.');

      const res = await fetch('/api/admin/news/sync', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) throw new Error('Falha ao atualizar notícias no servidor.');

      const data = (await res.json()) as {
        items: NewsArticleItem[];
        lastSyncedAt: string | null;
        nextSyncAt: string | null;
      };

      if (data.items.length > 0) {
        const batch = writeBatch(db);
        for (const item of data.items) {
          batch.set(doc(db, 'news', item.urlHash), {
            title: item.title.slice(0, 240),
            summary: item.summary.slice(0, 600),
            sourceName: item.sourceName,
            sourceUrl: item.sourceUrl.slice(0, 600),
            ...(item.imageUrl ? { imageUrl: item.imageUrl.slice(0, 600) } : {}),
            category: item.category.slice(0, 80),
            publishedAt: item.publishedAt.slice(0, 40),
            urlHash: item.urlHash,
            fetchedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }

      onNewsUpdatedFromServer(data.items, data.lastSyncedAt, data.nextSyncAt);
      await recordSyncLog(
        'news',
        data.items.length > 0 ? 'success' : 'error',
        `Atualização manual de notícias concluída com ${data.items.length} matérias.`,
        data.items.length
      );
      setBannerMessage({
        type: 'success',
        text: `NEXUS NEWS atualizado com ${data.items.length} matérias verificadas de G1 e CNN Brasil.`,
      });
      await loadAdminResources();
    } catch (err) {
      setBannerMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro ao sincronizar notícias.',
      });
    } finally {
      setSyncingNews(false);
    }
  };

  const handleDeleteNews = async (urlHash: string) => {
    try {
      await deleteDoc(doc(db, 'news', urlHash));
      await onRefreshAllData();
      setBannerMessage({ type: 'success', text: 'Notícia removida do banco de dados.' });
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `news/${urlHash}`);
    }
  };

  const handleCreateCategory = async (
    nameOverride?: string,
    descOverride?: string
  ) => {
    const name = (nameOverride ?? newCategoryName).trim().toUpperCase();
    const desc = (descOverride ?? newCategoryDesc).trim();
    const slug = slugifyCategory(name);
    if (!name || slug.length < 2) {
      setBannerMessage({ type: 'error', text: 'Informe um nome de categoria válido.' });
      return;
    }

    try {
      await setDoc(doc(db, 'categories', slug), {
        slug,
        name: name.slice(0, 80),
        description: desc.slice(0, 240),
        isDefault: false,
        order: categories.length + 1,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      if (!nameOverride) {
        setNewCategoryName('');
        setNewCategoryDesc('');
      } else {
        setSuggestedCategories((prev) => prev.filter((c) => c.slug !== slug));
      }
      await onRefreshAllData();
      setBannerMessage({ type: 'success', text: `Categoria "${name}" adicionada.` });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `categories/${slug}`);
    }
  };

  const handleDeleteCategory = async (slug: string) => {
    try {
      await deleteDoc(doc(db, 'categories', slug));
      await onRefreshAllData();
      setBannerMessage({ type: 'success', text: 'Categoria removida.' });
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `categories/${slug}`);
    }
  };

  const handleToggleVideoCategory = async (video: VideoItem, categoryName: string) => {
    const exists = video.categories.includes(categoryName);
    const updatedCats = exists
      ? video.categories.filter((c) => c !== categoryName)
      : [...video.categories, categoryName];

    try {
      await updateDoc(doc(db, 'videos', video.youtubeId), {
        categories: updatedCats.slice(0, 15),
        manualOverride: true,
        updatedAt: serverTimestamp(),
      });
      await onRefreshAllData();
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `videos/${video.youtubeId}`);
    }
  };

  const handleRunAIRecategorization = async () => {
    if (videos.length === 0) {
      setBannerMessage({
        type: 'error',
        text: 'Sincronize vídeos do YouTube antes de executar a categorização com IA.',
      });
      return;
    }
    setRunningAI(true);
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Sessão expirada.');

      const res = await fetch('/api/admin/ai/recategorize', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          videos: videos.map((v) => ({
            youtubeId: v.youtubeId,
            title: v.title,
            description: v.description,
          })),
          categories: categories.map((c) => c.name),
        }),
      });

      const data = (await res.json()) as {
        assignments: Record<string, string[]>;
        suggestedNewCategories: Array<{ name: string; slug: string; description: string }>;
      };

      const batch = writeBatch(db);
      for (const v of videos) {
        const nextCats = data.assignments[v.youtubeId];
        if (nextCats && nextCats.length > 0 && !v.manualOverride) {
          batch.update(doc(db, 'videos', v.youtubeId), {
            categories: nextCats,
            aiClassified: true,
            updatedAt: serverTimestamp(),
          });
        }
      }
      await batch.commit();
      setSuggestedCategories(data.suggestedNewCategories || []);
      await recordSyncLog(
        'ai',
        'success',
        `Classificação por IA aplicada em ${videos.length} vídeos.`,
        videos.length
      );
      await Promise.all([onRefreshAllData(), loadAdminResources()]);
      setBannerMessage({
        type: 'success',
        text: 'Vídeos classificados automaticamente pela inteligência artificial.',
      });
    } catch (err) {
      setBannerMessage({
        type: 'error',
        text: err instanceof Error ? err.message : 'Erro na classificação por IA.',
      });
    } finally {
      setRunningAI(false);
    }
  };

  const handleToggleUserAdmin = async (target: UserProfile) => {
    if (target.email.toLowerCase() === 'nexusfitnessbr@gmail.com') {
      setBannerMessage({
        type: 'error',
        text: 'O administrador principal não pode ser rebaixado.',
      });
      return;
    }
    const nextRole = target.role === 'admin' ? 'member' : 'admin';
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', target.uid), {
        role: nextRole,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'publicProfiles', target.uid), {
        role: nextRole,
        updatedAt: serverTimestamp(),
      });
      if (nextRole === 'admin') {
        batch.set(doc(db, 'admins', target.uid), {
          uid: target.uid,
          email: target.email,
          grantedBy: user?.uid || 'admin',
          createdAt: serverTimestamp(),
        });
      } else {
        batch.delete(doc(db, 'admins', target.uid));
      }
      await batch.commit();
      await loadAdminResources();
      setBannerMessage({
        type: 'success',
        text: `Permissão de ${target.displayName} alterada para ${nextRole}.`,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${target.uid}`);
    }
  };

  const handleToggleUserBan = async (target: UserProfile) => {
    const nextBanned = !target.banned;
    try {
      const batch = writeBatch(db);
      batch.update(doc(db, 'users', target.uid), {
        banned: nextBanned,
        updatedAt: serverTimestamp(),
      });
      batch.update(doc(db, 'publicProfiles', target.uid), {
        banned: nextBanned,
        updatedAt: serverTimestamp(),
      });
      await batch.commit();
      await loadAdminResources();
      setBannerMessage({
        type: 'success',
        text: nextBanned
          ? `${target.displayName} foi suspenso do chat.`
          : `${target.displayName} teve o acesso restaurado.`,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `users/${target.uid}`);
    }
  };

  const handleDeleteChatMsg = async (msgId: string) => {
    try {
      await deleteDoc(doc(db, 'chatMessages', msgId));
      setChatMessages((prev) => prev.filter((m) => m.id !== msgId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `chatMessages/${msgId}`);
    }
  };

  const handleDeleteOfficialPost = async (post: OfficialPostItem) => {
    try {
      if (post.storagePaths.length > 0) {
        const token = await getIdToken();
        if (token) {
          await fetch('/api/admin/official-posts/delete-media', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ storagePaths: post.storagePaths }),
          });
        }
      }
      await deleteDoc(doc(db, 'officialPosts', post.id));
      await recordSyncLog(
        'official_channel',
        'success',
        `Publicação oficial "${post.title}" excluída do Canal Oficial.`,
        post.storagePaths.length
      );
      setBannerMessage({
        type: 'success',
        text: 'Publicação oficial e imagens associadas removidas.',
      });
      await loadAdminResources();
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `officialPosts/${post.id}`);
    }
  };

  const tabs: Array<{ id: AdminTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'overview', label: 'Visão Geral & Logs', icon: Activity },
    { id: 'official', label: 'Canal Oficial', icon: Megaphone },
    { id: 'youtube', label: 'YouTube & Vídeos', icon: Youtube },
    { id: 'categories', label: 'Categorias & IA', icon: Sparkles },
    { id: 'news', label: 'NEXUS NEWS', icon: Newspaper },
    { id: 'chat', label: 'Moderação Chat', icon: MessageSquare },
    { id: 'users', label: 'Usuários & Permissões', icon: Users },
  ];

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-6 sm:py-8 sm:px-6 lg:px-8 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-5">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-sky-400">
            Administração Central · NEXUSFIT
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-bold uppercase text-white mt-1">
            Painel Administrativo
          </h1>
        </div>
        <button
          type="button"
          onClick={() => void loadAdminResources()}
          className="inline-flex items-center gap-2 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:border-sky-400/50"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Recarregar Dados</span>
        </button>
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-nowrap overflow-x-auto no-scrollbar sm:flex-wrap gap-2 border-b border-slate-800/80 pb-4">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`shrink-0 whitespace-nowrap inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold border transition-colors ${
                active
                  ? 'bg-sky-500 text-slate-950 border-sky-400'
                  : 'border-slate-800 bg-slate-900/70 text-slate-300 hover:text-white'
              }`}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {bannerMessage && (
        <div
          role={bannerMessage.type === 'error' ? 'alert' : 'status'}
          className={`flex items-center gap-2.5 rounded-xl border p-4 text-sm ${
            bannerMessage.type === 'error'
              ? 'border-red-500/40 bg-red-950/35 text-red-200'
              : 'border-emerald-500/40 bg-emerald-950/35 text-emerald-200'
          }`}
        >
          {bannerMessage.type === 'error' ? (
            <AlertTriangle className="h-4 w-4 text-red-400 shrink-0" />
          ) : (
            <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
          )}
          <span>{bannerMessage.text}</span>
        </div>
      )}

      {/* TAB 1: Overview & Logs */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="nexus-glass-subtle rounded-xl p-5 space-y-2">
              <p className="text-xs text-slate-400">Inteligência Artificial (Gemini)</p>
              <p className="text-lg font-semibold text-white">
                {serverStatus?.geminiConfigured ? 'Operacional' : 'Aguardando GEMINI_API_KEY'}
              </p>
              <p className="text-xs text-slate-400">
                Categorização de vídeos e curadoria NEXUS NEWS
              </p>
            </div>

            <div className="nexus-glass-subtle rounded-xl p-5 space-y-2">
              <p className="text-xs text-slate-400">YouTube Data API v3</p>
              <p className="text-lg font-semibold text-white">
                {serverStatus?.youtubeConfigured
                  ? `Conectado (${videos.length} vídeos)`
                  : 'Pendente de YOUTUBE_API_KEY'}
              </p>
              <p className="text-xs text-slate-400">
                Configure YOUTUBE_API_KEY no servidor para buscar vídeos reais.
              </p>
            </div>

            <div className="nexus-glass-subtle rounded-xl p-5 space-y-2">
              <p className="text-xs text-slate-400">Rotina NEXUS NEWS (6h)</p>
              <p className="text-lg font-semibold text-white">
                {news.length} notícias ativas
              </p>
              <p className="text-xs text-slate-400 font-mono-tabular">
                {serverStatus?.lastNewsSyncAt
                  ? `Último sync: ${formatPortugueseDate(serverStatus.lastNewsSyncAt)}`
                  : 'Aguardando primeiro ciclo'}
              </p>
            </div>

            <div className="nexus-glass-subtle rounded-xl p-5 space-y-2">
              <p className="text-xs text-slate-400">Bucket Canal Oficial</p>
              <p className="text-lg font-semibold text-white">
                {serverStatus?.storage?.supabaseConfigured
                  ? 'Supabase Storage'
                  : 'Bucket Local Isolado'}
              </p>
              <p className="text-xs text-slate-400">
                {serverStatus?.storage?.bucket || 'nexusfit-community-posts'} · {officialPosts.length} posts
              </p>
            </div>
          </div>

          <div className="nexus-glass rounded-xl p-5 space-y-4">
            <h2 className="text-base font-semibold text-white">
              Histórico de Atualizações e Diagnóstico de Integrações
            </h2>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[540px] text-left text-xs">
                <thead className="border-b border-slate-800 text-slate-400">
                  <tr>
                    <th className="py-2.5 pr-4">Tipo</th>
                    <th className="py-2.5 pr-4">Status</th>
                    <th className="py-2.5 pr-4">Itens</th>
                    <th className="py-2.5 pr-4">Mensagem</th>
                    <th className="py-2.5">Data</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60">
                  {[
                    ...(serverStatus?.history.map((h, i) => ({
                      id: `srv-${i}`,
                      type: h.type,
                      status: h.status,
                      itemCount: h.itemCount,
                      message: h.message,
                      dateStr: formatPortugueseDate(h.createdAt),
                    })) ?? []),
                    ...syncLogs.map((l) => ({
                      id: l.id,
                      type: l.type,
                      status: l.status,
                      itemCount: l.itemCount,
                      message: l.message,
                      dateStr: formatPortugueseDate(new Date(l.createdAtMs).toISOString()),
                    })),
                  ]
                    .slice(0, 20)
                    .map((row) => (
                      <tr key={row.id} className="hover:bg-slate-900/40">
                        <td className="py-2.5 pr-4 font-semibold uppercase text-sky-400">
                          {row.type}
                        </td>
                        <td className="py-2.5 pr-4">
                          <span
                            className={
                              row.status === 'success' ? 'text-emerald-400' : 'text-red-400'
                            }
                          >
                            {row.status === 'success' ? 'Sucesso' : 'Erro'}
                          </span>
                        </td>
                        <td className="py-2.5 pr-4 font-mono-tabular text-slate-300">
                          {row.itemCount}
                        </td>
                        <td className="py-2.5 pr-4 text-slate-200">{row.message}</td>
                        <td className="py-2.5 font-mono-tabular text-slate-400">
                          {row.dateStr}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Canal Oficial NEXUSFIT */}
      {activeTab === 'official' && (
        <div className="space-y-6">
          <div className="nexus-glass rounded-xl p-6 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-white">
                Canal Oficial NEXUSFIT ({officialPosts.length} publicações)
              </h2>
              <p className="text-xs text-slate-400">
                Armazenamento independente isolado no bucket{' '}
                <strong className="text-sky-300">
                  {serverStatus?.storage?.bucket || 'nexusfit-community-posts'}
                </strong>{' '}
                ({serverStatus?.storage?.supabaseConfigured
                  ? 'Supabase Storage conectado'
                  : 'Modo local ativo — defina SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY para usar Supabase Storage na nuvem'}).
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setEditingOfficialPost(null);
                setOfficialModalOpen(true);
              }}
              className="inline-flex items-center gap-2 rounded-lg bg-sky-500 px-4 py-2.5 text-xs font-bold text-slate-950 hover:bg-sky-400"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Nova Publicação Oficial</span>
            </button>
          </div>

          <div className="nexus-glass-subtle rounded-xl p-4 flex items-center gap-3 text-xs text-slate-300">
            <HardDrive className="h-4 w-4 text-sky-400 shrink-0" aria-hidden="true" />
            <span>
              Política de mídia: imagens JPEG, PNG, WebP e GIF (máx. 5 MB / 6 fotos por post) são validadas por assinatura binária e removidas automaticamente ao excluir a publicação. Totalmente isolado da API Meta Muse.
            </span>
          </div>

          <div className="nexus-glass rounded-xl divide-y divide-slate-800/70">
            {officialPosts.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-400">
                Nenhuma publicação oficial criada até o momento.
              </div>
            ) : (
              officialPosts.map((post) => (
                <div
                  key={post.id}
                  className="flex flex-wrap items-start justify-between gap-4 p-5"
                >
                  <div className="space-y-1.5 min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                      <span className="font-semibold text-sky-400">{post.tag}</span>
                      <span>·</span>
                      <span className="font-mono-tabular">
                        {new Date(post.createdAtMs).toLocaleString('pt-BR')}
                      </span>
                      <span>·</span>
                      <span>{post.imageUrls.length} foto(s)</span>
                    </div>
                    <p className="text-sm font-semibold text-white">{post.title}</p>
                    <p className="text-xs text-slate-300 line-clamp-2">{post.content}</p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingOfficialPost(post);
                        setOfficialModalOpen(true);
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-medium text-slate-200 hover:border-sky-400"
                    >
                      <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Editar</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDeleteOfficialPost(post)}
                      className="inline-flex items-center gap-1 rounded-lg border border-red-500/35 bg-red-950/30 px-3 py-1.5 text-xs font-medium text-red-300 hover:bg-red-500/20"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Excluir</span>
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 2: YouTube & Videos */}
      {activeTab === 'youtube' && (
        <div className="space-y-6">
          <form
            onSubmit={(e) => void handleSaveAndSyncYoutube(e)}
            className="nexus-glass rounded-xl p-6 space-y-4"
          >
            <h2 className="text-base font-semibold text-white">
              Configuração do Canal do YouTube
            </h2>
            <p className="text-xs text-slate-400">
              Informe o ID do canal (ex: UC...) ou @handle. A busca utiliza cache de 30 minutos para preservar sua cota da YouTube Data API v3.
            </p>
            <div className="flex flex-col sm:flex-row gap-3">
              <label htmlFor="admin-yt-channel" className="sr-only">
                ID ou handle do canal do YouTube
              </label>
              <input
                id="admin-yt-channel"
                type="text"
                value={channelInput}
                onChange={(e) => setChannelInput(e.target.value)}
                placeholder="Ex: @NomeDoCanal ou UCxxxxxxxxxxxxxxxxxxxxxx"
                className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-sky-400 focus:outline-none"
              />
              <button
                type="submit"
                disabled={syncingYoutube}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-sky-500 px-5 py-2.5 text-xs font-bold text-slate-950 hover:bg-sky-400 disabled:opacity-60"
              >
                <Save className="h-4 w-4" aria-hidden="true" />
                <span>{syncingYoutube ? 'Sincronizando...' : 'Salvar e Sincronizar'}</span>
              </button>
            </div>
          </form>

          <div className="nexus-glass rounded-xl p-6 space-y-4">
            <h3 className="text-base font-semibold text-white">
              Vídeos Sincronizados e Correção Manual de Categorias ({videos.length})
            </h3>
            {videos.length === 0 ? (
              <p className="text-sm text-slate-400">
                Nenhum vídeo sincronizado no momento.
              </p>
            ) : (
              <div className="space-y-4">
                {videos.map((video) => (
                  <div
                    key={video.youtubeId}
                    className="rounded-xl border border-slate-800 bg-slate-900/50 p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-sm font-semibold text-white">{video.title}</p>
                      <span className="text-xs text-slate-400">
                        {video.manualOverride ? 'Ajustado manualmente' : 'Classificado via IA'}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {categories.map((cat) => {
                        const active = video.categories.includes(cat.name);
                        return (
                          <button
                            key={`${video.youtubeId}-${cat.slug}`}
                            type="button"
                            onClick={() => void handleToggleVideoCategory(video, cat.name)}
                            className={`rounded-md px-2.5 py-1 text-[11px] font-medium border transition-colors ${
                              active
                                ? 'bg-sky-500 text-slate-950 border-sky-400'
                                : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-white'
                            }`}
                          >
                            {cat.name}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: Categories & AI */}
      {activeTab === 'categories' && (
        <div className="space-y-6">
          <div className="nexus-glass rounded-xl p-6 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-white">
                Classificação Automática com Inteligência Artificial
              </h2>
              <p className="text-xs text-slate-400 mt-1">
                Analisa títulos e descrições dos vídeos para atribuir múltiplas categorias e sugerir novos temas recorrentes.
              </p>
            </div>
            <button
              type="button"
              disabled={runningAI}
              onClick={() => void handleRunAIRecategorization()}
              className="inline-flex items-center gap-2 rounded-lg bg-sky-500 px-4 py-2.5 text-xs font-bold text-slate-950 hover:bg-sky-400 disabled:opacity-60"
            >
              <Sparkles className="h-4 w-4" aria-hidden="true" />
              <span>{runningAI ? 'Classificando...' : 'Reclassificar Vídeos com IA'}</span>
            </button>
          </div>

          {suggestedCategories.length > 0 && (
            <div className="nexus-glass rounded-xl p-5 space-y-3 border border-sky-400/35">
              <h3 className="text-sm font-semibold text-sky-300">
                Novas Categorias Sugeridas pela IA
              </h3>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {suggestedCategories.map((sug) => (
                  <div
                    key={sug.slug}
                    className="flex items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-900/70 p-3"
                  >
                    <div>
                      <p className="text-xs font-bold text-white">{sug.name}</p>
                      <p className="text-xs text-slate-400">{sug.description}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleCreateCategory(sug.name, sug.description)}
                      className="shrink-0 rounded-md bg-sky-500 px-3 py-1.5 text-xs font-bold text-slate-950"
                    >
                      Adicionar
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="nexus-glass rounded-xl p-6 space-y-4">
            <h3 className="text-base font-semibold text-white">Adicionar Categoria</h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <input
                type="text"
                value={newCategoryName}
                onChange={(e) => setNewCategoryName(e.target.value)}
                placeholder="Nome (ex: BIOMECÂNICA AVANÇADA)"
                className="rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-sm text-white placeholder-slate-500"
              />
              <input
                type="text"
                value={newCategoryDesc}
                onChange={(e) => setNewCategoryDesc(e.target.value)}
                placeholder="Descrição curta da categoria"
                className="rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2 text-sm text-white placeholder-slate-500"
              />
              <button
                type="button"
                onClick={() => void handleCreateCategory()}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-sky-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-sky-400"
              >
                <FolderPlus className="h-4 w-4" aria-hidden="true" />
                <span>Criar Categoria</span>
              </button>
            </div>

            <div className="divide-y divide-slate-800/70 pt-2">
              {categories.map((cat) => (
                <div
                  key={cat.id}
                  className="flex items-center justify-between gap-4 py-3 text-sm"
                >
                  <div>
                    <p className="font-semibold text-white">{cat.name}</p>
                    {cat.description && (
                      <p className="text-xs text-slate-400">{cat.description}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDeleteCategory(cat.slug)}
                    aria-label={`Remover categoria ${cat.name}`}
                    className="rounded-lg p-2 text-slate-400 hover:bg-red-500/15 hover:text-red-400"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: NEXUS NEWS */}
      {activeTab === 'news' && (
        <div className="space-y-6">
          <div className="nexus-glass rounded-xl p-6 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-white">
                Gerenciamento do NEXUS NEWS ({news.length} matérias)
              </h2>
              <p className="text-xs text-slate-400 mt-1">
                Consulta G1 e CNN Brasil, elimina duplicidades e atualiza o banco de dados.
              </p>
            </div>
            <button
              type="button"
              disabled={syncingNews}
              onClick={() => void handleManualNewsSync()}
              className="inline-flex items-center gap-2 rounded-lg bg-sky-500 px-4 py-2.5 text-xs font-bold text-slate-950 hover:bg-sky-400 disabled:opacity-60"
            >
              <RefreshCw
                className={`h-4 w-4 ${syncingNews ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>{syncingNews ? 'Atualizando...' : 'Atualizar Notícias Agora'}</span>
            </button>
          </div>

          <div className="nexus-glass rounded-xl divide-y divide-slate-800/70">
            {news.map((item) => (
              <div
                key={item.urlHash}
                className="flex items-start justify-between gap-4 p-4"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 text-xs text-slate-400">
                    <span className="font-semibold text-sky-400">{item.sourceName}</span>
                    <span>·</span>
                    <span>{item.category}</span>
                    <span>·</span>
                    <span className="font-mono-tabular">
                      {formatPortugueseDate(item.publishedAt)}
                    </span>
                  </div>
                  <p className="text-sm font-semibold text-white">{item.title}</p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleDeleteNews(item.urlHash)}
                  aria-label={`Excluir notícia ${item.title}`}
                  className="shrink-0 rounded-lg p-2 text-slate-400 hover:bg-red-500/15 hover:text-red-400"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* TAB 5: Chat Moderation */}
      {activeTab === 'chat' && (
        <div className="nexus-glass rounded-xl p-6 space-y-4">
          <h2 className="text-base font-semibold text-white">
            Moderação de Mensagens do Chat ({chatMessages.length})
          </h2>
          {chatMessages.length === 0 ? (
            <p className="text-sm text-slate-400">Nenhuma mensagem registrada no chat.</p>
          ) : (
            <div className="divide-y divide-slate-800/70">
              {chatMessages.map((msg) => (
                <div
                  key={msg.id}
                  className="flex items-start justify-between gap-4 py-3"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-semibold text-white">{msg.authorName}</span>
                      <span className="text-slate-500 font-mono-tabular">
                        {new Date(msg.createdAtMs).toLocaleString('pt-BR')}
                      </span>
                    </div>
                    <p className="text-sm text-slate-300 break-words">{msg.text}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleDeleteChatMsg(msg.id)}
                    aria-label={`Remover mensagem de ${msg.authorName}`}
                    className="shrink-0 rounded-lg p-2 text-slate-400 hover:bg-red-500/15 hover:text-red-400"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 6: Users & Permissions */}
      {activeTab === 'users' && (
        <div className="nexus-glass rounded-xl p-6 space-y-4">
          <h2 className="text-base font-semibold text-white">
            Usuários Cadastrados e Permissões ({usersList.length})
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[580px] text-left text-xs">
              <thead className="border-b border-slate-800 text-slate-400">
                <tr>
                  <th className="py-2.5 pr-4">Nome</th>
                  <th className="py-2.5 pr-4">E-mail</th>
                  <th className="py-2.5 pr-4">Função</th>
                  <th className="py-2.5 pr-4">Status</th>
                  <th className="py-2.5 text-right">Ações</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {usersList.map((u) => (
                  <tr key={u.uid} className="hover:bg-slate-900/40">
                    <td className="py-3 pr-4 font-medium text-white">{u.displayName}</td>
                    <td className="py-3 pr-4 text-slate-300">{u.email}</td>
                    <td className="py-3 pr-4 font-semibold uppercase text-sky-400">
                      {u.role}
                    </td>
                    <td className="py-3 pr-4">
                      <span className={u.banned ? 'text-red-400' : 'text-emerald-400'}>
                        {u.banned ? 'Suspenso' : 'Ativo'}
                      </span>
                    </td>
                    <td className="py-3 text-right space-x-2 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => void handleToggleUserAdmin(u)}
                        className="rounded-md border border-slate-700 px-2.5 py-1 text-slate-200 hover:border-sky-400"
                      >
                        {u.role === 'admin' ? 'Remover Admin' : 'Tornar Admin'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleToggleUserBan(u)}
                        className={`rounded-md border px-2.5 py-1 ${
                          u.banned
                            ? 'border-emerald-500/40 text-emerald-300'
                            : 'border-red-500/40 text-red-300'
                        }`}
                      >
                        {u.banned ? 'Reativar' : 'Suspender'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      <OfficialPostEditorModal
        isOpen={officialModalOpen}
        editingPost={editingOfficialPost}
        onClose={() => {
          setOfficialModalOpen(false);
          setEditingOfficialPost(null);
        }}
        onSaved={async (_postId, isEdit) => {
          await recordSyncLog(
            'official_channel',
            'success',
            isEdit
              ? 'Publicação oficial atualizada no Canal Oficial NEXUSFIT.'
              : 'Nova publicação publicada no Canal Oficial NEXUSFIT.',
            1
          );
          setBannerMessage({
            type: 'success',
            text: isEdit
              ? 'Publicação oficial atualizada com sucesso.'
              : 'Publicação oficial publicada no Canal Oficial NEXUSFIT.',
          });
          await loadAdminResources();
        }}
      />
    </div>
  );
}
