// What can come between starting a video and having it: refusals, broken images, cancelling, and files that move.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { until } from './app.js';
import { ended, ffmpeg, FOLDER, G, GREEN, hidden, isClean, isNear, make, pixel, RED, start, three, WHITE, withImages } from './video.js';

test('video: what’s refused', async (t) => {
  const app = await withImages(t, { 'a.png': [RED, '64x64'], 'b.png': [GREEN, '64x64'] });
  app.video('clip.mp4');
  const clip = (await app.item('clip.mp4')).id;
  const [a, b] = [app.ids['a.png'], app.ids['b.png']];
  await assert.rejects(start(app, [a, clip]), { message: 'Only images can be used. Take out clip.mp4 first.' });
  await assert.rejects(start(app, [a, b]), /at least 3 seconds/);
  await assert.rejects(start(app, []), { message: 'Select at least one image.' });
  await assert.rejects(start(app, [G]), /no longer in your folders/);
  await assert.rejects(start(app, [a], { seconds: '3' }), /Show each image for 1 to 60 seconds/);
  await assert.rejects(start(app, [a], { seconds: 3, transition: 'spin' }), { message: 'Choose a transition.' });
  await app.post('/api/groups', { add: [{ id: G, name: 'Mixed', slides: [a, clip], sorted: {} }] });
  await assert.rejects(start(app, [G]), /Take out clip\.mp4 first/);
  assert.equal(fs.existsSync(path.join(app.media, FOLDER)), false);
  assert.equal((await make(app, [b], { seconds: 3 })).status, 'done', 'one image is enough');

  fs.writeFileSync(path.join(app.media, 'x.png'), 'not a picture');
  const other = (await app.post('/api/projects', { name: 'Shop' })).id;
  await assert.rejects(app.post(`/api/video?project=${other}`, { items: [b], seconds: 3, transition: 'none' }), /no longer in your folders/, 'only images of this workspace');
});

test('video: a broken image stops it, and leaves nothing behind', async (t) => {
  const app = await withImages(t, three);
  ffmpeg('-f', 'lavfi', '-i', 'testsrc2=s=1080x1920', '-frames:v', '1', path.join(app.media, 'half.jpg'));
  fs.truncateSync(path.join(app.media, 'half.jpg'), 9000);
  fs.writeFileSync(path.join(app.media, 'junk.png'), 'not a picture');
  for (const name of ['half.jpg', 'junk.png']) {
    const video = await make(app, [app.ids['a.png'], app.ids['b.png'], (await app.item(name)).id]);
    assert.deepEqual([video.status, video.error], ['failed', `${name} could not be read. Take it out, or save it again in another app. No video was made.`]);
    assert.equal(fs.existsSync(path.join(app.media, FOLDER)), false);
    assert.ok(isClean(app));
  }
});

test('video: cancelling, and stopping splitqueue, leave nothing behind', async (t) => {
  const app = await withImages(t, three);
  const ids = Object.values(app.ids);
  const long = { seconds: 60, transition: 'crossfade' };
  const progress = () => app.call('GET', '/api/video').then((v) => v.progress);
  await start(app, ids, long);
  assert.equal(hidden(path.join(app.media, FOLDER)).length, 1);
  assert.deepEqual((await app.state()).media.map((m) => m.kind), ['image', 'image', 'image'], 'the unfinished one doesn’t show');
  await assert.rejects(start(app, ids), /Another video is being made/);
  await until(async () => await progress() >= 3 / 7, 'the first clip');
  await app.post('/api/video/cancel', {});
  assert.equal((await ended(app)).status, 'cancelled');
  assert.equal(fs.existsSync(path.join(app.media, FOLDER)), false);
  assert.ok(isClean(app));

  await start(app, ids, long);
  await until(async () => await progress() >= 3 / 7, 'the first clip');
  await app.stop();
  assert.equal(isClean(app), false);
  await app.launch();
  await until(() => isClean(app), 'the cleaning');
  assert.equal(fs.existsSync(path.join(app.media, FOLDER)), false);
  assert.equal((await app.state()).video, null);
});

test('video: an image that’s renamed meanwhile is followed, and a deleted one is named', async (t) => {
  const app = await withImages(t, { ...three, 'd.png': [WHITE, '1080x1920'] });
  const ids = ['a.png', 'b.png', 'c.png', 'd.png'].map((n) => app.ids[n]);
  await start(app, ids);
  fs.renameSync(path.join(app.media, 'd.png'), path.join(app.media, 'z.png'));
  const video = await ended(app);
  assert.equal(video.status, 'done', video.error);
  isNear(pixel(path.join(video.folder, video.name), 3.5), WHITE, 'the renamed one');

  const again = [...ids.slice(0, 3), (await app.item('z.png')).id];
  await start(app, again);
  fs.rmSync(path.join(app.media, 'z.png'));
  assert.deepEqual((await ended(app)).error, 'z.png was moved out of your folders or deleted. No video was made.');
  assert.ok(isClean(app));
});
