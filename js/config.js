/** Optional. Put a Google client ID here to save each person pasting it into Settings. It is not a secret. */
const GOOGLE_CLIENT_ID = '';

export const VERSION = 1;
// Luna is OpenAI's small, low-cost model and is enough for this job.
export const config = { mode: 'sample', key: '', model: 'gpt-6-luna', googleId: GOOGLE_CLIENT_ID, tz: 'Asia/Singapore', retryMs: 4000 };

/** Choices that belong to this device: name, key, Google link, edited instructions. */
export const device = {};
export function useDevice(saved = {}) {
  Object.assign(device, saved);
  config.mode = device.mode === 'real' ? 'real' : 'sample';
  config.key = device.key ?? '';
  config.googleId = device.googleId || GOOGLE_CLIENT_ID;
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
