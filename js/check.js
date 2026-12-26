import { schoolNow } from './config.js';

const S = { type: 'string' };
export const CHECK_SCHEMA = {
  type: 'object', required: ['problems', 'corrected_text'],
  properties: {
    problems: { type: 'array', items: { type: 'object', required: ['text', 'problem', 'fixed'], properties: { text: S, problem: S, fixed: { type: 'boolean' } } } },
    corrected_text: S,
  },
};
/** Takes out a title the AI made up, as in "Ms Daniel Koh". It stays if a source uses that title for them. */
export function noFalseTitles(text, names, hay) {
  for (const n of names.filter(n => n.includes(' '))) text = text.replace(new RegExp(`\\b(Mr|Mrs|Ms|Miss|Mdm|Dr)\\.? ${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}])`, 'gu'), (all, title) => new RegExp(`\\b${title}\\.? (?:${n.split(' ').map(w => w.replace(/[^\p{L}'-]/gu, '')).filter(Boolean).join('|')})`, 'u').test(hay) ? all : n);
  return text;
}
/** The checker should make small changes. If it sends back something else, such as "No changes needed", keep the draft. */
export function sameText(before, after) {
  const words = t => new Set(t.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []), a = words(before), b = words(after); if (a.size < 20) return b.size > 0; // too short to tell
  return [...a].filter(w => b.has(w)).length >= a.size * .4;
}
/** For work students will do, the checker can also put right the parts beside the main text. */
export const checkSchema = agent => !agent.makes ? CHECK_SCHEMA : { type: 'object', properties: { ...CHECK_SCHEMA.properties, ...(agent.schema.properties.teacher_notes && { corrected_teacher_notes: S }), corrected_rubric: agent.schema.properties.rubric }, get required() { return Object.keys(this.properties); } };
/** Finds marks that no band describes, so nobody has to guess. Only looks when every band starts with its marks, as in "3-4: ...". */
export function bandGaps(rubric = []) {
  return rubric.flatMap(c => {
    const got = [...c.bands.matchAll(/(?:^|[\n.;,)] *|\s)(\d{1,3})(?: ?(?:-|\u2013|to) ?(\d{1,3}))?(?: marks?)? ?:/g)].map(m => [+m[1], +(m[2] ?? m[1])]); if (got.length < 2 && !(got[0] && got[0][1] > got[0][0])) return [];
    const none = []; for (let n = 1; n <= c.max; n++) if (!got.some(([a, b]) => n >= Math.min(a, b) && n <= Math.max(a, b))) none.push(n);
    const over = Math.max(...got.flat()) > c.max;
    return [...(none.length ? [`The rubric doesn\u2019t say what earns ${none.join(', ')} for \u201c${c.name}\u201d.`] : []), ...(over ? [`The rubric describes more than ${c.max} marks for \u201c${c.name}\u201d.`] : [])];
  });
}
/** Every agent must say where its facts came from. */
export const withCitations = schema => ({
  ...schema, required: [...schema.required, 'sources', 'unsupported'],
  properties: {
    ...schema.properties,
    sources: { type: 'array', items: { type: 'object', required: ['claim', 'source', 'quote'], properties: { claim: S, source: S, quote: S } } },
    unsupported: { type: 'array', items: S },
  },
});

const nice = k => k.replaceAll('_', ' ').replace(/^./, c => c.toUpperCase());
/** Everything the agent is given, numbered so that it can be cited. */
export function buildSources(job, s) {
  const own = Object.entries(job.payload ?? { department_files: job.facts }).filter(([, v]) => v != null && v.length !== 0).map(([k, v]) => ({ label: nice(k), content: v }));
  let room = 120_000;
  const shared = (s.knowledge ?? []).map(k => { const content = k.text.slice(0, room); room -= content.length; return { label: k.label, content }; }).filter(k => k.content);
  return [...own, ...shared].map((x, i) => ({ id: `S${i + 1}`, ...x }));
}

const flat = v => typeof v === 'object' && v ? Object.values(v).map(flat).join('\n') : String(v);
const norm = t => t.toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\s,:;{}[\]"]+/g, ' ').trim();
const numbers = t => new Set((t.match(/\d+(?:\.\d+)?/g) ?? []).filter(n => n.length > 1).map(n => String(Number(n))));

/** Takes out long dashes, which make writing look machine-made. The AI is told not to use them, but may still do it. */
export const undash = v => typeof v === 'string'
  ? v.replace(/(\d)[ \t]*[\u2013\u2014][ \t]*(?=\d)/g, '$1-').replace(/^([ \t]*)[\u2013\u2014][ \t]*/gm, '$1- ').replace(/([,.;:?!])[ \t]*[\u2013\u2014][ \t]*/g, '$1 ').replace(/[ \t]*\u2014[ \t]*|[ \t]+\u2013[ \t]+/g, ', ').replace(/, $/gm, '')
  : Array.isArray(v) ? v.map(undash) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, undash(x)])) : v;

const MONTH = 'Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sept?(?:ember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?', DAY = '(?:(Mon|Tues?|Wed(?:nes)?|Thu(?:rs)?|Fri|Sat(?:ur)?|Sun)(?:day)?,? +(?:the +)?)?';
const monthOf = m => ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'].indexOf(m.slice(0, 3).toLowerCase()) + 1;
/** Every calendar date in some text, however it is written. */
export function datesIn(t) {
  const out = [], add = (text, y, m, d, day) => { if (m >= 1 && m <= 12 && d >= 1 && d <= 31) out.push({ text: text.trim(), key: `${m}-${d}`, y: y ? Number(y) : null, m, d, day: day?.slice(0, 3) }); };
  for (const x of t.matchAll(/\b(\d{4})-(\d\d)-(\d\d)\b/g)) add(x[0], x[1], +x[2], +x[3]);
  for (const x of t.matchAll(/\b(\d{1,2})[/.](\d{1,2})[/.](\d{4})\b/g)) add(x[0], x[3], +x[2], +x[1]);
  for (const x of t.matchAll(new RegExp(`\\b${DAY}(\\d{1,2})(?:st|nd|rd|th)?(?: *(?:-|to|and) *(\\d{1,2})(?:st|nd|rd|th)?)? +(?:of +)?(${MONTH})\\b(?:,? +(\\d{4}))?`, 'g'))) { add(x[0], x[5], monthOf(x[4]), +x[2], x[1]); if (x[3]) add(x[0], x[5], monthOf(x[4]), +x[3]); }
  for (const x of t.matchAll(new RegExp(`\\b${DAY}(${MONTH}) +(\\d{1,2})(?:st|nd|rd|th)?\\b(?!:)(?:,? +(\\d{4}))?`, 'g'))) add(x[0], x[4], monthOf(x[2]), +x[3], x[1]);
  return out;
}
export const timesIn = t => [...t.matchAll(/\b(\d{1,2})(?:[:.](\d\d))? ?([ap])\.?m\b|\b(\d{1,2}):(\d\d)\b/gi)].map(x => ({ text: x[0], key: x[3] ? `${+x[1] % 12 + (x[3].toLowerCase() === 'p' ? 12 : 0)}:${x[2] ?? '00'}` : `${+x[4]}:${x[5]}` }));
const classesIn = t => [...new Set(t.match(/\b(?:[7-9]|1[0-3])[A-Z]\b/g) ?? [])];
const holds = (text, name) => new RegExp(`(?<![\\p{L}\\p{N}])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'u').test(text);
/** First names that are also ordinary words, which would raise false alarms on their own. */
const ORDINARY = /^(April|Art|August|Bill|Dawn|Faith|Grace|Hope|Joy|June|Mark|May|Rose|Sky|Summer|Will)$/;
const unique = a => [...new Set(a)];

/** Looks for people, dates, times and classes that the draft mentions but its sources do not. */
export function looseFacts({ factual, draft, hay, names = [], own = '' }) {
  const text = own ? draft.replaceAll(own, '') : draft, out = [], today = schoolNow().date;
  // "Priya" in an email is Priya Nair if nobody else has that first name.
  const first = n => n.split(' ')[0], meant = n => n.includes(' ') && holds(hay, first(n)) && names.filter(x => x.includes(' ') && first(x) === first(n)).length === 1;
  const people = names.filter(n => !ORDINARY.test(n) && holds(text, n) && !holds(hay, n) && !meant(n) && !names.some(x => x !== n && x.includes(' ') && x.split(' ').includes(n) && meant(x))).sort((a, b) => b.length - a.length);
  const wrong = people.filter((n, k) => !people.slice(0, k).some(x => holds(x, n)));
  if (factual) for (const x of text.matchAll(/(?:^|\n)Dear (?:(?:Mr|Mrs|Ms|Miss|Mdm|Madam|Dr)\.? )?(\p{Lu}[\p{L}'-]+)|\b(?:Mr|Mrs|Ms|Miss|Mdm|Madam|Dr)\.? (\p{Lu}[\p{L}'-]+)/gu)) { const n = x[1] ?? x[2]; if (!holds(hay, n) && !/^(Sir|Madam|Parents?|Guardians?|Carers?|All|Colleagues?|Students?|Famil(?:y|ies)|Team|Everyone)$/.test(n)) wrong.push(n); }
  if (wrong.length) out.push(`Not named in the source material: ${unique(wrong).slice(0, 5).join(', ')}. Make sure this is the right person.`);
  const dates = datesIn(text), known = new Set(datesIn(hay).map(d => d.key)), near = [-1, 0, 1].map(n => { const d = new Date(Date.parse(today) + n * 864e5); return `${d.getUTCMonth() + 1}-${d.getUTCDate()}`; });
  for (const d of dates.filter(x => x.day)) { // the nearest year, unless one is given
    const real = [d.y ? [d.y] : [-1, 0, 1].map(n => Number(today.slice(0, 4)) + n)].flat().map(y => Date.UTC(y, d.m - 1, d.d)).sort((a, b) => Math.abs(a - Date.parse(today)) - Math.abs(b - Date.parse(today)))[0];
    const day = new Date(real).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' }); if (!day.startsWith(d.day)) out.push(`The day and date don't match: ${d.text} is a ${day}.`);
  }
  if (!factual) return out;
  const say = (what, list) => { if (list.length) out.push(`${what} not in the source material: ${unique(list).slice(0, 5).join(', ')}.`); };
  // People write "mon 15" or "friday 8th" and leave the month out.
  const said = d => { const w = new Date(Date.UTC(Number(today.slice(0, 4)) + (Date.UTC(Number(today.slice(0, 4)), d.m - 1, d.d) < Date.parse(today) - 6048e5 ? 1 : 0), d.m - 1, d.d)).toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' }); return new RegExp(`\\b${w}[a-z]*,? +(?:the +)?0?${d.d}(?:st|nd|rd|th)?\\b`, 'i').test(hay); };
  say('Dates', dates.filter(d => !known.has(d.key) && !near.includes(d.key) && !said(d)).map(d => d.text));
  const times = new Set(timesIn(hay).map(x => x.key)); // "3.30, or maybe 3?" gives an hour without am or pm.
  const hour = key => { const [h, m] = key.split(':').map(Number); return m === 0 && new RegExp(`\\b(?:at|or|maybe|about|around|by|till?|until|from|to|for) ${h % 12 || 12}(?![\\d:.]*\\d)(?! ?(?:-|to|am|pm|a\\.m|p\\.m|st|nd|rd|th|[a-z]{3}))`, 'i').test(hay); };
  say('Times', timesIn(text).filter(x => !times.has(x.key) && !hour(x.key) && !/^0:/.test(x.key)).map(x => x.text));
  say('Classes', classesIn(text).filter(c => !holds(hay, c)));
  return out;
}

/** Checks made by ordinary code, not by the AI marking its own work. */
export function verify({ agent, out, review, sources, draft, example, names, own, extra = '' }) {
  const warnings = [];
  const cited = (out.sources ?? []).map(c => {
    const q = norm(c.quote ?? ''), has = x => q.length > 1 && (norm(flat(x.content)).includes(q) || norm(JSON.stringify(x.content)).includes(q));
    // If it gave the source another name, any source that has the exact words will do. Short ones could match by chance.
    const named = sources.find(x => x.id === c.source || x.label.toLowerCase() === String(c.source).toLowerCase()), src = named ?? (q.length > 5 ? sources.find(has) : undefined);
    const found = !!src && has(src);
    return { claim: c.claim, label: src?.label ?? 'Unknown source', quote: c.quote, found };
  });
  const bad = cited.filter(c => !c.found).length;
  if (bad) warnings.push(`${bad} ${bad === 1 ? 'source does' : 'sources do'} not match the original material. Check ${bad === 1 ? 'it' : 'them'} before approving.`);
  if (agent.factual) {
    const known = numbers(sources.map(x => flat(x.content)).join('\n'));
    // How long each part of a lesson or meeting takes is the writer's plan, not a fact. In an email it might be a promise.
    const soon = [...Array(8).keys()].map(n => new Date(Date.parse(schoolNow().date) + n * 864e5).getUTCDate()); // "the 29th" for a Tuesday in the email
    const plan = agent.kind === 'document' ? draft.replace(/\b\d{1,2}:\d\d\b/g, ' ').replace(/\b\d+(?:(?: ?- ?| to )\d+)?[ -]?min(?:ute)?s?\b/gi, ' ') : draft.replace(/\b(\d{1,2})(?:st|nd|rd|th)\b/g, (all, d) => soon.includes(Number(d)) ? ' ' : all), year = Number(schoolNow().date.slice(0, 4));
    const loose = [...numbers(plan)].filter(n => Math.abs(Number(n) - year) > 1).filter(n => !known.has(n) && !['995', '999', '1767'].includes(n)); // Singapore's emergency numbers, given in the instructions
    if (loose.length && !example) warnings.push(`These numbers are not in the source material: ${loose.slice(0, 8).join(', ')}.`);
  }
  if (!example) warnings.push(...looseFacts({ factual: agent.factual, draft, hay: `${sources.map(x => flat(x.content)).join('\n')}\n${extra}`, names, own }));
  const notes = (out.unsupported ?? []).filter(u => u.trim() && !/\b(name )?(tokens?|placeholders?)\b/i.test(u)).map(u => `Not backed up by your files: ${u}`);
  for (const p of review?.problems ?? []) if (!p.fixed) warnings.push(`Self-check: ${p.problem}${p.text ? ` ("${p.text.slice(0, 120)}")` : ''}`);
  if (!example && !review) warnings.push('The self-check could not run on this draft, so read it more carefully.');
  warnings.push(...notes);
  return { sources: cited, warnings, checked: example ? 'example' : review ? `Self-checked: ${review.problems.filter(p => p.fixed).length} fixed, ${review.problems.filter(p => !p.fixed).length} left for you` : 'not checked' };
}
