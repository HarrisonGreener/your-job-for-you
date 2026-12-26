// An expert for every course in every year, made from the school's own list of courses. Each one is stored only once it's given something to read or told what to do.
import { D } from './db.js';
import { autoId, YEARS } from './experts.js';
import { inYears } from './subjects.js';

const GROUPS = [...YEARS.slice(0, 9).map(y => [y]), [10, 11], [12, 13]], low = t => String(t ?? '').trim().toLowerCase();
/** Used for the years the school's list says nothing about. */
const USUAL = [['English', '1-9'], ['English Language', '10-11'], ['English Literature', '10-13'], ['Maths', '1-13'], ['Further Maths', '12-13'], ['Science', '1-8'], ['Biology', '9-13'], ['Chemistry', '9-13'], ['Physics', '9-13'], ['Geography', '1-13'], ['History', '1-13'], ['Politics', '12-13'], ['Psychology', '12-13'], ['Economics', '12-13'], ['Business', '10-13'], ['Languages', '1-6'], ['Mandarin', '7-13'], ['French', '7-13'], ['Spanish', '7-13'], ['Computing', '1-9'], ['Computer Science', '10-13'], ['Art', '1-13'], ['Design and Technology', '1-13'], ['Drama', '1-13'], ['Music', '1-13'], ['Physical Education', '1-13'], ['PSHE', '1-13', 'programme']].map(([course, years, type]) => ({ course, years, type }));
export const bare = t => low(t).replace(/\byears?\s*[\d, and]*\b|\b(i?gcse|a[- ]?level|key stage \d|ks\d)\b/g, ' ').replace(/[()]/g, ' ').replace(/\s+/g, ' ').trim();
export const courseOf = x => x.course || bare(x.name);
/** The experts the user hasn't changed. Ones they made for the same course and years are left out, so nothing is listed twice. */
export function readyExperts(courses = []) {
  const mine = D.experts.map(x => [x.years, bare(courseOf(x)), String(x.id)]);
  return GROUPS.flatMap(group => {
    const own = courses.filter(c => c.course && group.some(y => inYears(c.years, y))), seen = new Set();
    return (own.length ? own : USUAL.filter(c => group.some(y => inYears(c.years, y)))).map(c => {
      const years = group.filter(y => inYears(c.years, y)), id = autoId(c.course, years, c.type === 'programme');
      return { id, years, course: c.course };
    }).filter(x => !seen.has(x.id) && seen.add(x.id) && !mine.some(([years, course, id]) => id === x.id || course === bare(x.course) && x.years.every(y => years.includes(y))));
  });
}
