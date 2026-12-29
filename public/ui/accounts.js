// The logins of a workspace: Facebook, which Instagram goes through too, and TikTok.
import { isDraft, PLATFORMS } from '../../core/platforms.js';
import { $, h } from './dom.js';
import { loginWindow } from './logins.js';
import { ui } from './state.js';

const meta = loginWindow({
  id: 'meta', service: 'Facebook', title: 'Facebook and Instagram', path: { api: 'accounts', auth: 'meta' }, keyNames: ['appId', 'appSecret'],
  status: () => ui.state.accounts,
  show: showMeta,
  /** Facebook doesn't send anyone back here after an error of its own, so this is about what the private window says. */
  help() {
    $('login-help').open = true;
    $('login-help').querySelector('summary').focus();
  },
});
const tiktok = loginWindow({
  id: 'tiktok', service: 'TikTok', title: 'TikTok', path: { api: 'tiktok', auth: 'tiktok' }, keyNames: ['clientKey', 'clientSecret'],
  status: () => ui.state.tiktok,
  complaint: (a) => a.connected && !a.canSend && 'TikTok hasn’t given splitqueue permission to send videos. Log out, then log in and allow it.',
  show: showTiktok,
});

export function renderAccounts() {
  meta.render();
  tiktok.render();
}
const windowOf = (platform) => (isDraft(platform) ? tiktok : meta);
export const isLoggedIn = (platform) => (isDraft(platform) ? ui.state.tiktok : ui.state.accounts).connected;
export const openAccount = (platform) => windowOf(platform).open();

/** A button in the header. It logs in, then shows the account it's logged in to. */
function headerButton(platform, account, { title, label = `Log in to ${PLATFORMS[platform]}` }) {
  const button = $(`login-${platform}`);
  button.classList.toggle('on', Boolean(account));
  button.title = account ? title : `Log in to ${PLATFORMS[platform]}`;
  button.querySelector('span').textContent = account || label;
}
for (const platform of Object.keys(PLATFORMS)) $(`login-${platform}`).addEventListener('click', () => windowOf(platform).start());
$('show-steps').addEventListener('click', meta.changeApp);

function showTiktok(a) {
  $('tiktok-user').textContent = a.user || '';
  headerButton('tiktok', a.user, { title: `Sending videos to ${a.user} on TikTok` });
}

function showMeta(a, mode) {
  for (const [platform, account] of [['facebook', a.facebook], ['instagram', a.instagram && `@${a.instagram}`]]) {
    headerButton(platform, account, { title: `Publishing to ${account} on ${PLATFORMS[platform]}`, ...(a.connected && { label: `Finish ${PLATFORMS[platform]} setup` }) });
  }
  $('login-help').hidden = mode === 'connected' || !a.app; // before there's an app, Facebook can't refuse it
  if (mode !== 'connected') return;
  const lines = [['Logged in as', a.user], ['Facebook Page', pagePart(a)], ['Instagram', instagramPart(a)]];
  if (a.missing.length) lines.push(['Missing permissions', `${a.missing.join(', ')}. Log out, then log in and allow everything, or publishing won’t work.`]);
  $('accounts-list').replaceChildren(...lines.flatMap(([term, text]) => [h('dt', {}, term), h('dd', {}, text)]));
}

/** The connected Page, or a choice if there's more than one. */
function pagePart(a) {
  if (a.pages.length > 1 || (a.pages.length && !a.pageId)) {
    return h('select', { id: 'page-choice', onchange: (e) => meta.call('page', { id: e.target.value }) },
      !a.pageId && h('option', { value: '', selected: true, disabled: true }, 'Choose a Page'),
      a.pages.map((p) => h('option', { value: p.id, selected: p.id === a.pageId }, p.name)));
  }
  return a.facebook || h('span', {}, 'No Page found. If yours belongs to a business portfolio, ',
    h('button', { type: 'button', class: 'link', 'data-login': 'business' }, 'log in with business access'), '.');
}

function instagramPart(a) {
  if (a.instagram) return `@${a.instagram}`;
  if (!a.facebook) return 'Needs a Facebook Page first.';
  return `No Instagram business account is linked to ${a.facebook}. Link it in your Page’s settings, then log out and log in.`;
}
