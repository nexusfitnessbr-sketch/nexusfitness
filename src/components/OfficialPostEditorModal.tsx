import {
  AlertCircle,
  Eye,
  ImagePlus,
  Loader2,
  Send,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import React, { useEffect, useState } from 'react';
import {
  collection,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import { useAuth } from '../context/AuthContext';
import { db } from '../lib/firebase';
import type { OfficialPostItem } from '../types/nexus';
import {
  MAX_OFFICIAL_IMAGE_BYTES,
  MAX_OFFICIAL_IMAGES_PER_POST,
  OFFICIAL_POST_TAGS,
} from '../utils/nexusLogic';

interface OfficialPostEditorModalProps {
  isOpen: boolean;
  editingPost?: OfficialPostItem | null;
  onClose: () => void;
  onSaved?: (postId: string, isEdit: boolean) => void;
}

interface PendingImage {
  id: string;
  fileName: string;
  previewUrl: string;
  base64Data: string;
  sizeBytes: number;
}

const ALLOWED_CLIENT_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
]);

async function prepareImageForUpload(file: File): Promise<PendingImage> {
  if (!ALLOWED_CLIENT_MIMES.has(file.type)) {
    throw new Error(
      `Formato inválido em "${file.name}". Use apenas JPEG, PNG, WebP ou GIF.`
    );
  }
  if (file.size > MAX_OFFICIAL_IMAGE_BYTES * 3) {
    throw new Error(`O arquivo "${file.name}" é muito grande (máx. 15 MB antes da compressão).`);
  }

  // Keep GIF animation intact if <= 5 MB
  if (file.type === 'image/gif' && file.size <= MAX_OFFICIAL_IMAGE_BYTES) {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Falha ao ler arquivo GIF.'));
      reader.readAsDataURL(file);
    });
    return {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      fileName: file.name,
      previewUrl: dataUrl,
      base64Data: dataUrl,
      sizeBytes: file.size,
    };
  }

  const bitmap = await createImageBitmap(file);
  const maxWidth = 1600;
  const scale = bitmap.width > maxWidth ? maxWidth / bitmap.width : 1;
  const targetWidth = Math.max(1, Math.round(bitmap.width * scale));
  const targetHeight = Math.max(1, Math.round(bitmap.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap.close();
    throw new Error('Não foi possível processar a imagem no navegador.');
  }
  ctx.drawImage(bitmap, 0, 0, targetWidth, targetHeight);
  bitmap.close();

  const outputMime = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
  let dataUrl = canvas.toDataURL(outputMime, 0.88);
  if (dataUrl.length > MAX_OFFICIAL_IMAGE_BYTES * 1.35) {
    dataUrl = canvas.toDataURL('image/jpeg', 0.78);
  }

  const approxBytes = Math.round(((dataUrl.split(',')[1] || '').length * 3) / 4);
  if (approxBytes > MAX_OFFICIAL_IMAGE_BYTES) {
    throw new Error(
      `A imagem "${file.name}" excede 5 MB mesmo após otimização.`
    );
  }

  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    fileName: file.name,
    previewUrl: dataUrl,
    base64Data: dataUrl,
    sizeBytes: approxBytes,
  };
}

export function OfficialPostEditorModal({
  isOpen,
  editingPost,
  onClose,
  onSaved,
}: OfficialPostEditorModalProps) {
  const { user, profile, isAdmin, getIdToken } = useAuth();

  const [title, setTitle] = useState('');
  const [tag, setTag] = useState<string>(OFFICIAL_POST_TAGS[0]);
  const [content, setContent] = useState('');
  const [existingMedia, setExistingMedia] = useState<
    Array<{ imageUrl: string; storagePath: string }>
  >([]);
  const [removedStoragePaths, setRemovedStoragePaths] = useState<string[]>([]);
  const [pendingImages, setPendingImages] = useState<PendingImage[]>([]);
  const [previewMode, setPreviewMode] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    if (editingPost) {
      setTitle(editingPost.title);
      setTag(editingPost.tag || OFFICIAL_POST_TAGS[0]);
      setContent(editingPost.content);
      const paired = editingPost.imageUrls.map((url, i) => ({
        imageUrl: url,
        storagePath: editingPost.storagePaths[i] || '',
      }));
      setExistingMedia(paired);
      setRemovedStoragePaths([]);
      setPendingImages([]);
    } else {
      setTitle('');
      setTag(OFFICIAL_POST_TAGS[0]);
      setContent('');
      setExistingMedia([]);
      setRemovedStoragePaths([]);
      setPendingImages([]);
    }
    setPreviewMode(false);
    setErrorMsg('');
  }, [editingPost, isOpen]);

  if (!isOpen || !isAdmin || !user) return null;

  const totalImagesCount = existingMedia.length + pendingImages.length;

  const handleSelectFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    setErrorMsg('');
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;

    const remainingSlots = MAX_OFFICIAL_IMAGES_PER_POST - totalImagesCount;
    if (remainingSlots <= 0) {
      setErrorMsg(
        `Limite máximo de ${MAX_OFFICIAL_IMAGES_PER_POST} fotografias por publicação atingido.`
      );
      e.target.value = '';
      return;
    }

    const selected = Array.from(fileList).slice(0, remainingSlots);
    try {
      const processed = await Promise.all(selected.map((f) => prepareImageForUpload(f)));
      setPendingImages((prev) => [...prev, ...processed]);
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Erro ao validar fotografias selecionadas.'
      );
    } finally {
      e.target.value = '';
    }
  };

  const handleRemoveExistingMedia = (index: number) => {
    const target = existingMedia[index];
    if (target?.storagePath) {
      setRemovedStoragePaths((prev) => [...prev, target.storagePath]);
    }
    setExistingMedia((prev) => prev.filter((_, i) => i !== index));
  };

  const handleRemovePendingImage = (id: string) => {
    setPendingImages((prev) => prev.filter((img) => img.id !== id));
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    const cleanTitle = title.trim();
    const cleanContent = content.trim();
    const cleanTag = tag.trim();

    if (cleanTitle.length < 2 || cleanTitle.length > 160) {
      setErrorMsg('O título deve ter entre 2 e 160 caracteres.');
      return;
    }
    if (cleanContent.length < 5 || cleanContent.length > 4000) {
      setErrorMsg('O conteúdo da publicação deve ter entre 5 e 4000 caracteres.');
      return;
    }

    setSaving(true);
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Sessão expirada. Entre novamente.');

      const postRef = editingPost
        ? doc(db, 'officialPosts', editingPost.id)
        : doc(collection(db, 'officialPosts'));
      const postId = postRef.id;

      let uploadedUrls: string[] = [];
      let uploadedPaths: string[] = [];

      if (pendingImages.length > 0) {
        const uploadRes = await fetch('/api/admin/official-posts/upload', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            postId,
            files: pendingImages.map((img) => ({
              fileName: img.fileName,
              base64Data: img.base64Data,
            })),
          }),
        });

        const uploadJson = (await uploadRes.json()) as {
          ok?: boolean;
          error?: string;
          uploaded?: Array<{ imageUrl: string; storagePath: string }>;
        };

        if (!uploadRes.ok || !uploadJson.uploaded) {
          throw new Error(
            uploadJson.error || 'Falha ao enviar fotografias para o armazenamento.'
          );
        }

        uploadedUrls = uploadJson.uploaded.map((u) => u.imageUrl);
        uploadedPaths = uploadJson.uploaded.map((u) => u.storagePath);
      }

      if (removedStoragePaths.length > 0) {
        await fetch('/api/admin/official-posts/delete-media', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ storagePaths: removedStoragePaths }),
        });
      }

      const finalImageUrls = [
        ...existingMedia.map((m) => m.imageUrl),
        ...uploadedUrls,
      ].slice(0, MAX_OFFICIAL_IMAGES_PER_POST);

      const finalStoragePaths = [
        ...existingMedia.map((m) => m.storagePath).filter(Boolean),
        ...uploadedPaths,
      ].slice(0, MAX_OFFICIAL_IMAGES_PER_POST);

      const authorName = (
        profile?.displayName ||
        user.displayName ||
        'Administração NEXUSFIT'
      ).slice(0, 60);
      const authorPhoto = profile?.photoURL || user.photoURL;

      if (editingPost) {
        await updateDoc(postRef, {
          title: cleanTitle,
          content: cleanContent,
          tag: cleanTag,
          imageUrls: finalImageUrls,
          storagePaths: finalStoragePaths,
          authorName,
          ...(authorPhoto ? { authorPhoto: authorPhoto.slice(0, 500) } : {}),
          isOfficial: true,
          updatedAt: serverTimestamp(),
        });
      } else {
        await setDoc(postRef, {
          title: cleanTitle,
          content: cleanContent,
          tag: cleanTag,
          imageUrls: finalImageUrls,
          storagePaths: finalStoragePaths,
          authorId: user.uid,
          authorName,
          ...(authorPhoto ? { authorPhoto: authorPhoto.slice(0, 500) } : {}),
          isOfficial: true,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      onSaved?.(postId, Boolean(editingPost));
      onClose();
    } catch (err) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Não foi possível salvar a publicação oficial.'
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="official-editor-title"
      className="fixed inset-0 z-50 flex items-start sm:items-center justify-center bg-black/80 p-2 sm:p-4 backdrop-blur-sm overflow-y-auto"
    >
      <div className="my-4 sm:my-8 w-full max-w-2xl max-h-[92dvh] flex flex-col overflow-hidden rounded-2xl border border-sky-400/25 bg-[#080f1e] shadow-2xl">
        <div className="flex items-center justify-between gap-3 border-b border-slate-800 px-4 py-3.5 sm:px-6 sm:py-4 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <ShieldCheck className="h-5 w-5 text-sky-400 shrink-0" aria-hidden="true" />
            <h2
              id="official-editor-title"
              className="font-display text-lg sm:text-xl font-bold uppercase tracking-wide text-white truncate"
            >
              {editingPost
                ? 'Editar Publicação Oficial'
                : 'Nova Publicação · Canal Oficial NEXUSFIT'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar editor"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-white shrink-0"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={(e) => void handlePublish(e)} className="p-4 sm:p-6 space-y-4 sm:space-y-5 overflow-y-auto nexus-scroll">
          {errorMsg && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-red-500/40 bg-red-950/35 p-3.5 text-xs text-red-200"
            >
              <AlertCircle className="h-4 w-4 text-red-400 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* Toggle Edit vs Preview */}
          <div className="flex items-center justify-between gap-3">
            <span className="text-xs text-slate-400">
              Bucket isolado: <strong className="text-sky-300">nexusfit-community-posts</strong>
            </span>
            <button
              type="button"
              onClick={() => setPreviewMode((p) => !p)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-sky-400/50"
            >
              <Eye className="h-3.5 w-3.5 text-sky-400" aria-hidden="true" />
              <span>{previewMode ? 'Voltar à Edição' : 'Visualizar Prévia'}</span>
            </button>
          </div>

          {previewMode ? (
            <div className="nexus-glass rounded-xl p-5 space-y-4 border border-sky-400/25">
              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                <span className="font-semibold text-sky-400 uppercase tracking-wider">
                  Publicação Oficial
                </span>
                <span>·</span>
                <span className="text-slate-200">{tag}</span>
                <span>·</span>
                <span className="font-mono-tabular">Agora</span>
              </div>
              <h3 className="text-lg font-bold text-white">
                {title.trim() || 'Título da publicação oficial'}
              </h3>
              <p className="text-sm text-slate-200 whitespace-pre-wrap leading-relaxed">
                {content.trim() || 'Escreva o comunicado para visualizar a prévia.'}
              </p>
              {(existingMedia.length > 0 || pendingImages.length > 0) && (
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                  {existingMedia.map((m) => (
                    <img
                      key={m.imageUrl}
                      src={m.imageUrl}
                      alt="Prévia"
                      className="aspect-square w-full rounded-lg object-cover border border-slate-800"
                    />
                  ))}
                  {pendingImages.map((img) => (
                    <img
                      key={img.id}
                      src={img.previewUrl}
                      alt={img.fileName}
                      className="aspect-square w-full rounded-lg object-cover border border-slate-800"
                    />
                  ))}
                </div>
              )}
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div className="sm:col-span-2 space-y-1.5">
                  <label
                    htmlFor="official-post-title"
                    className="block text-xs font-semibold text-slate-300"
                  >
                    Título do Comunicado
                  </label>
                  <input
                    id="official-post-title"
                    type="text"
                    required
                    maxLength={160}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Ex: Novo ciclo de treinos e novidades da plataforma"
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-sky-400 focus:outline-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label
                    htmlFor="official-post-tag"
                    className="block text-xs font-semibold text-slate-300"
                  >
                    Categoria / Tipo
                  </label>
                  <select
                    id="official-post-tag"
                    value={tag}
                    onChange={(e) => setTag(e.target.value)}
                    className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3 py-2.5 text-sm text-white focus:border-sky-400 focus:outline-none"
                  >
                    {OFFICIAL_POST_TAGS.map((t) => (
                      <option key={t} value={t}>
                        {t}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label
                    htmlFor="official-post-content"
                    className="block text-xs font-semibold text-slate-300"
                  >
                    Mensagem Oficial
                  </label>
                  <span className="font-mono-tabular text-[11px] text-slate-500">
                    {content.length}/4000
                  </span>
                </div>
                <textarea
                  id="official-post-content"
                  required
                  rows={5}
                  maxLength={4000}
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  placeholder="Escreva comunicados, novidades da NEXUSFIT, divulgação de vídeos, eventos ou dicas..."
                  className="w-full rounded-lg border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-sky-400 focus:outline-none resize-y"
                />
              </div>

              {/* Multi-image picker */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-semibold text-slate-300">
                      Fotografias ({totalImagesCount}/{MAX_OFFICIAL_IMAGES_PER_POST})
                    </p>
                    <p className="text-[11px] text-slate-500">
                      JPEG, PNG, WebP ou GIF até 5 MB por arquivo.
                    </p>
                  </div>
                  <label className="cursor-pointer inline-flex items-center gap-2 rounded-lg border border-sky-400/35 bg-sky-500/10 px-3.5 py-2 text-xs font-semibold text-sky-300 hover:bg-sky-500/20 transition-colors">
                    <ImagePlus className="h-4 w-4" aria-hidden="true" />
                    <span>Selecionar Fotos</span>
                    <input
                      type="file"
                      multiple
                      accept="image/jpeg,image/png,image/webp,image/gif"
                      onChange={(e) => void handleSelectFiles(e)}
                      disabled={totalImagesCount >= MAX_OFFICIAL_IMAGES_PER_POST}
                      className="sr-only"
                    />
                  </label>
                </div>

                {(existingMedia.length > 0 || pendingImages.length > 0) && (
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    {existingMedia.map((media, idx) => (
                      <div
                        key={media.imageUrl}
                        className="group relative aspect-square overflow-hidden rounded-xl border border-slate-700 bg-slate-900"
                      >
                        <img
                          src={media.imageUrl}
                          alt={`Imagem ${idx + 1}`}
                          className="h-full w-full object-cover"
                        />
                        <button
                          type="button"
                          onClick={() => handleRemoveExistingMedia(idx)}
                          aria-label="Remover imagem"
                          className="absolute top-2 right-2 rounded-lg bg-black/75 p-1.5 text-red-300 hover:bg-red-600 hover:text-white transition-colors"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}

                    {pendingImages.map((img) => (
                      <div
                        key={img.id}
                        className="group relative aspect-square overflow-hidden rounded-xl border border-sky-400/40 bg-slate-900"
                      >
                        <img
                          src={img.previewUrl}
                          alt={img.fileName}
                          className="h-full w-full object-cover"
                        />
                        <button
                          type="button"
                          onClick={() => handleRemovePendingImage(img.id)}
                          aria-label={`Remover ${img.fileName}`}
                          className="absolute top-2 right-2 rounded-lg bg-black/75 p-1.5 text-red-300 hover:bg-red-600 hover:text-white transition-colors"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}

          <div className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-800 pt-4">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-700 px-4 py-2 text-xs font-semibold text-slate-300 hover:text-white"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 rounded-lg bg-sky-500 px-5 py-2.5 text-xs font-bold text-slate-950 hover:bg-sky-400 disabled:opacity-60 transition-colors"
            >
              {saving ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  <span>Publicando...</span>
                </>
              ) : (
                <>
                  <Send className="h-4 w-4" aria-hidden="true" />
                  <span>{editingPost ? 'Salvar Alterações' : 'Publicar no Canal Oficial'}</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
