import {
  AlertCircle,
  Crown,
  Lock,
  MailCheck,
  MessageSquare,
  Send,
  ShieldAlert,
  Trash2,
  User as UserIcon,
} from 'lucide-react';
import React, { useEffect, useRef, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { useAuth } from '../context/AuthContext';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import type { ChatMessageItem } from '../types/nexus';
import {
  canSendChatMessage,
  formatTimeHHMM,
  isMessageRecent,
  sanitizeChatText,
} from '../utils/nexusLogic';

interface CommunityChatProps {
  onOpenAuth: () => void;
}

export function CommunityChat({ onOpenAuth }: CommunityChatProps) {
  const {
    user,
    profile,
    isAdmin,
    isVerified,
    isBanned,
    isVip,
    resendVerificationEmail,
    refreshAuthUser,
  } = useAuth();

  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [vipUids, setVipUids] = useState<Record<string, boolean>>({});
  const [loading, setLoading] = useState(true);
  const [inputText, setInputText] = useState('');
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [verifyNotice, setVerifyNotice] = useState('');
  const [lastSentAtMs, setLastSentAtMs] = useState<number | null>(null);
  const [nowTick, setNowTick] = useState(() => Date.now());

  const chatFeedRef = useRef<HTMLDivElement | null>(null);

  // Refresh "Recente" indicator periodically
  useEffect(() => {
    const timer = setInterval(() => setNowTick(Date.now()), 20_000);
    return () => clearInterval(timer);
  }, []);

  // Real-time Firestore listener (readable by visitors and authenticated members)
  useEffect(() => {
    const path = 'chatMessages';
    const q = query(
      collection(db, path),
      orderBy('createdAt', 'desc'),
      limit(60)
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const loaded: ChatMessageItem[] = [];
        snapshot.forEach((docSnap) => {
          const data = docSnap.data();
          const ts = data.createdAt;
          const createdAtMs =
            ts && typeof ts.toMillis === 'function' ? ts.toMillis() : Date.now();
          loaded.push({
            id: docSnap.id,
            authorId: String(data.authorId || ''),
            authorName: String(data.authorName || 'Membro'),
            authorPhoto: data.authorPhoto ? String(data.authorPhoto) : undefined,
            authorRole: data.authorRole === 'admin' ? 'admin' : 'member',
            text: String(data.text || ''),
            createdAtMs,
          });
        });
        // Reverse so newest messages sit at the bottom
        setMessages(loaded.reverse());
        setLoading(false);
      },
      (error) => {
        setLoading(false);
        handleFirestoreError(error, OperationType.LIST, path);
      }
    );

    return unsubscribe;
  }, []);

  // Auto-scroll only inside chat container when messages exist
  useEffect(() => {
    if (messages.length > 0 && chatFeedRef.current) {
      chatFeedRef.current.scrollTop = chatFeedRef.current.scrollHeight;
    }
  }, [messages.length]);

  // Resolve selos VIP ativos dos autores visíveis no chat via backend
  useEffect(() => {
    const uniqueAuthorIds = Array.from(
      new Set(messages.map((m) => m.authorId).filter(Boolean))
    );
    if (uniqueAuthorIds.length === 0) return;

    let cancelled = false;
    (async () => {
      try {
        const resp = await fetch(
          `/api/community/vip-uids?uids=${encodeURIComponent(uniqueAuthorIds.join(','))}`
        );
        if (!resp.ok || cancelled) return;
        const data = (await resp.json()) as { vipUids?: string[] };
        if (Array.isArray(data.vipUids) && !cancelled) {
          const map: Record<string, boolean> = {};
          for (const uid of data.vipUids) {
            map[uid] = true;
          }
          setVipUids(map);
        }
      } catch {
        // Silencioso se o servidor não responder
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [messages]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (!user) {
      onOpenAuth();
      return;
    }

    if (!isVerified) {
      setErrorMsg('Confirme seu e-mail para enviar mensagens na comunidade.');
      return;
    }

    if (isBanned) {
      setErrorMsg('Sua conta está suspensa de enviar mensagens neste chat.');
      return;
    }

    const cooldown = canSendChatMessage(lastSentAtMs, Date.now());
    if (!cooldown.allowed && !isAdmin) {
      setErrorMsg(
        `Aguarde ${cooldown.waitSeconds}s antes de enviar outra mensagem (proteção anti-spam).`
      );
      return;
    }

    const sanitized = sanitizeChatText(inputText);
    if (!sanitized) {
      setErrorMsg('Digite uma mensagem válida antes de enviar.');
      return;
    }

    setSending(true);
    const msgRef = doc(collection(db, 'chatMessages'));
    const profileRef = doc(db, 'publicProfiles', user.uid);

    try {
      const batch = writeBatch(db);
      const authorName = (
        profile?.displayName ||
        user.displayName ||
        user.email?.split('@')[0] ||
        'Membro NEXUSFIT'
      ).slice(0, 60);

      const messagePayload: Record<string, unknown> = {
        authorId: user.uid,
        authorName,
        authorRole: isAdmin ? 'admin' : 'member',
        text: sanitized,
        createdAt: serverTimestamp(),
      };
      const avatar = profile?.photoURL || user.photoURL;
      if (avatar) {
        messagePayload.authorPhoto = avatar.slice(0, 500);
      }

      batch.set(msgRef, messagePayload);
      batch.update(profileRef, {
        lastMessageAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await batch.commit();
      setInputText('');
      setLastSentAtMs(Date.now());
    } catch (error) {
      if (
        error instanceof Error &&
        error.message.includes('Missing or insufficient permissions')
      ) {
        setErrorMsg(
          'Envio bloqueado pelas regras de segurança ou cooldown anti-spam. Tente novamente em instantes.'
        );
      } else {
        setErrorMsg('Não foi possível enviar sua mensagem agora.');
      }
    } finally {
      setSending(false);
    }
  };

  const handleDeleteMessage = async (msgId: string) => {
    if (!isAdmin) return;
    try {
      await deleteDoc(doc(db, 'chatMessages', msgId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `chatMessages/${msgId}`);
    }
  };

  const handleResendVerify = async () => {
    setVerifyNotice('');
    try {
      await resendVerificationEmail();
      setVerifyNotice('E-mail de confirmação reenviado. Verifique sua caixa de entrada.');
    } catch {
      setVerifyNotice('Não foi possível reenviar agora. Aguarde alguns instantes.');
    }
  };

  return (
    <aside
      id="chat-comunidade"
      aria-labelledby="heading-chat"
      className="nexus-glass rounded-2xl flex flex-col h-[68dvh] min-h-[420px] max-h-[580px] lg:h-[calc(100vh-140px)] lg:max-h-none lg:sticky lg:top-20 overflow-hidden"
    >
      {/* Chat Header */}
      <div className="flex items-center justify-between gap-3 border-b border-slate-800/80 px-4 py-3.5 sm:px-5 sm:py-4 bg-[#070d1b]/90">
        <div className="flex items-center gap-2.5 min-w-0">
          <MessageSquare className="h-5 w-5 text-sky-400 shrink-0" aria-hidden="true" />
          <div className="min-w-0">
            <h2
              id="heading-chat"
              className="font-display text-xl sm:text-2xl font-bold uppercase tracking-wide text-white truncate"
            >
              CHAT GERAL
            </h2>
            <p className="text-[11px] text-slate-400">
              Conversas entre membros em tempo real
            </p>
          </div>
        </div>
        <span className="font-mono-tabular text-xs text-slate-400 shrink-0">
          {messages.length} msgs
        </span>
      </div>

      {/* Messages Feed */}
      <div
        ref={chatFeedRef}
        className="nexus-scroll flex-1 overflow-y-auto px-4 py-4 space-y-3"
      >
        {loading ? (
          <div className="space-y-3">
            {[1, 2, 3, 4].map((i) => (
              <div key={i} className="flex gap-3 animate-pulse">
                <div className="h-8 w-8 rounded-full bg-slate-800 shrink-0" />
                <div className="flex-1 space-y-2">
                  <div className="h-3 w-1/3 rounded bg-slate-800" />
                  <div className="h-8 w-5/6 rounded bg-slate-800/70" />
                </div>
              </div>
            ))}
          </div>
        ) : messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-4 space-y-2">
            <MessageSquare className="h-8 w-8 text-slate-600" aria-hidden="true" />
            <p className="text-sm font-medium text-slate-300">
              Nenhuma mensagem enviada ainda
            </p>
            <p className="text-xs text-slate-500 max-w-xs">
              Entre com sua conta para iniciar as conversas sobre treino, dieta e negócios fitness.
            </p>
          </div>
        ) : (
          messages.map((msg) => {
            const recent = isMessageRecent(msg.createdAtMs, nowTick);
            const isSelf = user?.uid === msg.authorId;
            return (
              <div
                key={msg.id}
                className={`group rounded-xl p-3 border transition-colors ${
                  recent
                    ? 'border-sky-400/30 bg-sky-950/20'
                    : isSelf
                    ? 'border-slate-700/70 bg-slate-900/75'
                    : 'border-slate-800/70 bg-slate-900/45'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  {msg.authorPhoto ? (
                    <img
                      src={msg.authorPhoto}
                      alt={msg.authorName}
                      referrerPolicy="no-referrer"
                      className="h-8 w-8 rounded-full object-cover shrink-0 ring-1 ring-slate-700"
                    />
                  ) : (
                    <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-800 text-sky-400">
                      <UserIcon className="h-4 w-4" aria-hidden="true" />
                    </div>
                  )}

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0 text-xs">
                        <span className="truncate font-semibold text-white">
                          {msg.authorName}
                        </span>
                        {(vipUids[msg.authorId] || (isSelf && isVip)) && (
                          <span
                            aria-label="Membro VIP"
                            className="inline-flex shrink-0 items-center gap-1 rounded border border-amber-400/45 bg-amber-400/15 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-200"
                          >
                            <Crown className="h-2.5 w-2.5 text-amber-300" aria-hidden="true" />
                            <span>VIP</span>
                          </span>
                        )}
                        {msg.authorRole === 'admin' && (
                          <span className="text-[10px] font-semibold uppercase tracking-wider text-sky-400">
                            · Admin
                          </span>
                        )}
                        {recent && (
                          <span className="text-[10px] font-medium text-sky-300">
                            · Recente
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="font-mono-tabular text-[11px] text-slate-500">
                          {formatTimeHHMM(msg.createdAtMs)}
                        </span>
                        {isAdmin && (
                          <button
                            type="button"
                            onClick={() => void handleDeleteMessage(msg.id)}
                            aria-label={`Excluir mensagem de ${msg.authorName}`}
                            title="Excluir mensagem"
                            className="opacity-75 group-hover:opacity-100 rounded p-1 text-slate-400 hover:bg-red-500/15 hover:text-red-400 transition-colors"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    <p className="mt-1 text-sm text-slate-200 whitespace-pre-wrap break-words leading-relaxed">
                      {msg.text}
                    </p>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Chat Composer / Auth Gate */}
      <div className="border-t border-slate-800/80 bg-[#070d1b]/95 p-3.5 sm:p-4">
        {!user ? (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-sky-400/20 bg-slate-900/80 p-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <Lock className="h-4 w-4 text-sky-400 shrink-0" aria-hidden="true" />
              <p className="text-xs text-slate-300">
                Visitantes podem ler o chat. Entre para enviar mensagens.
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenAuth}
              className="w-full sm:w-auto whitespace-nowrap shrink-0 rounded-lg bg-sky-500 px-3 py-2 sm:py-1.5 text-xs font-bold text-slate-950 hover:bg-sky-400 transition-colors"
            >
              Entrar
            </button>
          </div>
        ) : !isVerified ? (
          <div className="space-y-2 rounded-xl border border-amber-500/30 bg-amber-950/25 p-3 text-xs text-amber-100">
            <div className="flex items-start gap-2">
              <MailCheck className="h-4 w-4 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
              <p>
                Confirme o link enviado ao seu e-mail para liberar o envio de mensagens.
              </p>
            </div>
            {verifyNotice && <p className="text-sky-300">{verifyNotice}</p>}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handleResendVerify()}
                className="rounded-md border border-amber-400/40 px-2.5 py-1 font-medium text-amber-200 hover:bg-amber-500/10"
              >
                Reenviar e-mail
              </button>
              <button
                type="button"
                onClick={() => void refreshAuthUser()}
                className="rounded-md bg-amber-400 px-2.5 py-1 font-semibold text-slate-950 hover:bg-amber-300"
              >
                Já confirmei
              </button>
            </div>
          </div>
        ) : isBanned ? (
          <div className="flex items-center gap-2 rounded-xl border border-red-500/30 bg-red-950/30 p-3 text-xs text-red-200">
            <ShieldAlert className="h-4 w-4 text-red-400 shrink-0" aria-hidden="true" />
            <span>Sua conta está impedida de publicar mensagens neste chat.</span>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSend(e)} className="space-y-2">
            {errorMsg && (
              <div
                role="alert"
                className="flex items-center gap-1.5 text-xs text-red-300"
              >
                <AlertCircle className="h-3.5 w-3.5 shrink-0 text-red-400" aria-hidden="true" />
                <span>{errorMsg}</span>
              </div>
            )}
            <div className="flex items-center gap-2">
              <label htmlFor="chat-message-input" className="sr-only">
                Mensagem para a comunidade
              </label>
              <input
                id="chat-message-input"
                type="text"
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                maxLength={500}
                placeholder="Compartilhe algo com a comunidade..."
                className="flex-1 rounded-lg border border-slate-700/80 bg-slate-900/90 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-sky-400 focus:outline-none focus:ring-1 focus:ring-sky-400"
              />
              <button
                type="submit"
                disabled={sending || !inputText.trim()}
                aria-label="Enviar mensagem"
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-sky-500 text-slate-950 hover:bg-sky-400 disabled:opacity-50 transition-colors"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <div className="flex justify-between text-[11px] text-slate-500">
              <span>Proteção anti-spam ativa</span>
              <span className="font-mono-tabular">{inputText.length}/500</span>
            </div>
          </form>
        )}
      </div>
    </aside>
  );
}
