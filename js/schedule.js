// What the user needs to go to, and what to raise at the next department meeting.
import { D, getItem, listInputs, listItems, log, saveAgenda, saveSchedule, setting, updateItem } from './db.js';
import { config, daysUntil, schoolNow } from './config.js';
import { datesIn, timesIn } from './check.js';
import { dateOf } from './school.js';
import { lessonsOn } from './timetable.js';

const real = d => /^\d{4}-\d\d-\d\d$/.test(d ?? '') && !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d;
const flat = t => String(t ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const tidy = (t, max) => String(t ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const clock = t => { const m = String(t ?? '').match(/^(\d{1,2}):(\d\d)$/); return m && m[1] < 24 && m[2] < 60 ? `${m[1].padStart(2, '0')}:${m[2]}` : ''; };
const mins = t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];

/** True if the message itself gives this day and time, so nothing goes on the schedule because the AI misread it. */
function stated(e, text, sent) {
  const t = text.toLowerCase(), gap = Math.round((Date.parse(e.date) - Date.parse(sent)) / 864e5), [, m, d] = e.date.split('-').map(Number);
  const day = datesIn(text).some(x => x.m === m && x.d === d) || gap === 0 && /\b(today|tonight|this (morning|afternoon|evening))\b/.test(t) || gap === 1 && /\btomorrow\b/.test(t) || gap >= 0 && gap <= 7 && new RegExp(`\\b${DAYS[new Date(e.date).getUTCDay()]}\\b`).test(t) && !/\bnext week\b/.test(t);
  const times = timesIn(text).map(x => x.key), said = x => { const [h, min] = x.split(':'); return times.includes(`${Number(h)}:${min}`) || Number(h) > 12 && times.includes(`${Number(h) - 12}:${min}`); };
  return day && (!e.start || said(e.start));
}
/** Checks what was read from an email. Only a clear, new event from a known colleague is `sure`. The user is asked about the rest. */
export function readEvents(list, { person, known, text, sent }) {
  return (list ?? []).slice(0, 5).map(x => {
    const change = ['moved', 'cancelled'].includes(x.change) ? x.change : 'new', date = dateOf(x.date ?? ''), start = clock(x.start), end = clock(x.end), title = tidy(x.title, 120);
    if (!title || change !== 'cancelled' && (!real(date) || daysUntil(date) < 0 || daysUntil(date) > 400)) return null;
    const e = { title, date: real(date) ? date : '', start, end: start && end > start ? end : '', place: tidy(String(x.place ?? '').replace(/\s*\[[^\]]*\]/g, ''), 120), change };
    return { ...e, sure: change === 'new' && !!person && !!known && stated(e, text, sent) };
  }).filter(Boolean);
}
const same = (a, b) => a.date === b.date && (flat(a.title) === flat(b.title));
const put = e => saveSchedule([...D.schedule.filter(x => x.key !== e.key && !(real(x.date) && daysUntil(x.date) < -60)), e]);
const off = (id, n) => { const i = getItem(id); if (i?.meta.events?.[n]) updateItem(id, { meta: { ...i.meta, events: i.meta.events.map((e, k) => k === n ? { ...e, skipped: true } : e) } }); };
const plain = ({ title, date, start, end, place }) => ({ title, date, start, end, place });

/** Puts the clear ones on the schedule as soon as the email has been read. */
export function recordEvents(id, s) {
  const i = getItem(id);
  (i.meta.events ?? []).forEach((e, n) => {
    if (schedule(s).some(x => same(x, e))) return off(id, n); // already there, perhaps from another email
    if (e.sure) { put({ ...plain(e), key: `${id}:${n}`, item: id, from: i.title }); log('Added to your schedule', `${e.title}, ${e.date}`, { item: id, agent: 'inbox' }); }
  });
}
const MINE = /head of english|head of department|\ball\b|everyone/i;
/** Everything coming up, soonest first: from emails, typed in, and from the school files. `back` adds that many past days. */
export function schedule(s, back = 0) {
  const me = flat(setting('my_name', '')), files = [
    ...s.events.map(x => ({ key: `event:${x.date}:${flat(x.title)}`, title: x.title, date: x.date, start: '', end: '', place: '', note: x.detail, from: 'your Events file' })),
    ...s.deadlines.filter(x => MINE.test(x.owner) || me && flat(x.owner) === me).map(x => ({ key: `deadline:${x.date}:${flat(x.title)}`, title: x.title, date: x.date, start: '', end: '', place: '', due: !/\b(evening|meeting|training|conference|briefing|assembly|open day)\b/i.test(x.title), from: 'your Deadlines file' })),
  ].filter(x => x.title && !D.unscheduled.includes(x.key));
  const all = [...D.schedule, ...files].filter(x => real(x.date) && daysUntil(x.date) >= -back).sort((a, b) => a.date.localeCompare(b.date) || a.start.localeCompare(b.start));
  return all.map(x => ({ ...structuredClone(x), clash: clash(x, all) }));
}
/** Another thing or a lesson at the same time. An hour is assumed if there is no end time. */
function clash(e, all) {
  if (!e.start) return null;
  const till = x => x.end ? mins(x.end) : mins(x.start) + 60;
  const busy = [...all, ...lessonsOn(e.date).map(x => ({ ...x, date: e.date, title: x.title }))];
  return busy.find(x => (!x.key || x.key !== e.key) && x.date === e.date && x.start && mins(x.start) < till(e) && mins(e.start) < till(x))?.title ?? null;
}
const words = t => new Set(flat(t).split(' ').filter(x => x.length > 3));
/** The thing on the schedule that a "moved" or "cancelled" message is most likely about. */
function about(e, all) {
  const mine = words(e.title), score = x => { const w = words(x.title), n = [...mine].filter(y => w.has(y)).length; return n && n >= Math.min(mine.size, w.size) / 2 ? n : 0; };
  return all.map(x => [score(x), x]).filter(x => x[0]).sort((a, b) => b[0] - a[0] || (b[1].date === e.date) - (a[1].date === e.date))[0]?.[1];
}
/** Events read from emails that the user still has to say yes or no to. */
export function asks(s) {
  const all = schedule(s), have = new Set(D.schedule.map(x => x.key));
  return listItems(i => i.agent === 'inbox' && i.status !== 'rejected' && i.meta.events).flatMap(i => i.meta.events.flatMap((e, n) => {
    if (e.skipped || have.has(`${i.id}:${n}`) || e.date && daysUntil(e.date) < 0) return [];
    const old = e.change === 'new' ? null : about(e, all); if (e.change === 'cancelled' && !old) return [];
    return [{ ...e, id: i.id, n, email: i.title, who: listInputs('email').find(m => `email:${m.id}` === i.key)?.from_name ?? i.meta.to, old: old && { key: old.key, title: old.title, date: old.date, start: old.start }, clash: clash(e, all.filter(x => x.key !== old?.key)) }];
  }));
}
export function answer(id, n, yes, s) {
  const e = asks(s).find(x => x.id === id && x.n === n); if (!e) return null;
  if (!yes) { off(id, n); return 'Left off your schedule.'; }
  if (e.old) unschedule(e.old.key);
  if (e.change === 'cancelled') { off(id, n); return 'Taken off your schedule.'; }
  put({ ...plain(e), key: `${id}:${n}`, item: id, from: e.email }); return e.old ? 'Moved.' : 'Added to your schedule.';
}
export const REPEATS = [['', 'Doesn\u2019t repeat'], ['days', 'Every weekday'], ['week', 'Every week'], ['two', 'Every two weeks'], ['month', 'Every month']];
/** Each date a repeating thing falls on, up to and including the last day. */
function datesOf(first, how, until) {
  const at = n => {
    if (how !== 'month') return new Date(Date.parse(first) + n * { days: 1, week: 7, two: 14 }[how] * 864e5).toISOString().slice(0, 10);
    const [y, m, d] = first.split('-').map(Number), last = new Date(Date.UTC(y, m + n, 0)).getUTCDate(); // the 31st becomes the last day of a shorter month
    return new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))).toISOString().slice(0, 10);
  };
  const out = []; for (let n = 0, d = first; d <= until; d = at(++n)) if (how !== 'days' || new Date(d).getUTCDay() % 6) out.push(d);
  return out;
}
/** Adds something typed by the user. Returns what's wrong with it, if anything. */
export function typeEvent(b) {
  const e = { title: tidy(b.title, 120), date: b.date, start: clock(b.start), end: clock(b.end), place: tidy(b.place, 120) };
  if (!e.title) return 'Say what it is.'; if (!real(e.date) || daysUntil(e.date) < 0) return 'Choose a date from today onwards.';
  if (e.end && !e.start) return 'Add a start time too.'; if (e.end && e.end <= e.start) return 'The end time must be after the start time.';
  const how = REPEATS.some(x => x[0] && x[0] === b.repeat) ? b.repeat : ''; if (!how) { put({ ...e, key: `typed:${++D.seq}`, from: 'you' }); return; }
  if (!real(b.until) || b.until <= e.date) return 'Choose the last date it repeats until.'; if (daysUntil(b.until) > 400) return 'It can repeat for up to a year. Choose an earlier last date.';
  const series = ++D.seq, dates = datesOf(e.date, how, b.until); if (!dates.length) return 'There are no weekdays between those dates.';
  saveSchedule([...D.schedule, ...dates.map(date => ({ ...e, date, key: `typed:${++D.seq}`, from: 'you', series, repeat: how, until: b.until }))]);
}
/** `all` takes off every one of a repeating thing. */
export function unschedule(key, all = false) {
  const x = D.schedule.find(e => e.key === key);
  if (all && x?.series) return saveSchedule(D.schedule.filter(e => e.series !== x.series));
  if (x) { saveSchedule(D.schedule.filter(e => e.key !== key)); if (x.item) off(x.item, Number(key.split(':')[1])); }
  else saveSchedule(D.schedule, [...D.unscheduled.filter(k => k !== key), key].slice(-300));
}

/** A calendar file that Google Calendar, Outlook and Apple Calendar can all open. */
export function calendarFile(list) {
  const safe = t => t.replace(/[\\;,]/g, x => `\\${x}`).replace(/\n/g, '\\n'), squash = d => d.replace(/[-:]/g, '');
  const utc = (date, time) => { const guess = Date.parse(`${date}T${time}Z`), there = schoolNow(new Date(guess)); return `${squash(new Date(2 * guess - Date.parse(`${there.date}T${there.time}Z`)).toISOString().slice(0, 19))}Z`; };
  const nextDay = d => squash(new Date(Date.parse(d) + 864e5).toISOString().slice(0, 10)), stamp = `${squash(new Date().toISOString().slice(0, 19))}Z`;
  // Lines may be no longer than 75 bytes, so long ones carry on with a space.
  const fold = l => { const out = ['']; let n = 0; for (const c of l) { const b = new TextEncoder().encode(c).length; if (n + b > 73) { out.push(' '); n = 1; } out[out.length - 1] += c; n += b; } return out.join('\r\n'); };
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Your Job For You//EN', ...list.flatMap(e => ['BEGIN:VEVENT', `UID:${flat(e.key).replace(/ /g, '-')}-${config.mode}@your-job-for-you`, `DTSTAMP:${stamp}`,
    ...(e.start ? [`DTSTART:${utc(e.date, e.start)}`, ...(e.end ? [`DTEND:${utc(e.date, e.end)}`] : [])] : [`DTSTART;VALUE=DATE:${squash(e.date)}`, `DTEND;VALUE=DATE:${nextDay(e.date)}`]),
    `SUMMARY:${safe(e.due ? `Due: ${e.title}` : e.title)}`, ...(e.place ? [`LOCATION:${safe(e.place)}`] : []), 'END:VEVENT']), 'END:VCALENDAR', ''].map(l => l && fold(l)).join('\r\n');
}

/** Things to raise at the next department meeting. They leave the list once an agenda with them on is approved. */
export const agenda = () => structuredClone(D.agenda.filter(x => !x.done));
export function addAgenda(text, id) {
  const mail = id && listInputs('email').find(m => `email:${m.id}` === getItem(id)?.key), x = { text: tidy(text, 300), by: mail?.from_name ?? '', item: id ?? null };
  if (!agenda().some(a => flat(a.text) === flat(x.text))) saveAgenda([...D.agenda.slice(-200), { ...x, id: ++D.seq, done: false }]);
}
export const removeAgenda = id => saveAgenda(D.agenda.filter(x => x.id !== id));
export const closeAgenda = ids => saveAgenda(D.agenda.map(x => ids.includes(x.id) ? { ...x, done: true } : x));
