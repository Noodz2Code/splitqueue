// TO BE REMOVED: the whole "Make video" feature. All of it came in with commit 2bf2e95, so undoing that takes it out.
// One vertical video made of images: how long it is, how each image fits in it, where it's saved, and what stands in the way.
import { plural } from './platforms.js';
import { filesOf, VIDEO_SECONDS } from './publishing.js';

export const FRAME = { width: 1080, height: 1920, fps: 30 };
export const FADE_SECONDS = 0.5;
export const TRANSITIONS = { crossfade: 'Short crossfade', none: 'None' };
/** The seconds that each image can be shown. */
export const PER_IMAGE = { min: 1, max: 60, usual: 3 };
const SUBFOLDER = 'splitqueue videos';

/** The files of these items, in order. Each slide of a carousel counts as one. */
export const imagesOf = (items) => items.flatMap(filesOf);

/** How many frames each image gets. The crossfade to the next image is in the last of them, so it doesn't change the length. */
export const framesPerImage = (seconds) => Math.round(seconds * FRAME.fps);
export const totalSeconds = (count, seconds) => (count * framesPerImage(seconds)) / FRAME.fps;

/** "45 seconds" or "2 min 5 s" */
export function lengthName(seconds) {
  const rounded = Math.round(seconds * 10) / 10;
  if (rounded < 60) return plural(rounded, 'second');
  const rest = Math.round(seconds % 60);
  return `${Math.floor(seconds / 60)} min${rest ? ` ${rest} s` : ''}`;
}

/** What stands in the way of making a video of these items. */
export function videoProblems(items, { seconds, transition }) {
  const files = imagesOf(items);
  if (!files.length) return ['Select at least one image.'];
  const problems = [];
  const videos = files.filter((f) => f.kind !== 'image');
  if (videos.length) problems.push(`Only images can be used. Take out ${videos.length > 3 ? plural(videos.length, 'video') : videos.map((f) => f.name).join(', ')} first.`);
  if (items.some((m) => m.missing)) problems.push('Some of this carousel’s files can’t be found right now.');
  if (!Object.hasOwn(TRANSITIONS, transition)) problems.push('Choose a transition.');
  if (typeof seconds !== 'number' || !(seconds >= PER_IMAGE.min && seconds <= PER_IMAGE.max)) return [...problems, `Show each image for ${PER_IMAGE.min} to ${PER_IMAGE.max} seconds.`];
  const total = totalSeconds(files.length, seconds);
  if (total < VIDEO_SECONDS.min) problems.push(`Instagram takes videos of at least ${VIDEO_SECONDS.min} seconds. Show each image for longer, or add images.`);
  if (total > VIDEO_SECONDS.max) problems.push(`TikTok takes videos of up to ${VIDEO_SECONDS.max / 60} minutes. Show each image for less time, or use fewer images.`);
  return problems;
}

/** The largest size an image can have in the frame, whole and in its own shape. */
export function fitted({ width, height }) {
  const scale = Math.min(FRAME.width / width, FRAME.height / height);
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** Where the video is saved: a subfolder of the added folder that holds the first image. folders: the ones of the project. */
export function videoFolder(folders, file) {
  const holding = folders.map((f) => f.path).filter((dir) => file.startsWith(dir.endsWith('/') ? dir : `${dir}/`));
  const root = holding.sort((a, b) => b.length - a.length)[0];
  return root && `${root.replace(/\/$/, '')}/${SUBFOLDER}`;
}

/** What the video is called, without its ending: like the carousel, or else like the first image. */
export function videoName(items) {
  const [first] = items;
  const name = items.length === 1 && first.slides ? first.name : imagesOf(items)[0].name.replace(/(.)\.[^.]*$/, '$1');
  // A name can't have a slash, and one that starts with a dot would be hidden. Most disks allow 255 bytes, and a letter can take four.
  return [...name.replace(/[/\\:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').replace(/^[\s.]+/, '')].slice(0, 50).join('').trim() || 'Video';
}
/** The same name again, for when it's taken: "Set", "Set 2", "Set 3". */
export const numbered = (name, n) => `${name}${n > 1 ? ` ${n}` : ''}.mp4`;
