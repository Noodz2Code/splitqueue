// What logging in to Meta and to TikTok has in common. Every project has its own login, made through the app whose keys
// are in its env file. Sign-in happens on their own sites, so this only ever sees the tokens they send back. Those stay
// in one file in the data folder, readable by you alone.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { UserError } from '../core/errors.js';

const LOGIN_MS = 15 * 60000; // how long a login that was started can be finished

/**
 * The first argument is the same for every service. The second says how this one differs:
 *   name        what the service is called
 *   file        where its logins are saved, in the data folder
 *   callback    the address it sends people back to
 *   envKeys     what the app's id and secret are called in the env files
 *   savedAs     what they were called in the saved file. A login still says there which app it was made with
 *   again       what to do when that file can't be read
 *   keysNeeded  what to say when a project has no app keys yet
 *   spread      for a file with one login for all projects: turns it into one for each that should have it
 */
export function createLogins({ dataDir, port, projects, env }, { name, file, callback, envKeys, savedAs, again, keysNeeded, spread }) {
  const FILE = path.join(dataDir, file);
  const redirect = `http://localhost:${port}${callback}`;
  const [ID, SECRET] = envKeys;
  const [appId, appSecret] = savedAs;
  let accounts = {}; // project id -> { [appId], token, ... }, the rest is up to the service
  let started = new Map(); // state -> { project, app, until, ... }: until is when it stops being valid
  const errors = new Map(); // project id -> what went wrong with its last login. Under null: a login nobody here started
  const finished = new Map(); // project id -> how many logins came back, so the page can tell when one does

  if (fs.existsSync(FILE)) {
    try { open(JSON.parse(fs.readFileSync(FILE, 'utf8'))); }
    catch (e) { console.error(`Could not read ${FILE}: ${e.message}. ${again}`); }
  }
  function open(saved) {
    accounts = saved.accounts || spread?.(saved, projects) || {};
    if (!saved[appId]) return;
    // There used to be one app for all projects. The ones that logged in through it keep it, and so does the first one.
    projects.forEach((p, i) => {
      if (accounts[p.id]) accounts[p.id][appId] = saved[appId];
      if ((!i || accounts[p.id]) && !env.read(p.id)[ID]) env.write(p.id, { [ID]: saved[appId], [SECRET]: saved[appSecret] });
    });
    save();
  }
  function save() {
    fs.writeFileSync(`${FILE}.tmp`, JSON.stringify({ accounts }, null, 2), { mode: 0o600 });
    fs.renameSync(`${FILE}.tmp`, FILE);
  }

  /** The keys of the app a project logs in through, as { id, secret }. */
  function appOf(project) {
    const keys = env.read(project);
    return { id: keys[ID], secret: keys[SECRET] };
  }
  /** A project's login, if it has one. A login belongs to the app it was made with, so with another app's keys it doesn't count. */
  const accountOf = (project) => (accounts[project]?.[appId] === appOf(project).id ? accounts[project] : undefined);

  function keep(project, account) {
    accounts[project] = account;
    save();
  }
  /** Forgets a login, and returns what it was. */
  function drop(project) {
    const account = accounts[project];
    delete accounts[project];
    errors.delete(project);
    save();
    return account;
  }

  function setApp(project, { id, secret }) {
    env.write(project, { [ID]: id, [SECRET]: secret });
    errors.delete(null);
    errors.delete(project);
    if (accounts[project] && !accountOf(project)) drop(project);
  }

  /** Starts a login. The state it returns goes along to the service, and comes back with whoever logged in. */
  function start(project, more) {
    const app = appOf(project);
    if (!app.id || !app.secret) throw new UserError(keysNeeded);
    const now = Date.now();
    started = new Map([...started].filter(([, l]) => l.until > now));
    const state = crypto.randomBytes(16).toString('hex');
    started.set(state, { ...more, project, app, until: now + LOGIN_MS });
    return { app, state };
  }

  /**
   * Finishes a login with what the service sent back. connect(login, code) turns the code into a login and keeps it.
   * Returns whether it worked. If not, status() says why.
   */
  async function finish(query, connect) {
    const login = started.get(query.get('state'));
    const project = login?.project || null;
    started.delete(query.get('state'));
    errors.delete(null);
    errors.delete(project);
    try {
      // Only a login started here a moment ago may finish, so another site can't connect its own account.
      if (!login || login.until < Date.now()) throw new UserError('That login has expired. Try again.');
      const refused = query.get('error');
      if (refused) throw new UserError(refused === 'access_denied' ? 'Login was cancelled.' : `${name} said: ${query.get('error_description') || refused}`);
      await connect(login, query.get('code') || '');
    } catch (e) {
      if (!(e instanceof UserError)) console.error(e);
      errors.set(project, e instanceof UserError ? e.message : 'Something went wrong while connecting. Check the terminal running splitqueue.');
    }
    finished.set(project, (finished.get(project) || 0) + 1);
    return !errors.has(project);
  }

  /** What the page may know about any login. Tokens and the app secret never leave the server. */
  function status(project) {
    const { id, secret } = appOf(project);
    return {
      app: (secret && id) || null, redirect, connected: Boolean(accountOf(project)),
      finished: finished.get(project) || 0, error: errors.get(project) || errors.get(null) || null,
    };
  }

  return {
    redirect, appOf, accountOf, keep, drop, setApp, start, finish, status,
    /** What's kept for a project, also if it was made with another app. */
    savedFor: (project) => accounts[project],
    /** Whether any project has a login like this. */
    some: (test) => Object.values(accounts).some(test),
    fail: (project, message) => { errors.set(project, message); },
  };
}
