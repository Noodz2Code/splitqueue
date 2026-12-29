import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { dayFromNow, startWithMedia, until } from './app.js';

const G = 'aaaaaaaaaaaaaaaa';
const names = (app) => app.meta.calls.map((c) => `${c.method} ${c.node}`);
const sort = (app, name, platform, entry = {}) => app.set(app.ids[name], platform, { date: null, posted: null, ...entry });

test('login: keys, sign-in, choosing a Page and logging out', async (t) => {
  const app = await startWithMedia(t, ['a.jpg']);
  await assert.rejects(app.post('/api/accounts/app', { appId: 'x' }), /App ID is a number/);
  await assert.rejects(app.post('/api/accounts/app', { appId: '1234567890', appSecret: 'short' }), /App Secret is 32/);
  await app.logIn();
  let { accounts } = await app.state();
  assert.deepEqual([accounts.user, accounts.facebook, accounts.instagram, accounts.pages.length, accounts.missing, accounts.error],
    ['Test User', 'Linked Page', 'tester', 2, [], null]);
  assert.doesNotMatch(JSON.stringify(await app.state()), /page20|aaaaaaaa|"long"/, 'tokens stay on the server');
  assert.equal(fs.statSync(path.join(app.data, 'accounts.json')).mode & 0o777, 0o600);

  ({ accounts } = await app.post('/api/accounts/page', { id: '10' }));
  assert.deepEqual([accounts.facebook, accounts.instagram], ['Plain Page', null]);
  await assert.rejects(app.post('/api/accounts/page', { id: '30' }), /not connected/);
  ({ accounts } = await app.post('/api/accounts/disconnect', {}));
  assert.deepEqual([accounts.connected, accounts.app], [false, '1234567890']);
  assert.ok(names(app).includes('DELETE 1/permissions'));
});

test('login: a stranger’s callback is refused, and a cancelled one says so', async (t) => {
  const app = await startWithMedia(t, ['a.jpg']);
  await app.post('/api/accounts/app', { appId: '1234567890', appSecret: 'a'.repeat(32) });
  let res = await app.fetch('/auth/meta/callback?code=x&state=guess');
  assert.equal(res.headers.get('location'), '/login-done?failed');
  assert.equal((await app.state()).accounts.error, 'That login has expired. Try again.');
  const start = new URL((await app.fetch('/auth/meta/start?business')).headers.get('location'));
  assert.match(start.searchParams.get('scope'), /business_management/);
  res = await app.fetch(`/auth/meta/callback?error=access_denied&state=${start.searchParams.get('state')}`);
  assert.equal(res.headers.get('location'), '/login-done?failed');
  assert.equal((await app.state()).accounts.error, 'Login was cancelled.');
  assert.equal((await app.fetch('/login-done')).status, 200);
});

test('Facebook: a photo, a video and a carousel', async (t) => {
  const app = await startWithMedia(t, ['a.jpg', 'b.webp', 'c.jpg', 'clip.mp4']);
  await app.logIn();
  app.meta.calls.length = 0;
  await sort(app, 'a.jpg', 'facebook');
  let job = await app.publish(app.ids['a.jpg'], 'facebook', ' Hello ');
  assert.deepEqual([job.status, job.link], ['done', 'https://www.facebook.com/100']);
  const { sorted, caption } = await app.item('a.jpg');
  assert.deepEqual([sorted.facebook.date, caption, sorted.facebook.link], [dayFromNow(0), 'Hello', job.link]);
  assert.ok(sorted.facebook.posted);
  assert.deepEqual(app.meta.calls[0].fields, { access_token: 'page20', caption: 'Hello', source: 'a.jpg image/jpeg' });

  await sort(app, 'clip.mp4', 'facebook', { date: dayFromNow(9) });
  job = await app.publish(app.ids['clip.mp4'], 'facebook');
  assert.equal(job.link, 'https://www.facebook.com/watch/101');
  assert.equal((await app.item('clip.mp4')).sorted.facebook.date, dayFromNow(9), 'a planned date is kept');

  app.meta.calls.length = 0;
  await app.post('/api/groups', { add: [{ id: G, slides: [app.ids['b.webp'], app.ids['c.jpg']], sorted: { facebook: {} } }] });
  job = await app.publish(G, 'facebook', 'Set');
  assert.equal(job.status, 'done');
  assert.deepEqual(names(app), ['POST 20/photos', 'POST 20/photos', 'POST 20/feed']);
  assert.equal(app.meta.calls[0].fields.source, '0.jpg image/jpeg', 'webp is converted first');
  assert.equal(app.meta.calls[2].fields['attached_media[1]'], '{"media_fbid":"103"}');
  assert.deepEqual(fs.readdirSync(app.data).filter((f) => f.startsWith('publish-')), []);
});

test('Instagram: a photo, a reel and a mixed carousel', async (t) => {
  const app = await startWithMedia(t, ['a.jpg', 'b.jpg', 'clip.mp4']);
  await app.logIn();
  app.meta.calls.length = 0;
  await sort(app, 'a.jpg', 'instagram');
  let job = await app.publish(app.ids['a.jpg'], 'instagram', 'Hi');
  assert.equal(job.link, 'https://www.instagram.com/p/102/');
  assert.deepEqual(names(app), ['POST 20/photos', 'GET 100', 'POST 200/media', 'GET 101', 'POST 200/media_publish', 'GET 102']);
  assert.deepEqual(app.meta.calls[2].fields, { access_token: 'page20', image_url: 'https://cdn.test/big.jpg', caption: 'Hi' });

  app.meta.calls.length = 0;
  await sort(app, 'clip.mp4', 'instagram');
  job = await app.publish(app.ids['clip.mp4'], 'instagram');
  assert.equal(job.status, 'done');
  assert.equal(app.meta.calls[0].fields.media_type, 'REELS');
  assert.equal(app.meta.calls[1].node, 'ig-api-upload/103');

  app.meta.calls.length = 0;
  await app.post('/api/groups', { add: [{ id: G, slides: [app.ids['b.jpg'], app.ids['clip.mp4']], sorted: { instagram: {} } }] });
  job = await app.publish(G, 'instagram', 'Mix');
  assert.equal(job.status, 'done');
  const media = app.meta.calls.filter((c) => c.node === '200/media').map((c) => c.fields.media_type || 'IMAGE');
  assert.deepEqual(media, ['IMAGE', 'VIDEO', 'CAROUSEL']);
});

test('the check before publishing explains what’s wrong', async (t) => {
  const app = await startWithMedia(t, ['wide.png', 'b.jpg', 'short.mp4']);
  app.video('short.mp4', 1);
  app.image('wide.png', '900x300');
  const check = (id, platform) => app.post('/api/publish/check', { id, platform });
  await sort(app, 'wide.png', 'instagram');
  assert.deepEqual((await check(app.ids['wide.png'], 'instagram')).problems, ['Log in to Facebook in this workspace first. Open the workspace and click the Facebook button at the top.']);
  await app.logIn();
  assert.deepEqual(await check(app.ids['wide.png'], 'instagram'), {
    problems: [], notes: ['This image is too tall or wide for Instagram, so it gets white borders. Nothing is cropped.'], captionMax: 2200, account: '@tester',
  });
  const clip = await app.item('short.mp4');
  assert.deepEqual((await check(clip.id, 'instagram')).problems, ['short.mp4: Instagram videos must be 3 seconds to 15 minutes long.']);
  assert.deepEqual((await check(clip.id, 'tiktok')).problems, ['Log in to TikTok in this workspace first. Open the workspace and click the TikTok button at the top.', 'TikTok takes videos of 360 to 4096 pixels on each side. This one is 320 by 240.']);

  await app.post('/api/groups', { add: [{ id: G, slides: [app.ids['b.jpg'], app.ids['wide.png'], clip.id] }] });
  const ig = await check(G, 'instagram');
  assert.deepEqual(ig.notes, ['1 of 2 images get white borders, because Instagram shows every slide in one shape. Nothing is cropped.']);
  assert.match((await check(G, 'facebook')).problems[0], /can only have photos/);
  fs.unlinkSync(path.join(app.media, 'b.jpg'));
  assert.equal((await check(G, 'facebook')).problems[0], 'Some of this carousel’s files can’t be found right now.');
  await app.post('/api/accounts/page', { id: '10' });
  assert.equal((await check(G, 'instagram')).problems[0], 'No Instagram professional account is linked to the Page Plain Page.');
});

test('publishing is refused without the right permission, twice, or with a long caption', async (t) => {
  const app = await startWithMedia(t, ['a.jpg']);
  const id = app.ids['a.jpg'];
  const refuse = (body, message) => assert.rejects(app.post('/api/publish', { id, platform: 'facebook', ...body }), { message });
  await refuse({}, 'Sort this item to the platform first.');
  await sort(app, 'a.jpg', 'facebook');
  await sort(app, 'a.jpg', 'instagram');
  app.meta.granted = ['pages_show_list', 'instagram_basic'];
  await app.logIn();
  await refuse({ platform: 'instagram' }, 'Meta hasn’t given splitqueue permission to publish here (pages_manage_posts, instagram_content_publish). Log out, then log in and allow everything.');
  app.meta.granted = null;
  await app.logIn();
  await refuse({ platform: 'instagram', caption: 'x'.repeat(2203) }, 'The caption is 3 characters too long.');
  let release;
  app.meta.hold = new Promise((r) => { release = r; });
  await app.post('/api/publish', { id, platform: 'facebook' });
  await refuse({}, 'This is already being published.');
  release();
  await until(async () => (await app.state()).jobs[0].status === 'done');
  await refuse({}, 'This is already marked posted.');
});

test('a failed publish leaves the item unposted, and a lost answer warns against retrying', async (t) => {
  const app = await startWithMedia(t, ['a.jpg']);
  await app.logIn();
  await sort(app, 'a.jpg', 'facebook');
  app.meta.fail = (node) => (node === '20/photos' ? 'Too many posts' : null);
  let job = await app.publish(app.ids['a.jpg'], 'facebook', 'Draft');
  assert.deepEqual([job.status, job.error], ['failed', 'Meta said: Too many posts']);
  app.meta.fail = (node) => (node === '20/photos' ? 'drop' : null);
  job = await app.publish(app.ids['a.jpg'], 'facebook', 'Draft');
  assert.match(job.error, /may already be on Facebook\. Check there before trying again/);
  const { sorted, caption } = await app.item('a.jpg');
  assert.deepEqual([sorted.facebook.posted, caption], [null, 'Draft']);
});

test('a file renamed while it publishes still gets its posted mark', async (t) => {
  const app = await startWithMedia(t, ['a.jpg']);
  await app.logIn();
  await sort(app, 'a.jpg', 'facebook');
  await app.state(); // notes how to recognise the file
  let release;
  app.meta.hold = new Promise((r) => { release = r; });
  app.meta.calls.length = 0;
  await app.post('/api/publish', { id: app.ids['a.jpg'], platform: 'facebook', caption: '' });
  await until(() => app.meta.calls.length, 'the upload');
  fs.renameSync(path.join(app.media, 'a.jpg'), path.join(app.media, 'z.jpg'));
  const { id } = await app.item('z.jpg');
  assert.equal((await app.state()).jobs[0].id, id, 'progress follows the file');
  release();
  await until(async () => (await app.state()).jobs[0].status === 'done', 'publishing');
  assert.ok((await app.item('z.jpg')).sorted.facebook.posted);
});

test('a carousel can’t be taken apart while it publishes', async (t) => {
  const app = await startWithMedia(t, ['a.jpg', 'b.jpg']);
  await app.logIn();
  await app.post('/api/groups', { add: [{ id: G, slides: [app.ids['a.jpg'], app.ids['b.jpg']], sorted: { facebook: {} } }] });
  let release;
  app.meta.hold = new Promise((r) => { release = r; });
  await app.post('/api/publish', { id: G, platform: 'facebook', caption: '' });
  await assert.rejects(app.post('/api/groups', { remove: [G], handDown: true }), { message: 'This carousel is being published. Wait until that’s finished.' });
  release();
  await until(async () => (await app.state()).jobs[0].status === 'done', 'publishing');
});
