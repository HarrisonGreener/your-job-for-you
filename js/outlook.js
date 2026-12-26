import { config } from './config.js';
import { addInput, flush, hasInput, log } from './db.js';
import { AUTOMATIC, buildMime, htmlText, knownPeople, NO_REPLY, toBase64 } from './google.js';
import { local } from './local.js';
import { school } from './school.js';

const ME = 'https://graph.microsoft.com/v1.0/me';
export const outlookLinked = () => config.mode === 'real' && !!config.outlook?.linked;
/** Requests go through the app on the computer, which holds the sign-in. Ids stay the same when an email is moved to another folder. */
async function call(url, { method, headers, body } = {}) {
  try { const r = await local('outlook/call', { body: { url, method, headers: { prefer: 'IdType="ImmutableId", outlook.body-content-type="text"', ...headers }, body } }); return r.json ? JSON.parse(r.text) : r.text; }
  catch (e) { if (e.outlook) config.outlook = { ...config.outlook, linked: false }; throw e; }
}
async function syncMail(s) {
  const people = knownPeople(s), since = new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 19) + 'Z';
  const q = new URLSearchParams({ $top: '100', $filter: `receivedDateTime ge ${since} and isRead eq false`, $orderby: 'receivedDateTime desc', $select: 'id,conversationId,internetMessageId,subject,from,receivedDateTime' });
  let added = 0, skipped = 0;
  for (const m of (await call(`${ME}/mailFolders/inbox/messages?${q}`)).value ?? []) {
    const key = `outlook:${m.id}`, email = m.from?.emailAddress?.address?.trim(); if (!email || hasInput(key)) continue;
    const at = `${ME}/messages/${encodeURIComponent(m.id)}?$select=`;
    if (!people.has(email.toLowerCase())) {
      const head = NO_REPLY.test(email) ? [] : (await call(`${at}internetMessageHeaders`)).internetMessageHeaders ?? [];
      if (NO_REPLY.test(email) || head.some(h => AUTOMATIC.test(h.name) && !/^no$/i.test(h.value))) { skipped++; continue; }
    }
    const { body } = await call(`${at}body`);
    added += addInput('email', key, {
      from_name: m.from.emailAddress.name?.trim() || email, from_email: email, subject: m.subject ?? '',
      body: plain(body), threadId: m.conversationId, messageId: m.internetMessageId, received: Date.parse(m.receivedDateTime),
    });
  }
  return `${added} new${skipped ? `, ${skipped} newsletters or automatic messages left alone` : ''}`;
}
const plain = body => (/html/i.test(body?.contentType) ? htmlText(body.content ?? '') : body?.content ?? '').replace(/\r\n/g, '\n').trim();
/** One page of old emails for the Older tab: only the headings and first lines. */
export async function olderOutlook(s, { days, at, skip }) {
  const since = new Date(Date.now() - days * 864e5).toISOString().slice(0, 19) + 'Z', people = knownPeople(s), from = Number(at ?? 0);
  const q = new URLSearchParams({ $top: '100', $skip: String(from), $filter: `receivedDateTime ge ${since}`, $orderby: 'receivedDateTime desc', $select: 'id,conversationId,subject,from,receivedDateTime,bodyPreview,isRead' });
  const list = (await call(`${ME}/mailFolders/inbox/messages?${q}`)).value ?? [];
  const items = list.map(m => ({ key: `outlook:${m.id}`, name: m.from?.emailAddress?.name?.trim() || m.from?.emailAddress?.address, email: m.from?.emailAddress?.address?.trim(), subject: m.subject ?? '', snippet: m.bodyPreview, at: Date.parse(m.receivedDateTime), threadId: m.conversationId, unread: !m.isRead }));
  return { items: items.filter(x => x.email && !skip(x.key) && (people.has(x.email.toLowerCase()) || !NO_REPLY.test(x.email))), next: list.length === 100 ? from + 100 : null };
}
export async function readOutlook(id) { const m = await call(`${ME}/messages/${encodeURIComponent(id)}?$select=body,conversationId,internetMessageId`); return { body: plain(m.body), threadId: m.conversationId, messageId: m.internetMessageId }; }
export async function syncOutlook() {
  let m; try { m = `Outlook: ${await syncMail(school())}`; } catch (e) { m = `Outlook failed: ${e.message}`; }
  log('Checked Outlook', m); await flush(); return m;
}
/** Checks that this email wasn't answered from Outlook itself. */
export async function answeredInOutlook({ threadId, received }) {
  if (!threadId || !received) return false;
  const q = new URLSearchParams({ $top: '50', $filter: `conversationId eq '${threadId.replaceAll("'", "''")}'`, $select: 'sentDateTime' });
  return ((await call(`${ME}/mailFolders/sentitems/messages?${q}`)).value ?? []).some(m => Date.parse(m.sentDateTime) > received);
}
/** Sent as a whole message, not with Outlook's own reply button, which can add people the user never saw. */
export const sendOutlook = (meta, body) => call(`${ME}/sendMail`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: toBase64(buildMime(meta, body)) });
