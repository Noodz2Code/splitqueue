// The pop-up's line for each platform: whether the item is on it, its date and time, and sending it there.
import { isDue } from '../../core/plan.js';
import { carouselWarnings, isDraft, KEYS, PLATFORMS } from '../../core/platforms.js';
import { cancelSchedule, setDate, toggleSort } from './actions.js';
import { captionOf } from './captions.js';
import { $, chevron, clockIcon, copy, fmtDay, h } from './dom.js';
import { chip, postedBox, warningLine } from './parts.js';
import { pickMoment } from './picker.js';
import { openPublish } from './publish.js';
import { find, longMoment, momentName, plainId, projectOf, today, ui } from './state.js';

export function platformRow(item, p) {
  const entry = item.sorted[p];
  return h('li', {}, chip(p, Boolean(entry), `${item.name} on ${PLATFORMS[p]}`, `detail-sort-${p}`, () => toggleSort([item.id], p)),
    entry && postedBox(item, [p], `detail-${p}`), entry && whenButton(item, p),
    entry && sendPart(item, p),
    carouselWarnings(item, p).map(warningLine));
}

const line = (...children) => h('p', { class: 'publish-state' }, ...children);

const publish = (item, p) => openPublish(find(item.id), p);

/** Its date and time on this platform. Clicking opens the picker. */
function whenButton(item, p) {
  const { date, time } = item.sorted[p];
  return h('button', {
    type: 'button', class: `when-button${date ? '' : ' unset'}`, 'data-key': `when-${p}`, 'aria-label': `Date and time for ${PLATFORMS[p]}: ${date ? longMoment({ date, time }) : 'none yet'}`,
    onclick: (e) => pickMoment(e.currentTarget, { label: `Date and time for ${PLATFORMS[p]}`, date, time, clear: Boolean(date), done: (to) => setDate(find(item.id), [p], to.date, to.time) }),
  }, date ? longMoment({ date, time }) : 'Pick a date and time', chevron('down'));
}

/** Under a platform's date: send it, follow the progress, or open the finished post. */
function sendPart(item, p) {
  const entry = item.sorted[p];
  const draft = isDraft(p);
  const name = PLATFORMS[p];
  const job = ui.state.jobs.find((j) => j.id === plainId(item.id) && j.platform === p && j.project === projectOf(item.id));
  if (job?.status === 'working') return h('p', { class: 'publish-state', role: 'status' }, `${draft ? 'Sending' : 'Publishing'}: ${job.step}…`);
  if (entry.posted) return entry.link && !draft && line(h('a', { href: entry.link, target: '_blank', rel: 'noopener' }, `View on ${name}`));

  const canSend = !draft || item.kind === 'video';
  const label = !draft ? `Publish to ${name}…` : entry.sent ? 'Send again…' : `Send to ${name}…`;
  const button = (text, key, main, onclick) => h('button', { type: 'button', class: `btn${main ? ' primary' : ''}`, 'data-key': key, onclick }, text);
  if (entry.scheduled) {
    return [
      h('p', { class: 'publish-state scheduled' }, clockIcon(), h('span', {}, h('strong', {}, 'Scheduled.'), ` It goes ${draft ? 'to your inbox' : 'public'} by itself at this time. Keep splitqueue running.`)),
      h('div', { class: 'publish-state' }, button(`${draft ? 'Send' : 'Publish'} now…`, `publish-${p}`, false, () => publish(item, p)),
        button('Cancel schedule', `cancel-${p}`, false, () => cancelSchedule(find(item.id), p))),
    ];
  }
  const main = isDue(entry, today()) && !entry.sent;
  return [
    entry.failed ? warningLine(`Failed. ${entry.failed}`) : job?.status === 'failed' && warningLine(`Not ${draft ? 'sent' : 'published'}. ${job.error}`),
    entry.sent && line(`Sent to your ${name} inbox on ${fmtDay(entry.sent)}. Post it from there, then tick Posted.`),
    !canSend && ui.state.tiktok.connected && line(`${name} only takes videos from splitqueue. Post this one in the ${name} app.`),
    h('div', { class: 'publish-state' },
      canSend && button(label, `publish-${p}`, main, () => publish(item, p)),
      draft && captionOf(item) && h('button', { type: 'button', class: 'btn', 'data-key': 'copy-caption', onclick: (e) => copyCaption(item, e.currentTarget) }, 'Copy caption'),
      canSend && entry.date && !entry.failed && !entry.sent && !main && h('span', { class: 'hint' }, 'Not scheduled, so it won’t go out by itself.')),
  ];
}

/** Drafts leave the caption behind, so it has to be pasted in. */
async function copyCaption(item, button) {
  if (!await copy(captionOf(find(item.id)), button)) $('item-caption').select(); // so it can still be copied by hand
}

/** One click instead of picking the same date again for each platform. */
export function sameDay(item) {
  const on = KEYS.filter((p) => item.sorted[p]);
  const { date, time } = on.map((p) => item.sorted[p]).find((entry) => entry.date) || {};
  const others = on.filter((p) => !item.sorted[p].date && !item.sorted[p].posted);
  if (!date || !others.length) return null;
  return h('p', { class: 'same-day' }, h('button', { type: 'button', class: 'link', 'data-key': 'same-day', onclick: () => setDate(find(item.id), others, date, time) },
    `Use ${momentName({ date, time })} for ${others.map((p) => PLATFORMS[p]).join(' and ')} too`));
}
