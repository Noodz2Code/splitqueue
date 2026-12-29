import http from 'node:http';
import { UserError } from '../core/errors.js';
import { sendJson } from './respond.js';

/** A web server for this computer only, that keeps other websites out and turns errors into replies. */
export function createServer(port, handle) {
  return http.createServer((req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Content-Security-Policy', "frame-ancestors 'none'"); // so no website can frame this page and trick a click on Publish
    res.setHeader('Referrer-Policy', 'no-referrer');
    // Only answer to localhost names, so a website can't reach this server through its own domain.
    if (![`localhost:${port}`, `127.0.0.1:${port}`].includes(req.headers.host)) {
      res.writeHead(403); return res.end('Forbidden');
    }
    handle(req, res).catch((e) => {
      if (!(e instanceof UserError)) console.error(e);
      if (res.headersSent) return res.destroy();
      sendJson(res, e.status || 500, { error: e instanceof UserError ? e.message : 'Something went wrong. Check the terminal running splitqueue.' });
    });
  });
}
