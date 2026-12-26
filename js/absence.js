// Teachers who are away, and the lessons that need covering because of it.
import { addInput, D, listInputs, removeInputs, removeItems } from './db.js';
import { schoolNow } from './config.js';
import { dateOf } from './school.js';

const DAY = 864e5, real = d => /^\d{4}-\d\d-\d\d$/.test(d ?? '') && !Number.isNaN(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d;
const flat = t => String(t ?? '').toLowerCase().replace(/\s+/g, ' ').trim();
const slot = p => flat(p).replace(/^(period|p)\.? ?(?=\d)/, ''); // "Period 3", "P3" and "3" are the same
export const lessonKey = l => `cover:${l.date}:${flat(l.class)}:${slot(l.period)}`;
const datesIn = a => { const out = []; for (let t = Date.parse(a.from); t <= Date.parse(a.to); t += DAY) out.push(new Date(t).toISOString().slice(0, 10)); return out; };

/** Checks the dates read from a colleague's email. Returns the absence, or why it can't be used. */
export function readAbsence(a, person, email) {
  const today = schoolNow().date, from = dateOf(a.from), to = dateOf(a.to || a.from);
  if (!real(from) || !real(to) || to < from || Date.parse(to) - Date.parse(from) > 31 * DAY) return { problem: `${person.name} seems to be away, but the dates aren't clear. Ask them, then add the lessons in Cover.` };
  if (to < today) return {};
  return { absence: { key: `away:${email}`, teacher: person.name, from, to, lessons: (a.lessons ?? []).map(l => ({ ...l, date: l.date ? dateOf(l.date) : from })).filter(l => l.class?.trim() && real(l.date) && l.date >= from && l.date <= to) } };
}
/** A newer message about the same days replaces the older one, so "back Thursday, not Friday" works. */
export function markAway(a, s) {
  const older = listInputs('absence').filter(x => flat(x.teacher) === flat(a.teacher) && x.key !== a.key && x.from <= a.to && x.to >= a.from);
  if (!addInput('absence', a.key, a)) return false;
  for (const x of older) removeAway(x.id, s); return true;
}
export const awayNow = teacher => listInputs('absence').find(a => flat(a.teacher) === flat(teacher) && a.to >= schoolNow().date);
export const removeAway = (id, s) => {
  const gone = listInputs('absence').find(a => a.id === id); if (!gone) return;
  removeInputs(i => i.id === id); const still = new Set(lessons(s).map(lessonKey));
  removeItems(i => i.agent === 'cover' && i.status === 'pending' && lessonsFor(gone, s).some(l => lessonKey(l) === i.key) && !still.has(i.key));
};
/** What the email says comes first. The timetable fills in the rest. */
function lessonsFor(a, s) {
  const planned = datesIn(a).flatMap(date => { const day = new Date(date).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' }).toLowerCase();
    return s.timetable.filter(t => flat(t.teacher) === flat(a.teacher) && flat(t.day).length > 2 && day.startsWith(flat(t.day).slice(0, 3))).map(({ period, class: c, topic, text }) => ({ date, period, class: c, topic, text })); });
  const told = a.lessons.map(l => { const t = planned.find(p => p.date === l.date && flat(p.class) === flat(l.class) && (!l.period || slot(p.period) === slot(l.period))); return { date: l.date, period: l.period || t?.period || '', class: l.class, topic: l.topic || t?.topic || '', text: l.text || t?.text || '' }; });
  return [...told, ...planned.filter(p => !told.some(l => lessonKey(l) === lessonKey(p)))];
}
/** Every lesson that needs cover: from the spreadsheet, from teachers who are away, and ones typed in. */
export function lessons(s) {
  const all = [...listInputs('lesson'), ...s.cover, ...listInputs('absence').flatMap(a => lessonsFor(a, s))];
  return all.filter((l, n) => all.findIndex(x => lessonKey(x) === lessonKey(l)) === n);
}
export const away = s => listInputs('absence').filter(a => a.to >= schoolNow().date).map(a => ({ id: a.id, teacher: a.teacher, from: a.from, to: a.to, lessons: lessonsFor(a, s).length }));
