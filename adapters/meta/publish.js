// Publishing one item to a Facebook Page or its Instagram account. What may be published is in core/publishing.js.
// Each function gets { item, caption, page, step, tmp }, where step(text) tells the user what's happening and tmp is a
// folder for copies. Each returns the link to the post.
import path from 'node:path';
import { UserError } from '../../core/errors.js';
import { filesOf, instagramShape } from '../../core/publishing.js';
import { measure, toJpeg } from '../media.js';
import { fillContainer, get, post, uploadPhoto, uploadVideo } from './api.js';

const POLL_MS = Number(process.env.META_POLL_MS) || 5000;
const WAIT_MS = 10 * 60 * 1000;
const MAX_WIDTH = { facebook: 2048, instagram: 1440 };
const FACEBOOK_TYPES = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif' };

/** Runs the one call that makes the post public. If the answer is lost, the post may exist, so never invite a blind retry. */
async function goLive(name, call) {
  try { return await call(); }
  catch (e) {
    if (e.unsure) throw new UserError(`The connection to Meta failed at the last step, so this may already be on ${name}. Check there before trying again.`);
    throw e;
  }
}

// ---------- Facebook

export async function toFacebook(post) {
  if (post.item.kind === 'video') return facebookVideo(post);
  return post.item.slides ? facebookPhotos(post) : facebookPhoto(post);
}

async function facebookVideo({ item, caption, page, step }) {
  const access_token = page.token;
  step('Uploading the video');
  const { id } = await goLive('Facebook', () => uploadVideo(page.id, { access_token, description: caption }, item.path));
  const link = await get(id, { fields: 'permalink_url', access_token }).then((v) => v.permalink_url, () => null);
  if (!link) return `https://www.facebook.com/${id}`;
  return link.startsWith('/') ? `https://www.facebook.com${link}` : link;
}

/** A photo as Facebook takes it, as [path, type]: the file itself, or a JPEG copy if it's too big or of another type. */
async function facebookFile(file, i, tmp) {
  const type = FACEBOOK_TYPES[file.name.split('.').pop().toLowerCase()];
  if (type && file.size < 10e6) return [file.path, type];
  return [await toJpeg(file.path, path.join(tmp, `${i}.jpg`), null, MAX_WIDTH.facebook), 'image/jpeg'];
}

async function facebookPhoto({ item, caption, page, step, tmp }) {
  step('Uploading the photo');
  const file = await facebookFile(item, 0, tmp);
  const { post_id, id } = await goLive('Facebook', () => uploadPhoto(page.id, { access_token: page.token, caption }, ...file));
  return `https://www.facebook.com/${post_id || id}`;
}

/** Uploads the photos of a carousel where nobody sees them, then makes one post of them. */
async function facebookPhotos({ item, caption, page, step, tmp }) {
  const access_token = page.token;
  const params = { access_token, message: caption };
  for (const [i, file] of item.slides.entries()) {
    step(`Uploading photo ${i + 1} of ${item.slides.length}`);
    const { id } = await uploadPhoto(page.id, { access_token, published: 'false' }, ...await facebookFile(file, i, tmp));
    params[`attached_media[${i}]`] = JSON.stringify({ media_fbid: id });
  }
  step('Publishing');
  const { id } = await goLive('Facebook', () => post(`${page.id}/feed`, params));
  return `https://www.facebook.com/${id}`;
}

// ---------- Instagram
// It works with containers: one for each file, and one more that holds the slides of a carousel. The last one is published.

export async function toInstagram({ item, caption, page, step, tmp }) {
  const access_token = page.token;
  const account = page.instagram.id;
  const files = filesOf(item);
  const shape = instagramShape(await measure(files[0].path));
  const containers = [];
  for (const [i, file] of files.entries()) {
    step(files.length > 1 ? `Uploading slide ${i + 1} of ${files.length}` : 'Uploading');
    const params = { access_token, ...(item.slides ? { is_carousel_item: 'true' } : { caption }) };
    containers.push(file.kind === 'video' ? await videoContainer(account, file, { ...params, media_type: item.slides ? 'VIDEO' : 'REELS' })
      : await photoContainer(account, page, await toJpeg(file.path, path.join(tmp, `${i}.jpg`), shape, MAX_WIDTH.instagram), params));
  }
  step('Waiting for Instagram to process it');
  for (const id of containers) await containerReady(id, access_token);
  let creation_id = containers[0];
  if (item.slides) {
    creation_id = (await post(`${account}/media`, { access_token, media_type: 'CAROUSEL', children: containers.join(','), caption })).id;
    await containerReady(creation_id, access_token);
  }
  step('Publishing');
  const { id } = await goLive('Instagram', () => post(`${account}/media_publish`, { access_token, creation_id }));
  return get(id, { fields: 'permalink', access_token }).then((m) => m.permalink, () => `https://www.instagram.com/${page.instagram.username}/`);
}

async function videoContainer(account, file, params) {
  const { id } = await post(`${account}/media`, { ...params, upload_type: 'resumable' });
  await fillContainer(id, params.access_token, file.path);
  return id;
}

/** Instagram only fetches images from a web address. A hidden, temporary photo on your own Page provides one. */
async function photoContainer(account, page, jpeg, params) {
  const { access_token } = params;
  const photo = await uploadPhoto(page.id, { access_token, published: 'false', temporary: 'true' }, jpeg, 'image/jpeg');
  const { images = [] } = await get(photo.id, { fields: 'images', access_token });
  const image_url = [...images].sort((a, b) => b.width - a.width)[0]?.source;
  if (!image_url) throw new UserError('Meta didn’t return an address for the uploaded image. Nothing was published.');
  return (await post(`${account}/media`, { ...params, image_url })).id;
}

async function containerReady(id, access_token) {
  const until = Date.now() + WAIT_MS;
  for (;;) {
    const { status_code, status } = await get(id, { fields: 'status_code,status', access_token });
    if (status_code === 'FINISHED') return;
    if (status_code === 'ERROR' || status_code === 'EXPIRED') throw new UserError(`Instagram couldn’t process this file. ${status || ''}`.trim());
    if (Date.now() > until) throw new UserError('Instagram is taking too long to process this. Nothing was published. Try again later.');
    await new Promise((r) => { setTimeout(r, POLL_MS); });
  }
}
