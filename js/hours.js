// The hours when a school asks people not to email its staff. This only reminds: the user can always send.
import { schoolNow } from './config.js';
import { setSetting, setting } from './db.js';

export const hours = () => ({ on: true, from: '19:00', to: '06:00', weekend: true, ...setting('quiet_hours', {}) });
/** When staff can next be emailed, such as "6am on Monday". Null if now is fine. */
export function quietUntil(now = schoolNow(), h = hours()) {
  if (!h.on) return null;
  const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], full = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'], d = days.indexOf(now.day), off = x => h.weekend && x % 7 > 4;
  const late = h.from > h.to ? now.time >= h.from : false, early = h.from > h.to ? now.time < h.to : now.time >= h.from && now.time < h.to;
  if (!late && !early && !off(d)) return null;
  let next = late || off(d) && !early ? d + 1 : d; while (off(next)) next++;
  const [hh, mm] = h.to.split(':').map(Number);
  return `${hh % 12 || 12}${mm ? ':' + String(mm).padStart(2, '0') : ''}${hh < 12 ? 'am' : 'pm'}${next === d ? '' : ` on ${full[next % 7]}`}`;
}
export function saveHours(b) {
  const ok = t => /^([01]\d|2[0-3]):[0-5]\d$/.test(t ?? ''); if (b.on && (!ok(b.from) || !ok(b.to) || b.from === b.to)) return 'Choose two different times.';
  setSetting('quiet_hours', { ...hours(), on: !!b.on, weekend: !!b.weekend, ...(ok(b.from) && ok(b.to) && { from: b.from, to: b.to }) });
}
