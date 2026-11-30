import express from 'express';
import os from 'node:os';
import { many, one } from '../db.js';
import { asyncRoute } from '../errors.js';
import { requireUser } from '../auth.js';
import { getPreferences } from '../lib/prefs.js';
import { listProviders, resolveRoute } from '../ai/router.js';
import { localRuntimeStatus } from '../ai/ollama.js';

const router = express.Router();
const VERSION = '1.0.0';

router.get(
  '/health',
  asyncRoute(async (_req, res) => {
    try {
      await one('select 1 as ok');
      res.json({ ok: true, db: 'ok', version: VERSION, uptime: Math.round(process.uptime()) });
    } catch (err) {
      res.status(503).json({ ok: false, db: 'unavailable', error: err.message });
    }
  }),
);

router.get('/meta', (_req, res) => {
  res.json({
    name: 'EVA',
    version: VERSION,
    description: 'Personal AI companion — cloud and local intelligence, memory, voice, vision, research and tools.',
  });
});

router.get(
  '/status',
  requireUser,
  asyncRoute(async (req, res) => {
    const [prefs, providers, memoryCount, conversationCount, fileCount, pluginCount, mcpCount, pendingActions] = await Promise.all([
      getPreferences(req.user.id),
      listProviders(req.user.id),
      one('select count(*)::int as n from memories where user_id = $1', [req.user.id]),
      one('select count(*)::int as n from conversations where user_id = $1', [req.user.id]),
      one('select count(*)::int as n from files where user_id = $1', [req.user.id]),
      one('select count(*)::int as n from plugins where user_id = $1 and enabled', [req.user.id]),
      one('select count(*)::int as n from mcp_servers where user_id = $1', [req.user.id]),
      one(`select count(*)::int as n from actions where user_id = $1 and status = 'pending'`, [req.user.id]),
    ]);

    let chatRoute = null;
    try {
      const [primary] = await resolveRoute(req.user.id, 'chat');
      chatRoute = { provider: primary.provider.label, kind: primary.provider.kind, model: primary.model };
    } catch {
      chatRoute = null;
    }

    const localProvider = providers.find((p) => p.kind === 'ollama');
    let local = { configured: !!localProvider, online: false, version: null };
    if (localProvider) {
      const runtime = await localRuntimeStatus(localProvider);
      local = { configured: true, ...runtime };
    }

    const integrations = await many('select kind, enabled from integrations where user_id = $1', [req.user.id]);
    const searchReady = integrations.some((i) => ['brave', 'tavily'].includes(i.kind) && i.enabled);

    res.json({
      version: VERSION,
      ready: !!chatRoute,
      chatRoute,
      providerCount: providers.length,
      local,
      searchReady,
      memory: { enabled: prefs.memoryEnabled, paused: prefs.memoryPaused, count: memoryCount.n },
      counts: {
        conversations: conversationCount.n,
        files: fileCount.n,
        plugins: pluginCount.n,
        mcpServers: mcpCount.n,
        pendingActions: pendingActions.n,
      },
      personalityMode: prefs.personalityMode,
      evaName: prefs.evaName,
      host: { memoryFreeBytes: os.freemem(), memoryTotalBytes: os.totalmem(), platform: process.platform },
    });
  }),
);

/** Honest feature status, surfaced in Settings → Capabilities. */
router.get(
  '/capabilities',
  requireUser,
  asyncRoute(async (req, res) => {
    const providers = await listProviders(req.user.id);
    const hasProvider = providers.length > 0;
    const localProvider = providers.find((p) => p.kind === 'ollama');
    const localRuntime = localProvider ? await localRuntimeStatus(localProvider) : { online: false };
    const integrations = await many('select kind, enabled from integrations where user_id = $1', [req.user.id]);
    const has = (kind) => integrations.some((i) => i.kind === kind && i.enabled);

    const features = [
      { id: 'chat', label: 'Conversational intelligence', status: hasProvider ? 'ready' : 'needs_provider', detail: hasProvider ? 'Streaming through your configured provider.' : 'Add an AI provider in Settings → Providers.' },
      { id: 'router', label: 'Task routing & fallback', status: hasProvider ? 'ready' : 'needs_provider', detail: 'Reasoning, chat, vision, coding, translation, summarisation and research routes.' },
      { id: 'memory', label: 'Long-term memory', status: 'ready', detail: 'Stored in your private database; pause or delete any time.' },
      { id: 'voice_browser', label: 'Voice (browser engine)', status: 'ready', detail: 'Speech recognition and speech synthesis via the browser. Chrome/Edge give the best results.' },
      { id: 'voice_whisper', label: 'Whisper speech recognition', status: has('whisper') ? 'ready' : 'optional', detail: has('whisper') ? 'Configured.' : 'Add a Whisper-compatible server in Voice settings.' },
      { id: 'voice_piper', label: 'Piper speech generation', status: has('piper') ? 'ready' : 'optional', detail: has('piper') ? 'Configured.' : 'Add a Piper-compatible server in Voice settings.' },
      { id: 'vision', label: 'Vision & document intelligence', status: hasProvider ? 'ready' : 'needs_provider', detail: 'Image analysis needs a vision-capable model; PDF/text extraction works offline.' },
      { id: 'image_gen', label: 'Image generation', status: hasProvider ? 'ready' : 'needs_provider', detail: 'Uses your OpenAI-compatible provider’s image endpoint; not every model supports it.' },
      { id: 'research', label: 'Live web research', status: has('brave') || has('tavily') ? 'ready' : 'needs_key', detail: has('brave') || has('tavily') ? 'Search provider configured.' : 'Add a Brave or Tavily key. Without one EVA answers from knowledge and labels it unverified.' },
      { id: 'plugins', label: 'Plugins & permissions', status: 'ready', detail: 'Install, grant permissions, enable/disable and inspect errors.' },
      { id: 'mcp', label: 'MCP tool servers', status: 'ready', detail: 'Connect streamable-HTTP MCP servers; every external call needs your approval.' },
      { id: 'local', label: 'Offline intelligence', status: localRuntime.online ? 'ready' : localProvider ? 'offline' : 'needs_runtime', detail: localRuntime.online ? 'Local runtime online.' : 'Point EVA at a llama.cpp/Ollama runtime and install a GGUF model.' },
      { id: 'phone', label: 'Phone assistant', status: 'requires_android', detail: 'Approval flow works here; execution happens in the Android app through its native bridge.' },
      { id: 'apk', label: 'Android APK', status: 'ci_only', detail: 'The android/ project builds a debug APK in GitHub Actions. This workspace cannot compile Android.' },
    ];
    res.json({ features });
  }),
);

export default router;
