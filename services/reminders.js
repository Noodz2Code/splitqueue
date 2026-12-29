// One desktop notification a day about what's due and overdue in all projects, whether or not the page is open.
import { notify } from '../adapters/desktop.js';
import { dayKey } from '../core/days.js';
import { UserError } from '../core/errors.js';
import { ALL } from '../core/plan.js';
import { dueReminder, newReminder, shouldRemind } from '../core/schedule.js';

export function createReminders({ store: { plan, save }, projects, url }) {
  let error = null;
  let busy = false;

  /** What's due in every project as { title, lines, url }, or null. Its url opens the project it's in, or all of them together. */
  async function findDue() {
    const today = dayKey(new Date());
    const scans = await projects.scanAll();
    const several = scans.length > 1;
    const items = scans.flatMap(({ project, media }) => media.map((m) => ({ ...m, project: several && project.name })));
    const reminder = dueReminder(items, today);
    const due = scans.filter(({ media }) => dueReminder(media, today));
    return reminder && { ...reminder, url: `${url}/?project=${due.length > 1 ? ALL : due[0].project.id}#calendar` };
  }

  /** Sends today's reminder if it's time and it hasn't gone out yet. Meant to be called every so often. */
  async function tick() {
    const now = new Date();
    if (busy || !shouldRemind(plan.reminder, now)) return;
    busy = true;
    try {
      const reminder = await findDue();
      plan.reminder.last = dayKey(now);
      save();
      if (reminder) await notify(reminder.title, reminder.lines, reminder.url, 'reminder');
      error = null;
    } catch (e) {
      error = e instanceof UserError ? e.message : 'The last reminder failed. Check the terminal running splitqueue.';
      console.error(e.message);
    } finally { busy = false; }
  }

  function setTime(time) {
    plan.reminder = newReminder(time, new Date());
    save();
  }

  async function sendTest() {
    const reminder = await findDue() || { title: 'Reminders work', lines: ['Nothing is due or overdue right now.'], url };
    await notify(reminder.title, reminder.lines, reminder.url, 'reminder');
    error = null;
  }

  return { tick, setTime, sendTest, status: () => ({ time: plan.reminder.time, error }) };
}
