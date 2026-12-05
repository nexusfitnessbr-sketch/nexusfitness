import {
  ChevronLeft,
  ChevronRight,
  Edit3,
  Expand,
  Megaphone,
  Plus,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
} from 'firebase/firestore';
import { useAuth } from '../context/AuthContext';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import type { OfficialPostItem } from '../types/nexus';
import { OfficialPostEditorModal } from './OfficialPostEditorModal';

function formatDateTimePt(ms: number): string {
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms));
}

export function OfficialChannelFeed() {
  const { isAdmin, getIdToken } = useAuth();
  const [posts, setPosts] = useState<OfficialPostItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingPost, setEditingPost] = useState<OfficialPostItem | null>(null);
  const [activePost, setActivePost] = useState<OfficialPostItem | null>(null);
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    const path = 'officialPosts';
    const q = query(
      collection(db, path),
      orderBy('createdAt', 'desc'),
      limit(30)
    );

    const unsub = onSnapshot(
      q,
      (snap) => {
        const loaded: OfficialPostItem[] = [];
        snap.forEach((docSnap) => {
          const d = docSnap.data();
          const createdMs =
            d.createdAt && typeof d.createdAt.toMillis === 'function'
              ? d.createdAt.toMillis()
              : Date.now();
          const updatedMs =
            d.updatedAt && typeof d.updatedAt.toMillis === 'function'
              ? d.updatedAt.toMillis()
              : createdMs;
          loaded.push({
            id: docSnap.id,
            title: String(d.title || ''),
            content: String(d.content || ''),
            tag: String(d.tag || 'Comunicado'),
            imageUrls: Array.isArray(d.imageUrls)
              ? d.imageUrls.map((u) => String(u))
              : [],
            storagePaths: Array.isArray(d.storagePaths)
              ? d.storagePaths.map((p) => String(p))
              : [],
            authorId: String(d.authorId || ''),
            authorName: String(d.authorName || 'Administração NEXUSFIT'),
            authorPhoto: d.authorPhoto ? String(d.authorPhoto) : undefined,
            isOfficial: true,
            createdAtMs: createdMs,
            updatedAtMs: updatedMs,
          });
        });
        setPosts(loaded);
        setLoading(false);
      },
      (error) => {
        setLoading(false);
        handleFirestoreError(error, OperationType.LIST, path);
      }
    );

    return unsub;
  }, []);

  const handleDeletePost = async (post: OfficialPostItem) => {
    if (!isAdmin) return;
    setDeletingId(post.id);
    try {
      if (post.storagePaths.length > 0) {
        const token = await getIdToken();
        if (token) {
          await fetch('/api/admin/official-posts/delete-media', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ storagePaths: post.storagePaths }),
          });
        }
      }
      await deleteDoc(doc(db, 'officialPosts', post.id));
      if (activePost?.id === post.id) {
        setActivePost(null);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `officialPosts/${post.id}`);
    } finally {
      setDeletingId(null);
    }
  };

  const openFullPost = (post: OfficialPostItem, imageIdx = 0) => {
    setActivePost(post);
    setActiveImageIndex(imageIdx);
  };

  return (
    <section
      id="canal-oficial"
      aria-labelledby="heading-canal-oficial"
      className="nexus-glass rounded-2xl flex flex-col overflow-hidden"
    >
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 bg-[#070d1b]/95 px-4 py-3.5 sm:px-5 sm:py-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg border border-sky-400/30 bg-sky-500/10 text-sky-400 shrink-0">
            <Megaphone className="h-4.5 w-4.5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2
                id="heading-canal-oficial"
                className="font-display text-xl sm:text-2xl font-bold uppercase tracking-wide text-white"
              >
                CANAL OFICIAL NEXUSFIT
              </h2>
            </div>
            <p className="text-xs text-slate-400">
              Comunicados, novidades e conteúdos exclusivos publicados pela administração
            </p>
          </div>
        </div>

        {isAdmin && (
          <button
            type="button"
            onClick={() => {
              setEditingPost(null);
              setEditorOpen(true);
            }}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded-lg bg-sky-500 px-3.5 py-2 text-xs font-bold text-slate-950 hover:bg-sky-400 transition-colors"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Nova Publicação</span>
          </button>
        )}
      </div>

      {/* Feed Body */}
      <div className="p-4 sm:p-5 space-y-4 sm:space-y-5">
        {loading ? (
          <div className="space-y-4">
            {[1, 2].map((i) => (
              <div
                key={i}
                className="nexus-glass-subtle rounded-xl p-5 space-y-3 animate-pulse"
              >
                <div className="h-3 w-40 rounded bg-slate-800" />
                <div className="h-5 w-3/4 rounded bg-slate-800" />
                <div className="h-20 w-full rounded bg-slate-800/70" />
              </div>
            ))}
          </div>
        ) : posts.length === 0 ? (
          <div className="rounded-xl border border-slate-800/80 bg-slate-900/40 p-10 text-center space-y-3">
            <ShieldCheck className="mx-auto h-10 w-10 text-sky-400/70" aria-hidden="true" />
            <h3 className="text-base font-semibold text-white">
              Nenhuma publicação oficial registrada ainda
            </h3>
            <p className="text-xs sm:text-sm text-slate-400 max-w-md mx-auto">
              Somente administradores da NEXUSFIT podem publicar neste mural. Assim que novos comunicados ou fotos forem publicados, eles aparecerão aqui em ordem cronológica.
            </p>
            {isAdmin && (
              <button
                type="button"
                onClick={() => {
                  setEditingPost(null);
                  setEditorOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-sky-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-sky-400"
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Criar Primeira Publicação Oficial</span>
              </button>
            )}
          </div>
        ) : (
          posts.map((post) => (
            <article
              key={post.id}
              className="rounded-xl border border-sky-400/20 bg-slate-900/55 p-4 sm:p-5 space-y-3.5 sm:space-y-4 transition-colors hover:border-sky-400/40"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="inline-flex items-center gap-1 font-bold uppercase tracking-wider text-sky-400">
                    <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Publicação Oficial</span>
                  </span>
                  <span className="text-slate-600" aria-hidden="true">
                    ·
                  </span>
                  <span className="font-medium text-slate-200">{post.tag}</span>
                  <span className="text-slate-600" aria-hidden="true">
                    ·
                  </span>
                  <time className="font-mono-tabular text-slate-400">
                    {formatDateTimePt(post.createdAtMs)}
                  </time>
                </div>

                {isAdmin && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => {
                        setEditingPost(post);
                        setEditorOpen(true);
                      }}
                      aria-label={`Editar publicação ${post.title}`}
                      className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:border-sky-400 hover:text-white"
                    >
                      <Edit3 className="h-3 w-3" aria-hidden="true" />
                      <span>Editar</span>
                    </button>
                    <button
                      type="button"
                      disabled={deletingId === post.id}
                      onClick={() => void handleDeletePost(post)}
                      aria-label={`Excluir publicação ${post.title}`}
                      className="inline-flex items-center gap-1 rounded-md border border-red-500/30 bg-red-950/30 px-2.5 py-1 text-[11px] font-medium text-red-300 hover:bg-red-500/20 disabled:opacity-50"
                    >
                      <Trash2 className="h-3 w-3" aria-hidden="true" />
                      <span>Excluir</span>
                    </button>
                  </div>
                )}
              </div>

              <div className="space-y-2">
                <h3 className="text-lg font-bold text-white leading-snug">
                  {post.title}
                </h3>
                <p className="text-sm text-slate-200/95 whitespace-pre-wrap leading-relaxed line-clamp-5">
                  {post.content}
                </p>
              </div>

              {/* Multi-image gallery */}
              {post.imageUrls.length > 0 && (
                <div
                  className={`grid gap-2.5 ${
                    post.imageUrls.length === 1
                      ? 'grid-cols-1'
                      : post.imageUrls.length === 2
                      ? 'grid-cols-2'
                      : 'grid-cols-2 sm:grid-cols-3'
                  }`}
                >
                  {post.imageUrls.map((url, imgIdx) => (
                    <button
                      key={`${post.id}-img-${imgIdx}`}
                      type="button"
                      onClick={() => openFullPost(post, imgIdx)}
                      className={`group relative overflow-hidden rounded-xl border border-slate-800 bg-slate-950 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                        post.imageUrls.length === 1
                          ? 'aspect-[16/9] max-h-96'
                          : 'aspect-square'
                      }`}
                    >
                      <img
                        src={url}
                        alt={`${post.title} - foto ${imgIdx + 1}`}
                        loading="lazy"
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                      />
                      <span className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-md bg-black/70 px-2 py-1 text-[11px] font-medium text-white opacity-0 group-hover:opacity-100 transition-opacity">
                        <Expand className="h-3 w-3" aria-hidden="true" />
                        <span>Ampliar</span>
                      </span>
                    </button>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800/70 pt-3 text-xs text-slate-400">
                <span>Por {post.authorName}</span>
                <button
                  type="button"
                  onClick={() => openFullPost(post, 0)}
                  className="font-semibold text-sky-400 hover:text-sky-300 transition-colors"
                >
                  Abrir publicação completa
                </button>
              </div>
            </article>
          ))
        )}
      </div>

      {/* Full-post & Image Lightbox Modal */}
      {activePost && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={activePost.title}
          className="fixed inset-0 z-50 flex items-start sm:items-center justify-center bg-black/85 p-2 sm:p-4 backdrop-blur-sm overflow-y-auto"
        >
          <div className="my-4 sm:my-8 w-full max-w-3xl overflow-hidden rounded-2xl border border-sky-400/25 bg-[#080f1e] shadow-2xl">
            <div className="flex items-center justify-between gap-3 border-b border-slate-800 px-4 py-3.5 sm:px-6 sm:py-4">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="inline-flex items-center gap-1 font-bold uppercase tracking-wider text-sky-400">
                  <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Publicação Oficial</span>
                </span>
                <span className="text-slate-600">·</span>
                <span className="text-slate-200">{activePost.tag}</span>
                <span className="text-slate-600">·</span>
                <span className="font-mono-tabular text-slate-400">
                  {formatDateTimePt(activePost.createdAtMs)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setActivePost(null)}
                aria-label="Fechar publicação"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white shrink-0"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-4 sm:p-6 space-y-4 sm:space-y-5 max-h-[82dvh] sm:max-h-[80vh] overflow-y-auto nexus-scroll">
              <h3 className="text-xl sm:text-2xl font-bold text-white leading-snug">
                {activePost.title}
              </h3>

              {activePost.imageUrls.length > 0 && (
                <div className="space-y-3">
                  <div className="relative aspect-[16/10] w-full overflow-hidden rounded-xl border border-slate-800 bg-black">
                    <img
                      src={activePost.imageUrls[activeImageIndex] || activePost.imageUrls[0]}
                      alt={`${activePost.title} - foto ${activeImageIndex + 1}`}
                      className="h-full w-full object-contain"
                    />
                    {activePost.imageUrls.length > 1 && (
                      <>
                        <button
                          type="button"
                          onClick={() =>
                            setActiveImageIndex((i) =>
                              i === 0 ? activePost.imageUrls.length - 1 : i - 1
                            )
                          }
                          aria-label="Foto anterior"
                          className="absolute left-3 top-1/2 -translate-y-1/2 rounded-full bg-black/75 p-2 text-white hover:bg-sky-500 hover:text-slate-950"
                        >
                          <ChevronLeft className="h-5 w-5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setActiveImageIndex((i) =>
                              (i + 1) % activePost.imageUrls.length
                            )
                          }
                          aria-label="Próxima foto"
                          className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full bg-black/75 p-2 text-white hover:bg-sky-500 hover:text-slate-950"
                        >
                          <ChevronRight className="h-5 w-5" />
                        </button>
                      </>
                    )}
                  </div>

                  {activePost.imageUrls.length > 1 && (
                    <div className="flex flex-wrap gap-2">
                      {activePost.imageUrls.map((url, idx) => (
                        <button
                          key={`thumb-${idx}`}
                          type="button"
                          onClick={() => setActiveImageIndex(idx)}
                          className={`h-14 w-14 overflow-hidden rounded-lg border transition-colors ${
                            activeImageIndex === idx
                              ? 'border-sky-400 ring-1 ring-sky-400'
                              : 'border-slate-700 opacity-70 hover:opacity-100'
                          }`}
                        >
                          <img
                            src={url}
                            alt={`Miniatura ${idx + 1}`}
                            className="h-full w-full object-cover"
                          />
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <p className="text-sm sm:text-base text-slate-200 whitespace-pre-wrap leading-relaxed">
                {activePost.content}
              </p>

              <div className="border-t border-slate-800 pt-3 text-xs text-slate-400">
                Publicado oficialmente por <strong className="text-slate-200">{activePost.authorName}</strong>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Admin Create / Edit Modal */}
      <OfficialPostEditorModal
        isOpen={editorOpen}
        editingPost={editingPost}
        onClose={() => {
          setEditorOpen(false);
          setEditingPost(null);
        }}
      />
    </section>
  );
}
