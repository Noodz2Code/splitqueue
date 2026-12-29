// Scheduled posts, in the real app. A post whose minute has just begun is written into the plan, so no test has to wait for it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { dayKey, timeKey } from '../core/days.js';
import { dayFromNow, startWithMedia, until } from './app.js';

const G = 'aaaaaaaaaaaaaaaa';
const DAY = dayFromNow(2);
const later = { platform: 'facebook', caption: 'Hello', date: DAY, time: '18:00' };

/** The current minute, or the next one if this one is nearly over. Something scheduled for it goes out right away. */
async function thisMinute() {
  while (new Date().getSeconds() > 50) await new Promise((r) => { setTimeout(r, 500); });
  const now = new Date();
  return { date: dayKey(now), time: timeKey(now) };
}
const ago = (minutes) => { const d = new Date(Date.now() - minutes * 60000); return { date: dayKey(d), time: timeKey(d) }; };

/** Stops the app, changes what it saved, and starts it again. */
async function restart(app, change) {
  await app.stop();
  const plan = app.plan();
  change(plan.projects[0], plan);
  fs.writeFileSync(path.join(app.data, 'splitqueue.json'), JSON.stringify(plan));
  await app.launch();
}
const entry = async (app, name, platform = 'facebook') => (await app.item(name)).sorted[platform];
async function withLogin(t, names = ['a.jpg'], platform = 'facebook') {
  const app = await startWithMedia(t, names);
  await app.logIn();
  for (const name of names) await app.set(app.ids[name], platform, { date: null, posted: null });
  app.meta.calls.length = 0;
  return app;
}
const uploads = (app) => app.meta.calls.filter((c) => c.node === '20/photos').length;

test('scheduling: what’s checked first, and what cancels it', async (t) => {
  const app = await withLogin(t, ['a.jpg', 'clip.mp4']);
  const id = app.ids['a.jpg'];
  const schedule = (more) => app.post('/api/schedule', { id, ...later, ...more });
  await assert.rejects(schedule(ago(5)), { message: 'That time has already passed. Pick a later one, or publish it now.' });
  await assert.rejects(schedule({ time: null }), { message: 'Pick a date and a time.' });
  await assert.rejects(schedule({ date: null }), { message: 'Pick a date and a time.' });
  await assert.rejects(schedule({ time: '7pm' }), { message: 'That is not a valid time.' });
  await assert.rejects(schedule({ platform: 'tiktok' }), /Sort this item/);
  await app.set(id, 'instagram', { date: null, posted: null });
  await assert.rejects(schedule({ platform: 'instagram', caption: 'x'.repeat(2201) }), /1 characters too long/);

  await schedule();
  assert.deepEqual(await entry(app, 'a.jpg'), { date: DAY, time: '18:00', posted: null, scheduled: true });
  assert.equal((await app.item('a.jpg')).caption, 'Hello');
  assert.equal(app.meta.calls.some((c) => c.method === 'POST'), false, 'nothing is sent yet');

  await app.set(id, 'facebook', { ...await entry(app, 'a.jpg'), date: dayFromNow(5) });
  assert.equal((await entry(app, 'a.jpg')).scheduled, true, 'moving it moves the schedule');
  await app.set(id, 'facebook', { ...await entry(app, 'a.jpg'), date: dayFromNow(-1) });
  assert.equal((await entry(app, 'a.jpg')).scheduled, undefined, 'moving it to the past cancels it');
  await schedule();
  await app.set(id, 'facebook', { ...await entry(app, 'a.jpg'), posted: new Date().toISOString() });
  assert.equal((await entry(app, 'a.jpg')).scheduled, undefined, 'so does ticking Posted');
  await assert.rejects(schedule(), { message: 'This is already marked posted.' });

  await app.post('/api/accounts/disconnect', {});
  await assert.rejects(app.post('/api/schedule', { ...later, id: app.ids['clip.mp4'] }), /Log in to Facebook/);
});

test('scheduling: it goes out at its time with the caption it has by then, also after a restart', async (t) => {
  const app = await withLogin(t, ['a.jpg', 'b.jpg']);
  await app.post('/api/schedule', { ...later, id: app.ids['a.jpg'] });
  await app.post('/api/schedule', { ...later, id: app.ids['b.jpg'] });
  await app.post('/api/caption', { id: app.ids['a.jpg'], caption: 'Better' });
  const now = await thisMinute();
  await restart(app, ({ items }) => { Object.assign(items[path.join(app.media, 'a.jpg')].facebook, now); });
  const done = await until(async () => { const e = await entry(app, 'a.jpg'); return e.posted && e; }, 'the scheduled post');
  assert.deepEqual([done.date, done.time, done.scheduled, done.sending, done.failed], [now.date, now.time, undefined, undefined, undefined]);
  assert.match(done.link, /^https:\/\/www\.facebook\.com\//);
  assert.equal(app.meta.calls.find((c) => c.node === '20/photos').fields.caption, 'Better');
  assert.equal(uploads(app), 1, 'once, and without the one for later');
  assert.equal((await entry(app, 'b.jpg')).scheduled, true);
  assert.equal(app.read('notified'), '');
});

test('scheduling: a file that was renamed while splitqueue was off still goes out, and a carousel does as one post', async (t) => {
  const app = await withLogin(t, ['a.jpg', 'b.jpg', 'c.jpg']);
  await app.post('/api/groups', { add: [{ id: G, name: 'Set', slides: [app.ids['b.jpg'], app.ids['c.jpg']], sorted: { facebook: {} } }] });
  for (const id of [app.ids['a.jpg'], G]) await app.post('/api/schedule', { ...later, id });
  await app.state(); // notes how to recognise the file
  const now = await thisMinute();
  await restart(app, ({ items, groups }) => {
    Object.assign(items[path.join(app.media, 'a.jpg')].facebook, now);
    Object.assign(groups[0].sorted.facebook, now);
    fs.renameSync(path.join(app.media, 'a.jpg'), path.join(app.media, 'z.jpg'));
  });
  await until(async () => (await entry(app, 'z.jpg')).posted && (await entry(app, 'Set')).posted, 'both');
  assert.deepEqual([uploads(app), app.meta.calls.filter((c) => c.node === '20/feed').length], [3, 1]);
});

test('scheduling: a post whose time passed while splitqueue was off fails, and never goes out late', async (t) => {
  const app = await withLogin(t);
  await app.post('/api/schedule', { ...later, id: app.ids['a.jpg'] });
  const old = ago(3);
  await restart(app, ({ items }) => { Object.assign(items[path.join(app.media, 'a.jpg')].facebook, old); });
  const { failed, scheduled, posted } = await until(async () => { const e = await entry(app, 'a.jpg'); return e.failed && e; }, 'the failure');
  assert.deepEqual([failed, scheduled, posted], [`splitqueue wasn’t running at ${old.time}, or the computer was asleep.`, undefined, null]);
  const note = await until(() => app.read('notified'), 'the notification');
  assert.match(note, new RegExp(`A post didn’t go out as planned\na\\.jpg \\(Facebook\\): splitqueue wasn’t running at ${old.time}`));
  assert.equal(app.meta.calls.some((c) => c.method === 'POST'), false);
  assert.equal((await app.state()).projects[0].late, 1);

  await app.post('/api/schedule', { ...later, id: app.ids['a.jpg'] });
  assert.deepEqual(await entry(app, 'a.jpg'), { date: DAY, time: '18:00', posted: null, scheduled: true }, 'and can be scheduled again');
});

test('scheduling: a post that was being sent when splitqueue stopped isn’t sent again', async (t) => {
  const app = await withLogin(t);
  let release;
  app.meta.hold = new Promise((r) => { release = r; });
  await app.post('/api/publish', { id: app.ids['a.jpg'], platform: 'facebook', caption: '' });
  await until(() => uploads(app), 'the upload');
  await assert.rejects(app.set(app.ids['a.jpg'], 'facebook', { date: DAY }), /being published right now/);
  await app.stop();
  release();
  await app.launch();
  const { failed, posted } = await until(async () => { const e = await entry(app, 'a.jpg'); return e.failed && e; }, 'the warning');
  assert.match(failed, /stopped while sending this\. It may be on Facebook already, so check there/);
  assert.deepEqual([posted, uploads(app)], [null, 1]);
});

test('scheduling: what goes wrong at that time is kept and notified', async (t) => {
  const app = await withLogin(t, ['a.jpg', 'b.jpg']);
  for (const name of ['a.jpg', 'b.jpg']) await app.post('/api/schedule', { ...later, id: app.ids[name] });
  app.meta.fail = (node) => (node === '20/photos' ? 'Too many posts' : null);
  const now = await thisMinute();
  await restart(app, ({ items }) => {
    for (const name of ['a.jpg', 'b.jpg']) Object.assign(items[path.join(app.media, name)].facebook, now);
    fs.rmSync(path.join(app.media, 'b.jpg'));
  });
  assert.equal((await until(async () => { const e = await entry(app, 'a.jpg'); return e.failed && e; }, 'the failure')).failed, 'Meta said: Too many posts');
  const file = path.join(app.media, 'b.jpg');
  assert.match((await until(() => { const e = app.project().items[file].facebook; return e.failed && e; }, 'the missing file')).failed, /no longer in your folders/);
  await until(() => app.read('notified').match(/didn’t go out/g)?.length === 2, 'both notifications');
});

test('scheduling: a cancelled post stays, and publishing it now can’t send it twice', async (t) => {
  const app = await withLogin(t, ['a.jpg', 'b.jpg']);
  for (const name of ['a.jpg', 'b.jpg']) await app.post('/api/schedule', { ...later, id: app.ids[name] });
  await app.set(app.ids['a.jpg'], 'facebook', { date: DAY, time: '18:00', posted: null });
  assert.equal((await entry(app, 'a.jpg')).scheduled, undefined);
  const job = await app.publish(app.ids['b.jpg'], 'facebook', 'Now');
  assert.equal(job.status, 'done');
  const { scheduled, posted, date } = await entry(app, 'b.jpg');
  assert.deepEqual([scheduled, Boolean(posted), date], [undefined, true, DAY]);
});

test('scheduling: a TikTok draft', async (t) => {
  const app = await startWithMedia(t, ['a.jpg']);
  app.video('clip.mp4', 4, '640x480');
  const { id } = await app.item('clip.mp4');
  await app.set(id, 'tiktok', { date: null, posted: null });
  await app.post('/api/tiktok/app', { clientKey: 'sbawtestkey12345', clientSecret: 'S'.repeat(32) });
  const start = await app.fetch('/auth/tiktok/start');
  const back = new URL((await fetch(start.headers.get('location'), { redirect: 'manual' })).headers.get('location'));
  await app.fetch(back.pathname + back.search);
  await app.post('/api/schedule', { ...later, id, platform: 'tiktok' });
  const now = await thisMinute();
  await restart(app, ({ items }) => { Object.assign(items[path.join(app.media, 'clip.mp4')].tiktok, now); });
  const sent = await until(async () => { const e = await entry(app, 'clip.mp4', 'tiktok'); return e.sent && e; }, 'the draft');
  assert.deepEqual([sent.posted, sent.scheduled, sent.sending], [null, undefined, undefined]);
});
