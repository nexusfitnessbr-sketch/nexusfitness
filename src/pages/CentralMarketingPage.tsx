import {
  ArrowLeft,
  BookOpen,
  ExternalLink,
  FilePlus2,
  Lock,
  Search,
  Trash2,
  TrendingUp,
  Video,
  X,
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
  where,
} from 'firebase/firestore';
import { AreaPricingSection } from '../components/central/AreaPricingSection';
import { AreaSalesPanel } from '../components/central/AreaSalesPanel';
import { CategoryAccessManager } from '../components/central/CategoryAccessManager';
import { MeetConsultationPanel } from '../components/central/MeetConsultationPanel';
import { useAuth } from '../context/AuthContext';
import { useCentralMembership } from '../hooks/useCentralMembership';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import type {
  MarketingFormat,
  MarketingMaterialItem,
  NexusRoute,
} from '../types/nexus';
import {
  canManageCentralArea,
  CENTRAL_AREA_LEADS,
  isValidExternalHttpUrl,
  MARKETING_TOPICS,
} from '../utils/nexusLogic';

interface CentralMarketingPageProps {
  onNavigate: (route: NexusRoute) => void;
  onOpenAuth: () => void;
}

type MarketingTab = 'materiais' | 'meet';

function toMs(val: unknown): number {
  if (val && typeof val === 'object' && 'toMillis' in val) {
    return (val as { toMillis: () => number }).toMillis();
  }
  return Date.now();
}

export function CentralMarketingPage({
  onNavigate,
  onOpenAuth,
}: CentralMarketingPageProps) {
  const { user, isAdmin, isVerified } = useAuth();
  const { myMembership, students, registerMyMembership, reloadMembership } =
    useCentralMembership();

  const canManage = canManageCentralArea(
    user?.email,
    isVerified,
    isAdmin,
    'marketing'
  );
  const hasEnrolledAccess = Boolean(
    canManage || (isVerified && myMembership?.marketingEnabled)
  );

  const [activeTab, setActiveTab] = useState<MarketingTab>('materiais');
  const [materials, setMaterials] = useState<MarketingMaterialItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedTopic, setSelectedTopic] = useState<string>('Todos');
  const [searchTerm, setSearchTerm] = useState('');
  const [openMaterial, setOpenMaterial] = useState<MarketingMaterialItem | null>(null);
  const [selectedStudentUid, setSelectedStudentUid] = useState('');

  // Composer State
  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState('');
  const [topic, setTopic] = useState<string>(MARKETING_TOPICS[0]);
  const [format, setFormat] = useState<MarketingFormat>('Aula');
  const [visibility, setVisibility] = useState<'enrolled' | 'public'>('enrolled');
  const [summary, setSummary] = useState('');
  const [content, setContent] = useState('');
  const [resourceUrl, setResourceUrl] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (canManage && !selectedStudentUid && students.length > 0) {
      const enabled = students.find((s) => s.marketingEnabled) || students[0];
      setSelectedStudentUid(enabled.uid);
    }
  }, [canManage, selectedStudentUid, students]);

  const loadMaterials = useCallback(async () => {
    setLoading(true);
    try {
      const publicQ = query(
        collection(db, 'marketingMaterials'),
        where('visibility', '==', 'public'),
        limit(30)
      );
      const q = hasEnrolledAccess
        ? query(collection(db, 'marketingMaterials'), limit(60))
        : publicQ;

      let snap;
      try {
        snap = await getDocs(q);
      } catch {
        if (hasEnrolledAccess) {
          snap = await getDocs(publicQ);
        } else {
          throw new Error('Falha ao carregar materiais de Digital Fitness.');
        }
      }

      const list: MarketingMaterialItem[] = [];
      snap.forEach((d) => {
        const data = d.data();
        list.push({
          id: d.id,
          title: String(data.title || ''),
          topic: String(data.topic || ''),
          format: (data.format as MarketingFormat) || 'Aula',
          summary: String(data.summary || ''),
          content: String(data.content || ''),
          resourceUrl: data.resourceUrl ? String(data.resourceUrl) : undefined,
          visibility: (data.visibility as 'enrolled' | 'public') || 'enrolled',
          leadEmail: String(data.leadEmail || CENTRAL_AREA_LEADS.marketing),
          authorId: String(data.authorId || ''),
          createdAtMs: toMs(data.createdAt),
          updatedAtMs: toMs(data.updatedAt),
        });
      });
      list.sort((a, b) => b.updatedAtMs - a.updatedAtMs);
      setMaterials(list);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'marketingMaterials');
    } finally {
      setLoading(false);
    }
  }, [hasEnrolledAccess]);

  useEffect(() => {
    void loadMaterials();
  }, [loadMaterials]);

  const filteredMaterials = useMemo(() => {
    return materials.filter((item) => {
      const matchesTopic = selectedTopic === 'Todos' || item.topic === selectedTopic;
      const q = searchTerm.trim().toLowerCase();
      const matchesSearch =
        !q ||
        item.title.toLowerCase().includes(q) ||
        item.summary.toLowerCase().includes(q) ||
        item.topic.toLowerCase().includes(q);
      return matchesTopic && matchesSearch;
    });
  }, [materials, searchTerm, selectedTopic]);

  const handlePublishMaterial = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !canManage) return;
    setErrorMsg(null);

    if (resourceUrl.trim() && !isValidExternalHttpUrl(resourceUrl)) {
      setErrorMsg('Informe uma URL válida (https://...) para o material complementar.');
      return;
    }

    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        title: title.trim().slice(0, 160),
        topic: topic.trim().slice(0, 80),
        format,
        summary: summary.trim().slice(0, 500),
        content: content.trim().slice(0, 8000),
        visibility,
        leadEmail: CENTRAL_AREA_LEADS.marketing,
        authorId: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (resourceUrl.trim()) {
        payload.resourceUrl = resourceUrl.trim().slice(0, 500);
      }

      await addDoc(collection(db, 'marketingMaterials'), payload);
      setTitle('');
      setSummary('');
      setContent('');
      setResourceUrl('');
      setShowForm(false);
      await loadMaterials();
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, 'marketingMaterials');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteMaterial = async (id: string) => {
    if (!canManage) return;
    try {
      await deleteDoc(doc(db, 'marketingMaterials', id));
      if (openMaterial?.id === id) setOpenMaterial(null);
      await loadMaterials();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `marketingMaterials/${id}`);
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
            <span>Central Fitness / Digital Fitness</span>
          </button>
          <div className="flex items-center gap-3">
            <TrendingUp className="h-7 w-7 text-sky-400 shrink-0" aria-hidden="true" />
            <h1 className="font-display text-3xl sm:text-5xl font-bold uppercase tracking-tight text-white">
              DIGITAL FITNESS
            </h1>
          </div>
          <p className="text-xs sm:text-sm text-slate-300 max-w-3xl">
            Posicionamento de autoridade, Instagram, captação de alunos, vendas de consultorias e mentorias.
          </p>
        </div>

        {canManage && students.length > 0 && activeTab === 'meet' && (
          <div className="w-full lg:w-80">
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
              Mentorado Selecionado
            </label>
            <select
              value={selectedStudentUid}
              onChange={(e) => setSelectedStudentUid(e.target.value)}
              className="w-full rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-sm text-white"
            >
              {students.map((st) => (
                <option key={st.uid} value={st.uid}>
                  {st.displayName} {st.marketingEnabled ? '· Ativo' : '· Pendente'}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-800/80 pb-3">
        <button
          type="button"
          onClick={() => setActiveTab('materiais')}
          className={`inline-flex items-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold uppercase tracking-wider transition-colors ${
            activeTab === 'materiais'
              ? 'bg-sky-500 text-slate-950'
              : 'border border-slate-800 bg-slate-900/60 text-slate-300 hover:text-white'
          }`}
        >
          <BookOpen className="h-4 w-4" aria-hidden="true" />
          <span>Aulas, Roteiros &amp; Estratégias ({materials.length})</span>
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
          <span>Mentorias Google Meet</span>
        </button>
      </div>

      {canManage && <AreaSalesPanel area="marketing" title="Digital Fitness" />}
      {canManage && (
        <CategoryAccessManager
          area="marketing"
          onMembershipChanged={reloadMembership}
        />
      )}

      {activeTab === 'materiais' && (
        <section className="space-y-6">
          {!hasEnrolledAccess && (
            <div className="rounded-2xl border border-sky-400/30 bg-sky-500/10 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <Lock className="h-5 w-5 text-sky-400 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <p className="text-sm font-semibold text-white">
                    Conteúdos exclusivos disponíveis para alunos habilitados
                  </p>
                  <p className="text-xs text-slate-300">
                    {!user
                      ? 'Entre na sua conta para solicitar acesso às aulas completas, scripts de vendas e mentorias.'
                      : !myMembership
                        ? 'Ative sua ficha de aluno para solicitar liberação nesta trilha de negócios.'
                        : 'Aguarde a liberação de acesso pelo responsável da área ou pelo administrador.'}
                  </p>
                </div>
              </div>
              {!user ? (
                <button
                  type="button"
                  onClick={onOpenAuth}
                  className="shrink-0 rounded-lg bg-sky-500 px-4 py-2 text-xs font-bold uppercase text-slate-950"
                >
                  Entrar
                </button>
              ) : !myMembership ? (
                <button
                  type="button"
                  onClick={() => void registerMyMembership()}
                  className="shrink-0 rounded-lg bg-sky-500 px-4 py-2 text-xs font-bold uppercase text-slate-950"
                >
                  Ativar Ficha
                </button>
              ) : null}
            </div>
          )}

          {!hasEnrolledAccess && (
            <AreaPricingSection area="marketing" title="Digital Fitness" onOpenAuth={onOpenAuth} />
          )}

          {/* Filters & Publish Button */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="relative w-full lg:w-80">
              <Search
                className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar aulas, roteiros, estratégias..."
                className="w-full rounded-xl border border-slate-700 bg-slate-900 pl-9 pr-3 py-2.5 text-xs text-white focus:border-sky-400 focus:outline-none"
              />
            </div>

            {canManage && (
              <button
                type="button"
                onClick={() => setShowForm((v) => !v)}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-sky-500 px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-slate-950 hover:bg-sky-400"
              >
                <FilePlus2 className="h-4 w-4" aria-hidden="true" />
                <span>{showForm ? 'Fechar Publicador' : 'Publicar Material / Aula'}</span>
              </button>
            )}
          </div>

          {/* Topic Filter Bar */}
          <div className="flex flex-wrap gap-2">
            {['Todos', ...MARKETING_TOPICS].map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setSelectedTopic(t)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  selectedTopic === t
                    ? 'bg-sky-500 text-slate-950'
                    : 'border border-slate-800 bg-slate-900/60 text-slate-300 hover:border-sky-400/40'
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          {errorMsg && (
            <div className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
              {errorMsg}
            </div>
          )}

          {canManage && showForm && (
            <form
              onSubmit={handlePublishMaterial}
              className="nexus-glass rounded-2xl p-6 space-y-4"
            >
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    Título do Material / Treinamento *
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={160}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Ex.: Funil de Stories para Fechar Consultorias de Alto Valor"
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    Tema Estratégico *
                  </label>
                  <select
                    value={topic}
                    onChange={(e) => setTopic(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                  >
                    {MARKETING_TOPICS.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    Formato *
                  </label>
                  <select
                    value={format}
                    onChange={(e) => setFormat(e.target.value as MarketingFormat)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                  >
                    {['Aula', 'Framework', 'Roteiro', 'Checklist', 'Mentoria'].map(
                      (fmt) => (
                        <option key={fmt} value={fmt}>
                          {fmt}
                        </option>
                      )
                    )}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    Visibilidade *
                  </label>
                  <select
                    value={visibility}
                    onChange={(e) =>
                      setVisibility(e.target.value as 'enrolled' | 'public')
                    }
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                  >
                    <option value="enrolled">Exclusivo para Alunos Liberados</option>
                    <option value="public">Aberto para Comunidade (Vitrine)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                    Link de Vídeo / Material Externo (opcional)
                  </label>
                  <input
                    type="url"
                    value={resourceUrl}
                    onChange={(e) => setResourceUrl(e.target.value)}
                    placeholder="https://..."
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Resumo Objetivo *
                </label>
                <input
                  type="text"
                  required
                  maxLength={500}
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  placeholder="O que o profissional ou aluno irá dominar com este material..."
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1.5">
                  Conteúdo Completo / Roteiro / Passo a Passo *
                </label>
                <textarea
                  rows={6}
                  required
                  maxLength={8000}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-sm text-white"
                />
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-sky-500 px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-slate-950 hover:bg-sky-400 disabled:opacity-60"
                >
                  {saving ? 'Publicando...' : 'Publicar Conteúdo'}
                </button>
              </div>
            </form>
          )}

          {loading ? (
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-48 rounded-2xl border border-slate-800 bg-slate-900/40 animate-pulse"
                />
              ))}
            </div>
          ) : filteredMaterials.length === 0 ? (
            <div className="nexus-glass rounded-2xl p-8 text-center space-y-2">
              <TrendingUp className="h-7 w-7 text-slate-500 mx-auto" aria-hidden="true" />
              <p className="text-sm font-semibold text-slate-200">
                Nenhum material encontrado para este filtro
              </p>
              <p className="text-xs text-slate-400">
                {canManage
                  ? 'Publique aulas, scripts de vendas e guias de posicionamento para os membros.'
                  : 'Novos materiais de Digital Fitness e crescimento profissional aparecerão aqui.'}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
              {filteredMaterials.map((item) => (
                <article
                  key={item.id}
                  className="nexus-glass rounded-2xl p-5 flex flex-col justify-between gap-4 hover:border-sky-400/35 transition-colors"
                >
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2 text-[11px] font-semibold">
                      <span className="text-sky-400 uppercase tracking-wider">
                        {item.format} · {item.topic}
                      </span>
                      <span className="text-slate-400">
                        {item.visibility === 'public' ? 'Aberto' : 'Exclusivo'}
                      </span>
                    </div>
                    <h3 className="font-display text-xl font-bold uppercase text-white">
                      {item.title}
                    </h3>
                    <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                      {item.summary}
                    </p>
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-3 border-t border-slate-800/80">
                    <button
                      type="button"
                      onClick={() => setOpenMaterial(item)}
                      className="rounded-lg bg-sky-500/15 border border-sky-400/35 px-3.5 py-2 text-xs font-bold uppercase tracking-wider text-sky-300 hover:bg-sky-500 hover:text-slate-950 transition-colors"
                    >
                      Abrir Material
                    </button>
                    {canManage && (
                      <button
                        type="button"
                        onClick={() => void handleDeleteMaterial(item.id)}
                        aria-label="Excluir material"
                        className="p-2 text-slate-400 hover:text-rose-400"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      )}

      {activeTab === 'meet' && (
        !user ? (
          <div className="nexus-glass rounded-2xl p-8 text-center space-y-4">
            <Lock className="h-8 w-8 text-sky-400 mx-auto" aria-hidden="true" />
            <p className="text-sm text-slate-300">
              Entre com sua conta para visualizar suas mentorias individuais agendadas pelo Google Meet.
            </p>
            <button
              type="button"
              onClick={onOpenAuth}
              className="rounded-lg bg-sky-500 px-6 py-2.5 text-xs font-bold uppercase text-slate-950"
            >
              Entrar na Conta
            </button>
          </div>
        ) : (
          <MeetConsultationPanel
            area="marketing"
            areaTitle="Digital Fitness"
            canManage={canManage}
            students={students}
            selectedStudentUid={selectedStudentUid || user.uid}
          />
        )
      )}

      {/* Material Detail Modal */}
      {openMaterial && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="nexus-glass max-h-[85vh] w-full max-w-2xl overflow-y-auto rounded-2xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-4 border-b border-slate-800 pb-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-sky-400">
                  {openMaterial.format} · {openMaterial.topic}
                </p>
                <h2 className="font-display text-2xl font-bold uppercase text-white mt-1">
                  {openMaterial.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setOpenMaterial(null)}
                aria-label="Fechar material"
                className="rounded-lg border border-slate-700 p-1.5 text-slate-300 hover:text-white"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <p className="text-sm text-slate-300 font-medium">{openMaterial.summary}</p>
            <pre className="whitespace-pre-wrap rounded-xl border border-slate-800 bg-slate-950/80 p-4 text-xs sm:text-sm text-slate-200 font-sans leading-relaxed">
              {openMaterial.content}
            </pre>

            {openMaterial.resourceUrl && (
              <div className="pt-2">
                <a
                  href={openMaterial.resourceUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 rounded-lg bg-sky-500 px-4 py-2.5 text-xs font-bold uppercase tracking-wider text-slate-950 hover:bg-sky-400"
                >
                  <ExternalLink className="h-4 w-4" aria-hidden="true" />
                  <span>Acessar Aula / Recurso Externo</span>
                </a>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
