// Experts: one for each year group or course, with the documents it reads before it writes anything.
import { D, saveExperts } from './db.js';

const K1 = 'Key Stage 1 (lower primary)', K2 = 'Key Stage 2 (upper primary)', S = 'Key Stage 3 (lower secondary)', G = 'GCSE', A = 'A-level';
export const YEARS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13];
export const levelOf = year => year <= 2 ? K1 : year <= 6 ? K2 : year <= 9 ? S : year <= 11 ? G : A;
/** The year a piece of work is for, from words such as "Year 10" or a class such as 11B. */
export const yearIn = t => { const m = String(t ?? '').match(/\byear\s*(1[0-3]|[1-9])\b/i) ?? String(t ?? '').match(/\b(1[0-3]|[7-9])[A-Z]\b/); return m ? Number(m[1]) : null; };
const A_LEVEL = /\bA[- ]?levels?\b|\bAS[- ]level\b/i, GCSE = /\bI?GCSEs?\b/i;

/** What's wrong with asking for this course for this year, if anything. Year 9 may start GCSE early, and sixth formers may resit. */
export function wrongLevel(year, text) {
  if (!year) return '';
  if (year <= 11 && A_LEVEL.test(text)) return `A-level work isn\u2019t right for Year ${year}.`;
  if (year <= 8 && GCSE.test(text)) return `GCSE work isn\u2019t right for Year ${year}.`;
  const stage = text.match(/\b(?:key stage |KS)([1-3])\b/i)?.[1], mine = year <= 2 ? '1' : year <= 6 ? '2' : year <= 9 ? '3' : '';
  if (stage && stage !== mine) return `Key Stage ${stage} work isn\u2019t right for Year ${year}.`;
  return '';
}
/** Signs in finished work that it was written for somebody else. */
export function levelWarnings(year, text) {
  if (!year) return [];
  const out = [wrongLevel(year, text)].filter(Boolean).map(x => `${x} The work mentions it, so check it suits the class.`), other = [...new Set([...text.matchAll(/\bYear (1[0-3]|[1-9])\b/gi)].map(m => Number(m[1])))].filter(y => y !== year);
  if (other.length) out.push(`This is for Year ${year}, but it mentions Year ${other.join(' and Year ')}.`);
  if (year <= 8 && /\bAO\d\b/.test(text)) out.push(`This uses exam skill codes such as AO1, which Year ${year} students may not know.`);
  return out;
}

const tidy = (t, max) => String(t ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
export const MAX_TEXT = 400_000; const ROOM = 1_500_000;
export const listExperts = () => D.experts.map(({ docs, ...x }) => ({ ...x, docs: docs.map(({ id, name, text, cut, added }) => ({ id, name, size: text.length, cut: !!cut, added })) }));
/** What makes work good in each subject. An expert starts with this, and the user can change it. */
const CRAFT = [
  [/english|literature|language arts/i, 'Use a short extract where it helps. Ask for evidence from the text and how the writer\u2019s choices work. Include some of the students\u2019 own writing.'],
  [/math|statistic/i, 'Start with one worked example. Move from practice to problems with words, then one that needs reasoning. Check every answer, and show full working in the teacher notes.'],
  [/computer|computing|artificial intelligence/i, 'Mix explaining with doing. Include reading code or tracing steps before writing any. Test every piece of code by hand and give the expected output.'],
  [/science|biology|chemistry|physics/i, 'Link ideas to a practical or something real. Use correct units and keywords. Include reading data, and list the safety points for any practical.'],
  [/geography/i, 'Use a named place, and a map, graph or figures described in words. Ask for causes, effects and a judgement.'],
  [/history|politic/i, 'Give a source or a clear account to work from. Ask about cause, change and how far students agree. Use correct dates, and show more than one view.'],
  [/econom|business/i, 'Use a short real-life case. Include a calculation or a diagram described in words, then ask for a judgement with reasons.'],
  [/psycholog/i, 'Name the study or theory, and separate what was found from what it might mean. Handle sensitive topics with care.'],
  [/mandarin|chinese|french|spanish|language/i, 'Cover reading, writing, listening or speaking. Give the vocabulary first, with English meanings. Build from words to sentences, and keep grammar at this level.'],
  [/\bart\b|art and design/i, 'Give a practical task with an artist or technique to study. Ask students to explain their choices. List the materials.'],
  [/design|technology/i, 'Start from a user or a problem. Cover research, design, making and testing. List materials and safety points.'],
  [/drama|theatre/i, 'Include something to perform, and time to discuss it. Ask how voice, movement and staging affect an audience.'],
  [/music/i, 'Combine listening, playing and composing. Use the correct musical words, and give choices for different instruments.'],
  [/physical|\bpe\b|sport/i, 'Say what space and kit is needed. Include a warm-up, a version for different abilities, and safety points. For theory, use examples from sport.'],
  [/pshm?e|wellbeing/i, 'Keep it calm and respectful. Use made-up examples, never ask students to share private things, and say where they can get help.'],
];
export const craftFor = course => CRAFT.find(([re]) => re.test(course))?.[1] ?? 'Use clear steps, a real-life example, and time for students to explain their thinking.';
const same = (a, b) => String(a) === String(b);
export const autoId = (course, years, programme) => `a:${programme ? 'p' : 'c'}:${years.join('-')}:${course}`;
export const isAuto = id => /^a:[cp]:[\d-]+:./.test(String(id));
/** The name of a ready-made expert, such as "Year 8 Geography" or "GCSE Geography". */
export function autoName(id) {
  const [, kind, y, ...rest] = String(id).split(':'), years = y.split('-').map(Number), course = rest.join(':'), plain = course.replace(/^(I?GCSE|A[- ]level)\s+/i, '');
  return kind === 'c' && years[0] >= 10 ? `${years[0] >= 12 ? 'A-level' : 'GCSE'} ${plain}` : `Year ${years.join(' and ')} ${course}`;
}
function auto(id) {
  if (!isAuto(id)) return undefined;
  const [, , y, ...rest] = id.split(':'), years = y.split('-').map(Number), course = rest.join(':').slice(0, 80); if (!years.every(n => YEARS.includes(n))) return undefined;
  return { id, name: autoName(id), years, course, notes: craftFor(course), docs: [] };
}
export const getExpert = id => D.experts.find(x => same(x.id, id)) ?? auto(id);
/** A ready-made expert is stored the first time it's changed. */
const keep = id => { const x = getExpert(id); if (x && !D.experts.includes(x)) saveExperts([...D.experts, x]); return D.experts.find(e => same(e.id, id)); };
/** Returns what's wrong, or the expert's id. */
export function saveExpert({ id, name, years, notes, course }) {
  if (isAuto(id)) { const x = keep(id); if (!x) return { problem: 'That expert no longer exists.' }; saveExperts(D.experts.map(e => e === x ? { ...x, notes: String(notes ?? '').trim().slice(0, 4000) } : e)); return { id }; }
  const list = [...new Set((years ?? []).map(Number))].filter(y => YEARS.includes(y)).sort((a, b) => a - b);
  if (!list.length) return { problem: 'Choose at least one year.' };
  if (new Set(list.map(levelOf)).size > 1) return { problem: 'Those years study at different levels. Make a separate expert for each level, so that nobody gets work meant for another year.' };
  const title = tidy(name, 60) || `Year ${list.join(' and ')}`;
  if (D.experts.some(x => !same(x.id, id) && x.name.toLowerCase() === title.toLowerCase())) return { problem: 'There is already an expert with that name.' };
  const old = getExpert(id), x = { docs: [], ...old, id: old?.id ?? ++D.seq, name: title, years: list, ...(course && { course }), notes: String(notes ?? '').trim().slice(0, 4000) };
  saveExperts(old ? D.experts.map(e => e === old ? x : e) : [...D.experts, x]); return { id: x.id };
}
export const removeExpert = id => saveExperts(D.experts.filter(x => !same(x.id, id)));
/** Adds documents for an expert to read. One with the same name, or the one named by `old`, is replaced and never read again. */
export function addDocs(id, files, old) {
  const x = keep(id); if (!x) return 'That expert no longer exists.';
  const names = new Set(files.map(f => f.name)), docs = [...x.docs.filter(d => !names.has(d.name) && d.id !== Number(old)), ...files.map(f => ({ id: ++D.seq, name: tidy(f.name, 150), text: String(f.text).slice(0, MAX_TEXT), cut: !!f.cut || f.text.length > MAX_TEXT, added: new Date().toISOString() }))];
  if (docs.reduce((a, d) => a + d.text.length, 0) > ROOM) return 'That\u2019s too much for one expert. Remove a document, or make another expert.';
  saveExperts(D.experts.map(e => e === x ? { ...x, docs } : e));
}
export function removeDoc(id, doc) { const x = keep(id); if (x) saveExperts(D.experts.map(e => e === x ? { ...x, docs: x.docs.filter(d => d.id !== Number(doc)) } : e)); }
/** Clears everything an expert has read, and what it picked up from changes to its earlier work. Its name, years and notes stay. */
export const startAgain = id => saveExperts(D.experts.map(e => same(e.id, id) ? { ...e, docs: [], since: D.seq } : e));

const COMMON = new Set('about above after again also because been before being between both could does each english example from have here into know level make more most must need only other over pupils should some student students such task than that their them then there these they this those through topic unit using very were what when where which while will with work worksheet would year your'.split(' '));
const words = t => [...new Set((String(t).toLowerCase().match(/[\p{L}']{4,}/gu) ?? []).map(w => w.replace(/'s$/, '').replace(/s$/, '')))].filter(w => !COMMON.has(w));
const yearsIn = t => [...new Set([...String(t ?? '').matchAll(/\bYear\s*(1[0-3]|[1-9])\b/gi), ...String(t ?? '').matchAll(/\b(1[0-3]|[7-9])[A-Z]\b/g)].map(m => Number(m[1])))];
/**
 * Who should make the work an email asks for, when the email makes that plain. Returns null if it doesn't.
 * Looks for one year or class, then for students it names, then for a topic that only one expert has documents about.
 */
export function recommend({ topic, text, email, students = [], ready = [] }) {
  // Within a year: the course it names, then the one whose documents cover the topic, then the only one there is.
  const knows = year => {
    const all = [...D.experts, ...ready].filter(x => x.years.includes(year)), one = list => list.length === 1 ? list[0].id : null, want = words(topic);
    const names = t => { const hit = all.filter(x => x.course && new RegExp(`(?<![\\p{L}])${x.course.replace(/^(I?GCSE|A[- ]level)\s+/i, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}])`, 'iu').test(t)), most = Math.max(...hit.map(x => x.course.length)); return one(hit.filter(x => x.course.length === most)); };
    const covers = want.length ? D.experts.filter(x => x.years.includes(year) && (has => want.every(w => has.has(w)))(new Set(words(x.docs.map(d => d.text).join(' '))))) : [];
    return { expert: names(`${topic ?? ''} ${text ?? ''}`) ?? names(String(email ?? '')) ?? one(covers) ?? one(all), year };
  };
  for (const t of [`${topic ?? ''} ${text ?? ''}`, email]) { const y = yearsIn(t); if (y.length === 1) return { ...knows(y[0]), why: `it\u2019s for Year ${y[0]}` }; if (y.length) return null; }
  const low = String(email ?? '').toLowerCase(), named = students.filter(s => s.name && low.includes(s.name.toLowerCase())), y = [...new Set(named.map(s => yearIn(`Year ${s.year}`) ?? yearIn(s.class)).filter(Boolean))];
  if (y.length === 1) return { ...knows(y[0]), why: `${named[0].name} is in Year ${y[0]}` }; if (y.length) return null;
  const want = words(topic), able = want.length ? D.experts.filter(x => { const has = new Set(words(x.docs.map(d => d.text).join(' '))); return want.every(w => has.has(w)); }) : [];
  return able.length === 1 ? { expert: able[0].id, year: able[0].years.length === 1 ? able[0].years[0] : null, why: `only its documents cover \u201c${topic}\u201d` } : null;
}
/** Cuts a document into parts of about a page, at a gap between paragraphs where there is one. */
function parts(text, size = 1800) {
  const out = []; let now = '';
  for (const p of text.split(/\n\n+/).flatMap(x => x.length <= size ? [x] : x.match(new RegExp(`[\\s\\S]{1,${size}}(?:\\s|$)|[\\s\\S]{1,${size}}`, 'g')))) { if (now && now.length + p.length > size) { out.push(now); now = ''; } now += (now ? '\n\n' : '') + p; }
  return now ? [...out, now] : out;
}
/**
 * What an expert should read for one piece of work. Everything, if it fits.
 * Otherwise the start of each document, then the parts that say most about the topic.
 * `found` is false if none of its documents mention the topic at all.
 */
export function reading(x, topic, room = 70_000) {
  const want = words(topic), all = x.docs.flatMap((d, n) => parts(d.text).map((text, k) => ({ n, k, text, has: new Set(words(text)) }))), hits = want.map(w => all.filter(p => p.has.has(w)).length);
  const found = !want.length || hits.some(Boolean), total = all.reduce((a, p) => a + p.text.length, 0);
  let pick = all;
  if (total > room) {
    const score = p => (p.k === 0 ? 0.5 : 0) + want.reduce((a, w, i) => a + (p.has.has(w) ? Math.log(1 + all.length / hits[i]) : 0), 0), near = new Map(all.map(p => [p, score(p)]));
    let left = room; pick = all.toSorted((a, b) => near.get(b) - near.get(a) || a.n - b.n || a.k - b.k).filter(p => p.text.length <= left && (left -= p.text.length, true));
  }
  const docs = x.docs.map((d, n) => { const mine = pick.filter(p => p.n === n).sort((a, b) => a.k - b.k); return { name: d.name, text: mine.map((p, i) => (i && mine[i - 1].k !== p.k - 1 ? '[...]\n\n' : '') + p.text).join('\n\n') }; }).filter(d => d.text);
  return { docs, found, partly: total > room };
}
