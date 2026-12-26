// Makes the preview website: the app with only the sample school. It can't sign in to anything, and forgets everything when closed.
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..'), out = join(root, 'dist/preview');
rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
for (const f of ['index.html', 'app.css', 'js', 'icons', 'instructions', 'sample']) cpSync(join(root, f), join(out, f), { recursive: true });
writeFileSync(join(out, '.nojekyll'), '');
// The one file that talks to the computer is swapped for one that keeps everything in the page.
writeFileSync(join(out, 'js/local.js'), `// Preview only. Nothing leaves this page and nothing is saved.
const saved = {};
export const onPhone = false, UNREACHABLE = '';
export class LocalError extends Error {}
export const connect = () => {}, hold = async () => {};
export async function local(path, { body } = {}) {
  const key = path.match(/^store\\/(\\w+)$/)?.[1];
  if (key && body?.mode !== 'real') { if (body !== undefined) saved[key] = structuredClone(body); return saved[key] ? structuredClone(saved[key]) : null; }
  if (path === 'status') return { preview: true, signedIn: false, email: '', model: null, models: [], fresh: false, problem: '', google: { ready: false, linked: false }, outlook: { ready: false, linked: false }, phone: { on: false, url: null }, startup: { can: false, on: false } };
  throw new LocalError('This is only a preview. Download the app to do this.');
}
`);
console.log('Made', out);
