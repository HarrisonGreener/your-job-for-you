// Start here. Opens Your Job For You in its own window. Run from the code with: node app.mjs
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { appServer } from './local/server.mjs';

const root = import.meta.dirname, { version } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const PORTS = [4311, 4312, 4313, 4314];

function show(port) {
  if (process.env.YOUR_JOB_NO_WINDOW || process.argv.includes('--background')) return; // started with the computer
  const url = `http://localhost:${port}/`, run = (file, ...args) => spawn(file, args, { detached: true, stdio: 'ignore' }).on('error', () => {}).unref();
  if (process.platform === 'win32') {
    const edge = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles].filter(Boolean).map(d => join(d, 'Microsoft/Edge/Application/msedge.exe')).find(existsSync);
    return edge ? run(edge, `--app=${url}`, '--no-first-run') : run('rundll32', 'url.dll,FileProtocolHandler', url);
  }
  if (process.platform === 'darwin') return existsSync('/Applications/Google Chrome.app') ? run('open', '-na', 'Google Chrome', '--args', `--app=${url}`) : run('open', url);
  run('xdg-open', url);
}
const talk = (port, path, method = 'GET') => fetch(`http://127.0.0.1:${port}/local/${path}`, { method, headers: { 'x-your-job': '1' }, signal: AbortSignal.timeout(2000) }).then(r => r.json()).catch(() => null);

// Already running? Show that one, unless it is a different version, which is closed first.
let running = false;
for (const port of PORTS) {
  const other = await talk(port, 'hello');
  if (other?.app !== 'your-job-for-you') continue;
  if (other.version === version) { show(port); running = true; break; }
  await talk(port, 'quit', 'POST'); await new Promise(r => setTimeout(r, 1000));
}
if (!running) {
  const app = appServer({ root, version, quit: () => process.exit() });
  let port; for (const p of PORTS) try { port = await app.listen(p); break; } catch { /* something else is using this one */ }
  if (!port) process.exit(1);
  show(port);
  setInterval(() => { if (app.unused()) process.exit(); }, 30_000); // closes itself after the window has gone
}
