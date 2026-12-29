// The dialog that publishes one item, or sends it to TikTok as a draft, right away or at a time you choose.
import { addDays } from '../../core/days.js';
import { isAhead } from '../../core/plan.js';
import { isDraft, PLATFORMS } from '../../core/platforms.js';
import { isLoggedIn, openAccount } from './accounts.js';
import { captionOf, saveCaptions, typeCaption } from './captions.js';
import { $, errorLine, h, toast } from './dom.js';
import { warningLine } from './parts.js';
import { inAll, lastTime, momentName, plainId, projectOf, rememberTime, render, today } from './state.js';
import { api, apply } from './sync.js';

let publishing = null; // { id, name, platform, entry, ready, max }

function captionCount() {
  const { max } = publishing;
  const n = $('caption').value.trim().length;
  $('caption-count').textContent = max && n > max * 0.8 ? `${n} of ${max} characters` : '';
  $('publish-go').disabled = $('publish-later').disabled = !publishing.ready || n > max;
  offerTime();
}

/** With a time that's still to come, scheduling is the main button. Without one, there's only publishing now. */
function offerTime() {
  const { entry, platform } = publishing;
  const [date, time] = [$('publish-date'), $('publish-time')].map((field) => (field.validity.valid ? field.value : ''));
  const ahead = isAhead({ date, time }, Date.now());
  const already = entry.scheduled && entry.date === date && entry.time === time;
  const later = $('publish-later');
  later.hidden = !ahead || already;
  later.disabled ||= later.hidden; // Enter in a field presses this one, so it must do nothing then
  later.textContent = ahead ? `Schedule for ${momentName({ date, time })}` : '';
  $('publish-go').classList.toggle('primary', later.hidden);
  const [goes, now] = isDraft(platform) ? ['goes to your inbox', 'send'] : ['goes public', 'publish'];
  $('publish-when-note').textContent = already ? `It’s scheduled for this time. Pick another one to change that, or ${now} it now.`
    : ahead ? `It ${goes} by itself at this time. splitqueue has to be running then, and the computer awake.`
      : date && time ? `This time has passed. Pick a later one to schedule it, or ${now} it now.` : `Pick a date and time to schedule it, or ${now} it now.`;
}
const publishError = errorLine('publish-error');

/** Says where it goes once it's confirmed. */
function destination(item, draft, account) {
  const what = item.slides ? `Carousel of ${item.slides.length}. ` : '';
  if (!account) return `${what}No account connected.`;
  return what + (draft ? `Goes to the TikTok inbox of ${account}.` : `Goes public on ${account}.`);
}

export async function openPublish(item, platform) {
  const draft = isDraft(platform);
  if (!inAll() && !isLoggedIn(platform)) { openAccount(platform); return; } // with all of them together, the check below says it
  const cover = item.slides?.[0] || item;
  const entry = item.sorted[platform];
  const mine = { id: item.id, name: item.name, platform, entry, ready: false, max: 0 };
  publishing = mine;
  $('publish-title').textContent = `${draft ? 'Send' : 'Publish'} to ${PLATFORMS[platform]}`;
  $('publish-thumb').src = `/thumb/${cover.id}?v=${cover.mtime}`;
  $('publish-name').textContent = item.name;
  $('publish-to').textContent = 'Checking…';
  $('publish-go').textContent = draft ? 'Send now' : 'Publish now';
  $('caption').value = captionOf(item);
  $('publish-date').value = entry.date || '';
  $('publish-date').max = addDays(today(), 700);
  $('publish-time').value = entry.time || lastTime();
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
    $('publish-notes').replaceChildren(
      ...check.problems.map((text) => warningLine(text)),
      ...check.notes.map((text) => h('p', { class: 'note' }, text)));
    captionCount();
  } catch (e) { if (publishing === mine) publishError(e.message); }
}

$('caption').addEventListener('input', () => { typeCaption(publishing.id, $('caption').value); captionCount(); });
$('publish-cancel').addEventListener('click', () => $('publish').close());
$('publish').addEventListener('close', () => { publishing = null; saveCaptions(); render(); });
for (const field of ['publish-date', 'publish-time']) $(field).addEventListener('input', captionCount);

/** Sends what's in the dialog to address, and closes it when that worked. */
async function confirm(address, more) {
  if (!publishing?.ready) return false;
  const { id, platform } = publishing;
  $('publish-go').disabled = $('publish-later').disabled = true; // one click, one post
  publishError('');
  try {
    await saveCaptions();
    const next = await api('POST', address, { id: plainId(id), platform, caption: $('caption').value, ...more }, projectOf(id));
    publishing = null;
    $('publish').close();
    apply(next);
    return true;
  } catch (err) { publishError(err.message); if (publishing) captionCount(); return false; }
}
$('publish-go').addEventListener('click', () => confirm('/api/publish'));
$('publish-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if ($('publish-later').disabled) return;
  const { name, platform } = publishing;
  const when = { date: $('publish-date').value, time: $('publish-time').value };
  if (!await confirm('/api/schedule', when)) return;
  rememberTime(when.time);
  toast(`${name} is scheduled for ${momentName(when)} on ${PLATFORMS[platform]}`);
});
