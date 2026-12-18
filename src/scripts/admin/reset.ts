// /admin/reset: read the one-time token from the #fragment, remove it from the address bar, set the new password.
const hash = new URLSearchParams(location.hash.slice(1));
const token = hash.get('access_token') || '';
const linkError = hash.get('error_code') || hash.get('error');
history.replaceState(null, '', location.pathname); // the token never stays in the address bar or history

const form = document.querySelector<HTMLFormElement>('[data-reset]')!;
const msg = form.querySelector<HTMLElement>('[data-msg]')!;
const btn = form.querySelector<HTMLButtonElement>('[type="submit"]')!;
const say = (text: string, ok = false) => { msg.textContent = text; msg.className = `msg ${ok ? 'is-ok' : 'is-err'}`; };

if (!token || linkError || hash.get('type') !== 'recovery') {
  say('الرابط انتهى أو انستخدم قبل. اطلب رابط جديد من صفحة الدخول.');
  form.querySelectorAll('input, [type="submit"]').forEach((el) => ((el as HTMLInputElement).disabled = true));
}

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = new FormData(form);
  const password = String(f.get('password') || '');
  if (password.length < 10) return say('كلمة المرور لازم تكون 10 حروف أو أكثر.');
  if (password !== String(f.get('again') || '')) return say('الكلمتين مو نفس الشي.');
  btn.disabled = true;
  try {
    const res = await fetch('/api/admin/reset', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, credentials: 'same-origin',
      body: JSON.stringify({ token, password }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.ok !== false) {
      say('انحفظت كلمة المرور. سجّل دخول بيها هسه.', true);
      form.querySelectorAll('input').forEach((el) => (el.disabled = true));
      setTimeout(() => location.replace('/admin/login'), 1800);
      return;
    }
    say(data.error || 'صار خلل، جرّب مرة ثانية.');
  } catch {
    say('ماكو اتصال. تأكد من الإنترنت وجرّب مرة ثانية.');
  }
  btn.disabled = false;
});
