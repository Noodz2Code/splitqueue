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
export const checkIcon = () => icon('M2 6.5 4.8 9.3 10 3.2', '0 0 12 12');
export const plusIcon = () => icon('M6 2v8M2 6h8', '0 0 12 12');
export const minusIcon = () => icon('M2 6h8', '0 0 12 12');
export const moreIcon = () => icon('M3 6.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zm5 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3zm5 0a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3z', '0 0 16 16');
/** The splitqueue mark: posts at different places in the week. */
export const queueIcon = () => icon('M2 2h6a1 1 0 0 1 1 1v1a1 1 0 0 1-1 1H2a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1zM6 6.5h8a1 1 0 0 1 1 1v1a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-1a1 1 0 0 1 1-1zM4 11h4a1 1 0 0 1 1 1v1a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1v-1a1 1 0 0 1 1-1z', '0 0 16 16');
export const warnIcon = () => icon('M8 1.5 15.2 14H.8zM7.2 6v4h1.6V6zm0 5v1.6h1.6V11z', '0 0 16 16');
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
export const fmtTime = fmt({ timeStyle: 'short' });
export const fmtFull = fmt({ dateStyle: 'full', timeStyle: 'short' });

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
/** The notice's buttons while a login is open in another window. If a site refuses the app itself, it never sends anyone back here. */
export function loginButtons(stop, changeApp, help) {
  const buttons = document.createDocumentFragment();
  buttons.append(
    help ? h('button', { type: 'button', onclick: () => { stop(); help(); } }, 'It shows an error') : '', ' ',
    h('button', { type: 'button', onclick: () => { stop(); changeApp(); } }, 'Use a different app'), ' ',
    h('button', { type: 'button', onclick: stop }, 'Dismiss'));
  return buttons;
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
