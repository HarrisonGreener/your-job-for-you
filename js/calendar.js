// The schedule as a day, week or month.
import { lessonsOn, weekday, WEEK } from './timetable.js';

const HOUR = 54, mins = t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
export const shift = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);
const say = (d, o) => new Date(d).toLocaleDateString('en-GB', { ...o, timeZone: 'UTC' }), monday = d => shift(d, -WEEK.indexOf(weekday(d)));
const month = (d, n) => { const x = new Date(d.slice(0, 7) + '-01'); x.setUTCMonth(x.getUTCMonth() + n); return x.toISOString().slice(0, 10); };
export const MODES = [['list', 'List'], ['day', 'Day'], ['week', 'Week'], ['month', 'Month']];
export const isDay = d => /^\d{4}-\d\d-\d\d$/.test(d ?? '') && !Number.isNaN(Date.parse(d)) && shift(d, 0) === d;

/** Things at the same time share the width between them. */
export function lanes(items) {
  const out = []; let group = [], until = 0;
  const close = () => { const n = Math.max(0, ...group.map(x => x.lane + 1)); for (const x of group) x.of = n; out.push(...group); group = []; };
  for (const x of items.map(e => ({ e, from: mins(e.start), to: Math.max(e.end ? mins(e.end) : mins(e.start) + 60, mins(e.start) + 25) })).sort((a, b) => a.from - b.from || b.to - a.to)) {
    if (x.from >= until) close();
    let lane = 0; while (group.some(y => y.lane === lane && y.to > x.from)) lane++;
    group.push({ ...x, lane }); until = Math.max(until, x.to);
  }
  close(); return out;
}

/** `o` has the page's own tools: h (makes elements), clock, events, today and whether it's a phone. */
export function calendar(mode, at, { h, clock, events, today, phone }) {
  const on = d => events.filter(e => e.date === d);
  // At the weekend, the week that matters is the next one.
  if (mode === 'week' && at === today && WEEK.indexOf(weekday(at)) > 4 && !on(at).length && (weekday(at) === 'Sun' || !on(shift(at, 1)).length)) at = shift(monday(at), 7);
  const lessons = d => lessonsOn(d).map(x => ({ ...x, lesson: true, place: x.room }));
  const times = e => clock(e.start) + (e.end ? ` to ${clock(e.end)}` : ''), full = e => [e.title, e.start && times(e), e.place, e.clash && `Same time as ${e.clash}`].filter(Boolean).join(', ');
  const link = e => e.item ? `#emails/${e.item}` : '#schedule', step = mode === 'day' ? n => shift(at, n) : mode === 'week' ? n => shift(at, n * 7) : n => month(at, n);
  const first = mode === 'week' ? monday(at) : at, all = Array.from({ length: 7 }, (_, n) => shift(first, n)), days = mode === 'day' ? [at] : all.filter((d, n) => n < 5 || on(d).length || lessons(d).length);
  const title = mode === 'day' ? say(at, { weekday: 'long', day: 'numeric', month: 'long' }) : mode === 'month' ? say(at, { month: 'long', year: 'numeric' }) : `${say(first, { day: 'numeric', month: 'short' })} to ${say(days.at(-1), { day: 'numeric', month: 'short', year: 'numeric' })}`;
  const bar = h('div.row.calbar', {}, h('h2.grow', {}, title), h('a.btn', { href: `#schedule/${mode}/${step(-1)}`, 'aria-label': 'Earlier' }, '\u2039'), h('a.btn', { href: `#schedule/${mode}/${today}` }, 'Today'), h('a.btn', { href: `#schedule/${mode}/${step(1)}`, 'aria-label': 'Later' }, '\u203a'));
  const chip = e => h('a.chip' + (e.due ? '.due' : ''), { href: link(e), title: full(e) }, e.start ? `${clock(e.start)} ${e.title}` : e.title);

  if (mode === 'month') {
    const from = monday(at.slice(0, 7) + '-01'), cells = Array.from({ length: 42 }, (_, n) => shift(from, n)), rows = [0, 1, 2, 3, 4, 5].map(n => cells.slice(n * 7, n * 7 + 7)).filter(r => r.some(d => d.slice(0, 7) === at.slice(0, 7)));
    return [bar, h('div.month', {}, WEEK.map(d => h('div.dayname', {}, d)), rows.flat().map(d => { const list = on(d), n = list.length;
      return h('div.cell' + (d === today ? '.today' : '') + (d.slice(0, 7) === at.slice(0, 7) ? '' : '.out'), {}, h('a.num', { href: `#schedule/day/${d}`, 'aria-label': `${say(d, { day: 'numeric', month: 'long' })}${n ? `, ${n} on your schedule` : ''}` }, String(Number(d.slice(8))), n > 0 && h('i', {})), list.slice(0, 3).map(chip), n > 3 && h('a.small.more', { href: `#schedule/day/${d}` }, `${n - 3} more`)); }))];
  }
  if (mode === 'week' && phone) return [bar, days.map(d => { const list = [...on(d).filter(e => !e.start), ...[...on(d).filter(e => e.start), ...lessons(d)].sort((a, b) => a.start.localeCompare(b.start))];
    return h('section', {}, h('h3', {}, h('a', { href: `#schedule/day/${d}` }, say(d, { weekday: 'long', day: 'numeric', month: 'short' })), d === today && ' (today)'), h('div.card.agenda', {}, list.length ? list.map(e => h('p' + (e.lesson ? '.soft' : ''), {}, h('b', {}, e.start ? clock(e.start) : 'All day'), ' ', e.lesson ? e.title : h('a', { href: link(e) }, e.title), e.place && `, ${e.place}`, e.clash && h('span.red', {}, `. Same time as ${e.clash}.`))) : h('p.soft', {}, 'Nothing.'))); })];

  const timed = days.map(d => lanes([...on(d).filter(e => e.start), ...lessons(d)])), every = timed.flat(), open = Math.floor(Math.min(8 * 60, ...every.map(x => x.from)) / 60), shut = Math.ceil(Math.max(17 * 60, ...every.map(x => x.to)) / 60);
  const place = (el, x) => { Object.assign(el.style, { top: `${(x.from - open * 60) / 60 * HOUR}px`, height: `${(x.to - x.from) / 60 * HOUR - 2}px`, left: `${x.lane / x.of * 100}%`, width: `calc(${100 / x.of}% - 3px)` }); return el; };
  const block = x => place(h((x.e.lesson ? 'div' : 'a') + '.slot' + (x.e.lesson ? '.lesson' : '') + (x.e.clash ? '.clash' : '') + (x.to - x.from < 50 || x.of > 1 ? '.short' : ''), { ...(!x.e.lesson && { href: link(x.e) }), title: full(x.e) }, h('b', {}, x.e.title), h('span', {}, [clock(x.e.start), x.e.place].filter(Boolean).join(', '))), x);
  const grid = h('div.week', {}, h('div'), days.map(d => h('div.dayhead' + (d === today ? '.today' : ''), {}, h('a', { href: `#schedule/day/${d}` }, say(d, { weekday: 'short', day: 'numeric' })), on(d).filter(e => !e.start).map(chip))),
    h('div.hours', {}, Array.from({ length: shut - open }, (_, n) => h('span', {}, clock(`${String(open + n).padStart(2, '0')}:00`)))), timed.map(list => { const col = h('div.col', {}, list.map(block)); col.style.height = `${(shut - open) * HOUR}px`; return col; }));
  grid.style.gridTemplateColumns = `48px repeat(${days.length},minmax(0,1fr))`; return [bar, grid];
}
