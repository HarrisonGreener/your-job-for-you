// What the agents learn from the user: essays a teacher has marked, marks they changed and replies they edited.
// Only patterns are passed on. The words of one family's email never go into another's.
import { D, listItems, saveExamples, setSetting, setting } from './db.js';

const low = t => String(t ?? '').toLowerCase().trim();
const since = agent => setting('learn_from', {})[agent] ?? 0;
export const forget = agent => setSetting('learn_from', { ...setting('learn_from', {}), [agent]: D.seq });
const total = marks => marks.reduce((a, m) => a + m.mark, 0);

/** An example only helps if it was marked with the criteria in use now. */
const fits = (x, rubric) => x.criteria === rubric.name && x.marks.length === rubric.criteria.length && rubric.criteria.every(c => x.marks.some(m => m.code === c.code && m.max === c.max));
export const canBeExample = m => !!m.marks && /^Criteria for /.test(m.criteria ?? '');
export function addExample(x) { saveExamples([...D.examples.filter(e => low(e.text) !== low(x.text) || e.criteria !== x.criteria), { ...x, id: ++D.seq }]); }
export const removeExample = id => saveExamples(D.examples.filter(x => x.id !== id));
export const listExamples = () => D.examples.map(x => ({ id: x.id, criteria: x.criteria, task: x.task, mark: total(x.marks), max: x.marks.reduce((a, m) => a + m.max, 0), from: x.from ?? null }));
/** Up to three for the same criteria: the lowest, the middle and the highest. */
export function examplesFor(rubric, text) {
  const all = D.examples.filter(x => fits(x, rubric) && low(x.text) !== low(text)).sort((a, b) => total(a.marks) - total(b.marks));
  const pick = all.length > 3 ? [all[0], all[Math.floor(all.length / 2)], all.at(-1)] : all;
  return { names: pick.map(x => x.student).filter(Boolean), given: pick.map(x => ({ task: x.task, teacher_marks: x.marks.map(m => `${m.code}: ${m.mark} out of ${m.max}`), ...(x.comment && { teacher_comment: x.comment }), student_work: x.text.slice(0, 6000) })) };
}

const marked = test => listItems(i => i.agent === 'marking' && i.status === 'done' && i.meta.first_marks && i.id > since('marking') && test(i.meta)).slice(-20);
/** How far the teacher moves each kind of mark on average. Says nothing until there are five pieces to go on. */
export function corrections(criteria) {
  const done = marked(m => m.criteria === criteria); if (done.length < 5) return null;
  const notes = done[0].meta.marks.flatMap(c => {
    const gaps = done.map(i => { const now = i.meta.marks.find(m => m.code === c.code), was = i.meta.first_marks[c.code]; return now && was != null ? now.mark - was : null; }).filter(x => x != null), avg = gaps.reduce((a, b) => a + b, 0) / gaps.length;
    return gaps.length >= 5 && Math.abs(avg) >= 0.5 ? [`${c.code} ${c.name}: the teacher usually gives about ${Math.abs(avg).toFixed(1)} ${avg < 0 ? 'less' : 'more'} than was suggested, out of ${c.max}.`] : [];
  });
  return { pieces: done.length, notes };
}
/** For the user: how close the suggested marks have been to the ones they approved. */
export function closeness() {
  const done = marked(() => true), gaps = done.map(i => i.meta.marks.reduce((a, m) => a + m.mark - (i.meta.first_marks[m.code] ?? m.mark), 0));
  return done.length ? { pieces: done.length, changed: done.filter(i => i.meta.marks.some(m => m.mark !== (i.meta.first_marks[m.code] ?? m.mark))).length, average: Math.round(gaps.reduce((a, b) => a + b, 0) / done.length * 10) / 10 } : null;
}

const GREET = /^(dear|hi|hello|good morning|good afternoon)\b/i, CLOSE = /^(kind regards|best wishes|many thanks|warm regards|best regards|regards|thanks|thank you|yours sincerely)\b/i;
const sentences = t => t.split(/(?<=[.!?])\s+|\n+/).map(x => x.trim()).filter(x => x.split(/\s+/).length > 3);
const often = (list, n = 2) => { const seen = Map.groupBy(list, low); return [...seen.values()].filter(x => x.length >= n).map(x => x[0]); };
const line = (t, re) => t.split('\n').map(x => x.trim().match(re)?.[1]).find(Boolean);
/** Habits seen in the last ten drafts the user edited. A sentence only counts if it came up twice, and never if it names anyone or gives a figure. */
export function habits(agent, names = [], like = () => true) {
  const done = listItems(i => i.agent === agent && i.status === 'done' && i.meta.drafted && i.id > since(agent) && like(i)).slice(-10), out = [];
  if (done.length < 2) return out;
  const plain = x => !/\d|@|\[/.test(x) && !names.some(n => new RegExp(`(?<![\\p{L}])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}])`, 'u').test(x)) && !GREET.test(x);
  if (done.length >= 3) { const size = done.reduce((a, i) => a + i.draft.length / Math.max(1, i.meta.drafted.length), 0) / done.length; if (size < 0.85) out.push(`They usually shorten drafts by about ${Math.round((1 - size) * 100)}%. Write less.`); if (size > 1.15) out.push(`They usually add about ${Math.round((size - 1) * 100)}% to drafts. Give a little more detail.`); }
  for (const [re, say] of [[GREET, x => `They start with "${x}".`], [CLOSE, x => `They finish with "${x}".`]]) { const mine = often(done.map(i => { const now = line(i.draft, re), was = line(i.meta.drafted, re); return now && low(now) !== low(was) ? now : null; }).filter(Boolean)); if (mine[0]) out.push(say(mine[0])); }
  const only = (a, b) => { const has = new Set(sentences(b).map(low)); return [...new Set(sentences(a).filter(x => !has.has(low(x)) && plain(x)))]; };
  for (const x of often(done.flatMap(i => only(i.meta.drafted, i.draft))).slice(0, 4)) out.push(`They keep taking out: "${x}"`);
  for (const x of often(done.flatMap(i => only(i.draft, i.meta.drafted))).slice(0, 4)) out.push(`They keep adding: "${x}"`);
  return out;
}
