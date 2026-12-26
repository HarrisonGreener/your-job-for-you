import { config, device } from './config.js';
import { addInput, flush, hasInput, log, saveDevice } from './db.js';
import { school } from './school.js';

const A = 'https://www.googleapis.com/auth/';
const SCOPES = ['gmail.readonly', 'gmail.send', 'classroom.courses.readonly', 'classroom.rosters.readonly',
  'classroom.coursework.students.readonly', 'drive.readonly', 'drive.file'].map(s => A + s);

const toBase64 = text => { let s = ''; for (const b of new TextEncoder().encode(text)) s += String.fromCharCode(b); return btoa(s); };
const toUrl = b64 => b64.replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
const fromBase64 = s => new TextDecoder().decode(Uint8Array.from(atob(s.replaceAll('-', '+').replaceAll('_', '/')), c => c.charCodeAt(0)));

// Google gives a web page access for about an hour at a time. It is kept in this tab only.
let access = null, script;
export const useAccess = (value, seconds = 3600) => { access = value && { value, until: Date.now() + (seconds - 60) * 1000 }; };
export const googleLinked = () => config.mode === 'real' && !!(config.googleId && device.googleLinked);
export const googleLive = () => googleLinked() && !!access && Date.now() < access.until;
export const loadGoogle = () => script ??= new Promise((ok, no) => {
  const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.onload = ok;
  s.onerror = () => { script = null; s.remove(); no(new Error('Could not reach Google. Check your internet connection.')); };
  document.head.append(s);
});
/** Opens Google's own sign-in window. Must follow a tap, or browsers block the window. */
export async function connect() {
  if (config.mode !== 'real' || !config.googleId) throw new Error('Add your Google client ID first.');
  await loadGoogle();
  const { oauth2 } = globalThis.google.accounts;
  const r = await new Promise((ok, no) => oauth2.initTokenClient({
    client_id: config.googleId, scope: SCOPES.join(' '), callback: ok,
    error_callback: e => no(new Error(e.type === 'popup_failed_to_open' ? 'Your browser blocked Google\u2019s sign-in window. Allow pop-ups for this site and try again.' : 'Google sign-in was closed before it finished.')),
  }).requestAccessToken(device.googleLinked ? { prompt: '' } : {}));
  if (r.error) throw new Error(`Google sign-in failed: ${r.error_description || r.error}`);
  if (!oauth2.hasGrantedAllScopes(r, ...SCOPES)) throw new Error('Some boxes were left unticked. Connect again and tick every box.');
  useAccess(r.access_token, Number(r.expires_in));
  if (!device.googleLinked) { await saveDevice({ googleLinked: true }); log('Connected Google'); }
}
export async function disconnect() {
  if (access) globalThis.google?.accounts.oauth2.revoke(access.value);
  access = null; await saveDevice({ googleLinked: false });
}
async function call(url, opt = {}) {
  if (!access || Date.now() > access.until) throw new Error('Google needs you to sign in again. Open Emails and choose Check now.');
  const r = await fetch(url, { ...opt, headers: { authorization: `Bearer ${access.value}`, ...opt.headers }, signal: AbortSignal.timeout(60_000) });
  const t = await r.text();
  if (r.status === 401) { access = null; throw new Error('Google needs you to sign in again. Open Emails and choose Check now.'); }
  if (!r.ok) throw new Error(`Google returned ${r.status}: ${t.slice(0, 200)}`);
  return r.headers.get('content-type')?.includes('json') ? JSON.parse(t) : t;
}
async function pages(url, key) {
  const all = []; let next = '';
  do {
    const j = await call(`${url}${url.includes('?') ? '&' : '?'}pageSize=100${next && `&pageToken=${encodeURIComponent(next)}`}`);
    all.push(...(j[key] ?? [])); next = j.nextPageToken ?? '';
  } while (next);
  return all;
}

export function plainBody(p) {
  if (p.mimeType === 'text/plain' && p.body?.data) return fromBase64(p.body.data);
  for (const x of p.parts ?? []) { const t = plainBody(x); if (t) return t; }
  if (p.mimeType === 'text/html' && p.body?.data)
    return fromBase64(p.body.data).replace(/<(style|script)[\s\S]*?<\/\1>/gi, '').replace(/<br\s*\/?>|<\/p>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  return '';
}

async function syncMail(s) {
  // Only parents, students and staff listed in the school files. Everything else is left alone and never read by an AI.
  const people = new Set([...s.students.flatMap(x => [x.parent_email, x.student_email]), ...s.staff.map(x => x.email)].filter(Boolean).map(x => x.toLowerCase()));
  const q = encodeURIComponent('is:unread in:inbox newer_than:7d');
  let added = 0, other = 0;
  for (const { id } of (await call(`https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=100&q=${q}`)).messages ?? []) {
    if (hasInput(`gmail:${id}`)) continue;
    const head = await call(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=metadata&metadataHeaders=From`);
    const from = head.payload.headers.find(h => /^from$/i.test(h.name))?.value ?? '';
    const email = (from.match(/<([^<>]+)>\s*$/)?.[1] ?? from).trim();
    if (!people.has(email.toLowerCase())) { other++; continue; }
    const m = await call(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=full`);
    const h = n => m.payload.headers.find(x => x.name.toLowerCase() === n)?.value ?? '';
    added += addInput('email', `gmail:${id}`, {
      from_name: from.replace(/<[^>]*>\s*$/, '').replace(/"/g, '').trim() || email, from_email: email,
      subject: h('subject'), body: plainBody(m.payload).trim(), threadId: m.threadId, messageId: h('message-id'), received: Number(m.internalDate),
    });
  }
  return `${added} new, ${other} from other senders left alone`;
}
async function syncWork() {
  const C = 'https://classroom.googleapis.com/v1/courses';
  let added = 0, skipped = 0;
  for (const c of await pages(`${C}?teacherId=me&courseStates=ACTIVE`, 'courses')) {
    const names = new Map((await pages(`${C}/${c.id}/students`, 'students')).map(x => [x.userId, x.profile.name.fullName]));
    for (const w of await pages(`${C}/${c.id}/courseWork`, 'courseWork'))
      for (const sub of await pages(`${C}/${c.id}/courseWork/${w.id}/studentSubmissions?states=TURNED_IN`, 'studentSubmissions')) {
        let text = sub.shortAnswerSubmission?.answer ?? '';
        for (const f of (sub.assignmentSubmission?.attachments ?? []).map(a => a.driveFile).filter(Boolean)) {
          const D = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(f.id)}`;
          const { mimeType } = await call(`${D}?fields=mimeType&supportsAllDrives=true`);
          if (mimeType === 'application/vnd.google-apps.document') text += '\n' + await call(`${D}/export?mimeType=text/plain`);
          else skipped++;
        }
        if (text.trim()) added += addInput('work', `classroom:${sub.id}:${sub.updateTime}`, {
          student: names.get(sub.userId) ?? 'Unknown student', class: c.name, course: `${c.name} ${c.section ?? ''}`.trim(),
          piece: w.title, coursework: /coursework|\bNEA\b|portfolio/i.test(w.title), text: text.trim(),
        });
      }
  }
  return `${added} new pieces of work, ${skipped} attachments skipped (only Google Docs can be read)`;
}
export async function sync() {
  const parts = [];
  for (const [n, f] of [['Email', () => syncMail(school())], ['Classroom', syncWork]])
    try { parts.push(`${n}: ${await f()}`); } catch (e) { parts.push(`${n} failed: ${e.message}`); }
  log('Checked Google', parts.join('. ')); await flush();
  return parts.join('. ');
}

const clean = v => String(v ?? '').replace(/[\r\n]+/g, ' ').trim();
export function buildMime({ to, subject, messageId }, body) {
  return [`To: ${clean(to)}`, `Subject: =?UTF-8?B?${toBase64(clean(subject))}?=`,
    ...(messageId ? [`In-Reply-To: ${clean(messageId)}`, `References: ${clean(messageId)}`] : []),
    'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '',
    toBase64(body).replace(/.{76}/g, '$&\r\n')].join('\r\n');
}
/** Phone and computer keep separate lists, so check that this email was not answered somewhere else. */
export async function alreadyAnswered({ threadId, received }) {
  if (!threadId || !received) return false;
  const t = await call(`https://gmail.googleapis.com/gmail/v1/users/me/threads/${encodeURIComponent(threadId)}?format=minimal`);
  return (t.messages ?? []).some(m => m.labelIds?.includes('SENT') && Number(m.internalDate) > received);
}
export const sendMail = (meta, body) => call('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ threadId: meta.threadId, raw: toUrl(toBase64(buildMime(meta, body))) }),
});
export function createDoc(title, body) {
  const b = 'hod' + crypto.randomUUID().replaceAll('-', '');
  return call('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink', {
    method: 'POST', headers: { 'content-type': `multipart/related; boundary=${b}` },
    body: `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name: title, mimeType: 'application/vnd.google-apps.document' })}\r\n--${b}\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n${body}\r\n--${b}--`,
  });
}
