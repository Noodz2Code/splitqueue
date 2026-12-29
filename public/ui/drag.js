// Drag and drop, for cards in the calendar and slides in the pop-up.
// Pointer events rather than native drag: Firefox won't start a native drag from the buttons inside a card.
import { addDays } from '../../core/days.js';
import { weekOf } from '../../core/calendar.js';
import { setDates } from './actions.js';
import { moveSlide } from './carousels.js';
import { fmtClock, h } from './dom.js';
import { closeRoom, landing, makeRoom } from './motion.js';
import { cardKey, donePicking, pickedCards } from './picking.js';
import { find, lastTime, render, today, ui } from './state.js';
import { applyPending } from './sync.js';

/** cards: what moves along, as [{ item, platforms }]. */
function startDrag(e, cards) {
  if (e.button !== 0 || e.pointerType === 'touch' || e.target.closest('.mark')) return;
  const source = e.currentTarget;
  const box = source.getBoundingClientRect();
  ui.drag = { cards, platforms: cards.flatMap((c) => c.platforms), source, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, dx: e.clientX - box.left, dy: e.clientY - box.top, width: box.width, active: false };
}

/** A card of the calendar. If it's one of the selected ones, the others come along. */
export function startCardDrag(e, item, platforms) {
  const picked = e.currentTarget.classList.contains('picked');
  startDrag(e, picked ? pickedCards() : [{ item, platforms }]);
  if (ui.drag) ui.drag.picked = picked;
}

export function startSlideDrag(e, item, index) {
  startDrag(e, [{ item, platforms: [] }]);
  if (ui.drag) ui.drag.slide = index;
}

function dropTarget() {
  const { drag } = ui;
  const el = document.elementFromPoint(drag.x, drag.y);
  if (drag.slide != null) {
    const over = el?.closest('.slide');
    return over ? { el: over, index: Number(over.dataset.index) } : null;
  }
  if (!el) return null;
  const arrow = el.closest('[data-week]');
  if (arrow) return { el: arrow, week: Number(arrow.dataset.week) };
  if (el.closest('.tray')) return { tray: true };
  const day = el.closest('[data-day]')?.dataset.day;
  return day ? { day } : null;
}

function paintDrag() {
  const { drag } = ui;
  drag.ghost.style.transform = `translate(${drag.x - drag.dx}px, ${drag.y - drag.dy}px)`;
  const target = dropTarget();
  drag.target = target;
  const spots = !target ? [] : target.el ? [target.el] : target.tray ? [document.querySelector('.tray')]
    : [document.querySelector(`.day[data-day="${target.day}"]`)];
  if (drag.slide == null) showRoom(target?.day && spots[0], target?.day);
  document.querySelectorAll('.drop').forEach((c) => { if (!spots.includes(c)) c.classList.remove('drop'); });
  spots.forEach((c) => c.classList.add('drop'));
}

const MOST_SLOTS = 5; // with more cards than this, one gap says how many there are

/** Opens a gap in the day under the pointer, at the exact place where each card will be, and closes the one before it. */
function showRoom(column, day) {
  const { drag } = ui;
  if (!column) { closeRoom(); return; }
  const slots = drag.cards.flatMap(({ item, platforms }) => {
    const { date, time, posted } = item.sorted[platforms[0]] || {};
    return date === day || (posted && !time) ? [] : [{ time: time || lastTime(), text: fmtClock(time || lastTime()) }]; // on its own day it stays where it is
  }).sort((a, b) => a.time.localeCompare(b.time));
  if (slots.length > MOST_SLOTS) slots.splice(0, slots.length, { time: slots[0].time, text: `${slots.length} cards` });
  makeRoom(column, slots);
}

const FLIP_AFTER = 600; // milliseconds over an arrow or the calendar's edge before it goes to the next week
const FLIP_AGAIN = 900;

/** Which way to turn the week while a card is held over an arrow, or against the left or right edge of the calendar. */
function flipping(r) {
  const { drag } = ui;
  if (drag.target?.week) return drag.target.week;
  // Cards from the tray cross the left edge on their way in, so that only counts once the pointer has been past it.
  if (drag.x > r.left + 60) drag.entered = true;
  if (drag.y < r.top || drag.y > r.bottom) return 0;
  return drag.x > r.right - 20 ? 1 : drag.entered && drag.x > r.left - 20 && drag.x < r.left + 20 ? -1 : 0;
}

/** Runs while something is dragged: turns the week, and scrolls near the top and bottom. */
function edgeScroll() {
  const { drag } = ui;
  if (!drag?.active) return;
  if (drag.slide == null) {
    const week = document.querySelector('.plan .scroll');
    const stacked = getComputedStyle(week).overflowY === 'visible'; // in a narrow window the days are rows, and the page scrolls
    const scroll = stacked ? document.getElementById('main') : week;
    const r = scroll.getBoundingClientRect();
    const by = stacked ? drag.target?.week || 0 : flipping(r);
    if (by !== drag.flip) Object.assign(drag, { flip: by, flipAt: performance.now() + FLIP_AFTER });
    else if (by && performance.now() > drag.flipAt) {
      drag.flipAt = performance.now() + FLIP_AGAIN;
      const [now] = weekOf(today());
      const next = addDays(ui.week || now, 7 * by);
      ui.week = next === now ? null : next;
      render();
    }
    if (stacked || drag.x > r.left) {
      if (drag.y > r.bottom - 40) scroll.scrollTop += 8;
      else if (drag.y < r.top + 40) scroll.scrollTop -= 8;
    }
  }
  paintDrag();
  requestAnimationFrame(edgeScroll);
}

export function endDrag(drop) {
  const d = ui.drag;
  ui.drag = null;
  if (!d?.active) return;
  const from = d.ghost.getBoundingClientRect();
  d.ghost.remove();
  document.querySelectorAll('.dragging').forEach((c) => c.classList.remove('dragging'));
  document.body.classList.remove('is-dragging');
  document.querySelectorAll('.drop').forEach((c) => c.classList.remove('drop'));
  // The browser may still send a click for this press; it must not open the panel.
  const swallow = (e) => { e.stopPropagation(); e.preventDefault(); };
  window.addEventListener('click', swallow, { capture: true, once: true });
  setTimeout(() => window.removeEventListener('click', swallow, { capture: true }), 0);
  applyPending();
  const cards = d.cards.map(({ item, platforms }) => ({ item: find(item.id), platforms })).filter(({ item }) => item);
  if (!drop || !d.target?.day || !cards.length) closeRoom();
  if (!drop || !d.target || !cards.length) return;
  if (d.slide != null) { moveSlide(cards[0].item, d.slide, d.target.index); return; }
  if (d.target.week) return;
  if (cards.length === 1) landing(cardKey(cards[0].item, cards[0].platforms), from);
  // The gap stays open until the card is in it.
  setDates(cards, d.target.tray ? null : d.target.day).then((moved) => { closeRoom(); if (moved && d.picked) donePicking(); });
}

document.addEventListener('pointermove', (e) => {
  if (ui.pointerDown && !e.buttons) { ui.pointerDown = false; applyPending(); } // released where the page couldn't see it
  const { drag } = ui;
  if (!drag) return;
  drag.x = e.clientX;
  drag.y = e.clientY;
  if (drag.active) return;
  if (Math.hypot(drag.x - drag.x0, drag.y - drag.y0) < 5) return;
  drag.active = true;
  drag.ghost = drag.source.cloneNode(true);
  drag.ghost.classList.add('ghost');
  drag.ghost.style.width = `${drag.width}px`;
  document.body.append(drag.ghost);
  if (drag.picked) drag.ghost.append(h('span', { class: 'drag-count' }, String(drag.cards.length)));
  (drag.picked ? document.querySelectorAll('.card.picked:not(.ghost)') : [drag.source]).forEach((c) => c.classList.add('dragging'));
  document.body.classList.add('is-dragging');
  getSelection()?.removeAllRanges();
  edgeScroll();
});
document.addEventListener('pointerup', (e) => {
  if (ui.drag?.active) { ui.drag.x = e.clientX; ui.drag.y = e.clientY; paintDrag(); }
  endDrag(true);
});
document.addEventListener('pointercancel', () => endDrag(false));
window.addEventListener('blur', () => endDrag(false));
document.addEventListener('dragstart', (e) => { if (e.target.closest?.('.card, .tile, .slide')) e.preventDefault(); });

document.addEventListener('pointerdown', () => { ui.pointerDown = true; }, true);
for (const type of ['pointerup', 'pointercancel']) {
  document.addEventListener(type, () => { ui.pointerDown = false; setTimeout(applyPending, 50); }, true); // after the click
}
