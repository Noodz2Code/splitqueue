// What Facebook and Instagram accept, and what to tell the user before an item goes public.
import { CAPTION_MAX, isDraft, LIMITS, PLATFORMS } from './platforms.js';

const IG = { minRatio: 0.8, maxRatio: 1.9, videoBytes: 300e6, videoMin: 3, videoMax: 900 };
// Instagram images pass through the Page as hidden photos, so Instagram needs the Page permission too.
const NEEDED = { facebook: ['pages_manage_posts'], instagram: ['pages_manage_posts', 'instagram_basic', 'instagram_content_publish'] };

export const filesOf = (item) => item.slides || [item];

/** The files whose size and length matter to a platform, so they have to be measured before check(). */
export function filesToMeasure(item, platform) {
  if (platform === 'instagram') return filesOf(item);
  return platform === 'tiktok' && item.kind === 'video' ? [item] : [];
}

/**
 * What stands in the way of sending an item to a platform (problems) and what the user should know first (notes).
 * account: what the platform's adapter says about the login, see status() there.
 * sizes: a Map of file path -> { width, height, duration }, or null for a file that couldn't be read. It has what filesToMeasure() asked for.
 */
export const check = (item, platform, account, sizes) => (
  isDraft(platform) ? draftCheck(item, account, sizes.get(item.path)) : publishCheck(item, platform, account, sizes));

/** The shape Instagram shows an image in, as width / height. Every slide of a carousel gets the shape of the first. */
export const instagramShape = ({ width, height }) => Math.min(IG.maxRatio, Math.max(IG.minRatio, width / height));

/** account: { connected, facebook, instagram, missing }, the connected Page and Instagram names and the permissions not given. */
function publishCheck(item, platform, account, sizes) {
  const { facebook: page, instagram, missing } = account;
  const onInstagram = platform === 'instagram';
  const problems = [];
  const notes = [];
  if (!page) problems.push(`${account.connected ? 'Choose a Facebook Page for' : 'Log in to Facebook in'} this workspace first. Open the workspace and click the Facebook button at the top.`);
  else if (onInstagram && !instagram) problems.push(`No Instagram professional account is linked to the Page ${page}.`);
  const denied = NEEDED[platform].filter((s) => missing.includes(s));
  if (page && denied.length) problems.push(`Meta hasn’t given splitqueue permission to publish here (${denied.join(', ')}). Log out, then log in and allow everything.`);

  if (item.missing) problems.push('Some of this carousel’s files can’t be found right now.');
  if (platform === 'facebook' && item.slides?.some((f) => f.kind === 'video')) {
    problems.push('Facebook posts with several slides can only have photos. Take the videos out or publish them separately.');
  }
  if (onInstagram) checkInstagram(item, sizes, problems, notes);
  if (item.sorted[platform]?.link) notes.push(`This was already published to ${PLATFORMS[platform]}. Publishing again makes a second post.`);
  return { problems, notes, captionMax: CAPTION_MAX[platform], account: onInstagram ? instagram && `@${instagram}` : page || undefined };
}

const TIKTOK = { bytes: 4e9, seconds: 600, min: 360, max: 4096 };

/** The length in seconds that a video needs to fit both Instagram and TikTok. */
export const VIDEO_SECONDS = { min: IG.videoMin, max: Math.min(IG.videoMax, TIKTOK.seconds) };

/** The same for a video that goes to the TikTok inbox as a draft. */
function draftCheck(item, account, size) {
  const problems = [];
  const notes = ['It arrives in your TikTok inbox as a draft. Nobody else sees it until you post it from the TikTok app.', 'TikTok leaves the caption behind, so paste it in when you post.'];
  if (!account.connected) problems.push('Log in to TikTok in this workspace first. Open the workspace and click the TikTok button at the top.');
  else if (!account.canSend) problems.push('TikTok hasn’t given splitqueue permission to send videos. Log out of TikTok, then log in and allow it.');
  if (item.kind !== 'video') problems.push('TikTok only takes videos from splitqueue. Post pictures in the TikTok app.');
  else if (!/\.(mp4|m4v|mov|webm)$/i.test(item.name)) problems.push('TikTok takes MP4, MOV and WebM videos.');
  else if (item.size > TIKTOK.bytes) problems.push('This video is over TikTok’s 4 GB limit.');
  else if (!size) problems.push('This video could not be read.');
  else {
    if (size.duration > TIKTOK.seconds) problems.push('TikTok takes videos of up to 10 minutes.');
    if (Math.min(size.width, size.height) < TIKTOK.min || Math.max(size.width, size.height) > TIKTOK.max) problems.push(`TikTok takes videos of ${TIKTOK.min} to ${TIKTOK.max} pixels on each side. This one is ${size.width} by ${size.height}.`);
  }
  if (item.sorted.tiktok?.sent) notes.push('This was already sent. Sending it again makes a second draft.');
  return { problems, notes, captionMax: CAPTION_MAX.facebook, account: account.user || undefined };
}

function checkInstagram(item, sizes, problems, notes) {
  const files = filesOf(item);
  const { max } = LIMITS.instagram;
  if (files.length > max) problems.push(`Instagram allows ${max} slides. Take out ${files.length - max}.`);
  const videos = files.filter((f) => f.kind === 'video');
  for (const v of videos) {
    if (!/\.(mp4|mov|m4v)$/i.test(v.name)) problems.push(`${v.name}: Instagram takes MP4 or MOV videos.`);
    if (v.size > IG.videoBytes) problems.push(`${v.name} is over Instagram’s 300 MB limit.`);
    const duration = sizes.get(v.path)?.duration || 0;
    if (duration < IG.videoMin || duration > IG.videoMax) problems.push(`${v.name}: Instagram videos must be 3 seconds to 15 minutes long.`);
  }
  const images = files.filter((f) => f.kind === 'image');
  if (images.length) {
    if ([files[0], ...images].some((f) => !sizes.get(f.path))) problems.push('One of the images could not be read.');
    else {
      const shape = instagramShape(sizes.get(files[0].path));
      const padded = images.map((f) => sizes.get(f.path)).filter((d) => Math.abs(d.width / d.height / shape - 1) > 0.01).length;
      if (padded && !item.slides) notes.push('This image is too tall or wide for Instagram, so it gets white borders. Nothing is cropped.');
      else if (padded) notes.push(`${padded} of ${images.length} images get white borders, because Instagram shows every slide in one shape. Nothing is cropped.`);
    }
  }
  if (!item.slides && videos.length) notes.push('Instagram publishes single videos as reels.');
}
