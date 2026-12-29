// TO BE REMOVED: the whole "Make video" feature. All of it came in with commit 2bf2e95, so undoing that takes it out.
// Makes a video of images with ffmpeg, one step at a time: a full frame of each image, a short clip of each frame, and
// then all clips together with a silent soundtrack. That way a long video needs no more memory than a short one.
// The images are only read. Everything unfinished is in a folder of its own in the data folder, apart from the video
// itself. That grows next to its final place under a hidden name, so that renaming it is all that's left to do.
import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { UserError } from '../core/errors.js';
import { FRAME, FADE_SECONDS, fitted, numbered } from '../core/video.js';
import { measure } from './media.js';

const { width: W, height: H, fps: FPS } = FRAME;
const FADE = FADE_SECONDS * FPS;
const SMALL = [W / 4, H / 4]; // the backdrop is blurred at this size, which looks the same and is much quicker
const COLOURS = ['-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709'];
const CLIP = ['-an', '-c:v', 'libx264', '-preset', 'fast', '-tune', 'stillimage', '-crf', '18', '-g', String(2 * FPS), ...COLOURS];
const TO_VIDEO = 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p';
const NOTE = 'note.json'; // in the temporary folder: what else has to be cleaned up

/** Runs ffmpeg at a low priority, so the computer stays quick. When signal is aborted, it's stopped, and this rejects once it's gone. */
const ffmpeg = (args, signal, cwd) => new Promise((resolve, reject) => {
  signal.throwIfAborted();
  const child = execFile('ffmpeg', ['-v', 'error', '-nostdin', '-y', ...args], { cwd }, (error, stdout, stderr) => {
    signal.removeEventListener('abort', stop);
    if (signal.aborted) reject(signal.reason);
    else if (!error) resolve();
    else if (error.code === 'ENOENT') reject(new UserError('Making a video needs ffmpeg, which isn’t installed.', 500));
    else reject(Object.assign(error, { full: /No space left/i.test(stderr) }));
  });
  const stop = () => child.kill('SIGKILL');
  signal.addEventListener('abort', stop);
  try { os.setPriority(child.pid, 10); } catch { /* it has stopped already, or isn't allowed */ }
});

/** Deletes what a video left behind. created: its folder was made for it, so it goes too if nothing else is in it. */
function cleanUp(tmp, { unfinished, folder, created }) {
  fs.rmSync(unfinished, { force: true });
  if (created) try { fs.rmdirSync(folder); } catch { /* there's something in it, or it's gone */ }
  fs.rmSync(tmp, { recursive: true, force: true });
}

export function createVideoMaker(dataDir) {
  /** Deletes what's left of videos that were being made when splitqueue stopped. Only call it when no other copy is running. */
  function cleanLeftovers() {
    for (const name of fs.readdirSync(dataDir).filter((f) => f.startsWith('video-'))) {
      const tmp = path.join(dataDir, name);
      try { cleanUp(tmp, JSON.parse(fs.readFileSync(path.join(tmp, NOTE), 'utf8'))); }
      catch (e) { if (e.code === 'ENOENT') fs.rmSync(tmp, { recursive: true, force: true }); else console.error(`Could not clean up ${tmp}: ${e.message}`); }
    }
  }

  /** Starts a video that will be saved in folder. Throws if nothing can be saved there. */
  function begin(folder, signal) {
    const created = !fs.existsSync(folder);
    const unfinished = path.join(folder, `.splitqueue-${crypto.randomBytes(6).toString('hex')}.mp4`);
    const tmp = fs.mkdtempSync(path.join(dataDir, 'video-'));
    const at = (name) => path.join(tmp, name);
    const left = { unfinished, folder, created };
    fs.writeFileSync(at(NOTE), JSON.stringify(left));
    try {
      if (created) fs.mkdirSync(folder);
      fs.writeFileSync(unfinished, '');
    } catch (e) {
      cleanUp(tmp, left);
      throw new UserError(`The video can’t be saved in ${folder}. Check that the folder is there and that you can add files to it.`);
    }

    /** Fits an image in frame i, whole and on white where it's see-through. Behind it is a blurred copy that fills the rest. */
    async function addImage(i, file) {
      const { width, height } = await measure(file);
      const size = fitted({ width, height });
      const [w, h] = SMALL;
      const behind = `crop='max(1,min(iw,ih*${W}/${H}))':'max(1,min(ih,iw*${H}/${W}))',scale=${w}:${h},gblur=sigma=12,scale=${W}:${H}`;
      const whole = `scale=${size.width}:${size.height}:flags=lanczos`;
      const full = size.width === W && size.height === H;
      await ffmpeg(['-xerror', '-err_detect', 'explode', '-i', file, '-filter_complex',
        `color=white:s=${width}x${height},format=gbrp[white];[0:v]format=gbrap[image];[white][image]overlay=format=gbrp:shortest=1,format=gbrp,setsar=1`
        + (full ? `,${whole}[out]` : `,split[a][b];[a]${behind},setsar=1[behind];[b]${whole},setsar=1[whole];[behind][whole]overlay=(W-w)/2:(H-h)/2:format=gbrp[out]`),
        '-map', '[out]', '-frames:v', '1', '-pix_fmt', 'rgb24', '-compression_level', '1', at(`${i}.png`)], signal);
    }

    /** Makes the clip of frame i, which lasts this many frames. fade: whether it ends by turning into the next one. */
    async function addClip(i, frames, fade) {
      const still = (input, count) => `[${input}:v]loop=-1:1,trim=end_frame=${count},setpts=N/${FPS}/TB`;
      const inputs = [i, ...(fade ? [i + 1] : [])].flatMap((n) => ['-framerate', String(FPS), '-i', at(`${n}.png`)]);
      const filter = !fade ? `${still(0, frames)},${TO_VIDEO}`
        : `${still(0, frames)}[a];${still(1, FADE)}[b];[a][b]xfade=duration=${FADE_SECONDS}:offset=${(frames - FADE) / FPS},${TO_VIDEO}`;
      await ffmpeg([...inputs, '-filter_complex', filter, '-frames:v', String(frames), ...CLIP, at(`${i}.mp4`)], signal);
      fs.rmSync(at(`${i}.png`)); // the next clip doesn't need it
    }

    /** Puts the clips together, and gives the video the first free name in the folder. Resolves to its path. */
    async function finish(count, seconds, name, isTaken) {
      fs.writeFileSync(at('list.txt'), Array.from({ length: count }, (_, i) => `file ${i}.mp4\n`).join(''));
      await ffmpeg(['-f', 'concat', '-i', 'list.txt', '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-map', '0:v', '-map', '1:a',
        '-c:v', 'copy', '-c:a', 'aac', '-t', String(seconds), '-movflags', '+faststart',
        // Or the same images make the same file, and the library takes it for a deleted one that's back, with its old plan.
        '-metadata', `creation_time=${new Date().toISOString()}`, unfinished], signal, tmp);
      signal.throwIfAborted();
      for (let n = 1; ; n++) {
        const file = path.join(folder, numbered(name, n));
        if (isTaken(file)) continue;
        // Renaming would replace a file with this name, so an empty one claims it first. That fails if there is one.
        try { fs.closeSync(fs.openSync(file, 'wx')); } catch (e) { if (e.code === 'EEXIST') continue; throw e; }
        try { fs.renameSync(unfinished, file); } catch (e) { fs.rmSync(file, { force: true }); throw e; }
        return file;
      }
    }

    return { addImage, addClip, finish, close: () => cleanUp(tmp, left) };
  }

  return { begin, cleanLeftovers };
}
