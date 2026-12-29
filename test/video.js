// Making small images and looking at the videos that come out of them, pixel by pixel.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { startWithMedia, until } from './app.js';

export const G = 'aaaaaaaaaaaaaaaa';
export const FOLDER = 'splitqueue videos';
export const RED = [200, 30, 30];
export const GREEN = [30, 160, 30];
export const BLUE = [30, 30, 200];
export const WHITE = [255, 255, 255];

export const ffmpeg = (...args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args]);
export const hex = (rgb) => `0x${rgb.map((n) => n.toString(16).padStart(2, '0')).join('')}`;
/** Replaces an image of the app with one in this colour and size. */
export const paint = (app, name, rgb, size) => ffmpeg('-f', 'lavfi', '-i', `color=${hex(rgb)}:s=${size},format=rgb24`, '-frames:v', '1', path.join(app.media, name));
/** The colour of one pixel at a time in the video. */
export const pixel = (file, seconds, x = 540, y = 960) => [...ffmpeg('-ss', String(seconds), '-i', file, '-frames:v', '1', '-vf', `scale=in_color_matrix=bt709,format=rgb24,crop=1:1:${x}:${y}`, '-f', 'rawvideo', '-')];
export const isNear = (got, wanted, what) => assert.ok(got.length === 3 && got.every((n, i) => Math.abs(n - wanted[i]) < 14), `${what}: ${got} instead of ${wanted}`);
export const hidden = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir) : []).filter((f) => f.startsWith('.'));
export const marks = (dir) => Object.fromEntries(fs.readdirSync(dir, { recursive: true, withFileTypes: true }).filter((f) => f.isFile()).map((f) => {
  const file = path.join(f.parentPath || f.path, f.name);
  return [file, `${crypto.createHash('sha1').update(fs.readFileSync(file)).digest('hex')} ${fs.statSync(file).mtimeMs}`];
}));
/** Nothing unfinished is left, in the folder or in the data. */
export const isClean = (app) => !fs.readdirSync(app.data).some((f) => f.startsWith('video-')) && !hidden(path.join(app.media, FOLDER)).length;

export const start = (app, items, more) => app.post('/api/video', { items, seconds: 1, transition: 'none', ...more });
export const ended = (app) => until(async () => { const { video } = await app.state(); return video?.status !== 'working' && video; }, 'the video');
export async function make(app, items, more) {
  await start(app, items, more);
  const video = await ended(app);
  return { ...video, file: path.join(video.folder, video.name) };
}
/** An app with these images, as { name: [colour, size] }. */
export async function withImages(t, images) {
  const app = await startWithMedia(t, Object.keys(images));
  for (const [name, [rgb, size]] of Object.entries(images)) paint(app, name, rgb, size);
  await app.state();
  return app;
}
export const three = { 'a.png': [RED, '1080x1920'], 'b.png': [GREEN, '1080x1920'], 'c.png': [BLUE, '1080x1920'] };
