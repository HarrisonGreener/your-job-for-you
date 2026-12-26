import { config, device } from './config.js';
import * as store from './store.js';

// One school's work. The sample and the real school are stored apart, so a made-up item can never reach a real parent.
const blank = () => ({ seq: 0, inputs: [], older: [], items: [], log: [], agents: {}, marks: [], rubrics: [], examples: [], experts: [], schedule: [], unscheduled: [], agenda: [], todos: [], settings: {}, files: null });
export let D = blank();
let keep = false, timer, onError = () => {};
const copy = x => x && structuredClone(x), now = () => new Date().toISOString();

export async function openDb(saved, { persist, failed = onError }) {
  D = { ...blank(), ...saved }; keep = persist; onError = failed;
  // A crash part-way through an action leaves its outcome unknown: never repeat it silently.
  for (const i of D.items) if (i.status === 'executing') Object.assign(i, { status: 'failed', result: 'The app closed while this was being carried out. Check whether it went through (for an email, look in Sent) before trying again.' });
}
/** Saves now. Anything that must not happen twice waits for this first. */
export async function flush() {
  clearTimeout(timer); timer = null;
  if (keep) await store.write(config.mode, D);
}
const save = () => { if (keep) timer ??= setTimeout(() => flush().catch(onError), 150); };
export const saveDevice = change => { Object.assign(device, change); return keep ? store.write('device', { ...device }) : undefined; };

export function log(event, detail = '', { item = null, agent = null } = {}) {
  D.log.push({ id: ++D.seq, at: now(), item, agent, event, detail });
  if (D.log.length > 500) D.log.splice(0, 100);
  save();
}
export const listLog = () => copy(D.log.slice(-100).reverse());
/** `like` narrows it to requests about some items, so what one expert is told doesn't change another's work. */
export const pastRequests = (agent, like) => D.log.filter(l => l.agent === agent && l.event === 'Changes requested' && (!like || like(D.items.find(i => i.id === l.item)))).slice(-5).map(l => l.detail);

export const getItem = id => copy(D.items.find(i => i.id === id));
export const findItem = (agent, key) => copy(D.items.find(i => i.agent === agent && i.key === key));
export const listItems = (test = () => true) => copy(D.items.filter(test));
export function addItem(i) {
  const id = ++D.seq;
  D.items.push(copy({ result: '', decided: null, meta: {}, ...i, id, status: 'pending', created: now() }));
  for (const a of i.meta?.actions ?? []) addTodo({ item: id, ...a });
  log('Drafted', i.title, { item: id, agent: i.agent });
  return id;
}
/** Work that was already approved. Only the made-up school starts with any. */
export function addPast(i, days) { const at = new Date(Date.now() - days * 864e5).toISOString(); D.items.push(copy({ meta: {}, priority: 'normal', written_by: 'Example', ...i, id: ++D.seq, status: 'done', created: at, decided: at })); save(); }
export function updateItem(id, f) { Object.assign(D.items.find(i => i.id === id), copy(f)); save(); }
export function removeItems(test) {
  const gone = new Set(D.items.filter(test).map(i => i.id));
  D.items = D.items.filter(i => !gone.has(i.id)); D.todos = D.todos.filter(t => !gone.has(t.item)); save();
}
/** Moves an item between states only if it is still in the expected one. Stops double sending. */
export function claim(id, from, to) {
  const i = D.items.find(x => x.id === id && x.status === from);
  if (i) { i.status = to; i.decided = now(); save(); }
  return !!i;
}
export function addTodo({ item = null, text, button = 'none', topic = '' }) { D.todos.push({ id: ++D.seq, item, text, button, topic, done: null }); save(); }
export const openTodos = () => D.todos.filter(t => !t.done).map(t => ({ ...t, about: D.items.find(i => i.id === t.item)?.title, first: !!D.items.find(i => i.id === t.item)?.meta.warnings?.some(w => w.startsWith('Possible welfare concern')) }));
export function tickTodo(id, done) { const t = D.todos.find(x => x.id === id); if (t) t.done = done ? now() : null; save(); }
/** A rewritten reply can bring a new list. Anything already ticked stays ticked. */
export function replaceTodos(item, actions) {
  D.todos = D.todos.filter(t => t.item !== item || t.done);
  const ticked = new Set(D.todos.filter(t => t.item === item).map(t => t.text));
  for (const a of actions) if (!ticked.has(a.text)) addTodo({ item, ...a });
}
export function addInput(kind, key, value) {
  if (D.inputs.some(x => x.key === key)) return 0;
  D.inputs.push(copy({ ...value, id: ++D.seq, input: kind, key })); save(); return 1;
}
export function removeInputs(test) { D.inputs = D.inputs.filter(x => !test(x)); save(); }
export function saveOlder(list) { D.older = list; save(); }
export const hasInput = key => D.inputs.some(x => x.key === key);
export const listInputs = kind => copy(D.inputs.filter(x => x.input === kind));
/** Rubrics written for one piece of work and approved. The id is the approved item's id. */
export const taskRubrics = () => copy(D.rubrics.toSorted((a, b) => b.id - a.id));
export function saveRubric(x) { D.rubrics = [...D.rubrics.filter(r => r.id !== x.id), copy(x)]; save(); }
export function saveExamples(list) { D.examples = copy(list); save(); }
export function saveExperts(list) { D.experts = copy(list); save(); }
export function saveSchedule(list, hidden = D.unscheduled) { D.schedule = copy(list); D.unscheduled = copy(hidden); save(); }
export function saveAgenda(list) { D.agenda = copy(list); save(); }
export function saveMark(x) { D.marks = [...D.marks.filter(m => m.item !== x.item), { ...x, at: now() }]; save(); }
/** The last approved feedback for a student, so that the next piece can be checked against its targets. */
export const lastFeedback = (student, c) => { const m = D.marks.findLast(x => x.student === student && x.class === c); return m && { task: m.piece, feedback: m.feedback }; };
export const setting = (k, d) => D.settings[k] ?? d;
export function setSetting(k, v) { D.settings[k] = v; save(); }
export const agentRow = id => ({ enabled: true, last_slot: null, last_run: null, last_result: null, ...D.agents[id] });
export function setAgent(id, f) { D.agents[id] = { ...agentRow(id), ...f }; save(); }
export function setFiles(files) { D.files = files; save(); }
