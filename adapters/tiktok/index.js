// TikTok, where videos go to the inbox as drafts. Nothing is posted from here: the user finishes each one in the TikTok app.
import { toInbox } from './inbox.js';
import { createTiktokLogin } from './login.js';

export function createTiktok(shared) {
  const { tokenFor, ...login } = createTiktokLogin(shared);
  return { ...login, send: ({ project, item, step }) => toInbox(item.path, () => tokenFor(project), step) };
}
