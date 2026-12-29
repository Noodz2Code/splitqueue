// TO BE REMOVED: the whole "Make video" feature. All of it came in with commit 2bf2e95, so undoing that takes it out.
// The window that makes one video of some images, how far it is, and what happens when it's done.
import { FRAME, imagesOf, lengthName, PER_IMAGE, totalSeconds, TRANSITIONS, videoFolder, videoProblems } from '../../core/video.js';
import { plural } from '../../core/platforms.js';
import { $, errorLine, h, notice, toast } from './dom.js';
import { picture, warningLine } from './parts.js';
import { stopPicking } from './picking.js';
import { find, render, select, ui } from './state.js';
import { api, apply, refresh } from './sync.js';

const CHECK_MS = 700;
let ids = [];      // the items the window is about. Empty when it only shows the progress, after the page was loaded again
let seen = null;   // the last video as this page knew it: { run, status }
let mine = null;   // the run that was started from this page
let timer;

const videoError = errorLine('video-error');
const items = () => ids.map(find).filter(Boolean);
const choices = () => ({ seconds: $('video-seconds').valueAsNumber, transition: $('video-transition').value });
const isWorking = () => ui.state.video?.status === 'working';

$('video-seconds').min = PER_IMAGE.min;
$('video-seconds').max = PER_IMAGE.max;
$('video-transition').replaceChildren(...Object.entries(TRANSITIONS).map(([value, text]) => h('option', { value }, text)));

/** Opens the window for these items, in this order. While a video is being made, it shows that one instead. */
export function openMakeVideo(chosen) {
  if (!isWorking()) ids = chosen;
  $('video-seconds').value = PER_IMAGE.usual;
  $('video-transition').value = 'crossfade';
  videoError('');
  draw();
  $('video').showModal();
  if (!isWorking()) $('video-seconds').select();
}

function draw() {
  const working = isWorking();
  const chosen = items();
  const images = imagesOf(chosen);
  $('video-form').hidden = working;
  $('video-working').hidden = !working;
  $('video-title').textContent = working ? 'Making the video' : 'Make video';
  if (working) { $('video-doing').textContent = `${ui.state.video.name} will be saved in ${ui.state.video.folder}`; return; }
  $('video-images').replaceChildren(...images.map((image, i) => h('li', { title: image.name },
    picture(`video-${i}-${image.id}`, image), h('span', { class: 'order' }, String(i + 1)))));
  drawLength();
  $('video-place').textContent = images.length ? videoFolder(ui.state.folders, images[0].path) || '' : '';
}

/** The total length, and what stands in the way. */
function drawLength() {
  const chosen = items();
  const count = imagesOf(chosen).filter((f) => f.kind === 'image').length;
  const { seconds, transition } = choices();
  const problems = videoProblems(chosen, { seconds, transition });
  $('video-length').textContent = seconds > 0 ? lengthName(totalSeconds(count, seconds)) : '–';
  $('video-about').textContent = `${plural(count, 'image')}, ${FRAME.width} × ${FRAME.height}, no sound. Your images aren’t changed.`;
  $('video-problems').replaceChildren(...problems.map((text) => warningLine(text)));
  $('video-go').disabled = problems.length > 0;
}

// ---------- while it's being made

/** Only the bar and the button in the corner change, so the rest of the page is left alone. */
function drawProgress(progress) {
  const percent = Math.floor(progress * 100);
  $('video-bar').value = progress;
  $('video-percent').textContent = `${percent}%`;
  $('video-pill').textContent = `Making video, ${percent}%`;
}

async function follow() {
  clearTimeout(timer);
  let video;
  try { video = await api('GET', '/api/video'); } catch { timer = setTimeout(follow, 3 * CHECK_MS); return; }
  if (video?.status !== 'working') { refresh(); return; } // the new state says how it ended
  drawProgress(video.progress);
  timer = setTimeout(follow, CHECK_MS);
}

/** Called whenever the page is drawn. Notices that a video has started or ended. */
export function renderVideo() {
  const video = ui.state.video;
  const before = seen;
  seen = video && { run: video.run, status: video.status };
  $('video-pill').hidden = !isWorking();
  if (before?.run === video?.run && before?.status === video?.status) return;
  if (isWorking()) { drawProgress(0); follow(); if ($('video').open) draw(); return; }
  clearTimeout(timer);
  if (before?.status === 'working') setTimeout(() => ended(video?.run === before.run ? video : null)); // the page is still being drawn
}

/** Whether someone is in the middle of something else, which a new pop-up would interrupt. */
const isOccupied = () => Boolean(ui.selected || ui.picking || ui.drag || document.querySelector('dialog[open], :popover-open'));

function ended(video) {
  const watching = $('video').open;
  if (!video || video.status === 'failed') {
    const error = video?.error || 'splitqueue stopped while making the video. No video was made.';
    if (watching && items().length) { draw(); videoError(error); return; } // to change something and try again
    $('video').close();
    notice(error, false, h('button', { type: 'button', onclick: () => notice('') }, 'Dismiss'));
    return;
  }
  $('video').close();
  if (video.status === 'cancelled') { toast('Cancelled. No video was made'); return; }
  if (!find(video.id)) { toast(`${video.name} is saved in ${video.folder}`); return; } // that folder isn't in this workspace any more
  if (mine === video.run && (watching || !isOccupied())) show(video);
  else toast(`${video.name} is ready`, () => show(video), 'Open');
}

/** Opens the new video, and makes sure it isn't filtered out in the Library. */
function show({ id, name }) {
  stopPicking();
  ui.libraryFilter.clear();
  ui.typeFilter.library.clear();
  render();
  select(id);
  toast(`${name} is in your Library. Choose where it goes`);
}

for (const field of ['video-seconds', 'video-transition']) $(field).addEventListener('input', () => { videoError(''); drawLength(); });
$('video-close').addEventListener('click', () => $('video').close());
$('video-pill').addEventListener('click', () => openMakeVideo(ids));
$('video-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if ($('video-go').disabled) return;
  $('video-go').disabled = true; // one click, one video
  videoError('');
  try {
    const next = await api('POST', '/api/video', { items: ids, ...choices() });
    mine = next.video.run;
    apply(next);
  } catch (err) { videoError(err.message); $('video-go').disabled = false; }
});
$('video-cancel').addEventListener('click', async () => {
  $('video-cancel').disabled = true;
  try { await api('POST', '/api/video/cancel', {}); } catch (e) { notice(e.message); }
  $('video-cancel').disabled = false;
  follow();
});
