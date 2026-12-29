// Movement that shows where something came from or went. It never holds anything up: the page has already changed when
// it starts. With reduced motion, things only fade.
import { find, ui } from './state.js';

const calm = matchMedia('(prefers-reduced-motion: reduce)');
const EASE = 'cubic-bezier(0.16, 1, 0.3, 1)';
let pressed = { x: -1, y: -1 };
document.addEventListener('pointerdown', (e) => { pressed = { x: e.clientX, y: e.clientY }; }, true);

const inView = (r) => r.width > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
const holds = (r, { x, y }) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;

/** The item's picture on the page: the one that was clicked, or else the first in view. */
function pictureOf(id) {
  const all = [...document.querySelectorAll(`#main [data-id="${id}"] .thumb`)].map((el) => [el, el.getBoundingClientRect()]).filter(([, r]) => inView(r));
  return all.find(([, r]) => holds(r, pressed)) || all[0];
}

/** Where a picture of this shape is inside the pop-up, which shows it whole. */
function shownAt(box, ratio) {
  const width = Math.min(box.width, box.height * ratio);
  const height = width / ratio;
  return { left: box.left + (box.width - width) / 2, top: box.top + (box.height - height) / 2, width, height };
}

/** How the whole picture has to be moved and cut to look like its thumbnail, which fills its box from near the top. */
function asThumb(whole, small) {
  const scale = Math.max(small.width / whole.width, small.height / whole.height);
  const cutX = (whole.width * scale - small.width) / 2;
  const cutY = whole.height * scale - small.height;
  const x = small.left - cutX - whole.left;
  const y = small.top - cutY * 0.1 - whole.top;
  return {
    transform: `translate(${x}px, ${y}px) scale(${scale})`,
    clipPath: `inset(${(cutY * 0.1) / scale}px ${cutX / scale}px ${(cutY * 0.9) / scale}px round ${6 / scale}px)`,
  };
}
const WHOLE = { transform: 'none', clipPath: 'inset(0px 0px 0px round 6px)' };

/** Moves a copy of the item's picture between its place on the page and the pop-up. False if there's nothing to move. */
function fly(id, media, opening, duration) {
  document.querySelectorAll('.flying').forEach((el) => el.remove());
  const [place, small] = pictureOf(id) || [];
  const img = place?.querySelector('img');
  if (calm.matches || !media?.width || !img?.naturalWidth || img.hidden || (find(id)?.slides && ui.slideIndex)) return false;
  const whole = shownAt(media, img.naturalWidth / img.naturalHeight);
  const copy = img.cloneNode();
  copy.className = 'flying';
  Object.assign(copy.style, { left: `${whole.left}px`, top: `${whole.top}px`, width: `${whole.width}px`, height: `${whole.height}px` });
  document.body.append(copy);
  const steps = [asThumb(whole, small), WHOLE];
  const flight = copy.animate(opening ? steps : steps.reverse(), { duration, easing: EASE, fill: 'forwards' });
  flight.finished.catch(() => {}).then(() => copy.remove());
  return flight;
}

const fadeIn = (el, duration = 180) => el.animate([{ opacity: 0 }, { opacity: 1 }], { duration, easing: 'ease-out' });

/** Call when the pop-up has just opened. */
export function openedFrom(id, popup, backdrop) {
  fadeIn(backdrop);
  fadeIn(popup);
  const media = popup.querySelector('[data-src]');
  const flight = fly(id, media?.getBoundingClientRect(), true, 340);
  if (flight) media.firstChild.animate([{ opacity: 0 }, { opacity: 0 }], { duration: 340 }); // the copy is on its way there
}

/** Call when the pop-up has just closed. media: where its picture was. */
export const closedTo = (id, media) => { fly(id, media, false, 260); };

/** Next and Previous: the picture comes in from the side you're going to. */
export function stepped(popup, by) {
  const el = popup.querySelector('[data-src]')?.firstChild;
  if (calm.matches) { if (el) fadeIn(el); return; }
  el?.animate([{ opacity: 0, transform: `translateX(${by * 24}px)` }, { opacity: 1, transform: 'none' }], { duration: 200, easing: EASE });
}

// ---------- cards that make room

const plain = (el) => el.getAnimations().forEach((a) => a.cancel());
/** Where the cards of the calendar are now: list and card -> its place. A card that's in two lists is there twice. */
function places() {
  const found = new Map();
  for (const el of document.querySelectorAll('.plan :is(.card[data-pick], .now)')) {
    const list = el.closest('.late, .tray') ? el.closest('.late, .tray').className.split(' ')[0] : 'week';
    found.set(`${list} ${el.dataset.pick || 'now'}`, el);
  }
  return found;
}
const boxes = (found) => new Map([...found].map(([key, el]) => [key, el.getBoundingClientRect()]));

let dropped = null; // { key, from }: the card that was just let go, and where
/** Call when a card is let go, so that it moves on from there. */
export function landing(key, from) {
  const mine = { key: `week ${key}`, from };
  dropped = mine;
  setTimeout(() => { if (dropped === mine) dropped = null; }, 1500); // it wasn't saved
}

/** Runs change() and lets every card that has another place after it glide there. */
export function gliding(change) {
  const week = () => document.querySelector('.week')?.dataset.first;
  if (calm.matches || !document.querySelector('.plan') || ui.selected) { change(); return; }
  const [was, first] = [boxes(places()), week()];
  if (dropped) was.set(dropped.key, dropped.from);
  change();
  if (week() !== first) return; // another week, so nothing went from one place to the other
  const now = places();
  now.forEach(plain);
  for (const [key, to] of boxes(now)) {
    const from = was.get(key);
    const [x, y] = from ? [from.left - to.left, from.top - to.top] : [0, 0];
    if ((!x && !y) || !(inView(from) || inView(to))) continue;
    const el = now.get(key);
    const mine = key === dropped?.key;
    if (mine) dropped = null;
    el.animate([{ transform: `translate(${x}px, ${y}px)`, zIndex: 1, ...(mine && { boxShadow: '0 12px 32px rgb(0 0 0 / 0.45)' }) }, { transform: 'none', zIndex: 1, ...(mine && { boxShadow: '0 0 0 transparent' }) }], { duration: mine ? 260 : 220, easing: EASE });
  }
}

/** Opens a gap for each of slots, [{ time, text }], in a day of the calendar. The cards in it move apart. */
export function makeRoom(column, slots) {
  const list = column.querySelector('.day-list');
  if (list.dataset.room === '1' && document.querySelectorAll('.day-list[data-room]').length === 1) { keepInSight(column); return; }
  gliding(() => {
    emptyRoom();
    list.dataset.room = '1';
    for (const { time, text } of slots) {
      const slot = document.createElement('div');
      slot.className = `slot${slots.length > 1 ? ' small' : ''}`;
      slot.textContent = text;
      slot.dataset.time = time;
      list.insertBefore(slot, [...list.children].find((el) => el.dataset.time > time) || null);
      fadeIn(slot, 160);
    }
  });
  keepInSight(column);
}
/** When the gap is above or below what shows of a long day, a label says at what time it lands. */
function keepInSight(column) {
  const slot = column.querySelector('.slot');
  const view = document.querySelector('.plan .scroll').getBoundingClientRect();
  const r = slot?.getBoundingClientRect();
  column.classList.toggle('beyond', Boolean(r) && (r.top > Math.min(view.bottom, innerHeight) - 24 || r.bottom < view.top + 60));
  if (slot) column.dataset.lands = slot.textContent;
}
function emptyRoom() {
  document.querySelectorAll('.slot').forEach((el) => el.remove());
  document.querySelectorAll('.day-list[data-room]').forEach((el) => { delete el.dataset.room; });
  document.querySelectorAll('.day.beyond').forEach((el) => el.classList.remove('beyond'));
}
export function closeRoom() { if (document.querySelector('.day-list[data-room]')) gliding(emptyRoom); }

/** Cards that just got another day settle into place. */
export function landed(ids) {
  for (const id of ids) {
    document.querySelectorAll(`.day .card[data-id="${id}"]`).forEach((el) => {
      if (el.getAnimations().length) return; // it's already on its way
      if (calm.matches) fadeIn(el);
      else el.animate([{ transform: 'scale(1.05)', boxShadow: '0 10px 28px rgb(0 0 0 / 0.4)' }, { transform: 'none', boxShadow: '0 0 0 transparent' }], { duration: 280, easing: EASE });
    });
  }
}

/** The check mark of a day where the last post was just ticked. */
export function finished(day) {
  const path = document.querySelector(`.day[data-day="${day}"] .all-done path`);
  if (!path) return;
  if (calm.matches) { fadeIn(path.closest('.all-done')); return; }
  path.closest('.all-done').animate([{ color: 'var(--accent-ink)', transform: 'scale(1.18)' }, { color: 'var(--accent-ink)', transform: 'none', offset: 0.35 }, {}], { duration: 1600, easing: 'ease-out' });
  path.animate([{ strokeDasharray: '14 14', strokeDashoffset: 14 }, { strokeDasharray: '14 14', strokeDashoffset: 0 }], { duration: 380, delay: 80, fill: 'backwards', easing: EASE });
}

/** The tick of something that was just posted. */
export function ticked(ids) {
  for (const id of ids) {
    document.querySelectorAll(`.card.posted[data-id="${id}"] .mark, #detail .mark:has(:checked)`).forEach((el) => {
      if (calm.matches) fadeIn(el);
      else el.firstChild.animate([{ transform: 'scale(0.6)' }, { transform: 'scale(1.25)', offset: 0.45 }, { transform: 'none' }], { duration: 320, easing: 'ease-out' });
    });
  }
}
