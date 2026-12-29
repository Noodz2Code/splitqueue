// What's in one project's folders. It also follows files that are renamed or moved, because the plan is saved by path.
import path from 'node:path';
import { describe, isGone, listMedia, resolveFolder, sampleContent } from '../adapters/files.js';
import { hash } from '../adapters/util.js';
import { UserError } from '../core/errors.js';
import { lostItems, moveFile, plannedFiles } from '../core/plan.js';

export const newestFirst = (a, b) => b.created - a.created || a.name.localeCompare(b.name);

/** plan: the project. */
export function createLibrary({ plan, save }) {
  let mediaById = new Map();
  const moved = new Map();    // old path -> new path, for requests and publishing that began before the move
  const movedIds = new Map(); // the same, by id
  const samples = new Map();  // path -> { size, mtime, mark }
  const listeners = [];
  const follow = (map, key) => { while (map.has(key)) key = map.get(key); return key; };

  // ---------- scanning

  /** Reads the folders again. Resolves to { folders, lost, media }, newest first, with each carousel as one item. */
  async function scan() {
    const media = new Map();
    const folders = [];
    for (const folder of plan.folders) {
      const files = await listMedia(folder.path).catch(() => null);
      folders.push({ ...folder, missing: !files, count: files?.length || 0 });
      for (const file of files || []) {
        if (media.has(hash(file))) continue; // the file is inside two added folders
        const item = await describe(file);
        if (item) media.set(item.id, item);
      }
    }
    mediaById = media;
    const lost = await followFiles(media, folders);
    return { folders, lost, media: withCarousels(media) };
  }

  function withCarousels(media) {
    const grouped = new Set(plan.groups.flatMap((g) => g.files));
    const carousels = [];
    for (const group of plan.groups) {
      const slides = group.files.map((f) => media.get(hash(f))).filter(Boolean);
      if (!slides.length) continue; // its folder was removed or is offline; it returns with the files
      carousels.push({
        id: group.id, kind: 'carousel', name: group.name, sorted: group.sorted, caption: group.caption || '', folder: slides[0].folder,
        created: Math.max(...slides.map((m) => m.created)), slides, missing: group.files.length - slides.length,
      });
    }
    return [...media.values()]
      .filter((m) => !grouped.has(m.path))
      .map((m) => ({ ...m, sorted: plan.items[m.path] || {}, caption: plan.captions[m.path] || '' }))
      .concat(carousels)
      .sort(newestFirst);
  }

  // ---------- following renamed and moved files
  // A planned file that disappears is looked for among the files that have no plan.

  async function contentMark({ path: file, size, mtime }) {
    if (!size) return null;
    const known = [plan.files[file], samples.get(file)].find((k) => k && k.size === size && k.mtime === mtime);
    if (known) return known.mark;
    const mark = await sampleContent(file, size);
    samples.set(file, { size, mtime, mark });
    return mark;
  }

  function recordMove(from, to) {
    moveFile(plan, from, to);
    const [oldId, newId] = [hash(from), hash(to)];
    moved.delete(to); // moved back again, so the two can't point at each other
    movedIds.delete(newId);
    moved.set(from, to);
    movedIds.set(oldId, newId);
    for (const listener of listeners) listener(oldId, newId);
  }

  /** The files without a plan that look like the missing ones, best match first. */
  async function findMatches(gone, planned, media, folders) {
    if (!gone.length) return [];
    const offline = folders.filter((f) => f.missing).map((f) => path.join(f.path, path.sep));
    const spare = new Map(); // size -> files without a plan
    for (const m of media.values()) if (!planned.has(m.path)) spare.set(m.size, [...(spare.get(m.size) || []), m]);
    const matches = [];
    for (const file of gone) {
      const old = plan.files[file];
      for (const m of (old && spare.get(old.size)) || []) {
        const sameFile = m.ino === old.ino;
        // An unplugged drive isn't a move: a copy elsewhere must not take over the plan. A renamed folder keeps its files' inodes.
        if (offline.some((dir) => file.startsWith(dir)) && !sameFile) continue;
        if (await contentMark(m).catch(() => null) !== old.mark) continue;
        matches.push({ file, to: m.path, rank: sameFile ? 0 : m.name === path.basename(file) ? 1 : 2 });
      }
    }
    return matches.sort((a, b) => a.rank - b.rank);
  }

  /** Moves plans to files that were renamed or moved, and returns the planned items that still can't be found. */
  async function followFiles(media, folders) {
    const planned = plannedFiles(plan);
    const seen = {};
    const gone = [];
    for (const file of planned) {
      const m = media.get(hash(file));
      if (!m) { if (await isGone(file)) gone.push(file); continue; }
      const mark = await contentMark(m).catch(() => null);
      if (mark) seen[file] = { size: m.size, mtime: m.mtime, ino: m.ino, mark };
    }
    const matches = await findMatches(gone, planned, media, folders);

    // No waiting from here on, so nothing else can change the plan halfway through.
    for (const m of media.values()) if (moved.has(m.path)) { moved.delete(m.path); movedIds.delete(m.id); } // the old name is in use again
    let changed = false;
    const now = plannedFiles(plan);
    for (const { file, to } of matches) {
      if (!now.has(file) || now.has(to)) continue;
      recordMove(file, to);
      now.delete(file);
      now.add(to);
      changed = true;
    }
    for (const file of now) {
      if (seen[file] && JSON.stringify(seen[file]) !== JSON.stringify(plan.files[file])) { plan.files[file] = seen[file]; changed = true; }
    }
    for (const file of Object.keys(plan.files)) if (!now.has(file)) { delete plan.files[file]; changed = true; }
    if (changed) save();

    const listed = folders.filter((f) => !f.missing).map((f) => path.join(f.path, path.sep));
    const missing = new Set(gone.filter((f) => now.has(f) && listed.some((dir) => f.startsWith(dir))));
    return lostItems(plan, missing).map(({ group, name, file, platforms }) => (
      { key: group || hash(file), name: name ?? path.basename(file), folder: path.dirname(file), platforms }));
  }

  // ---------- looking things up

  /** One file by its id, also when the page still uses the id from before a rename. */
  async function findMedia(id) {
    if (!mediaById.has(id)) await scan();
    const item = mediaById.get(id) || mediaById.get(follow(movedIds, id));
    if (!item) throw new UserError('That file is no longer in your folders.', 404);
    return item;
  }

  /** Where a file is by now, also when it was renamed since. Null if it's no longer in the folders. */
  async function locate({ path: file, ino, size, mtime }) {
    await scan();
    return mediaById.get(hash(file)) || [...mediaById.values()].find((m) => m.ino === ino && m.size === size && m.mtime === mtime) || null;
  }

  /** One file or carousel by its id, with its plan. */
  async function findItem(id) {
    const item = (await scan()).media.find((m) => m.id === id);
    if (!item) throw new UserError('That item is no longer in your folders.', 404);
    return item;
  }

  // ---------- folders

  async function addFolder(typed) {
    const dir = await resolveFolder(typed);
    if (plan.folders.some((f) => f.path === dir)) throw new UserError('That folder is already added.');
    plan.folders.push({ id: hash(dir), path: dir });
    save();
  }

  function removeFolder(id) {
    plan.folders = plan.folders.filter((f) => f.id !== id); // items stay saved, so re-adding restores them
    save();
  }

  return {
    scan, findMedia, findItem, locate, addFolder, removeFolder,
    has: (id) => mediaById.has(id),
    isVisible: (file) => mediaById.has(hash(file)),
    currentPath: (file) => follow(moved, file),
    /** Calls listener(oldId, newId) whenever a planned file turns out to have moved. */
    onMove: (listener) => { listeners.push(listener); },
  };
}
