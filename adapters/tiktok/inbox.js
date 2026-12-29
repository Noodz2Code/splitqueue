// Sending a video to a TikTok inbox. What may be sent is in core/publishing.js.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import { UserError } from '../../core/errors.js';
import { typeOf } from '../files.js';
import { PROBLEMS, publishing } from './api.js';

const POLL_MS = Number(process.env.TIKTOK_POLL_MS) || 4000; // TikTok allows 30 a minute
const WAIT_MS = 15 * 60 * 1000;

// A chunk is 5 to 64 MB. The last one also takes what's left over, so with these sizes it stays below 64 MB too.
const WHOLE = 60e6;
const CHUNK = 30e6;

const pause = () => new Promise((r) => { setTimeout(r, POLL_MS); });

/** Puts a video in the inbox as a draft. getToken() gives a token that works right now, and step(text) follows the progress. */
export async function toInbox(file, getToken, step) {
  const { size } = await fsp.stat(file);
  const type = typeOf(file);
  const chunk = size <= WHOLE ? size : CHUNK;
  const count = Math.max(1, Math.floor(size / chunk));
  const source_info = { source: 'FILE_UPLOAD', video_size: size, chunk_size: chunk, total_chunk_count: count };
  const { publish_id, upload_url } = await publishing('inbox/video/init', await getToken(), { source_info });
  const blob = await fs.openAsBlob(file, { type });
  for (let i = 0; i < count; i++) {
    step(count > 1 ? `Uploading, ${Math.round((i / count) * 100)}%` : 'Uploading');
    await sendChunk(upload_url, blob, i * chunk, i === count - 1 ? size : (i + 1) * chunk);
  }
  step('TikTok is checking the video');
  await arrived(publish_id, getToken);
}

/** Sends one part of the video. A part that got lost can safely be sent again. */
async function sendChunk(url, blob, first, last) {
  const headers = { 'Content-Type': blob.type, 'Content-Range': `bytes ${first}-${last - 1}/${blob.size}` };
  for (let tries = 1; ; tries++) {
    let res;
    try {
      res = await fetch(url, { method: 'PUT', headers, body: blob.slice(first, last), signal: AbortSignal.timeout(10 * 60000) });
      await res.arrayBuffer();
    } catch { res = null; }
    if (res?.ok) return;
    if (res && res.status < 500) throw new UserError(`TikTok didn’t accept the upload (error ${res.status}). Try again.`, 502);
    if (tries === 3) throw new UserError('The upload to TikTok was interrupted. Nothing was sent. Try again.', 502);
    await pause();
  }
}

async function arrived(publish_id, getToken) {
  for (const until = Date.now() + WAIT_MS; Date.now() < until;) {
    // The video is with TikTok by now, so one failed look doesn't mean it went wrong.
    const now = await getToken().then((token) => publishing('status/fetch', token, { publish_id })).catch(() => ({}));
    if (now.status === 'SEND_TO_USER_INBOX' || now.status === 'PUBLISH_COMPLETE') return;
    if (now.status === 'FAILED') throw new UserError(PROBLEMS[now.fail_reason] || `TikTok couldn’t use this video (${now.fail_reason || 'no reason given'}).`, 502);
    await pause();
  }
  throw new UserError('TikTok is taking very long. Look in your TikTok inbox before you send it again.', 502);
}
