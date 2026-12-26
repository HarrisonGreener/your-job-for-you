// The part that runs on the computer. It shows the app's pages, keeps its files and talks to ChatGPT.
// It only answers this computer, unless the user turns on phone access. A phone then needs the secret key in its link.
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createSocket } from 'node:dgram';
import { createServer } from 'node:http';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { extname, join, normalize } from 'node:path';
import { chatgpt } from './chatgpt.mjs';
import { background } from './background.mjs';
import { google, outlook } from './google.mjs';
import { startup } from './startup.mjs';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.csv': 'text/csv', '.json': 'application/json', '.txt': 'text/plain' };
const PUBLIC = /^(index\.html|check\.html|app\.css|(js|icons|instructions|sample)\/[\w .-]+)$/;
const KEYS = ['device', 'sample', 'real'], MAX = 200e6;

export const dataFolder = () => process.env.YOUR_JOB_DATA || join(process.platform === 'win32' ? process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local')
  : process.platform === 'darwin' ? join(homedir(), 'Library', 'Application Support') : process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share'), 'Your Job For You');

/** Small files, each replaced in one step so a crash can't leave half of one. */
export function files(dir) {
  const at = name => join(dir, `${name}.json`); let turn = Promise.resolve();
  const inTurn = f => turn = turn.catch(() => {}).then(f);
  return {
    async read(name) { await turn.catch(() => {}); try { return await readFile(at(name), 'utf8'); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } },
    write: (name, text) => inTurn(async () => {
      await mkdir(dir, { recursive: true, mode: 0o700 }); await writeFile(`${at(name)}.new`, text, { mode: 0o600 });
      for (let n = 0; ; n++) try { return await rename(`${at(name)}.new`, at(name)); } catch (e) { if (n > 8) throw e; await new Promise(r => setTimeout(r, 60)); } // antivirus can hold a file briefly
    }),
    remove: names => inTurn(async () => { for (const n of names) await rm(at(n), { force: true }); }),
  };
}

/** This computer's address on the Wi-Fi. Nothing is sent: it only asks which way out would be used. */
const wifi = () => new Promise(ok => { const s = createSocket('udp4'); const done = x => { try { s.close(); } catch { /* closed */ } ok(x); }; s.on('error', () => done(null)); s.connect(53, '192.0.2.1', () => done(s.address().address)); });
const PRIVATE = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;
const same = (a, b) => { a = Buffer.from(String(a)); b = Buffer.from(String(b)); return a.length === b.length && timingSafeEqual(a, b); };
const fail = message => Object.assign(new Error(message), { shown: true });

/** `root` holds the app's pages. `openai`, `googleAt` and `outlookAt` replace outside addresses in tests. */
export function appServer({ root, dir = dataFolder(), version = '', openai = {}, googleAt = {}, outlookAt = {}, address = wifi, quit = () => {}, login = startup(), idle = Number(process.env.YOUR_JOB_IDLE) || 120_000, every }) {
  const store = files(dir), record = name => ({ load: async () => JSON.parse(await store.read(name) ?? 'null'), save: x => store.write(name, JSON.stringify(x)) });
  const ai = chatgpt({ ...record('chatgpt'), ...openai }), goog = google({ ...record('google'), ...googleAt }), look = outlook({ ...record('outlook'), ...outlookAt });
  let seen = Date.now(), port;

  // One screen at a time. Each new one gets the next number, and saves from older ones are refused.
  let page = null, lease = 0, turn = Promise.resolve();
  const letGo = p => { if (page === p) { page = null; seen = Date.now(); } p.end(); p.gone(); };
  const open = (s, old) => turn = turn.catch(() => {}).then(async () => {
    if (old && (Number(old) !== lease || page)) { s.writeHead(410).end(); return; }
    if (page) { const p = page; p.write('leave\n'); await Promise.race([p.left, new Promise(r => setTimeout(r, 2500))]); letGo(p); }
    if (s.destroyed) return;
    if (!old) lease++;
    s.left = new Promise(r => { s.gone = r; }); s.pinged = Date.now(); page = s; s.on('close', () => letGo(s));
    s.writeHead(200, { 'content-type': 'text/plain', 'cache-control': 'no-store' }); s.write(`${lease}\n`);
  });

  // Starting with the computer. While it is on, the agents also work when no screen is open.
  let starts = null;
  const getStarts = async () => starts ??= await record('startup').load() ?? { on: false };
  /** A turn with no screen. It gives way as soon as one opens. */
  const claim = leave => new Promise((ok, no) => { turn = turn.catch(() => {}).then(() => {
    if (page) return ok(null);
    const p = { background: true, pinged: Infinity, write: () => { leave().finally(() => letGo(p)); }, end() {} };
    p.left = new Promise(r => { p.gone = r; }); page = p; ok({ id: ++lease, done: () => letGo(p) });
  }).catch(no); });
  const worker = background({ port: () => port, claim, every, ready: async () => (await getStarts()).on && JSON.parse(await store.read('device') ?? '{}')?.mode === 'real' && (await ai.status()).signedIn });

  // Phone access: a second door, on the Wi-Fi, that is shut unless the user opens it.
  let phone = null, door = null, at = null;
  const phoneState = () => ({ on: !!phone?.on, url: at && phone?.on ? `http://${at}/?k=${phone.key}` : null });
  const shut = () => { door?.closeAllConnections(); door?.close(); door = at = null; };
  async function watchPhone() {
    phone ??= await record('phone').load() ?? { on: false };
    const ip = phone.on ? await address() : null, want = ip && (PRIVATE.test(ip) || openai.auth) ? ip : null;
    if (want === (at?.split(':')[0] ?? null)) return;
    shut(); if (!want) return;
    const d = createServer(handler(true)); d.requestTimeout = 0;
    await new Promise(ok => { d.once('error', () => ok()); d.listen(openai.auth ? 0 : port, want, () => { door = d; at = `${want}:${d.address().port}`; ok(); }); });
  }

  const status = async () => ({ ...await ai.status(), google: await goog.status(), outlook: await look.status(), phone: phoneState(), startup: { can: login.can, on: (await getStarts()).on, chosen: 'at' in starts } });
  const back = (path, host = '127.0.0.1') => `http://${host}:${port}/${path}/callback`;
  const shared = {
    'GET status': status, 'GET free': () => ({ free: !page || !!page.background }), 'POST ping': () => { if (page) page.pinged = Date.now(); },
    'POST model': b => ai.choose(String(b.id)), 'POST ask': b => ai.ask(b), 'POST google/call': b => goog.call(b), 'POST outlook/call': b => look.call(b),
  };
  // Signing in, deleting and phone access can only be done at the computer.
  const here = {
    ...shared,
    'GET hello': () => ({ app: 'your-job-for-you', version }), 'POST quit': () => { setTimeout(quit, 100); },
    'POST signin': async b => ({ url: await ai.signIn(back('auth'), b) }), 'POST signout': async () => ({ told: await ai.signOut() }),
    'POST google/client': b => goog.client(b), 'POST google/signin': async () => ({ url: await goog.signIn(back('google')) }), 'POST google/signout': () => goog.signOut(),
    // Microsoft only lets the port change when the address says localhost.
    'POST outlook/client': b => look.client(b), 'POST outlook/signin': async () => ({ url: await look.signIn(back('outlook', 'localhost')) }), 'POST outlook/signout': () => look.signOut(),
    'POST phone': async b => {
      phone = { on: !!b.on, key: b.on ? randomBytes(16).toString('base64url') : null }; await record('phone').save(phone); shut(); await watchPhone();
      if (b.on && !at) { phone = { on: false }; await record('phone').save(phone); throw fail('This computer is not on a home or office Wi-Fi, so a phone can\u2019t reach it.'); }
      return phoneState();
    },
    'POST startup': async b => { if (!login.can) throw fail('Only the downloaded app can do this.'); await (b.on ? login.on() : login.off()); starts = { on: !!b.on, at: Date.now() }; await record('startup').save(starts); },
    'POST wipe': async () => { if (login.can) await login.off(); starts = null; const told = await ai.signOut(); await goog.signOut(); await look.signOut(); await store.remove([...KEYS, 'chatgpt', 'google', 'outlook', 'phone', 'startup']); ai.clear(); goog.clear(); look.clear(); phone = { on: false }; shut(); return { told }; },
  };
  const body = async q => { const parts = []; let size = 0; for await (const c of q) { if ((size += c.length) > MAX) throw fail('That is too big to save.'); parts.push(c); } return Buffer.concat(parts).toString(); };

  const handler = onPhone => async (q, s) => {
    seen = Date.now();
    const json = (code, x) => s.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(x ?? {}));
    try {
      s.setHeader('x-content-type-options', 'nosniff'); s.setHeader('x-frame-options', 'DENY'); s.setHeader('referrer-policy', 'no-referrer');
      if (!(onPhone ? [at] : [`localhost:${port}`, `127.0.0.1:${port}`]).includes(q.headers.host)) return s.writeHead(403).end();
      const url = new URL(q.url, 'http://localhost'), path = decodeURIComponent(url.pathname).slice(1);
      const who = !onPhone && q.method === 'GET' && { 'auth/callback': ai, 'google/callback': goog, 'outlook/callback': look }[path];
      if (who) { await who.callback(url.searchParams); return s.writeHead(302, { location: `http://localhost:${port}/#settings` }).end(); }
      if (path.startsWith('local/')) {
        // Other websites can't add this header without permission, which is never given. A phone must also send its key.
        const key = q.headers['x-your-job'] ?? ''; if (onPhone ? !phone?.on || !same(key, phone.key) : key !== '1') return json(403, { error: 'This phone is no longer connected. On your computer, open Settings and scan the code again.' });
        const name = path.slice(6), file = name.match(/^store\/(\w+)$/)?.[1], mine = Number(q.headers['x-lease']) === lease;
        if (name === 'open') return await open(s, url.searchParams.get('lease'));
        if (!mine && (q.method === 'PUT' || /^(google|outlook)\/call$/.test(name) || (name === 'ask' && q.headers['x-lease']))) return json(409, { error: 'The app is now open on another screen.' });
        if (KEYS.includes(file)) {
          if (q.method === 'GET') return s.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(await store.read(file) ?? 'null');
          if (q.method === 'PUT') { const text = await body(q); JSON.parse(text); await store.write(file, text); return json(200); }
        }
        const f = (onPhone ? shared : here)[`${q.method} ${name}`]; if (!f) return json(404, { error: onPhone ? 'Do this on your computer.' : 'Not found.' });
        return json(200, await f(q.method === 'POST' ? JSON.parse(await body(q) || '{}') : {}));
      }
      const file = normalize(path || 'index.html').replaceAll('\\', '/');
      if (q.method !== 'GET' || !PUBLIC.test(file)) return s.writeHead(404).end();
      const b = await readFile(join(root, file));
      s.writeHead(200, { 'content-type': `${TYPES[extname(file)] ?? 'application/octet-stream'}${file.endsWith('.png') ? '' : '; charset=utf-8'}`, 'cache-control': 'no-store' }).end(b);
    } catch (e) {
      if (s.headersSent) return s.end();
      json(e.shown ? 400 : 500, { error: e.shown ? e.message : `Something went wrong in the app (${e.code ?? e.name}).`, quota: !!e.quota, limit: !!e.limit, signIn: !!e.signIn, google: !!e.google, outlook: !!e.outlook });
    }
  };
  const server = createServer(handler(false)); server.requestTimeout = 0;
  const timer = setInterval(() => { if (page && Date.now() - page.pinged > 200_000) letGo(page); watchPhone().catch(() => {}); if (!page && Date.now() - seen > idle) worker.start().catch(() => {}); }, Math.min(20_000, idle)); timer.unref();
  return {
    listen: p => new Promise((ok, no) => { server.once('error', no); server.listen(p, '127.0.0.1', async () => { server.off('error', no); port = server.address().port; await watchPhone().catch(() => {}); if (login.can && (await getStarts()).on) login.on().catch(() => {}); ok(port); }); }),
    /** Whether nothing has used the app for a while. It waits much longer when a phone may come back. */
    unused: () => !starts?.on && !page && !ai.waiting() && !goog.waiting() && !look.waiting() && Date.now() - seen > (phone?.on ? 24 * 60 : 30) * 60_000,
    close: () => { clearInterval(timer); worker.stop(); shut(); server.closeAllConnections(); return new Promise(r => server.close(r)); },
  };
}
