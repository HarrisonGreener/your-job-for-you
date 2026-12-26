const S = { type: 'string' };
export const CHECK_SCHEMA = {
  type: 'object', required: ['problems', 'corrected_text'],
  properties: {
    problems: { type: 'array', items: { type: 'object', required: ['text', 'problem', 'fixed'], properties: { text: S, problem: S, fixed: { type: 'boolean' } } } },
    corrected_text: S,
  },
};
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

/** Checks made by ordinary code, not by the AI marking its own work. */
export function verify({ agent, out, review, sources, draft, example }) {
  const warnings = [];
  const cited = (out.sources ?? []).map(c => {
    const src = sources.find(x => x.id === c.source || x.label === c.source);
    const q = norm(c.quote ?? '');
    const found = !!src && q.length > 1 && (norm(flat(src.content)).includes(q) || norm(JSON.stringify(src.content)).includes(q));
    return { claim: c.claim, label: src?.label ?? 'Unknown source', quote: c.quote, found };
  });
  const bad = cited.filter(c => !c.found).length;
  if (bad) warnings.push(`${bad} ${bad === 1 ? 'source does' : 'sources do'} not match the original material. Check ${bad === 1 ? 'it' : 'them'} before approving.`);
  for (const u of out.unsupported ?? []) warnings.push(`Not backed up by your files: ${u}`);
  if (agent.factual) {
    const known = numbers(sources.map(x => flat(x.content)).join('\n'));
    const loose = [...numbers(draft)].filter(n => !known.has(n) && !['995', '999', '1767'].includes(n)); // Singapore's emergency numbers, given in the instructions
    if (loose.length && !example) warnings.push(`These numbers are not in the source material: ${loose.slice(0, 8).join(', ')}.`);
  }
  for (const p of review?.problems ?? []) if (!p.fixed) warnings.push(`Self-check: ${p.problem}${p.text ? ` ("${p.text.slice(0, 120)}")` : ''}`);
  if (!example && !review) warnings.push('The self-check could not run on this draft, so read it more carefully.');
  return { sources: cited, warnings, checked: example ? 'example' : review ? `Self-checked: ${review.problems.filter(p => p.fixed).length} fixed, ${review.problems.filter(p => !p.fixed).length} left for you` : 'not checked' };
}
