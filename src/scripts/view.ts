// Counts one view of a number's page (contract item 14, «الأكثر مشاهدة» in the dashboard).
// Once per number per browser tab session, sent after the page has settled so it never slows the page down.
// Nothing about the visitor is sent: just the number. The server checks the origin, limits requests per IP,
// and validates the number (worker/index.js → /api/view).
export function countView() {
  const m = document.querySelector<HTMLElement>('[data-view]')?.dataset.view;
  if (!m || !/^07\d{9}$/.test(m)) return;
  const key = `aw:viewed:${m}`;
  try { if (sessionStorage.getItem(key)) return; sessionStorage.setItem(key, '1'); } catch { /* private mode: still count */ }
  const send = () => {
    fetch('/api/view', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ m }),
      keepalive: true,
      credentials: 'omit',
    }).catch(() => { /* a lost count is fine */ });
  };
  const idle = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
  idle ? idle(send, { timeout: 4000 }) : setTimeout(send, 1500);
}
