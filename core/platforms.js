// The platforms and what each one allows. The server and the page both use this file.

export const PLATFORMS = { instagram: 'Instagram', tiktok: 'TikTok', facebook: 'Facebook' };
export const KEYS = Object.keys(PLATFORMS);

/** The longest caption each one takes from splitqueue. TikTok takes none. */
export const CAPTION_MAX = { facebook: 60000, instagram: 2200 };
/** Whether splitqueue only sends a draft there, which the user finishes and posts in the platform's own app. */
export const isDraft = (platform) => platform === 'tiktok';

// Carousel limits when posting in each platform's own app or website, checked December 2026. Edit these if a platform
// changes its rules. Above max is over the limit. Above safe may not work for everyone: Facebook's own limit is unclear, and some ways of posting stop at 10.
export const LIMITS = {
  instagram: { max: 20 },
  tiktok: { max: 35, photosOnly: true },
  facebook: { max: 80, safe: 10 },
};

export const names = (platforms) => platforms.map((p) => PLATFORMS[p]).join(', ');
export const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

/** Reasons a carousel may not fit a platform it's sorted to. Once it's marked posted there, nothing is left to fix. */
export function carouselWarnings(item, platform) {
  if (item.kind !== 'carousel' || !item.sorted[platform] || item.sorted[platform].posted) return [];
  const { max, safe, photosOnly } = LIMITS[platform];
  const name = PLATFORMS[platform];
  const count = item.slides.length + item.missing;
  const videos = item.slides.filter((m) => m.kind === 'video').length;
  const list = [];
  if (count > max) list.push(`${name} allows ${max} slides. Take out ${count - max}.`);
  else if (safe && count > safe) list.push(`${name} may only take ${safe} slides.`);
  if (photosOnly && videos) list.push(`${name} carousels are photos only. Take out ${plural(videos, 'video')}.`);
  return list;
}
