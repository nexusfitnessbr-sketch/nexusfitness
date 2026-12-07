import type { Request, Response } from 'express';
import { fetchYoutubeChannelVideos } from '../../server/integrations.js';

export default async function handler(req: Request, res: Response) {
  try {
    const channelIdParam =
      typeof req.query?.channelId === 'string' ? req.query.channelId.trim() : '';
    const categoriesParam =
      typeof req.query?.categories === 'string'
        ? req.query.categories
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : [];

    const result = await fetchYoutubeChannelVideos(channelIdParam, categoriesParam, false);
    if (result.configured && result.videos.length > 0) {
      res.setHeader(
        'Cache-Control',
        'public, max-age=120, s-maxage=600, stale-while-revalidate=1800'
      );
    } else {
      res.setHeader('Cache-Control', 'no-store');
    }
    res.status(200).json(result);
  } catch (err) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({
      configured: false,
      reason: 'api_error',
      message:
        err instanceof Error
          ? err.message
          : 'Erro ao consultar vídeos do YouTube no servidor.',
      videos: [],
      suggestedCategories: [],
      fromCache: false,
    });
  }
}
