// Opens what was saved, also by an older splitqueue. What a plan looks like now is explained in plan.js.
import { DEFAULT_TIME, newProject, setCaption } from './plan.js';

export const VERSION = 3;

/** Turns whatever was saved, or nothing, into everything the app keeps. firstId is for the project it makes if there are none. */
export function openPlan(saved, firstId) {
  if (saved?.version === VERSION) {
    saved.projects.forEach((project) => { shareCaptions(project); addTimes(project); });
    return saved;
  }
  const old = saved || {};
  const project = newProject(firstId, 'My workspace');
  if (saved && !saved.version) { // version 1 kept platforms per folder and only posted marks per file
    project.folders = old.folders.map(({ id, path }) => ({ id, path }));
    for (const [file, marks] of Object.entries(old.posted)) {
      project.items[file] = Object.fromEntries(Object.entries(marks).map(([p, at]) => [p, { date: at.slice(0, 10), posted: at }]));
    }
  } else { // version 2 was a single project
    for (const key of ['folders', 'items', 'groups', 'removed', 'files']) if (old[key]) project[key] = old[key];
    shareCaptions(project);
    addTimes(project);
  }
  return { version: VERSION, projects: [project], reminder: old.reminder || { time: '09:00', last: null } };
}

/**
 * Each platform used to have its own caption. Moves those to the one caption of their item. Different drafts are put
 * under each other, so nothing that was written is lost. What was already posted only counts if there's nothing else.
 */
function shareCaptions(project) {
  project.captions ||= {};
  const share = (caption, sorted = {}, removed = {}) => {
    const entries = [...Object.values(sorted), ...Object.values(removed)].filter((e) => e.caption);
    const drafts = entries.filter((e) => !e.posted);
    const found = (drafts.length || caption ? drafts : entries.slice(0, 1)).map((e) => e.caption);
    for (const e of entries) delete e.caption;
    return [...new Set([caption, ...found])].filter(Boolean).join('\n\n');
  };
  for (const file of new Set([...Object.keys(project.items), ...Object.keys(project.removed)])) {
    setCaption(project, { file }, share(project.captions[file], project.items[file], project.removed[file]));
  }
  for (const group of project.groups) setCaption(project, { group }, share(group.caption, group.sorted, group.removed));
}

/** Dates used to come without a time. What was already posted stays as it is. */
function addTimes(project) {
  const sorted = [...Object.values(project.items), ...Object.values(project.removed), ...project.groups.flatMap((g) => [g.sorted || {}, g.removed || {}])];
  for (const entry of sorted.flatMap(Object.values)) if (entry.date && !entry.posted) entry.time ||= DEFAULT_TIME;
}
