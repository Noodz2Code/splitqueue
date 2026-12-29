// The library: every file, sorted to any number of platforms. It can be shown as pictures, a list, or folder by folder.
import { platformsOf } from '../../core/plan.js';
import { KEYS, PLATFORMS, plural } from '../../core/platforms.js';
import { toggleSort } from './actions.js';
import { groupPicked } from './carousels.js';
import { $, fmtDay, h, warnIcon } from './dom.js';
import { about, button, chip, empty, filterBar, flag, iconChip, layoutBar, nameButton, sizeSlider, thumb, toggleFilter, warningText } from './parts.js';
import { guideStrip } from './guide.js';
import { keepPicked, pickBar, pickButton, pickCircle } from './picking.js';
import { eitherOf, find, folderName, go, isGroup, render, ui } from './state.js';
import { ofType, showAllTypes, typeBar, typeName } from './types.js';

/** What the platform filter shows, before the file type is looked at. */
function sortedItems() {
  const chosen = ui.libraryFilter;
  if (!chosen.size) return ui.state.media;
  const unsorted = (m) => !platformsOf(m).length || ui.justSorted.has(m.id);
  return ui.state.media.filter((m) => (chosen.has('unsorted') && unsorted(m)) || platformsOf(m).some((p) => chosen.has(p)));
}

/** The parts of an item that every layout arranges in its own way. */
function parts(item) {
  const warnings = warningText(item, KEYS);
  return {
    props: { class: `tile${ui.picked.has(item.id) ? ' picked' : ''}${item.id === ui.selected ? ' selected' : ''}`, 'data-id': item.id, 'data-pick': item.id },
    pick: pickCircle(item.id, item.name, true),
    chips: KEYS.map((p) => iconChip(p, item.sorted[p], `${item.name} on ${PLATFORMS[p]}`, `sort-${item.id}-${p}`, () => toggleSort([item.id], p))),
    warnings,
    warning: warnings.length > 0 && h('p', { class: 'warning' }, warnIcon(), h('span', {}, warnings.map((text) => h('span', {}, text)))),
    kind: isGroup(item) ? `Carousel of ${item.slides.length}` : folderName(item.folder),
  };
}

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
window.addEventListener('resize', () => holdPlace(fillRows));

/** Runs change() and keeps the first item in view where it is, also when what's above it gets taller or goes away. */
export function holdPlace(change) {
  const scroll = document.querySelector('.scroll');
  const top = scroll?.getBoundingClientRect().top;
  const first = scroll?.scrollTop > 0 && [...scroll.querySelectorAll('.tile')].find((el) => el.getBoundingClientRect().bottom > top);
  const was = first && first.getBoundingClientRect().top;
  change();
  const now = first && document.querySelector(`#main .tile[data-id="${first.dataset.id}"]`);
  if (now) document.querySelector('.scroll').scrollTop += now.getBoundingClientRect().top - was;
}

/** A picture with its platforms under it. The name shows when you point at it. */
function picture(item) {
  const { props, pick, chips, warnings, warning, kind } = parts(item);
  const el = h('article', props, h('div', { class: 'frame' }, thumb(item, 'large', true),
    about(item, nameButton(item, 'tile'), h('div', { class: 'meta', title: item.folder }, `${fmtDay(item.created)} · ${kind}`), warning)),
  pick, flag(warnings), h('div', { class: 'chips', inert: Boolean(ui.picking) }, chips));
  // Very long shapes would leave no room for the buttons, or fill a whole row, so those are cropped a little.
  const shape = (ratio) => el.style.setProperty('--ratio', Math.min(2.4, Math.max(0.5, ratio || 1)));
  const img = el.querySelector('img');
  shape(item.ratio || img.naturalWidth / img.naturalHeight);
  if (!item.ratio && !img.complete) { // seen for the first time
    const reshape = () => {
      // Pictures move when one changes shape, and that mustn't happen under a finger on the mouse button.
      if (ui.pointerDown) window.addEventListener('pointerup', () => setTimeout(reshape, 50), { once: true });
      else { shape(img.naturalWidth / img.naturalHeight); holdPlace(fillRows); }
    };
    img.addEventListener('load', reshape, { once: true });
  }
  return el;
}

function row(item) {
  const { props, pick, chips, warning, kind } = parts(item);
  return h('tr', props, h('td', { class: 'pick-cell' }, pick), h('td', { class: 'thumb-cell' }, thumb(item, 'row')),
    h('td', { class: 'name-cell' }, nameButton(item, 'tile'), warning), h('td', { class: 'meta', title: item.folder }, kind),
    h('td', { class: 'meta' }, fmtDay(item.created)), chips.map((c) => h('td', { class: 'chip-cell', inert: Boolean(ui.picking) }, c)));
}

// Most changes are about a few items, so the others keep the element they had. That's what makes a big library quick.
const built = new Map(); // look and item id -> { from, el }
function kept(look, item, build) {
  const key = `${look} ${item.id}`;
  const from = JSON.stringify([item, folderName(item.folder), Boolean(ui.picking), [...ui.picked].indexOf(item.id), new Date().getFullYear()]);
  let old = built.get(key);
  if (old?.from !== from) { old = { from, el: build(item) }; built.set(key, old); }
  old.el.classList.toggle('selected', item.id === ui.selected);
  return old.el;
}

function folderSections(items) {
  const folders = new Map();
  for (const m of items) folders.set(m.folder, [...(folders.get(m.folder) || []), m]);
  return [...folders].sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true })).map(([folder, inside]) => h('section', { class: 'in-folder' },
    h('h2', { title: folder }, folderName(folder), h('span', {}, ` ${plural(inside.length, 'item')}`)),
    h('div', { class: 'tiles small' }, inside.map((m) => kept('picture', m, picture)))));
}

const LOOKS = {
  pictures: (items) => h('div', { class: 'tiles shaped' }, items.map((m) => kept('picture', m, picture))),
  folders: (items) => folderSections(items),
  list: (items) => h('table', { class: 'list' },
    h('thead', {}, h('tr', {}, h('th', { colspan: 2 }), h('th', {}, 'Name'), h('th', {}, 'Folder'), h('th', {}, 'Created'), KEYS.map((p) => h('th', { class: 'chip-cell' }, PLATFORMS[p])))),
    h('tbody', {}, items.map((m) => kept('row', m, row)))),
};

export function libraryPage() {
  const sorted = sortedItems();
  const items = ofType('library', sorted);
  const type = typeName('library');
  const media = ofType('library', ui.state.media);
  const count = (test) => media.filter(test).length;
  keepPicked(items.map((m) => m.id));
  const picked = [...ui.picked].map(find);
  const carousels = picked.filter(isGroup).length;
  const groupLabel = carousels > 1 ? 'Merge carousels' : carousels ? 'Add to carousel' : 'Make carousel';
  const bulk = (p) => {
    const on = picked.filter((m) => m.sorted[p]).length;
    return chip(p, on === picked.length || (on > 0 && 'mixed'), `Selected items on ${PLATFORMS[p]}`, `bulk-${p}`, () => toggleSort([...ui.picked], p));
  };
  const toolbar = h('div', { class: 'toolbar' }, pickButton(), filterBar('Show', [
    ['all', 'All', media.length], ['unsorted', 'Not sorted', count((m) => !platformsOf(m).length)],
    ...KEYS.map((p) => [p, PLATFORMS[p], count((m) => m.sorted[p])]),
  ], (key) => (key === 'all' ? !ui.libraryFilter.size : ui.libraryFilter.has(key)),
  (key) => { toggleFilter(ui.libraryFilter, key); ui.justSorted.clear(); render(); $('main').querySelector('.scroll').scrollTop = 0; }), typeBar('library', sorted),
  h('div', { class: 'end' }, sizeSlider('library', fillRows), layoutBar('library')));
  const bar = pickBar('Click items to select them. Shift-click selects everything in between.', [
    h('span', {}, 'Sort to'), h('div', { class: 'chips' }, KEYS.map(bulk)), picked.length > 1 && button(groupLabel, groupPicked, true),
  // File name order, so slide-1, slide-2, slide-10 are numbered the way they read.
  ], [...items].sort((x, y) => x.name.localeCompare(y.name, undefined, { numeric: true })).map((m) => m.id));
  const platforms = [...ui.libraryFilter].filter((key) => key !== 'unsorted').map((p) => PLATFORMS[p]);
  return [bar, toolbar, guideStrip(), h('div', { class: 'scroll' }, items.length
    ? LOOKS[ui.layout.library](items)
    : type
      ? empty(`No ${type} here`, 'Choose another file type or another filter.', showAllTypes('library'))
    : !platforms.length
      ? empty('Everything is sorted', 'Next, give each one a day in the Timeline.', button('Open Timeline', () => go('timeline'), true))
      : empty(`Nothing sorted to ${eitherOf(platforms)} yet`, `Switch on ${eitherOf(platforms)} for any item to see it here. One item can go to several platforms.`))];
}
