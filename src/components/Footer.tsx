import type { NexusRoute } from '../types/nexus';

interface FooterProps {
  onNavigate: (route: NexusRoute) => void;
}

export function Footer({ onNavigate }: FooterProps) {
  const handleNav = (e: React.MouseEvent, route: NexusRoute) => {
    e.preventDefault();
    onNavigate(route);
  };

  return (
    <footer className="border-t border-slate-800/80 bg-[#04070e]">
      <div className="mx-auto flex max-w-[1440px] flex-col gap-5 sm:gap-6 px-4 py-8 sm:py-10 sm:px-6 lg:flex-row lg:items-center lg:justify-between lg:px-8">
        <div className="flex items-center gap-3">
          <img
            src="/assets/aistudio/logonexus_84780210.jpg"
            alt="NEXUSFIT"
            className="h-9 w-9 rounded-full object-cover ring-1 ring-sky-400/35 shrink-0"
          />
          <div className="min-w-0">
            <p className="font-display text-lg font-bold tracking-wider text-white">
              NEXUSFIT
            </p>
            <p className="text-xs text-slate-400">
              Musculação · Nutrição · Treinamento · Empreendedorismo &amp; Marketing Fitness
            </p>
          </div>
        </div>

        <nav
          aria-label="Links do rodapé"
          className="flex flex-wrap items-center gap-x-5 gap-y-2.5 sm:gap-6 text-xs text-slate-400"
        >
          <a
            href="/"
            onClick={(e) => handleNav(e, '/')}
            className="hover:text-sky-300 transition-colors"
          >
            Início
          </a>
          <a
            href="/comunidade"
            onClick={(e) => handleNav(e, '/comunidade')}
            className="hover:text-sky-300 transition-colors"
          >
            Comunidade
          </a>
          <a
            href="/central-fitness"
            onClick={(e) => handleNav(e, '/central-fitness')}
            className="hover:text-sky-300 transition-colors"
          >
            Central Fitness
          </a>
          <a
            href="/nexus-news"
            onClick={(e) => handleNav(e, '/nexus-news')}
            className="hover:text-sky-300 transition-colors"
          >
            NEXUS NEWS
          </a>
          <a
            href="/videos"
            onClick={(e) => handleNav(e, '/videos')}
            className="hover:text-sky-300 transition-colors"
          >
            Vídeos
          </a>
        </nav>

        <p className="text-xs text-slate-500">
          © {new Date().getFullYear()} NEXUSFIT. Todos os direitos reservados.
        </p>
      </div>
    </footer>
  );
}
