// Keeps every project in data/splitqueue.json, with a backup from before the first change in any hour.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { dayKey, timeKey } from '../core/days.js';
import { openPlan, VERSION } from '../core/upgrade.js';

const BACKUPS_KEPT = 50;

/** Throws if the saved plan is damaged. That should stop the app, because carrying on would overwrite it. */
export function createStore(dataDir) {
  const FILE = path.join(dataDir, 'splitqueue.json');
  const BACKUP_DIR = path.join(dataDir, 'backups');

  function read() {
    if (!fs.existsSync(FILE)) return null;
    try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); }
    catch (e) { throw new Error(`Could not read ${FILE}: ${e.message}\nTo go back to an earlier plan, copy the newest file from ${BACKUP_DIR} over it.`); }
  }

  /** extra: make one even if this hour already has one. */
  function backup(extra) {
    if (!fs.existsSync(FILE)) return;
    const now = new Date();
    const file = path.join(BACKUP_DIR, `splitqueue-${dayKey(now)}-${timeKey(now).slice(0, 2)}h${extra ? `-${now.getTime()}` : ''}.json`);
    if (fs.existsSync(file)) return;
    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    fs.copyFileSync(FILE, file);
    const all = fs.readdirSync(BACKUP_DIR).filter((f) => /^splitqueue-[\d-]+h(-\d+)?\.json$/.test(f)).sort();
    for (const old of all.slice(0, -BACKUPS_KEPT)) fs.unlinkSync(path.join(BACKUP_DIR, old));
  }

  function save() {
    try { backup(); } catch (e) { console.error(`Could not back up the plan: ${e.message}`); }
    fs.writeFileSync(`${FILE}.tmp`, JSON.stringify(plan, null, 2), { flush: true });
    fs.renameSync(`${FILE}.tmp`, FILE);
  }

  fs.mkdirSync(dataDir, { recursive: true });
  const saved = read();
  const from = saved ? saved.version || 1 : VERSION;
  if (from > VERSION) throw new Error(`${FILE} was written by a newer splitqueue. Update this copy to open it.`);
  const plan = openPlan(saved, crypto.randomBytes(8).toString('hex'));
  if (from < VERSION) fs.copyFileSync(FILE, path.join(dataDir, `splitqueue.v${from}.json`)); // keep what an earlier splitqueue wrote
  if (!saved || from < VERSION) save(); // also when it's new, because the logins and app keys go by the first workspace's id
  return { plan, save, backup };
}
