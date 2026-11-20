import express from 'express';
import http from 'node:http';
import path from 'node:path';
import type net from 'node:net';
import { createServer as createViteServer } from 'vite';
import {
  initGoBackendBridge,
  proxyToGoBackend,
  proxyWebSocketUpgrade,
  stopGoServer,
} from './server/supabaseBridge.ts';

const PORT = 3000;

async function startServer() {
  const app = express();

  // Preserve raw body for transparent proxying (JSON, multipart, etc.) to Go backend
  app.use(
    '/api',
    express.raw({ type: '*/*', limit: '12mb' }),
    (req, _res, next) => {
      if (Buffer.isBuffer(req.body)) {
        (req as any).rawBody = req.body;
      }
      next();
    },
    proxyToGoBackend
  );

  // Start the compiled Go backend on port 4080
  await initGoBackendBridge().catch((err) => {
    console.error('[Go Bridge Init Error]:', err);
  });

  // Frontend serving (Vite dev middleware in dev, dist/ static bundle in prod)
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const server = http.createServer(app);

  // Forward /api/ws WebSocket connections directly to Go WebSocket Hub (port 4080)
  server.on('upgrade', (req, socket, head) => {
    if (req.url && req.url.startsWith('/api/ws')) {
      proxyWebSocketUpgrade(req, socket as net.Socket, head);
    }
  });

  process.on('SIGTERM', () => {
    stopGoServer();
    process.exit(0);
  });
  process.on('SIGINT', () => {
    stopGoServer();
    process.exit(0);
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`BIS Platform Gateway running on http://localhost:${PORT} (API & WS -> Go :4080)`);
  });
}

startServer();
