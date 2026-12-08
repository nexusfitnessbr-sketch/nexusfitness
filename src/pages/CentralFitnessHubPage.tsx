import {
  Apple,
  ArrowRight,
  Check,
  Crown,
  Dumbbell,
  Lock,
  Megaphone,
  Search,
  ShieldCheck,
  TrendingUp,
  UserCheck,
  Users,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { NexusVipCard } from '../components/central/NexusVipCard';
import { useAuth } from '../context/AuthContext';
import { useCentralMembership } from '../hooks/useCentralMembership';
import type { CentralAreaKey, NexusRoute } from '../types/nexus';
import { CENTRAL_AREAS_META } from '../utils/nexusLogic';

interface CentralFitnessHubPageProps {
  onNavigate: (route: NexusRoute) => void;
  onOpenAuth: () => void;
}

export function CentralFitnessHubPage({
  onNavigate,
  onOpenAuth,
}: CentralFitnessHubPageProps) {
  const { user, isAdmin, isVerified, isVip, centralLeadArea } = useAuth();
  const {
    myMembership,
    students,
    loading,
    enrolling,
    isStaff,
    registerMyMembership,
    toggleStudentAreaAccess,
  } = useCentralMembership();

  const [goalInput, setGoalInput] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [updatingStudentId, setUpdatingStudentId] = useState<string | null>(null);

  const areaIcons: Record<CentralAreaKey, typeof Dumbbell> = {
    treinamento: Dumbbell,
    nutricao: Apple,
    marketing: TrendingUp,
  };

  const filteredStudents = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    if (!q) return students;
    return students.filter(
      (s) =>
        s.displayName.toLowerCase().includes(q) ||
        s.email.toLowerCase().includes(q)
    );
  }, [searchTerm, students]);

  const hasAccessToArea = (area: CentralAreaKey): boolean => {
    if (isAdmin || centralLeadArea === area) return true;
    if (!myMembership) return false;
    if (area === 'treinamento') return myMembership.treinamentoEnabled;
    if (area === 'nutricao') return myMembership.nutricaoEnabled;
    return myMembership.marketingEnabled;
  };

  const handleToggle = async (
    targetUid: string,
    area: CentralAreaKey,
    nextVal: boolean
  ) => {
    setUpdatingStudentId(`${targetUid}_${area}`);
    try {
      await toggleStudentAreaAccess(targetUid, area, nextVal);
    } finally {
      setUpdatingStudentId(null);
    }
  };

  const roleSummary = isAdmin
    ? 'Administrador Global · Acesso Total às 3 Áreas'
    : centralLeadArea === 'treinamento'
      ? 'Responsável Técnico · Treinamento'
      : centralLeadArea === 'nutricao'
        ? 'Responsável Técnico · Nutrição'
        : centralLeadArea === 'marketing'
          ? 'Responsável · Digital Fitness'
          : myMembership
            ? 'Aluno Cadastrado na Central Fitness'
            : 'Membro NEXUSFIT';

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-8 sm:px-6 lg:px-8 space-y-10">
      {/* Header */}
      <div className="border-b border-slate-800/80 pb-6 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="space-y-2 max-w-3xl">
          <p className="text-xs font-semibold tracking-[0.18em] uppercase text-sky-400">
            Área Exclusiva da Comunidade NEXUSFIT
          </p>
          <h1 className="font-display text-3xl sm:text-5xl font-bold uppercase tracking-tight text-white">
            CENTRAL FITNESS
          </h1>
          <p className="text-sm sm:text-base text-slate-300 leading-relaxed">
            <span className="text-sky-300 font-semibold">
              Performance, Saúde e Negócios.
            </span>{' '}
            Ambiente integrado com acompanhamento individual de treino, planos alimentares personalizados, comparação de evolução física e mentorias de Digital Fitness.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start lg:self-auto">
          {isVip && (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-amber-400/45 bg-amber-400/15 px-3 py-2 text-xs font-bold uppercase tracking-wider text-amber-200">
              <Crown className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
              <span>VIP</span>
            </span>
          )}
          <div className="flex items-center gap-2 rounded-xl border border-sky-400/25 bg-sky-500/10 px-4 py-2.5 text-xs font-semibold text-sky-200">
            <ShieldCheck className="h-4 w-4 text-sky-400 shrink-0" aria-hidden="true" />
            <span>{user ? roleSummary : 'Faça login para acessar sua área privada'}</span>
          </div>
        </div>
      </div>

      {/* Student Onboarding / Status Bar */}
      {!user ? (
        <div className="nexus-glass rounded-2xl p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
          <div className="space-y-1.5">
            <h2 className="font-display text-2xl font-bold uppercase text-white">
              Entre para acessar seus protocolos individuais
            </h2>
            <p className="text-sm text-slate-300 max-w-2xl">
              Cada aluno possui ambiente privado com seus treinos, planos alimentares, fotos de evolução, histórico de acompanhamento e chamadas pelo Google Meet.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenAuth}
            className="whitespace-nowrap shrink-0 rounded-lg bg-sky-500 px-5 py-3 text-xs font-bold uppercase tracking-wider text-slate-950 hover:bg-sky-400 transition-colors"
          >
            Entrar / Cadastrar
          </button>
        </div>
      ) : !isVerified ? (
        <div className="rounded-2xl border border-amber-500/35 bg-amber-500/10 p-5 text-sm text-amber-200">
          Verifique seu endereço de e-mail para habilitar a Central Fitness e proteger seus dados privados de acompanhamento.
        </div>
      ) : !loading && !myMembership && !isStaff ? (
        <div className="nexus-glass rounded-2xl p-6 sm:p-8 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-1">
              <h2 className="font-display text-2xl font-bold uppercase text-white">
                Ative sua Ficha de Aluno na Central Fitness
              </h2>
              <p className="text-sm text-slate-300">
                Cadastre seu perfil para aparecer no painel dos responsáveis de Treinamento, Nutrição e Digital Fitness e receber seus protocolos personalizados.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row gap-3 w-full lg:w-auto">
              <input
                type="text"
                value={goalInput}
                onChange={(e) => setGoalInput(e.target.value)}
                maxLength={240}
                placeholder="Seu objetivo principal (ex.: Hipertrofia / Recomposição)"
                className="sm:w-72 rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-sm text-white focus:border-sky-400 focus:outline-none"
              />
              <button
                type="button"
                disabled={enrolling}
                onClick={() => void registerMyMembership(goalInput)}
                className="whitespace-nowrap rounded-lg bg-sky-500 px-5 py-2.5 text-xs font-bold uppercase tracking-wider text-slate-950 hover:bg-sky-400 disabled:opacity-60 transition-colors"
              >
                {enrolling ? 'Ativando...' : 'Ativar Ficha de Aluno'}
              </button>
            </div>
          </div>
        </div>
      ) : myMembership && !isStaff ? (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/50 p-5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <UserCheck className="h-5 w-5 text-sky-400 shrink-0" aria-hidden="true" />
            <div>
              <p className="text-sm font-semibold text-white">
                Ficha ativa: {myMembership.displayName}
              </p>
              <p className="text-xs text-slate-400">
                {myMembership.goal
                  ? `Objetivo: ${myMembership.goal}`
                  : 'Solicite a liberação da sua área ao responsável correspondente ou administrador.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs font-medium">
            <span
              className={
                myMembership.treinamentoEnabled ? 'text-emerald-400' : 'text-slate-500'
              }
            >
              Treinamento: {myMembership.treinamentoEnabled ? 'Liberado' : 'Pendente'}
            </span>
            <span className="text-slate-700">·</span>
            <span
              className={
                myMembership.nutricaoEnabled ? 'text-emerald-400' : 'text-slate-500'
              }
            >
              Nutrição: {myMembership.nutricaoEnabled ? 'Liberado' : 'Pendente'}
            </span>
            <span className="text-slate-700">·</span>
            <span
              className={
                myMembership.marketingEnabled ? 'text-emerald-400' : 'text-slate-500'
              }
            >
              Digital Fitness: {myMembership.marketingEnabled ? 'Liberado' : 'Pendente'}
            </span>
          </div>
        </div>
      ) : null}

      <NexusVipCard onOpenAuth={onOpenAuth} />

      {/* 3 Independent Category Pillars */}
      <section aria-labelledby="heading-pilares-central" className="space-y-5">
        <div className="flex items-end justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-sky-400">
              3 Pilares Especializados
            </p>
            <h2
              id="heading-pilares-central"
              className="font-display text-2xl sm:text-3xl font-bold uppercase text-white mt-1"
            >
              ESCOLHA SUA ÁREA DE ATUAÇÃO
            </h2>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          {CENTRAL_AREAS_META.map((area) => {
            const Icon = areaIcons[area.key];
            const unlocked = hasAccessToArea(area.key);
            const isLeadOfArea = centralLeadArea === area.key;

            return (
              <div
                key={area.key}
                className="nexus-glass rounded-2xl p-6 sm:p-7 flex flex-col justify-between gap-6 hover:border-sky-400/40 transition-colors"
              >
                <div className="space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-sky-400/30 bg-sky-500/10 text-sky-400">
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <span
                      className={`text-[11px] font-semibold uppercase tracking-wider ${
                        isAdmin || isLeadOfArea
                          ? 'text-sky-300'
                          : unlocked
                            ? 'text-emerald-400'
                            : 'text-slate-400'
                      }`}
                    >
                      {isAdmin
                        ? 'Admin Global'
                        : isLeadOfArea
                          ? 'Seu Painel'
                          : unlocked
                            ? 'Acesso Liberado'
                            : 'Área Privada'}
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    <h3 className="font-display text-2xl font-bold uppercase text-white">
                      {area.title}
                    </h3>
                    <p className="text-sm text-slate-300 leading-relaxed pt-1">
                      {area.subtitle}
                    </p>
                  </div>

                  <ul className="space-y-2 border-t border-slate-800/80 pt-4">
                    {area.highlights.map((hl) => (
                      <li
                        key={hl}
                        className="flex items-start gap-2 text-xs text-slate-300"
                      >
                        <Check
                          className="h-3.5 w-3.5 text-sky-400 shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                        <span>{hl}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <a
                  href={area.route}
                  onClick={(e) => {
                    e.preventDefault();
                    onNavigate(area.route);
                  }}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-sky-500 px-5 py-3 text-xs font-bold uppercase tracking-wider text-slate-950 hover:bg-sky-400 transition-colors"
                >
                  {!unlocked && !isStaff && (
                    <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>
                    {isStaff && (isAdmin || isLeadOfArea)
                      ? `Gerenciar ${area.shortTitle}`
                      : `Acessar ${area.shortTitle}`}
                  </span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </a>
              </div>
            );
          })}
        </div>
      </section>

      {/* Role-Scoped Student Entitlements Management (for Area Leads & Main Admin) */}
      {isStaff && (
        <section
          aria-labelledby="heading-gestao-alunos"
          className="nexus-glass rounded-2xl p-6 sm:p-8 space-y-5"
        >
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-sky-400">
                <Users className="h-4 w-4" aria-hidden="true" />
                <span className="text-xs font-semibold uppercase tracking-wider">
                  Controle de Acesso por Área
                </span>
              </div>
              <h2
                id="heading-gestao-alunos"
                className="font-display text-2xl font-bold uppercase text-white"
              >
                Alunos na Central Fitness ({students.length})
              </h2>
              <p className="text-xs text-slate-300">
                {isAdmin
                  ? 'Administrador Principal: gerencie a liberação dos alunos nas 3 categorias.'
                  : `Responsável por ${
                      centralLeadArea === 'treinamento'
                        ? 'Treinamento'
                        : centralLeadArea === 'nutricao'
                          ? 'Nutrição'
                          : 'Digital Fitness'
                    }: libere ou revogue o acesso apenas da sua área.`}
              </p>
            </div>

            <div className="relative w-full sm:w-72">
              <Search
                className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar aluno por nome ou e-mail..."
                className="w-full rounded-lg border border-slate-700 bg-slate-900 pl-9 pr-3 py-2 text-xs text-white focus:border-sky-400 focus:outline-none"
              />
            </div>
          </div>

          {filteredStudents.length === 0 ? (
            <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-6 text-center text-xs text-slate-400">
              Nenhum aluno cadastrado encontrado. Peça ao membro para clicar em &ldquo;Ativar Ficha de Aluno&rdquo; nesta página.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-800 text-slate-400 uppercase tracking-wider">
                    <th className="py-3 pr-4 font-semibold">Aluno</th>
                    <th className="py-3 px-3 font-semibold">Objetivo</th>
                    {(isAdmin || centralLeadArea === 'treinamento') && (
                      <th className="py-3 px-3 font-semibold text-center">Treinamento</th>
                    )}
                    {(isAdmin || centralLeadArea === 'nutricao') && (
                      <th className="py-3 px-3 font-semibold text-center">Nutrição</th>
                    )}
                    {(isAdmin || centralLeadArea === 'marketing') && (
                      <th className="py-3 px-3 font-semibold text-center">Marketing</th>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {filteredStudents.map((st) => (
                    <tr key={st.uid} className="hover:bg-slate-900/40">
                      <td className="py-3 pr-4">
                        <p className="font-semibold text-white">{st.displayName}</p>
                        <p className="text-[11px] text-slate-400 font-mono">{st.email}</p>
                      </td>
                      <td className="py-3 px-3 text-slate-300 max-w-[220px] truncate">
                        {st.goal || '—'}
                      </td>
                      {(isAdmin || centralLeadArea === 'treinamento') && (
                        <td className="py-3 px-3 text-center">
                          <button
                            type="button"
                            disabled={updatingStudentId === `${st.uid}_treinamento`}
                            onClick={() =>
                              void handleToggle(
                                st.uid,
                                'treinamento',
                                !st.treinamentoEnabled
                              )
                            }
                            className={`rounded-lg px-3 py-1.5 text-[11px] font-semibold border transition-colors ${
                              st.treinamentoEnabled
                                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                                : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-white'
                            }`}
                          >
                            {st.treinamentoEnabled ? 'Ativo' : 'Liberar'}
                          </button>
                        </td>
                      )}
                      {(isAdmin || centralLeadArea === 'nutricao') && (
                        <td className="py-3 px-3 text-center">
                          <button
                            type="button"
                            disabled={updatingStudentId === `${st.uid}_nutricao`}
                            onClick={() =>
                              void handleToggle(st.uid, 'nutricao', !st.nutricaoEnabled)
                            }
                            className={`rounded-lg px-3 py-1.5 text-[11px] font-semibold border transition-colors ${
                              st.nutricaoEnabled
                                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                                : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-white'
                            }`}
                          >
                            {st.nutricaoEnabled ? 'Ativo' : 'Liberar'}
                          </button>
                        </td>
                      )}
                      {(isAdmin || centralLeadArea === 'marketing') && (
                        <td className="py-3 px-3 text-center">
                          <button
                            type="button"
                            disabled={updatingStudentId === `${st.uid}_marketing`}
                            onClick={() =>
                              void handleToggle(st.uid, 'marketing', !st.marketingEnabled)
                            }
                            className={`rounded-lg px-3 py-1.5 text-[11px] font-semibold border transition-colors ${
                              st.marketingEnabled
                                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                                : 'border-slate-700 bg-slate-900 text-slate-400 hover:text-white'
                            }`}
                          >
                            {st.marketingEnabled ? 'Ativo' : 'Liberar'}
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Community Link */}
      <div className="rounded-2xl border border-slate-800/80 bg-slate-950/60 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Megaphone className="h-5 w-5 text-sky-400 shrink-0" aria-hidden="true" />
          <p className="text-xs sm:text-sm text-slate-300">
            Quer interagir no Chat Geral ou ler os avisos oficiais da NEXUSFIT?
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('/comunidade')}
          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-sky-400/35 bg-sky-500/10 px-4 py-2 text-xs font-semibold text-sky-300 hover:bg-sky-500 hover:text-slate-950 transition-colors shrink-0"
        >
          <span>Ir para Comunidade</span>
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
