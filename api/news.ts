import type { Request, Response } from 'express';
import { runNewsSyncPipeline, type ServerNewsItem } from '../server/integrations.js';
import { NEWS_REFRESH_INTERVAL_MS } from '../src/utils/nexusLogic.js';

let cachedNews: ServerNewsItem[] = [];
let lastNewsSyncAt: string | null = null;
let nextNewsSyncAt: string | null = null;

export default async function handler(_req: Request, res: Response) {
  try {
    const isStale =
      !lastNewsSyncAt ||
      Date.now() - Date.parse(lastNewsSyncAt) >= NEWS_REFRESH_INTERVAL_MS;

    if (cachedNews.length === 0 || isStale) {
      const result = await runNewsSyncPipeline(cachedNews);
      const nowIso = new Date().toISOString();
      lastNewsSyncAt = nowIso;
      nextNewsSyncAt = new Date(Date.now() + NEWS_REFRESH_INTERVAL_MS).toISOString();
      if (result.items.length > 0) {
        cachedNews = result.items;
      }
    }

    if (cachedNews.length > 0) {
      res.setHeader(
        'Cache-Control',
        'public, max-age=120, s-maxage=600, stale-while-revalidate=21600'
      );
    } else {
      res.setHeader('Cache-Control', 'no-store');
    }

    res.status(200).json({
      items: cachedNews,
      lastSyncedAt: lastNewsSyncAt,
      nextSyncAt: nextNewsSyncAt,
      history: [],
    });
  } catch (err) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({
      items: cachedNews,
      lastSyncedAt: lastNewsSyncAt,
      nextSyncAt: nextNewsSyncAt,
      error: err instanceof Error ? err.message : 'Erro ao atualizar notícias.',
      history: [],
    });
  }
}
