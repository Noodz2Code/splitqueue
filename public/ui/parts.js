// Pieces that several screens use.
import { addDays, dayDate } from '../../core/days.js';
import { carouselWarnings, PLATFORMS } from '../../core/platforms.js';
import { setPosted } from './actions.js';
import { brandIcon, checkIcon, fmtDay, fmtFull, h, minusIcon, playIcon, plusIcon, stackIcon, warnIcon } from './dom.js';
import { isGroup, isOverdue, LAYOUTS, momentName, render, select, today, ui } from './state.js';

export const warningText = (item, platforms) => platforms.flatMap((p) => carouselWarnings(item, p));

/** A sign that something may not fit a platform. The reasons show on hover, and in the pop-up. */
export const flag = (problems) => problems.length > 0
  && h('span', { class: 'flag', role: 'img', title: problems.join('\n'), 'aria-label': `Warning: ${problems.join(' ')}` }, warnIcon());

/** A warning with its reason written out. */
export const warningLine = (text) => h('p', { class: 'warning' }, warnIcon(), h('span', {}, text));

const pictures = new Map(); // where it's shown -> its img, reused between redraws so thumbnails don't flicker
/** The thumbnail of a file, { id, mtime }. key says where on the page it's shown. */
export function picture(key, { id, mtime }, { large, ...props } = {}) {
  const src = `/thumb/${id}?v=${mtime}${large ? '&large' : ''}`;
  let img = pictures.get(key);
  if (img?.getAttribute('src') !== src) {
    img = h('img', { src, alt: '', ...props });
    img.addEventListener('error', () => { img.hidden = true; });
    pictures.set(key, img);
  }
  return img;
}

/** large: for where it's shown big. */
export function thumb(item, slot, large) {
  const box = h('button', { type: 'button', class: 'thumb', tabindex: '-1', 'aria-hidden': 'true', onclick: () => select(item.id) });
  box.append(picture(`${slot}-${item.id}`, item.slides?.[0] || item, { large, loading: 'lazy', draggable: 'false' }));
  if (item.kind === 'video') box.append(h('span', { class: 'play' }, playIcon()));
  if (isGroup(item)) box.append(h('span', { class: 'play count' }, stackIcon(), String(item.slides.length)));
  return box;
}

export const nameButton = (item, slot) => h('button', {
  type: 'button', class: `name${!isGroup(item) && item.name.length > 22 ? ' long' : ''}`, title: `${item.name}\nCreated ${fmtFull(item.created)}`,
  'data-key': `name-${slot}-${item.id}`, onclick: () => select(item.id),
  dir: 'auto',
}, item.name.split(/(?<=[-_])|(?=\.[^.]+$)/).flatMap((part) => [part, h('wbr')])); // file names have no spaces to break at

/** Switches a platform on or off. on can be 'mixed', for several items that aren't all on it. */
export const chip = (platform, on, label, key, onclick) => h('button', {
  type: 'button', class: `chip ${platform}`, 'aria-pressed': String(on), 'aria-label': label, 'data-key': key, onclick,
}, on === 'mixed' ? minusIcon() : on ? checkIcon() : plusIcon(), PLATFORMS[platform]);

/** The strip over a picture that says what it is. The whole strip opens the item, like the picture under it. */
export const about = (item, ...lines) => h('div', { class: 'about', onclick: (e) => { if (!e.target.closest('button')) select(item.id); } }, lines);

/** What's planned for an entry, in words. */
export const entryName = (entry) => (entry.posted ? 'posted' : !entry.date ? 'no date yet'
  : `${momentName(entry)}${entry.failed ? ', failed' : isOverdue(entry) ? ', overdue' : entry.scheduled ? ', scheduled' : ''}`);

/** The same switch as a small icon. When it's on, it also says the day it's planned for, or that it's posted. */
export function iconChip(platform, entry, label, key, onclick) {
  const when = entry?.posted ? 'Posted' : entry?.date ? fmtDay(dayDate(entry.date)) : '';
  return h('button', {
    type: 'button', class: `chip icon ${platform}`, 'aria-pressed': String(Boolean(entry)), 'aria-label': label, 'data-key': key, onclick,
    title: entry ? `On ${PLATFORMS[platform]}, ${entryName(entry)}. Click to take it off.` : `Add to ${PLATFORMS[platform]}`,
  }, entry && !when && checkIcon(), brandIcon(platform), when && h('span', { class: 'chip-when' }, when));
}

/** The platforms as small icons that only inform. */
export const brands = (platforms) => h('span', { class: 'brands' }, platforms.map((p) => h('span', { role: 'img', 'aria-label': PLATFORMS[p], title: PLATFORMS[p] }, brandIcon(p))));

export function postedBox(item, platform, slot) {
  const { date, posted } = item.sorted[platform] || {};
  const box = h('input', {
    type: 'checkbox', disabled: !date && !posted, 'aria-label': `${item.name} posted on ${PLATFORMS[platform]}`,
    'data-key': `posted-${slot}-${item.id}-${platform}`, onchange: (e) => setPosted([{ item, platforms: [platform] }], e.target.checked),
  });
  box.checked = Boolean(posted);
  return h('label', { class: 'mark', title: posted ? `Marked posted ${fmtFull(posted)}` : !date ? 'Give it a date first' : null }, box, h('span', {}, 'Posted'));
}

/** A choice of day. It stops a little before the furthest day the server takes. */
export const dateInput = (props) => h('input', { type: 'date', min: addDays(today(), -700), max: addDays(today(), 700), ...props });

/** A choice of time. It can't be left empty, because everything with a date has a time. */
export const timeInput = (props) => h('input', { type: 'time', required: true, ...props });

/** A row of filters. options: [key, text, count], isOn(key): whether it's switched on. */
export function filterBar(label, options, isOn, onpick) {
  return h('div', { class: 'filter', role: 'group', 'aria-label': label }, options.map(([key, text, n]) => h('button', {
    type: 'button', 'aria-pressed': String(isOn(key)), 'data-key': `filter-${key}`, onclick: () => onpick(key),
  }, n == null ? text : `${text} ${n}`)));
}

/** Several filters of a row can be on together, and then show what fits any of them. 'all' switches them all off. */
export function toggleFilter(chosen, key) {
  if (key === 'all') chosen.clear();
  else if (!chosen.delete(key)) chosen.add(key);
}

/** Switches how a page shows its items. This browser remembers it. */
export const layoutBar = (page) => h('div', { class: 'filter', role: 'group', 'aria-label': 'Show items as' }, Object.entries(LAYOUTS[page]).map(([key, text]) => h('button', {
  type: 'button', 'aria-pressed': String(key === ui.layout[page]), 'data-key': `layout-${key}`,
  onclick: () => { ui.layout[page] = key; localStorage.setItem(`${page}-layout`, key); render(); },
}, text)));

/** Makes a page's pictures larger or smaller as you drag. This browser remembers it. */
export const sizeSlider = (page, arrange) => h('label', { class: 'size' }, 'Size', h('input', {
  type: 'range', min: 0.5, max: 2, step: 0.1, value: ui.size[page], 'aria-label': 'Picture size', 'data-key': 'size',
  oninput: (e) => {
    ui.size[page] = Number(e.target.value);
    localStorage.setItem(`${page}-size`, ui.size[page]);
    const scroll = document.querySelector('.scroll');
    const { scrollWidth, scrollHeight } = scroll;
    document.getElementById('main').style.setProperty('--size', ui.size[page]);
    arrange?.();
    // Everything moves as it grows, so stay at about the same place.
    scroll.scrollLeft *= scroll.scrollWidth / scrollWidth;
    scroll.scrollTop *= scroll.scrollHeight / scrollHeight;
  },
}));

export const empty = (title, text, ...buttons) => h('div', { class: 'empty' }, h('h2', {}, title), h('p', {}, text), ...buttons);
export const button = (label, onclick, primary) => h('button', { type: 'button', class: `btn${primary ? ' primary' : ''}`, 'data-key': `btn-${label}`, onclick }, label);
