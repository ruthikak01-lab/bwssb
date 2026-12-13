import express from 'express';
import cookieParser from 'cookie-parser';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { apiRouter } from './api.js';

const clientDist = join(dirname(fileURLToPath(import.meta.url)), '../../client/dist');

export function createApp(pool, realtime) {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use('/api', apiRouter(pool, realtime));
  app.use('/api', (_req, _res, next) => next(Object.assign(new Error('Not found'), { status: 404 })));

  // Serve the built React app in production.
  if (existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get(/^(?!\/api).*/, (_req, res) => res.sendFile(join(clientDist, 'index.html')));
  }

  app.use((err, _req, res, _next) => {
    const status = err.status || 500;
    if (status >= 500) console.error(err);
    res.status(status).json({ error: status >= 500 ? 'Server error' : err.message });
  });
  return app;
}
