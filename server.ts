import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { createNexusApiApp, startNewsScheduler } from './server/app.ts';

async function startServer() {
  const app = createNexusApiApp();

  // Start automated 6-hour news refresh scheduler (long-running Node server)
  startNewsScheduler();

  // Vite dev middleware or static production build
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const PORT = Number(process.env.PORT || 3000);
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`NEXUSFIT server running on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
