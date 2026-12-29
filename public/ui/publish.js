// The dialog that publishes one item, or sends it to TikTok as a draft.
import { dayDate } from '../../core/days.js';
import { isDraft, PLATFORMS } from '../../core/platforms.js';
import { isLoggedIn, openAccount } from './accounts.js';
import { captionOf, saveCaptions, typeCaption } from './captions.js';
import { $, errorLine, fmtDay, h } from './dom.js';
import { warningLine } from './parts.js';
import { inAll, plainId, projectOf, render, today } from './state.js';
import { api, apply } from './sync.js';

let publishing = null; // { id, platform, ready, max }

function captionCount() {
  const { max } = publishing;
  const n = $('caption').value.trim().length;
  $('caption-count').textContent = max && n > max * 0.8 ? `${n} of ${max} characters` : '';
  $('publish-go').disabled = !publishing.ready || n > max;
}
const publishError = errorLine('publish-error');

/** Says where it goes once it's confirmed. */
function destination(item, draft, account) {
  const what = item.slides ? `Carousel of ${item.slides.length}. ` : '';
  if (!account) return `${what}No account connected.`;
  return what + (draft ? `Goes to the TikTok inbox of ${account}.` : `Goes public on ${account} right away.`);
}

export async function openPublish(item, platform) {
  const draft = isDraft(platform);
  if (!inAll() && !isLoggedIn(platform)) { openAccount(platform); return; } // with all of them together, the check below says it
  const cover = item.slides?.[0] || item;
  const mine = { id: item.id, platform, ready: false, max: 0 };
  publishing = mine;
  $('publish-title').textContent = `${draft ? 'Send' : 'Publish'} to ${PLATFORMS[platform]}`;
  $('publish-thumb').src = `/thumb/${cover.id}?v=${cover.mtime}`;
  $('publish-name').textContent = item.name;
  $('publish-to').textContent = 'Checking…';
  $('publish-go').textContent = draft ? 'Send to inbox' : 'Publish now';
  $('caption').value = captionOf(item);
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
    $('publish-to').textContent = destination(item, draft, check.account);
    const { date } = item.sorted[platform];
    if (date > today() && !draft) check.notes.unshift(`It’s planned for ${fmtDay(dayDate(date))}, but this publishes it now.`);
    $('publish-notes').replaceChildren(
      ...check.problems.map((text) => warningLine(text)),
      ...check.notes.map((text) => h('p', { class: 'note' }, text)));
    captionCount();
  } catch (e) { if (publishing === mine) publishError(e.message); }
}

$('caption').addEventListener('input', () => { typeCaption(publishing.id, $('caption').value); captionCount(); });
$('publish-cancel').addEventListener('click', () => $('publish').close());
$('publish').addEventListener('close', () => { publishing = null; saveCaptions(); render(); });
$('publish-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!publishing?.ready) return;
  const { id, platform } = publishing;
  $('publish-go').disabled = true; // one click, one post
  publishError('');
  try {
    await saveCaptions();
    const next = await api('POST', '/api/publish', { id: plainId(id), platform, caption: $('caption').value }, projectOf(id));
    publishing = null;
    $('publish').close();
    apply(next);
  } catch (err) { publishError(err.message); if (publishing) captionCount(); }
});
