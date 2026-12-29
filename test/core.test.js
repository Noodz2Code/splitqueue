// The rules on their own: no server, files or clock, so these run in milliseconds.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { combineSorted, swapGroups } from '../core/carousels.js';
import { addDays, isDay } from '../core/days.js';
import { cleanEntry, isLate, newProject, openPlan, projectName, setEntry } from '../core/plan.js';
import { carouselWarnings } from '../core/platforms.js';
import { publishCheck } from '../core/publishing.js';
import { dueReminder, newReminder, shouldRemind } from '../core/schedule.js';

const at = '2026-03-10T09:30:00.000Z';
const slides = (images, videos = 0) => [...Array(images).fill({ kind: 'image' }), ...Array(videos).fill({ kind: 'video' })];
const carousel = (platform, ...count) => ({ kind: 'carousel', missing: 0, slides: slides(...count), sorted: { [platform]: { date: null, posted: null } } });

test('opening what was saved: nothing, one plan from version 2, and projects', () => {
  const fresh = openPlan(null, 'id1');
  assert.deepEqual(fresh, { version: 3, projects: [newProject('id1', 'My workspace')], reminder: { time: '09:00', last: null } });
  const parts = { folders: [{ id: 'f', path: '/p' }], items: { '/p/a': { tiktok: { date: null, posted: at } } }, groups: [{ id: 'g' }], removed: { '/p/b': {} }, files: { '/p/a': { size: 1 } } };
  const reminder = { time: null, last: '2026-03-09' };
  assert.deepEqual(openPlan({ version: 2, ...parts, reminder }, 'id2'), { version: 3, projects: [{ id: 'id2', name: 'My workspace', captions: {}, ...parts }], reminder });
  assert.deepEqual(openPlan({ version: 2, folders: [], items: {} }, 'id3').projects, [newProject('id3', 'My workspace')], 'an early version 2');
  assert.equal(openPlan(fresh), fresh);
});

test('project names', () => {
  const projects = [newProject('a', 'Drove'), newProject('b', 'Shop')];
  assert.equal(projectName(projects, '  Cafe '), 'Cafe');
  assert.equal(projectName(projects, 'DROVE', 'a'), 'DROVE', 'renaming to itself is fine');
  assert.throws(() => projectName(projects, 'drove'), { message: 'You already have a workspace called drove.' });
  assert.throws(() => projectName(projects, '  '), { message: 'Give the workspace a name.' });
});

test('days', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2028-03-01', -1), '2028-02-29');
  assert.deepEqual(['2028-02-29', '2026-02-29', '2026-1-1', null].map(isDay), [true, false, false, false]);
});

test('late means dated before today and not posted', () => {
  const today = '2026-03-10';
  assert.equal(isLate({ date: '2026-03-09', posted: null }, today), true);
  assert.equal(isLate({ date: today, posted: null }, today), false);
  assert.equal(isLate({ date: '2026-03-09', posted: at }, today), false);
  assert.equal(isLate({ date: null, posted: null }, today), false);
});

test('carousel warnings at each limit', () => {
  const count = (platform, ...n) => carouselWarnings(carousel(platform, ...n), platform).length;
  assert.deepEqual([count('instagram', 20), count('instagram', 21)], [0, 1]);
  assert.deepEqual([count('facebook', 10), count('facebook', 11), count('facebook', 81)], [0, 1, 1]);
  assert.deepEqual([count('tiktok', 35), count('tiktok', 35, 1)], [0, 2]);
  const posted = carousel('instagram', 30);
  posted.sorted.instagram.posted = at;
  assert.deepEqual(carouselWarnings(posted, 'instagram'), []);
});

test('captions of each platform become one, and no draft is lost', () => {
  const entry = (caption, posted = null) => ({ date: null, posted, caption });
  const saved = { version: 3, projects: [{ id: 'p', name: 'P', folders: [], files: {},
    items: { '/same': { facebook: entry('Hi'), instagram: entry('Hi') }, '/two': { facebook: entry('One'), instagram: entry('Two') }, '/half': { facebook: entry('Out', at), instagram: entry('Draft') }, '/out': { facebook: entry('Out', at) }, '/none': { tiktok: { date: null, posted: null } } },
    removed: { '/off': { facebook: entry('Old') } }, groups: [{ id: 'g', name: 'G', files: ['/x', '/y'], sorted: { facebook: entry('Set') } }] }] };
  const [project] = openPlan(saved, 'x').projects;
  assert.deepEqual(project.captions, { '/same': 'Hi', '/two': 'One\n\nTwo', '/half': 'Draft', '/out': 'Out', '/off': 'Old' });
  assert.equal(project.groups[0].caption, 'Set');
  assert.ok(!JSON.stringify([project.items, project.removed, project.groups[0].sorted]).includes('caption'));
  const once = structuredClone(project);
  assert.deepEqual(openPlan(saved, 'x').projects[0], once, 'doing it again changes nothing');
});

test('switching off an empty entry leaves nothing behind', () => {
  const plan = newProject('p', 'P');
  setEntry(plan, { file: '/a' }, 'tiktok', cleanEntry({}, Date.now()));
  setEntry(plan, { file: '/a' }, 'tiktok', null);
  assert.deepEqual([plan.items, plan.removed], [{}, {}]);
});

test('combining items: the first date wins, and posted only counts if it was one post before', () => {
  const item = (date, posted) => ({ kind: 'image', sorted: { tiktok: { date, posted } } });
  assert.deepEqual(combineSorted([item(null, null), item('2026-03-12', at)]).tiktok, { date: '2026-03-12', posted: null });
  assert.equal(combineSorted([item('2026-03-12', at), item('2026-03-12', at)]).tiktok.posted, at);
});

test('a refused carousel change leaves the plan alone', () => {
  const plan = newProject('p', 'P');
  plan.groups = [{ id: 'g', name: 'G', files: ['/a', '/b'], sorted: {} }];
  const before = structuredClone(plan);
  assert.throws(() => swapGroups(plan, [], [{ id: 'h', files: ['/b', '/c'] }], Date.now()), { message: 'b is already in a carousel.' });
  assert.throws(() => swapGroups(plan, ['g'], [{ id: 'g', files: ['/a'] }], Date.now()), { message: 'A carousel needs at least two items.' });
  assert.deepEqual(plan, before);
});

test('when to remind', () => {
  const now = new Date(2026, 2, 10, 9, 30);
  assert.equal(shouldRemind({ time: '09:30', last: '2026-03-09' }, now), true);
  assert.equal(shouldRemind({ time: '09:31', last: null }, now), false);
  assert.equal(shouldRemind({ time: '09:00', last: '2026-03-10' }, now), false);
  assert.equal(shouldRemind({ time: null, last: null }, now), false);
  assert.deepEqual(newReminder('10:00', now), { time: '10:00', last: null });
  assert.deepEqual(newReminder('09:00', now), { time: '09:00', last: '2026-03-10' });
});

test('a long reminder is cut to six lines', () => {
  const items = Array.from({ length: 9 }, (_, i) => ({ name: `f${i}`, sorted: { tiktok: { date: '2026-03-09', posted: null } } }));
  const { title, lines } = dueReminder(items, '2026-03-10');
  assert.deepEqual([title, lines.length, lines[5]], ['9 overdue', 6, 'and 4 more']);
  assert.equal(dueReminder([], '2026-03-10'), null);
  assert.deepEqual(dueReminder([{ ...items[0], project: 'Drove' }], '2026-03-10').lines, ['Overdue: f0 (Drove: TikTok)']);
});

test('publishing: too many slides, a file that can’t be read, and publishing twice', () => {
  const account = { facebook: 'Page', instagram: 'me', missing: [] };
  const files = Array.from({ length: 21 }, (_, i) => ({ path: `/${i}`, name: `${i}.jpg`, kind: 'image' }));
  const item = { slides: files, missing: 0, sorted: { instagram: { link: 'https://www.instagram.com/p/1/' } } };
  const sizes = new Map(files.map((f) => [f.path, { width: 100, height: 100, duration: 0 }]));
  const { problems, notes } = publishCheck(item, 'instagram', account, sizes);
  assert.deepEqual(problems, ['Instagram allows 20 slides. Take out 1.']);
  assert.match(notes[0], /already published to Instagram/);
  sizes.set('/3', null);
  assert.ok(publishCheck(item, 'instagram', account, sizes).problems.includes('One of the images could not be read.'));
});
