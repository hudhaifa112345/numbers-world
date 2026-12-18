// The dashboard app: load the data once, then a tiny hash router (#numbers, #stats, #more, …).
import { load } from './state';
import { h, toast } from './ui';
import { startLive } from './live';
import { numbersView } from './views/numbers';
import { statsView } from './views/stats';
import { moreView, featuredView, settingsView, logView } from './views/more';
import { importView } from './views/import';

type View = (root: HTMLElement) => void | Promise<void>;
const ROUTES: Record<string, { title: string; tab: string; view: View; back?: string }> = {
  numbers: { title: 'الأرقام', tab: 'numbers', view: numbersView },
  stats: { title: 'الإحصائيات', tab: 'stats', view: statsView },
  more: { title: 'المزيد', tab: 'more', view: moreView },
  featured: { title: 'الأرقام المختارة', tab: 'more', view: featuredView, back: 'more' },
  import: { title: 'استيراد من إكسل', tab: 'more', view: importView, back: 'more' },
  settings: { title: 'الإعدادات', tab: 'more', view: settingsView, back: 'more' },
  log: { title: 'سجل التعديلات', tab: 'more', view: logView, back: 'more' },
};

const main = document.querySelector<HTMLElement>('[data-view]')!;
const title = document.querySelector<HTMLElement>('[data-title]')!;
const back = document.querySelector<HTMLButtonElement>('[data-back]')!;
const tabs = [...document.querySelectorAll<HTMLAnchorElement>('[data-tab]')];
let current: string | null = null;

async function route() {
  const key = location.hash.slice(1) in ROUTES ? location.hash.slice(1) : 'numbers';
  const r = ROUTES[key];
  // close any open sheet when moving between screens (e.g. the phone's back button)
  document.querySelectorAll<HTMLDialogElement>('dialog[open]').forEach((d) => d.close());
  if (current !== key) window.scrollTo(0, 0);
  current = key;
  title.textContent = r.title;
  document.title = `${r.title} · لوحة عالم الأرقام المميزة`;
  back.hidden = !r.back;
  back.onclick = r.back ? () => { location.hash = r.back!; } : null;
  tabs.forEach((t) => (t.dataset.tab === r.tab ? t.setAttribute('aria-current', 'page') : t.removeAttribute('aria-current')));
  main.replaceChildren();
  try {
    await r.view(main);
  } catch (e) {
    main.replaceChildren(h('div', { class: 'empty' }, h('b', { text: 'ما كدرنا نفتح هذي الصفحة' }), e instanceof Error ? e.message : ''));
  }
}

(async () => {
  try {
    await load();
  } catch (e) {
    main.replaceChildren(h('div', { class: 'empty' }, h('b', { text: 'ما كدرنا نحمّل البيانات' }), e instanceof Error ? e.message : '',
      h('p', {}, h('button', { class: 'btn', type: 'button', onclick: () => location.reload() }, 'جرّب مرة ثانية'))));
    return;
  }
  addEventListener('hashchange', route);
  await route();
  startLive();
  // quietly pick up changes made from another device when the owner comes back to this tab
  let hiddenAt = 0;
  document.addEventListener('visibilitychange', async () => {
    if (document.hidden) { hiddenAt = Date.now(); return; }
    if (Date.now() - hiddenAt > 60_000 && !document.querySelector('dialog[open]')) {
      try { await load(); if (current === 'numbers' || current === 'featured') await route(); } catch { /* keep what we have */ }
    }
  });
})().catch(() => toast('صار خلل، حدّث الصفحة.', 'err'));
