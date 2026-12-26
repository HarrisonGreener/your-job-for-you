import { config, schoolNow } from './config.js';
import { addItem, agentRow, claim, findItem, flush, getItem, listItems, log, pastRequests, removeItems, replaceTodos, saveMark, saveRubric, setAgent, setting, updateItem } from './db.js';
import { agents, agentById, farApart, RUBRIC } from './agents.js';
import { markAway } from './absence.js';
import { school } from './school.js';
import { instructions } from './instructions.js';
import { bandGaps, buildSources, checkSchema, noFalseTitles, sameText, undash, verify, withCitations } from './check.js';
import { habits } from './learn.js';
import { sign, unsign } from './signature.js';
import { closeAgenda, recordEvents } from './schedule.js';
import { knownNames, pseudonymiser, welfareMatch } from './privacy.js';
import { ask, QuotaError } from './ai.js';
import { createDoc, googleLinked } from './google.js';
import { answered, checkMail, mailLinked, send, sender } from './mail.js';

export class UserError extends Error {}

/** Why an agent may not run right now, or null. */
export function blocked() {
  if (config.mode === 'sample') return null;
  return config.ai ? null : 'Sign in with ChatGPT in Settings first.';
}
async function think(agent, job, s, revision) {
  const why = blocked(); if (why) throw new UserError(why);
  if (!config.ai) {
    if (revision) throw new UserError('Rewriting needs ChatGPT. Sign in under Settings. You can still edit the draft yourself.');
    return { out: agent.demo(job), by: 'Example answer (not signed in to ChatGPT)' };
  }
  const p = pseudonymiser(knownNames(s, job.names));
  const notes = pastRequests(agent.id, job.like);
  let system = [instructions('shared'), instructions(agent.id), s.voice && `House style:\n${p.hide(s.voice)}`,
    notes.length && `The Deputy Head (Academic) has asked for these changes before; follow the same preferences:\n${p.hide(notes).map(n => `- ${n}`).join('\n')}`].filter(Boolean).join('\n\n');
  const seen = habits(agent.id, knownNames(s, job.names), job.like);
  if (seen.length) system += `\n\nWhat the Deputy Head (Academic) changes when editing your drafts. Follow the same habits, but never copy a fact from here:\n${p.hide(seen).map(n => `- ${n}`).join('\n')}`;
  const safe = v => JSON.stringify(p.hide(v), null, 1).replaceAll('<', '\\u003c');
  const sources = buildSources(job, s);
  const data = `Today is ${schoolNow().date}.\n<data>\n${safe(sources)}\n</data>`;
  let input = data;
  if (revision) input += `\n\nYour previous draft:\n<data>\n${safe(revision.draft)}\n</data>\n\nThe Deputy Head (Academic) asks for this change: ${p.hide(revision.note)}`;
  const raw = await ask({ system, input, schema: withCitations(agent.schema) });
  if (agent.makes && !raw.rubric?.length) raw.rubric = await justRubric(system, data, raw);
  // Second pass: a separate call that only sees the sources and the draft, and looks for mistakes.
  let review = null;
  try {
    const { sources: _, ...draft } = raw;
    review = await ask({
      system: [instructions('checker'), `The writer's instructions were:\n${instructions(agent.id)}`].join('\n\n'),
      input: `${data}\n\nThe draft to check:\n<data>\n${JSON.stringify(draft).replaceAll('<', '\\u003c')}\n</data>${revision ? `\n\nThe Deputy Head (Academic) asked the writer for this change, so keep it: ${p.hide(revision.note)}` : ''}`, schema: checkSchema(agent),
    });
    const better = (was, now) => now?.trim() && sameText(was ?? '', now) ? now : was;
    if (review.corrected_text?.trim() && !sameText(raw[agent.draftField] ?? '', review.corrected_text)) review.problems = review.problems.map(x => ({ ...x, fixed: false }));
    raw[agent.draftField] = better(raw[agent.draftField], review.corrected_text);
    if (agent.makes && raw.teacher_notes) raw.teacher_notes = better(raw.teacher_notes, review.corrected_teacher_notes);
    if (agent.makes && review.corrected_rubric?.length && review.corrected_rubric.every(c => c.name?.trim() && c.bands?.trim())) raw.rubric = review.corrected_rubric;
  } catch (e) {
    if (e instanceof QuotaError) throw e; // better to draft this again later than to skip the check
    log('Self-check did not run', e.message, { agent: agent.id }); }
  if (agent.id === 'marking' && setting('mark_twice', true)) {
    raw.second = revision ? revision.second : await otherMark(system, data, 'second marker. Someone else has');
    if (!revision && raw.second && farApart(raw.objectives, raw.second, job.rubric.criteria)) raw.third = await otherMark(system, data, 'third marker. Two other people have');
  }
  return { out: p.restore(raw), review: p.restore(review), sources, asked: revision?.note, by: config.account?.model?.name ?? 'ChatGPT' };
}
/** Work for students always comes with a rubric. If the writer left it out, ask for that part again. */
async function justRubric(system, data, { document }) {
  try { return (await ask({ system: `${system}\n\nThe work below is finished, but it has no marking rubric. Write only the rubric for it.`, input: `${data}\n\nThe finished work:\n<data>\n${JSON.stringify(document).replaceAll('<', '\\u003c')}\n</data>`, schema: RUBRIC })).rubric ?? []; }
  catch (e) { if (e instanceof QuotaError) throw e; log('The rubric was not written', e.message, {}); return []; }
}
const SECOND = { type: 'object', required: ['marks'], properties: { marks: { type: 'array', items: { type: 'object', required: ['code', 'reason', 'mark'], properties: { code: { type: 'string' }, reason: { type: 'string' }, mark: { type: 'integer' } } } } } };
/** Marks the same piece again without seeing the other marks. If it can't, the first marks are still worth having. */
async function otherMark(system, data, who) {
  try { return (await ask({ system: `${system}\n\nYou are the ${who} marked this piece, and you have not seen their marks. Decide your reason for each criterion first, then the mark. Give only the marks and reasons.`, input: data, schema: SECOND })).marks ?? null; }
  catch (e) { log('Another mark did not run', e.message, { agent: 'marking' }); return null; }
}
function finish(agent, job, { out, by, review, sources, asked = '' }) {
  const item = agent.toItem(out, job);
  if (sources) item.draft = noFalseTitles(item.draft, knownNames(school(), job.names), [job.facts, job.body, JSON.stringify(sources)].join('\n'));
  const example = !sources;
  const v = verify({ agent, out, review, sources: sources ?? buildSources(job, school()), draft: item.draft, example, names: knownNames(school()), own: setting('my_name', ''), extra: [job.facts, asked, ...(job.names ?? [])].join('\n') });
  const plain = named(sources); item.meta.warnings = (item.meta.warnings ?? []).map(plain); v.warnings = v.warnings.map(plain);
  item.draft = signed(item, undash(item.draft)); item.summary = plain(undash(item.summary));
  for (const k of ['teacher_notes', 'actions', 'rubric', 'events', 'raise']) if (item.meta[k]) item.meta[k] = undash(item.meta[k]);
  item.meta.warnings = [...(item.meta.warnings ?? []), ...v.warnings];
  if (agent.makes && !item.meta.rubric?.length) item.meta.warnings.unshift('This has no marking rubric yet, so it can\u2019t be approved. Ask for a rewrite to add one.');
  if (agent.makes) item.meta.warnings.push(...bandGaps(item.meta.rubric));
  item.meta.sources = v.sources;
  item.meta.checked = v.checked;
  if (/\[\[[A-Z]+\d+[A-Z]?\]\]/.test(item.draft)) item.meta.warnings.push('A name could not be put back. Look for double square brackets in the draft.');
  return { ...item, agent: agent.id, key: job.key, written_by: by };
}
/** The AI calls its sources S1, S2 and so on. The user sees what each one is. */
const named = sources => t => { const label = id => sources?.find(x => x.id === id)?.label; return String(t).replace(/ ?\((S\d+)((?:, ?S\d+)*)\)/g, '').replace(/\bS\d+\b/g, id => label(id) ? `\u201c${label(id)}\u201d` : id); };
const signed = (item, text) => item.action === 'send_email' && text.trim() ? sign(text) : text;
const SAFEGUARD = 'Follow the school\u2019s safeguarding procedure first. A reply does not replace it.';
/** Shown at once, until the draft is ready. */
const welfareItem = (agent, job, phrase) => ({
  agent: agent.id, key: job.key, action: 'acknowledge', priority: 'urgent', title: job.title,
  summary: 'Possible welfare concern. Read this yourself now.', draft: '', source: job.facts, written_by: 'Safety check',
  meta: { welfare: true, from: job.from, warnings: [`Possible welfare concern: it contains "${phrase}". ${SAFEGUARD}`, 'The draft appears here when it is ready.'] },
});
const flagWelfare = (item, phrase) => ({ ...item, priority: 'urgent', meta: { ...item.meta, warnings: item.meta.warnings.some(w => w.startsWith('Possible welfare concern')) ? item.meta.warnings : [`Possible welfare concern: it contains "${phrase}". ${SAFEGUARD}`, ...item.meta.warnings] } });

const busy = new Set();
/** Remembers who is away. Cover is then due at once, so it's still written if something interrupts it here. */
export function recordAway(a) {
  if (!markAway(a, school())) return false;
  setAgent('cover', { last_slot: null }); log('Marked as away', `${a.teacher}, ${a.from} to ${a.to}`, { agent: 'inbox' }); return true;
}
export const writeCover = async () => busy.has('cover') || !agentRow('cover').enabled ? null : runAgent('cover');
export async function runAgent(id, { manual = false } = {}) {
  const agent = agentById(id); if (!agent) throw new UserError('Unknown agent.');
  if (busy.has(id)) throw new UserError(`${agent.name} is already working.`);
  busy.add(id);
  let made = 0, result, cover = false;
  const errors = []; let quota = false;
  try {
    const why = blocked();
    const s = school();
    if (!why) await agent.prepare?.();
    for (const job of agent.collect(s)) {
      const old = findItem(id, job.key), phrase = agent.kind === 'input' && welfareMatch(job.text, agent.input);
      let alert = old?.meta.welfare && old.status === 'pending' ? old.id : null; // still waiting for its draft
      if (old && !alert) {
        if (!manual || agent.kind !== 'document' || agent.once || old.status === 'pending') continue;
        job.key += `:${Date.now()}`; // asked again after deciding on the last one
      }
      try {
        // The alert goes up before anything else, so a missing sign-in or a used-up plan never delays it. The draft then replaces it.
        if (phrase && !old) { alert = addItem(welfareItem(agent, job, phrase)); made++; }
        if (why) { if (!errors.includes(why)) errors.push(why); continue; }
        if (job.problem) { errors.push(job.problem); continue; }
        const item = finish(agent, job, await think(agent, job, s));
        if (alert) {
          if (getItem(alert)?.status !== 'pending') continue; // dealt with while the draft was being written
          removeItems(i => i.id === alert);
        } else made++;
        if (phrase) { delete item.meta.events; delete item.meta.raise; delete item.meta.meet; }
        const added = addItem(phrase ? flagWelfare(item, phrase) : item);
        if (item.meta.events) recordEvents(added, s);
        if (item.meta.absence && recordAway(item.meta.absence)) cover = true;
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
  if (cover && !quota) quota = (await writeCover())?.quota ?? false;
  return { made, errors, quota };
}

/** Something the writer left for the user to fill in, such as [to confirm: name]. */
export const gapIn = text => /\[[^[\]\n]*\b(to (confirm|add|decide|check|be confirmed)|your name)\b[^[\]\n]*\]/i.exec(text);
export async function approve(id, { draft, marks, readWhole, teacherNotes, rubric } = {}) {
  const item = getItem(id); if (!item) throw new UserError('That item no longer exists.');
  const meta = item.meta;
  draft = typeof draft === 'string' ? draft : item.draft;
  if (item.action !== 'acknowledge' && !draft.trim()) throw new UserError('The draft is empty.');
  if (item.action === 'send_email' && /\[\[[A-Z]+\d+[A-Z]?\]\]/.test(draft)) throw new UserError('Replace the double square brackets with the right name first.');
  if (item.action === 'send_email' && gapIn(draft)) throw new UserError(`Fill in ${gapIn(draft)[0]} before you send this.`);
  if (item.action === 'record_mark') {
    if ((meta.coursework || meta.formal) && !readWhole) throw new UserError('Confirm that you have read the whole piece and the mark is your own.');
    meta.first_marks ??= Object.fromEntries(meta.marks.map(m => [m.code, m.mark]));
    meta.suggested ??= meta.marks.reduce((a, m) => a + m.mark, 0); // kept, so there is a record of what the AI said and what the teacher decided
    if (marks) meta.marks = meta.marks.map((m, i) => {
      const v = marks[i];
      if (!Number.isInteger(v) || v < 0 || v > m.max) throw new UserError(`${m.code} must be a whole number from 0 to ${m.max}.`);
      return { ...m, mark: v };
    });
  }
  if (item.action === 'save_doc' && agentById(item.agent)?.makes && !meta.rubric?.length) throw new UserError('Work for students needs a marking rubric. Choose \u201cAsk for a rewrite\u201d to add one first.');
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
  if (draft !== item.draft && item.action !== 'acknowledge') meta.drafted ??= item.draft; // so that later drafts can learn from the change
  if (draft !== item.draft) log('Edited before approval', item.title, { item: id, agent: item.agent });
  updateItem(id, { draft, meta });
  try {
    await flush(); // so that a crash can never lead to sending twice
    const result = await execute({ ...item, draft, meta });
    updateItem(id, { status: 'done', result, meta }); await flush();
    log('Approved', result, { item: id, agent: item.agent });
    return result;
  } catch (e) {
    updateItem(id, { status: 'failed', result: e.message });
    log('Failed', e.message, { item: id, agent: item.agent });
    throw new UserError(`Approved, but it did not go through: ${e.message}`);
  }
}
export const rubricText = r => `Marking rubric: ${r.title}\n${r.year ? `For Year ${r.year}\n` : ''}Total: ${r.criteria.reduce((a, c) => a + c.max, 0)} marks\n\n${r.criteria.map(c => `${c.code} ${c.name} (${c.max} marks)\n${c.bands}`).join('\n\n')}`;
async function execute(item) {
  const m = item.meta, sample = config.mode === 'sample';
  if (item.action === 'acknowledge') return 'Marked as dealt with by you.';
  if (item.action === 'send_email') {
    if (sample) return `Sample mode: nothing was sent. This would go to ${m.to}.`;
    if (!sender(m)) return 'Copied for you to paste into your email. It was not sent from here.';
    if (await answered(m)) throw new Error('This email has already been answered, perhaps from your own email. Nothing was sent.');
    await send(m, item.draft);
    return `Sent to ${m.to}.`;
  }
  if (item.action === 'record_mark') {
    const total = m.marks.reduce((a, x) => a + x.mark, 0), max = m.marks.reduce((a, x) => a + x.max, 0);
    saveMark({ item: item.id, student: m.student, class: m.class, piece: m.piece, mark: total, max, suggested: m.suggested, feedback: item.draft });
    return `Recorded ${total}/${max} in the markbook.${total === m.suggested ? '' : ` The AI suggested ${m.suggested}.`}`;
  }
  if (m.agenda?.length) closeAgenda(m.agenda);
  m.docs = [{ title: item.title, text: item.draft }];
  if (m.teacher_notes?.trim()) m.docs.push({ title: `${item.title} (teacher notes)`, text: m.teacher_notes });
  if (m.rubric?.length) {
    m.docs.push({ title: `${item.title} (rubric)`, text: rubricText({ title: item.title, year: m.year, criteria: m.rubric }) });
    saveRubric({ id: item.id, title: item.title, year: m.year ?? null, course: m.course ?? '', criteria: m.rubric, task: item.draft, notes: m.teacher_notes ?? '' });
  }
  if (googleLinked()) for (const d of m.docs) d.link = (await createDoc(d.title, d.text)).webViewLink;
  return `Saved${googleLinked() ? ' and Google Docs' : ''}.${m.rubric?.length ? ' The marking agent will use this rubric.' : ''}`;
}
export function undoReject(id) {
  if (!claim(id, 'rejected', 'pending')) throw new UserError('This can no longer be undone.');
  updateItem(id, { result: null, decided: null }); log('Put back', getItem(id).title, { item: id, agent: getItem(id).agent });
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
  const next = finish(agent, job, await think(agent, job, s, { note, draft: item.action === 'send_email' ? unsign(draft ?? item.draft) : draft ?? item.draft, second: item.meta.twice ? item.meta.marks.map(m => ({ code: m.code, mark: m.second })) : undefined }));
  if (getItem(id).status !== 'pending') throw new UserError('This was dealt with while it was being rewritten.');
  updateItem(id, { summary: next.summary, draft: next.draft, meta: { ...next.meta, ...(item.meta.folder && { folder: item.meta.folder }), events: item.meta.events, offered: item.meta.offered }, written_by: next.written_by });
  if (next.meta.actions) replaceTodos(id, next.meta.actions);
  log('Changes requested', note.trim(), { item: id, agent: item.agent });
  if (next.meta.absence && recordAway(next.meta.absence)) await writeCover();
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
/** Another screen is taking over part-way through: let it do these agents again. */
export const putBack = () => { for (const id of busy) setAgent(id, { last_slot: null }); };
let ticking = false, restUntil = 0;
export async function tick() {
  if (ticking || Date.now() < restUntil || setting('paused', false)) return;
  ticking = true;
  try {
    let synced = false;
    for (const a of agents) {
      const row = agentRow(a.id), slot = dueSlot(a);
      if (!row.enabled || !slot || row.last_slot === slot || busy.has(a.id)) continue;
      if (a.every === 'poll' && !synced && mailLinked()) { synced = true; await checkMail(); }
      setAgent(a.id, { last_slot: slot });
      if ((await runAgent(a.id)).quota) { setAgent(a.id, { last_slot: null }); restUntil = Date.now() + 30 * 60_000; break; }
    }
  } catch (e) { log('Scheduler problem', e.message); }
  finally { ticking = false; }
}
