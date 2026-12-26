// Signs in to Google or Microsoft once and keeps the sign-in on this computer. The app's pages never see it.
import { createHash, randomBytes } from 'node:crypto';

const A = 'https://www.googleapis.com/auth/', G = 'https://graph.microsoft.com/', ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const GOOGLE = {
  key: 'google', name: 'Google', button: 'Connect Google', auth: () => 'https://accounts.google.com/o/oauth2/v2/auth', token: () => 'https://oauth2.googleapis.com/token', revoke: 'https://oauth2.googleapis.com/revoke',
  scopes: ['gmail.readonly', 'gmail.send', 'classroom.courses.readonly', 'classroom.rosters.readonly', 'classroom.coursework.students.readonly', 'drive.readonly', 'drive.file'].map(s => A + s),
  extra: { access_type: 'offline', prompt: 'consent' }, ready: r => !!(r.id && r.secret), form: r => ({ client_id: r.id, client_secret: r.secret }), over: ['invalid_grant'],
  allowed: to => ['gmail.googleapis.com', 'classroom.googleapis.com', 'www.googleapis.com'].includes(to.host),
  wrong: 'Google did not accept the client ID and secret. Copy them again.', partly: 'Some boxes were left unticked. Connect Google again and tick every box.',
  client({ id, secret }) {
    if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(id ?? '')) throw fail('That does not look like a client ID. It ends in .apps.googleusercontent.com');
    if (!/^[\w-]{10,200}$/.test(secret ?? '')) throw fail('That does not look like a client secret. Copy it again.');
    return { id, secret };
  },
};
// Microsoft gives apps on a computer no secret. Without a tenant, any Microsoft account may be used.
const MS = r => `https://login.microsoftonline.com/${r.tenant || 'common'}/oauth2/v2.0`;
const OUTLOOK = {
  key: 'outlook', name: 'Microsoft', button: 'Connect Outlook', auth: r => `${MS(r)}/authorize`, token: r => `${MS(r)}/token`,
  scopes: ['Mail.Read', 'Mail.Send'].map(s => G + s), also: ['offline_access'], extra: { response_mode: 'query', prompt: 'select_account' }, ready: r => !!r.id, form: r => ({ client_id: r.id }),
  over: ['invalid_grant', 'interaction_required', 'consent_required'],
  allowed: (to, method) => to.host === 'graph.microsoft.com' && (method === 'GET' ? /^\/v1\.0\/me\/(messages|mailFolders)\//.test(to.pathname) : method === 'POST' && to.pathname === '/v1.0/me/sendMail'),
  wrong: 'Microsoft did not accept this app. Check the two IDs, and that the address was added under Mobile and desktop applications, not Web.', partly: 'Microsoft did not allow both reading and sending. Ask your IT team to approve Mail.Read and Mail.Send.',
  client({ id, tenant }) {
    if (!ID.test(id ?? '')) throw fail('That does not look like an application ID. It has 36 letters, numbers and dashes.');
    if (tenant && !ID.test(tenant)) throw fail('That does not look like a directory ID. It has 36 letters, numbers and dashes.');
    return { id, tenant: tenant || null };
  },
};
const fail = (message, extra) => Object.assign(new Error(message), { shown: true, ...extra });
const random = () => randomBytes(32).toString('base64url');

export const google = o => keeper(GOOGLE, o), outlook = o => keeper(OUTLOOK, o);
function keeper(P, { load, save, fetch: get = fetch }) {
  const AGAIN = `${P.name} needs you to sign in again. On your computer, open Settings and choose ${P.button}.`, OFFLINE = `Could not reach ${P.name}. Check your internet connection.`, lost = { [P.key]: true };
  let r = null, pending = null, refreshing = null, fresh = false, notice = '';
  const record = async () => r ??= await load() ?? {};
  const keep = async change => { r = { ...await record(), ...change }; await save(r); };
  async function token(form) {
    const res = await get(P.token(r), { method: 'POST', body: new URLSearchParams({ ...P.form(r), ...form }), signal: AbortSignal.timeout(30_000) }).catch(() => { throw fail(OFFLINE); });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw fail(['invalid_client', 'unauthorized_client'].includes(j.error) ? P.wrong : `${P.name} sign-in failed (${j.error ?? res.status}).`, { code: j.error });
    return { access: j.access_token, until: Date.now() + (j.expires_in ?? 3600) * 1000, ...(j.refresh_token && { refresh: j.refresh_token }), scope: j.scope };
  }
  async function access(renew) {
    await record(); if (!r.refresh) throw fail(AGAIN, lost);
    if (!renew && r.access && Date.now() < r.until - 120_000) return r.access;
    await (refreshing ??= (async () => {
      try { const { scope: _, ...t } = await token({ grant_type: 'refresh_token', refresh_token: r.refresh }); await keep(t); }
      catch (e) { if (!P.over.includes(e.code)) throw e; await keep({ access: null, refresh: null }); throw fail(AGAIN, lost); }
    })().finally(() => { refreshing = null; }));
    return r.access;
  }
  return {
    waiting: () => !!pending && Date.now() - pending.at < 15 * 60_000,
    clear: () => { r = null; },
    async status() { await record(); const x = { ready: P.ready(r), linked: !!r.refresh, fresh, problem: notice }; fresh = false; notice = ''; return x; },
    client: async b => keep({ ...P.client(b), access: null, refresh: null }),
    async signIn(redirect) {
      await record(); if (!r.id) throw fail(`Add the ID from ${P.name} first.`);
      pending = { state: random(), verifier: random(), redirect, at: Date.now() };
      return `${P.auth(r)}?${new URLSearchParams({ client_id: r.id, redirect_uri: redirect, response_type: 'code', scope: [...P.scopes, ...P.also ?? []].join(' '), state: pending.state, ...P.extra,
        code_challenge_method: 'S256', code_challenge: createHash('sha256').update(pending.verifier).digest('base64url') })}`;
    },
    async callback(q) {
      const p = pending;
      try {
        if (!p || q.get('state') !== p.state) throw fail('That sign-in was out of date. Try again.');
        pending = null; if (q.get('error')) throw fail(`${P.name} was not connected, because it was not allowed.`);
        const { scope, ...t } = await token({ grant_type: 'authorization_code', code: q.get('code') ?? '', code_verifier: p.verifier, redirect_uri: p.redirect });
        const short = s => s.replace(G, '').toLowerCase(), given = (scope ?? '').split(' ').map(short); // Microsoft may leave out the start of each one
        if (!P.scopes.every(s => given.includes(short(s)))) throw fail(P.partly);
        if (!t.refresh) throw fail(`${P.name} sign-in did not finish. Try again.`);
        await keep(t); fresh = true;
      } catch (e) { notice = e.shown ? e.message : OFFLINE; }
    },
    async signOut() {
      await record();
      if (r.refresh && P.revoke) await get(P.revoke, { method: 'POST', body: new URLSearchParams({ token: r.refresh }), signal: AbortSignal.timeout(10_000) }).catch(() => {});
      await keep({ access: null, refresh: null });
    },
    /** Passes one request on to the addresses this app needs, and nowhere else. */
    async call({ url, method = 'GET', headers = {}, body }) {
      const to = new URL(url); if (to.protocol !== 'https:' || !P.allowed(to, method)) throw fail('That address is not allowed.');
      for (let again = false; ; again = true) {
        const type = headers['content-type'], prefer = headers.prefer;
        const res = await get(to.href, { method, headers: { ...(type && { 'content-type': type }), ...(prefer && { prefer }), authorization: `Bearer ${await access(again)}` }, body, redirect: 'error', signal: AbortSignal.timeout(60_000) }).catch(e => { throw e.shown ? e : fail(OFFLINE); });
        if (res.status === 401 && !again) continue;
        const text = await res.text(); if (!res.ok) throw fail(`${P.name} returned ${res.status}: ${text.slice(0, 200)}`);
        return { json: !!res.headers.get('content-type')?.includes('json'), text };
      }
    },
  };
}
