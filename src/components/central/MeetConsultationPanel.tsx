import {
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  History,
  Link2,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  Unplug,
  Video,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import { useAuth } from '../../context/AuthContext';
import { db, handleFirestoreError, OperationType } from '../../lib/firebase';
import {
  createGoogleMeetSpace,
  listMeetConferenceRecords,
  type MeetConferenceRecord,
} from '../../lib/googleMeet';
import type {
  CentralAreaKey,
  CentralMembershipItem,
  MeetConsultationItem,
} from '../../types/nexus';
import {
  CENTRAL_AREA_LEADS,
  isValidGoogleMeetUrl,
} from '../../utils/nexusLogic';

interface MeetConsultationPanelProps {
  area: CentralAreaKey;
  areaTitle: string;
  canManage: boolean;
  students: CentralMembershipItem[];
  selectedStudentUid: string;
}

function toMs(val: unknown): number {
  if (val && typeof val === 'object' && 'toMillis' in val) {
    return (val as { toMillis: () => number }).toMillis();
  }
  return Date.now();
}

export function MeetConsultationPanel({
  area,
  areaTitle,
  canManage,
  students,
  selectedStudentUid,
}: MeetConsultationPanelProps) {
  const {
    user,
    isVerified,
    meetAccessToken,
    connectGoogleMeetAccount,
    disconnectGoogleMeetAccount,
  } = useAuth();

  const [consultations, setConsultations] = useState<MeetConsultationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [connectingMeet, setConnectingMeet] = useState(false);
  const [generatingLink, setGeneratingLink] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [showForm, setShowForm] = useState(false);
  const [studentUid, setStudentUid] = useState(selectedStudentUid);
  const [title, setTitle] = useState('');
  const [scheduledFor, setScheduledFor] = useState('');
  const [durationMinutes, setDurationMinutes] = useState(45);
  const [meetUrl, setMeetUrl] = useState('');
  const [notes, setNotes] = useState('');

  const [editingMeetId, setEditingMeetId] = useState<string | null>(null);
  const [editingMeetUrl, setEditingMeetUrl] = useState('');

  // Explicit Confirmation Dialog for mutating/destructive operations
  const [confirmAction, setConfirmAction] = useState<
    | { type: 'delete'; id: string; title: string }
    | { type: 'replaceLink'; id: string; title: string; nextUrl: string }
    | null
  >(null);

  // Recent Google Meet conference records from Meet API
  const [records, setRecords] = useState<MeetConferenceRecord[]>([]);
  const [recordsLoading, setRecordsLoading] = useState(false);
  const [showRecords, setShowRecords] = useState(false);

  const designatedLeadEmail = CENTRAL_AREA_LEADS[area];

  useEffect(() => {
    if (selectedStudentUid) {
      setStudentUid(selectedStudentUid);
    }
  }, [selectedStudentUid]);

  const loadConsultations = useCallback(async () => {
    if (!user || !isVerified) {
      setConsultations([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      const q = canManage
        ? query(
            collection(db, 'meetConsultations'),
            where('area', '==', area),
            limit(60)
          )
        : query(
            collection(db, 'meetConsultations'),
            where('studentUid', '==', user.uid),
            where('area', '==', area),
            limit(40)
          );

      const snap = await getDocs(q);
      const list: MeetConsultationItem[] = [];
      snap.forEach((d) => {
        const data = d.data();
        list.push({
          id: d.id,
          area: data.area as CentralAreaKey,
          studentUid: String(data.studentUid || ''),
          studentName: String(data.studentName || 'Aluno'),
          title: String(data.title || 'Consultoria'),
          scheduledFor: String(data.scheduledFor || ''),
          durationMinutes: Number(data.durationMinutes || 45),
          meetUrl: data.meetUrl ? String(data.meetUrl) : undefined,
          status: (data.status as 'scheduled' | 'completed' | 'cancelled') || 'scheduled',
          notes: data.notes ? String(data.notes) : undefined,
          leadEmail: String(data.leadEmail || designatedLeadEmail),
          authorId: String(data.authorId || ''),
          createdAtMs: toMs(data.createdAt),
          updatedAtMs: toMs(data.updatedAt),
        });
      });

      list.sort((a, b) => a.scheduledFor.localeCompare(b.scheduledFor));
      setConsultations(list);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'meetConsultations');
    } finally {
      setLoading(false);
    }
  }, [area, canManage, designatedLeadEmail, isVerified, user]);

  useEffect(() => {
    void loadConsultations();
  }, [loadConsultations]);

  const filteredConsultations =
    canManage && selectedStudentUid && selectedStudentUid !== 'all'
      ? consultations.filter((c) => c.studentUid === selectedStudentUid)
      : consultations;

  const ensureMeetToken = async (): Promise<string | null> => {
    if (meetAccessToken) return meetAccessToken;
    setConnectingMeet(true);
    try {
      const { accessToken } = await connectGoogleMeetAccount(designatedLeadEmail);
      setSuccessMsg('Conta Google Meet conectada com sucesso.');
      return accessToken;
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Não foi possível conectar sua conta ao Google Meet.'
      );
      return null;
    } finally {
      setConnectingMeet(false);
    }
  };

  const handleConnectMeet = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    await ensureMeetToken();
  };

  const handleGenerateMeetSpaceInForm = async () => {
    setErrorMsg(null);
    const token = await ensureMeetToken();
    if (!token) return;

    setGeneratingLink(true);
    try {
      const space = await createGoogleMeetSpace(token, 'TRUSTED');
      setMeetUrl(space.meetingUri);
      setSuccessMsg(
        `Sala Google Meet gerada automaticamente (${space.meetingCode || space.meetingUri}).`
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Erro ao gerar link automático do Google Meet.'
      );
    } finally {
      setGeneratingLink(false);
    }
  };

  const handleGenerateMeetForExisting = async (item: MeetConsultationItem) => {
    setErrorMsg(null);
    const token = await ensureMeetToken();
    if (!token) return;

    setGeneratingLink(true);
    try {
      const space = await createGoogleMeetSpace(token, 'TRUSTED');
      if (item.meetUrl) {
        setConfirmAction({
          type: 'replaceLink',
          id: item.id,
          title: item.title,
          nextUrl: space.meetingUri,
        });
      } else {
        await updateDoc(doc(db, 'meetConsultations', item.id), {
          meetUrl: space.meetingUri,
          updatedAt: serverTimestamp(),
        });
        setSuccessMsg(`Link do Google Meet publicado para "${item.title}".`);
        await loadConsultations();
      }
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Erro ao gerar link no Google Meet.'
      );
    } finally {
      setGeneratingLink(false);
    }
  };

  const handleLoadConferenceRecords = async () => {
    setErrorMsg(null);
    const token = await ensureMeetToken();
    if (!token) return;
    setShowRecords(true);
    setRecordsLoading(true);
    try {
      const recs = await listMeetConferenceRecords(token);
      setRecords(recs);
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Não foi possível carregar o histórico do Google Meet.'
      );
    } finally {
      setRecordsLoading(false);
    }
  };

  const handleCreateConsultation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !canManage) return;
    setErrorMsg(null);
    setSuccessMsg(null);

    const targetUid = studentUid === 'all' ? students[0]?.uid || '' : studentUid;
    const targetStudent = students.find((s) => s.uid === targetUid);
    if (!targetUid || !targetStudent) {
      setErrorMsg('Selecione um aluno cadastrado antes de agendar.');
      return;
    }
    if (title.trim().length < 2) {
      setErrorMsg('Informe o título da consultoria ou mentoria.');
      return;
    }
    if (!scheduledFor.trim()) {
      setErrorMsg('Informe a data e horário da chamada.');
      return;
    }
    if (!isValidGoogleMeetUrl(meetUrl)) {
      setErrorMsg(
        'Informe uma URL válida do Google Meet (ex.: https://meet.google.com/abc-defg-hij) ou gere automaticamente.'
      );
      return;
    }

    setSaving(true);
    try {
      let resolvedMeetUrl = meetUrl.trim();
      // If connected to Google Meet and field was left blank, auto-generate a real Meet space
      if (!resolvedMeetUrl && meetAccessToken) {
        const space = await createGoogleMeetSpace(meetAccessToken, 'TRUSTED');
        resolvedMeetUrl = space.meetingUri;
      }

      const payload: Record<string, unknown> = {
        area,
        studentUid: targetStudent.uid,
        studentName: targetStudent.displayName.slice(0, 80),
        title: title.trim().slice(0, 140),
        scheduledFor: scheduledFor.trim(),
        durationMinutes: Math.min(180, Math.max(15, Number(durationMinutes) || 45)),
        status: 'scheduled',
        leadEmail: designatedLeadEmail,
        authorId: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (resolvedMeetUrl) payload.meetUrl = resolvedMeetUrl.slice(0, 500);
      if (notes.trim()) payload.notes = notes.trim().slice(0, 1000);

      await addDoc(collection(db, 'meetConsultations'), payload);
      setTitle('');
      setScheduledFor('');
      setMeetUrl('');
      setNotes('');
      setShowForm(false);
      setSuccessMsg(
        resolvedMeetUrl
          ? 'Atendimento agendado com link automático do Google Meet publicado para o aluno.'
          : 'Atendimento agendado e disponibilizado para o aluno.'
      );
      await loadConsultations();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'meetConsultations');
    } finally {
      setSaving(false);
    }
  };

  const handleRequestSaveEditedLink = async (item: MeetConsultationItem) => {
    if (!canManage) return;
    if (!isValidGoogleMeetUrl(editingMeetUrl)) {
      setErrorMsg('URL inválida. Utilize um link https://meet.google.com/...');
      return;
    }
    const cleanNext = editingMeetUrl.trim();
    if (item.meetUrl && item.meetUrl !== cleanNext) {
      setConfirmAction({
        type: 'replaceLink',
        id: item.id,
        title: item.title,
        nextUrl: cleanNext,
      });
      return;
    }
    setSaving(true);
    setErrorMsg(null);
    try {
      await updateDoc(doc(db, 'meetConsultations', item.id), {
        meetUrl: cleanNext,
        updatedAt: serverTimestamp(),
      });
      setEditingMeetId(null);
      setEditingMeetUrl('');
      await loadConsultations();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `meetConsultations/${item.id}`);
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmMutation = async () => {
    if (!confirmAction || !canManage) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      if (confirmAction.type === 'delete') {
        await deleteDoc(doc(db, 'meetConsultations', confirmAction.id));
        setSuccessMsg(`Agendamento "${confirmAction.title}" removido.`);
      } else if (confirmAction.type === 'replaceLink') {
        await updateDoc(doc(db, 'meetConsultations', confirmAction.id), {
          meetUrl: confirmAction.nextUrl,
          updatedAt: serverTimestamp(),
        });
        setEditingMeetId(null);
        setEditingMeetUrl('');
        setSuccessMsg(`Link do Google Meet atualizado para "${confirmAction.title}".`);
      }
      setConfirmAction(null);
      await loadConsultations();
    } catch (err) {
      handleFirestoreError(
        err,
        confirmAction.type === 'delete' ? OperationType.DELETE : OperationType.UPDATE,
        `meetConsultations/${confirmAction.id}`
      );
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (
    itemId: string,
    status: 'scheduled' | 'completed' | 'cancelled'
  ) => {
    if (!canManage) return;
    setSaving(true);
    try {
      await updateDoc(doc(db, 'meetConsultations', itemId), {
        status,
        updatedAt: serverTimestamp(),
      });
      await loadConsultations();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `meetConsultations/${itemId}`);
    } finally {
      setSaving(false);
    }
  };

  const formatScheduledDate = (raw: string) => {
    const ms = Date.parse(raw);
    if (Number.isNaN(ms)) return raw;
    return new Intl.DateTimeFormat('pt-BR', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(ms));
  };

  return (
    <section className="space-y-5">
      <div className="nexus-glass rounded-2xl p-5 sm:p-6 space-y-5">
        {/* Header + Independent Google Meet Account Connection */}
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-sky-400">
              <Video className="h-4 w-4" aria-hidden="true" />
              <span className="text-xs font-semibold uppercase tracking-wider">
                Consultorias &amp; Google Meet · {areaTitle}
              </span>
            </div>
            <h3 className="font-display text-xl sm:text-2xl font-bold uppercase text-white">
              Agenda e Salas Automáticas Google Meet
            </h3>
            <p className="text-xs sm:text-sm text-slate-300">
              Agenda individual da área integrada ao Google Meet para consultorias e mentorias.
            </p>
          </div>

          {canManage && (
            <div className="flex flex-wrap items-center gap-2.5">
              {!meetAccessToken ? (
                <button
                  type="button"
                  disabled={connectingMeet}
                  onClick={() => void handleConnectMeet()}
                  className="inline-flex items-center gap-2.5 rounded-lg bg-white px-3.5 py-2 text-xs font-semibold text-slate-900 shadow-sm hover:bg-slate-100 disabled:opacity-60 transition-colors"
                >
                  <svg className="h-4 w-4 shrink-0" viewBox="0 0 48 48" aria-hidden="true">
                    <path
                      fill="#EA4335"
                      d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                    />
                    <path
                      fill="#4285F4"
                      d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                    />
                    <path
                      fill="#34A853"
                      d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                    />
                  </svg>
                  <span>
                    {connectingMeet ? 'Conectando...' : 'Conectar Google Meet'}
                  </span>
                </button>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/35 bg-emerald-500/15 px-3 py-2 text-xs font-semibold text-emerald-300">
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="truncate max-w-[200px]">
                      Google Meet conectado
                    </span>
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleLoadConferenceRecords()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-slate-300 hover:text-white"
                  >
                    <History className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Histórico Meet</span>
                  </button>
                  <button
                    type="button"
                    onClick={disconnectGoogleMeetAccount}
                    aria-label="Desconectar sessão do Google Meet"
                    title="Desconectar Google Meet"
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-2 text-xs text-slate-400 hover:text-white"
                  >
                    <Unplug className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              )}

              <button
                type="button"
                onClick={() => setShowForm((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-3.5 py-2 text-xs font-bold uppercase tracking-wider text-slate-950 hover:bg-sky-400 transition-colors"
              >
                {showForm ? (
                  <>
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Fechar</span>
                  </>
                ) : (
                  <>
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Agendar Chamada</span>
                  </>
                )}
              </button>
            </div>
          )}
        </div>

        {errorMsg && (
          <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
            {errorMsg}
          </div>
        )}
        {successMsg && (
          <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200">
            {successMsg}
          </div>
        )}

        {/* Recent Conference Records from Google Meet API */}
        {canManage && showRecords && (
          <div className="rounded-xl border border-slate-800 bg-slate-950/80 p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold uppercase tracking-wider text-sky-300">
                Conferências Recentes da Conta Google Meet
              </p>
              <button
                type="button"
                onClick={() => setShowRecords(false)}
                className="text-xs text-slate-400 hover:text-white"
              >
                Fechar
              </button>
            </div>
            {recordsLoading ? (
              <div className="h-12 rounded-lg bg-slate-900 animate-pulse" />
            ) : records.length === 0 ? (
              <p className="text-xs text-slate-400">
                Nenhuma conferência concluída registrada recentemente nesta conta Google Meet.
              </p>
            ) : (
              <div className="space-y-2 text-xs">
                {records.map((rec) => (
                  <div
                    key={rec.name}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 px-3 py-2 text-slate-300 tabular-nums"
                  >
                    <span className="font-mono text-sky-300 truncate">{rec.name}</span>
                    <span>
                      {rec.startTime ? formatScheduledDate(rec.startTime) : 'Em andamento'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Create Consultation Form */}
        {canManage && showForm && (
          <form
            onSubmit={handleCreateConsultation}
            className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 sm:p-5 space-y-4"
          >
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Aluno *
                </label>
                <select
                  value={studentUid}
                  onChange={(e) => setStudentUid(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white focus:border-sky-400 focus:outline-none"
                  required
                >
                  <option value="">Selecione um aluno</option>
                  {students.map((st) => (
                    <option key={st.uid} value={st.uid}>
                      {st.displayName} ({st.email})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Título da Chamada *
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Ex.: Check-in Quinzenal / Ajuste de Protocolo"
                  maxLength={140}
                  required
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white focus:border-sky-400 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Data e Horário *
                </label>
                <input
                  type="datetime-local"
                  value={scheduledFor}
                  onChange={(e) => setScheduledFor(e.target.value)}
                  required
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white tabular-nums focus:border-sky-400 focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Duração (minutos)
                </label>
                <input
                  type="number"
                  min={15}
                  max={180}
                  value={durationMinutes}
                  onChange={(e) => setDurationMinutes(Number(e.target.value))}
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white tabular-nums focus:border-sky-400 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                <label className="block text-xs font-semibold text-slate-300">
                  Link Automático do Google Meet
                </label>
                <button
                  type="button"
                  disabled={generatingLink || connectingMeet}
                  onClick={() => void handleGenerateMeetSpaceInForm()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/40 bg-sky-500/15 px-3 py-1 text-xs font-semibold text-sky-300 hover:bg-sky-500 hover:text-slate-950 disabled:opacity-60 transition-colors"
                >
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    {generatingLink
                      ? 'Gerando Sala...'
                      : 'Gerar Link Automático no Google Meet'}
                  </span>
                </button>
              </div>
              <input
                type="url"
                value={meetUrl}
                onChange={(e) => setMeetUrl(e.target.value)}
                placeholder="Clique no botão acima para gerar automaticamente (ou cole https://meet.google.com/...)"
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white font-mono focus:border-sky-400 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                Pauta / Observações
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                maxLength={1000}
                placeholder="Orientações prévias para o aluno antes da chamada..."
                className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white focus:border-sky-400 focus:outline-none"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-sky-500 px-4 py-2 text-xs font-bold uppercase tracking-wider text-slate-950 hover:bg-sky-400 disabled:opacity-60 transition-colors"
              >
                {saving ? 'Salvando...' : 'Publicar Agendamento'}
              </button>
            </div>
          </form>
        )}

        {/* Consultations List */}
        {loading ? (
          <div className="space-y-3">
            {[1, 2].map((idx) => (
              <div
                key={idx}
                className="h-20 rounded-xl border border-slate-800/80 bg-slate-900/50 animate-pulse"
              />
            ))}
          </div>
        ) : filteredConsultations.length === 0 ? (
          <div className="rounded-xl border border-slate-800/80 bg-slate-950/60 p-6 text-center space-y-1.5">
            <Calendar className="h-6 w-6 text-slate-500 mx-auto" aria-hidden="true" />
            <p className="text-sm font-semibold text-slate-200">
              Nenhuma chamada agendada nesta área
            </p>
            <p className="text-xs text-slate-400">
              {canManage
                ? 'Conecte sua conta Google Meet e clique em "Agendar Chamada" para gerar e publicar o link automático para o aluno.'
                : 'Quando seu acompanhamento agendar uma chamada ou mentoria, o horário e o link oficial do Google Meet aparecerão aqui.'}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredConsultations.map((item) => {
              const statusColor =
                item.status === 'completed'
                  ? 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10'
                  : item.status === 'cancelled'
                    ? 'text-rose-400 border-rose-500/30 bg-rose-500/10'
                    : 'text-sky-300 border-sky-400/30 bg-sky-500/10';
              const statusLabel =
                item.status === 'completed'
                  ? 'Concluída'
                  : item.status === 'cancelled'
                    ? 'Cancelada'
                    : 'Agendada';

              return (
                <div
                  key={item.id}
                  className="rounded-xl border border-slate-800 bg-slate-950/70 p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span
                          className={`rounded px-2 py-0.5 font-semibold border ${statusColor}`}
                        >
                          {statusLabel}
                        </span>
                        <span className="text-slate-400 tabular-nums inline-flex items-center gap-1">
                          <Clock className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
                          {formatScheduledDate(item.scheduledFor)} · {item.durationMinutes}{' '}
                          min
                        </span>
                      </div>
                      <h4 className="text-sm sm:text-base font-bold text-white">
                        {item.title}
                      </h4>
                      {canManage && (
                        <p className="text-xs text-slate-400">
                          Aluno:{' '}
                          <span className="text-slate-200 font-medium">
                            {item.studentName}
                          </span>
                        </p>
                      )}
                      {item.notes && (
                        <p className="text-xs text-slate-300 leading-relaxed pt-1">
                          {item.notes}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {item.meetUrl && item.status !== 'cancelled' && (
                        <a
                          href={item.meetUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-3.5 py-2 text-xs font-bold uppercase tracking-wider text-slate-950 hover:bg-sky-400 transition-colors"
                        >
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Entrar no Meet</span>
                        </a>
                      )}

                      {canManage && (
                        <>
                          <button
                            type="button"
                            disabled={generatingLink || connectingMeet}
                            onClick={() => void handleGenerateMeetForExisting(item)}
                            className="inline-flex items-center gap-1 rounded-lg border border-sky-400/35 bg-sky-500/10 px-2.5 py-1.5 text-xs font-semibold text-sky-300 hover:bg-sky-500/20 disabled:opacity-60"
                          >
                            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{item.meetUrl ? 'Nova Sala Meet' : 'Gerar Meet'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingMeetId(item.id);
                              setEditingMeetUrl(item.meetUrl || '');
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs text-slate-300 hover:text-white hover:border-slate-500"
                          >
                            <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Editar URL</span>
                          </button>
                          {item.status === 'scheduled' && (
                            <button
                              type="button"
                              onClick={() => void handleStatusChange(item.id, 'completed')}
                              className="inline-flex items-center gap-1 rounded-lg border border-emerald-500/35 px-2.5 py-1.5 text-xs text-emerald-300 hover:bg-emerald-500/15"
                            >
                              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Concluir</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setConfirmAction({
                                type: 'delete',
                                id: item.id,
                                title: item.title,
                              })
                            }
                            aria-label="Excluir agendamento"
                            className="rounded-lg border border-slate-800 p-1.5 text-slate-400 hover:text-rose-400 hover:border-rose-500/40"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {canManage && editingMeetId === item.id && (
                    <div className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-slate-800/80">
                      <input
                        type="url"
                        value={editingMeetUrl}
                        onChange={(e) => setEditingMeetUrl(e.target.value)}
                        placeholder="https://meet.google.com/xxx-yyyy-zzz"
                        className="flex-1 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-white font-mono focus:border-sky-400 focus:outline-none"
                      />
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => void handleRequestSaveEditedLink(item)}
                          disabled={saving}
                          className="rounded-lg bg-sky-500 px-3 py-1.5 text-xs font-bold text-slate-950"
                        >
                          Salvar Link
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingMeetId(null)}
                          className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300"
                        >
                          Cancelar
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Explicit Confirmation Modal for Destructive / Mutating Operations */}
      {confirmAction && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="nexus-glass w-full max-w-md rounded-2xl p-6 space-y-4 border border-slate-700">
            <h4 className="font-display text-xl font-bold uppercase text-white">
              {confirmAction.type === 'delete'
                ? 'Excluir Agendamento'
                : 'Atualizar Link do Google Meet'}
            </h4>
            <p className="text-sm text-slate-300 leading-relaxed">
              {confirmAction.type === 'delete'
                ? `Tem certeza de que deseja excluir permanentemente a chamada "${confirmAction.title}"? O aluno deixará de visualizar este horário.`
                : `Deseja substituir o link do Google Meet da chamada "${confirmAction.title}" pelo novo endereço ${confirmAction.nextUrl}?`}
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setConfirmAction(null)}
                className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300 hover:text-white"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleConfirmMutation()}
                className={`rounded-lg px-4 py-2 text-xs font-bold uppercase tracking-wider text-white ${
                  confirmAction.type === 'delete'
                    ? 'bg-rose-600 hover:bg-rose-500'
                    : 'bg-sky-500 text-slate-950 hover:bg-sky-400'
                }`}
              >
                {saving
                  ? 'Processando...'
                  : confirmAction.type === 'delete'
                    ? 'Confirmar Exclusão'
                    : 'Confirmar Atualização'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
