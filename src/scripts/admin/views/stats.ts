// «الإحصائيات»: visits to the site (cookie-free count, one per tab session) + most viewed numbers.
import { get } from '../api';
import { h } from '../ui';
import { fmt, STATUS_WORD } from '../state';
import type { DbNumber } from '../api';

interface Stats {
  today: string;
  visits: { day: string; n: number }[];
  views: { day: string; n: number }[];
  top: { msisdn: string; status: DbNumber['status']; month: number; week: number }[];
}

const dayKey = (d: Date) => d.toISOString().slice(0, 10);

export async function statsView(root: HTMLElement) {
  root.append(h('div', { class: 'loading', style: 'min-height:30dvh' }, h('div', { class: 'spinner' })));
  const { stats } = await get<{ stats: Stats }>('stats');
  root.replaceChildren();

  // the last 30 Baghdad days, oldest first (missing days = 0)
  const end = new Date(`${stats.today}T00:00:00Z`);
  const days = Array.from({ length: 30 }, (_, i) => dayKey(new Date(end.getTime() - (29 - i) * 86400000)));
  const map = (arr: { day: string; n: number }[]) => { const m = new Map(arr.map((x) => [x.day, x.n])); return days.map((d) => m.get(d) ?? 0); };
  const visits = map(stats.visits), views = map(stats.views);
  const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
  const n = (v: number) => v.toLocaleString('en-US');

  const max = Math.max(1, ...visits);
  root.append(
    h('div', { class: 'tiles' },
      h('div', { class: 'tile' }, h('b', { class: 'num', text: n(visits[29]) }), h('span', { text: 'زيارات اليوم' })),
      h('div', { class: 'tile' }, h('b', { class: 'num', text: n(sum(visits.slice(-7))) }), h('span', { text: 'آخر 7 أيام' })),
      h('div', { class: 'tile' }, h('b', { class: 'num', text: n(sum(visits)) }), h('span', { text: 'آخر 30 يوم' })),
      h('div', { class: 'tile' }, h('b', { class: 'num', text: n(sum(views)) }), h('span', { text: 'مشاهدات صفحات الأرقام (30 يوم)' })),
    ),
    h('div', { class: 'card' },
      h('h3', { text: 'الزيارات كل يوم' }),
      h('div', { class: 'bars', role: 'img', 'aria-label': `زيارات آخر 30 يوم، أعلى يوم ${max}` },
        ...visits.map((v, i) => h('i', { class: i === 29 ? 'is-today' : '', style: `height:${Math.max(2, (v / max) * 100)}%`, title: `${days[i]}: ${v}` }))),
      h('div', { class: 'bars-x' }, h('span', { text: days[0].slice(5).replace('-', '/') }), h('span', { text: 'اليوم' })),
      h('p', { class: 'small muted', style: 'margin:0', text: 'كل زائر ينحسب مرة وحدة بالجلسة، بدون كوكيز وبدون أي معلومة عنه.' }),
    ),
    h('div', { class: 'card' },
      h('h3', { text: 'الأرقام الأكثر مشاهدة (30 يوم)' }),
      stats.top.length
        ? h('ol', { class: 'rank' }, ...stats.top.map((t) => h('li', {},
            h('span', {}, h('b', { class: 'num', text: fmt(t.msisdn) }), h('span', { class: 'small muted', text: ` · ${STATUS_WORD[t.status]}` })),
            h('span', { class: 'small muted', text: `${n(t.month)} مشاهدة${t.week ? ` (${n(t.week)} هالأسبوع)` : ''}` }))))
        : h('p', { class: 'muted', style: 'margin:0', text: 'ماكو مشاهدات بعد. تبدي تنحسب أول ما الزبائن يفتحون صفحات الأرقام.' }),
    ),
  );
}
