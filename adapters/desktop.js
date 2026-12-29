// The programs this computer uses to pick a folder, show a notification and open the browser. They're all Linux ones,
// so this is the file to extend for Windows or a Mac.
import { spawn } from 'node:child_process';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { UserError } from '../core/errors.js';
import { run } from './util.js';

/** The folder the user picks, or null if they cancel. */
export async function pickFolder() {
  try {
    const { stdout } = await run('zenity', ['--file-selection', '--directory', '--title=Add a media folder']);
    return stdout.replace(/\n$/, '');
  } catch (e) {
    if (e.code === 1) return null; // cancelled
    throw new UserError('The folder picker could not open. Type or paste the folder path instead.', 500);
  }
}

// Most browsers offer "New private window" in their menu entry, with the command for it. These are for the ones that don't.
const PRIVATE_FLAGS = [[/firefox|librewolf|waterfox|zen/i, '--private-window'], [/edge/i, '--inprivate'], [/opera/i, '--private'], [/chrom|brave|vivaldi/i, '--incognito']];

/** The command that opens a private window, from a browser's menu entry (a .desktop file), as a list with url in its place. */
export function privateCommand(entry, url) {
  const sections = entry.split(/^\[/m).slice(1).map((s) => ({ title: s.slice(0, s.indexOf(']')), exec: /^Exec=(.+)$/m.exec(s)?.[1], name: /^Name=(.+)$/m.exec(s)?.[1] || '' }));
  const action = sections.find((s) => s.exec && s.title.startsWith('Desktop Action') && /private|incognito/i.test(`${s.title} ${s.name}`));
  const main = sections.find((s) => s.title === 'Desktop Entry')?.exec;
  const flag = !action && PRIVATE_FLAGS.find(([browser]) => browser.test(main))?.[1];
  if (!action && !flag) return null;
  const words = (action?.exec || main).match(/"(?:\\.|[^"\\])*"|\S+/g).map((w) => (w.startsWith('"') ? w.slice(1, -1).replace(/\\(.)/g, '$1') : w));
  const target = flag ? [flag, url] : [url];
  const place = words.findIndex((w) => /^%[uUfF]$/.test(w));
  if (place < 0) words.push(...target); else words.splice(place, 1, ...target);
  return words.filter((w) => !/^%[a-zA-Z]$/.test(w));
}

/** Opens url in a private window of the default browser, where no account is signed in yet. */
export async function openPrivately(url) {
  try {
    const name = (await run('xdg-settings', ['get', 'default-web-browser'])).stdout.trim();
    const shares = [process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local/share'), ...(process.env.XDG_DATA_DIRS || '/usr/local/share:/usr/share').split(':')];
    let entry;
    for (const dir of shares) entry ??= await fsp.readFile(path.join(dir, 'applications', path.basename(name)), 'utf8').catch(() => undefined);
    const command = entry && privateCommand(entry, url);
    if (!command) throw new Error(`no command for it is known for ${name || 'the default browser'}`);
    const [program, ...args] = command;
    await new Promise((resolve, reject) => {
      const child = spawn(program, args, { detached: true, stdio: 'ignore' }); // it stays open when splitqueue stops
      child.unref();
      const timer = setTimeout(resolve, 1500); // a browser that's still running by then has started
      child.on('error', (e) => { clearTimeout(timer); reject(e); });
      child.on('exit', (code) => { clearTimeout(timer); if (code) reject(new Error(`${program} stopped with code ${code}`)); else resolve(); });
    });
  } catch (e) {
    console.error(`Could not open a private window: ${e.message}`);
    throw new UserError('A private window couldn’t be opened in your default browser. Open one yourself, and paste the link below into it.', 500);
  }
}

const openBrowser = (url) => run('xdg-open', [url]).catch((e) => console.error(e.message));
const plain = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const shown = new Map(); // kind -> the notify-send behind its notification, which runs until it's dismissed

/** Shows a notification that stays until it's dismissed. Clicking it opens url. One with a kind takes the place of the last of that kind, so they don't pile up. */
export function notify(title, lines, url, kind) {
  shown.get(kind)?.kill('SIGINT');
  return new Promise((resolve, reject) => {
    const child = spawn('notify-send', ['--app-name=splitqueue', '--icon=x-office-calendar', '--expire-time=0',
      '--action=default=Open', '--action=open=Open splitqueue', '--', title, lines.map(plain).join('\n')], { stdio: ['ignore', 'pipe', 'pipe'] });
    if (kind) shown.set(kind, child);
    let clicked = '';
    let errors = '';
    child.stdout.on('data', (d) => { clicked += d; });
    child.stderr.on('data', (d) => { errors += d; });
    // It says nothing when the notification appears, but it stops at once if it can't show one.
    const timer = setTimeout(resolve, 1000);
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(new UserError(e.code === 'ENOENT' ? 'Desktop notifications need notify-send, which isn’t installed.' : e.message, 500));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (shown.get(kind) === child) shown.delete(kind);
      if (/^(default|open)$/m.test(clicked)) openBrowser(url);
      if (code === 0) resolve();
      else reject(new UserError(`The desktop didn’t show the notification. ${errors.trim()}`.trim(), 500)); // no effect once it was shown
    });
  });
}
