import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import {
  ADMIN_BOOTSTRAP_EMAIL,
  NEWS_REFRESH_INTERVAL_MS,
} from '../src/utils/nexusLogic.ts';
import {
  categorizeVideosWithAI,
  fetchYoutubeChannelVideos,
  runNewsSyncPipeline,
  type ServerNewsItem,
  type ServerSyncRecord,
} from './integrations.ts';
import {
  deleteOfficialPostMedia,
  getStorageDiagnostics,
  readLocalCommunityMedia,
  uploadOfficialPostImages,
} from './storage.ts';
import { getDailyBibleVerse } from './votd.ts';

interface FirebaseAppletConfig {
  projectId: string;
  firestoreDatabaseId?: string;
}

function loadFirebaseConfig(): FirebaseAppletConfig | null {
  const currentDir = path.dirname(fileURLToPath(import.meta.url));
  const candidates = [
    path.resolve(currentDir, '..', 'firebase-applet-config.json'),
    path.resolve(process.cwd(), 'firebase-applet-config.json'),
  ];

  for (const candidate of candidates) {
    try {
      const raw = fs.readFileSync(candidate, 'utf-8');
      const parsed = JSON.parse(raw) as FirebaseAppletConfig;
      if (parsed.projectId && parsed.projectId !== 'remixed-project-id') {
        return parsed;
      }
    } catch {
      // Try next path
    }
  }

  const envProjectId = process.env.FIREBASE_PROJECT_ID?.trim();
  if (envProjectId) {
    return {
      projectId: envProjectId,
      firestoreDatabaseId: process.env.FIREBASE_DATABASE_ID?.trim() || '(default)',
    };
  }

  return null;
}

const fbConfig = loadFirebaseConfig();

// firebase-admin NÃO é importado no topo do arquivo de propósito:
// ele depende de jwks-rsa, que faz require() de um módulo ESM (jose),
// e isso derruba a função no Node do Vercel com ERR_REQUIRE_ESM
// antes mesmo de qualquer rota responder. Ele só é carregado sob
// demanda, dentro de requireAdmin(), e as rotas públicas (news, votd,
// vídeos, health) nunca o carregam.
let firebaseAdminReady = false;
let firebaseAdminFailed = false;

async function ensureFirebaseAdmin(): Promise<boolean> {
  if (!fbConfig) return false;
  if (firebaseAdminReady) return true;
  if (firebaseAdminFailed) return false;
  try {
    const adminApp = await import('firebase-admin/app');
    if (!adminApp.getApps().length) {
      adminApp.initializeApp({ projectId: fbConfig.projectId });
    }
    firebaseAdminReady = true;
    return true;
  } catch (err) {
    console.error('Firebase Admin não inicializou no servidor:', err);
    firebaseAdminFailed = true;
    return false;
  }
}

export interface AuthedRequest extends Request {
  adminUser?: {
    uid: string;
    email: string;
  };
}

async function isCallerAdminInFirestore(uid: string, idToken: string): Promise<boolean> {
  if (!fbConfig) return false;
  const dbId = fbConfig.firestoreDatabaseId || '(default)';
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    fbConfig.projectId
  )}/databases/${encodeURIComponent(dbId)}/documents/admins/${encodeURIComponent(uid)}`;
  try {
    const resp = await fetch(url, {
      headers: { Authorization: `Bearer ${idToken}` },
    });
    return resp.ok;
  } catch {
    return false;
  }
}

async function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  if (!fbConfig) {
    res.status(503).json({ error: 'Firebase não configurado no servidor.' });
    return;
  }
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    res.status(401).json({ error: 'Token de autenticação ausente.' });
    return;
  }

  try {
    const adminReady = await ensureFirebaseAdmin();
    if (!adminReady) {
      res.status(503).json({ error: 'Firebase não configurado no servidor.' });
      return;
    }
    const { getAuth } = await import('firebase-admin/auth');
    const decoded = await getAuth().verifyIdToken(token);
    if (!decoded.email_verified || !decoded.email) {
      res.status(403).json({ error: 'Conta sem e-mail verificado.' });
      return;
    }
    const isBootstrap = decoded.email.toLowerCase() === ADMIN_BOOTSTRAP_EMAIL;
    const isListedAdmin = isBootstrap || (await isCallerAdminInFirestore(decoded.uid, token));
    if (!isListedAdmin) {
      res.status(403).json({ error: 'Acesso restrito a administradores da NEXUSFIT.' });
      return;
    }
    req.adminUser = { uid: decoded.uid, email: decoded.email };
    next();
  } catch {
    res.status(401).json({ error: 'Sessão inválida ou expirada.' });
  }
}

// --- Server-side News State & Scheduler ---
let cachedNews: ServerNewsItem[] = [];
let lastNewsSyncAt: string | null = null;
let nextNewsSyncAt: string | null = null;
let newsSyncInFlight: Promise<void> | null = null;
const serverSyncHistory: ServerSyncRecord[] = [];
let schedulerStarted = false;

function pushSyncRecord(record: ServerSyncRecord) {
  serverSyncHistory.unshift(record);
  if (serverSyncHistory.length > 30) {
    serverSyncHistory.length = 30;
  }
}

export async function executeNewsRefresh(reason: 'scheduled' | 'manual' | 'startup') {
  if (newsSyncInFlight) {
    await newsSyncInFlight;
    return;
  }

  newsSyncInFlight = (async () => {
    try {
      const result = await runNewsSyncPipeline(cachedNews);
      const nowIso = new Date().toISOString();
      lastNewsSyncAt = nowIso;
      nextNewsSyncAt = new Date(Date.now() + NEWS_REFRESH_INTERVAL_MS).toISOString();

      if (result.items.length > 0) {
        cachedNews = result.items;
      }

      if (result.error && result.items.length === 0) {
        pushSyncRecord({
          type: 'news',
          status: 'error',
          message: `[${reason}] ${result.error}`,
          itemCount: 0,
          createdAt: nowIso,
        });
      } else {
        pushSyncRecord({
          type: 'news',
          status: 'success',
          message: `[${reason}] NEXUS NEWS atualizado com ${result.items.length} matérias (${result.newCount} novas) de G1 e CNN Brasil.`,
          itemCount: result.items.length,
          createdAt: nowIso,
        });
      }
    } catch (err) {
      const nowIso = new Date().toISOString();
      pushSyncRecord({
        type: 'news',
        status: 'error',
        message:
          err instanceof Error
            ? `[${reason}] Erro na atualização de notícias: ${err.message}`
            : `[${reason}] Erro desconhecido na atualização de notícias.`,
        itemCount: cachedNews.length,
        createdAt: nowIso,
      });
    } finally {
      newsSyncInFlight = null;
    }
  })();

  await newsSyncInFlight;
}

export function startNewsScheduler() {
  if (schedulerStarted) return;
  schedulerStarted = true;
  nextNewsSyncAt = new Date(Date.now() + NEWS_REFRESH_INTERVAL_MS).toISOString();
  setInterval(() => {
    void executeNewsRefresh('scheduled');
  }, NEWS_REFRESH_INTERVAL_MS);

  setTimeout(() => {
    void executeNewsRefresh('startup');
  }, 500);
}

export function createApiRouter(): express.Router {
  const router = express.Router();

  router.get('/health', (_req, res) => {
    const geminiKey = process.env.GEMINI_API_KEY?.trim();
    const youtubeKey = process.env.YOUTUBE_API_KEY?.trim();
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      integrations: {
        geminiConfigured: Boolean(geminiKey && geminiKey !== 'MY_GEMINI_API_KEY'),
        youtubeConfigured: Boolean(youtubeKey),
        defaultYoutubeChannelId: process.env.YOUTUBE_DEFAULT_CHANNEL_ID?.trim() || '',
      },
      storage: getStorageDiagnostics(),
      news: {
        count: cachedNews.length,
        lastSyncedAt: lastNewsSyncAt,
        nextSyncAt: nextNewsSyncAt,
      },
    });
  });

  router.get('/votd', async (req, res) => {
    const force = req.query.refresh === '1' || req.query.refresh === 'true';
    const result = await getDailyBibleVerse(force);
    if (result.available && result.item && !result.isStale) {
      res.setHeader(
        'Cache-Control',
        'public, max-age=300, s-maxage=1800, stale-while-revalidate=21600'
      );
    } else {
      res.setHeader('Cache-Control', 'no-store');
    }
    res.json(result);
  });

  router.get('/community-media/:postId/:fileName', async (req, res) => {
    const media = await readLocalCommunityMedia(
      String(req.params.postId || ''),
      String(req.params.fileName || '')
    );
    if (!media) {
      res.status(404).json({ error: 'Imagem não encontrada.' });
      return;
    }
    res.setHeader('Content-Type', media.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.send(media.buffer);
  });

  router.get('/news', async (_req, res) => {
    const isStale =
      !lastNewsSyncAt ||
      Date.now() - Date.parse(lastNewsSyncAt) >= NEWS_REFRESH_INTERVAL_MS;

    if (cachedNews.length === 0 || isStale) {
      await executeNewsRefresh(cachedNews.length === 0 ? 'startup' : 'scheduled');
    }

    if (cachedNews.length > 0) {
      res.setHeader(
        'Cache-Control',
        'public, max-age=120, s-maxage=600, stale-while-revalidate=21600'
      );
    } else {
      res.setHeader('Cache-Control', 'no-store');
    }

    res.json({
      items: cachedNews,
      lastSyncedAt: lastNewsSyncAt,
      nextSyncAt: nextNewsSyncAt,
      history: serverSyncHistory.slice(0, 10),
    });
  });

  router.post('/admin/news/sync', requireAdmin, async (_req: AuthedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    await executeNewsRefresh('manual');
    res.json({
      ok: true,
      items: cachedNews,
      lastSyncedAt: lastNewsSyncAt,
      nextSyncAt: nextNewsSyncAt,
      latestLog: serverSyncHistory[0] ?? null,
    });
  });

  router.get('/youtube/videos', async (req, res) => {
    const channelIdParam =
      typeof req.query.channelId === 'string' ? req.query.channelId.trim() : '';
    const categoriesParam =
      typeof req.query.categories === 'string'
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
    res.json(result);
  });

  const syncYoutubeSchema = z.object({
    channelId: z.string().trim().max(120),
    categories: z.array(z.string().trim().max(80)).max(30).optional().default([]),
    forceRefresh: z.boolean().optional().default(true),
  });

  router.post('/admin/youtube/sync', requireAdmin, async (req: AuthedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const parsed = syncYoutubeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Parâmetros inválidos para sincronização do YouTube.' });
      return;
    }

    const result = await fetchYoutubeChannelVideos(
      parsed.data.channelId,
      parsed.data.categories,
      parsed.data.forceRefresh
    );

    pushSyncRecord({
      type: 'youtube',
      status: result.reason === 'api_error' || !result.configured ? 'error' : 'success',
      message:
        result.message ||
        `Sincronizados ${result.videos.length} vídeos de ${result.channelTitle || parsed.data.channelId}.`,
      itemCount: result.videos.length,
      createdAt: new Date().toISOString(),
    });

    res.json(result);
  });

  const recategorizeSchema = z.object({
    videos: z
      .array(
        z.object({
          youtubeId: z.string().min(1).max(32),
          title: z.string().min(1).max(200),
          description: z.string().max(1200),
        })
      )
      .max(25),
    categories: z.array(z.string().min(2).max(80)).max(30),
  });

  router.post('/admin/ai/recategorize', requireAdmin, async (req: AuthedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const parsed = recategorizeSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Dados inválidos para recategorização com IA.' });
      return;
    }

    const aiResult = await categorizeVideosWithAI(
      parsed.data.videos,
      parsed.data.categories
    );

    pushSyncRecord({
      type: 'ai',
      status: 'success',
      message: `Classificação automática executada para ${parsed.data.videos.length} vídeos (${aiResult.suggestedNewCategories.length} novas categorias sugeridas).`,
      itemCount: parsed.data.videos.length,
      createdAt: new Date().toISOString(),
    });

    res.json(aiResult);
  });

  const uploadMediaSchema = z.object({
    postId: z.string().regex(/^[a-zA-Z0-9_-]{3,80}$/),
    files: z
      .array(
        z.object({
          fileName: z.string().min(1).max(160),
          base64Data: z.string().min(16).max(8_000_000),
        })
      )
      .min(1)
      .max(6),
  });

  router.post(
    '/admin/official-posts/upload',
    requireAdmin,
    async (req: AuthedRequest, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const parsed = uploadMediaSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({
          error:
            'Arquivos inválidos para envio. Verifique formato (JPEG/PNG/WebP/GIF) e tamanho (máx. 5 MB).',
        });
        return;
      }

      try {
        const uploaded = await uploadOfficialPostImages(
          parsed.data.postId,
          parsed.data.files
        );
        res.json({
          ok: true,
          bucket: getStorageDiagnostics().bucket,
          driver: getStorageDiagnostics().driver,
          uploaded,
        });
      } catch (err) {
        res.status(400).json({
          error:
            err instanceof Error
              ? err.message
              : 'Erro ao armazenar fotografias do Canal Oficial.',
        });
      }
    }
  );

  const deleteMediaSchema = z.object({
    storagePaths: z.array(z.string().min(3).max(200)).max(12),
  });

  router.post(
    '/admin/official-posts/delete-media',
    requireAdmin,
    async (req: AuthedRequest, res) => {
      res.setHeader('Cache-Control', 'no-store');
      const parsed = deleteMediaSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Lista de arquivos inválida.' });
        return;
      }
      const result = await deleteOfficialPostMedia(parsed.data.storagePaths);
      res.json({ ok: true, deletedCount: result.deletedCount });
    }
  );

  router.get('/admin/storage-status', requireAdmin, (_req: AuthedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(getStorageDiagnostics());
  });

  router.get('/admin/server-status', requireAdmin, (_req: AuthedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const geminiKey = process.env.GEMINI_API_KEY?.trim();
    const youtubeKey = process.env.YOUTUBE_API_KEY?.trim();
    res.json({
      geminiConfigured: Boolean(geminiKey && geminiKey !== 'MY_GEMINI_API_KEY'),
      youtubeConfigured: Boolean(youtubeKey),
      defaultYoutubeChannelId: process.env.YOUTUBE_DEFAULT_CHANNEL_ID?.trim() || '',
      storage: getStorageDiagnostics(),
      lastNewsSyncAt,
      nextNewsSyncAt,
      history: serverSyncHistory,
    });
  });

  return router;
}

export function createNexusApiApp(): express.Express {
  const app = express();
  app.use(express.json({ limit: '25mb' }));
  app.use('/api', createApiRouter());
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error('Erro na API NexusFit:', err);
    if (!res.headersSent) {
      res.status(500).json({ error: 'Erro interno no servidor.' });
    }
  });
  return app;
}
