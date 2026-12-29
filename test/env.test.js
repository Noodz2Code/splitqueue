import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { startApp, startWithMedia, until } from './app.js';

const EMPTY = ['META_APP_ID=', 'META_APP_SECRET=', 'TIKTOK_CLIENT_KEY=', 'TIKTOK_CLIENT_SECRET='];
const files = (app) => fs.readdirSync(path.join(app.root, 'env')).sort();
const values = (app, id) => app.env(id).text.split('\n').filter((l) => /^[A-Z]/.test(l));
const of = async (app, id) => app.call('GET', `/api/state?project=${id}`);
const add = async (app, name) => (await app.post('/api/projects', { name })).id;

test('every workspace has its own env file, which is made, renamed and deleted with it', async (t) => {
  const app = await startApp(t);
  await app.launch();
  const first = (await app.state()).project;
  assert.deepEqual([app.env(first).name, app.env(first).mode, values(app, first)], [`my-workspace.${first}.env`, 0o600, EMPTY]);
  await app.stop();
  await app.launch();
  assert.deepEqual(files(app), [`my-workspace.${first}.env`], 'starting again doesn’t make another one');

  const second = await add(app, '../Café & Co/');
  assert.deepEqual([app.env(second).name, values(app, second)], [`café-co.${second}.env`, EMPTY]);
  await app.post(`/api/accounts/app?project=${second}`, { appId: '1234567890', appSecret: 'a'.repeat(32) });
  await app.post(`/api/project?project=${second}`, { name: '!!!' });
  assert.deepEqual([app.env(second).name, values(app, second)[0]], [`workspace.${second}.env`, 'META_APP_ID=1234567890']);
  assert.equal((await app.state()).projects[1].keys, true);
  await app.call('DELETE', `/api/projects/${second}`);
  assert.deepEqual(files(app), [`my-workspace.${first}.env`]);
  assert.equal((await app.fetch(`/env/${files(app)[0]}`)).status, 404);
});

test('each workspace logs in through its own app', async (t) => {
  const app = await startWithMedia(t, ['a.jpg']);
  const first = (await app.state()).project;
  const second = await add(app, 'Shop');
  await app.logIn(first);
  assert.equal((await of(app, second)).accounts.app, null, 'a new workspace starts without keys');
  await assert.rejects(app.call('GET', `/auth/meta/start?project=${second}`), /App ID and App Secret first/);
  await assert.rejects(app.call('GET', `/auth/tiktok/start?project=${second}`), /Client key and Client secret first/);

  await app.post(`/api/accounts/app?project=${second}`, { appId: '2222222222', appSecret: 'c'.repeat(32) });
  assert.equal((await of(app, first)).accounts.facebook, 'Linked Page', 'the first one stays logged in');
  const start = new URL((await app.fetch(`/auth/meta/start?project=${second}`)).headers.get('location'));
  assert.equal(start.searchParams.get('client_id'), '2222222222');
  app.meta.calls.length = 0;
  await app.fetch(`/auth/meta/callback?code=ok&state=${start.searchParams.get('state')}`);
  const { client_id, client_secret } = app.meta.calls[0].fields;
  assert.deepEqual([client_id, client_secret], ['2222222222', 'c'.repeat(32)]);
  assert.equal((await of(app, second)).accounts.facebook, 'Linked Page');
  assert.doesNotMatch(fs.readFileSync(path.join(app.data, 'accounts.json'), 'utf8'), /appSecret|cccc/, 'secrets are only in the env files');

  await app.post(`/api/accounts/disconnect?project=${first}`, {});
  assert.equal(app.meta.calls.filter((c) => c.method === 'DELETE').length, 1, 'the other login is through another app, so this one is taken off');
  assert.equal((await of(app, second)).accounts.connected, true);
});

test('keys typed into the file count straight away, and the rest of it is kept', async (t) => {
  const app = await startWithMedia(t, ['a.jpg']);
  const { project } = await app.state();
  await app.logIn();
  const { file, text } = app.env(project);
  fs.writeFileSync(file, `# mine\nOTHER=1\r\nexport META_APP_ID = "3333333333" # new\nMETA_APP_SECRET='${'d'.repeat(32)}'\n`);
  let { accounts } = await app.state();
  assert.deepEqual([accounts.app, accounts.connected], ['3333333333', false], 'the login belongs to the app from before');
  await app.post('/api/tiktok/app', { clientKey: 'sbawtestkey12345', clientSecret: 'S'.repeat(32) });
  assert.equal(app.env(project).text, `# mine\nOTHER=1\nexport META_APP_ID = "3333333333" # new\nMETA_APP_SECRET='${'d'.repeat(32)}'\nTIKTOK_CLIENT_KEY=sbawtestkey12345\nTIKTOK_CLIENT_SECRET=${'S'.repeat(32)}\n`);
  fs.writeFileSync(file, text);
  ({ accounts } = await app.state());
  assert.equal(accounts.connected, true, 'putting them back brings the login back');
  fs.unlinkSync(file);
  assert.equal((await app.state()).accounts.app, null);
  await app.logIn();
  assert.equal(app.env(project).text, text.replace(/(TIKTOK_\w+)=.*/g, '$1='), 'a deleted file is made again');
});

test('a deleted workspace is taken off TikTok with its own keys', async (t) => {
  const app = await startWithMedia(t, ['a.jpg']);
  const second = await add(app, 'Shop');
  app.tiktok.lasts = -60; // so it has to renew the token before it can hand it back
  await app.post(`/api/tiktok/app?project=${second}`, { clientKey: 'sbawtestkey12345', clientSecret: 'S'.repeat(32) });
  const start = await app.fetch(`/auth/tiktok/start?project=${second}`);
  const back = new URL((await fetch(start.headers.get('location'), { redirect: 'manual' })).headers.get('location'));
  await app.fetch(back.pathname + back.search);
  await app.call('DELETE', `/api/projects/${second}`);
  const revoke = await until(() => app.tiktok.calls.find((c) => c.path.includes('oauth/revoke')), 'TikTok to hear about it');
  assert.deepEqual([revoke.fields.client_key, revoke.fields.client_secret], ['sbawtestkey12345', 'S'.repeat(32)]);
});

test('the one app from before goes to the first workspace, and any that logged in through it', async (t) => {
  const app = await startApp(t);
  const [a, b, c] = ['a', 'b', 'c'].map((x) => x.repeat(16));
  const project = (id) => ({ id, name: id[0], folders: [], items: {}, captions: {}, groups: [], removed: {}, files: {} });
  fs.writeFileSync(path.join(app.data, 'splitqueue.json'), JSON.stringify({ version: 3, projects: [a, b, c].map(project), reminder: { time: null, last: null } }));
  const login = { user: { id: '1', name: 'Me' }, token: 't', expires: null, pages: [{ id: '1', name: 'Page', token: 's', instagram: null }], pageId: '1', missing: [] };
  fs.writeFileSync(path.join(app.data, 'accounts.json'), JSON.stringify({ appId: '1234567890', appSecret: 'x'.repeat(32), accounts: { [b]: login } }));
  fs.writeFileSync(path.join(app.data, 'tiktok.json'), JSON.stringify({ clientKey: 'sbawtestkey12345', clientSecret: 'S'.repeat(32), accounts: { [c]: { openId: 'o', name: 'Tok', token: 't', refresh: 'r', expires: 9e15, scopes: ['video.upload'] } } }));
  const check = async () => {
    const states = await Promise.all([a, b, c].map((id) => of(app, id)));
    assert.deepEqual(states.map((s) => [s.accounts.app, s.accounts.facebook, s.tiktok.app, s.tiktok.user]),
      [['1234567890', null, 'sbawtestkey12345', null], ['1234567890', 'Page', null, null], [null, null, 'sbawtestkey12345', 'Tok']]);
  };
  await app.launch();
  await check();
  for (const name of ['accounts.json', 'tiktok.json']) assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(path.join(app.data, name), 'utf8'))), ['accounts']);
  await app.stop();
  await app.launch();
  await check();
});
