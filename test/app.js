// Runs the real app against throwaway folders, with stand-ins for Meta, TikTok, the desktop and the folder picker.
// Nothing here touches your plan, your accounts or your screen.
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { startTiktok } from './tiktok.js';

const APP = process.env.SPLITQUEUE_APP || path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const VERSION = 'v27.0';

export const dayFromNow = (n) => {
  const d = new Date();
  d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

// Below the range the system hands out by itself, so tests running side by side don't take each other's port.
const freePort = () => new Promise((resolve) => {
  const port = 20000 + Math.floor(Math.random() * 10000);
  const s = net.createServer().listen(port, '127.0.0.1', () => s.close(() => resolve(port)));
  s.on('error', () => resolve(freePort()));
});

export async function until(test, what = 'the condition') {
  for (let i = 0; i < 100; i++) {
    const result = await test();
    if (result) return result;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`Timed out waiting for ${what}`);
}

/** A pretend Graph API. It records what was sent, fail() can make a step go wrong, and hold can make it wait. */
async function startMeta() {
  const calls = [];
  const meta = { calls, granted: null, fail: () => null, hold: null };
  let next = 100;
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const raw = Buffer.concat(chunks).toString('latin1');
    const url = new URL(req.url, 'http://meta');
    const node = url.pathname.replace(`/${VERSION}`, '').slice(1);
    const type = req.headers['content-type'] || '';
    const fields = Object.fromEntries(url.searchParams);
    if (type.startsWith('application/x-www-form-urlencoded')) Object.assign(fields, Object.fromEntries(new URLSearchParams(raw)));
    for (const m of raw.matchAll(/name="(\w+)"\r\n\r\n([^\r]*)\r\n/g)) fields[m[1]] = m[2];
    const file = /name="source"; filename="([^"]+)"\r\nContent-Type: ([^\r]+)/.exec(raw);
    if (file) fields.source = `${file[1]} ${file[2]}`;
    calls.push({ method: req.method, node, fields, bytes: raw.length });
    const reply = (body, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };

    await meta.hold;
    const failure = meta.fail(node, fields);
    if (failure === 'drop') return req.socket.destroy();
    if (failure) return reply({ error: { message: failure } }, 400);
    if (node === 'oauth/access_token') return reply({ access_token: fields.code ? 'short' : 'long', expires_in: 5184000 });
    if (node === 'me') return reply({ id: '1', name: 'Test User' });
    if (node === 'me/permissions') {
      const all = ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts', 'instagram_basic', 'instagram_content_publish'];
      return reply({ data: (meta.granted || all).map((permission) => ({ permission, status: 'granted' })) });
    }
    if (node === 'me/accounts') {
      return reply({ data: [
        { id: '10', name: 'Plain Page', access_token: 'page10', tasks: ['CREATE_CONTENT'] },
        { id: '20', name: 'Linked Page', access_token: 'page20', tasks: ['MANAGE'], instagram_business_account: { id: '200', username: 'tester' } },
        { id: '30', name: 'No rights', access_token: 'page30', tasks: ['ANALYZE'] },
      ] });
    }
    if (req.method === 'DELETE') return reply({ success: true });
    if (req.method === 'POST') return reply({ id: String(next++) });
    if (fields.fields === 'images') return reply({ images: [{ width: 100, source: 'https://cdn.test/small.jpg' }, { width: 900, source: 'https://cdn.test/big.jpg' }] });
    if (fields.fields === 'permalink') return reply({ permalink: `https://www.instagram.com/p/${node}/` });
    if (fields.fields === 'permalink_url') return reply({ permalink_url: `/watch/${node}` });
    return reply({ status_code: 'FINISHED' });
  });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  meta.url = `http://127.0.0.1:${server.address().port}`;
  meta.close = () => { server.closeAllConnections(); server.close(); };
  return meta;
}

/** Small stand-ins for the desktop programs. Each writes down what it was asked. */
function fakeDesktop(root) {
  const bin = path.join(root, 'bin');
  fs.mkdirSync(bin);
  const script = (name, body) => fs.writeFileSync(path.join(bin, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  script('notify-send', `printf '%s\\n' "$@" >> "${root}/notified"`);
  script('xdg-open', `printf '%s\\n' "$@" >> "${root}/opened"`);
  script('xdg-settings', `[ -f "${root}/browserless" ] || echo tester.desktop`);
  script('tester', `printf '%s\\n' "$*" >> "${root}/opened"`);
  fs.mkdirSync(path.join(root, 'share', 'applications'), { recursive: true });
  fs.writeFileSync(path.join(root, 'share', 'applications', 'tester.desktop'), '[Desktop Entry]\nExec=tester %u\n[Desktop Action new-private-window]\nName=New Private Window\nExec=tester --hidden %u\n');
  script('zenity', `[ -f "${root}/choice" ] || exit 1\ncat "${root}/choice"`);
  return bin;
}

const ffmpeg = (...args) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...args]);

export async function startApp(t, { saved } = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'splitqueue-test-')));
  const data = path.join(root, 'data');
  const media = path.join(root, 'media');
  fs.mkdirSync(data);
  fs.mkdirSync(media);
  if (saved) fs.writeFileSync(path.join(data, 'splitqueue.json'), typeof saved === 'string' ? saved : JSON.stringify(saved));
  const meta = await startMeta();
  const tiktok = await startTiktok();
  const bin = fakeDesktop(root);
  const port = await freePort();
  const app = { root, data, media, meta, tiktok, port, log: '' };
  let child;
  let age = 0;

  app.launch = (extra = {}) => new Promise((resolve, reject) => {
    const proc = spawn(process.execPath, ['server.js'], { cwd: APP, env: {
      ...process.env, PATH: `${bin}:${process.env.PATH}`, PORT: String(port), SPLITQUEUE_DATA: data, XDG_DATA_HOME: path.join(root, 'share'), META_TEST_URL: meta.url, META_POLL_MS: '20', TIKTOK_TEST_URL: tiktok.url, TIKTOK_POLL_MS: '20', ...extra,
    } });
    const hear = (d) => { app.log += d; if (String(d).includes('running at')) { child = proc; resolve(proc); } };
    proc.stdout.on('data', hear);
    proc.stderr.on('data', hear);
    proc.on('exit', (code) => reject(Object.assign(new Error(`The app stopped: ${app.log}`), { code })));
  });
  app.stop = async () => {
    if (!child || child.exitCode !== null || child.signalCode) return;
    const gone = new Promise((r) => { child.once('exit', r); });
    child.kill();
    await gone;
  };

  app.fetch = (url, options) => fetch(`http://localhost:${port}${url}`, { redirect: 'manual', ...options });
  app.call = async (method, url, body) => {
    const res = await app.fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body && JSON.stringify(body) });
    const json = await res.json();
    if (!res.ok) throw Object.assign(new Error(json.error), { status: res.status });
    return json;
  };
  app.post = (url, body) => app.call('POST', url, body);
  app.state = () => app.call('GET', '/api/state');
  app.plan = () => JSON.parse(fs.readFileSync(path.join(data, 'splitqueue.json'), 'utf8'));
  /** What's saved for the first project. */
  app.accounts = () => JSON.parse(fs.readFileSync(path.join(data, 'accounts.json'), 'utf8'));
  /** The app keys file of a project, as { name, text, mode }. */
  app.env = (id) => {
    const dir = path.join(root, 'env');
    const name = fs.readdirSync(dir).find((f) => f.endsWith(`.${id}.env`));
    return name && { name, file: path.join(dir, name), text: fs.readFileSync(path.join(dir, name), 'utf8'), mode: fs.statSync(path.join(dir, name)).mode & 0o777 };
  };
  app.project = () => app.plan().projects[0];
  app.read = (name) => (fs.existsSync(path.join(root, name)) ? fs.readFileSync(path.join(root, name), 'utf8') : '');
  app.item = async (name) => (await app.state()).media.find((m) => m.name === name);
  app.set = (id, platform, value, restore) => app.post('/api/items', { changes: [{ id, platform, value, restore }] });

  // Each new file is an hour older than the one before, so the order in the app is always the same.
  const dated = (file) => { const at = new Date(Date.now() - ++age * 36e5); fs.utimesSync(file, at, at); return file; };
  app.image = (name, size = '640x640') => {
    const file = path.join(media, name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    ffmpeg('-f', 'lavfi', '-i', `color=0x${(0x336699 + age * 4321).toString(16)}:s=${size}`, '-frames:v', '1', file);
    return dated(file);
  };
  app.video = (name, seconds = 4, size = '320x240') => {
    const file = path.join(media, name);
    ffmpeg('-f', 'lavfi', '-i', `testsrc=s=${size}:r=5:d=${seconds}`, '-pix_fmt', 'yuv420p', file);
    return dated(file);
  };
  app.logIn = async (project = '') => {
    await app.post(`/api/accounts/app?${project && `project=${project}`}`, { appId: '1234567890', appSecret: 'a'.repeat(32) });
    const start = await app.fetch(`/auth/meta/start?${project && `project=${project}`}`);
    const { searchParams } = new URL(start.headers.get('location'));
    await app.fetch(`/auth/meta/callback?code=ok&state=${searchParams.get('state')}`);
  };
  /** Publishes and waits for it to finish. */
  app.publish = async (id, platform, caption = '') => {
    await app.post('/api/publish', { id, platform, caption });
    return until(async () => (await app.state()).jobs.find((j) => j.id === id && j.platform === platform && j.status !== 'working'), 'publishing');
  };

  t.after(async () => { await app.stop(); meta.close(); tiktok.close(); fs.rmSync(root, { recursive: true, force: true }); });
  return app;
}

/** The app, running, with a few files in one added folder. */
export async function startWithMedia(t, names = ['a.jpg', 'b.jpg', 'c.jpg']) {
  const app = await startApp(t);
  for (const name of names) { if (/\.mp4$/.test(name)) app.video(name); else app.image(name); }
  await app.launch();
  await app.post('/api/folders', { path: app.media });
  app.ids = Object.fromEntries((await app.state()).media.map((m) => [m.name, m.id]));
  return app;
}
