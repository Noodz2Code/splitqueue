// Days are 'YYYY-MM-DD' strings in local time, so they never shift with the time zone. Times are 'HH:MM'.

const pad = (n) => String(n).padStart(2, '0');
export const dayKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const timeKey = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
export const dayDate = (key) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (key, n) => { const d = dayDate(key); d.setDate(d.getDate() + n); return dayKey(d); };

/** Whether this is a day that exists, so not 30 February. */
export function isDay(key) {
  const t = /^\d{4}-\d{2}-\d{2}$/.test(key) ? Date.parse(key) : NaN;
  return !Number.isNaN(t) && new Date(t).toISOString().slice(0, 10) === key;
}
/** When a day and a time come around on this computer's clock, in milliseconds. */
export const momentOf = (day, time) => { const [hours, minutes] = time.split(':').map(Number); return dayDate(day).setHours(hours, minutes); };
export const isTime = (key) => /^([01]\d|2[0-3]):[0-5]\d$/.test(key);

/** Reads a time the way people type it: 18:00, 1800, 18.00, 6pm, 6:30 PM or just 9. Null if it isn't one. */
export function readTime(text) {
  const m = /^(\d{1,2})[:.h]?(\d{2})?\s*(?:([ap])\.?\s?m?\.?)?$/i.exec(String(text).trim());
  if (!m) return null;
  const [, typed, minutes = '00', half] = m;
  if (half && !(typed >= 1 && typed <= 12)) return null;
  const hours = half ? (typed % 12) + (half.toLowerCase() === 'p' ? 12 : 0) : Number(typed);
  const time = `${pad(hours)}:${minutes}`;
  return isTime(time) ? time : null;
}
