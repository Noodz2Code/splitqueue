// The library: every file, sorted to any number of platforms. It can be shown as pictures, a list, or folder by folder.
import { platformsOf } from '../../core/plan.js';
import { KEYS, PLATFORMS, plural } from '../../core/platforms.js';
import { toggleSort } from './actions.js';
import { groupPicked } from './carousels.js';
import { $, fmtDay, h, warnIcon } from './dom.js';
import { about, button, chip, empty, filterBar, flag, iconChip, layoutBar, nameButton, sizeSlider, thumb, warningText } from './parts.js';
import { find, go, isGroup, render, ui } from './state.js';

function libraryItems() {
  if (ui.libraryFilter === 'all') return ui.state.media;
  if (ui.libraryFilter === 'unsorted') return ui.state.media.filter((m) => !platformsOf(m).length || ui.justSorted.has(m.id));
  return ui.state.media.filter((m) => m.sorted[ui.libraryFilter]);
}

/** Where a file is, from the added folder down. */
function folderName(folder) {
  const root = ui.state.folders.map((f) => f.path).find((p) => folder === p || folder.startsWith(`${p}/`)) || '';
  return folder.slice(root.length + 1) || root.split('/').pop();
}

/** The parts of an item that every layout arranges in its own way. */
function parts(item) {
  const pick = h('input', { type: 'checkbox', 'aria-label': `Select ${item.name}`, 'data-key': `pick-${item.id}`,
    onchange: () => { if (!ui.picked.delete(item.id)) ui.picked.add(item.id); render(); } });
  pick.checked = ui.picked.has(item.id);
  const order = ui.picked.size > 1 && pick.checked && [...ui.picked].indexOf(item.id) + 1;
  const warnings = warningText(item, KEYS);
  return {
    props: { class: `tile${pick.checked || item.id === ui.selected ? ' selected' : ''}`, 'data-id': item.id },
    pick: h('label', { class: 'pick' }, pick, order && h('span', { class: 'order' }, String(order))),
    chips: KEYS.map((p) => iconChip(p, Boolean(item.sorted[p]), `${item.name} on ${PLATFORMS[p]}`, `sort-${item.id}-${p}`, () => toggleSort([item.id], p))),
    warnings,
    warning: warnings.length > 0 && h('p', { class: 'warning' }, warnIcon(), h('span', {}, warnings.map((text) => h('span', {}, text)))),
    kind: isGroup(item) ? `Carousel of ${item.slides.length}` : folderName(item.folder),
  };
}

/** A picture with its platforms under it. The name shows when you point at it. */
/**
 * Puts the pictures in rows that fill the width. Each row has one height, as near as it gets to about half the window
 * times the chosen size. The last row isn't stretched.
 */
export function fillRows() {
  const box = document.querySelector('.shaped');
  if (!box) return;
  const { paddingLeft, paddingRight, rowGap } = getComputedStyle(box);
  const width = box.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight);
  const wanted = innerHeight * 0.52 * ui.size.library;
  const height = (count, ratios) => (width - parseFloat(rowGap) * (count - 1)) / ratios;
  const rows = [];
  let row = [];
  let ratios = 0;
  const finish = () => { rows.push(row); row = []; ratios = 0; };
  for (const el of box.querySelectorAll('.tile')) {
    const ratio = Number(el.style.getPropertyValue('--ratio'));
    // With this one the row may get too low. Leave it for the next row if the row is nearer to the wanted height without it.
    if (row.length && wanted / height(row.length + 1, ratios + ratio) > height(row.length, ratios) / wanted) finish();
    row.push(el);
    ratios += ratio;
    if (height(row.length, ratios) <= wanted) finish();
  }
  const whole = rows.length;
  if (row.length) finish();
  box.style.setProperty('--row', `${wanted}px`);
  const now = [...box.children].map((r) => (r.matches('.row') ? r.children.length : 0));
  if (now.length === rows.length && rows.every((r, i) => r.length === now[i])) return; // the same rows, so nothing has to move
  const focused = document.activeElement;
  box.replaceChildren(...rows.map((r, i) => h('div', { class: i < whole ? 'row' : 'row loose' }, r)));
  if (box.contains(focused)) focused.focus({ preventScroll: true });
}
window.addEventListener('resize', fillRows);

function picture(item) {
  const { props, pick, chips, warnings, warning, kind } = parts(item);
  const el = h('article', props, h('div', { class: 'frame' }, thumb(item, 'large', true),
    about(item, nameButton(item, 'tile'), h('div', { class: 'meta', title: item.folder }, `${fmtDay(item.created)} · ${kind}`), warning)),
  pick, flag(warnings), h('div', { class: 'chips' }, chips));
  // Very long shapes would leave no room for the buttons, or fill a whole row, so those are cropped a little.
  const shape = (ratio) => el.style.setProperty('--ratio', Math.min(2.4, Math.max(0.5, ratio || 1)));
  const img = el.querySelector('img');
  shape(item.ratio || img.naturalWidth / img.naturalHeight);
  if (!item.ratio && !img.complete) { // seen for the first time
    const reshape = () => {
      // Pictures move when one changes shape, and that mustn't happen under a finger on the mouse button.
      if (ui.pointerDown) window.addEventListener('pointerup', () => setTimeout(reshape, 50), { once: true });
      else { shape(img.naturalWidth / img.naturalHeight); fillRows(); }
    };
    img.addEventListener('load', reshape, { once: true });
  }
  return el;
}

function row(item) {
  const { props, pick, chips, warning, kind } = parts(item);
  return h('tr', props, h('td', { class: 'pick-cell' }, pick), h('td', { class: 'thumb-cell' }, thumb(item, 'row')),
    h('td', { class: 'name-cell' }, nameButton(item, 'tile'), warning), h('td', { class: 'meta', title: item.folder }, kind),
    h('td', { class: 'meta' }, fmtDay(item.created)), chips.map((c) => h('td', { class: 'chip-cell' }, c)));
}

function folderSections(items) {
  const folders = new Map();
  for (const m of items) folders.set(m.folder, [...(folders.get(m.folder) || []), m]);
  return [...folders].sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true })).map(([folder, inside]) => h('section', { class: 'in-folder' },
    h('h2', { title: folder }, folderName(folder), h('span', {}, ` ${plural(inside.length, 'item')}`)),
    h('div', { class: 'tiles small' }, inside.map(picture))));
}

const LOOKS = {
  pictures: (items) => h('div', { class: 'tiles shaped' }, items.map(picture)),
  folders: (items) => folderSections(items),
  list: (items) => h('table', { class: 'list' },
    h('thead', {}, h('tr', {}, h('th', { colspan: 2 }), h('th', {}, 'Name'), h('th', {}, 'Folder'), h('th', {}, 'Created'), KEYS.map((p) => h('th', { class: 'chip-cell' }, PLATFORMS[p])))),
    h('tbody', {}, items.map(row))),
};

export function libraryPage() {
  const items = libraryItems();
  const count = (test) => ui.state.media.filter(test).length;
  const selectAll = button('Select all', () => {
    // File name order, so slide-1, slide-2, slide-10 are numbered the way they read.
    [...items].sort((x, y) => x.name.localeCompare(y.name, undefined, { numeric: true })).forEach((m) => ui.picked.add(m.id));
    render();
  });
  const ids = [...ui.picked];
  const carousels = ids.filter((id) => isGroup(find(id))).length;
  const groupLabel = carousels > 1 ? 'Merge carousels' : carousels ? 'Add to carousel' : 'Make carousel';
  const toolbar = ids.length
    ? h('div', { class: 'toolbar selecting' }, h('strong', {}, `${ids.length} selected`), h('span', {}, 'Sort to'),
      h('div', { class: 'chips' }, KEYS.map((p) => chip(p, ids.every((id) => find(id).sorted[p]), `Sort selected to ${PLATFORMS[p]}`, `bulk-${p}`, () => toggleSort(ids, p)))),
      ids.length > 1 && button(groupLabel, groupPicked, true),
      h('div', { class: 'end chips' }, selectAll, button('Clear selection', () => { ui.picked.clear(); render(); })))
    : h('div', { class: 'toolbar' }, filterBar('Show', [
      ['all', 'All', ui.state.media.length], ['unsorted', 'Not sorted', count((m) => !platformsOf(m).length)],
      ...KEYS.map((p) => [p, PLATFORMS[p], count((m) => m.sorted[p])]),
    ], ui.libraryFilter, (key) => { ui.libraryFilter = key; ui.justSorted.clear(); render(); $('main').querySelector('.scroll').scrollTop = 0; }),
    h('div', { class: 'end' }, sizeSlider('library', fillRows), layoutBar('library'), selectAll));
  return [toolbar, h('div', { class: 'scroll' }, items.length
    ? LOOKS[ui.layout.library](items)
    : ui.libraryFilter === 'unsorted'
      ? empty('Everything is sorted', 'Drag each item onto a day in the timeline next.', button('Open timeline', () => go('timeline'), true))
      : empty(`Nothing sorted to ${PLATFORMS[ui.libraryFilter]} yet`, `Switch on ${PLATFORMS[ui.libraryFilter]} for any item to see it here. An item can be on several platforms at once.`))];
}
