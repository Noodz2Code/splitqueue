// Making, editing and taking apart carousels. Each change can be undone.
import { combineSorted, withoutExtension } from '../../core/carousels.js';
import { notice, undoable } from './dom.js';
import { stopPicking } from './picking.js';
import { find, isGroup, plainId, projectOf, render, select, ui } from './state.js';
import { api, apply } from './sync.js';

const newId = () => [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join('');
const toGroup = (item) => ({ id: item.id, name: item.name, slides: item.slides.map((m) => m.id), sorted: item.sorted, caption: item.caption });

/** Swaps the carousels in remove for the ones in add. Undo swaps them back. */
async function changeGroups(remove, add, message, handDown) {
  try {
    const body = { remove: remove.map((g) => plainId(g.id)), add: add.map((g) => ({ ...g, id: plainId(g.id) })), handDown };
    apply(await api('POST', '/api/groups', body, projectOf([...add, ...remove][0].id)));
    if (message) undoable(message, (text) => changeGroups(add, remove, text, handDown));
    return true;
  } catch (e) { notice(e.message); render(); return false; }
}
/** Sends only the fields being edited, and undo restores only those. */
export function editGroup(item, edit, message) {
  const old = Object.fromEntries(Object.keys(edit).map((key) => [key, toGroup(item)[key]]));
  return changeGroups([{ id: item.id, ...old }], [{ id: item.id, ...edit }], message);
}
/** Each file gets the carousel's dates, caption and posted marks. */
export const ungroup = (item) => changeGroups([toGroup(item)], [], `${item.name} ungrouped. Its files keep the dates and posted marks`, true);

/** Combines the picked items in the order they were picked. Any carousel among them comes first and is extended. */
export async function groupPicked() {
  const items = [...ui.picked].map(find);
  const groups = items.filter(isGroup);
  const ordered = [...groups, ...items.filter((m) => !isGroup(m))];
  const slides = ordered.flatMap((m) => (isGroup(m) ? m.slides.map((x) => x.id) : [m.id]));
  const id = groups[0]?.id || newId();
  const name = groups[0]?.name || withoutExtension(ordered[0].name);
  if (!await changeGroups(groups.map(toGroup), [{ id, name, slides, sorted: combineSorted(ordered), caption: ordered.find((m) => m.caption)?.caption || '' }], `${name} is now a carousel of ${slides.length}`)) return;
  stopPicking();
  ui.justSorted.add(id);
  render();
  select(id);
}

export function moveSlide(item, from, to) {
  if (from === to || to < 0 || to >= item.slides.length) return;
  const slides = item.slides.map((m) => m.id);
  slides.splice(to, 0, ...slides.splice(from, 1));
  ui.slideIndex = to;
  editGroup(item, { slides }, `Slide ${from + 1} moved to ${to + 1}`);
}

export function takeOut(item, index) {
  if (item.slides.length <= 2) { ungroup(item); return; } // one item on its own isn't a carousel
  editGroup(item, { slides: item.slides.filter((_, i) => i !== index).map((m) => m.id) }, `${item.slides[index].name} taken out of ${item.name}`);
}
