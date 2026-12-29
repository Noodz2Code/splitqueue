// What the page is showing right now, shared by every screen.
import { addDays, dayDate, dayKey } from '../../core/days.js';
import { ALL, DEFAULT_TIME, HOME, isLate } from '../../core/plan.js';
import { fmtClock, fmtDay, fmtWeekday, fmtYear } from './dom.js';

/** A choice this browser remembers, or the usual one. */
const remembered = (key, options, usual) => (options.includes(localStorage.getItem(key)) ? localStorage.getItem(key) : usual);
// How items are shown: see library.js and calendar.js.
export const LAYOUTS = { library: { folders: 'Folders', list: 'List', pictures: 'Pictures' }, calendar: { list: 'List', pictures: 'Pictures' } };

export const ui = {
  // What this page shows: a project's id, ALL, or HOME for the start page. It stays the same until the page is loaded
  // again, so an answer that comes late, or an Undo, can't end up in another project.
  project: new URLSearchParams(location.search).get('project') || HOME,
  state: null,           // { project, projects, folders, lost, reminder, accounts, jobs, media }, the last answer from the server
  view: null,            // library | calendar
  layout: Object.fromEntries(Object.entries(LAYOUTS).map(([page, options]) => [page, remembered(`${page}-layout`, Object.keys(options), 'pictures')])),
  size: Object.fromEntries(Object.keys(LAYOUTS).map((page) => [page, Number(localStorage.getItem(`${page}-size`)) || 1])), // of pictures, 1 is the usual
  libraryFilter: new Set(), // unsorted and platforms. Shows what fits any of them, or everything when it's empty
  typeFilter: { library: new Set(), calendar: new Set() }, // file endings such as MP4, in the same way, see types.js
  platformFilter: new Set(), // of the calendar. Shows any of them, or every platform when it's empty
  week: null,            // the Monday of the week in the calendar, or null for this week, also after midnight on Sunday
  postedFilter: 'all',   // all | todo | posted
  justSorted: new Set(), // stay visible under "Not sorted" until the filter changes, so more platforms can be added
  picking: null,         // while selecting several items: button | circle, whichever started it, see picking.js
  picked: new Set(),     // what's selected: item ids in the library, card keys in the calendar
  selected: null,        // id open in the pop-up
  queue: [],             // the items Previous and Next go through: what the page showed when the pop-up opened
  slideIndex: 0,         // slide shown in the pop-up when a carousel is open
  logins: new Map(),     // the logins open in a private window: which one -> how many had finished when it started, see logins.js
  drag: null,            // the drag in progress, see drag.js
  pointerDown: false,
};

export const inAll = () => ui.project === ALL;
export const atHome = () => ui.project === HOME;
export const projectName = (id = ui.project) => (id === ALL ? 'All workspaces' : ui.state.projects.find((p) => p.id === id)?.name || '');
// With all projects together, an item's id is `project:id`. The server wants the two apart.
export const projectOf = (id) => (id.includes(':') ? id.split(':')[0] : ui.project);
export const plainId = (id) => id.split(':').pop();

/** Where a file is, from the added folder down. */
export function folderName(folder) {
  const root = ui.state.folders.map((f) => f.path).find((p) => folder === p || folder.startsWith(`${p}/`)) || '';
  return folder.slice(root.length + 1) || root.split('/').pop();
}

/** "Instagram, TikTok or Facebook" */
export const eitherOf = (list) => new Intl.ListFormat('en', { type: 'disjunction' }).format(list);

export const today = () => dayKey(new Date());
/** "Today", "Tomorrow" or a date, as someone would say it. */
export function dayName(key) {
  return key === today() ? 'Today' : key === addDays(today(), 1) ? 'Tomorrow' : fmtDay(dayDate(key));
}
/** "2 Jan, 18:00" */
export const momentName = ({ date, time }) => `${fmtDay(dayDate(date))}${time ? `, ${fmtClock(time)}` : ''}`;
/** "Fri 2 Jan, 18:00", with the year if it isn't this one. */
export const longMoment = ({ date, time }) => `${fmtWeekday(dayDate(date))} ${fmtDay(dayDate(date))}${date.slice(0, 4) === today().slice(0, 4) ? '' : ` ${fmtYear(dayDate(date))}`}${time ? `, ${fmtClock(time)}` : ''}`;
/** The time that a date gets when you don't pick one: the last one you did pick. */
export const lastTime = () => localStorage.getItem('time') || DEFAULT_TIME;
export const rememberTime = (time) => localStorage.setItem('time', time);
export const find = (id) => ui.state.media.find((m) => m.id === id);
export const isGroup = (item) => item.kind === 'carousel';
export const isOverdue = (entry) => isLate(entry, today());

// Actions and screens need to redraw the page, and drawing needs the screens. app.js fills these in, so that no file
// has to import one that imports it back.
let draw;
export const connect = (functions) => { draw = functions; };
/** Draws everything again from ui. */
export const render = () => draw.render();
/** Switches to the library or the calendar. */
export const go = (view) => draw.go(view);
/** Opens an item in the pop-up, or closes it when id is null. */
export const select = (id) => draw.select(id);
/** Draws only the pop-up again. */
export const redrawDetail = () => draw.redrawDetail();
/** Redrawing between mouse down and mouse up would move or remove what's being clicked, so this waits until the click is over. */
export function afterClick(run) {
  if (ui.pointerDown) window.addEventListener('pointerup', () => setTimeout(() => afterClick(run), 50), { once: true });
  else run();
}
/** For when someone leaves a field in the pop-up, because it isn't redrawn while they're typing in it. */
export const redrawLeftField = () => afterClick(() => setTimeout(redrawDetail));
