// Logging in to TikTok. Each workspace has its own login. The other two are in accounts.js.
import { $, h, notice } from './dom.js';
import { projectName, ui } from './state.js';
import { api, apply, refresh } from './sync.js';

let changingApp = false;
function tiktokError(message) { $('tiktok-error').textContent = message || ''; $('tiktok-error').hidden = !message; }

export function renderTiktok() {
  const a = ui.state.tiktok;
  if (ui.tiktokBefore != null && a.finished !== ui.tiktokBefore) { // the private window is done, whether it worked or not
    ui.tiktokBefore = null;
    $('tiktok-by-hand').hidden = true;
    notice('');
    if (!$('tiktok').open) $('tiktok').showModal();
  }
  const mode = !a.app || changingApp ? 'app' : a.connected ? 'connected' : 'ready';
  $('tiktok-form').hidden = mode !== 'app';
  $('tiktok-ready').hidden = mode !== 'ready';
  $('tiktok-connected').hidden = mode !== 'connected';
  $('tiktok-redirect').textContent = a.redirect;
  $('tiktok-user').textContent = a.user || '';
  $('tiktok-title').textContent = `TikTok${ui.state.projects.length > 1 ? ` for ${projectName()}` : ''}`;
  $('tiktok-shared').textContent = a.others ? 'All your workspaces use this app. A different Client key logs out the others too.' : '';
  if ($('tiktok-by-hand').hidden) tiktokError(a.error || (a.connected && !a.canSend ? 'TikTok hasn’t given splitqueue permission to send videos. Log out, then log in and allow it.' : ''));
  const button = $('login-tiktok');
  button.classList.toggle('on', a.connected);
  button.title = a.connected ? `Sending videos to ${a.user} on TikTok` : 'Log in to TikTok';
  button.querySelector('span').textContent = a.connected ? a.user : 'Log in to TikTok';
}

async function call(what, body) {
  try { apply(await api('POST', `/api/tiktok/${what}`, body)); return true; } catch (e) { tiktokError(e.message); return false; }
}

async function openLogin() {
  $('tiktok-by-hand').hidden = true;
  tiktokError('');
  ui.tiktokBefore = ui.state.tiktok.finished;
  notice('Opening a private window…', true);
  try {
    await api('POST', '/api/tiktok/login', {});
    $('tiktok').close();
    notice('Log in to TikTok in the private window that just opened. This page updates when you’re done.', true,
      h('button', { type: 'button', onclick: () => { ui.tiktokBefore = null; notice(''); } }, 'Dismiss'));
  } catch (e) {
    notice('');
    openTiktok();
    tiktokError(e.message);
    $('tiktok-link').textContent = `${location.origin}/auth/tiktok/start?project=${ui.project}`;
    $('tiktok-by-hand').hidden = false;
  }
  refresh(); // starts watching for the login to finish
}

export function openTiktok() { changingApp = false; renderTiktok(); if (!$('tiktok').open) $('tiktok').showModal(); }

$('login-tiktok').addEventListener('click', () => {
  if (ui.state.tiktok.app && !ui.state.tiktok.connected) openLogin();
  else openTiktok(); // needs the app keys first, or is already logged in
});
$('tiktok-login').addEventListener('click', openLogin);
$('tiktok-close').addEventListener('click', () => $('tiktok').close());
$('tiktok').addEventListener('close', () => { $('tiktok-by-hand').hidden = true; });
$('tiktok-change').addEventListener('click', () => { changingApp = true; renderTiktok(); $('tiktok-key').focus(); });
$('tiktok-logout').addEventListener('click', () => call('disconnect', {}));
$('tiktok-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!await call('app', { clientKey: $('tiktok-key').value, clientSecret: $('tiktok-secret').value })) return;
  changingApp = false;
  e.target.reset();
  openLogin();
});
