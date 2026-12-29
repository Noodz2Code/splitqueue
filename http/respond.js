// Reading requests and sending replies.
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { UserError } from '../core/errors.js';

export function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(body));
}

export function redirect(res, location) {
  res.writeHead(302, { Location: location, 'Cache-Control': 'no-store' });
  res.end();
}

export async function readJson(req) {
  // Requiring JSON means other websites can't trigger changes with a plain form post.
  if (!(req.headers['content-type'] || '').startsWith('application/json')) throw new UserError('Expected JSON.', 415);
  req.setEncoding('utf8'); // or a letter or emoji that's split between two parts gets damaged
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 5e6) throw new UserError('Request too large.', 413);
  }
  try { return JSON.parse(raw || '{}'); } catch { throw new UserError('Invalid JSON.'); }
}

/** Sends a file, or the part of it the browser asks for, which is how it seeks in videos. */
export async function sendFile(req, res, file, type, cache = 'no-cache') {
  const { size } = await fsp.stat(file);
  const headers = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Cache-Control': cache };
  let start = 0, end = size - 1, status = 200;
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (m && (m[1] || m[2])) {
    if (m[1]) { start = Number(m[1]); if (m[2]) end = Math.min(Number(m[2]), end); }
    else start = Math.max(0, size - Number(m[2]));
    if (start > end) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); return res.end(); }
    status = 206;
    headers['Content-Range'] = `bytes ${start}-${end}/${size}`;
  }
  headers['Content-Length'] = size ? end - start + 1 : 0;
  res.writeHead(status, headers);
  if (req.method === 'HEAD' || !size) return res.end();
  await pipeline(fs.createReadStream(file, { start, end }), res).catch(() => {}); // seeking aborts requests
}
