import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { dayFromNow, startWithMedia, until } from './app.js';

const keys = { clientKey: 'sbawtestkey12345', clientSecret: 'S'.repeat(32) };
const saved = (app) => JSON.parse(fs.readFileSync(path.join(app.data, 'tiktok.json'), 'utf8'));
const paths = (app) => app.tiktok.calls.map((c) => c.path.replace('/v2/', ''));

async function logIn(app, project = '') {
  await app.post(`/api/tiktok/app?${project && `project=${project}`}`, keys);
  const start = await app.fetch(`/auth/tiktok/start?${project && `project=${project}`}`);
  const back = new URL((await fetch(start.headers.get('location'), { redirect: 'manual' })).headers.get('location'));
  return app.fetch(back.pathname + back.search);
}
async function withVideo(t) {
  const app = await startWithMedia(t, ['a.jpg']);
  app.video('clip.mp4', 4, '640x480');
  const { id } = await app.item('clip.mp4');
  await app.set(id, 'tiktok', { date: dayFromNow(0), posted: null });
  return { app, id };
}

test('TikTok login: keys, sign-in, what’s kept, and logging out', async (t) => {
  const app = await startWithMedia(t, ['a.jpg']);
  await assert.rejects(app.post('/api/tiktok/app', { clientKey: 'x y' }), /Copy the Client key/);
  await assert.rejects(app.post('/api/tiktok/app', { clientKey: keys.clientKey, clientSecret: 'no' }), /Copy the Client secret/);
  assert.equal((await logIn(app)).headers.get('location'), '/login-done');
  let state = await app.state();
  assert.deepEqual([state.tiktok.connected, state.tiktok.user, state.tiktok.canSend, state.tiktok.error, state.tiktok.finished], [true, 'Drove on TikTok', true, null, 1]);
  assert.equal(state.projects[0].tiktok, 'Drove on TikTok');
  assert.doesNotMatch(JSON.stringify(state), /act\.|rft\.|SSSS/, 'tokens and the secret stay on the server');
  assert.equal(fs.statSync(path.join(app.data, 'tiktok.json')).mode & 0o777, 0o600);
  assert.equal(state.accounts.connected, false, 'it has nothing to do with Facebook');

  await app.stop();
  await app.launch();
  assert.equal((await app.state()).tiktok.connected, true, 'it’s still there after a restart');
  state = await app.post('/api/tiktok/disconnect', {});
  assert.deepEqual([state.tiktok.connected, state.tiktok.app], [false, keys.clientKey]);
  await until(() => paths(app).includes('oauth/revoke/'), 'TikTok to hear about it');
  assert.deepEqual(saved(app).accounts, {});
});

test('TikTok login: a stranger’s callback, a cancelled one, and a missing permission', async (t) => {
  const { app, id } = await withVideo(t);
  await app.post('/api/tiktok/app', keys);
  assert.equal((await app.fetch('/auth/tiktok/callback?code=x&state=guess')).headers.get('location'), '/login-done?failed');
  assert.equal((await app.state()).tiktok.error, 'That login has expired. Try again.');
  app.tiktok.deny = true;
  await logIn(app);
  assert.equal((await app.state()).tiktok.error, 'Login was cancelled.');
  app.tiktok.deny = false;
  app.tiktok.scope = 'user.info.basic';
  await logIn(app);
  assert.equal((await app.state()).tiktok.canSend, false);
  await assert.rejects(app.post('/api/publish', { id, platform: 'tiktok' }), /hasn’t given splitqueue permission to send videos/);
});

test('TikTok: each workspace has its own login', async (t) => {
  const app = await startWithMedia(t, ['a.jpg']);
  const { id: second } = await app.post('/api/projects', { name: 'Second' });
  await logIn(app, second);
  const { project, projects } = await app.state();
  assert.deepEqual(projects.map((p) => p.tiktok), [null, 'Drove on TikTok']);
  await logIn(app, project);
  app.tiktok.calls.length = 0;
  await app.post(`/api/tiktok/disconnect?project=${second}`, {});
  assert.ok(!paths(app).includes('oauth/revoke/'), 'the first one uses the same account, so TikTok isn’t told');
  assert.equal((await app.state()).tiktok.connected, true);
  await app.call('DELETE', `/api/projects/${second}`);
  assert.deepEqual(Object.keys(saved(app).accounts), [project]);
});

test('TikTok: a video goes to the inbox as a draft, and isn’t marked posted', async (t) => {
  const { app, id } = await withVideo(t);
  await assert.rejects(app.post('/api/publish', { id, platform: 'tiktok' }), /Log in to TikTok in this workspace first/);
  await logIn(app);
  const job = await app.publish(id, 'tiktok', 'The caption');
  assert.equal(job.status, 'done', job.error);
  const file = fs.readFileSync(path.join(app.media, 'clip.mp4'));
  assert.deepEqual([app.tiktok.inbox.length, app.tiktok.inbox[0].size, app.tiktok.inbox[0].hash], [1, file.length, crypto.createHash('md5').update(file).digest('hex')]);
  let item = await app.item('clip.mp4');
  assert.deepEqual([item.sorted.tiktok.posted, item.sorted.tiktok.date, item.caption], [null, dayFromNow(0), 'The caption']);
  assert.ok(Date.parse(item.sorted.tiktok.sent));

  await app.set(id, 'tiktok', { ...item.sorted.tiktok, date: dayFromNow(1) });
  await app.set(id, 'tiktok', null);
  await app.set(id, 'tiktok', { date: null, posted: null }, true);
  assert.equal((await app.item('clip.mp4')).sorted.tiktok.sent, item.sorted.tiktok.sent, 'moving it, or taking it off and back, remembers that');
  const { notes } = await app.post('/api/publish/check', { id, platform: 'tiktok' });
  assert.match(notes.at(-1), /already sent/);
  item = await app.item('a.jpg');
  await app.set(item.id, 'tiktok', { date: null, posted: null });
  await assert.rejects(app.post('/api/publish', { id: item.id, platform: 'tiktok' }), /TikTok only takes videos from splitqueue/);
});

test('TikTok: a large video is sent in parts, and a lost part again', async (t) => {
  const { app } = await withVideo(t);
  await logIn(app);
  fs.appendFileSync(path.join(app.media, 'clip.mp4'), Buffer.alloc(100e6, 7)); // players ignore what's behind a video
  let dropped = 0;
  app.tiktok.fail = (where) => (where === '/upload' && dropped++ === 1 ? 'drop' : null);
  const { id } = await app.item('clip.mp4');
  const job = await app.publish(id, 'tiktok');
  assert.equal(job.status, 'done', job.error);
  const parts = app.tiktok.calls.filter((c) => c.path === '/upload').map((c) => c.range.split('/')[0]);
  assert.deepEqual([app.tiktok.inbox[0].parts, parts.length, parts[1]], [3, 4, parts[2]]);
});

test('TikTok: logins are renewed, and one that can’t be is ended', async (t) => {
  const { app, id } = await withVideo(t);
  app.tiktok.lasts = 60; // too short to start anything with
  await logIn(app);
  const before = saved(app).accounts[(await app.state()).project].refresh;
  app.tiktok.lasts = 7200;
  assert.equal((await app.publish(id, 'tiktok')).status, 'done');
  const renewals = app.tiktok.calls.filter((c) => c.fields.grant_type === 'refresh_token');
  assert.deepEqual([renewals.length, renewals[0].fields.refresh_token], [1, before]);

  const file = path.join(app.data, 'tiktok.json');
  await app.stop();
  const old = saved(app);
  for (const a of Object.values(old.accounts)) { a.expires = 0; a.refresh = 'rft.old'; }
  fs.writeFileSync(file, JSON.stringify(old));
  await app.launch();
  const job = await app.publish(id, 'tiktok');
  assert.deepEqual([job.status, job.error], ['failed', 'Your TikTok login has expired or was removed. Log in to TikTok again.']);
  assert.equal((await app.state()).tiktok.connected, false);
});

test('TikTok: what goes wrong is explained, and nothing is marked sent', async (t) => {
  const { app, id } = await withVideo(t);
  await logIn(app);
  app.tiktok.fail = (where) => (where.includes('inbox') ? 'spam_risk_too_many_pending_share' : null);
  assert.match((await app.publish(id, 'tiktok')).error, /at most 5 unposted drafts a day/);
  app.tiktok.fail = () => null;
  app.tiktok.statuses = ['PROCESSING_UPLOAD', 'FAILED'];
  assert.match((await app.publish(id, 'tiktok')).error, /23 to 60 frames/);
  app.tiktok.fail = (where) => (where.includes('inbox') ? 'drop' : null);
  assert.match((await app.publish(id, 'tiktok')).error, /Could not reach TikTok/);
  assert.equal((await app.item('clip.mp4')).sorted.tiktok.sent, undefined);
  assert.equal((await app.state()).tiktok.connected, true);
});
