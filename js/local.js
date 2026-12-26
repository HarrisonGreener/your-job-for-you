// Preview only. Nothing leaves this page and nothing is saved.
const saved = {};
export const onPhone = false, UNREACHABLE = '';
export class LocalError extends Error {}
export const connect = () => {}, hold = async () => {};
export async function local(path, { body } = {}) {
  const key = path.match(/^store\/(\w+)$/)?.[1];
  if (key && body?.mode !== 'real') { if (body !== undefined) saved[key] = structuredClone(body); return saved[key] ? structuredClone(saved[key]) : null; }
  if (path === 'status') return { preview: true, signedIn: false, email: '', model: null, models: [], fresh: false, problem: '', google: { ready: false, linked: false }, outlook: { ready: false, linked: false }, phone: { on: false, url: null }, startup: { can: false, on: false } };
  throw new LocalError('This is only a preview. Download the app to do this.');
}
