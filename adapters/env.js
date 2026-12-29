// The keys of the Meta and TikTok apps each workspace logs in through. Every workspace has a file of its own, in the env
// folder next to the data folder, called after the workspace and its id, such as env/my-shop.0123456789abcdef.env.
// The files are read each time, so keys changed by hand count straight away. The logins themselves are in data/.
import fs from 'node:fs';
import path from 'node:path';

const KEYS = ['META_APP_ID', 'META_APP_SECRET', 'TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET'];
const START = `# The app keys of one splitqueue workspace. Keep this file private. SETUP.md says where to get them.\n${KEYS.map((k) => `${k}=\n`).join('')}`;
const LINE = /^\s*(?:export\s+)?([A-Z_]+)\s*=(.*)$/;

/** plan holds the workspaces. Each one without a file gets one, with empty keys. */
export function createEnv(dir, plan) {
  const ends = (id) => `.${id}.env`;
  const nameFor = (id, name) => `${name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 40).replace(/^-|-$/g, '') || 'workspace'}${ends(id)}`;
  /** Where a workspace's file is, or undefined. The id finds it, so the part before that can be anything. */
  function find(id) {
    const file = id && fs.existsSync(dir) && fs.readdirSync(dir).find((f) => f.endsWith(ends(id)));
    return file ? path.join(dir, file) : undefined;
  }

  /** The keys of a workspace, as { META_APP_ID: '...' }. The ones it doesn't have are left out. */
  function read(id) {
    const file = find(id);
    if (!file) return {};
    let text;
    try { text = fs.readFileSync(file, 'utf8'); } catch (e) { console.error(`Could not read ${file}: ${e.message}`); return {}; }
    const found = text.split(/\r?\n/).map((l) => LINE.exec(l)).filter((m) => m && KEYS.includes(m[1]));
    return Object.fromEntries(found.map(([, key, value]) => [key, value.replace(/\s+#.*$/, '').trim().replace(/^(["'])(.*)\1$/, '$2')]).filter(([, value]) => value));
  }

  function put(file, text) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    fs.writeFileSync(`${file}.tmp`, text, { mode: 0o600 });
    fs.renameSync(`${file}.tmp`, file);
  }

  /** Changes some keys. Everything else in the file stays as it is. */
  function write(id, keys) {
    create(plan.projects.find((p) => p.id === id));
    const file = find(id);
    const left = { ...keys };
    const lines = fs.readFileSync(file, 'utf8').trimEnd().split(/\r?\n/).map((line) => {
      const key = LINE.exec(line)?.[1];
      if (!Object.hasOwn(keys, key)) return line;
      delete left[key];
      return `${key}=${keys[key]}`;
    });
    put(file, `${[...lines, ...Object.entries(left).map(([key, value]) => `${key}=${value}`)].join('\n')}\n`);
  }

  function create({ id, name }) { if (!find(id)) put(path.join(dir, nameFor(id, name)), START); }
  function rename({ id, name }) {
    const file = find(id);
    if (file) fs.renameSync(file, path.join(dir, nameFor(id, name)));
  }
  function remove(id) {
    const file = find(id);
    if (file) fs.unlinkSync(file);
  }

  plan.projects.forEach(create);
  return { read, write, create, rename, remove };
}
