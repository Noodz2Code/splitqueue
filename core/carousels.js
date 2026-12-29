// Carousels: several files that are sorted, dated and posted as one item, in order. Their own entries in the plan stay
// untouched while they're grouped, and ungrouping hands the carousel's dates, posted marks and caption down to each file.
import { UserError } from './errors.js';
import { KEYS } from './platforms.js';
import { cleanCaption, cleanEntry, isEmpty, setCaption, settled } from './plan.js';

const baseName = (file) => file.split(/[\\/]/).pop();
export const withoutExtension = (name) => name.replace(/(.)\.[^.]*$/, '$1');

/**
 * Works out the carousels after swapping the ones in remove for the ones in add. That covers making, editing, merging,
 * ungrouping and undo. The plan isn't changed. Each one in add is { id, name?, files?, hidden?, sorted?, caption? }, where hidden
 * lists the files the page couldn't see. Anything left out of an edit stays as it is.
 */
export function swapGroups(plan, remove, add, now) {
  const kept = plan.groups.filter((g) => !remove.includes(g.id));
  const taken = new Set(kept.flatMap((g) => g.files));
  for (const { id, name, files: chosen, hidden = [], sorted, caption } of add) {
    if (kept.some((g) => g.id === id)) throw new UserError('Invalid carousel.');
    const old = replaced(plan, remove, id);
    if (!chosen && !old) throw new UserError('Invalid carousel.');
    const files = chosen ? [...chosen, ...hidden] : [...old.files];
    if (files.length < 2) throw new UserError('A carousel needs at least two items.');
    for (const file of files) {
      if (taken.has(file)) throw new UserError(`${baseName(file)} is already in a carousel.`);
      taken.add(file);
    }
    const clean = old && sorted === undefined ? old.sorted : {};
    for (const p of KEYS) if (sorted?.[p]) clean[p] = cleanEntry(sorted[p], now);
    const text = caption === undefined ? old?.caption : cleanCaption(caption);
    kept.push({ id, name: String(name || old?.name || '').trim().slice(0, 120) || withoutExtension(baseName(files[0])), files, sorted: clean, ...(text && { caption: text }), removed: old?.removed });
  }
  return { groups: kept, dropped: plan.groups.filter((g) => !kept.some((k) => k.id === g.id)), taken };
}

/** The carousel that one in add takes the place of, if any. */
export const replaced = (plan, remove, id) => plan.groups.find((g) => g.id === id && remove.includes(id));

/**
 * Gives a carousel's plan to its files, so taking it apart doesn't lose dates or posted marks. Returns what undo needs.
 * None of them stays scheduled, because one post would become several.
 */
export function handDown(plan, group, files) {
  const before = {};
  for (const file of files) {
    before[file] = { item: plan.items[file], removed: plan.removed[file], caption: plan.captions[file] };
    if (group.caption) plan.captions[file] = group.caption;
    const item = { ...plan.items[file] };
    for (const [platform, entry] of Object.entries(group.sorted)) {
      const own = item[platform];
      if (own?.posted || (own && !entry.date && !entry.posted)) continue; // the file's own plan says more
      item[platform] = entry;
    }
    for (const platform of Object.keys(item)) item[platform] = settled(item[platform]);
    const removed = { ...group.removed, ...plan.removed[file] };
    for (const platform of Object.keys(item)) delete removed[platform];
    if (isEmpty(item)) delete plan.items[file]; else plan.items[file] = item;
    if (isEmpty(removed)) delete plan.removed[file]; else plan.removed[file] = removed;
  }
  return { before, removed: group.removed };
}

/** Puts back what handDown changed. currentPath says where a file is now, in case it was renamed since. */
export function undoHandDown(plan, group, old, currentPath) {
  group.removed = old.removed;
  for (const [was, { item, removed, caption }] of Object.entries(old.before)) {
    const file = currentPath(was);
    if (item) plan.items[file] = item; else delete plan.items[file];
    if (removed) plan.removed[file] = removed; else delete plan.removed[file];
    setCaption(plan, { file }, caption);
  }
}

/** The plan for a new carousel made of these items, some of which may be carousels themselves. It isn't scheduled, even if they were. */
export function combineSorted(items) {
  const sorted = {};
  for (const p of KEYS) {
    // Files posted one by one don't make a posted carousel. The exact same posted time on all of them means they were one before.
    const first = items[0].sorted[p];
    if (first?.posted && items.every((m) => m.sorted[p]?.posted === first.posted)) { sorted[p] = first; continue; }
    const entries = items.filter((m) => m.sorted[p])
      .map(({ kind, sorted: { [p]: own } }) => (kind === 'carousel' ? own : { date: own.date, posted: null, ...(own.time && { time: own.time }) }));
    if (entries.length) sorted[p] = settled(entries.find((e) => e.date) || entries[0]);
  }
  return sorted;
}
