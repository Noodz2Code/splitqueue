// Starts the page and draws it. The screens are in ui/, and the rules they share with the server are in ../core/.
import { platformsOf } from '../core/plan.js';
import { renderAccounts } from './ui/accounts.js';
import { calendarPage } from './ui/calendar.js';
import { closeDetail, renderDetail, select } from './ui/detail.js';
import { $, h } from './ui/dom.js';
import { endDrag } from './ui/drag.js';
import { chooseFolder, openFolders, renderFolders } from './ui/folders.js';
import { guideList, isNew } from './ui/guide.js';
import { homePage } from './ui/home.js';
import { fillRows, holdPlace, libraryPage } from './ui/library.js';
import { button, empty } from './ui/parts.js';
import { stopPicking } from './ui/picking.js';
import { renderProjects } from './ui/projects.js';
import { atHome, connect, find, inAll, isOverdue, ui } from './ui/state.js';
import { refresh } from './ui/sync.js';
import './ui/theme.js';

const POLL_MS = 10000;
const CLOCK_MS = 60000; // how often the calendar's line for now moves, and the start page counts down

connect({ render, go, select, redrawDetail: renderDetail });

function go(next) {
  if (inAll()) next = 'calendar'; // sorting happens in each project's own library
  ui.view = next;
  stopPicking();
  if (location.hash !== `#${next}`) history.replaceState(null, '', `#${next}`);
  render();
  if (next === 'calendar') showDay();
}

/** In a narrow window the week is wider than the page, so this brings today into view. */
function showDay() {
  const day = document.querySelector('.day.today');
  if (day) day.closest('.scroll').scrollLeft = day.offsetLeft;
}

function render() { holdPlace(draw); }

function draw() {
  const main = $('main');
  const old = main.querySelector('.scroll');
  const pos = old && { left: old.scrollLeft, top: old.scrollTop, week: old.querySelector('.week')?.dataset.first, page: main.dataset.page };
  const down = main.scrollTop; // in a narrow window the whole Calendar page scrolls
  const lists = ['.tray-list', '.late-list'].map((list) => [list, main.querySelector(list)?.scrollTop || 0]);
  const focusKey = document.activeElement?.dataset?.key;

  for (const tab of ['library', 'calendar']) {
    if (tab === ui.view) $(`tab-${tab}`).setAttribute('aria-current', 'page'); else $(`tab-${tab}`).removeAttribute('aria-current');
  }
  const late = ui.state.media.reduce((n, m) => n + platformsOf(m).filter((p) => isOverdue(m.sorted[p])).length, 0);
  $('tab-calendar').replaceChildren('Calendar', late && ui.view !== 'calendar' ? h('span', { class: 'pill' }, `${late} overdue`) : ''); // the calendar has its own overdue list
  main.dataset.page = atHome() ? 'home' : ui.view;
  main.classList.toggle('picking', Boolean(ui.picking));
  main.style.setProperty('--size', ui.size[ui.view] || 1);
  if (atHome()) main.replaceChildren(homePage());
  else if (inAll()) main.replaceChildren(...calendarPage().filter(Boolean));
  else if (!ui.state.folders.length) {
    main.replaceChildren(isNew() ? empty('Plan your first post', 'It takes three steps.', guideList(), button('Add folder', chooseFolder, true))
      : empty('Add a folder to start', 'You’ll see every video and picture in it, ready to sort and plan.', button('Add folder', chooseFolder, true)));
  } else if (!ui.state.media.length) {
    main.replaceChildren(empty('No videos or pictures in your folders yet', 'New ones show up here by themselves, also from subfolders. splitqueue reads MP4, MOV, WebM, MKV, AVI, JPG, PNG, HEIC, WebP, GIF and AVIF files.', button('Check folders', openFolders, true)));
  } else {
    main.replaceChildren(...(ui.view === 'library' ? libraryPage() : calendarPage()).filter(Boolean));
  }

  fillRows();
  const scroll = main.querySelector('.scroll');
  if (pos && scroll && pos.page === ui.view) {
    scroll.scrollLeft = pos.left;
    if (scroll.querySelector('.week')?.dataset.first === pos.week) scroll.scrollTop = pos.top; // another week starts at its top
  }
  for (const [list, top] of lists) if (main.querySelector(list)) main.querySelector(list).scrollTop = top;
  main.scrollTop = down;
  renderDetail();
  renderProjects();
  renderFolders();
  renderAccounts();
  if (focusKey && document.activeElement?.dataset?.key !== focusKey) document.querySelector(`[data-key="${focusKey}"]`)?.focus({ preventScroll: true });
}

$('skip').addEventListener('click', (e) => {
  e.preventDefault(); // the address says which page this is
  ($('main').querySelector(':is(.card, .tile, .workspace) :is(button:not([tabindex="-1"]), a, input)') || $('main')).focus();
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || document.querySelector('dialog[open], :popover-open')) return;
  if (ui.drag) endDrag(false);
  else if (ui.selected) closeDetail();
  else if (ui.picking) { stopPicking(); render(); }
});
/** The page the address asks for. The calendar used to be a timeline, and old links still say so. */
const asked = () => ({ '#library': 'library', '#calendar': 'calendar', '#timeline': 'calendar' }[location.hash]);
window.addEventListener('hashchange', () => {
  const next = asked();
  if (ui.state && !atHome() && next && next !== ui.view) go(next);
});

if (asked()) ui.view = inAll() ? 'calendar' : asked();
refresh().then(() => {
  if (ui.state && ui.view === 'calendar') showDay();
  openFromAddress();
});
/** The start page links straight to an item. */
function openFromAddress() {
  const query = new URLSearchParams(location.search);
  const id = query.get('open');
  if (!id) return;
  query.delete('open');
  history.replaceState(null, '', `/?${query}${location.hash}`);
  if (ui.state && find(id)) select(id);
}
setInterval(() => { if (!document.hidden) refresh(); }, POLL_MS);
setInterval(() => { if (ui.state && (atHome() || ui.view === 'calendar') && !document.hidden && !ui.drag && !ui.pointerDown) render(); }, CLOCK_MS);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
