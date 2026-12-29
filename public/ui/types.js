// Showing only some types of file, such as MP4 or PNG, in the Library and in the Timeline.
import { $, h } from './dom.js';
import { button } from './parts.js';
import { render, ui } from './state.js';

const SAME = { JPEG: 'JPG', HEIF: 'HEIC' }; // two spellings of one type
const KINDS = { image: 'Images', video: 'Videos' };

function typeOf(file) {
  const ending = file.name.split('.').pop().toUpperCase();
  return SAME[ending] || ending;
}
/** Every type a carousel or file belongs to: its kind and its ending, for each of its slides. */
const typesOf = (item) => new Set((item.slides || [item]).flatMap((file) => [file.kind, typeOf(file)]));

/** The items of the chosen type. A carousel counts if any of its slides is of that type. */
export function ofType(page, items) {
  const type = ui.typeFilter[page];
  return type === 'all' ? items : items.filter((m) => typesOf(m).has(type));
}

/** What the chosen type is called, or nothing when every type is shown. */
export function typeName(page) {
  const type = ui.typeFilter[page];
  return type === 'all' ? '' : KINDS[type]?.toLowerCase() || `${type} files`;
}

function show(page, type) {
  ui.typeFilter[page] = type;
  render();
  if (page === 'library') $('main').querySelector('.scroll').scrollTop = 0;
}
export const showAllTypes = (page) => button('Show all types', () => show(page, 'all'));

/** The menu of types. It lists only what's in these folders, and counts what each choice would show. */
export function typeMenu(page, items) {
  const kinds = { image: new Set(), video: new Set() };
  for (const m of ui.state.media) for (const file of m.slides || [m]) kinds[file.kind].add(typeOf(file));
  const current = ui.typeFilter[page];
  const all = items.map(typesOf);
  const option = (type, text) => h('option', { value: type, selected: type === current }, `${text} (${all.filter((types) => types.has(type)).length})`);
  return h('select', { class: `types${current === 'all' ? '' : ' on'}`, 'aria-label': 'File type', 'data-key': 'types', onchange: (e) => show(page, e.target.value) },
    h('option', { value: 'all', selected: current === 'all' }, `All file types (${items.length})`),
    Object.entries(KINDS).filter(([kind]) => kinds[kind].size || current === kind).map(([kind, text]) => h('optgroup', { label: text },
      option(kind, `All ${text.toLowerCase()}`), [...kinds[kind]].sort().map((type) => option(type, type)))));
}
