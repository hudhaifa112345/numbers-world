// /admin pages: the server decides BEFORE any screen is sent (security item 28).
//   • /admin/login and /admin/reset are open (they hold no data).
//   • everything else under /admin needs a valid admin session; without one the visitor is sent to the login page
//     and never receives the dashboard HTML or its scripts' data.
// Stricter headers than the public site (item 13): no inline scripts, nothing cached, no referrer, not indexable.
import { getSession } from './session.js';

const OPEN = new Set(['/admin/login', '/admin/reset']);

export const ADMIN_HEADERS = {
  'Content-Security-Policy': [
    "default-src 'none'",
    "script-src 'self' https://challenges.cloudflare.com",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    "connect-src 'self'",
    'frame-src https://challenges.cloudflare.com',
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "object-src 'none'",
    "manifest-src 'self'",
    'upgrade-insecure-requests',
  ].join('; '),
  // no-transform: Cloudflare must not add its own script here (Bot Fight Mode injects an inline one that the strict
  // CSP above blocks anyway); the dashboard has its own session check, Turnstile and attempt limits
  'Cache-Control': 'no-store, no-transform',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=()',
};

function withHeaders(res, extraCookies = []) {
  const h = new Headers(res.headers);
  for (const [k, v] of Object.entries(ADMIN_HEADERS)) h.set(k, v);
  h.delete('ETag');
  h.delete('Last-Modified');
  for (const c of extraCookies) h.append('Set-Cookie', c);
  return new Response(res.body, { status: res.status, headers: h });
}

const redirect = (to, cookies = []) => {
  const h = new Headers({ Location: to, ...ADMIN_HEADERS });
  for (const c of cookies) h.append('Set-Cookie', c);
  return new Response(null, { status: 303, headers: h });
};

/** the Turnstile site key (public) goes into the login page at serve time, so changing keys needs no rebuild */
function injectSiteKey(res, env) {
  const key = env.TURNSTILE_SITE_KEY || '';
  return new HTMLRewriter()
    .on('[data-turnstile]', { element(el) { el.setAttribute('data-sitekey', key); } })
    .transform(res);
}

export async function handleAdminPage(request, env) {
  const url = new URL(request.url);
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD', ...ADMIN_HEADERS } });
  }
  const path = url.pathname.replace(/\/+$/, '') || '/admin';

  if (OPEN.has(path)) {
    // already signed in → straight to the dashboard (not for /admin/reset: a reset link must always work)
    if (path === '/admin/login') {
      const s = await getSession(request, env);
      if (s) return redirect('/admin', s.setCookies);
    }
    const res = await env.ASSETS.fetch(new Request(new URL(path, url.origin), request));
    return withHeaders(path === '/admin/login' ? injectSiteKey(res, env) : res);
  }

  const s = await getSession(request, env);
  if (!s) return redirect('/admin/login');
  const res = await env.ASSETS.fetch(new Request(new URL(path, url.origin), request));
  return withHeaders(res, s.setCookies);
}
