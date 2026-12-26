import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ai, config, schoolNow } from './config.mjs';
import { db, replaceTodos, saveRubric, addItem, agentRow, claim, findItem, getItem, log, setAgent, setting, updateItem } from './db.mjs';
import { agents, agentById } from './agents.mjs';
import { school } from './school.mjs';
import { instructions } from './instructions.mjs';
import { buildSources, CHECK_SCHEMA, verify, withCitations } from './check.mjs';
import { knownNames, pseudonymiser, welfareMatch } from './privacy.mjs';
import { ask, QuotaError } from './ai.mjs';
import { createDoc, googleConnected, sendMail, sync } from './google.mjs';

export class UserError extends Error {}

/** Why an agent may not run right now, or null. */
export function blocked(agent) {
  if (config.mode === 'sample') return null;
  if (!ai().key) return 'Add an AI key before running on real school data.';
  if (agent.personal && ai().free) return 'Needs a paid Gemini key. Google\u2019s terms say not to send personal information on the free tier.';
  return null;
}
async function think(agent, job, s, revision) {
  const why = blocked(agent); if (why) throw new UserError(why);
  if (!ai().key) {
    if (revision) throw new UserError('Rewriting needs an AI key. You can still edit the draft yourself.');
    return { out: agent.demo(job), by: 'Example answer (no AI key added)' };
  }
  const p = pseudonymiser(knownNames(s, job.names));
  const notes = db.prepare("SELECT detail FROM log WHERE agent=? AND event='Changes requested' ORDER BY id DESC LIMIT 5").all(agent.id).map(r => r.detail);
  const system = [instructions('_shared'), instructions(agent.id), s.voice && `House style:\n${p.hide(s.voice)}`,
    notes.length && `The Head of English has asked for these changes before; follow the same preferences:\n${p.hide(notes).map(n => `- ${n}`).join('\n')}`].filter(Boolean).join('\n\n');
  const safe = v => JSON.stringify(p.hide(v), null, 1).replaceAll('<', '\\u003c');
  const sources = buildSources(job, s);
  const data = `Today is ${schoolNow().date}.\n<data>\n${safe(sources)}\n</data>`;
  let input = data;
  if (revision) input += `\n\nYour previous draft:\n<data>\n${safe(revision.draft)}\n</data>\n\nThe Head of English asks for this change: ${p.hide(revision.note)}`;
  const raw = await ask({ system, input, schema: withCitations(agent.schema) });
  // Second pass: a separate call that only sees the sources and the draft, and looks for mistakes.
  let review = null;
  try {
    const { sources: _, ...draft } = raw;
    review = await ask({
      system: [instructions('_checker'), `The writer's instructions were:\n${instructions(agent.id)}`].join('\n\n'),
      input: `${data}\n\nThe draft to check:\n<data>\n${JSON.stringify(draft).replaceAll('<', '\\u003c')}\n</data>`, schema: CHECK_SCHEMA,
    });
    if (review.corrected_text?.trim()) raw[agent.draftField] = review.corrected_text;
  } catch (e) {
    if (e instanceof QuotaError) throw e; // better to draft this again later than to skip the check
    log('Self-check did not run', e.message, { agent: agent.id }); }
  return { out: p.restore(raw), review: p.restore(review), sources, by: ai().model };
}
function finish(agent, job, { out, by, review, sources }) {
  const item = agent.toItem(out, job);
  const example = !sources;
  const v = verify({ agent, out, review, sources: sources ?? buildSources(job, school()), draft: item.draft, example });
  item.meta.warnings = [...(item.meta.warnings ?? []), ...v.warnings];
  item.meta.sources = v.sources;
  item.meta.checked = v.checked;
  if (/\[\[[A-Z]+\d+\]\]/.test(item.draft)) item.meta.warnings.push('A name could not be put back. Look for double square brackets in the draft.');
  return { ...item, agent: agent.id, key: job.key, written_by: by };
}
const welfareItem = (agent, job, phrase) => ({
  agent: agent.id, key: job.key, action: 'acknowledge', priority: 'urgent', title: job.title,
  summary: 'Possible welfare concern. Read this yourself now.', draft: '', source: job.facts, written_by: 'Safety check',
  meta: { welfare: true, from: job.from, warnings: [`Held back because it contains "${phrase}". It has not been sent to the AI and no reply was drafted. Follow the school\u2019s safeguarding procedure.`] },
});

const busy = new Set();
export async function runAgent(id, { manual = false } = {}) {
  const agent = agentById(id); if (!agent) throw new UserError('Unknown agent.');
  if (busy.has(id)) throw new UserError(`${agent.name} is already working.`);
  busy.add(id);
  let made = 0, result;
  const errors = []; let quota = false;
  try {
    const why = blocked(agent);
    const s = school();
    for (const job of agent.collect(s)) {
      const old = findItem(id, job.key);
      if (old) {
        if (!manual || agent.kind !== 'document' || old.status === 'pending') continue;
        job.key += `:${Date.now()}`; // asked again after deciding on the last one
      }
      try {
        // The welfare check comes before every other gate, so an unpaid key never delays an alert.
        const phrase = agent.kind === 'input' && welfareMatch(job.text, agent.input);
        if (phrase) { addItem(welfareItem(agent, job, phrase)); made++; continue; }
        if (why) { if (!errors.includes(why)) errors.push(why); continue; }
        if (job.problem) { errors.push(job.problem); continue; }
        addItem(finish(agent, job, await think(agent, job, s))); made++;
      } catch (e) {
        errors.push(e.message);
        if (e instanceof QuotaError) { quota = true; break; }
      }
    }
    result = [`${made} new`, ...errors].join('. ');
  } catch (e) { result = `Could not run: ${e.message}`; errors.push(e.message); }
  finally { busy.delete(id); }
  setAgent(id, { last_run: new Date().toISOString(), last_result: result });
  if (made || errors.length) log(errors.length ? 'Ran with problems' : 'Ran', result, { agent: id });
  return { made, errors, quota };
}

export async function approve(id, { draft, marks, readWhole, teacherNotes, rubric } = {}) {
  const item = getItem(id); if (!item) throw new UserError('That item no longer exists.');
  const meta = item.meta;
  draft = typeof draft === 'string' ? draft : item.draft;
  if (item.action !== 'acknowledge' && !draft.trim()) throw new UserError('The draft is empty.');
  if (item.action === 'send_email' && /\[\[[A-Z]+\d+\]\]/.test(draft)) throw new UserError('Replace the double square brackets with the right name first.');
  if (item.action === 'record_mark') {
    if (meta.coursework && !readWhole) throw new UserError('Confirm that you have read the whole piece and the mark is your own.');
    if (marks) meta.marks = meta.marks.map((m, i) => {
      const v = marks[i];
      if (!Number.isInteger(v) || v < 0 || v > m.max) throw new UserError(`${m.code} must be a whole number from 0 to ${m.max}.`);
      return { ...m, mark: v };
    });
  }
  if (meta.rubric && rubric) {
    if (!Array.isArray(rubric) || rubric.length !== meta.rubric.length) throw new UserError('The rubric is incomplete.');
    meta.rubric = meta.rubric.map((c, i) => {
      const { name, bands, max } = rubric[i] ?? {};
      if (!name?.trim() || !bands?.trim()) throw new UserError(`Rubric line ${i + 1} needs a name and a description.`);
      if (!Number.isInteger(max) || max < 1 || max > 100) throw new UserError(`The marks for "${name}" must be a whole number from 1 to 100.`);
      return { code: c.code, name: name.trim(), bands: bands.trim(), max };
    });
  }
  if (meta.teacher_notes && typeof teacherNotes === 'string') meta.teacher_notes = teacherNotes;
  if (!claim(id, 'pending', 'executing') && !claim(id, 'failed', 'executing')) throw new UserError('This has already been dealt with.');
  if (draft !== item.draft) log('Edited before approval', item.title, { item: id, agent: item.agent });
  updateItem(id, { draft, meta });
  try {
    const result = await execute({ ...item, draft, meta });
    updateItem(id, { status: 'done', result });
    log('Approved', result, { item: id, agent: item.agent });
    return result;
  } catch (e) {
    updateItem(id, { status: 'failed', result: e.message });
    log('Failed', e.message, { item: id, agent: item.agent });
    throw new UserError(`Approved, but it did not go through: ${e.message}`);
  }
}
async function execute(item) {
  const m = item.meta, sample = config.mode === 'sample';
  if (item.action === 'acknowledge') return 'Marked as dealt with by you.';
  if (item.action === 'send_email') {
    if (sample) return `Sample mode: nothing was sent. This would go to ${m.to}.`;
    if (!googleConnected()) throw new Error('Google is not connected. Connect it in Settings, or copy the reply into Gmail.');
    await sendMail(m, item.draft);
    return `Sent to ${m.to}.`;
  }
  if (item.action === 'record_mark') {
    const total = m.marks.reduce((a, x) => a + x.mark, 0), max = m.marks.reduce((a, x) => a + x.max, 0);
    db.prepare('INSERT OR REPLACE INTO marks VALUES(?,?,?,?,?,?,?,?)').run(item.id, m.student, m.class, m.piece, total, max, item.draft, new Date().toISOString());
    return `Recorded ${total}/${max} in the markbook.`;
  }
  const saved = [await saveDoc(item, item.title, item.draft)];
  if (m.teacher_notes?.trim()) saved.push(await saveDoc(item, `${item.title} (teacher notes)`, m.teacher_notes));
  if (m.rubric?.length) {
    const total = m.rubric.reduce((a, c) => a + c.max, 0);
    saved.push(await saveDoc(item, `${item.title} (rubric)`, `Marking rubric: ${item.title}\nTotal: ${total} marks\n\n${m.rubric.map(c => `${c.code} ${c.name} (${c.max} marks)\n${c.bands}`).join('\n\n')}`));
    saveRubric({ id: item.id, title: item.title, course: m.course ?? '', criteria: m.rubric, task: item.draft, notes: m.teacher_notes ?? '' });
  }
  return `Saved: ${saved.join(' and ')}.${m.rubric?.length ? ' The marking agent will use this rubric.' : ''}`;
}
async function saveDoc(item, title, text) {
  if (config.mode === 'real' && googleConnected()) return (await createDoc(title, text)).webViewLink;
  const dir = join(config.dataDir, `documents-${config.mode}`); mkdirSync(dir, { recursive: true });
  const name = `${String(item.id).padStart(4, '0')} ${title.replace(/[^\p{L}\p{N} -]+/gu, '').slice(0, 90).trim()}.txt`;
  writeFileSync(join(dir, name), text);
  return `data/documents-${config.mode}/${name}`;
}
export function reject(id, note) {
  const item = getItem(id);
  if (!item || (!claim(id, 'pending', 'rejected') && !claim(id, 'failed', 'rejected'))) throw new UserError('This has already been dealt with.');
  updateItem(id, { result: note || 'Rejected.' });
  log('Rejected', note || item.title, { item: id, agent: item.agent });
}
const jobFor = (agent, item, s) => agent.collect(s).find(j => item.key === j.key || item.key.startsWith(j.key + ':'));
export async function revise(id, note, draft) {
  const item = getItem(id);
  if (!item || item.status !== 'pending' || item.action === 'acknowledge') throw new UserError('This item cannot be rewritten.');
  if (!note?.trim()) throw new UserError('Say what should change.');
  const agent = agentById(item.agent), s = school();
  const job = jobFor(agent, item, s) ?? (agent.kind === 'document' && { key: item.key, title: item.title, facts: item.source, priority: item.priority });
  if (!job) throw new UserError('The original is no longer available.');
  const next = finish(agent, job, await think(agent, job, s, { note, draft: draft ?? item.draft }));
  if (getItem(id).status !== 'pending') throw new UserError('This was dealt with while it was being rewritten.');
  updateItem(id, { summary: next.summary, draft: next.draft, meta: next.meta, written_by: next.written_by });
  if (next.meta.actions) replaceTodos(id, next.meta.actions);
  log('Changes requested', note.trim(), { item: id, agent: item.agent });
}
/** The Head of English says a held item is not a welfare concern, so the agent may work on it. */
export async function clearWelfare(id) {
  const item = getItem(id);
  if (!item?.meta.welfare || item.status !== 'pending') throw new UserError('This item is not being held.');
  const agent = agentById(item.agent), s = school(), job = jobFor(agent, item, s);
  if (!job) throw new UserError('The original is no longer available.');
  if (job.problem) throw new UserError(job.problem);
  const next = finish(agent, job, await think(agent, job, s));
  if (!claim(id, 'pending', 'done')) throw new UserError('This has already been dealt with.');
  updateItem(id, { result: 'You checked this and said it was not a welfare concern.' });
  log('Welfare hold cleared', item.title, { item: id, agent: item.agent });
  return addItem({ ...next, key: item.key + ':cleared' });
}

/** Swaps the built-in example drafts for ones written by the AI. Sample school only. */
export async function redraftExamples() {
  if (config.mode !== 'sample') throw new UserError('This is only for the sample school.');
  if (!ai().key) throw new UserError('Add an AI key first.');
  const old = db.prepare("SELECT DISTINCT agent FROM items WHERE status='pending' AND written_by LIKE 'Example answer%'").all().map(x => x.agent);
  for (const id of old) {
    if (busy.has(id)) continue;
    db.prepare("DELETE FROM items WHERE agent=? AND status='pending' AND written_by LIKE 'Example answer%'").run(id);
    if ((await runAgent(id)).quota) break; // the schedule picks up what is left
  }
}

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
/** The most recent time this agent was due, as a label. A computer that was off catches up once. */
export function dueSlot(agent, now = schoolNow()) {
  if (agent.every === 'poll') return `${now.date}T${now.time.slice(0, 2)}:${Math.floor(now.time.slice(3) / 10)}`;
  if (agent.every === 'day') return now.time >= agent.at ? now.date : null;
  const [day, at] = agent.every.split(' ');
  const back = DAYS.indexOf(now.day) - DAYS.indexOf(day);
  if (back < 0 || (back === 0 && now.time < at)) return null;
  return new Date(Date.parse(now.date) - back * 864e5).toISOString().slice(0, 10);
}
let ticking = false, restUntil = 0;
export async function tick() {
  if (ticking || Date.now() < restUntil || setting('paused', 'false') === 'true') return;
  ticking = true;
  try {
    let synced = false;
    for (const a of agents) {
      const row = agentRow(a.id), slot = dueSlot(a);
      if (!row.enabled || !slot || row.last_slot === slot || busy.has(a.id)) continue;
      if (a.every === 'poll' && !synced && googleConnected()) { synced = true; await sync(); }
      setAgent(a.id, { last_slot: slot });
      if ((await runAgent(a.id)).quota) { setAgent(a.id, { last_slot: null }); restUntil = Date.now() + 30 * 60_000; break; }
    }
  } catch (e) { log('Scheduler problem', e.message); }
  finally { ticking = false; }
}
