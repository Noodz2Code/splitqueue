// The dialog that publishes one item.
import { dayDate } from '../../core/days.js';
import { KEYS, PLATFORMS } from '../../core/platforms.js';
import { openAccounts } from './accounts.js';
import { change } from './actions.js';
import { $, fmtDay, h, warnIcon } from './dom.js';
import { find, inAll, plainId, projectOf, today, ui } from './state.js';
import { api, apply } from './sync.js';

let publishing = null; // { id, platform, ready, max }

function captionCount() {
  const { max } = publishing;
  const n = $('caption').value.trim().length;
  $('caption-count').textContent = max && n > max * 0.8 ? `${n} of ${max} characters` : '';
  $('publish-go').disabled = !publishing.ready || n > max;
}
function publishError(message) { $('publish-error').textContent = message || ''; $('publish-error').hidden = !message; }

export async function openPublish(item, platform) {
  if (!inAll() && !ui.state.accounts.connected) { openAccounts(); return; } // with all of them together, the check below says it
  const cover = item.slides?.[0] || item;
  const mine = { id: item.id, platform, ready: false, max: 0 };
  publishing = mine;
  $('publish-title').textContent = `Publish to ${PLATFORMS[platform]}`;
  $('publish-thumb').src = `/thumb/${cover.id}?v=${cover.mtime}`;
  $('publish-name').textContent = item.name;
  $('publish-to').textContent = 'Checking…';
  $('publish-go').textContent = 'Publish now';
  // Start from this platform's saved caption, or one already written for another platform.
  $('caption').value = item.sorted[platform].caption ?? KEYS.map((p) => item.sorted[p]?.caption).find(Boolean) ?? '';
  $('publish-notes').replaceChildren();
  publishError('');
  captionCount();
  $('publish').showModal();
  $('caption').focus();
  try {
    const check = await api('POST', '/api/publish/check', { id: plainId(item.id), platform }, projectOf(item.id));
    if (publishing !== mine) return;
    mine.ready = !check.problems.length;
    mine.max = check.captionMax;
    $('publish-to').textContent = `${item.slides ? `Carousel of ${item.slides.length}. ` : ''}${check.account ? `Goes public on ${check.account} right away.` : 'No account connected.'}`;
    const { date } = item.sorted[platform];
    if (date > today()) check.notes.unshift(`It’s planned for ${fmtDay(dayDate(date))}, but this publishes it now.`);
    $('publish-notes').replaceChildren(
      ...check.problems.map((text) => h('p', { class: 'warning' }, warnIcon(), h('span', {}, text))),
      ...check.notes.map((text) => h('p', { class: 'note' }, text)));
    captionCount();
  } catch (e) { if (publishing === mine) publishError(e.message); }
}

/** Closing without publishing keeps the caption as a draft. */
function closePublish() {
  const { id, platform } = publishing || {};
  publishing = null;
  const entry = id && find(id)?.sorted[platform];
  const caption = $('caption').value.trim();
  if (entry && caption !== (entry.caption || '')) change([{ id, platform, value: { ...entry, caption } }], 'Caption saved');
}

$('caption').addEventListener('input', captionCount);
$('publish-cancel').addEventListener('click', () => $('publish').close());
$('publish').addEventListener('close', closePublish);
$('publish-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!publishing?.ready) return;
  const { id, platform } = publishing;
  $('publish-go').disabled = true; // one click, one post
  publishError('');
  try {
    const next = await api('POST', '/api/publish', { id: plainId(id), platform, caption: $('caption').value }, projectOf(id));
    publishing = null;
    $('publish').close();
    apply(next);
  } catch (err) { publishError(err.message); if (publishing) captionCount(); }
});
