import {
  Bell,
  CheckCheck,
  Crown,
  LogOut,
  Menu,
  Shield,
  User as UserIcon,
  X,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../context/AuthContext';
import { useNotifications } from '../hooks/useNotifications';
import type { NexusRoute, PlatformNotificationItem } from '../types/nexus';
import { CENTRAL_AREA_LABELS, formatPtBrDateTimeFull } from '../utils/nexusLogic';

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
  const { user, profile, isAdmin, isVip, logout } = useAuth();
  const { notifications, unreadCount, markAsRead, markAllAsRead } = useNotifications();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [scrollHidden, setScrollHidden] = useState(false);
  const lastScrollYRef = useRef(0);
  const anchorYRef = useRef(0);
  const lastDirRef = useRef<'up' | 'down' | null>(null);
  const notifContainerRef = useRef<HTMLDivElement | null>(null);

  const displayName = profile?.displayName || user?.displayName || 'Membro';

  useEffect(() => {
    setScrollHidden(false);
    setNotifOpen(false);
    const y = window.scrollY || 0;
    lastScrollYRef.current = y;
    anchorYRef.current = y;
    lastDirRef.current = null;
  }, [currentRoute]);

  useEffect(() => {
    if (!notifOpen) return;
    const onOutside = (ev: MouseEvent) => {
      if (
        notifContainerRef.current &&
        !notifContainerRef.current.contains(ev.target as Node)
      ) {
        setNotifOpen(false);
      }
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setNotifOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [notifOpen]);

  useEffect(() => {
    let rafId = 0;

    const updateVisibility = () => {
      rafId = 0;
      const currentY = Math.max(0, window.scrollY || window.pageYOffset || 0);
      const prevY = lastScrollYRef.current;

      if (currentY <= 48) {
        setScrollHidden(false);
        anchorYRef.current = currentY;
        lastDirRef.current = null;
        lastScrollYRef.current = currentY;
        return;
      }

      if (currentY > prevY) {
        if (lastDirRef.current !== 'down') {
          lastDirRef.current = 'down';
          anchorYRef.current = prevY;
        }
        if (currentY - anchorYRef.current > 18 && currentY > 72) {
          setScrollHidden(true);
          anchorYRef.current = currentY;
        }
      } else if (currentY < prevY) {
        if (lastDirRef.current !== 'up') {
          lastDirRef.current = 'up';
          anchorYRef.current = prevY;
        }
        if (anchorYRef.current - currentY > 18) {
          setScrollHidden(false);
          anchorYRef.current = currentY;
        }
      }

      lastScrollYRef.current = currentY;
    };

    const handleScroll = () => {
      if (!rafId) {
        rafId = window.requestAnimationFrame(updateVisibility);
      }
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', handleScroll);
      if (rafId) {
        window.cancelAnimationFrame(rafId);
      }
    };
  }, []);

  const isHeaderHidden = scrollHidden && !mobileMenuOpen && !notifOpen;

  const handleLinkClick = (route: NexusRoute) => {
    setMobileMenuOpen(false);
    setNotifOpen(false);
    onNavigate(route);
  };

  const handleNotificationSelect = async (item: PlatformNotificationItem) => {
    if (!item.read) {
      await markAsRead(item.id);
    }
    setNotifOpen(false);
    setMobileMenuOpen(false);
    onNavigate(item.linkRoute || '/perfil');
  };

  return (
    <header
      className={`sticky top-0 z-40 border-b border-sky-400/15 bg-[#050810]/85 backdrop-blur-xl transition-all duration-300 ease-out will-change-transform ${
        isHeaderHidden
          ? '-translate-y-3 opacity-0 pointer-events-none'
          : 'translate-y-0 opacity-100 pointer-events-auto'
      }`}
    >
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
          className="hidden md:flex items-center gap-4 lg:gap-7 text-xs lg:text-sm font-medium uppercase tracking-wide"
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

              <div ref={notifContainerRef} className="relative">
                <button
                  type="button"
                  onClick={() => setNotifOpen((prev) => !prev)}
                  aria-label={
                    unreadCount > 0
                      ? `Notificações (${unreadCount} não lidas)`
                      : 'Notificações'
                  }
                  aria-expanded={notifOpen}
                  className={`relative inline-flex items-center justify-center rounded-lg border p-2 transition-colors ${
                    notifOpen
                      ? 'border-sky-400 bg-sky-500/15 text-sky-300'
                      : 'border-slate-700/70 bg-slate-900/70 text-slate-200 hover:border-sky-400/50 hover:text-white'
                  }`}
                >
                  <Bell className="h-4 w-4" aria-hidden="true" />
                  {unreadCount > 0 && (
                    <span className="absolute -right-1.5 -top-1.5 inline-flex min-w-[18px] items-center justify-center rounded-full bg-sky-400 px-1 py-0.5 text-[10px] font-bold leading-none text-slate-950 font-mono-tabular">
                      {unreadCount > 99 ? '99+' : unreadCount}
                    </span>
                  )}
                </button>

                {notifOpen && (
                  <div
                    role="dialog"
                    aria-label="Central rápida de notificações"
                    className="fixed inset-x-3 top-16 sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-2 sm:w-96 rounded-xl border border-slate-700/80 bg-[#080d1a] p-3.5 shadow-2xl space-y-3 z-50"
                  >
                    <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
                      <div>
                        <p className="text-xs font-bold uppercase tracking-wider text-white">
                          Notificações
                        </p>
                        <p className="text-[11px] text-slate-400 font-mono-tabular">
                          {unreadCount > 0
                            ? `${unreadCount} não lida${unreadCount > 1 ? 's' : ''}`
                            : 'Tudo em dia'}
                        </p>
                      </div>
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={() => void markAllAsRead()}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-400 hover:text-sky-300"
                        >
                          <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Marcar todas</span>
                        </button>
                      )}
                    </div>

                    {notifications.length === 0 ? (
                      <p className="py-5 text-center text-xs text-slate-400">
                        Nenhuma notificação disponível no momento.
                      </p>
                    ) : (
                      <div className="max-h-72 overflow-y-auto space-y-2 pr-0.5">
                        {notifications.slice(0, 6).map((item) => {
                          const scopeText =
                            item.scope === 'general'
                              ? 'Geral'
                              : item.scope === 'private'
                                ? item.category
                                  ? `${CENTRAL_AREA_LABELS[item.category]} · Individual`
                                  : 'Individual'
                                : item.category
                                  ? CENTRAL_AREA_LABELS[item.category]
                                  : 'Categoria';
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={() => void handleNotificationSelect(item)}
                              className={`w-full text-left rounded-lg border px-3 py-2.5 transition-colors space-y-1 ${
                                item.read
                                  ? 'border-slate-800/80 bg-slate-900/40 text-slate-300 hover:border-slate-700'
                                  : 'border-sky-400/35 bg-sky-500/10 text-white hover:border-sky-400/60'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2 text-[10px] text-slate-400">
                                <span className="font-semibold uppercase tracking-wider text-sky-300">
                                  {scopeText}
                                </span>
                                <span className="font-mono-tabular shrink-0">
                                  {formatPtBrDateTimeFull(item.createdAt)}
                                </span>
                              </div>
                              <div className="flex items-start gap-2">
                                {!item.read && (
                                  <span
                                    aria-hidden="true"
                                    className="mt-1.5 h-1.5 w-1.5 rounded-full bg-sky-400 shrink-0"
                                  />
                                )}
                                <div className="min-w-0 flex-1">
                                  <p className="text-xs font-semibold text-white truncate">
                                    {item.title}
                                  </p>
                                  <p className="text-[11px] text-slate-300 line-clamp-2">
                                    {item.message}
                                  </p>
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => handleLinkClick('/perfil')}
                      className="w-full rounded-lg border border-slate-700/80 bg-slate-900/70 py-2 text-xs font-semibold text-sky-300 hover:border-sky-400/50 hover:text-white transition-colors"
                    >
                      Abrir Central de Notificações no Painel →
                    </button>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => handleLinkClick('/perfil')}
                aria-label={`Abrir painel de ${displayName}`}
                className={`hidden sm:inline-flex items-center gap-2 rounded-lg border px-2.5 py-1.5 transition-colors ${
                  currentRoute === '/perfil'
                    ? 'border-sky-400 bg-sky-500/15 text-white'
                    : 'border-slate-700/70 bg-slate-900/70 text-slate-200 hover:border-sky-400/50 hover:text-white'
                }`}
              >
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
                <span className="max-w-[130px] truncate text-xs font-medium">
                  {displayName}
                </span>
                {isVip && (
                  <span className="inline-flex items-center gap-0.5 rounded border border-amber-400/45 bg-amber-400/12 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-200">
                    <Crown className="h-2.5 w-2.5 text-amber-300" aria-hidden="true" />
                    VIP
                  </span>
                )}
              </button>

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
            <button
              type="button"
              onClick={() => handleLinkClick('/perfil')}
              className={`flex w-full items-center gap-2.5 rounded-lg border px-3 py-2.5 mb-2 text-left transition-colors ${
                currentRoute === '/perfil'
                  ? 'border-sky-400 bg-sky-500/15'
                  : 'border-slate-800 bg-slate-900/60 hover:border-sky-400/50'
              }`}
            >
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
                <div className="flex items-center gap-1.5">
                  <p className="truncate text-xs font-semibold text-white">{displayName}</p>
                  {isVip && (
                    <span className="inline-flex items-center gap-0.5 rounded border border-amber-400/45 bg-amber-400/12 px-1.5 py-0.5 text-[10px] font-bold uppercase text-amber-200">
                      VIP
                    </span>
                  )}
                </div>
                <p className="truncate text-[11px] text-sky-300">
                  Meu Perfil, Planos &amp; Notificações{unreadCount > 0 ? ` (${unreadCount})` : ''} →
                </p>
              </div>
            </button>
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
                className={`block rounded-lg px-3 py-2.5 text-sm font-medium uppercase tracking-wide transition-colors ${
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
