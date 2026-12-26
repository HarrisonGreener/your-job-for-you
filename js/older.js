// Older emails, sorted into categories without AI. Only who, when, the subject and the first lines are kept. The rest is fetched when it's opened.
import { config } from './config.js';
import { addInput, D, flush, hasInput, log, saveOlder } from './db.js';
import { googleLinked, olderGmail, readGmail } from './google.js';
import { olderOutlook, outlookLinked, readOutlook } from './outlook.js';
import { whoIs } from './people.js';
import { welfareMatch } from './privacy.js';
import { deptIn } from './subjects.js';

export const MOST = 2000, PERIODS = [30, 90, 365];
const from = { gmail: olderGmail, outlook: olderOutlook }, low = t => String(t ?? '').trim().toLowerCase();
const linked = () => [googleLinked() && 'gmail', outlookLinked() && 'outlook'].filter(Boolean);

/** Reads one page of old emails. `next` says where to carry on, and is null at the end. */
export async function sortOlder({ days, next }, s) {
  const boxes = linked(), via = next?.via ?? boxes[0]; if (!from[via] || !boxes.includes(via)) return { next: null, added: 0, total: D.older.length };
  const have = new Set(D.older.map(x => x.key)), page = await from[via](s, { days, at: next?.at ?? null, skip: key => have.has(key) || hasInput(key) });
  // Unread emails from this week are left for the usual check, which writes a reply.
  const fresh = page.items.filter(x => !(x.unread && x.at > Date.now() - 7 * 864e5)).map(({ unread, ...x }) => ({ ...x, via, snippet: String(x.snippet ?? '').replace(/\s+/g, ' ').trim().slice(0, 200) })), room = Math.max(0, MOST - D.older.length);
  saveOlder([...D.older, ...fresh.slice(0, room)]); await flush();
  const other = boxes[boxes.indexOf(via) + 1], full = D.older.length >= MOST;
  const go = full ? null : page.next ? { via, at: page.next } : other ? { via: other, at: null } : null;
  if (!go) log('Sorted older emails', `${D.older.length} in the list`);
  return { next: go, added: Math.min(fresh.length, room), total: D.older.length, full };
}
const sorted = (x, s) => {
  const { kind } = whoIs(s, { from_email: x.email, subject: x.subject, body: x.snippet }), role = kind === 'staff' && s.staff.find(p => low(p.email) === low(x.email))?.role;
  return { ...x, kind, dept: (role && deptIn(role, s.courses)) ?? deptIn(`${x.subject} ${x.snippet}`, s.courses) ?? '', worry: !!welfareMatch(`${x.subject}\n${x.snippet}`, 'email') };
};
/** What the Older tab shows. */
export function older(s, { kind = '', dept = '', q = '', most = 50 } = {}) {
  const all = D.older.map(x => sorted(x, s)), words = low(q).split(/\s+/).filter(Boolean), mine = all.filter(x => !kind || x.kind === kind), depts = Map.groupBy(mine.filter(x => x.dept), x => x.dept);
  const hits = mine.filter(x => (!dept || x.dept === dept) && words.every(w => low(`${x.name} ${x.email} ${x.subject} ${x.snippet}`).includes(w))).sort((a, b) => b.at - a.at);
  return { total: all.length, counts: Object.fromEntries(['parent', 'student', 'staff', 'other'].map(k => [k, all.filter(x => x.kind === k).length])), depts: [...depts].map(([name, x]) => [name, x.length]).sort((a, b) => b[1] - a[1]), found: hits.length, items: hits.slice(0, most).map(({ body, ...x }) => x) };
}
const find = key => { const x = D.older.find(x => x.key === key); if (!x) throw new Error('That email is no longer in the list.'); return x; };
async function whole(x) {
  if (x.body !== undefined) return { body: x.body }; // only the made-up ones
  if (!linked().includes(x.via)) throw new Error('Connect the email account it came from first.');
  const id = x.key.slice(x.via.length + 1); return x.via === 'gmail' ? readGmail(id) : readOutlook(id);
}
export const readOlder = async key => ({ text: (await whole(find(key))).body || 'This email has no text.' });
/** Turns an old email into one that gets a reply like any new one. */
export async function takeOlder(key) {
  const x = find(key), m = await whole(x);
  addInput('email', x.key, { from_name: x.name, from_email: x.email, subject: x.subject, body: m.body, threadId: m.threadId ?? x.threadId, messageId: m.messageId, received: x.at });
  saveOlder(D.older.filter(o => o.key !== key)); await flush();
  return D.inputs.find(i => i.key === x.key);
}
const start = (t, n) => String(t ?? '').replace(/\s+/g, ' ').trim().slice(0, n), dayOf = at => new Date(at).toLocaleDateString('en-CA', { timeZone: config.tz });
/** What the user and one person last said to each other: up to three emails, with the reply where it was approved in this app. Never anyone else's. */
export function earlierFrom(email, before = Infinity) {
  const who = low(email), here = D.items.filter(i => i.agent === 'inbox' && i.action === 'send_email' && i.status === 'done' && low(i.meta.to) === who)
    .map(i => ({ at: Number(i.meta.received ?? i.meta.at) || Date.parse(i.created), subject: i.title, starts: start(String(i.source ?? '').replace(/^From: .*\n(Subject: .*\n)?/, ''), 300), your_reply: start(i.draft, 400) }));
  return [...here, ...D.older.filter(x => low(x.email) === who).map(x => ({ at: x.at, subject: x.subject, starts: x.snippet }))].filter(x => x.at < before).sort((a, b) => b.at - a.at).slice(0, 3).map(({ at, ...x }) => ({ date: dayOf(at), ...x }));
}
