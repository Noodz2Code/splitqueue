// The date and time of an item on one platform, as two fields in the pop-up. They save by themselves. That waits until
// you stop typing, because a half-typed time is another time, and could be one that has passed.
import { PLATFORMS } from '../../core/platforms.js';
import { setDate } from './actions.js';
import { h } from './dom.js';
import { dateInput, timeInput } from './parts.js';
import { find, lastTime, redrawLeftField, rememberTime } from './state.js';

let typed = null; // { id, platform, date, time }, what's typed and not saved yet
let saving = Promise.resolve();
let timer;

/** Saves what's typed. Resolves once everything is saved. */
export function saveWhen() {
  clearTimeout(timer);
  const item = typed && find(typed.id);
  if (item?.sorted[typed.platform]) saving = setDate(item, [typed.platform], typed.date, typed.date && typed.time);
  typed = null;
  return saving;
}
window.addEventListener('pagehide', saveWhen);

export function whenFields(item, platform) {
  const entry = item.sorted[platform];
  const props = (what) => ({
    'aria-label': `${what} for ${PLATFORMS[platform]}`, 'data-key': `${what.toLowerCase()}-${platform}`, onchange: type,
    onkeydown: (e) => { if (e.key === 'Enter') saveWhen(); },
    onblur: () => { saveWhen(); redrawLeftField(); },
  });
  const date = dateInput({ value: entry.date, ...props('Date') });
  const time = timeInput({ value: entry.time || lastTime(), ...props('Time') });
  function type() {
    if (!date.validity.valid || !time.validity.valid) return;
    if (!date.value && !typed && !find(item.id)?.sorted[platform]?.date) { rememberTime(time.value); return; } // a time without a date yet
    if (typed && (typed.id !== item.id || typed.platform !== platform)) saveWhen();
    typed = { id: item.id, platform, date: date.value || null, time: time.value };
    clearTimeout(timer);
    timer = setTimeout(saveWhen, 700);
  }
  return h('div', { class: 'when-fields' }, date, time);
}
