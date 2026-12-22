/**
 * World Weaver Two-Lane R2 Sync Worker (`world-weaver-sync`).
 * Deploy: npm run deploy:sync
 *
 * Lane 1 (`world_ledger_v1.json`):
 *   GET  /ping  -> { ok: true, hasData, size, etag }
 *   GET  /sync  -> stored ledger JSON + ETag header, or 404 { empty: true }
 *   PUT  /sync  -> store ledger JSON with If-Match (replace) or If-None-Match: * (first upload)
 *
 * Lane 2 (`media/<sha256>.<ext>`):
 *   GET  /media         -> { keys: string[] }
 *   HEAD /media/<file>  -> 200 (Content-Type, Content-Length, ETag) or 404
 *   GET  /media/<file>  -> stored binary blob or 404
 *   PUT  /media/<file>  -> store immutable content-addressed blob (If-None-Match: * / 412 if exists)
 */

const DEFAULT_OBJECT_KEY = 'world_ledger_v1.json';
const MAX_LEDGER_BYTES = 25 * 1024 * 1024;
const MAX_MEDIA_BYTES = 50 * 1024 * 1024;
const MEDIA_FILE_RE = /^[0-9a-f]{64}\.[a-z0-9]{1,8}$/;

export default {
  async fetch(request, env) {
    const cors = corsHeaders(request, env);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors });
    }

    try {
      if (!env.BUCKET || !env.SYNC_TOKEN) {
        return json(
          { error: 'The Worker is not set up yet: add the BUCKET binding and the SYNC_TOKEN secret.' },
          500,
          cors,
        );
      }
      if (!(await isAuthorized(request, env.SYNC_TOKEN))) {
        return json({ error: 'Unauthorized' }, 401, cors);
      }

      const ledgerKey = env.OBJECT_KEY || DEFAULT_OBJECT_KEY;
      const path = new URL(request.url).pathname.replace(/\/+$/, '') || '/';

      if (path === '/ping' && request.method === 'GET') {
        const head = await env.BUCKET.head(ledgerKey);
        return json(
          {
            ok: true,
            hasData: head !== null,
            size: head ? head.size : 0,
            etag: head ? head.httpEtag : null,
          },
          200,
          cors,
        );
      }

      if (path === '/sync' && request.method === 'GET') {
        const object = await env.BUCKET.get(ledgerKey);
        if (object === null) {
          return json({ error: 'Nothing has been uploaded yet.', empty: true }, 404, cors);
        }
        return new Response(object.body, {
          status: 200,
          headers: {
            ...cors,
            'Content-Type': 'application/json',
            'Cache-Control': 'no-store',
            ETag: object.httpEtag,
          },
        });
      }

      if (path === '/sync' && request.method === 'PUT') {
        return await putLedger(request, env, ledgerKey, cors);
      }

      if (path === '/media' && request.method === 'GET') {
        return await listMedia(env, cors);
      }

      if (path.startsWith('/media/')) {
        const file = path.slice('/media/'.length);
        if (!MEDIA_FILE_RE.test(file)) {
          return json({ error: 'Invalid media key.' }, 400, cors);
        }
        const mediaKey = `media/${file}`;

        if (request.method === 'HEAD') {
          const head = await env.BUCKET.head(mediaKey);
          if (head === null) {
            return new Response(null, { status: 404, headers: cors });
          }
          return new Response(null, {
            status: 200,
            headers: {
              ...cors,
              'Content-Type': head.httpMetadata?.contentType || 'application/octet-stream',
              'Content-Length': String(head.size),
              ETag: head.httpEtag,
            },
          });
        }

        if (request.method === 'GET') {
          const object = await env.BUCKET.get(mediaKey);
          if (object === null) {
            return json({ error: 'Media object not found.' }, 404, cors);
          }
          return new Response(object.body, {
            status: 200,
            headers: {
              ...cors,
              'Content-Type': object.httpMetadata?.contentType || 'application/octet-stream',
              'Cache-Control': 'private, max-age=31536000, immutable',
              ETag: object.httpEtag,
            },
          });
        }

        if (request.method === 'PUT') {
          return await putMedia(request, env, mediaKey, cors);
        }
      }

      return json({ error: 'Not found' }, 404, cors);
    } catch {
      return json({ error: 'Unexpected error in the Worker.' }, 500, cors);
    }
  },
};

async function readBoundedBytes(request, maxBytes) {
  const declared = Number(request.headers.get('Content-Length') || 0);
  if (Number.isFinite(declared) && declared > maxBytes) {
    return { tooLarge: true, bytes: null };
  }
  if (!request.body) {
    return { tooLarge: false, bytes: new Uint8Array(0) };
  }
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return { tooLarge: true, bytes: null };
      }
      chunks.push(value);
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // ignore
    }
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { tooLarge: false, bytes: out };
}

const MAX_FULL_JSON_PARSE_BYTES = 8 * 1024 * 1024;

function isValidJsonEnvelope(bytes) {
  if (bytes.byteLength <= MAX_FULL_JSON_PARSE_BYTES) {
    try {
      JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
      return true;
    } catch {
      return false;
    }
  }
  // Avoid OOMing Workers' 128 MB isolate with full AST JSON.parse on very large payloads.
  let start = 0;
  let end = bytes.byteLength - 1;
  while (start <= end && bytes[start] <= 0x20) start += 1;
  while (end >= start && bytes[end] <= 0x20) end -= 1;
  if (start >= end) return false;
  return bytes[start] === 0x7b && bytes[end] === 0x7d; // '{' ... '}'
}

async function putLedger(request, env, key, cors) {
  const ifMatch = request.headers.get('If-Match');
  const ifNoneMatch = request.headers.get('If-None-Match');
  if (!ifMatch && ifNoneMatch !== '*') {
    return json({ error: 'Send If-Match (replace) or If-None-Match: * (first upload).' }, 428, cors);
  }

  const contentType = (request.headers.get('Content-Type') || '').toLowerCase();
  if (!contentType.includes('application/json')) {
    return json({ error: 'Content-Type must be application/json.' }, 415, cors);
  }

  const { tooLarge, bytes } = await readBoundedBytes(request, MAX_LEDGER_BYTES);
  if (tooLarge) return json({ error: 'Too large.' }, 413, cors);
  if (!bytes || bytes.byteLength === 0) return json({ error: 'Empty upload.' }, 400, cors);

  if (!isValidJsonEnvelope(bytes)) {
    return json({ error: 'The upload is not valid JSON.' }, 400, cors);
  }

  const onlyIf = ifMatch ? { etagMatches: cleanEtag(ifMatch) } : { etagDoesNotMatch: '*' };
  const stored = await env.BUCKET.put(key, bytes, {
    onlyIf,
    httpMetadata: { contentType: 'application/json' },
  });
  if (stored === null) {
    return json(
      { error: 'The stored data changed since you downloaded it.', conflict: true },
      412,
      cors,
    );
  }
  return json({ ok: true }, 200, { ...cors, ETag: stored.httpEtag });
}

async function listMedia(env, cors) {
  const keys = [];
  let cursor;
  do {
    const page = await env.BUCKET.list({ prefix: 'media/', cursor });
    for (const obj of page.objects) {
      keys.push(obj.key);
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return json({ keys }, 200, cors);
}

async function putMedia(request, env, key, cors) {
  const { tooLarge, bytes } = await readBoundedBytes(request, MAX_MEDIA_BYTES);
  if (tooLarge) return json({ error: 'Media file too large.' }, 413, cors);
  if (!bytes || bytes.byteLength === 0) return json({ error: 'Empty media upload.' }, 400, cors);

  const expectedHashMatch = /^media\/([0-9a-f]{64})\.[a-z0-9]+$/.exec(key);
  if (!expectedHashMatch) {
    return json({ error: 'Invalid media key.' }, 400, cors);
  }
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const actualHex = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  if (actualHex !== expectedHashMatch[1]) {
    return json({ error: 'Media SHA-256 does not match key.' }, 400, cors);
  }

  const contentType = request.headers.get('Content-Type') || 'application/octet-stream';
  const stored = await env.BUCKET.put(key, bytes, {
    onlyIf: { etagDoesNotMatch: '*' },
    httpMetadata: { contentType },
  });
  if (stored === null) {
    return json({ ok: true, key, exists: true }, 412, cors);
  }
  return json({ ok: true, key }, 200, { ...cors, ETag: stored.httpEtag });
}

function cleanEtag(value) {
  return value.trim().replace(/^W\//, '').replace(/^"/, '').replace(/"$/, '');
}

function json(body, status, headers) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

function corsHeaders(request, env) {
  const allowed = (env.ALLOWED_ORIGIN || '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean);
  const origin = request.headers.get('Origin') || '';
  const headers = {
    'Access-Control-Allow-Methods': 'GET, HEAD, PUT, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type, If-Match, If-None-Match',
    'Access-Control-Expose-Headers': 'ETag',
    'Access-Control-Max-Age': '86400',
    'X-Content-Type-Options': 'nosniff',
    Vary: 'Origin',
  };
  if (allowed.length > 0 && origin && allowed.includes(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
  }
  return headers;
}

async function isAuthorized(request, token) {
  const header = request.headers.get('Authorization') || '';
  const supplied = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!supplied) return false;
  const [a, b] = await Promise.all([sha256(supplied), sha256(token)]);
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function sha256(text) {
  return new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}
