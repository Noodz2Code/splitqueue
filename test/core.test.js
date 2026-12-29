// The rules on their own: no server, files or clock, so these run in milliseconds.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { combineSorted, handDown, swapGroups, undoHandDown } from '../core/carousels.js';
import { addDays, isDay, isTime, momentOf } from '../core/days.js';
import { cleanEntry, isDue, isLate, newProject, openPosts, projectName, setEntry } from '../core/plan.js';
import { carouselWarnings } from '../core/platforms.js';
import { check, filesToMeasure } from '../core/publishing.js';
import { dueReminder, failedReminder, newReminder, scheduledWork, shouldRemind } from '../core/schedule.js';
import { byPlatformAndDay, datedPosts, daysAround, latePosts, waitingItems } from '../core/timeline.js';
import { openPlan } from '../core/upgrade.js';
import { fitted, lengthName, numbered, totalSeconds, videoFolder, videoName, videoProblems } from '../core/video.js';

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
  const { problems, notes } = check(item, 'instagram', account, sizes);
  assert.deepEqual(problems, ['Instagram allows 20 slides. Take out 1.']);
  assert.match(notes[0], /already published to Instagram/);
  sizes.set('/3', null);
  assert.ok(check(item, 'instagram', account, sizes).problems.includes('One of the images could not be read.'));
});

test('drafts: what TikTok takes, and which files have to be measured for each platform', () => {
  const account = { connected: true, canSend: true, user: 'me' };
  const video = { path: '/v.mp4', name: 'v.mp4', kind: 'video', size: 1e6, sorted: { tiktok: {} } };
  const photo = { path: '/a.jpg', name: 'a.jpg', kind: 'image', size: 1e6, sorted: { tiktok: {} } };
  const problems = (item, size, who = account) => check(item, 'tiktok', who, new Map([[item.path, size]])).problems;
  assert.deepEqual(problems(video, { width: 1080, height: 1920, duration: 30 }), []);
  assert.deepEqual(problems(video, null), ['This video could not be read.']);
  assert.match(problems(video, { width: 1080, height: 1920, duration: 601 })[0], /up to 10 minutes/);
  assert.match(problems(photo)[0], /only takes videos/);
  assert.match(problems(video, { width: 1080, height: 1920, duration: 30 }, { connected: false })[0], /Log in to TikTok/);
  const measured = (item) => ['instagram', 'tiktok', 'facebook'].map((p) => filesToMeasure(item, p).map((f) => f.name).join());
  assert.deepEqual(measured(video), ['v.mp4', 'v.mp4', '']);
  assert.deepEqual(measured({ slides: [photo, video] }), ['a.jpg,v.mp4', '', '']);
});

test('the timeline: every date is a post, and the days reach all of them', () => {
  const on = (date, posted = null) => ({ date, posted });
  const items = [
    { name: 'a', sorted: { tiktok: on('2026-03-09'), facebook: on('2026-03-12') } },
    { name: 'b', sorted: { tiktok: on('2026-03-09', at), instagram: on(null) } },
    { name: 'c', sorted: { facebook: on('2026-03-01') } },
    { name: 'd', sorted: {} },
  ];
  const says = ({ item, platform, date }) => `${item.name} ${platform} ${date}`;
  const posts = datedPosts(items);
  assert.deepEqual(posts.map(says), ['a tiktok 2026-03-09', 'a facebook 2026-03-12', 'b tiktok 2026-03-09', 'c facebook 2026-03-01']);
  assert.deepEqual(latePosts(posts, '2026-03-10').map(says), ['c facebook 2026-03-01', 'a tiktok 2026-03-09'], 'longest ago first, without what was posted');
  assert.deepEqual(waitingItems(items).map((m) => m.name), ['b']);
  assert.deepEqual(byPlatformAndDay(posts).get('tiktok 2026-03-09').map((m) => m.name), ['a', 'b']);
  const span = (list, today) => { const days = daysAround(list, today, { before: 2, after: 3, room: 1 }); return [days[0], days.at(-1), days.length]; };
  assert.deepEqual(span([], '2026-03-10'), ['2026-03-08', '2026-03-13', 6]);
  assert.deepEqual(span(posts, '2026-03-10'), ['2026-03-01', '2026-03-13', 13]);
  assert.deepEqual(span(posts, '2026-03-04'), ['2026-03-01', '2026-03-13', 13]);
  assert.deepEqual(['2026-03-09', '2026-03-10', '2026-03-11'].map((day) => isDue(on(day), '2026-03-10')), [true, true, false]);
  assert.equal(isDue(on('2026-03-09', at), '2026-03-10'), false);
});

// ---------- times and scheduled posts

const noon = new Date(2026, 2, 10, 12, 0).getTime();
const planned = (date, time, more) => ({ date, time, posted: null, ...more });

test('a time comes with every date, also one that was saved without', () => {
  assert.deepEqual(['00:00', '23:59', '24:00', '9:00', null].map(isTime), [true, true, false, false, false]);
  assert.equal(momentOf('2026-03-10', '12:00'), noon);
  assert.equal(cleanEntry({ date: '2026-03-12' }, noon).time, '18:00');
  assert.equal(cleanEntry({ date: '2026-03-12', time: '07:30' }, noon).time, '07:30');
  assert.equal('time' in cleanEntry({ date: null, time: '07:30' }, noon), false);
  assert.equal('time' in cleanEntry({ date: '2026-03-09', posted: at }, noon), false, 'what was posted without a time stays that way');
  assert.throws(() => cleanEntry({ date: '2026-03-12', time: '25:00' }, noon), { message: 'That is not a valid time.' });

  const entries = { tiktok: { date: '2026-03-12', posted: null }, facebook: { date: '2026-03-09', posted: at }, instagram: { date: null, posted: null } };
  const project = { ...newProject('a', 'A'), items: { '/a': entries }, groups: [{ id: 'g', files: [], sorted: structuredClone(entries) }], removed: { '/b': structuredClone(entries) } };
  const [{ items, groups, removed }] = openPlan({ version: 3, projects: [project], reminder: {} }).projects;
  for (const sorted of [items['/a'], groups[0].sorted, removed['/b']]) assert.deepEqual([sorted.tiktok.time, sorted.facebook.time, sorted.instagram.time], ['18:00', undefined, undefined]);
});

test('a post is only scheduled while its time is still to come and it isn’t posted', () => {
  const scheduled = (entry) => cleanEntry({ ...entry, scheduled: true }, noon).scheduled;
  assert.equal(scheduled(planned('2026-03-10', '12:01')), true);
  assert.equal(scheduled(planned('2026-03-10', '12:00')), undefined);
  assert.equal(scheduled(planned('2026-03-09', '18:00')), undefined);
  assert.equal(scheduled(planned(null)), undefined);
  assert.equal(scheduled({ ...planned('2026-03-12', '18:00'), posted: at }), undefined);
  assert.equal(cleanEntry({ ...planned('2026-03-12', '18:00'), sending: true }, noon).sending, undefined, 'only the server says that');
});

test('switching a platform off and on, and a late Undo, never schedule anything', () => {
  const plan = newProject('p', 'P');
  const waiting = planned('2026-03-12', '18:00', { scheduled: true });
  setEntry(plan, { file: '/a' }, 'facebook', { ...waiting });
  setEntry(plan, { file: '/a' }, 'facebook', null);
  setEntry(plan, { file: '/a' }, 'facebook', { date: null, posted: null }, true);
  assert.deepEqual(plan.items['/a'].facebook, planned('2026-03-12', '18:00'));
  setEntry(plan, { file: '/a' }, 'facebook', { ...waiting });
  assert.equal(plan.items['/a'].facebook.scheduled, true, 'undoing Cancel schedule');
  for (const since of [{ posted: at, link: 'https://www.facebook.com/1' }, { sent: at }, { failed: 'No' }]) {
    plan.items['/a'].facebook = { ...planned('2026-03-12', '18:00'), ...since };
    setEntry(plan, { file: '/a' }, 'facebook', { ...waiting });
    assert.equal(plan.items['/a'].facebook.scheduled, undefined, Object.keys(since).join());
  }
});

test('carousels: grouping and ungrouping scheduled items leaves nothing scheduled, and undo brings it back', () => {
  const waiting = planned('2026-03-12', '18:00', { scheduled: true });
  assert.deepEqual(combineSorted([{ kind: 'image', sorted: { facebook: waiting } }, { kind: 'image', sorted: {} }]).facebook, planned('2026-03-12', '18:00'));
  assert.deepEqual(combineSorted([{ kind: 'carousel', sorted: { facebook: waiting } }, { kind: 'image', sorted: {} }]).facebook, planned('2026-03-12', '18:00'));
  const plan = newProject('p', 'P');
  plan.items['/a'] = { tiktok: { ...waiting } };
  const group = { id: 'g', files: ['/a', '/b'], sorted: { facebook: { ...waiting } } };
  const before = structuredClone(plan.items);
  const old = handDown(plan, group, group.files);
  assert.deepEqual(Object.values(plan.items).flatMap(Object.values).map((e) => [e.date, e.scheduled]), Array(3).fill(['2026-03-12', undefined]));
  undoHandDown(plan, group, old, (file) => file);
  assert.deepEqual(plan.items, before);
});

test('what the schedule has to do now', () => {
  const plan = newProject('p', 'P');
  const one = (time, more = { scheduled: true }) => ({ facebook: planned('2026-03-10', time, more) });
  plan.items = {
    '/later': one('12:01'), '/now': one('12:00'), '/old': one('11:58'), '/cut': one('11:58', { sending: true }), '/busy': one('11:58', { sending: true }),
    '/plan': one('11:58', {}), '/hidden': one('12:00'),
  };
  plan.groups = [{ id: 'g', name: 'Set', files: ['/hidden', '/x'], sorted: { instagram: planned('2026-03-10', '12:00', { scheduled: true }) } }];
  const work = (now) => scheduledWork(plan, now, ({ file }) => file === '/busy').map((w) => `${w.file || w.group.id} ${w.platform} ${w.state}`);
  assert.deepEqual(work(noon), ['/now facebook due', '/old facebook missed', '/cut facebook interrupted', 'g instagram due']);
  assert.ok(work(noon + 59999).includes('/now facebook due'), 'up to a minute is on time');
  assert.ok(work(noon + 60000).includes('/now facebook missed'));
});

test('a failed post is overdue on any day, and has its own place among what’s next', () => {
  const failed = planned('2026-03-20', '18:00', { failed: 'No' });
  assert.equal(isLate(failed, '2026-03-10'), true);
  assert.equal(isLate({ ...failed, posted: at }, '2026-03-10'), false);
  const item = { id: 'a', name: 'a', sorted: { facebook: failed, instagram: planned('2026-03-20', '18:00'), tiktok: planned('2026-03-20', '09:00') } };
  assert.deepEqual(openPosts([item]).map((p) => [p.time, p.failed, p.platforms.join()]), [['09:00', false, 'tiktok'], ['18:00', false, 'instagram'], ['18:00', true, 'facebook']]);
  assert.deepEqual(dueReminder([{ name: 'a', sorted: { facebook: { ...failed, date: '2026-03-10' } } }], '2026-03-10').lines, ['Overdue: a (Facebook)'], 'said once');
  assert.deepEqual(byPlatformAndDay(datedPosts([{ name: 'late', sorted: { tiktok: planned('2026-03-20', '18:00') } }, { name: 'early', sorted: { tiktok: planned('2026-03-20', '09:00') } }])).get('tiktok 2026-03-20').map((m) => m.name), ['early', 'late']);
  const say = failedReminder([{ name: 'a.jpg', platform: 'facebook', reason: 'No.' }]);
  assert.deepEqual(say, { title: 'A post didn’t go out as planned', lines: ['a.jpg (Facebook): No.'] });
  assert.equal(failedReminder(Array(9).fill({ name: 'a', platform: 'tiktok', reason: 'x', project: 'Shop' })).lines.at(-1), 'and 4 more');
});

// ---------- videos made of images

test('videos: length and limits', () => {
  const images = (n) => Array(n).fill({ kind: 'image', name: 'a.png' });
  const says = (n, seconds, transition = 'none') => videoProblems(images(n), { seconds, transition }).join();
  assert.equal(totalSeconds(5, 3), 15);
  assert.equal(totalSeconds(3, 1.5), 4.5);
  assert.deepEqual([1, 15, 59.5, 60, 125].map(lengthName), ['1 second', '15 seconds', '59.5 seconds', '1 min', '2 min 5 s']);
  assert.deepEqual([says(1, 3), says(3, 1, 'crossfade'), says(200, 3)], ['', '', '']);
  assert.match(says(1, 2.9), /at least 3 seconds/);
  assert.match(says(201, 3), /up to 10 minutes/);
  for (const wrong of [0.5, 61, NaN, '3', null]) assert.match(says(3, wrong), /for 1 to 60 seconds/);
  const clip = { kind: 'video', name: 'v.mp4' };
  assert.deepEqual(videoProblems([{ slides: [...images(3), clip], missing: 1 }], { seconds: 3, transition: 'none' }), ['Only images can be used. Take out v.mp4 first.', 'Some of this carousel’s files can’t be found right now.']);
});

test('videos: an image always fits, whole and in its own shape', () => {
  const size = (width, height) => Object.values(fitted({ width, height })).join('x');
  assert.deepEqual([size(1080, 1920), size(1080, 2160), size(1600, 800), size(108, 192), size(9000, 10)], ['1080x1920', '960x1920', '1080x540', '1080x1920', '1080x1']);
});

test('videos: name and place', () => {
  const image = { name: 'My shot.final.png', path: '/p/drove/in/My shot.final.png' };
  const set = { name: ' ..a/b: c?', slides: [image] };
  assert.deepEqual([videoName([image]), videoName([image, set]), videoName([set]), videoName([{ ...set, name: '...' }])], ['My shot.final', 'My shot.final', 'a b c', 'Video']);
  assert.ok(Buffer.byteLength(numbered(videoName([{ ...set, name: '🚗'.repeat(120) }]), 100)) <= 255);
  assert.deepEqual([numbered('a', 1), numbered('a', 2)], ['a.mp4', 'a 2.mp4']);
  const folders = [{ path: '/p' }, { path: '/p/drove' }, { path: '/p/dro' }];
  assert.equal(videoFolder(folders, image.path), '/p/drove/splitqueue videos');
  assert.equal(videoFolder([{ path: '/' }], '/a.png'), '/splitqueue videos');
});
