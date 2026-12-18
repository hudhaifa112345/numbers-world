// Site-wide behaviour: the top bar (scrolled / hidden / gliding light), the phone links row,
// scroll progress, scroll reveals, favourites (kept on this device), the light that follows the pointer on cards.
import { reduced } from './env';
import { onScroll } from './scroll';

// ── top bar: always on screen (owner's request), turns solid after the first scroll ──
const nav = document.querySelector<HTMLElement>('[data-nav]');
let lastY = scrollY, navTick = false;
const updateNav = () => {
  navTick = false;
  const y = scrollY;
  nav?.classList.toggle('is-scrolled', y > 24);
  lastY = y;
};
onScroll(updateNav);

// ── sky: the star layers stay still (a scroll-driven drift cost a frame on weak computers) ──

// ── phone links row: the open page is brought into view, and a fade shows when more links are off to the side ──
const links = document.querySelector<HTMLElement>('[data-navlinks]');
if (links) {
  const cur = links.querySelector<HTMLElement>('[aria-current="page"]');
  const edge = () => nav?.classList.toggle('has-more', links.scrollWidth - links.clientWidth - Math.abs(links.scrollLeft) > 4);
  const center = () => {
    if (cur && links.scrollWidth > links.clientWidth) {
      const l = links.getBoundingClientRect(), c = cur.getBoundingClientRect();
      links.scrollLeft += (c.left + c.width / 2) - (l.left + l.width / 2);
    }
    edge();
  };
  center();
  document.fonts?.ready.then(center); // the link widths change once the Thmanyah font is in
  links.addEventListener('scroll', edge, { passive: true });
  addEventListener('resize', edge);
}

// ── «رجوع»: back to the page the visitor came from, with its place in the list and its choices; when they came
//    from outside (Google, WhatsApp, a new tab) there is nothing of ours behind, so it opens the page above.
//    history.state.inside is decided once per history entry, the first time it opens, so it stays true after
//    coming back to it. Opening the page above REPLACES this one, otherwise the two would point at each other. ──
{
  const UP = 'aw:up';
  const ours = () => { try { return new URL(document.referrer).origin === location.origin; } catch { return false; } };
  if (typeof history.state?.inside !== 'boolean') {
    let up: string | null = null;
    try { up = sessionStorage.getItem(UP); sessionStorage.removeItem(UP); } catch { /* private mode */ }
    history.replaceState({ ...history.state, inside: history.length > 1 && up !== location.pathname && ours() }, '');
  }
  document.querySelector<HTMLAnchorElement>('[data-back]')?.addEventListener('click', (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; // opening it in a new tab
    e.preventDefault();
    const link = e.currentTarget as HTMLAnchorElement;
    if (history.state?.inside) { history.back(); return; }
    try { sessionStorage.setItem(UP, link.pathname); } catch { /* private mode */ }
    location.replace(link.href);
  });
}

// ── reveals ──
const io = new IntersectionObserver((entries) => {
  for (const en of entries) if (en.isIntersecting) { en.target.classList.add('is-in'); io.unobserve(en.target); }
}, { threshold: .15, rootMargin: '0px 0px -6% 0px' });
document.querySelectorAll('[data-reveal]').forEach((el) => io.observe(el));

// ── favourites: kept on this device (localStorage), still there on the next visit ──
const KEY = 'aw:favs';
const read = (): string[] => { try { return JSON.parse(localStorage.getItem(KEY) || '[]'); } catch { return []; } };
const write = (v: string[]) => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* private mode */ } };
const syncFavs = (bump = false) => {
  const favs = new Set(read());
  document.querySelectorAll<HTMLButtonElement>('[data-fav]').forEach((b) => b.setAttribute('aria-pressed', String(favs.has(b.dataset.fav!))));
  const c = document.querySelector<HTMLElement>('[data-fav-count]');
  if (c) {
    c.hidden = favs.size === 0; c.textContent = String(favs.size);
    if (bump && !reduced) { c.classList.remove('is-bump'); void c.offsetWidth; c.classList.add('is-bump'); }
  }
};
document.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-fav]');
  if (!b) return;
  const id = b.dataset.fav!, favs = new Set(read());
  favs.has(id) ? favs.delete(id) : favs.add(id);
  write([...favs]); syncFavs(true);
});
syncFavs();
(window as unknown as { syncFavs: () => void }).syncFavs = () => syncFavs();

// ── scroll progress: a thin line at the very top that fills as you go down ──
const bar = document.querySelector<HTMLElement>('[data-progress]');
if (bar) {
  let tick = false;
  const fill = () => {
    tick = false;
    const max = document.documentElement.scrollHeight - innerHeight;
    bar.style.transform = `scaleX(${max > 0 ? Math.min(1, scrollY / max).toFixed(4) : 0})`;
  };
  onScroll(fill);
  addEventListener('resize', fill);
}

// ── visit counter for the dashboard (contract item 14): one ping per tab session, after the page has settled.
//    Nothing about the visitor is sent (no id, no cookie); the server only adds 1 to today's count. ──
{
  let first = true;
  try { first = !sessionStorage.getItem('aw:visit'); sessionStorage.setItem('aw:visit', '1'); } catch { /* private mode: count once anyway */ }
  if (first) {
    const send = () => fetch('/api/visit', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"v":1}', keepalive: true, credentials: 'omit',
    }).catch(() => { /* a lost count is fine */ });
    const idle = (window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
    idle ? idle(send, { timeout: 5000 }) : setTimeout(send, 2000);
  }
}
