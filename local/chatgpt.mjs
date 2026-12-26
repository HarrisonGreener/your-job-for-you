// Signs in with ChatGPT and sends work to the models in the user's plan.
// Follows https://developers.openai.com/siwc/token-sharing-open-source. Sign-ins stay in this process and its private file.
import { createHash, createPublicKey, randomBytes, randomUUID, verify } from 'node:crypto';

const NAME = 'Your Job For You', PLAN = 'chatgpt.tokens.use.direct', RESOURCE = 'https://api.openai.com/v1';
const SCOPE = `openid profile email offline_access resource.invoke ${PLAN}`;
const random = () => randomBytes(32).toString('base64url'), wait = ms => new Promise(r => setTimeout(r, ms));
const fail = (message, extra) => Object.assign(new Error(message), { shown: true, ...extra });
const AGAIN = 'ChatGPT needs you to sign in again. Open Settings and choose Continue with ChatGPT.';
const LIMIT = 'Your ChatGPT plan, or its limit for this app, has been used up for now. The rest will be tried again later.';
const GONE = /^(invalid_grant|invalid_refresh_token|token_expired|refresh_token_(expired|invalidated|reused))$/;

/** Prefers the small, light models. Never picks Astra or Pro, which are far more than this job needs. */
export function pickModel(models, wanted) {
  const ok = models.filter(m => !/astra|\bpro\b/i.test(m.id));
  return ok.find(m => m.id === wanted) ?? [/luna/i, /mini|nano/i, /terra/i].map(r => ok.find(m => r.test(m.id))).find(Boolean) ?? ok.at(-1);
}

/** Reads the event stream until OpenAI says the answer is complete. */
async function readAnswer(body) {
  const decoder = new TextDecoder(); let buffer = '', deltas = '', done = null;
  const event = block => {
    const data = block.split('\n').filter(l => l.startsWith('data:')).map(l => l.slice(5).trim()).join('\n');
    if (!data || data === '[DONE]') return;
    const e = JSON.parse(data);
    if (e.type === 'response.output_text.delta') deltas += e.delta;
    else if (e.type === 'response.completed') done = e.response ?? {};
    else if (e.type === 'response.incomplete') throw fail('ChatGPT returned an answer that was cut short.');
    else if (e.type === 'response.failed' || e.type === 'error') throw refusal(0, e.response?.error ?? e.error ?? e);
  };
  for await (const chunk of body) {
    buffer += decoder.decode(chunk, { stream: true }).replaceAll('\r', '');
    for (let n; (n = buffer.indexOf('\n\n')) >= 0; buffer = buffer.slice(n + 2)) event(buffer.slice(0, n));
  }
  if (buffer.trim()) event(buffer);
  if (!done) throw fail('The connection to ChatGPT was cut off. Try again.', { retry: true });
  const text = deltas || (done.output ?? []).flatMap(o => o.content ?? []).filter(c => c.type === 'output_text').map(c => c.text).join('');
  if (!text) throw fail('ChatGPT returned an empty answer.');
  return { text, usage: { input: done.usage?.input_tokens ?? 0, output: done.usage?.output_tokens ?? 0 } };
}
function refusal(status, error) {
  const code = error?.code ?? '';
  if (code === 'subscription_sharing_usage_limit_exceeded') return fail(LIMIT, { quota: true, limit: true });
  if (code === 'subscription_sharing_user_not_eligible') return fail('This ChatGPT account can\u2019t be used here. It needs a Go, Plus, Pro or Business plan, and a school or work account may block it.');
  if (status === 401) return fail(AGAIN, { signIn: true });
  if (status === 429) return fail('ChatGPT is busy. The rest will be tried again later.', { quota: true, retry: true });
  if (status >= 500 || /unavailable|server_error|overloaded/.test(code)) return fail('ChatGPT is not available right now. The rest will be tried again later.', { quota: true, retry: true });
  return fail(`ChatGPT refused the request (${[status || '', code].filter(Boolean).join(' ') || 'no reason given'}). ${String(error?.message ?? '').slice(0, 200)}`.trim());
}

/** `load` and `save` keep one small record: this computer's ID, the registration and the sign-in. */
export function chatgpt({ load, save, auth = 'https://auth.openai.com', api = RESOURCE, retryMs = 3000 }) {
  let r = null, pending = null, refreshing = null, models = null, fresh = false, notice = '';
  const record = async () => r ??= await load() ?? {};
  const keep = async change => { r = { ...await record(), ...change }; await save(r); };
  const ready = () => !!(r?.refresh && r.scopes?.includes(PLAN));
  const forget = () => keep({ access: null, refresh: null, id_token: null, scopes: null });

  async function token(form) {
    const res = await fetch(`${auth}/api/accounts/oauth/token`, { method: 'POST', body: new URLSearchParams({ ...form, resource: RESOURCE }), signal: AbortSignal.timeout(30_000) });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) { const code = typeof j.error === 'string' ? j.error : j.error?.code; throw fail(`ChatGPT sign-in failed (${code ?? res.status}).`, { code }); }
    return j;
  }
  const tokens = j => ({ access: j.access_token, until: Date.now() + (j.expires_in ?? 3600) * 1000, ...(j.refresh_token && { refresh: j.refresh_token }), ...(j.id_token && { id_token: j.id_token }), ...(j.scope && { scopes: j.scope.split(' ') }) });

  /** Checks that the identity really came from OpenAI, for this app and this attempt. */
  async function identity(jwt, client, nonce) {
    const [head, body, sig] = String(jwt).split('.'), part = s => JSON.parse(Buffer.from(s, 'base64url'));
    const { kid, alg } = part(head), claims = part(body);
    const { keys } = await (await fetch(`${auth}/.well-known/jwks.json`, { signal: AbortSignal.timeout(30_000) })).json();
    const jwk = keys.find(k => k.kid === kid);
    const good = alg === 'RS256' && jwk && verify('RSA-SHA256', Buffer.from(`${head}.${body}`), createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(sig, 'base64url'));
    if (!good || claims.iss !== auth || ![claims.aud].flat().includes(client) || claims.exp * 1000 < Date.now() || claims.nonce !== nonce || !claims.sub) throw fail('The sign-in could not be checked, so it was not used. Try again.');
    return claims;
  }
  /** A working access token. Refreshes take turns, because each one replaces the last. */
  async function access(renew) {
    await record();
    if (!ready()) throw fail(AGAIN, { signIn: true });
    if (!renew && r.access && Date.now() < r.until - 300_000) return r.access;
    await (refreshing ??= (async () => {
      try { await keep(tokens(await token({ grant_type: 'refresh_token', client_id: r.client, refresh_token: r.refresh }))); }
      catch (e) {
        if (GONE.test(e.code)) { await forget(); throw fail(AGAIN, { signIn: true }); }
        throw e.shown ? e : fail('Could not reach ChatGPT. Check your internet connection.', { quota: true });
      }
    })().finally(() => { refreshing = null; }));
    return r.access;
  }
  async function send(path, options) {
    for (let again = false; ; again = true) {
      const res = await fetch(`${api}${path}`, { ...options, headers: { ...options?.headers, authorization: `Bearer ${await access(again)}` }, signal: AbortSignal.timeout(180_000) })
        .catch(e => { throw e.shown ? e : fail(e.name === 'TimeoutError' ? 'ChatGPT took too long to answer.' : 'Could not reach ChatGPT. Check your internet connection.', { quota: true }); });
      if (res.ok) return res;
      const text = await res.text(); let j; try { j = JSON.parse(text); } catch { /* not JSON */ }
      if (res.status === 401 && !again) continue; // the token may have just expired
      throw refusal(res.status, j?.error ?? { message: j?.detail ?? text });
    }
  }
  async function list() {
    if (models) return models;
    const j = await (await send('/models')).json();
    const found = (j.models ?? []).filter(m => m.visibility === 'list').map(m => ({ id: m.slug, name: m.display_name ?? m.slug }));
    if (!pickModel(found)) throw fail('Your ChatGPT plan did not offer a model this app can use.');
    return models = found;
  }

  return {
    /** Whether sign-in is part-way through in the browser. */
    waiting: () => !!pending && Date.now() - pending.at < 15 * 60_000,
    clear: () => { r = models = null; },
    async status() {
      await record(); let problem = notice; notice = '';
      if (ready()) await list().catch(e => { problem ||= e.message; });
      const now = fresh; fresh = false;
      return { signedIn: ready(), email: r.email ?? '', model: ready() && models ? pickModel(models, r.model) : null, models: (models ?? []).filter(m => pickModel([m])), fresh: now && ready(), problem };
    },
    async signIn(redirect, { other = false } = {}) {
      const { client, email, id_token, scopes } = await record(), known = !other && client;
      if (!r.host) await keep({ host: `urn:uuid:${randomUUID()}` });
      pending = { state: random(), nonce: random(), verifier: random(), redirect, client: known || null, sub: known ? r.sub : null, at: Date.now() };
      return `${auth}/api/accounts/authorize?${new URLSearchParams({
        ...(known ? { client_id: client, ...(id_token && { id_token_hint: id_token }), ...(email && { login_hint: email }), ...(scopes && !scopes.includes(PLAN) && { prompt: 'consent' }) } : { client_id: 'dynamic_agent_client', agent_name_hint: NAME }),
        ext_agent_host_id: r.host, response_type: 'code', redirect_uri: redirect, scope: SCOPE, resource: RESOURCE, state: pending.state, nonce: pending.nonce,
        code_challenge_method: 'S256', code_challenge: createHash('sha256').update(pending.verifier).digest('base64url'),
      })}`;
    },
    /** Handles the return from OpenAI's page. Problems are shown in the app. */
    async callback(q) {
      const p = pending;
      try {
        if (!p || q.get('state') !== p.state) throw fail('That sign-in was out of date. Try again.');
        pending = null;
        if (q.get('error')) throw fail(q.get('error') === 'access_denied' ? 'ChatGPT was not connected, because it was not allowed.' : `ChatGPT sign-in failed (${q.get('error').slice(0, 60)}).`);
        const given = q.get('client_id'), client = p.client ?? given;
        if (!client || client === 'dynamic_agent_client' || (p.client && given && given !== p.client)) throw fail('ChatGPT sign-in did not finish. Try again.');
        const j = await token({ grant_type: 'authorization_code', client_id: client, code: q.get('code') ?? '', code_verifier: p.verifier, redirect_uri: p.redirect });
        const who = await identity(j.id_token, client, p.nonce);
        if (p.sub && who.sub !== p.sub) throw fail('That is a different ChatGPT account. Choose Use a different account instead.');
        await keep({ client, sub: who.sub, email: who.email ?? '', refresh: null, scopes: [], ...tokens(j) }); models = null;
        if (ready()) fresh = true; else notice = 'You are signed in, but the app may not use your ChatGPT plan yet. Choose Continue with ChatGPT again and allow it.';
      } catch (e) { notice = e.shown ? e.message : 'Could not reach ChatGPT. Check your internet connection.'; }
    },
    /** Returns false if OpenAI could not be told, so the user can remove the app in ChatGPT's settings. */
    async signOut() {
      await record(); let told = !r.refresh;
      for (let n = 0; !told && n < 2; n++) try {
        const { revocation_endpoint: url } = await (await fetch(`${auth}/.well-known/openid-configuration`, { signal: AbortSignal.timeout(10_000) })).json();
        told = (await fetch(url, { method: 'POST', body: new URLSearchParams({ token: r.refresh, token_type_hint: 'refresh_token', client_id: r.client }), signal: AbortSignal.timeout(10_000) })).ok;
      } catch { await wait(retryMs / 3); }
      models = null; await forget(); return told;
    },
    async choose(id) { if (!pickModel((await list()).filter(m => m.id === id))) throw fail('That model is not available.'); await keep({ model: id }); },
    /** One structured answer. The model gets no tools: it can only return text for review. */
    async ask({ system, input, schema }) {
      const model = pickModel(await list(), r.model).id;
      for (let n = 0; ; n++) try {
        const res = await send('/responses', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({
          model, instructions: system, input: [{ role: 'user', content: input }], store: false, stream: true,
          text: { format: { type: 'json_schema', name: 'draft', strict: true, schema } } }) });
        return { model, ...await readAnswer(res.body) };
      } catch (e) {
        if (e.retry && n < 2) { await wait(retryMs * 3 ** n); continue; }
        throw e.shown ? e : fail('The connection to ChatGPT was cut off. Try again.', { quota: true });
      }
    },
  };
}
