// Logging in to Facebook and Instagram. Each workspace has its own login.
import { PLATFORMS } from '../../core/platforms.js';
import { $, h, notice } from './dom.js';
import { projectName, ui } from './state.js';
import { api, apply, refresh } from './sync.js';

let changingApp = false;
export function renderAccounts() {
  const a = ui.state.accounts;
  if (ui.loginsBefore != null && a.finished !== ui.loginsBefore) { // the private window is done, whether it worked or not
    ui.loginsBefore = null;
    $('login-by-hand').hidden = true;
    notice('');
    if (!$('accounts').open) $('accounts').showModal();
  }
  const mode = !a.app || changingApp ? 'app' : a.connected ? 'connected' : 'ready';
  $('app-form').hidden = mode !== 'app';
  $('accounts-ready').hidden = mode !== 'ready';
  $('accounts-connected').hidden = mode !== 'connected';
  $('redirect').textContent = a.redirect;
  // The header buttons log in, then show the account they're logged in to.
  for (const [platform, account] of [['facebook', a.facebook], ['instagram', a.instagram && `@${a.instagram}`]]) {
    const el = $(`login-${platform}`);
    el.classList.toggle('on', Boolean(account));
    el.title = account ? `Publishing to ${account} on ${PLATFORMS[platform]}` : '';
    el.querySelector('span').textContent = account || (a.connected ? `Finish ${PLATFORMS[platform]} setup` : `Log in to ${PLATFORMS[platform]}`);
  }
  if ($('login-by-hand').hidden) accountsError(a.error); // otherwise it says why the link is there
  const own = ui.state.projects.length > 1;
  $('accounts-title').textContent = `Facebook and Instagram${own ? ` for ${projectName()}` : ''}`;
  $('app-shared').textContent = a.others ? 'All your workspaces use this app. A different App ID logs out the others too.' : '';
  if (mode !== 'connected') return;
  const pages = h('select', { id: 'page-choice', onchange: (e) => accountCall('page', { id: e.target.value }) },
    !a.pageId && h('option', { value: '', selected: true, disabled: true }, 'Choose a Page'),
    a.pages.map((p) => h('option', { value: p.id, selected: p.id === a.pageId }, p.name)));
  const user = [h('dt', {}, 'Logged in as'), h('dd', {}, a.user)];
  $('accounts-list').replaceChildren(...user,
    h('dt', {}, 'Facebook Page'), h('dd', {}, a.pages.length > 1 || (a.pages.length && !a.pageId) ? pages : a.facebook || h('span', {},
      'No Page found. If yours belongs to a business portfolio, ', h('button', { type: 'button', class: 'link', 'data-login': 'business' }, 'log in with business access'), '.')),
    h('dt', {}, 'Instagram'), h('dd', {}, a.instagram ? `@${a.instagram}` : a.facebook ? `No Instagram business account is linked to ${a.facebook}. Link it in your Page’s settings, then log out and log in.` : 'Needs a Facebook Page first.'),
    ...(a.missing.length ? [h('dt', {}, 'Missing permissions'), h('dd', {}, `${a.missing.join(', ')}. Log out, then log in and allow everything, or publishing won’t work.`)] : []));
}
function accountsError(message) { $('accounts-error').textContent = message || ''; $('accounts-error').hidden = !message; }
async function accountCall(what, body) {
  try { apply(await api('POST', `/api/accounts/${what}`, body)); return true; } catch (e) { accountsError(e.message); return false; }
}
/** Opens Meta's login in a private window of the default browser. The page can't do that itself, so the server does. */
async function openLogin(business) {
  $('login-by-hand').hidden = true;
  accountsError('');
  ui.loginsBefore = ui.state.accounts.finished;
  notice('Opening a private window…', true);
  try {
    await api('POST', '/api/accounts/login', { business });
    $('accounts').close();
    notice('Log in to Facebook in the private window that just opened. This page updates when you’re done.', true,
      h('button', { type: 'button', onclick: () => { ui.loginsBefore = null; notice(''); } }, 'Dismiss'));
  } catch (e) {
    notice('');
    openAccounts();
    accountsError(e.message);
    $('login-link').textContent = `${location.origin}/auth/meta/start?project=${ui.project}${business ? '&business' : ''}`;
    $('login-by-hand').hidden = false;
  }
  refresh(); // starts watching for the login to finish
}
$('accounts').addEventListener('click', (e) => {
  const by = e.target.closest('[data-login]');
  if (by) openLogin(by.dataset.login === 'business');
});

function logIn() {
  if (ui.state.accounts.app && !ui.state.accounts.connected) openLogin();
  else openAccounts(); // needs the app keys first, or is already logged in
}
export function openAccounts() { changingApp = false; renderAccounts(); if (!$('accounts').open) $('accounts').showModal(); }

$('login-facebook').addEventListener('click', logIn);
$('login-instagram').addEventListener('click', logIn);
$('accounts-close').addEventListener('click', () => $('accounts').close());
$('accounts').addEventListener('close', () => { $('login-by-hand').hidden = true; });
$('change-app').addEventListener('click', () => { changingApp = true; renderAccounts(); $('app-id').focus(); });
$('copy-link').addEventListener('click', async () => {
  const link = $('login-link');
  getSelection().selectAllChildren(link); // so it can still be copied by hand if the browser refuses
  try { await navigator.clipboard.writeText(link.textContent); } catch { return; }
  $('copy-link').textContent = 'Copied';
  setTimeout(() => { $('copy-link').textContent = 'Copy link'; }, 2500);
});
$('disconnect').addEventListener('click', () => accountCall('disconnect', {}));
$('app-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!await accountCall('app', { appId: $('app-id').value, appSecret: $('app-secret').value })) return;
  changingApp = false;
  e.target.reset();
  openLogin();
});
