// Signs in to Google once and keeps the sign-in on this computer. The app's pages never see it.
import { createHash, randomBytes } from 'node:crypto';

const A = 'https://www.googleapis.com/auth/';
const SCOPES = ['gmail.readonly', 'gmail.send', 'classroom.courses.readonly', 'classroom.rosters.readonly',
  'classroom.coursework.students.readonly', 'drive.readonly', 'drive.file'].map(s => A + s);
const HOSTS = ['gmail.googleapis.com', 'classroom.googleapis.com', 'www.googleapis.com'];
const fail = (message, extra) => Object.assign(new Error(message), { shown: true, ...extra });
const random = () => randomBytes(32).toString('base64url');
const AGAIN = 'Google needs you to sign in again. On your computer, open Settings and choose Connect Google.';
const OFFLINE = 'Could not reach Google. Check your internet connection.';

export function google({ load, save, auth = 'https://accounts.google.com/o/oauth2/v2/auth', oauth = 'https://oauth2.googleapis.com', fetch: get = fetch }) {
  let r = null, pending = null, refreshing = null, fresh = false, notice = '';
  const record = async () => r ??= await load() ?? {};
  const keep = async change => { r = { ...await record(), ...change }; await save(r); };
  async function token(form) {
    const res = await get(`${oauth}/token`, { method: 'POST', body: new URLSearchParams({ client_id: r.id, client_secret: r.secret, ...form }), signal: AbortSignal.timeout(30_000) }).catch(() => { throw fail(OFFLINE); });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw fail(j.error === 'invalid_client' ? 'Google did not accept the client ID and secret. Copy them again.' : `Google sign-in failed (${j.error ?? res.status}).`, { code: j.error });
    return { access: j.access_token, until: Date.now() + (j.expires_in ?? 3600) * 1000, ...(j.refresh_token && { refresh: j.refresh_token }), scope: j.scope };
  }
  async function access(renew) {
    await record(); if (!r.refresh) throw fail(AGAIN, { google: true });
    if (!renew && r.access && Date.now() < r.until - 120_000) return r.access;
    await (refreshing ??= (async () => {
      try { const { scope: _, ...t } = await token({ grant_type: 'refresh_token', refresh_token: r.refresh }); await keep(t); }
      catch (e) { if (e.code !== 'invalid_grant') throw e; await keep({ access: null, refresh: null }); throw fail(AGAIN, { google: true }); }
    })().finally(() => { refreshing = null; }));
    return r.access;
  }
  return {
    waiting: () => !!pending && Date.now() - pending.at < 15 * 60_000,
    clear: () => { r = null; },
    async status() { await record(); const x = { ready: !!(r.id && r.secret), linked: !!r.refresh, fresh, problem: notice }; fresh = false; notice = ''; return x; },
    async client({ id, secret }) {
      if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(id ?? '')) throw fail('That does not look like a client ID. It ends in .apps.googleusercontent.com');
      if (!/^[\w-]{10,200}$/.test(secret ?? '')) throw fail('That does not look like a client secret. Copy it again.');
      await keep({ id, secret, access: null, refresh: null });
    },
    async signIn(redirect) {
      await record(); if (!r.id) throw fail('Add your Google client ID first.');
      pending = { state: random(), verifier: random(), redirect, at: Date.now() };
      return `${auth}?${new URLSearchParams({ client_id: r.id, redirect_uri: redirect, response_type: 'code', scope: SCOPES.join(' '), state: pending.state, access_type: 'offline', prompt: 'consent',
        code_challenge_method: 'S256', code_challenge: createHash('sha256').update(pending.verifier).digest('base64url') })}`;
    },
    async callback(q) {
      const p = pending;
      try {
        if (!p || q.get('state') !== p.state) throw fail('That sign-in was out of date. Try again.');
        pending = null; if (q.get('error')) throw fail('Google was not connected, because it was not allowed.');
        const { scope, ...t } = await token({ grant_type: 'authorization_code', code: q.get('code') ?? '', code_verifier: p.verifier, redirect_uri: p.redirect });
        const given = (scope ?? '').split(' ');
        if (!SCOPES.every(s => given.includes(s))) throw fail('Some boxes were left unticked. Connect Google again and tick every box.');
        if (!t.refresh) throw fail('Google sign-in did not finish. Try again.');
        await keep(t); fresh = true;
      } catch (e) { notice = e.shown ? e.message : OFFLINE; }
    },
    async signOut() {
      await record();
      if (r.refresh) await get(`${oauth}/revoke`, { method: 'POST', body: new URLSearchParams({ token: r.refresh }), signal: AbortSignal.timeout(10_000) }).catch(() => {});
      await keep({ access: null, refresh: null });
    },
    /** Passes one request on to Gmail, Classroom or Drive, and nowhere else. */
    async call({ url, method = 'GET', headers = {}, body }) {
      const to = new URL(url); if (to.protocol !== 'https:' || !HOSTS.includes(to.host)) throw fail('That address is not allowed.');
      for (let again = false; ; again = true) {
        const type = headers['content-type'];
        const res = await get(to.href, { method, headers: { ...(type && { 'content-type': type }), authorization: `Bearer ${await access(again)}` }, body, redirect: 'error', signal: AbortSignal.timeout(60_000) }).catch(e => { throw e.shown ? e : fail(OFFLINE); });
        if (res.status === 401 && !again) continue;
        const text = await res.text(); if (!res.ok) throw fail(`Google returned ${res.status}: ${text.slice(0, 200)}`);
        return { json: !!res.headers.get('content-type')?.includes('json'), text };
      }
    },
  };
}
