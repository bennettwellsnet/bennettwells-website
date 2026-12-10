/**
 * Cloudflare Worker entry for bennettwells-website (Workers + Static Assets).
 *
 * Static files are served straight from assets. The Worker only runs for
 * /api/* (see run_worker_first in wrangler.jsonc).
 *
 * /api/identify       POST a photo, get back a list of items Claude sees in it.
 * /api/identify/signin GET, sends you back to Keep or Replace once signed in.
 *
 * Both sit behind Cloudflare Access. The Worker also checks the Access token
 * itself, so a missing or misconfigured Access app fails closed instead of
 * opening the AI endpoint to the public.
 *
 * The family tree no longer lives on this site. It is served privately by
 * the separate cfamily-tree Worker.
 */

const MAX_IMAGE_BYTES = 4 * 1024 * 1024; // decoded size; the page sends about 300 KB
const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const DEFAULT_MODEL = 'claude-sonnet-5-5';

function isBlocked(pathname) {
  return (
    pathname === '/.git' ||
    pathname.startsWith('/.git/') ||
    pathname.startsWith('/.env') ||
    pathname.startsWith('/.claude') ||
    pathname === '/.gitignore'
  );
}

function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

// ----- Cloudflare Access token check -----

function b64urlToBytes(s) {
  s = s.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

function b64urlJson(s) {
  return JSON.parse(new TextDecoder().decode(b64urlToBytes(s)));
}

let certCache = { domain: '', at: 0, keys: [] };

async function accessKeys(teamDomain, fetchImpl) {
  const now = Date.now();
  if (certCache.domain === teamDomain && now - certCache.at < 3600_000 && certCache.keys.length) {
    return certCache.keys;
  }
  const res = await fetchImpl(`https://${teamDomain}/cdn-cgi/access/certs`);
  if (!res.ok) throw new Error('certs ' + res.status);
  const body = await res.json();
  certCache = { domain: teamDomain, at: now, keys: body.keys || [] };
  return certCache.keys;
}

export function readCookie(header, name) {
  if (!header) return '';
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return '';
}

/**
 * Returns the signed-in email, or '' if the request has no valid Access token.
 * Never throws.
 */
export async function verifyAccess(request, env, fetchImpl = fetch) {
  const teamDomain = (env.ACCESS_TEAM_DOMAIN || '').replace(/^https?:\/\//, '').replace(/\/+$/, '');
  const aud = env.ACCESS_AUD || '';
  if (!teamDomain || !aud) return '';
  const token =
    request.headers.get('Cf-Access-Jwt-Assertion') ||
    readCookie(request.headers.get('Cookie'), 'CF_Authorization');
  if (!token) return '';
  try {
    const [h, p, sig] = token.split('.');
    if (!h || !p || !sig) return '';
    const header = b64urlJson(h);
    const payload = b64urlJson(p);
    if (header.alg !== 'RS256') return '';
    const keys = await accessKeys(teamDomain, fetchImpl);
    const jwk = keys.find((k) => k.kid === header.kid);
    if (!jwk) return '';
    const key = await crypto.subtle.importKey(
      'jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify'],
    );
    const ok = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5', key, b64urlToBytes(sig), new TextEncoder().encode(h + '.' + p),
    );
    if (!ok) return '';
    const now = Math.floor(Date.now() / 1000);
    if (typeof payload.exp !== 'number' || payload.exp < now) return '';
    if (typeof payload.nbf === 'number' && payload.nbf > now + 60) return '';
    if (payload.iss !== `https://${teamDomain}`) return '';
    const auds = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
    if (!auds.includes(aud)) return '';
    return payload.email || payload.sub || 'signed-in';
  } catch (e) {
    return '';
  }
}

// ----- Claude call -----

const PROMPT = `You are helping someone decide what to keep from a storage unit before a long-distance move.

Look at the photo and list each distinct item worth listing: furniture, appliances, electronics, tools, decor, and similar. Group small loose things into boxes ("Box of kitchen items"). Count obviously identical items as one entry with the count in the name ("Dining chairs (4)") and size and prices for the whole group. Skip walls, the unit door, and anything you cannot make out.

For each item give:
- name: short and plain, with brand or model only if you can read it or are confident.
- cuft: the space it takes on a truck, in cubic feet, rounded to a whole number.
- replace: what it would cost to buy a comparable one new in the US today, in whole dollars.
- resale: what it would realistically sell for used on Facebook Marketplace or Craigslist, in whole dollars. Many used things sell for little; say so.
- confidence: high, medium, or low, for how sure you are what the item is.
- note: optional, a few words on condition or anything that drives the price.

Always answer by calling the record_items tool once with every item. Do not answer in text. If the photo shows no items, call it with an empty list.`;

const TOOL = {
  name: 'record_items',
  description: 'Record the items identified in the photo.',
  input_schema: {
    type: 'object',
    properties: {
      items: {
        type: 'array',
        maxItems: 40,
        items: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            cuft: { type: 'number' },
            replace: { type: 'number' },
            resale: { type: 'number' },
            confidence: { type: 'string', enum: ['high', 'medium', 'low'] },
            note: { type: 'string' },
          },
          required: ['name', 'cuft', 'replace', 'resale', 'confidence'],
        },
      },
    },
    required: ['items'],
  },
};

function clampNum(v, max) {
  const n = Math.round(Number(v));
  if (!Number.isFinite(n) || n < 0) return 0;
  return n > max ? max : n;
}

export function cleanItems(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, 40).map((it) => ({
    name: String((it && it.name) || 'Item').slice(0, 80),
    cuft: clampNum(it && it.cuft, 2000),
    replace: clampNum(it && it.replace, 100000),
    resale: clampNum(it && it.resale, 100000),
    confidence: ['high', 'medium', 'low'].includes(it && it.confidence) ? it.confidence : 'low',
    note: String((it && it.note) || '').slice(0, 140),
  }));
}

// Backup for a reply that lists the items as JSON text instead of calling the tool.
export function itemsFromText(content) {
  const text = (content || []).filter((c) => c.type === 'text').map((c) => c.text || '').join('\n');
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return [];
  try {
    const parsed = JSON.parse(text.slice(start, end + 1));
    return Array.isArray(parsed.items) ? parsed.items : [];
  } catch (e) {
    return [];
  }
}

export async function identify(request, env, fetchImpl = fetch) {
  const who = await verifyAccess(request, env, fetchImpl);
  if (!who) return json(401, { error: 'signin', message: 'Sign in to use photo lookup.' });

  if (!env.ANTHROPIC_API_KEY) {
    return json(503, { error: 'config', message: 'Photo lookup is not set up yet: the API key is missing.' });
  }
  const len = Number(request.headers.get('Content-Length') || 0);
  if (len > MAX_IMAGE_BYTES * 1.4 + 1024) return json(413, { error: 'size', message: 'That photo is too large.' });

  let body;
  try {
    body = await request.json();
  } catch (e) {
    return json(400, { error: 'body', message: 'Send JSON with an image.' });
  }
  const mediaType = String(body.mediaType || '');
  const data = String(body.image || '');
  if (!ALLOWED_TYPES.has(mediaType) || !/^[A-Za-z0-9+/]+=*$/.test(data)) {
    return json(400, { error: 'image', message: 'Send a JPEG, PNG, or WebP photo.' });
  }
  if (data.length * 0.75 > MAX_IMAGE_BYTES) return json(413, { error: 'size', message: 'That photo is too large.' });

  let res;
  try {
    res = await fetchImpl('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': env.ANTHROPIC_API_KEY,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: env.ANTHROPIC_MODEL || DEFAULT_MODEL,
        max_tokens: 4000,
        tools: [TOOL],
        // Newer models reject a forced tool_choice ("tool" or "any"), so let the
        // model choose; the prompt tells it to call record_items.
        tool_choice: { type: 'auto' },
        messages: [{
          role: 'user',
          content: [
            { type: 'image', source: { type: 'base64', media_type: mediaType, data } },
            { type: 'text', text: PROMPT },
          ],
        }],
      }),
    });
  } catch (e) {
    return json(502, { error: 'upstream', message: 'Could not reach the AI service. Try again.' });
  }
  if (!res.ok) {
    const status = res.status === 429 || res.status === 529 ? 503 : 502;
    // For a rejected request (4xx other than rate limits), pass on Anthropic's
    // own one-line reason, such as a low credit balance or a bad model name.
    // It never contains the API key. Server errors stay generic.
    let reason = '';
    if (res.status >= 400 && res.status < 500 && res.status !== 429) {
      try {
        const err = await res.json();
        reason = String((err && err.error && err.error.message) || '').replace(/\s+/g, ' ').slice(0, 200);
      } catch (e) {
        reason = '';
      }
    }
    const message = reason
      ? 'The AI service refused the photo (' + res.status + '): ' + reason
      : 'The AI service returned an error (' + res.status + '). Try again in a minute.';
    return json(status, { error: 'upstream', message });
  }
  const out = await res.json();
  const call = (out.content || []).find((c) => c.type === 'tool_use' && c.name === 'record_items');
  const items = cleanItems(call && call.input ? call.input.items : itemsFromText(out.content));
  return json(200, { items });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (isBlocked(url.pathname)) {
      return new Response('Not Found', { status: 404 });
    }

    if (url.pathname === '/api/identify/signin') {
      const who = await verifyAccess(request, env);
      if (!who) return new Response('Not signed in', { status: 401 });
      return Response.redirect(url.origin + '/keep-or-replace/#photo', 302);
    }
    if (url.pathname === '/api/identify') {
      if (request.method !== 'POST') return json(405, { error: 'method', message: 'Use POST.' });
      return identify(request, env);
    }
    if (url.pathname.startsWith('/api/')) {
      return json(404, { error: 'notfound' });
    }

    if (!env.ASSETS) {
      return new Response('ASSETS binding missing', { status: 500 });
    }
    return env.ASSETS.fetch(request);
  },
};
