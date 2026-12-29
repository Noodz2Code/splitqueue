// Showing only some types of file, such as MP4 or PNG, in the Library and in the Timeline.
import { $ } from './dom.js';
import { button, filterBar, toggleFilter } from './parts.js';
import { eitherOf, render, ui } from './state.js';

const SAME = { JPEG: 'JPG', HEIF: 'HEIC' }; // two spellings of one type

function typeOf(file) {
  const ending = file.name.split('.').pop().toUpperCase();
  return SAME[ending] || ending;
}
const typesOf = (item) => (item.slides || [item]).map(typeOf);

/** The items of any of the chosen types. A carousel counts if one of its slides does. */
export function ofType(page, items) {
  const chosen = ui.typeFilter[page];
  return chosen.size ? items.filter((m) => typesOf(m).some((type) => chosen.has(type))) : items;
}

/** What the chosen types are called, or nothing when every type is shown. */
export const typeName = (page) => (ui.typeFilter[page].size ? `${eitherOf([...ui.typeFilter[page]])} files` : '');

export const showAllTypes = (page) => button('Show all types', () => { ui.typeFilter[page].clear(); render(); });

/** A button for each type in these folders, videos first, with how many each would show. None if there's only one type. */
export function typeBar(page, items) {
  const kinds = { video: new Set(), image: new Set() };
  for (const m of ui.state.media) for (const file of m.slides || [m]) kinds[file.kind].add(typeOf(file));
  const types = [...[...kinds.video].sort(), ...[...kinds.image].sort()];
  if (types.length < 2 && !ui.typeFilter[page].size) return null;
  const all = items.map((m) => new Set(typesOf(m)));
  return filterBar('File type', [['all-types', 'All types', null], ...types.map((type) => [type, type, all.filter((own) => own.has(type)).length])],
    (key) => (key === 'all-types' ? !ui.typeFilter[page].size : ui.typeFilter[page].has(key)),
    (key) => {
      toggleFilter(ui.typeFilter[page], key === 'all-types' ? 'all' : key);
      render();
      if (page === 'library') $('main').querySelector('.scroll').scrollTop = 0;
    });
}
