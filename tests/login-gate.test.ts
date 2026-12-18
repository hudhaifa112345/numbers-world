// Phase 7: dashboard sign-in guards (security items 11, 33): exact database gate + Turnstile hostname check.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleAdminApi } from '../worker/admin/api.js';

const SITE = 'https://new-site.invalid'; // TODO: the new site's link
const HOST = new URL(SITE).hostname;
type Call = { url: string; body: string };
let calls: Call[] = [];
let gateAnswer: unknown = true;
let tsHost = HOST;
globalThis.fetch = (async (url: string, init: RequestInit) => {
  const u = String(url);
  calls.push({ url: u, body: typeof init?.body === 'string' ? init.body : '' });
  if (u.endsWith('/rpc/login_gate')) return Response.json(gateAnswer);
  if (u.includes('turnstile')) return Response.json({ success: true, hostname: tsHost });
  if (u.includes('/auth/v1/token')) return Response.json({ error: 'invalid_grant' }, { status: 400 });
  return new Response(null, { status: 204 });
}) as typeof fetch;

const env = (over: Record<string, unknown> = {}) => ({
  SUPABASE_URL: 'https://db.example', SUPABASE_PUBLISHABLE_KEY: 'pk', VIEW_TOKEN: 't'.repeat(64),
  TURNSTILE_SECRET: '0x4AAAAAAA-real-looking-secret',
  LOGIN_LIMITER: { limit: async () => ({ success: true }) }, ...over,
});
const ctx = { waitUntil: () => {} };
const login = (email = 'Owner@Example.com') => new Request(`${SITE}/api/admin/login`, {
  method: 'POST',
  headers: { Origin: SITE, 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.7' },
  body: JSON.stringify({ email, password: 'wrongpassword1', turnstile: 'tok' }),
});
const reset = () => { calls = []; gateAnswer = true; tsHost = HOST; };

test('the gate gets only hashes of the email and IP, plus the token', async () => {
  reset();
  await handleAdminApi(login(), env(), ctx);
  const g = calls.find((c) => c.url.endsWith('/rpc/login_gate'));
  assert.ok(g, 'gate was called');
  const b = JSON.parse(g.body);
  assert.match(b.p_email_key, /^e:[0-9a-f]{64}$/);
  assert.match(b.p_ip_key, /^i:[0-9a-f]{64}$/);
  assert.equal(b.p_token, 't'.repeat(64));
  assert.ok(!g.body.includes('owner@example.com') && !g.body.includes('203.0.113.7'), 'no raw email or IP leaves the worker');
});

test('gate says no → 429 and the password is never checked', async () => {
  reset(); gateAnswer = false;
  const r = await handleAdminApi(login(), env(), ctx);
  assert.equal(r.status, 429);
  assert.ok(!calls.some((c) => c.url.includes('/auth/v1/')));
});

test('without a passed Turnstile the attempt is not even counted (no lock-out by spamming the owner email)', async () => {
  reset();
  const failTs = globalThis.fetch;
  globalThis.fetch = (async (url: string, init: RequestInit) => String(url).includes('turnstile')
    ? Response.json({ success: false }) : failTs(url, init)) as typeof fetch;
  const r = await handleAdminApi(login(), env(), ctx);
  globalThis.fetch = failTs;
  assert.equal(r.status, 400);
  assert.ok(!calls.some((c) => c.url.endsWith('/rpc/login_gate')), 'gate not called');
});

test('gate unreachable or token missing → closed (429)', async () => {
  reset(); gateAnswer = { message: 'boom' };
  assert.equal((await handleAdminApi(login(), env(), ctx)).status, 429);
  reset();
  assert.equal((await handleAdminApi(login(), env({ VIEW_TOKEN: undefined }), ctx)).status, 429);
});

test('a Turnstile token solved on another site is refused', async () => {
  reset(); tsHost = 'evil.example';
  const r = await handleAdminApi(login(), env(), ctx);
  assert.equal(r.status, 400);
  assert.ok(!calls.some((c) => c.url.includes('/auth/v1/token')), 'password never checked');
});

test('right hostname → the password is checked (and a wrong one gets the one generic message)', async () => {
  reset();
  const r = await handleAdminApi(login(), env(), ctx);
  assert.equal(r.status, 400);
  assert.ok(calls.some((c) => c.url.includes('/auth/v1/token')));
  assert.match((await r.json()).error, /ما كدرنا ندخلك/);
});

test('forgot-password goes through the same gate', async () => {
  reset(); gateAnswer = false;
  const r = await handleAdminApi(new Request(`${SITE}/api/admin/forgot`, {
    method: 'POST', headers: { Origin: SITE, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'owner@example.com', turnstile: 'tok' }),
  }), env(), ctx);
  assert.equal(r.status, 429);
});
