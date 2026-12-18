// Small DOM helpers for the dashboard. Everything that comes from the database is put on the page with
// textContent / attributes only (never innerHTML), so no stored text can ever run as code (security item 6).
// innerHTML is used only for the fixed icon strings below.

type Child = Node | string | number | null | undefined | false;
type Attrs = Record<string, string | number | boolean | null | undefined | EventListener>;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...kids: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
    else if (k === 'class') el.className = String(v);
    else if (k === 'text') el.textContent = String(v);
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, String(v));
  }
  for (const c of kids) if (c != null && c !== false) el.append(c instanceof Node ? c : String(c));
  return el;
}

/** a fixed SVG icon (strings below are constants, never data) */
export function icon(name: keyof typeof ICONS): SVGElement {
  const t = document.createElement('template');
  t.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
  return t.content.firstElementChild as SVGElement;
}
export const ICONS = {
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  back: '<path d="m9 6 6 6-6 6"/>',
  up: '<path d="m6 15 6-6 6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  star: '<path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
  file: '<path d="M14 3H6v18h12V7z"/><path d="M14 3v4h4M9 13h6M9 17h6"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 0 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 0 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3h0a1.7 1.7 0 0 0 1-1.5V3a2 2 0 0 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8v0a1.7 1.7 0 0 0 1.5 1H21a2 2 0 0 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  log: '<path d="M12 8v4l3 2"/><circle cx="12" cy="12" r="9"/>',
  out: '<path d="M15 4h4v16h-4M10 17l-5-5 5-5M5 12h11"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
} as const;

// ───────── toasts ─────────
export function toast(text: string, kind: 'ok' | 'err' = 'ok') {
  const box = document.querySelector('[data-toasts]')!;
  const t = h('div', { class: `toast${kind === 'err' ? ' is-err' : ''}`, role: kind === 'err' ? 'alert' : 'status' }, text);
  box.append(t);
  setTimeout(() => t.remove(), kind === 'err' ? 5200 : 3200);
}

// ───────── sheet (native <dialog>: focus trap, Esc, back button friendly) ─────────
export interface Sheet { el: HTMLDialogElement; body: HTMLElement; foot: HTMLElement; close: () => void }
export function sheet(title: string, onClose?: () => void): Sheet {
  const body = h('div', { class: 'sheet__body' });
  const foot = h('div', { class: 'sheet__foot' });
  const el = h('dialog', { class: 'sheet', 'aria-label': title });
  const close = () => { if (el.open) el.close(); };
  el.append(
    h('div', { class: 'sheet__head' }, h('h2', { text: title }), h('button', { class: 'sheet__x', type: 'button', 'aria-label': 'إغلاق', onclick: close }, icon('close'))),
    body, foot,
  );
  el.addEventListener('close', () => { el.remove(); onClose?.(); });
  // tap on the dimmed backdrop (outside the sheet's box) closes it; taps inside never do, even mid-animation
  el.addEventListener('click', (e) => {
    if (e.target !== el) return;
    const r = el.getBoundingClientRect();
    if (e.clientY < r.top || e.clientY > r.bottom || e.clientX < r.left || e.clientX > r.right) close();
  });
  document.body.append(el);
  queueMicrotask(() => el.showModal());
  return { el, body, foot, close };
}

/** a yes/no question in a small sheet */
export function confirmSheet(title: string, text: string, yes: string, danger = true): Promise<boolean> {
  return new Promise((resolve) => {
    let answer = false;
    const s = sheet(title, () => resolve(answer));
    s.body.append(h('p', { style: 'margin:0;color:var(--ink-2)' }, text));
    s.foot.append(
      h('button', { class: 'btn btn--ghost', type: 'button', onclick: () => s.close() }, 'لا، رجوع'),
      h('button', { class: `btn ${danger ? 'btn--danger' : 'btn--gold'}`, type: 'button', style: 'flex:1', onclick: () => { answer = true; s.close(); } }, yes),
    );
  });
}

/** run an async action with the button disabled; errors become a red toast */
export async function busy<T>(btn: HTMLButtonElement | null, fn: () => Promise<T>): Promise<T | undefined> {
  if (btn) btn.disabled = true;
  try { return await fn(); }
  catch (e) { toast(e instanceof Error ? e.message : 'صار خلل، جرّب مرة ثانية.', 'err'); return undefined; }
  finally { if (btn) btn.disabled = false; }
}

// ───────── formatting ─────────
export const iqd = (v: number) => `${v.toLocaleString('en-US')} د.ع`;
/** "1500000" / "1,500,000" / "١٥٠٠٠٠٠" → 1500000, or null if empty, NaN if not a whole number */
export function readPrice(s: string): number | null {
  const t = s.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/[,\s٬،.]/g, '');
  if (!t) return null;
  return /^\d+$/.test(t) ? Number(t) : NaN;
}
/** how people say it: 1500000 → "مليون ونص" style hint: "1.5 مليون" / "750 ألف" */
export function sayPrice(v: number): string {
  if (v >= 1_000_000) return `${+(v / 1_000_000).toFixed(3)} مليون دينار`;
  if (v >= 1000) return `${+(v / 1000).toFixed(1)} ألف دينار`;
  return `${v} دينار`;
}
export const timeAgo = (iso: string) => {
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 60) return 'هسه';
  if (s < 3600) return `قبل ${Math.round(s / 60)} دقيقة`;
  if (s < 86400) return `قبل ${Math.round(s / 3600)} ساعة`;
  return new Date(iso).toLocaleDateString('ar-IQ-u-nu-latn', { day: 'numeric', month: 'long' });
};
