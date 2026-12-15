// One owner, one password (ADMIN_PASSWORD in .env). Signed session cookie scoped to the app's path.
const crypto = require('crypto');
const { kvGet, kvSet, now } = require('./db');

function secret() {
  if (process.env.APP_SECRET && process.env.APP_SECRET.length >= 16) return process.env.APP_SECRET;
  let s = kvGet('app_secret');
  if (!s) { s = crypto.randomBytes(32).toString('hex'); kvSet('app_secret', s); }
  return s;
}
const sign = v => crypto.createHmac('sha256', secret()).update(String(v)).digest('base64url');
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

const COOKIE = 'kb_session';
const MAX_AGE = 180 * 24 * 3600 * 1000;
const base = () => process.env.BASE_PATH || '/kontraband';
// The session changes when the password changes, so a new password signs out old devices.
const pwTag = () => sign('pw:' + (process.env.ADMIN_PASSWORD || '')).slice(0, 10);

function checkPassword(pw) {
  const real = process.env.ADMIN_PASSWORD || '';
  if (real.length < 8) return false;
  const a = crypto.createHash('sha256').update(String(pw || '')).digest();
  const b = crypto.createHash('sha256').update(real).digest();
  return crypto.timingSafeEqual(a, b);
}
function makeSession() {
  const p = Buffer.from(JSON.stringify({ t: pwTag(), e: now() + MAX_AGE })).toString('base64url');
  return `${p}.${sign(p)}`;
}
function validSession(v) {
  try {
    const [p, s] = String(v || '').split('.');
    if (!p || !s || !same(sign(p), s)) return false;
    const o = JSON.parse(Buffer.from(p, 'base64url').toString());
    return o.e > now() && o.t === pwTag();
  } catch (e) { return false; }
}
const secure = () => (process.env.PUBLIC_URL || '').startsWith('https://') ? '; Secure' : '';
function setCookie(res, value, maxAge) {
  res.append('Set-Cookie', `${COOKIE}=${value}; Path=${base()}; HttpOnly; SameSite=Lax; Max-Age=${Math.floor(maxAge / 1000)}${secure()}`);
}
function cookieValue(req) {
  const m = new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`).exec(req.headers.cookie || '');
  return m ? m[1] : null;
}
const signedIn = req => validSession(cookieValue(req));

// Sign-in attempts: at most 10 per 15 minutes per address.
const tries = new Map();
function tooMany(ip) {
  const t = now(), list = (tries.get(ip) || []).filter(x => x > t - 15 * 60e3);
  list.push(t); tries.set(ip, list);
  return list.length > 10;
}

// Short-lived public links so fal can fetch a file from us (fal needs a web address).
function publicLink(itemId, minutes = 60) {
  const e = now() + minutes * 60e3;
  const s = sign(`pub:${itemId}:${e}`);
  return `${(process.env.PUBLIC_URL || 'http://localhost:3100').replace(/\/+$/, '')}${base()}/pub/${itemId}/${e}/${s}`;
}
const validLink = (itemId, e, s) => Number(e) > now() && same(sign(`pub:${itemId}:${e}`), s);

module.exports = { checkPassword, makeSession, setCookie, signedIn, tooMany, publicLink, validLink, MAX_AGE, base };
