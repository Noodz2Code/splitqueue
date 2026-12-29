// The first steps, for someone who hasn't planned a post before. They follow what's been done, and go away after the
// first planned post, or when they're hidden.
import { $, checkIcon, h } from './dom.js';
import { button } from './parts.js';
import { atHome, go, inAll, render, ui } from './state.js';
import { platformsOf } from '../../core/plan.js';

const STEPS = [
  ['Add a folder', 'You’ll see every video and picture in it. splitqueue never changes your files.'],
  ['Choose platforms', 'Click Instagram, TikTok or Facebook under anything you want to post.'],
  ['Pick a day', 'In the Timeline, drag it onto a day. Or open it and set the date and time there.'],
];

const remember = (value) => localStorage.setItem('guide', value);
export const isNew = () => localStorage.getItem('guide') !== 'done' && !ui.state.projects.some((p) => p.planned);

/** Which step is next: 0, 1 or 2, 3 when all are done, or null when there's nothing to guide. */
function progress() {
  if (atHome() || inAll() || localStorage.getItem('guide') === 'done') return null;
  if (!isNew()) return localStorage.getItem('guide') === 'on' ? 3 : null;
  remember('on');
  if (!ui.state.folders.length) return 0;
  return ui.state.media.some((m) => platformsOf(m).length) ? 2 : 1;
}

const hide = (label) => button(label, () => { remember('done'); render(); $('main').focus(); });

/** The steps as a strip above the items. */
export function guideStrip() {
  const at = progress();
  if (at === null) return null;
  if (at === 3) {
    return h('div', { class: 'guide', role: 'status' }, h('strong', {}, 'Your first post is planned.'),
      h('span', { class: 'guide-text' }, 'Open it and click Publish, to send it now or let it go out at its time. If you post it yourself, tick Posted.'), hide('Got it'));
  }
  return h('div', { class: 'guide' }, h('ol', { 'aria-label': 'First steps' }, STEPS.map(([title], i) => h('li', { class: i < at ? 'done' : null, 'aria-current': i === at ? 'step' : null },
    h('span', { class: 'step' }, i < at ? checkIcon() : String(i + 1)), title))),
  h('span', { class: 'guide-text' }, STEPS[at][1]),
  at === 2 && ui.view === 'library' && button('Open Timeline', () => go('timeline'), true), hide('Hide steps'));
}

/** The same steps, for the page of a workspace without folders. */
export const guideList = () => h('ol', { class: 'guide-list' }, STEPS.map(([title, text], i) => h('li', {}, h('span', { class: 'step' }, String(i + 1)), h('div', {}, h('strong', {}, title), h('p', {}, text)))));
