import crypto from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

/** Runs a program and resolves to { stdout, stderr }. */
export const run = promisify(execFile);
/** A short, steady id for a piece of text. Files are known to the page by the hash of their path. */
export const hash = (s) => crypto.createHash('sha1').update(s).digest('hex').slice(0, 16);
