// Works out who an email is from. What the user marks always wins, then the school's own files, then how the address ends.
import { setting } from './db.js';

export const WHO = ['parent', 'student', 'staff', 'other'];
const PUBLIC = /(^|\.)(gmail|googlemail|outlook|hotmail|live|msn|yahoo|ymail|icloud|me|mac|aol|proton|protonmail|qq|163|126|singnet|starhub)\.(com|net|me|sg|co\.uk|com\.sg)$/;
const split = a => { const at = a.lastIndexOf('@'); return [a.slice(0, at), a.slice(at + 1)]; };
const low = v => (v ?? '').trim().toLowerCase();
/** The endings given in Settings, such as school.edu. There can be more than one of each. */
export const endings = text => [...new Set(low(text).split(/[\s,;]+/).map(x => x.replace(/^.*@/, '')).filter(Boolean))];
export const inside = (domain, d) => domain === d || domain.endsWith(`.${d}`);
export const isPublic = domain => PUBLIC.test(domain);

/** Schools usually give students a number and teachers a name. */
const STUDENT = /(^|\.)(students?|pupils?|stu)\./, asStudent = { kind: 'student', how: 'A student address at your school', sure: false };
const byName = name => /\d{3,}/.test(name) ? { kind: 'student', how: 'A school address with a student number', sure: false } : { kind: 'staff', how: 'A school address with a name', sure: false };

/** Returns who it is, how that was decided, and whether it's certain enough to use the school's records. */
export function whoIs(s, m) {
  const at = low(m.from_email), [name, domain] = split(at), marks = setting('people', {});
  if (marks[at]) return { kind: marks[at], how: 'You marked them', sure: true };
  if (s.staff.some(x => low(x.email) === at)) return { kind: 'staff', how: 'In your staff list', sure: true };
  if (s.students.some(x => low(x.student_email) === at)) return { kind: 'student', how: 'In your student list', sure: true };
  if (s.students.some(x => low(x.parent_email) === at)) return { kind: 'parent', how: 'Parent of a student on your list', sure: true };
  if (m.kind && !/^(gmail|outlook):/.test(m.key)) return { kind: m.kind, how: 'You said so', sure: false };
  // Whichever ending fits most closely wins, so students.school.edu is not mistaken for school.edu.
  const given = setting('endings', {}), fits = who => endings(given[who]).filter(d => inside(domain, d)).sort((a, b) => b.length - a.length)[0]?.length ?? 0, t = fits('staff'), p = fits('student');
  if (t && !given.student) return STUDENT.test(domain) ? asStudent : byName(name); // only half of it was filled in, so it's still a guess
  if (t !== p) return t > p ? { kind: 'staff', how: 'Your teachers\u2019 email ending', sure: true } : { kind: 'student', how: 'Your students\u2019 email ending', sure: true };
  if (t) return byName(name);
  const of = list => new Set(list.filter(x => x?.includes('@')).map(x => split(low(x))[1]).filter(d => !isPublic(d)));
  const staff = of(s.staff.map(x => x.email)), students = of(s.students.map(x => x.student_email));
  if ([...staff, ...students].some(d => inside(domain, d))) {
    if (STUDENT.test(domain) || (students.has(domain) && !staff.has(domain))) return asStudent;
    return byName(name);
  }
  const text = `${m.subject}\n${m.body}`;
  if (isPublic(domain) || /\bmy (son|daughter|child|children|boy|girl|kid)\b/i.test(text)) return { kind: 'parent', how: 'Not a school address, so probably a parent', sure: false };
  return { kind: 'other', how: 'From another organisation', sure: false };
}
