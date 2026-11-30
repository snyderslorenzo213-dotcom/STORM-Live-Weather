import express from 'express';
import { many, one, q } from '../db.js';
import { decryptJson, encryptJson, uid } from '../crypto.js';
import { AppError, asyncRoute, badRequest, notFound } from '../errors.js';
import { requireUser } from '../auth.js';
import { getPreferences } from '../lib/prefs.js';
import { executeTool } from '../ai/tools.js';
import { recordAudit, webSearch } from '../lib/search.js';
import { BUILTIN_PLUGINS, findPlugin } from '../plugins/builtin.js';
import { safeFetch, stripHtml } from '../lib/http.js';
import { completeForUser } from '../ai/router.js';
import { researchSynthesisPrompt } from '../ai/prompts.js';

const router = express.Router();

async function searchConfiguredFor(userId) {
  const rows = await many('select kind from integrations where user_id = $1 and kind in ($2,$3) and enabled', [userId, 'brave', 'tavily']);
  return rows.map((r) => r.kind);
}

router.get(
  '/status',
  requireUser,
  asyncRoute(async (req, res) => {
    const providers = await searchConfiguredFor(req.user.id);
    res.json({ searchProviders: providers, canSearch: providers.length > 0 });
  }),
);

router.post(
  '/search',
  requireUser,
  asyncRoute(async (req, res) => {
    const query = String(req.body?.query || '').trim();
    if (!query) throw badRequest('Enter a research question.');
    const result = await webSearch(req.user.id, query, { count: Number(req.body?.count) || 6, configFor: decryptJson });
    await recordAudit(req.user.id, 'research.search', { query, provider: result.provider });
    res.json({ query, provider: result.provider, results: result.results });
  }),
);

router.post(
  '/fetch',
  requireUser,
  asyncRoute(async (req, res) => {
    const url = String(req.body?.url || '').trim();
    if (!url) throw badRequest('Enter a URL.');
    const response = await safeFetch(url, { headers: { 'user-agent': 'EVA-Companion/1.0 (+research)' } });
    if (!response.ok) throw new AppError(502, 'fetch_failed', `The site returned HTTP ${response.status}.`);
    const html = await response.text();
    const { title, text } = stripHtml(html);
    res.json({ url, title, text: text.slice(0, 20000), truncated: text.length > 20000 });
  }),
);

router.post(
  '/answer',
  requireUser,
  asyncRoute(async (req, res) => {
    const query = String(req.body?.query || '').trim();
    if (!query) throw badRequest('Enter a research question.');
    const providers = await searchConfiguredFor(req.user.id);
    let sources = [];
    let searchError = null;

    if (providers.length) {
      try {
        const result = await webSearch(req.user.id, query, { count: 6, configFor: decryptJson });
        sources = result.results;
      } catch (err) {
        searchError = err.message;
      }
    }

    const prompt = sources.length
      ? researchSynthesisPrompt(query, sources)
      : `Question: ${query}

No web search provider is configured, so no live sources are available. Answer from your own knowledge, and begin your answer with a one-line note that this is not backed by live sources. Clearly mark anything uncertain as "unverified".`;

    const { text, route } = await completeForUser({
      userId: req.user.id,
      task: 'research',
      temperature: 0.4,
      maxTokens: 1600,
      messages: [
        {
          role: 'system',
          content:
            'You are EVA in research mode. Be accurate, structured and transparent about uncertainty. Never fabricate citations. Only cite sources that appear in the provided results.',
        },
        { role: 'user', content: prompt },
      ],
    });

    await recordAudit(req.user.id, 'research.answer', { query, sources: sources.length });
    res.json({
      answer: text,
      sources,
      model: route?.model || null,
      provider: route?.provider || null,
      verified: sources.length > 0,
      searchError,
    });
  }),
);

router.post(
  '/analyze',
  requireUser,
  asyncRoute(async (req, res) => {
    const url = String(req.body?.url || '').trim();
    if (!url) throw badRequest('Enter a URL to analyse.');
    const response = await safeFetch(url, { headers: { 'user-agent': 'EVA-Companion/1.0 (+research)' } });
    if (!response.ok) throw new AppError(502, 'fetch_failed', `The site returned HTTP ${response.status}.`);
    const { title, text } = stripHtml(await response.text());
    const question = String(req.body?.question || 'Summarise this page and note anything important or questionable.').slice(0, 500);
    const { text: answer, route } = await completeForUser({
      userId: req.user.id,
      task: 'research',
      temperature: 0.3,
      maxTokens: 1400,
      messages: [
        { role: 'system', content: 'You analyse one web page. Ground every claim in the page text. Say when the page does not contain the answer.' },
        { role: 'user', content: `Page: ${title || url}\nURL: ${url}\n\n${text.slice(0, 16000)}\n\nTask: ${question}` },
      ],
    });
    res.json({ url, title, answer, model: route?.model || null, source: { title, url } });
  }),
);

export default router;
