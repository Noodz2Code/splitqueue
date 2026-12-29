// Pictures made from the user's files: thumbnails, JPEG copies of iPhone photos, and images shaped for Instagram.
// Uses ffmpeg, and python3 for HEIC. The originals are never changed.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { UserError } from '../core/errors.js';
import { hash, run } from './util.js';

const HEIC_SCRIPT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'heic.py');
const [SMALL, LARGE] = [360, 1080]; // widths of thumbnails
const CONVERTERS = 3; // at the same time

export const isHeic = (item) => /\.hei[cf]$/i.test(item.path);
const heicToJpeg = (file, out, longest) => run('python3', ['-I', HEIC_SCRIPT, file, out, String(longest)], { timeout: 60000 });

/** The size of a picture or video as it's shown, so after any rotation, and its length in seconds. */
export async function measure(file) {
  const { stdout } = await run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-read_intervals', '%+#1',
    '-show_entries', 'frame=width,height:frame_side_data=rotation:stream=width,height:stream_side_data=rotation:format=duration', '-show_frames', '-of', 'json', file]);
  const { frames = [], streams = [], format = {} } = JSON.parse(stdout);
  const from = frames[0] || streams[0];
  if (!from) throw new UserError(`${path.basename(file)} could not be read.`);
  const turn = [...(frames[0]?.side_data_list || []), ...(streams[0]?.side_data_list || [])].find((d) => d.rotation != null)?.rotation || 0;
  const [width, height] = Math.abs(turn) % 180 === 90 ? [from.height, from.width] : [from.width, from.height];
  return { width, height, duration: Number(format.duration) || 0 };
}

/** Width / height from the start of a JPEG, without decoding it. */
function jpegRatio(data) {
  for (let at = 2; at + 9 < data.length && data[at] === 0xff; at += 2 + data.readUInt16BE(at + 2)) {
    if ([0xc0, 0xc1, 0xc2].includes(data[at + 1])) return Math.round(data.readUInt16BE(at + 7) / data.readUInt16BE(at + 5) * 1000) / 1000;
  }
  return undefined;
}

/** Writes a JPEG on a white canvas. With a ratio, the whole picture is fitted inside that shape and nothing is cropped. */
export async function toJpeg(file, out, ratio, maxWidth) {
  const d = await measure(file);
  const shape = ratio || d.width / d.height;
  const width = 2 * Math.round(Math.min(maxWidth, Math.max(320, d.width, d.height * shape)) / 2);
  const height = ratio ? 2 * Math.floor(width / shape / 2) : Math.max(2, 2 * Math.round(width / shape / 2));
  await run('ffmpeg', ['-v', 'error', '-y', '-i', file, '-filter_complex',
    `color=white:s=${width}x${height}[bg];[0:v]scale=${width}:${height}:force_original_aspect_ratio=decrease[fg];`
    + '[bg][fg]overlay=(W-w)/2:(H-h)/2:format=rgb,format=yuvj420p', '-frames:v', '1', '-q:v', '2', out], { timeout: 60000 });
  return out;
}

/** Thumbnails and converted photos, made when first asked for and then kept in the data folder. */
export function createMediaCache(dataDir) {
  const THUMB_DIR = path.join(dataDir, 'thumbs');
  const CONVERTED_DIR = path.join(dataDir, 'converted');
  fs.mkdirSync(THUMB_DIR, { recursive: true });

  const waiting = [];
  let active = 0;
  async function limited(fn) {
    if (active >= CONVERTERS) await new Promise((r) => { waiting.push(r); });
    else active++;
    try { return await fn(); }
    finally { const next = waiting.shift(); if (next) next(); else active--; }
  }

  const making = new Map(); // output path -> the promise for it, so asking twice makes it once
  /** Resolves to out. If it isn't there yet, make(tmp) writes it to a temporary path first. */
  function cached(out, make) {
    if (fs.existsSync(out)) return out;
    if (!making.has(out)) {
      making.set(out, limited(async () => {
        const tmp = out.replace(/\.jpg$/, '.tmp.jpg');
        await make(tmp);
        fs.renameSync(tmp, out);
        return out;
      }).finally(() => making.delete(out)));
    }
    return making.get(out);
  }

  /** A full-size JPEG of an iPhone photo, because browsers, ffmpeg and Meta can't read HEIC. */
  const jpegOf = (item) => cached(path.join(CONVERTED_DIR, `${hash(`${item.path}|${item.mtime}|${item.size}`)}.jpg`), async (tmp) => {
    fs.mkdirSync(CONVERTED_DIR, { recursive: true });
    try { await heicToJpeg(item.path, tmp, 0); } catch (e) {
      console.error(`Could not convert ${item.path}: ${String(e.stderr || e.message).trim().split('\n').pop()}`);
      throw new UserError(`${item.name} is an iPhone photo that couldn’t be converted.`, 404);
    }
  });

  const thumbFile = (item, width) => path.join(THUMB_DIR, `${hash(`${width}|${item.path}|${item.mtime}|${item.size}`)}.jpg`);

  /** large: for where pictures are shown big. It's never made larger than the original. */
  const thumbnail = (item, large) => cached(thumbFile(item, large ? LARGE : SMALL), async (tmp) => {
    const none = () => new UserError('No thumbnail available for this file.', 404);
    if (isHeic(item)) { await heicToJpeg(item.path, tmp, large ? 1440 : 480).catch(() => { throw none(); }); return; }
    // Videos often start black, so take a frame at 1s, or the first one if the clip is shorter than that.
    // Photos get no time at all: with one, even 0, ffmpeg makes nothing from a JPEG.
    for (const seek of item.kind === 'image' ? [[]] : [['-ss', '1'], ['-ss', '0']]) {
      await run('ffmpeg', ['-v', 'error', '-y', ...seek, '-i', item.path, '-frames:v', '1',
        '-vf', large ? `scale=min(${LARGE}\\,iw):-2` : `scale=${SMALL}:-2`, tmp], { timeout: 20000 }).catch(() => {});
      if (fs.existsSync(tmp)) return;
    }
    throw none();
  });

  const ratios = new Map(); // thumbnail path -> width / height
  /** The shape of a picture as width / height, or undefined until it has a thumbnail to read it from. */
  function ratio(item) {
    for (const file of [thumbFile(item, SMALL), thumbFile(item, LARGE)]) {
      if (!ratios.has(file) && fs.existsSync(file)) ratios.set(file, jpegRatio(fs.readFileSync(file)));
      if (ratios.get(file)) return ratios.get(file);
    }
    return undefined;
  }

  return { jpegOf, thumbnail, ratio };
}
