// Picking a day and a time: a month to click in, and a time to type or choose. It's one small window that opens under
// whatever was clicked. Nothing changes until you confirm, so a half-picked moment is never saved.
import { datedPosts, monthDays, monthFrom } from '../../core/calendar.js';
import { addDays, dayDate, readTime } from '../../core/days.js';
import { $, chevron, fmtClock, fmtFullDay, fmtMonth, fmtWeekday, h } from './dom.js';
import { lastTime, longMoment, today, ui } from './state.js';

const TIMES = ['09:00', '12:00', '18:00', '21:00'];
const FURTHEST = 700; // days from today, a little before the furthest the server takes
const box = $('picker');
let at = null; // { date, time, month, focus, withTime, clear, done, key }

/** Turns a text field into one for a time. It can be typed in any usual way, and the arrow keys change it by 15 minutes. */
export function timeField(input, onchange) {
  const show = (time) => { input.value = fmtClock(time); input.removeAttribute('aria-invalid'); };
  input.addEventListener('input', () => onchange?.(readTime(input.value)));
  input.addEventListener('change', () => {
    const time = readTime(input.value);
    if (time) show(time); else input.setAttribute('aria-invalid', 'true');
  });
  input.addEventListener('keydown', (e) => {
    const by = { ArrowUp: 15, ArrowDown: -15 }[e.key];
    const time = by && readTime(input.value);
    if (!time) return;
    e.preventDefault();
    const [hours, minutes] = time.split(':').map(Number);
    const next = (Math.floor((hours * 60 + minutes) / 15 + (by < 0 && minutes % 15 ? 1 : 0)) * 15 + by + 1440) % 1440;
    show(readTime(`${Math.floor(next / 60)}:${String(next % 60).padStart(2, '0')}`));
    onchange?.(readTime(input.value));
  });
  return { show, read: () => readTime(input.value) };
}

/**
 * Opens under a button. date and time: what's picked already. withTime false: only a day, and clicking one is enough.
 * clear: also offers to take the date away. done({ date, time }) gets the choice, or { date: null }.
 */
export function pickMoment(button, { label, date, time, withTime = true, clear = false, done }) {
  const from = date || today();
  at = { date: date || null, time: time || lastTime(), month: monthFrom(from), focus: from, withTime, clear, done, key: button.dataset.key };
  // Everything outside an open window is out of reach, so it has to be inside.
  (button.closest('dialog') || document.body).append(box);
  box.setAttribute('aria-label', label);
  draw();
  box.showPopover();
  const { left, top, bottom } = button.getBoundingClientRect();
  const { offsetWidth: width, offsetHeight: height } = box;
  const below = bottom + 6 + height <= innerHeight - 8 || top - 6 - height < 8;
  box.style.left = `${Math.max(8, Math.min(left, innerWidth - width - 8))}px`;
  box.style.top = `${Math.max(8, below ? Math.min(bottom + 6, innerHeight - height - 8) : top - 6 - height)}px`;
  focusDay();
}

const focusDay = () => box.querySelector(`[data-date="${at.focus}"]`)?.focus();
const reachable = (day) => day >= addDays(today(), -FURTHEST) && day <= addDays(today(), FURTHEST);

function finish(choice) {
  const { done } = at;
  box.hidePopover();
  done(choice);
}
function goTo(day) {
  if (!reachable(day)) return;
  Object.assign(at, { focus: day, month: monthFrom(day) });
  draw();
  focusDay();
}
function choose(day) {
  if (!at.withTime) { finish({ date: day }); return; }
  Object.assign(at, { date: day });
  goTo(day);
}

function draw() {
  const busy = new Set(datedPosts(ui.state.media).map((post) => post.date));
  const now = today();
  const days = monthDays(at.month);
  if (!days.includes(at.focus)) at.focus = at.month;
  const step = (by, name) => h('button', { type: 'button', class: 'btn icon-only quiet', 'aria-label': name, onclick: () => { at.month = at.focus = monthFrom(at.month, by); draw(); } }, chevron(by < 0 ? 'left' : 'right'));
  const day = (key) => h('button', {
    type: 'button', 'data-date': key, tabindex: key === at.focus ? '0' : '-1', disabled: !reachable(key),
    class: `pick-day${key.slice(0, 7) === at.month.slice(0, 7) ? '' : ' other'}${key < now ? ' past' : ''}`,
    'aria-pressed': String(key === at.date), 'aria-current': key === now ? 'date' : null,
    'aria-label': `${fmtFullDay(dayDate(key))}${busy.has(key) ? ', has posts' : ''}`, onclick: () => choose(key),
  }, String(Number(key.slice(8))), busy.has(key) && h('i', {}));
  box.replaceChildren(
    h('div', { class: 'picker-head' }, step(-1, 'Previous month'), h('strong', { 'aria-live': 'polite' }, fmtMonth(dayDate(at.month))), step(1, 'Next month')),
    h('div', { class: 'picker-days', onkeydown: arrows }, days.slice(0, 7).map((key) => h('span', { 'aria-hidden': 'true' }, fmtWeekday(dayDate(key)))), days.map(day)),
    ...(at.withTime ? [timePart(), footer()] : []));
}

function arrows(e) {
  const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
  const months = { PageUp: -1, PageDown: 1 }[e.key];
  if (!by && !months) return;
  e.preventDefault();
  goTo(by ? addDays(at.focus, by) : monthFrom(at.focus, months));
}

function timePart() {
  const input = h('input', { type: 'text', class: 'field', 'aria-label': 'Time', autocomplete: 'off', spellcheck: 'false', onkeydown: (e) => { if (e.key === 'Enter') { e.preventDefault(); confirm(); } } });
  const chips = [...new Set([...TIMES, lastTime()])].sort().map((time) => h('button', { type: 'button', class: 'time-chip', 'data-time': time, onclick: () => { field.show(time); set(time); } }, fmtClock(time)));
  const field = timeField(input, set);
  function set(time) {
    at.time = time;
    for (const c of chips) c.setAttribute('aria-pressed', String(c.dataset.time === time));
    box.querySelector('.picker-foot')?.replaceWith(footer());
  }
  if (at.time) field.show(at.time);
  for (const c of chips) c.setAttribute('aria-pressed', String(c.dataset.time === at.time));
  return h('div', { class: 'picker-time' }, h('label', {}, 'Time', input), h('div', { class: 'time-chips', role: 'group', 'aria-label': 'Usual times' }, chips));
}

const ready = () => Boolean(at.date && at.time);
function confirm() { if (ready()) finish({ date: at.date, time: at.time }); }
const footer = () => h('div', { class: 'picker-foot' },
  h('button', { type: 'button', class: 'btn primary', disabled: !ready(), onclick: confirm }, ready() ? `Set ${longMoment(at)}` : at.date ? 'Type a time, like 18:00' : 'Pick a day'),
  at.clear && h('button', { type: 'button', class: 'btn quiet', onclick: () => finish({ date: null }) }, 'Clear date'));

// The page may have been drawn again in the meantime, so the button that opened this can be another one now.
box.addEventListener('toggle', (e) => {
  if (e.newState === 'open' || !at) return;
  const { key } = at;
  at = null;
  if (key && (document.activeElement === document.body || !document.activeElement)) document.querySelector(`[data-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
});
