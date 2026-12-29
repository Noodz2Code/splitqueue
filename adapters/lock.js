// One copy at a time. Each copy holds the whole plan in memory, so two copies on the same data would overwrite each
// other's changes. data/running.json says which port the running copy has, and its token proves it's really that one.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export function createLock(dataDir) {
  const FILE = path.join(dataDir, 'running.json');
  const token = crypto.randomBytes(8).toString('hex');

  /** The running copy as { port }, or null. */
  async function other() {
    let note;
    try { note = JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch { return null; }
    try {
      const res = await fetch(`http://127.0.0.1:${note.port}/api/running`, { signal: AbortSignal.timeout(3000) });
      return (await res.json()).token === note.token ? note : null; // null: a leftover note, and something else has that port now
    } catch (e) { return e.name === 'TimeoutError' ? note : null; }
  }

  const take = (port) => fs.writeFileSync(FILE, JSON.stringify({ port, token }));
  return { token, other, take };
}
