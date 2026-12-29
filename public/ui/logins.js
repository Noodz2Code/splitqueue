// The window for logging in to a service. Facebook's and TikTok's work the same, see accounts.js for what differs.
import { $, errorLine, h, notice } from './dom.js';
import { projectName, ui } from './state.js';
import { api, apply, refresh } from './sync.js';

/**
 * Runs the window with this id. The parts inside it are called `${id}-form`, `${id}-error` and so on.
 *   service    what the service is called
 *   title      what the window is about
 *   path       its place in the app's addresses, as { api, auth }
 *   keyNames   what the server calls the app's id and secret
 *   status()   what the server said about the login
 *   complaint  gives the error to show when there's no other, if any
 *   show       fills in what's different, each time the page is drawn. It gets the status and the part that shows
 *   help       opens the help for errors that the service only shows in the private window
 */
export function loginWindow({ id, service, title, path, keyNames, status, complaint, show, help }) {
  const part = (name) => $(`${id}-${name}`);
  const error = errorLine(`${id}-error`);
  let changingApp = false;

  function render() {
    const a = status();
    if (ui.logins.has(id) && a.finished !== ui.logins.get(id)) { // the private window is done, whether it worked or not
      ui.logins.delete(id);
      part('by-hand').hidden = true;
      notice('');
      if (!$(id).open) $(id).showModal();
    }
    const mode = !a.app || changingApp ? 'form' : a.connected ? 'connected' : 'ready';
    for (const name of ['form', 'connected', 'ready']) part(name).hidden = name !== mode;
    part('redirect').textContent = a.redirect;
    part('title').textContent = ui.state.projects.length > 1 ? `${title} for ${projectName()}` : title;
    if (part('by-hand').hidden) error(a.error || complaint?.(a)); // otherwise it says why the link is there
    show(a, mode);
  }

  function open() {
    changingApp = false;
    render();
    if (!$(id).open) $(id).showModal();
  }
  function changeApp() {
    changingApp = true;
    render();
    part('key').focus();
  }

  /** Changes something about the login. Resolves to whether it worked. */
  async function call(what, body) {
    try { apply(await api('POST', `/api/${path.api}/${what}`, body)); return true; } catch (e) { error(e.message); return false; }
  }

  /** Opens the service's login in a private window of the default browser. The page can't do that itself, so the server does. */
  async function logIn(business) {
    part('by-hand').hidden = true;
    error('');
    ui.logins.set(id, status().finished);
    notice('Opening a private window…', true);
    try {
      await api('POST', `/api/${path.api}/login`, { business });
      $(id).close();
      notice(`Log in to ${service} in the private window that just opened. This page updates when you’re done.`, true, waitingButtons());
    } catch (e) {
      notice('');
      open();
      error(e.message);
      part('link').textContent = `${location.origin}/auth/${path.auth}/start?project=${ui.project}${business ? '&business' : ''}`;
      part('by-hand').hidden = false;
    }
    refresh(); // starts watching for the login to finish
  }

  /** For while the login is open in the other window. If a service refuses the app itself, it never sends anyone back here. */
  function waitingButtons() {
    const act = (label, then) => h('button', { type: 'button', onclick: () => { ui.logins.delete(id); notice(''); then?.(); } }, label);
    const buttons = document.createDocumentFragment();
    buttons.append(help ? act('It shows an error', () => { open(); help(); }) : '', ' ', act('Use a different app', () => { open(); changeApp(); }), ' ', act('Dismiss'));
    return buttons;
  }

  $(id).addEventListener('click', (e) => {
    const button = e.target.closest('[data-login]');
    if (button) logIn(button.dataset.login === 'business');
  });
  $(id).addEventListener('close', () => { changingApp = false; part('by-hand').hidden = true; });
  part('close').addEventListener('click', () => $(id).close());
  part('change').addEventListener('click', changeApp);
  part('logout').addEventListener('click', () => call('disconnect', {}));
  part('form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const [key, secret] = keyNames;
    if (!await call('app', { [key]: part('key').value, [secret]: part('secret').value })) return;
    changingApp = false;
    e.target.reset();
    logIn();
  });

  return {
    render, open, changeApp, call,
    /** For the buttons that log in, or show the login once there is one. */
    start: () => { if (status().app && !status().connected) logIn(); else open(); }, // without app keys, it asks for those first
  };
}
