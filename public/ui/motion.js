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

/** Cards that just got another day settle into place. */
export function landed(ids) {
  for (const id of ids) {
    document.querySelectorAll(`.cell .card[data-id="${id}"]`).forEach((el) => {
      if (calm.matches) fadeIn(el);
      else el.animate([{ transform: 'scale(1.05)', boxShadow: '0 10px 28px oklch(0.2 0.02 180 / 0.3)' }, { transform: 'none', boxShadow: '0 0 0 transparent' }], { duration: 280, easing: EASE });
    });
  }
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
