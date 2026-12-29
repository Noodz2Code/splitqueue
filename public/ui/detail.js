// The pop-up for one item, with its dates, posted marks, publishing and slides.
import { addDays, dayDate } from '../../core/days.js';
import { canPublish, CAPTION_MAX, carouselWarnings, KEYS, PLATFORMS, plural } from '../../core/platforms.js';
import { setDate, toggleSort } from './actions.js';
import { captionOf, saveCaptions, typeCaption } from './captions.js';
import { editGroup, moveSlide, takeOut, ungroup } from './carousels.js';
import { $, copy, fmtDay, fmtFull, h, warnIcon } from './dom.js';
import { startSlideDrag } from './drag.js';
import { chip, images, postedBox } from './parts.js';
import { closedTo, openedFrom, stepped } from './motion.js';
import { openPublish } from './publish.js';
import { find, folderName, inAll, isGroup, plainId, projectName, projectOf, today, ui } from './state.js';

let openedAt = null; // the item the pop-up opened with

export function select(id) {
  const opening = id && !ui.selected;
  if (opening) ui.queue = [...new Set([...document.querySelectorAll('#main [data-id]')].map((el) => el.dataset.id))];
  if (id !== ui.selected) { ui.slideIndex = 0; saveCaptions(); }
  ui.selected = id;
  document.querySelectorAll('.card, .tile').forEach((c) => c.classList.toggle('selected', c.dataset.id === id));
  renderDetail();
  if (!opening) return;
  openedAt = id;
  $('detail').querySelector('[data-key=detail-close]').focus();
  openedFrom(id, $('detail'), $('backdrop'));
}

/** The nearest item before (-1) or after (1) this one that still exists. The order stays the same while you make changes. */
function beside(step) {
  let i = ui.queue.indexOf(ui.selected);
  if (i < 0) return null;
  do i += step; while (ui.queue[i] && !find(ui.queue[i]));
  return ui.queue[i] || null;
}
export function step(by) {
  const next = beside(by);
  if (!next) return;
  select(next);
  stepped($('detail'), by);
  if (document.activeElement === document.body || document.activeElement?.disabled) $('detail').querySelector('[data-key=detail-close]').focus();
}

/** Arrow keys go to the next item, except where they already move something: a text, a date or a video. */
document.addEventListener('keydown', (e) => {
  const by = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
  if (!by || !ui.selected || document.querySelector('dialog[open], :popover-open') || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey || e.target.matches('input:not([type=checkbox]), textarea, video')) return;
  e.preventDefault();
  step(by);
});

export function closeDetail() {
  const id = ui.selected;
  const media = $('detail').querySelector('[data-src]')?.getBoundingClientRect();
  select(null);
  const name = document.querySelector(`#main [data-id="${id}"] .name`);
  if (id !== openedAt) name?.closest('[data-id]').scrollIntoView({ block: 'nearest', inline: 'nearest' }); // you may have gone far
  name?.focus({ preventScroll: true });
  closedTo(id, media);
}

/** Redrawing between mouse down and mouse up would remove the button being clicked, so wait for the click. */
function redrawAfterClick() {
  if (ui.pointerDown) window.addEventListener('pointerup', () => setTimeout(renderDetail, 50), { once: true });
  else setTimeout(renderDetail);
}

/** The same for TikTok, where a video goes to the inbox as a draft and you post it yourself. */
function tiktokPart(item, entry, job) {
  if (job?.status === 'working') return h('p', { class: 'publish-state', role: 'status' }, `Sending: ${job.step}…`);
  if (entry.posted) return null;
  const video = item.kind === 'video';
  const due = entry.date && entry.date <= today() && !entry.sent;
  return [
    job?.status === 'failed' && h('p', { class: 'warning' }, warnIcon(), h('span', {}, `Not sent. ${job.error}`)),
    entry.sent && h('p', { class: 'publish-state' }, `Sent to your TikTok inbox on ${fmtDay(entry.sent)}. Post it from there, then tick Posted.`),
    !video && ui.state.tiktok.connected && h('p', { class: 'publish-state' }, 'TikTok only takes videos from splitqueue. Post this one in the TikTok app.'),
    h('div', { class: 'publish-state' },
      video && h('button', { type: 'button', class: `btn${due ? ' primary' : ''}`, 'data-key': 'publish-tiktok', onclick: () => openPublish(item, 'tiktok') }, entry.sent ? 'Send again…' : 'Send to TikTok…'),
      captionOf(item) && h('button', { type: 'button', class: 'btn', 'data-key': 'copy-caption', onclick: (e) => copyCaption(item, e.currentTarget) }, 'Copy caption')),
  ];
}
async function copyCaption(item, button) {
  if (!await copy(captionOf(find(item.id)), button)) $('item-caption').select(); // so it can still be copied by hand
}

/** Under a platform's date: publish it, follow the progress, or open the finished post. */
function publishPart(item, p) {
  const entry = item.sorted[p];
  if (!entry) return null;
  const job = ui.state.jobs.find((j) => j.id === plainId(item.id) && j.platform === p && j.project === projectOf(item.id));
  if (p === 'tiktok') return tiktokPart(item, entry, job);
  if (!canPublish(p)) return null;
  if (job?.status === 'working') return h('p', { class: 'publish-state', role: 'status' }, `Publishing: ${job.step}…`);
  if (entry.posted) return entry.link && h('p', { class: 'publish-state' }, h('a', { href: entry.link, target: '_blank', rel: 'noopener' }, `View on ${PLATFORMS[p]}`));
  return [
    job?.status === 'failed' && h('p', { class: 'warning' }, warnIcon(), h('span', {}, `Not published. ${job.error}`)),
    h('div', { class: 'publish-state' }, h('button', { type: 'button', class: `btn${entry.date && entry.date <= today() ? ' primary' : ''}`, 'data-key': `publish-${p}`, onclick: () => openPublish(item, p) }, `Publish to ${PLATFORMS[p]}…`)),
  ];
}

function detailRow(item, p) {
  const entry = item.sorted[p];
  const date = entry && h('input', {
    type: 'date', value: entry.date, min: addDays(today(), -700), max: addDays(today(), 700),
    'aria-label': `Date for ${PLATFORMS[p]}`, 'data-key': `date-${p}`,
    onchange: (e) => { if (e.target.validity.valid) setDate(find(item.id), [p], e.target.value || null); },
    onblur: redrawAfterClick,
  });
  return h('li', {}, chip(p, Boolean(entry), `${item.name} on ${PLATFORMS[p]}`, `detail-sort-${p}`, () => toggleSort([item.id], p)),
    date, entry && postedBox(item, p, 'detail'),
    publishPart(item, p),
    carouselWarnings(item, p).map((text) => h('p', { class: 'warning' }, warnIcon(), h('span', {}, text))));
}

/** One click instead of picking the same date again for each platform. */
function sameDay(item) {
  const on = KEYS.filter((p) => item.sorted[p]);
  const date = on.map((p) => item.sorted[p].date).find(Boolean);
  const others = on.filter((p) => !item.sorted[p].date && !item.sorted[p].posted);
  if (!date || !others.length) return null;
  return h('p', { class: 'same-day' }, h('button', { type: 'button', class: 'link', 'data-key': 'same-day', onclick: () => setDate(find(item.id), others, date) },
    `Use ${fmtDay(dayDate(date))} for ${others.map((p) => PLATFORMS[p]).join(' and ')} too`));
}

function showSlide(index) {
  ui.slideIndex = index;
  renderDetail();
}

function carouselPart(item) {
  const last = item.slides.length - 1;
  const step = (label, to) => h('button', { type: 'button', class: 'btn', disabled: to < 0 || to > last, 'data-key': `slide-${label}`,
    onclick: () => moveSlide(item, ui.slideIndex, to) }, label);
  return [
    h('p', { class: 'slide-name' }, `Slide ${ui.slideIndex + 1} of ${last + 1}: ${item.slides[ui.slideIndex].name}`),
    h('ol', { class: 'slides' }, item.slides.map((m, i) => {
      const src = `/thumb/${m.id}?v=${m.mtime}`;
      const img = images.get(`slide-${m.id}`) || h('img', { src, alt: '', draggable: 'false' });
      images.set(`slide-${m.id}`, img);
      if (img.getAttribute('src') !== src) img.src = src;
      return h('li', {}, h('button', {
        type: 'button', class: 'slide', 'data-index': i, 'data-key': `slide-${i}`, 'aria-current': i === ui.slideIndex ? 'true' : null,
        'aria-label': `Slide ${i + 1}, ${m.name}`, onclick: () => showSlide(i), onpointerdown: (e) => startSlideDrag(e, item, i),
      }, img, h('span', { class: 'order' }, String(i + 1))));
    })),
    h('p', { class: 'slide-hint' }, 'Drag slides to reorder them.',
      item.missing > 0 && ` ${plural(item.missing, 'file')} can’t be found right now.`),
    h('div', { class: 'slide-tools' }, step('Move earlier', ui.slideIndex - 1), step('Move later', ui.slideIndex + 1),
      h('button', { type: 'button', class: 'btn', 'data-key': 'slide-out', onclick: () => takeOut(item, ui.slideIndex) }, 'Take out slide')),
  ];
}

const carouselName = (item) => h('label', { class: 'group-name' }, 'Carousel name', h('input', {
  type: 'text', value: item.name, maxlength: 120, 'data-key': 'group-name', onblur: redrawAfterClick,
  onchange: (e) => { const name = e.target.value.trim(); if (name && name !== item.name) editGroup(find(item.id), { name }, `Renamed to ${name}`); },
}));

const field = (item) => h('textarea', {
  id: 'item-caption', rows: 5, dir: 'auto', 'data-key': 'item-caption', placeholder: 'What the post says, with its hashtags', 'aria-describedby': 'caption-state',
  oninput: (e) => { typeCaption(item.id, e.target.value); captionLength(item.id, e.target.value); },
  onblur: () => { saveCaptions(); redrawAfterClick(); },
}, captionOf(item));

function captionPart(item) {
  return h('div', { class: 'caption' }, h('label', { for: 'item-caption' }, 'Caption for every platform'),
    h('span', { id: 'caption-state', role: 'status' }), field(item), h('p', { id: 'caption-length', class: 'warning', hidden: true }));
}

/** Says it when the caption is too long for a platform the item is on. */
function captionLength(id, text) {
  const n = text.trim().length;
  const over = Object.keys(CAPTION_MAX).filter((p) => find(id).sorted[p] && n > CAPTION_MAX[p]);
  $('caption-length').hidden = !over.length;
  $('caption-length').replaceChildren(...over.flatMap((p) => [warnIcon(), `${n - CAPTION_MAX[p]} characters too long for ${PLATFORMS[p]}, which takes ${CAPTION_MAX[p]}.`]));
}

/** Previous and Next, and where you are. */
function steps() {
  const move = (label, by) => h('button', { type: 'button', class: 'btn', disabled: !beside(by), title: by < 0 ? 'Left arrow key' : 'Right arrow key', 'data-key': `step-${label}`, onclick: () => step(by) }, label);
  const at = ui.queue.indexOf(ui.selected);
  return at < 0 || ui.queue.length < 2 ? [] : [h('span', { class: 'place' }, `${at + 1} of ${ui.queue.length}`), move('Previous', -1), move('Next', 1)];
}

/** Everything behind the pop-up is out of reach while it's open, except messages and their Undo button. */
function showPopup(open) {
  $('detail').hidden = $('backdrop').hidden = !open;
  $('main').inert = document.querySelector('.bar').inert = open;
}
$('backdrop').addEventListener('click', closeDetail);

export function renderDetail() {
  const popup = $('detail');
  const item = ui.state.media.find((m) => m.id === ui.selected);
  if (!item) { ui.selected = null; showPopup(false); popup.replaceChildren(); delete popup.dataset.item; return; }
  // Keep the same player when only dates or marks changed, so playback isn't interrupted.
  if (isGroup(item)) ui.slideIndex = Math.min(ui.slideIndex, item.slides.length - 1);
  const shown = isGroup(item) ? item.slides[ui.slideIndex] : item;
  const focusKey = popup.contains(document.activeElement) && document.activeElement.dataset.key;
  const src = `/media/${shown.id}?v=${shown.mtime}`;
  const same = popup.dataset.item === item.id;
  const oldMedia = same && popup.querySelector('[data-src]');
  if (oldMedia?.dataset?.src !== src) {
    const media = h('div', { 'data-src': src });
    const el = shown.kind === 'image' ? h('img', { src, alt: shown.name }) : h('video', { src, controls: true, preload: 'metadata' });
    el.addEventListener('error', () => { if (el.isConnected) media.replaceChildren(h('p', { class: 'loading' }, 'Your browser can’t show this file. Open it in another app instead.')); });
    media.append(el);
    if (oldMedia) oldMedia.replaceWith(media);
    else popup.replaceChildren(h('div', { class: 'detail-head' }, h('h2', { id: 'detail-title', dir: 'auto' }, item.name),
      h('div', { class: 'steps' }, steps()), h('button', { type: 'button', class: 'btn', 'data-key': 'detail-close', onclick: closeDetail }, 'Close')), media, h('div', { 'data-part': 'body' }));
  }
  popup.dataset.item = item.id;
  showPopup(true);
  popup.querySelector('h2').textContent = item.name;
  // Redrawing a field while someone types in it would reset what they've typed. Its blur redraws instead.
  if (same && ['date', 'text', 'textarea'].includes(document.activeElement?.type) && popup.contains(document.activeElement)) return;
  const parts = [
    isGroup(item) && carouselPart(item),
    captionPart(item),
    h('ul', { class: 'status' }, KEYS.map((p) => detailRow(item, p))),
    sameDay(item),
    isGroup(item) && carouselName(item),
    h('p', { class: 'file' }, inAll() && [h('a', { href: `/?project=${projectOf(item.id)}#timeline` }, projectName(projectOf(item.id))), ' · '],
      h('span', { title: fmtFull(item.created) }, `Created ${fmtDay(item.created)}`), ' · ', h('span', { title: item.folder }, folderName(item.folder))),
    isGroup(item) && h('button', { type: 'button', class: 'btn', 'data-key': 'ungroup', onclick: () => ungroup(item) }, 'Ungroup carousel'),
  ];
  const said = same && $('caption-state')?.textContent;
  popup.querySelector('[data-part=body]').replaceChildren(...parts.flat().filter(Boolean));
  $('caption-state').textContent = said || '';
  captionLength(item.id, captionOf(item));
  if (focusKey && !popup.contains(document.activeElement)) popup.querySelector(`[data-key="${focusKey}"]`)?.focus({ preventScroll: true });
}
