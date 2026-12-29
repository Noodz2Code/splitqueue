// Drag and drop, for cards in the timeline and slides in the pop-up.
// Pointer events rather than native drag: Firefox won't start a native drag from the buttons inside a card.
import { setDates } from './actions.js';
import { moveSlide } from './carousels.js';
import { h } from './dom.js';
import { donePicking, pickedCards } from './picking.js';
import { find, ui } from './state.js';
import { applyPending } from './sync.js';

/** cards: what moves along, as [{ item, platforms }]. */
function startDrag(e, cards) {
  if (e.button !== 0 || e.pointerType === 'touch' || e.target.closest('.mark')) return;
  const source = e.currentTarget;
  const box = source.getBoundingClientRect();
  ui.drag = { cards, platforms: cards.flatMap((c) => c.platforms), source, x0: e.clientX, y0: e.clientY, x: e.clientX, y: e.clientY, dx: e.clientX - box.left, dy: e.clientY - box.top, width: box.width, active: false };
}

/** A card of the timeline. If it's one of the selected ones, the others come along. */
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
  const el = document.elementFromPoint(ui.drag.x, ui.drag.y);
  if (ui.drag.slide != null) {
    const over = el?.closest('.slide');
    return over ? { el: over, index: Number(over.dataset.index) } : null;
  }
  if (!el || el.closest('.lane, .corner')) return null;
  if (el.closest('.tray')) return { tray: true };
  const day = el.closest('[data-day]')?.dataset.day;
  return day ? { day } : null;
}

function paintDrag() {
  ui.drag.ghost.style.transform = `translate(${ui.drag.x - ui.drag.dx}px, ${ui.drag.y - ui.drag.dy}px)`;
  const target = dropTarget();
  ui.drag.target = target;
  const spots = !target ? [] : target.el ? [target.el] : target.tray ? [document.querySelector('.tray')]
    : [...document.querySelectorAll(`[data-day="${target.day}"]`)].filter((c) => !c.dataset.platform || ui.drag.platforms.includes(c.dataset.platform));
  document.querySelectorAll('.drop').forEach((c) => { if (!spots.includes(c)) c.classList.remove('drop'); });
  spots.forEach((c) => c.classList.add('drop'));
}

function edgeScroll() { // keep moving through the days while the pointer rests near an edge
  if (!ui.drag?.active) return;
  if (ui.drag.slide != null) { paintDrag(); requestAnimationFrame(edgeScroll); return; }
  const scroll = document.querySelector('.plan .scroll');
  const r = scroll.getBoundingClientRect();
  const left = r.left + document.querySelector('.corner').offsetWidth;
  const near = 70;
  // Cards from the tray cross the left edge on their way in, so it only scrolls once the pointer has been past it.
  if (ui.drag.x > left + near) ui.drag.entered = true;
  if (ui.drag.y > r.top && ui.drag.y < r.bottom) {
    if (ui.drag.x > r.right - near) scroll.scrollLeft += Math.min(18, (ui.drag.x - r.right + near) / 4);
    else if (ui.drag.entered && ui.drag.x > r.left && ui.drag.x < left + near) scroll.scrollLeft -= Math.min(18, (left + near - ui.drag.x) / 4);
  }
  if (ui.drag.x > r.left) {
    if (ui.drag.y > r.bottom - 40) scroll.scrollTop += 8;
    else if (ui.drag.y < r.top + 40) scroll.scrollTop -= 8;
  }
  paintDrag();
  requestAnimationFrame(edgeScroll);
}

export function endDrag(drop) {
  const d = ui.drag;
  ui.drag = null;
  if (!d?.active) return;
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
  if (!drop || !d.target || !cards.length) return;
  if (d.slide != null) { moveSlide(cards[0].item, d.slide, d.target.index); return; }
  setDates(cards, d.target.tray ? null : d.target.day).then((moved) => { if (moved && d.picked) donePicking(); });
}

document.addEventListener('pointermove', (e) => {
  if (ui.pointerDown && !e.buttons) { ui.pointerDown = false; applyPending(); } // released where the page couldn't see it
  if (!ui.drag) return;
  ui.drag.x = e.clientX;
  ui.drag.y = e.clientY;
  if (ui.drag.active) return;
  if (Math.hypot(ui.drag.x - ui.drag.x0, ui.drag.y - ui.drag.y0) < 5) return;
  ui.drag.active = true;
  ui.drag.ghost = ui.drag.source.cloneNode(true);
  ui.drag.ghost.classList.add('ghost');
  ui.drag.ghost.style.width = `${ui.drag.width}px`;
  document.body.append(ui.drag.ghost);
  if (ui.drag.picked) ui.drag.ghost.append(h('span', { class: 'drag-count' }, String(ui.drag.cards.length)));
  (ui.drag.picked ? document.querySelectorAll('.card.picked:not(.ghost)') : [ui.drag.source]).forEach((c) => c.classList.add('dragging'));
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
