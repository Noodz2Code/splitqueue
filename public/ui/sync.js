// Talking to the server, and showing what it answers.
import { platformsOf } from '../../core/plan.js';
import { PLATFORMS } from '../../core/platforms.js';
import { clearError, h, notice, toast } from './dom.js';
import { atHome, go, projectName, render, today, ui } from './state.js';

let snapshot = '';  // last rendered response, to skip needless redraws
let pending = null; // server state that arrived mid-drag or mid-click
let jobTimer;

let changes = 0; // counts requests that change something, as they start and as they finish
/** project: the one it's about, if this page shows more than that. */
export async function api(method, url, body, project = ui.project) {
  if (method === 'GET') return request(method, url, body, project);
  changes++;
  try { return await request(method, url, body, project); } finally { changes++; }
}
async function request(method, url, body, project) {
  const query = new URLSearchParams({ project, ...(project !== ui.project && { view: ui.project }) });
  let res;
  try {
    const text = body && JSON.stringify(body);
    // keepalive finishes sending a change when the page is closed right after it. Browsers allow that up to 64 kB.
    res = await fetch(`${url}?${query}`, { method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: text, keepalive: method !== 'GET' && (text?.length || 0) < 15000 });
  } catch {
    throw new Error("splitqueue isn't running. Start it again with npm start, and this page will reconnect.");
  }
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  return data;
}

export function apply(next) {
  clearError();
  // Redrawing would pull a dragged card, or a button that's halfway through a click, out from under the pointer.
  if (ui.drag?.active || ui.pointerDown) { pending = next; return; }
  pending = null;
  clearTimeout(jobTimer);
  if (next.jobs.some((j) => j.status === 'working') || ui.loginsBefore != null || ui.tiktokBefore != null) jobTimer = setTimeout(refresh, 1500); // follow a publish or a login closely
  const text = today() + JSON.stringify(next); // a new day moves Today and makes items overdue, even if nothing was changed
  if (text === snapshot) return;
  const before = ui.state;
  snapshot = text;
  ui.state = next;
  if (before) announceJobs(before.jobs);
  if (!ui.view && !atHome()) go(ui.state.media.some((m) => platformsOf(m).some((p) => m.sorted[p].date)) ? 'timeline' : 'library');
  else render();
}

export function applyPending() { if (pending && !ui.drag?.active && !ui.pointerDown) apply(pending); }

function announceJobs(before) {
  for (const job of ui.state.jobs) {
    const was = before.find((j) => j.id === job.id && j.platform === job.platform && j.project === job.project);
    const name = `${job.name}${job.project !== ui.project ? ` in ${projectName(job.project)}` : ''}`;
    if (job.status === 'working' || (was?.run === job.run && was.status !== 'working')) continue; // still busy, or said already
    const draft = job.platform === 'tiktok';
    if (job.status === 'done') toast(draft ? `${name} is in your TikTok inbox. Open it in the TikTok app to post it` : `${name} is published on ${PLATFORMS[job.platform]}`);
    else notice(`${name} wasn’t ${draft ? 'sent' : 'published'} to ${PLATFORMS[job.platform]}. ${job.error}`, false,
      h('button', { type: 'button', onclick: () => notice('') }, 'Dismiss'));
  }
}

export async function refresh() {
  const began = changes;
  try {
    const next = await api('GET', '/api/state');
    if (next.project !== ui.project) { location.replace('/'); return; } // this one has been deleted
    if (changes === began) apply(next); // otherwise it may be older than what the change brought back
    else setTimeout(refresh, 300);
  } catch (e) { notice(e.message); }
}
