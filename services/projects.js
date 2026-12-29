// All the projects. Each has its own folders, plan, logins and app keys, and its own library, planning and publishing.
import crypto from 'node:crypto';
import { dayKey } from '../core/days.js';
import { UserError } from '../core/errors.js';
import { ALL, HOME, isLate, newProject, openPosts, plannedFiles, platformsOf, projectName } from '../core/plan.js';
import { createLibrary, newestFirst } from './library.js';
import { createPlanning } from './planning.js';
import { createPublishing } from './publishing.js';
import { createVideos } from './videos.js';

const UPCOMING = 6; // posts of each project that the start page can show

export function createProjects({ store: { plan: saved, save, backup }, mediaCache, videoMaker, publishers, env }) {
  const opened = new Map(); // project id -> { project, library, planning, publishing, videos }
  function open(project) {
    if (!opened.has(project.id)) {
      const store = { plan: project, save };
      const library = createLibrary(store);
      const publishing = createPublishing({ store, library, mediaCache, publishers });
      const videos = createVideos({ store, library, mediaCache, videoMaker, isPlanned });
      opened.set(project.id, { project, library, publishing, videos, planning: createPlanning({ store, library, publishing }) });
    }
    return opened.get(project.id);
  }
  const isPlanned = (file) => saved.projects.some((p) => plannedFiles(p).has(file));
  const all = () => saved.projects.map(open);
  const find = (id) => all().find((p) => p.project.id === id);

  /** A project by its id, or the first one when no id is given. */
  function get(id) {
    const found = id ? find(id) : all()[0];
    if (!found) throw new UserError('That workspace was deleted.', 404);
    return found;
  }

  /** Reads the folders of every project. Resolves to [{ project, folders, lost, media }]. */
  const scanAll = () => Promise.all(all().map(async ({ project, library }) => ({ project, ...await library.scan() })));

  /** What a page that asks for this can show: a project's id, ALL or HOME. A project that's been deleted leads to HOME. */
  const viewOf = (id) => ((id === ALL ? saved.projects.length > 1 : find(id)) ? id : HOME);

  function summary({ project, folders, media }, today) {
    const posts = openPosts(media);
    const cover = (m) => { const { id, mtime } = m.slides?.[0] || m; return { id, mtime }; };
    const facebook = publishers.facebook.status(project.id);
    const tiktok = publishers.tiktok.status(project.id);
    return {
      id: project.id, name: project.name, folders: folders.length, items: media.length,
      sorted: media.filter((m) => m.kind !== 'carousel' && platformsOf(m).length).length,
      carousels: media.filter((m) => m.kind === 'carousel').length,
      account: facebook.facebook, tiktok: tiktok.user, keys: Boolean(facebook.app || tiktok.app),
      planned: media.some((m) => platformsOf(m).some((p) => m.sorted[p].date)),
      late: posts.filter((e) => isLate(e, today)).reduce((n, e) => n + e.platforms.length, 0),
      next: posts.find((e) => e.date >= today && !e.failed)?.date || null,
      upcoming: posts.slice(0, UPCOMING).map(({ item, date, time, failed, platforms }) => ({ id: item.id, name: item.name, date, time, failed, platforms, cover: cover(item) })),
      covers: media.slice(0, 4).map(cover),
    };
  }

  /** What's in one project, in ALL of them together, or in none for HOME. It always has a summary of each project. */
  async function scan(view) {
    const today = dayKey(new Date());
    const scans = await scanAll();
    const shown = scans.filter((s) => view === ALL || s.project.id === view);
    // Two projects can have the same file, so together their items need ids that say which project they're in.
    const media = view === ALL ? shown.flatMap((s) => s.media.map((m) => ({ ...m, id: `${s.project.id}:${m.id}` }))).sort(newestFirst)
      : shown.flatMap((s) => s.media);
    for (const m of media) m.ratio = mediaCache.ratio(m.slides?.[0] || m);
    return { projects: scans.map((s) => summary(s, today)), folders: shown.flatMap((s) => s.folders), lost: shown.flatMap((s) => s.lost), media };
  }

  /** One file by its id, whichever project it's in. */
  async function findMedia(id) {
    let missing;
    for (const { library } of all().sort((a, b) => b.library.has(id) - a.library.has(id))) {
      try { return await library.findMedia(id); } catch (e) { if (e.status !== 404) throw e; missing = e; }
    }
    throw missing;
  }

  function add(name) {
    const project = newProject(crypto.randomBytes(8).toString('hex'), projectName(saved.projects, name));
    env.create(project);
    saved.projects.push(project);
    save();
    return { id: project.id };
  }

  function rename(id, name) {
    const { project } = get(id);
    project.name = projectName(saved.projects, name, id);
    save();
    env.rename(project);
  }

  /** Deletes a project, its plan, its logins and its app keys. The files in its folders aren't touched. */
  function remove(id) {
    if (get(id).publishing.isBusy()) throw new UserError('Something in this workspace is being published. Wait until that’s finished.');
    if (saved.projects.length === 1) throw new UserError('This is your only workspace, so it can’t be deleted.');
    get(id).videos.cancel();
    backup(true); // so the plan can still be brought back
    saved.projects = saved.projects.filter((p) => p.id !== id);
    opened.delete(id);
    save();
    // No need to wait for an answer: the logins are already gone from here.
    for (const publisher of new Set(Object.values(publishers))) publisher.disconnect(id);
    env.remove(id);
  }

  return { all, find, get, viewOf, scan, scanAll, findMedia, add, rename, remove, jobs: () => all().flatMap((p) => p.publishing.jobs()) };
}
