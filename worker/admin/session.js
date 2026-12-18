// Admin session (security items 4, 11, 14, 16, 27, 28).
// • Supabase Auth does the passwords (bcrypt); we never store one.
// • The session lives in two HttpOnly + Secure + SameSite=Lax cookies (__Host- prefix: this host only, path /).
//   JavaScript on the page can never read them. Every POST is also Origin-checked (CSRF, item 15).
// • The access token is a short JWT (1 hour) signed by Supabase with ES256. The worker checks the signature itself
//   against Supabase's public keys (JWKS), the expiry, the issuer and the admin role, on EVERY request.
// • When it expires, the refresh token gets a new pair quietly, so the owner stays signed in on his phone.

const AT = '__Host-af_at';
const RT = '__Host-af_rt';
const RT_DAYS = 30;

// ───────── cookies ─────────
export function readCookies(request) {
  const out = {};
  for (const part of (request.headers.get('Cookie') || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}
const cookie = (name, value, maxAge) =>
  `${name}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;

/** Set-Cookie lines for a fresh Supabase session */
export function sessionCookies(s) {
  return [cookie(AT, s.access_token, Math.max(60, Math.min(Number(s.expires_in) || 3600, 3600))), cookie(RT, s.refresh_token, RT_DAYS * 86400)];
}
export const clearCookies = () => [cookie(AT, '', 0), cookie(RT, '', 0)];

// ───────── JWT check (ES256 via Supabase JWKS) ─────────
let jwks = { at: 0, keys: new Map() };
const b64url = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));

async function keyFor(env, kid) {
  const fresh = Date.now() - jwks.at < 10 * 60 * 1000;
  if (!fresh || !jwks.keys.has(kid)) {
    const res = await fetch(`${env.SUPABASE_URL}/auth/v1/.well-known/jwks.json`, { signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`jwks ${res.status}`);
    const { keys = [] } = await res.json();
    const map = new Map();
    for (const k of keys) {
      if (k.kty !== 'EC' || k.crv !== 'P-256' || !k.kid) continue;
      map.set(k.kid, await crypto.subtle.importKey('jwk', { kty: k.kty, crv: k.crv, x: k.x, y: k.y }, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']));
    }
    jwks = { at: Date.now(), keys: map };
  }
  return jwks.keys.get(kid) || null;
}

/** the token's claims if it is a valid, unexpired admin token from OUR Supabase project; otherwise null */
export async function verifyAdmin(env, token) {
  if (typeof token !== 'string' || token.length > 4096) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  try {
    const head = JSON.parse(new TextDecoder().decode(b64url(parts[0])));
    if (head.alg !== 'ES256' || typeof head.kid !== 'string') return null;
    const key = await keyFor(env, head.kid);
    if (!key) return null;
    const ok = await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, b64url(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
    if (!ok) return null;
    const c = JSON.parse(new TextDecoder().decode(b64url(parts[1])));
    const now = Math.floor(Date.now() / 1000);
    if (typeof c.exp !== 'number' || c.exp <= now + 5) return null;
    if (c.iss !== `${env.SUPABASE_URL}/auth/v1`) return null;
    if (c.aud !== 'authenticated' || c.role !== 'authenticated') return null;
    if (c.app_metadata?.role !== 'admin') return null;
    return c;
  } catch {
    return null;
  }
}

// ───────── Supabase Auth calls (publishable key only; the secret key is never needed) ─────────
export async function auth(env, path, { method = 'POST', body, token } = {}) {
  const headers = { apikey: env.SUPABASE_PUBLISHABLE_KEY, 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${env.SUPABASE_URL}/auth/v1/${path}`, {
    method, headers, body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(10000),
  });
  let data = null;
  try { data = await res.json(); } catch { /* empty body */ }
  return { ok: res.ok, status: res.status, data };
}

/**
 * The signed-in admin for this request, or null.
 * Returns { token, claims, setCookies } — setCookies is non-empty when the session was refreshed and must be
 * sent back on the response.
 */
export async function getSession(request, env) {
  const jar = readCookies(request);
  const claims = await verifyAdmin(env, jar[AT]);
  if (claims) return { token: jar[AT], claims, setCookies: [] };
  const rt = jar[RT];
  if (!rt || rt.length > 512 || !/^[\w-]+$/.test(rt)) return null;
  const r = await auth(env, 'token?grant_type=refresh_token', { body: { refresh_token: rt } });
  if (!r.ok || !r.data?.access_token) return null;
  const fresh = await verifyAdmin(env, r.data.access_token);
  if (!fresh) return null; // e.g. the admin role was removed: the old session dies here
  return { token: r.data.access_token, claims: fresh, setCookies: sessionCookies(r.data) };
}

export { AT, RT };
