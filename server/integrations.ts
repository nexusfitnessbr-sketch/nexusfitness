import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  DEFAULT_CATEGORIES,
  deduplicateNewsItems,
  extractYoutubeChannelInput,
  hashUrl,
  isValidExternalHttpUrl,
  NEWS_CATEGORIES,
  slugifyCategory,
} from '../src/utils/nexusLogic.ts';

export interface ServerVideoItem {
  youtubeId: string;
  title: string;
  description: string;
  thumbnailUrl: string;
  channelId: string;
  channelTitle: string;
  publishedAt: string;
  videoUrl: string;
  categories: string[];
  aiClassified: boolean;
  manualOverride: boolean;
}

export interface ServerNewsItem {
  title: string;
  summary: string;
  sourceName: 'G1' | 'CNN Brasil';
  sourceUrl: string;
  imageUrl: string;
  category: string;
  publishedAt: string;
  urlHash: string;
}

export interface ServerSyncRecord {
  type: 'youtube' | 'news' | 'ai';
  status: 'success' | 'error';
  message: string;
  itemCount: number;
  createdAt: string;
}

const ALLOWED_NEWS_HOSTS = new Set([
  'g1.globo.com',
  'cnnbrasil.com.br',
  'www.cnnbrasil.com.br',
]);

const ALLOWED_REDIRECT_HOSTS = new Set([
  ...ALLOWED_NEWS_HOSTS,
  'vertexaissearch.cloud.google.com',
]);

// Filtro de notícias: só entram matérias recentes (30 dias), ordenadas
// por data e não por pontuação, com no máximo 6 por fonte — antes, uma
// matéria antiga com pontuação alta (ex.: blog de longevidade do G1,
// de 2023) passava na frente das recentes, e o G1 dominava a lista
// porque o feed geral da CNN é quase todo política/economia.
// O Gemini só é usado como complemento quando o RSS traz poucas
// matérias recentes (menos de 8).
const NEWS_MAX_AGE_DAYS = 30;
const NEWS_MAX_PER_SOURCE = 6;
const NEWS_MIN_RSS_BEFORE_GEMINI = 8;
const NEWS_MAX_RSS_ITEMS_PER_FEED = 100;

function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return null;
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function isAllowedUrlHost(rawUrl: string, allowSet: Set<string>): boolean {
  if (!isValidExternalHttpUrl(rawUrl)) return false;
  try {
    const u = new URL(rawUrl);
    const host = u.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      host === '169.254.169.254'
    ) {
      return false;
    }
    if (allowSet.has(host)) return true;
    for (const allowed of allowSet) {
      if (host.endsWith(`.${allowed}`)) return true;
    }
    return false;
  } catch {
    return false;
  }
}

function detectSourceName(urlStr: string): 'G1' | 'CNN Brasil' | null {
  try {
    const host = new URL(urlStr).hostname.toLowerCase();
    if (host === 'g1.globo.com' || host.endsWith('.g1.globo.com')) return 'G1';
    if (host === 'cnnbrasil.com.br' || host.endsWith('.cnnbrasil.com.br')) return 'CNN Brasil';
    return null;
  } catch {
    return null;
  }
}

function stripHtmlTags(html: string): string {
  return html
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractXmlTag(block: string, tagName: string): string {
  const regex = new RegExp(`<${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tagName}>`, 'i');
  const match = block.match(regex);
  if (!match) return '';
  return stripHtmlTags(match[1]);
}

function extractRssImage(block: string): string {
  const mediaMatch = block.match(/<media:content[^>]+url=["']([^"']+)["']/i);
  if (mediaMatch && isValidExternalHttpUrl(mediaMatch[1])) return mediaMatch[1];
  const enclosureMatch = block.match(/<enclosure[^>]+url=["']([^"']+)["'][^>]*type=["']image\//i);
  if (enclosureMatch && isValidExternalHttpUrl(enclosureMatch[1])) return enclosureMatch[1];
  const imgMatch = block.match(/<img[^>]+src=["']([^"']+)["']/i);
  if (imgMatch && isValidExternalHttpUrl(imgMatch[1])) return imgMatch[1];
  return '';
}

const CORE_FITNESS_KEYWORDS = [
  'musculação',
  'musculacao',
  'fisiculturismo',
  'bodybuilding',
  'mr. olympia',
  'olympia',
  'cbum',
  'ramon dino',
  'hipertrofia',
  'massa muscular',
  'treino de força',
  'treinamento físico',
  'treinamento fisico',
  'atividade física',
  'atividade fisica',
  'exercício físico',
  'exercicio fisico',
  'exercícios físicos',
  'exercicios fisicos',
  'educação física',
  'educacao fisica',
  'personal trainer',
  'suplemento',
  'suplementação',
  'suplementacao',
  'creatina',
  'whey protein',
  'whey',
  'nutrição esportiva',
  'nutricao esportiva',
  'fitness',
  'crossfit',
  'pilates',
  'corrida',
  'maratona',
  'emagrecimento',
  'metabolismo',
];

const SUPPORT_FITNESS_KEYWORDS = [
  'treino',
  'treinamento',
  'academia',
  'academias',
  'proteína',
  'proteina',
  'nutrição',
  'nutricao',
  'dieta',
  'exercício',
  'exercicio',
  'bem-estar',
  'atleta',
  'esporte',
  'saúde',
];

const NEGATIVE_NEWS_KEYWORDS = [
  'incêndio',
  'incendio',
  'bombeiros',
  'homicídio',
  'homicidio',
  'assassinato',
  'crime',
  'tráfico',
  'trafico',
  'vírus',
  'virus',
  'mosquito',
  'dengue',
  'prisão',
  'prisao',
];

function computeFitnessRelevance(text: string): number {
  const lower = text.toLowerCase();
  let score = 0;
  for (const kw of CORE_FITNESS_KEYWORDS) {
    if (lower.includes(kw)) {
      score += 5;
    }
  }
  for (const kw of SUPPORT_FITNESS_KEYWORDS) {
    if (lower.includes(kw)) {
      score += 2;
    }
  }
  for (const neg of NEGATIVE_NEWS_KEYWORDS) {
    if (lower.includes(neg)) {
      score -= 6;
    }
  }
  return score;
}

interface RawArticleCandidate {
  title: string;
  snippet: string;
  sourceName: 'G1' | 'CNN Brasil';
  sourceUrl: string;
  imageUrl: string;
  publishedAt: string;
  relevanceScore?: number;
}

async function fetchRssCandidates(): Promise<RawArticleCandidate[]> {
  const feeds: Array<{ url: string; source: 'G1' | 'CNN Brasil' }> = [
    { url: 'https://g1.globo.com/rss/g1/bemestar/', source: 'G1' },
    { url: 'https://g1.globo.com/rss/g1/ciencia-e-saude/', source: 'G1' },
    { url: 'https://www.cnnbrasil.com.br/feed/', source: 'CNN Brasil' },
  ];

  const results: RawArticleCandidate[] = [];

  await Promise.all(
    feeds.map(async (feed) => {
      if (!isAllowedUrlHost(feed.url, ALLOWED_NEWS_HOSTS)) return;
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 4000);
        const resp = await fetch(feed.url, {
          signal: controller.signal,
          headers: {
            'User-Agent': 'Mozilla/5.0 (compatible; NEXUSFIT-NewsBot/1.0; +https://nexusfit.app)',
            Accept: 'application/rss+xml, application/xml, text/xml',
          },
        });
        clearTimeout(timer);
        if (!resp.ok) return;
        const xml = await resp.text();
        const itemMatches = xml.match(/<item\b[\s\S]*?<\/item>/gi) ?? [];

        for (const itemXml of itemMatches.slice(0, NEWS_MAX_RSS_ITEMS_PER_FEED)) {
          const title = extractXmlTag(itemXml, 'title');
          const link = extractXmlTag(itemXml, 'link');
          const pubDateRaw = extractXmlTag(itemXml, 'pubDate');
          const desc = extractXmlTag(itemXml, 'description');
          const imageUrl = extractRssImage(itemXml);

          if (!title || !link || !isAllowedUrlHost(link, ALLOWED_NEWS_HOSTS)) continue;

          const parsedMs = Date.parse(pubDateRaw);
          if (!Number.isNaN(parsedMs)) {
            const ageMs = Date.now() - parsedMs;
            // Descarta matérias com mais de 30 dias e datas futuras absurdas.
            if (ageMs > NEWS_MAX_AGE_DAYS * 24 * 60 * 60 * 1000 || ageMs < -24 * 60 * 60 * 1000) {
              continue;
            }
          }
          const score = computeFitnessRelevance(`${title} ${desc}`);
          if (score < 4) continue;

          const publishedAt = Number.isNaN(parsedMs)
            ? new Date().toISOString()
            : new Date(parsedMs).toISOString();

          results.push({
            title: title.slice(0, 230),
            snippet: desc.slice(0, 500),
            sourceName: feed.source,
            sourceUrl: link,
            imageUrl,
            publishedAt,
            relevanceScore: score,
          });
        }
      } catch {
        // Individual feed timeout/failure should not abort the remaining feeds
      }
    })
  );

  // Mais recentes primeiro — antes era por pontuação de relevância,
  // o que deixava matéria antiga e muito pontuada na frente das novas.
  return results.sort(
    (a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt)
  );
}

async function resolveNewsMetadata(rawUrl: string): Promise<RawArticleCandidate | null> {
  if (!isAllowedUrlHost(rawUrl, ALLOWED_REDIRECT_HOSTS)) return null;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3500);
    const resp = await fetch(rawUrl, {
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; NEXUSFIT-Reader/1.0)',
        Accept: 'text/html',
      },
    });
    clearTimeout(timer);

    const finalUrl = resp.url;
    const sourceName = detectSourceName(finalUrl);
    if (!sourceName || !isAllowedUrlHost(finalUrl, ALLOWED_NEWS_HOSTS) || !resp.ok) {
      return null;
    }

    const html = (await resp.text()).slice(0, 120_000);
    const getMeta = (prop: string): string => {
      const m1 = html.match(
        new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]+content=["']([^"']+)["']`, 'i')
      );
      if (m1) return stripHtmlTags(m1[1]);
      const m2 = html.match(
        new RegExp(`<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${prop}["']`, 'i')
      );
      return m2 ? stripHtmlTags(m2[1]) : '';
    };

    const ogTitle = getMeta('og:title') || extractXmlTag(html, 'title');
    const ogDesc = getMeta('og:description') || getMeta('description');
    const ogImage = getMeta('og:image');
    const pubTime = getMeta('article:published_time') || getMeta('pubdate');

    if (!ogTitle || ogTitle.length < 8) return null;

    const parsedMs = Date.parse(pubTime);
    const publishedAt = Number.isNaN(parsedMs)
      ? new Date().toISOString()
      : new Date(parsedMs).toISOString();

    return {
      title: ogTitle.slice(0, 230),
      snippet: ogDesc.slice(0, 500),
      sourceName,
      sourceUrl: finalUrl,
      imageUrl: isValidExternalHttpUrl(ogImage) ? ogImage : '',
      publishedAt,
    };
  } catch {
    return null;
  }
}

async function fetchGeminiGroundedNewsCandidates(): Promise<RawArticleCandidate[]> {
  const ai = getGeminiClient();
  if (!ai) return [];

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents:
        'Pesquise notícias reais e recentes publicadas no G1 (g1.globo.com) e na CNN Brasil (cnnbrasil.com.br) sobre musculação, fisiculturismo, Mr. Olympia, CBum, atletas brasileiros, nutrição esportiva, suplementação, academias, saúde física e mercado fitness no Brasil.',
      config: {
        tools: [{ googleSearch: {} }],
      },
    });

    const chunks = response.candidates?.[0]?.groundingMetadata?.groundingChunks ?? [];
    const uris: string[] = [];
    for (const chunk of chunks) {
      const uri = chunk?.web?.uri;
      if (uri && isAllowedUrlHost(uri, ALLOWED_REDIRECT_HOSTS)) {
        uris.push(uri);
      }
    }

    const uniqueUris = Array.from(new Set(uris)).slice(0, 6);
    const resolved = await Promise.all(uniqueUris.map((u) => resolveNewsMetadata(u)));
    return resolved.filter((item): item is RawArticleCandidate => item !== null);
  } catch {
    return [];
  }
}

function classifyNewsCategoryFallback(title: string, snippet: string): string {
  const text = `${title} ${snippet}`.toLowerCase();
  if (/olympia|arnold classic|campeonato|competi[cç][aã]o|medalha|p[oó]dio|torneio/.test(text)) {
    return 'Competições';
  }
  if (/fisicultur|bodybuild|cbum|ramon dino|bumbum|pose/.test(text)) {
    return 'Fisiculturismo';
  }
  if (/creatina|whey|suplement|pr[eé]-treino|vitamina|ômega|omega/.test(text)) {
    return 'Suplementação';
  }
  if (/dieta|nutri|alimenta|prote[ií]na|caloria|emagrec|jejum|carboidrato/.test(text)) {
    return 'Nutrição';
  }
  if (/empreend|neg[oó]cio|franquia|gest[aã]o|personal trainer|consultoria/.test(text)) {
    return 'Empreendedorismo fitness';
  }
  if (/mercado|faturamento|crescimento|ind[uú]stria|setor|rede de academias|consumo/.test(text)) {
    return 'Mercado fitness';
  }
  if (/atleta|campe[aã]o|campe[aã]|jogador|corredor|nadador/.test(text)) {
    return 'Atletas';
  }
  if (/muscula[cç][aã]o|hipertrofia|academia|treino|agachamento|supino|for[cç]a/.test(text)) {
    return 'Musculação';
  }
  return 'Saúde';
}

function normalizeNewsCategory(raw: string, fallbackText: string): string {
  const cleaned = raw.trim().toLowerCase();
  for (const cat of NEWS_CATEGORIES) {
    if (cat.toLowerCase() === cleaned) return cat;
  }
  for (const cat of NEWS_CATEGORIES) {
    if (cleaned.includes(cat.toLowerCase())) return cat;
  }
  return classifyNewsCategoryFallback(fallbackText, raw);
}

async function summarizeAndCategorizeNews(
  candidates: RawArticleCandidate[]
): Promise<ServerNewsItem[]> {
  if (candidates.length === 0) return [];

  const ai = getGeminiClient();
  const fallbackMap = candidates.map((c) => ({
    title: c.title,
    summary:
      c.snippet && c.snippet.length >= 20
        ? c.snippet.slice(0, 260)
        : `${c.title} — reportagem publicada por ${c.sourceName}.`,
    sourceName: c.sourceName,
    sourceUrl: c.sourceUrl,
    imageUrl: c.imageUrl,
    category: classifyNewsCategoryFallback(c.title, c.snippet),
    publishedAt: c.publishedAt,
    urlHash: hashUrl(c.sourceUrl),
  }));

  if (!ai) return fallbackMap;

  try {
    const promptPayload = candidates.map((c, idx) => ({
      index: idx,
      title: c.title,
      snippet: c.snippet,
      sourceName: c.sourceName,
    }));

    const response = await Promise.race([
      ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: `Analise os itens reais de notícias abaixo (obtidos exclusivamente de G1 e CNN Brasil).
Para cada item, crie um resumo objetivo e fiel em português (máximo 220 caracteres, SEM inventar datas, citações ou fatos fora do título/trecho fornecido) e classifique em EXATAMENTE UMA destas 9 categorias:
${NEWS_CATEGORIES.map((c) => `"${c}"`).join(', ')}.

Itens:
${JSON.stringify(promptPayload)}`,
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                index: { type: Type.INTEGER },
                summary: { type: Type.STRING },
                category: { type: Type.STRING },
              },
              required: ['index', 'summary', 'category'],
            },
          },
        },
      }),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 3200)),
    ]);

    if (!response) return fallbackMap;

    const parsed = JSON.parse((response.text ?? '[]').trim()) as Array<{
      index: number;
      summary: string;
      category: string;
    }>;

    const byIndex = new Map<number, { summary: string; category: string }>();
    for (const row of parsed) {
      if (typeof row.index === 'number') {
        const candidate = candidates[row.index];
        byIndex.set(row.index, {
          summary: String(row.summary || '').slice(0, 550),
          category: normalizeNewsCategory(
            String(row.category || ''),
            candidate ? `${candidate.title} ${candidate.snippet}` : ''
          ),
        });
      }
    }

    return candidates.map((c, idx) => {
      const enriched = byIndex.get(idx);
      return {
        title: c.title,
        summary:
          enriched && enriched.summary.length >= 12
            ? enriched.summary
            : fallbackMap[idx].summary,
        sourceName: c.sourceName,
        sourceUrl: c.sourceUrl,
        imageUrl: c.imageUrl,
        category: enriched?.category || fallbackMap[idx].category,
        publishedAt: c.publishedAt,
        urlHash: hashUrl(c.sourceUrl),
      };
    });
  } catch {
    return fallbackMap;
  }
}

export async function runNewsSyncPipeline(
  existingNews: ServerNewsItem[] = []
): Promise<{
  items: ServerNewsItem[];
  newCount: number;
  error?: string;
}> {
  const rssItems = await fetchRssCandidates();
  let groundedItems: RawArticleCandidate[] = [];
  if (rssItems.length < NEWS_MIN_RSS_BEFORE_GEMINI) {
    groundedItems = await Promise.race<RawArticleCandidate[]>([
      fetchGeminiGroundedNewsCandidates(),
      new Promise<RawArticleCandidate[]>((resolve) =>
        setTimeout(() => resolve([]), 2800)
      ),
    ]);
  }

  const combinedRaw = [...groundedItems, ...rssItems];
  if (combinedRaw.length === 0) {
    return {
      items: existingNews.slice(0, 10),
      newCount: 0,
      error:
        'Não foi possível obter novas matérias dos feeds do G1 e CNN Brasil neste momento.',
    };
  }

  // Deduplicate raw URLs before summarizing to save tokens, com no
  // máximo 6 matérias por fonte para o G1 não dominar a lista e a
  // CNN ter chance de aparecer quando tiver matéria fitness recente.
  const seenRawUrls = new Set<string>();
  const perSourceCount = new Map<string, number>();
  const uniqueRaw: RawArticleCandidate[] = [];
  for (const item of combinedRaw) {
    const h = hashUrl(item.sourceUrl);
    if (seenRawUrls.has(h)) continue;
    const sourceCount = perSourceCount.get(item.sourceName) ?? 0;
    if (sourceCount >= NEWS_MAX_PER_SOURCE) continue;
    seenRawUrls.add(h);
    perSourceCount.set(item.sourceName, sourceCount + 1);
    uniqueRaw.push(item);
    if (uniqueRaw.length >= 12) break;
  }

  const enriched = await summarizeAndCategorizeNews(uniqueRaw);
  const existingHashes = new Set(existingNews.map((n) => n.urlHash));
  const merged = deduplicateNewsItems(existingNews, enriched, 10);
  // Não deixa matéria antiga já em cache voltar para a lista.
  const maxAgeMs = NEWS_MAX_AGE_DAYS * 24 * 60 * 60 * 1000;
  const freshMerged = merged.filter(
    (item) => Date.now() - Date.parse(item.publishedAt) <= maxAgeMs
  );
  const newCount = freshMerged.filter((item) => !existingHashes.has(item.urlHash)).length;

  return { items: freshMerged, newCount };
}

export async function categorizeVideosWithAI(
  videos: Array<{ youtubeId: string; title: string; description: string }>,
  existingCategories: string[]
): Promise<{
  assignments: Record<string, string[]>;
  suggestedNewCategories: Array<{ name: string; slug: string; description: string }>;
  usedAI: boolean;
}> {
  const baseCategories =
    existingCategories.length > 0
      ? existingCategories
      : DEFAULT_CATEGORIES.map((c) => c.name);

  if (videos.length === 0) {
    return { assignments: {}, suggestedNewCategories: [], usedAI: false };
  }

  const ai = getGeminiClient();
  if (!ai) {
    // Deterministic keyword fallback only when GEMINI_API_KEY is missing
    const assignments: Record<string, string[]> = {};
    for (const v of videos) {
      const text = `${v.title} ${v.description}`.toLowerCase();
      const matched: string[] = [];
      if (/treino|muscula|supino|agachamento|exerc|hipertrofia|massa|emagrec|cardio/.test(text)) {
        matched.push('TREINAMENTO');
      }
      if (/dieta|nutri|macro|caloria|aliment|creatina|whey|suplement|cafe[ií]na/.test(text)) {
        matched.push('NUTRIÇÃO');
      }
      if (/marketing|instagram|youtube|redes|conte[uú]do|venda|neg[oó]cio|empreend|academia|consultoria/.test(text)) {
        matched.push('MARKETING');
      }
      if (matched.length === 0) matched.push('TREINAMENTO');
      assignments[v.youtubeId] = matched;
    }
    return { assignments, suggestedNewCategories: [], usedAI: false };
  }

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Classifique os vídeos abaixo da comunidade fitness NEXUSFIT nas categorias existentes.
Um mesmo vídeo pode pertencer a MAIS DE UMA categoria quando fizer sentido.
Caso identifique um assunto fitness/negócios recorrente que não esteja coberto pelas categorias existentes, você pode sugerir até 2 novas categorias curtas em CAIXA ALTA.

Categorias existentes:
${JSON.stringify(baseCategories)}

Vídeos:
${JSON.stringify(
  videos.map((v) => ({
    youtubeId: v.youtubeId,
    title: v.title,
    description: v.description.slice(0, 400),
  }))
)}`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            classifications: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  youtubeId: { type: Type.STRING },
                  categories: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                },
                required: ['youtubeId', 'categories'],
              },
            },
            newCategories: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  name: { type: Type.STRING },
                  description: { type: Type.STRING },
                },
                required: ['name', 'description'],
              },
            },
          },
          required: ['classifications', 'newCategories'],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim()) as {
      classifications?: Array<{ youtubeId: string; categories: string[] }>;
      newCategories?: Array<{ name: string; description: string }>;
    };

    const assignments: Record<string, string[]> = {};
    for (const item of parsed.classifications ?? []) {
      if (item.youtubeId && Array.isArray(item.categories)) {
        assignments[item.youtubeId] = item.categories
          .map((c) => String(c).trim().toUpperCase())
          .filter(Boolean)
          .slice(0, 5);
      }
    }

    const existingSet = new Set(baseCategories.map((c) => c.toUpperCase()));
    const suggestedNewCategories = (parsed.newCategories ?? [])
      .map((nc) => ({
        name: String(nc.name).trim().toUpperCase().slice(0, 75),
        slug: slugifyCategory(String(nc.name)),
        description: String(nc.description || '').trim().slice(0, 220),
      }))
      .filter((nc) => nc.name.length >= 3 && nc.slug.length >= 2 && !existingSet.has(nc.name))
      .slice(0, 2);

    return { assignments, suggestedNewCategories, usedAI: true };
  } catch {
    const assignments: Record<string, string[]> = {};
    for (const v of videos) {
      assignments[v.youtubeId] = ['TREINAMENTO'];
    }
    return { assignments, suggestedNewCategories: [], usedAI: false };
  }
}

export interface YoutubeFetchResult {
  configured: boolean;
  reason?: 'missing_api_key' | 'missing_channel_id' | 'api_error';
  message?: string;
  channelId?: string;
  channelTitle?: string;
  videos: ServerVideoItem[];
  suggestedCategories: Array<{ name: string; slug: string; description: string }>;
  fromCache: boolean;
}

interface YoutubeCacheEntry {
  expiresAt: number;
  result: YoutubeFetchResult;
}

const youtubeCache = new Map<string, YoutubeCacheEntry>();
const YOUTUBE_CACHE_TTL_MS = 30 * 60 * 1000; // 30 min quota guard

export async function fetchYoutubeChannelVideos(
  rawChannelInput: string,
  activeCategories: string[],
  forceRefresh = false
): Promise<YoutubeFetchResult> {
  const apiKey = process.env.YOUTUBE_API_KEY?.trim();
  if (!apiKey) {
    return {
      configured: false,
      reason: 'missing_api_key',
      message:
        'A variável YOUTUBE_API_KEY ainda não foi configurada no ambiente do servidor.',
      videos: [],
      suggestedCategories: [],
      fromCache: false,
    };
  }

  const parsedInput = extractYoutubeChannelInput(
    rawChannelInput || process.env.YOUTUBE_DEFAULT_CHANNEL_ID || ''
  );
  if (parsedInput.type === 'invalid') {
    return {
      configured: false,
      reason: 'missing_channel_id',
      message:
        'Nenhum canal do YouTube válido está configurado. Defina o ID do canal (UC...) ou @handle no Painel Administrativo.',
      videos: [],
      suggestedCategories: [],
      fromCache: false,
    };
  }

  const cacheKey = parsedInput.value.toLowerCase();
  const cached = youtubeCache.get(cacheKey);
  if (!forceRefresh && cached && Date.now() < cached.expiresAt) {
    return { ...cached.result, fromCache: true };
  }

  try {
    const channelParams = new URLSearchParams({
      part: 'snippet,contentDetails',
      key: apiKey,
    });
    if (parsedInput.type === 'channelId') {
      channelParams.set('id', parsedInput.value);
    } else {
      channelParams.set('forHandle', parsedInput.value);
    }

    const chResp = await fetch(
      `https://www.googleapis.com/youtube/v3/channels?${channelParams.toString()}`
    );
    const chJson = (await chResp.json()) as {
      items?: Array<{
        id: string;
        snippet?: { title?: string };
        contentDetails?: { relatedPlaylists?: { uploads?: string } };
      }>;
      error?: { message?: string };
    };

    if (!chResp.ok || !chJson.items || chJson.items.length === 0) {
      const rawErr = stripHtmlTags(chJson.error?.message || '');
      return {
        configured: true,
        reason: 'api_error',
        message:
          rawErr ||
          'Canal não encontrado na YouTube Data API v3. Verifique o ID ou @handle informado.',
        videos: [],
        suggestedCategories: [],
        fromCache: false,
      };
    }

    const channel = chJson.items[0];
    const resolvedChannelId = channel.id;
    const resolvedChannelTitle = channel.snippet?.title || 'Canal YouTube';
    const uploadsPlaylistId = channel.contentDetails?.relatedPlaylists?.uploads;

    if (!uploadsPlaylistId) {
      return {
        configured: true,
        reason: 'api_error',
        message: 'Não foi possível localizar a playlist de envios do canal.',
        channelId: resolvedChannelId,
        channelTitle: resolvedChannelTitle,
        videos: [],
        suggestedCategories: [],
        fromCache: false,
      };
    }

    const plParams = new URLSearchParams({
      part: 'snippet,contentDetails',
      playlistId: uploadsPlaylistId,
      maxResults: '5',
      key: apiKey,
    });

    const plResp = await fetch(
      `https://www.googleapis.com/youtube/v3/playlistItems?${plParams.toString()}`
    );
    const plJson = (await plResp.json()) as {
      items?: Array<{
        snippet?: {
          title?: string;
          description?: string;
          publishedAt?: string;
          channelTitle?: string;
          thumbnails?: {
            maxres?: { url?: string };
            high?: { url?: string };
            medium?: { url?: string };
            default?: { url?: string };
          };
          resourceId?: { videoId?: string };
        };
        contentDetails?: { videoId?: string; videoPublishedAt?: string };
      }>;
      error?: { message?: string };
    };

    if (!plResp.ok) {
      const cleanErr = stripHtmlTags(plJson.error?.message || '');
      const friendlyMsg =
        cleanErr.toLowerCase().includes('playlistid') ||
        cleanErr.toLowerCase().includes('cannot be found')
          ? `O canal "${resolvedChannelTitle}" ainda não possui vídeos públicos publicados ou a playlist de envios não está disponível.`
          : cleanErr || 'Falha ao consultar vídeos na YouTube Data API v3.';
      return {
        configured: true,
        reason: 'api_error',
        message: friendlyMsg,
        channelId: resolvedChannelId,
        channelTitle: resolvedChannelTitle,
        videos: [],
        suggestedCategories: [],
        fromCache: false,
      };
    }

    const rawVideos = (plJson.items ?? [])
      .map((item) => {
        const videoId =
          item.contentDetails?.videoId || item.snippet?.resourceId?.videoId || '';
        const title = item.snippet?.title || '';
        if (!videoId || !title || title === 'Private video' || title === 'Deleted video') {
          return null;
        }
        const thumbs = item.snippet?.thumbnails;
        const thumbnailUrl =
          thumbs?.maxres?.url ||
          thumbs?.high?.url ||
          thumbs?.medium?.url ||
          thumbs?.default?.url ||
          `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;

        const rawDesc = (item.snippet?.description || '').trim();
        const description =
          rawDesc.length > 260 ? `${rawDesc.slice(0, 257).trim()}...` : rawDesc;

        return {
          youtubeId: videoId,
          title: title.slice(0, 195),
          description: description || 'Assista ao conteúdo completo no YouTube.',
          thumbnailUrl,
          channelId: resolvedChannelId,
          channelTitle: item.snippet?.channelTitle || resolvedChannelTitle,
          publishedAt:
            item.contentDetails?.videoPublishedAt ||
            item.snippet?.publishedAt ||
            new Date().toISOString(),
          videoUrl: `https://www.youtube.com/watch?v=${videoId}`,
        };
      })
      .filter((v): v is NonNullable<typeof v> => v !== null)
      .slice(0, 5);

    const aiResult = await categorizeVideosWithAI(rawVideos, activeCategories);

    const categorizedVideos: ServerVideoItem[] = rawVideos.map((v) => ({
      ...v,
      categories: aiResult.assignments[v.youtubeId] ?? ['TREINAMENTO'],
      aiClassified: true,
      manualOverride: false,
    }));

    const finalResult: YoutubeFetchResult = {
      configured: true,
      channelId: resolvedChannelId,
      channelTitle: resolvedChannelTitle,
      videos: categorizedVideos,
      suggestedCategories: aiResult.suggestedNewCategories,
      fromCache: false,
    };

    youtubeCache.set(cacheKey, {
      expiresAt: Date.now() + YOUTUBE_CACHE_TTL_MS,
      result: finalResult,
    });

    return finalResult;
  } catch (err) {
    return {
      configured: true,
      reason: 'api_error',
      message: err instanceof Error ? err.message : 'Erro desconhecido ao acessar YouTube API.',
      videos: [],
      suggestedCategories: [],
      fromCache: false,
    };
  }
}
