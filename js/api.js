import { ask } from './ai.js';
import { config, device, useDevice, VERSION } from './config.js';
import { addInput, addTodo, agentRow, D, flush, getItem, listItems, listLog, log, openDb, openTodos, saveDevice, setAgent, setFiles, setSetting, setting, taskRubrics, tickTodo } from './db.js';
import { agents, agentById, humanOnly } from './agents.js';
import { approve, blocked, clearWelfare, redraftExamples, reject, revise, runAgent, UserError } from './runner.js';
import { loadFiles, SHEETS } from './files.js';
import { instructions, isCustom, saveInstructions } from './instructions.js';
import { addFile, blankSheet, loadSamples, parseCsv, removeFile, sampleSheet, school } from './school.js';
import { connect, disconnect, googleLinked, googleLive, loadGoogle, sync } from './google.js';
import * as store from './store.js';

/** `memory` keeps everything in this page only. Used for tests and the scenario page. */
export async function start({ memory = false, saved, failed } = {}) {
  if (saved ?? !memory) useDevice(saved ?? await store.read('device'));
  await loadFiles();
  if (memory) config.mode = 'sample';
  await openDb(memory ? null : await store.read(config.mode), { persist: !memory, failed });
  loadSamples();
  if (!memory) globalThis.navigator?.storage?.persist?.().catch(() => {});
  if (googleLinked()) loadGoogle().catch(() => {}); // ready before it is needed, so the sign-in window opens at once
}
const need = (v, what, max = 60_000) => { if (typeof v !== 'string' || !v.trim()) throw new UserError(`${what} is missing.`); return v.trim().slice(0, max); };
const known = id => { if (id !== 'shared' && !agentById(id)) throw new UserError('Unknown agent.'); };
const cell = v => { v = String(v ?? ''); if (/^[=+\-@\t\r]/.test(v)) v = `'${v}`; return `"${v.replaceAll('"', '""')}"`; };
const own = () => config.mode === 'real';

export const routes = {
  state: () => ({
    title: device.title || 'Your Job For You', mode: config.mode, ai: config.key ? config.model : null, tz: config.tz, paused: setting('paused', false),
    students: own() ? school().students.length : null, google: { id: config.googleId, linked: googleLinked(), live: googleLive() },
    pending: listItems(i => i.status === 'pending' || i.status === 'failed').sort((a, b) => (b.action === 'acknowledge') - (a.action === 'acknowledge') || (b.priority === 'urgent') - (a.priority === 'urgent') || a.id - b.id),
    todos: openTodos(), humanOnly,
    agents: agents.map(a => ({ id: a.id, name: a.name, does: a.does, every: a.every, at: a.at, input: a.input, blocked: blocked(), ...agentRow(a.id) })),
  }),
  history: () => ({ items: listItems(i => i.status === 'done' || i.status === 'rejected').sort((a, b) => b.decided.localeCompare(a.decided)).slice(0, 200), log: listLog() }),
  approve: async b => ({ message: await approve(b.id, b) }),
  reject: b => { reject(b.id, String(b.note ?? '').slice(0, 2000)); return { message: 'Rejected. Nothing was sent.' }; },
  revise: async b => { await revise(b.id, String(b.note ?? '').slice(0, 2000), b.draft); return { message: 'Rewritten.', item: getItem(b.id) }; },
  clear: async b => { await clearWelfare(b.id); return { message: 'Passed to the agent.' }; },
  run: async b => {
    const r = await runAgent(b.agent, { manual: true });
    return { message: [r.made ? `${r.made} new in your queue.` : 'Nothing new to do.', ...r.errors].join(' ') };
  },
  agent: b => { known(b.agent); setAgent(b.agent, { enabled: !!b.enabled }); log(b.enabled ? 'Turned on' : 'Turned off', '', { agent: b.agent }); return {}; },
  pause: b => { setSetting('paused', !!b.paused); log(b.paused ? 'Paused all agents' : 'Resumed agents'); return { message: b.paused ? 'All agents paused.' : 'Agents are running again.' }; },
  add: async b => {
    const id = `added:${crypto.randomUUID()}`;
    if (!own() && !config.key) throw new UserError('Connect ChatGPT\u2019s models in Settings first. Until then you can only see the built-in examples.');
    if (b.kind === 'email') addInput('email', id, { kind: ['student', 'staff'].includes(b.from) ? b.from : 'parent', from_name: need(b.from_name, 'Their name', 200), from_email: need(b.from_email, 'The email address', 200), subject: need(b.subject, 'The subject', 300), body: need(b.text, 'The email') });
    else if (b.kind === 'request') addInput('request', id, { type: need(b.type, 'The type of work', 100), course: need(b.course, 'The course', 200), topic: need(b.topic, 'The topic', 300), notes: String(b.notes ?? '').slice(0, 5000), curriculum: String(b.curriculum ?? '').slice(0, 60_000) });
    else {
      const rubric = b.rubric ? taskRubrics().find(x => x.id === b.rubric) : null;
      if (b.rubric && !rubric) throw new UserError('That rubric no longer exists.');
      if (rubric && b.coursework) throw new UserError('Coursework must be marked with the exam board\u2019s criteria. Choose a course instead.');
      if (rubric) { b.course = rubric.course; b.piece ||= rubric.title; }
      addInput('work', id, { rubric_id: rubric?.id, student: need(b.student, 'The student', 200), class: String(b.class ?? '').slice(0, 100), course: need(b.course, 'The course. Add your marking criteria in Settings if the list is empty. It', 200), piece: need(b.piece, 'The task', 500), coursework: !!b.coursework, text: need(b.text, 'The work') });
    }
    const r = await runAgent({ email: 'inbox', request: 'resources' }[b.kind] ?? 'marking', { manual: true });
    return { message: r.made ? 'Added. The draft is ready to check.' : ['Added, but not drafted yet.', ...r.errors].join(' ') };
  },
  courses: () => [...taskRubrics().map(x => ({ value: `r${x.id}`, label: `${x.title} (its own rubric)` })), ...school().rubrics.map(x => ({ value: x.match[0], label: `${x.match[0]} (exam criteria)` }))],
  instructions: b => { known(b.agent); return { text: instructions(b.agent), custom: isCustom(b.agent) }; },
  'instructions/save': async b => {
    known(b.agent);
    await saveInstructions(b.agent, b.text == null ? null : need(b.text, 'The instructions', 20_000));
    log(b.text == null ? 'Restored original instructions' : 'Changed instructions', '', { agent: b.agent });
    return { message: b.text == null ? 'Original instructions restored.' : 'Saved. Used from the next draft onwards.' };
  },
  ai: async b => {
    const key = need(b.key, 'The key', 500);
    if (!/^[\x21-\x7e]+$/.test(key)) throw new UserError('That key has spaces or unusual characters in it. Copy it again.');
    try { await ask({ system: 'Reply with ok set to true.', input: 'Connection test.', schema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'] } }, key); }
    catch (e) { throw new UserError(e.message); }
    config.key = key; await saveDevice({ key }); log('Connected AI', config.model);
    if (!own()) redraftExamples().catch(e => log('Redraft problem', e.message));
    return { message: `Connected.${own() ? '' : ' The examples are being rewritten now. New drafts appear over the next few minutes.'}` };
  },
  'ai/forget': async () => { config.key = ''; await saveDevice({ key: '' }); log('Removed AI key'); return { message: 'Key removed from this device.' }; },
  todo: b => { if (b.text != null) addTodo({ text: need(b.text, 'The to-do', 300) }); else tickTodo(Number(b.id), !!b.done); return { message: b.text != null ? 'Added.' : '' }; },
  title: async b => { await saveDevice({ title: String(b.title ?? '').replace(/\s+/g, ' ').trim().slice(0, 40) }); return { message: 'Name saved.' }; },
  school: async b => { await flush(); await saveDevice({ mode: b.mode === 'real' ? 'real' : 'sample' }); return { reload: true }; },
  files: () => ({
    sheets: Object.entries(SHEETS).map(([name, about]) => ({ name, about, rows: D.files?.[`${name}.csv`] == null ? null : parseCsv(D.files[`${name}.csv`]).length })),
    texts: Object.keys(D.files ?? {}).filter(k => k.endsWith('.txt') || k.startsWith('knowledge/')).map(key => ({ key, name: key.replace('knowledge/', '') })),
  }),
  'files/get': b => ({ blank: () => blankSheet(b.name), example: () => sampleSheet(b.name), mine: () => D.files?.[`${b.name}.csv`] ?? '' })[b.which](),
  'files/add': b => { if (!own()) throw new UserError('Set up your school first.'); return b.files.map(f => addFile(f.name, f.text)); },
  'files/remove': b => { removeFile(b.key); return { message: 'Removed.' }; },
  'google/id': async b => {
    const id = need(b.id, 'The client ID', 300);
    if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(id)) throw new UserError('That does not look like a client ID. It ends in .apps.googleusercontent.com');
    config.googleId = id; await saveDevice({ googleId: id }); loadGoogle().catch(() => {}); return { message: 'Saved. Now choose Connect Google.' };
  },
  'google/start': async () => { await connect(); const m = await sync(); await runAgent('inbox'); await runAgent('marking'); return { message: `Connected. ${m}` }; },
  'google/stop': async () => { await disconnect(); log('Disconnected Google'); return { message: 'Google disconnected on this device.' }; },
  check: async () => {
    let m = '';
    if (googleLinked()) { if (!googleLive()) await connect(); m = await sync(); await runAgent('marking'); }
    const r = await runAgent('inbox', { manual: true });
    return { message: [m || (r.made ? `${r.made} new.` : own() ? 'Nothing new. Link your email in Settings, or paste one in.' : 'Nothing new. This is the made-up school.'), ...r.errors].join(' ') };
  },
  marks: () => '\uFEFF' + [['Student', 'Class', 'Task', 'Mark', 'Out of', 'Feedback', 'Approved'], ...D.marks.map(m => [m.student, m.class, m.piece, m.mark, m.max, m.feedback, m.at])].map(r => r.map(cell).join(',')).join('\r\n'),
  /** Everything except keys and sign-ins, to move to another device. */
  backup: async () => { await flush(); const { title, instructions: i, googleId } = device; return JSON.stringify({ app: 'your-job-for-you', version: VERSION, device: { title, instructions: i, googleId }, school: D }); },
  restore: async b => {
    let x; try { x = JSON.parse(b.text); } catch { /* reported below */ }
    if (x?.app !== 'your-job-for-you' || x.version !== VERSION || !Array.isArray(x.school?.items)) throw new UserError('That is not a backup from this app.');
    const { title, instructions: i, googleId } = x.device ?? {};
    await store.write('real', x.school); await saveDevice({ title, instructions: i, googleId, mode: 'real' });
    return { reload: true, discard: true };
  },
  wipe: async () => { await store.wipe(); return { reload: true, discard: true }; },
};
export { flush, setFiles };
