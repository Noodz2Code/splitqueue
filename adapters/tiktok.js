// TikTok login, and sending videos to the TikTok inbox as drafts. Nothing is posted from here: the user finishes each
// draft in the TikTok app. Sign-in happens on tiktok.com, and this file only sees the tokens TikTok sends back. They
// stay in data/tiktok.json, readable by you alone. Every project has its own login, through the TikTok app whose keys are in its env file.
// The rules for what may be sent are in core/publishing.js.
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { UserError } from '../core/errors.js';
import { typeOf } from './files.js';

const host = (url) => process.env.TIKTOK_TEST_URL || url; // the tests use a fake TikTok server
const SITE = host('https://www.tiktok.com');
const API = host('https://open.tiktokapis.com');
const POLL_MS = Number(process.env.TIKTOK_POLL_MS) || 4000; // TikTok allows 30 a minute
const WAIT_MS = 15 * 60 * 1000;
const SCOPES = ['user.info.basic', 'video.upload'];

// A chunk is 5 to 64 MB. The last one also takes what's left over, so with these sizes it stays below 64 MB too.
const WHOLE = 60e6;
const CHUNK = 30e6;

const PROBLEMS = {
  spam_risk_too_many_pending_share: 'TikTok keeps at most 5 unposted drafts a day. Post or delete some in the TikTok app, then try again.',
  spam_risk_user_banned_from_posting: 'TikTok says this account can’t post right now.',
  rate_limit_exceeded: 'That was too many requests for TikTok. Wait a minute and try again.',
  scope_not_authorized: 'TikTok hasn’t given splitqueue permission to send videos. Log out of TikTok, then log in and allow it.',
  file_format_check_failed: 'TikTok can’t read this video. It takes MP4, MOV and WebM.',
  duration_check_failed: 'TikTok says this video is too short or too long for this account.',
  frame_rate_check_failed: 'TikTok only takes videos of 23 to 60 frames a second.',
  picture_size_check_failed: 'TikTok only takes videos of 360 to 4096 pixels on each side.',
  auth_removed: 'splitqueue was removed from this TikTok account. Log out, then log in again.',
};
const EXPIRED = 'Your TikTok login has expired or was removed. Log in to TikTok again.';

export function createTiktok({ dataDir, port, projects, env }) {
  const FILE = path.join(dataDir, 'tiktok.json');
  const REDIRECT = `http://localhost:${port}/auth/tiktok/callback`;
  let accounts = {}; // project id -> { clientKey, openId, name, token, expires, refresh, scopes }
  let logins = new Map(); // state -> { project, app, verifier, until }
  const errors = new Map();   // project id -> what went wrong with its last login. Under null: a login nobody here started.
  const finished = new Map(); // project id -> how many logins came back, so the page can tell when one does
  const renewing = new Map(); // project id -> the renewal in progress, because each refresh token works only once

  if (fs.existsSync(FILE)) {
    try { open(JSON.parse(fs.readFileSync(FILE, 'utf8'))); }
    catch (e) { console.error(`Could not read ${FILE}: ${e.message}. Log in to TikTok again.`); }
  }
  function open({ clientKey, clientSecret, accounts: saved = {} }) {
    accounts = saved;
    if (!clientKey) return;
    // There used to be one app for all projects. The ones that logged in through it keep it, and so does the first one.
    projects.forEach((p, i) => {
      if (accounts[p.id]) accounts[p.id].clientKey = clientKey;
      if ((!i || accounts[p.id]) && !env.read(p.id).TIKTOK_CLIENT_KEY) env.write(p.id, { TIKTOK_CLIENT_KEY: clientKey, TIKTOK_CLIENT_SECRET: clientSecret });
    });
    save();
  }
  function save() {
    fs.writeFileSync(`${FILE}.tmp`, JSON.stringify({ accounts }, null, 2), { mode: 0o600 });
    fs.renameSync(`${FILE}.tmp`, FILE);
  }
  function appOf(project) {
    const { TIKTOK_CLIENT_KEY: clientKey, TIKTOK_CLIENT_SECRET: clientSecret } = env.read(project);
    return { clientKey, clientSecret };
  }
  /** A project's login, if it has one. A login belongs to the app it was made with, so with another app's keys it doesn't count. */
  const accountOf = (project) => (accounts[project]?.clientKey === appOf(project).clientKey ? accounts[project] : undefined);

  // ---------- requests

  async function send(url, options) {
    let res;
    let data;
    try {
      res = await fetch(url, { ...options, signal: AbortSignal.timeout(60000) });
      data = JSON.parse(await res.text() || '{}');
    } catch {
      throw new UserError('Could not reach TikTok. Check your internet connection and try again.', 502);
    }
    // The login address answers { error: 'code' }, the others { error: { code: 'ok' } }.
    const code = typeof data.error === 'string' ? data.error : data.error?.code;
    if (res.ok && (!code || code === 'ok')) return data;
    const text = data.error_description || data.error?.message || code || `error ${res.status}`;
    throw Object.assign(new UserError(code === 'access_token_invalid' ? EXPIRED : PROBLEMS[code] || `TikTok said: ${text}`, 502), { code });
  }
  const oauth = (app, what, params) => send(`${API}/v2/oauth/${what}/`, {
    method: 'POST', body: new URLSearchParams({ client_key: app.clientKey, client_secret: app.clientSecret, ...params }),
  });
  const post = async (what, project, body) => (await send(`${API}/v2/post/publish/${what}/`, {
    method: 'POST', headers: { Authorization: `Bearer ${await tokenFor(project)}`, 'Content-Type': 'application/json; charset=UTF-8' }, body: JSON.stringify(body),
  })).data;

  // ---------- login

  function setApp(project, { clientKey, clientSecret }) {
    const key = String(clientKey || '').trim();
    const secret = String(clientSecret || '').trim();
    if (!/^[\w-]{8,64}$/.test(key)) throw new UserError('Copy the Client key from your TikTok app’s page. It’s letters and numbers.');
    if (!/^[\w-]{16,128}$/.test(secret)) throw new UserError('Copy the Client secret from your TikTok app’s page. It’s letters and numbers.');
    env.write(project, { TIKTOK_CLIENT_KEY: key, TIKTOK_CLIENT_SECRET: secret });
    errors.delete(null);
    errors.delete(project);
    if (accounts[project] && !accountOf(project)) { delete accounts[project]; save(); }
  }

  /** The tiktok.com address to sign in at for a project. */
  function loginUrl(project) {
    const app = appOf(project);
    if (!app.clientKey || !app.clientSecret) throw new UserError('Add this workspace’s Client key and Client secret first.');
    const now = Date.now();
    logins = new Map([...logins].filter(([, l]) => l.until > now));
    const state = crypto.randomBytes(16).toString('hex');
    const verifier = crypto.randomBytes(48).toString('base64url');
    logins.set(state, { project, app, verifier, until: now + 15 * 60000 });
    return `${SITE}/v2/auth/authorize/?${new URLSearchParams({
      client_key: app.clientKey, scope: SCOPES.join(','), response_type: 'code', redirect_uri: REDIRECT, state,
      code_challenge: crypto.createHash('sha256').update(verifier).digest('hex'), // TikTok wants hex here, unlike other sites
      code_challenge_method: 'S256',
    })}`;
  }

  /** Keeps what TikTok answered to a login or a renewal. */
  function keep(project, answer, more) {
    accounts[project] = {
      ...accounts[project], ...more, openId: answer.open_id, token: answer.access_token, refresh: answer.refresh_token,
      expires: Date.now() + answer.expires_in * 1000, scopes: String(answer.scope || '').split(','),
    };
    save();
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
        throw new UserError(query.get('error') === 'access_denied' ? 'Login was cancelled.' : `TikTok said: ${query.get('error_description') || query.get('error')}`);
      }
      const answer = await oauth(login.app, 'token', { grant_type: 'authorization_code', code: query.get('code') || '', redirect_uri: REDIRECT, code_verifier: login.verifier });
      const { data } = await send(`${API}/v2/user/info/?fields=open_id,display_name`, { headers: { Authorization: `Bearer ${answer.access_token}` } });
      keep(project, answer, { clientKey: login.app.clientKey, name: data?.user?.display_name || 'your TikTok account' });
    } catch (e) {
      if (!(e instanceof UserError)) console.error(e);
      errors.set(project, e instanceof UserError ? e.message : 'Something went wrong while connecting. Check the terminal running splitqueue.');
    }
    finished.set(project, (finished.get(project) || 0) + 1);
    return !errors.has(project);
  }

  /** A token that works for the next minutes. TikTok's last a few hours, and are renewed for as long as the login lasts. */
  async function tokenFor(project) {
    if (!accountOf(project)) throw new UserError('Log in to TikTok in this workspace first.', 401);
    if (accounts[project].expires > Date.now() + 2 * 60000) return accounts[project].token;
    if (!renewing.has(project)) renewing.set(project, renew(project).finally(() => renewing.delete(project)));
    await renewing.get(project);
    return accounts[project].token;
  }
  async function renew(project) {
    const { refresh } = accounts[project];
    try {
      const answer = await oauth(appOf(project), 'token', { grant_type: 'refresh_token', refresh_token: refresh });
      if (accounts[project]?.refresh === refresh) keep(project, answer);
    } catch (e) {
      if (!e.code) throw e; // TikTok couldn't be reached, so the login may still be fine
      delete accounts[project];
      errors.set(project, EXPIRED);
      save();
    }
    if (!accounts[project]) throw new UserError(EXPIRED, 401);
  }

  async function disconnect(project) {
    const account = accounts[project];
    const app = appOf(project); // before anything else, because a deleted workspace's keys go right after this
    delete accounts[project];
    errors.delete(project);
    save(); // forget the tokens here first, whatever TikTok answers
    // Taking the app off the account would also log out another project that uses the same one.
    if (!account || app.clientKey !== account.clientKey || Object.values(accounts).some((a) => a.clientKey === account.clientKey && a.openId === account.openId)) return;
    try {
      const working = account.expires > Date.now() ? account.token : (await oauth(app, 'token', { grant_type: 'refresh_token', refresh_token: account.refresh })).access_token;
      await oauth(app, 'revoke', { token: working });
    }
    catch { errors.set(project, 'Logged out here, but TikTok didn’t confirm. You can also remove the app in TikTok, in your account’s security settings.'); }
  }

  /** What the page may know about a project's login. Tokens and the secret never leave the server. */
  function status(project) {
    const account = accountOf(project);
    const { clientKey, clientSecret } = appOf(project);
    return {
      app: (clientSecret && clientKey) || null, redirect: REDIRECT, connected: Boolean(account), user: account?.name || null,
      canSend: Boolean(account?.scopes.includes('video.upload')), finished: finished.get(project) || 0, error: errors.get(project) || errors.get(null) || null,
    };
  }

  // ---------- sending

  /** Sends one part of the video. A part that got lost can safely be sent again. */
  async function sendChunk(url, blob, first, last, size, type) {
    for (let tries = 1; ; tries++) {
      let res;
      try {
        res = await fetch(url, { method: 'PUT', headers: { 'Content-Type': type, 'Content-Range': `bytes ${first}-${last - 1}/${size}` }, body: blob.slice(first, last), signal: AbortSignal.timeout(10 * 60000) });
        await res.arrayBuffer();
      } catch { res = null; }
      if (res?.ok) return;
      if (res && res.status < 500) throw new UserError(`TikTok didn’t accept the upload (error ${res.status}). Try again.`, 502);
      if (tries === 3) throw new UserError('The upload to TikTok was interrupted. Nothing was sent. Try again.', 502);
      await new Promise((r) => { setTimeout(r, POLL_MS); });
    }
  }

  /** Puts a video in the project's TikTok inbox as a draft. step(text) follows the progress. */
  async function sendDraft(project, file, step) {
    const { size } = await fsp.stat(file);
    const type = typeOf(file);
    const chunk = size <= WHOLE ? size : CHUNK;
    const count = Math.max(1, Math.floor(size / chunk));
    const { publish_id: id, upload_url: url } = await post('inbox/video/init', project, { source_info: { source: 'FILE_UPLOAD', video_size: size, chunk_size: chunk, total_chunk_count: count } });
    const blob = await fs.openAsBlob(file, { type });
    for (let i = 0; i < count; i++) {
      step(count > 1 ? `Uploading, ${Math.round((i / count) * 100)}%` : 'Uploading');
      await sendChunk(url, blob, i * chunk, i === count - 1 ? size : (i + 1) * chunk, size, type);
    }
    step('TikTok is checking the video');
    for (const until = Date.now() + WAIT_MS; Date.now() < until;) {
      // The video is with TikTok by now, so one failed look doesn't mean it went wrong.
      const now = await post('status/fetch', project, { publish_id: id }).catch(() => ({}));
      if (now.status === 'SEND_TO_USER_INBOX' || now.status === 'PUBLISH_COMPLETE') return;
      if (now.status === 'FAILED') throw new UserError(PROBLEMS[now.fail_reason] || `TikTok couldn’t use this video (${now.fail_reason || 'no reason given'}).`, 502);
      await new Promise((r) => { setTimeout(r, POLL_MS); });
    }
    throw new UserError('TikTok is taking very long. Look in your TikTok inbox before you send it again.', 502);
  }

  return { setApp, loginUrl, finishLogin, disconnect, status, sendDraft };
}
