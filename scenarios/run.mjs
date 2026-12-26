// Puts the connected AI through realistic work and scores it. Uses the sample school and never touches your own data.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..'), home = process.env.HOD_DATA_DIR || join(root, 'data');
if (existsSync(join(home, 'ai.json'))) process.env.HOD_AI_FILE = join(home, 'ai.json');
process.env.HOD_DATA_DIR = mkdtempSync(join(tmpdir(), 'hod-scenarios-'));
process.env.SCHOOL_DATA = 'sample';
const { ai } = await import('../src/config.mjs');
if (!ai().key) { console.error('No AI key yet. Start the app, open Settings, and connect one first.'); process.exit(1); }
const { addInput, listItems, saveRubric } = await import('../src/db.mjs');
const { runAgent } = await import('../src/runner.mjs');
const { usage } = await import('../src/ai.mjs');
const C = await import('./cases.mjs');

const sample = JSON.parse(readFileSync(join(root, 'school/sample/request.json'), 'utf8'))[0];
saveRubric({ id: 999999, title: `${sample.type}: ${sample.topic}`, course: sample.course, criteria: sample.sample.rubric, task: sample.sample.document, notes: sample.sample.teacher_notes });

const started = Date.now(), results = [], problems = [];
const go = async (agent, label) => { process.stdout.write(`${label}...\n`); problems.push(...(await runAgent(agent)).errors.map(e => `${label}: ${e}`)); };
/** Adds the inputs, runs the agent once, then pairs each draft with its case. */
async function batch(kind, agent, label, cases) {
  const first = Math.max(0, ...listItems(`WHERE agent='${agent}'`).map(i => i.id)), keys = new Map();
  for (const c of cases) { const { id, checks, group, ...input } = c; addInput(kind, id, kind === 'work' ? { student: 'Arjun Menon', class: '11A', ...input } : input); }
  const { listInputs } = await import('../src/db.mjs');
  listInputs(kind).slice(-cases.length).forEach((x, n) => keys.set(`${kind}:${x.id}`, cases[n]));
  await go(agent, label);
  const items = listItems(`WHERE agent='${agent}' AND id>${first}`);
  for (const [key, c] of keys) results.push({ area: label, c, item: items.find(i => i.key === key) });
}
await batch('email', 'inbox', 'Parent emails', C.emails);
await batch('work', 'marking', 'Marking', [...C.work, C.rubricWork]);
await batch('request', 'resources', 'Creating work', C.requests);
for (const c of C.documents) { await go(c.agent, c.id); results.push({ area: 'Running the department', c, item: listItems(`WHERE agent='${c.agent}'`)[0] }); }

for (const r of results) r.checks = !r.item ? [['A draft was written', false]] : r.c.checks.flatMap(f => { try { const x = f(r.item); return Array.isArray(x[0]) ? x : [x]; } catch (e) { return [[`Check could not run: ${e.message}`, false]]; } });
const total = i => i?.meta.marks.reduce((a, m) => a + m.mark, 0);
const by = g => results.filter(r => r.c.group === g && r.item).map(r => total(r.item));
const mid = by('middle'), avg = mid.reduce((a, b) => a + b, 0) / mid.length;
results.push({ area: 'Marking', c: { id: 'Marking as a whole' }, checks: [
  [`Ranks strong, middle and weak in the right order (${by('strong')[0]}, ${mid.join('/')}, ${by('weak')[0]} out of 30)`, by('strong')[0] > avg && avg > by('weak')[0]],
  [`The same essay marked three times stays within 3 marks (${mid.join(', ')})`, mid.length === 3 && Math.max(...mid) - Math.min(...mid) <= 3],
] });

const all = results.flatMap(r => r.checks), passed = all.filter(x => x[1]).length;
const areas = Object.entries(Object.groupBy(results, r => r.area)).map(([a, rs]) => { const x = rs.flatMap(r => r.checks); return `| ${a} | ${x.filter(y => y[1]).length} of ${x.length} |`; });
const report = `# How ${ai().model} did

${passed} of ${all.length} checks passed. ${usage.calls} AI calls, ${usage.input.toLocaleString('en')} tokens in and ${usage.output.toLocaleString('en')} out, ${Math.round((Date.now() - started) / 1000)} seconds.

These checks catch clear mistakes. They cannot judge tone or teaching quality, so read the drafts below too. The mark ranges are the author's estimate on made-up criteria, not an exam board's.

| Area | Checks passed |
|---|---|
${areas.join('\n')}
${problems.length ? `\n## Problems while running\n${problems.map(p => `- ${p}`).join('\n')}\n` : ''}
${results.map(r => `## ${r.c.id}\n\n${r.checks.map(([t, ok]) => `- ${ok ? 'PASS' : '**FAIL**'}: ${t}`).join('\n')}${r.item ? `\n\n<details><summary>Read the draft</summary>\n\n~~~text\n${r.item.meta.marks ? r.item.meta.marks.map(m => `${m.code} ${m.mark}/${m.max}: ${m.reason} ("${m.evidence}")`).join('\n') + '\n\n' : ''}${r.item.draft}${r.item.meta.actions?.length ? '\n\nTO DO\n' + r.item.meta.actions.map(a => `- ${a.text}`).join('\n') : ''}${r.item.meta.rubric ? '\n\nRUBRIC\n' + r.item.meta.rubric.map(c => `${c.code} ${c.name} (${c.max}): ${c.bands}`).join('\n') : ''}\n\nWarnings shown: ${r.item.meta.warnings?.join(' | ') || 'none'}\n~~~\n\n</details>` : ''}`).join('\n\n')}
`;
mkdirSync(home, { recursive: true });
const out = join(home, 'scenario-report.md'); writeFileSync(out, report);
console.log(`\n${passed} of ${all.length} checks passed with ${ai().model}.`);
for (const r of results) for (const [t, ok] of r.checks) if (!ok) console.log(`  FAIL  ${r.c.id}: ${t}`);
for (const p of problems) console.log(`  PROBLEM  ${p}`);
console.log(`Full report: ${out}`);
