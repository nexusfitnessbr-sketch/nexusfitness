import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  parseBibleGatewayAtomXml,
  type ParsedVotd,
} from '../src/utils/nexusLogic.ts';

export interface VerseOfTheDayResponse {
  available: boolean;
  item: (ParsedVotd & { sourceName: string; fetchedAt: string }) | null;
  isStale: boolean;
  statusNote?: string;
}

const VOTD_CACHE_FILE = process.env.VERCEL
  ? path.join(os.tmpdir(), 'nexusfit-storage', 'votd-cache.json')
  : path.resolve(process.cwd(), 'storage', 'votd-cache.json');
const VOTD_URLS = [
  {
    url: 'https://www.biblegateway.com/votd/get/?format=atom&version=NVI-PT',
    translation: 'NVI-PT',
  },
  {
    url: 'https://www.biblegateway.com/votd/get/?format=atom',
    translation: 'NIV',
  },
];

interface CachedVotdState {
  dayKey: string;
  item: ParsedVotd & { sourceName: string; fetchedAt: string };
}

let memoryVotdCache: CachedVotdState | null = null;
let votdFetchInFlight: Promise<VerseOfTheDayResponse> | null = null;

function getSaoPauloDayKey(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

async function loadDiskCache(): Promise<CachedVotdState | null> {
  if (memoryVotdCache) return memoryVotdCache;
  try {
    const raw = await fs.readFile(VOTD_CACHE_FILE, 'utf-8');
    const parsed = JSON.parse(raw) as CachedVotdState;
    if (parsed?.dayKey && parsed?.item?.reference && parsed?.item?.text) {
      memoryVotdCache = parsed;
      return parsed;
    }
  } catch {
    // No disk cache yet
  }
  return null;
}

async function saveDiskCache(state: CachedVotdState): Promise<void> {
  memoryVotdCache = state;
  try {
    await fs.mkdir(path.dirname(VOTD_CACHE_FILE), { recursive: true });
    await fs.writeFile(VOTD_CACHE_FILE, JSON.stringify(state, null, 2), 'utf-8');
  } catch {
    // Non-fatal if cache write fails
  }
}

async function fetchFromBibleGateway(): Promise<
  (ParsedVotd & { sourceName: string; fetchedAt: string }) | null
> {
  for (const endpoint of VOTD_URLS) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4500);
      const resp = await fetch(endpoint.url, {
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; NEXUSFIT/1.0; +https://nexusfit.app)',
          Accept: 'application/atom+xml, application/xml, text/xml',
        },
      });
      clearTimeout(timer);

      if (!resp.ok) continue;
      const xml = await resp.text();
      const parsed = parseBibleGatewayAtomXml(xml, endpoint.translation);
      if (parsed && parsed.text && parsed.reference) {
        return {
          ...parsed,
          sourceName: 'Bible Gateway',
          fetchedAt: new Date().toISOString(),
        };
      }
    } catch {
      // Try next endpoint or fall back to cached verse
    }
  }
  return null;
}

export async function getDailyBibleVerse(
  forceRefresh = false
): Promise<VerseOfTheDayResponse> {
  const todayKey = getSaoPauloDayKey();
  const existing = await loadDiskCache();

  if (!forceRefresh && existing && existing.dayKey === todayKey) {
    return {
      available: true,
      item: existing.item,
      isStale: false,
    };
  }

  if (votdFetchInFlight) {
    return votdFetchInFlight;
  }

  votdFetchInFlight = (async () => {
    try {
      const liveItem = await fetchFromBibleGateway();
      if (liveItem) {
        await saveDiskCache({
          dayKey: todayKey,
          item: liveItem,
        });
        return {
          available: true,
          item: liveItem,
          isStale: false,
        };
      }

      if (existing) {
        return {
          available: true,
          item: existing.item,
          isStale: true,
          statusNote:
            'Fonte temporariamente indisponível. Exibindo a última passagem válida obtida do Bible Gateway.',
        };
      }

      return {
        available: false,
        item: null,
        isStale: true,
        statusNote:
          'Não foi possível conectar ao Bible Gateway neste momento. Tente novamente em instantes.',
      };
    } finally {
      votdFetchInFlight = null;
    }
  })();

  return votdFetchInFlight;
}
