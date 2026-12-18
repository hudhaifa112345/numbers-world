// «الأرقام»: find a number fast (type any digits), tap it, change price / status, save. Goal: under 30 seconds.
import type { DbNumber } from '../api';
import { post } from '../api';
import { h, icon, sheet, confirmSheet, busy, toast, readPrice, sayPrice } from '../ui';
import { store, fmt, STATUS_WORD, STATUS_HINT, PATTERN_WORD, patternOf, priceText, replaceNumber, digits, asMsisdn } from '../state';
import { saved } from '../live';
import { detectPattern } from '../../../lib/pattern';

type Filter = 'all' | DbNumber['status'] | 'noprice' | 'featured';
const FILTERS: [Filter, string][] = [
  ['all', 'الكل'], ['available', 'متاح'], ['reserved', 'محجوز'], ['sold', 'مباع'], ['hidden', 'مخفي'], ['noprice', 'بلا سعر'], ['featured', 'مختارة'],
];
const PAGE = 80;
let query = '';
let filter: Filter = 'all';
let shown = PAGE;
try { query = sessionStorage.getItem('adm:q') || ''; filter = (sessionStorage.getItem('adm:f') as Filter) || 'all'; } catch { /* private mode */ }
const remember = () => { try { sessionStorage.setItem('adm:q', query); sessionStorage.setItem('adm:f', filter); } catch { /* ignore */ } };

const matchFilter = (n: DbNumber, f: Filter) =>
  f === 'all' ? true : f === 'noprice' ? n.price == null && !n.price_on_request : f === 'featured' ? n.is_featured : n.status === f;

export function chip(status: DbNumber['status']) {
  return h('span', { class: `chip chip--${status}` }, h('i'), STATUS_WORD[status]);
}

function row(n: DbNumber, rerender: () => void) {
  const p = priceText(n);
  return h('button', { class: `item is-${n.status}`, type: 'button', onclick: () => openNumber(n, rerender) },
    h('span', { class: 'item__num num', text: fmt(n.msisdn) }),
    chip(n.status),
    h('span', { class: 'item__sub' },
      h('span', { class: `item__price${p.none ? ' is-none' : ''}`, text: p.text }),
      h('span', { text: PATTERN_WORD[patternOf(n)] }),
      n.is_featured && h('span', { text: '★ مختار' }),
    ),
  );
}

export function numbersView(root: HTMLElement) {
  const input = h('input', {
    class: 'input', type: 'search', inputmode: 'numeric', dir: 'ltr', placeholder: 'ابحث بأي أرقام… مثلاً 8888',
    'aria-label': 'ابحث عن رقم', autocomplete: 'off', value: query,
  });
  const filters = h('div', { class: 'filters', role: 'group', 'aria-label': 'تصفية' });
  const count = h('p', { class: 'count', 'aria-live': 'polite' });
  const list = h('div', { class: 'list' });
  root.append(
    h('div', { class: 'search' }, h('div', { class: 'search__box' }, icon('search'), input), filters),
    count, list,
    h('button', { class: 'fab', type: 'button', onclick: () => openAdd(render) }, icon('plus'), 'إضافة رقم'),
  );

  function render() {
    const q = digits(query);
    const nums = store.data.numbers;
    const base = q ? nums.filter((n) => n.msisdn.includes(q)) : nums;
    filters.replaceChildren(...FILTERS.map(([f, label]) => {
      const c = base.filter((n) => matchFilter(n, f)).length;
      if (c === 0 && f !== 'all' && f !== filter) return null as unknown as Node;
      return h('button', { type: 'button', 'aria-pressed': String(f === filter), onclick: () => { filter = f; shown = PAGE; remember(); render(); } }, label, h('b', { class: 'num', text: c }));
    }).filter(Boolean));
    const res = base.filter((n) => matchFilter(n, filter));
    count.textContent = q ? `${res.length} رقم بيه «${q}»` : `${res.length} رقم`;
    if (!res.length) {
      list.replaceChildren(h('div', { class: 'empty' }, h('b', { text: 'ماكو أرقام' }), q ? 'جرّب أرقام أقل، أو اضغط «إضافة رقم» إذا رقم جديد.' : 'ماكو أرقام بهذا التصنيف.'));
      return;
    }
    const kids: Node[] = res.slice(0, shown).map((n) => row(n, render));
    if (res.length > shown) kids.push(h('button', { class: 'btn more', type: 'button', onclick: () => { shown += PAGE * 2; render(); } }, `عرض أكثر (باقي ${res.length - shown})`));
    list.replaceChildren(...kids);
  }
  let t: number | undefined;
  input.addEventListener('input', () => { clearTimeout(t); t = window.setTimeout(() => { query = input.value; shown = PAGE; remember(); render(); }, 90); });
  render();
  if (matchMedia('(hover: hover)').matches) input.focus();
}

// ───────── price field shared by "edit" and "add" ─────────
function priceField(initial: number | null) {
  const input = h('input', { class: 'input input--big num', type: 'text', inputmode: 'numeric', dir: 'ltr', autocomplete: 'off', placeholder: 'مثلاً 1,500,000', 'aria-label': 'السعر بالدينار' });
  const say = h('p', { class: 'price-say', 'aria-live': 'polite' });
  const show = () => {
    const v = readPrice(input.value);
    if (v != null && !Number.isNaN(v)) {
      const pos = input.value.length - input.selectionStart!;
      input.value = v.toLocaleString('en-US');
      const at = Math.max(0, input.value.length - pos);
      input.setSelectionRange(at, at);
    }
    say.textContent = v == null ? '' : Number.isNaN(v) ? 'اكتب أرقام بس' : v < 1000 ? 'السعر لازم يكون 1,000 أو أكثر' : sayPrice(v);
  };
  if (initial != null) input.value = initial.toLocaleString('en-US');
  input.addEventListener('input', show);
  if (initial != null) say.textContent = sayPrice(initial);
  return { el: h('label', { class: 'field' }, h('span', { text: 'السعر (دينار)' }), input, say), input,
    value: (): number | null | 'bad' => { const v = readPrice(input.value); if (v == null) return null; return Number.isNaN(v) || v < 1000 || v > 100_000_000_000 ? 'bad' : v; } };
}

function statusPicker(initial: DbNumber['status']) {
  let value = initial;
  const hint = h('small', { class: 'muted', text: STATUS_HINT[initial] });
  const wrap = h('div', { class: 'seg', role: 'group', 'aria-label': 'الحالة' });
  const draw = () => {
    wrap.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === value)));
    hint.textContent = STATUS_HINT[value];
  };
  for (const s of ['available', 'reserved', 'sold', 'hidden'] as const) {
    wrap.append(h('button', { type: 'button', 'data-v': s, onclick: () => { value = s; draw(); } }, h('i'), h('span', { text: STATUS_WORD[s] })));
  }
  draw();
  return { el: h('div', { class: 'field' }, h('span', { text: 'الحالة' }), wrap, hint), value: () => value };
}

function switchRow(label: string, hint: string, checked: boolean) {
  const input = h('input', { type: 'checkbox', role: 'switch' });
  input.checked = checked;
  return { el: h('label', { class: 'switch' }, h('b', {}, label, h('small', { text: hint })), input), input };
}

// ───────── edit one number ─────────
export function openNumber(n: DbNumber, rerender: () => void) {
  const s = sheet('تعديل الرقم');
  const price = priceField(n.price);
  const por = switchRow('السعر عند الطلب', 'يظهر للزبون «السعر عند الطلب» بدل الرقم', n.price_on_request);
  const status = statusPicker(n.status);
  const syncPor = () => { price.input.disabled = por.input.checked; price.input.style.opacity = por.input.checked ? '.45' : ''; };
  por.input.addEventListener('change', syncPor); syncPor();

  const pat = h('select', { class: 'input', 'aria-label': 'النوع' },
    h('option', { value: '' }, `تلقائي (${PATTERN_WORD[detectPattern(n.msisdn)]})`),
    ...(['vip', 'repeated', 'sequence', 'regular'] as const).map((p) => h('option', { value: p }, PATTERN_WORD[p])));
  pat.value = n.pattern_override ?? '';
  const feat = switchRow('من «الأرقام المختارة»', 'يظهر بالرئيسية ضمن اختياراتك', n.is_featured);

  const del = h('button', { class: 'btn btn--danger btn--block', type: 'button' }, icon('trash'), 'حذف الرقم نهائياً');
  del.addEventListener('click', async () => {
    const yes = await confirmSheet('حذف الرقم', `تحذف ⁦${fmt(n.msisdn)}⁩ من القائمة نهائياً؟ إذا انباع، الأفضل تعلّمه «مباع» حتى يبقى ظاهر ويعطي ثقة.`, 'نعم، احذفه');
    if (!yes) return;
    await busy(del, async () => {
      await post('number/delete', { id: n.id });
      store.data.numbers = store.data.numbers.filter((x) => x.id !== n.id);
      s.close(); rerender(); saved('انحذف');
    });
  });

  s.body.append(
    h('p', { class: 'bignum num', text: fmt(n.msisdn) }),
    h('p', { text: PATTERN_WORD[patternOf(n)] }),
    price.el, por.el, status.el,
    h('details', { class: 'more-opts' }, h('summary', { text: 'خيارات أكثر' }), h('div', {},
      h('label', { class: 'field' }, h('span', { text: 'النوع' }), pat, h('small', { text: 'ينحسب وحده من شكل الرقم. غيّره بس إذا تشوفه غلط.' })),
      feat.el,
      n.status !== 'hidden' && h('a', { class: 'btn btn--ghost btn--block', href: `/n/${n.msisdn}`, target: '_blank', rel: 'noopener' }, icon('eye'), 'شوف صفحته بالموقع'),
      del,
    )),
  );

  const save = h('button', { class: 'btn btn--gold', type: 'button' }, 'حفظ');
  s.foot.append(h('button', { class: 'btn btn--ghost', type: 'button', onclick: () => s.close() }, 'إلغاء'), save);
  price.input.addEventListener('keydown', (e) => { if (e.key === 'Enter') save.click(); });

  save.addEventListener('click', () => busy(save, async () => {
    const p = price.value();
    if (p === 'bad') { toast('السعر لازم يكون رقم صحيح من 1,000 وفوق.', 'err'); price.input.focus(); return; }
    const patch: Record<string, unknown> = {};
    if (p !== n.price) patch.price = p;
    if (por.input.checked !== n.price_on_request) patch.por = por.input.checked;
    if (status.value() !== n.status) patch.status = status.value();
    if ((pat.value || null) !== n.pattern_override) patch.pattern_override = pat.value || null;
    const featChanged = feat.input.checked !== n.is_featured;
    if (!Object.keys(patch).length && !featChanged) { s.close(); return; }
    if (Object.keys(patch).length) {
      const r = await post<{ number: DbNumber }>('number', { id: n.id, ...patch });
      replaceNumber(r.number);
    }
    if (featChanged) {
      const picks = store.data.numbers.filter((x) => x.is_featured && x.id !== n.id)
        .sort((a, b) => (a.featured_order ?? 1e9) - (b.featured_order ?? 1e9)).map((x) => x.id);
      if (feat.input.checked) picks.push(n.id);
      await post('featured', { ids: picks });
      store.data.numbers.forEach((x) => { const i = picks.indexOf(x.id); x.is_featured = i >= 0; x.featured_order = i >= 0 ? i + 1 : null; });
    }
    s.close(); rerender(); saved();
  }));
  if (matchMedia('(hover: hover)').matches) queueMicrotask(() => price.input.focus());
}

// ───────── add a number ─────────
export function openAdd(rerender: () => void) {
  const s = sheet('إضافة رقم');
  const num = h('input', { class: 'input input--big num', type: 'text', inputmode: 'numeric', dir: 'ltr', autocomplete: 'off', placeholder: '0770 123 4567', 'aria-label': 'الرقم' });
  const numSay = h('small', { class: 'muted' }, 'آسياسيل بس (077). تكدر تكتبه بأي شكل.');
  num.addEventListener('input', () => {
    const m = asMsisdn(num.value);
    const dup = m && store.data.numbers.some((x) => x.msisdn === m);
    numSay.textContent = !num.value ? 'آسياسيل بس (077). تكدر تكتبه بأي شكل.' : dup ? 'هذا الرقم موجود من قبل.' : m ? `⁦${fmt(m)}⁩ · ${PATTERN_WORD[detectPattern(m)]}` : 'اكمل الرقم…';
  });
  const price = priceField(null);
  const por = switchRow('السعر عند الطلب', 'إذا ما تريد تكتب سعر', false);
  const status = statusPicker('available');
  s.body.append(h('label', { class: 'field' }, h('span', { text: 'الرقم' }), num, numSay), price.el, por.el, status.el);
  const save = h('button', { class: 'btn btn--gold', type: 'button' }, 'أضف الرقم');
  s.foot.append(h('button', { class: 'btn btn--ghost', type: 'button', onclick: () => s.close() }, 'إلغاء'), save);
  save.addEventListener('click', () => busy(save, async () => {
    const m = asMsisdn(num.value);
    if (!m) { toast('الرقم لازم يكون آسياسيل: 077 وبعده 8 أرقام.', 'err'); num.focus(); return; }
    const p = price.value();
    if (p === 'bad') { toast('السعر لازم يكون رقم صحيح من 1,000 وفوق.', 'err'); return; }
    const r = await post<{ number: DbNumber }>('number/add', { msisdn: m, price: p, por: por.input.checked, status: status.value() });
    replaceNumber(r.number);
    s.close(); rerender(); saved('انضاف الرقم');
  }));
  queueMicrotask(() => num.focus());
}
