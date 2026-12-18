// Serves /video/* with HTTP Range support (206), /api/* from worker/api.js, /api/admin/* and the /admin pages from
// worker/admin/ (session checked on the server before anything is sent), everything else straight from static assets.
import { handleApi } from './api.js';
import { handleAdminApi } from './admin/api.js';
import { handleAdminPage } from './admin/pages.js';

// iPhone Safari refuses MP4 without Range, and scroll-scrubbing seeks need it too.
const HEADERS = {
  'Accept-Ranges': 'bytes',
  'Cache-Control': 'public, max-age=31536000, immutable',
  'X-Content-Type-Options': 'nosniff',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
};

async function serveVideo(request, env) {
  const res = await env.ASSETS.fetch(new Request(request.url, { method: 'GET' }));
  const range = request.headers.get('range');
  if (!res.ok || !range) {
    const h = new Headers(res.headers);
    for (const [k, v] of Object.entries(HEADERS)) h.set(k, v);
    return new Response(request.method === 'HEAD' ? null : res.body, { status: res.status, headers: h });
  }
  const buf = await res.arrayBuffer();
  const size = buf.byteLength;
  const m = /bytes=(\d*)-(\d*)/.exec(range);
  let start = m && m[1] ? Number(m[1]) : 0;
  let end = m && m[2] ? Number(m[2]) : size - 1;
  if (m && !m[1] && m[2]) { start = Math.max(0, size - Number(m[2])); end = size - 1; }
  if (!m || start >= size || start > end) {
    return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
  }
  end = Math.min(end, size - 1);
  return new Response(request.method === 'HEAD' ? null : buf.slice(start, end + 1), {
    status: 206,
    headers: {
      ...HEADERS,
      'Content-Type': res.headers.get('Content-Type') || 'video/mp4',
      'Content-Length': String(end - start + 1),
      'Content-Range': `bytes ${start}-${end}/${size}`,
    },
  });
}

// Daily keep-alive: a free Supabase project pauses after a week without requests. One tiny public read a day
// (publishable key + RLS, same as any visitor) keeps it awake. Schedule in wrangler.jsonc → triggers.crons.
async function pingSupabase(env) {
  if (!env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY) return console.warn('keep-alive: Supabase vars missing');
  const res = await fetch(`${env.SUPABASE_URL}/rest/v1/settings?select=new_days&limit=1`, {
    headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY },
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`keep-alive: Supabase answered ${res.status}`); // shows as a failed run in Cloudflare logs
  console.log('keep-alive: ok');
}

export default {
  fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith('/video/')) return serveVideo(request, env);
    if (pathname.startsWith('/api/admin/')) return handleAdminApi(request, env, ctx);
    if (pathname.startsWith('/api/')) return handleApi(request, env, ctx);
    if (pathname === '/admin' || pathname.startsWith('/admin/')) return handleAdminPage(request, env);
    return env.ASSETS.fetch(request);
  },
  scheduled(_event, env, ctx) {
    ctx.waitUntil(pingSupabase(env));
  },
};
