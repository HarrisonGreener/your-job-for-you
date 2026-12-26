// Files that come with the app. They are all read once, when it opens.
const INSTRUCTIONS = ['shared', 'checker', 'inbox', 'marking', 'resources', 'moderation', 'progress', 'reports', 'curriculum', 'cover', 'reteach', 'results', 'exams', 'quality', 'briefing', 'budget', 'enrichment', 'homework', 'support', 'options', 'clubs'];
/** The spreadsheets a school can add, and what each one is for. */
export const SHEETS = {
  students: 'Students and their parents. Start with this one.', staff: 'Teachers and Heads of Department.', rubrics: 'Your exam board\u2019s marking criteria.',
  deadlines: 'Exam, assessment, report and coursework dates.', curriculum: 'Units you teach. Put \u201cneeded\u201d in status to have one written.', cover: 'Lessons that need cover.',
  timetable: 'Who teaches what, and when. Used to find cover when a teacher is away.', moderation: 'Work marked by two teachers.', budget: 'Budget lines and spending.', events: 'Trips, competitions and clubs.', notes: 'Items for your next meeting.',
  support: 'Students with learning support, what helps them and when to review it.',
  courses: 'Every course you offer, its department, years and exam board. This sets your departments.',
  clubs: 'Clubs, competitions and awards: who runs them, when, and how many have signed up.',
  options: 'The GCSE or A-level subjects students have chosen. Separate the subjects with semicolons.',
  homework: 'Subjects each year gets homework in, how often and how long. Leave the day empty and it\u2019s chosen for you.',
};
export const originals = {}; // path -> text

const inNode = !!globalThis.process?.versions?.node;
async function read(path) {
  const url = new URL(`../${path}`, import.meta.url);
  if (inNode) return (await import('node:fs/promises')).readFile(url, 'utf8');
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Part of the app is missing (${path}).`);
  return r.text();
}
export async function loadFiles() {
  const paths = [...INSTRUCTIONS.map(x => `instructions/${x}.txt`), ...Object.keys(SHEETS).map(x => `sample/${x}.csv`),
    ...['voice.txt', 'Assessment policy.txt', 'School handbook.txt', 'email.json', 'work.json', 'request.json', 'past.json', 'older.json', 'my-week.json', 'extras.json'].map(x => `sample/${x}`)];
  await Promise.all(paths.map(async p => { originals[p] = (await read(p)).replace(/\r\n?/g, '\n'); }));
}
