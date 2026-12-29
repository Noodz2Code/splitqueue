// splitqueue: a local planner for media folders. The media files themselves are never modified.
// This file only connects the parts and starts them. See "How the code is organised" in README.md.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createEnv } from './adapters/env.js';
import { createLock } from './adapters/lock.js';
import { createMediaCache } from './adapters/media.js';
import { createMeta } from './adapters/meta/index.js';
import { createStore } from './adapters/store.js';
import { createTiktok } from './adapters/tiktok/index.js';
import { createVideoMaker } from './adapters/video.js';
import { createHandler } from './http/routes.js';
import { createServer } from './http/server.js';
import { createProjects } from './services/projects.js';
import { createReminders } from './services/reminders.js';
import { createScheduling } from './services/scheduling.js';

const PORT = Number(process.env.PORT) || 4747;
const DATA_DIR = process.env.SPLITQUEUE_DATA || path.join(path.dirname(fileURLToPath(import.meta.url)), 'data');
const REMINDER_CHECK_MS = 30000;
const SCHEDULE_CHECK_MS = 5000;

function stop(message) {
  console.error(message);
  process.exit(1);
}

let store;
try { store = createStore(DATA_DIR); } catch (e) { stop(e.message); }
const lock = createLock(DATA_DIR);
const mediaCache = createMediaCache(DATA_DIR);
const videoMaker = createVideoMaker(DATA_DIR);
const env = createEnv(path.join(path.dirname(path.resolve(DATA_DIR)), 'env'), store.plan);
const logins = { dataDir: DATA_DIR, port: PORT, projects: store.plan.projects, env };
const meta = createMeta(logins);
const tiktok = createTiktok(logins);
const publishers = { facebook: meta, instagram: meta, tiktok };
const projects = createProjects({ store, mediaCache, videoMaker, publishers, env });
const url = `http://localhost:${PORT}`;
const reminders = createReminders({ store, projects, url });
const scheduling = createScheduling({ store, projects, url });

const server = createServer(PORT, createHandler({ projects, reminders, meta, tiktok, mediaCache, token: lock.token }));
server.on('error', (e) => stop(e.code === 'EADDRINUSE'
  ? `Port ${PORT} is in use. If that's splitqueue, open http://localhost:${PORT} or stop it first. If it's another program, try: PORT=4848 npm start` : e.message));

const other = await lock.other();
if (other) stop(`splitqueue is already running. Open http://localhost:${other.port}`);
server.listen(PORT, '127.0.0.1', () => {
  lock.take(PORT);
  videoMaker.cleanLeftovers();
  console.log(`splitqueue is running at ${url}`);
  reminders.tick();
  setInterval(reminders.tick, REMINDER_CHECK_MS);
  scheduling.tick();
  setInterval(scheduling.tick, SCHEDULE_CHECK_MS);
});
