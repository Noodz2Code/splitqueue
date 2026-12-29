// Facebook Pages and Instagram, through Meta's Graph API. Nothing is published unless send() is called for one item.
import fsp from 'node:fs/promises';
import path from 'node:path';
import { createMetaLogin } from './login.js';
import { toFacebook, toInstagram } from './publish.js';

export function createMeta(shared) {
  const { pageOf, ...login } = createMetaLogin(shared);

  /** Publishes one item now, to the project's Page or the Instagram account linked to it, and returns the link to the post. */
  async function send({ project, item, platform, caption, step }) {
    const page = pageOf(project);
    const tmp = await fsp.mkdtemp(path.join(shared.dataDir, 'publish-'));
    try { return await (platform === 'instagram' ? toInstagram : toFacebook)({ item, caption, page, step, tmp }); }
    finally { await fsp.rm(tmp, { recursive: true, force: true }); }
  }

  return { ...login, send };
}
