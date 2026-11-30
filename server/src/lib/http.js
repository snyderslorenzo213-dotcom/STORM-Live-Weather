import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import dns from 'node:dns/promises';

/** True when the host resolves to a private/loopback address (SSRF guard). */
export async function isPrivateHost(hostname) {
  if (!hostname) return true;
  if (['localhost', '127.0.0.1', '::1', '0.0.0.0'].includes(hostname.toLowerCase())) return true;
  try {
    const records = await dns.lookup(hostname, { all: true });
    return records.some((r) => {
      const ip = r.address;
      if (net.isIPv4(ip)) {
        return (
          ip.startsWith('10.') ||
          ip.startsWith('127.') ||
          ip.startsWith('169.254.') ||
          ip.startsWith('192.168.') ||
          /^172\.(1[6-9]|2\d|3[01])\./.test(ip)
        );
      }
      return ip === '::1' || ip.startsWith('fc') || ip.startsWith('fd') || ip.startsWith('fe80');
    });
  } catch {
    return true;
  }
}

export async function safeFetch(url, options = {}, { allowPrivate = false, timeoutMs = 15000 } = {}) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    throw Object.assign(new Error('Invalid URL.'), { status: 400, code: 'invalid_url' });
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw Object.assign(new Error('Only http(s) URLs are supported.'), { status: 400, code: 'invalid_url' });
  }
  if (!allowPrivate && (await isPrivateHost(parsed.hostname))) {
    throw Object.assign(new Error('This address is not reachable from EVA.'), { status: 400, code: 'blocked_url' });
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(parsed, { ...options, signal: controller.signal, redirect: 'follow' });
  } finally {
    clearTimeout(timer);
  }
}

export function stripHtml(html) {
  const withoutScripts = String(html)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ');
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(withoutScripts);
  const text = withoutScripts
    .replace(/<\/(p|div|h[1-6]|li|tr|section|article)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return { title: titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : '', text };
}

export function chunkText(text, size = 6000) {
  const chunks = [];
  const clean = String(text || '');
  for (let i = 0; i < clean.length; i += size) chunks.push(clean.slice(i, i + size));
  return chunks;
}

export function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function fileExists(p) {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

export function safeJoin(base, name) {
  const target = path.resolve(base, name);
  if (!target.startsWith(path.resolve(base))) throw new Error('Path escapes storage root.');
  return target;
}

export function jsonBody(value, fallback = {}) {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'object') return value;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}
