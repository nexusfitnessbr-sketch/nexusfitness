import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  ClipboardList,
  Dumbbell,
  FilePlus2,
  GitCompare,
  Lock,
  MessageSquareText,
  Pencil,
  Scale,
  Trash2,
  Upload,
  Video,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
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
import { AreaPricingSection } from '../components/central/AreaPricingSection';
import { AreaSalesPanel } from '../components/central/AreaSalesPanel';
import { CategoryAccessManager } from '../components/central/CategoryAccessManager';
import { MeetConsultationPanel } from '../components/central/MeetConsultationPanel';
import { ProtectedEvolutionImage } from '../components/central/ProtectedEvolutionImage';
import { StudentMultiSelector } from '../components/central/StudentMultiSelector';
import { useAuth } from '../context/AuthContext';
import { useCentralMembership } from '../hooks/useCentralMembership';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import type {
  EvolutionEntryItem,
  EvolutionPoseLabel,
  NexusRoute,
  TrainingProtocolItem,
} from '../types/nexus';
import {
  canManageCentralArea,
  canUserViewDelivery,
  CENTRAL_AREA_LEADS,
  computeEvolutionDelta,
  formatPortugueseDate,
  resolveSafeFullName,
} from '../utils/nexusLogic';

interface CentralTreinamentoPageProps {
  onNavigate: (route: NexusRoute) => void;
  onOpenAuth: () => void;
}

type TreinamentoTab = 'protocolos' | 'evolucao' | 'meet';

function toMs(val: unknown): number {
  if (val && typeof val === 'object' && 'toMillis' in val) {
    return (val as { toMillis: () => number }).toMillis();
  }
  return Date.now();
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Falha ao ler arquivo de imagem.'));
    reader.readAsDataURL(file);
  });
}

export function CentralTreinamentoPage({
  onNavigate,
  onOpenAuth,
}: CentralTreinamentoPageProps) {
  const { user, profile, isAdmin, isVerified, centralLeadArea, getIdToken } = useAuth();
  const {
    myMembership,
    students,
    loading: membershipLoading,
    registerMyMembership,
    reloadMembership,
  } = useCentralMembership();

  const canManage = canManageCentralArea(
    user?.email,
    isVerified,
    isAdmin,
    'treinamento'
  );
  const hasStudentAccess = Boolean(
    canManage || (isVerified && myMembership?.treinamentoEnabled)
  );

  const [activeTab, setActiveTab] = useState<TreinamentoTab>('protocolos');
  const [selectedStudentUid, setSelectedStudentUid] = useState<string>('all');

  const [protocols, setProtocols] = useState<TrainingProtocolItem[]>([]);
  const [evolutions, setEvolutions] = useState<EvolutionEntryItem[]>([]);
  const [dataLoading, setDataLoading] = useState(true);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Protocol Composer & Multi-Recipient Delivery State (Lead / Admin)
  const [showProtocolForm, setShowProtocolForm] = useState(false);
  const [editingProtocol, setEditingProtocol] = useState<TrainingProtocolItem | null>(null);
  const [deletingProtocolId, setDeletingProtocolId] = useState<string | null>(null);
  const [selectedRecipientUids, setSelectedRecipientUids] = useState<string[]>([]);
  const [selectedRecipientMeta, setSelectedRecipientMeta] = useState<
    Record<string, { name: string; email: string }>
  >({});
  const [protoTitle, setProtoTitle] = useState('');
  const [protoObjective, setProtoObjective] = useState('');
  const [protoSplit, setProtoSplit] = useState('ABCDE · 5x Semana');
  const [protoFrequency, setProtoFrequency] = useState('5 dias / semana');
  const [protoExercises, setProtoExercises] = useState('');
  const [protoNotes, setProtoNotes] = useState('');
  const [savingProtocol, setSavingProtocol] = useState(false);

  // Evolution Upload State
  const [showEvoForm, setShowEvoForm] = useState(false);
  const [evoDate, setEvoDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [evoPose, setEvoPose] = useState<EvolutionPoseLabel>('Frente');
  const [evoWeight, setEvoWeight] = useState('');
  const [evoBodyFat, setEvoBodyFat] = useState('');
  const [evoWaist, setEvoWaist] = useState('');
  const [evoChest, setEvoChest] = useState('');
  const [evoArm, setEvoArm] = useState('');
  const [evoThigh, setEvoThigh] = useState('');
  const [evoNotes, setEvoNotes] = useState('');
  const [evoFile, setEvoFile] = useState<File | null>(null);
  const [uploadingEvo, setUploadingEvo] = useState(false);

  // Evolution Photo Period Comparison State
  const [compareBeforeId, setCompareBeforeId] = useState<string>('');
  const [compareAfterId, setCompareAfterId] = useState<string>('');

  // Professional Review State on Evolution Entries
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [reviewNoteDraft, setReviewNoteDraft] = useState('');

  useEffect(() => {
    if (!canManage && user) {
      setSelectedStudentUid(user.uid);
    }
  }, [canManage, user]);

  const activeTargetUid = canManage
    ? selectedStudentUid === 'all'
      ? ''
      : selectedStudentUid
    : user?.uid || '';

  const meetTargetUid = canManage
    ? activeTargetUid || students.find((s) => s.treinamentoEnabled)?.uid || students[0]?.uid || user?.uid || ''
    : user?.uid || '';

  const loadTrainingData = useCallback(async () => {
    if (!user || !isVerified || !hasStudentAccess) {
      setProtocols([]);
      setEvolutions([]);
      setDataLoading(false);
      return;
    }

    setDataLoading(true);
    try {
      const protoQ = canManage
        ? activeTargetUid
          ? query(
              collection(db, 'trainingProtocols'),
              where('studentUid', '==', activeTargetUid),
              limit(60)
            )
          : query(collection(db, 'trainingProtocols'), limit(60))
        : query(
            collection(db, 'trainingProtocols'),
            where('studentUid', '==', user.uid),
            limit(60)
          );

      const evoQ = canManage
        ? activeTargetUid
          ? query(
              collection(db, 'evolutionEntries'),
              where('studentUid', '==', activeTargetUid),
              limit(50)
            )
          : query(collection(db, 'evolutionEntries'), limit(50))
        : query(
            collection(db, 'evolutionEntries'),
            where('studentUid', '==', user.uid),
            limit(50)
          );

      const token = await getIdToken().catch(() => null);
      const deliveryQuery =
        canManage && activeTargetUid
          ? `?recipientUid=${encodeURIComponent(activeTargetUid)}`
          : '';

      const [protoSnap, evoSnap, supabaseDeliveriesResp] = await Promise.all([
        getDocs(protoQ),
        getDocs(evoQ),
        token
          ? fetch(`/api/central/treinamento/deliveries${deliveryQuery}`, {
              headers: { Authorization: `Bearer ${token}` },
            }).catch(() => null)
          : Promise.resolve(null),
      ]);

      const supabaseProtos: TrainingProtocolItem[] = [];
      if (supabaseDeliveriesResp && supabaseDeliveriesResp.ok) {
        const dJson = (await supabaseDeliveriesResp.json().catch(() => ({}))) as {
          deliveries?: TrainingProtocolItem[];
        };
        if (Array.isArray(dJson.deliveries)) {
          for (const item of dJson.deliveries) {
            if (
              canUserViewDelivery({
                viewerUid: user.uid,
                recipientUid: item.studentUid,
                isAdmin,
                viewerLeadArea: centralLeadArea,
                deliveryArea: 'treinamento',
              })
            ) {
              supabaseProtos.push({ ...item, source: 'supabase' });
            }
          }
        }
      }

      const firestoreProtos: TrainingProtocolItem[] = [];
      protoSnap.forEach((d) => {
        const data = d.data();
        const studentUid = String(data.studentUid || '');
        if (
          !canUserViewDelivery({
            viewerUid: user.uid,
            recipientUid: studentUid,
            isAdmin,
            viewerLeadArea: centralLeadArea,
            deliveryArea: 'treinamento',
          })
        )
          return;
        const createdAtMs = toMs(data.createdAt);
        firestoreProtos.push({
          id: d.id,
          studentUid,
          studentName: String(data.studentName || 'Aluno'),
          title: String(data.title || ''),
          objective: String(data.objective || ''),
          splitLabel: String(data.splitLabel || ''),
          weeklyFrequency: String(data.weeklyFrequency || ''),
          exercisesText: String(data.exercisesText || ''),
          professionalNotes: data.professionalNotes
            ? String(data.professionalNotes)
            : undefined,
          status: (data.status as 'active' | 'archived') || 'active',
          leadEmail: String(data.leadEmail || CENTRAL_AREA_LEADS.treinamento),
          senderName: data.senderName
            ? resolveSafeFullName(String(data.senderName), 'Treinador NEXUSFIT')
            : undefined,
          authorId: String(data.authorId || ''),
          sentAtMs: createdAtMs,
          createdAtMs,
          updatedAtMs: toMs(data.updatedAt),
          source: 'firestore',
        });
      });

      const mergedProtos = [...supabaseProtos, ...firestoreProtos].sort(
        (a, b) => b.updatedAtMs - a.updatedAtMs
      );
      setProtocols(mergedProtos);

      const loadedEvos: EvolutionEntryItem[] = [];
      evoSnap.forEach((d) => {
        const data = d.data();
        loadedEvos.push({
          id: d.id,
          studentUid: String(data.studentUid || ''),
          studentName: String(data.studentName || 'Aluno'),
          recordedDate: String(data.recordedDate || ''),
          poseLabel: (data.poseLabel as EvolutionPoseLabel) || 'Frente',
          weightKg: typeof data.weightKg === 'number' ? data.weightKg : undefined,
          bodyFatPct: typeof data.bodyFatPct === 'number' ? data.bodyFatPct : undefined,
          waistCm: typeof data.waistCm === 'number' ? data.waistCm : undefined,
          chestCm: typeof data.chestCm === 'number' ? data.chestCm : undefined,
          armCm: typeof data.armCm === 'number' ? data.armCm : undefined,
          thighCm: typeof data.thighCm === 'number' ? data.thighCm : undefined,
          photoUrl: String(data.photoUrl || ''),
          storagePath: String(data.storagePath || ''),
          studentNotes: data.studentNotes ? String(data.studentNotes) : undefined,
          professionalNotes: data.professionalNotes
            ? String(data.professionalNotes)
            : undefined,
          reviewedBy: data.reviewedBy ? String(data.reviewedBy) : undefined,
          createdAtMs: toMs(data.createdAt),
          updatedAtMs: toMs(data.updatedAt),
        });
      });
      loadedEvos.sort((a, b) => b.recordedDate.localeCompare(a.recordedDate));
      setEvolutions(loadedEvos);

      if (loadedEvos.length >= 2) {
        setCompareAfterId((prev) =>
          loadedEvos.some((e) => e.id === prev) ? prev : loadedEvos[0].id
        );
        setCompareBeforeId((prev) =>
          loadedEvos.some((e) => e.id === prev)
            ? prev
            : loadedEvos[loadedEvos.length - 1].id
        );
      } else if (loadedEvos.length === 1) {
        setCompareAfterId(loadedEvos[0].id);
        setCompareBeforeId(loadedEvos[0].id);
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'trainingProtocols');
    } finally {
      setDataLoading(false);
    }
  }, [activeTargetUid, canManage, centralLeadArea, getIdToken, hasStudentAccess, isAdmin, isVerified, user]);

  useEffect(() => {
    void loadTrainingData();
  }, [loadTrainingData]);

  const compareBefore = useMemo(
    () => evolutions.find((e) => e.id === compareBeforeId) || null,
    [compareBeforeId, evolutions]
  );
  const compareAfter = useMemo(
    () => evolutions.find((e) => e.id === compareAfterId) || null,
    [compareAfterId, evolutions]
  );
  const evolutionDelta = useMemo(() => {
    if (!compareBefore || !compareAfter) return null;
    return computeEvolutionDelta(compareBefore, compareAfter);
  }, [compareAfter, compareBefore]);

  const resetProtocolForm = () => {
    setEditingProtocol(null);
    setProtoTitle('');
    setProtoObjective('');
    setProtoSplit('ABCDE · 5x Semana');
    setProtoFrequency('5 dias / semana');
    setProtoExercises('');
    setProtoNotes('');
    setSelectedRecipientUids([]);
    setSelectedRecipientMeta({});
    setShowProtocolForm(false);
  };

  const openCreateProtocolForm = () => {
    if (showProtocolForm && !editingProtocol) {
      resetProtocolForm();
      return;
    }
    setEditingProtocol(null);
    setProtoTitle('');
    setProtoObjective('');
    setProtoSplit('ABCDE · 5x Semana');
    setProtoFrequency('5 dias / semana');
    setProtoExercises('');
    setProtoNotes('');
    if (activeTargetUid) {
      const preStudent = students.find((s) => s.uid === activeTargetUid);
      setSelectedRecipientUids([activeTargetUid]);
      if (preStudent) {
        setSelectedRecipientMeta({
          [activeTargetUid]: { name: preStudent.displayName, email: preStudent.email },
        });
      }
    } else {
      setSelectedRecipientUids([]);
      setSelectedRecipientMeta({});
    }
    setShowProtocolForm(true);
  };

  const openEditProtocolForm = (item: TrainingProtocolItem) => {
    setErrorMsg(null);
    setFeedbackMsg(null);
    setEditingProtocol(item);
    setProtoTitle(item.title);
    setProtoObjective(item.objective);
    setProtoSplit(item.splitLabel);
    setProtoFrequency(item.weeklyFrequency);
    setProtoExercises(item.exercisesText);
    setProtoNotes(item.professionalNotes || '');
    setSelectedRecipientUids([item.studentUid]);
    setShowProtocolForm(true);
  };

  const handleSaveProtocol = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !canManage) return;
    setErrorMsg(null);
    setFeedbackMsg(null);

    if (editingProtocol) {
      setSavingProtocol(true);
      try {
        if (editingProtocol.source === 'supabase') {
          const token = await getIdToken();
          if (!token) throw new Error('Sessão expirada. Entre novamente.');
          const resp = await fetch(
            `/api/central/treinamento/deliveries/${encodeURIComponent(editingProtocol.id)}`,
            {
              method: 'PATCH',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({
                title: protoTitle.trim().slice(0, 140),
                objective: protoObjective.trim().slice(0, 160),
                splitLabel: protoSplit.trim().slice(0, 60),
                weeklyFrequency: protoFrequency.trim().slice(0, 40),
                exercisesText: protoExercises.trim().slice(0, 6000),
                professionalNotes: protoNotes.trim().slice(0, 2000) || null,
              }),
            }
          );
          if (!resp.ok) {
            const errJson = (await resp.json().catch(() => ({}))) as { error?: string };
            throw new Error(errJson.error || 'Não foi possível atualizar a ficha de treino.');
          }
        } else {
          const updatePayload: Record<string, unknown> = {
            title: protoTitle.trim().slice(0, 140),
            objective: protoObjective.trim().slice(0, 160),
            splitLabel: protoSplit.trim().slice(0, 60),
            weeklyFrequency: protoFrequency.trim().slice(0, 40),
            exercisesText: protoExercises.trim().slice(0, 6000),
            updatedAt: serverTimestamp(),
          };
          if (protoNotes.trim()) {
            updatePayload.professionalNotes = protoNotes.trim().slice(0, 2000);
          }
          await updateDoc(doc(db, 'trainingProtocols', editingProtocol.id), updatePayload);
        }

        resetProtocolForm();
        setFeedbackMsg('Ficha de treino atualizada com sucesso.');
        await loadTrainingData();
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : 'Erro ao atualizar a ficha de treino.'
        );
      } finally {
        setSavingProtocol(false);
      }
      return;
    }

    const recipients = Array.from(new Set(selectedRecipientUids));
    if (recipients.length === 0) {
      setErrorMsg('Selecione pelo menos um aluno para enviar a ficha de treino.');
      return;
    }

    setSavingProtocol(true);
    try {
      const token = await getIdToken();
      let persistedViaSupabase = false;

      if (token) {
        const resp = await fetch('/api/central/treinamento/deliveries', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            recipientUids: recipients,
            recipientsMeta: selectedRecipientMeta,
            senderName: resolveSafeFullName(
              profile?.displayName || user.displayName,
              'Treinador NEXUSFIT',
              user.email
            ),
            title: protoTitle.trim().slice(0, 140),
            objective: protoObjective.trim().slice(0, 160),
            splitLabel: protoSplit.trim().slice(0, 60),
            weeklyFrequency: protoFrequency.trim().slice(0, 40),
            exercisesText: protoExercises.trim().slice(0, 6000),
            professionalNotes: protoNotes.trim().slice(0, 2000) || undefined,
          }),
        });
        if (resp.ok) {
          const data = (await resp.json().catch(() => ({}))) as {
            supabaseTableReady?: boolean;
          };
          persistedViaSupabase = Boolean(data.supabaseTableReady);
        } else if (resp.status >= 400 && resp.status < 500) {
          const errJson = (await resp.json().catch(() => ({}))) as { error?: string };
          throw new Error(errJson.error || 'Não foi possível enviar a ficha.');
        }
      }

      if (!persistedViaSupabase) {
        await Promise.all(
          recipients.map((uid) => {
            const st = students.find((s) => s.uid === uid);
            const meta = selectedRecipientMeta[uid];
            const targetName =
              meta?.name || st?.displayName || 'Aluno NEXUSFIT';
            const payload: Record<string, unknown> = {
              studentUid: uid,
              studentName: resolveSafeFullName(targetName, 'Aluno NEXUSFIT').slice(0, 80),
              title: protoTitle.trim().slice(0, 140),
              objective: protoObjective.trim().slice(0, 160),
              splitLabel: protoSplit.trim().slice(0, 60),
              weeklyFrequency: protoFrequency.trim().slice(0, 40),
              exercisesText: protoExercises.trim().slice(0, 6000),
              status: 'active',
              senderName: resolveSafeFullName(
                profile?.displayName || user.displayName,
                'Treinador NEXUSFIT',
                user.email
              ).slice(0, 80),
              leadEmail: (user.email || CENTRAL_AREA_LEADS.treinamento).slice(0, 254),
              authorId: user.uid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            };
            if (protoNotes.trim()) {
              payload.professionalNotes = protoNotes.trim().slice(0, 2000);
            }
            return addDoc(collection(db, 'trainingProtocols'), payload);
          })
        );
      }

      resetProtocolForm();
      setFeedbackMsg(
        recipients.length === 1
          ? 'Ficha de treino enviada individualmente para o aluno selecionado.'
          : `Ficha de treino enviada para ${recipients.length} alunos selecionados.`
      );
      await loadTrainingData();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Não foi possível enviar a ficha de treino.'
      );
    } finally {
      setSavingProtocol(false);
    }
  };

  const handleToggleProtocolStatus = async (item: TrainingProtocolItem) => {
    if (!canManage) return;
    const nextStatus = item.status === 'active' ? 'archived' : 'active';
    try {
      if (item.source === 'supabase') {
        const token = await getIdToken();
        if (!token) throw new Error('Sessão expirada.');
        const resp = await fetch(
          `/api/central/treinamento/deliveries/${encodeURIComponent(item.id)}`,
          {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ status: nextStatus }),
          }
        );
        if (!resp.ok) throw new Error('Falha ao atualizar status.');
      } else {
        await updateDoc(doc(db, 'trainingProtocols', item.id), {
          status: nextStatus,
          updatedAt: serverTimestamp(),
        });
      }
      await loadTrainingData();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Não foi possível alterar o status da ficha.'
      );
    }
  };

  const handleDeleteProtocol = async (item: TrainingProtocolItem) => {
    if (!canManage) return;
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      if (item.source === 'supabase') {
        const token = await getIdToken();
        if (!token) throw new Error('Sessão expirada.');
        const resp = await fetch(
          `/api/central/treinamento/deliveries/${encodeURIComponent(item.id)}`,
          {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${token}` },
          }
        );
        if (!resp.ok) throw new Error('Falha ao excluir ficha enviada.');
      } else {
        await deleteDoc(doc(db, 'trainingProtocols', item.id));
      }
      setDeletingProtocolId(null);
      setFeedbackMsg('Ficha de treino excluída com sucesso.');
      await loadTrainingData();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Não foi possível excluir a ficha de treino.'
      );
    }
  };

  const handleUploadEvolution = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !hasStudentAccess) return;
    setErrorMsg(null);
    setFeedbackMsg(null);

    if (!evoFile) {
      setErrorMsg('Selecione uma fotografia para registrar sua evolução.');
      return;
    }

    const targetUid = canManage ? activeTargetUid || user.uid : user.uid;
    const targetStudent = students.find((s) => s.uid === targetUid);
    const targetName =
      targetStudent?.displayName ||
      myMembership?.displayName ||
      user.displayName ||
      'Aluno NEXUSFIT';

    setUploadingEvo(true);
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Sessão expirada. Entre novamente.');

      const base64Data = await readFileAsBase64(evoFile);
      const uploadResp = await fetch('/api/central/photos/upload', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          studentUid: targetUid,
          fileName: evoFile.name,
          base64Data,
        }),
      });

      const uploadJson = (await uploadResp.json()) as {
        ok?: boolean;
        photoUrl?: string;
        storagePath?: string;
        error?: string;
      };
      if (!uploadResp.ok || !uploadJson.photoUrl || !uploadJson.storagePath) {
        throw new Error(uploadJson.error || 'Falha ao enviar foto de evolução.');
      }

      const payload: Record<string, unknown> = {
        studentUid: targetUid,
        studentName: targetName.slice(0, 80),
        recordedDate: evoDate,
        poseLabel: evoPose,
        photoUrl: uploadJson.photoUrl,
        storagePath: uploadJson.storagePath,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      const addNum = (key: string, val: string) => {
        const n = Number(val.replace(',', '.'));
        if (val.trim() !== '' && Number.isFinite(n) && n > 0) {
          payload[key] = n;
        }
      };
      addNum('weightKg', evoWeight);
      addNum('bodyFatPct', evoBodyFat);
      addNum('waistCm', evoWaist);
      addNum('chestCm', evoChest);
      addNum('armCm', evoArm);
      addNum('thighCm', evoThigh);
      if (evoNotes.trim()) payload.studentNotes = evoNotes.trim().slice(0, 1200);

      await addDoc(collection(db, 'evolutionEntries'), payload);
      setEvoFile(null);
      setEvoNotes('');
      setShowEvoForm(false);
      setFeedbackMsg('Registro de evolução física salvo com sucesso.');
      await loadTrainingData();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Não foi possível enviar o check-in.'
      );
    } finally {
      setUploadingEvo(false);
    }
  };

  const handleSaveProfessionalReview = async (entryId: string) => {
    if (!user || !canManage) return;
    try {
      await updateDoc(doc(db, 'evolutionEntries', entryId), {
        professionalNotes: reviewNoteDraft.trim().slice(0, 2000),
        reviewedBy: (user.email || CENTRAL_AREA_LEADS.treinamento).slice(0, 254),
        updatedAt: serverTimestamp(),
      });
      setReviewingId(null);
      setReviewNoteDraft('');
      await loadTrainingData();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `evolutionEntries/${entryId}`);
    }
  };

  const handleDeleteEvolution = async (entry: EvolutionEntryItem) => {
    if (!user) return;
    try {
      const token = await getIdToken();
      if (token && entry.storagePath) {
        await fetch('/api/central/photos/delete', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ storagePath: entry.storagePath }),
        });
      }
      await deleteDoc(doc(db, 'evolutionEntries', entry.id));
      await loadTrainingData();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `evolutionEntries/${entry.id}`);
    }
  };

  const formatDelta = (val: number | null, unit: string) => {
    if (val === null) return '—';
    const prefix = val > 0 ? '+' : '';
    return `${prefix}${val} ${unit}`;
  };

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-8 sm:px-6 lg:px-8 space-y-8">
      {/* Top Breadcrumb + Title */}
      <div className="border-b border-slate-800/80 pb-6 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => onNavigate('/central-fitness')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-400 hover:text-sky-300"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Central Fitness / Treinamento</span>
          </button>
          <div className="flex items-center gap-3">
            <Dumbbell className="h-7 w-7 text-sky-400 shrink-0" aria-hidden="true" />
            <h1 className="font-display text-3xl sm:text-5xl font-bold uppercase tracking-tight text-white">
              TREINAMENTO
            </h1>
          </div>
          <p className="text-xs sm:text-sm text-slate-300">
            Acompanhamento individual · Fichas personalizadas, protocolos, evolução física e Google Meet.
          </p>
        </div>

        {canManage && (
          <div className="w-full lg:w-80">
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
              Filtrar por Aluno ({students.length})
            </label>
            <select
              value={selectedStudentUid}
              onChange={(e) => setSelectedStudentUid(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-sm text-white focus:border-sky-400 focus:outline-none"
            >
              <option value="all">Todos os alunos com envio</option>
              {students.map((st) => (
                <option key={st.uid} value={st.uid}>
                  {resolveSafeFullName(st.displayName, 'Aluno NEXUSFIT', st.email)}{' '}
                  {st.treinamentoEnabled ? '· Ativo' : '· Pendente'}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Auth / Entitlement Gate */}
      {!user ? (
        <div className="nexus-glass rounded-2xl p-8 text-center space-y-4">
          <Lock className="h-8 w-8 text-sky-400 mx-auto" aria-hidden="true" />
          <h2 className="font-display text-2xl font-bold uppercase text-white">
            Acesso Exclusivo de Alunos e Treinadores
          </h2>
          <p className="text-sm text-slate-300 max-w-lg mx-auto">
            Faça login para visualizar suas fichas de treino, enviar fotos de evolução física e acompanhar as observações do seu treinador.
          </p>
          <button
            type="button"
            onClick={onOpenAuth}
            className="rounded-lg bg-sky-500 px-6 py-3 text-xs font-bold uppercase tracking-wider text-slate-950 hover:bg-sky-400"
          >
            Entrar na Conta
          </button>
          <div className="text-left mt-4">
            <AreaPricingSection area="treinamento" title="Treinamento" onOpenAuth={onOpenAuth} />
          </div>
        </div>
      ) : !membershipLoading && !hasStudentAccess ? (
        <div className="nexus-glass rounded-2xl p-8 text-center space-y-4">
          <Lock className="h-8 w-8 text-amber-400 mx-auto" aria-hidden="true" />
          <h2 className="font-display text-2xl font-bold uppercase text-white">
            Acompanhamento de Treinamento Pendente
          </h2>
          <p className="text-sm text-slate-300 max-w-xl mx-auto">
            {myMembership
              ? 'Sua ficha de aluno está cadastrada. Aguarde a liberação de acesso pelo responsável técnico ou pelo administrador.'
              : 'Ative sua ficha de aluno para solicitar a liberação do acompanhamento individual de treinamento.'}
          </p>
          {!myMembership && (
            <button
              type="button"
              onClick={() => void registerMyMembership()}
              className="rounded-lg bg-sky-500 px-6 py-3 text-xs font-bold uppercase tracking-wider text-slate-950 hover:bg-sky-400"
            >
              Ativar Minha Ficha de Aluno
            </button>
          )}
          <div className="text-left">
            <AreaPricingSection area="treinamento" title="Treinamento" onOpenAuth={onOpenAuth} />
          </div>
        </div>
      ) : (
        <>
          {canManage && <AreaSalesPanel area="treinamento" title="Treinamento" />}
          {canManage && (
            <CategoryAccessManager
              area="treinamento"
              onMembershipChanged={reloadMembership}
            />
          )}
          {errorMsg && (
            <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
              {errorMsg}
            </div>
          )}
          {feedbackMsg && (
            <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-200">
              {feedbackMsg}
            </div>
          )}

          {/* Area Sub-Tabs */}
          <div className="flex flex-wrap items-center gap-2 border-b border-slate-800/80 pb-3">
            <button
              type="button"
              onClick={() => setActiveTab('protocolos')}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold uppercase tracking-wider transition-colors ${
                activeTab === 'protocolos'
                  ? 'bg-sky-500 text-slate-950'
                  : 'border border-slate-800 bg-slate-900/60 text-slate-300 hover:text-white'
              }`}
            >
              <ClipboardList className="h-4 w-4" aria-hidden="true" />
              <span>Fichas &amp; Protocolos ({protocols.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('evolucao')}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold uppercase tracking-wider transition-colors ${
                activeTab === 'evolucao'
                  ? 'bg-sky-500 text-slate-950'
                  : 'border border-slate-800 bg-slate-900/60 text-slate-300 hover:text-white'
              }`}
            >
              <GitCompare className="h-4 w-4" aria-hidden="true" />
              <span>Evolução &amp; Comparação ({evolutions.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('meet')}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold uppercase tracking-wider transition-colors ${
                activeTab === 'meet'
                  ? 'bg-sky-500 text-slate-950'
                  : 'border border-slate-800 bg-slate-900/60 text-slate-300 hover:text-white'
              }`}
            >
              <Video className="h-4 w-4" aria-hidden="true" />
              <span>Consultorias Google Meet</span>
            </button>
          </div>

          {/* TAB 1: WORKOUT SHEETS & PROTOCOLS */}
          {activeTab === 'protocolos' && (
            <section className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="font-display text-2xl font-bold uppercase text-white">
                    Fichas de Treino Personalizadas
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-300">
                    Divisão semanal, séries, repetições e orientações técnicas individuais.
                  </p>
                </div>

                {canManage && (
                  <button
                    type="button"
                    onClick={openCreateProtocolForm}
                    className="inline-flex items-center gap-2 rounded-lg bg-sky-500 px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-slate-950 hover:bg-sky-400"
                  >
                    <FilePlus2 className="h-4 w-4" aria-hidden="true" />
                    <span>{showProtocolForm ? 'Fechar Formulário' : 'Nova Ficha de Treino'}</span>
                  </button>
                )}
              </div>

              {canManage && showProtocolForm && (
                <form
                  onSubmit={handleSaveProtocol}
                  className="nexus-glass rounded-2xl p-6 space-y-5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-3">
                    <h3 className="font-display text-lg font-bold uppercase text-white">
                      {editingProtocol
                        ? `Editar Ficha · ${editingProtocol.studentName}`
                        : 'Envio Personalizado de Ficha de Treino'}
                    </h3>
                    {editingProtocol && (
                      <button
                        type="button"
                        onClick={resetProtocolForm}
                        className="text-xs font-semibold text-slate-400 hover:text-white"
                      >
                        Cancelar edição
                      </button>
                    )}
                  </div>

                  {!editingProtocol ? (
                    <StudentMultiSelector
                      area="treinamento"
                      selectedUids={selectedRecipientUids}
                      onChange={(uids, meta) => {
                        setSelectedRecipientUids(uids);
                        setSelectedRecipientMeta(meta);
                      }}
                      fallbackStudents={students}
                      disabled={savingProtocol}
                    />
                  ) : (
                    <div className="rounded-xl border border-slate-800 bg-slate-950/70 px-4 py-3 text-xs text-slate-300">
                      Destinatário:{' '}
                      <strong className="text-white">
                        {resolveSafeFullName(editingProtocol.studentName, 'Aluno NEXUSFIT')}
                      </strong>
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                        Título do Protocolo *
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={140}
                        value={protoTitle}
                        onChange={(e) => setProtoTitle(e.target.value)}
                        placeholder="Ex.: Fase 2 — Hipertrofia Dorsal e Deltóides"
                        className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white focus:border-sky-400 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                        Objetivo *
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={160}
                        value={protoObjective}
                        onChange={(e) => setProtoObjective(e.target.value)}
                        placeholder="Ex.: Ganho de massa muscular com controle excêntrico"
                        className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white focus:border-sky-400 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                        Divisão de Treino *
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={60}
                        value={protoSplit}
                        onChange={(e) => setProtoSplit(e.target.value)}
                        className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white focus:border-sky-400 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                        Frequência Semanal *
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={40}
                        value={protoFrequency}
                        onChange={(e) => setProtoFrequency(e.target.value)}
                        className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white focus:border-sky-400 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                      Prescrição Detalhada (Exercícios, Séries, Repetições, Descanso) *
                    </label>
                    <textarea
                      rows={6}
                      required
                      maxLength={6000}
                      value={protoExercises}
                      onChange={(e) => setProtoExercises(e.target.value)}
                      placeholder="TREINO A - PEITO E OMBROS&#10;1. Supino Inclinado com Halteres: 4x 8-10 (RIR 1) · 90s&#10;2. Crucifixo Máquina: 3x 12-15..."
                      className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2.5 text-sm text-white font-mono focus:border-sky-400 focus:outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                      Observações Técnicas do Treinador
                    </label>
                    <textarea
                      rows={2}
                      maxLength={2000}
                      value={protoNotes}
                      onChange={(e) => setProtoNotes(e.target.value)}
                      placeholder="Atenção à cadência, progressão de carga semanal e registro de cargas..."
                      className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white focus:border-sky-400 focus:outline-none"
                    />
                  </div>

                  <div className="flex justify-end gap-3">
                    {editingProtocol && (
                      <button
                        type="button"
                        onClick={resetProtocolForm}
                        className="rounded-lg border border-slate-700 px-4 py-2.5 text-xs font-semibold text-slate-300 hover:text-white"
                      >
                        Cancelar
                      </button>
                    )}
                    <button
                      type="submit"
                      disabled={savingProtocol}
                      className="rounded-lg bg-sky-500 px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-slate-950 hover:bg-sky-400 disabled:opacity-60"
                    >
                      {savingProtocol
                        ? 'Salvando...'
                        : editingProtocol
                          ? 'Salvar Alterações'
                          : selectedRecipientUids.length > 1
                            ? `Enviar Ficha (${selectedRecipientUids.length} alunos)`
                            : 'Salvar e Enviar Ficha'}
                    </button>
                  </div>
                </form>
              )}

              {dataLoading ? (
                <div className="space-y-4">
                  {[1, 2].map((i) => (
                    <div
                      key={i}
                      className="h-36 rounded-2xl border border-slate-800 bg-slate-900/40 animate-pulse"
                    />
                  ))}
                </div>
              ) : protocols.length === 0 ? (
                <div className="nexus-glass rounded-2xl p-8 text-center space-y-2">
                  <Dumbbell className="h-7 w-7 text-slate-500 mx-auto" aria-hidden="true" />
                  <p className="text-sm font-semibold text-slate-200">
                    Nenhuma ficha de treino publicada ainda
                  </p>
                  <p className="text-xs text-slate-400">
                    {canManage
                      ? 'Clique em "Nova Ficha de Treino" para prescrever o protocolo deste aluno.'
                      : 'Seu treinador publicará aqui suas fichas personalizadas e atualizações de protocolo.'}
                  </p>
                </div>
              ) : (
                <div className="space-y-5">
                  {protocols.map((item) => (
                    <article
                      key={item.id}
                      className="nexus-glass rounded-2xl p-5 sm:p-6 space-y-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800/80 pb-4">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span
                              className={`rounded px-2 py-0.5 font-semibold border ${
                                item.status === 'active'
                                  ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300'
                                  : 'border-slate-700 bg-slate-800 text-slate-400'
                              }`}
                            >
                              {item.status === 'active' ? 'Protocolo Ativo' : 'Arquivado'}
                            </span>
                            <span className="text-sky-300 font-semibold">{item.splitLabel}</span>
                            <span className="text-slate-600">·</span>
                            <span className="text-slate-400">{item.weeklyFrequency}</span>
                          </div>
                          <h3 className="font-display text-xl sm:text-2xl font-bold uppercase text-white">
                            {item.title}
                          </h3>
                          <p className="text-xs text-slate-300">
                            Objetivo: {item.objective}
                          </p>
                          <p className="text-[11px] text-slate-400 tabular-nums">
                            Para:{' '}
                            <strong className="text-slate-200">
                              {resolveSafeFullName(item.studentName, 'Aluno NEXUSFIT')}
                            </strong>{' '}
                            · Enviado por{' '}
                            <strong className="text-slate-300">
                              {resolveSafeFullName(item.senderName, 'Treinador NEXUSFIT')}
                            </strong>{' '}
                            em {new Date(item.sentAtMs || item.updatedAtMs).toLocaleDateString('pt-BR')}
                          </p>
                        </div>

                        {canManage && (
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => openEditProtocolForm(item)}
                              className="inline-flex items-center gap-1 rounded-lg border border-sky-400/35 bg-sky-500/10 px-3 py-1.5 text-xs font-semibold text-sky-300 hover:bg-sky-500/20"
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Editar</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleToggleProtocolStatus(item)}
                              className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:text-white"
                            >
                              {item.status === 'active' ? 'Arquivar' : 'Reativar'}
                            </button>
                            {deletingProtocolId === item.id ? (
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => void handleDeleteProtocol(item)}
                                  className="rounded-lg bg-rose-500 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-rose-400"
                                >
                                  Confirmar
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeletingProtocolId(null)}
                                  className="rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs text-slate-300"
                                >
                                  Cancelar
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setDeletingProtocolId(item.id)}
                                aria-label={`Excluir ficha ${item.title}`}
                                className="rounded-lg border border-rose-500/30 px-2.5 py-1.5 text-xs text-rose-300 hover:bg-rose-500/15"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      <pre className="whitespace-pre-wrap rounded-xl border border-slate-800/90 bg-slate-950/70 p-4 text-xs sm:text-sm text-slate-200 font-sans leading-relaxed">
                        {item.exercisesText}
                      </pre>

                      {item.professionalNotes && (
                        <div className="rounded-xl border border-sky-400/25 bg-sky-500/10 p-4 space-y-1">
                          <p className="text-[11px] font-bold uppercase tracking-wider text-sky-300">
                            Observações do Treinador
                          </p>
                          <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
                            {item.professionalNotes}
                          </p>
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* TAB 2: EVOLUTION PHOTOS & PERIOD COMPARISON */}
          {activeTab === 'evolucao' && (
            <section className="space-y-8">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="font-display text-2xl font-bold uppercase text-white">
                    Evolução Física &amp; Comparativo
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-300">
                    Envie fotos periódicas com peso e medidas para comparar períodos e receber avaliações.
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setShowEvoForm((v) => !v)}
                  className="inline-flex items-center gap-2 rounded-lg bg-sky-500 px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-slate-950 hover:bg-sky-400"
                >
                  <Camera className="h-4 w-4" aria-hidden="true" />
                  <span>{showEvoForm ? 'Fechar Envio' : 'Enviar Foto de Evolução'}</span>
                </button>
              </div>

              {showEvoForm && (
                <form
                  onSubmit={handleUploadEvolution}
                  className="nexus-glass rounded-2xl p-6 space-y-4"
                >
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                        Data do Registro *
                      </label>
                      <input
                        type="date"
                        required
                        value={evoDate}
                        onChange={(e) => setEvoDate(e.target.value)}
                        className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white tabular-nums focus:border-sky-400 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                        Ângulo / Pose *
                      </label>
                      <select
                        value={evoPose}
                        onChange={(e) => setEvoPose(e.target.value as EvolutionPoseLabel)}
                        className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white focus:border-sky-400 focus:outline-none"
                      >
                        <option value="Frente">Frente</option>
                        <option value="Costas">Costas</option>
                        <option value="Lateral">Lateral</option>
                        <option value="Outro">Outro</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                        Fotografia (JPEG/PNG/WebP · máx. 5 MB) *
                      </label>
                      <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-sky-400/40 bg-slate-900 px-3 py-2 text-xs text-sky-300 hover:bg-slate-800">
                        <Upload className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span className="truncate">
                          {evoFile ? evoFile.name : 'Selecionar imagem'}
                        </span>
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp,image/gif"
                          className="sr-only"
                          onChange={(e) => setEvoFile(e.target.files?.[0] || null)}
                        />
                      </label>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
                    {[
                      { label: 'Peso (kg)', val: evoWeight, set: setEvoWeight, ph: '78.5' },
                      { label: '% Gordura', val: evoBodyFat, set: setEvoBodyFat, ph: '13.2' },
                      { label: 'Cintura (cm)', val: evoWaist, set: setEvoWaist, ph: '80' },
                      { label: 'Peitoral (cm)', val: evoChest, set: setEvoChest, ph: '104' },
                      { label: 'Braço (cm)', val: evoArm, set: setEvoArm, ph: '39.5' },
                      { label: 'Coxa (cm)', val: evoThigh, set: setEvoThigh, ph: '60' },
                    ].map((m) => (
                      <div key={m.label}>
                        <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                          {m.label}
                        </label>
                        <input
                          type="number"
                          step="0.1"
                          value={m.val}
                          onChange={(e) => m.set(e.target.value)}
                          placeholder={m.ph}
                          className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white tabular-nums focus:border-sky-400 focus:outline-none"
                        />
                      </div>
                    ))}
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                      Observações do Aluno
                    </label>
                    <textarea
                      rows={2}
                      maxLength={1200}
                      value={evoNotes}
                      onChange={(e) => setEvoNotes(e.target.value)}
                      placeholder="Como sentiu os treinos, qualidade do sono, energia e recuperação..."
                      className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white focus:border-sky-400 focus:outline-none"
                    />
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={uploadingEvo}
                      className="rounded-lg bg-sky-500 px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-slate-950 hover:bg-sky-400 disabled:opacity-60"
                    >
                      {uploadingEvo ? 'Enviando Foto...' : 'Salvar Evolução'}
                    </button>
                  </div>
                </form>
              )}

              {/* Side-by-Side Comparison Tool */}
              {evolutions.length >= 2 && compareBefore && compareAfter && (
                <div className="nexus-glass rounded-2xl p-5 sm:p-6 space-y-5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-sky-400">
                      <Scale className="h-4 w-4" aria-hidden="true" />
                      <span className="text-xs font-bold uppercase tracking-wider">
                        Comparação de Períodos
                      </span>
                    </div>
                    {evolutionDelta?.daysBetween !== null && (
                      <span className="text-xs font-semibold text-sky-300 tabular-nums">
                        Intervalo: {Math.abs(evolutionDelta?.daysBetween ?? 0)} dias
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                    <div className="space-y-3">
                      <select
                        value={compareBeforeId}
                        onChange={(e) => setCompareBeforeId(e.target.value)}
                        aria-label="Selecionar registro inicial"
                        className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                      >
                        {evolutions.map((e) => (
                          <option key={e.id} value={e.id}>
                            Antes: {formatPortugueseDate(e.recordedDate)} · {e.poseLabel}
                            {e.weightKg ? ` (${e.weightKg} kg)` : ''}
                          </option>
                        ))}
                      </select>
                      <div className="aspect-[3/4] overflow-hidden rounded-xl border border-slate-800 bg-slate-950">
                        <ProtectedEvolutionImage
                          src={compareBefore.photoUrl}
                          alt={`Evolução inicial ${compareBefore.recordedDate}`}
                        />
                      </div>
                    </div>

                    <div className="space-y-3">
                      <select
                        value={compareAfterId}
                        onChange={(e) => setCompareAfterId(e.target.value)}
                        aria-label="Selecionar registro atual"
                        className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs text-white"
                      >
                        {evolutions.map((e) => (
                          <option key={e.id} value={e.id}>
                            Atual: {formatPortugueseDate(e.recordedDate)} · {e.poseLabel}
                            {e.weightKg ? ` (${e.weightKg} kg)` : ''}
                          </option>
                        ))}
                      </select>
                      <div className="aspect-[3/4] overflow-hidden rounded-xl border border-sky-400/35 bg-slate-950">
                        <ProtectedEvolutionImage
                          src={compareAfter.photoUrl}
                          alt={`Evolução comparada ${compareAfter.recordedDate}`}
                        />
                      </div>
                    </div>
                  </div>

                  {evolutionDelta && (
                    <div className="grid grid-cols-2 gap-3 sm:grid-cols-6 border-t border-slate-800/80 pt-4 text-center">
                      {[
                        { label: 'Δ Peso', val: formatDelta(evolutionDelta.weightDiff, 'kg') },
                        { label: 'Δ % Gordura', val: formatDelta(evolutionDelta.bodyFatDiff, '%') },
                        { label: 'Δ Cintura', val: formatDelta(evolutionDelta.waistDiff, 'cm') },
                        { label: 'Δ Peitoral', val: formatDelta(evolutionDelta.chestDiff, 'cm') },
                        { label: 'Δ Braço', val: formatDelta(evolutionDelta.armDiff, 'cm') },
                        { label: 'Δ Coxa', val: formatDelta(evolutionDelta.thighDiff, 'cm') },
                      ].map((stat) => (
                        <div
                          key={stat.label}
                          className="rounded-xl border border-slate-800 bg-slate-950/70 p-2.5"
                        >
                          <p className="text-[11px] text-slate-400">{stat.label}</p>
                          <p className="text-sm font-bold text-sky-300 tabular-nums mt-0.5">
                            {stat.val}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Evolution Timeline */}
              {evolutions.length === 0 ? (
                <div className="nexus-glass rounded-2xl p-8 text-center space-y-2">
                  <Camera className="h-7 w-7 text-slate-500 mx-auto" aria-hidden="true" />
                  <p className="text-sm font-semibold text-slate-200">
                    Nenhuma foto de evolução enviada ainda
                  </p>
                  <p className="text-xs text-slate-400">
                    Envie seu primeiro registro para acompanhar a evolução física ao longo das semanas.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
                  {evolutions.map((entry) => (
                    <article
                      key={entry.id}
                      className="nexus-glass rounded-2xl overflow-hidden flex flex-col"
                    >
                      <div className="aspect-[4/3] bg-slate-950 border-b border-slate-800/80">
                        <ProtectedEvolutionImage
                          src={entry.photoUrl}
                          alt={`Evolução ${entry.poseLabel} ${entry.recordedDate}`}
                        />
                      </div>

                      <div className="p-4 sm:p-5 flex-1 flex flex-col justify-between gap-4">
                        <div className="space-y-2">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-sky-300 tabular-nums">
                              {formatPortugueseDate(entry.recordedDate)}
                            </span>
                            <span className="text-slate-400">{entry.poseLabel}</span>
                          </div>

                          <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-slate-200 tabular-nums">
                            {entry.weightKg !== undefined && (
                              <span>Peso: <strong>{entry.weightKg} kg</strong></span>
                            )}
                            {entry.bodyFatPct !== undefined && (
                              <span>BF: <strong>{entry.bodyFatPct}%</strong></span>
                            )}
                            {entry.waistCm !== undefined && (
                              <span>Cintura: <strong>{entry.waistCm} cm</strong></span>
                            )}
                            {entry.armCm !== undefined && (
                              <span>Braço: <strong>{entry.armCm} cm</strong></span>
                            )}
                          </div>

                          {entry.studentNotes && (
                            <p className="text-xs text-slate-300 leading-relaxed pt-1">
                              {entry.studentNotes}
                            </p>
                          )}

                          {entry.professionalNotes && (
                            <div className="rounded-lg border border-sky-400/25 bg-sky-500/10 p-3 space-y-1 mt-2">
                              <p className="text-[10px] font-bold uppercase tracking-wider text-sky-300">
                                Parecer Técnico
                              </p>
                              <p className="text-xs text-slate-200 leading-relaxed">
                                {entry.professionalNotes}
                              </p>
                            </div>
                          )}
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-800/70">
                          {canManage ? (
                            <button
                              type="button"
                              onClick={() => {
                                setReviewingId(entry.id);
                                setReviewNoteDraft(entry.professionalNotes || '');
                              }}
                              className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-300 hover:text-sky-200"
                            >
                              <MessageSquareText className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>
                                {entry.professionalNotes ? 'Editar Observação' : 'Registrar Observação'}
                              </span>
                            </button>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                              Registro privado
                            </span>
                          )}

                          {(canManage || entry.studentUid === user?.uid) && (
                            <button
                              type="button"
                              onClick={() => void handleDeleteEvolution(entry)}
                              aria-label="Excluir registro de evolução"
                              className="text-slate-500 hover:text-rose-400 p-1"
                            >
                              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>
                          )}
                        </div>

                        {canManage && reviewingId === entry.id && (
                          <div className="space-y-2 pt-2">
                            <textarea
                              rows={2}
                              maxLength={2000}
                              value={reviewNoteDraft}
                              onChange={(e) => setReviewNoteDraft(e.target.value)}
                              placeholder="Observações técnicas sobre simetria, densidade e ajustes..."
                              className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-2 text-xs text-white focus:border-sky-400 focus:outline-none"
                            />
                            <div className="flex justify-end gap-2">
                              <button
                                type="button"
                                onClick={() => setReviewingId(null)}
                                className="rounded px-2.5 py-1 text-xs text-slate-400"
                              >
                                Cancelar
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleSaveProfessionalReview(entry.id)}
                                className="rounded bg-sky-500 px-3 py-1 text-xs font-bold text-slate-950"
                              >
                                Salvar Parecer
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* TAB 3: GOOGLE MEET CONSULTATIONS */}
          {activeTab === 'meet' && (
            <MeetConsultationPanel
              area="treinamento"
              areaTitle="Treinamento"
              canManage={canManage}
              students={students}
              selectedStudentUid={meetTargetUid}
            />
          )}
        </>
      )}
    </div>
  );
}
