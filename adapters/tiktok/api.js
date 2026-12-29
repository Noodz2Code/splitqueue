// Requests to TikTok's API, and what its error codes mean.
import { UserError } from '../../core/errors.js';

const host = (url) => process.env.TIKTOK_TEST_URL || url; // the tests use a fake TikTok server
const API = host('https://open.tiktokapis.com');
export const AUTHORIZE = `${host('https://www.tiktok.com')}/v2/auth/authorize/`;

export const EXPIRED = 'Your TikTok login has expired or was removed. Log in to TikTok again.';
export const PROBLEMS = {
  access_token_invalid: EXPIRED,
  spam_risk_too_many_pending_share: 'TikTok keeps at most 5 unposted drafts a day. Post or delete some in the TikTok app, then try again.',
  spam_risk_user_banned_from_posting: 'TikTok says this account can’t post right now.',
  rate_limit_exceeded: 'That was too many requests for TikTok. Wait a minute and try again.',
  scope_not_authorized: 'TikTok hasn’t given splitqueue permission to send videos. Log out of TikTok, then log in and allow it.',
  file_format_check_failed: 'TikTok can’t read this video. It takes MP4, MOV and WebM.',
  duration_check_failed: 'TikTok says this video is too short or too long for this account.',
  frame_rate_check_failed: 'TikTok only takes videos of 23 to 60 frames a second.',
  picture_size_check_failed: 'TikTok only takes videos of 360 to 4096 pixels on each side.',
  auth_removed: 'splitqueue was removed from this TikTok account. Log out, then log in again.',
};

/** An error that TikTok itself answered with has its code. Without one, TikTok couldn't be reached. */
async function send(path, options) {
  let res;
  let data;
  try {
    res = await fetch(`${API}${path}`, { ...options, signal: AbortSignal.timeout(60000) });
    data = JSON.parse(await res.text() || '{}');
  } catch {
    throw new UserError('Could not reach TikTok. Check your internet connection and try again.', 502);
  }
  // The login address answers { error: 'code' }, the others { error: { code: 'ok' } }.
  const code = typeof data.error === 'string' ? data.error : data.error?.code;
  if (res.ok && (!code || code === 'ok')) return data;
  const text = data.error_description || data.error?.message || code || `error ${res.status}`;
  throw Object.assign(new UserError(PROBLEMS[code] || `TikTok said: ${text}`, 502), { code });
}

/** what: token or revoke. */
export const oauth = (app, what, params) => send(`/v2/oauth/${what}/`, {
  method: 'POST', body: new URLSearchParams({ client_key: app.id, client_secret: app.secret, ...params }),
});

export async function userName(token) {
  const { data } = await send('/v2/user/info/?fields=open_id,display_name', { headers: { Authorization: `Bearer ${token}` } });
  return data?.user?.display_name;
}

export const publishing = async (what, token, body) => (await send(`/v2/post/publish/${what}/`, {
  method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json; charset=UTF-8' }, body: JSON.stringify(body),
})).data;
