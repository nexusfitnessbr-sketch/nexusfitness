import { LogOut, Menu, Shield, User as UserIcon, X } from 'lucide-react';
import { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import type { NexusRoute } from '../types/nexus';

interface HeaderProps {
  currentRoute: NexusRoute;
  onNavigate: (route: NexusRoute) => void;
  onOpenAuth: () => void;
}

const NAV_ITEMS: Array<{ route: NexusRoute; label: string }> = [
  { route: '/', label: 'Início' },
  { route: '/comunidade', label: 'Comunidade' },
  { route: '/central-fitness', label: 'Central Fitness' },
  { route: '/nexus-news', label: 'NEXUS NEWS' },
  { route: '/videos', label: 'Vídeos' },
];

export function Header({ currentRoute, onNavigate, onOpenAuth }: HeaderProps) {
  const { user, profile, isAdmin, logout } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const displayName = profile?.displayName || user?.displayName || 'Membro';

  const handleLinkClick = (route: NexusRoute) => {
    setMobileMenuOpen(false);
    onNavigate(route);
  };

  return (
    <header className="sticky top-0 z-40 border-b border-sky-400/15 bg-[#050810]/85 backdrop-blur-xl">
      <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-3 sm:gap-6 px-3 py-3 sm:px-6 lg:px-8">
        {/* Zone 1: Brand Wordmark */}
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
            handleLinkClick('/');
          }}
          className="flex items-center gap-2 sm:gap-2.5 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 rounded-md"
        >
          <img
            src="/assets/aistudio/logonexus_84780210.jpg"
            alt="NEXUSFIT"
            className="h-8 w-8 sm:h-9 sm:w-9 rounded-full object-cover ring-1 ring-sky-400/40"
          />
          <span className="font-display text-xl sm:text-2xl font-bold tracking-wider text-white">
            NEXUSFIT
          </span>
        </a>

        {/* Zone 2: Independent Page Navigation */}
        <nav
          aria-label="Navegação principal"
          className="hidden md:flex items-center gap-7 text-sm font-medium"
        >
          {NAV_ITEMS.map((item) => {
            const active =
              item.route === '/central-fitness'
                ? currentRoute.startsWith('/central-fitness')
                : currentRoute === item.route;
            return (
              <a
                key={item.route}
                href={item.route}
                aria-current={active ? 'page' : undefined}
                onClick={(e) => {
                  e.preventDefault();
                  handleLinkClick(item.route);
                }}
                className={`relative py-1 whitespace-nowrap shrink-0 transition-colors ${
                  active
                    ? 'text-sky-400 font-semibold'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {item.label}
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 -bottom-[13px] h-0.5 bg-sky-400"
                  />
                )}
              </a>
            );
          })}
        </nav>

        {/* Zone 3: Auth / Profile / Admin Action */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          {!user ? (
            <button
              type="button"
              onClick={onOpenAuth}
              className="whitespace-nowrap shrink-0 rounded-lg bg-sky-500 px-3 py-2 sm:px-4 text-xs sm:text-sm font-semibold text-slate-950 hover:bg-sky-400 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
            >
              <span className="sm:hidden">Entrar</span>
              <span className="hidden sm:inline">Entrar / Cadastrar</span>
            </button>
          ) : (
            <div className="flex items-center gap-2">
              {isAdmin && (
                <button
                  type="button"
                  onClick={() =>
                    handleLinkClick(currentRoute === '/admin' ? '/' : '/admin')
                  }
                  className={`hidden sm:inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg px-3 py-2 text-xs font-semibold border transition-colors ${
                    currentRoute === '/admin'
                      ? 'bg-sky-500 text-slate-950 border-sky-400'
                      : 'border-sky-400/30 bg-sky-500/10 text-sky-300 hover:bg-sky-500/20'
                  }`}
                >
                  <Shield className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{currentRoute === '/admin' ? 'Sair do Admin' : 'Painel Admin'}</span>
                </button>
              )}

              <div className="hidden sm:flex items-center gap-2 rounded-lg border border-slate-700/70 bg-slate-900/70 px-2.5 py-1.5">
                {profile?.photoURL || user.photoURL ? (
                  <img
                    src={profile?.photoURL || user.photoURL || ''}
                    alt={displayName}
                    referrerPolicy="no-referrer"
                    className="h-6 w-6 rounded-full object-cover"
                  />
                ) : (
                  <UserIcon className="h-4 w-4 text-sky-400" aria-hidden="true" />
                )}
                <span className="max-w-[130px] truncate text-xs font-medium text-slate-200">
                  {displayName}
                </span>
              </div>

              <button
                type="button"
                onClick={() => void logout()}
                aria-label="Sair da conta"
                title="Sair da conta"
                className="inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-lg border border-slate-700/80 bg-slate-900/80 px-2.5 sm:px-3 py-2 text-xs font-medium text-slate-300 hover:text-white hover:border-slate-500 transition-colors"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Sair</span>
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-label={mobileMenuOpen ? 'Fechar menu' : 'Abrir menu'}
            aria-expanded={mobileMenuOpen}
            className="md:hidden inline-flex items-center justify-center rounded-lg border border-slate-700/80 p-2 text-slate-300 hover:text-white"
          >
            {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>
      </div>

      {mobileMenuOpen && (
        <div className="md:hidden border-t border-slate-800/80 bg-[#070c18] px-4 py-4 space-y-2">
          {user && (
            <div className="flex items-center gap-2.5 rounded-lg border border-slate-800 bg-slate-900/60 px-3 py-2 mb-2">
              {profile?.photoURL || user.photoURL ? (
                <img
                  src={profile?.photoURL || user.photoURL || ''}
                  alt={displayName}
                  referrerPolicy="no-referrer"
                  className="h-7 w-7 rounded-full object-cover"
                />
              ) : (
                <UserIcon className="h-4 w-4 text-sky-400" aria-hidden="true" />
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold text-white">{displayName}</p>
                <p className="truncate text-[11px] text-slate-400">{user.email}</p>
              </div>
            </div>
          )}

          {NAV_ITEMS.map((item) => {
            const active =
              item.route === '/central-fitness'
                ? currentRoute.startsWith('/central-fitness')
                : currentRoute === item.route;
            return (
              <a
                key={item.route}
                href={item.route}
                onClick={(e) => {
                  e.preventDefault();
                  handleLinkClick(item.route);
                }}
                className={`block rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ${
                  active
                    ? 'bg-sky-500/15 text-sky-300 font-semibold'
                    : 'text-slate-200 hover:text-sky-300'
                }`}
              >
                {item.label}
              </a>
            );
          })}
          {isAdmin && (
            <button
              type="button"
              onClick={() =>
                handleLinkClick(currentRoute === '/admin' ? '/' : '/admin')
              }
              className="mt-2 flex w-full items-center justify-center gap-2 rounded-lg border border-sky-400/30 bg-sky-500/10 py-2.5 text-sm font-semibold text-sky-300"
            >
              <Shield className="h-4 w-4" aria-hidden="true" />
              <span>
                {currentRoute === '/admin' ? 'Voltar ao Início' : 'Painel Administrativo'}
              </span>
            </button>
          )}
        </div>
      )}
    </header>
  );
}
