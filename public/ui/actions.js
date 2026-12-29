// Changes to items: sorting, dates and posted marks. Each one can be undone.
import { dayDate } from '../../core/days.js';
import { names, PLATFORMS, plural } from '../../core/platforms.js';
import { fmtDay, notice, undoable } from './dom.js';
import { find, plainId, projectOf, render, ui } from './state.js';
import { api, apply } from './sync.js';

/** Saves [{ id, platform, value }], all in one project, where value is { date, posted }, or null to take the item off that platform. */
export async function change(changes, message) {
  const before = changes.map(({ id, platform }) => ({ id, platform, value: find(id)?.sorted[platform] || null }));
  if (!changes.length) return;
  try {
    const next = await api('POST', '/api/items', { changes: changes.map((c) => ({ ...c, id: plainId(c.id) })) }, projectOf(changes[0].id));
    apply(next);
    undoable(typeof message === 'function' ? message(next) : message, (text) => change(before, text));
  } catch (e) { notice(e.message); render(); }
}

/** Turns a platform on for every given item, or off if they all have it already. */
export function toggleSort(ids, platform) {
  const items = ids.map(find).filter(Boolean);
  const off = items.every((m) => m.sorted[platform]);
  const affected = off ? items : items.filter((m) => !m.sorted[platform]);
  affected.forEach((m) => ui.justSorted.add(m.id));
  const what = affected.length === 1 ? affected[0].name : plural(affected.length, 'item');
  if (off) { change(affected.map((m) => ({ id: m.id, platform, value: null })), `${what} removed from ${PLATFORMS[platform]}`); return; }
  // If it was on this platform before, the server brings back the date and posted mark it had.
  change(affected.map((m) => ({ id: m.id, platform, value: { date: null, posted: null }, restore: true })), (next) => {
    const back = next.media.filter((m) => affected.some((a) => a.id === m.id) && (m.sorted[platform]?.date || m.sorted[platform]?.posted)).length;
    return `${what} sorted to ${PLATFORMS[platform]}${back ? '. Earlier dates and posted marks are back' : ''}`;
  });
}

export function setDate(item, platforms, date) {
  const moved = platforms.filter((p) => item.sorted[p].date !== date);
  change(moved.map((p) => ({ id: item.id, platform: p, value: { ...item.sorted[p], date } })),
    date ? `${item.name} set for ${fmtDay(dayDate(date))} on ${names(moved)}` : `${item.name} has no date on ${names(moved)}`);
}

export function setPosted(item, platform, on) {
  change([{ id: item.id, platform, value: { ...item.sorted[platform], posted: on ? new Date().toISOString() : null } }],
    `${item.name} marked ${on ? 'posted' : 'not posted'} on ${PLATFORMS[platform]}`);
}
