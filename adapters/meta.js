// Facebook Page and Instagram login and publishing, through Meta's Graph API.
// Sign-in happens on facebook.com. This file only ever sees the access tokens Meta sends back, and they stay in
// data/accounts.json, readable by you alone. Every project has its own login, through the Meta app whose keys are in its env file. Nothing is published unless publish() is called for one item.
// The rules for what may be published are in core/publishing.js.
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { UserError } from '../core/errors.js';
import { filesOf, instagramShape } from '../core/publishing.js';
import { measure, toJpeg } from './media.js';

const VERSION = 'v27.0';
const host = (url) => process.env.META_TEST_URL || url; // the tests use a fake Meta server
const DIALOG = host('https://www.facebook.com');
const GRAPH = host('https://graph.facebook.com');
const GRAPH_VIDEO = host('https://graph-video.facebook.com');
const RUPLOAD = host('https://rupload.facebook.com');
const POLL_MS = Number(process.env.META_POLL_MS) || 5000;
const WAIT_MS = 10 * 60 * 1000;

const SCOPES = ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts', 'instagram_basic', 'instagram_content_publish'];
const MAX_WIDTH = { facebook: 2048, instagram: 1440 };

export function createMeta({ dataDir, port, projects, env }) {
  const FILE = path.join(dataDir, 'accounts.json');
  const REDIRECT = `http://localhost:${port}/auth/meta/callback`;
  let accounts = {}; // project id -> { appId, user, token, expires, pages: [{ id, name, token, instagram }], pageId, missing }
  const errors = new Map(); // project id -> what went wrong with its last login. Under null: a login nobody here started.
  let logins = new Map(); // state -> { project, app, until }: when it stops being valid
  const finished = new Map(); // project id -> how many logins came back, so the page can tell when one does

  if (fs.existsSync(FILE)) {
    try { open(JSON.parse(fs.readFileSync(FILE, 'utf8'))); }
    catch (e) { console.error(`Could not read ${FILE}: ${e.message}. Log in again.`); }
  }
  function open({ appId, appSecret, accounts: saved, pageId, ...login }) {
    if (saved) accounts = saved;
    // There used to be one login for all projects. It stays with the first one, and with any that chose a Page for itself.
    // The others start logged out, so nothing can go to a Page that wasn't meant for them.
    else if (login.token) projects.forEach((p, i) => { if (!i || p.pageId) accounts[p.id] = { ...login, pageId: p.pageId || pageId }; });
    if (!appId) return;
    // There used to be one app for all projects too. The ones that logged in through it keep it, and so does the first one.
    projects.forEach((p, i) => {
      if (accounts[p.id]) accounts[p.id].appId = appId;
      if ((!i || accounts[p.id]) && !env.read(p.id).META_APP_ID) env.write(p.id, { META_APP_ID: appId, META_APP_SECRET: appSecret });
    });
    save();
  }
  function save() {
    fs.writeFileSync(`${FILE}.tmp`, JSON.stringify({ accounts }, null, 2), { mode: 0o600 });
    fs.renameSync(`${FILE}.tmp`, FILE);
  }
  function appOf(project) {
    const { META_APP_ID: appId, META_APP_SECRET: appSecret } = env.read(project);
    return { appId, appSecret };
  }
  /** A project's login, if it has one. A login belongs to the app it was made with, so with another app's keys it doesn't count. */
  const accountOf = (project) => (accounts[project]?.appId === appOf(project).appId ? accounts[project] : undefined);

  // ---------- requests

  async function send(url, options, minutes = 1) {
    let res;
    let data;
    try {
      res = await fetch(url, { ...options, signal: AbortSignal.timeout(minutes * 60000) });
      data = await res.json();
    } catch {
      throw Object.assign(new UserError('Could not reach Meta. Check your internet connection and try again.', 502), { unsure: true });
    }
    if (res.ok && !data.error) return data;
    const e = data.error || {};
    if (e.code === 190) throw new UserError('Your Meta login has expired or was removed. Click your account at the top, log out, then log in.', 401);
    throw Object.assign(new UserError(`Meta said: ${e.error_user_msg || e.message || data.message || `error ${res.status}`}`, 502), { unsure: res.status >= 500 });
  }
  const get = (node, params) => send(`${GRAPH}/${VERSION}/${node}?${new URLSearchParams(params)}`);
  const post = (node, params) => send(`${GRAPH}/${VERSION}/${node}`, { method: 'POST', body: new URLSearchParams(params) });
  async function upload(base, node, params, file, type, minutes) {
    const form = new FormData();
    for (const [k, v] of Object.entries(params)) form.append(k, v);
    form.append('source', await fs.openAsBlob(file, { type }), path.basename(file));
    return send(`${base}/${VERSION}/${node}`, { method: 'POST', body: form }, minutes);
  }

  // ---------- login

  function setApp(project, { appId, appSecret }) {
    const id = String(appId || '').trim();
    const secret = String(appSecret || '').trim();
    if (!/^\d{5,25}$/.test(id)) throw new UserError('The App ID is a number, shown at the top of your app’s dashboard.');
    if (!/^[0-9a-f]{32}$/i.test(secret)) throw new UserError('The App Secret is 32 letters and numbers. Copy it from App settings > Basic.');
    env.write(project, { META_APP_ID: id, META_APP_SECRET: secret });
    errors.delete(null);
    errors.delete(project);
    if (accounts[project] && !accountOf(project)) { delete accounts[project]; save(); }
  }

  /** The facebook.com address to sign in at for a project. withBusiness also asks for Pages held in a business portfolio. */
  function loginUrl(project, withBusiness) {
    const app = appOf(project);
    if (!app.appId || !app.appSecret) throw new UserError('Add this workspace’s App ID and App Secret first.');
    const now = Date.now();
    logins = new Map([...logins].filter(([, l]) => l.until > now));
    const state = crypto.randomBytes(16).toString('hex');
    logins.set(state, { project, app, until: now + 15 * 60000 });
    return `${DIALOG}/${VERSION}/dialog/oauth?${new URLSearchParams({
      client_id: app.appId, redirect_uri: REDIRECT, state, response_type: 'code', auth_type: 'rerequest',
      scope: [...SCOPES, ...(withBusiness ? ['business_management'] : [])].join(','),
    })}`;
  }

  /** Returns whether it worked. If not, status() says why. */
  async function finishLogin(query) {
    const login = logins.get(query.get('state'));
    const project = login?.project || null;
    logins.delete(query.get('state'));
    errors.delete(null);
    errors.delete(project);
    try {
      // Only a login started here a moment ago may finish, so another site can't connect its own account.
      if (!login || login.until < Date.now()) throw new UserError('That login has expired. Try again.');
      if (query.get('error')) {
        throw new UserError(query.get('error') === 'access_denied' ? 'Login was cancelled.' : `Meta said: ${query.get('error_description') || query.get('error')}`);
      }
      const keys = { client_id: login.app.appId, client_secret: login.app.appSecret };
      const short = await get('oauth/access_token', { ...keys, redirect_uri: REDIRECT, code: query.get('code') || '' });
      const long = await get('oauth/access_token', { ...keys, grant_type: 'fb_exchange_token', fb_exchange_token: short.access_token });
      const access_token = long.access_token;
      const [user, granted, list] = await Promise.all([
        get('me', { fields: 'id,name', access_token }),
        get('me/permissions', { access_token }),
        get('me/accounts', { fields: 'id,name,access_token,tasks,instagram_business_account{id,username}', limit: '100', access_token }),
      ]);
      const pages = (list.data || []).filter((p) => p.access_token && (!p.tasks || p.tasks.includes('CREATE_CONTENT') || p.tasks.includes('MANAGE')))
        .map((p) => ({ id: p.id, name: p.name, token: p.access_token, instagram: p.instagram_business_account || null }));
      const ok = new Set((granted.data || []).filter((p) => p.status === 'granted').map((p) => p.permission));
      const before = accounts[project]?.pageId;
      accounts[project] = {
        appId: login.app.appId, user: { id: user.id, name: user.name }, token: access_token,
        expires: long.expires_in ? Date.now() + long.expires_in * 1000 : null, pages,
        pageId: (pages.find((p) => p.id === before) || pages.find((p) => p.instagram) || pages[0])?.id || null,
        missing: SCOPES.filter((s) => !ok.has(s)),
      };
      save();
    } catch (e) {
      if (!(e instanceof UserError)) console.error(e);
      errors.set(project, e instanceof UserError ? e.message : 'Something went wrong while connecting. Check the terminal running splitqueue.');
    }
    finished.set(project, (finished.get(project) || 0) + 1);
    return !errors.has(project);
  }

  /** Chooses the Facebook Page, and the Instagram account linked to it, that a project publishes to. */
  function choosePage(project, id) {
    if (!accountOf(project)?.pages.some((p) => p.id === id)) throw new UserError('That Page is not connected.');
    accounts[project].pageId = id;
    save();
  }

  async function disconnect(project) {
    const { appId, user, token } = accounts[project] || {};
    delete accounts[project];
    errors.delete(project);
    save(); // forget the tokens here first, whatever Meta answers
    // Meta takes the app off the whole Facebook account, which would log out any other project using the same one.
    if (!token || Object.values(accounts).some((a) => a.appId === appId && a.user.id === user.id)) return;
    try { await send(`${GRAPH}/${VERSION}/${user.id}/permissions?${new URLSearchParams({ access_token: token })}`, { method: 'DELETE' }); }
    catch { errors.set(project, 'Logged out here, but Meta didn’t confirm. You can also remove the app in Facebook under Settings > Business integrations or Apps and websites.'); }
  }

  const pageOf = (project) => accountOf(project)?.pages.find((p) => p.id === accounts[project].pageId);

  /** What the page may know about a project's login. Tokens and the app secret never leave the server. */
  function status(project) {
    const account = accountOf(project) || {};
    const { appId, appSecret } = appOf(project);
    const page = pageOf(project);
    return {
      app: (appSecret && appId) || null, redirect: REDIRECT, connected: Boolean(account.token), user: account.user?.name || null,
      pages: (account.pages || []).map((p) => ({ id: p.id, name: p.name })), pageId: page?.id || null,
      facebook: page?.name || null, instagram: page?.instagram?.username || null, missing: account.missing || [], finished: finished.get(project) || 0, error: errors.get(project) || errors.get(null) || null,
    };
  }

  // ---------- publishing

  /** Runs the one call that makes the post public. If the answer is lost, the post may exist, so never invite a blind retry. */
  async function goLive(name, call) {
    try { return await call(); }
    catch (e) {
      if (e.unsure) throw new UserError(`The connection to Meta failed at the last step, so this may already be on ${name}. Check there before trying again.`);
      throw e;
    }
  }

  async function facebook(item, caption, page, step, tmp) {
    const access_token = page.token;
    if (item.kind === 'video') {
      step('Uploading the video');
      const { id } = await goLive('Facebook', () => upload(GRAPH_VIDEO, `${page.id}/videos`, { access_token, description: caption }, item.path, 'video/mp4', 60));
      const link = await get(id, { fields: 'permalink_url', access_token }).then((v) => v.permalink_url, () => null);
      return !link ? `https://www.facebook.com/${id}` : link.startsWith('/') ? `https://www.facebook.com${link}` : link;
    }
    const files = filesOf(item);
    const ready = async (f, i) => (/\.(jpe?g|png|gif)$/i.test(f.name) && f.size < 10e6
      ? [f.path, /\.png$/i.test(f.name) ? 'image/png' : /\.gif$/i.test(f.name) ? 'image/gif' : 'image/jpeg']
      : [await toJpeg(f.path, path.join(tmp, `${i}.jpg`), null, MAX_WIDTH.facebook), 'image/jpeg']);
    if (!item.slides) {
      step('Uploading the photo');
      const [file, type] = await ready(item, 0);
      const r = await goLive('Facebook', () => upload(GRAPH, `${page.id}/photos`, { access_token, caption }, file, type, 5));
      return `https://www.facebook.com/${r.post_id || r.id}`;
    }
    const params = { access_token, message: caption };
    for (const [i, f] of files.entries()) {
      step(`Uploading photo ${i + 1} of ${files.length}`);
      const { id } = await upload(GRAPH, `${page.id}/photos`, { access_token, published: 'false' }, ...await ready(f, i), 5);
      params[`attached_media[${i}]`] = JSON.stringify({ media_fbid: id });
    }
    step('Publishing');
    return `https://www.facebook.com/${(await goLive('Facebook', () => post(`${page.id}/feed`, params))).id}`;
  }

  async function containerReady(id, access_token) {
    const until = Date.now() + WAIT_MS;
    for (;;) {
      const { status_code, status } = await get(id, { fields: 'status_code,status', access_token });
      if (status_code === 'FINISHED') return;
      if (status_code === 'ERROR' || status_code === 'EXPIRED') throw new UserError(`Instagram couldn’t process this file. ${status || ''}`.trim());
      if (Date.now() > until) throw new UserError('Instagram is taking too long to process this. Nothing was published. Try again later.');
      await new Promise((r) => setTimeout(r, POLL_MS));
    }
  }

  async function instagram(item, caption, page, step, tmp) {
    const access_token = page.token;
    const ig = page.instagram.id;
    const files = filesOf(item);
    const shape = instagramShape(await measure(files[0].path));
    const ids = [];
    for (const [i, f] of files.entries()) {
      const extra = item.slides ? { is_carousel_item: 'true' } : { caption };
      step(files.length > 1 ? `Uploading slide ${i + 1} of ${files.length}` : 'Uploading');
      if (f.kind === 'video') {
        const c = await post(`${ig}/media`, { access_token, upload_type: 'resumable', media_type: item.slides ? 'VIDEO' : 'REELS', ...extra });
        await send(`${RUPLOAD}/ig-api-upload/${VERSION}/${c.id}`, {
          method: 'POST', body: await fs.openAsBlob(f.path), headers: { Authorization: `OAuth ${access_token}`, offset: '0', file_size: String((await fsp.stat(f.path)).size) },
        }, 60);
        ids.push(c.id);
      } else {
        // Instagram only fetches images from a web address. A hidden, temporary photo on your own Page provides one.
        const jpeg = await toJpeg(f.path, path.join(tmp, `${i}.jpg`), shape, MAX_WIDTH.instagram);
        const photo = await upload(GRAPH, `${page.id}/photos`, { access_token, published: 'false', temporary: 'true' }, jpeg, 'image/jpeg', 5);
        const { images = [] } = await get(photo.id, { fields: 'images', access_token });
        const image_url = [...images].sort((a, b) => b.width - a.width)[0]?.source;
        if (!image_url) throw new UserError('Meta didn’t return an address for the uploaded image. Nothing was published.');
        ids.push((await post(`${ig}/media`, { access_token, image_url, ...extra })).id);
      }
    }
    step('Waiting for Instagram to process it');
    for (const id of ids) await containerReady(id, access_token);
    let creation_id = ids[0];
    if (item.slides) {
      creation_id = (await post(`${ig}/media`, { access_token, media_type: 'CAROUSEL', children: ids.join(','), caption })).id;
      await containerReady(creation_id, access_token);
    }
    step('Publishing');
    const { id } = await goLive('Instagram', () => post(`${ig}/media_publish`, { access_token, creation_id }));
    return get(id, { fields: 'permalink', access_token }).then((m) => m.permalink, () => `https://www.instagram.com/${page.instagram.username}/`);
  }

  /** Publishes one item now, to the project's Page or the Instagram account linked to it, and returns the link to the post. */
  async function publish(project, item, platform, caption, step) {
    const page = pageOf(project);
    const tmp = await fsp.mkdtemp(path.join(dataDir, 'publish-'));
    try { return await (platform === 'instagram' ? instagram : facebook)(item, caption, page, step, tmp); }
    finally { await fsp.rm(tmp, { recursive: true, force: true }); }
  }

  return { setApp, loginUrl, finishLogin, choosePage, disconnect, status, publish };
}
