// The browser's own database on this device. Nothing here is sent anywhere.
let open;
const db = () => open ??= new Promise((ok, no) => {
  const r = indexedDB.open('your-job-for-you', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('kv');
  r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
});
async function run(mode, f) {
  const t = (await db()).transaction('kv', mode), r = f(t.objectStore('kv'));
  return new Promise((ok, no) => { t.oncomplete = () => ok(r.result); t.onerror = t.onabort = () => no(t.error ?? new Error('Could not save.')); });
}
export const read = key => run('readonly', s => s.get(key));
export const write = (key, value) => run('readwrite', s => s.put(value, key));
export const wipe = () => run('readwrite', s => s.clear());
