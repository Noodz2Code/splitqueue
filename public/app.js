// Starts the page and draws it. The screens are in ui/, and the rules they share with the server are in ../core/.
import { dayDate } from '../core/days.js';
import { platformsOf } from '../core/plan.js';
import { renderAccounts } from './ui/accounts.js';
import { closeDetail, renderDetail, select } from './ui/detail.js';
import { $, h } from './ui/dom.js';
import { endDrag } from './ui/drag.js';
import { chooseFolder, openFolders, renderFolders } from './ui/folders.js';
import { guideList, isNew } from './ui/guide.js';
import { homePage } from './ui/home.js';
import { fillRows, holdPlace, libraryPage } from './ui/library.js';
import { renderVideo } from './ui/make-video.js';
import { button, empty } from './ui/parts.js';
import { stopPicking } from './ui/picking.js';
import { renderProjects } from './ui/projects.js';
import { atHome, connect, find, inAll, isOverdue, ui } from './ui/state.js';
import { refresh } from './ui/sync.js';
import { dayWidth, showToday, timelinePage } from './ui/timeline.js';

const POLL_MS = 10000;

connect({ render, go, select, redrawDetail: renderDetail });

function go(next) {
  if (inAll()) next = 'timeline'; // sorting happens in each project's own library
  ui.view = next;
  stopPicking();
  if (location.hash !== `#${next}`) history.replaceState(null, '', `#${next}`);
  render();
  if (next === 'timeline') showToday();
}

function render() { holdPlace(draw); }

function draw() {
  const main = $('main');
  const old = main.querySelector('.scroll');
  const pos = old && { left: old.scrollLeft, top: old.scrollTop, first: old.querySelector('.timeline')?.dataset.first, day: dayWidth(), page: main.dataset.page };
  const down = main.scrollTop; // in a narrow window the whole Timeline page scrolls
  const lists = ['.tray-list', '.late-list'].map((list) => [list, main.querySelector(list)?.scrollTop || 0]);
  const focusKey = document.activeElement?.dataset?.key;

  for (const tab of ['library', 'timeline']) {
    if (tab === ui.view) $(`tab-${tab}`).setAttribute('aria-current', 'page'); else $(`tab-${tab}`).removeAttribute('aria-current');
  }
  const late = ui.state.media.reduce((n, m) => n + platformsOf(m).filter((p) => isOverdue(m.sorted[p])).length, 0);
  $('tab-timeline').replaceChildren('Timeline', late && ui.view !== 'timeline' ? h('span', { class: 'pill' }, `${late} overdue`) : ''); // the timeline has its own overdue list
  main.dataset.page = atHome() ? 'home' : ui.view;
  main.classList.toggle('picking', Boolean(ui.picking));
  main.style.setProperty('--size', ui.size[ui.view] || 1);
  if (atHome()) main.replaceChildren(homePage());
  else if (inAll()) main.replaceChildren(...timelinePage().filter(Boolean));
  else if (!ui.state.folders.length) {
    main.replaceChildren(isNew() ? empty('Plan your first post', 'It takes three steps.', guideList(), button('Add folder', chooseFolder, true))
      : empty('Add a folder to start', 'You’ll see every video and picture in it, ready to sort and plan.', button('Add folder', chooseFolder, true)));
  } else if (!ui.state.media.length) {
    main.replaceChildren(empty('No videos or pictures in your folders yet', 'New ones show up here by themselves, also from subfolders. splitqueue reads MP4, MOV, WebM, MKV, AVI, JPG, PNG, HEIC, WebP, GIF and AVIF files.', button('Check folders', openFolders, true)));
  } else {
    main.replaceChildren(...(ui.view === 'library' ? libraryPage() : timelinePage()).filter(Boolean));
  }

  fillRows();
  const scroll = main.querySelector('.scroll');
  if (pos && scroll && pos.page === ui.view) {
    scroll.scrollTop = pos.top;
    // Days can be added on the left, so keep the same dates in view instead of the same offset.
    const first = scroll.querySelector('.timeline')?.dataset.first;
    const shift = first && pos.first ? Math.round((dayDate(pos.first) - dayDate(first)) / 864e5) * dayWidth() : 0;
    // The same goes for days that got wider or narrower, in another layout.
    scroll.scrollLeft = (pos.day ? pos.left * dayWidth() / pos.day : pos.left) + shift;
  }
  for (const [list, top] of lists) if (main.querySelector(list)) main.querySelector(list).scrollTop = top;
  main.scrollTop = down;
  renderDetail();
  renderProjects();
  renderFolders();
  renderAccounts();
  renderVideo();
  if (focusKey && document.activeElement?.dataset?.key !== focusKey) document.querySelector(`[data-key="${focusKey}"]`)?.focus({ preventScroll: true });
}

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || document.querySelector('dialog[open], :popover-open')) return;
  if (ui.drag) endDrag(false);
  else if (ui.selected) closeDetail();
  else if (ui.picking) { stopPicking(); render(); }
});
window.addEventListener('hashchange', () => {
  const next = location.hash.slice(1);
  if (ui.state && !atHome() && ['library', 'timeline'].includes(next) && next !== ui.view) go(next);
});

if (['#library', '#timeline'].includes(location.hash)) ui.view = inAll() ? 'timeline' : location.hash.slice(1);
refresh().then(() => {
  if (ui.state && ui.view === 'timeline') showToday();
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
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
