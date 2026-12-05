import express, { type Request, type Response } from 'express';
import { createApiRouter } from '../server/app.js';

const app = express();
app.use(express.json({ limit: '25mb' }));

// Normalize Vercel rewrite (/api/index?__path=...) back to Express sub-path
app.use((req: Request, _res: Response, next) => {
  const rawPath = req.query.__path;
  if (typeof rawPath === 'string') {
    const cleanSub = rawPath.replace(/^\/+/, '');
    const parsed = new URL(req.url, 'https://vercel.local');
    parsed.searchParams.delete('__path');
    const qs = parsed.searchParams.toString();
    req.url = `/api/${cleanSub}${qs ? `?${qs}` : ''}`;
  }
  next();
});

const apiRouter = createApiRouter();
app.use('/api', apiRouter);
app.use('/', apiRouter);

export default app;
