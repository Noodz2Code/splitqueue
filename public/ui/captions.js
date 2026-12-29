// The caption of an item. It saves by itself while you type.
import { $, notice } from './dom.js';
import { find, plainId, projectOf } from './state.js';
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
