// /api/* on the worker (the public pages stay static). Security items 5, 8, 12, 15, 33, 34:
//   • only POST, only from the site itself (Origin must be this site; no CORS headers, so other sites can't read)
//   • small body, strict validation (an Asiacell number: 07 + 9 digits, nothing else accepted)
//   • per-IP rate limit (Cloudflare Rate Limiting binding)
//   • generic Arabic errors to the visitor, details only in the worker logs
//   • the database is written through ONE narrow function (public.record_view) that also checks a token the
//     worker keeps as a secret, so the counter cannot be bumped by calling Supabase directly.

const BASE_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY',
};

const MSG = {
  bad: 'الطلب غير صالح.',
  origin: 'الطلب مرفوض.',
  method: 'الطريقة غير مسموحة.',
  slow: 'طلبات كثيرة، جرّب بعد شوية.',
  fail: 'صار خلل، جرّب مرة ثانية.',
  missing: 'الصفحة غير موجودة.',
};

export function reply(status, error) {
  return new Response(error ? JSON.stringify({ ok: false, error }) : null, {
    status: error ? status : 204,
    headers: error ? BASE_HEADERS : { ...BASE_HEADERS, 'Content-Type': 'text/plain' },
  });
}

/** same-site only: the Origin header must be this site's own origin (preview link today, the domain later) */
export function sameOrigin(request, env) {
  const origin = request.headers.get('Origin');
  if (!origin) return false;
  const own = new URL(request.url).origin;
  const extra = (env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  return origin === own || extra.includes(origin);
}

/** read a small JSON body (refuses anything over `max` bytes) */
export async function readJson(request, max = 256) {
  const type = request.headers.get('Content-Type') || '';
  if (!type.startsWith('application/json')) return null;
  const len = Number(request.headers.get('Content-Length') || 0);
  if (len > max) return null;
  const text = await request.text();
  if (text.length > max) return null;
  try { return JSON.parse(text); } catch { return null; }
}

export const MSISDN = /^07[0-9]{9}$/;

export async function limited(env, request, name, key) {
  const limiter = env[name];
  if (!limiter) return false; // local dev without the binding: no limit
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  const { success } = await limiter.limit({ key: key || ip });
  return !success;
}

async function view(request, env, ctx) {
  if (request.method !== 'POST') return reply(405, MSG.method);
  if (!sameOrigin(request, env)) return reply(403, MSG.origin);
  if (await limited(env, request, 'VIEW_LIMITER')) return reply(429, MSG.slow);
  const body = await readJson(request);
  const m = body && typeof body === 'object' && !Array.isArray(body) ? body.m : null;
  if (typeof m !== 'string' || !MSISDN.test(m) || Object.keys(body).length !== 1) return reply(400, MSG.bad);
  if (!env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY || !env.VIEW_TOKEN) {
    console.error('api/view: missing SUPABASE_URL / SUPABASE_PUBLISHABLE_KEY / VIEW_TOKEN');
    return reply(204);
  }
  // counted after the reply so the visitor never waits on the database
  ctx.waitUntil(
    fetch(`${env.SUPABASE_URL}/rest/v1/rpc/record_view`, {
      method: 'POST',
      headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_msisdn: m, p_token: env.VIEW_TOKEN }),
      signal: AbortSignal.timeout(8000),
    }).then((r) => { if (!r.ok) console.error(`api/view: Supabase answered ${r.status}`); })
      .catch((e) => console.error('api/view:', e && e.message)),
  );
  return reply(204);
}

// one ping per tab session from the public pages (src/scripts/common.ts): today's visit count, nothing about the visitor
async function visit(request, env, ctx) {
  if (request.method !== 'POST') return reply(405, MSG.method);
  if (!sameOrigin(request, env)) return reply(403, MSG.origin);
  if (await limited(env, request, 'VIEW_LIMITER')) return reply(429, MSG.slow);
  const body = await readJson(request, 64);
  if (!body || typeof body !== 'object' || Array.isArray(body) || body.v !== 1 || Object.keys(body).length !== 1) return reply(400, MSG.bad);
  if (!env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY || !env.VIEW_TOKEN) {
    console.error('api/visit: missing SUPABASE_URL / SUPABASE_PUBLISHABLE_KEY / VIEW_TOKEN');
    return reply(204);
  }
  ctx.waitUntil(
    fetch(`${env.SUPABASE_URL}/rest/v1/rpc/record_visit`, {
      method: 'POST',
      headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_token: env.VIEW_TOKEN }),
      signal: AbortSignal.timeout(8000),
    }).then((r) => { if (!r.ok) console.error(`api/visit: Supabase answered ${r.status}`); })
      .catch((e) => console.error('api/visit:', e && e.message)),
  );
  return reply(204);
}

const ROUTES = { '/api/view': view, '/api/visit': visit };

export async function handleApi(request, env, ctx) {
  const { pathname } = new URL(request.url);
  const route = ROUTES[pathname];
  if (!route) return reply(404, MSG.missing);
  try {
    return await route(request, env, ctx);
  } catch (e) {
    console.error(`api ${pathname}:`, e && e.stack || e);
    return reply(500, MSG.fail);
  }
}
