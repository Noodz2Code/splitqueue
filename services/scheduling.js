// Sends every scheduled post at its time, whether or not the page is open. The schedule is part of the plan, so it's still
// there after splitqueue has been stopped. A post whose time passes meanwhile isn't sent any more. It's marked failed.
import path from 'node:path';
import { notify } from '../adapters/desktop.js';
import { hash } from '../adapters/util.js';
import { failedEntry } from '../core/plan.js';
import { PLATFORMS } from '../core/platforms.js';
import { failedReminder, scheduledWork } from '../core/schedule.js';
import { reasonOf } from './publishing.js';

export function createScheduling({ store: { plan, save }, projects, url }) {
  const started = new Set(); // the posts being dealt with, so the next look doesn't start them again

  const idOf = ({ group, file }) => (group ? group.id : hash(file));
  const keyOf = (project, post) => `${project.id} ${idOf(post)} ${post.platform}`;

  /** Writes down why a post didn't go out, and returns what the notification needs. */
  function fail({ project, library }, { group, file, platform }, reason) {
    const now = file && library.currentPath(file); // it may have been renamed since
    const sorted = group ? group.sorted : plan.projects.includes(project) && project.items[now];
    if (sorted?.[platform]) sorted[platform] = failedEntry(sorted[platform], reason);
    return { name: group ? group.name : path.basename(now), platform, reason, id: idOf({ group, file: now }), project };
  }

  async function tell(failed) {
    if (!failed.length) return;
    try { save(); } catch (e) { console.error(`Could not save why a scheduled post failed: ${e.message}`); }
    const several = plan.projects.length > 1;
    const { title, lines } = failedReminder(failed.map((post) => ({ ...post, project: several && post.project.name })));
    const [{ project, id }] = failed;
    const address = failed.length === 1 ? `${url}/?project=${project.id}&open=${id}#timeline` : url;
    await notify(title, lines, address).catch((e) => console.error(`A scheduled post failed, and the notification about it too: ${e.message}`));
  }

  async function sendNow(open, post) {
    const key = keyOf(open.project, post);
    started.add(key);
    try {
      await open.library.scan(); // finds the file if it was renamed
      const id = idOf(post.group ? post : { file: open.library.currentPath(post.file) });
      const job = await open.publishing.sendScheduled(id, post.platform);
      if (job?.status === 'failed') await tell([fail(open, post, job.error)]);
    } catch (e) { await tell([fail(open, post, reasonOf(e))]); }
    finally { started.delete(key); }
  }

  /** Looks for posts whose time has come. Meant to be called every few seconds. */
  function tick() {
    const now = Date.now();
    const failed = [];
    for (const open of projects.all()) {
      const isSending = (post) => open.publishing.isBusy(idOf(post), post.platform);
      for (const post of scheduledWork(open.project, now, isSending)) {
        if (started.has(keyOf(open.project, post))) continue;
        if (post.state === 'due') sendNow(open, post);
        else if (post.state === 'missed') failed.push(fail(open, post, `splitqueue wasn’t running at ${post.entry.time}, or the computer was asleep.`));
        else failed.push(fail(open, post, `splitqueue stopped while sending this. It may be on ${PLATFORMS[post.platform]} already, so check there before you try again.`));
      }
    }
    tell(failed);
  }

  return { tick };
}
