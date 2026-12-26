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
  return { total: all.length, counts: Object.fromEntries(['parent', 'student', 'staff', 'other'].map(k => [k, all.filter(x => x.kind === k).length])), depts: [...depts].map(([name, x]) => [name, x.length]).sort((a, b) => b[1] - a[1]), found: hits.length, items: hits.slice(0, most).map(({ body, text, ...x }) => x) };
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
/** What someone wrote themselves, without the older messages an email program copies underneath. */
const own = t => String(t ?? '').replace(/\r\n/g, '\n').split(/\n\s*(?:On [^\n]{5,160}(?:\n[^\n]{0,80})?wrote:|-{3,} ?Original Message|_{10,}|From: [^\n]+\n(?:Sent|Date): )/i)[0].trim();
const words = t => new Set((low(t).match(/[\p{L}\d]{4,}/gu) ?? []).filter(x => !COMMON.has(x)));
const COMMON = new Set('about after again also been before best cannot could dear does email from have hello help here just kind know like many more much need only other please regards school should some than thank thanks that their them then there they this today very want week well were what when where which will with would year your'.split(' '));
const topic = t => low(t).replace(/^((re|fw|fwd)\s*:\s*)+/, '');
/** Every email the app has from one person, newest first, with the reply where the user approved one. */
export function everything(email) {
  const who = low(email), items = D.items.filter(i => i.agent === 'inbox'), mine = D.inputs.filter(m => m.input === 'email' && low(m.from_email) === who), keys = new Set(mine.map(m => `email:${m.id}`));
  const row = (i, x) => ({ ...x, ...(i && { item: i.id, status: i.status, ...(i.status === 'done' && i.action === 'send_email' && { reply: i.draft }) }), worry: !!(i?.meta.welfare || welfareMatch(`${x.subject}\n${x.text}`, 'email')) });
  return [
    ...mine.map(m => { const i = items.find(i => i.key === `email:${m.id}`); return row(i, { key: `email:${m.id}`, at: Number(m.received ?? m.at) || Date.parse(i?.created) || Date.now(), subject: m.subject, text: own(m.body), name: m.from_name }); }),
    ...items.filter(i => low(i.meta.to) === who && !keys.has(i.key)).map(i => row(i, { key: i.key, at: Number(i.meta.received ?? i.meta.at) || Date.parse(i.created), subject: i.title, text: own(String(i.source ?? '').replace(/^From: .*\n(Subject: .*\n)?/, '')) })),
    ...D.older.filter(x => low(x.email) === who).map(x => row(null, { key: x.key, at: x.at, subject: x.subject, text: x.text ?? x.snippet, first: x.snippet, name: x.name, older: true })),
  ].sort((a, b) => b.at - a.at);
}
/** The past emails that best explain a new one: up to four on the same topic, then the latest, six in all. Worries about someone's safety stay with the user. */
export function earlierFrom(email, { before = Infinity, skip, subject = '', body = '' } = {}) {
  const all = everything(email).filter(x => x.key !== skip && x.at < before && !x.worry), about = words(`${topic(subject)} ${own(body).slice(0, 600)}`);
  const score = x => (topic(subject) && topic(x.subject) === topic(subject) ? 10 : 0) + [...words(`${topic(x.subject)} ${(x.first ?? x.text).slice(0, 300)}`)].filter(t => about.has(t)).length;
  const same = all.map(x => [score(x), x]).filter(([n]) => n >= 2).sort((a, b) => b[0] - a[0] || b[1].at - a[1].at).slice(0, 4).map(([, x]) => x);
  return [...same, ...all.filter(x => !same.includes(x))].slice(0, 6).sort((a, b) => b.at - a.at).map(x => ({ key: x.key, date: dayOf(x.at), subject: x.subject, they_wrote: start(x.text, 600), ...(x.reply && { your_reply: start(x.reply, 500) }) }));
}
export const pastFor = m => earlierFrom(m.from_email, { before: Number(m.received ?? m.at) || undefined, skip: `email:${m.id}`, subject: m.subject, body: m.body });
/** Before a reply is written, fetches a little more of the older emails it will be given. If that fails, the first lines are used. */
export async function readPast() {
  let got = 0;
  for (const m of D.inputs.filter(m => m.input === 'email' && !D.items.some(i => i.key === `email:${m.id}` && !(i.meta.welfare && i.status === 'pending')))) for (const { key } of pastFor(m)) {
    const x = D.older.find(x => x.key === key); if (!x || x.text !== undefined || !linked().includes(x.via)) continue;
    try { const text = own((await whole(x)).body).slice(0, 1000); if (text) { x.text = text; got++; } } catch { /* the first lines will do */ }
  }
  if (got) { saveOlder([...D.older]); await flush(); }
}
/** The page about one person. */
export function person(s, email) {
  const messages = everything(email), last = messages[0], used = new Set(D.items.filter(i => i.agent === 'inbox' && low(i.meta.to) === low(email)).flatMap(i => (i.meta.earlier ?? []).map(x => x.key)));
  return { email: low(email), name: messages.find(x => x.name)?.name ?? '', kind: whoIs(s, { from_email: low(email), subject: last?.subject ?? '', body: last?.text ?? '' }).kind, messages: messages.map(({ first, name, ...x }) => ({ ...x, used: used.has(x.key) })) };
}
