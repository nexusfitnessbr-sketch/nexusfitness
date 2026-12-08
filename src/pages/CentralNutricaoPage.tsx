import {
  Apple,
  ArrowLeft,
  ClipboardCheck,
  Droplets,
  FilePlus2,
  History,
  Lock,
  MessageSquareText,
  Pencil,
  Trash2,
  Video,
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
  NutritionContentType,
  NutritionPlanItem,
} from '../types/nexus';
import {
  canManageCentralArea,
  canUserViewDelivery,
  CENTRAL_AREA_LEADS,
  formatPortugueseDate,
  resolveSafeFullName,
} from '../utils/nexusLogic';

interface CentralNutricaoPageProps {
  onNavigate: (route: NexusRoute) => void;
  onOpenAuth: () => void;
}

type NutricaoTab = 'planos' | 'historico' | 'meet';

function toMs(val: unknown): number {
  if (val && typeof val === 'object' && 'toMillis' in val) {
    return (val as { toMillis: () => number }).toMillis();
  }
  return Date.now();
}

export function CentralNutricaoPage({
  onNavigate,
  onOpenAuth,
}: CentralNutricaoPageProps) {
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
    'nutricao'
  );
  const hasStudentAccess = Boolean(
    canManage || (isVerified && myMembership?.nutricaoEnabled)
  );

  const [activeTab, setActiveTab] = useState<NutricaoTab>('planos');
  const [selectedStudentUid, setSelectedStudentUid] = useState<string>('all');
  const [plans, setPlans] = useState<NutritionPlanItem[]>([]);
  const [evolutions, setEvolutions] = useState<EvolutionEntryItem[]>([]);
  const [dataLoading, setDataLoading] = useState(true);
  const [feedbackMsg, setFeedbackMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Plan / Content Composer & Multi-Recipient Delivery
  const [showForm, setShowForm] = useState(false);
  const [editingPlan, setEditingPlan] = useState<NutritionPlanItem | null>(null);
  const [deletingPlanId, setDeletingPlanId] = useState<string | null>(null);
  const [selectedRecipientUids, setSelectedRecipientUids] = useState<string[]>([]);
  const [selectedRecipientMeta, setSelectedRecipientMeta] = useState<
    Record<string, { name: string; email: string }>
  >({});
  const [contentType, setContentType] = useState<NutritionContentType>('plano_alimentar');
  const [title, setTitle] = useState('');
  const [caloriesTarget, setCaloriesTarget] = useState(2400);
  const [proteinGrams, setProteinGrams] = useState(180);
  const [carbsGrams, setCarbsGrams] = useState(260);
  const [fatsGrams, setFatsGrams] = useState(70);
  const [hydrationLiters, setHydrationLiters] = useState(3.5);
  const [mealsText, setMealsText] = useState('');
  const [guidelinesText, setGuidelinesText] = useState('');
  const [supplementsText, setSupplementsText] = useState('');
  const [professionalNotes, setProfessionalNotes] = useState('');
  const [saving, setSaving] = useState(false);

  // Nutritionist Clinical Observation on Evolution
  const [reviewingEvoId, setReviewingEvoId] = useState<string | null>(null);
  const [reviewDraft, setReviewDraft] = useState('');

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
    ? activeTargetUid || students.find((s) => s.nutricaoEnabled)?.uid || students[0]?.uid || user?.uid || ''
    : user?.uid || '';

  const loadNutritionData = useCallback(async () => {
    if (!user || !isVerified || !hasStudentAccess) {
      setPlans([]);
      setEvolutions([]);
      setDataLoading(false);
      return;
    }

    setDataLoading(true);
    try {
      const planQ = canManage
        ? activeTargetUid
          ? query(
              collection(db, 'nutritionPlans'),
              where('studentUid', '==', activeTargetUid),
              limit(60)
            )
          : query(collection(db, 'nutritionPlans'), limit(60))
        : query(
            collection(db, 'nutritionPlans'),
            where('studentUid', '==', user.uid),
            limit(60)
          );

      const evoQ = canManage
        ? activeTargetUid
          ? query(
              collection(db, 'evolutionEntries'),
              where('studentUid', '==', activeTargetUid),
              limit(30)
            )
          : query(collection(db, 'evolutionEntries'), limit(30))
        : query(
            collection(db, 'evolutionEntries'),
            where('studentUid', '==', user.uid),
            limit(30)
          );

      const token = await getIdToken().catch(() => null);
      const deliveryQuery =
        canManage && activeTargetUid
          ? `?recipientUid=${encodeURIComponent(activeTargetUid)}`
          : '';

      const [planSnap, evoSnap, supabaseResp] = await Promise.all([
        getDocs(planQ),
        getDocs(evoQ),
        token
          ? fetch(`/api/central/nutricao/deliveries${deliveryQuery}`, {
              headers: { Authorization: `Bearer ${token}` },
            }).catch(() => null)
          : Promise.resolve(null),
      ]);

      const supabasePlans: NutritionPlanItem[] = [];
      if (supabaseResp && supabaseResp.ok) {
        const dJson = (await supabaseResp.json().catch(() => ({}))) as {
          deliveries?: NutritionPlanItem[];
        };
        if (Array.isArray(dJson.deliveries)) {
          for (const item of dJson.deliveries) {
            if (
              canUserViewDelivery({
                viewerUid: user.uid,
                recipientUid: item.studentUid,
                isAdmin,
                viewerLeadArea: centralLeadArea,
                deliveryArea: 'nutricao',
              })
            ) {
              supabasePlans.push({ ...item, source: 'supabase' });
            }
          }
        }
      }

      const firestorePlans: NutritionPlanItem[] = [];
      planSnap.forEach((d) => {
        const data = d.data();
        const studentUid = String(data.studentUid || '');
        if (
          !canUserViewDelivery({
            viewerUid: user.uid,
            recipientUid: studentUid,
            isAdmin,
            viewerLeadArea: centralLeadArea,
            deliveryArea: 'nutricao',
          })
        )
          return;
        const createdAtMs = toMs(data.createdAt);
        firestorePlans.push({
          id: d.id,
          studentUid,
          studentName: String(data.studentName || 'Aluno'),
          contentType: 'plano_alimentar',
          title: String(data.title || ''),
          caloriesTarget: Number(data.caloriesTarget || 0),
          proteinGrams: Number(data.proteinGrams || 0),
          carbsGrams: Number(data.carbsGrams || 0),
          fatsGrams: Number(data.fatsGrams || 0),
          hydrationLiters: Number(data.hydrationLiters || 3),
          mealsText: String(data.mealsText || ''),
          guidelinesText: data.guidelinesText
            ? String(data.guidelinesText)
            : undefined,
          supplementsText: data.supplementsText
            ? String(data.supplementsText)
            : undefined,
          professionalNotes: data.professionalNotes
            ? String(data.professionalNotes)
            : undefined,
          status: (data.status as 'active' | 'archived') || 'active',
          leadEmail: String(data.leadEmail || CENTRAL_AREA_LEADS.nutricao),
          senderName: data.senderName
            ? resolveSafeFullName(String(data.senderName), 'Nutricionista NEXUSFIT')
            : undefined,
          authorId: String(data.authorId || ''),
          sentAtMs: createdAtMs,
          createdAtMs,
          updatedAtMs: toMs(data.updatedAt),
          source: 'firestore',
        });
      });

      const mergedPlans = [...supabasePlans, ...firestorePlans].sort(
        (a, b) => b.updatedAtMs - a.updatedAtMs
      );
      setPlans(mergedPlans);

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
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'nutritionPlans');
    } finally {
      setDataLoading(false);
    }
  }, [activeTargetUid, canManage, centralLeadArea, getIdToken, hasStudentAccess, isAdmin, isVerified, user]);

  useEffect(() => {
    void loadNutritionData();
  }, [loadNutritionData]);

  const resetPlanForm = () => {
    setEditingPlan(null);
    setContentType('plano_alimentar');
    setTitle('');
    setCaloriesTarget(2400);
    setProteinGrams(180);
    setCarbsGrams(260);
    setFatsGrams(70);
    setHydrationLiters(3.5);
    setMealsText('');
    setGuidelinesText('');
    setSupplementsText('');
    setProfessionalNotes('');
    setSelectedRecipientUids([]);
    setSelectedRecipientMeta({});
    setShowForm(false);
  };

  const openCreatePlanForm = () => {
    if (showForm && !editingPlan) {
      resetPlanForm();
      return;
    }
    setEditingPlan(null);
    setContentType('plano_alimentar');
    setTitle('');
    setMealsText('');
    setGuidelinesText('');
    setSupplementsText('');
    setProfessionalNotes('');
    if (activeTargetUid) {
      const pre = students.find((s) => s.uid === activeTargetUid);
      setSelectedRecipientUids([activeTargetUid]);
      if (pre) {
        setSelectedRecipientMeta({
          [activeTargetUid]: { name: pre.displayName, email: pre.email },
        });
      }
    } else {
      setSelectedRecipientUids([]);
      setSelectedRecipientMeta({});
    }
    setShowForm(true);
  };

  const openEditPlanForm = (plan: NutritionPlanItem) => {
    setErrorMsg(null);
    setFeedbackMsg(null);
    setEditingPlan(plan);
    setContentType(plan.contentType || 'plano_alimentar');
    setTitle(plan.title);
    setCaloriesTarget(plan.caloriesTarget || 2000);
    setProteinGrams(plan.proteinGrams || 150);
    setCarbsGrams(plan.carbsGrams || 200);
    setFatsGrams(plan.fatsGrams || 60);
    setHydrationLiters(plan.hydrationLiters || 3);
    setMealsText(plan.mealsText);
    setGuidelinesText(plan.guidelinesText || '');
    setSupplementsText(plan.supplementsText || '');
    setProfessionalNotes(plan.professionalNotes || '');
    setSelectedRecipientUids([plan.studentUid]);
    setShowForm(true);
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !canManage) return;
    setErrorMsg(null);
    setFeedbackMsg(null);

    if (editingPlan) {
      setSaving(true);
      try {
        if (editingPlan.source === 'supabase') {
          const token = await getIdToken();
          if (!token) throw new Error('Sessão expirada. Entre novamente.');
          const resp = await fetch(
            `/api/central/nutricao/deliveries/${encodeURIComponent(editingPlan.id)}`,
            {
              method: 'PATCH',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({
                contentType,
                title: title.trim().slice(0, 140),
                caloriesTarget: Math.round(caloriesTarget),
                proteinGrams: Math.round(proteinGrams),
                carbsGrams: Math.round(carbsGrams),
                fatsGrams: Math.round(fatsGrams),
                hydrationLiters: Number(hydrationLiters) || 3,
                mealsText: mealsText.trim().slice(0, 6000),
                guidelinesText: guidelinesText.trim().slice(0, 3000) || null,
                supplementsText: supplementsText.trim().slice(0, 2000) || null,
                professionalNotes: professionalNotes.trim().slice(0, 2000) || null,
              }),
            }
          );
          if (!resp.ok) {
            const errJson = (await resp.json().catch(() => ({}))) as { error?: string };
            throw new Error(errJson.error || 'Não foi possível atualizar o conteúdo.');
          }
        } else {
          const updatePayload: Record<string, unknown> = {
            title: title.trim().slice(0, 140),
            caloriesTarget: Math.max(600, Math.round(caloriesTarget)),
            proteinGrams: Math.max(20, Math.round(proteinGrams)),
            carbsGrams: Math.max(0, Math.round(carbsGrams)),
            fatsGrams: Math.max(10, Math.round(fatsGrams)),
            hydrationLiters: Math.max(0.5, Number(hydrationLiters) || 3),
            mealsText: mealsText.trim().slice(0, 6000),
            updatedAt: serverTimestamp(),
          };
          if (guidelinesText.trim()) {
            updatePayload.guidelinesText = guidelinesText.trim().slice(0, 3000);
          }
          if (supplementsText.trim()) {
            updatePayload.supplementsText = supplementsText.trim().slice(0, 2000);
          }
          if (professionalNotes.trim()) {
            updatePayload.professionalNotes = professionalNotes.trim().slice(0, 2000);
          }
          await updateDoc(doc(db, 'nutritionPlans', editingPlan.id), updatePayload);
        }

        resetPlanForm();
        setFeedbackMsg('Conteúdo nutricional atualizado com sucesso.');
        await loadNutritionData();
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : 'Erro ao atualizar conteúdo nutricional.'
        );
      } finally {
        setSaving(false);
      }
      return;
    }

    const recipients = Array.from(new Set(selectedRecipientUids));
    if (recipients.length === 0) {
      setErrorMsg('Selecione pelo menos um aluno para enviar o conteúdo nutricional.');
      return;
    }

    setSaving(true);
    try {
      const token = await getIdToken();
      let persistedViaSupabase = false;

      if (token) {
        const resp = await fetch('/api/central/nutricao/deliveries', {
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
              'Nutricionista NEXUSFIT',
              user.email
            ),
            contentType,
            title: title.trim().slice(0, 140),
            caloriesTarget: Math.round(caloriesTarget),
            proteinGrams: Math.round(proteinGrams),
            carbsGrams: Math.round(carbsGrams),
            fatsGrams: Math.round(fatsGrams),
            hydrationLiters: Number(hydrationLiters) || 3,
            mealsText: mealsText.trim().slice(0, 6000),
            guidelinesText: guidelinesText.trim().slice(0, 3000) || undefined,
            supplementsText: supplementsText.trim().slice(0, 2000) || undefined,
            professionalNotes: professionalNotes.trim().slice(0, 2000) || undefined,
          }),
        });
        if (resp.ok) {
          const data = (await resp.json().catch(() => ({}))) as {
            supabaseTableReady?: boolean;
          };
          persistedViaSupabase = Boolean(data.supabaseTableReady);
        } else if (resp.status >= 400 && resp.status < 500) {
          const errJson = (await resp.json().catch(() => ({}))) as { error?: string };
          throw new Error(errJson.error || 'Não foi possível enviar o conteúdo.');
        }
      }

      if (!persistedViaSupabase) {
        await Promise.all(
          recipients.map((uid) => {
            const st = students.find((s) => s.uid === uid);
            const meta = selectedRecipientMeta[uid];
            const targetName = meta?.name || st?.displayName || 'Aluno NEXUSFIT';
            const payload: Record<string, unknown> = {
              studentUid: uid,
              studentName: resolveSafeFullName(targetName, 'Aluno NEXUSFIT').slice(0, 80),
              title: title.trim().slice(0, 140),
              caloriesTarget: Math.max(600, Math.round(caloriesTarget)),
              proteinGrams: Math.max(20, Math.round(proteinGrams)),
              carbsGrams: Math.max(0, Math.round(carbsGrams)),
              fatsGrams: Math.max(10, Math.round(fatsGrams)),
              hydrationLiters: Math.max(0.5, Number(hydrationLiters) || 3),
              mealsText: mealsText.trim().slice(0, 6000),
              status: 'active',
              senderName: resolveSafeFullName(
                profile?.displayName || user.displayName,
                'Nutricionista NEXUSFIT',
                user.email
              ).slice(0, 80),
              leadEmail: (user.email || CENTRAL_AREA_LEADS.nutricao).slice(0, 254),
              authorId: user.uid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            };
            if (guidelinesText.trim()) {
              payload.guidelinesText = guidelinesText.trim().slice(0, 3000);
            }
            if (supplementsText.trim()) {
              payload.supplementsText = supplementsText.trim().slice(0, 2000);
            }
            if (professionalNotes.trim()) {
              payload.professionalNotes = professionalNotes.trim().slice(0, 2000);
            }
            return addDoc(collection(db, 'nutritionPlans'), payload);
          })
        );
      }

      resetPlanForm();
      setFeedbackMsg(
        recipients.length === 1
          ? 'Conteúdo nutricional enviado individualmente para o aluno selecionado.'
          : `Conteúdo nutricional enviado para ${recipients.length} alunos selecionados.`
      );
      await loadNutritionData();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Não foi possível enviar o conteúdo.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (plan: NutritionPlanItem) => {
    if (!canManage) return;
    const next = plan.status === 'active' ? 'archived' : 'active';
    try {
      if (plan.source === 'supabase') {
        const token = await getIdToken();
        if (!token) throw new Error('Sessão expirada.');
        const resp = await fetch(
          `/api/central/nutricao/deliveries/${encodeURIComponent(plan.id)}`,
          {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ status: next }),
          }
        );
        if (!resp.ok) throw new Error('Falha ao atualizar status.');
      } else {
        await updateDoc(doc(db, 'nutritionPlans', plan.id), {
          status: next,
          updatedAt: serverTimestamp(),
        });
      }
      await loadNutritionData();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Não foi possível atualizar o status.'
      );
    }
  };

  const handleDeletePlan = async (plan: NutritionPlanItem) => {
    if (!canManage) return;
    setErrorMsg(null);
    setFeedbackMsg(null);
    try {
      if (plan.source === 'supabase') {
        const token = await getIdToken();
        if (!token) throw new Error('Sessão expirada.');
        const resp = await fetch(
          `/api/central/nutricao/deliveries/${encodeURIComponent(plan.id)}`,
          {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${token}` },
          }
        );
        if (!resp.ok) throw new Error('Falha ao excluir conteúdo enviado.');
      } else {
        await deleteDoc(doc(db, 'nutritionPlans', plan.id));
      }
      setDeletingPlanId(null);
      setFeedbackMsg('Conteúdo nutricional excluído com sucesso.');
      await loadNutritionData();
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Não foi possível excluir o conteúdo.'
      );
    }
  };

  const handleSaveObservation = async (entryId: string) => {
    if (!user || !canManage) return;
    try {
      await updateDoc(doc(db, 'evolutionEntries', entryId), {
        professionalNotes: reviewDraft.trim().slice(0, 2000),
        reviewedBy: (user.email || CENTRAL_AREA_LEADS.nutricao).slice(0, 254),
        updatedAt: serverTimestamp(),
      });
      setReviewingEvoId(null);
      setReviewDraft('');
      await loadNutritionData();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `evolutionEntries/${entryId}`);
    }
  };

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-8 sm:px-6 lg:px-8 space-y-8">
      <div className="border-b border-slate-800/80 pb-6 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => onNavigate('/central-fitness')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-400 hover:text-sky-300"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Central Fitness / Nutrição</span>
          </button>
          <div className="flex items-center gap-3">
            <Apple className="h-7 w-7 text-sky-400 shrink-0" aria-hidden="true" />
            <h1 className="font-display text-3xl sm:text-5xl font-bold uppercase tracking-tight text-white">
              NUTRIÇÃO
            </h1>
          </div>
          <p className="text-xs sm:text-sm text-slate-300">
            Acompanhamento nutricional · Planos alimentares, protocolos individuais, observações e Google Meet.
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
                  {st.nutricaoEnabled ? '· Ativo' : '· Pendente'}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {!user ? (
        <div className="nexus-glass rounded-2xl p-8 text-center space-y-4">
          <Lock className="h-8 w-8 text-sky-400 mx-auto" aria-hidden="true" />
          <h2 className="font-display text-2xl font-bold uppercase text-white">
            Área Nutricional Privada
          </h2>
          <p className="text-sm text-slate-300 max-w-lg mx-auto">
            Entre com sua conta para acessar seu plano alimentar personalizado, orientações e consultas nutricionais.
          </p>
          <button
            type="button"
            onClick={onOpenAuth}
            className="rounded-lg bg-sky-500 px-6 py-3 text-xs font-bold uppercase tracking-wider text-slate-950 hover:bg-sky-400"
          >
            Entrar na Conta
          </button>
          <div className="text-left mt-4">
            <AreaPricingSection area="nutricao" title="Nutrição" onOpenAuth={onOpenAuth} />
          </div>
        </div>
      ) : !membershipLoading && !hasStudentAccess ? (
        <div className="nexus-glass rounded-2xl p-8 text-center space-y-4">
          <Lock className="h-8 w-8 text-amber-400 mx-auto" aria-hidden="true" />
          <h2 className="font-display text-2xl font-bold uppercase text-white">
            Acompanhamento Nutricional Pendente
          </h2>
          <p className="text-sm text-slate-300 max-w-xl mx-auto">
            {myMembership
              ? 'Sua ficha está cadastrada. Aguarde a liberação de acesso pelo responsável técnico ou pelo administrador.'
              : 'Ative sua ficha de aluno para solicitar a liberação do acompanhamento nutricional.'}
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
            <AreaPricingSection area="nutricao" title="Nutrição" onOpenAuth={onOpenAuth} />
          </div>
        </div>
      ) : (
        <>
          {canManage && <AreaSalesPanel area="nutricao" title="Nutrição" />}
          {canManage && (
            <CategoryAccessManager
              area="nutricao"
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

          <div className="flex flex-wrap items-center gap-2 border-b border-slate-800/80 pb-3">
            <button
              type="button"
              onClick={() => setActiveTab('planos')}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold uppercase tracking-wider transition-colors ${
                activeTab === 'planos'
                  ? 'bg-sky-500 text-slate-950'
                  : 'border border-slate-800 bg-slate-900/60 text-slate-300 hover:text-white'
              }`}
            >
              <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
              <span>Planos Alimentares ({plans.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('historico')}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold uppercase tracking-wider transition-colors ${
                activeTab === 'historico'
                  ? 'bg-sky-500 text-slate-950'
                  : 'border border-slate-800 bg-slate-900/60 text-slate-300 hover:text-white'
              }`}
            >
              <History className="h-4 w-4" aria-hidden="true" />
              <span>Histórico &amp; Observações ({evolutions.length})</span>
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

          {activeTab === 'planos' && (
            <section className="space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h2 className="font-display text-2xl font-bold uppercase text-white">
                    Planos &amp; Protocolos Nutricionais
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-300">
                    Metas calóricas, macronutrientes, refeições, hidratação e suplementação.
                  </p>
                </div>

                {canManage && (
                  <button
                    type="button"
                    onClick={openCreatePlanForm}
                    className="inline-flex items-center gap-2 rounded-lg bg-sky-500 px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-slate-950 hover:bg-sky-400"
                  >
                    <FilePlus2 className="h-4 w-4" aria-hidden="true" />
                    <span>{showForm ? 'Fechar Formulário' : 'Enviar Conteúdo / Plano'}</span>
                  </button>
                )}
              </div>

              {canManage && showForm && (
                <form
                  onSubmit={handleSavePlan}
                  className="nexus-glass rounded-2xl p-6 space-y-5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-3">
                    <h3 className="font-display text-lg font-bold uppercase text-white">
                      {editingPlan
                        ? `Editar Conteúdo · ${editingPlan.studentName}`
                        : 'Envio Personalizado de Conteúdo Nutricional'}
                    </h3>
                    {editingPlan && (
                      <button
                        type="button"
                        onClick={resetPlanForm}
                        className="text-xs font-semibold text-slate-400 hover:text-white"
                      >
                        Cancelar edição
                      </button>
                    )}
                  </div>

                  {!editingPlan ? (
                    <StudentMultiSelector
                      area="nutricao"
                      selectedUids={selectedRecipientUids}
                      onChange={(uids, meta) => {
                        setSelectedRecipientUids(uids);
                        setSelectedRecipientMeta(meta);
                      }}
                      fallbackStudents={students}
                      disabled={saving}
                    />
                  ) : (
                    <div className="rounded-xl border border-slate-800 bg-slate-950/70 px-4 py-3 text-xs text-slate-300">
                      Destinatário:{' '}
                      <strong className="text-white">
                        {resolveSafeFullName(editingPlan.studentName, 'Aluno NEXUSFIT')}
                      </strong>
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                        Tipo de Envio *
                      </label>
                      <select
                        value={contentType}
                        onChange={(e) =>
                          setContentType(e.target.value as NutritionContentType)
                        }
                        className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white focus:border-sky-400 focus:outline-none"
                      >
                        <option value="plano_alimentar">Plano Alimentar</option>
                        <option value="orientacao">Orientação Nutricional</option>
                        <option value="material">Material Complementar</option>
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                        Título do Conteúdo / Protocolo Nutricional *
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={140}
                        value={title}
                        onChange={(e) => setTitle(e.target.value)}
                        placeholder="Ex.: Protocolo Recomposição Corporal · Ciclo 1"
                        className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white focus:border-sky-400 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                        Calorias (kcal)
                      </label>
                      <input
                        type="number"
                        min={600}
                        max={12000}
                        value={caloriesTarget}
                        onChange={(e) => setCaloriesTarget(Number(e.target.value))}
                        className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                        Proteínas (g)
                      </label>
                      <input
                        type="number"
                        min={20}
                        max={800}
                        value={proteinGrams}
                        onChange={(e) => setProteinGrams(Number(e.target.value))}
                        className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                        Carboidratos (g)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={1500}
                        value={carbsGrams}
                        onChange={(e) => setCarbsGrams(Number(e.target.value))}
                        className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                        Gorduras (g)
                      </label>
                      <input
                        type="number"
                        min={10}
                        max={400}
                        value={fatsGrams}
                        onChange={(e) => setFatsGrams(Number(e.target.value))}
                        className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-400 mb-1">
                        Água (Litros/dia)
                      </label>
                      <input
                        type="number"
                        step="0.1"
                        min={0.5}
                        max={15}
                        value={hydrationLiters}
                        onChange={(e) => setHydrationLiters(Number(e.target.value))}
                        className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white tabular-nums"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                      Refeições &amp; Substituições *
                    </label>
                    <textarea
                      rows={6}
                      required
                      maxLength={6000}
                      value={mealsText}
                      onChange={(e) => setMealsText(e.target.value)}
                      placeholder="REFEIÇÃO 1 (07:30)&#10;- 4 ovos inteiros + 80g aveia + 1 banana..."
                      className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white focus:border-sky-400 focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                        Orientações Nutricionais
                      </label>
                      <textarea
                        rows={3}
                        maxLength={3000}
                        value={guidelinesText}
                        onChange={(e) => setGuidelinesText(e.target.value)}
                        placeholder="Preparo de alimentos, sal/temperos, timing pré e pós-treino..."
                        className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white focus:border-sky-400 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                        Suplementação
                      </label>
                      <textarea
                        rows={3}
                        maxLength={2000}
                        value={supplementsText}
                        onChange={(e) => setSupplementsText(e.target.value)}
                        placeholder="Creatina 5g/dia, Whey Concentrado pós-treino, Ômega 3..."
                        className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white focus:border-sky-400 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                      Observações de Acompanhamento
                    </label>
                    <textarea
                      rows={2}
                      maxLength={2000}
                      value={professionalNotes}
                      onChange={(e) => setProfessionalNotes(e.target.value)}
                      className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white focus:border-sky-400 focus:outline-none"
                    />
                  </div>

                  <div className="flex justify-end gap-3">
                    {editingPlan && (
                      <button
                        type="button"
                        onClick={resetPlanForm}
                        className="rounded-lg border border-slate-700 px-4 py-2.5 text-xs font-semibold text-slate-300 hover:text-white"
                      >
                        Cancelar
                      </button>
                    )}
                    <button
                      type="submit"
                      disabled={saving}
                      className="rounded-lg bg-sky-500 px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-slate-950 hover:bg-sky-400 disabled:opacity-60"
                    >
                      {saving
                        ? 'Salvando...'
                        : editingPlan
                          ? 'Salvar Alterações'
                          : selectedRecipientUids.length > 1
                            ? `Enviar Conteúdo (${selectedRecipientUids.length} alunos)`
                            : 'Salvar e Enviar Conteúdo'}
                    </button>
                  </div>
                </form>
              )}

              {dataLoading ? (
                <div className="h-44 rounded-2xl border border-slate-800 bg-slate-900/40 animate-pulse" />
              ) : plans.length === 0 ? (
                <div className="nexus-glass rounded-2xl p-8 text-center space-y-2">
                  <Apple className="h-7 w-7 text-slate-500 mx-auto" aria-hidden="true" />
                  <p className="text-sm font-semibold text-slate-200">
                    Nenhum plano alimentar publicado ainda
                  </p>
                  <p className="text-xs text-slate-400">
                    {canManage
                      ? 'Publique o primeiro plano alimentar personalizado para este aluno.'
                      : 'Seu nutricionista disponibilizará aqui suas metas de macros, refeições e ajustes.'}
                  </p>
                </div>
              ) : (
                <div className="space-y-6">
                  {plans.map((plan) => (
                    <article
                      key={plan.id}
                      className="nexus-glass rounded-2xl p-5 sm:p-6 space-y-5"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800/80 pb-4">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span
                              className={`rounded px-2 py-0.5 font-semibold border ${
                                plan.status === 'active'
                                  ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300'
                                  : 'border-slate-700 bg-slate-800 text-slate-400'
                              }`}
                            >
                              {plan.status === 'active' ? 'Plano Vigente' : 'Histórico'}
                            </span>
                            <span className="rounded border border-sky-400/30 bg-sky-500/10 px-2 py-0.5 font-semibold text-sky-300">
                              {plan.contentType === 'orientacao'
                                ? 'Orientação Nutricional'
                                : plan.contentType === 'material'
                                  ? 'Material Complementar'
                                  : 'Plano Alimentar'}
                            </span>
                            <span className="text-slate-400 tabular-nums">
                              Atualizado em{' '}
                              {new Date(plan.updatedAtMs).toLocaleDateString('pt-BR')}
                            </span>
                          </div>
                          <h3 className="font-display text-xl sm:text-2xl font-bold uppercase text-white">
                            {plan.title}
                          </h3>
                          <p className="text-[11px] text-slate-400 tabular-nums">
                            Para:{' '}
                            <strong className="text-slate-200">
                              {resolveSafeFullName(plan.studentName, 'Aluno NEXUSFIT')}
                            </strong>{' '}
                            · Enviado por{' '}
                            <strong className="text-slate-300">
                              {resolveSafeFullName(plan.senderName, 'Nutricionista NEXUSFIT')}
                            </strong>{' '}
                            em {new Date(plan.sentAtMs || plan.updatedAtMs).toLocaleDateString('pt-BR')}
                          </p>
                        </div>

                        {canManage && (
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => openEditPlanForm(plan)}
                              className="inline-flex items-center gap-1 rounded-lg border border-sky-400/35 bg-sky-500/10 px-3 py-1.5 text-xs font-semibold text-sky-300 hover:bg-sky-500/20"
                            >
                              <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Editar</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleToggleStatus(plan)}
                              className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs text-slate-300 hover:text-white"
                            >
                              {plan.status === 'active' ? 'Mover para Histórico' : 'Tornar Vigente'}
                            </button>
                            {deletingPlanId === plan.id ? (
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => void handleDeletePlan(plan)}
                                  className="rounded-lg bg-rose-500 px-2.5 py-1.5 text-xs font-bold text-white hover:bg-rose-400"
                                >
                                  Confirmar
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeletingPlanId(null)}
                                  className="rounded-lg border border-slate-700 px-2.5 py-1.5 text-xs text-slate-300"
                                >
                                  Cancelar
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setDeletingPlanId(plan.id)}
                                aria-label={`Excluir conteúdo ${plan.title}`}
                                className="rounded-lg border border-rose-500/30 px-2.5 py-1.5 text-xs text-rose-300 hover:bg-rose-500/15"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                        {[
                          { label: 'Calorias', val: `${plan.caloriesTarget} kcal` },
                          { label: 'Proteínas', val: `${plan.proteinGrams} g` },
                          { label: 'Carboidratos', val: `${plan.carbsGrams} g` },
                          { label: 'Gorduras', val: `${plan.fatsGrams} g` },
                        ].map((m) => (
                          <div
                            key={m.label}
                            className="rounded-xl border border-slate-800 bg-slate-950/70 p-3"
                          >
                            <p className="text-[11px] text-slate-400">{m.label}</p>
                            <p className="text-base font-bold text-white tabular-nums mt-0.5">
                              {m.val}
                            </p>
                          </div>
                        ))}
                        <div className="rounded-xl border border-sky-400/25 bg-sky-500/10 p-3 col-span-2 sm:col-span-1">
                          <p className="text-[11px] text-sky-300 inline-flex items-center gap-1">
                            <Droplets className="h-3 w-3" aria-hidden="true" />
                            Hidratação
                          </p>
                          <p className="text-base font-bold text-sky-200 tabular-nums mt-0.5">
                            {plan.hydrationLiters} L/dia
                          </p>
                        </div>
                      </div>

                      <pre className="whitespace-pre-wrap rounded-xl border border-slate-800 bg-slate-950/70 p-4 text-xs sm:text-sm text-slate-200 font-sans leading-relaxed">
                        {plan.mealsText}
                      </pre>

                      {(plan.guidelinesText || plan.supplementsText) && (
                        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                          {plan.guidelinesText && (
                            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-1.5">
                              <p className="text-[11px] font-bold uppercase tracking-wider text-sky-400">
                                Orientações Nutricionais
                              </p>
                              <p className="text-xs sm:text-sm text-slate-300 whitespace-pre-wrap leading-relaxed">
                                {plan.guidelinesText}
                              </p>
                            </div>
                          )}
                          {plan.supplementsText && (
                            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-4 space-y-1.5">
                              <p className="text-[11px] font-bold uppercase tracking-wider text-sky-400">
                                Suplementação
                              </p>
                              <p className="text-xs sm:text-sm text-slate-300 whitespace-pre-wrap leading-relaxed">
                                {plan.supplementsText}
                              </p>
                            </div>
                          )}
                        </div>
                      )}

                      {plan.professionalNotes && (
                        <div className="rounded-xl border border-sky-400/25 bg-sky-500/10 p-4 space-y-1">
                          <p className="text-[11px] font-bold uppercase tracking-wider text-sky-300">
                            Observações do Nutricionista
                          </p>
                          <p className="text-xs sm:text-sm text-slate-200 leading-relaxed">
                            {plan.professionalNotes}
                          </p>
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              )}
            </section>
          )}

          {activeTab === 'historico' && (
            <section className="space-y-5">
              <div>
                <h2 className="font-display text-2xl font-bold uppercase text-white">
                  Histórico de Acompanhamento &amp; Observações
                </h2>
                <p className="text-xs sm:text-sm text-slate-300">
                  Acompanhamento conjunto de peso, composição corporal e observações registradas.
                </p>
              </div>

              {evolutions.length === 0 ? (
                <div className="nexus-glass rounded-2xl p-8 text-center text-xs text-slate-400">
                  Nenhum check-in físico registrado para este aluno até o momento.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                  {evolutions.map((entry) => (
                    <div
                      key={entry.id}
                      className="nexus-glass rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row gap-4"
                    >
                      <div className="h-40 sm:w-32 shrink-0 overflow-hidden rounded-xl border border-slate-800 bg-slate-950">
                        <ProtectedEvolutionImage
                          src={entry.photoUrl}
                          alt={`Evolução ${entry.recordedDate}`}
                        />
                      </div>
                      <div className="flex-1 space-y-2">
                        <div className="flex items-center justify-between text-xs">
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
                        </div>
                        {entry.studentNotes && (
                          <p className="text-xs text-slate-300">{entry.studentNotes}</p>
                        )}
                        {entry.professionalNotes && (
                          <div className="rounded-lg border border-sky-400/25 bg-sky-500/10 p-2.5 text-xs text-slate-200">
                            <span className="block text-[10px] font-bold uppercase text-sky-300 mb-0.5">
                              Observação Registrada
                            </span>
                            {entry.professionalNotes}
                          </div>
                        )}

                        {canManage && (
                          <div>
                            {reviewingEvoId === entry.id ? (
                              <div className="space-y-2 pt-1">
                                <textarea
                                  rows={2}
                                  value={reviewDraft}
                                  onChange={(e) => setReviewDraft(e.target.value)}
                                  placeholder="Observação nutricional sobre adesão, retenção ou resposta metabólica..."
                                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-xs text-white"
                                />
                                <div className="flex justify-end gap-2">
                                  <button
                                    type="button"
                                    onClick={() => setReviewingEvoId(null)}
                                    className="text-xs text-slate-400 px-2"
                                  >
                                    Cancelar
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => void handleSaveObservation(entry.id)}
                                    className="rounded bg-sky-500 px-3 py-1 text-xs font-bold text-slate-950"
                                  >
                                    Salvar
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setReviewingEvoId(entry.id);
                                  setReviewDraft(entry.professionalNotes || '');
                                }}
                                className="inline-flex items-center gap-1.5 text-xs font-semibold text-sky-300 hover:text-sky-200"
                              >
                                <MessageSquareText className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>
                                  {entry.professionalNotes
                                    ? 'Atualizar Observação'
                                    : 'Adicionar Observação'}
                                </span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {activeTab === 'meet' && (
            <MeetConsultationPanel
              area="nutricao"
              areaTitle="Nutrição"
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
