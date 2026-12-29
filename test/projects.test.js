import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { dayFromNow, startApp, startWithMedia, until } from './app.js';

const G = 'aaaaaaaaaaaaaaaa';
const add = async (app, name) => (await app.post('/api/projects', { name })).id;
const state = (app, project) => app.call('GET', `/api/state?project=${project}`);
const set = (app, project, id, platform, value) => app.post(`/api/items?project=${project}`, { changes: [{ id, platform, value }] });

test('a plan from before projects becomes the first project, with everything in it', async (t) => {
  const app = await startApp(t);
  const file = app.image('a.jpg');
  const saved = { version: 2, folders: [{ id: 'f'.repeat(16), path: app.media }], items: { [file]: { tiktok: { date: dayFromNow(1), posted: null } } }, groups: [], removed: {}, files: {}, reminder: { time: '08:00', last: dayFromNow(0) } };
  fs.writeFileSync(path.join(app.data, 'splitqueue.json'), JSON.stringify(saved));
  await app.launch();
  const now = await app.state();
  const [{ id: picture, mtime }] = now.media;
  assert.deepEqual(now.projects, [{ id: now.project, name: 'My workspace', folders: 1, items: 1, sorted: 1, carousels: 0, account: null, tiktok: null, keys: false, planned: true, late: 0, next: dayFromNow(1),
    upcoming: [{ id: picture, name: 'a.jpg', date: dayFromNow(1), time: '18:00', failed: false, scheduled: false, platforms: ['tiktok'], cover: { id: picture, mtime } }], covers: [{ id: picture, mtime }] }]);
  assert.equal(now.media[0].sorted.tiktok.date, dayFromNow(1));
  assert.equal(now.reminder.time, '08:00');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(app.data, 'splitqueue.v2.json'), 'utf8')), saved, 'the old file is kept');
  await app.stop();
  await app.launch();
  assert.equal((await app.state()).project, now.project, 'the same project after a restart');
});

test('projects have several folders each, and share none of the plan, even for the same file', async (t) => {
  const app = await startWithMedia(t, ['a.jpg', 'b.jpg']);
  const first = (await app.state()).project;
  const second = await add(app, 'Shop');
  assert.deepEqual((await state(app, second)).folders, []);
  const other = path.join(app.root, 'other');
  const third = path.join(app.root, 'third');
  for (const dir of [other, third]) { fs.mkdirSync(dir); fs.copyFileSync(path.join(app.media, 'b.jpg'), path.join(dir, `${path.basename(dir)}.jpg`)); }
  for (const dir of [app.media, other, third]) await app.post(`/api/folders?project=${second}`, { path: dir });
  const { folders, media } = await state(app, second);
  assert.deepEqual([folders.length, media.map((m) => m.name).sort()], [3, ['a.jpg', 'b.jpg', 'other.jpg', 'third.jpg']]);
  assert.equal((await state(app, first)).media.length, 2);

  const a = app.ids['a.jpg'];
  const mine = async (project) => (await state(app, project)).media.find((m) => m.id === a)?.sorted;
  await set(app, second, a, 'tiktok', { date: dayFromNow(-2) });
  await set(app, first, a, 'facebook', { date: dayFromNow(2) });
  assert.deepEqual([Object.keys(await mine(first)), Object.keys(await mine(second))], [['facebook'], ['tiktok']]);
  await app.post(`/api/groups?project=${second}`, { add: [{ id: G, slides: [a, app.ids['b.jpg']] }] });
  assert.equal((await state(app, first)).media.length, 2, 'a carousel in one project leaves the files loose in the other');
  await app.post(`/api/groups?project=${second}`, { remove: [G] });
  assert.deepEqual((await state(app, first)).projects.map((p) => [p.name, p.folders, p.items, p.late]), [['My workspace', 1, 2, 0], ['Shop', 3, 4, 1]]);

  // Pictures don't say which project they're for.
  for (const { id } of media) assert.equal((await app.fetch(`/thumb/${id}`)).status, 200);

  const from = (await state(app, second)).folders.find((f) => f.path === app.media).id;
  await app.call('DELETE', `/api/folders/${from}?project=${second}`);
  assert.deepEqual([(await state(app, second)).folders.length, (await state(app, first)).folders.length], [2, 1]);
});

test('a renamed file keeps its plan in every project that has it', async (t) => {
  const app = await startWithMedia(t, ['a.jpg']);
  const second = await add(app, 'Shop');
  await app.post(`/api/folders?project=${second}`, { path: app.media });
  await app.set(app.ids['a.jpg'], 'facebook', { date: dayFromNow(1) });
  await set(app, second, app.ids['a.jpg'], 'tiktok', { date: dayFromNow(2) });
  await app.state(); // notes how to recognise the file
  fs.renameSync(path.join(app.media, 'a.jpg'), path.join(app.media, 'z.jpg'));
  assert.deepEqual((await app.state()).media.map((m) => [m.name, Object.keys(m.sorted)]), [['z.jpg', ['facebook']]]);
  assert.deepEqual((await state(app, second)).media.map((m) => [m.name, Object.keys(m.sorted)]), [['z.jpg', ['tiktok']]]);
});

test('projects: names, renaming and deleting', async (t) => {
  const app = await startWithMedia(t, ['a.jpg']);
  const first = (await app.state()).project;
  await assert.rejects(app.call('DELETE', `/api/projects/${first}`), { message: 'This is your only workspace, so it can’t be deleted.' });
  await assert.rejects(app.post('/api/projects', { name: ' ' }), { message: 'Give the workspace a name.' });
  const second = await add(app, 'Shop');
  await assert.rejects(app.post('/api/projects', { name: 'shop' }), { message: 'You already have a workspace called shop.' });
  const renamed = await app.post(`/api/project?project=${second}`, { name: 'Cafe' });
  assert.deepEqual([renamed.project, renamed.projects.map((p) => p.name)], [second, ['My workspace', 'Cafe']]);

  await app.post(`/api/folders?project=${second}`, { path: app.media });
  await set(app, second, app.ids['a.jpg'], 'tiktok', { date: dayFromNow(1) });
  const before = app.plan();
  await app.call('DELETE', `/api/projects/${second}`);
  assert.deepEqual(app.plan().projects.map((p) => p.id), [first]);
  assert.ok(fs.existsSync(path.join(app.media, 'a.jpg')), 'the files stay');
  const backups = path.join(app.data, 'backups');
  const extra = fs.readdirSync(backups).find((f) => /h-\d+\.json$/.test(f));
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(backups, extra), 'utf8')), before, 'backed up as it was just before');

  assert.equal((await state(app, second)).project, 'home', 'a page still open on it moves to the start page');
  await assert.rejects(set(app, second, app.ids['a.jpg'], 'tiktok', { date: null }), { message: 'That workspace was deleted.', status: 404 });
});

test('each project has its own login and Page', async (t) => {
  const app = await startWithMedia(t, ['a.jpg']);
  const first = (await app.state()).project;
  const second = await add(app, 'Shop');
  const id = app.ids['a.jpg'];
  await app.post(`/api/folders?project=${second}`, { path: app.media });
  await app.logIn();
  assert.deepEqual((await state(app, second)).projects.map((p) => p.account), ['Linked Page', null], 'logging in to one leaves the other out');
  await set(app, second, id, 'facebook', { date: null });
  await assert.rejects(app.post(`/api/publish?project=${second}`, { id, platform: 'facebook' }), /Log in to Facebook in this workspace first/);
  await app.logIn(second);
  const { accounts } = await app.post(`/api/accounts/page?project=${second}`, { id: '10' });
  assert.equal(accounts.facebook, 'Plain Page');
  assert.equal((await state(app, first)).accounts.facebook, 'Linked Page');

  for (const project of [first, second]) await set(app, project, id, 'facebook', { date: null });
  app.meta.calls.length = 0;
  await app.post(`/api/publish?project=${second}`, { id, platform: 'facebook', caption: '' });
  await assert.rejects(app.post('/api/publish', { id, platform: 'facebook', caption: 'x'.repeat(60001) }), /too long/);
  const { jobs } = await until(async () => { const s = await state(app, first); return s.jobs[0]?.status === 'done' && s; }, 'publishing');
  assert.deepEqual(jobs.map((j) => [j.project, j.name]), [[second, 'a.jpg']], 'the other project can tell where it is');
  assert.deepEqual(app.meta.calls.filter((c) => c.method === 'POST').map((c) => c.node), ['10/photos']);
  assert.ok((await state(app, second)).media[0].sorted.facebook.posted);
  assert.equal((await state(app, first)).media[0].sorted.facebook.posted, null);

  // The chosen Page disappears from the login.
  const file = path.join(app.data, 'accounts.json');
  await app.stop();
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  saved.accounts[second].pages = saved.accounts[second].pages.filter((p) => p.id !== '10');
  fs.writeFileSync(file, JSON.stringify(saved));
  await app.launch();
  await set(app, second, id, 'facebook', { date: null });
  assert.equal((await state(app, second)).accounts.facebook, null);
  await assert.rejects(app.post(`/api/publish?project=${second}`, { id, platform: 'facebook' }), { message: 'Choose a Facebook Page for this workspace first. Open the workspace and click the Facebook button at the top.' });
});

test('a project can’t be deleted while it publishes', async (t) => {
  const app = await startWithMedia(t, ['a.jpg']);
  const { project } = await app.state();
  await add(app, 'Shop');
  await app.logIn();
  await app.set(app.ids['a.jpg'], 'facebook', { date: null });
  let release;
  app.meta.hold = new Promise((r) => { release = r; });
  await app.post('/api/publish', { id: app.ids['a.jpg'], platform: 'facebook' });
  await assert.rejects(app.call('DELETE', `/api/projects/${project}`), /being published/);
  release();
  await until(async () => (await app.state()).jobs[0].status === 'done', 'publishing');
  await app.call('DELETE', `/api/projects/${project}`);
});

test('the reminder covers every project and says which one', async (t) => {
  const app = await startWithMedia(t, ['a.jpg']);
  const second = await add(app, 'Shop');
  await app.post(`/api/folders?project=${second}`, { path: app.media });
  await set(app, second, app.ids['a.jpg'], 'tiktok', { date: dayFromNow(-1) });
  await app.post('/api/reminder/test', {});
  assert.match(app.read('notified'), /1 overdue\nOverdue: a\.jpg \(Shop: TikTok\)/);
});

test('clicking the reminder opens the project it’s about, or all of them', async (t) => {
  const app = await startWithMedia(t, ['a.jpg']);
  const first = (await app.state()).project;
  const second = await add(app, 'Shop');
  await app.post(`/api/folders?project=${second}`, { path: app.media });
  fs.writeFileSync(path.join(app.root, 'bin', 'notify-send'), '#!/bin/sh\necho open\n', { mode: 0o755 }); // clicked at once
  const opened = async (address) => {
    await app.post('/api/reminder/test', {});
    await until(() => app.read('opened').endsWith(`${address}\n`), `${address} to open`);
  };
  await opened(`http://localhost:${app.port}`);
  await set(app, second, app.ids['a.jpg'], 'tiktok', { date: dayFromNow(-1) });
  await opened(`/?project=${second}#calendar`);
  await set(app, first, app.ids['a.jpg'], 'tiktok', { date: dayFromNow(0) });
  await opened('/?project=all#calendar');
});

test('all projects together: every item once per project, and each change lands in its own', async (t) => {
  const app = await startWithMedia(t, ['a.jpg', 'b.jpg']);
  const first = (await app.state()).project;
  const [a, b] = [app.ids['a.jpg'], app.ids['b.jpg']];
  assert.equal((await state(app, 'all')).project, 'home', 'with one project there is nothing to combine');
  const second = await add(app, 'Shop');
  await app.post(`/api/folders?project=${second}`, { path: app.media });
  await app.post(`/api/groups?project=${second}`, { add: [{ id: G, slides: [a, b] }] });
  let all = await state(app, 'all');
  assert.equal(all.project, 'all');
  assert.deepEqual(all.media.map((m) => m.id).sort(), [`${first}:${a}`, `${first}:${b}`, `${second}:${G}`].sort());
  assert.deepEqual(all.media.find((m) => m.slides).slides.map((s) => s.id), [a, b]);
  assert.equal((await app.fetch(`/thumb/${first}:${a}`)).status, 200);
  assert.equal((await app.fetch(`/media/${first}:${a}`)).status, 200);

  all = await app.post(`/api/items?project=${second}&view=all`, { changes: [{ id: G, platform: 'tiktok', value: { date: dayFromNow(1) } }] });
  assert.equal(all.project, 'all', 'the answer is for the page that asked');
  assert.deepEqual(all.media.filter((m) => m.sorted.tiktok).map((m) => m.id), [`${second}:${G}`]);
  assert.deepEqual((await state(app, first)).media.map((m) => m.sorted), [{}, {}]);
  await assert.rejects(app.post('/api/folders?project=all', { path: app.media }), { status: 404 }, 'a change needs one project');
});

test('the start page has a summary of each project and no items', async (t) => {
  const app = await startWithMedia(t, ['a.jpg', 'b.jpg']);
  await add(app, 'Shop');
  await app.set(app.ids['a.jpg'], 'tiktok', { date: dayFromNow(-1) });
  await app.set(app.ids['b.jpg'], 'tiktok', { date: dayFromNow(4) });
  await app.set(app.ids['b.jpg'], 'facebook', { date: dayFromNow(2), posted: new Date().toISOString() });
  const { project, projects, media } = await state(app, 'home');
  assert.deepEqual([project, media], ['home', []]);
  assert.deepEqual(projects.map(({ name, folders, items, late, next, covers }) => [name, folders, items, late, next, covers.length]),
    [['My workspace', 1, 2, 1, dayFromNow(4), 2], ['Shop', 0, 0, 0, null, 0]]);
  assert.equal((await app.post('/api/reminder?project=home', { time: null })).project, 'home', 'settings work from there');
});

test('logging out of one project leaves the others logged in', async (t) => {
  const app = await startWithMedia(t, ['a.jpg']);
  const first = (await app.state()).project;
  const [second, third] = [await add(app, 'Shop'), await add(app, 'Cafe')];
  for (const project of [first, second, third]) await app.logIn(project);
  const revoked = () => app.meta.calls.filter((c) => c.method === 'DELETE').length;
  const connected = async () => (await app.state()).projects.map((p) => Boolean(p.account));
  await app.post(`/api/accounts/disconnect?project=${first}`, {});
  assert.deepEqual([await connected(), revoked()], [[false, true, true], 0], 'the others use the same Facebook account, so Meta isn’t told to drop it');
  await app.call('DELETE', `/api/projects/${second}`);
  assert.deepEqual([Object.keys(app.accounts().accounts), revoked()], [[third], 0], 'a deleted project takes its login with it');
  await app.post(`/api/accounts/disconnect?project=${third}`, {});
  assert.deepEqual([await connected(), revoked()], [[false, false], 1]);

  await app.logIn(first);
  await app.post('/api/accounts/app', { appId: '1234567890', appSecret: 'b'.repeat(32) });
  assert.deepEqual(await connected(), [true, false], 'a new secret for the same app keeps logins');
  await app.logIn(third);
  await app.post('/api/accounts/app', { appId: '9999999999', appSecret: 'b'.repeat(32) });
  assert.deepEqual(await connected(), [false, true], 'another app only logs out its own project');
});

test('a login’s errors stay with the project it was started from', async (t) => {
  const app = await startWithMedia(t, ['a.jpg']);
  const second = await add(app, 'Shop');
  await app.post(`/api/accounts/app?project=${second}`, { appId: '1234567890', appSecret: 'a'.repeat(32) });
  const start = new URL((await app.fetch(`/auth/meta/start?project=${second}`)).headers.get('location'));
  const res = await app.fetch(`/auth/meta/callback?error=access_denied&state=${start.searchParams.get('state')}`);
  assert.equal(res.headers.get('location'), '/login-done?failed');
  assert.deepEqual([(await state(app, second)).accounts.finished, (await app.state()).accounts.finished], [1, 0]);
  assert.equal((await state(app, second)).accounts.error, 'Login was cancelled.');
  assert.equal((await app.state()).accounts.error, null);
});

test('the one login from before stays with the first project, and any that chose a Page', async (t) => {
  const app = await startApp(t);
  const project = (id, more) => ({ id: id.repeat(16), name: id, folders: [], items: {}, groups: [], removed: {}, files: {}, ...more });
  const page = (id) => ({ id, name: `Page ${id}`, token: 'secret', instagram: null });
  fs.writeFileSync(path.join(app.data, 'splitqueue.json'), JSON.stringify({ version: 3, projects: [project('a'), project('b'), project('c', { pageId: '2' })], reminder: { time: null, last: null } }));
  fs.writeFileSync(path.join(app.data, 'accounts.json'), JSON.stringify({ appId: '1234567890', appSecret: 'x', user: { id: '1', name: 'Me' }, token: 't', expires: null, pages: [page('1'), page('2')], pageId: '1', missing: [] }));
  await app.launch();
  assert.deepEqual((await app.state()).projects.map((p) => p.account), ['Page 1', null, 'Page 2']);
  assert.equal(fs.statSync(path.join(app.data, 'accounts.json')).mode & 0o777, 0o600);
  await app.stop();
  await app.launch();
  assert.deepEqual((await app.state()).projects.map((p) => p.account), ['Page 1', null, 'Page 2'], 'also after a restart');
});
