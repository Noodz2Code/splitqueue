// Logging in to TikTok, and keeping the login alive.
import crypto from 'node:crypto';
import { UserError } from '../../core/errors.js';
import { createLogins } from '../logins.js';
import { AUTHORIZE, EXPIRED, oauth, userName } from './api.js';

const SCOPES = ['user.info.basic', 'video.upload'];

/** An account is { clientKey, openId, name, token, expires, refresh, scopes }. */
export function createTiktokLogin(shared) {
  const logins = createLogins(shared, {
    name: 'TikTok', file: 'tiktok.json', callback: '/auth/tiktok/callback', envKeys: ['TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET'], savedAs: ['clientKey', 'clientSecret'],
    again: 'Log in to TikTok again.', keysNeeded: 'Add this workspace’s Client key and Client secret first.',
  });
  const { accountOf, appOf, savedFor } = logins;
  const renewing = new Map(); // project id -> the renewal in progress, because each refresh token works only once

  function setApp(project, { clientKey, clientSecret }) {
    const id = String(clientKey || '').trim();
    const secret = String(clientSecret || '').trim();
    if (!/^[\w-]{8,64}$/.test(id)) throw new UserError('Copy the Client key from your TikTok app’s page. It’s letters and numbers.');
    if (!/^[\w-]{16,128}$/.test(secret)) throw new UserError('Copy the Client secret from your TikTok app’s page. It’s letters and numbers.');
    logins.setApp(project, { id, secret });
  }

  /** The tiktok.com address to sign in at for a project. */
  function loginUrl(project) {
    const verifier = crypto.randomBytes(48).toString('base64url');
    const { app, state } = logins.start(project, { verifier });
    return `${AUTHORIZE}?${new URLSearchParams({
      client_key: app.id, scope: SCOPES.join(','), response_type: 'code', redirect_uri: logins.redirect, state,
      code_challenge: crypto.createHash('sha256').update(verifier).digest('hex'), // TikTok wants hex here, unlike other sites
      code_challenge_method: 'S256',
    })}`;
  }

  /** Keeps what TikTok answered to a login or a renewal. */
  const keep = (project, answer, more) => logins.keep(project, {
    ...savedFor(project), ...more, openId: answer.open_id, token: answer.access_token, refresh: answer.refresh_token,
    expires: Date.now() + answer.expires_in * 1000, scopes: String(answer.scope || '').split(','),
  });

  const finishLogin = (query) => logins.finish(query, async ({ project, app, verifier }, code) => {
    const answer = await oauth(app, 'token', { grant_type: 'authorization_code', code, redirect_uri: logins.redirect, code_verifier: verifier });
    keep(project, answer, { clientKey: app.id, name: await userName(answer.access_token) || 'your TikTok account' });
  });

  const refreshed = (app, refresh) => oauth(app, 'token', { grant_type: 'refresh_token', refresh_token: refresh });

  /** A token that works for the next minutes. TikTok's last a few hours, and are renewed for as long as the login lasts. */
  async function tokenFor(project) {
    if (!accountOf(project)) throw new UserError('Log in to TikTok in this workspace first.', 401);
    if (savedFor(project).expires > Date.now() + 2 * 60000) return savedFor(project).token;
    if (!renewing.has(project)) renewing.set(project, renew(project).finally(() => renewing.delete(project)));
    await renewing.get(project);
    return savedFor(project).token;
  }
  async function renew(project) {
    const { refresh } = savedFor(project);
    try {
      const answer = await refreshed(appOf(project), refresh);
      if (savedFor(project)?.refresh === refresh) keep(project, answer);
    } catch (e) {
      if (!e.code) throw e; // TikTok couldn't be reached, so the login may still be fine
      logins.drop(project);
      logins.fail(project, EXPIRED);
    }
    if (!savedFor(project)) throw new UserError(EXPIRED, 401);
  }

  /** Forgets the login here first, whatever TikTok answers after that. */
  async function disconnect(project) {
    const app = appOf(project); // before anything else, because a deleted workspace's keys go right after this
    const account = logins.drop(project);
    // Taking the app off the account would also log out another project that uses the same one.
    if (!account || app.id !== account.clientKey || logins.some((a) => a.clientKey === account.clientKey && a.openId === account.openId)) return;
    try {
      const token = account.expires > Date.now() ? account.token : (await refreshed(app, account.refresh)).access_token;
      await oauth(app, 'revoke', { token });
    } catch { logins.fail(project, 'Logged out here, but TikTok didn’t confirm. You can also remove the app in TikTok, in your account’s security settings.'); }
  }

  function status(project) {
    const account = accountOf(project);
    return { ...logins.status(project), user: account?.name || null, canSend: Boolean(account?.scopes.includes('video.upload')) };
  }

  return { setApp, loginUrl, finishLogin, disconnect, status, tokenFor };
}
