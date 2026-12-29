// The plan, and the rules for changing it. Nothing here reads files, talks to the network or looks at the clock.
// What's saved is { version: 3, projects: [project, ...], reminder }, with at least one project.
// reminder: { time: 'HH:MM' | null, last: 'YYYY-MM-DD' | null }, the daily notification and the last day it was dealt with
// A project is what the page calls a workspace. Each one is a plan of its own, and that's what "plan" means everywhere else in core/. Two projects can share a
// folder without sharing dates or posted marks. A project is
// {
//   id, name,
//   folders: [{ id, path }],
//   items: { filePath: { platform: entry } },
//   groups: [{ id, name, files: [filePath, ...], sorted: { platform: entry }, removed? }], see carousels.js
//   removed: { filePath: { platform: entry } }, what a platform held when it was switched off, so switching it on restores it
//   files: { filePath: { size, mtime, ino, mark } }, how to recognise a planned file after it's renamed or moved
// }
// An entry is { date: 'YYYY-MM-DD' | null, posted: isoDate | null, caption?, link? }. A platform having one means the
// file is sorted to it. Each platform has its own date and posted mark.
import { isDay } from './days.js';
import { UserError } from './errors.js';
import { KEYS } from './platforms.js';

const TWO_YEARS = 2 * 366 * 864e5;
export const isEmpty = (o) => !o || !Object.keys(o).length;

export const VERSION = 3;
/** What a page can show instead of one project: every project together, or the start page where you select one. */
export const ALL = 'all';
export const HOME = 'home';
export const newProject = (id, name) => ({ id, name, folders: [], items: {}, groups: [], removed: {}, files: {} });

/** Turns whatever was saved, or nothing, into everything the app keeps. firstId is for the project it makes if there are none. */
export function openPlan(saved, firstId) {
  if (saved?.version === VERSION) return saved;
  const old = saved || {};
  const project = newProject(firstId, 'My workspace');
  if (saved && !saved.version) { // version 1 kept platforms per folder and only posted marks per file
    project.folders = old.folders.map(({ id, path }) => ({ id, path }));
    for (const [file, marks] of Object.entries(old.posted)) {
      project.items[file] = Object.fromEntries(Object.entries(marks).map(([p, at]) => [p, { date: at.slice(0, 10), posted: at }]));
    }
  } else { // version 2 was a single project
    for (const key of ['folders', 'items', 'groups', 'removed', 'files']) if (old[key]) project[key] = old[key];
  }
  return { version: VERSION, projects: [project], reminder: old.reminder || { time: '09:00', last: null } };
}

/** Checks a name for a project. id is the project being renamed, if it's not a new one. */
export function projectName(projects, typed, id) {
  const name = String(typed || '').trim().slice(0, 60);
  if (!name) throw new UserError('Give the workspace a name.');
  if (projects.some((p) => p.id !== id && p.name.toLowerCase() === name.toLowerCase())) throw new UserError(`You already have a workspace called ${name}.`);
  return name;
}

// ---------- reading an item: { sorted: { platform: entry } }

export const platformsOf = (item) => KEYS.filter((p) => item.sorted[p]);
export const undated = (item) => platformsOf(item).filter((p) => !item.sorted[p].date);
export const isLate = ({ date, posted }, today) => Boolean(date) && !posted && date < today;

// ---------- entries

export const cleanLink = (link) => (/^https:\/\/(www\.)?(facebook|instagram)\.com\//.test(link || '') ? link : undefined);

/** Checks one platform entry from the page: null (not sorted there) or { date, posted, caption, link }. */
export function cleanEntry(value, now) {
  if (value === null) return null;
  const { date = null, posted = null, caption, link } = value || {};
  if (date !== null) {
    if (!isDay(date)) throw new UserError('That is not a valid date.');
    if (Math.abs(Date.parse(date) - now) > TWO_YEARS) throw new UserError('Pick a date within two years of today.');
  }
  if (posted !== null && Number.isNaN(Date.parse(posted))) throw new UserError('That is not a valid posted time.');
  return { date, posted, caption: caption ? String(caption).slice(0, 60000) : undefined, link: cleanLink(link) };
}

/**
 * Sorts a file or a carousel to a platform, or takes it off when entry is null.
 * restore: bring back what the platform held before it was switched off, if anything.
 */
export function setEntry(plan, { group, file }, platform, entry, restore) {
  const sorted = group ? group.sorted : (plan.items[file] ||= {});
  const removed = group ? (group.removed ||= {}) : (plan.removed[file] ||= {});
  if (entry) {
    sorted[platform] = (restore && removed[platform]) || entry;
    delete removed[platform];
  } else {
    // One click takes an item off a platform, so its date, posted mark and caption are kept for when it goes back on.
    const { date, posted, caption, link } = sorted[platform] || {};
    if (date || posted || caption || link) removed[platform] = sorted[platform];
    delete sorted[platform];
  }
  if (!group && isEmpty(sorted)) delete plan.items[file];
  if (!group && isEmpty(removed)) delete plan.removed[file];
}

/** The entry of something that was just published. The planned date stays. Without one, the day it went out is the date. */
export const postedEntry = (old, { caption, link, today, at }) => (
  { ...old, date: old?.date || today, posted: at, caption: caption || undefined, link: cleanLink(link) });

// ---------- files

/** Every file the plan says something about. */
export const plannedFiles = (plan) => new Set([
  ...Object.keys(plan.items).filter((f) => !isEmpty(plan.items[f])), ...Object.keys(plan.removed), ...plan.groups.flatMap((g) => g.files),
]);

/** Hands everything known about a file to its new path. */
export function moveFile(plan, from, to) {
  for (const store of [plan.items, plan.removed, plan.files]) {
    if (store[from]) { store[to] = store[from]; delete store[from]; }
  }
  for (const group of plan.groups) group.files = group.files.map((f) => (f === from ? to : f));
}

/** Given the planned files that are missing, lists the files and carousels to tell the user about. */
export function lostItems(plan, missing) {
  const grouped = new Set(plan.groups.flatMap((g) => g.files));
  return [
    ...[...missing].filter((f) => !grouped.has(f) && !isEmpty(plan.items[f])).map((file) => ({ file, platforms: Object.keys(plan.items[file]) })),
    ...plan.groups.filter((g) => g.files.every((f) => missing.has(f)))
      .map((g) => ({ group: g.id, name: g.name, file: g.files[0], platforms: Object.keys(g.sorted) })),
  ];
}
