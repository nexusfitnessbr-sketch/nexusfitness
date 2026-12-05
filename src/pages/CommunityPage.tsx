import { Megaphone, MessageSquare, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { CommunityChat } from '../components/CommunityChat';
import { OfficialChannelFeed } from '../components/OfficialChannelFeed';

interface CommunityPageProps {
  onOpenAuth: () => void;
}

export function CommunityPage({ onOpenAuth }: CommunityPageProps) {
  const [mobileFocus, setMobileFocus] = useState<'all' | 'official' | 'chat'>('all');

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-8 sm:px-6 lg:px-8 space-y-8">
      {/* Dedicated Page Header */}
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-800/80 pb-5">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold tracking-[0.18em] uppercase text-sky-400">
            Área Independente de Conexão e Comunicados
          </p>
          <h1 className="font-display text-3xl sm:text-5xl font-bold uppercase tracking-tight text-white">
            COMUNIDADE NEXUSFIT
          </h1>
          <p className="text-sm sm:text-base text-slate-300 max-w-2xl">
            Acompanhe os comunicados oficiais da administração e interaja em tempo real com os membros no Chat Geral.
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-400">
          <ShieldCheck className="h-4 w-4 text-sky-400" aria-hidden="true" />
          <span>Moderação ativa · Proteção anti-spam</span>
        </div>
      </div>

      {/* Mobile Area Switcher */}
      <div className="flex lg:hidden items-center gap-2 rounded-xl border border-slate-800 bg-slate-900/70 p-1">
        <button
          type="button"
          onClick={() => setMobileFocus('all')}
          className={`flex-1 rounded-lg py-2 text-xs font-semibold transition-colors ${
            mobileFocus === 'all'
              ? 'bg-sky-500 text-slate-950'
              : 'text-slate-300 hover:text-white'
          }`}
        >
          Ambos
        </button>
        <button
          type="button"
          onClick={() => setMobileFocus('official')}
          className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-colors ${
            mobileFocus === 'official'
              ? 'bg-sky-500 text-slate-950'
              : 'text-slate-300 hover:text-white'
          }`}
        >
          <Megaphone className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Canal Oficial</span>
        </button>
        <button
          type="button"
          onClick={() => setMobileFocus('chat')}
          className={`flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-semibold transition-colors ${
            mobileFocus === 'chat'
              ? 'bg-sky-500 text-slate-950'
              : 'text-slate-300 hover:text-white'
          }`}
        >
          <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Chat Geral</span>
        </button>
      </div>

      {/* Two Separated Main Areas: Canal Oficial (left 7 cols) & Chat Geral (right 5 cols) */}
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start">
        <div
          className={`lg:col-span-7 ${
            mobileFocus === 'chat' ? 'hidden lg:block' : 'block'
          }`}
        >
          <OfficialChannelFeed />
        </div>

        <div
          className={`lg:col-span-5 ${
            mobileFocus === 'official' ? 'hidden lg:block' : 'block'
          }`}
        >
          <CommunityChat onOpenAuth={onOpenAuth} />
        </div>
      </div>
    </div>
  );
}
