import { readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { randomBytes, createHash } from 'node:crypto';
import { config } from './config.mjs';
import { addInput, log } from './db.mjs';
import { school } from './school.mjs';

const A = 'https://www.googleapis.com/auth/';
const SCOPES = ['gmail.readonly', 'gmail.send', 'classroom.courses.readonly', 'classroom.rosters.readonly',
  'classroom.coursework.students.readonly', 'drive.readonly', 'drive.file'].map(s => A + s);
const file = join(config.dataDir, 'google-token.json');
const redirect = () => `http://127.0.0.1:${config.port}/oauth/callback`;
let pending = null, access = null;

export const googleReady = () => config.mode === 'real' && !!(config.googleId && config.googleSecret);
export const googleConnected = () => googleReady() && existsSync(file);
export function disconnect() { rmSync(file, { force: true }); access = null; }

export function authUrl() {
  const verifier = randomBytes(48).toString('base64url'), state = randomBytes(24).toString('base64url');
  pending = { verifier, state };
  return 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
    client_id: config.googleId, redirect_uri: redirect(), response_type: 'code', scope: SCOPES.join(' '), state,
    access_type: 'offline', prompt: 'consent', code_challenge_method: 'S256',
    code_challenge: createHash('sha256').update(verifier).digest('base64url'),
  });
}
async function token(params) {
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', body: new URLSearchParams({ client_id: config.googleId, client_secret: config.googleSecret, ...params }),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(`Google sign-in failed: ${j.error_description || j.error}`);
  access = { value: j.access_token, until: Date.now() + (j.expires_in - 60) * 1000 };
  return j;
}
export async function finishAuth(code, state) {
  if (!pending || state !== pending.state) throw new Error('This sign-in link is out of date. Start again from Settings.');
  const { verifier } = pending; pending = null;
  const j = await token({ code, code_verifier: verifier, grant_type: 'authorization_code', redirect_uri: redirect() });
  writeFileSync(file, JSON.stringify({ refresh_token: j.refresh_token }), { mode: 0o600 });
}
async function call(url, opt = {}) {
  if (!access || Date.now() > access.until)
    await token({ grant_type: 'refresh_token', refresh_token: JSON.parse(readFileSync(file, 'utf8')).refresh_token });
  const r = await fetch(url, { ...opt, headers: { authorization: `Bearer ${access.value}`, ...opt.headers }, signal: AbortSignal.timeout(60_000) });
  const t = await r.text();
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
  if (p.mimeType === 'text/plain' && p.body?.data) return Buffer.from(p.body.data, 'base64url').toString('utf8');
  for (const x of p.parts ?? []) { const t = plainBody(x); if (t) return t; }
  if (p.mimeType === 'text/html' && p.body?.data)
    return Buffer.from(p.body.data, 'base64url').toString('utf8').replace(/<(style|script)[\s\S]*?<\/\1>/gi, '').replace(/<br\s*\/?>|<\/p>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  return '';
}

async function syncMail(s) {
  // Only parents, students and staff listed in the school files. Everything else is left alone and never read by an AI.
  const people = new Set([...s.students.flatMap(x => [x.parent_email, x.student_email]), ...s.staff.map(x => x.email)].filter(Boolean).map(x => x.toLowerCase()));
  const q = encodeURIComponent('is:unread in:inbox newer_than:7d');
  let added = 0, other = 0;
  for (const { id } of (await call(`https://gmail.googleapis.com/gmail/v1/users/me/messages?maxResults=100&q=${q}`)).messages ?? []) {
    const head = await call(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=metadata&metadataHeaders=From`);
    const from = head.payload.headers.find(h => /^from$/i.test(h.name))?.value ?? '';
    const email = (from.match(/<([^<>]+)>\s*$/)?.[1] ?? from).trim();
    if (!people.has(email.toLowerCase())) { other++; continue; }
    const m = await call(`https://gmail.googleapis.com/gmail/v1/users/me/messages/${id}?format=full`);
    const h = n => m.payload.headers.find(x => x.name.toLowerCase() === n)?.value ?? '';
    added += addInput('email', `gmail:${id}`, {
      from_name: from.replace(/<[^>]*>\s*$/, '').replace(/"/g, '').trim() || email, from_email: email,
      subject: h('subject'), body: plainBody(m.payload).trim(), threadId: m.threadId, messageId: h('message-id'),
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
  log('Synced Google', parts.join('. '));
  return parts.join('. ');
}

const clean = v => String(v ?? '').replace(/[\r\n]+/g, ' ').trim();
export function buildMime({ to, subject, messageId }, body) {
  return [`To: ${clean(to)}`, `Subject: =?UTF-8?B?${Buffer.from(clean(subject)).toString('base64')}?=`,
    ...(messageId ? [`In-Reply-To: ${clean(messageId)}`, `References: ${clean(messageId)}`] : []),
    'MIME-Version: 1.0', 'Content-Type: text/plain; charset=UTF-8', 'Content-Transfer-Encoding: base64', '',
    Buffer.from(body).toString('base64').replace(/.{76}/g, '$&\r\n')].join('\r\n');
}
export const sendMail = (meta, body) => call('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ threadId: meta.threadId, raw: Buffer.from(buildMime(meta, body)).toString('base64url') }),
});
export function createDoc(title, body) {
  const b = 'hod' + randomBytes(12).toString('hex');
  return call('https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink', {
    method: 'POST', headers: { 'content-type': `multipart/related; boundary=${b}` },
    body: `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name: title, mimeType: 'application/vnd.google-apps.document' })}\r\n--${b}\r\nContent-Type: text/plain; charset=UTF-8\r\n\r\n${body}\r\n--${b}--`,
  });
}
