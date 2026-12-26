import { readFileSync, existsSync, readdirSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { config, schoolNow } from './config.mjs';
import { addInput } from './db.mjs';

export function parseCsv(text) {
  const rows = [[]]; let cell = '', q = false;
  text = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"' && text[i + 1] === '"') { cell += c; i++; } else if (c === '"') q = false; else cell += c; }
    else if (c === '"') q = true;
    else if (c === ',' || c === '\n') { rows.at(-1).push(cell.trim()); cell = ''; if (c === '\n') rows.push([]); }
    else cell += c;
  }
  rows.at(-1).push(cell.trim());
  const [head, ...body] = rows.filter(r => r.some(Boolean));
  return head ? body.map(r => Object.fromEntries(head.map((h, i) => [h.toLowerCase(), r[i] ?? '']))) : [];
}
const dir = () => join(config.schoolDir, config.mode);
const read = f => { const p = join(dir(), f); return existsSync(p) ? readFileSync(p, 'utf8') : ''; };

/** Handbook, policies, syllabus notes: plain text files every agent can read and cite. */
function knowledge() {
  const d = join(dir(), 'knowledge');
  return existsSync(d) ? readdirSync(d).filter(f => /\.(md|txt)$/i.test(f)).sort().map(f => ({ label: f.replace(/\.\w+$/, ''), text: readFileSync(join(d, f), 'utf8') })) : [];
}

/** Reads the department's files fresh each time, so edits are picked up without a restart. */
export function school() {
  // Sample files use dates like "+5" (five days from today) so that the example never goes stale.
  const date = v => /^[+-]\d+$/.test(v) ? new Date(Date.parse(schoolNow().date) + Number(v) * 864e5).toISOString().slice(0, 10) : v;
  const csv = n => parseCsv(read(`${n}.csv`)).map(x => 'date' in x ? { ...x, date: date(x.date) } : x);
  return {
    students: csv('students'), staff: csv('staff'), deadlines: csv('deadlines'), budget: csv('budget'),
    moderation: csv('moderation'), cover: csv('cover'), curriculum: csv('curriculum'),
    events: csv('events'), notes: csv('notes'), rubrics: JSON.parse(read('rubrics.json') || '[]'),
    voice: read('voice.md'), knowledge: knowledge(),
  };
}
/** Creates empty files for a real school: the headings from the sample, but none of its people. Never overwrites. */
export function makeTemplates() {
  const from = join(config.schoolDir, 'sample'), to = join(config.schoolDir, 'real');
  mkdirSync(join(to, 'knowledge'), { recursive: true });
  const put = (f, text) => { if (!existsSync(join(to, f))) writeFileSync(join(to, f), text); };
  for (const f of readdirSync(from)) {
    if (f.endsWith('.csv')) put(f, readFileSync(join(from, f), 'utf8').split(/\r?\n/)[0] + '\n');
    if (f === 'rubrics.json' || f === 'voice.md') put(f, readFileSync(join(from, f), 'utf8'));
  }
  return to;
}
export function loadSamples() {
  if (config.mode !== 'sample') return;
  for (const kind of ['email', 'work', 'request'])
    for (const x of JSON.parse(read(`${kind}.json`) || '[]')) addInput(kind, `sample:${x.ref}`, x);
}
/**
 * The approved rubric written for this exact task: either chosen in the app, or found because the
 * assignment's name contains the full title. Coursework always uses the exam board's criteria instead.
 */
export function matchTaskRubric(rubrics, work) {
  if (work.coursework) return;
  const flat = t => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  const found = work.rubric_id ? rubrics.find(x => x.id === work.rubric_id)
    : rubrics.find(x => ` ${flat(work.piece)} `.includes(` ${flat(x.title)} `));
  return found && { ...found, name: `Rubric written for "${found.title}"`, guidance: 'Written for this task. Use these criteria only.' };
}
/** Who an email is from, judged only by the address in the school's own files. */
export function senderKind(s, email) {
  const at = email.toLowerCase(), is = v => v?.toLowerCase() === at;
  return s.staff.some(x => is(x.email)) ? 'staff' : s.students.some(x => is(x.student_email)) ? 'student' : 'parent';
}
export function matchRubric(rubrics, text) {
  const t = text.toLowerCase();
  return rubrics.find(r => r.match.some(m => t.includes(m.toLowerCase())));
}
