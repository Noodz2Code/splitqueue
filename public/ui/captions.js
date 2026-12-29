// The caption of an item, and its field in the pop-up. It saves by itself while you type.
import { CAPTION_MAX, PLATFORMS } from '../../core/platforms.js';
import { $, h, notice, warnIcon } from './dom.js';
import { find, plainId, projectOf, redrawLeftField } from './state.js';
import { api, apply } from './sync.js';

const drafts = new Map(); // item id -> what's typed and not saved yet
let timer;

/** What the caption is right now, also when it isn't saved yet. */
export const captionOf = (item) => drafts.get(item.id) ?? item.caption;

function say(text) { if ($('caption-state')) $('caption-state').textContent = text; }

export function typeCaption(id, text) {
  drafts.set(id, text);
  say('');
  clearTimeout(timer);
  timer = setTimeout(saveCaptions, 800);
}

/** Saves what's typed. Text that couldn't be saved is kept, and tried again the next time. */
export async function saveCaptions() {
  clearTimeout(timer);
  for (const [id, text] of [...drafts]) {
    const item = find(id);
    if (!item || item.caption === text.trim()) { drafts.delete(id); continue; }
    try {
      const next = await api('POST', '/api/caption', { id: plainId(id), caption: text }, projectOf(id));
      if (drafts.get(id) === text) { drafts.delete(id); say('Saved'); }
      apply(next);
    } catch (e) { say('Not saved'); notice(e.message); }
  }
}
window.addEventListener('pagehide', saveCaptions);

// ---------- the field

const field = (item) => h('textarea', {
  id: 'item-caption', rows: 5, dir: 'auto', 'data-key': 'item-caption', placeholder: 'What the post says, with its hashtags', 'aria-describedby': 'caption-state',
  oninput: (e) => { typeCaption(item.id, e.target.value); captionLength(item.id, e.target.value); },
  onblur: () => { saveCaptions(); redrawLeftField(); },
}, captionOf(item));

export function captionPart(item) {
  return h('div', { class: 'caption' }, h('label', { for: 'item-caption' }, 'Caption for every platform'),
    h('span', { id: 'caption-state', role: 'status' }), field(item), h('p', { id: 'caption-length', class: 'warning', hidden: true }));
}

/** Says it when the caption is too long for a platform the item is on. */
export function captionLength(id, text) {
  const n = text.trim().length;
  const over = Object.keys(CAPTION_MAX).filter((p) => find(id).sorted[p] && n > CAPTION_MAX[p]);
  $('caption-length').hidden = !over.length;
  $('caption-length').replaceChildren(...over.flatMap((p) => [warnIcon(), `${n - CAPTION_MAX[p]} characters too long for ${PLATFORMS[p]}, which takes ${CAPTION_MAX[p]}.`]));
}
