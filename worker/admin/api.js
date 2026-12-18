// /api/admin/* — every dashboard action (security items 5, 7, 8, 11, 12, 15, 16, 17, 18, 33, 34).
//   • every POST: same-origin only (CSRF) + a small JSON body + a strict zod schema (unknown fields refused)
//   • every data route: a valid admin session (signature + expiry + role checked in session.js)
//   • the database is called WITH THE ADMIN'S OWN TOKEN, so the RLS policies still decide and the audit trigger
//     records who changed what. The Supabase secret key is not needed anywhere.
//   • login / reset: per-IP and per-email limits (approximate binding + exact database gate), Turnstile with a
//     hostname check, ONE generic error message
//   • errors to the browser are short Arabic sentences; details only in the worker logs
//   • after every successful change the site rebuilds itself (GitHub Actions → wrangler deploy)
import { z } from 'zod';
import { reply, sameOrigin, readJson, limited } from '../api.js';
import { auth, getSession, verifyAdmin, sessionCookies, clearCookies, readCookies, AT } from './session.js';
import { normalizeMsisdn, readNumbers, REASON_AR } from '../../src/lib/importer.ts';
import { detectPattern } from '../../src/lib/pattern.ts';

const MSG = {
  login: 'ما كدرنا ندخلك. تأكد من الإيميل وكلمة المرور وجرّب مرة ثانية.',
  forgot: 'إذا كان الإيميل مسجّل عدنا، راح يوصلك رابط خلال دقائق. افتحه من نفس الجهاز.',
  resetBad: 'الرابط انتهى أو انستخدم قبل. اطلب رابط جديد من صفحة الدخول.',
  slow: 'محاولات كثيرة. انتظر دقيقة وجرّب مرة ثانية.',
  bad: 'البيانات غير صحيحة.',
  origin: 'الطلب مرفوض.',
  auth: 'انتهت الجلسة. سجّل دخول مرة ثانية.',
  fail: 'صار خلل، جرّب مرة ثانية.',
  missing: 'غير موجود.',
  method: 'الطريقة غير مسموحة.',
  dup: 'هذا الرقم موجود من قبل.',
  gone: 'الرقم ما موجود (يمكن انحذف).',
};

const DB_ERR = {
  bad_number: 'الرقم لازم يكون آسياسيل: 077 وبعده 8 أرقام.',
  bad_title: 'العنوان طويل.',
  too_many: 'الأرقام المختارة كثيرة (الحد 60).',
  bad_rows: 'الملف كبير أو شكله غلط.',
};

const JSON_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'X-Robots-Tag': 'noindex, nofollow',
};
function json(status, data, cookies = []) {
  const h = new Headers(JSON_HEADERS);
  for (const c of cookies) h.append('Set-Cookie', c);
  return new Response(JSON.stringify(data), { status, headers: h });
}
const fail = (status, error, cookies) => json(status, { ok: false, error }, cookies);

// ───────── schemas (zod, strict: unknown fields are refused) ─────────
const uuid = z.uuid();
const price = z.number().int().min(1000).max(100_000_000_000).nullable();
const status = z.enum(['available', 'reserved', 'sold', 'hidden']);
const pattern = z.enum(['vip', 'repeated', 'sequence', 'regular']).nullable();
const email = z.string().trim().toLowerCase().email().max(254);
const turnstile = z.string().max(2048);

const S = {
  login: z.strictObject({ email, password: z.string().min(1).max(128), turnstile }),
  forgot: z.strictObject({ email, turnstile }),
  reset: z.strictObject({ token: z.string().min(20).max(4096), password: z.string().min(10).max(128) }),
  numberUpdate: z.strictObject({
    id: uuid,
    price: price.optional(),
    por: z.boolean().optional(),
    status: status.optional(),
    pattern_override: pattern.optional(),
  }).refine((o) => Object.keys(o).length > 1, 'nothing to change'),
  numberAdd: z.strictObject({ msisdn: z.string().min(1).max(32), price, por: z.boolean(), status }),
  bulkStatus: z.strictObject({ ids: z.array(uuid).min(1).max(200), status }),
  byId: z.strictObject({ id: uuid }),
  featured: z.strictObject({ ids: z.array(uuid).max(60).refine((a) => new Set(a).size === a.length, 'duplicates') }),
  settings: z.strictObject({
    whatsapp: z.string().max(20),
    new_days: z.number().int().min(1).max(90),
  }),
  import: z.strictObject({
    rows: z.array(z.array(z.union([z.string().max(80), z.number().finite(), z.boolean(), z.null()])).max(20)).min(1).max(5000),
  }),
};

async function body(request, schema, max = 4096) {
  const raw = await readJson(request, max);
  if (raw == null) return null;
  const r = schema.safeParse(raw);
  return r.success ? r.data : null;
}

// ───────── database with the admin's token (RLS applies) ─────────
async function db(env, token, path, { method = 'GET', data, prefer } = {}) {
  const headers = { apikey: env.SUPABASE_PUBLISHABLE_KEY, Authorization: `Bearer ${token}`, Accept: 'application/json' };
  if (data !== undefined) headers['Content-Type'] = 'application/json';
  if (prefer) headers.Prefer = prefer;
  const res = await fetch(`${env.SUPABASE_URL}/rest/v1/${path}`, {
    method, headers, body: data !== undefined ? JSON.stringify(data) : undefined, signal: AbortSignal.timeout(15000),
  });
  const text = await res.text();
  let out = null;
  try { out = text ? JSON.parse(text) : null; } catch { /* not json */ }
  if (!res.ok) {
    const e = new Error(`db ${method} ${path.split('?')[0]} → ${res.status} ${out?.code || ''} ${out?.message || ''}`);
    e.status = res.status; e.code = out?.code; e.dbMessage = out?.message;
    throw e;
  }
  return out;
}
const rpc = (env, token, fn, args) => db(env, token, `rpc/${fn}`, { method: 'POST', data: args });

/** a database error → the Arabic message the owner sees */
function dbError(e) {
  if (e.code === 'P0001' && DB_ERR[e.dbMessage]) return { status: 400, msg: DB_ERR[e.dbMessage] };
  if (e.code === '23505') return { status: 409, msg: MSG.dup };
  if (e.code === '42501' || e.status === 401 || e.status === 403) return { status: 401, msg: MSG.auth };
  if (e.code === '23514' || e.code === '22P02') return { status: 400, msg: MSG.bad };
  return null;
}

// ───────── automatic rebuild + deploy after a change ─────────
// GitHub Actions workflow `deploy.yml` (workflow_dispatch). Its concurrency group keeps one run going and only the
// newest one waiting, so ten quick price changes cost two builds, not ten.
function triggerDeploy(env, ctx) {
  if (!env.GITHUB_DEPLOY_TOKEN || !env.GITHUB_REPO) return;
  ctx.waitUntil(
    fetch(`https://api.github.com/repos/${env.GITHUB_REPO}/actions/workflows/deploy.yml/dispatches`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.GITHUB_DEPLOY_TOKEN}`,
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'numbers-world-dashboard',
      },
      body: JSON.stringify({ ref: env.GITHUB_BRANCH || 'main' }),
      signal: AbortSignal.timeout(10000),
    }).then((r) => { if (!r.ok) console.error(`deploy trigger: GitHub answered ${r.status}`); })
      .catch((e) => console.error('deploy trigger:', e && e.message)),
  );
}

// Cloudflare's published Turnstile test secrets (local dev only): they answer for a dummy hostname
const testTurnstile = (env) => /^[123]x0{20,}/.test(env.TURNSTILE_SECRET || '');

// ───────── exact attempt limit (phase 7) ─────────
// The rate-limit binding above is approximate (per location, eventually consistent). This one is exact: the database
// counts attempts per email and per IP (10 and 30 per 15 minutes, migration 0007). Only SHA-256 hashes leave the
// worker, with the same secret token as the counters. Fails closed: no answer from the database = no attempt.
const sha256 = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))]
  .map((x) => x.toString(16).padStart(2, '0')).join('');
async function gate(env, request, email) {
  if (!env.VIEW_TOKEN) {
    if (testTurnstile(env)) return true; // local dev (.dev.vars has no VIEW_TOKEN)
    console.error('admin: VIEW_TOKEN missing, sign-in gate closed');
    return false;
  }
  try {
    const r = await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/login_gate`, {
      method: 'POST',
      headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        p_email_key: `e:${await sha256(email)}`,
        p_ip_key: `i:${await sha256(request.headers.get('CF-Connecting-IP') || 'unknown')}`,
        p_token: env.VIEW_TOKEN,
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!r.ok) { console.error(`login gate: Supabase answered ${r.status}`); return false; }
    return (await r.json()) === true;
  } catch (e) {
    console.error('login gate:', e && e.message);
    return false;
  }
}

// ───────── Turnstile ─────────
async function human(env, token, request) {
  if (!env.TURNSTILE_SECRET) {
    console.error('admin: TURNSTILE_SECRET missing, refusing sign-in');
    return false;
  }
  const form = new FormData();
  form.append('secret', env.TURNSTILE_SECRET);
  form.append('response', token);
  const ip = request.headers.get('CF-Connecting-IP');
  if (ip) form.append('remoteip', ip);
  try {
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form, signal: AbortSignal.timeout(8000) });
    const d = await r.json();
    if (d.success !== true) {
      // Cloudflare's reason only (never the token or the secret): "invalid-input-secret" / "invalid-input-response" on
      // every try = TURNSTILE_SECRET is not this widget's key (it blocked the owner's first sign-in, 1 Dec 2026)
      const why = Array.isArray(d['error-codes']) ? d['error-codes'].map(String).join(', ').slice(0, 200) : '';
      console.error(`turnstile: refused (${why || 'no reason given'})`);
      return false;
    }
    // the token must have been solved on THIS site (Cloudflare's recommended hostname check)
    if (!testTurnstile(env) && d.hostname !== new URL(request.url).hostname) {
      console.error(`turnstile: token for ${d.hostname}, not this site`);
      return false;
    }
    return true;
  } catch (e) {
    console.error('turnstile:', e && e.message);
    return false;
  }
}

// ───────── sign in / out / reset ─────────
async function login(request, env) {
  if (await limited(env, request, 'LOGIN_LIMITER')) return fail(429, MSG.slow);
  const b = await body(request, S.login, 4096);
  if (!b) return fail(400, MSG.login);
  if (await limited(env, request, 'LOGIN_LIMITER', `email:${b.email}`)) return fail(429, MSG.slow);
  // Turnstile first, then the exact count: only human-checked attempts count, so nobody can lock the owner out by
  // spamming his email without passing the check
  if (!(await human(env, b.turnstile, request))) return fail(400, MSG.login);
  if (!(await gate(env, request, b.email))) return fail(429, MSG.slow);
  const r = await auth(env, 'token?grant_type=password', { body: { email: b.email, password: b.password } });
  if (!r.ok || !r.data?.access_token) return fail(400, MSG.login);
  if (!(await verifyAdmin(env, r.data.access_token))) {
    // a real account without the admin role: same message, and its session is closed at once
    await auth(env, 'logout?scope=local', { token: r.data.access_token });
    return fail(400, MSG.login);
  }
  return json(200, { ok: true }, sessionCookies(r.data));
}

async function logout(request, env) {
  const token = readCookies(request)[AT];
  if (token) await auth(env, 'logout?scope=local', { token }).catch(() => {});
  return json(200, { ok: true }, clearCookies());
}

async function forgot(request, env) {
  if (await limited(env, request, 'LOGIN_LIMITER')) return fail(429, MSG.slow);
  const b = await body(request, S.forgot, 4096);
  if (!b) return fail(400, MSG.bad);
  if (await limited(env, request, 'LOGIN_LIMITER', `email:${b.email}`)) return fail(429, MSG.slow);
  if (!(await human(env, b.turnstile, request))) return fail(400, MSG.bad);
  if (!(await gate(env, request, b.email))) return fail(429, MSG.slow);
  // the link may only come back to THIS site's reset page (Supabase also checks its redirect allowlist)
  const back = `${new URL(request.url).origin}/admin/reset`;
  const r = await auth(env, `recover?redirect_to=${encodeURIComponent(back)}`, { body: { email: b.email } });
  if (!r.ok) console.error(`forgot: Supabase answered ${r.status}`);
  return json(200, { ok: true, message: MSG.forgot }); // same answer whether the email exists or not
}

async function reset(request, env) {
  if (await limited(env, request, 'LOGIN_LIMITER')) return fail(429, MSG.slow);
  const b = await body(request, S.reset, 8192);
  if (!b) return fail(400, 'كلمة المرور لازم تكون 10 حروف أو أكثر.');
  const claims = await verifyAdmin(env, b.token);
  // the token must come from a reset link (one-time, short-lived), not from an ordinary session
  const viaLink = Array.isArray(claims?.amr) && claims.amr.some((a) => a && (a.method === 'recovery' || a.method === 'otp'));
  if (!claims || !viaLink) return fail(400, MSG.resetBad);
  const r = await auth(env, 'user', { method: 'PUT', token: b.token, body: { password: b.password } });
  if (!r.ok) {
    console.error(`reset: Supabase answered ${r.status} ${r.data?.error_code || ''}`);
    const weak = r.data?.error_code === 'weak_password' || r.data?.error_code === 'same_password';
    return fail(400, weak ? 'اختار كلمة مرور أقوى ومختلفة عن القديمة.' : MSG.resetBad);
  }
  // sign out every device; the owner signs in again with the new password
  await auth(env, 'logout?scope=global', { token: b.token }).catch(() => {});
  return json(200, { ok: true }, clearCookies());
}

// ───────── data routes (need the admin session) ─────────
const NUMBER_FIELDS = 'id,msisdn,price,price_on_request,pattern,pattern_override,status,is_featured,featured_order,created_at,updated_at';

async function data(_req, env, s) {
  const [numbers, settings] = await Promise.all([
    db(env, s.token, `numbers?select=${NUMBER_FIELDS}&order=created_at.asc,msisdn.asc&limit=20000`),
    db(env, s.token, 'settings?select=whatsapp,new_days,updated_at'),
  ]);
  return { numbers, settings: settings?.[0] ?? null, email: s.claims.email ?? null };
}

async function numberUpdate(request, env, s, ctx) {
  const b = await body(request, S.numberUpdate);
  if (!b) return fail(400, MSG.bad);
  const { id, por, ...rest } = b;
  const patch = { ...rest };
  if (por !== undefined) patch.price_on_request = por;
  const rows = await db(env, s.token, `numbers?id=eq.${id}&select=${NUMBER_FIELDS}`, { method: 'PATCH', data: patch, prefer: 'return=representation' });
  if (!rows?.length) return fail(404, MSG.gone);
  triggerDeploy(env, ctx);
  return { number: rows[0] };
}

async function numberAdd(request, env, s, ctx) {
  const b = await body(request, S.numberAdd);
  if (!b) return fail(400, MSG.bad);
  const m = normalizeMsisdn(b.msisdn);
  if (!m.ok) return fail(400, REASON_AR[m.reason]);
  const rows = await db(env, s.token, `numbers?select=${NUMBER_FIELDS}`, {
    method: 'POST',
    data: { msisdn: m.msisdn, price: b.price, price_on_request: b.por, status: b.status, pattern: detectPattern(m.msisdn) },
    prefer: 'return=representation',
  });
  triggerDeploy(env, ctx);
  return { number: rows[0] };
}

async function bulkStatus(request, env, s, ctx) {
  const b = await body(request, S.bulkStatus, 16384);
  if (!b) return fail(400, MSG.bad);
  const rows = await db(env, s.token, `numbers?id=in.(${b.ids.join(',')})&select=id,status`, { method: 'PATCH', data: { status: b.status }, prefer: 'return=representation' });
  triggerDeploy(env, ctx);
  return { changed: rows?.length ?? 0 };
}

async function numberDelete(request, env, s, ctx) {
  const b = await body(request, S.byId);
  if (!b) return fail(400, MSG.bad);
  const rows = await db(env, s.token, `numbers?id=eq.${b.id}&select=id`, { method: 'DELETE', prefer: 'return=representation' });
  if (!rows?.length) return fail(404, MSG.gone);
  triggerDeploy(env, ctx);
  return { deleted: b.id };
}

async function featured(request, env, s, ctx) {
  const b = await body(request, S.featured, 8192);
  if (!b) return fail(400, MSG.bad);
  await rpc(env, s.token, 'admin_set_featured', { p_ids: b.ids });
  triggerDeploy(env, ctx);
  return { ok: true };
}

/** "07701234567" / "+964 770 123 4567" / "9647701234567" → "9647701234567" (the wa.me form), or null */
function waNumber(v) {
  let d = String(v).replace(/[٠-٩]/g, (c) => String(c.charCodeAt(0) - 0x660)).replace(/\D/g, '');
  if (d.startsWith('00964')) d = d.slice(5); else if (d.startsWith('964')) d = d.slice(3);
  if (d.length === 10 && d.startsWith('7')) d = '0' + d;
  return /^07[3-9][0-9]{8}$/.test(d) ? '964' + d.slice(1) : null;
}

async function settings(request, env, s, ctx) {
  const b = await body(request, S.settings);
  if (!b) return fail(400, MSG.bad);
  const whatsapp = waNumber(b.whatsapp);
  if (!whatsapp) return fail(400, 'رقم الواتساب غير صحيح. اكتبه مثل 07701234567.');
  const rows = await db(env, s.token, 'settings?id=eq.true&select=whatsapp,new_days,updated_at', {
    method: 'PATCH', data: { whatsapp, new_days: b.new_days }, prefer: 'return=representation',
  });
  triggerDeploy(env, ctx);
  return { settings: rows?.[0] ?? null };
}

async function stats(_req, env, s) {
  return { stats: await rpc(env, s.token, 'admin_stats', {}) };
}

async function log(_req, env, s) {
  const rows = await db(env, s.token, 'admin_audit_log?select=id,actor_email,action,table_name,msisdn,old_data,new_data,created_at&order=created_at.desc&limit=150');
  return { log: rows };
}

/** latest automatic update of the public site (needs the GitHub token; otherwise "unknown") */
async function deploy(_req, env) {
  if (!env.GITHUB_DEPLOY_TOKEN || !env.GITHUB_REPO) return { deploy: null };
  const r = await fetch(`https://api.github.com/repos/${env.GITHUB_REPO}/actions/workflows/deploy.yml/runs?per_page=1`, {
    headers: { Authorization: `Bearer ${env.GITHUB_DEPLOY_TOKEN}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'numbers-world-dashboard' },
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) { console.error(`deploy status: GitHub answered ${r.status}`); return { deploy: null }; }
  const run = (await r.json()).workflow_runs?.[0];
  return { deploy: run ? { status: run.status, conclusion: run.conclusion, at: run.updated_at } : null };
}

// ───────── Excel / CSV import ─────────
// The FILE is read in the browser (type, size and row count checked there); only its cell values come here,
// as plain strings/numbers, and the server checks every row again with the same rules as the CLI import.
// No spreadsheet parser runs on the server at all (nothing to exploit with a crafted file).
const LIST_CAP = 400;
async function importCheck(request, env, s) {
  const b = await body(request, S.import, 1_500_000);
  if (!b) return { error: fail(400, 'الملف كبير أو شكله غلط (الحد 5000 سطر).') };
  const existing = await db(env, s.token, 'numbers?select=msisdn,price,price_on_request,status&limit=20000');
  const have = new Map(existing.map((n) => [n.msisdn, n]));
  const r = readNumbers(b.rows);
  const added = [], updated = [];
  let same = 0;
  for (const x of r.ok) {
    const old = have.get(x.msisdn);
    if (!old) { added.push(x); continue; }
    const price = x.price ?? old.price;
    const por = x.price != null ? false : x.priceOnRequest ? true : old.price_on_request;
    if (price !== old.price || por !== old.price_on_request) updated.push({ ...x, oldPrice: old.price, oldPor: old.price_on_request });
    else same++;
  }
  const apply = r.ok.map((x) => ({ msisdn: x.msisdn, price: x.price, por: x.priceOnRequest, pattern: detectPattern(x.msisdn) }));
  return {
    apply,
    preview: {
      priceColumn: r.priceColumn != null, thousands: r.thousands, total: r.ok.length,
      counts: { added: added.length, updated: updated.length, same, rejected: r.rejected.length, duplicates: r.duplicates.length, unclear: r.unclearPrices.length },
      added: added.slice(0, LIST_CAP), updated: updated.slice(0, LIST_CAP),
      rejected: r.rejected.slice(0, LIST_CAP).map((x) => ({ row: x.row, value: x.value, reason: REASON_AR[x.reason] })),
      duplicates: r.duplicates.slice(0, LIST_CAP), unclear: r.unclearPrices.slice(0, LIST_CAP),
    },
  };
}

async function importPreview(request, env, s) {
  const r = await importCheck(request, env, s);
  return r.error || { preview: r.preview };
}

async function importApply(request, env, s, ctx) {
  const r = await importCheck(request, env, s);
  if (r.error) return r.error;
  if (!r.apply.length) return fail(400, 'ماكو ولا سطر سليم بالملف.');
  const result = await rpc(env, s.token, 'admin_import_numbers', { p_rows: r.apply });
  triggerDeploy(env, ctx);
  return { result };
}

// ───────── router ─────────
// [method, handler, needs session]
const ROUTES = {
  '/api/admin/login': ['POST', login, false],
  '/api/admin/logout': ['POST', logout, false],
  '/api/admin/forgot': ['POST', forgot, false],
  '/api/admin/reset': ['POST', reset, false],
  '/api/admin/data': ['GET', data, true],
  '/api/admin/number': ['POST', numberUpdate, true],
  '/api/admin/number/add': ['POST', numberAdd, true],
  '/api/admin/number/delete': ['POST', numberDelete, true],
  '/api/admin/number/status': ['POST', bulkStatus, true],
  '/api/admin/featured': ['POST', featured, true],
  '/api/admin/settings': ['POST', settings, true],
  '/api/admin/stats': ['GET', stats, true],
  '/api/admin/log': ['GET', log, true],
  '/api/admin/deploy': ['GET', deploy, true],
  '/api/admin/import/preview': ['POST', importPreview, true],
  '/api/admin/import/apply': ['POST', importApply, true],
};

export async function handleAdminApi(request, env, ctx) {
  const { pathname } = new URL(request.url);
  const route = ROUTES[pathname];
  if (!route) return reply(404, MSG.missing);
  const [method, handler, needsSession] = route;
  if (request.method !== method) return fail(405, MSG.method);
  // CSRF: every POST must come from this site's own pages
  if (method === 'POST' && !sameOrigin(request, env)) return fail(403, MSG.origin);
  if (!env.SUPABASE_URL || !env.SUPABASE_PUBLISHABLE_KEY) { console.error('admin: Supabase vars missing'); return fail(500, MSG.fail); }
  let s = null;
  try {
    if (needsSession) {
      s = await getSession(request, env);
      if (!s) return fail(401, MSG.auth, clearCookies());
    }
    const out = await handler(request, env, s, ctx);
    if (out instanceof Response) {
      if (s?.setCookies.length) for (const c of s.setCookies) out.headers.append('Set-Cookie', c);
      return out;
    }
    return json(200, { ok: true, ...out }, s?.setCookies ?? []);
  } catch (e) {
    const known = dbError(e);
    if (known) {
      if (known.status >= 500 || known.status === 401) console.error(`admin ${pathname}:`, e.message);
      return fail(known.status, known.msg, known.status === 401 ? clearCookies() : s?.setCookies ?? []);
    }
    console.error(`admin ${pathname}:`, e && (e.stack || e.message || e));
    return fail(500, MSG.fail, s?.setCookies ?? []);
  }
}
