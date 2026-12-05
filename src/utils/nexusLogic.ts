export interface CategorySeed {
  slug: string;
  name: string;
  description: string;
  isDefault: boolean;
  order: number;
}

export const DEFAULT_CATEGORIES: CategorySeed[] = [
  {
    slug: 'treinamento',
    name: 'TREINAMENTO',
    description:
      'Musculação, hipertrofia, técnicas de execução, periodização e biomecânica aplicada.',
    isDefault: true,
    order: 1,
  },
  {
    slug: 'nutricao',
    name: 'NUTRIÇÃO',
    description:
      'Nutrição esportiva, macronutrientes, suplementação baseada em evidência e composição corporal.',
    isDefault: true,
    order: 2,
  },
  {
    slug: 'marketing',
    name: 'MARKETING',
    description:
      'Posicionamento digital, criação de conteúdo, redes sociais e empreendedorismo fitness.',
    isDefault: true,
    order: 3,
  },
];

export const NEWS_CATEGORIES = [
  'Fisiculturismo',
  'Musculação',
  'Atletas',
  'Competições',
  'Nutrição',
  'Suplementação',
  'Saúde',
  'Mercado fitness',
  'Empreendedorismo fitness',
] as const;

export const OFFICIAL_POST_TAGS = [
  'Aviso Importante',
  'Novidade NEXUSFIT',
  'Novo Vídeo',
  'Evento',
  'Dica de Treino',
  'Conteúdo Educativo',
  'Atualização',
] as const;

export const ADMIN_BOOTSTRAP_EMAIL = 'nexusfitnessbr@gmail.com';
export const NEWS_REFRESH_INTERVAL_MS = 6 * 60 * 60 * 1000; // 6 hours
export const CHAT_COOLDOWN_MS = 4000;
export const RECENT_MESSAGE_WINDOW_MS = 2 * 60 * 1000;
export const MAX_OFFICIAL_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_OFFICIAL_IMAGES_PER_POST = 6;

export function slugifyCategory(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

export function sanitizeChatText(input: string): string {
  return input
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u200B-\u200D\uFEFF]/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/[ \t]{2,}/g, ' ')
    .trim()
    .slice(0, 500);
}

export function isValidExternalHttpUrl(rawUrl: string): boolean {
  if (!rawUrl || typeof rawUrl !== 'string') return false;
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function extractYoutubeChannelInput(
  raw: string
): { type: 'channelId' | 'handle' | 'invalid'; value: string } {
  const trimmed = raw.trim();
  if (!trimmed) return { type: 'invalid', value: '' };

  if (/^UC[a-zA-Z0-9_-]{20,30}$/.test(trimmed)) {
    return { type: 'channelId', value: trimmed };
  }

  if (/^@[a-zA-Z0-9._-]{2,60}$/.test(trimmed)) {
    return { type: 'handle', value: trimmed };
  }

  try {
    const url = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
    if (!url.hostname.includes('youtube.com')) {
      return { type: 'invalid', value: '' };
    }
    const channelMatch = url.pathname.match(/\/channel\/(UC[a-zA-Z0-9_-]{20,30})/);
    if (channelMatch) {
      return { type: 'channelId', value: channelMatch[1] };
    }
    const handleMatch = url.pathname.match(/\/(@[a-zA-Z0-9._-]{2,60})/);
    if (handleMatch) {
      return { type: 'handle', value: handleMatch[1] };
    }
  } catch {
    return { type: 'invalid', value: '' };
  }

  return { type: 'invalid', value: '' };
}

export function hashUrl(url: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  const clean = url.trim().toLowerCase();
  for (let i = 0; i < clean.length; i++) {
    const ch = clean.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const part1 = (h1 >>> 0).toString(36);
  const part2 = (h2 >>> 0).toString(36);
  return `n_${part1}_${part2}`;
}

export function normalizeTitleForDedup(title: string): string {
  return title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export interface DeduplicatableNews {
  urlHash: string;
  title: string;
  publishedAt: string;
}

export function deduplicateNewsItems<T extends DeduplicatableNews>(
  existingItems: T[],
  incomingItems: T[],
  maxItems = 10
): T[] {
  const seenHashes = new Set<string>();
  const seenTitles = new Set<string>();
  const combined: T[] = [];

  const all = [...incomingItems, ...existingItems].sort((a, b) => {
    const ta = Date.parse(a.publishedAt) || 0;
    const tb = Date.parse(b.publishedAt) || 0;
    return tb - ta;
  });

  for (const item of all) {
    const normTitle = normalizeTitleForDedup(item.title);
    if (!item.urlHash || !normTitle) continue;
    if (seenHashes.has(item.urlHash) || seenTitles.has(normTitle)) continue;
    seenHashes.add(item.urlHash);
    seenTitles.add(normTitle);
    combined.push(item);
    if (combined.length >= maxItems) break;
  }

  return combined;
}

export function isMessageRecent(createdAtMs: number, nowMs = Date.now()): boolean {
  if (!Number.isFinite(createdAtMs)) return false;
  const diff = nowMs - createdAtMs;
  return diff >= -5000 && diff <= RECENT_MESSAGE_WINDOW_MS;
}

export function canSendChatMessage(
  lastMessageAtMs: number | null,
  nowMs = Date.now(),
  cooldownMs = CHAT_COOLDOWN_MS
): { allowed: boolean; waitSeconds: number } {
  if (lastMessageAtMs === null) {
    return { allowed: true, waitSeconds: 0 };
  }
  const elapsed = nowMs - lastMessageAtMs;
  if (elapsed >= cooldownMs) {
    return { allowed: true, waitSeconds: 0 };
  }
  const remainingMs = cooldownMs - elapsed;
  return {
    allowed: false,
    waitSeconds: Math.max(1, Math.ceil(remainingMs / 1000)),
  };
}

export function validateEmail(email: string): boolean {
  const trimmed = email.trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed) && trimmed.length <= 254;
}

export function validatePassword(password: string): { valid: boolean; message?: string } {
  if (!password || password.length < 6) {
    return { valid: false, message: 'A senha deve ter pelo menos 6 caracteres.' };
  }
  if (password.length > 128) {
    return { valid: false, message: 'A senha excede o limite de 128 caracteres.' };
  }
  return { valid: true };
}

export function formatPortugueseDate(isoOrRssDate: string): string {
  const ms = Date.parse(isoOrRssDate);
  if (Number.isNaN(ms)) return isoOrRssDate;
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(new Date(ms));
}

export function formatTimeHHMM(ms: number): string {
  if (!Number.isFinite(ms)) return '--:--';
  return new Intl.DateTimeFormat('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms));
}

export function decodeHtmlEntities(raw: string): string {
  const named: Record<string, string> = {
    amp: '&',
    lt: '<',
    gt: '>',
    quot: '"',
    apos: "'",
    nbsp: ' ',
    ldquo: '“',
    rdquo: '”',
    lsquo: '‘',
    rsquo: '’',
    mdash: '—',
    ndash: '–',
    hellip: '…',
  };

  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) =>
      String.fromCodePoint(parseInt(hex, 16))
    )
    .replace(/&#([0-9]+);/g, (_m, dec: string) =>
      String.fromCodePoint(parseInt(dec, 10))
    )
    .replace(/&([a-zA-Z]+);/g, (full, name: string) => named[name] ?? full)
    .replace(/\s+/g, ' ')
    .trim();
}

export function buildBibleGatewayChapterUrl(
  passageLink: string,
  fallbackReference: string,
  translation = 'NVI-PT'
): string {
  try {
    const parsed = new URL(passageLink);
    if (parsed.hostname.includes('biblegateway.com')) {
      const searchParam = parsed.searchParams.get('search') || fallbackReference;
      const chapterOnly = searchParam.split(':')[0].trim();
      const version = parsed.searchParams.get('version') || translation;
      return `https://www.biblegateway.com/passage/?search=${encodeURIComponent(
        chapterOnly
      )}&version=${encodeURIComponent(version)}`;
    }
  } catch {
    // Fall back to constructing from reference
  }
  const chapterOnly = fallbackReference.split(':')[0].trim();
  return `https://www.biblegateway.com/passage/?search=${encodeURIComponent(
    chapterOnly
  )}&version=${encodeURIComponent(translation)}`;
}

export interface ParsedVotd {
  reference: string;
  text: string;
  translation: string;
  date: string;
  passageUrl: string;
  chapterUrl: string;
}

export function parseBibleGatewayAtomXml(
  xml: string,
  defaultTranslation = 'NVI-PT'
): ParsedVotd | null {
  const entryMatch = xml.match(/<entry\b[\s\S]*?<\/entry>/i);
  if (!entryMatch) return null;
  const entry = entryMatch[0];

  const titleMatch = entry.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const contentMatch = entry.match(/<content[^>]*>([\s\S]*?)<\/content>/i);
  const updatedMatch = entry.match(/<updated[^>]*>([\s\S]*?)<\/updated>/i);
  const idMatch = entry.match(/<id[^>]*>([\s\S]*?)<\/id>/i);
  const linkMatch = entry.match(/<link[^>]+href=["']([^"']*biblegateway\.com\/passage\/[^"']*)["']/i);

  const reference = titleMatch ? decodeHtmlEntities(titleMatch[1]) : '';
  const text = contentMatch ? decodeHtmlEntities(contentMatch[1]) : '';

  if (!reference || !text) return null;

  const rawId = idMatch ? decodeHtmlEntities(idMatch[1]) : '';
  const idParts = rawId.split(':');
  const translationFromId = idParts.length >= 3 ? idParts[2].trim() : '';

  const rawLink = linkMatch ? decodeHtmlEntities(linkMatch[1]) : '';
  const passageUrl = isValidExternalHttpUrl(rawLink)
    ? rawLink
    : `https://www.biblegateway.com/passage/?search=${encodeURIComponent(
        reference
      )}&version=${encodeURIComponent(translationFromId || defaultTranslation)}`;

  let translation = translationFromId || defaultTranslation;
  try {
    const u = new URL(passageUrl);
    const v = u.searchParams.get('version');
    if (v) translation = v;
  } catch {
    // keep default
  }

  const updatedRaw = updatedMatch ? decodeHtmlEntities(updatedMatch[1]) : '';
  const dateOnly = /^\d{4}-\d{2}-\d{2}/.test(updatedRaw)
    ? updatedRaw.slice(0, 10)
    : new Date().toISOString().slice(0, 10);

  return {
    reference,
    text,
    translation,
    date: dateOnly,
    passageUrl,
    chapterUrl: buildBibleGatewayChapterUrl(passageUrl, reference, translation),
  };
}

export function detectImageMagicBytes(bytes: Uint8Array): {
  valid: boolean;
  ext: 'jpg' | 'png' | 'webp' | 'gif' | null;
  mime: string | null;
} {
  if (bytes.length < 12) {
    return { valid: false, ext: null, mime: null };
  }

  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { valid: true, ext: 'jpg', mime: 'image/jpeg' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47
  ) {
    return { valid: true, ext: 'png', mime: 'image/png' };
  }

  // GIF87a / GIF89a
  if (
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38
  ) {
    return { valid: true, ext: 'gif', mime: 'image/gif' };
  }

  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { valid: true, ext: 'webp', mime: 'image/webp' };
  }

  return { valid: false, ext: null, mime: null };
}
