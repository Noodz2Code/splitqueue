// Publishes one item, or sends it to TikTok as a draft, when the user confirms it, keeps track of the progress, and writes the result in the plan.
import { isHeic, measure } from '../adapters/media.js';
import { UserError } from '../core/errors.js';
import { dayKey } from '../core/days.js';
import { postedEntry, setCaption } from '../core/plan.js';
import { draftCheck, filesOf, publishCheck } from '../core/publishing.js';

let runs = 0; // counts every publish, so the page can tell a new one from the last one of the same item

export function createPublishing({ store: { plan, save }, library, mediaCache, meta, tiktok }) {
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
    if (platform === 'tiktok') return draftCheck(item, tiktok.status(plan.id), item.kind === 'video' ? await measure(item.path).catch(() => null) : null);
    const sizes = new Map();
    if (platform === 'instagram') {
      await Promise.all(filesOf(item).map(async (f) => sizes.set(f.path, await measure(f.path).catch(() => null))));
    }
    return publishCheck(item, platform, meta.status(plan.id), sizes);
  }

  const check = async (id, platform) => inspect(await publishable(await library.findItem(id)), platform);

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
    const step = (now) => { job.step = now; };
    finish(job, item, platform === 'tiktok' ? tiktok.sendDraft(plan.id, ready.path, step) : meta.publish(plan.id, ready, platform, text, step));
  }

  async function finish(job, item, publishing) {
    try {
      const link = await publishing;
      Object.assign(job, { status: 'done', link });
      const entries = entriesOf(item);
      if (!entries) return; // its carousel was merged into another one while it was publishing
      const now = new Date();
      // A draft in the TikTok inbox isn't posted yet. The user does that, and ticks Posted.
      if (job.platform === 'tiktok') entries.tiktok = { ...entries.tiktok, sent: now.toISOString() };
      else entries[job.platform] = postedEntry(entries[job.platform], { link, today: dayKey(now), at: now.toISOString() });
      save();
    } catch (e) {
      if (!(e instanceof UserError)) console.error(e);
      Object.assign(job, { status: 'failed', error: e instanceof UserError ? e.message : 'Something went wrong. Check the terminal running splitqueue.' });
    }
  }

  return {
    check, start,
    jobs: () => [...jobs.values()],
    /** Whether this item, or anything at all, is being published. */
    isBusy: (id) => [...jobs.values()].some((j) => (!id || j.id === id) && j.status === 'working'),
  };
}
