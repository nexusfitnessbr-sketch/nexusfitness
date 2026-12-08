import {
  BellPlus,
  CheckCircle2,
  Crown,
  Gift,
  History,
  Search,
  Send,
  ShieldAlert,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { emitNotificationsUpdated } from '../../hooks/useNotifications';
import type {
  CategoryAccessLogItem,
  CategoryMemberSummaryItem,
  CentralAreaKey,
  ManualGrantType,
  NexusRoute,
} from '../../types/nexus';
import {
  CENTRAL_AREA_LABELS,
  CENTRAL_AREA_ROUTES,
  filterUsersByQuery,
  formatPtBrDateTimeFull,
  MANUAL_GRANT_LABELS,
  resolveSafeFullName,
} from '../../utils/nexusLogic';

interface CategoryAccessManagerProps {
  area: CentralAreaKey;
  allowAreaSwitch?: boolean;
  onMembershipChanged?: () => Promise<void> | void;
}

type ManagerTab = 'members' | 'grant' | 'notify' | 'logs';
type OriginFilter = 'all' | 'active' | 'pagamento' | 'manual' | 'vip' | 'expired';

const GRANT_TYPE_OPTIONS: Array<{ value: ManualGrantType; label: string }> = [
  { value: 'cortesia', label: 'Cortesia' },
  { value: 'parceria', label: 'Parceria' },
  { value: 'convite', label: 'Convite' },
  { value: 'bonificacao', label: 'Bonificação' },
  { value: 'especial', label: 'Liberação Especial' },
];

const ACTION_LABEL: Record<CategoryAccessLogItem['action'], string> = {
  grant: 'Concessão',
  update: 'Atualização',
  revoke: 'Revogação',
  expire: 'Expiração',
};

export function CategoryAccessManager({
  area,
  allowAreaSwitch = false,
  onMembershipChanged,
}: CategoryAccessManagerProps) {
  const { user, profile, isAdmin, getIdToken } = useAuth();
  const [selectedArea, setSelectedArea] = useState<CentralAreaKey>(area);
  const [activeTab, setActiveTab] = useState<ManagerTab>('members');

  useEffect(() => {
    setSelectedArea(area);
  }, [area]);

  const [members, setMembers] = useState<CategoryMemberSummaryItem[]>([]);
  const [directory, setDirectory] = useState<CategoryMemberSummaryItem[]>([]);
  const [logs, setLogs] = useState<CategoryAccessLogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Members tab state
  const [memberSearch, setMemberSearch] = useState('');
  const [originFilter, setOriginFilter] = useState<OriginFilter>('all');
  const [confirmingRevokeUid, setConfirmingRevokeUid] = useState<string | null>(null);
  const [revokeReasonDraft, setRevokeReasonDraft] = useState('');
  const [revokingUid, setRevokingUid] = useState<string | null>(null);

  // Grant manual access tab state
  const [grantSearch, setGrantSearch] = useState('');
  const [selectedGrantUser, setSelectedGrantUser] = useState<CategoryMemberSummaryItem | null>(null);
  const [grantType, setGrantType] = useState<ManualGrantType>('cortesia');
  const [grantReason, setGrantReason] = useState('');
  const [isPermanent, setIsPermanent] = useState(false);
  const [grantExpiresDate, setGrantExpiresDate] = useState(() => {
    const dt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
    return dt.toISOString().slice(0, 10);
  });
  const [submittingGrant, setSubmittingGrant] = useState(false);

  // Notify tab state
  const [notifyTargetMode, setNotifyTargetMode] = useState<'category' | 'private'>('category');
  const [notifyTitle, setNotifyTitle] = useState('');
  const [notifyMessage, setNotifyMessage] = useState('');
  const [notifyLinkRoute, setNotifyLinkRoute] = useState<NexusRoute>(
    CENTRAL_AREA_ROUTES[selectedArea]
  );
  const [notifyLinkLabel, setNotifyLinkLabel] = useState('');
  const [notifySearch, setNotifySearch] = useState('');
  const [notifyRecipientUids, setNotifyRecipientUids] = useState<string[]>([]);
  const [sendingNotify, setSendingNotify] = useState(false);

  useEffect(() => {
    setNotifyLinkRoute(CENTRAL_AREA_ROUTES[selectedArea]);
  }, [selectedArea]);

  const loadMembersData = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Sessão expirada.');
      const resp = await fetch(`/api/central/${selectedArea}/members`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = (await resp.json().catch(() => ({}))) as {
        members?: CategoryMemberSummaryItem[];
        directory?: CategoryMemberSummaryItem[];
        logs?: CategoryAccessLogItem[];
        error?: string;
      };
      if (!resp.ok) {
        throw new Error(data.error || 'Não foi possível carregar os usuários da categoria.');
      }
      setMembers(Array.isArray(data.members) ? data.members : []);
      setDirectory(Array.isArray(data.directory) ? data.directory : []);
      setLogs(Array.isArray(data.logs) ? data.logs : []);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao carregar integrantes.');
    } finally {
      setLoading(false);
    }
  }, [getIdToken, selectedArea, user]);

  useEffect(() => {
    void loadMembersData();
  }, [loadMembersData]);

  const filteredMembers = useMemo(() => {
    const byQuery = filterUsersByQuery(members, memberSearch);
    return byQuery.filter((item) => {
      if (originFilter === 'active') return item.hasActiveAccess;
      if (originFilter === 'pagamento') return item.paidActive;
      if (originFilter === 'manual') return item.manualActive;
      if (originFilter === 'vip') return item.vipActive;
      if (originFilter === 'expired') return item.statusLabel === 'Expirado';
      return true;
    });
  }, [memberSearch, members, originFilter]);

  const grantCandidates = useMemo(
    () => filterUsersByQuery(directory, grantSearch).slice(0, 30),
    [directory, grantSearch]
  );

  const notifyCandidates = useMemo(
    () => filterUsersByQuery(directory, notifySearch).slice(0, 40),
    [directory, notifySearch]
  );

  const stats = useMemo(() => {
    let paid = 0;
    let manual = 0;
    let vip = 0;
    for (const m of members) {
      if (m.paidActive) paid += 1;
      if (m.manualActive) manual += 1;
      if (m.vipActive) vip += 1;
    }
    return { totalActive: members.filter((m) => m.hasActiveAccess).length, paid, manual, vip };
  }, [members]);

  const handleGrantManualAccess = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);
    if (!selectedGrantUser) {
      setErrorMsg('Selecione um usuário cadastrado para liberar o acesso manual.');
      return;
    }
    if (grantReason.trim().length < 3) {
      setErrorMsg('Informe o motivo da liberação manual (mínimo de 3 caracteres).');
      return;
    }
    let expiresAtIso: string | null = null;
    if (!isPermanent) {
      if (!grantExpiresDate) {
        setErrorMsg('Escolha a data de expiração ou marque como acesso permanente.');
        return;
      }
      expiresAtIso = new Date(`${grantExpiresDate}T23:59:59.000Z`).toISOString();
    }

    setSubmittingGrant(true);
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Sessão expirada.');
      const resp = await fetch(`/api/central/${selectedArea}/manual-access`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          userId: selectedGrantUser.uid,
          userEmail: selectedGrantUser.email,
          userName: selectedGrantUser.displayName,
          grantType,
          reason: grantReason.trim(),
          expiresAt: expiresAtIso,
          actorName:
            resolveSafeFullName(
              profile?.displayName || user?.displayName,
              '',
              user?.email
            ) || undefined,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as { error?: string };
      if (!resp.ok) {
        throw new Error(data.error || 'Erro ao conceder acesso manual.');
      }

      setSuccessMsg(
        `Acesso manual (${MANUAL_GRANT_LABELS[grantType]}) liberado para ${selectedGrantUser.displayName} em ${CENTRAL_AREA_LABELS[selectedArea]}.`
      );
      setSelectedGrantUser(null);
      setGrantReason('');
      setActiveTab('members');
      emitNotificationsUpdated();
      await loadMembersData();
      if (onMembershipChanged) await onMembershipChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao salvar liberação manual.');
    } finally {
      setSubmittingGrant(false);
    }
  };

  const handleRevokeManualAccess = async (member: CategoryMemberSummaryItem) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setRevokingUid(member.uid);
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Sessão expirada.');
      const reason =
        revokeReasonDraft.trim() ||
        'Acesso manual removido pelo responsável da categoria.';
      const resp = await fetch(
        `/api/central/${selectedArea}/manual-access/${encodeURIComponent(member.uid)}?reason=${encodeURIComponent(reason)}`,
        {
          method: 'DELETE',
          headers: { Authorization: `Bearer ${token}` },
        }
      );
      const data = (await resp.json().catch(() => ({}))) as { error?: string };
      if (!resp.ok) {
        throw new Error(data.error || 'Não foi possível revogar o acesso manual.');
      }
      setConfirmingRevokeUid(null);
      setRevokeReasonDraft('');
      setSuccessMsg(
        `Acesso manual de ${member.displayName} removido de ${CENTRAL_AREA_LABELS[selectedArea]}. Compras e status VIP permanecem intactos.`
      );
      emitNotificationsUpdated();
      await loadMembersData();
      if (onMembershipChanged) await onMembershipChanged();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao revogar acesso manual.');
    } finally {
      setRevokingUid(null);
    }
  };

  const handleSendCategoryNotification = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSuccessMsg(null);

    if (notifyTitle.trim().length < 2 || notifyMessage.trim().length < 4) {
      setErrorMsg('Preencha título e mensagem da notificação.');
      return;
    }
    if (notifyTargetMode === 'private' && notifyRecipientUids.length === 0) {
      setErrorMsg('Selecione ao menos um destinatário para a notificação individual.');
      return;
    }

    const recipientsMeta: Record<string, { name: string; email: string }> = {};
    for (const uid of notifyRecipientUids) {
      const found = directory.find((d) => d.uid === uid);
      if (found) {
        recipientsMeta[uid] = { name: found.displayName, email: found.email };
      }
    }

    setSendingNotify(true);
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Sessão expirada.');
      const resp = await fetch('/api/notifications', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          scope: notifyTargetMode,
          category: selectedArea,
          recipientUids: notifyTargetMode === 'private' ? notifyRecipientUids : undefined,
          recipientsMeta: notifyTargetMode === 'private' ? recipientsMeta : undefined,
          title: notifyTitle.trim(),
          message: notifyMessage.trim(),
          linkRoute: notifyLinkRoute,
          linkLabel: notifyLinkLabel.trim() || `Acessar ${CENTRAL_AREA_LABELS[selectedArea]}`,
          senderName:
            resolveSafeFullName(
              profile?.displayName || user?.displayName,
              '',
              user?.email
            ) || undefined,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as { error?: string };
      if (!resp.ok) {
        throw new Error(data.error || 'Não foi possível enviar a notificação.');
      }

      setNotifyTitle('');
      setNotifyMessage('');
      setNotifyLinkLabel('');
      setNotifyRecipientUids([]);
      setSuccessMsg(
        notifyTargetMode === 'category'
          ? `Notificação enviada para todos os integrantes ativos de ${CENTRAL_AREA_LABELS[selectedArea]} e usuários VIP.`
          : `Notificação individual enviada com sucesso.`
      );
      emitNotificationsUpdated();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erro ao enviar notificação.');
    } finally {
      setSendingNotify(false);
    }
  };

  const toggleNotifyRecipient = (uid: string) => {
    setNotifyRecipientUids((prev) =>
      prev.includes(uid) ? prev.filter((item) => item !== uid) : [...prev, uid]
    );
  };

  const openEditManualGrant = (member: CategoryMemberSummaryItem) => {
    setSelectedGrantUser(member);
    if (member.manualGrant) {
      setGrantType(member.manualGrant.grantType);
      setGrantReason(member.manualGrant.reason);
      if (member.manualGrant.expiresAt) {
        setIsPermanent(false);
        setGrantExpiresDate(member.manualGrant.expiresAt.slice(0, 10));
      } else {
        setIsPermanent(true);
      }
    } else {
      setGrantType('cortesia');
      setGrantReason('');
      setIsPermanent(false);
    }
    setActiveTab('grant');
  };

  const areaLabel = CENTRAL_AREA_LABELS[selectedArea];

  return (
    <section className="nexus-glass rounded-2xl p-5 sm:p-6 space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-800/80 pb-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Users className="h-4 w-4 text-sky-400" aria-hidden="true" />
            <h2 className="font-display text-xl font-bold uppercase tracking-wide text-white">
              Gerenciamento de Usuários e Avisos · {areaLabel}
            </h2>
          </div>
          <p className="text-xs text-slate-400">
            Consulte integrantes (Pagamento, Acesso Manual ou VIP), conceda cortesias com auditoria e envie notificações exclusivas da categoria.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {allowAreaSwitch && isAdmin && (
            <select
              aria-label="Selecionar categoria"
              value={selectedArea}
              onChange={(e) => setSelectedArea(e.target.value as CentralAreaKey)}
              className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-semibold text-white focus:border-sky-400 focus:outline-none"
            >
              <option value="treinamento">Treinamento</option>
              <option value="nutricao">Nutrição</option>
              <option value="marketing">Digital Fitness</option>
            </select>
          )}
          <div className="flex items-center gap-3 text-xs text-slate-300 font-mono-tabular">
            <span>{stats.totalActive} ativos</span>
            <span className="text-slate-600">·</span>
            <span className="text-emerald-300">{stats.paid} pagamento</span>
            <span className="text-slate-600">·</span>
            <span className="text-sky-300">{stats.manual} manual</span>
            <span className="text-slate-600">·</span>
            <span className="text-amber-300">{stats.vip} VIP</span>
          </div>
        </div>
      </div>

      {/* Sub-tabs */}
      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            { id: 'members', label: `Integrantes (${members.length})`, icon: UserCheck },
            { id: 'grant', label: 'Acesso Manual (Cortesia)', icon: UserPlus },
            { id: 'notify', label: 'Enviar Notificação', icon: BellPlus },
            { id: 'logs', label: `Auditoria (${logs.length})`, icon: History },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setErrorMsg(null);
                setSuccessMsg(null);
                setActiveTab(tab.id);
              }}
              className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors ${
                active
                  ? 'bg-sky-500 text-slate-950'
                  : 'border border-slate-800 bg-slate-900/60 text-slate-300 hover:text-white'
              }`}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {errorMsg && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-xs text-rose-200"
        >
          <ShieldAlert className="h-4 w-4 shrink-0 text-rose-400" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200"
        >
          <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* TAB 1: Integrantes da Categoria */}
      {activeTab === 'members' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search
                className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="search"
                value={memberSearch}
                onChange={(e) => setMemberSearch(e.target.value)}
                placeholder="Pesquisar integrante por nome ou e-mail..."
                className="w-full rounded-xl border border-slate-700 bg-slate-950 pl-9 pr-3 py-2 text-xs text-white focus:border-sky-400 focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: 'Todos' },
                  { id: 'pagamento', label: 'Pagamento' },
                  { id: 'manual', label: 'Manual' },
                  { id: 'vip', label: 'VIP' },
                  { id: 'expired', label: 'Expirados' },
                ] as const
              ).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setOriginFilter(f.id)}
                  className={`rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
                    originFilter === f.id
                      ? 'bg-slate-200 text-slate-950'
                      : 'border border-slate-800 bg-slate-900/60 text-slate-300 hover:text-white'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <p className="text-xs text-slate-400 py-4">Carregando integrantes de {areaLabel}…</p>
          ) : filteredMembers.length === 0 ? (
            <div className="rounded-xl border border-slate-800/80 bg-slate-900/40 p-6 text-center space-y-2">
              <p className="text-sm font-medium text-slate-200">
                Nenhum usuário encontrado com esse filtro em {areaLabel}.
              </p>
              <p className="text-xs text-slate-400">
                Use a aba &ldquo;Acesso Manual (Cortesia)&rdquo; para adicionar um aluno manualmente sem pagamento.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredMembers.map((member) => {
                const originLabels: string[] = [];
                if (member.paidActive) originLabels.push('Pagamento');
                if (member.manualActive) {
                  const gType = member.manualGrant?.grantType;
                  originLabels.push(
                    `Acesso Manual${gType ? ` (${MANUAL_GRANT_LABELS[gType]})` : ''}`
                  );
                }
                if (member.vipActive) originLabels.push('VIP');

                return (
                  <div
                    key={member.uid}
                    className="rounded-xl border border-slate-800/80 bg-slate-900/55 p-4 space-y-3"
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-sm font-semibold text-white truncate">
                            {resolveSafeFullName(member.displayName, 'Usuário NEXUSFIT', member.email)}
                          </p>
                          {member.vipActive && (
                            <span className="inline-flex items-center gap-1 rounded border border-amber-400/45 bg-amber-400/12 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-200">
                              <Crown className="h-2.5 w-2.5" aria-hidden="true" />
                              VIP
                            </span>
                          )}
                          <span
                            className={`text-[11px] font-semibold uppercase ${
                              member.statusLabel === 'Ativo' || member.statusLabel === 'VIP'
                                ? 'text-emerald-300'
                                : member.statusLabel === 'Expirado'
                                  ? 'text-rose-300'
                                  : 'text-amber-300'
                            }`}
                          >
                            · {member.statusLabel}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-300">
                          <span>
                            Origem:{' '}
                            <strong className="text-white">
                              {originLabels.length > 0
                                ? originLabels.join(' + ')
                                : member.paidSummary || 'Histórico anterior'}
                            </strong>
                          </span>
                          <span className="font-mono-tabular text-slate-400">
                            {member.expiresAt
                              ? `Validade: ${formatPtBrDateTimeFull(member.expiresAt)}`
                              : member.hasActiveAccess
                                ? 'Validade: Sem expiração'
                                : ''}
                          </span>
                        </div>
                        {member.manualGrant && member.manualActive && (
                          <p className="text-[11px] text-sky-200/90">
                            Motivo: &ldquo;{member.manualGrant.reason}&rdquo; · Concedido por{' '}
                            {resolveSafeFullName(
                              member.manualGrant.grantedByName,
                              'Responsável NEXUSFIT',
                              member.manualGrant.grantedByEmail
                            )}{' '}
                            em{' '}
                            <span className="font-mono-tabular">
                              {formatPtBrDateTimeFull(member.manualGrant.grantedAt)}
                            </span>
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => openEditManualGrant(member)}
                          className="rounded-lg border border-slate-700 bg-slate-950/70 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-sky-400/50"
                        >
                          {member.manualActive ? 'Ajustar prazo/motivo' : 'Conceder manual'}
                        </button>

                        {member.manualActive && (
                          confirmingRevokeUid === member.uid ? (
                            <div className="flex flex-wrap items-center gap-2">
                              <input
                                type="text"
                                value={revokeReasonDraft}
                                onChange={(e) => setRevokeReasonDraft(e.target.value)}
                                placeholder="Motivo da remoção (opcional)"
                                className="w-48 rounded-lg border border-rose-500/40 bg-slate-950 px-2.5 py-1 text-xs text-white"
                              />
                              <button
                                type="button"
                                disabled={revokingUid === member.uid}
                                onClick={() => void handleRevokeManualAccess(member)}
                                className="inline-flex items-center gap-1 rounded-lg bg-rose-500 px-3 py-1.5 text-xs font-bold text-white hover:bg-rose-400 disabled:opacity-60"
                              >
                                <UserMinus className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Confirmar remoção</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setConfirmingRevokeUid(null);
                                  setRevokeReasonDraft('');
                                }}
                                className="rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs text-slate-300"
                              >
                                Cancelar
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setConfirmingRevokeUid(member.uid);
                                setRevokeReasonDraft('');
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-xs font-semibold text-rose-200 hover:bg-rose-500/20"
                            >
                              <UserMinus className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Remover manual</span>
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: Conceder Acesso Manual sem Pagamento */}
      {activeTab === 'grant' && (
        <form onSubmit={handleGrantManualAccess} className="space-y-5">
          <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-xs font-bold uppercase tracking-wider text-white flex items-center gap-1.5">
                <Gift className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
                <span>1. Selecionar usuário cadastrado ({directory.length})</span>
              </label>
              {selectedGrantUser && (
                <span className="text-xs text-emerald-300 font-semibold">
                  Selecionado: {selectedGrantUser.displayName}
                </span>
              )}
            </div>

            <div className="relative">
              <Search
                className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="search"
                value={grantSearch}
                onChange={(e) => setGrantSearch(e.target.value)}
                placeholder="Pesquisar usuário cadastrado por nome ou e-mail..."
                className="w-full rounded-lg border border-slate-700 bg-slate-900 pl-9 pr-3 py-2 text-xs text-white focus:border-sky-400 focus:outline-none"
              />
            </div>

            <div className="max-h-52 overflow-y-auto divide-y divide-slate-800/70 rounded-lg border border-slate-800 bg-slate-900/60">
              {grantCandidates.length === 0 ? (
                <p className="p-3 text-xs text-slate-400 text-center">
                  Nenhum usuário encontrado para &ldquo;{grantSearch}&rdquo;.
                </p>
              ) : (
                grantCandidates.map((cand) => {
                  const selected = selectedGrantUser?.uid === cand.uid;
                  return (
                    <button
                      key={cand.uid}
                      type="button"
                      onClick={() => setSelectedGrantUser(cand)}
                      className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 text-left text-xs transition-colors ${
                        selected
                          ? 'bg-sky-500/15 text-white'
                          : 'text-slate-300 hover:bg-slate-800/60'
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="font-semibold text-white truncate">
                          {resolveSafeFullName(cand.displayName, 'Usuário NEXUSFIT', cand.email)}
                        </p>
                      </div>
                      <div className="shrink-0 text-[11px] font-semibold">
                        {selected ? (
                          <span className="text-sky-300">Selecionado ✓</span>
                        ) : cand.vipActive ? (
                          <span className="text-amber-300">VIP</span>
                        ) : cand.paidActive ? (
                          <span className="text-emerald-300">Pagamento ativo</span>
                        ) : cand.manualActive ? (
                          <span className="text-sky-300">Manual ativo</span>
                        ) : (
                          <span className="text-slate-400">Selecionar</span>
                        )}
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-300">
                2. Tipo de liberação excepcional *
              </label>
              <select
                value={grantType}
                onChange={(e) => setGrantType(e.target.value as ManualGrantType)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs text-white focus:border-sky-400 focus:outline-none"
              >
                {GRANT_TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-300">
                3. Prazo do acesso manual *
              </label>
              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isPermanent}
                    onChange={(e) => setIsPermanent(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-600 bg-slate-900 text-sky-500"
                  />
                  <span>Acesso permanente</span>
                </label>
                {!isPermanent && (
                  <input
                    type="date"
                    value={grantExpiresDate}
                    onChange={(e) => setGrantExpiresDate(e.target.value)}
                    aria-label="Data de expiração do acesso manual"
                    className="flex-1 min-w-[150px] rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white focus:border-sky-400 focus:outline-none"
                  />
                )}
              </div>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-300">
              4. Motivo obrigatório da liberação *
            </label>
            <textarea
              rows={3}
              required
              minLength={3}
              maxLength={400}
              value={grantReason}
              onChange={(e) => setGrantReason(e.target.value)}
              placeholder="Ex: Parceria com atleta embaixador / Cortesia de boas-vindas autorizada..."
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-xs text-white placeholder-slate-500 focus:border-sky-400 focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={submittingGrant || !selectedGrantUser}
            className="inline-flex items-center gap-2 rounded-xl bg-sky-500 px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-slate-950 hover:bg-sky-400 disabled:opacity-50"
          >
            <UserPlus className="h-4 w-4" aria-hidden="true" />
            <span>
              {submittingGrant
                ? 'Registrando acesso manual...'
                : `Liberar Acesso em ${areaLabel}`}
            </span>
          </button>
        </form>
      )}

      {/* TAB 3: Enviar Notificação para Categoria ou Alunos Específicos */}
      {activeTab === 'notify' && (
        <form onSubmit={handleSendCategoryNotification} className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setNotifyTargetMode('category')}
              className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors ${
                notifyTargetMode === 'category'
                  ? 'bg-sky-500 text-slate-950'
                  : 'border border-slate-800 bg-slate-900/60 text-slate-300'
              }`}
            >
              Toda a categoria {areaLabel} + VIPs
            </button>
            <button
              type="button"
              onClick={() => setNotifyTargetMode('private')}
              className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors ${
                notifyTargetMode === 'private'
                  ? 'bg-sky-500 text-slate-950'
                  : 'border border-slate-800 bg-slate-900/60 text-slate-300'
              }`}
            >
              Destinatários individuais ({notifyRecipientUids.length})
            </button>
          </div>

          {notifyTargetMode === 'private' && (
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-3">
              <div className="relative">
                <Search
                  className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={notifySearch}
                  onChange={(e) => setNotifySearch(e.target.value)}
                  placeholder="Filtrar alunos por nome ou e-mail..."
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 pl-9 pr-3 py-2 text-xs text-white"
                />
              </div>
              <div className="max-h-44 overflow-y-auto divide-y divide-slate-800/70 rounded-lg border border-slate-800 bg-slate-900/60">
                {notifyCandidates.map((cand) => {
                  const checked = notifyRecipientUids.includes(cand.uid);
                  return (
                    <label
                      key={cand.uid}
                      className="flex items-center gap-3 px-3 py-2 text-xs cursor-pointer hover:bg-slate-800/50"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleNotifyRecipient(cand.uid)}
                        className="h-4 w-4 rounded border-slate-600 bg-slate-900 text-sky-500"
                      />
                      <span className="font-medium text-white truncate flex-1">
                        {resolveSafeFullName(cand.displayName, 'Usuário NEXUSFIT', cand.email)}
                      </span>
                    </label>
                  );
                })}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-300">
                Título da notificação *
              </label>
              <input
                type="text"
                required
                minLength={2}
                maxLength={140}
                value={notifyTitle}
                onChange={(e) => setNotifyTitle(e.target.value)}
                placeholder={`Ex: Nova atualização em ${areaLabel}`}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-xs text-white focus:border-sky-400 focus:outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-300">
                Direcionamento (página relacionada)
              </label>
              <select
                value={notifyLinkRoute}
                onChange={(e) => setNotifyLinkRoute(e.target.value as NexusRoute)}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2.5 text-xs text-white focus:border-sky-400 focus:outline-none"
              >
                <option value={CENTRAL_AREA_ROUTES[selectedArea]}>
                  Página de {areaLabel}
                </option>
                <option value="/central-fitness">Central Fitness (Visão Geral)</option>
                <option value="/comunidade">Comunidade</option>
                <option value="/perfil">Painel do Usuário</option>
              </select>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-300">
              Mensagem / Comunicado *
            </label>
            <textarea
              rows={3}
              required
              minLength={4}
              maxLength={2000}
              value={notifyMessage}
              onChange={(e) => setNotifyMessage(e.target.value)}
              placeholder="Descreva a novidade, orientação ou comunicado para os usuários desta categoria..."
              className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2.5 text-xs text-white focus:border-sky-400 focus:outline-none"
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-300">
              Texto do botão de ação (opcional)
            </label>
            <input
              type="text"
              maxLength={60}
              value={notifyLinkLabel}
              onChange={(e) => setNotifyLinkLabel(e.target.value)}
              placeholder={`Ex: Acessar ${areaLabel}`}
              className="w-full sm:w-80 rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 text-xs text-white focus:border-sky-400 focus:outline-none"
            />
          </div>

          <button
            type="submit"
            disabled={sendingNotify}
            className="inline-flex items-center gap-2 rounded-xl bg-sky-500 px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-slate-950 hover:bg-sky-400 disabled:opacity-50"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
            <span>
              {sendingNotify ? 'Enviando notificação...' : 'Publicar Notificação'}
            </span>
          </button>
        </form>
      )}

      {/* TAB 4: Histórico de Auditoria */}
      {activeTab === 'logs' && (
        <div className="space-y-3">
          {logs.length === 0 ? (
            <div className="rounded-xl border border-slate-800/80 bg-slate-900/40 p-6 text-center text-xs text-slate-400">
              Nenhuma movimentação manual registrada em {areaLabel} até o momento.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[680px] text-left text-xs">
                <thead className="border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-400">
                  <tr>
                    <th className="py-2.5 pr-4">Data / Hora</th>
                    <th className="py-2.5 pr-4">Ação</th>
                    <th className="py-2.5 pr-4">Usuário</th>
                    <th className="py-2.5 pr-4">Responsável</th>
                    <th className="py-2.5 pr-4">Motivo</th>
                    <th className="py-2.5">Expiração</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {logs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-900/40">
                      <td className="py-3 pr-4 font-mono-tabular text-slate-400 whitespace-nowrap">
                        {formatPtBrDateTimeFull(log.createdAt)}
                      </td>
                      <td className="py-3 pr-4 font-semibold">
                        <span
                          className={
                            log.action === 'revoke'
                              ? 'text-rose-300'
                              : log.action === 'update'
                                ? 'text-amber-300'
                                : 'text-emerald-300'
                          }
                        >
                          {ACTION_LABEL[log.action]}
                          {log.grantType ? ` · ${MANUAL_GRANT_LABELS[log.grantType]}` : ''}
                        </span>
                      </td>
                      <td className="py-3 pr-4">
                        <p className="font-medium text-white">
                          {resolveSafeFullName(log.userName, 'Usuário NEXUSFIT', log.userEmail)}
                        </p>
                      </td>
                      <td className="py-3 pr-4 text-slate-300">
                        {resolveSafeFullName(log.actorName, 'Responsável NEXUSFIT', log.actorEmail)}
                      </td>
                      <td className="py-3 pr-4 text-slate-300 max-w-xs">
                        {log.reason || '—'}
                      </td>
                      <td className="py-3 font-mono-tabular text-slate-400 whitespace-nowrap">
                        {log.expiresAt ? formatPtBrDateTimeFull(log.expiresAt) : 'Permanente'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
