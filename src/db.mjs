import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { config } from './config.mjs';

// Sample and real work live in separate files, so a made-up item can never reach a real parent.
export const db = new DatabaseSync(join(config.dataDir, `${config.mode}.db`));
db.exec(`
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS inputs (
  id INTEGER PRIMARY KEY, kind TEXT NOT NULL, external_id TEXT NOT NULL UNIQUE,
  json TEXT NOT NULL, created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS items (
  id INTEGER PRIMARY KEY, agent TEXT NOT NULL, key TEXT NOT NULL, action TEXT NOT NULL,
  priority TEXT NOT NULL, title TEXT NOT NULL, summary TEXT NOT NULL, source TEXT NOT NULL,
  draft TEXT NOT NULL, meta TEXT NOT NULL, status TEXT NOT NULL, written_by TEXT NOT NULL,
  result TEXT NOT NULL DEFAULT '', created TEXT NOT NULL, decided TEXT, UNIQUE(agent, key));
CREATE TABLE IF NOT EXISTS log (id INTEGER PRIMARY KEY, at TEXT NOT NULL, item INTEGER, agent TEXT, event TEXT NOT NULL, detail TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS agents (id TEXT PRIMARY KEY, enabled INTEGER NOT NULL DEFAULT 1, last_slot TEXT, last_run TEXT, last_result TEXT);
CREATE TABLE IF NOT EXISTS marks (item INTEGER PRIMARY KEY, student TEXT, class TEXT, piece TEXT, mark INTEGER, max INTEGER, feedback TEXT, at TEXT);
CREATE TABLE IF NOT EXISTS rubrics (id INTEGER PRIMARY KEY, title TEXT NOT NULL, course TEXT NOT NULL, criteria TEXT NOT NULL, task TEXT NOT NULL, notes TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS todos (id INTEGER PRIMARY KEY, item INTEGER, text TEXT NOT NULL, button TEXT NOT NULL DEFAULT 'none', topic TEXT NOT NULL DEFAULT '', done TEXT, created TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`);
// A crash part-way through an action leaves its outcome unknown: never repeat it silently.
db.exec(`UPDATE items SET status='failed', result='The app closed while this was being carried out. Check whether it went through (for an email, look in Sent) before trying again.' WHERE status='executing'`);

const now = () => new Date().toISOString();
const parse = r => r && { ...r, meta: JSON.parse(r.meta) };

export const log = (event, detail = '', { item = null, agent = null } = {}) =>
  db.prepare('INSERT INTO log(at,item,agent,event,detail) VALUES(?,?,?,?,?)').run(now(), item, agent, event, detail);
export const getItem = id => parse(db.prepare('SELECT * FROM items WHERE id=?').get(id));
export const findItem = (agent, key) => parse(db.prepare('SELECT * FROM items WHERE agent=? AND key=?').get(agent, key));
export const listItems = where => db.prepare(`SELECT * FROM items ${where} LIMIT 300`).all().map(parse);
export function addItem(i) {
  const r = db.prepare(`INSERT INTO items(agent,key,action,priority,title,summary,source,draft,meta,status,written_by,created)
    VALUES(?,?,?,?,?,?,?,?,?,'pending',?,?)`).run(i.agent, i.key, i.action, i.priority, i.title, i.summary, i.source, i.draft, JSON.stringify(i.meta ?? {}), i.written_by, now());
  const id = Number(r.lastInsertRowid);
  for (const a of i.meta?.actions ?? []) addTodo({ item: id, ...a });
  log('Drafted', i.title, { item: id, agent: i.agent });
  return id;
}
export const addTodo = ({ item = null, text, button = 'none', topic = '' }) =>
  db.prepare('INSERT INTO todos(item,text,button,topic,created) VALUES(?,?,?,?,?)').run(item, text, button, topic, now());
export const openTodos = () => db.prepare('SELECT t.id, t.item, t.text, t.button, t.topic, i.title AS about FROM todos t LEFT JOIN items i ON i.id=t.item WHERE t.done IS NULL ORDER BY t.id').all();
export const tickTodo = (id, done) => db.prepare('UPDATE todos SET done=? WHERE id=?').run(done ? now() : null, id);
/** A rewritten reply can bring a new list. Anything already ticked stays ticked. */
export function replaceTodos(item, actions) {
  const ticked = new Set(db.prepare('SELECT text FROM todos WHERE item=? AND done IS NOT NULL').all(item).map(t => t.text));
  db.prepare('DELETE FROM todos WHERE item=? AND done IS NULL').run(item);
  for (const a of actions) if (!ticked.has(a.text)) addTodo({ item, ...a });
}
export function updateItem(id, f) {
  const cols = Object.keys(f);
  db.prepare(`UPDATE items SET ${cols.map(c => c + '=?').join(',')} WHERE id=?`)
    .run(...cols.map(c => c === 'meta' ? JSON.stringify(f[c]) : f[c]), id);
}
/** Moves an item between states only if it is still in the expected one. Stops double sending. */
export const claim = (id, from, to) =>
  db.prepare('UPDATE items SET status=?, decided=? WHERE id=? AND status=?').run(to, now(), id, from).changes === 1;
export const addInput = (kind, externalId, json) =>
  db.prepare('INSERT OR IGNORE INTO inputs(kind,external_id,json,created) VALUES(?,?,?,?)').run(kind, externalId, JSON.stringify(json), now()).changes;
export const listInputs = kind => db.prepare('SELECT * FROM inputs WHERE kind=? ORDER BY id').all(kind).map(r => ({ id: r.id, ...JSON.parse(r.json) }));
/** Rubrics written for one piece of work and approved. The id is the approved item's id. */
export const taskRubrics = () => db.prepare('SELECT * FROM rubrics ORDER BY id DESC').all().map(x => ({ ...x, criteria: JSON.parse(x.criteria) }));
export const saveRubric = x => db.prepare('INSERT OR REPLACE INTO rubrics VALUES(?,?,?,?,?,?)').run(x.id, x.title, x.course, JSON.stringify(x.criteria), x.task, x.notes);
export const setting = (k, d) => db.prepare('SELECT value FROM settings WHERE key=?').get(k)?.value ?? d;
export const setSetting = (k, v) => db.prepare('INSERT INTO settings VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k, String(v));
export const agentRow = id => {
  db.prepare('INSERT OR IGNORE INTO agents(id) VALUES(?)').run(id);
  return db.prepare('SELECT * FROM agents WHERE id=?').get(id);
};
export const setAgent = (id, f) => { agentRow(id); for (const [k, v] of Object.entries(f)) db.prepare(`UPDATE agents SET ${k}=? WHERE id=?`).run(v, id); };
