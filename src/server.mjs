import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { ask } from './ai.mjs';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ai, config, forgetAi, nextMode, ROOT, saveAi, saveSetup, title } from './config.mjs';
import { addTodo, openTodos, tickTodo, taskRubrics, addInput, agentRow, db, getItem, listItems, log, setAgent, setSetting, setting } from './db.mjs';
import { agents, agentById, humanOnly } from './agents.mjs';
import { approve, blocked, clearWelfare, redraftExamples, reject, revise, runAgent, tick, UserError } from './runner.mjs';
import { instructions, isCustom, saveInstructions } from './instructions.mjs';
import { loadSamples, makeTemplates, school } from './school.mjs';
import { authUrl, disconnect, finishAuth, googleConnected, googleReady, sync } from './google.mjs';

const TYPES = { html: 'text/html', css: 'text/css', js: 'text/javascript' };
const FILES = { '/': 'index.html', '/app.css': 'app.css', '/app.js': 'app.js', '/theme.js': 'theme.js' };
const hosts = new Set([`127.0.0.1:${config.port}`, `localhost:${config.port}`]);
const need = (v, what, max = 60_000) => { if (typeof v !== 'string' || !v.trim()) throw new UserError(`${what} is missing.`); return v.trim().slice(0, max); };

const state = () => ({
  title: title(),  mode: config.mode, restart: nextMode() !== config.mode, files: join(config.schoolDir, 'real'), students: config.mode === 'real' ? school().students.length : null, ai: ai().key ? ai().model : null, aiName: ai().name, free: ai().free, tz: config.tz,
  paused: setting('paused', 'false') === 'true', google: { ready: googleReady(), connected: googleConnected() },
  pending: listItems("WHERE status IN ('pending','failed') ORDER BY action='acknowledge' DESC, priority='urgent' DESC, id"),
  todos: openTodos(),
  agents: agents.map(a => ({ id: a.id, name: a.name, does: a.does, every: a.every, at: a.at, personal: a.personal, input: a.input, blocked: blocked(a), ...agentRow(a.id) })),
  humanOnly,
});
const routes = {
  'GET /api/state': state,
  'GET /api/history': () => ({
    items: listItems("WHERE status IN ('done','rejected') ORDER BY decided DESC"),
    log: db.prepare('SELECT * FROM log ORDER BY id DESC LIMIT 100').all(),
  }),
  'POST /api/approve': async b => ({ message: await approve(b.id, b) }),
  'POST /api/reject': b => { reject(b.id, String(b.note ?? '').slice(0, 2000)); return { message: 'Rejected. Nothing was sent.' }; },
  'POST /api/revise': async b => { await revise(b.id, String(b.note ?? '').slice(0, 2000), b.draft); return { message: 'Rewritten.', item: getItem(b.id) }; },
  'POST /api/clear': async b => { await clearWelfare(b.id); return { message: 'Passed to the agent.' }; },
  'POST /api/run': async b => {
    const r = await runAgent(b.agent, { manual: true });
    return { message: [r.made ? `${r.made} new in your queue.` : 'Nothing new to do.', ...r.errors].join(' ') };
  },
  'POST /api/agent': b => { if (!agentById(b.agent)) throw new UserError('Unknown agent.'); setAgent(b.agent, { enabled: b.enabled ? 1 : 0 }); log(b.enabled ? 'Turned on' : 'Turned off', '', { agent: b.agent }); return { message: '' }; },
  'POST /api/pause': b => { setSetting('paused', !!b.paused); log(b.paused ? 'Paused all agents' : 'Resumed agents'); return { message: b.paused ? 'All agents paused.' : 'Agents are running again.' }; },
  'POST /api/add': async b => {
    const id = `added:${crypto.randomUUID()}`;
    if (config.mode === 'sample' && !ai().key) throw new UserError('Adding your own work needs an AI key. Without one the app can only show its built-in examples.');
    if (b.kind === 'email') addInput('email', id, { kind: ['student', 'staff'].includes(b.from) ? b.from : 'parent', from_name: need(b.from_name, 'Their name', 200), from_email: need(b.from_email, 'The email address', 200), subject: need(b.subject, 'The subject', 300), body: need(b.text, 'The email') });
    else if (b.kind === 'request') addInput('request', id, { type: need(b.type, 'The type of work', 100), course: need(b.course, 'The course', 200), topic: need(b.topic, 'The topic', 300), notes: String(b.notes ?? '').slice(0, 5000), curriculum: String(b.curriculum ?? '').slice(0, 60_000) });
    else {
      const own = b.rubric ? taskRubrics().find(x => x.id === b.rubric) : null;
      if (b.rubric && !own) throw new UserError('That rubric no longer exists.');
      if (own && b.coursework) throw new UserError('Coursework must be marked with the exam board\u2019s criteria. Choose a course instead.');
      if (own) { b.course = own.course; b.piece ||= own.title; }
      addInput('work', id, { rubric_id: own?.id, student: need(b.student, 'The student', 200), class: String(b.class ?? '').slice(0, 100), course: need(b.course, 'The course', 200), piece: need(b.piece, 'The task', 500), coursework: !!b.coursework, text: need(b.text, 'The work') });
    }
    const r = await runAgent({ email: 'inbox', request: 'resources' }[b.kind] ?? 'marking', { manual: true });
    return { message: r.made ? 'Added. The draft is in your queue.' : ['Added, but not drafted yet.', ...r.errors].join(' ') };
  },
  'GET /api/instructions': (_, q) => { const id = q.get('agent'); if (id !== '_shared' && !agentById(id)) throw new UserError('Unknown agent.'); return { text: instructions(id), custom: isCustom(id) }; },
  'POST /api/instructions': b => {
    if (b.agent !== '_shared' && !agentById(b.agent)) throw new UserError('Unknown agent.');
    saveInstructions(b.agent, b.text == null ? null : need(b.text, 'The instructions', 20_000));
    log(b.text == null ? 'Restored original instructions' : 'Changed instructions', '', { agent: b.agent });
    return { message: b.text == null ? 'Original instructions restored.' : 'Saved. Used from the next draft onwards.' };
  },
  'POST /api/ai': async b => {
    const provider = b.provider === 'gemini' ? 'gemini' : 'openai', key = need(b.key, 'The key', 500);
    if (!/^[\x21-\x7e]+$/.test(key)) throw new UserError('That key has spaces or unusual characters in it. Copy it again.');
    try { await saveAi({ provider, key }, () => ask({ system: 'Reply with ok set to true.', input: 'Connection test.', schema: { type: 'object', properties: { ok: { type: 'boolean' } }, required: ['ok'] } })); }
    catch (e) { throw new UserError(e.message); }
    log('Connected AI', `${ai().name}, ${ai().model}`);
    if (config.mode === 'sample') redraftExamples().catch(e => log('Redraft problem', e.message));
    return { message: `Connected to ${ai().name}.${config.mode === 'sample' ? ' The sample school is being redrafted now. New drafts appear over the next few minutes.' : ''}` };
  },
  'POST /api/todo': b => { if (b.text != null) addTodo({ text: need(b.text, 'The to-do', 300) }); else tickTodo(Number(b.id), !!b.done); return { message: b.text != null ? 'Added.' : '' }; },
  'POST /api/title': b => { saveSetup({ title: String(b.title ?? '').replace(/\s+/g, ' ').trim().slice(0, 40) }); return { message: 'Name saved.' }; },
  'POST /api/school': b => {
    const real = b.mode === 'real', folder = real && makeTemplates();
    saveSetup({ mode: real ? 'real' : 'sample' }); log(real ? 'Chose own school' : 'Chose sample school');
    return { message: real ? `Your files are ready to fill in at ${folder}. Then close the app and start it again.` : 'Close the app and start it again to go back to the sample school.' };
  },
  'POST /api/google/details': b => {
    const id = need(b.id, 'The client ID', 300), secret = need(b.secret, 'The client secret', 300);
    if (!/^[\w-]+\.apps\.googleusercontent\.com$/.test(id)) throw new UserError('That does not look like a client ID. It ends in .apps.googleusercontent.com');
    saveSetup({ googleId: id, googleSecret: secret }); return { message: 'Saved. Now choose Connect Google.' };
  },
  'POST /api/ai/forget': () => { forgetAi(); log('Removed AI key'); return { message: 'Key removed from this computer.' }; },
  'GET /api/courses': () => [...taskRubrics().map(x => ({ value: `r${x.id}`, label: `${x.title} (its own rubric)` })), ...school().rubrics.map(x => ({ value: x.match[0], label: `${x.match[0]} (exam criteria)` }))],
  'POST /api/google/start': () => { if (!googleReady()) throw new UserError('Add the Google client ID and secret first.'); return { url: authUrl() }; },
  'POST /api/google/stop': () => { disconnect(); log('Disconnected Google'); return { message: 'Google disconnected on this computer.' }; },
  'POST /api/google/sync': async () => { if (!googleConnected()) throw new UserError('Google is not connected.'); return { message: await sync() }; },
};
const cell = v => { v = String(v ?? ''); if (/^[=+\-@\t\r]/.test(v)) v = `'${v}`; return `"${v.replaceAll('"', '""')}"`; };

export const server = createServer(async (req, res) => {
  const send = (code, body, type = 'application/json', extra = {}) => {
    res.writeHead(code, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'referrer-policy': 'no-referrer',
      'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'", ...extra });
    res.end(typeof body === 'string' ? body : JSON.stringify(body));
  };
  try {
    // Only this computer's own page may talk to the app, not other websites open in the browser.
    if (!hosts.has(req.headers.host)) return send(403, { error: 'Not allowed.' });
    const url = new URL(req.url, `http://${req.headers.host}`);
    if (req.method === 'POST' && (req.headers.origin !== url.origin || !/^application\/json/.test(req.headers['content-type'] ?? ''))) return send(403, { error: 'Not allowed.' });
    if (req.method === 'GET' && FILES[url.pathname]) { const f = FILES[url.pathname]; return send(200, readFileSync(join(ROOT, 'public', f), 'utf8'), TYPES[f.split('.')[1]]); }
    if (req.method === 'GET' && url.pathname === '/api/marks.csv') {
      const rows = db.prepare('SELECT student,class,piece,mark,max,feedback,at FROM marks ORDER BY at').all();
      return send(200, '\uFEFF' + [['Student', 'Class', 'Task', 'Mark', 'Out of', 'Feedback', 'Approved'], ...rows.map(r => Object.values(r))].map(r => r.map(cell).join(',')).join('\r\n'), 'text/csv', { 'content-disposition': 'attachment; filename="markbook.csv"' });
    }
    if (req.method === 'GET' && url.pathname === '/oauth/callback') {
      if (url.searchParams.get('error')) throw new UserError('Google sign-in was cancelled.');
      await finishAuth(url.searchParams.get('code'), url.searchParams.get('state')); log('Connected Google');
      return send(302, '', 'text/plain', { location: '/#settings' });
    }
    const h = routes[`${req.method} ${url.pathname}`];
    if (!h) return send(404, { error: 'Not found.' });
    let body = {};
    if (req.method === 'POST') {
      let raw = ''; req.setEncoding('utf8');
      for await (const c of req) { raw += c; if (raw.length > 400_000) return send(413, { error: 'That is too long.' }); }
      try { body = JSON.parse(raw || '{}'); } catch { return send(400, { error: 'Bad request.' }); }
    }
    send(200, await h(body, url.searchParams));
  } catch (e) {
    if (!(e instanceof UserError)) console.error(e);
    send(e instanceof UserError ? 400 : 500, { error: e.message });
  }
});
if (import.meta.main) {
  const address = `http://127.0.0.1:${config.port}`;
  const open = () => { if (process.argv.includes('--open')) spawn(...(process.platform === 'win32' ? ['cmd', ['/c', 'start', '', address]] : [process.platform === 'darwin' ? 'open' : 'xdg-open', [address]]), { stdio: 'ignore' }).on('error', () => {}); };
  server.on('error', e => {
    if (e.code !== 'EADDRINUSE') throw e;
    console.log(`Already running, or another program is using port ${config.port}. Try ${address}`); open(); process.exitCode = 1;
  });
  loadSamples();
  server.listen(config.port, '127.0.0.1', () => {
    console.log(`Your Job For You: http://127.0.0.1:${config.port}  (${config.mode} data, ${ai().key ? ai().model : 'example answers'})`);
    open(); tick(); setInterval(tick, 60_000);
  });
}
