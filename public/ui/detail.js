// The pop-up for one item: opening and closing it, going to the next one, and drawing it. Its parts are in captions.js,
// rows.js and slides.js.
import { KEYS } from '../../core/platforms.js';
import { captionLength, captionOf, captionPart, saveCaptions } from './captions.js';
import { ungroup } from './carousels.js';
import { $, fmtDay, fmtFull, h } from './dom.js';
import { openMakeVideo } from './make-video.js';
import { closedTo, openedFrom, stepped } from './motion.js';
import { platformRow, sameDay } from './rows.js';
import { carouselName, slidesPart } from './slides.js';
import { saveWhen } from './when.js';
import { find, folderName, inAll, isGroup, projectName, projectOf, ui } from './state.js';

let openedAt = null; // the item the pop-up opened with

export function select(id) {
  const opening = id && !ui.selected;
  if (opening) ui.queue = [...new Set([...document.querySelectorAll('#main [data-id]')].map((el) => el.dataset.id))];
  if (id !== ui.selected) { ui.slideIndex = 0; saveWhen(); saveCaptions(); }
  ui.selected = id;
  document.querySelectorAll('.card, .tile').forEach((c) => c.classList.toggle('selected', c.dataset.id === id));
  renderDetail();
  if (!opening) return;
  openedAt = id;
  $('detail').querySelector('[data-key=detail-close]').focus();
  openedFrom(id, $('detail'), $('backdrop'));
}

/** The nearest item before (-1) or after (1) this one that still exists. The order stays the same while you make changes. */
function beside(step) {
  let i = ui.queue.indexOf(ui.selected);
  if (i < 0) return null;
  do i += step; while (ui.queue[i] && !find(ui.queue[i]));
  return ui.queue[i] || null;
}
function step(by) {
  const next = beside(by);
  if (!next) return;
  select(next);
  stepped($('detail'), by);
  if (document.activeElement === document.body || document.activeElement?.disabled) $('detail').querySelector('[data-key=detail-close]').focus();
}

/** Arrow keys go to the next item, except where they already move something: a text, a date, a time or a video. */
document.addEventListener('keydown', (e) => {
  const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
  if (!by || !ui.selected || document.querySelector('dialog[open], :popover-open') || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || e.target.matches('input:not([type=checkbox]), textarea, video')) return;
  e.preventDefault();
  step(by);
});

export function closeDetail() {
  const id = ui.selected;
  const media = $('detail').querySelector('[data-src]')?.getBoundingClientRect();
  select(null);
  const name = document.querySelector(`#main [data-id="${id}"] .name`);
  if (id !== openedAt) name?.closest('[data-id]').scrollIntoView({ block: 'nearest', inline: 'nearest' }); // you may have gone far
  name?.focus({ preventScroll: true });
  closedTo(id, media);
}

/** Previous and Next, and where you are. */
function steps() {
  const move = (label, by) => h('button', { type: 'button', class: 'btn', disabled: !beside(by), title: by < 0 ? 'Left arrow key' : 'Right arrow key', 'data-key': `step-${label}`, onclick: () => step(by) }, label);
  const at = ui.queue.indexOf(ui.selected);
  return at < 0 || ui.queue.length < 2 ? [] : [h('span', { class: 'place' }, `${at + 1} of ${ui.queue.length}`), move('Previous', -1), move('Next', 1)];
}

/** Everything behind the pop-up is out of reach while it's open, except messages and their Undo button. */
function showPopup(open) {
  $('detail').hidden = $('backdrop').hidden = !open;
  $('main').inert = document.querySelector('.bar').inert = open;
}
$('backdrop').addEventListener('click', closeDetail);

const title = (item) => h('div', { class: 'detail-head' }, h('h2', { id: 'detail-title', dir: 'auto' }, item.name),
  h('div', { class: 'steps' }, steps()),
  h('button', { type: 'button', class: 'btn', 'data-key': 'detail-close', onclick: closeDetail }, 'Close'));

/** The picture or the player. */
function mediaPart(file, src) {
  const box = h('div', { 'data-src': src });
  const el = file.kind === 'image' ? h('img', { src, alt: file.name }) : h('video', { src, controls: true, preload: 'metadata' });
  el.addEventListener('error', () => {
    if (el.isConnected) box.replaceChildren(h('p', { class: 'loading' }, 'Your browser can’t show this file. Open it in another app instead.'));
  });
  box.append(el);
  return box;
}

/** Where the file comes from. */
const fileLine = (item) => h('p', { class: 'file' },
  inAll() && [h('a', { href: `/?project=${projectOf(item.id)}#timeline` }, projectName(projectOf(item.id))), ' · '],
  h('span', { title: fmtFull(item.created) }, `Created ${fmtDay(item.created)}`), ' · ',
  h('span', { title: item.folder }, folderName(item.folder)));

const body = (item) => [
  isGroup(item) && slidesPart(item),
  captionPart(item),
  h('ul', { class: 'status' }, KEYS.map((p) => platformRow(item, p))),
  sameDay(item),
  isGroup(item) && carouselName(item),
  fileLine(item),
  isGroup(item) && h('div', { class: 'actions' },
    !inAll() && h('button', { type: 'button', class: 'btn', 'data-key': 'make-video', onclick: () => openMakeVideo([item.id]) }, 'Make video'),
    h('button', { type: 'button', class: 'btn', 'data-key': 'ungroup', onclick: () => ungroup(item) }, 'Ungroup carousel')),
].flat().filter(Boolean);

export function renderDetail() {
  const popup = $('detail');
  const item = find(ui.selected);
  if (!item) { ui.selected = null; showPopup(false); popup.replaceChildren(); delete popup.dataset.item; return; }
  if (isGroup(item)) ui.slideIndex = Math.min(ui.slideIndex, item.slides.length - 1);
  const shown = isGroup(item) ? item.slides[ui.slideIndex] : item;
  const focused = popup.contains(document.activeElement) ? document.activeElement : null;
  const focusKey = focused?.dataset.key;
  const src = `/media/${shown.id}?v=${shown.mtime}`;
  const same = popup.dataset.item === item.id;
  const oldMedia = same && popup.querySelector('[data-src]');
  // Keep the same player when only dates or marks changed, so playback isn't interrupted.
  if (!oldMedia) popup.replaceChildren(title(item), mediaPart(shown, src), h('div', { 'data-part': 'body' }));
  else if (oldMedia.dataset.src !== src) oldMedia.replaceWith(mediaPart(shown, src));
  popup.dataset.item = item.id;
  showPopup(true);
  popup.querySelector('h2').textContent = item.name;
  // Redrawing a field while someone types in it would reset what they've typed. Leaving it redraws instead.
  if (same && ['date', 'time', 'text', 'textarea'].includes(focused?.type)) return;
  const said = same && $('caption-state')?.textContent;
  popup.querySelector('[data-part=body]').replaceChildren(...body(item));
  $('caption-state').textContent = said || '';
  captionLength(item.id, captionOf(item));
  if (focusKey && !popup.contains(document.activeElement)) popup.querySelector(`[data-key="${focusKey}"]`)?.focus({ preventScroll: true });
}
