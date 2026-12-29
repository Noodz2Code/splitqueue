// The calendar: one week, a column for each day, and beside it what's overdue and what still needs a date.
import { cardsOf, datedPosts, latePosts, waitingCards, weekOf } from '../../core/calendar.js';
import { addDays, dayDate, timeKey } from '../../core/days.js';
import { platformsOf } from '../../core/plan.js';
import { KEYS, names, PLATFORMS, plural } from '../../core/platforms.js';
import { setDates, setPosted } from './actions.js';
import { brandIcon, checkIcon, chevron, clockIcon, fmtClock, fmtDay, fmtRange, fmtWeekday, h } from './dom.js';
import { startCardDrag } from './drag.js';
import { brands, button, filterBar, flag, layoutBar, nameButton, postedBox, sizeSlider, thumb, toggleFilter, warningText } from './parts.js';
import { cardKey, donePicking, keepPicked, pickAll, pickBar, pickButton, pickCircle, pickedCards } from './picking.js';
import { pickMoment } from './picker.js';
import { guideStrip } from './guide.js';
import { openReminder } from './reminder.js';
import { find, go, inAll, isOverdue, projectName, projectOf, render, today, ui } from './state.js';
import { ofType, showAllTypes, typeBar, typeName } from './types.js';

const shown = (p) => !ui.platformFilter.size || ui.platformFilter.has(p);
const firstDay = () => ui.week || weekOf(today())[0];

/**
 * One item at one moment, on every platform where it goes out then. post: { item, platforms, date, time, ... }, without
 * a date in the tray. inLate: it's in the overdue list, where the day needs saying.
 */
function card(post, inLate) {
  const { item, platforms, date, time, posted, failed, scheduled } = post;
  const key = cardKey(item, platforms);
  const slot = `${inLate ? 'late' : date || 'tray'}-${platforms.join('+')}`;
  const late = date && isOverdue(post);
  const list = ui.layout.calendar === 'list';
  const classes = ['card', list ? 'line' : 'picture', posted && 'posted', late && 'overdue', item.id === ui.selected && 'selected', ui.picked.has(key) && 'picked',
    ui.drag?.active && ui.drag.cards.some((c) => cardKey(c.item, c.platforms) === key) && 'dragging'];
  const link = (on) => () => document.querySelectorAll(`.card[data-id="${item.id}"]`).forEach((c) => c.classList.toggle('linked', on));
  const project = inAll() && projectName(projectOf(item.id));
  const goes = scheduled && !posted && h('span', { class: 'goes' }, clockIcon(), 'Scheduled');
  const mark = date && (posted || date <= today()) && postedBox(item, platforms, slot); // before its day there's nothing to tick yet
  if (mark) mark.inert = Boolean(ui.picking); // a click on it picks the card too

  return h('article', {
    class: classes.filter(Boolean).join(' '), 'aria-label': cardSays(post), 'data-id': item.id, 'data-pick': key, 'data-time': date && (time || ''),
    onmouseenter: link(true), onmouseleave: link(false), onpointerdown: (e) => startCardDrag(e, item, platforms),
  },
  h('div', { class: 'frame' }, thumb(item, slot), flag([...(failed ? [failed] : []), ...warningText(item, platforms)]), pickCircle(key, `${item.name} on ${names(platforms)}`)),
  h('div', { class: 'info' },
    h('div', { class: 'info-top' }, whenButton(post, slot, inLate), brands(platforms)),
    nameButton(item, slot),
    project && h('span', { class: 'from', title: project }, project),
    (mark || goes) && h('div', { class: 'state' }, late && (failed || !inLate) && h('span', { class: 'when' }, failed ? 'Failed' : 'Overdue'), goes, mark)));
}

/** "6:00 PM" stays on one line. */
const unbroken = (text) => text.replaceAll(' ', '\u00a0');

/** The time on a card, or Set date when it has none. Clicking it picks a date and time without opening the item. */
const whenButton = ({ item, platforms, date, time, posted, scheduled }, slot, inLate) => h('button', {
  type: 'button', class: `card-time${date ? '' : ' unset'}`, 'data-key': `time-${slot}-${item.id}`, disabled: Boolean(posted),
  title: posted ? null : !date ? 'Or drag it onto a day' : `${scheduled ? 'It goes out by itself at this time.' : 'It doesn’t go out by itself yet. Open it to publish or schedule it.'} Click to change the date and time.`,
  onclick: (e) => pickMoment(e.currentTarget, {
    label: `Date and time for ${item.name}`, date, time, clear: Boolean(date), done: (to) => setDates([{ item: find(item.id), platforms }], to.date, to.time),
  }),
}, !date ? 'Set date' : inLate && [unbroken(fmtDay(dayDate(date))), ', '], date && (time ? unbroken(fmtClock(time)) : 'Posted'));

/** A card for someone who can't see which day it's on. */
function cardSays({ item, platforms, date, time, posted, failed, scheduled }) {
  if (!date) return `${item.name}, no date yet for ${names(platforms)}`;
  const how = posted ? ', posted' : failed ? ', failed' : date < today() ? ', overdue' : scheduled ? ', scheduled' : '';
  return `${item.name}, ${names(platforms)}, ${fmtDay(dayDate(date))}${time ? `, ${fmtClock(time)}` : ''}${how}`;
}

export function calendarPage() {
  const media = ofType('calendar', ui.state.media);
  const posts = datedPosts(media, shown);
  const waiting = waitingCards(media, shown);
  const late = latePart(cardsOf(latePosts(posts, today())));
  const tray = trayPart(waiting, posts);
  const week = weekGrid(posts, waiting.length);
  keepPicked([week, tray, late].filter(Boolean).flatMap((part) => [...part.querySelectorAll('[data-pick]')]).map((el) => el.dataset.pick));
  return [
    calendarBar(),
    toolbar(posts),
    guideStrip(),
    h('div', { class: `plan as-${ui.layout.calendar}` }, h('div', { class: 'side' }, late, tray), h('div', { class: 'scroll' }, week)),
  ];
}

function toolbar(posts) {
  const done = posts.filter((post) => post.posted).length;
  const days = weekOf(firstDay());
  const range = fmtRange(dayDate(days[0]), dayDate(days[6]));
  // Holding a card over an arrow goes to that week too, see drag.js.
  const step = (by, name) => h('button', { type: 'button', class: 'btn icon-only', 'aria-label': name, title: name, 'data-key': `week-${by}`, 'data-week': by, onclick: () => showWeek(addDays(firstDay(), 7 * by)) }, chevron(by < 0 ? 'left' : 'right'));
  const sorted = ui.state.media.some((m) => platformsOf(m).length); // before that, there's nothing to filter
  return h('div', { class: 'toolbar' }, h('div', { class: 'lead' }, pickButton(), h('div', { class: 'week-nav' }, step(-1, 'Previous week'), step(1, 'Next week'),
      h('button', { type: 'button', class: 'week-name', 'data-key': 'week-name', title: 'Go to another week', onclick: (e) => pickMoment(e.currentTarget, { label: 'Go to a week', date: days.includes(today()) ? today() : days[0], withTime: false, done: ({ date }) => showWeek(date) }) }, h('h2', {}, range), chevron('down')),
      h('button', { type: 'button', class: 'btn', 'data-key': 'btn-Today', disabled: days.includes(today()), onclick: () => showWeek(null) }, 'Today'))),
    sorted && h('div', { class: 'filters' }, filterBar('Platform', KEYS.map((p) => [p, brandIcon(p), null, PLATFORMS[p]]), (p) => ui.platformFilter.has(p), (p) => { toggleFilter(ui.platformFilter, p); render(); }),
    filterBar('Show', [['all', 'All', null], ['todo', 'Not posted', posts.length - done], ['posted', 'Posted', done]],
      (key) => key === ui.postedFilter, (key) => { ui.postedFilter = key; render(); }),
    typeBar('calendar', ui.state.media.filter((m) => platformsOf(m).length))),
    h('div', { class: 'end' }, sorted && ui.layout.calendar === 'pictures' && sizeSlider('calendar'), sorted && layoutBar('calendar'), reminderButton()));
}

/** Goes to the week with this day in it, or to this week. */
export function showWeek(day) {
  ui.week = day && weekOf(day)[0] !== weekOf(today())[0] ? weekOf(day)[0] : null;
  render();
}

/** Seven columns. Each day has its posts under each other, earliest first. */
function weekGrid(posts, waiting) {
  const now = today();
  const days = weekOf(firstDay());
  const cards = cardsOf(posts.filter((post) => days.includes(post.date) && (ui.postedFilter === 'all' || (ui.postedFilter === 'posted') === Boolean(post.posted))));
  const column = (day) => {
    const own = cards.filter((c) => c.date === day);
    const done = own.length > 0 && day <= now && posts.every((post) => post.date !== day || post.posted); // also the ones a filter hides
    const classes = `day${own.length ? '' : ' bare'}${day === now ? ' today' : day < now ? ' past' : ''}${[0, 6].includes(dayDate(day).getDay()) ? ' weekend' : ''}`;
    const parts = own.map((c) => card(c));
    if (day === now) parts.splice(own.filter((c) => (c.time || '') <= timeKey(new Date())).length, 0, h('div', { class: 'now', role: 'img', 'data-time': timeKey(new Date()), 'aria-label': 'Now' }, h('span', {}, fmtClock(timeKey(new Date())))));
    return h('section', { class: classes, 'data-day': day, 'aria-label': `${fmtWeekday(dayDate(day))} ${fmtDay(dayDate(day))}` },
      h('div', { class: 'day-head' }, h('span', {}, fmtWeekday(dayDate(day))), h('strong', {}, String(Number(day.slice(8)))), done ? h('small', { class: 'all-done' }, checkIcon(), h('span', {}, own.length > 1 ? 'All posted' : 'Posted')) : own.length > 1 && h('small', {}, h('span', {}, plural(own.length, 'post')))),
      h('div', { class: 'day-list' }, parts));
  };
  return h('div', { class: 'week', 'data-first': days[0] }, days.map(column),
    !cards.length && h('p', { class: 'week-empty' }, weekHint(posts, waiting)));
}

function weekHint(posts, waiting) {
  if (ui.postedFilter !== 'all' && posts.length) return `Nothing ${ui.postedFilter === 'posted' ? 'posted' : 'left to post'} this week.`;
  if (waiting) return 'Nothing planned this week. Drag a post here from To plan.';
  return posts.length ? 'Nothing planned this week.' : 'Your posts show up here, each on its day and in order of time.';
}

/** What to do with the items that have no date yet, or why there are none. */
function trayHint(waiting, posts) {
  const type = typeName('calendar');
  if (waiting.length) return 'Drag each one onto a day, or click Set date.';
  if (type && !posts.length) return `No ${type} are sorted yet.`;
  if (posts.length) return 'All planned. Drag a card back here to clear its date.';
  return inAll() ? 'Nothing is sorted yet. Open a workspace and sort its items in the Library.' : 'Items you sort to a platform wait here for a date.';
}

function trayPart(waiting, posts) {
  const nothing = !waiting.length && !posts.length;
  const unsorted = ui.state.media.filter((m) => !platformsOf(m).length).length;
  const sortThem = unsorted === ui.state.media.length ? `Sort ${plural(unsorted, 'item')} in Library` : `Sort ${unsorted} more in Library`;
  return h('section', { class: 'tray', 'aria-label': 'Items without a date' },
    h('div', { class: 'tray-head' }, h('h2', {}, 'To plan', h('span', {}, String(waiting.length))), allOf('without a date', waiting.map((c) => cardKey(c.item, c.platforms))),
      h('p', {}, trayHint(waiting, posts))),
    h('div', { class: 'tray-list' },
      waiting.map((c) => card(c)),
      nothing && typeName('calendar') && showAllTypes('calendar'),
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
    h('div', { class: 'tray-head' }, h('h2', {}, 'Overdue', h('span', {}, String(late.length))), allOf('overdue', late.map((c) => cardKey(c.item, c.platforms))),
      h('p', {}, late.some((c) => c.failed) ? 'Publish it now, tick Posted, or move it to a new day.' : 'Tick Posted, or move it to a new day.')),
    h('div', { class: 'late-list' }, late.map((c) => card(c, true))));
}

/** Selects a whole list beside the days, while selecting. */
const allOf = (which, keys) => ui.picking && keys.some((k) => !ui.picked.has(k)) && h('button', {
  type: 'button', class: 'link', 'aria-label': `Select all ${which}`, 'data-key': `all-${which}`, onclick: () => pickAll(keys),
}, 'Select all');

/** What can be done with the selected cards. */
function calendarBar() {
  const cards = pickedCards();
  const dated = cards.map(({ item, platforms }) => ({ item, platforms: platforms.filter((p) => item.sorted[p].date) })).filter(({ platforms }) => platforms.length);
  const allPosted = dated.length > 0 && dated.every(({ item, platforms }) => platforms.every((p) => item.sorted[p].posted));
  const then = (saving) => saving.then((saved) => { if (saved) donePicking(); });
  const act = (label, off, onclick, main) => h('button', { type: 'button', class: `btn${main ? ' primary' : ''}`, disabled: off, 'data-key': `btn-${label}`, onclick }, label);
  return pickBar('Click cards to select them, then move them together.', [
    act('Move to a day…', false, (e) => pickMoment(e.currentTarget, { label: 'Move to a day', date: firstDay() > today() ? firstDay() : today(), withTime: false, done: ({ date }) => then(setDates(cards, date)) }), true),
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
