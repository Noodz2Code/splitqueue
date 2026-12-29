// Adding and removing folders, and the planned files that can’t be found.
import { names, plural } from '../../core/platforms.js';
import { $, errorLine, h, notice, toast } from './dom.js';
import { go, projectName, ui } from './state.js';
import { api, apply } from './sync.js';

const addError = errorLine('add-error');
export function openFolders() { addError(''); if (!$('folders').open) $('folders').showModal(); }
/** For when the folder picker is no help. */
function pasteFolder(error) { openFolders(); addError(error); $('path').focus(); }

async function addFolder(path) {
  const before = new Set(ui.state.media.map((m) => m.id));
  const add = $('add-form').querySelector('button');
  add.disabled = true; // a big folder takes a while
  add.textContent = 'Reading…';
  notice('Reading the folder…', true);
  let next;
  try { next = await api('POST', '/api/folders', { path }); } finally {
    notice('');
    add.disabled = false;
    add.textContent = 'Add';
  }
  $('folders').close();
  ui.libraryFilter.clear(); // so the new files show
  ui.typeFilter.library.clear();
  ui.view = 'library';
  apply(next);
  go('library');
  toast(`${plural(next.media.filter((m) => !before.has(m.id)).length, 'item')} added. Choose where each one goes.`);
}

export async function chooseFolder() {
  $('add').disabled = true;
  notice('Choose a folder in the window that just opened.', true,
    h('button', { type: 'button', onclick: () => { notice(''); pasteFolder(); } }, 'Can’t see it? Paste a path'));
  try {
    const { path } = await api('POST', '/api/browse', {});
    notice('');
    if (path) await addFolder(path);
  } catch (e) { notice(''); pasteFolder(e.message); }
  $('add').disabled = false;
}

export function renderFolders() {
  const lost = ui.state.lost || [];
  $('folders-title').textContent = `Folders in ${projectName()}`;
  $('manage').textContent = lost.length ? `Folders (${lost.length} missing)` : 'Folders';
  $('folder-keeps').hidden = !ui.state.folders.length;
  $('folder-list').replaceChildren(...lostList(lost), ...ui.state.folders.map((f) => h('div', { class: 'folder folder-top' },
    h('div', {}, h('div', { class: 'folder-path' }, f.path),
      h('div', { class: `folder-note${f.missing ? ' missing' : ''}` }, f.missing ? 'This folder can’t be read. It may have been moved, or its drive isn’t connected.' : plural(f.count, 'item'))),
    h('button', { type: 'button', class: 'btn', 'aria-label': `Remove ${f.path} from splitqueue`, onclick: () => removeFolder(f) }, 'Remove'))));
}

/** Planned items whose files disappeared. Without this they'd silently drop out of the calendar. */
function lostList(lost) {
  if (!lost.length) return [];
  return [h('div', { class: 'folder' }, h('h3', {}, 'Planned files that can’t be found'),
    h('p', { class: 'folder-note' }, 'They may have been deleted or moved somewhere splitqueue doesn’t look. Put a file back, or add the folder it’s in now, and its plan returns.')),
  ...lost.map((l) => h('div', { class: 'folder folder-top' },
    h('div', {}, h('div', { class: 'folder-path' }, l.name), h('div', { class: 'folder-note' }, `${names(l.platforms) || 'No platform'} · ${l.folder}`)),
    h('button', { type: 'button', class: 'btn', 'aria-label': `Delete the plan for ${l.name}`, onclick: () => forgetPlan(l) }, 'Delete plan')))];
}

async function forgetPlan(item) {
  addError('');
  try { apply(await api('POST', '/api/forget', { key: item.key })); $('path').focus(); } catch (e) { addError(e.message); }
}

async function removeFolder(folder) {
  try {
    apply(await api('DELETE', `/api/folders/${folder.id}`));
    $('path').focus();
  } catch (e) { addError(e.message); }
}

$('add').addEventListener('click', chooseFolder);
$('manage').addEventListener('click', openFolders);
$('folders-choose').addEventListener('click', () => { $('folders').close(); chooseFolder(); }); // its message is behind the window otherwise
$('folders-close').addEventListener('click', () => $('folders').close());
$('add-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  addError('');
  try { await addFolder($('path').value); e.target.reset(); } catch (err) { addError(err.message); }
});
