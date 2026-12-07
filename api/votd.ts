import type { Request, Response } from 'express';
import { getDailyBibleVerse } from '../server/votd.js';

export default async function handler(req: Request, res: Response) {
  try {
    const refreshParam = req.query?.refresh;
    const force = refreshParam === '1' || refreshParam === 'true';
    const result = await getDailyBibleVerse(force);

    if (result.available && result.item && !result.isStale) {
      res.setHeader(
        'Cache-Control',
        'public, max-age=300, s-maxage=1800, stale-while-revalidate=21600'
      );
    } else {
      res.setHeader('Cache-Control', 'no-store');
    }

    res.status(200).json(result);
  } catch (err) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({
      available: false,
      item: null,
      isStale: true,
      statusNote:
        err instanceof Error
          ? `Não foi possível carregar o versículo do dia: ${err.message}`
          : 'Não foi possível carregar o versículo do dia neste momento.',
    });
  }
}
