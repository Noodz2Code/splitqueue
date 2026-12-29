// Finds and recognises media files. The files themselves are only ever read.
import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { UserError } from '../core/errors.js';
import { hash } from './util.js';

const IMAGE_TYPES = {
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png',
  '.webp': 'image/webp', '.gif': 'image/gif', '.avif': 'image/avif',
  '.heic': 'image/heic', '.heif': 'image/heif',
};
const MEDIA_TYPES = {
  ...IMAGE_TYPES,
  '.mp4': 'video/mp4', '.m4v': 'video/mp4', '.mov': 'video/quicktime',
  '.webm': 'video/webm', '.mkv': 'video/x-matroska', '.avi': 'video/x-msvideo',
};
const extOf = (file) => path.extname(file).toLowerCase();
export const typeOf = (file) => MEDIA_TYPES[extOf(file)];

/** Every media file in a folder and its subfolders. Throws if the folder itself can't be read. */
export async function listMedia(dir, found = []) {
  for (const e of await fsp.readdir(dir, { withFileTypes: true })) {
    if (e.name.startsWith('.') || e.name === 'node_modules') continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) await listMedia(full, found).catch(() => {}); // unreadable subfolder
    else if (e.isFile() && typeOf(e.name)) found.push(full);
  }
  return found;
}

/** What the app knows about one media file, or null if it's gone. */
export async function describe(file) {
  let st;
  try { st = await fsp.stat(file); } catch { return null; }
  // Copying a file resets its birth time but often keeps the modified time, so the earlier one is
  // the better "created" date. Some filesystems report no birth time (0).
  const created = st.birthtimeMs > 0 ? Math.min(st.birthtimeMs, st.mtimeMs) : st.mtimeMs;
  return {
    id: hash(file), path: file, name: path.basename(file), folder: path.dirname(file),
    kind: IMAGE_TYPES[extOf(file)] ? 'image' : 'video',
    created, mtime: st.mtimeMs, size: st.size, ino: st.ino,
  };
}

export const isGone = (file) => fsp.stat(file).then(() => false, (e) => e.code === 'ENOENT' || e.code === 'ENOTDIR');

/** Identifies a file by its size and three samples of its content, so long videos don't have to be read in full. */
export async function sampleContent(file, size) {
  const part = 65536;
  const sum = crypto.createHash('sha1').update(String(size));
  const handle = await fsp.open(file);
  try {
    for (const at of new Set([0, Math.max(0, Math.floor((size - part) / 2)), Math.max(0, size - part)])) {
      const { buffer, bytesRead } = await handle.read(Buffer.alloc(part), 0, part, at);
      sum.update(buffer.subarray(0, bytesRead));
    }
  } finally { await handle.close(); }
  return sum.digest('hex');
}

/** The real path of a folder the user typed or picked. */
export async function resolveFolder(typed) {
  let dir = String(typed || '').trim();
  if (!dir) throw new UserError('Choose a folder first.');
  if (dir === '~' || dir.startsWith('~/')) dir = path.join(os.homedir(), dir.slice(1));
  if (!path.isAbsolute(dir)) throw new UserError('Use the full folder path, starting with /.');
  try { dir = await fsp.realpath(dir); } catch { throw new UserError(`No folder found at ${dir}.`); }
  if (!(await fsp.stat(dir)).isDirectory()) throw new UserError('That is a file. Choose the folder that contains it.');
  return dir;
}
