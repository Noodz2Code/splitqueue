// Publishes one item, or sends it to TikTok as a draft, when the user confirms it, keeps track of the progress, and writes the result in the plan.
import { isHeic, measure } from '../adapters/media.js';
import { UserError } from '../core/errors.js';
import { dayKey } from '../core/days.js';
import { postedEntry, sentEntry, setCaption } from '../core/plan.js';
import { isDraft } from '../core/platforms.js';
import { check, filesToMeasure } from '../core/publishing.js';

let runs = 0; // counts every publish, so the page can tell a new one from the last one of the same item

/** publishers: platform -> the adapter that sends things there. */
export function createPublishing({ store: { plan, save }, library, mediaCache, publishers }) {
  // `${itemId} ${platform}` -> { run, project, id, name, platform, status: working | done | failed, step, error, link }
  const jobs = new Map();

  library.onMove((oldId, newId) => {
    for (const [key, job] of jobs) {
      if (job.id !== oldId) continue;
      jobs.delete(key);
      job.id = newId;
      jobs.set(`${newId} ${job.platform}`, job);
    }
  });

  /** The saved platform entries of a file or carousel, or undefined if it's gone. */
  function entriesOf(item) {
    if (item.slides) return plan.groups.find((g) => g.id === item.id)?.sorted;
    return (plan.items[library.currentPath(item.path)] ||= {}); // the file may have been renamed while it was publishing
  }

  function saveCaption(item, text) {
    const group = item.slides && plan.groups.find((g) => g.id === item.id);
    if (group || !item.slides) setCaption(plan, group ? { group } : { file: library.currentPath(item.path) }, text);
  }

  /** The item with any iPhone photos swapped for JPEG copies, which is what gets published. */
  async function publishable(item) {
    if (item.slides) return { ...item, slides: await Promise.all(item.slides.map(publishable)) };
    return isHeic(item) ? { ...item, path: await mediaCache.jpegOf(item) } : item;
  }

  async function inspect(item, platform) {
    if (!Object.hasOwn(publishers, platform)) throw new UserError('Unknown platform.');
    const sizes = new Map();
    await Promise.all(filesToMeasure(item, platform).map(async (f) => sizes.set(f.path, await measure(f.path).catch(() => null))));
    return check(item, platform, publishers[platform].status(plan.id), sizes);
  }

  const checkById = async (id, platform) => inspect(await publishable(await library.findItem(id)), platform);

  /** Starts publishing and returns. The progress is in jobs(). */
  async function start({ id, platform, caption }) {
    const item = await library.findItem(String(id));
    const text = String(caption ?? item.caption).trim();
    const entry = item.sorted[platform];
    if (!entry) throw new UserError('Sort this item to the platform first.');
    if (entry.posted) throw new UserError('This is already marked posted.');
    const ready = await publishable(item);
    const { problems, captionMax } = await inspect(ready, platform);
    if (problems.length) throw new UserError(problems[0]);
    if (text.length > captionMax) throw new UserError(`The caption is ${text.length - captionMax} characters too long.`);
    const key = `${item.id} ${platform}`;
    if (jobs.get(key)?.status === 'working') throw new UserError('This is already being published.');
    const job = { run: ++runs, project: plan.id, id: item.id, name: item.name, platform, status: 'working', step: 'Starting' };
    jobs.set(key, job);
    saveCaption(item, text);
    save();
    finish(job, item, publishers[platform].send({ project: plan.id, item: ready, platform, caption: text, step: (now) => { job.step = now; } }));
  }

  async function finish(job, item, sending) {
    try {
      const link = await sending;
      Object.assign(job, { status: 'done', link });
      const entries = entriesOf(item);
      if (!entries) return; // its carousel was merged into another one while it was publishing
      const now = new Date();
      const change = isDraft(job.platform) ? sentEntry : postedEntry;
      entries[job.platform] = change(entries[job.platform], { link, today: dayKey(now), at: now.toISOString() });
      save();
    } catch (e) {
      if (!(e instanceof UserError)) console.error(e);
      Object.assign(job, { status: 'failed', error: e instanceof UserError ? e.message : 'Something went wrong. Check the terminal running splitqueue.' });
    }
  }

  return {
    check: checkById, start,
    jobs: () => [...jobs.values()],
    /** Whether this item, or anything at all, is being published. */
    isBusy: (id) => [...jobs.values()].some((j) => (!id || j.id === id) && j.status === 'working'),
  };
}
