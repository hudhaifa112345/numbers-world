// Sign-in + "forgot password" on /admin/login. Talks only to /api/admin/* (same origin); the session cookie is
// HttpOnly, so nothing secret is ever readable here.
// Turnstile (security items 11, 33): one widget, rendered inside whichever form is showing. Its script comes
// straight from challenges.cloudflare.com (allowed by the /admin CSP; Cloudflare changes that file, so no SRI).

type TS = {
  render: (el: HTMLElement, o: Record<string, unknown>) => string;
  reset: (id?: string) => void;
  remove: (id?: string) => void;
};
const w = window as Window & { turnstile?: TS };

const box = document.querySelector<HTMLElement>('[data-turnstile]')!;
const siteKey = box.dataset.sitekey || '';
let widget: string | null = null;
let token = '';

function mountTurnstile(pane: HTMLElement) {
  const slot = pane.querySelector<HTMLElement>('[data-ts-slot]');
  if (!slot) return;
  slot.append(box);
  if (!w.turnstile || !siteKey) return;
  if (widget) w.turnstile.remove(widget);
  token = '';
  widget = w.turnstile.render(box, {
    sitekey: siteKey, theme: 'dark', language: 'ar', action: pane.dataset.pane,
    callback: (t: string) => { token = t; },
    'expired-callback': () => { token = ''; },
    'error-callback': () => { token = ''; },
  });
}
const resetTurnstile = () => { token = ''; if (w.turnstile && widget) w.turnstile.reset(widget); };

const panes = [...document.querySelectorAll<HTMLElement>('[data-pane]')];
const show = (name: string) => {
  for (const p of panes) p.hidden = p.dataset.pane !== name;
  const pane = panes.find((p) => p.dataset.pane === name)!;
  mountTurnstile(pane);
  pane.querySelector<HTMLInputElement>('input')?.focus();
};
document.querySelectorAll<HTMLButtonElement>('[data-show]').forEach((b) => b.addEventListener('click', () => show(b.dataset.show!)));

// the Turnstile script loads async: render as soon as it is there
(function waitForTurnstile(tries = 0) {
  if (w.turnstile) return mountTurnstile(panes.find((p) => !p.hidden)!);
  if (tries < 100) setTimeout(() => waitForTurnstile(tries + 1), 100);
})();

async function post(path: string, body: unknown) {
  const res = await fetch(path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), credentials: 'same-origin',
  });
  let data: { ok?: boolean; error?: string; message?: string } = {};
  try { data = await res.json(); } catch { /* empty */ }
  return { ok: res.ok && data.ok !== false, data };
}

function wire(form: HTMLFormElement, run: (f: FormData) => Promise<void>) {
  const btn = form.querySelector<HTMLButtonElement>('[type="submit"]')!;
  const msg = form.querySelector<HTMLElement>('[data-msg]')!;
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    msg.textContent = ''; msg.className = 'msg';
    if (!form.checkValidity()) { msg.textContent = 'عبّي الخانات كاملة.'; msg.classList.add('is-err'); return; }
    if (!token) { msg.textContent = 'لحظة، نتأكد إنك مو روبوت… جرّب بعد ثواني.'; msg.classList.add('is-err'); return; }
    btn.disabled = true;
    try { await run(new FormData(form)); } catch { msg.textContent = 'ماكو اتصال. تأكد من الإنترنت وجرّب مرة ثانية.'; msg.classList.add('is-err'); }
    finally { btn.disabled = false; }
  });
  return msg;
}

const loginForm = document.querySelector<HTMLFormElement>('[data-login]')!;
const loginMsg = wire(loginForm, async (f) => {
  const r = await post('/api/admin/login', { email: String(f.get('email') || ''), password: String(f.get('password') || ''), turnstile: token });
  if (r.ok) { loginMsg.textContent = 'أهلاً بيك…'; loginMsg.classList.add('is-ok'); location.replace('/admin'); return; }
  loginMsg.textContent = r.data.error || 'ما كدرنا ندخلك. جرّب مرة ثانية.'; loginMsg.classList.add('is-err');
  (loginForm.elements.namedItem('password') as HTMLInputElement).value = '';
  resetTurnstile();
});

const forgotForm = document.querySelector<HTMLFormElement>('[data-forgot]')!;
const forgotMsg = wire(forgotForm, async (f) => {
  const r = await post('/api/admin/forgot', { email: String(f.get('email') || ''), turnstile: token });
  forgotMsg.textContent = r.ok ? (r.data.message || 'إذا كان الإيميل مسجّل، راح يوصلك رابط.') : (r.data.error || 'صار خلل، جرّب مرة ثانية.');
  forgotMsg.classList.add(r.ok ? 'is-ok' : 'is-err');
  resetTurnstile();
});
