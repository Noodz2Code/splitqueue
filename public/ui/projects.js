// Switching between projects, and adding, renaming and deleting them. The page calls them workspaces.
// Opening another one loads the page again.
import { ALL } from '../../core/plan.js';
import { plural } from '../../core/platforms.js';
import { $, checkIcon, h, moreIcon, toast } from './dom.js';
import { atHome, inAll, projectName, ui } from './state.js';
import { api, apply, refresh } from './sync.js';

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
  $('project-edit').hidden = $('project-remove').hidden = inAll();
  for (const id of ['tabs', 'login-facebook', 'login-instagram', 'login-tiktok', 'manage', 'add']) $(id).hidden = atHome() || inAll();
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

let subject = null; // the workspace being renamed or deleted, or null for a new one
function projectError(message) { $('project-error').textContent = message || ''; $('project-error').hidden = !message; }

/** What's gone from splitqueue once a workspace is deleted. */
function losses({ folders, sorted, carousels, account, tiktok, keys }) {
  const planned = [[sorted, 'item'], [carousels, 'carousel']].filter(([n]) => n).map(([n, word]) => plural(n, word)).join(' and ');
  const lost = [
    folders && (folders === 1 ? 'its folder' : `its ${folders} folders`),
    planned && `the dates and posted marks of ${planned}`,
    account && `its login to ${account}`,
    tiktok && 'its TikTok login',
    keys && 'its app keys',
  ].filter(Boolean);
  return lost.length ? `splitqueue will forget ${new Intl.ListFormat('en').format(lost)}.` : 'This workspace is empty, so nothing is lost.';
}

/** what: new | rename | delete */
function openDialog(what, id) {
  const { projects } = ui.state;
  subject = projects.find((p) => p.id === id) || null;
  for (const menu of ['projects', 'workspace-menu']) $(menu).hidePopover();
  projectError('');
  const deleting = what === 'delete';
  const only = deleting && projects.length === 1;
  $('project-title').textContent = deleting ? `Delete ${subject.name}?` : subject ? 'Rename workspace' : 'New workspace';
  $('project-save').textContent = subject ? 'Rename' : 'Create';
  $('project-input').value = subject?.name || '';
  $('project-note').hidden = Boolean(subject);
  $('project-form').hidden = deleting;
  $('project-delete').hidden = !deleting;
  $('project-delete-actions').hidden = !deleting || only;
  $('project-close').hidden = deleting && !only; // that has Cancel
  $('project-keeps').hidden = only;
  if (deleting) $('project-loses').textContent = only ? 'This is your only workspace, so it can’t be deleted. Make another one first.' : losses(subject);
  $('project').showModal();
  if (!deleting) $('project-input').select();
}

export const newProject = () => openDialog('new');
$('project-new').addEventListener('click', newProject);
$('project-edit').addEventListener('click', () => openDialog('rename', ui.project));
$('project-remove').addEventListener('click', () => openDialog('delete', ui.project));
for (const id of ['project-close', 'project-delete-cancel']) $(id).addEventListener('click', () => $('project').close());
$('project-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = $('project-input').value;
  try {
    if (!subject) { location.href = address((await api('POST', '/api/projects', { name })).id, 'library'); return; }
    apply(await api('POST', '/api/project', { name }, subject.id));
    $('project').close();
    toast(`Renamed to ${projectName(subject.id)}`);
  } catch (err) { projectError(err.message); }
});
$('project-delete-go').addEventListener('click', async () => {
  try {
    await api('DELETE', `/api/projects/${subject.id}`);
    if (!atHome()) { location.replace('/'); return; }
    await refresh();
    $('project').close();
    toast(`${subject.name} is deleted`);
  } catch (err) { projectError(err.message); }
});

// The menu of one workspace on the start page. Its button opens it, and says whose it is just before that.
let menuOf = null;
export const workspaceMenu = (p) => h('button', {
  type: 'button', class: 'more', popovertarget: 'workspace-menu', 'aria-label': `Options for ${p.name}`, title: 'Rename or delete', 'data-key': `more-${p.id}`,
  onclick: (e) => {
    menuOf = p.id;
    const { right, bottom } = e.currentTarget.getBoundingClientRect();
    $('workspace-menu').style.left = `${Math.max(16, right - 160)}px`;
    $('workspace-menu').style.top = `${Math.min(bottom + 4, innerHeight - 100)}px`;
  },
}, moreIcon());
$('workspace-rename').addEventListener('click', () => openDialog('rename', menuOf));
$('workspace-delete').addEventListener('click', () => openDialog('delete', menuOf));
