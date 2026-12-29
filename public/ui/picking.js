// Selecting several items at once, in the Library and in the Timeline. The code calls it picking: select() opens the pop-up.
// While it's on, a click anywhere on an item picks it, or leaves it out again.
import { undated } from '../../core/plan.js';
import { checkIcon, h } from './dom.js';
import { button } from './parts.js';
import { find, render, ui } from './state.js';

let anchor = null; // the last one clicked, where a shift-click starts from

/** What stands for one card in the Timeline: an item on one platform, or on all the platforms it has no date for. */
export const cardKey = (item, platform) => `${item.id} ${platform || 'undated'}`;

/** The picked cards as [{ item, platforms }]. */
export const pickedCards = () => [...ui.picked].map((key) => {
  const [id, platform] = key.split(' ');
  const item = find(id);
  return { item, platforms: !item ? [] : platform === 'undated' ? undated(item) : [platform] };
}).filter(({ platforms }) => platforms.length);

export function stopPicking() {
  ui.picking = null;
  ui.picked.clear();
  anchor = null;
}

/** After something is done with the picked ones: ready for the next few, or back to normal if it started with a circle. */
export function donePicking() {
  if (ui.picking === 'circle') stopPicking();
  else ui.picked.clear();
  render();
}

/** Something that's no longer on the page can't stay picked, because nobody would see what happens to it. */
export function keepPicked(keys) {
  const shown = new Set(keys);
  for (const key of ui.picked) if (!shown.has(key)) ui.picked.delete(key);
}

export function pickAll(keys) {
  for (const key of keys) ui.picked.add(key);
  render();
}

/** With shift, everything from the last one clicked up to this one, in that order. */
function pick(el, range) {
  const key = el.dataset.pick;
  const beside = [...el.closest('.tray-list, .late-list, .scroll').querySelectorAll('[data-pick]')].map((other) => other.dataset.pick);
  const [from, to] = [beside.indexOf(anchor), beside.indexOf(key)];
  if (range && from >= 0 && ui.picked.has(anchor)) {
    const between = beside.slice(Math.min(from, to), Math.max(from, to) + 1);
    for (const k of from < to ? between : between.reverse()) ui.picked.add(k);
  } else if (!ui.picked.delete(key)) ui.picked.add(key);
  anchor = key;
  if (!ui.picked.size && ui.picking === 'circle') stopPicking();
  render();
}

// One listener that comes before the item's own buttons, so while picking none of them opens the pop-up.
document.addEventListener('click', (e) => {
  const el = e.target.closest?.('[data-pick]');
  const onCircle = e.target.closest?.('.pick');
  if (!el || !(ui.picking || onCircle)) return;
  e.stopPropagation();
  if (!e.target.matches('input')) e.preventDefault(); // or the label would click its box as well
  ui.picking ||= 'circle';
  pick(el, e.shiftKey);
}, true);

/** The circle in the corner. numbered: the order matters, so it shows that instead of a tick. */
export function pickCircle(key, name, numbered) {
  const on = ui.picked.has(key);
  const box = h('input', { type: 'checkbox', 'aria-label': `Select ${name}`, 'data-key': `pick-${key}` });
  box.checked = on;
  return h('label', { class: 'pick' }, box, on && h('span', { class: 'pick-mark' }, numbered ? String([...ui.picked].indexOf(key) + 1) : checkIcon()));
}

export const pickButton = () => h('button', {
  type: 'button', class: 'btn', 'aria-pressed': String(Boolean(ui.picking)), 'data-key': 'select',
  onclick: () => { if (ui.picking) stopPicking(); else ui.picking = 'button'; render(); },
}, 'Select');

/** The bar at the top while picking. It takes the place of the header, so nothing below it moves. all: every key that "Select all" picks, if there's such a button. */
export function pickBar(hint, actions, all) {
  if (!ui.picking) return null;
  const count = ui.picked.size;
  return h('div', { class: 'pick-bar', role: 'group', 'aria-label': 'Selected items' },
    count ? [h('strong', {}, `${count} selected`), ...actions] : h('span', {}, hint),
    h('div', { class: 'end' },
      all?.length > count && button('Select all', () => pickAll(all)),
      count > 0 && button('Deselect all', () => { ui.picked.clear(); render(); }),
      button('Done', () => { stopPicking(); render(); })));
}
