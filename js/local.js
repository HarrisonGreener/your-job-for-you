// Talks to the part of the app that runs on the computer.
// A phone opens the app with a secret key in its link. The computer itself needs no key.
const key = new URLSearchParams(globalThis.location?.search ?? '').get('k');
export const onPhone = !!key;
let lease = null, base = '';
/** Used when the agents work with no window open. */
export const connect = (address, id) => { base = address; lease = id; };
const headers = () => ({ 'x-your-job': key ?? '1', ...(lease && { 'x-lease': lease }) }), pause = ms => new Promise(r => setTimeout(r, ms));
export const UNREACHABLE = onPhone ? 'Can\u2019t reach your computer. Check that it is on, the app has been opened there, and your phone is on the same Wi-Fi.' : 'The app has closed. Open Your Job For You again.';

export class LocalError extends Error {}
export async function local(path, { method = 'POST', body } = {}) {
  let r;
  try { r = await fetch(`${base}/local/${path}`, { method, headers: { ...headers(), ...(body !== undefined && { 'content-type': 'application/json' }) }, body: body === undefined ? undefined : JSON.stringify(body) }); }
  catch { throw new LocalError(UNREACHABLE); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new LocalError(j.error ?? 'Something went wrong in the app.'), { quota: j.quota, limit: j.limit, signIn: j.signIn, google: j.google, outlook: j.outlook });
  return j;
}
/**
 * Claims the app for this screen. The newest screen wins, so a phone and a computer can't overwrite each other.
 * `leave` saves and stops this one when another takes over. `lost` runs if the computer can't be reached.
 */
export async function hold({ leave, lost }) {
  const open = () => fetch(`/local/open${lease ? `?lease=${lease}` : ''}`, { headers: headers() });
  let r = await open(); if (r.status === 403) throw new LocalError((await r.json()).error);
  let first; const claimed = new Promise(ok => { first = ok; });
  (async () => {
    for (;;) {
      const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
      try {
        for (let x; !(x = await reader.read()).done;) {
          if (/^\d/.test(x.value)) { lease = x.value.match(/\d+/)[0]; first(); }
          if (x.value.includes('leave')) { await leave(); reader.cancel().catch(() => {}); return; }
        }
      } catch { /* the connection dropped, for example because the phone was locked */ }
      for (let n = 0; ; n++) {
        await pause(n ? 1500 : 200);
        r = await open().catch(() => null);
        if (r?.status === 410 || r?.status === 403) return location.reload(); // another screen has used it since, so start from what was saved
        if (r?.ok) break;
        if (n === 4) return lost();
      }
    }
  })();
  await claimed; setInterval(() => local('ping').catch(() => {}), 25_000);
}
