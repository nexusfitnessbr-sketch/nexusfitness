import {
  AlertTriangle,
  Apple,
  ArrowRight,
  Bell,
  Camera,
  CheckCheck,
  CheckCircle2,
  CreditCard,
  Crown,
  Dumbbell,
  ExternalLink,
  Layers,
  Lock,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
  Upload,
  User as UserIcon,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useNotifications } from '../hooks/useNotifications';
import type {
  CentralAreaKey,
  NexusRoute,
  PlatformNotificationItem,
  ProfileOverviewResponse,
  UserAccessStatus,
  UserCategoryAccessItem,
  UserPlanPaymentItem,
} from '../types/nexus';
import {
  CENTRAL_AREA_LABELS,
  evaluateVipStatus,
  formatCurrencyBRL,
  formatPtBrDateTimeFull,
  MAX_OFFICIAL_IMAGE_BYTES,
  resolveSafeFullName,
} from '../utils/nexusLogic';

interface UserProfilePageProps {
  onNavigate: (route: NexusRoute) => void;
  onOpenAuth: () => void;
}

const ALLOWED_IMAGE_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

function formatPtBrDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(new Date(ms));
}

function areaIcon(area: CentralAreaKey) {
  if (area === 'treinamento') return Dumbbell;
  if (area === 'nutricao') return Apple;
  return TrendingUp;
}

function statusBadgeStyle(status: UserAccessStatus): string {
  switch (status) {
    case 'VIP':
      return 'border-amber-400/45 bg-amber-400/10 text-amber-200';
    case 'Ativo':
      return 'border-emerald-400/40 bg-emerald-500/10 text-emerald-300';
    case 'Pendente':
      return 'border-sky-400/40 bg-sky-500/10 text-sky-300';
    case 'Expirado':
    default:
      return 'border-rose-400/35 bg-rose-500/10 text-rose-300';
  }
}

export function UserProfilePage({ onNavigate, onOpenAuth }: UserProfilePageProps) {
  const {
    user,
    profile,
    authReady,
    isAdmin,
    isVip: contextIsVip,
    vipAccess,
    getIdToken,
    updateProfileAvatar,
  } = useAuth();

  const {
    notifications,
    unreadCount,
    expiredCategories,
    loading: loadingNotifications,
    refresh: refreshNotifications,
    markAsRead,
    markAllAsRead,
  } = useNotifications();
  const [notifFilter, setNotifFilter] = useState<'all' | 'unread' | 'general' | 'category'>('all');

  const [overview, setOverview] = useState<ProfileOverviewResponse | null>(null);
  const [loadingOverview, setLoadingOverview] = useState(true);
  const [syncError, setSyncError] = useState<string | null>(null);

  const [editingPhoto, setEditingPhoto] = useState(false);
  const [selectedFile, setSelectedFile] = useState<{
    fileName: string;
    base64Data: string;
    previewUrl: string;
  } | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [photoSuccess, setPhotoSuccess] = useState<string | null>(null);
  const [savingPhoto, setSavingPhoto] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const fetchOverview = useCallback(
    async (silent = false) => {
      if (!user) {
        setOverview(null);
        setLoadingOverview(false);
        return;
      }
      if (!silent) {
        setLoadingOverview(true);
      }
      setSyncError(null);
      try {
        const token = await getIdToken();
        if (!token) {
          setLoadingOverview(false);
          return;
        }
        const resp = await fetch('/api/profile/overview', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const contentType = resp.headers.get('content-type') || '';
        if (!resp.ok || !contentType.includes('application/json')) {
          throw new Error('Não foi possível sincronizar seus planos e categorias no momento.');
        }
        const data = (await resp.json()) as ProfileOverviewResponse;
        setOverview(data);
      } catch (err) {
        setSyncError(
          err instanceof Error
            ? err.message
            : 'Não foi possível carregar os dados da sua conta.'
        );
      } finally {
        setLoadingOverview(false);
      }
    },
    [getIdToken, user]
  );

  useEffect(() => {
    if (!authReady) return;
    void fetchOverview();
  }, [authReady, fetchOverview, vipAccess?.active, vipAccess?.expiresAt, vipAccess?.updatedAtMs]);

  // Atualiza automaticamente quando a janela volta para foco (pós-checkout ou alteração admin)
  useEffect(() => {
    if (!user) return;
    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        void fetchOverview(true);
      }
    };
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    return () => {
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [fetchOverview, user]);

  // Enquanto houver pagamento pendente, verifica atualização automática
  const hasPendingPayment = useMemo(
    () =>
      Boolean(
        overview?.plansAndPayments.some((item) => item.accessStatus === 'Pendente')
      ),
    [overview?.plansAndPayments]
  );

  useEffect(() => {
    if (!user || !hasPendingPayment) return;
    const timer = window.setInterval(() => {
      void fetchOverview(true);
    }, 10000);
    return () => window.clearInterval(timer);
  }, [fetchOverview, hasPendingPayment, user]);

  const effectiveVipEval = useMemo(() => {
    if (vipAccess) {
      return evaluateVipStatus(vipAccess);
    }
    if (overview?.vipRecord) {
      return evaluateVipStatus(overview.vipRecord);
    }
    return {
      isVip: Boolean(overview?.isVip || contextIsVip),
      status: overview?.vipStatus || (contextIsVip ? 'VIP' : 'Inativo'),
      expiresAt: overview?.vipRecord?.expiresAt ?? null,
      coveredAreas: [],
    };
  }, [contextIsVip, overview?.isVip, overview?.vipRecord, overview?.vipStatus, vipAccess]);

  const showVipBadge = effectiveVipEval.isVip;

  const displayName =
    profile?.displayName || user?.displayName || user?.email?.split('@')[0] || 'Membro NEXUSFIT';
  const email = profile?.email || user?.email || '';
  const currentAvatar = profile?.photoURL || user?.photoURL || '';
  const roleLabel = isAdmin ? 'Administrador' : 'Membro da Comunidade';

  const categories: UserCategoryAccessItem[] = overview?.categories ?? [];
  const plansAndPayments: UserPlanPaymentItem[] = overview?.plansAndPayments ?? [];

  const filteredNotifications = useMemo(() => {
    return notifications.filter((item) => {
      if (notifFilter === 'unread') return !item.read;
      if (notifFilter === 'general') return item.scope === 'general';
      if (notifFilter === 'category') {
        return item.scope === 'category' || item.scope === 'private';
      }
      return true;
    });
  }, [notifFilter, notifications]);

  const handleOpenNotificationLink = async (item: PlatformNotificationItem) => {
    if (!item.read) {
      await markAsRead(item.id);
    }
    if (item.linkRoute) {
      onNavigate(item.linkRoute);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setPhotoError(null);
    setPhotoSuccess(null);
    const file = e.target.files?.[0];
    if (!file) return;

    if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
      setPhotoError('Formato não permitido. Escolha uma imagem JPEG, PNG, WebP ou GIF.');
      return;
    }
    if (file.size > MAX_OFFICIAL_IMAGE_BYTES) {
      setPhotoError('A imagem excede o limite de 5 MB. Escolha um arquivo menor.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (!result) {
        setPhotoError('Não foi possível ler a imagem selecionada.');
        return;
      }
      setSelectedFile({
        fileName: file.name,
        base64Data: result,
        previewUrl: result,
      });
    };
    reader.onerror = () => {
      setPhotoError('Erro ao carregar pré-visualização da imagem.');
    };
    reader.readAsDataURL(file);
  };

  const handleSaveAvatar = async () => {
    if (!selectedFile) return;
    setSavingPhoto(true);
    setPhotoError(null);
    setPhotoSuccess(null);

    try {
      const token = await getIdToken();
      if (!token) {
        throw new Error('Sessão expirada. Entre novamente para salvar sua foto.');
      }
      const uploadResp = await fetch('/api/profile/avatar', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          fileName: selectedFile.fileName,
          base64Data: selectedFile.base64Data,
        }),
      });
      const uploadData = (await uploadResp.json().catch(() => ({}))) as {
        photoUrl?: string;
        error?: string;
      };
      if (!uploadResp.ok || !uploadData.photoUrl) {
        throw new Error(uploadData.error || 'Erro ao enviar foto de perfil.');
      }

      await updateProfileAvatar(uploadData.photoUrl);
      setSelectedFile(null);
      setEditingPhoto(false);
      setPhotoSuccess('Foto de perfil atualizada com sucesso.');
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    } catch (err) {
      setPhotoError(
        err instanceof Error ? err.message : 'Não foi possível salvar a nova foto de perfil.'
      );
    } finally {
      setSavingPhoto(false);
    }
  };

  const cancelPhotoEdit = () => {
    setEditingPhoto(false);
    setSelectedFile(null);
    setPhotoError(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  if (!authReady) {
    return (
      <div className="mx-auto max-w-[1120px] px-4 py-12 sm:px-6 lg:px-8">
        <div className="nexus-glass rounded-2xl p-8 animate-pulse space-y-4">
          <div className="h-8 w-56 rounded bg-slate-800" />
          <div className="h-24 w-full rounded bg-slate-900" />
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="mx-auto max-w-2xl px-4 py-16 sm:px-6">
        <div className="nexus-glass rounded-2xl p-8 text-center space-y-5">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-sky-400/30 bg-sky-500/10 text-sky-300">
            <UserIcon className="h-7 w-7" aria-hidden="true" />
          </div>
          <div className="space-y-2">
            <h1 className="font-display text-2xl sm:text-3xl font-bold uppercase tracking-wide text-white">
              Painel do Usuário
            </h1>
            <p className="text-sm text-slate-300 max-w-md mx-auto">
              Acesse sua conta para editar sua foto de perfil, consultar suas categorias contratadas e acompanhar seus planos e pagamentos.
            </p>
          </div>
          <div className="flex flex-wrap justify-center gap-3 pt-1">
            <button
              type="button"
              onClick={onOpenAuth}
              className="rounded-lg bg-sky-500 px-6 py-2.5 text-sm font-bold text-slate-950 hover:bg-sky-400 transition-colors"
            >
              Entrar / Cadastrar
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/central-fitness')}
              className="rounded-lg border border-slate-700 bg-slate-900/70 px-5 py-2.5 text-sm font-semibold text-slate-200 hover:border-sky-400/50 transition-colors"
            >
              Conhecer a Central Fitness
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1180px] px-4 py-8 sm:py-10 sm:px-6 lg:px-8 space-y-8">
      {/* Cabeçalho da conta + Edição de foto */}
      <section className="nexus-glass rounded-2xl p-5 sm:p-7 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-5">
          <div className="flex items-center gap-4 min-w-0">
            <div className="relative shrink-0">
              {currentAvatar ? (
                <img
                  src={currentAvatar}
                  alt={`Foto de perfil de ${displayName}`}
                  referrerPolicy="no-referrer"
                  className="h-16 w-16 sm:h-20 sm:w-20 rounded-full object-cover ring-2 ring-sky-400/40"
                />
              ) : (
                <div className="flex h-16 w-16 sm:h-20 sm:w-20 items-center justify-center rounded-full border border-sky-400/30 bg-slate-900 text-sky-300">
                  <UserIcon className="h-8 w-8" aria-hidden="true" />
                </div>
              )}
            </div>

            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-wide text-white truncate">
                  {displayName}
                </h1>
                {showVipBadge && (
                  <span
                    aria-label="Usuário VIP"
                    className="inline-flex items-center gap-1 rounded-md border border-amber-400/45 bg-amber-400/12 px-2 py-0.5 text-[11px] font-bold tracking-wider uppercase text-amber-200"
                  >
                    <Crown className="h-3 w-3 text-amber-300" aria-hidden="true" />
                    <span>VIP</span>
                  </span>
                )}
              </div>
              <p className="text-sm text-slate-300 truncate">{email}</p>
              <div className="flex flex-wrap items-center gap-3 pt-0.5 text-xs text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
                  <span>{roleLabel}</span>
                </span>
                {showVipBadge && (
                  <span className="text-amber-200/80">
                    {effectiveVipEval.expiresAt
                      ? `VIP válido até ${formatPtBrDateTime(effectiveVipEval.expiresAt)}`
                      : 'VIP ativo sem data de expiração'}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <a
              href="#notificacoes"
              onClick={(e) => {
                e.preventDefault();
                document.getElementById('notificacoes')?.scrollIntoView({ behavior: 'smooth' });
              }}
              className="relative inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900/70 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:border-sky-400/50 transition-colors"
            >
              <Bell className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
              <span>Notificações</span>
              {unreadCount > 0 && (
                <span className="rounded-full bg-sky-400 px-1.5 py-0.5 text-[10px] font-bold leading-none text-slate-950 font-mono-tabular">
                  {unreadCount}
                </span>
              )}
            </a>
            <button
              type="button"
              onClick={() => {
                void fetchOverview();
                void refreshNotifications();
              }}
              disabled={loadingOverview || loadingNotifications}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900/70 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:border-sky-400/50 transition-colors disabled:opacity-60"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${loadingOverview || loadingNotifications ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>Atualizar</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setPhotoError(null);
                setPhotoSuccess(null);
                setEditingPhoto((prev) => !prev);
              }}
              aria-expanded={editingPhoto}
              className="inline-flex items-center gap-2 rounded-lg bg-sky-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-sky-400 transition-colors"
            >
              <Camera className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{editingPhoto ? 'Fechar edição' : 'Editar perfil'}</span>
            </button>
          </div>
        </div>

        {photoSuccess && (
          <div
            role="status"
            className="flex items-center gap-2.5 rounded-xl border border-emerald-500/40 bg-emerald-950/35 px-4 py-3 text-xs sm:text-sm text-emerald-200"
          >
            <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" aria-hidden="true" />
            <span>{photoSuccess}</span>
          </div>
        )}

        {/* Dados cadastrais protegidos (somente leitura) */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 border-t border-slate-800/80 pt-4">
          <div className="nexus-glass-subtle rounded-xl px-4 py-3 space-y-0.5">
            <p className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-slate-400">
              <Lock className="h-3 w-3 text-slate-500" aria-hidden="true" />
              <span>Nome cadastrado</span>
            </p>
            <p className="text-sm font-medium text-white truncate">{displayName}</p>
          </div>
          <div className="nexus-glass-subtle rounded-xl px-4 py-3 space-y-0.5">
            <p className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-slate-400">
              <Lock className="h-3 w-3 text-slate-500" aria-hidden="true" />
              <span>E-mail da conta</span>
            </p>
            <p className="text-sm font-medium text-white truncate">{email || '—'}</p>
          </div>
          <div className="nexus-glass-subtle rounded-xl px-4 py-3 space-y-0.5">
            <p className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-slate-400">
              <Lock className="h-3 w-3 text-slate-500" aria-hidden="true" />
              <span>Perfil de acesso</span>
            </p>
            <p className="text-sm font-medium text-white">{roleLabel}</p>
          </div>
        </div>

        {/* Edição de perfil: estritamente foto de perfil */}
        {editingPhoto && (
          <div className="rounded-xl border border-sky-400/30 bg-slate-900/75 p-4 sm:p-5 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="space-y-1">
                <h2 className="text-sm font-semibold text-white">
                  Alterar foto de perfil
                </h2>
                <p className="text-xs text-slate-400">
                  Apenas a foto de perfil pode ser alterada por aqui. Os demais dados cadastrais são protegidos contra edição.
                </p>
              </div>
              <button
                type="button"
                onClick={cancelPhotoEdit}
                aria-label="Cancelar edição de foto"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center gap-5">
              <div className="flex items-center gap-4">
                <div className="space-y-1 text-center">
                  <span className="block text-[11px] text-slate-400">
                    {selectedFile ? 'Prévia da nova foto' : 'Foto atual'}
                  </span>
                  {selectedFile?.previewUrl || currentAvatar ? (
                    <img
                      src={selectedFile?.previewUrl || currentAvatar}
                      alt="Prévia da foto de perfil"
                      className="h-20 w-20 rounded-full object-cover ring-2 ring-sky-400/60"
                    />
                  ) : (
                    <div className="flex h-20 w-20 items-center justify-center rounded-full border border-slate-700 bg-slate-950 text-sky-300">
                      <UserIcon className="h-8 w-8" aria-hidden="true" />
                    </div>
                  )}
                </div>
              </div>

              <div className="flex-1 space-y-3">
                <div>
                  <label
                    htmlFor="profile-avatar-upload"
                    className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-slate-700 bg-slate-950 px-4 py-2.5 text-xs font-semibold text-slate-200 hover:border-sky-400/60 transition-colors"
                  >
                    <Upload className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
                    <span>
                      {selectedFile ? 'Escolher outra imagem' : 'Selecionar nova foto'}
                    </span>
                  </label>
                  <input
                    ref={fileInputRef}
                    id="profile-avatar-upload"
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    onChange={handleFileChange}
                    className="sr-only"
                  />
                  <p className="mt-1.5 text-[11px] text-slate-400">
                    Formatos aceitos: JPEG, PNG, WebP ou GIF (máx. 5 MB).
                    {selectedFile ? ` Selecionado: ${selectedFile.fileName}` : ''}
                  </p>
                </div>

                {photoError && (
                  <p role="alert" className="text-xs text-rose-300 flex items-center gap-1.5">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{photoError}</span>
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => void handleSaveAvatar()}
                    disabled={!selectedFile || savingPhoto}
                    className="rounded-lg bg-sky-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-sky-400 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
                  >
                    {savingPhoto ? 'Salvando foto...' : 'Salvar alteração'}
                  </button>
                  <button
                    type="button"
                    onClick={cancelPhotoEdit}
                    disabled={savingPhoto}
                    className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300 hover:text-white"
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </section>

      {syncError && (
        <div
          role="alert"
          className="flex items-center gap-2.5 rounded-xl border border-rose-500/40 bg-rose-950/35 px-4 py-3 text-sm text-rose-200"
        >
          <AlertTriangle className="h-4 w-4 text-rose-400 shrink-0" aria-hidden="true" />
          <span>{syncError}</span>
        </div>
      )}

      {/* Seção 2: Minhas categorias */}
      <section className="nexus-glass rounded-2xl p-5 sm:p-7 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-sky-400" aria-hidden="true" />
              <h2 className="font-display text-xl sm:text-2xl font-bold uppercase tracking-wide text-white">
                Minhas categorias
              </h2>
            </div>
            <p className="text-xs sm:text-sm text-slate-400">
              Modalidades e áreas da Central Fitness vinculadas à sua conta.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('/central-fitness')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-400 hover:text-sky-300"
          >
            <span>Explorar Central Fitness</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>

        {loadingOverview && !overview ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {[1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="h-28 rounded-xl border border-slate-800 bg-slate-900/50 animate-pulse"
              />
            ))}
          </div>
        ) : categories.length === 0 ? (
          <div className="rounded-xl border border-slate-800/80 bg-slate-900/40 p-6 text-center space-y-3">
            <p className="text-sm font-medium text-slate-200">
              Você ainda não possui categorias contratadas ou liberadas.
            </p>
            <p className="text-xs text-slate-400 max-w-md mx-auto">
              Ao adquirir Treinamento, Nutrição ou Digital Fitness, suas categorias aparecem automaticamente aqui.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('/central-fitness')}
              className="inline-flex items-center gap-2 rounded-lg bg-sky-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-sky-400 transition-colors"
            >
              <span>Ver categorias disponíveis</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            {categories.map((cat) => {
              const Icon = areaIcon(cat.area);
              return (
                <div
                  key={cat.area}
                  className="nexus-glass-subtle rounded-xl p-4 sm:p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-sky-400/25 bg-sky-500/10 text-sky-300">
                          <Icon className="h-4 w-4" aria-hidden="true" />
                        </div>
                        <div>
                          <h3 className="text-sm font-bold text-white">{cat.label}</h3>
                          <p className="text-[11px] text-slate-400">{cat.sourceLabel}</p>
                        </div>
                      </div>
                      <span
                        className={`shrink-0 rounded-md border px-2 py-0.5 text-[11px] font-bold uppercase ${statusBadgeStyle(
                          cat.status
                        )}`}
                      >
                        {cat.status}
                      </span>
                    </div>

                    <p className="text-xs text-slate-400">
                      {cat.expiresAt
                        ? `Vencimento: ${formatPtBrDateTime(cat.expiresAt)}`
                        : 'Validade: Sem data de expiração'}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => onNavigate(cat.route)}
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-950/70 px-3 py-2 text-xs font-semibold text-slate-200 hover:border-sky-400/60 hover:text-white transition-colors"
                  >
                    <span>Acessar {cat.label}</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Seção 3: Meu plano e pagamentos */}
      <section className="nexus-glass rounded-2xl p-5 sm:p-7 space-y-5">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <CreditCard className="h-4 w-4 text-sky-400" aria-hidden="true" />
            <h2 className="font-display text-xl sm:text-2xl font-bold uppercase tracking-wide text-white">
              Meu plano e pagamentos
            </h2>
          </div>
          <p className="text-xs sm:text-sm text-slate-400">
            Histórico real de categorias contratadas, assinaturas, vencimentos e confirmações.
          </p>
        </div>

        {loadingOverview && !overview ? (
          <div className="space-y-3">
            {[1, 2].map((idx) => (
              <div
                key={idx}
                className="h-20 rounded-xl border border-slate-800 bg-slate-900/50 animate-pulse"
              />
            ))}
          </div>
        ) : plansAndPayments.length === 0 ? (
          <div className="rounded-xl border border-slate-800/80 bg-slate-900/40 p-6 text-center space-y-2">
            <p className="text-sm font-medium text-slate-200">
              Nenhum pagamento ou assinatura registrado para sua conta.
            </p>
            <p className="text-xs text-slate-400">
              Quando você contratar um plano ou receber liberação de acesso, os detalhes aparecerão automaticamente aqui.
            </p>
          </div>
        ) : (
          <>
            {/* Visão em cards no mobile */}
            <div className="space-y-3 md:hidden">
              {plansAndPayments.map((item) => (
                <article
                  key={item.id}
                  className="nexus-glass-subtle rounded-xl p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="text-sm font-bold text-white break-words">
                        {item.serviceName}
                      </h3>
                      <p className="text-xs text-slate-400">{item.areaLabel}</p>
                    </div>
                    <span
                      className={`shrink-0 rounded-md border px-2 py-0.5 text-[11px] font-bold uppercase ${statusBadgeStyle(
                        item.accessStatus
                      )}`}
                    >
                      {item.accessStatus}
                    </span>
                  </div>

                  <dl className="grid grid-cols-2 gap-2.5 text-xs border-t border-slate-800/80 pt-3">
                    <div>
                      <dt className="text-slate-400">Valor pago</dt>
                      <dd className="font-mono-tabular font-semibold text-white">
                        {formatCurrencyBRL(item.amountPaid)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-400">Tipo de acesso</dt>
                      <dd className="font-medium text-slate-200">
                        {item.accessType}
                        {item.installmentCount && item.installmentCount > 1
                          ? ` (${item.installmentCount}x no cartão)`
                          : ''}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-400">Data da compra</dt>
                      <dd className="font-mono-tabular text-slate-200">
                        {formatPtBrDateTime(item.purchasedAt)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-400">Expiração</dt>
                      <dd className="font-mono-tabular text-slate-200">
                        {item.expiresAt
                          ? formatPtBrDateTime(item.expiresAt)
                          : 'Sem expiração'}
                      </dd>
                    </div>
                  </dl>

                  {item.invoiceUrl && (
                    <a
                      href={item.invoiceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-400 hover:text-sky-300"
                    >
                      <span>Abrir comprovante</span>
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </a>
                  )}
                </article>
              ))}
            </div>

            {/* Tabela completa no desktop */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full min-w-[740px] text-left text-xs">
                <thead className="border-b border-slate-800 text-slate-400 uppercase tracking-wider text-[11px]">
                  <tr>
                    <th className="py-3 pr-4">Categoria / Serviço</th>
                    <th className="py-3 pr-4">Valor pago</th>
                    <th className="py-3 pr-4">Compra / Confirmação</th>
                    <th className="py-3 pr-4">Expiração</th>
                    <th className="py-3 pr-4">Tipo de acesso</th>
                    <th className="py-3 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {plansAndPayments.map((item) => (
                    <tr key={item.id} className="hover:bg-slate-900/40">
                      <td className="py-3.5 pr-4">
                        <p className="font-semibold text-white">{item.serviceName}</p>
                        <div className="flex items-center gap-2 text-[11px] text-slate-400 mt-0.5">
                          <span>{item.areaLabel}</span>
                          {item.invoiceUrl && (
                            <a
                              href={item.invoiceUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-sky-400 hover:text-sky-300"
                            >
                              <span>Comprovante</span>
                              <ExternalLink className="h-3 w-3" aria-hidden="true" />
                            </a>
                          )}
                        </div>
                      </td>
                      <td className="py-3.5 pr-4 font-mono-tabular font-semibold text-white">
                        {formatCurrencyBRL(item.amountPaid)}
                      </td>
                      <td className="py-3.5 pr-4 font-mono-tabular text-slate-300">
                        {formatPtBrDateTime(item.purchasedAt)}
                      </td>
                      <td className="py-3.5 pr-4 font-mono-tabular text-slate-300">
                        {item.expiresAt
                          ? formatPtBrDateTime(item.expiresAt)
                          : 'Sem expiração'}
                      </td>
                      <td className="py-3.5 pr-4 text-slate-200">
                        {item.accessType}
                        {item.installmentCount && item.installmentCount > 1
                          ? ` (${item.installmentCount}x no cartão)`
                          : ''}
                      </td>
                      <td className="py-3.5 text-right">
                        <span
                          className={`inline-block rounded-md border px-2.5 py-0.5 text-[11px] font-bold uppercase ${statusBadgeStyle(
                            item.accessStatus
                          )}`}
                        >
                          {item.accessStatus}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      {/* Seção 4: Central de Notificações */}
      <section id="notificacoes" className="nexus-glass rounded-2xl p-5 sm:p-7 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <Bell className="h-4 w-4 text-sky-400" aria-hidden="true" />
              <h2 className="font-display text-xl sm:text-2xl font-bold uppercase tracking-wide text-white">
                Central de Notificações
              </h2>
              {unreadCount > 0 && (
                <span className="rounded-full bg-sky-400 px-2 py-0.5 text-[11px] font-bold text-slate-950 font-mono-tabular">
                  {unreadCount} não lida{unreadCount > 1 ? 's' : ''}
                </span>
              )}
            </div>
            <p className="text-xs sm:text-sm text-slate-400">
              {showVipBadge
                ? 'Como usuário VIP, você recebe comunicados gerais e atualizações de todas as categorias.'
                : 'Comunicados gerais da plataforma e atualizações das categorias com acesso ativo na sua conta.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {unreadCount > 0 && (
              <button
                type="button"
                onClick={() => void markAllAsRead()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/40 bg-sky-500/10 px-3.5 py-2 text-xs font-semibold text-sky-200 hover:bg-sky-500/20 transition-colors"
              >
                <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Marcar todas como lidas</span>
              </button>
            )}
          </div>
        </div>

        {expiredCategories.length > 0 && !showVipBadge && (
          <div className="rounded-xl border border-amber-400/30 bg-amber-500/10 px-4 py-3 text-xs text-amber-100">
            Acesso expirado em{' '}
            <strong>
              {expiredCategories.map((c) => CENTRAL_AREA_LABELS[c]).join(', ')}
            </strong>
            : notificações exclusivas dessa categoria ficam suspensas até nova liberação ou renovação.
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 border-b border-slate-800/80 pb-3">
          {(
            [
              { id: 'all', label: `Todas (${notifications.length})` },
              { id: 'unread', label: `Não lidas (${unreadCount})` },
              { id: 'general', label: 'Gerais' },
              { id: 'category', label: showVipBadge ? 'Categorias & VIP' : 'Minhas Categorias' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setNotifFilter(tab.id)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                notifFilter === tab.id
                  ? 'bg-sky-500 text-slate-950'
                  : 'border border-slate-800 bg-slate-900/60 text-slate-300 hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {loadingNotifications && notifications.length === 0 ? (
          <div className="space-y-3">
            {[1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="h-20 rounded-xl border border-slate-800 bg-slate-900/50 animate-pulse"
              />
            ))}
          </div>
        ) : filteredNotifications.length === 0 ? (
          <div className="rounded-xl border border-slate-800/80 bg-slate-900/40 p-6 text-center space-y-1.5">
            <p className="text-sm font-medium text-slate-200">
              {notifFilter === 'unread'
                ? 'Você não possui notificações não lidas.'
                : 'Nenhuma notificação recebida até o momento.'}
            </p>
            <p className="text-xs text-slate-400">
              Novos avisos administrativos, atualizações das suas categorias e envios individuais aparecerão aqui com data e horário.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredNotifications.map((item) => {
              const scopeLabel =
                item.scope === 'general'
                  ? 'Geral · Plataforma'
                  : item.scope === 'private'
                    ? item.category
                      ? `${CENTRAL_AREA_LABELS[item.category]} · Exclusivo para você`
                      : 'Mensagem Individual'
                    : item.category
                      ? showVipBadge
                        ? `${CENTRAL_AREA_LABELS[item.category]} · VIP`
                        : CENTRAL_AREA_LABELS[item.category]
                      : 'Categoria';

              return (
                <article
                  key={item.id}
                  className={`rounded-xl border p-4 sm:p-5 transition-colors space-y-2.5 ${
                    item.read
                      ? 'border-slate-800/80 bg-slate-900/45'
                      : 'border-sky-400/40 bg-sky-500/8'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <div className="flex flex-wrap items-center gap-2 text-slate-400">
                      {!item.read && (
                        <span
                          aria-label="Não lida"
                          className="inline-block h-2 w-2 rounded-full bg-sky-400"
                        />
                      )}
                      <span className="font-semibold uppercase tracking-wider text-sky-300">
                        {scopeLabel}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        Enviado por {resolveSafeFullName(item.senderName, 'Equipe NEXUSFIT')}
                      </span>
                    </div>
                    <time
                      dateTime={item.createdAt}
                      className="font-mono-tabular text-slate-400"
                    >
                      {formatPtBrDateTimeFull(item.createdAt)}
                    </time>
                  </div>

                  <div className="space-y-1">
                    <h3 className="text-sm sm:text-base font-semibold text-white">
                      {item.title}
                    </h3>
                    <p className="text-xs sm:text-sm text-slate-300 whitespace-pre-line">
                      {item.message}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                    <div className="flex flex-wrap items-center gap-2.5">
                      {item.linkRoute && (
                        <button
                          type="button"
                          onClick={() => void handleOpenNotificationLink(item)}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500/15 border border-sky-400/35 px-3 py-1.5 text-xs font-semibold text-sky-200 hover:bg-sky-500/25 transition-colors"
                        >
                          <span>{item.linkLabel || 'Acessar conteúdo'}</span>
                          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      )}
                      {!item.read && (
                        <button
                          type="button"
                          onClick={() => void markAsRead(item.id)}
                          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 hover:border-sky-400/50 hover:text-white transition-colors"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
                          <span>Marcar como lida</span>
                        </button>
                      )}
                    </div>
                    {item.read && item.readAt && (
                      <span className="text-[11px] text-slate-500 font-mono-tabular">
                        Lida em {formatPtBrDateTimeFull(item.readAt)}
                      </span>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
