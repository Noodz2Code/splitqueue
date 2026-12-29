// Switching between projects, and adding, renaming and deleting them. The page calls them workspaces.
// Opening another one loads the page again.
import { ALL, platformsOf } from '../../core/plan.js';
import { plural } from '../../core/platforms.js';
import { $, checkIcon, h, toast } from './dom.js';
import { atHome, inAll, isGroup, projectName, ui } from './state.js';
import { api, apply } from './sync.js';

const address = (id, view) => `/?project=${id}#${view}`;

/** One line of the menu. ALL goes to the timeline, the only page it has. */
function line(id, about, late) {
  const open = id === ui.project;
  return h('a', {
    href: address(id, id === ALL ? 'timeline' : ui.view), 'aria-current': open ? 'page' : null, 'data-key': `project-${id}`,
    onclick: (e) => { if (open && !e.ctrlKey && !e.metaKey) { e.preventDefault(); $('projects').hidePopover(); } },
  }, h('span', { class: 'project-tick' }, open && checkIcon()), h('span', { class: 'project-label' }, projectName(id)),
  h('span', { class: `project-about${late ? ' warn' : ''}` }, late ? `${late} overdue` : about));
}

export function renderProjects() {
  const { projects } = ui.state;
  const name = projectName();
  document.title = name ? `${name} – splitqueue` : 'splitqueue';
  // The start page has nothing to switch, and all workspaces together only have the timeline.
  $('project-button').hidden = atHome();
  $('project-edit').hidden = inAll();
  for (const id of ['tabs', 'login-facebook', 'login-instagram', 'manage', 'add']) $(id).hidden = atHome() || inAll();
  if (!ui.state.folders.length) $('add').hidden = true; // the empty page has this button in the middle
  $('project-name').textContent = name;
  $('project-button').setAttribute('aria-label', `Workspace: ${name}`);
  const sum = (key) => projects.reduce((n, p) => n + p[key], 0);
  $('project-list').replaceChildren(
    ...(projects.length > 1 ? [line(ALL, plural(sum('items'), 'item'), sum('late'))] : []),
    ...projects.map((p) => line(p.id, p.folders ? plural(p.items, 'item') : 'No folders yet', p.late)));
}

$('projects').addEventListener('beforetoggle', () => {
  const { left, bottom } = $('project-button').getBoundingClientRect();
  $('projects').style.left = `${Math.max(16, Math.min(left, innerWidth - 352))}px`;
  $('projects').style.top = `${bottom + 6}px`;
});
$('projects').addEventListener('toggle', (e) => {
  if (e.newState !== 'open') return;
  $('projects').querySelector('[aria-current]')?.focus();
});

// ---------- adding, renaming and deleting

let editing = false; // renaming the open project, rather than making a new one
function projectError(message) { $('project-error').textContent = message || ''; $('project-error').hidden = !message; }

function openDialog(edit) {
  editing = edit;
  $('projects').hidePopover();
  projectError('');
  $('project-title').textContent = edit ? 'Rename or delete workspace' : 'New workspace';
  $('project-save').textContent = edit ? 'Rename' : 'Create';
  $('project-input').value = edit ? projectName() : '';
  $('project-note').hidden = edit;
  $('project-delete').hidden = !edit;
  if (edit) {
    const { media, projects } = ui.state;
    const only = projects.length === 1;
    const lose = [[media.filter((m) => !isGroup(m) && platformsOf(m).length).length, 'sorted item'], [media.filter(isGroup).length, 'carousel']]
      .filter(([n]) => n).map(([n, word]) => plural(n, word)).join(' and ');
    $('project-loses').textContent = only ? 'This is your only workspace, so it can’t be deleted.'
      : `Deleting ${projectName()} removes its folders and login from splitqueue${lose ? `, with the dates and posted marks of ${lose}` : ''}. Your files stay where they are.`;
    $('project-delete-go').hidden = only;
  }
  $('project').showModal();
  $('project-input').select();
}

export const newProject = () => openDialog(false);
$('project-new').addEventListener('click', newProject);
$('project-edit').addEventListener('click', () => openDialog(true));
$('project-close').addEventListener('click', () => $('project').close());
$('project-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = $('project-input').value;
  try {
    if (!editing) { location.href = address((await api('POST', '/api/projects', { name })).id, 'library'); return; }
    apply(await api('POST', '/api/project', { name }));
    $('project').close();
    toast(`Renamed to ${projectName()}`);
  } catch (err) { projectError(err.message); }
});
$('project-delete-go').addEventListener('click', async () => {
  try {
    await api('DELETE', `/api/projects/${ui.project}`);
    location.replace('/');
  } catch (err) { projectError(err.message); }
});
