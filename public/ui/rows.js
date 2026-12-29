// The pop-up's line for each platform: whether the item is on it, its date, and sending it there.
import { dayDate } from '../../core/days.js';
import { isDue } from '../../core/plan.js';
import { carouselWarnings, isDraft, KEYS, PLATFORMS } from '../../core/platforms.js';
import { setDate, toggleSort } from './actions.js';
import { captionOf } from './captions.js';
import { $, copy, fmtDay, h } from './dom.js';
import { chip, dateInput, postedBox, warningLine } from './parts.js';
import { openPublish } from './publish.js';
import { find, plainId, projectOf, redrawLeftField, today, ui } from './state.js';

export function platformRow(item, p) {
  const entry = item.sorted[p];
  const date = entry && dateInput({
    value: entry.date, 'aria-label': `Date for ${PLATFORMS[p]}`, 'data-key': `date-${p}`,
    onchange: (e) => { if (e.target.validity.valid) setDate(find(item.id), [p], e.target.value || null); },
    onblur: redrawLeftField,
  });
  return h('li', {}, chip(p, Boolean(entry), `${item.name} on ${PLATFORMS[p]}`, `detail-sort-${p}`, () => toggleSort([item.id], p)),
    date, entry && postedBox(item, p, 'detail'),
    entry && sendPart(item, p),
    carouselWarnings(item, p).map(warningLine));
}

const line = (...children) => h('p', { class: 'publish-state' }, ...children);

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
  const main = isDue(entry, today()) && !entry.sent;
  return [
    job?.status === 'failed' && warningLine(`Not ${draft ? 'sent' : 'published'}. ${job.error}`),
    entry.sent && line(`Sent to your ${name} inbox on ${fmtDay(entry.sent)}. Post it from there, then tick Posted.`),
    !canSend && ui.state.tiktok.connected && line(`${name} only takes videos from splitqueue. Post this one in the ${name} app.`),
    h('div', { class: 'publish-state' },
      canSend && h('button', { type: 'button', class: `btn${main ? ' primary' : ''}`, 'data-key': `publish-${p}`, onclick: () => openPublish(item, p) }, label),
      draft && captionOf(item) && h('button', { type: 'button', class: 'btn', 'data-key': 'copy-caption', onclick: (e) => copyCaption(item, e.currentTarget) }, 'Copy caption')),
  ];
}

/** Drafts leave the caption behind, so it has to be pasted in. */
async function copyCaption(item, button) {
  if (!await copy(captionOf(find(item.id)), button)) $('item-caption').select(); // so it can still be copied by hand
}

/** One click instead of picking the same date again for each platform. */
export function sameDay(item) {
  const on = KEYS.filter((p) => item.sorted[p]);
  const date = on.map((p) => item.sorted[p].date).find(Boolean);
  const others = on.filter((p) => !item.sorted[p].date && !item.sorted[p].posted);
  if (!date || !others.length) return null;
  return h('p', { class: 'same-day' }, h('button', { type: 'button', class: 'link', 'data-key': 'same-day', onclick: () => setDate(find(item.id), others, date) },
    `Use ${fmtDay(dayDate(date))} for ${others.map((p) => PLATFORMS[p]).join(' and ')} too`));
}
