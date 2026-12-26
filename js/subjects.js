// Looks at the school one subject at a time. Nothing here uses AI.
import { best } from './folders.js';
import { yearIn } from './experts.js';
import { awayNow } from './absence.js';

/** Folders are fine-grained, such as English Literature. Schools are run in departments. */
const DEPARTMENT = { 'English Literature': 'English', 'English Language': 'English', History: 'History and Politics', Politics: 'History and Politics', Geography: 'Humanities', PE: 'PE and Sport' };
export const CLUBS = 'Clubs and events';
export const DEPARTMENTS = ['English', 'Maths', 'Science', 'Humanities', 'History and Politics', 'Economics and Business', 'Languages', 'Computing', 'Art', 'Design and Technology', 'Performing arts', 'PE and Sport', 'Programmes and skills', 'English support', 'Learning support', CLUBS];
export const WHOLE = 'Whole school';
/** The usual departments, plus any the school named in its own Courses list. */
export const departmentNames = s => [...new Set([...DEPARTMENTS, ...s.courses.map(c => c.department).filter(Boolean)])];
const has = (t, word) => { const n = t.indexOf(word), edge = c => !c || !/[a-z0-9]/.test(c); return n >= 0 && edge(t[n - 1]) && edge(t[n + word.length]); };
/** The school's own Courses list comes first. In a long email only names of two words or more count, because "art" or "music" can turn up anywhere. */
export const deptIn = (text, courses = []) => {
  const t = low(text);
  // English Language is also a course, so this has to be looked at first.
  if (t.length <= 80 && /english (language )?support|additional language|\beal\b/.test(t)) return 'English support';
  const own = courses.filter(c => c.course && c.department).flatMap(c => [[low(c.course), c.department], [low(c.department), c.department]]).filter(([n]) => (t.length <= 60 || /\s/.test(n)) && has(t, n)).sort((a, b) => b[0].length - a[0].length)[0];
  if (own) return own[1];
  const f = best(String(text ?? '')); return f ? DEPARTMENT[f] ?? f : /\benglish\b/i.test(text ?? '') ? 'English' : null;
};
/** Help with learning English is run separately from other support. */
export const supportDept = x => /additional language|\beal\b|english language/i.test(x?.need ?? '') ? 'English support' : 'Learning support';
const low = t => String(t ?? '').trim().toLowerCase();

/** The department something belongs to. What the user chose always wins. */
export function deptOf(i, s) {
  const deptIn = t => deptFor(t, s);
  const m = i.meta; if (m.dept) return m.dept;
  if (i.agent === 'support') return supportDept(s.support.find(x => x.name && i.title.includes(x.name)));
  if (['enrichment', 'clubs'].includes(i.agent)) return CLUBS;
  if (i.agent !== 'inbox') return deptIn(m.course) ?? deptIn(m.folder) ?? (['cover', 'reteach', 'resources', 'marking', 'curriculum'].includes(i.agent) ? classDept(m.class ?? m.course, s) ?? deptIn(`${i.title}\n${i.source}`) : null) ?? WHOLE;
  const who = low(m.to), words = `${i.title}\n${String(i.source ?? '').split('\n').slice(3).join('\n')}`, about = deptIn(words);
  const staff = s.staff.find(x => low(x.email) === who); if (staff) return about === CLUBS ? CLUBS : deptIn(staff.role) ?? about ?? WHOLE;
  if (about) return about;
  // Someone who writes without naming a subject belongs with theirs only if there is just one.
  const all = new Set(s.students.filter(x => low(x.student_email) === who || low(x.parent_email) === who).map(x => deptIn(x.course)).filter(Boolean));
  return all.size === 1 ? [...all][0] : WHOLE;
}
const deptFor = (t, s) => deptIn(t, s.courses);
const classDept = (c, s) => { const row = c && s.students.find(x => low(x.class) === low(c)); return row ? deptFor(row.course, s) : null; };

const num = v => v === '' || v == null || Number.isNaN(Number(v)) ? null : Number(v), avg = a => a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : null;
/** What is known about each department, from the school files. Ones with nothing in them are left out. */
export function departments(s) {
  const deptIn = t => deptFor(t, s), of = {}, at = d => d && (of[d] ??= { name: d, people: [], taught: [], courses: [], support: [], units: [], homework: [], clubs: [] });
  for (const c of s.courses) if (c.course) at(c.department || deptIn(c.course))?.taught.push({ course: c.course, years: c.years, board: c.exam_board, type: c.type });
  for (const c of clubs(s)) if (c.subject) at(deptIn(c.subject))?.clubs.push(c);
  for (const x of s.staff) at(deptIn(x.role))?.people.push({ name: x.name, role: x.role, email: x.email, ...(x.found && { found: true }) });
  for (const [course, rows] of Map.groupBy(s.students.filter(x => x.course), x => x.course)) {
    const d = at(deptIn(course)); if (!d) continue;
    const got = rows.map(x => ({ name: x.name, class: x.class, l: num(x.latest), p: num(x.previous), t: num(x.target) })), both = got.filter(x => x.l != null && x.t != null);
    d.courses.push({ course, students: rows.length, average: avg(got.filter(x => x.l != null).map(x => x.l)), target: avg(got.filter(x => x.t != null).map(x => x.t)), on: both.filter(x => x.l >= x.t).length, of: both.length });
    d.support.push(...both.filter(x => x.t - x.l >= 10 || (x.p != null && x.p - x.l >= 8)).map(x => ({ name: x.name, class: x.class, latest: x.l, target: x.t })));
  }
  for (const u of s.curriculum) at(deptIn(`${u.unit} ${u.text}`))?.units.push({ year: u.year, term: u.term, unit: u.unit, status: u.status });
  for (const h of s.homework) at(deptIn(h.subject))?.homework.push({ year: /^\d+$/.test(h.year) ? `Year ${h.year}` : h.year, subject: h.subject, how_often: h.how_often, minutes: h.minutes });
  for (const x of s.support) if (x.name) at(supportDept(x));
  return departmentNames(s).filter(d => of[d]).map(d => ({ ...of[d], people: of[d].people.sort((a, b) => /head/i.test(b.role) - /head/i.test(a.role)) }));
}
/** Students with a support plan, soonest review first. */
export const supported = s => s.support.filter(x => x.name).map(x => ({ ...x, dept: supportDept(x), year: yearIn(`Year ${x.year}`) ?? x.year })).sort((a, b) => (a.review_date || '9').localeCompare(b.review_date || '9'));
export const inYears = (years, y) => !y || !/\d/.test(years ?? '') || String(years).split(/[,;&]|\band\b/).some(p => { const [a, b = a] = p.match(/\d+/g)?.map(Number) ?? []; return y >= a && y <= b; });
/** The school's own record of a course for that year, such as which exam board it follows. The longest matching name wins. */
export const courseFor = (s, text, year) => { const t = low(text); return s.courses.filter(c => c.course && has(t, low(c.course)) && inYears(c.years, year)).sort((a, b) => b.course.length - a.course.length)[0]; };
/** Every club, with anything that needs sorting out. */
export function clubs(s) {
  return s.clubs.filter(c => c.club).map(c => {
    const n = num(c.places), x = num(c.signed_up), flags = [!c.leader && 'Needs a leader', c.leader && awayNow(c.leader) && 'Leader is away', n != null && x != null && x >= n && (x > n ? `${x - n} too many` : 'Full'), x != null && x < 4 && 'Few signed up'].filter(Boolean);
    return { club: c.club, kind: c.kind, leader: c.leader, day: c.day, time: c.time, place: c.place, years: c.years, places: n, signed_up: x, subject: c.subject, flags };
  });
}
/** Counts option choices, so the school can see which subjects will run. No opinion about any student comes into it. */
export function optionCounts(s) {
  return [...Map.groupBy(s.options.filter(x => x.name && yearIn(`Year ${x.year}`)), x => yearIn(`Year ${x.year}`))].sort((a, b) => a[0] - b[0]).map(([year, rows]) => {
    const next = year <= 9 ? 10 : 12, all = rows.map(x => ({ name: x.name, picks: x.choices.split(/;|\n/).map(p => p.trim()).filter(Boolean) })), sizes = all.map(x => x.picks.length).filter(Boolean), usual = sizes.sort((a, b) => sizes.filter(n => n === b).length - sizes.filter(n => n === a).length)[0] ?? 0, count = {};
    for (const x of all) for (const p of new Set(x.picks)) count[p] = (count[p] ?? 0) + 1;
    const offered = s.courses.filter(c => c.course && inYears(c.years, next)).map(c => low(c.course));
    return { year, stage: year <= 9 ? 'GCSE' : 'A-level', students: all.length, usual, counts: Object.entries(count).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])), missing: all.filter(x => !x.picks.length).map(x => x.name),
      short: all.filter(x => x.picks.length && x.picks.length < usual).map(x => `${x.name} (${x.picks.length} of ${usual})`), twice: all.filter(x => new Set(x.picks.map(low)).size < x.picks.length).map(x => x.name), unknown: offered.length ? Object.keys(count).filter(p => !offered.includes(low(p))) : [] };
  });
}
/** Staff who have written in but aren't on the Staff list, with the job title from the end of their email. Only used to fill in the department pages. It never gives anyone access to student records. */
export function foundStaff(s, items, roles = {}) {
  const known = new Set(s.staff.map(x => low(x.email))), found = new Map();
  for (const i of items) {
    const at = low(i.meta.to), name = i.source?.match(/^From: (.*?) </)?.[1]; if (i.agent !== 'inbox' || i.meta.from !== 'staff' || !at.includes('@') || known.has(at) || !name || name.includes('@')) continue;
    const own = i.source.split(/^(?:on .* wrote:|from: .*@.*|-{2,} ?original.*)$/im).slice(0, 2).join('\n').split('\n').slice(-8);
    const role = own.map(x => x.trim()).find(x => x.length < 70 && /^(?:(?:deputy|assistant|acting) )?(?:head|teacher|leader|director|coordinator) (?:of|for) [a-z]|^[a-z &]+ (?:teacher|department)$/i.test(x)) ?? found.get(at)?.role;
    found.set(at, { name, email: at, role: role ?? '', found: true });
  }
  // What the user chose always wins over what the email says.
  for (const x of found.values()) if (roles[x.email]) Object.assign(x, { role: roles[x.email], found: false });
  return [...found.values()].filter(x => x.role);
}
