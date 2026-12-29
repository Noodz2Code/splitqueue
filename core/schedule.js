// What's due, when to say so, and what has to go out by itself.
import { dayKey, isTime, momentOf, timeKey } from './days.js';
import { UserError } from './errors.js';
import { isLate, platformsOf } from './plan.js';
import { names, PLATFORMS } from './platforms.js';

const LINES = 6;

/** The reminder for these items as { title, lines }, or null when nothing is due or overdue. An item can say which project it's in. */
export function dueReminder(items, today) {
  const lines = [];
  const count = { due: 0, late: 0 };
  const tests = { late: (e) => isLate(e, today), due: (e) => e.date === today && !e.posted && !isLate(e, today) };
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

// ---------- scheduled posts

// It looks every few seconds, so later than this means that it wasn't running at that time. Those posts don't
// go out any more: an evening post shouldn't appear at three in the morning.
const ON_TIME_MS = 60000;

/**
 * The entries of a plan that need something done, as [{ file or group, platform, entry, state }]. state is:
 *   due          it has to go out now
 *   missed       its time passed while splitqueue wasn't running
 *   interrupted  splitqueue stopped while sending it. isSending(post) says which ones are really being sent
 */
export function scheduledWork(plan, now, isSending) {
  const grouped = new Set(plan.groups.flatMap((g) => g.files)); // these go out as their carousel, not by themselves
  const holders = [
    ...Object.entries(plan.items).filter(([file]) => !grouped.has(file)).map(([file, sorted]) => ({ file, sorted })),
    ...plan.groups.map((group) => ({ group, sorted: group.sorted })),
  ];
  return holders.flatMap(({ sorted, ...holder }) => Object.entries(sorted).flatMap(([platform, entry]) => {
    const post = { ...holder, platform, entry };
    if (entry.sending) return isSending(post) ? [] : [{ ...post, state: 'interrupted' }];
    if (!entry.scheduled) return [];
    const late = now - momentOf(entry.date, entry.time);
    return late < 0 ? [] : [{ ...post, state: late < ON_TIME_MS ? 'due' : 'missed' }];
  }));
}

/** One notification about the posts that didn't go out, as { title, lines }. posts: [{ name, platform, reason, project? }]. */
export function failedReminder(posts) {
  const lines = posts.map(({ name, platform, reason, project }) => `${name} (${project ? `${project}: ` : ''}${PLATFORMS[platform]}): ${reason}`);
  const title = posts.length === 1 ? 'A post didn’t go out as planned' : `${posts.length} posts didn’t go out as planned`;
  return { title, lines: lines.length > LINES ? [...lines.slice(0, LINES - 1), `and ${lines.length - LINES + 1} more`] : lines };
}
