// The videos made of images, with the real ffmpeg.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { dayFromNow, startWithMedia } from './app.js';
import { BLUE, ffmpeg, FOLDER, G, GREEN, hex, isClean, isNear, make, marks, pixel, RED, three, WHITE, withImages } from './video.js';

test('video: the right kind of file, in the chosen order, and the originals stay as they were', async (t) => {
  const app = await withImages(t, three);
  const before = marks(app.media);
  const video = await make(app, ['c.png', 'a.png', 'b.png'].map((n) => app.ids[n]), { seconds: 1.5, transition: 'crossfade' });
  assert.deepEqual([video.status, video.name, video.folder], ['done', 'c.mp4', path.join(app.media, FOLDER)]);

  const { streams, format } = JSON.parse(execFileSync('ffprobe', ['-v', 'error', '-count_frames', '-show_streams', '-show_format', '-of', 'json', video.file]));
  const [v, a] = streams;
  assert.deepEqual([v.codec_name, v.pix_fmt, v.width, v.height, v.r_frame_rate, v.sample_aspect_ratio, v.nb_read_frames], ['h264', 'yuv420p', 1080, 1920, '30/1', '1:1', '135']);
  assert.deepEqual([streams.length, a.codec_name, Number(format.duration)], [2, 'aac', 4.5]);
  const sound = ffmpeg('-i', video.file, '-vn', '-f', 's16le', '-');
  assert.ok(sound.length > 4 * 48000 * 4 && sound.every((byte) => byte === 0), 'the soundtrack is silent');
  const bytes = fs.readFileSync(video.file);
  assert.ok(bytes.indexOf('moov') < bytes.indexOf('mdat'), 'it can start playing before all of it has arrived');

  for (const [at, rgb] of [[0, BLUE], [0.9, BLUE], [1.5, RED], [2.4, RED], [3, GREEN], [4.4, GREEN]]) isNear(pixel(video.file, at), rgb, `at ${at} s`);
  isNear(pixel(video.file, 1.25), [115, 30, 115], 'halfway the crossfade');
  const after = marks(app.media);
  delete after[video.file];
  assert.deepEqual(after, before);

  const item = await app.item('c.mp4');
  assert.deepEqual([item.id, item.kind, item.sorted, item.caption], [video.id, 'video', {}, '']);
  assert.ok(isClean(app));
});

test('video: other shapes are shown whole, on a blurred copy, and see-through parts are white', async (t) => {
  const app = await startWithMedia(t, ['tall.png', 'wide.png', 'clear.png', 'turned.jpg']);
  const file = (name) => path.join(app.media, name);
  // A frame of another colour runs along every edge, so anything that's cut off would show.
  const framed = (name, size, w) => ffmpeg('-f', 'lavfi', '-i', `color=${hex(RED)}:s=${size},format=rgb24,drawbox=c=${hex(BLUE)}:t=${w}`, '-frames:v', '1', file(name));
  framed('tall.png', '1080x2160', 40);
  framed('wide.png', '1600x800', 40);
  ffmpeg('-f', 'lavfi', '-i', `color=black@0:s=1080x1920,format=rgba,drawbox=x=0:y=0:w=1080:h=600:c=${hex(GREEN)}@1:t=fill:replace=1`, '-frames:v', '1', file('clear.png'));
  // Stored lying down, with the note that it has to be turned: what's at the left is shown at the top.
  ffmpeg('-f', 'lavfi', '-i', `color=${hex(RED)}:s=1920x1080,format=rgb24,drawbox=x=0:y=0:w=600:h=1080:c=${hex(GREEN)}:t=fill`, '-frames:v', '1', '-q:v', '1', file('turned.jpg'));
  const jpeg = fs.readFileSync(file('turned.jpg'));
  const exif = Buffer.from('ffe1002245786966000049492a00080000000100120103000100000006000000000000000000', 'hex').subarray(0, 36);
  fs.writeFileSync(file('turned.jpg'), Buffer.concat([jpeg.subarray(0, 2), exif, jpeg.subarray(2)]));
  await app.state();
  const video = await make(app, ['tall.png', 'wide.png', 'clear.png', 'turned.jpg'].map((n) => app.ids[n]));
  assert.equal(video.status, 'done', video.error);

  // 1080x2160 becomes 960x1920, so it goes from 60 to 1020.
  for (const [x, y] of [[70, 960], [1010, 960], [540, 10], [540, 1910]]) isNear(pixel(video.file, 0.5, x, y), BLUE, `the edge of the tall one at ${x},${y}`);
  isNear(pixel(video.file, 0.5), RED, 'its middle');
  const beside = pixel(video.file, 0.5, 20, 960);
  assert.ok(beside[0] + beside[2] > 100 && beside[1] < 60, `a blurred copy beside it: ${beside}`);
  // 1600x800 becomes 1080x540, so it goes from 690 to 1230.
  for (const [x, y] of [[8, 960], [1070, 960], [540, 700], [540, 1220]]) isNear(pixel(video.file, 1.5, x, y), BLUE, `the edge of the wide one at ${x},${y}`);
  const above = pixel(video.file, 1.5, 540, 300);
  assert.ok(above[0] > 120 && above[1] < 60, `a blurred, enlarged copy above it: ${above}`);
  isNear(pixel(video.file, 2.5, 540, 300), GREEN, 'the part that isn’t see-through');
  isNear(pixel(video.file, 2.5, 540, 1500), WHITE, 'the part that is');
  isNear(pixel(video.file, 3.5, 540, 300), GREEN, 'the turned photo, at the top');
  isNear(pixel(video.file, 3.5, 540, 1500), RED, 'and at the bottom');
});

test('video: a carousel in its slide order, and never over another file or an old plan', async (t) => {
  const app = await withImages(t, three);
  await app.post('/api/groups', { add: [{ id: G, name: '../Summer: 1/2', slides: ['b.png', 'c.png', 'a.png'].map((n) => app.ids[n]), sorted: { tiktok: { date: dayFromNow(2) } } }] });
  const folder = path.join(app.media, FOLDER);
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, 'Summer 1 2.mp4'), 'mine');
  const video = await make(app, [G]);
  assert.deepEqual([video.status, video.name], ['done', 'Summer 1 2 2.mp4']);
  for (const [at, rgb] of [[0.5, GREEN], [1.5, BLUE], [2.5, RED]]) isNear(pixel(video.file, at), rgb, `at ${at} s`);
  assert.equal(fs.readFileSync(path.join(folder, 'Summer 1 2.mp4'), 'utf8'), 'mine');
  assert.deepEqual((await app.item('Summer 1 2 2.mp4')).sorted, {}, 'the carousel’s plan isn’t taken over');

  await app.set(video.id, 'facebook', { date: dayFromNow(3) });
  fs.rmSync(video.file);
  const next = await make(app, [G]);
  assert.equal(next.name, 'Summer 1 2 3.mp4', 'a deleted video’s plan stays its own');
  assert.deepEqual((await app.item(next.name)).sorted, {});
});


test('video: an iPhone photo, through its JPEG copy', async (t) => {
  const app = await startWithMedia(t, ['a.jpg']);
  ffmpeg('-f', 'lavfi', '-i', `color=${hex(BLUE)}:s=600x1200,format=rgb24`, '-frames:v', '1', '-q:v', '1', path.join(app.media, 'a.jpg'));
  fs.copyFileSync(path.join(app.media, 'a.jpg'), path.join(app.media, 'phone.heic')); // the converter reads JPEG too
  const video = await make(app, [(await app.item('phone.heic')).id], { seconds: 3 });
  assert.deepEqual([video.status, video.name], ['done', 'phone.mp4'], video.error);
  isNear(pixel(video.file, 1), BLUE, 'its colour');
  assert.equal(fs.readdirSync(path.join(app.data, 'converted')).length, 1);
});
