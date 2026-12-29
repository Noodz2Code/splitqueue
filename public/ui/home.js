// The start page: select a workspace, look at all of them together, or make a new one.
import { ALL } from '../../core/plan.js';
import { dayDate } from '../../core/days.js';
import { plural } from '../../core/platforms.js';
import { fmtDay, h, queueIcon } from './dom.js';
import { isNew } from './guide.js';
import { brands, button, images } from './parts.js';
import { newProject, workspaceMenu } from './projects.js';
import { dayName, isOverdue, today, ui } from './state.js';

const status = ({ late, next }) => [
  late > 0 && h('span', { class: 'when' }, `${late} overdue`),
  h('span', {}, next ? `Next post ${next === today() ? 'today' : fmtDay(dayDate(next))}` : late ? '' : 'Nothing planned yet'),
];

function cover({ id, mtime }, project) {
  const src = `/thumb/${id}?v=${mtime}`;
  const key = `home-${project}-${id}`;
  let img = images.get(key);
  if (img?.getAttribute('src') !== src) {
    img = h('img', { src, alt: '' });
    img.addEventListener('error', () => { img.hidden = true; });
    images.set(key, img);
  }
  return h('span', {}, img);
}

const workspace = (p) => h('div', { class: 'workspace' }, h('a', { href: `/?project=${p.id}`, 'data-key': `home-${p.id}` },
  h('span', { class: 'covers' }, p.covers.length ? p.covers.map((c) => cover(c, p.id)) : h('span', { class: 'no-covers' }, queueIcon())),
  h('strong', { dir: 'auto' }, p.name),
  h('span', { class: 'workspace-about' }, p.folders ? `${plural(p.items, 'item')} in ${plural(p.folders, 'folder')}` : 'No folders yet. Open it to add one.'),
  p.account && h('span', { class: 'workspace-about' }, `Publishes to ${p.account}`),
  p.folders > 0 && h('span', { class: 'workspace-about' }, status(p))), workspaceMenu(p));

const NEXT_UP = 6;

/** What's overdue and what's coming, from every workspace. Each one opens in its own Timeline. */
function nextUp(projects) {
  const posts = projects.flatMap((p) => p.upcoming.map((post) => ({ ...post, project: p }))).sort((a, b) => a.date.localeCompare(b.date)).slice(0, NEXT_UP);
  if (!posts.length) return null;
  return h('section', { class: 'next-up', 'aria-labelledby': 'next-up' }, h('h3', { id: 'next-up' }, 'Next up'),
    h('ol', {}, posts.map((post) => h('li', {}, h('a', { href: `/?project=${post.project.id}&open=${post.id}#timeline`, class: isOverdue(post) ? 'overdue' : null, 'data-key': `next-${post.project.id}-${post.id}-${post.date}` },
      cover(post.cover, `next-${post.project.id}`),
      h('strong', { class: 'next-day' }, dayName(post.date), isOverdue(post) && h('span', {}, 'Overdue')),
      h('span', { class: 'next-name', dir: 'auto' }, post.name, projects.length > 1 && h('span', {}, post.project.name)), brands(post.platforms))))));
}

export function homePage() {
  const { projects } = ui.state;
  const all = { late: projects.reduce((n, p) => n + p.late, 0), next: projects.map((p) => p.next).filter(Boolean).sort()[0] };
  return h('div', { class: 'scroll' }, h('div', { class: 'home' },
    h('div', { class: 'home-head' }, h('h2', {}, 'Select workspace'), button('New workspace', newProject)),
    isNew() && h('p', { class: 'home-intro' }, 'Plan videos and pictures for Instagram, TikTok and Facebook, straight from the folders on this computer. Open a workspace to start.'),
    projects.length > 1 && h('a', { class: 'workspace-all', href: `/?project=${ALL}#timeline`, 'data-key': 'home-all' },
      h('strong', {}, 'All workspaces'), h('span', { class: 'workspace-about' }, 'One timeline of everything'), h('span', { class: 'workspace-about end' }, status(all))),
    h('div', { class: 'workspaces' }, projects.map(workspace)), nextUp(projects)));
}
