// fal.ai queue API (raw fetch). FAL_FAKE=1 answers locally with small test files (for tests).
const fs = require('fs');
const path = require('path');
const media = require('./media');
const { TMP, newId } = require('./db');

const sleep = ms => new Promise(r => setTimeout(r, ms));
const key = () => process.env.FAL_KEY || '';
const fakeMode = () => process.env.FAL_FAKE === '1';
const QUEUE = () => (process.env.FAL_QUEUE_URL || 'https://queue.fal.run').replace(/\/+$/, '');

// Every model KontraBand uses, in one place. Change one here (or in .env) if fal renames it.
const MODELS = {
  art: process.env.ART_MODEL || 'fal-ai/nano-banana-pro',
  artEdit: process.env.ART_EDIT_MODEL || 'fal-ai/nano-banana-pro/edit',
  artFast: process.env.ART_FAST_MODEL || 'fal-ai/flux-2',
  upscale: process.env.UPSCALE_MODEL || 'fal-ai/clarity-upscaler',
  song: process.env.SONG_MODEL || 'mureka/api/generate/song',
  beat: process.env.BEAT_MODEL || 'mureka/api/generate/instrumental',
  stems: process.env.STEMS_MODEL || 'fal-ai/demucs',
  voice: process.env.VOICE_MODEL || 'mureka/api/voice/clone',
};

class FalError extends Error {}

async function json(url, opts) {
  const r = await fetch(url, Object.assign({ signal: AbortSignal.timeout(60000) }, opts));
  const t = await r.text();
  let j = null; try { j = JSON.parse(t); } catch (e) {}
  if (!r.ok) {
    let msg = (j && (j.detail && (typeof j.detail === 'string' ? j.detail : JSON.stringify(j.detail)))) || t.slice(0, 300);
    if (/content.?policy|nsfw|safety/i.test(t)) msg = 'fal turned this down for content reasons. Try different wording.';
    if (r.status === 401 || r.status === 403) msg = 'fal did not accept the FAL_KEY. Check it in the .env file.';
    if (/balance|credit|payment|exhausted/i.test(t) && r.status === 403) msg = 'Your fal balance is empty. Add money at fal.ai.';
    const e = new FalError(msg); e.status = r.status; throw e;
  }
  return j;
}

async function real(model, input, deadlineMs = 20 * 60e3) {
  if (!key()) throw new FalError('FAL_KEY is missing in the .env file.');
  const h = { Authorization: 'Key ' + key(), 'Content-Type': 'application/json' };
  const sub = await json(QUEUE() + '/' + model, { method: 'POST', headers: h, body: JSON.stringify(input) });
  const end = Date.now() + deadlineMs;
  let misses = 0;
  for (;;) {
    if (Date.now() > end) throw new FalError('fal took too long. Try again.');
    await sleep(3000);
    let st;
    try { st = await json(sub.status_url, { headers: h }); misses = 0; } catch (e) {
      if ((e.status && e.status < 500) || ++misses > 5) throw e;
      continue;
    }
    if (st.status === 'COMPLETED') break;
    if (st.status && !['IN_QUEUE', 'IN_PROGRESS'].includes(st.status)) throw new FalError('fal stopped: ' + st.status);
  }
  return json(sub.response_url, { headers: h });
}

// ---------- fake answers for tests ----------
const FAKE = { calls: [] };
let fakeN = 0;
async function fakeFile(ext, kind) {
  const f = path.join(TMP, 'fake-' + newId() + '.' + ext);
  // Each fake file is different, like real results (the library skips exact copies).
  const n = ++fakeN;
  if (kind === 'image') await media.ff(['-f', 'lavfi', '-i', `color=c=0x${(n * 2654435761 % 0xffffff).toString(16).padStart(6, '0')}:size=64x64`, '-frames:v', '1', f]);
  else await media.ff(['-f', 'lavfi', '-i', `sine=frequency=${200 + n * 7}:duration=2`, '-q:a', '9', f]);
  return { url: 'file://' + f, content_type: kind === 'image' ? 'image/png' : 'audio/mpeg' };
}
async function fake(model, input) {
  FAKE.calls.push({ model, input });
  if (FAKE.failNext) { const m = FAKE.failNext; delete FAKE.failNext; throw new FalError(m); }
  if (model === MODELS.art || model === MODELS.artEdit || model === MODELS.artFast) {
    const images = [];
    for (let i = 0; i < (input.num_images || 1); i++) images.push(await fakeFile('png', 'image'));
    return { images };
  }
  if (model === MODELS.upscale) return { image: await fakeFile('png', 'image') };
  if (model === MODELS.song || model === MODELS.beat) return { audio: await fakeFile('mp3', 'audio'), song_id: 'fake-song' };
  if (model === MODELS.stems) {
    const o = {};
    for (const s of ['vocals', 'drums', 'bass', 'other']) o[s] = await fakeFile('mp3', 'audio');
    return o;
  }
  if (model === MODELS.voice) return { vocal_id: 'fake-vocal-' + newId() };
  throw new FalError('fake fal: unknown model ' + model);
}

const run = (model, input) => fakeMode() ? fake(model, input) : real(model, input);

// Download a fal result to a local file.
async function download(url, toFile) {
  if (url.startsWith('file://')) { fs.copyFileSync(url.slice(7), toFile); return; }
  if (url.startsWith('data:')) { fs.writeFileSync(toFile, Buffer.from(url.slice(url.indexOf(',') + 1), 'base64')); return; }
  const r = await fetch(url, { signal: AbortSignal.timeout(10 * 60e3) });
  if (!r.ok) throw new FalError(`Could not download the result (${r.status}).`);
  fs.writeFileSync(toFile, Buffer.from(await r.arrayBuffer()));
}

// fal account balance in dollars, or null if unknown.
async function balance() {
  if (fakeMode() || !key()) return null;
  try {
    const j = await json('https://api.fal.ai/v1/account/billing?expand=credits', { headers: { Authorization: 'Key ' + key() } });
    const b = j && j.credits && j.credits.current_balance;
    return Number.isFinite(b) ? b : null;
  } catch (e) { return null; }
}

module.exports = { run, download, balance, MODELS, FAKE, FalError, fakeMode };
