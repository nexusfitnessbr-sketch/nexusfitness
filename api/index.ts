import express, { type NextFunction, type Request, type Response } from 'express';
import { createApiRouter } from '../server/app.ts';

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

// Erros dentro das rotas viram JSON 500 em vez de derrubar a função
// serverless inteira no Vercel (FUNCTION_INVOCATION_FAILED).
app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error('Erro na API NexusFit:', err);
  if (!res.headersSent) {
    res.status(500).json({ error: 'Erro interno no servidor.' });
  }
});

export default app;
