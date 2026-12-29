// Building and filling in parts of the page.

export const $ = (id) => document.getElementById(id);

export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...children.flat().filter((c) => c != null && c !== false));
  return el;
}
function icon(d, box) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', box);
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(svg.namespaceURI, 'path');
  p.setAttribute('d', d);
  svg.append(p);
  return svg;
}
/** The ones drawn with a line instead of filled. */
function lineIcon(d) {
  const svg = icon(d, '0 0 16 16');
  svg.classList.add('line-icon');
  return svg;
}
const CHEVRONS = { left: 'M10 3.5 5.5 8l4.5 4.5', right: 'M6 3.5 10.5 8 6 12.5', down: 'M3.5 6 8 10.5 12.5 6' };
export const chevron = (to) => lineIcon(CHEVRONS[to]);
export const sunIcon = () => lineIcon('M8 5.2a2.8 2.8 0 1 0 0 5.6 2.8 2.8 0 0 0 0-5.6zM8 1.4v1.2M8 13.4v1.2M1.4 8h1.2M13.4 8h1.2M3.3 3.3l.9.9M11.8 11.8l.9.9M3.3 12.7l.9-.9M11.8 4.2l.9-.9');
export const moonIcon = () => lineIcon('M13.6 9.6A6 6 0 0 1 6.4 2.4a6 6 0 1 0 7.2 7.2z');
export const checkIcon = () => icon('M2 6.5 4.8 9.3 10 3.2', '0 0 12 12');
export const plusIcon = () => icon('M6 2v8M2 6h8', '0 0 12 12');
export const minusIcon = () => icon('M2 6h8', '0 0 12 12');
export const moreIcon = () => icon('M3 6.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zm5 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zm5 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z', '0 0 16 16');
/** The splitqueue mark: posts at different places in the week. */
export const queueIcon = () => icon('M2 2h6a1 1 0 0 1 1 1v1a1 1 0 0 1-1 1H2a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1zM6 6.5h8a1 1 0 0 1 1 1v1a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-1a1 1 0 0 1 1-1zM4 11h4a1 1 0 0 1 1 1v1a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-1a1 1 0 0 1 1-1z', '0 0 16 16');
export const warnIcon = () => icon('M8 1.5 15.2 14H.8zM7.2 6v4h1.6V6zm0 5v1.6h1.6V11z', '0 0 16 16');
export const clockIcon = () => icon('M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1zm0 1.6a5.4 5.4 0 1 1 0 10.8A5.4 5.4 0 0 1 8 2.6zM7.2 4.5v4l2.9 1.8.8-1.3-2.1-1.3V4.5z', '0 0 16 16');
export const playIcon = () => icon('M4 2.5v11l9-5.5z', '0 0 16 16');
export const stackIcon = () => icon('M2 5h9v9H2zM5 2h9v9h-2V4H5z', '0 0 16 16');

const BRANDS = {
  instagram: 'M7 2h10a5 5 0 0 1 5 5v10a5 5 0 0 1-5 5H7a5 5 0 0 1-5-5V7a5 5 0 0 1 5-5zM16 11.4a4 4 0 1 1-3.4-3.4 4 4 0 0 1 3.4 3.4zM17.5 6.5h.01',
  tiktok: 'M12.5 0h4a6 6 0 0 0 5.9 6v4a10 10 0 0 1-5.8-1.9v8.3A7.6 7.6 0 1 1 9 8.8v4.3a3.4 3.4 0 1 0 3.5 3.4z',
  facebook: 'M18 2h-3a5 5 0 0 0-5 5v3H7v4h3v8h4v-8h3l1-4h-4V7a1 1 0 0 1 1-1h3z',
};
export function brandIcon(platform) {
  const svg = icon(BRANDS[platform], '0 0 24 24');
  svg.classList.add('brand', platform);
  return svg;
}

const fmt = (opts) => { const f = new Intl.DateTimeFormat(undefined, opts); return (t) => f.format(t instanceof Date ? t : new Date(t)); };
export const fmtDay = fmt({ day: 'numeric', month: 'short' });
export const fmtWeekday = fmt({ weekday: 'short' });
export const fmtYear = fmt({ year: 'numeric' });
export const fmtMonth = fmt({ month: 'long', year: 'numeric' });
export const fmtFullDay = fmt({ dateStyle: 'full' });
export const fmtTime = fmt({ timeStyle: 'short' });
/** A time of day such as '18:00', the way this computer writes it. */
export const fmtClock = (time) => fmtTime(new Date(`2000-01-01T${time}`));
export const fmtFull = fmt({ dateStyle: 'full', timeStyle: 'short' });

const range = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
/** "28 Dec 2026 – 3 Jan 2027" */
export const fmtRange = (from, to) => range.formatRange(from, to);

/** Copies text and says so on the button. Resolves to false if the browser refuses. */
export async function copy(text, button) {
  try { await navigator.clipboard.writeText(text); } catch { return false; }
  const label = button.textContent;
  button.textContent = 'Copied';
  setTimeout(() => { button.textContent = label; }, 2500);
  return true;
}
for (const button of document.querySelectorAll('[data-copy]')) {
  button.addEventListener('click', () => {
    getSelection().selectAllChildren($(button.dataset.copy)); // so it can still be copied by hand if the browser refuses
    copy($(button.dataset.copy).textContent, button);
  });
}

let toastTimer;
export function notice(message, info, action) {
  $('notice').replaceChildren(message || '', action || '');
  $('notice').classList.toggle('info', Boolean(info));
  $('notice').hidden = !message;
}
export const clearError = () => { if (!$('notice').classList.contains('info') && !$('notice').querySelector('button')) notice(''); };

/** Says what changed, with a button that calls again(message) to undo it, or to redo what was just undone. */
export function undoable(message, again) {
  const undone = message === 'Undone';
  toast(message, () => again(undone ? 'Redone' : 'Undone'), undone ? 'Redo' : 'Undo');
}
export function toast(message, action, label) {
  clearTimeout(toastTimer);
  $('toast').hidden = false; // before the text, so screen readers notice it
  $('toast').replaceChildren(message, action ? h('button', { type: 'button', onclick: () => { $('toast').hidden = true; action(); } }, label) : '');
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 7000);
}
/** For the red line in a window: returns a function that shows a message there, or hides it when there's none. */
export const errorLine = (id) => (message) => {
  $(id).textContent = message || '';
  $(id).hidden = !message;
};
