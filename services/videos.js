// TO BE REMOVED: the whole "Make video" feature. All of it came in with commit 2bf2e95, so undoing that takes it out.
// Makes one video of a project's images when the user asks for it, and keeps track of how far it is. The video is a new
// file in one of the project's folders, so the library finds it like any other. It isn't sorted and has no date.
import { isHeic } from '../adapters/media.js';
import { hash } from '../adapters/util.js';
import { UserError } from '../core/errors.js';
import { framesPerImage, imagesOf, totalSeconds, videoFolder, videoName, videoProblems } from '../core/video.js';
import { reasonOf } from './publishing.js';

let runs = 0; // counts every video, so the page can tell a new one from the last one

/** isPlanned(file): whether any project still knows something about a file with that path. */
export function createVideos({ store: { plan }, library, mediaCache, videoMaker, isPlanned }) {
  let job = null; // the last video: { run, status: working | done | failed | cancelled, progress, name, folder, id, error }
  let stop = null; // stops the one being made

  /** Starts making a video of these items, in this order, and returns. The progress is in progress(). */
  async function start({ items: ids, seconds, transition }) {
    if (!Array.isArray(ids) || !ids.length) throw new UserError('Select at least one image.');
    const { media } = await library.scan();
    const items = ids.map((id) => media.find((m) => m.id === id));
    if (items.includes(undefined)) throw new UserError('Some of these images are no longer in your folders.', 404);
    const [problem] = videoProblems(items, { seconds, transition });
    if (problem) throw new UserError(problem);
    if (job?.status === 'working') throw new UserError('Another video is being made in this workspace. Wait until it’s finished, or cancel it.');

    const images = imagesOf(items);
    const folder = videoFolder(plan.folders, images[0].path);
    const abort = new AbortController();
    const making = videoMaker.begin(folder, abort.signal);
    stop = () => abort.abort();
    job = { run: ++runs, status: 'working', progress: 0, name: videoName(items), folder };
    make(job, making, images, { seconds, fade: transition === 'crossfade' });
  }

  async function make(mine, making, images, { seconds, fade }) {
    const steps = 2 * images.length + 1;
    let done = 0;
    const step = () => { mine.progress = ++done / steps; };
    let result;
    try {
      for (const [i, image] of images.entries()) { await addImage(making, i, image); step(); }
      for (const i of images.keys()) { await making.addClip(i, framesPerImage(seconds), fade && i < images.length - 1); step(); }
      // A plan that's left from a deleted video would give this one its platforms and dates.
      const file = await making.finish(images.length, totalSeconds(images.length, seconds), mine.name, isPlanned);
      result = { status: 'done', progress: 1, id: hash(file), name: file.split('/').pop() };
    } catch (e) {
      result = e.name === 'AbortError' ? { status: 'cancelled' } : { status: 'failed', error: problemOf(e) };
    }
    try { making.close(); } catch (e) { console.error(`Could not clean up after a video: ${e.message}`); }
    Object.assign(mine, result);
  }

  async function addImage(making, i, image, again) {
    const now = again || image;
    try { await making.addImage(i, isHeic(now) ? await mediaCache.jpegOf(now) : now.path); }
    catch (e) {
      if (e.name === 'AbortError' || e.full) throw e;
      const found = await library.locate(image);
      if (!found) throw new UserError(`${image.name} was moved out of your folders or deleted. No video was made.`);
      if (!again && found.path !== image.path) return addImage(making, i, image, found); // it was only renamed
      if (e instanceof UserError) throw e;
      console.error(`Could not read ${now.path}: ${String(e.stderr || e.message).trim().split('\n').pop()}`);
      throw new UserError(`${now.name} could not be read. Take it out, or save it again in another app. No video was made.`);
    }
  }

  const problemOf = (e) => (e.full || e.code === 'ENOSPC' ? 'There isn’t enough space on the disk. No video was made.'
    : ['ENOENT', 'EACCES', 'EROFS'].includes(e.code) ? 'The folder for the video can’t be reached any more. No video was made.' : reasonOf(e));

  /** Without progress, for the page's state. That way the page isn't drawn again for each step. */
  function status() {
    if (!job) return null;
    const { progress, ...rest } = job;
    return rest;
  }

  return { start, status, progress: () => job, cancel: () => { if (job?.status === 'working') stop(); } };
}
