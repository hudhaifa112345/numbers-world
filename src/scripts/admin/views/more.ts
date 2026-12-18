// «المزيد»: picks, import, settings, change log, sign out.
import type { DbNumber, Settings } from '../api';
import { get, post } from '../api';
import { h, icon, busy, toast, timeAgo, iqd } from '../ui';
import { store, fmt, STATUS_WORD, digits, waLocal, byId } from '../state';
import { saved } from '../live';

export function moreView(root: HTMLElement) {
  const picks = store.data.numbers.filter((n) => n.is_featured).length;
  const item = (href: string, ic: Parameters<typeof icon>[0], title: string, sub: string) =>
    h('a', { href }, icon(ic), h('span', {}, h('b', { text: title }), h('small', { text: sub })));
  root.append(
    h('nav', { class: 'menu' },
      item('#featured', 'star', 'الأرقام المختارة', picks ? `${picks} رقم بالرئيسية، تختارها وترتبها` : 'اختار الأرقام اللي تظهر بالرئيسية'),
      item('#import', 'upload', 'استيراد من إكسل', 'أرقام وأسعار من ملف واحد'),
      item('#settings', 'gear', 'الإعدادات', 'رقم الواتساب و«وصل حديثاً»'),
      item('#log', 'log', 'سجل التعديلات', 'منو غيّر شنو ومتى'),
      h('a', { href: '/', target: '_blank', rel: 'noopener' }, icon('eye'), h('span', {}, h('b', { text: 'شوف الموقع' }), h('small', { text: 'يفتح بصفحة جديدة' }))),
      h('button', { type: 'button', class: 'is-danger', onclick: async (e: Event) => {
        await busy(e.currentTarget as HTMLButtonElement, async () => { await post('logout', {}); location.replace('/admin/login'); });
      } }, icon('out'), h('span', {}, h('b', { text: 'تسجيل الخروج' }), h('small', { text: store.data.email ?? '' }))),
    ),
  );
}

// ───────── «أرقام مختارة» ─────────
export function featuredView(root: HTMLElement) {
  let ids = store.data.numbers.filter((n) => n.is_featured)
    .sort((a, b) => (a.featured_order ?? 1e9) - (b.featured_order ?? 1e9) || a.msisdn.localeCompare(b.msisdn)).map((n) => n.id);
  let dirty = false;
  const list = h('div', { class: 'picks' });
  const search = h('input', { class: 'input num', type: 'search', inputmode: 'numeric', dir: 'ltr', placeholder: 'ابحث رقم وأضفه…', 'aria-label': 'ابحث عن رقم تضيفه', autocomplete: 'off' });
  const sug = h('div', { class: 'suggest' });
  const save = h('button', { class: 'btn btn--gold btn--block', type: 'button', disabled: true }, 'احفظ الاختيارات');

  const move = (i: number, d: number) => { const j = i + d; [ids[i], ids[j]] = [ids[j], ids[i]]; dirty = true; draw(); };
  function draw() {
    save.disabled = !dirty;
    if (!ids.length) { list.replaceChildren(h('div', { class: 'empty' }, h('b', { text: 'ماكو أرقام مختارة' }), 'ابحث تحت وأضف الأرقام اللي تريدها تظهر أول شي بالرئيسية.')); return; }
    list.replaceChildren(...ids.map((id, i) => {
      const n = byId(id)!;
      return h('div', { class: 'pick' },
        h('span', {}, h('b', { class: 'num', text: fmt(n.msisdn) }), n.status !== 'available' && h('small', { class: 'muted', text: ` · ${STATUS_WORD[n.status]} (ما يظهر)` })),
        h('span', { class: 'row' },
          h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'لفوق', disabled: i === 0, onclick: () => move(i, -1) }, icon('up')),
          h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'لجوه', disabled: i === ids.length - 1, onclick: () => move(i, 1) }, icon('down')),
          h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'شيله من المختارة', onclick: () => { ids = ids.filter((x) => x !== id); dirty = true; draw(); } }, icon('close')),
        ));
    }));
  }
  search.addEventListener('input', () => {
    const q = digits(search.value);
    const hits = q.length >= 2 ? store.data.numbers.filter((n) => n.msisdn.includes(q) && n.status === 'available' && !ids.includes(n.id)).slice(0, 6) : [];
    sug.replaceChildren(...hits.map((n) => h('button', { type: 'button', onclick: () => {
      if (ids.length >= 60) { toast('الحد 60 رقم مختار.', 'err'); return; }
      ids.push(n.id); dirty = true; search.value = ''; sug.replaceChildren(); draw();
    } }, h('b', { class: 'num', text: fmt(n.msisdn) }), h('span', { class: 'small muted' }, 'أضف +'))));
  });
  save.addEventListener('click', () => busy(save, async () => {
    await post('featured', { ids });
    store.data.numbers.forEach((x: DbNumber) => { const i = ids.indexOf(x.id); x.is_featured = i >= 0; x.featured_order = i >= 0 ? i + 1 : null; });
    dirty = false; draw(); saved();
  }));
  root.append(
    h('p', { class: 'lede', text: 'هاي الأرقام تظهر بالرئيسية بنفس هذا الترتيب. المباع والمحجوز ما يظهر حتى لو مختار.' }),
    list,
    h('div', { class: 'card' }, h('h3', { text: 'أضف رقم' }), search, sug),
    save,
  );
  draw();
}

// ───────── settings ─────────
export function settingsView(root: HTMLElement) {
  const st = store.data.settings;
  const wa = h('input', { class: 'input num', type: 'tel', inputmode: 'tel', dir: 'ltr', autocomplete: 'off', maxlength: '20', 'aria-label': 'رقم الواتساب' });
  wa.value = st ? waLocal(st.whatsapp) : '07711667730';
  const days = h('input', { class: 'input num', type: 'text', inputmode: 'numeric', maxlength: '2', dir: 'ltr', autocomplete: 'off', 'aria-label': 'أيام «وصل حديثاً»' });
  days.value = String(st?.new_days ?? 14);
  const save = h('button', { class: 'btn btn--gold btn--block', type: 'button' }, 'احفظ الإعدادات');
  save.addEventListener('click', () => busy(save, async () => {
    const d = Number(digits(days.value));
    if (!Number.isInteger(d) || d < 1 || d > 90) { toast('أيام «وصل حديثاً» من 1 إلى 90.', 'err'); return; }
    const r = await post<{ settings: Settings }>('settings', { whatsapp: wa.value, new_days: d });
    store.data.settings = r.settings;
    wa.value = waLocal(r.settings.whatsapp);
    saved('انحفظت الإعدادات');
  }));
  root.append(
    h('div', { class: 'card' },
      h('h3', { text: 'الطلبات' }),
      h('label', { class: 'field' }, h('span', { text: 'رقم الواتساب اللي توصله الطلبات' }), wa, h('small', { text: 'كل أزرار «اطلب عبر واتساب» بالموقع تفتح محادثة ويا هذا الرقم.' })),
      h('label', { class: 'field' }, h('span', { text: '«وصل حديثاً»: كم يوم يبقى الرقم الجديد بيها' }), days),
    ),
    save,
  );
}

// ───────── change log ─────────
interface LogRow { id: number; actor_email: string | null; action: string; table_name: string; msisdn: string | null; old_data: Record<string, unknown> | null; new_data: Record<string, unknown> | null; created_at: string }

const priceWord = (d: Record<string, unknown> | null) => !d ? '—' : d.price_on_request ? 'عند الطلب' : typeof d.price === 'number' ? iqd(d.price) : 'بلا سعر';
function describe(r: LogRow): string {
  const num = r.msisdn ? `⁦${fmt(r.msisdn)}⁩` : '07711667730';
  const o = r.old_data ?? {}, n = r.new_data ?? {};
  if (r.table_name === 'numbers') {
    if (r.action === 'insert') return `أضاف الرقم ${num}`;
    if (r.action === 'delete') return `حذف الرقم ${num}`;
    const parts: string[] = [];
    if (o.price !== n.price || o.price_on_request !== n.price_on_request) parts.push(`السعر: ${priceWord(o)} ← ${priceWord(n)}`);
    if (o.status !== n.status) parts.push(`الحالة: ${STATUS_WORD[o.status as DbNumber['status']] ?? o.status} ← ${STATUS_WORD[n.status as DbNumber['status']] ?? n.status}`);
    if (o.is_featured !== n.is_featured) parts.push(n.is_featured ? 'صار من المختارة' : 'انشال من المختارة');
    else if (o.featured_order !== n.featured_order) parts.push('تغيّر ترتيبه بالمختارة');
    if (o.pattern_override !== n.pattern_override) parts.push('تغيّر النوع');
    if (o.pattern !== n.pattern && !parts.length) parts.push('تحديث من الاستيراد');
    return `${num}: ${parts.join('، ') || 'تعديل'}`;
  }
  if (r.table_name === 'settings') return 'عدّل الإعدادات';
  return 'تعديل';
}

export async function logView(root: HTMLElement) {
  root.append(h('div', { class: 'loading', style: 'min-height:30dvh' }, h('div', { class: 'spinner' })));
  const { log } = await get<{ log: LogRow[] }>('log');
  root.replaceChildren(
    h('p', { class: 'lede', text: 'آخر 150 تعديل بالترتيب، الأحدث أول. كل تعديل ينحفظ تلقائياً باسم الحساب.' }),
    log.length
      ? h('ol', { class: 'log' }, ...log.filter((r) => r.table_name !== 'offers' && r.table_name !== 'offer_items').map((r) => h('li', {},
          h('span', { text: describe(r) }),
          h('time', { datetime: r.created_at, title: new Date(r.created_at).toLocaleString('ar-IQ-u-nu-latn') }, `${timeAgo(r.created_at)}${r.actor_email ? ` · ${r.actor_email}` : ' · النظام'}`))))
      : h('div', { class: 'empty' }, h('b', { text: 'ماكو تعديلات بعد' })),
  );
}
