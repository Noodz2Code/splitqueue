// What's due, and when to say so.
import { dayKey, isTime, timeKey } from './days.js';
import { UserError } from './errors.js';
import { isLate, platformsOf } from './plan.js';
import { names } from './platforms.js';

const LINES = 6;

/** The reminder for these items as { title, lines }, or null when nothing is due or overdue. An item can say which project it's in. */
export function dueReminder(items, today) {
  const lines = [];
  const count = { due: 0, late: 0 };
  const tests = { late: (e) => isLate(e, today), due: (e) => e.date === today && !e.posted };
  for (const [key, label] of [['late', 'Overdue'], ['due', 'Today']]) {
    for (const item of items) {
      const on = platformsOf(item).filter((p) => tests[key](item.sorted[p]));
      if (!on.length) continue;
      count[key] += on.length;
      lines.push(`${label}: ${item.name} (${item.project ? `${item.project}: ` : ''}${names(on)})`);
    }
  }
  if (!lines.length) return null;
  const title = [count.due && `${count.due} ${count.due === 1 ? 'post' : 'posts'} due today`, count.late && `${count.late} overdue`].filter(Boolean).join(', ');
  return { title, lines: lines.length > LINES ? [...lines.slice(0, LINES - 1), `and ${lines.length - LINES + 1} more`] : lines };
}

/** Whether today's reminder still has to go out. If the computer was asleep at the set time, it's late rather than skipped. */
export const shouldRemind = ({ time, last }, now) => Boolean(time) && last !== dayKey(now) && timeKey(now) >= time;

/** Settings for a new reminder time, or for none when time is null. */
export function newReminder(time, now) {
  if (time !== null && !isTime(time)) throw new UserError('Pick a time for the reminder.');
  // A time still ahead counts for today. One that has passed starts tomorrow, instead of going off as you save it.
  return { time, last: time && time > timeKey(now) ? null : dayKey(now) };
}
