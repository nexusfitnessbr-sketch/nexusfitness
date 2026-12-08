import { ArrowRight, PlayCircle } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

interface HeroSectionProps {
  onOpenAuth: () => void;
  onOpenCommunity: () => void;
  onExploreContent: () => void;
}

export function HeroSection({
  onOpenAuth,
  onOpenCommunity,
  onExploreContent,
}: HeroSectionProps) {
  const { user } = useAuth();

  return (
    <section
      id="hero"
      className="relative overflow-hidden border-b border-sky-400/10 bg-gradient-to-b from-[#070d1b] via-[#050810] to-[#050810]"
    >
      {/* Subtle architectural dark-blue atmospheric lighting */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-40"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(56, 189, 248, 0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(56, 189, 248, 0.06) 1px, transparent 1px)',
          backgroundSize: '64px 64px',
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 right-1/4 h-96 w-96 rounded-full bg-sky-500/15 blur-[120px]"
      />

      <div className="relative mx-auto max-w-[1440px] px-4 py-9 sm:px-6 sm:py-14 lg:px-8 lg:py-20">
        <div className="grid grid-cols-1 items-center gap-8 sm:gap-10 lg:grid-cols-12 lg:gap-12">
          {/* Left Copy Column */}
          <div className="lg:col-span-7 space-y-5 sm:space-y-6">
            <p className="text-[11px] sm:text-xs font-semibold tracking-[0.18em] uppercase text-sky-400">
              Ecossistema Digital de Performance e Negócios Fitness
            </p>

            <h1
              className="font-display font-bold uppercase tracking-tight text-white leading-[0.98]"
              style={{
                fontSize: 'clamp(2.25rem, 4.8vw, 4.35rem)',
                textWrap: 'balance',
              }}
            >
              SEU UNIVERSO FITNESS COMEÇA AQUI.
            </h1>

            <p className="max-w-2xl text-sm sm:text-lg text-slate-300 leading-relaxed">
              Conhecimento, treinamento, nutrição e conexões para quem busca evoluir dentro e fora da academia.
            </p>

            <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-3 sm:gap-4 pt-1 sm:pt-2">
              {!user ? (
                <button
                  type="button"
                  onClick={onOpenAuth}
                  className="inline-flex w-full sm:w-auto items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-sky-500 px-6 py-3.5 text-sm font-bold tracking-wide text-slate-950 hover:bg-sky-400 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
                >
                  <span>ENTRAR NA COMUNIDADE</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </button>
              ) : (
                <a
                  href="/comunidade"
                  onClick={(e) => {
                    e.preventDefault();
                    onOpenCommunity();
                  }}
                  className="inline-flex w-full sm:w-auto items-center justify-center gap-2 whitespace-nowrap rounded-lg bg-sky-500 px-6 py-3.5 text-sm font-bold tracking-wide text-slate-950 hover:bg-sky-400 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
                >
                  <span>ACESSAR COMUNIDADE</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </a>
              )}

              <button
                type="button"
                onClick={onExploreContent}
                className="inline-flex w-full sm:w-auto items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-sky-400/30 bg-slate-900/60 px-6 py-3.5 text-sm font-semibold tracking-wide text-slate-100 hover:border-sky-400/60 hover:bg-slate-800/70 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400"
              >
                <PlayCircle className="h-4 w-4 text-sky-400" aria-hidden="true" />
                <span>EXPLORAR CONTEÚDOS</span>
              </button>
            </div>
          </div>

          {/* Right Brand Emblem & Visual Composition */}
          <div className="lg:col-span-5 flex justify-center lg:justify-end">
            <div className="relative flex items-center justify-center p-2 sm:p-6">
              {/* Architectural vector telemetry rings */}
              <svg
                aria-hidden="true"
                viewBox="0 0 360 360"
                className="h-56 w-56 sm:h-80 sm:w-80 text-sky-400/30"
              >
                <circle
                  cx="180"
                  cy="180"
                  r="172"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1"
                  strokeDasharray="6 8"
                  className="nexus-orbit-slow"
                />
                <circle
                  cx="180"
                  cy="180"
                  r="152"
                  fill="none"
                  stroke="rgba(56, 189, 248, 0.48)"
                  strokeWidth="1.5"
                  strokeDasharray="90 30 20 30"
                  className="nexus-orbit-reverse"
                />
              </svg>

              <div className="absolute inset-0 flex items-center justify-center">
                <div className="group relative h-40 w-40 sm:h-60 sm:w-60 rounded-full p-[3px] nexus-ring-breath transition-transform duration-500 hover:scale-[1.015]">
                  {/* Subtle rotating luminous rim */}
                  <div
                    aria-hidden="true"
                    className="nexus-orbit-slow pointer-events-none absolute inset-0 rounded-full bg-[conic-gradient(from_0deg,rgba(56,189,248,0.9)_0deg,rgba(226,232,240,0.9)_48deg,rgba(29,78,216,0.45)_140deg,rgba(14,165,233,0.18)_240deg,rgba(56,189,248,0.9)_360deg)] opacity-90"
                  />
                  {/* Soft outer halo */}
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute -inset-2 rounded-full border border-sky-400/20 opacity-75 transition-opacity duration-500 group-hover:opacity-100"
                  />
                  <div className="relative h-full w-full rounded-full bg-[#050810] p-[2px]">
                    <img
                      src="/assets/aistudio/logonexus_84780210.jpg"
                      alt="Emblema oficial NEXUSFIT"
                      className="h-full w-full rounded-full object-cover"
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
