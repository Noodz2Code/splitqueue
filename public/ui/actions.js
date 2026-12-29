// Changes to items: sorting, dates and posted marks. Each one can be undone.
import { dayDate } from '../../core/days.js';
import { openPosts } from '../../core/plan.js';
import { names, PLATFORMS, plural } from '../../core/platforms.js';
import { fmtDay, notice, undoable } from './dom.js';
import { landed, ticked } from './motion.js';
import { find, plainId, projectOf, render, today, ui } from './state.js';
import { api, apply } from './sync.js';

/** Saves [{ id, platform, value }], where value is { date, posted }, or null to take the item off that platform. Resolves to true if it worked. */
export async function change(changes, message) {
  const before = changes.map(({ id, platform }) => ({ id, platform, value: find(id)?.sorted[platform] || null }));
  if (!changes.length) return;
  try {
    let next;
    for (const project of new Set(changes.map((c) => projectOf(c.id)))) {
      const own = changes.filter((c) => projectOf(c.id) === project).map((c) => ({ ...c, id: plainId(c.id) }));
      next = await api('POST', '/api/items', { changes: own }, project);
    }
    apply(next);
    landed(new Set(changes.filter((c, i) => c.value?.date && c.value.date !== before[i].value?.date).map((c) => c.id)));
    ticked(new Set(changes.filter((c, i) => c.value?.posted && !before[i].value?.posted).map((c) => c.id)));
    undoable(typeof message === 'function' ? message(next) : message, (text) => change(before, text));
    return true;
  } catch (e) { notice(e.message); render(); return false; }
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

// cards: [{ item, platforms }], because an item can have another date on each platform.

/** Puts every card on a day, or takes its date away when date is null. */
export function setDates(cards, date) {
  const moved = cards.map(({ item, platforms }) => ({ item, platforms: platforms.filter((p) => item.sorted[p] && item.sorted[p].date !== date) }))
    .filter(({ platforms }) => platforms.length);
  const what = moved.length === 1 ? moved[0].item.name : plural(moved.length, 'card');
  const where = moved.length === 1 ? ` on ${names(moved[0].platforms)}` : '';
  return change(moved.flatMap(({ item, platforms }) => platforms.map((p) => ({ id: item.id, platform: p, value: { ...item.sorted[p], date } }))),
    date ? `${what} set for ${fmtDay(dayDate(date))}${where}` : `${what} ${moved.length === 1 ? 'has' : 'have'} no date${where}`);
}
export const setDate = (item, platforms, date) => setDates([{ item, platforms }], date);

/** Marks every card posted, or not posted. */
export function setPosted(cards, on) {
  const marked = cards.flatMap(({ item, platforms }) => platforms.map((p) => ({ item, p }))).filter(({ item, p }) => Boolean(item.sorted[p].posted) !== on);
  const what = marked.length === 1 ? marked[0].item.name : plural(marked.length, 'card');
  return change(marked.map(({ item, p }) => ({ id: item.id, platform: p, value: { ...item.sorted[p], posted: on ? new Date().toISOString() : null } })),
    (next) => `${what} marked ${on ? 'posted' : 'not posted'}${marked.length === 1 ? ` on ${PLATFORMS[marked[0].p]}` : ''}${on && !openPosts(next.media).some((post) => post.date <= today()) ? '. Nothing else is due today' : ''}`);
}
