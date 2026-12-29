// The timeline: one row per platform, one column per day.
import { addDays, dayDate } from '../../core/days.js';
import { platformsOf, undated } from '../../core/plan.js';
import { KEYS, names, PLATFORMS, plural } from '../../core/platforms.js';
import { setDates, setPosted } from './actions.js';
import { brandIcon, fmtDay, fmtTime, fmtWeekday, h } from './dom.js';
import { startCardDrag } from './drag.js';
import { about, brands, button, filterBar, flag, layoutBar, nameButton, postedBox, sizeSlider, thumb, warningText } from './parts.js';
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
  const slot = inLate ? `late-${platform}` : platform || 'tray';
  const late = platform && isOverdue(item.sorted[platform]);
  const list = ui.layout.timeline === 'list';
  const link = (on) => () => document.querySelectorAll(`.card[data-id="${item.id}"]`).forEach((c) => c.classList.toggle('linked', on));
  const from = inAll() && h('span', { class: 'from', title: projectName(projectOf(item.id)) }, projectName(projectOf(item.id)));
  const when = late && h('span', { class: 'when' }, inLate ? [brands(platforms), fmtDay(dayDate(item.sorted[platform].date))] : 'Overdue');
  const posted = platform && postedBox(item, platform, inLate ? 'late' : 'card');
  if (posted) posted.inert = Boolean(ui.picking); // a click on it picks the card too
  const name = nameButton(item, slot);
  const key = cardKey(item, platform);
  const classes = [list ? 'line' : 'picture', platform && item.sorted[platform].posted && 'posted', late && 'overdue', item.id === ui.selected && 'selected', ui.picked.has(key) && 'picked'];
  return h('article', {
    class: ['card', ...classes.filter(Boolean)].join(' '), 'aria-label': cardSays(item, platform), 'data-id': item.id, 'data-pick': key, onmouseenter: link(true), onmouseleave: link(false),
    onpointerdown: (e) => startCardDrag(e, item, platforms),
  }, h('div', { class: 'frame' }, thumb(item, slot), !list && about(item, name), flag(warningText(item, platforms)), pickCircle(key, platform ? `${item.name} on ${PLATFORMS[platform]}` : item.name)),
  h('div', { class: 'info' }, list && name, from, list ? when : null, !platform && brands(platforms), !list && (posted || when) && h('div', { class: 'state' }, posted, when)),
  list && posted);
}

/** A card for someone who can't see which row and column it's in. */
function cardSays(item, platform) {
  if (!platform) return `${item.name}, no date yet for ${names(undated(item))}`;
  const { date, posted } = item.sorted[platform];
  return `${item.name}, ${PLATFORMS[platform]}, ${fmtDay(dayDate(date))}${posted ? ', posted' : isOverdue(item.sorted[platform]) ? ', overdue' : ''}`;
}

export function timelinePage() {
  const media = ofType('timeline', ui.state.media);
  const type = typeName('timeline');
  const dated = media.flatMap((m) => platformsOf(m).filter((p) => m.sorted[p].date).map((p) => ({ item: m, platform: p, ...m.sorted[p] })));
  const waiting = media.filter((m) => undated(m).length);
  const unsorted = ui.state.media.filter((m) => !platformsOf(m).length).length;
  const nothing = !waiting.length && !dated.length;
  const done = dated.filter((d) => d.posted).length;
  const late = dated.filter(isOverdue).sort((a, b) => a.date.localeCompare(b.date));

  const now = today();
  const used = dated.map((d) => d.date);
  const first = [addDays(now, -DAYS_BEFORE), ...used].sort()[0];
  const last = [addDays(now, DAYS_AFTER), ...used.map((d) => addDays(d, 7))].sort().pop();
  const days = [];
  for (let d = first; d <= last; d = addDays(d, 1)) days.push({ key: d, date: dayDate(d) });
  const weekend = (d) => ([0, 6].includes(d.date.getDay()) ? ' weekend' : '');

  const cells = new Map();
  for (const d of dated) {
    if (ui.postedFilter !== 'all' && (ui.postedFilter === 'posted') !== Boolean(d.posted)) continue;
    const key = `${d.platform} ${d.date}`;
    cells.set(key, [...(cells.get(key) || []), d.item]);
  }

  const grid = h('div', { class: `timeline${dated.length ? '' : ' blank'}`, 'data-first': first });
  grid.style.gridTemplateColumns = `var(--lane-w) repeat(${days.length}, var(--day-w))`;
  const thisYear = now.slice(0, 4);
  grid.append(h('div', { class: 'corner' }), ...days.map((d) => h('div', { class: `date${d.key === now ? ' today' : ''}${weekend(d)}`, 'data-day': d.key },
    h('strong', {}, fmtDay(d.date) + (d.key.startsWith(thisYear) ? '' : `, ${d.key.slice(0, 4)}`)),
    h('span', {}, d.key === now ? 'Today' : fmtWeekday(d.date)))));
  for (const p of KEYS) {
    const row = dated.filter((d) => d.platform === p);
    grid.append(h('div', { class: 'lane' }, h('strong', {}, brandIcon(p), PLATFORMS[p]),
      h('span', {}, row.length ? `${row.filter((d) => d.posted).length} of ${row.length} posted` : 'Nothing yet')),
    ...days.map((d) => h('div', { class: `cell${d.key === now ? ' today' : ''}${weekend(d)}`, 'data-day': d.key, 'data-platform': p },
      (cells.get(`${p} ${d.key}`) || []).map((m) => card(m, [p], true)))));
  }

  const toLibrary = () => { ui.libraryFilter = new Set(['unsorted']); ui.typeFilter.library.clear(); ui.justSorted.clear(); go('library'); };
  const tray = h('section', { class: 'tray', 'aria-label': 'Items without a date' },
    h('div', { class: 'tray-head' }, h('h2', {}, `No date yet (${waiting.length})`), allOf('without a date', waiting.map((m) => cardKey(m))),
      h('p', {}, waiting.length ? 'Drag each one onto a day, or open it to set the date.' : type && !dated.length ? `No ${type} are sorted yet.`
        : dated.length ? 'Drag a card back here to clear its date.' : inAll() ? 'Nothing is sorted yet. Open a workspace and sort its items in the Library.' : 'Items you sort to a platform wait here for a date.')),
    h('div', { class: 'tray-list' },
      waiting.map((m) => card(m, undated(m), false)),
      nothing && type && showAllTypes('timeline'),
      unsorted > 0 && !inAll() && button(unsorted === ui.state.media.length ? `Sort ${plural(unsorted, 'item')} in Library` : `Sort ${unsorted} more in Library`, toLibrary, nothing)));

  // Kept out of the tray, so letting go of one of these early doesn't clear its date.
  const overdue = late.length > 0 && h('section', { class: 'late', 'aria-label': 'Overdue' },
    h('div', { class: 'tray-head' }, h('h2', {}, `Overdue (${late.length})`), allOf('overdue', late.map((d) => cardKey(d.item, d.platform))), h('p', {}, 'Tick Posted, or move it to a new day.')),
    h('div', { class: 'late-list' }, late.map((d) => card(d.item, [d.platform], true, true))));

  keepPicked([grid, tray, overdue].filter(Boolean).flatMap((part) => [...part.querySelectorAll('[data-pick]')].map((c) => c.dataset.pick)));
  return [
    timelineBar(),
    h('div', { class: 'toolbar' }, ...(nothing && !type ? [] : [pickButton(), filterBar('Show', [['all', 'All', dated.length], ['todo', 'Not posted', dated.length - done], ['posted', 'Posted', done]],
      (key) => key === ui.postedFilter, (key) => { ui.postedFilter = key; render(); }), typeBar('timeline', ui.state.media.filter((m) => platformsOf(m).length))].filter(Boolean)),
    h('div', { class: 'end' }, ui.layout.timeline === 'pictures' && sizeSlider('timeline'), layoutBar('timeline'), reminderButton(), button('Today', showToday))),
    guideStrip(),
    h('div', { class: `plan as-${ui.layout.timeline}` }, h('div', { class: 'side' }, overdue, tray), h('div', { class: 'scroll' }, grid)),
  ];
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
  const date = h('input', {
    type: 'date', required: true, value: ui.moveDate || today(), min: addDays(today(), -700), max: addDays(today(), 700), 'aria-label': 'New date', 'data-key': 'move-date',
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
    error ? 'Reminder failed' : time ? `Reminder ${fmtTime(new Date(`2000-01-01T${time}`))}` : 'Reminder off');
}

export const dayWidth = () => document.querySelector('.date')?.offsetWidth || 0;
export function showToday() {
  const scroll = document.querySelector('.plan .scroll');
  if (!scroll) return;
  const edge = scroll.getBoundingClientRect().left + document.querySelector('.corner').offsetWidth;
  scroll.scrollLeft += document.querySelector('.date.today').getBoundingClientRect().left - edge;
}
