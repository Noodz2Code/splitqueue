// A pretend TikTok. It's as strict as TikTok's documentation about logins and uploads, and records what was sent.
import crypto from 'node:crypto';
import http from 'node:http';

export async function startTiktok(port = 0) {
  const calls = [];
  const tiktok = { calls, scope: 'user.info.basic,video.upload', lasts: 7200, inbox: [], fail: () => null, statuses: ['PROCESSING_UPLOAD', 'SEND_TO_USER_INBOX'], failReason: 'frame_rate_check_failed', hold: null };
  const challenges = new Map(); // code -> { challenge, redirect }
  const tokens = new Set();
  let refresh = null; // only the newest one works
  let upload = null;
  let next = 1;
  let polls = 0;
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const body = Buffer.concat(chunks);
    const url = new URL(req.url, 'http://tiktok');
    const q = Object.fromEntries(url.searchParams);
    const type = req.headers['content-type'] || '';
    const fields = type.includes('urlencoded') ? Object.fromEntries(new URLSearchParams(body.toString())) : type.includes('json') ? JSON.parse(body) : {};
    calls.push({ method: req.method, path: url.pathname, fields, range: req.headers['content-range'], bytes: body.length });
    const reply = (value, status = 200) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(value)); };
    const refuse = (code, status = 400) => reply({ data: {}, error: { code, message: `about ${code}`, log_id: 'x' } }, status);
    await tiktok.hold;
    const failure = tiktok.fail(url.pathname, fields);
    if (failure === 'drop') return req.socket.destroy();
    if (failure) return refuse(failure);

    if (url.pathname === '/v2/auth/authorize/') {
      const back = new URL(q.redirect_uri);
      if (q.code_challenge_method !== 'S256' || q.response_type !== 'code' || !/^[0-9a-f]{64}$/.test(q.code_challenge || '')) return reply({ error: 'bad request' }, 400);
      const code = `code${next++}`;
      challenges.set(code, { challenge: q.code_challenge, redirect: q.redirect_uri });
      for (const [k, v] of Object.entries(tiktok.deny ? { error: 'access_denied', state: q.state } : { code, state: q.state, scopes: tiktok.scope })) back.searchParams.set(k, v);
      res.writeHead(302, { Location: back.href });
      return res.end();
    }
    if (url.pathname === '/v2/oauth/token/') {
      if (!fields.client_key || !fields.client_secret) return reply({ error: 'invalid_client', error_description: 'Client key or secret is incorrect.' }, 400);
      if (fields.grant_type === 'authorization_code') {
        const known = challenges.get(fields.code);
        const proof = crypto.createHash('sha256').update(fields.code_verifier || '').digest('hex');
        if (!known || known.challenge !== proof || known.redirect !== fields.redirect_uri) return reply({ error: 'invalid_grant', error_description: 'Code verifier is invalid.' }, 400);
        challenges.delete(fields.code);
      } else if (fields.refresh_token !== refresh) return reply({ error: 'invalid_grant', error_description: 'Refresh token is invalid.' }, 400);
      const token = `act.${next++}`;
      tokens.add(token);
      refresh = `rft.${next++}`;
      return reply({ access_token: token, refresh_token: refresh, expires_in: tiktok.lasts, refresh_expires_in: 15552000, open_id: 'me', scope: tiktok.scope, token_type: 'Bearer' });
    }
    if (url.pathname === '/v2/oauth/revoke/') { tokens.delete(fields.token); return reply({}); }
    if (url.pathname === '/upload') {
      const [, first, last, total] = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(req.headers['content-range'] || '') || [];
      if (Number(first) !== upload.got || Number(last) - Number(first) + 1 !== body.length || Number(total) !== upload.size || !/^video\//.test(type)) { res.writeHead(416); return res.end(); }
      upload.got += body.length;
      upload.parts += 1;
      const done = upload.got === upload.size;
      if (done && upload.parts !== upload.count) { res.writeHead(400); return res.end(); }
      if (done) upload.hash = crypto.createHash('md5').update(body).digest('hex');
      res.writeHead(done ? 201 : 206);
      return res.end();
    }
    if (!tokens.has((req.headers.authorization || '').replace('Bearer ', ''))) return refuse('access_token_invalid', 401);
    if (url.pathname === '/v2/user/info/') return reply({ data: { user: { open_id: 'me', display_name: 'Drove on TikTok' } }, error: { code: 'ok' } });
    if (url.pathname === '/v2/post/publish/inbox/video/init/') {
      const { source, video_size: size, chunk_size: chunk, total_chunk_count: count } = fields.source_info;
      const last = size - chunk * (count - 1);
      if (source !== 'FILE_UPLOAD' || count !== Math.floor(size / chunk) || chunk > 64e6 || last > 128e6 || (count > 1 && chunk < 5e6) || (size > 64e6 && count < 2)) return refuse('invalid_param');
      upload = { size, count, got: 0, parts: 0 };
      polls = 0;
      return reply({ data: { publish_id: 'v_inbox~1', upload_url: `${tiktok.url}/upload?upload_id=1&upload_token=2` }, error: { code: 'ok' } });
    }
    if (url.pathname === '/v2/post/publish/status/fetch/') {
      const status = upload.got === upload.size ? tiktok.statuses[Math.min(polls++, tiktok.statuses.length - 1)] : 'PROCESSING_UPLOAD';
      if (status === 'SEND_TO_USER_INBOX') tiktok.inbox.push(upload);
      return reply({ data: { status, ...(status === 'FAILED' && { fail_reason: tiktok.failReason }) }, error: { code: 'ok' } });
    }
    return refuse('unknown_address', 404);
  });
  await new Promise((r) => { server.listen(port, '127.0.0.1', r); });
  tiktok.url = `http://127.0.0.1:${server.address().port}`;
  tiktok.close = () => { server.closeAllConnections(); server.close(); };
  return tiktok;
}
