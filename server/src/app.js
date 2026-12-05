// A app Express (rotas + middlewares + handler de erros), SEM arrancar nada.
// O arranque (listen, backups) vive em index.js — assim os testes automáticos
// (test/) e o modo demo carregam a app sem disparar agendadores.
import express from 'express';
import cors from 'cors';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import config from './config.js';
import { pool } from './db.js';
import { notifyError } from './lib/notify.js';
import { getAmbiente } from './lib/ambiente.js';

import authRoutes from './routes/auth.js';
import worksRoutes from './routes/works.js';
import returnsRoutes from './routes/returns.js';
import attachmentsRoutes from './routes/attachments.js';
import teamsRoutes from './routes/teams.js';
import departmentsRoutes from './routes/departments.js';
import catalogsRoutes from './routes/catalogs.js';
import geocodeRoutes from './routes/geocode.js';
import countriesRoutes from './routes/countries.js';
import deliveriesRoutes from './routes/deliveries.js';
import billingRoutes from './routes/billing.js';
import exportRoutes from './routes/export.js';
import statsRoutes from './routes/stats.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const app = express();

// Atrás do proxy do Render: req.ip passa a ser o IP real do cliente
// (necessário para o rate-limit do login).
app.set('trust proxy', 1);

// CORS só é necessário se o frontend correr noutra origem (dev: Vite :5173).
// Em produção servimos o build na mesma origem, por isso é inofensivo.
app.use(cors({ origin: config.clientOrigin, credentials: true }));
app.use(express.json({ limit: '2mb' }));

// Healthcheck (deploy probes + keep-alive). Verifica a BD de verdade:
// se ela estiver em baixo, devolve 503 (o keep-alive falha e dá sinal).
app.get('/api/health', async (_req, res) => {
  try {
    await Promise.race([
      pool.query('SELECT 1'),
      new Promise((_, rej) => setTimeout(() => rej(new Error('timeout a contactar a BD')), 4000)),
    ]);
    res.json({ ok: true, service: config.appName, db: true, ts: Date.now() });
  } catch (err) {
    notifyError('health/BD', err);
    res.status(503).json({ ok: false, error: 'Base de dados indisponível' });
  }
});

// Público (sem login): ambiente e marca — o ecrã de login mostra a faixa
// "AMBIENTE DE TESTES" antes de haver sessão.
app.get('/api/ambiente', async (_req, res) => {
  res.json({ ambiente: await getAmbiente().catch(() => 'desconhecido'), brand: config.brand });
});

// Rotas da API.
app.use('/api/auth', authRoutes);
// Anexos primeiro: o download tokenizado (?t=) não leva header Authorization,
// e o requireAuth global do router de works barrava-o antes de lá chegar.
app.use('/api/works', attachmentsRoutes);   // /api/works/:id/attachments
app.use('/api/works', worksRoutes);
app.use('/api/works', returnsRoutes);   // POST /api/works/:id/returns
app.use('/api/teams', teamsRoutes);
app.use('/api/departments', departmentsRoutes);
app.use('/api', catalogsRoutes);   // /api/work-types, /api/cdts
app.use('/api/geocode', geocodeRoutes);
app.use('/api/countries', countriesRoutes);
app.use('/api/deliveries', deliveriesRoutes);
app.use('/api/billing', billingRoutes);
app.use('/api/export', exportRoutes);
app.use('/api/stats', statsRoutes);

// 404 JSON para rotas /api inexistentes.
app.use('/api', (req, res) => res.status(404).json({ error: 'Não encontrado' }));

// ─── Serviço único: servir o build do React (client/dist) ────────────────
// Estrutura: server/src/index.js -> ../../client/dist
const clientDist = join(__dirname, '..', '..', 'client', 'dist');
if (existsSync(clientDist)) {
  // Assets do Vite têm hash no nome -> cache imutável de 1 ano (repetir visita
  // não volta a descarregar o bundle). O resto (index.html, manifest) fica sem cache.
  app.use('/assets', express.static(join(clientDist, 'assets'), { immutable: true, maxAge: '365d' }));
  // O service worker, o HTML e o manifest NUNCA em cache — senão o browser
  // (Brave em especial) serve uma versão antiga e não deteta a nova. Só os
  // /assets (com hash no nome) é que são imutáveis.
  const noCache = 'no-cache, no-store, must-revalidate';
  app.use(express.static(clientDist, {
    setHeaders: (res, filePath) => {
      if (/(\.html|sw\.js|registerSW\.js|\.webmanifest)$/.test(filePath)) {
        res.setHeader('Cache-Control', noCache);
      }
    },
  }));
  // Fallback SPA: qualquer GET não-API devolve o index.html (React Router trata).
  app.get('*', (_req, res) => {
    res.setHeader('Cache-Control', noCache);
    res.sendFile(join(clientDist, 'index.html'));
  });
  console.log(`[${config.appName}] a servir frontend de`, clientDist);
} else {
  console.log(`[${config.appName}] client/dist não existe — modo só-API (usa o Vite dev)`);
}

// Handler de erros central — loga e alerta o Telegram (com throttle).
app.use((err, req, res, _next) => {
  console.error('[error]', err);
  notifyError(`API ${req.method} ${req.path}`, err);
  res.status(500).json({ error: 'Erro interno do servidor' });
});

export default app;
