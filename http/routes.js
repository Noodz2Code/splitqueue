// Every address the app answers to. Each one reads the request, calls a service and sends the reply.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openPrivately, pickFolder } from '../adapters/desktop.js';
import { typeOf } from '../adapters/files.js';
import { isHeic } from '../adapters/media.js';
import { UserError } from '../core/errors.js';
import { readJson, redirect, sendFile, sendJson } from './respond.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const PAGES = { '/': 'index.html', '/login-done': 'login-done.html' };
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
const FOREVER = 'private, max-age=31536000, immutable';

/** The page's own files: public/, and core/ for the rules it shares with the server. Null for anything else. */
function pageFile(pathname) {
  const m = /^\/(?:(core|ui)\/)?([a-z-]+\.(?:js|css))$/.exec(pathname);
  const file = PAGES[pathname] ? path.join(ROOT, 'public', PAGES[pathname])
    : m && path.join(ROOT, m[1] === 'core' ? 'core' : path.join('public', m[1] || ''), m[2]);
  return file && fs.existsSync(file) ? file : null;
}

export function createHandler({ workspace, reminders, meta, tiktok, mediaCache, token }) {
  /**
   * Everything the page shows. Every change answers with this, so the page is up to date at once.
   * project in the address says which project a request is about. A page that shows more than that one, or none, adds view.
   */
  async function state({ searchParams }) {
    const project = workspace.viewOf(searchParams.get('view') || searchParams.get('project') || workspace.get().project.id);
    const { projects, folders, lost, media } = await workspace.scan(project);
    return { project, projects, folders, lost, reminder: reminders.status(), accounts: meta.status(project), tiktok: tiktok.status(project), jobs: workspace.jobs(), media };
  }

  async function sendMedia(req, res, id) {
    const item = await workspace.findMedia(id);
    if (isHeic(item)) return sendFile(req, res, await mediaCache.jpegOf(item), 'image/jpeg');
    return sendFile(req, res, item.path, typeOf(item.path));
  }

  async function sendThumbnail(req, res, id, { searchParams }) {
    const item = await workspace.findMedia(id);
    let thumb;
    try { thumb = await mediaCache.thumbnail(item, searchParams.has('large')); }
    catch (e) { if (item.kind !== 'image' || isHeic(item)) throw e; return sendFile(req, res, item.path, typeOf(item.path)); }
    // The page puts the file's modified time in the thumbnail address, so it can be cached for good.
    return sendFile(req, res, thumb, 'image/jpeg', FOREVER);
  }

  // Each of these gets the request's JSON, makes one change, and answers with the new state. These are for the whole app.
  const settings = {
    '/api/reminder': ({ time }) => reminders.setTime(time),
    '/api/reminder/test': () => reminders.sendTest(),
  };

  // These are for one project, and get that too.
  const changes = {
    '/api/accounts/app': (body, { project }) => meta.setApp(project.id, body),
    '/api/tiktok/app': (body, { project }) => tiktok.setApp(project.id, body),
    '/api/accounts/page': ({ id }, { project }) => meta.choosePage(project.id, id),
    '/api/accounts/disconnect': (body, { project }) => meta.disconnect(project.id),
    '/api/tiktok/disconnect': (body, { project }) => tiktok.disconnect(project.id),
    '/api/caption': (body, { planning }) => planning.changeCaption(body),
    '/api/folders': (body, { library }) => library.addFolder(body.path),
    '/api/forget': ({ key }, { planning }) => planning.forget(String(key)),
    '/api/groups': (body, { planning }) => planning.changeGroups(body),
    '/api/items': (body, { planning }) => planning.changeItems(body.changes),
    '/api/project': ({ name }, { project }) => workspace.rename(project.id, name),
    '/api/publish': (body, { publishing }) => publishing.start(body),
  };

  // These answer with something else.
  const others = {
    'GET /api/running': (req, res) => sendJson(res, 200, { token }),
    'GET /api/state': async (req, res, url) => sendJson(res, 200, await state(url)),
    'POST /api/projects': async (req, res) => sendJson(res, 200, workspace.add((await readJson(req)).name)),
    'POST /api/browse': async (req, res) => { await readJson(req); sendJson(res, 200, { path: await pickFolder() }); },
    'POST /api/publish/check': async (req, res, { searchParams }) => {
      const { id, platform } = await readJson(req);
      const { publishing } = workspace.get(searchParams.get('project'));
      sendJson(res, 200, await publishing.check(String(id), platform));
    },
    // Starts a login in a private window, because Facebook otherwise uses whichever account the browser is signed in to.
    'POST /api/accounts/login': async (req, res, { searchParams }) => {
      const { business } = await readJson(req);
      const { project } = workspace.get(searchParams.get('project'));
      await openPrivately(`http://${req.headers.host}/auth/meta/start?project=${project.id}${business ? '&business' : ''}`);
      sendJson(res, 200, {});
    },
    'POST /api/tiktok/login': async (req, res, { searchParams }) => {
      await readJson(req);
      const { project } = workspace.get(searchParams.get('project'));
      await openPrivately(`http://${req.headers.host}/auth/tiktok/start?project=${project.id}`);
      sendJson(res, 200, {});
    },
    'GET /auth/tiktok/start': (req, res, { searchParams }) => redirect(res, tiktok.loginUrl(workspace.get(searchParams.get('project')).project.id)),
    'GET /auth/tiktok/callback': async (req, res, { searchParams }) => redirect(res, await tiktok.finishLogin(searchParams) ? '/login-done' : '/login-done?failed'),
    'GET /auth/meta/start': (req, res, { searchParams }) => {
      const { project } = workspace.get(searchParams.get('project'));
      redirect(res, meta.loginUrl(project.id, searchParams.has('business')));
    },
    // Moving on also drops the code from the address bar.
    'GET /auth/meta/callback': async (req, res, { searchParams }) => redirect(res, await meta.finishLogin(searchParams) ? '/login-done' : '/login-done?failed'),
  };

  return async function handle(req, res) {
    const url = new URL(req.url, 'http://localhost');
    const method = req.method === 'HEAD' ? 'GET' : req.method;
    const route = `${method} ${url.pathname}`;

    if (Object.hasOwn(others, route)) return others[route](req, res, url);
    if (method === 'POST' && Object.hasOwn(settings, url.pathname)) {
      await settings[url.pathname](await readJson(req));
      return sendJson(res, 200, await state(url));
    }
    if (method === 'POST' && Object.hasOwn(changes, url.pathname)) {
      const project = workspace.get(url.searchParams.get('project'));
      await changes[url.pathname](await readJson(req), project);
      return sendJson(res, 200, await state(url));
    }
    const [, from, removed] = /^DELETE \/api\/(folders|projects)\/([0-9a-f]{16})$/.exec(route) || [];
    if (from === 'projects') { workspace.remove(removed); return sendJson(res, 200, {}); }
    if (from) {
      workspace.get(url.searchParams.get('project')).library.removeFolder(removed);
      return sendJson(res, 200, await state(url));
    }
    const [, what, id] = /^GET \/(media|thumb)\/(?:[0-9a-f]{16}:)?([0-9a-f]{16})$/.exec(route) || [];
    if (id) return (what === 'media' ? sendMedia : sendThumbnail)(req, res, id, url);
    const file = method === 'GET' && pageFile(url.pathname);
    if (file) return sendFile(req, res, file, TYPES[path.extname(file)]);
    throw new UserError('Not found.', 404);
  };
}
