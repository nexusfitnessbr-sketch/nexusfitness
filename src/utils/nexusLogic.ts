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
  // Data pura (YYYY-MM-DD) é data de calendário: monta no fuso local para
  // não voltar um dia ao converter de UTC (ex.: Palavra do Dia).
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoOrRssDate.trim());
  const date = dateOnly
    ? new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]))
    : new Date(Date.parse(isoOrRssDate));
  if (Number.isNaN(date.getTime())) return isoOrRssDate;
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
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

export type CentralLeadArea = 'treinamento' | 'nutricao' | 'marketing';

// LEGADO: e-mails fixos dos responsáveis atuais. A fonte de verdade é o
// documento Firestore centralStaff/{email} (ver resolveCentralLeadAreaFromStaff
// e firestore.rules). Manter este mapa apenas como fallback até a seed de
// centralStaff estar aplicada e confirmada em produção.
export const CENTRAL_AREA_LEADS: Record<CentralLeadArea, string> = {
  treinamento: 'wsoaresdeoliveira18@gmail.com',
  nutricao: 'douglaseduardo104@gmail.com',
  marketing: 'matheusharry201@gmail.com',
};

export function resolveCentralLeadAreaFromStaff(staff: {
  area?: unknown;
  active?: unknown;
} | null | undefined): CentralLeadArea | null {
  if (!staff || staff.active !== true) return null;
  if (staff.area === 'treinamento' || staff.area === 'nutricao' || staff.area === 'marketing') {
    return staff.area;
  }
  return null;
}

export interface CentralAreaMeta {
  key: CentralLeadArea;
  route: '/central-fitness/treinamento' | '/central-fitness/nutricao' | '/central-fitness/marketing';
  title: string;
  shortTitle: string;
  subtitle: string;
  leadEmail: string;
  leadRoleTitle: string;
  highlights: string[];
}

export const CENTRAL_AREAS_META: CentralAreaMeta[] = [
  {
    key: 'treinamento',
    route: '/central-fitness/treinamento',
    title: 'Treinamento',
    shortTitle: 'Treinamento',
    subtitle:
      'Fichas personalizadas, protocolos individuais, evolução física com comparação fotográfica e consultorias.',
    leadEmail: CENTRAL_AREA_LEADS.treinamento,
    leadRoleTitle: 'Responsável Técnico · Treinamento',
    highlights: [
      'Fichas de treino personalizadas e divisões semanais',
      'Upload e histórico de evolução física com fotos',
      'Comparação lado a lado de diferentes períodos',
      'Observações individuais e chamadas Google Meet',
    ],
  },
  {
    key: 'nutricao',
    route: '/central-fitness/nutricao',
    title: 'Nutrição',
    shortTitle: 'Nutrição',
    subtitle:
      'Planos alimentares personalizados, distribuição de macronutrientes, orientações e ajustes contínuos.',
    leadEmail: CENTRAL_AREA_LEADS.nutricao,
    leadRoleTitle: 'Responsável Técnico · Nutrição',
    highlights: [
      'Planos alimentares com metas de calorias e macros',
      'Protocolos nutricionais e hidratação diária',
      'Histórico de atualizações e observações clínicas',
      'Consultorias individuais pelo Google Meet',
    ],
  },
  {
    key: 'marketing',
    route: '/central-fitness/marketing',
    title: 'Digital Fitness',
    shortTitle: 'Digital Fitness',
    subtitle:
      'Posicionamento digital, Instagram, captação de alunos, vendas de consultorias e crescimento de faturamento.',
    leadEmail: CENTRAL_AREA_LEADS.marketing,
    leadRoleTitle: 'Responsável · Digital Fitness',
    highlights: [
      'Estratégias para Instagram e criação de conteúdo fitness',
      'Posicionamento de autoridade e captação de alunos',
      'Scripts de vendas de consultorias e mentorias',
      'Aulas exclusivas e empreendedorismo fitness',
    ],
  },
];

export const MARKETING_TOPICS = [
  'Marketing Digital Fitness',
  'Instagram & Redes Sociais',
  'Posicionamento & Autoridade',
  'Captação de Novos Alunos',
  'Vendas de Consultorias',
  'Criação de Conteúdo',
  'Crescimento & Faturamento',
  'Empreendedorismo Fitness',
] as const;

export function resolveUserCentralLeadArea(
  email: string | null | undefined,
  emailVerified: boolean
): CentralLeadArea | null {
  if (!emailVerified || !email) return null;
  const clean = email.trim().toLowerCase();
  if (clean === CENTRAL_AREA_LEADS.treinamento) return 'treinamento';
  if (clean === CENTRAL_AREA_LEADS.nutricao) return 'nutricao';
  if (clean === CENTRAL_AREA_LEADS.marketing) return 'marketing';
  return null;
}

export function canManageCentralArea(
  email: string | null | undefined,
  emailVerified: boolean,
  isAdmin: boolean,
  area: CentralLeadArea
): boolean {
  if (!emailVerified) return false;
  if (isAdmin) return true;
  return resolveUserCentralLeadArea(email, emailVerified) === area;
}

export function isValidGoogleMeetUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) return true; // Optional when slot is pending link
  try {
    const parsed = new URL(trimmed);
    return (
      parsed.protocol === 'https:' &&
      parsed.hostname.toLowerCase() === 'meet.google.com' &&
      parsed.pathname.length > 1
    );
  } catch {
    return false;
  }
}

export interface EvolutionComparable {
  recordedDate: string;
  weightKg?: number;
  bodyFatPct?: number;
  waistCm?: number;
  chestCm?: number;
  armCm?: number;
  thighCm?: number;
}

export interface EvolutionDeltaSummary {
  daysBetween: number | null;
  weightDiff: number | null;
  bodyFatDiff: number | null;
  waistDiff: number | null;
  chestDiff: number | null;
  armDiff: number | null;
  thighDiff: number | null;
}

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

export function computeEvolutionDelta(
  baseline: EvolutionComparable,
  current: EvolutionComparable
): EvolutionDeltaSummary {
  const t1 = Date.parse(baseline.recordedDate);
  const t2 = Date.parse(current.recordedDate);
  const daysBetween =
    !Number.isNaN(t1) && !Number.isNaN(t2)
      ? Math.round((t2 - t1) / (1000 * 60 * 60 * 24))
      : null;

  const diffOpt = (a?: number, b?: number): number | null => {
    if (typeof a !== 'number' || typeof b !== 'number') return null;
    if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
    return round1(b - a);
  };

  return {
    daysBetween,
    weightDiff: diffOpt(baseline.weightKg, current.weightKg),
    bodyFatDiff: diffOpt(baseline.bodyFatPct, current.bodyFatPct),
    waistDiff: diffOpt(baseline.waistCm, current.waistCm),
    chestDiff: diffOpt(baseline.chestCm, current.chestCm),
    armDiff: diffOpt(baseline.armCm, current.armCm),
    thighDiff: diffOpt(baseline.thighCm, current.thighCm),
  };
}

export const CENTRAL_AREA_LABELS: Record<CentralLeadArea, string> = {
  treinamento: 'Treinamento',
  nutricao: 'Nutrição',
  marketing: 'Digital Fitness',
};

export const CENTRAL_AREA_ROUTES: Record<
  CentralLeadArea,
  '/central-fitness/treinamento' | '/central-fitness/nutricao' | '/central-fitness/marketing'
> = {
  treinamento: '/central-fitness/treinamento',
  nutricao: '/central-fitness/nutricao',
  marketing: '/central-fitness/marketing',
};

export interface VipEvaluationInput {
  active?: boolean;
  expiresAt?: string | null;
  allAreas?: boolean;
  areas?: string[];
}

export interface VipEvaluationResult {
  isVip: boolean;
  status: 'VIP' | 'Expirado' | 'Inativo';
  expiresAt: string | null;
  coveredAreas: CentralLeadArea[];
}

export function normalizeCentralArea(value: unknown): CentralLeadArea | null {
  if (value === 'treinamento' || value === 'nutricao' || value === 'marketing') {
    return value;
  }
  return null;
}

export function evaluateVipStatus(
  vipRecord: VipEvaluationInput | null | undefined,
  nowMs = Date.now()
): VipEvaluationResult {
  if (!vipRecord || vipRecord.active !== true) {
    return {
      isVip: false,
      status: 'Inativo',
      expiresAt: null,
      coveredAreas: [],
    };
  }

  const rawExpires =
    typeof vipRecord.expiresAt === 'string' && vipRecord.expiresAt.trim()
      ? vipRecord.expiresAt.trim()
      : null;

  const allAreas = vipRecord.allAreas !== false && (!vipRecord.areas || vipRecord.areas.length === 0);
  const rawList = Array.isArray(vipRecord.areas)
    ? vipRecord.areas.map((a) => normalizeCentralArea(a)).filter((a): a is CentralLeadArea => a !== null)
    : [];
  const coveredAreas: CentralLeadArea[] =
    vipRecord.allAreas === true || allAreas
      ? ['treinamento', 'nutricao', 'marketing']
      : [...new Set(rawList)];

  if (rawExpires) {
    const expMs = Date.parse(rawExpires);
    if (!Number.isNaN(expMs) && expMs <= nowMs) {
      return {
        isVip: false,
        status: 'Expirado',
        expiresAt: rawExpires,
        coveredAreas,
      };
    }
  }

  return {
    isVip: true,
    status: 'VIP',
    expiresAt: rawExpires,
    coveredAreas,
  };
}

export const NEXUS_VIP_PLAN = {
  fallbackId: '00000000-0000-4000-8000-000000000300',
  area: 'vip' as const,
  name: 'Plano Nexus VIP',
  description:
    'Acesso completo a todas as categorias (Treinamento, Nutrição e Digital Fitness) + Selo VIP exclusivo na Comunidade.',
  price: 300,
  maxInstallments: 12,
  billingType: 'BOTH' as const,
};

export interface InstallmentOption {
  count: number;
  perInstallment: number;
  total: number;
  label: string;
}

export function buildInstallmentOptions(
  totalPrice: number,
  maxInstallments = 12
): InstallmentOption[] {
  if (!Number.isFinite(totalPrice) || totalPrice <= 0) return [];
  const cap = Math.max(1, Math.min(12, Math.floor(maxInstallments)));
  const options: InstallmentOption[] = [];
  for (let count = 1; count <= cap; count += 1) {
    const perInstallment = Math.round((totalPrice / count) * 100) / 100;
    const formattedPer = new Intl.NumberFormat('pt-BR', {
      style: 'currency',
      currency: 'BRL',
    }).format(perInstallment);
    options.push({
      count,
      perInstallment,
      total: totalPrice,
      label:
        count === 1
          ? `1x de ${formattedPer} (à vista)`
          : `${count}x de ${formattedPer} sem juros`,
    });
  }
  return options;
}

export interface RawPaymentRecord {
  id: string;
  area?: string | null;
  productName?: string | null;
  billingType?: string | null;
  accessType?: string | null;
  installmentCount?: number | null;
  status?: string | null;
  amount?: number | null;
  createdAt?: string | null;
  paidAt?: string | null;
  expiresAt?: string | null;
  invoiceUrl?: string | null;
  source?: 'supabase_order' | 'supabase_subscription';
}

export interface ClassifiedPaymentRecord {
  id: string;
  serviceName: string;
  area: CentralLeadArea | 'vip' | 'geral';
  areaLabel: string;
  amountPaid: number | null;
  currency: 'BRL';
  purchasedAt: string | null;
  expiresAt: string | null;
  accessStatus: 'Ativo' | 'Expirado' | 'Pendente' | 'VIP';
  accessType: 'Pagamento único' | 'Assinatura' | 'Acesso VIP';
  installmentCount?: number | null;
  billingMethod: string | null;
  invoiceUrl: string | null;
  source: 'supabase_order' | 'supabase_subscription';
}

export function classifyOrderOrSubscription(
  raw: RawPaymentRecord,
  nowMs = Date.now()
): ClassifiedPaymentRecord {
  const isVipOrder = String(raw.area || '').trim().toLowerCase() === 'vip';
  const area: CentralLeadArea | 'vip' | 'geral' = isVipOrder
    ? 'vip'
    : normalizeCentralArea(raw.area) ?? 'geral';
  const areaLabel =
    area === 'vip'
      ? 'Todas as categorias (Nexus VIP)'
      : area === 'geral'
        ? 'Comunidade NEXUSFIT'
        : CENTRAL_AREA_LABELS[area];
  const rawStatus = String(raw.status || '').trim().toUpperCase();
  const rawAccessType = String(raw.accessType || '').trim().toLowerCase();
  const billingUpper = String(raw.billingType || '').trim().toUpperCase();

  const isSubscription =
    raw.source === 'supabase_subscription' ||
    rawAccessType === 'subscription' ||
    rawAccessType === 'assinatura' ||
    billingUpper === 'SUBSCRIPTION' ||
    billingUpper === 'RECURRENT';

  const accessType: 'Pagamento único' | 'Assinatura' | 'Acesso VIP' =
    isVipOrder || rawAccessType === 'vip'
      ? 'Acesso VIP'
      : isSubscription
        ? 'Assinatura'
        : 'Pagamento único';

  const cleanExpires =
    typeof raw.expiresAt === 'string' && raw.expiresAt.trim() ? raw.expiresAt.trim() : null;
  const expiresMs = cleanExpires ? Date.parse(cleanExpires) : Number.NaN;
  const isExpiredByDate = Boolean(cleanExpires && !Number.isNaN(expiresMs) && expiresMs <= nowMs);

  const isPaidLike =
    rawStatus === 'PAID' ||
    rawStatus === 'CONFIRMED' ||
    rawStatus === 'RECEIVED' ||
    rawStatus === 'ACTIVE';
  const isPendingLike =
    rawStatus === 'PENDING' ||
    rawStatus === 'AWAITING_PAYMENT' ||
    rawStatus === 'AWAITING_RISK_ANALYSIS';

  let accessStatus: 'Ativo' | 'Expirado' | 'Pendente' | 'VIP';
  if (isPaidLike) {
    accessStatus = isExpiredByDate ? 'Expirado' : isVipOrder ? 'VIP' : 'Ativo';
  } else if (isPendingLike) {
    accessStatus = 'Pendente';
  } else {
    accessStatus = 'Expirado';
  }

  const numericAmount =
    typeof raw.amount === 'number' && Number.isFinite(raw.amount) ? raw.amount : null;

  const purchasedAt =
    (typeof raw.paidAt === 'string' && raw.paidAt.trim()) ||
    (typeof raw.createdAt === 'string' && raw.createdAt.trim()) ||
    null;

  const installmentCount =
    typeof raw.installmentCount === 'number' &&
    Number.isFinite(raw.installmentCount) &&
    raw.installmentCount >= 1
      ? Math.floor(raw.installmentCount)
      : null;

  return {
    id: raw.id,
    serviceName:
      (typeof raw.productName === 'string' && raw.productName.trim()) ||
      (isVipOrder ? NEXUS_VIP_PLAN.name : `Central Fitness · ${areaLabel}`),
    area,
    areaLabel,
    amountPaid: numericAmount,
    currency: 'BRL',
    purchasedAt,
    expiresAt: cleanExpires,
    accessStatus,
    accessType,
    installmentCount,
    billingMethod: billingUpper || null,
    invoiceUrl:
      typeof raw.invoiceUrl === 'string' && isValidExternalHttpUrl(raw.invoiceUrl)
        ? raw.invoiceUrl.trim()
        : null,
    source: raw.source === 'supabase_subscription' ? 'supabase_subscription' : 'supabase_order',
  };
}

export function resolveEffectiveVipStatus(params: {
  adminVipRecord?: VipEvaluationInput | null;
  payments?: ClassifiedPaymentRecord[];
  nowMs?: number;
}): VipEvaluationResult {
  const nowMs = params.nowMs ?? Date.now();
  const direct = evaluateVipStatus(params.adminVipRecord, nowMs);
  if (direct.isVip) return direct;

  const paidVipOrder = (params.payments || []).find(
    (p) => p.area === 'vip' && (p.accessStatus === 'VIP' || p.accessStatus === 'Ativo')
  );
  if (paidVipOrder) {
    return {
      isVip: true,
      status: 'VIP',
      expiresAt: paidVipOrder.expiresAt ?? null,
      coveredAreas: ['treinamento', 'nutricao', 'marketing'],
    };
  }

  if (direct.status === 'Expirado') return direct;
  const expiredVipOrder = (params.payments || []).find(
    (p) => p.area === 'vip' && p.accessStatus === 'Expirado'
  );
  if (expiredVipOrder) {
    return {
      isVip: false,
      status: 'Expirado',
      expiresAt: expiredVipOrder.expiresAt ?? null,
      coveredAreas: ['treinamento', 'nutricao', 'marketing'],
    };
  }

  return direct;
}

export type ManualGrantReasonKey =
  | 'cortesia'
  | 'parceria'
  | 'convite'
  | 'bonificacao'
  | 'especial';

export const MANUAL_GRANT_LABELS: Record<ManualGrantReasonKey, string> = {
  cortesia: 'Cortesia',
  parceria: 'Parceria',
  convite: 'Convite',
  bonificacao: 'Bonificação',
  especial: 'Liberação Especial',
};

export interface ManualAccessInput {
  category: CentralLeadArea;
  active?: boolean;
  expiresAt?: string | null;
  grantType?: ManualGrantReasonKey;
  reason?: string;
  grantedByName?: string;
  grantedByEmail?: string;
  grantedAt?: string;
}

export interface ManualAccessEvaluation {
  isActive: boolean;
  status: 'Ativo' | 'Expirado' | 'Revogado';
  expiresAt: string | null;
}

export function evaluateManualAccess(
  record: Pick<ManualAccessInput, 'active' | 'expiresAt'> | null | undefined,
  nowMs = Date.now()
): ManualAccessEvaluation {
  if (!record || record.active !== true) {
    return {
      isActive: false,
      status: 'Revogado',
      expiresAt: record?.expiresAt ?? null,
    };
  }
  const cleanExpires =
    typeof record.expiresAt === 'string' && record.expiresAt.trim()
      ? record.expiresAt.trim()
      : null;
  if (cleanExpires) {
    const expMs = Date.parse(cleanExpires);
    if (!Number.isNaN(expMs) && expMs <= nowMs) {
      return {
        isActive: false,
        status: 'Expirado',
        expiresAt: cleanExpires,
      };
    }
  }
  return {
    isActive: true,
    status: 'Ativo',
    expiresAt: cleanExpires,
  };
}

export interface CategorySummaryEntry {
  area: CentralLeadArea;
  label: string;
  route: '/central-fitness/treinamento' | '/central-fitness/nutricao' | '/central-fitness/marketing';
  status: 'Ativo' | 'VIP' | 'Expirado' | 'Pendente';
  sourceLabel: string;
  expiresAt: string | null;
}

export function buildUserCategoriesSummary(params: {
  payments: ClassifiedPaymentRecord[];
  vip: VipEvaluationResult;
  membershipFlags?: Partial<Record<CentralLeadArea, boolean>> | null;
  manualAccesses?: ManualAccessInput[] | null;
  nowMs?: number;
}): CategorySummaryEntry[] {
  const { payments, vip, membershipFlags, manualAccesses, nowMs = Date.now() } = params;
  const areas: CentralLeadArea[] = ['treinamento', 'nutricao', 'marketing'];
  const result: CategorySummaryEntry[] = [];

  for (const area of areas) {
    const label = CENTRAL_AREA_LABELS[area];
    const route = CENTRAL_AREA_ROUTES[area];
    const isVipForArea = vip.isVip && vip.coveredAreas.includes(area);

    const areaPayments = payments.filter((p) => p.area === area);
    const activePayment = areaPayments.find((p) => p.accessStatus === 'Ativo');
    const pendingPayment = areaPayments.find((p) => p.accessStatus === 'Pendente');
    const expiredPayment = areaPayments.find((p) => p.accessStatus === 'Expirado');

    const areaManualGrants = (manualAccesses || []).filter((m) => m.category === area);
    const activeManual = areaManualGrants.find((m) => evaluateManualAccess(m, nowMs).isActive);
    const expiredManual = areaManualGrants.find(
      (m) => m.active === true && evaluateManualAccess(m, nowMs).status === 'Expirado'
    );
    const hasMembershipFlag = Boolean(membershipFlags?.[area]);

    if (isVipForArea) {
      const extraLabel = activePayment
        ? 'Acesso VIP + Compra ativa'
        : activeManual
          ? 'Acesso VIP + Acesso manual'
          : 'Acesso VIP liberado';
      result.push({
        area,
        label,
        route,
        status: 'VIP',
        sourceLabel: extraLabel,
        expiresAt: vip.expiresAt ?? activePayment?.expiresAt ?? activeManual?.expiresAt ?? null,
      });
    } else if (activePayment) {
      result.push({
        area,
        label,
        route,
        status: 'Ativo',
        sourceLabel: activePayment.serviceName,
        expiresAt: activePayment.expiresAt,
      });
    } else if (activeManual) {
      const grantLabel = activeManual.grantType
        ? MANUAL_GRANT_LABELS[activeManual.grantType]
        : 'Cortesia';
      result.push({
        area,
        label,
        route,
        status: 'Ativo',
        sourceLabel: `Acesso Manual · ${grantLabel}`,
        expiresAt: activeManual.expiresAt ?? null,
      });
    } else if (hasMembershipFlag) {
      result.push({
        area,
        label,
        route,
        status: 'Ativo',
        sourceLabel: 'Liberado na Central Fitness',
        expiresAt: null,
      });
    } else if (pendingPayment) {
      result.push({
        area,
        label,
        route,
        status: 'Pendente',
        sourceLabel: `${pendingPayment.serviceName} (aguardando pagamento)`,
        expiresAt: pendingPayment.expiresAt,
      });
    } else if (expiredManual) {
      const grantLabel = expiredManual.grantType
        ? MANUAL_GRANT_LABELS[expiredManual.grantType]
        : 'Cortesia';
      result.push({
        area,
        label,
        route,
        status: 'Expirado',
        sourceLabel: `Acesso Manual (${grantLabel}) expirado`,
        expiresAt: expiredManual.expiresAt ?? null,
      });
    } else if (expiredPayment) {
      result.push({
        area,
        label,
        route,
        status: 'Expirado',
        sourceLabel: expiredPayment.serviceName,
        expiresAt: expiredPayment.expiresAt,
      });
    }
  }

  return result;
}

export function formatCurrencyBRL(amount: number | null | undefined): string {
  if (typeof amount !== 'number' || !Number.isFinite(amount)) {
    return 'Cortesia / VIP';
  }
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  }).format(amount);
}

function normalizeSearchToken(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
}

export function filterUsersByQuery<T extends { displayName?: string; email?: string }>(
  users: T[],
  searchQuery: string
): T[] {
  const token = normalizeSearchToken(searchQuery);
  if (!token) return users;
  return users.filter((u) => {
    const nameMatch = normalizeSearchToken(u.displayName || '').includes(token);
    const emailMatch = normalizeSearchToken(u.email || '').includes(token);
    return nameMatch || emailMatch;
  });
}

export function deduplicateRecipientUids(uids: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const raw of uids) {
    const clean = typeof raw === 'string' ? raw.trim() : '';
    if (!clean || !/^[a-zA-Z0-9_-]{2,128}$/.test(clean) || seen.has(clean)) continue;
    seen.add(clean);
    result.push(clean);
  }
  return result;
}

export function canUserViewDelivery(params: {
  viewerUid: string;
  recipientUid: string;
  isAdmin: boolean;
  viewerLeadArea: CentralLeadArea | null;
  deliveryArea: 'treinamento' | 'nutricao';
}): boolean {
  const { viewerUid, recipientUid, isAdmin, viewerLeadArea, deliveryArea } = params;
  if (!viewerUid) return false;
  if (isAdmin || viewerLeadArea === deliveryArea) return true;
  return viewerUid === recipientUid;
}

export interface NotificationVisibilityInput {
  scope: 'general' | 'category' | 'private';
  category: CentralLeadArea | null;
  recipientUid: string | null;
}

export function isNotificationVisibleToUser(params: {
  notification: NotificationVisibilityInput;
  activeCategories: CentralLeadArea[];
  isVip: boolean;
  vipCoveredAreas?: CentralLeadArea[];
  viewerUid: string;
}): boolean {
  const { notification, activeCategories, isVip, vipCoveredAreas, viewerUid } = params;
  if (!viewerUid) return false;

  if (notification.scope === 'general') {
    return true;
  }

  if (notification.scope === 'private') {
    return Boolean(notification.recipientUid && notification.recipientUid === viewerUid);
  }

  if (notification.scope === 'category') {
    if (!notification.category) return false;
    if (isVip) {
      const covered =
        vipCoveredAreas && vipCoveredAreas.length > 0
          ? vipCoveredAreas
          : (['treinamento', 'nutricao', 'marketing'] as CentralLeadArea[]);
      if (covered.includes(notification.category)) return true;
    }
    return activeCategories.includes(notification.category);
  }

  return false;
}

export function resolveCategoryMemberOrigins(params: {
  paidActive: boolean;
  manualActive: boolean;
  vipActive: boolean;
}): {
  hasActiveAccess: boolean;
  origins: Array<'pagamento' | 'manual' | 'vip'>;
  primaryOrigin: 'pagamento' | 'manual' | 'vip' | null;
} {
  const origins: Array<'pagamento' | 'manual' | 'vip'> = [];
  if (params.paidActive) origins.push('pagamento');
  if (params.manualActive) origins.push('manual');
  if (params.vipActive) origins.push('vip');

  // Prioridade de exibição principal mantém clareza de pagamento/manual vs VIP sem ocultar origens paralelas
  const primaryOrigin = params.paidActive
    ? 'pagamento'
    : params.manualActive
      ? 'manual'
      : params.vipActive
        ? 'vip'
        : null;

  return {
    hasActiveAccess: origins.length > 0,
    origins,
    primaryOrigin,
  };
}

export function formatPtBrDateTimeFull(iso: string | null | undefined): string {
  if (!iso) return '—';
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms));
}

function isEmailOrPrefix(value: string, associatedEmail?: string | null): boolean {
  if (!value) return true;
  if (value.includes('@')) return true;
  if (associatedEmail) {
    const localPart = associatedEmail.trim().toLowerCase().split('@')[0];
    if (localPart && value.toLowerCase() === localPart) {
      return true;
    }
  }
  return false;
}

export function resolveSafeFullName(
  rawName: string | null | undefined,
  fallback = 'Membro NEXUSFIT',
  associatedEmail?: string | null
): string {
  const clean = String(rawName || '')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim();
  if (!clean || isEmailOrPrefix(clean, associatedEmail)) {
    return fallback;
  }
  return clean;
}

export function pickBestPersonDisplayName(params: {
  storedName?: string | null;
  profileName?: string | null;
  associatedEmail?: string | null;
  fallback?: string;
}): string {
  const fallback = params.fallback ?? 'Membro NEXUSFIT';
  const cleanStored = String(params.storedName || '')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim();
  const cleanProfile = String(params.profileName || '')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim();

  const profileValid =
    cleanProfile && !isEmailOrPrefix(cleanProfile, params.associatedEmail);
  const storedValid =
    cleanStored && !isEmailOrPrefix(cleanStored, params.associatedEmail);

  const isGenericRoleLabel = (val: string) =>
    /^Responsável\b/i.test(val) ||
    /^Treinador NEXUSFIT$/i.test(val) ||
    /^Nutricionista NEXUSFIT$/i.test(val) ||
    /^Equipe NEXUSFIT$/i.test(val) ||
    /^Administração NEXUSFIT$/i.test(val) ||
    /^Usuário NEXUSFIT$/i.test(val) ||
    /^Aluno NEXUSFIT$/i.test(val) ||
    /^Aluno$/i.test(val);

  if (profileValid && (!storedValid || isGenericRoleLabel(cleanStored))) {
    return cleanProfile;
  }
  if (storedValid) {
    return cleanStored;
  }
  if (profileValid) {
    return cleanProfile;
  }
  return fallback;
}
