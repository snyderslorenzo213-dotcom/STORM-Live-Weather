import express from 'express';
import cookieParser from 'cookie-parser';
import { initDb } from './db.js';
import { csrfGuard } from './auth.js';
import { errorHandler } from './errors.js';
import authRoutes from './routes/auth.js';
import preferenceRoutes from './routes/preferences.js';
import providerRoutes from './routes/providers.js';
import conversationRoutes from './routes/conversations.js';
import chatRoutes from './routes/chat.js';
import memoryRoutes from './routes/memories.js';
import fileRoutes from './routes/files.js';
import researchRoutes from './routes/research.js';
import pluginRoutes from './routes/plugins.js';
import mcpRoutes from './routes/mcp.js';
import actionRoutes from './routes/actions.js';
import localRoutes from './routes/local.js';
import voiceRoutes from './routes/voice.js';
import accountRoutes from './routes/account.js';
import systemRoutes from './routes/system.js';

const app = express();
const PORT = Number(process.env.PORT || 4000);

app.set('trust proxy', 1);
app.disable('x-powered-by');
app.use(express.json({ limit: '2mb' }));
app.use(cookieParser());
app.use((req, res, next) => {
  res.setHeader('x-content-type-options', 'nosniff');
  res.setHeader('referrer-policy', 'no-referrer');
  res.setHeader('permissions-policy', 'microphone=(self), camera=(), geolocation=()');
  next();
});

// The preview is a single origin (Vite proxies /api), but allow the dev origins
// explicitly so a split-origin run still works with credentials.
const allowedOrigin = (origin) => {
  if (!origin) return false;
  if (/^https?:\/\/(localhost|127\.0\.0\.1):3000$/.test(origin)) return true;
  const suffix = process.env.BASE44_PUBLIC_HOST_SUFFIX;
  return !!suffix && origin.endsWith(`-${suffix}`);
};
app.use((req, res, next) => {
  const origin = req.get('origin');
  if (origin && allowedOrigin(origin)) {
    res.setHeader('access-control-allow-origin', origin);
    res.setHeader('access-control-allow-credentials', 'true');
    res.setHeader('vary', 'origin');
    res.setHeader('access-control-allow-methods', 'GET,POST,PATCH,PUT,DELETE,OPTIONS');
    res.setHeader('access-control-allow-headers', 'content-type,x-eva-client');
  }
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});

app.use('/api', csrfGuard);
app.use('/api/system', systemRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/preferences', preferenceRoutes);
app.use('/api/providers', providerRoutes);
app.use('/api/conversations', conversationRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/memories', memoryRoutes);
app.use('/api/files', fileRoutes);
app.use('/api/research', researchRoutes);
app.use('/api/plugins', pluginRoutes);
app.use('/api/mcp', mcpRoutes);
app.use('/api/actions', actionRoutes);
app.use('/api/local', localRoutes);
app.use('/api/voice', voiceRoutes);
app.use('/api/account', accountRoutes);

app.use('/api', (_req, res) => res.status(404).json({ error: { code: 'not_found', message: 'Unknown endpoint.' } }));
app.use(errorHandler);

async function start() {
  await initDb();
  app.listen(PORT, '0.0.0.0', () => {
    console.log(`[eva] API listening on http://0.0.0.0:${PORT}`);
  });
}

start().catch((err) => {
  console.error('[eva] failed to start', err);
  process.exit(1);
});

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    console.log(`[eva] ${signal} received, shutting down`);
    process.exit(0);
  });
}
