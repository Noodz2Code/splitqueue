import assert from 'node:assert/strict';
import { once } from 'node:events';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { test } from 'node:test';
import { dayFromNow, startApp, startWithMedia } from './app.js';

const G = 'aaaaaaaaaaaaaaaa';
const H = 'bbbbbbbbbbbbbbbb';
const undatedEntry = { date: null, posted: null };

test('folders: add, refuse bad ones, remove and bring the plan back', async (t) => {
  const app = await startWithMedia(t, ['a.jpg', 'sub/b.png', 'clip.mp4']);
  fs.writeFileSync(path.join(app.media, 'notes.txt'), 'x');
  fs.writeFileSync(path.join(app.media, '.hidden.jpg'), 'x');
  let state = await app.state();
  assert.deepEqual(state.media.map((m) => [m.name, m.kind]), [['a.jpg', 'image'], ['b.png', 'image'], ['clip.mp4', 'video']]);
  assert.equal(state.folders[0].count, 3);

  const refuse = (p, message) => assert.rejects(app.post('/api/folders', { path: p }), { message, status: 400 });
  await refuse('', 'Choose a folder first.');
  await refuse('some/where', 'Use the full folder path, starting with /.');
  await refuse('/no/such/place', 'No folder found at /no/such/place.');
  await refuse(path.join(app.media, 'a.jpg'), 'That is a file. Choose the folder that contains it.');
  await refuse(app.media, 'That folder is already added.');

  await app.set(app.ids['a.jpg'], 'tiktok', { date: dayFromNow(1) });
  state = await app.call('DELETE', `/api/folders/${state.folders[0].id}`);
  assert.deepEqual([state.folders, state.media], [[], []]);
  state = await app.post('/api/folders', { path: app.media });
  assert.equal(state.media[0].sorted.tiktok.date, dayFromNow(1));
});

test('the folder picker gives a path, or nothing when cancelled', async (t) => {
  const app = await startApp(t);
  await app.launch();
  assert.deepEqual(await app.post('/api/browse', {}), { path: null });
  fs.writeFileSync(path.join(app.root, 'choice'), '/some/folder\n');
  assert.deepEqual(await app.post('/api/browse', {}), { path: '/some/folder' });
});

test('sorting: dates, posted marks, and switching a platform off and on', async (t) => {
  const app = await startWithMedia(t);
  const id = app.ids['a.jpg'];
  const day = dayFromNow(3);
  await app.set(id, 'instagram', { date: day, posted: null, link: 'https://evil.test/x' });
  let { sorted } = await app.item('a.jpg');
  assert.deepEqual(sorted, { instagram: { date: day, time: '18:00', posted: null } }, 'a date without a time gets one');

  await app.set(id, 'instagram', null);
  assert.deepEqual((await app.item('a.jpg')).sorted, {});
  assert.deepEqual(Object.keys(app.project().items), []);
  await app.set(id, 'instagram', undatedEntry, true);
  ({ sorted } = await app.item('a.jpg'));
  assert.equal(sorted.instagram.date, day);
  assert.deepEqual(app.project().removed, {});
});

test('captions: one for every platform, kept through sorting, renaming and grouping', async (t) => {
  const app = await startWithMedia(t, ['a.jpg', 'b.jpg', 'c.jpg']);
  const [a, b, c] = ['a.jpg', 'b.jpg', 'c.jpg'].map((n) => app.ids[n]);
  assert.equal((await app.item('a.jpg')).caption, '');
  await app.post('/api/caption', { id: a, caption: '  Written before sorting\n#drove ' });
  assert.equal((await app.item('a.jpg')).caption, 'Written before sorting\n#drove');
  await app.set(a, 'instagram', undatedEntry);
  await app.set(a, 'instagram', null);
  assert.equal((await app.item('a.jpg')).caption, 'Written before sorting\n#drove');

  await app.post('/api/caption', { id: c, caption: 'Only a caption' });
  await app.state(); // notes how to recognise the file
  fs.renameSync(path.join(app.media, 'c.jpg'), path.join(app.media, 'z.jpg'));
  assert.equal((await app.item('z.jpg')).caption, 'Only a caption');
  fs.rmSync(path.join(app.media, 'z.jpg'));
  assert.deepEqual((await app.state()).lost.map((l) => [l.name, l.platforms]), [['z.jpg', []]]);
  await app.post('/api/forget', { key: (await app.state()).lost[0].key });
  assert.deepEqual(Object.values(app.project().captions), ['Written before sorting\n#drove']);

  await app.post('/api/groups', { add: [{ id: G, slides: [a, b], caption: 'Set' }] });
  await app.post('/api/groups', { remove: [G], add: [{ id: G, name: 'Trip' }] });
  assert.equal((await app.item('Trip')).caption, 'Set', 'renaming leaves it');
  await app.post('/api/caption', { id: G, caption: '' });
  assert.equal((await app.item('Trip')).caption, '');
  await assert.rejects(app.post('/api/caption', { id: 'f'.repeat(16), caption: 'x' }), { status: 404 });
});

test('captions: one that arrives in several parts keeps every emoji and accent', async (t) => {
  const app = await startWithMedia(t, ['a.jpg']);
  const caption = 'Café 😀';
  const body = Buffer.from(JSON.stringify({ id: app.ids['a.jpg'], caption }));
  const req = http.request({ port: app.port, path: '/api/caption', method: 'POST', headers: { 'Content-Type': 'application/json', 'Content-Length': body.length } });
  const middle = body.indexOf('😀') + 2; // halfway through the emoji
  req.write(body.subarray(0, middle));
  await new Promise((r) => { setTimeout(r, 200); });
  req.end(body.subarray(middle));
  const [res] = await once(req, 'response');
  res.resume();
  assert.equal(res.statusCode, 200);
  assert.equal((await app.item('a.jpg')).caption, caption);
});

test('sorting: one bad change stops the whole request', async (t) => {
  const app = await startWithMedia(t);
  const good = { id: app.ids['a.jpg'], platform: 'tiktok', value: { date: dayFromNow(1) } };
  const refuse = (changes, message, status = 400) => assert.rejects(app.post('/api/items', { changes }), { message, status });
  await refuse([], 'Nothing to change.');
  await refuse([good, { ...good, platform: 'myspace' }], 'Unknown platform.');
  await refuse([good, { ...good, value: { date: '2026-02-30' } }], 'That is not a valid date.');
  await refuse([good, { ...good, value: { date: '1999-01-01' } }], 'Pick a date within two years of today.');
  await refuse([good, { ...good, value: { posted: 'soon' } }], 'That is not a valid posted time.');
  await refuse([good, { ...good, id: 'f'.repeat(16) }], 'That file is no longer in your folders.', 404);
  assert.deepEqual((await app.item('a.jpg')).sorted, {});
});

test('carousels: make, rename, reorder and refuse bad ones', async (t) => {
  const app = await startWithMedia(t, ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg']);
  const [a, b, c, d] = ['a.jpg', 'b.jpg', 'c.jpg', 'd.jpg'].map((n) => app.ids[n]);
  const day = dayFromNow(2);
  let state = await app.post('/api/groups', { add: [{ id: G, slides: [b, a], sorted: { facebook: { date: day } } }] });
  let group = state.media.find((m) => m.id === G);
  assert.deepEqual([group.kind, group.name, group.missing, group.slides.map((s) => s.name)], ['carousel', 'b', 0, ['b.jpg', 'a.jpg']]);
  assert.equal(state.media.length, 3);

  state = await app.post('/api/groups', { remove: [G], add: [{ id: G, name: '  Trip  ' }] });
  group = state.media.find((m) => m.id === G);
  assert.deepEqual([group.name, group.sorted.facebook.date, group.slides.length], ['Trip', day, 2]);
  state = await app.post('/api/groups', { remove: [G], add: [{ id: G, slides: [a, b, c] }] });
  assert.deepEqual(state.media.find((m) => m.id === G).slides.map((s) => s.name), ['a.jpg', 'b.jpg', 'c.jpg']);

  const refuse = (body, message) => assert.rejects(app.post('/api/groups', body), { message });
  await refuse({ add: [{ id: H, slides: [d] }] }, 'A carousel needs at least two items.');
  await refuse({ add: [{ id: H, slides: [d, a] }] }, 'a.jpg is already in a carousel.');
  await refuse({ add: [{ id: 'nope', slides: [d, a] }] }, 'Invalid carousel.');
  await refuse({ add: [{ id: G, slides: [d, a] }] }, 'Invalid carousel.');
  await refuse({ add: [{ id: H }] }, 'Invalid carousel.');
  await refuse({ remove: 'x' }, 'Invalid carousel.');
});

test('carousels: ungrouping hands the plan to each file, and undo takes it back', async (t) => {
  const app = await startWithMedia(t);
  const [a, b] = [app.ids['a.jpg'], app.ids['b.jpg']];
  const own = new Date().toISOString();
  await app.set(a, 'facebook', { date: dayFromNow(-5), posted: own });
  await app.post('/api/caption', { id: b, caption: 'Its own' });
  const { items: before, captions } = app.project();
  const sorted = { facebook: { date: dayFromNow(4), time: '09:15', posted: null }, tiktok: { date: null, posted: null } };
  await app.post('/api/groups', { add: [{ id: G, name: 'Set', slides: [a, b], sorted, caption: 'Both' }] });
  const { groups } = app.project();

  await app.post('/api/groups', { remove: [G], handDown: true });
  assert.equal((await app.item('a.jpg')).sorted.facebook.posted, own, 'a file’s own posted mark wins');
  assert.deepEqual((await app.item('b.jpg')).sorted, sorted);
  assert.deepEqual([(await app.item('a.jpg')).caption, (await app.item('b.jpg')).caption], ['Both', 'Both']);

  await app.post('/api/groups', { remove: [], add: [{ id: G, name: 'Set', slides: [a, b], sorted, caption: 'Both' }] });
  assert.deepEqual(app.project().items, before);
  assert.deepEqual(app.project().captions, captions);
  assert.deepEqual(app.project().groups, groups);
});

test('a renamed or moved file keeps its plan, also inside a carousel', async (t) => {
  const app = await startWithMedia(t, ['a.jpg', 'b.jpg', 'c.jpg']);
  const day = dayFromNow(1);
  await app.set(app.ids['a.jpg'], 'instagram', { date: day });
  await app.post('/api/groups', { add: [{ id: G, slides: [app.ids['b.jpg'], app.ids['c.jpg']] }] });
  await app.state(); // notes how to recognise the files
  fs.renameSync(path.join(app.media, 'a.jpg'), path.join(app.media, 'renamed.jpg'));
  fs.mkdirSync(path.join(app.media, 'deep'));
  fs.renameSync(path.join(app.media, 'b.jpg'), path.join(app.media, 'deep', 'b.jpg'));
  const state = await app.state();
  assert.equal(state.media.find((m) => m.name === 'renamed.jpg').sorted.instagram.date, day);
  assert.equal(state.media.find((m) => m.id === G).missing, 0);
  assert.deepEqual(state.lost, []);
  assert.deepEqual(Object.keys(app.project().items), [path.join(app.media, 'renamed.jpg')]);
  await app.set(app.ids['a.jpg'], 'tiktok', { date: day }); // a page that hasn't refreshed still sends the old id
  assert.equal((await app.item('renamed.jpg')).sorted.tiktok.date, day);
});

test('deleted files are listed as missing, and their plan can be dropped', async (t) => {
  const app = await startWithMedia(t);
  await app.set(app.ids['a.jpg'], 'instagram', { date: dayFromNow(1) });
  await app.post('/api/groups', { add: [{ id: G, name: 'Pair', slides: [app.ids['b.jpg'], app.ids['c.jpg']] }] });
  await assert.rejects(app.post('/api/forget', { key: app.ids['a.jpg'] }), { message: 'That file is back, so its plan was kept.' });
  fs.unlinkSync(path.join(app.media, 'c.jpg'));
  let state = await app.state();
  assert.deepEqual([state.media.find((m) => m.id === G).missing, state.lost], [1, []]);
  fs.unlinkSync(path.join(app.media, 'a.jpg'));
  fs.unlinkSync(path.join(app.media, 'b.jpg'));
  state = await app.state();
  assert.deepEqual(state.lost, [
    { key: app.ids['a.jpg'], name: 'a.jpg', folder: app.media, platforms: ['instagram'] },
    { key: G, name: 'Pair', folder: app.media, platforms: [] },
  ]);
  await app.post('/api/forget', { key: G });
  state = await app.post('/api/forget', { key: app.ids['a.jpg'] });
  assert.deepEqual([state.lost, app.project().items, app.project().groups], [[], {}, []]);
});

test('an unplugged folder keeps its plan, even with a copy of the file elsewhere', async (t) => {
  const app = await startWithMedia(t, ['a.jpg']);
  await app.set(app.ids['a.jpg'], 'instagram', { date: dayFromNow(1) });
  const other = path.join(app.root, 'other');
  fs.mkdirSync(other);
  fs.copyFileSync(path.join(app.media, 'a.jpg'), path.join(other, 'copy.jpg'));
  await app.post('/api/folders', { path: other });
  fs.renameSync(app.media, `${app.media}-gone`);
  const state = await app.state();
  assert.equal(state.folders[0].missing, true);
  assert.deepEqual([state.lost, state.media[0].sorted], [[], {}]);
  fs.renameSync(`${app.media}-gone`, app.media);
  assert.equal((await app.item('a.jpg')).sorted.instagram.date, dayFromNow(1));
});
