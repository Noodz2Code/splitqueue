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

export function createHandler({ projects, reminders, meta, tiktok, mediaCache, token }) {
  /**
   * Everything the page shows. Every change answers with this, so the page is up to date at once.
   * project in the address says which project a request is about. A page that shows more than that one, or none, adds view.
   */
  async function state({ searchParams }) {
    const project = projects.viewOf(searchParams.get('view') || searchParams.get('project') || projects.get().project.id);
    const { projects: summaries, folders, lost, media } = await projects.scan(project);
    return {
      project, projects: summaries, folders, lost, media, reminder: reminders.status(), jobs: projects.jobs(),
      accounts: meta.status(project), tiktok: tiktok.status(project), video: projects.find(project)?.videos.status() || null,
    };
  }

  async function sendMedia(req, res, id) {
    const item = await projects.findMedia(id);
    if (isHeic(item)) return sendFile(req, res, await mediaCache.jpegOf(item), 'image/jpeg');
    return sendFile(req, res, item.path, typeOf(item.path));
  }

  async function sendThumbnail(req, res, id, { searchParams }) {
    const item = await projects.findMedia(id);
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
    '/api/project': ({ name }, { project }) => projects.rename(project.id, name),
    '/api/publish': (body, { publishing }) => publishing.start(body),
    '/api/schedule': (body, { publishing }) => publishing.schedule(body),
    '/api/video': (body, { videos }) => videos.start(body),
    '/api/video/cancel': (body, { videos }) => videos.cancel(),
  };

  /** The addresses for logging in to a service. Its name is in /api/ first, and in /auth/ second. */
  function loginRoutes(api, auth, service) {
    const idOf = (searchParams) => projects.get(searchParams.get('project')).project.id;
    return {
      // Opens a private window, because the service otherwise uses whichever account the browser is signed in to.
      [`POST /api/${api}/login`]: async (req, res, { searchParams }) => {
        const { business } = await readJson(req);
        await openPrivately(`http://${req.headers.host}/auth/${auth}/start?project=${idOf(searchParams)}${business ? '&business' : ''}`);
        sendJson(res, 200, {});
      },
      [`GET /auth/${auth}/start`]: (req, res, { searchParams }) => redirect(res, service.loginUrl(idOf(searchParams), searchParams.has('business'))),
      // Moving on also drops the code from the address bar.
      [`GET /auth/${auth}/callback`]: async (req, res, { searchParams }) => (
        redirect(res, await service.finishLogin(searchParams) ? '/login-done' : '/login-done?failed')),
    };
  }

  // These answer with something else.
  const others = {
    'GET /api/running': (req, res) => sendJson(res, 200, { token }),
    'GET /api/state': async (req, res, url) => sendJson(res, 200, await state(url)),
    'POST /api/projects': async (req, res) => sendJson(res, 200, projects.add((await readJson(req)).name)),
    'POST /api/browse': async (req, res) => { await readJson(req); sendJson(res, 200, { path: await pickFolder() }); },
    'POST /api/publish/check': async (req, res, { searchParams }) => {
      const { id, platform } = await readJson(req);
      const { publishing } = projects.get(searchParams.get('project'));
      sendJson(res, 200, await publishing.check(String(id), platform));
    },
    'GET /api/video': (req, res, { searchParams }) => sendJson(res, 200, projects.get(searchParams.get('project')).videos.progress()),
    ...loginRoutes('accounts', 'meta', meta),
    ...loginRoutes('tiktok', 'tiktok', tiktok),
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
      const project = projects.get(url.searchParams.get('project'));
      await changes[url.pathname](await readJson(req), project);
      return sendJson(res, 200, await state(url));
    }
    const [, from, removed] = /^DELETE \/api\/(folders|projects)\/([0-9a-f]{16})$/.exec(route) || [];
    if (from === 'projects') { projects.remove(removed); return sendJson(res, 200, {}); }
    if (from) {
      projects.get(url.searchParams.get('project')).library.removeFolder(removed);
      return sendJson(res, 200, await state(url));
    }
    const [, what, id] = /^GET \/(media|thumb)\/(?:[0-9a-f]{16}:)?([0-9a-f]{16})$/.exec(route) || [];
    if (id) return (what === 'media' ? sendMedia : sendThumbnail)(req, res, id, url);
    const file = method === 'GET' && pageFile(url.pathname);
    if (file) return sendFile(req, res, file, TYPES[path.extname(file)]);
    throw new UserError('Not found.', 404);
  };
}
