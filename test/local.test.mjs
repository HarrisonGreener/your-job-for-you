// Checks the part that runs on the computer, against stand-ins for OpenAI and Google.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pickModel } from '../local/chatgpt.mjs';
import { appServer } from '../local/server.mjs';

const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const b64 = x => Buffer.from(JSON.stringify(x)).toString('base64url');
const PLAN = 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct';
async function fakeOpenAI(t) {
  const f = { asked: [], tokens: [], scope: PLAN, sub: 'user-1', reply: null, expires: 3600, forge: false };
  const server = createServer(async (q, s) => {
    let body = ''; for await (const c of q) body += c;
    const json = (x, code = 200) => s.writeHead(code, { 'content-type': 'application/json' }).end(JSON.stringify(x)), form = Object.fromEntries(new URLSearchParams(body));
    if (q.url === '/.well-known/jwks.json') return json({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k' }] });
    if (q.url === '/.well-known/openid-configuration') return json({ revocation_endpoint: `${f.at}/revoke` });
    if (q.url === '/revoke') { f.revoked = form; return s.writeHead(200).end(); }
    if (q.url === '/api/accounts/oauth/token') {
      f.tokens.push(form); if (f.refuseRefresh && form.grant_type === 'refresh_token') return json({ error: 'invalid_grant' }, 400);
      if (form.grant_type === 'authorization_code') assert.equal(createHash('sha256').update(form.code_verifier).digest('base64url'), f.challenge);
      const head = `${b64({ alg: 'RS256', kid: 'k' })}.${b64({ iss: f.at, aud: form.client_id, exp: Date.now() / 1000 + 60, nonce: f.forge ? 'x' : f.nonce, sub: f.sub, email: 'head@example.com' })}`;
      return json({ access_token: `access-${f.tokens.length}`, refresh_token: `refresh-${f.tokens.length}`, expires_in: f.expires, scope: f.scope, id_token: `${head}.${sign('RSA-SHA256', Buffer.from(head), privateKey).toString('base64url')}` });
    }
    if (q.url === '/v1/models') return json({ models: [{ slug: 'gpt-9-astra', display_name: 'Astra', visibility: 'list' }, { slug: 'gpt-9-sol', display_name: 'Sol', visibility: 'list' }, { slug: 'gpt-9-luna', display_name: 'Luna', visibility: 'list' }, { slug: 'x-mini', visibility: 'hide' }] });
    f.asked.push({ auth: q.headers.authorization, ...JSON.parse(body) });
    if (f.reply) return f.reply(s, json);
    s.writeHead(200, { 'content-type': 'text/event-stream' });
    s.write('event: a\ndata: {"type":"response.output_text.delta","delta":"{\\"a\\":\\"\u00e9"}\n\nda'); s.write('ta: {"type":"response.output_text.delta","delta":"\\"}"}\r\n\r\n');
    s.end('data: {"type":"response.completed","response":{"output":[],"usage":{"input_tokens":5,"output_tokens":2}}}\n\n');
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r)); f.at = `http://127.0.0.1:${server.address().port}`;
  t.after(() => { server.closeAllConnections(); server.close(); }); return f;
}
async function run(t, extra) {
  const openai = await fakeOpenAI(t), dir = mkdtempSync(join(tmpdir(), 'yjfy-'));
  const app = appServer({ root: join(import.meta.dirname, '..'), dir, version: '1', openai: { auth: openai.at, api: `${openai.at}/v1`, retryMs: 1 }, address: async () => '127.0.0.1', ...extra });
  const port = await app.listen(0); t.after(() => app.close());
  const make = (base, key) => async (path, body, { method = body === undefined ? 'GET' : 'POST', lease } = {}) => { const r = await fetch(`${base}/local/${path}`, { method, headers: { 'x-your-job': key, ...(lease && { 'x-lease': lease }) }, body: body === undefined ? undefined : JSON.stringify(body) }); return { code: r.status, ...await r.json() }; };
  const at = `http://127.0.0.1:${port}`, local = make(at, '1');
  /** Goes through sign-in the way a browser would. */
  const signIn = async (body = {}, answer) => {
    const u = new URL((await local('signin', body)).url), p = Object.fromEntries(u.searchParams); openai.nonce = p.nonce; openai.challenge = p.code_challenge;
    await fetch(`${p.redirect_uri}?${new URLSearchParams(answer?.(p) ?? { code: 'c', state: p.state, ...(p.client_id === 'dynamic_agent_client' && { client_id: 'oaiapp_1' }) })}`, { redirect: 'manual' }); return p;
  };
  return { openai, dir, port, at, local, signIn, make };
}
async function open(base, key, lease) {
  const r = await fetch(`${base}/local/open${lease ? `?lease=${lease}` : ''}`, { headers: { 'x-your-job': key } }); if (!r.ok) return { code: r.status };
  const reader = r.body.pipeThrough(new TextDecoderStream()).getReader(), read = async () => (await reader.read()).value?.trim();
  return { code: 200, lease: await read(), read, close: () => reader.cancel() };
}

test('signing in registers once, checks who it is, and keeps the sign-in out of the page', async t => {
  const { openai, local, signIn, dir, port } = await run(t);
  assert.equal((await local('status')).signedIn, false);
  const p = await signIn();
  assert.equal(p.client_id, 'dynamic_agent_client'); assert.equal(p.agent_name_hint, 'Your Job For You'); assert.match(p.ext_agent_host_id, /^urn:uuid:/); assert.equal(p.redirect_uri, `http://127.0.0.1:${port}/auth/callback`); assert.equal(p.scope, PLAN); assert.equal(p.resource, 'https://api.openai.com/v1');
  assert.equal(openai.tokens[0].client_id, 'oaiapp_1');
  const s = await local('status'); assert.ok(s.signedIn && s.fresh); assert.equal(s.model.id, 'gpt-9-luna'); assert.deepEqual(s.models.map(m => m.id), ['gpt-9-sol', 'gpt-9-luna']);
  assert.ok(!JSON.stringify(s).match(/access-|refresh-|id_token/)); assert.match(readFileSync(join(dir, 'chatgpt.json'), 'utf8'), /refresh-1/); assert.equal((await local('status')).fresh, false);
  assert.ok((await local('signout', {})).told); assert.equal(openai.revoked.token, 'refresh-1'); assert.equal((await local('status')).signedIn, false);
  const again = await signIn(); assert.equal(again.client_id, 'oaiapp_1'); assert.equal(again.ext_agent_host_id, p.ext_agent_host_id); assert.equal(again.agent_name_hint, undefined); assert.ok((await local('status')).signedIn);
  openai.sub = 'someone-else'; await signIn(); assert.match((await local('status')).problem, /different ChatGPT account/);
});
test('bad sign-ins are refused', async t => {
  const { openai, local, signIn } = await run(t), problem = async () => { const s = await local('status'); assert.equal(s.signedIn, false); return s.problem; };
  await signIn({}, () => ({ code: 'c', state: 'wrong', client_id: 'oaiapp_1' })); assert.match(await problem(), /out of date/); assert.equal(openai.tokens.length, 0);
  await signIn({}, p => ({ error: 'access_denied', state: p.state })); assert.match(await problem(), /not allowed/);
  openai.forge = true; await signIn(); assert.match(await problem(), /could not be checked/); openai.forge = false;
  openai.scope = 'openid email'; await signIn(); assert.match(await problem(), /may not use your ChatGPT plan/);
  openai.scope = PLAN; assert.equal((await signIn()).prompt, 'consent'); assert.ok((await local('status')).signedIn);
});
test('questions follow OpenAI\u2019s rules for plans, and tokens renew one at a time', async t => {
  const { openai, local, signIn } = await run(t); openai.expires = 10; await signIn();
  const q = { system: 's', input: 'i', schema: { type: 'object' } }, [a] = await Promise.all([local('ask', q), local('ask', q)]);
  assert.equal(a.text, '{"a":"\u00e9"}'); assert.deepEqual(a.usage, { input: 5, output: 2 });
  const sent = openai.asked[0]; assert.equal(sent.store, false); assert.equal(sent.stream, true); assert.deepEqual(sent.input, [{ role: 'user', content: 'i' }]); assert.equal(sent.model, 'gpt-9-luna'); assert.equal(sent.text.format.strict, true);
  const used = openai.tokens.filter(x => x.grant_type === 'refresh_token').map(x => x.refresh_token); assert.equal(new Set(used).size, used.length, 'no refresh token is used twice');
  openai.refuseRefresh = true; assert.ok((await local('ask', q)).signIn); assert.equal((await local('status')).signedIn, false);
});
test('refusals are explained', async t => {
  const { openai, local, signIn } = await run(t); await signIn(); const q = { system: 's', input: 'i', schema: {} };
  const stream = e => s => s.writeHead(200).end(`data: ${JSON.stringify(e)}\n\n`);
  openai.reply = stream({ type: 'response.failed', response: { error: { code: 'subscription_sharing_usage_limit_exceeded' } } }); let r = await local('ask', q); assert.ok(r.quota && r.limit); assert.equal(openai.asked.length, 1);
  openai.reply = stream({ type: 'response.output_text.delta', delta: 'half' }); r = await local('ask', q); assert.match(r.error, /cut off/); assert.equal(openai.asked.length, 4, 'tried three times');
  openai.reply = (s, json) => json({ error: { code: 'subscription_sharing_user_not_eligible' } }, 403); assert.match((await local('ask', q)).error, /can\u2019t be used here/);
  openai.reply = (s, json) => json({ detail: 'nope' }, 503); assert.ok((await local('ask', q)).quota);
});
test('the lightest model is chosen, and never Astra', () => {
  const m = (...ids) => ids.map(id => ({ id })); assert.equal(pickModel(m('a-astra')), undefined); assert.equal(pickModel(m('a-sol', 'a-mini')).id, 'a-mini'); assert.equal(pickModel(m('a-sol', 'a-luna'), 'a-sol').id, 'a-sol'); assert.equal(pickModel(m('a-luna', 'a-astra'), 'a-astra').id, 'a-luna');
});
test('other websites and odd paths get nothing', async t => {
  const { at, port } = await run(t), get = (path, headers = {}) => new Promise(ok => request({ port, path, headers }, r => { r.resume(); ok(r.statusCode); }).end());
  assert.equal(await get('/'), 200); assert.equal(await get('/js/ui.js'), 200); assert.equal(await get('/sample/Assessment%20policy.txt'), 200);
  assert.equal(await get('/', { host: 'evil.example' }), 403); assert.equal(await get('/local/status'), 403);
  for (const p of ['/package.json', '/local/server.mjs', '/js/../package.json', '/js/%2e%2e/app.mjs', '/js/..%5capp.mjs', '/.git/config']) assert.notEqual(await get(p), 200, p);
  assert.equal((await fetch(`${at}/local/status`, { method: 'OPTIONS', headers: { origin: 'https://evil.example' } })).headers.get('access-control-allow-origin'), null);
});
test('only the newest screen can save or send', async t => {
  const { at, local, dir } = await run(t), one = await open(at, '1');
  assert.equal((await local('store/real', { a: 1 }, { method: 'PUT', lease: one.lease })).code, 200); assert.equal((await local('store/real')).a, 1);
  const taking = open(at, '1'); assert.equal(await one.read(), 'leave'); assert.equal((await local('store/real', { a: 2 }, { method: 'PUT', lease: one.lease })).code, 200, 'the old screen may still save as it leaves'); one.close();
  const two = await taking; assert.equal((await local('store/real', { a: 3 }, { method: 'PUT', lease: one.lease })).code, 409); assert.equal((await local('google/call', {}, { lease: one.lease })).code, 409);
  assert.equal((await local('free')).free, false); assert.equal((await open(at, '1', one.lease)).code, 410);
  two.close(); await new Promise(r => setTimeout(r, 50)); assert.equal((await local('free')).free, true); const same = await open(at, '1', two.lease); assert.equal(same.lease, two.lease); same.close();
  assert.equal((await local('store/real')).a, 2); assert.ok(!existsSync(join(dir, 'real.json.new')));
});
test('a phone gets in only with its key, only when allowed, and can\u2019t change sign-ins', async t => {
  const { local, make } = await run(t); assert.equal((await local('status')).phone.on, false);
  const { url } = await local('phone', { on: true }), u = new URL(url), key = u.searchParams.get('k'), phone = make(u.origin, key); assert.ok(key.length >= 22);
  assert.equal((await fetch(url)).status, 200); assert.equal((await phone('status')).code, 200); assert.equal((await make(u.origin, '1')('status')).code, 403); assert.equal((await make(u.origin, 'x'.repeat(22))('store/real')).code, 403);
  for (const p of ['signin', 'signout', 'wipe', 'quit', 'phone', 'google/client', 'google/signin', 'google/signout', 'startup']) assert.equal((await phone(p, {})).code, 404, p);
  assert.equal((await fetch(`${u.origin}/auth/callback?state=x`)).status, 404);
  await local('phone', { on: false }); await assert.rejects(fetch(url)); assert.notEqual(new URL((await local('phone', { on: true })).url).searchParams.get('k'), key);
});
test('Google is linked once, and only Google\u2019s addresses can be called', async t => {
  const seen = [], scopes = []; let refuse = false;
  const get = async (u, o = {}) => { u = String(u); seen.push([u, o]); if (u.endsWith('/token')) return refuse ? Response.json({ error: 'invalid_grant' }, { status: 400 }) : Response.json({ access_token: 'ga', refresh_token: 'gr', expires_in: refuse === null ? 1 : 3600, scope: scopes.join(' ') }); return Response.json({ ok: 1 }); };
  const { local, at } = await run(t, { googleAt: { fetch: get } });
  assert.match((await local('google/client', { id: 'x', secret: 'y' })).error, /client ID/); await local('google/client', { id: '1-a.apps.googleusercontent.com', secret: 'GOCSPX-abcdefgh' });
  const go = async () => { const p = Object.fromEntries(new URL((await local('google/signin', {})).url).searchParams); await fetch(`${p.redirect_uri}?code=c&state=${p.state}`, { redirect: 'manual' }); return p; };
  await go(); assert.match((await local('status')).google.problem, /unticked/);
  const p = await go(); scopes.push(...p.scope.split(' ')); await go(); const s = await local('status'); assert.ok(s.google.linked && s.google.fresh); assert.ok(!JSON.stringify(s).includes('GOCSPX'));
  const { lease } = await open(at, '1'), call = b => local('google/call', b, { lease });
  assert.equal(JSON.parse((await call({ url: 'https://gmail.googleapis.com/x' })).text).ok, 1); assert.equal(seen.at(-1)[1].headers.authorization, 'Bearer ga');
  const n = seen.length; for (const url of ['https://evil.example/', 'http://gmail.googleapis.com/', 'https://gmail.googleapis.com.evil.example/']) assert.match((await call({ url })).error, /not allowed/); assert.equal(seen.length, n);
  await local('wipe', {}); assert.equal((await local('status')).google.linked, false);
});
test('with no window open, emails are drafted but never sent, and a window takes over cleanly', async t => {
  const calls = []; let mail = 1;
  const b = x => Buffer.from(x).toString('base64url'), letter = id => ({ id, threadId: id, internalDate: String(Date.now()), labelIds: ['INBOX', 'UNREAD'], payload: { mimeType: 'text/plain', headers: [{ name: 'From', value: 'Pat Lee <pat@example.com>' }, { name: 'Subject', value: 'Question ' + id }, { name: 'Message-ID', value: '<' + id + '>' }], body: { data: b('When is the exam?') } } });
  const get = async (u, o = {}) => { u = String(u); calls.push([o.method ?? 'GET', u]);
    if (u.endsWith('/token')) return Response.json({ access_token: 'ga', refresh_token: 'gr', expires_in: 3600, scope: 'x' });
    if (/messages\/\w+/.test(u)) return Response.json(letter(u.match(/messages\/(\w+)/)[1])); if (/messages\?/.test(u)) return Response.json({ messages: Array.from({ length: mail }, (_, i) => ({ id: 'm' + i })) }); return Response.json({}); };
  const quiet = { can: true, on: async () => { calls.push(['login on', '']); }, off: async () => { calls.push(['login off', '']); } };
  const { openai, local, signIn, at } = await run(t, { googleAt: { fetch: get }, login: quiet, idle: 40, every: 60 });
  await signIn(); const wait = async (f, what) => { for (let i = 0; i < 100; i++) { if (await f()) return; await new Promise(r => setTimeout(r, 50)); } assert.fail(what); };
  const draft = { category: 'x', urgent: false, summary: 's', reply: 'I will find out.', welfare_concern: '', actions: [], sources: [], unsupported: [] };
  let hold = 0; openai.reply = async (s, json) => { const text = JSON.stringify(openai.asked.at(-1).text.format.schema.required.includes('corrected_text') ? { problems: [], corrected_text: '' } : draft); await new Promise(r => setTimeout(r, hold)); s.writeHead(200, { 'content-type': 'text/event-stream' }); s.end(`data: ${JSON.stringify({ type: 'response.output_text.delta', delta: text })}\n\ndata: {"type":"response.completed","response":{"usage":{"input_tokens":1,"output_tokens":1}}}\n\n`); };
  // A school that is already set up and linked
  const first = await open(at, '1'); await local('store/device', { mode: 'real' }, { method: 'PUT', lease: first.lease });
  await local('store/real', { inputs: [{ id: 1, input: 'email', key: 'k1', from_name: 'Pat', from_email: 'pat@example.com', subject: 'Exam', body: 'When is the exam?', kind: 'parent' }], seq: 1 }, { method: 'PUT', lease: first.lease }); first.close();
  await new Promise(r => setTimeout(r, 300)); assert.equal(openai.asked.length, 0, 'does nothing until it is switched on');
  await local('startup', { on: true }); assert.ok(calls.some(c => c[0] === 'login on')); assert.deepEqual((await local('status')).startup, { can: true, on: true, chosen: true });
  const drafts = async () => (await local('store/real')).items?.filter(i => i.agent === 'inbox') ?? [];
  await wait(async () => (await drafts()).length === 1, 'an email is drafted with no window'); assert.equal((await drafts())[0].status, 'pending'); assert.ok(!calls.some(c => /send/.test(c[1])));
  assert.equal((await local('free')).free, true, 'a window may take over');
  const two = await open(at, '1'); assert.equal(two.code, 200); const saved = await local('store/real'); assert.equal((await local('store/real', saved, { method: 'PUT', lease: two.lease })).code, 200);
  // A window opens while a reply is being written: the email is drafted once, by whichever comes next.
  saved.inputs.push({ ...saved.inputs[0], id: 900, key: 'k2', subject: 'Second' }); saved.agents.inbox.last_slot = null; saved.seq = 900; await local('store/real', saved, { method: 'PUT', lease: two.lease }); hold = 700; const n = openai.asked.length; two.close();
  await wait(() => openai.asked.length > n, 'starts the second'); const three = await open(at, '1'); await new Promise(r => setTimeout(r, 1600));
  assert.equal((await drafts()).length, 1); assert.equal((await local('store/real')).agents.inbox.last_slot, null); hold = 0; three.close();
  await wait(async () => (await drafts()).length === 2, 'and it is done afterwards'); await new Promise(r => setTimeout(r, 200)); assert.equal((await drafts()).length, 2);
  await local('startup', { on: false }); assert.ok(calls.some(c => c[0] === 'login off')); assert.equal((await local('status')).startup.on, false);
});
test('starting with the computer is set up for each system, and can be undone', async () => {
  const { startup } = await import('../local/startup.mjs'), ran = [], home = mkdtempSync(join(tmpdir(), 'yjsu-'));
  const win = startup({ can: true, platform: 'win32', exe: 'C:\\My Apps\\Job.exe', run: async (f, a) => { ran.push([f, ...a]); } }); await win.on(); await win.off();
  assert.deepEqual(ran[0].slice(0, 2), ['reg', 'add']); assert.ok(ran[0].includes('"C:\\My Apps\\Job.exe" --background')); assert.equal(ran[1][1], 'delete');
  const mac = startup({ can: true, platform: 'darwin', exe: '/Applications/A & B.app/app', home }), file = join(home, 'Library/LaunchAgents/io.github.harrisongreener.your-job-for-you.plist');
  await mac.on(); assert.match(readFileSync(file, 'utf8'), /A &amp; B\.app\/app<\/string><string>--background/); await mac.off(); assert.ok(!existsSync(file));
  await assert.rejects(startup({ can: true, platform: 'darwin', exe: '/private/AppTranslocation/x', home }).on(), /Applications/); assert.equal(startup().can, false);
});
test('Outlook is linked without a secret, keeps its newest sign-in, and can only read mail or send', async t => {
  const seen = []; let scope = 'Mail.Read', n = 0, refuse = null;
  const get = async (u, o = {}) => { u = String(u); seen.push([u, o]); if (u.endsWith('/token')) return refuse ? Response.json({ error: refuse }, { status: 400 }) : Response.json({ access_token: 'a' + ++n, refresh_token: 'r' + n, expires_in: 1, scope }); if (u.endsWith('/sendMail')) return new Response(null, { status: 202 }); return Response.json({ ok: 1 }); };
  const { local, at } = await run(t, { outlookAt: { fetch: get } }), id = '11111111-2222-3333-4444-555555555555', tenant = '99999999-2222-3333-4444-555555555555', st = async () => (await local('status')).outlook;
  assert.match((await local('outlook/client', { id: 'x' })).error, /application ID/); assert.match((await local('outlook/client', { id, tenant: '../evil' })).error, /directory ID/); await local('outlook/client', { id, tenant });
  const go = async () => { const u = new URL((await local('outlook/signin', {})).url), p = Object.fromEntries(u.searchParams); assert.equal(u.origin + u.pathname, `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/authorize`); assert.match(p.redirect_uri, /^http:\/\/localhost:\d+\/outlook\/callback$/); await fetch(`${p.redirect_uri.replace('localhost', '127.0.0.1')}?code=c&state=${p.state}`, { redirect: 'manual' }); return p; };
  const p = await go(); assert.match((await st()).problem, /approve Mail.Read and Mail.Send/); assert.match(p.scope, /offline_access/); assert.ok(!/ReadWrite/.test(p.scope)); assert.equal(p.code_challenge_method, 'S256');
  scope = 'https://graph.microsoft.com/Mail.Read https://graph.microsoft.com/Mail.Send'; await go(); const s = await st(); assert.ok(s.linked && s.fresh); assert.ok(!seen.some(([, o]) => /client_secret/.test(String(o.body))));
  const { lease } = await open(at, '1'), call = b => local('outlook/call', b, { lease }), G = 'https://graph.microsoft.com/v1.0/me';
  assert.equal(JSON.parse((await call({ url: G + '/mailFolders/inbox/messages?x=1', headers: { prefer: 'p' } })).text).ok, 1); assert.equal(seen.at(-1)[1].headers.prefer, 'p'); assert.match(seen.at(-1)[1].headers.authorization, /^Bearer a/);
  await call({ url: G + '/messages/1' }); assert.equal(new URLSearchParams(seen.at(-2)[1].body).get('refresh_token'), 'r3', 'uses the newest one');
  assert.equal((await call({ url: G + '/sendMail', method: 'POST', body: 'x' })).code, 200); assert.equal((await local('outlook/call', { url: G + '/messages/1' })).code, 409);
  for (const b of [{ url: 'https://evil.example/' }, { url: G + '/messages/1', method: 'DELETE' }, { url: G + '/messages/1', method: 'PATCH' }, { url: G + '/drive/root' }, { url: 'https://graph.microsoft.com/v1.0/users/x/messages/1' }, { url: G + '/messages/../../users/x' }]) assert.match((await call(b)).error ?? '', /not allowed/, JSON.stringify(b));
  refuse = 'interaction_required'; const e = await call({ url: G + '/messages/1' }); assert.match(e.error, /sign in again/); assert.equal((await st()).linked, false);
  refuse = null; await go(); await local('wipe', {}); assert.deepEqual([(await st()).linked, (await st()).ready], [false, false]);
});
