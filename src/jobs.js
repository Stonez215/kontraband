// Making things: each request becomes a job that runs in the background and saves results to the library.
const fs = require('fs');
const fal = require('./fal');
const lib = require('./library');
const media = require('./media');
const { publicLink } = require('./auth');
const { newId, now, get, all, run } = require('./db');

const M = fal.MODELS;
const clean = (s, max) => String(s || '').replace(/\s+$/g, '').slice(0, max);
const titleFrom = s => clean(String(s || '').replace(/\s+/g, ' ').trim(), 60) || 'Untitled';
class InputError extends Error {}
const need = (ok, msg) => { if (!ok) throw new InputError(msg); };

const ASPECTS = ['1:1', '16:9', '9:16', '4:3', '3:4', '3:2', '2:3', '21:9', '4:5'];
// flux-2 takes named sizes, not ratios.
const FLUX_SIZE = { '1:1': 'square_hd', '16:9': 'landscape_16_9', '9:16': 'portrait_16_9', '4:3': 'landscape_4_3', '3:4': 'portrait_4_3',
  '3:2': 'landscape_4_3', '2:3': 'portrait_4_3', '21:9': 'landscape_16_9', '4:5': 'portrait_4_3' };

// Checks a request and works out its price in cents (fal's listed prices, Dec 2026).
// Returns { input, cents, label }.
async function plan(kind, b) {
  if (kind === 'art') {
    const prompt = clean(b.prompt, 4000).trim();
    need(prompt, 'Type what you want to see.');
    const engine = b.engine === 'fast' ? 'fast' : 'pro';
    const count = Math.min(4, Math.max(1, parseInt(b.count, 10) || 1));
    const aspect = ASPECTS.includes(b.aspect) ? b.aspect : '1:1';
    const resolution = ['1K', '2K', '4K'].includes(b.resolution) ? b.resolution : '1K';
    const refs = (Array.isArray(b.refs) ? b.refs : []).slice(0, 8).filter(id => { const it = lib.one(id); return it && it.type === 'image'; });
    need(!(engine === 'fast' && refs.length), 'Reference pictures only work with the Pro engine.');
    const cents = engine === 'pro' ? count * (resolution === '4K' ? 30 : 15) : count * 1.5;
    return { input: { prompt, engine, count, aspect, resolution, refs }, cents, label: titleFrom(prompt) };
  }
  if (kind === 'upscale') {
    const it = lib.raw(b.item);
    need(it && it.type === 'image', 'Pick a picture to upscale.');
    const factor = [2, 4].includes(Number(b.factor)) ? Number(b.factor) : 2;
    const d = await media.dims(lib.filePath(it));
    const mp = d ? (d.w * factor * d.h * factor) / 1e6 : factor * factor;
    return { input: { item: it.id, factor }, cents: Math.round(mp * 3 * 10) / 10, label: 'Upscale ' + it.title };
  }
  if (kind === 'beat') {
    const prompt = clean(b.prompt, 1500).trim();
    need(prompt, 'Describe the beat.');
    const quality = b.quality === 'cheap' ? 'cheap' : 'best';
    const format = ['mp3', 'wav'].includes(b.format) ? b.format : 'mp3';
    return { input: { prompt, quality, format, title: clean(b.title, 100).trim() }, cents: quality === 'best' ? 15 : 4.5, label: clean(b.title, 100) || titleFrom(prompt) };
  }
  if (kind === 'song') {
    const lyrics = clean(b.lyrics, 5000).trim();
    const prompt = clean(b.prompt, lyrics ? 1000 : 2000).trim();
    need(lyrics || prompt, 'Paste your lyrics or describe the song.');
    const quality = b.quality === 'cheap' ? 'cheap' : 'best';
    const gender = ['male', 'female'].includes(b.gender) ? b.gender : null;
    let voice = null;
    if (b.voice) { voice = get('SELECT * FROM voices WHERE id = ?', b.voice); need(voice, 'That voice is gone. Pick another.'); }
    let duration = parseInt(b.duration, 10) || null;
    if (duration) { need(quality === 'best', 'Song length only works with Best quality.'); duration = Math.min(300, Math.max(120, duration)); }
    const cents = lyrics ? (quality === 'best' ? 15 : 4.5) : (quality === 'best' ? 50 : 30);
    return { input: { lyrics, prompt, quality, gender, voice: voice && voice.id, duration, format: ['mp3', 'wav'].includes(b.format) ? b.format : 'mp3', title: clean(b.title, 100).trim() },
      cents, label: clean(b.title, 100) || titleFrom(lyrics.split('\n').find(l => l.trim() && !/^\[/.test(l.trim())) || prompt) };
  }
  if (kind === 'stems') {
    const it = lib.raw(b.item);
    need(it && ['beat', 'song', 'audio'].includes(it.type), 'Pick a song or beat to split.');
    const sec = (await media.duration(lib.filePath(it))) || 240;
    return { input: { item: it.id }, cents: Math.round(sec * 0.07 * 10) / 10, label: 'Stems: ' + it.title };
  }
  if (kind === 'voice') {
    const it = lib.raw(b.item);
    need(it && ['audio', 'song', 'stem'].includes(it.type), 'Upload a recording of you singing first.');
    const name = clean(b.name, 60).trim() || 'My voice';
    const start = Math.max(0, parseFloat(b.start) || 0);
    const len = await media.duration(lib.filePath(it));
    need(len !== null, 'Could not read that recording.');
    need(len - start >= 15, 'The recording needs at least 15 seconds of singing after the start point.');
    return { input: { item: it.id, name, start }, cents: 350, label: 'Clone voice: ' + name };
  }
  throw new InputError('Unknown job.');
}

async function create(kind, body) {
  const p = await plan(kind, body);
  const id = newId();
  run('INSERT INTO jobs (id, kind, status, input, est_cents, created) VALUES (?, ?, ?, ?, ?, ?)',
    id, kind, 'queued', JSON.stringify(Object.assign({ label: p.label }, p.input)), p.cents, now());
  kick();
  return shape(get('SELECT * FROM jobs WHERE id = ?', id));
}

function shape(r) {
  const input = JSON.parse(r.input);
  return { id: r.id, kind: r.kind, status: r.status, label: input.label, cents: r.est_cents, result: JSON.parse(r.result), error: r.error, created: r.created, finished: r.finished };
}

// ---------- doing the work ----------
async function save(url, o) {
  const ext = media.ext(url.split('?')[0]) || o.ext || 'bin';
  const tmp = lib.tmpFile(ext);
  await fal.download(url, tmp);
  const t = media.typeOf('x.' + ext);
  return (await lib.add(tmp, Object.assign({ ext, mime: (t && t[1]) || o.mime || 'application/octet-stream' }, o))).item;
}

const WORK = {
  async art(i) {
    const refs = i.refs.map(id => publicLink(id));
    let out;
    if (i.engine === 'fast') {
      out = await fal.run(M.artFast, { prompt: i.prompt, num_images: i.count, image_size: FLUX_SIZE[i.aspect], output_format: 'png' });
    } else {
      const input = { prompt: i.prompt, num_images: i.count, aspect_ratio: i.aspect, resolution: i.resolution, output_format: 'png' };
      if (refs.length) input.image_urls = refs;
      out = await fal.run(refs.length ? M.artEdit : M.art, input);
    }
    const imgs = (out && out.images) || [];
    if (!imgs.length) throw new Error('fal sent back no pictures.');
    const items = [];
    for (const im of imgs) items.push(await save(im.url, { type: 'image', title: titleFrom(i.prompt), prompt: i.prompt, ext: 'png',
      meta: { engine: i.engine, aspect: i.aspect, resolution: i.resolution, refs: i.refs } }));
    return items;
  },
  async upscale(i) {
    const src = lib.one(i.item);
    if (!src) throw new Error('The picture was deleted.');
    const out = await fal.run(M.upscale, { image_url: publicLink(src.id), upscale_factor: i.factor });
    if (!out || !out.image || !out.image.url) throw new Error('fal sent back no picture.');
    return [await save(out.image.url, { type: 'image', title: src.title + ` (${i.factor}x)`, prompt: src.prompt, parent_id: src.id, ext: 'png', meta: { upscaled: i.factor } })];
  },
  async beat(i) {
    const out = await fal.run(M.beat, { prompt: i.prompt, model: i.quality === 'best' ? 'mureka-9.5' : 'mureka-9', output_format: i.format });
    const a = out && (i.format === 'wav' && out.wav_audio ? out.wav_audio : out.audio);
    if (!a || !a.url) throw new Error('fal sent back no audio.');
    return [await save(a.url, { type: 'beat', title: i.title || titleFrom(i.prompt), prompt: i.prompt, ext: i.format, meta: { quality: i.quality } })];
  },
  async song(i) {
    const input = { model: i.quality === 'best' ? 'mureka-9.5' : 'mureka-9', output_format: i.format };
    if (i.lyrics) input.lyrics = i.lyrics;
    if (i.prompt) input.prompt = i.prompt;
    if (i.lyrics && i.gender) input.gender = i.gender;
    let voiceName = null;
    if (i.voice) {
      const v = get('SELECT * FROM voices WHERE id = ?', i.voice);
      if (!v) throw new Error('That voice was deleted.');
      input.vocal_id = v.vocal_id; voiceName = v.name;
    }
    if (i.duration) input.duration = i.duration;
    const out = await fal.run(M.song, input);
    const a = out && (i.format === 'wav' && out.wav_audio ? out.wav_audio : out.audio);
    if (!a || !a.url) throw new Error('fal sent back no audio.');
    return [await save(a.url, { type: 'song', title: i.title || titleFrom(i.lyrics.split('\n').find(l => l.trim() && !/^\[/.test(l.trim())) || i.prompt),
      prompt: i.prompt, lyrics: i.lyrics, ext: i.format, meta: { quality: i.quality, voice: voiceName, gender: i.gender } })];
  },
  async stems(i) {
    const src = lib.one(i.item);
    if (!src) throw new Error('The song was deleted.');
    const out = await fal.run(M.stems, { audio_url: publicLink(src.id), model: 'htdemucs_6s', output_format: 'mp3' });
    const items = [];
    for (const s of ['vocals', 'drums', 'bass', 'guitar', 'piano', 'other']) {
      const f = out && out[s];
      const url = f && (f.url || (typeof f === 'string' ? f : null));
      if (url) items.push(await save(url, { type: 'stem', title: `${src.title} - ${s}`, parent_id: src.id, folder: src.folder, ext: 'mp3', meta: { stem: s } }));
    }
    if (!items.length) throw new Error('fal sent back no stems.');
    return items;
  },
  async voice(i) {
    const src = lib.raw(i.item);
    if (!src) throw new Error('The recording was deleted.');
    // Mureka wants 15 to 30 seconds of MP3 under 10 MB.
    const tmp = lib.tmpFile('mp3');
    await media.ff(['-ss', String(i.start), '-i', lib.filePath(src), '-t', '30', '-vn', '-ac', '1', '-b:a', '192k', tmp]);
    const data = 'data:audio/mpeg;base64,' + fs.readFileSync(tmp).toString('base64');
    fs.rmSync(tmp, { force: true });
    const out = await fal.run(M.voice, { audio_url: data, description: i.name });
    if (!out || !out.vocal_id) throw new Error('fal sent back no voice.');
    const id = newId();
    run('INSERT INTO voices (id, name, vocal_id, sample_item, created) VALUES (?, ?, ?, ?, ?)', id, i.name, out.vocal_id, src.id, now());
    return [];
  },
};

const LIMIT = () => Math.max(1, parseInt(process.env.JOBS_AT_ONCE, 10) || 3);
let running = 0;
function kick() {
  while (running < LIMIT()) {
    const r = get("SELECT * FROM jobs WHERE status = 'queued' ORDER BY created LIMIT 1");
    if (!r) return;
    run("UPDATE jobs SET status = 'working' WHERE id = ?", r.id);
    running++;
    (async () => {
      try {
        const items = await WORK[r.kind](JSON.parse(r.input));
        run("UPDATE jobs SET status = 'done', result = ?, finished = ? WHERE id = ?", JSON.stringify(items.map(x => x.id)), now(), r.id);
      } catch (e) {
        console.error('job', r.id, r.kind, e.message);
        run("UPDATE jobs SET status = 'failed', error = ?, finished = ? WHERE id = ?", String(e.message || e).slice(0, 500), now(), r.id);
      } finally { running--; setImmediate(kick); }
    })();
  }
}

// After a restart, jobs that were mid-way are marked failed (fal may or may not have finished them).
function startup() {
  run("UPDATE jobs SET status = 'failed', error = 'The app restarted while this was working. Try again.', finished = ? WHERE status = 'working'", now());
  kick();
}

function recent(limit = 30) { return all('SELECT * FROM jobs ORDER BY created DESC LIMIT ?', limit).map(shape); }
function spentThisMonth() {
  const d = new Date(); const start = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  return Math.round((get("SELECT SUM(est_cents) c FROM jobs WHERE status = 'done' AND created >= ?", start).c || 0) * 10) / 10;
}
const idle = () => running === 0 && !get("SELECT 1 FROM jobs WHERE status IN ('queued','working')");

module.exports = { plan, create, recent, startup, spentThisMonth, idle, InputError, ASPECTS };
