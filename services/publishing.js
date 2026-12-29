// Publishes one item, or sends it to TikTok as a draft, keeps track of the progress, and writes the result in the plan.
// The user confirms every item, to go out right away or at a time they choose. scheduling.js watches those times.
import { isHeic, measure } from '../adapters/media.js';
import { UserError } from '../core/errors.js';
import { dayKey } from '../core/days.js';
import { cleanEntry, isAhead, postedEntry, sendingEntry, sentEntry, setCaption, settled } from '../core/plan.js';
import { isDraft } from '../core/platforms.js';
import { check, filesToMeasure } from '../core/publishing.js';

let runs = 0; // counts every publish, so the page can tell a new one from the last one of the same item

/** What to tell the user about an error. One that wasn't expected goes to the terminal. */
export function reasonOf(e) {
  if (e instanceof UserError) return e.message;
  console.error(e);
  return 'Something went wrong. Check the terminal running splitqueue.';
}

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

  /** What the plan says about an item on a platform, if it can be sent there. */
  function openEntry(item, platform) {
    const entry = entriesOf(item)?.[platform];
    if (!entry) throw new UserError('Sort this item to the platform first.');
    if (entry.posted) throw new UserError('This is already marked posted.');
    if (isBusy(item.id, platform)) throw new UserError('This is already being published.');
    return entry;
  }

  /** Makes sure an item can go out, now or later, and returns what's needed for that. */
  async function prepare({ id, platform, caption }) {
    const item = await library.findItem(String(id));
    const text = String(caption ?? item.caption).trim();
    openEntry(item, platform);
    const ready = await publishable(item);
    const { problems, captionMax } = await inspect(ready, platform);
    if (problems.length) throw new UserError(problems[0]);
    if (text.length > captionMax) throw new UserError(`The caption is ${text.length - captionMax} characters too long.`);
    return { item, ready, platform, text };
  }

  /** Sends what prepare() returned. Resolves to the job once it's done or failed. */
  function send({ item, ready, platform, text }) {
    const entry = openEntry(item, platform); // again, because preparing takes a moment
    const job = { run: ++runs, project: plan.id, id: item.id, name: item.name, platform, status: 'working', step: 'Starting' };
    jobs.set(`${item.id} ${platform}`, job);
    entriesOf(item)[platform] = sendingEntry(entry);
    saveCaption(item, text);
    save();
    return finish(job, item, publishers[platform].send({ project: plan.id, item: ready, platform, caption: text, step: (now) => { job.step = now; } }));
  }

  async function finish(job, item, sending) {
    const { platform } = job;
    let change; // what it does to the entry
    try {
      const link = await sending;
      const now = new Date();
      Object.assign(job, { status: 'done', link });
      change = (old) => (isDraft(platform) ? sentEntry : postedEntry)(old, { link, today: dayKey(now), at: now.toISOString() });
    } catch (e) {
      Object.assign(job, { status: 'failed', error: reasonOf(e) });
      change = settled;
    }
    const entries = entriesOf(item); // gone if its carousel was merged into another one while it was publishing
    if (entries && (entries[platform] || job.status === 'done')) { entries[platform] = change(entries[platform]); save(); }
    return job;
  }

  /** Publishes right away. It returns once that has started, and the progress is in jobs(). */
  const start = async (request) => { send(await prepare(request)).catch(reasonOf); };

  /** Lets an item go out by itself at a date and time. Everything is checked now, and again when it goes out. */
  async function schedule({ date, time, ...request }) {
    if (!date || !time) throw new UserError('Pick a date and a time.');
    const { item, platform, text } = await prepare(request);
    const entry = cleanEntry({ ...settled(openEntry(item, platform)), date, time, scheduled: true }, Date.now());
    if (!entry.scheduled) throw new UserError('That time has already passed. Pick a later one, or publish it now.');
    entriesOf(item)[platform] = entry;
    saveCaption(item, text);
    save();
  }

  /** Sends a scheduled item whose time has come. Resolves to its job, or to null if it was moved or cancelled just now. */
  async function sendScheduled(id, platform) {
    const ready = await prepare({ id, platform });
    const entry = entriesOf(ready.item)?.[platform];
    return entry?.scheduled && !isAhead(entry, Date.now()) ? send(ready) : null;
  }

  /** Whether this item, on this platform, or anything at all, is being published. */
  const isBusy = (id, platform) => [...jobs.values()].some((j) => (!id || j.id === id) && (!platform || j.platform === platform) && j.status === 'working');

  return { check: checkById, start, schedule, sendScheduled, isBusy, jobs: () => [...jobs.values()] };
}
