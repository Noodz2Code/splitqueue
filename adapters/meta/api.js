// Requests to Meta's Graph API.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { UserError } from '../../core/errors.js';

const VERSION = 'v27.0';
const host = (url) => process.env.META_TEST_URL || url; // the tests use a fake Meta server
const GRAPH = `${host('https://graph.facebook.com')}/${VERSION}`;
const GRAPH_VIDEO = `${host('https://graph-video.facebook.com')}/${VERSION}`;
const RUPLOAD = `${host('https://rupload.facebook.com')}/ig-api-upload/${VERSION}`;
export const DIALOG = `${host('https://www.facebook.com')}/${VERSION}/dialog/oauth`;

/** A lost answer throws an error marked unsure, because what was asked may have happened all the same. */
async function send(url, options, minutes = 1) {
  let res;
  let data;
  try {
    res = await fetch(url, { ...options, signal: AbortSignal.timeout(minutes * 60000) });
    data = await res.json();
  } catch {
    throw Object.assign(new UserError('Could not reach Meta. Check your internet connection and try again.', 502), { unsure: true });
  }
  if (res.ok && !data.error) return data;
  const e = data.error || {};
  if (e.code === 190) throw new UserError('Your Meta login has expired or was removed. Click your account at the top, log out, then log in.', 401);
  throw Object.assign(new UserError(`Meta said: ${e.error_user_msg || e.message || data.message || `error ${res.status}`}`, 502), { unsure: res.status >= 500 });
}

export const get = (node, params) => send(`${GRAPH}/${node}?${new URLSearchParams(params)}`);
export const post = (node, params) => send(`${GRAPH}/${node}`, { method: 'POST', body: new URLSearchParams(params) });
export const remove = (node, params) => send(`${GRAPH}/${node}?${new URLSearchParams(params)}`, { method: 'DELETE' });

async function upload(base, node, params, file, type, minutes) {
  const form = new FormData();
  for (const [k, v] of Object.entries(params)) form.append(k, v);
  form.append('source', await fs.openAsBlob(file, { type }), path.basename(file));
  return send(`${base}/${node}`, { method: 'POST', body: form }, minutes);
}
export const uploadPhoto = (page, params, file, type) => upload(GRAPH, `${page}/photos`, params, file, type, 5);
export const uploadVideo = (page, params, file) => upload(GRAPH_VIDEO, `${page}/videos`, params, file, 'video/mp4', 60);

/** Fills an Instagram container, which was made for it first, with a video. */
export async function fillContainer(container, token, file) {
  const { size } = await fsp.stat(file);
  return send(`${RUPLOAD}/${container}`, {
    method: 'POST', body: await fs.openAsBlob(file), headers: { Authorization: `OAuth ${token}`, offset: '0', file_size: String(size) },
  }, 60);
}
