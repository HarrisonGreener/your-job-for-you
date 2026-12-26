import { addDocs, saveExpert } from './experts.js';
import { config, schoolNow } from './config.js';
import { addInput, addPast, D, listItems, saveAgenda, saveExamples, saveSchedule, setFiles, setSetting, setting, saveOlder } from './db.js';
import { originals, SHEETS } from './files.js';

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
const KNOWLEDGE = 'knowledge/';
/** The files in use: the made-up school's, or the ones added on this device. */
const files = () => config.mode === 'real' ? D.files ?? {} : sampleFiles;
const sampleFiles = new Proxy({}, {
  get: (_, k) => originals[`sample/${String(k).replace(KNOWLEDGE, '')}`],
  ownKeys: () => ['knowledge/Assessment policy.txt', 'knowledge/School handbook.txt'], getOwnPropertyDescriptor: () => ({ enumerable: true, configurable: true }),
});

/** One row per criterion in the spreadsheet becomes one set of criteria per course. */
function rubricsFrom(rows) {
  return [...Map.groupBy(rows.filter(r => r.course && r.name), r => r.course)].map(([course, rs]) => ({
    name: `Criteria for ${course}`, match: [course, ...rs.flatMap(r => (r.also_called ?? '').split(';')).map(x => x.trim()).filter(Boolean)],
    guidance: rs.map(r => r.guidance).filter(Boolean).join(' '),
    criteria: rs.map((r, i) => ({ code: r.code || `C${i + 1}`, name: r.name, max: Math.max(1, Math.round(Number(r.max)) || 1), bands: r.bands ?? '' })),
  }));
}
export const dateOf = v => /^[+-]\d+$/.test(v) ? new Date(Date.parse(schoolNow().date) + Number(v) * 864e5).toISOString().slice(0, 10) : isoDate(v ?? '');
/** Reads the department's files fresh each time, so changes are picked up at once. */
export function school() {
  const f = files();
  // Sample files use dates like "+5" (five days from today) so that the example never goes stale.
  const heads = n => parseCsv(`${blankSheet(n)}${blankSheet(n).trim().split(',').map(() => 'x').join(',')}`)[0];
  const csv = n => parseCsv(f[`${n}.csv`] ?? '').map(x => ({ ...Object.fromEntries(Object.keys(heads(n)).map(k => [k, ''])), ...x })).map(x => Object.fromEntries(Object.entries(x).map(([k, v]) => [k, /^(review_)?date$/.test(k) ? dateOf(v) : v])));
  return {
    ...Object.fromEntries(Object.keys(SHEETS).map(n => [n, csv(n)])), rubrics: rubricsFrom(csv('rubrics')), voice: f['voice.txt'] ?? '',
    knowledge: Object.keys(f).filter(k => k.startsWith(KNOWLEDGE)).sort().map(k => ({ label: k.slice(KNOWLEDGE.length).replace(/\.\w+$/, ''), text: f[k] })),
  };
}
/** Spreadsheets like to rewrite dates as 14/02/2027. Day comes first, as in Singapore and the UK. */
const isoDate = v => { const m = v.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/); return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : v; };
/** The headings from the sample, but none of its people. */
export const blankSheet = n => originals[`sample/${n}.csv`].split('\n')[0] + '\n';
export const sampleSheet = n => originals[`sample/${n}.csv`];

/** Works out what an added file is from its name, checks it and keeps it. Returns what happened, in words. */
export function addFile(name, text) {
  const stem = name.toLowerCase(), sheet = Object.keys(SHEETS).find(n => new RegExp(`^${n}(?![a-z])`).test(stem));
  if (/\.(xlsx?|numbers|ods)$/.test(stem)) return { ok: false, text: `${name}: save it as CSV first (File > Download > CSV).` };
  if (/\.(txt|md)$/.test(stem)) { const key = /^voice\./.test(stem) ? 'voice.txt' : KNOWLEDGE + name; setFiles({ ...D.files, [key]: text }); return { ok: true, text: `${name} added.` }; }
  if (!/\.csv$/.test(stem)) return { ok: false, text: `${name}: only CSV, Word, PowerPoint, PDF and text files can be added.` };
  if (!sheet) return { ok: false, text: `${name}: start the file name with one of these: ${Object.keys(SHEETS).join(', ')}.` };
  const want = blankSheet(sheet).trim().split(','), has = Object.keys(parseCsv(text.split(/\r?\n/)[0] + '\n' + want.map(() => 'x').join(','))[0] ?? {});
  if (!has.includes(want[0])) return { ok: false, text: `${name}: the first row must be the headings from the blank file.` };
  const lost = want.filter(x => !has.includes(x));
  setFiles({ ...D.files, [`${sheet}.csv`]: text });
  return { ok: true, text: `${name} added, ${parseCsv(text).length} rows.${lost.length ? ` Missing columns: ${lost.join(', ')}.` : ''}` };
}
export const removeFile = key => { const { [key]: _, ...rest } = D.files ?? {}; setFiles(rest); };
export function loadSamples() {
  if (config.mode !== 'sample') return;
  if (!listItems().length && !D.experts.length) for (const { docs, ...x } of JSON.parse(originals['sample/extras.json']).experts) addDocs(saveExpert(x).id, docs);
  for (const kind of ['email', 'work', 'request'])
    for (const [n, x] of JSON.parse(originals[`sample/${kind}.json`]).entries()) addInput(kind, `sample:${x.ref}`, x.expert ? { ...x, expert: D.experts.find(e => e.name === x.expert)?.id ?? null } : kind === 'email' ? { ...x, at: Date.now() - (n * 53 + 9) * 6e4 } : x);
  if (!listItems().length && !D.older.length) saveOlder(JSON.parse(originals['sample/older.json']).map(({ days, ...x }, n) => ({ ...x, key: `old:${n}`, at: Date.now() - days * 864e5 - n * 37e5, via: 'sample', snippet: x.body.replace(/\s+/g, ' ').slice(0, 200) })));
  if (!setting('timetable')) setSetting('timetable', JSON.parse(originals['sample/my-week.json']));
  if (!listItems().length) {
    const x = JSON.parse(originals['sample/extras.json']); saveExamples(x.examples.map(e => ({ ...e, id: ++D.seq }))); saveAgenda(x.agenda.map(a => ({ ...a, id: ++D.seq, item: null, done: false })));
    setSetting('my_name', x.ending.name); setSetting('ending', x.ending);
    saveSchedule(x.schedule.map(e => ({ ...e, date: dateOf(e.date), key: `typed:${++D.seq}`, from: 'you' })));
  }
  if (!listItems().length) JSON.parse(originals['sample/past.json']).forEach(({ days, filed, from, to, course, marking, ...x }, n) => addPast({ ...x, key: `past:${n}`, filed, action: from ? 'send_email' : marking ? 'record_mark' : 'save_doc',
    result: from ? `Sample mode: nothing was sent. This would go to ${to}.` : marking ? `Recorded ${marking.marks.reduce((a, m) => a + m.mark, 0)}/${marking.marks.reduce((a, m) => a + m.max, 0)} in the markbook.` : 'Approved.', meta: from ? { from, to } : marking ? { ...marking, course } : { course, docs: [{ title: x.title, text: x.draft }] } }, days));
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
export function matchRubric(rubrics, text) {
  const t = text.toLowerCase();
  return rubrics.find(r => r.match.some(m => t.includes(m.toLowerCase())));
}
