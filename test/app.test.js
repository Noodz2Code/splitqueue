import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import { privateCommand } from '../adapters/desktop.js';
import { measure } from '../adapters/media.js';
import { dayFromNow, startApp, startWithMedia, until } from './app.js';

test('media: whole files, ranges, thumbnails and unknown ids', async (t) => {
  const app = await startWithMedia(t, ['a.png', 'clip.mp4']);
  const clip = `/media/${app.ids['clip.mp4']}`;
  const bytes = fs.readFileSync(path.join(app.media, 'clip.mp4'));
  let res = await app.fetch(clip);
  assert.deepEqual([res.status, res.headers.get('content-type'), Buffer.from(await res.arrayBuffer()).equals(bytes)], [200, 'video/mp4', true]);
  const part = async (range) => { const r = await app.fetch(clip, { headers: { Range: range } }); return [r.status, r.headers.get('content-range'), (await r.arrayBuffer()).byteLength]; };
  assert.deepEqual(await part('bytes=10-19'), [206, `bytes 10-19/${bytes.length}`, 10]);
  assert.deepEqual(await part('bytes=-5'), [206, `bytes ${bytes.length - 5}-${bytes.length - 1}/${bytes.length}`, 5]);
  assert.deepEqual((await part(`bytes=${bytes.length}-`)).slice(0, 2), [416, `bytes */${bytes.length}`]);
  res = await app.fetch(clip, { method: 'HEAD' });
  assert.equal(res.headers.get('content-length'), String(bytes.length));
  for (const name of ['a.png', 'clip.mp4']) {
    res = await app.fetch(`/thumb/${app.ids[name]}`);
    assert.deepEqual([res.status, res.headers.get('content-type'), res.headers.get('cache-control')], [200, 'image/jpeg', 'private, max-age=31536000, immutable']);
    await res.arrayBuffer();
  }
  assert.equal((await app.fetch(`/media/${'0'.repeat(16)}`)).status, 404);
});

test('every kind of photo and a very short clip get a small thumbnail, the right way up', async (t) => {
  const app = await startWithMedia(t, ['a.jpg', 'b.png', 'c.webp', 'd.gif']);
  app.video('short.mp4', 0.4);
  // A phone held upright saves the picture on its side, with a note (EXIF orientation 6) to turn it.
  const file = app.image('upright.jpg', '800x400');
  const jpeg = fs.readFileSync(file);
  const exif = Buffer.from('ffe1002245786966000049492a00080000000100120103000100000006000000' + '00000000', 'hex');
  fs.writeFileSync(file, Buffer.concat([jpeg.subarray(0, 2), exif, jpeg.subarray(2)]));
  for (const { id, name } of (await app.state()).media) {
    const res = await app.fetch(`/thumb/${id}`);
    assert.match(res.headers.get('cache-control'), /immutable/, `${name} has its own thumbnail`);
    fs.writeFileSync(path.join(app.root, 'thumb.jpg'), Buffer.from(await res.arrayBuffer()));
    const { width, height } = await measure(path.join(app.root, 'thumb.jpg'));
    assert.equal(width, 360, name);
    if (name === 'upright.jpg') assert.equal(height, 720, 'turned upright');
  }
});

test('large thumbnails, and the shape of each picture', async (t) => {
  const app = await startWithMedia(t, []);
  app.image('wide.png', '1600x800');
  app.image('small.jpg', '200x400');
  for (const [name, width, ratio] of [['wide.png', 1080, 2], ['small.jpg', 200, 0.5]]) {
    const item = await app.item(name);
    assert.equal(item.ratio, undefined);
    const res = await app.fetch(`/thumb/${item.id}?large`);
    fs.writeFileSync(path.join(app.root, 'large.jpg'), Buffer.from(await res.arrayBuffer()));
    assert.equal((await measure(path.join(app.root, 'large.jpg'))).width, width, name);
    assert.equal((await app.item(name)).ratio, ratio, name);
  }
});

test('an iPhone photo that can’t be read gives an error, not a crash', async (t) => {
  const app = await startWithMedia(t, ['a.jpg']);
  fs.writeFileSync(path.join(app.media, 'bad.heic'), 'not a photo');
  const { id } = await app.item('bad.heic');
  assert.equal((await app.fetch(`/thumb/${id}`)).status, 404);
  const res = await app.fetch(`/media/${id}`);
  assert.deepEqual([res.status, (await res.json()).error], [404, 'bad.heic is an iPhone photo that couldn’t be converted.']);
});

test('an iPhone photo is shown as a JPEG copy', async (t) => {
  const app = await startWithMedia(t, ['a.jpg']);
  // The converter looks at the content, not the name, so a JPEG will do.
  fs.copyFileSync(path.join(app.media, 'a.jpg'), path.join(app.media, 'phone.heic'));
  const { id } = await app.item('phone.heic');
  for (const url of [`/thumb/${id}`, `/media/${id}`]) {
    const res = await app.fetch(url);
    assert.deepEqual([res.status, res.headers.get('content-type')], [200, 'image/jpeg'], url);
    await res.arrayBuffer();
  }
  assert.equal(fs.readdirSync(path.join(app.data, 'converted')).length, 1);
});

test('the page loads, and other websites are kept out', async (t) => {
  const app = await startApp(t);
  await app.launch();
  const res = await app.fetch('/');
  assert.equal(res.headers.get('content-security-policy'), "frame-ancestors 'none'");
  assert.match(await res.text(), /<title>splitqueue/);
  for (const url of ['/app.js', '/style.css', '/archivo-latin.woff2', '/core/calendar.js', '/ui/calendar.js']) assert.equal((await app.fetch(url)).status, 200);
  for (const url of ['/server.js', '/data/accounts.json', '/%2e%2e/package.json', '/nothing']) assert.equal((await app.fetch(url)).status, 404, url);
  await assert.rejects(app.fetch('/api/items', { method: 'POST', body: '{}' }).then(async (r) => { throw new Error(`${r.status}`); }), /415/);
  const forbidden = await new Promise((resolve) => { http.get({ port: app.port, host: '127.0.0.1', path: '/api/state', headers: { Host: 'evil.test' } }, (r) => { r.resume(); resolve(r.statusCode); }); });
  assert.equal(forbidden, 403);
});

test('reminders: a test one, the daily one, and its settings', async (t) => {
  const app = await startWithMedia(t);
  const { reminder } = await app.state();
  assert.deepEqual(reminder, { time: '09:00', error: null });
  await app.post('/api/reminder/test', {});
  assert.match(app.read('notified'), /Reminders work\nNothing is due or overdue right now\./);

  await app.set(app.ids['a.jpg'], 'instagram', { date: dayFromNow(-1) });
  await app.set(app.ids['a.jpg'], 'tiktok', { date: dayFromNow(-1) });
  await app.set(app.ids['b.jpg'], 'facebook', { date: dayFromNow(0) });
  await app.set(app.ids['c.jpg'], 'facebook', { date: dayFromNow(0), posted: new Date().toISOString() });
  await app.post('/api/reminder/test', {});
  assert.match(app.read('notified'), /1 post due today, 2 overdue\nOverdue: a\.jpg \(Instagram, TikTok\)\nToday: b\.jpg \(Facebook\)/);

  await assert.rejects(app.post('/api/reminder', { time: '25:00' }), { message: 'Pick a time for the reminder.' });
  await app.post('/api/reminder', { time: '00:00' });
  assert.deepEqual(app.plan().reminder, { time: '00:00', last: dayFromNow(0) }, 'a time that has passed starts tomorrow');
  await app.post('/api/reminder', { time: null });
  assert.equal((await app.state()).reminder.time, null);

  // A new day: pretend the last one was yesterday, and start again.
  await app.stop();
  const plan = { ...app.plan(), reminder: { time: '00:00', last: dayFromNow(-1) } };
  fs.writeFileSync(path.join(app.data, 'splitqueue.json'), JSON.stringify(plan));
  fs.rmSync(path.join(app.root, 'notified'));
  await app.launch();
  await until(() => app.read('notified'), 'the daily reminder');
  assert.equal(app.plan().reminder.last, dayFromNow(0));
});

test('a version 1 plan is upgraded, and a damaged one stops the app untouched', async (t) => {
  const at = '2026-12-01T10:00:00.000Z';
  const old = await startApp(t, { saved: { folders: [{ id: 'x', path: '/p', platforms: ['tiktok'] }], posted: { '/p/a.mp4': { tiktok: at } } } });
  await old.launch();
  const { folders, items } = old.project();
  assert.equal(old.plan().version, 3);
  assert.deepEqual({ folders, items }, { folders: [{ id: 'x', path: '/p' }], items: { '/p/a.mp4': { tiktok: { date: '2026-12-01', posted: at } } } });
  assert.ok(fs.existsSync(path.join(old.data, 'splitqueue.v1.json')));

  const newer = await startApp(t, { saved: { version: 4, projects: [] } });
  await assert.rejects(newer.launch(), { code: 1 });
  assert.match(newer.log, /written by a newer splitqueue/);

  const broken = await startApp(t, { saved: '{ oops' });
  await assert.rejects(broken.launch(), { code: 1 });
  assert.match(broken.log, /Could not read .*splitqueue\.json/);
  assert.equal(fs.readFileSync(path.join(broken.data, 'splitqueue.json'), 'utf8'), '{ oops');
});

test('backups: one copy of the plan before the first change in an hour', async (t) => {
  const app = await startWithMedia(t);
  await app.set(app.ids['a.jpg'], 'tiktok', { date: null });
  await app.set(app.ids['b.jpg'], 'tiktok', { date: null });
  const files = fs.readdirSync(path.join(app.data, 'backups'));
  assert.ok(files.length >= 1 && files.length <= 2);
  assert.match(files[0], new RegExp(`^splitqueue-\\d{4}-\\d\\d-\\d\\d-\\d\\dh\\.json$`));
});

test('a second copy on the same plan won’t start', async (t) => {
  const app = await startApp(t);
  await app.launch();
  await assert.rejects(app.launch({ PORT: '0' }), { code: 1 });
  assert.match(app.log, /splitqueue is already running\. Open http:\/\/localhost:/);
});

test('a login opens in a private window of the default browser', async (t) => {
  const app = await startApp(t);
  await app.launch();
  const { project } = await app.state();
  await app.post(`/api/accounts/login?project=${project}`, {});
  assert.equal(app.read('opened'), `--hidden http://localhost:${app.port}/auth/meta/start?project=${project}\n`);
  await app.post('/api/accounts/login', { business: true });
  assert.match(app.read('opened'), /&business\n$/);
  fs.writeFileSync(path.join(app.root, 'browserless'), '');
  await assert.rejects(app.post('/api/accounts/login', {}), /private window couldn’t be opened/);
});

test('the private window command of different browsers', () => {
  const command = (entry) => privateCommand(entry, 'URL')?.join(' ') ?? null;
  const entry = (main, action) => `[Desktop Entry]\nName=Browser\nExec=${main}\n${action ? `[Desktop Action x]\nName=New Window\nExec=other\n${action}` : ''}`;
  assert.equal(command(entry('firefox %u', '[Desktop Action new-private-window]\nExec=firefox -private-window\n')), 'firefox -private-window URL');
  assert.equal(command(entry('chrome %U', '[Desktop Action p]\nName[de]=Privat\nName=New Incognito Window\nExec=chrome --incognito\n')), 'chrome --incognito URL');
  assert.equal(command(entry('/usr/bin/flatpak run --file-forwarding com.brave.Browser @@u %U @@')), '/usr/bin/flatpak run --file-forwarding com.brave.Browser @@u --incognito URL @@');
  assert.deepEqual(privateCommand(entry('"/opt/my browser/vivaldi" %U'), 'URL'), ['/opt/my browser/vivaldi', '--incognito', 'URL']);
  assert.equal(command(entry('microsoft-edge %U')), 'microsoft-edge --inprivate URL');
  assert.equal(command(entry('falkon %u')), null, 'an unknown browser is never opened in a normal window instead');
});
