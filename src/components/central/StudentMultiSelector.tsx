import { Check, Search, User as UserIcon, Users, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import type { CentralMembershipItem, NexusUserDirectoryEntry } from '../../types/nexus';
import { filterUsersByQuery, resolveSafeFullName } from '../../utils/nexusLogic';

interface StudentMultiSelectorProps {
  area: 'treinamento' | 'nutricao';
  selectedUids: string[];
  onChange: (
    uids: string[],
    metaMap: Record<string, { name: string; email: string }>
  ) => void;
  fallbackStudents?: CentralMembershipItem[];
  disabled?: boolean;
}

export function StudentMultiSelector({
  area,
  selectedUids,
  onChange,
  fallbackStudents = [],
  disabled = false,
}: StudentMultiSelectorProps) {
  const { getIdToken } = useAuth();
  const [searchQuery, setSearchQuery] = useState('');
  const [directoryUsers, setDirectoryUsers] = useState<NexusUserDirectoryEntry[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(true);
  const [supabaseSynced, setSupabaseSynced] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      setLoadingUsers(true);
      try {
        const token = await getIdToken();
        if (!token || cancelled) return;
        const resp = await fetch(
          `/api/central/users?q=${encodeURIComponent(searchQuery.trim())}`,
          {
            headers: { Authorization: `Bearer ${token}` },
          }
        );
        if (!resp.ok || cancelled) return;
        const data = (await resp.json()) as {
          users?: NexusUserDirectoryEntry[];
          supabaseTableReady?: boolean;
        };
        if (!cancelled) {
          setDirectoryUsers(Array.isArray(data.users) ? data.users : []);
          setSupabaseSynced(Boolean(data.supabaseTableReady));
        }
      } catch {
        // Fallback para alunos carregados via CentralMembership
      } finally {
        if (!cancelled) setLoadingUsers(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [getIdToken, searchQuery]);

  // Mescla usuários do Supabase com os alunos locais da Central Fitness
  const mergedDirectory = useMemo(() => {
    const map = new Map<string, NexusUserDirectoryEntry>();
    for (const st of fallbackStudents) {
      map.set(st.uid, {
        uid: st.uid,
        email: st.email,
        displayName: st.displayName,
        photoURL: st.photoURL,
        role: 'member',
        treinamentoEnabled: st.treinamentoEnabled,
        nutricaoEnabled: st.nutricaoEnabled,
        marketingEnabled: st.marketingEnabled,
      });
    }
    for (const u of directoryUsers) {
      const prev = map.get(u.uid);
      map.set(u.uid, {
        uid: u.uid,
        email: u.email || prev?.email || '',
        displayName: u.displayName || prev?.displayName || 'Usuário NEXUSFIT',
        photoURL: u.photoURL || prev?.photoURL,
        role: u.role || prev?.role,
        treinamentoEnabled: u.treinamentoEnabled ?? prev?.treinamentoEnabled,
        nutricaoEnabled: u.nutricaoEnabled ?? prev?.nutricaoEnabled,
        marketingEnabled: u.marketingEnabled ?? prev?.marketingEnabled,
      });
    }
    return Array.from(map.values()).sort((a, b) =>
      a.displayName.localeCompare(b.displayName, 'pt-BR')
    );
  }, [directoryUsers, fallbackStudents]);

  const filteredUsers = useMemo(
    () => filterUsersByQuery(mergedDirectory, searchQuery),
    [mergedDirectory, searchQuery]
  );

  const metaByUid = useMemo(() => {
    const out: Record<string, { name: string; email: string }> = {};
    for (const u of mergedDirectory) {
      out[u.uid] = { name: u.displayName, email: u.email };
    }
    return out;
  }, [mergedDirectory]);

  const emitChange = (nextUids: string[]) => {
    const unique = Array.from(new Set(nextUids));
    const meta: Record<string, { name: string; email: string }> = {};
    for (const uid of unique) {
      if (metaByUid[uid]) {
        meta[uid] = metaByUid[uid];
      }
    }
    onChange(unique, meta);
  };

  const toggleUid = (uid: string) => {
    if (disabled) return;
    if (selectedUids.includes(uid)) {
      emitChange(selectedUids.filter((id) => id !== uid));
    } else {
      emitChange([...selectedUids, uid]);
    }
  };

  const handleSelectFiltered = () => {
    if (disabled) return;
    const merged = Array.from(
      new Set([...selectedUids, ...filteredUsers.map((u) => u.uid)])
    );
    emitChange(merged);
  };

  const handleClearSelection = () => {
    if (disabled) return;
    emitChange([]);
  };

  return (
    <div className="rounded-xl border border-sky-400/25 bg-slate-950/75 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Users className="h-4 w-4 text-sky-400 shrink-0" aria-hidden="true" />
          <span className="text-xs font-bold uppercase tracking-wider text-white">
            Destinatários (Seleção de Alunos) *
          </span>
        </div>
        <div className="flex items-center gap-2 text-[11px]">
          {supabaseSynced && (
            <span className="text-slate-400">Diretório Supabase</span>
          )}
          <span
            className={`rounded border px-2 py-0.5 font-semibold ${
              selectedUids.length > 0
                ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300'
                : 'border-amber-500/35 bg-amber-500/10 text-amber-300'
            }`}
          >
            {selectedUids.length === 0
              ? 'Nenhum selecionado'
              : selectedUids.length === 1
                ? '1 aluno selecionado'
                : `${selectedUids.length} alunos selecionados`}
          </span>
        </div>
      </div>

      {/* Campo de pesquisa + ações em lote */}
      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Search
            className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2"
            aria-hidden="true"
          />
          <input
            type="search"
            disabled={disabled}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Pesquisar aluno por nome ou e-mail..."
            aria-label="Pesquisar aluno por nome ou e-mail"
            className="w-full rounded-lg border border-slate-700 bg-slate-900 pl-9 pr-3 py-2 text-xs text-white placeholder-slate-400 focus:border-sky-400 focus:outline-none"
          />
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={disabled || filteredUsers.length === 0}
            onClick={handleSelectFiltered}
            className="rounded-lg border border-sky-400/35 bg-sky-500/10 px-3 py-2 text-[11px] font-semibold text-sky-300 hover:bg-sky-500/20 disabled:opacity-45 transition-colors"
          >
            Selecionar filtrados ({filteredUsers.length})
          </button>
          {selectedUids.length > 0 && (
            <button
              type="button"
              disabled={disabled}
              onClick={handleClearSelection}
              className="rounded-lg border border-slate-700 px-3 py-2 text-[11px] font-semibold text-slate-300 hover:text-white transition-colors"
            >
              Limpar
            </button>
          )}
        </div>
      </div>

      {/* Chips dos alunos selecionados */}
      {selectedUids.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {selectedUids.map((uid) => {
            const info = metaByUid[uid];
            const label = resolveSafeFullName(info?.name, 'Aluno NEXUSFIT', info?.email);
            return (
              <span
                key={uid}
                className="inline-flex items-center gap-1.5 rounded-md border border-sky-400/35 bg-sky-500/12 px-2.5 py-1 text-xs text-sky-200"
              >
                <span className="max-w-[180px] truncate font-medium">{label}</span>
                {!disabled && (
                  <button
                    type="button"
                    onClick={() => toggleUid(uid)}
                    aria-label={`Remover ${label}`}
                    className="rounded p-0.5 text-sky-300 hover:bg-sky-400/20 hover:text-white"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                  </button>
                )}
              </span>
            );
          })}
        </div>
      )}

      {/* Lista rolável de usuários */}
      <div className="max-h-52 overflow-y-auto nexus-scroll rounded-lg border border-slate-800 bg-slate-900/60 divide-y divide-slate-800/70">
        {loadingUsers && mergedDirectory.length === 0 ? (
          <div className="p-4 text-center text-xs text-slate-400">
            Buscando usuários cadastrados...
          </div>
        ) : filteredUsers.length === 0 ? (
          <div className="p-4 text-center text-xs text-slate-400">
            Nenhum usuário encontrado para &ldquo;{searchQuery}&rdquo;.
          </div>
        ) : (
          filteredUsers.map((entry) => {
            const checked = selectedUids.includes(entry.uid);
            const isAreaActive =
              area === 'treinamento'
                ? entry.treinamentoEnabled
                : entry.nutricaoEnabled;
            return (
              <label
                key={entry.uid}
                className={`flex items-center justify-between gap-3 px-3 py-2.5 cursor-pointer transition-colors ${
                  checked ? 'bg-sky-500/12' : 'hover:bg-slate-800/50'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={disabled}
                    onChange={() => toggleUid(entry.uid)}
                    className="sr-only"
                  />
                  <span
                    className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
                      checked
                        ? 'border-sky-400 bg-sky-500 text-slate-950'
                        : 'border-slate-600 bg-slate-950'
                    }`}
                  >
                    {checked && <Check className="h-3 w-3 stroke-[3]" aria-hidden="true" />}
                  </span>

                  {entry.photoURL ? (
                    <img
                      src={entry.photoURL}
                      alt=""
                      referrerPolicy="no-referrer"
                      className="h-7 w-7 rounded-full object-cover shrink-0 ring-1 ring-slate-700"
                    />
                  ) : (
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-slate-800 text-slate-400">
                      <UserIcon className="h-3.5 w-3.5" aria-hidden="true" />
                    </span>
                  )}

                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-white truncate">
                      {resolveSafeFullName(entry.displayName, 'Aluno NEXUSFIT', entry.email)}
                    </p>
                  </div>
                </div>

                {isAreaActive !== undefined && (
                  <span
                    className={`shrink-0 text-[10px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded border ${
                      isAreaActive
                        ? 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300'
                        : 'border-slate-700 bg-slate-900 text-slate-400'
                    }`}
                  >
                    {isAreaActive ? 'Liberado' : 'Cadastrado'}
                  </span>
                )}
              </label>
            );
          })
        )}
      </div>
    </div>
  );
}
