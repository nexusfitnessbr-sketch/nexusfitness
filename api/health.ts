import type { Request, Response } from 'express';
import { getStorageDiagnostics } from '../server/storage.js';

export default function handler(_req: Request, res: Response) {
  const geminiKey = process.env.GEMINI_API_KEY?.trim();
  const youtubeKey = process.env.YOUTUBE_API_KEY?.trim();
  res.setHeader('Cache-Control', 'no-store');
  res.status(200).json({
    ok: true,
    platform: process.env.VERCEL ? 'vercel' : 'node',
    integrations: {
      geminiConfigured: Boolean(geminiKey && geminiKey !== 'MY_GEMINI_API_KEY'),
      youtubeConfigured: Boolean(youtubeKey),
      defaultYoutubeChannelId: process.env.YOUTUBE_DEFAULT_CHANNEL_ID?.trim() || '',
    },
    storage: getStorageDiagnostics(),
  });
}
