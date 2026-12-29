// The timeline: one row per platform, one column per day.
import { dayDate } from '../../core/days.js';
import { platformsOf, undated } from '../../core/plan.js';
import { KEYS, names, PLATFORMS, plural } from '../../core/platforms.js';
import { byPlatformAndDay, datedPosts, daysAround, latePosts, waitingItems } from '../../core/timeline.js';
import { setDates, setPosted } from './actions.js';
import { brandIcon, clockIcon, fmtClock, fmtDay, fmtWeekday, h } from './dom.js';
import { startCardDrag } from './drag.js';
import { about, brands, button, dateInput, entryName, filterBar, flag, layoutBar, nameButton, postedBox, sizeSlider, thumb, warningText } from './parts.js';
import { cardKey, donePicking, keepPicked, pickAll, pickBar, pickButton, pickCircle, pickedCards } from './picking.js';
import { guideStrip } from './guide.js';
import { openReminder } from './reminder.js';
import { go, inAll, isOverdue, projectName, projectOf, render, today, ui } from './state.js';
import { ofType, showAllTypes, typeBar, typeName } from './types.js';

const DAYS_BEFORE = 14;
const DAYS_AFTER = 60;

/**
 * One item, as a picture or as a line of the list.
 * dated: it's for one platform's date. inLate: it's in the overdue list, where the platform and day need saying.
 */
function card(item, platforms, dated, inLate) {
  const platform = dated ? platforms[0] : null;
  const entry = item.sorted[platform];
  const slot = inLate ? `late-${platform}` : platform || 'tray';
  const key = cardKey(item, platform);
  const list = ui.layout.timeline === 'list';
  const late = platform && isOverdue(entry);
  const classes = [
    'card', list ? 'line' : 'picture', platform && entry.posted && 'posted', late && 'overdue', item.id === ui.selected && 'selected', ui.picked.has(key) && 'picked',
  ];
  const link = (on) => () => document.querySelectorAll(`.card[data-id="${item.id}"]`).forEach((c) => c.classList.toggle('linked', on));

  const name = nameButton(item, slot);
  const project = inAll() && projectName(projectOf(item.id));
  const when = late && h('span', { class: 'when' }, inLate ? [brands(platforms), `${fmtDay(dayDate(entry.date))}${entry.failed ? ', failed' : ''}`] : entry.failed ? 'Failed' : 'Overdue');
  const clock = platform && entry.time && !entry.posted && !inLate
    && h('span', { class: 'clock', title: entry.scheduled ? 'Scheduled. It goes out by itself.' : 'Not scheduled' }, entry.scheduled && clockIcon(), fmtClock(entry.time));
  const posted = platform && postedBox(item, platform, inLate ? 'late' : 'card');
  if (posted) posted.inert = Boolean(ui.picking); // a click on it picks the card too

  return h('article', {
    class: classes.filter(Boolean).join(' '), 'aria-label': cardSays(item, platform), 'data-id': item.id, 'data-pick': key,
    onmouseenter: link(true), onmouseleave: link(false), onpointerdown: (e) => startCardDrag(e, item, platforms),
  },
  h('div', { class: 'frame' }, thumb(item, slot), !list && about(item, name), flag([...(entry?.failed ? [entry.failed] : []), ...warningText(item, platforms)]),
    pickCircle(key, platform ? `${item.name} on ${PLATFORMS[platform]}` : item.name)),
  h('div', { class: 'info' }, list && name, inAll() && h('span', { class: 'from', title: project }, project), list && clock, list && when, !platform && brands(platforms),
    !list && (posted || when) && h('div', { class: 'state' }, posted, clock, when)),
  list && posted);
}

/** A card for someone who can't see which row and column it's in. */
function cardSays(item, platform) {
  if (!platform) return `${item.name}, no date yet for ${names(undated(item))}`;
  const entry = item.sorted[platform];
  return `${item.name}, ${PLATFORMS[platform]}, ${entry.posted ? `${fmtDay(dayDate(entry.date))}, posted` : entryName(entry)}`;
}

export function timelinePage() {
  const media = ofType('timeline', ui.state.media);
  const posts = datedPosts(media);
  const waiting = waitingItems(media);
  const nothing = !waiting.length && !posts.length;
  const days = daysAround(posts, today(), { before: DAYS_BEFORE, after: DAYS_AFTER, room: 7 });
  const grid = dayGrid(days, posts);
  const tray = trayPart(waiting, posts, nothing);
  const late = latePart(latePosts(posts, today()));
  const shown = [grid, tray, late].filter(Boolean).flatMap((part) => [...part.querySelectorAll('[data-pick]')]);
  keepPicked(shown.map((el) => el.dataset.pick));
  return [
    timelineBar(),
    h('div', { class: 'toolbar' }, (!nothing || typeName('timeline')) && filters(posts),
      h('div', { class: 'end' }, ui.layout.timeline === 'pictures' && sizeSlider('timeline'), layoutBar('timeline'), reminderButton(), button('Today', showToday))),
    guideStrip(),
    h('div', { class: `plan as-${ui.layout.timeline}` }, h('div', { class: 'side' }, late, tray), h('div', { class: 'scroll' }, grid)),
  ];
}

function filters(posts) {
  const done = posts.filter((post) => post.posted).length;
  return [
    pickButton(),
    filterBar('Show', [['all', 'All', posts.length], ['todo', 'Not posted', posts.length - done], ['posted', 'Posted', done]],
      (key) => key === ui.postedFilter, (key) => { ui.postedFilter = key; render(); }),
    typeBar('timeline', ui.state.media.filter((m) => platformsOf(m).length)),
  ];
}

/** The days across the top, and a row of them for each platform. */
function dayGrid(days, posts) {
  const now = today();
  const classOf = (day) => `${day === now ? ' today' : ''}${[0, 6].includes(dayDate(day).getDay()) ? ' weekend' : ''}`;
  const dayHead = (day) => h('div', { class: `date${classOf(day)}`, 'data-day': day },
    h('strong', {}, fmtDay(dayDate(day)) + (day.startsWith(now.slice(0, 4)) ? '' : `, ${day.slice(0, 4)}`)),
    h('span', {}, day === now ? 'Today' : fmtWeekday(dayDate(day))));

  const items = byPlatformAndDay(posts.filter((post) => ui.postedFilter === 'all' || (ui.postedFilter === 'posted') === Boolean(post.posted)));
  const cell = (p, day) => h('div', { class: `cell${classOf(day)}`, 'data-day': day, 'data-platform': p },
    (items.get(`${p} ${day}`) || []).map((item) => card(item, [p], true)));
  const lane = (p) => {
    const own = posts.filter((post) => post.platform === p);
    return h('div', { class: 'lane' }, h('strong', {}, brandIcon(p), PLATFORMS[p]),
      h('span', {}, own.length ? `${own.filter((post) => post.posted).length} of ${own.length} posted` : 'Nothing yet'));
  };

  const grid = h('div', { class: `timeline${posts.length ? '' : ' blank'}`, 'data-first': days[0] }, h('div', { class: 'corner' }), days.map(dayHead));
  for (const p of KEYS) grid.append(lane(p), ...days.map((day) => cell(p, day)));
  grid.style.gridTemplateColumns = `var(--lane-w) repeat(${days.length}, var(--day-w))`;
  return grid;
}

/** What to do with the items that have no date yet, or why there are none. */
function trayHint(waiting, posts) {
  const type = typeName('timeline');
  if (waiting.length) return 'Drag each one onto a day, or open it to set the date.';
  if (type && !posts.length) return `No ${type} are sorted yet.`;
  if (posts.length) return 'Drag a card back here to clear its date.';
  return inAll() ? 'Nothing is sorted yet. Open a workspace and sort its items in the Library.' : 'Items you sort to a platform wait here for a date.';
}

function trayPart(waiting, posts, nothing) {
  const unsorted = ui.state.media.filter((m) => !platformsOf(m).length).length;
  const sortThem = unsorted === ui.state.media.length ? `Sort ${plural(unsorted, 'item')} in Library` : `Sort ${unsorted} more in Library`;
  return h('section', { class: 'tray', 'aria-label': 'Items without a date' },
    h('div', { class: 'tray-head' }, h('h2', {}, `No date yet (${waiting.length})`), allOf('without a date', waiting.map((m) => cardKey(m))),
      h('p', {}, trayHint(waiting, posts))),
    h('div', { class: 'tray-list' },
      waiting.map((m) => card(m, undated(m), false)),
      nothing && typeName('timeline') && showAllTypes('timeline'),
      unsorted > 0 && !inAll() && button(sortThem, toUnsorted, nothing)));
}

function toUnsorted() {
  ui.libraryFilter = new Set(['unsorted']);
  ui.typeFilter.library.clear();
  ui.justSorted.clear();
  go('library');
}

/** Kept out of the tray, so letting go of one of these early doesn't clear its date. */
function latePart(late) {
  if (!late.length) return null;
  return h('section', { class: 'late', 'aria-label': 'Overdue' },
    h('div', { class: 'tray-head' }, h('h2', {}, `Overdue (${late.length})`), allOf('overdue', late.map((post) => cardKey(post.item, post.platform))),
      h('p', {}, late.some((post) => post.failed) ? 'Publish it now, tick Posted, or move it to a new day.' : 'Tick Posted, or move it to a new day.')),
    h('div', { class: 'late-list' }, late.map((post) => card(post.item, [post.platform], true, true))));
}

/** Selects a whole list beside the days, while selecting. */
const allOf = (which, keys) => ui.picking && keys.some((k) => !ui.picked.has(k)) && h('button', {
  type: 'button', class: 'link', 'aria-label': `Select all ${which}`, 'data-key': `all-${which}`, onclick: () => pickAll(keys),
}, 'Select all');

/** What can be done with the selected cards. */
function timelineBar() {
  const cards = pickedCards();
  const dated = cards.map(({ item, platforms }) => ({ item, platforms: platforms.filter((p) => item.sorted[p].date) })).filter(({ platforms }) => platforms.length);
  const allPosted = dated.length > 0 && dated.every(({ item, platforms }) => platforms.every((p) => item.sorted[p].posted));
  const then = (saving) => saving.then((saved) => { if (saved) donePicking(); });
  const act = (label, off, onclick) => h('button', { type: 'button', class: 'btn', disabled: off, 'data-key': `btn-${label}`, onclick }, label);
  const date = dateInput({
    required: true, value: ui.moveDate || today(), 'aria-label': 'New date', 'data-key': 'move-date',
    oninput: (e) => { if (e.target.validity.valid) ui.moveDate = e.target.value; },
  });
  return pickBar('Click cards to select them, then move them together.', [
    h('form', { class: 'move', novalidate: true, onsubmit: (e) => { e.preventDefault(); if (date.reportValidity()) then(setDates(cards, date.value)); } },
      date, h('button', { type: 'submit', class: 'btn primary', 'data-key': 'move' }, 'Move to this day')),
    act('Clear date', !dated.length, () => then(setDates(dated, null))),
    act(allPosted ? 'Mark not posted' : 'Mark posted', !dated.length, () => then(setPosted(dated, !allPosted))),
    h('span', { class: 'hint' }, 'Or drag one of them onto a day.'),
  ]);
}

function reminderButton() {
  const { time, error } = ui.state.reminder || {};
  return h('button', { type: 'button', class: 'btn quiet', 'data-key': 'reminder', title: error || 'A daily desktop notification of what’s due', onclick: openReminder },
    error ? 'Reminder failed' : time ? `Reminder ${fmtClock(time)}` : 'Reminder off');
}

export const dayWidth = () => document.querySelector('.date')?.offsetWidth || 0;
export function showToday() {
  const scroll = document.querySelector('.plan .scroll');
  if (!scroll) return;
  const edge = scroll.getBoundingClientRect().left + document.querySelector('.corner').offsetWidth;
  scroll.scrollLeft += document.querySelector('.date.today').getBoundingClientRect().left - edge;
}
