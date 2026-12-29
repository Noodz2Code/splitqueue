// Logging in to Facebook, which also covers the Instagram account linked to the chosen Page.
import { UserError } from '../../core/errors.js';
import { createLogins } from '../logins.js';
import { DIALOG, get, remove } from './api.js';

const SCOPES = ['pages_show_list', 'pages_read_engagement', 'pages_manage_posts', 'instagram_basic', 'instagram_content_publish'];

// The first project keeps the one login there used to be, and so does any that chose a Page for itself.
// The others start logged out, so nothing can go to a Page that wasn't meant for them.
function spread({ appId, appSecret, pageId, ...login }, projects) {
  if (!login.token) return {};
  return Object.fromEntries(projects.filter((p, i) => !i || p.pageId).map((p) => [p.id, { ...login, pageId: p.pageId || pageId }]));
}

/** An account is { appId, user, token, expires, pages: [{ id, name, token, instagram }], pageId, missing }. */
export function createMetaLogin(shared) {
  const logins = createLogins(shared, {
    name: 'Meta', file: 'accounts.json', callback: '/auth/meta/callback', envKeys: ['META_APP_ID', 'META_APP_SECRET'], savedAs: ['appId', 'appSecret'],
    again: 'Log in again.', keysNeeded: 'Add this workspace’s App ID and App Secret first.', spread,
  });
  const { accountOf } = logins;

  function setApp(project, { appId, appSecret }) {
    const id = String(appId || '').trim();
    const secret = String(appSecret || '').trim();
    if (!/^\d{5,25}$/.test(id)) throw new UserError('The App ID is a number, shown at the top of your app’s dashboard.');
    if (!/^[0-9a-f]{32}$/i.test(secret)) throw new UserError('The App Secret is 32 letters and numbers. Copy it from App settings > Basic.');
    logins.setApp(project, { id, secret });
  }

  /** The facebook.com address to sign in at for a project. withBusiness also asks for Pages held in a business portfolio. */
  function loginUrl(project, withBusiness) {
    const { app, state } = logins.start(project);
    return `${DIALOG}?${new URLSearchParams({
      client_id: app.id, redirect_uri: logins.redirect, state, response_type: 'code', auth_type: 'rerequest',
      scope: [...SCOPES, ...(withBusiness ? ['business_management'] : [])].join(','),
    })}`;
  }

  const finishLogin = (query) => logins.finish(query, async ({ project, app }, code) => {
    const keys = { client_id: app.id, client_secret: app.secret };
    const short = await get('oauth/access_token', { ...keys, redirect_uri: logins.redirect, code });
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
    const before = logins.savedFor(project)?.pageId;
    logins.keep(project, {
      appId: app.id, user: { id: user.id, name: user.name }, token: access_token,
      expires: long.expires_in ? Date.now() + long.expires_in * 1000 : null, pages,
      pageId: (pages.find((p) => p.id === before) || pages.find((p) => p.instagram) || pages[0])?.id || null,
      missing: SCOPES.filter((s) => !ok.has(s)),
    });
  });

  /** Chooses the Facebook Page, and the Instagram account linked to it, that a project publishes to. */
  function choosePage(project, id) {
    const account = accountOf(project);
    if (!account?.pages.some((p) => p.id === id)) throw new UserError('That Page is not connected.');
    logins.keep(project, { ...account, pageId: id });
  }

  /** Forgets the login here first, whatever Meta answers after that. */
  async function disconnect(project) {
    const { appId, user, token } = logins.drop(project) || {};
    // Meta takes the app off the whole Facebook account, which would log out any other project using the same one.
    if (!token || logins.some((a) => a.appId === appId && a.user.id === user.id)) return;
    try { await remove(`${user.id}/permissions`, { access_token: token }); }
    catch { logins.fail(project, 'Logged out here, but Meta didn’t confirm. You can also remove the app in Facebook under Settings > Business integrations or Apps and websites.'); }
  }

  function pageOf(project) {
    const account = accountOf(project);
    return account?.pages.find((p) => p.id === account.pageId);
  }

  function status(project) {
    const { user, pages = [], missing = [] } = accountOf(project) || {};
    const page = pageOf(project);
    return {
      ...logins.status(project), user: user?.name || null, pages: pages.map(({ id, name }) => ({ id, name })), pageId: page?.id || null,
      facebook: page?.name || null, instagram: page?.instagram?.username || null, missing,
    };
  }

  return { setApp, loginUrl, finishLogin, choosePage, disconnect, status, pageOf };
}
