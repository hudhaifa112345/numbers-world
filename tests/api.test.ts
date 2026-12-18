// /api/view guards (security items 5, 12, 15, 33, 34): origin, method, size, validation, rate limit, generic errors.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleApi } from '../worker/api.js';

const SITE = 'https://new-site.invalid'; // TODO: the new site's link
const calls: { url: string; body: string }[] = [];
const realFetch = globalThis.fetch;
globalThis.fetch = (async (url: string, init: RequestInit) => {
  calls.push({ url: String(url), body: String(init?.body) });
  return new Response(null, { status: 204 });
}) as typeof fetch;

const env = (over: Record<string, unknown> = {}) => ({
  SUPABASE_URL: 'https://db.example', SUPABASE_PUBLISHABLE_KEY: 'pk', VIEW_TOKEN: 't'.repeat(64),
  VIEW_LIMITER: { limit: async () => ({ success: true }) }, ...over,
});
const ctx = () => { const jobs: Promise<unknown>[] = []; return { jobs, waitUntil: (p: Promise<unknown>) => jobs.push(p) }; };
const req = (body: unknown, headers: Record<string, string> = {}, method = 'POST', path = '/api/view') =>
  new Request(SITE + path, {
    method,
    headers: { Origin: SITE, 'Content-Type': 'application/json', ...headers },
    body: method === 'GET' ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
  });
const errorOf = async (r: Response) => (await r.json()).error as string;

test('a valid view from the site is counted after replying 204', async () => {
  calls.length = 0;
  const c = ctx();
  const r = await handleApi(req({ m: '07816616161' }), env(), c);
  assert.equal(r.status, 204);
  await Promise.all(c.jobs);
  assert.equal(calls.length, 1);
  assert.match(calls[0].url, /\/rest\/v1\/rpc\/record_view$/);
  assert.deepEqual(JSON.parse(calls[0].body), { p_msisdn: '07816616161', p_token: 't'.repeat(64) });
});

test('another site (or no Origin) is refused', async () => {
  assert.equal((await handleApi(req({ m: '07816616161' }, { Origin: 'https://evil.example' }), env(), ctx())).status, 403);
  const noOrigin = new Request(SITE + '/api/view', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"m":"07816616161"}' });
  assert.equal((await handleApi(noOrigin, env(), ctx())).status, 403);
});

test('no CORS header is ever sent', async () => {
  const r = await handleApi(req({ m: '07816616161' }, { Origin: 'https://evil.example' }), env(), ctx());
  assert.equal(r.headers.get('Access-Control-Allow-Origin'), null);
});

test('only POST', async () => {
  assert.equal((await handleApi(req(null, {}, 'GET'), env(), ctx())).status, 405);
});

test('bad input is refused with a generic Arabic message', async () => {
  for (const body of [{ m: '0781661616' }, { m: '07816616161x' }, { m: 7816616161 }, { m: '07816616161', extra: 1 }, [], 'not json', { m: '<script>' }]) {
    const r = await handleApi(req(body), env(), ctx());
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.equal(await errorOf(r), 'الطلب غير صالح.');
  }
});

test('a big body or a non-JSON type is refused', async () => {
  assert.equal((await handleApi(req({ m: '07816616161', pad: 'x'.repeat(500) }), env(), ctx())).status, 400);
  assert.equal((await handleApi(req('m=07816616161', { 'Content-Type': 'application/x-www-form-urlencoded' }), env(), ctx())).status, 400);
});

test('rate limited per IP', async () => {
  const r = await handleApi(req({ m: '07816616161' }), env({ VIEW_LIMITER: { limit: async () => ({ success: false }) } }), ctx());
  assert.equal(r.status, 429);
  assert.equal(await errorOf(r), 'طلبات كثيرة، جرّب بعد شوية.');
});

test('unknown /api path → 404, and a crash never leaks details', async () => {
  assert.equal((await handleApi(req({}, {}, 'POST', '/api/nope'), env(), ctx())).status, 404);
  const boom = env({ VIEW_LIMITER: { limit: async () => { throw new Error('secret detail'); } } });
  const r = await handleApi(req({ m: '07816616161' }), boom, ctx());
  assert.equal(r.status, 500);
  const text = await r.text();
  assert.ok(!text.includes('secret detail'));
});

test.after(() => { globalThis.fetch = realFetch; });
