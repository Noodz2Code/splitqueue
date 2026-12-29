// Changes to items: sorting, dates and posted marks. Each one can be undone.
import { dayDate } from '../../core/days.js';
import { openPosts } from '../../core/plan.js';
import { names, PLATFORMS, plural } from '../../core/platforms.js';
import { fmtDay, notice, undoable } from './dom.js';
import { finished, gliding, landed, ticked } from './motion.js';
import { find, lastTime, momentName, plainId, projectOf, rememberTime, render, today, ui } from './state.js';
import { api, apply } from './sync.js';

/** Saves [{ id, platform, value }], where value is an entry, see core/plan.js, or null to take the item off that platform. Resolves to true if it worked. */
async function change(changes, message) {
  const before = changes.map(({ id, platform }) => ({ id, platform, value: find(id)?.sorted[platform] || null }));
  if (!changes.length) return;
  try {
    let next;
    for (const project of new Set(changes.map((c) => projectOf(c.id)))) {
      const own = changes.filter((c) => projectOf(c.id) === project).map((c) => ({ ...c, id: plainId(c.id) }));
      next = await api('POST', '/api/items', { changes: own }, project);
    }
    gliding(() => apply(next));
    landed(new Set(changes.filter((c, i) => c.value?.date && c.value.date !== before[i].value?.date).map((c) => c.id)));
    ticked(new Set(changes.filter((c, i) => c.value?.posted && !before[i].value?.posted).map((c) => c.id)));
    new Set(changes.filter((c, i) => c.value?.posted && !before[i].value?.posted).map((c) => c.value.date)).forEach(finished);
    const text = typeof message === 'function' ? message(next) : message;
    undoable(['Undone', 'Redone'].includes(text) ? text : text + lostSchedules(changes, before), (again) => change(before, again));
    return true;
  } catch (e) { notice(e.message); render(); return false; }
}

/** Says it when something won't go out by itself any more, because it lost its date or was moved to a time that has passed. */
function lostSchedules(changes, before) {
  const lost = changes.filter(({ id, platform, value }, i) => before[i].value?.scheduled
    && (!value?.date || (value.scheduled && !value.posted && !find(id)?.sorted[platform]?.scheduled))).length;
  return !lost ? '' : changes.length === 1 ? '. It’s no longer scheduled' : `. ${lost} ${lost === 1 ? 'is' : 'are'} no longer scheduled`;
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

/** Puts every card on a day, or takes its date away when date is null. Without a time, each one keeps its own. A scheduled one stays scheduled. */
export function setDates(cards, date, time) {
  if (time) rememberTime(time);
  const changes = cards.flatMap(({ item, platforms }) => platforms.filter((p) => item.sorted[p]).map((platform) => {
    const { failed, ...entry } = item.sorted[platform]; // another time is another try
    return { id: item.id, name: item.name, platform, value: { ...entry, date, time: date ? time || entry.time || lastTime() : null } };
  })).filter(({ id, platform, value }) => {
    const now = find(id).sorted[platform];
    return now.date !== value.date || (time && now.time !== time);
  });
  const moved = [...new Set(changes.map((c) => c.id))];
  const one = moved.length === 1;
  const what = one ? changes[0].name : plural(moved.length, 'card');
  const where = one ? ` on ${names(changes.map((c) => c.platform))}` : '';
  const sameTime = date && new Set(changes.map((c) => c.value.time)).size === 1;
  return change(changes.map(({ id, platform, value }) => ({ id, platform, value })), (next) => {
    if (!date) return `${what} ${one ? 'has' : 'have'} no date${where}`;
    const scheduled = changes.every((c) => next.media.find((m) => m.id === c.id)?.sorted[c.platform]?.scheduled);
    return `${what} ${scheduled ? `${one ? 'is' : 'are'} now scheduled` : 'set'} for ${sameTime ? momentName(changes[0].value) : fmtDay(dayDate(date))}${where}`;
  });
}
export const setDate = (item, platforms, date, time) => setDates([{ item, platforms }], date, time);

/** Keeps the date, but it doesn't go out by itself any more. */
export function cancelSchedule(item, platform) {
  const { scheduled, ...value } = item.sorted[platform];
  return change([{ id: item.id, platform, value }], `${item.name} is no longer scheduled for ${PLATFORMS[platform]}`);
}

/** Marks every card posted, or not posted. */
export function setPosted(cards, on) {
  const marked = cards.flatMap(({ item, platforms }) => platforms.map((p) => ({ item, p }))).filter(({ item, p }) => Boolean(item.sorted[p].posted) !== on);
  const what = marked.length === 1 ? marked[0].item.name : plural(marked.length, 'card');
  return change(marked.map(({ item, p }) => ({ id: item.id, platform: p, value: { ...item.sorted[p], posted: on ? new Date().toISOString() : null } })),
    (next) => `${what} marked ${on ? 'posted' : 'not posted'}${marked.length === 1 ? ` on ${PLATFORMS[marked[0].p]}` : ''}${on && !openPosts(next.media).some((post) => post.date <= today()) ? '. Nothing else is due today' : ''}`);
}
