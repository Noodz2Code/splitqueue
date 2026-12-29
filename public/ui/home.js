// The start page: select a workspace, look at all of them together, or make a new one.
import { ALL, byTime } from '../../core/plan.js';
import { dayDate, momentOf } from '../../core/days.js';
import { plural } from '../../core/platforms.js';
import { fmtClock, fmtDay, h, queueIcon } from './dom.js';
import { isNew } from './guide.js';
import { brands, button, picture } from './parts.js';
import { newProject, workspaceMenu } from './projects.js';
import { dayName, isOverdue, longMoment, today, ui } from './state.js';

const status = ({ late, next }) => [
  late > 0 && h('span', { class: 'when' }, `${late} overdue`),
  h('span', {}, next ? `Next post ${next === today() ? 'today' : fmtDay(dayDate(next))}` : late ? '' : 'Nothing planned yet'),
];

const cover = (file, project) => h('span', {}, picture(`home-${project}-${file.id}`, file));

const workspace = (p) => h('div', { class: 'workspace' }, h('a', { href: `/?project=${p.id}`, 'data-key': `home-${p.id}` },
  h('span', { class: 'covers' }, p.covers.length ? p.covers.map((c) => cover(c, p.id)) : h('span', { class: 'no-covers' }, queueIcon())),
  h('strong', { dir: 'auto' }, p.name),
  h('span', { class: 'workspace-about' }, p.folders ? `${plural(p.items, 'item')} in ${plural(p.folders, 'folder')}` : 'No folders yet. Open it to add one.'),
  p.account && h('span', { class: 'workspace-about' }, `Publishes to ${p.account}`),
  p.folders > 0 && h('span', { class: 'workspace-about' }, status(p))), workspaceMenu(p));

const NEXT_UP = 6;

const relative = new Intl.RelativeTimeFormat('en');
/** "in 25 minutes" or "in 5 hours" for something in the next day, or nothing. */
function awayName({ date, time }) {
  const minutes = Math.ceil((momentOf(date, time) - Date.now()) / 60000);
  return minutes <= 0 || minutes > 24 * 60 ? '' : minutes < 60 ? relative.format(minutes, 'minute') : relative.format(Math.round(minutes / 60), 'hour');
}

/** One line. The first one that's still to come is shown larger, with how long it still takes. */
function upcoming(post, first, several) {
  const late = isOverdue(post);
  const how = post.failed ? 'failed' : late ? 'overdue' : post.scheduled ? 'scheduled' : first ? 'not scheduled' : '';
  const away = first && awayName(post);
  return h('li', {}, h('a', {
    href: `/?project=${post.project.id}&open=${post.id}#calendar`, class: [late && 'overdue', first && 'next'].filter(Boolean).join(' ') || null, title: longMoment(post),
    'data-key': `next-${post.project.id}-${post.id}-${post.date}-${post.time}-${post.failed}-${post.scheduled}`,
  },
  cover(post.cover, `next-${post.project.id}`),
  h('strong', { class: 'next-day' }, away ? `${dayName(post.date)}, ${away}` : dayName(post.date), h('span', {}, `${fmtClock(post.time)}${how && `, ${how}`}`)),
  h('span', { class: 'next-name', dir: 'auto' }, post.name, several && h('span', {}, post.project.name)), brands(post.platforms)));
}

/** What's overdue and what's coming, from every workspace. Each one opens in its own Calendar. */
function nextUp(projects) {
  const posts = projects.flatMap((p) => p.upcoming.map((post) => ({ ...post, project: p }))).sort(byTime).slice(0, NEXT_UP);
  if (!posts.length) return null;
  const first = posts.find((post) => !isOverdue(post));
  return h('section', { class: 'next-up', 'aria-labelledby': 'next-up' }, h('h3', { id: 'next-up' }, 'Next up'),
    h('ol', {}, posts.map((post) => upcoming(post, post === first, projects.length > 1))));
}

export function homePage() {
  const { projects } = ui.state;
  const all = { late: projects.reduce((n, p) => n + p.late, 0), next: projects.map((p) => p.next).filter(Boolean).sort()[0] };
  return h('div', { class: 'scroll' }, h('div', { class: 'home' },
    h('div', { class: 'home-head' }, h('h2', {}, 'Select workspace'), button('New workspace', newProject)),
    isNew() && h('div', { class: 'home-intro' }, h('p', {}, 'Plan videos and pictures for Instagram, TikTok and Facebook, straight from the folders on this computer. No account or upload needed to start.'),
      projects.length === 1 && h('a', { class: 'btn primary', href: `/?project=${projects[0].id}`, 'data-key': 'home-start' }, 'Plan your first post')),
    projects.length > 1 && h('a', { class: 'workspace-all', href: `/?project=${ALL}#calendar`, 'data-key': 'home-all' },
      h('strong', {}, 'All workspaces'), h('span', { class: 'workspace-about' }, 'One calendar of everything'), h('span', { class: 'workspace-about end' }, status(all))),
    h('div', { class: 'workspaces' }, projects.map(workspace)), nextUp(projects)));
}
