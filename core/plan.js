// The plan, and the rules for changing it. Nothing here reads files, talks to the network or looks at the clock.
// What's saved is { version, projects: [project, ...], reminder }, with at least one project. upgrade.js opens it, also when it's from an older splitqueue.
// reminder: { time: 'HH:MM' | null, last: 'YYYY-MM-DD' | null }, the daily notification and the last day it was dealt with
// A project is what the page calls a workspace. Each one is a plan of its own, and that's what "plan" means everywhere else in core/. Two projects can share a
// folder without sharing dates or posted marks. A project is
// {
//   id, name,
//   folders: [{ id, path }],
//   items: { filePath: { platform: entry } },
//   captions: { filePath: text }, one for every platform
//   groups: [{ id, name, files: [filePath, ...], sorted: { platform: entry }, caption?, removed? }], see carousels.js
//   removed: { filePath: { platform: entry } }, what a platform held when it was switched off, so switching it on restores it
//   files: { filePath: { size, mtime, ino, mark } }, how to recognise a planned file after it's renamed or moved
// }
// An entry is { date: 'YYYY-MM-DD' | null, time?: 'HH:MM', posted: isoDate | null, link?, sent?, scheduled?, sending?, failed? }.
// A platform having one means the file is sorted to it. Each platform has its own date, time and posted mark. Everything
// with a date that isn't posted yet has a time.
//   sent       when it went to the TikTok inbox as a draft
//   scheduled  true: it's sent by itself at its date and time, see services/scheduling.js
//   sending    true: it's being sent right now, so if it's still there after a restart, nobody knows whether it went out
//   failed     why a scheduled one didn't go out
import { isDay, isTime, momentOf } from './days.js';
import { UserError } from './errors.js';
import { KEYS } from './platforms.js';

const TWO_YEARS = 2 * 366 * 864e5;
export const DEFAULT_TIME = '18:00'; // for a date that comes without one
export const isEmpty = (o) => !o || !Object.keys(o).length;

/** What a page can show instead of one project: every project together, or the start page where you select one. */
export const ALL = 'all';
export const HOME = 'home';
export const newProject = (id, name) => ({ id, name, folders: [], items: {}, captions: {}, groups: [], removed: {}, files: {} });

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
/** What's still to be posted, soonest first, as { item, date, time, failed, scheduled, platforms }. Platforms with the same date and time, and just as far, go together. */
export function openPosts(items) {
  const posts = new Map();
  for (const item of items) {
    for (const p of platformsOf(item)) {
      const { date, time, posted, failed, scheduled } = item.sorted[p];
      if (!date || posted) continue;
      const key = `${date} ${time} ${Boolean(failed)} ${Boolean(scheduled)} ${item.id}`;
      if (!posts.has(key)) posts.set(key, { item, date, time, failed: Boolean(failed), scheduled: Boolean(scheduled), platforms: [] });
      posts.get(key).platforms.push(p);
    }
  }
  return [...posts.values()].sort(byTime);
}
/** Sorts things with a date and a time, soonest first. */
export const byTime = (a, b) => `${a.date} ${a.time || ''}`.localeCompare(`${b.date} ${b.time || ''}`);
/** Its day is over, or it was scheduled and didn't go out. */
export const isLate = ({ date, posted, failed }, today) => Boolean(date) && !posted && (Boolean(failed) || date < today);
/** Whether its date and time are still to come. */
export const isAhead = ({ date, time }, now) => Boolean(date && time) && momentOf(date, time) > now;
/** Whether it should go out today, or should have already. */
export const isDue = ({ date, posted }, today) => Boolean(date) && !posted && date <= today;

// ---------- entries

const cleanLink = (link) => (/^https:\/\/(www\.)?(facebook|instagram)\.com\//.test(link || '') ? link : undefined);

/** An entry without anything about sending it, for when that's over or no longer holds. */
export function settled({ scheduled, sending, failed, ...entry }) { return entry; }

/** Checks one platform entry from the page: null (not sorted there), or an entry. One that's posted, or whose time has passed, isn't scheduled any more. */
export function cleanEntry(value, now) {
  if (value === null) return null;
  const { date = null, time, posted = null, link, sent, scheduled, failed } = value || {};
  if (date !== null) {
    if (!isDay(date)) throw new UserError('That is not a valid date.');
    if (Math.abs(Date.parse(date) - now) > TWO_YEARS) throw new UserError('Pick a date within two years of today.');
  }
  if (posted !== null && Number.isNaN(Date.parse(posted))) throw new UserError('That is not a valid posted time.');
  if (time != null && !isTime(time)) throw new UserError('That is not a valid time.');
  const entry = { date, posted, link: cleanLink(link), ...(sent && !Number.isNaN(Date.parse(sent)) && { sent: String(sent) }) };
  if (date && (time || !posted)) entry.time = time || DEFAULT_TIME;
  if (scheduled === true && !posted && isAhead(entry, now)) entry.scheduled = true;
  else if (failed && date && !posted) entry.failed = String(failed).slice(0, 500);
  return entry;
}

export const cleanCaption = (text) => String(text || '').trim().slice(0, 60000);

/** Gives a file or a carousel its caption, which every platform shares. An empty one is taken away. */
export function setCaption(plan, { group, file }, text) {
  const [holder, key] = group ? [group, 'caption'] : [plan.captions, file];
  const caption = cleanCaption(text);
  if (caption) holder[key] = caption; else delete holder[key];
}

/**
 * Sorts a file or a carousel to a platform, or takes it off when entry is null.
 * restore: bring back what the platform held before it was switched off, if anything.
 */
export function setEntry(plan, { group, file }, platform, entry, restore) {
  const sorted = group ? group.sorted : (plan.items[file] ||= {});
  const removed = group ? (group.removed ||= {}) : (plan.removed[file] ||= {});
  if (entry) {
    const old = sorted[platform];
    // An Undo from before it went out, or failed to, mustn't schedule it once more.
    if (entry.scheduled && old && (old.failed || old.link !== entry.link || old.sent !== entry.sent)) delete entry.scheduled;
    sorted[platform] = (restore && removed[platform]) || entry;
    delete removed[platform];
  } else {
    // One click takes an item off a platform, so its date and posted mark are kept for when it goes back on.
    // It isn't scheduled any more, so switching it on again can't publish anything.
    const { date, posted, link, sent } = sorted[platform] || {};
    if (date || posted || link || sent) removed[platform] = settled(sorted[platform]);
    delete sorted[platform];
  }
  if (!group && isEmpty(sorted)) delete plan.items[file];
  if (!group && isEmpty(removed)) delete plan.removed[file];
}

/** The entry of something that was just published. The planned date stays. Without one, the day it went out is the date. */
export const postedEntry = (old, { link, today, at }) => (
  { ...settled(old || {}), date: old?.date || today, posted: at, link: cleanLink(link) });
/** The entry of something that just went out as a draft. It isn't posted yet: the user does that, and ticks Posted. */
export const sentEntry = (old, { at }) => ({ ...settled(old || {}), sent: at });
export const sendingEntry = (old) => ({ ...settled(old), sending: true });
/** What went wrong stays on the entry until it's sent again or gets another time. */
export const failedEntry = (old, reason) => ({ ...settled(old), failed: reason });

// ---------- files

/** Every file the plan says something about. */
export const plannedFiles = (plan) => new Set([
  ...Object.keys(plan.items).filter((f) => !isEmpty(plan.items[f])), ...Object.keys(plan.removed), ...Object.keys(plan.captions), ...plan.groups.flatMap((g) => g.files),
]);

/** Hands everything known about a file to its new path. */
export function moveFile(plan, from, to) {
  for (const store of [plan.items, plan.captions, plan.removed, plan.files]) {
    if (store[from]) { store[to] = store[from]; delete store[from]; }
  }
  for (const group of plan.groups) group.files = group.files.map((f) => (f === from ? to : f));
}

/** Given the planned files that are missing, lists the files and carousels to tell the user about. */
export function lostItems(plan, missing) {
  const grouped = new Set(plan.groups.flatMap((g) => g.files));
  return [
    ...[...missing].filter((f) => !grouped.has(f) && (!isEmpty(plan.items[f]) || plan.captions[f]))
      .map((file) => ({ file, platforms: Object.keys(plan.items[file] || {}) })),
    ...plan.groups.filter((g) => g.files.every((f) => missing.has(f)))
      .map((g) => ({ group: g.id, name: g.name, file: g.files[0], platforms: Object.keys(g.sorted) })),
  ];
}
