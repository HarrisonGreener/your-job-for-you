export const VERSION = 1;
// `ai` is true while signed in with ChatGPT. The sign-in itself never reaches this page.
export const config = { mode: 'sample', ai: false, limit: false, account: null, google: null, outlook: null, tz: 'Asia/Singapore' };

/** Choices that belong to this device: name and edited instructions. */
export const device = {};
export function useDevice(saved = {}) {
  Object.assign(device, saved);
  config.mode = device.mode === 'real' ? 'real' : 'sample';
}

/** Date and time in the school's time zone. */
export function schoolNow(date = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: config.tz, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23', weekday: 'short',
  }).formatToParts(date).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}`, day: p.weekday };
}
export const daysUntil = d => Math.round((Date.parse(d) - Date.parse(schoolNow().date)) / 864e5);
