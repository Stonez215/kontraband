// End-to-end check with fake fal: sign in, import, make every kind of thing, library actions.
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kb-test-'));
Object.assign(process.env, { DATA_DIR: dir, FAL_FAKE: '1', AI_FAKE: '1', ADMIN_PASSWORD: 'test-password-1', BASE_PATH: '/kontraband', PUBLIC_URL: 'http://localhost' });
const app = require('../src/server');
const jobs = require('../src/jobs');
const fal = require('../src/fal');

const ff = (...a) => execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...a]);
const pic = path.join(dir, 'pic.png'), song = path.join(dir, 'Old Suno Song.mp3'), sample = path.join(dir, 'sing.m4a');
ff('-f', 'lavfi', '-i', 'color=c=red:size=80x60', '-frames:v', '1', pic);
ff('-f', 'lavfi', '-i', 'sine=frequency=300:duration=5', song);
ff('-f', 'lavfi', '-i', 'sine=frequency=500:duration=20', sample);

(async () => {
  const srv = app.listen(0); await new Promise(r => srv.once('listening', r));
  const B = `http://127.0.0.1:${srv.address().port}/kontraband`;
  let cookie = '';
  const call = async (p, o = {}) => {
    const h = Object.assign({ cookie }, o.headers);
    let body = o.body;
    if (o.json !== undefined) { body = JSON.stringify(o.json); h['content-type'] = 'application/json'; }
    const r = await fetch(B + p, { method: o.method || 'GET', headers: h, body, redirect: 'manual' });
    const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (e) {}
    return { s: r.status, j, t, r };
  };
  const waitIdle = async () => { for (let i = 0; i < 300 && !jobs.idle(); i++) await new Promise(r => setTimeout(r, 50)); assert(jobs.idle(), 'jobs finish'); };

  assert.strictEqual((await call('/health')).j.ok, true);
  assert.match((await call('/')).t, /Sign in/);
  assert.strictEqual((await call('/api/items')).s, 401, 'locked without sign-in');
  assert.strictEqual((await call('/api/login', { method: 'POST', json: { password: 'nope' } })).s, 401);
  const li = await call('/api/login', { method: 'POST', json: { password: 'test-password-1' } });
  assert.strictEqual(li.s, 200);
  cookie = li.r.headers.get('set-cookie').split(';')[0];
  assert.match(li.r.headers.get('set-cookie'), /Path=\/kontraband/);
  assert.match((await call('/')).t, /Make art/);

  // Import
  const up = (file, q) => call('/api/import?' + new URLSearchParams(Object.assign({ name: path.basename(file) }, q)), { method: 'PUT', body: fs.readFileSync(file) });
  const im = await up(pic, { source: 'midjourney', folder: 'MJ/2025' });
  assert.strictEqual(im.s, 200); assert.strictEqual(im.j.item.type, 'image'); assert.strictEqual(im.j.item.source, 'midjourney');
  assert.strictEqual((await up(pic, { source: 'midjourney' })).j.duplicate, true, 'same file twice is skipped');
  const so = await up(song, { source: 'suno', as: 'song', mtime: '1700000000000' });
  assert.strictEqual(so.j.item.type, 'song'); assert.strictEqual(so.j.item.title, 'Old Suno Song'); assert.strictEqual(so.j.item.created, 1700000000000);
  assert.strictEqual((await call('/api/import?name=notes.txt', { method: 'PUT', body: 'hi' })).s, 400);
  const sa = await up(sample, { source: 'other', folder: 'Voice samples' });
  assert.strictEqual(sa.j.item.type, 'audio');

  // Files
  const f = await call('/f/' + im.j.item.id);
  assert.strictEqual(f.s, 200);
  const dl = await call('/f/' + so.j.item.id + '?dl=1');
  assert.match(dl.r.headers.get('content-disposition'), /Old Suno Song\.mp3/);

  // Quotes
  assert.strictEqual((await call('/api/quote/art', { method: 'POST', json: { prompt: 'x', count: 4 } })).j.cents, 60);
  assert.strictEqual((await call('/api/quote/art', { method: 'POST', json: { prompt: 'x', count: 2, resolution: '4K' } })).j.cents, 60);
  assert.strictEqual((await call('/api/quote/song', { method: 'POST', json: { lyrics: 'la la' } })).j.cents, 15);
  assert.strictEqual((await call('/api/quote/song', { method: 'POST', json: { prompt: 'afrobeat' } })).j.cents, 50);
  assert.strictEqual((await call('/api/quote/beat', { method: 'POST', json: { prompt: 'x', quality: 'cheap' } })).j.cents, 4.5);
  assert.strictEqual((await call('/api/quote/art', { method: 'POST', json: { prompt: '' } })).s, 400);
  assert.strictEqual((await call('/api/quote/song', { method: 'POST', json: { lyrics: 'x', quality: 'cheap', duration: 180 } })).s, 400);

  // Make things
  const mk = async (kind, body) => { const r = await call('/api/jobs/' + kind, { method: 'POST', json: body }); assert.strictEqual(r.s, 200, kind + ': ' + r.t); return r.j.job.id; };
  await mk('art', { prompt: 'drummer on a roof', count: 2, aspect: '9:16', refs: [im.j.item.id] });
  await mk('art', { prompt: 'fast one', engine: 'fast', count: 1 });
  await mk('beat', { prompt: 'afro-tek 96 bpm', title: 'Tek 1' });
  await mk('stems', { item: so.j.item.id });
  await mk('upscale', { item: im.j.item.id, factor: 2 });
  await mk('voice', { item: sa.j.item.id, start: 2, name: 'Maic' });
  await waitIdle();
  let js = (await call('/api/jobs')).j.jobs;
  assert(js.every(j => j.status === 'done'), JSON.stringify(js.filter(j => j.status !== 'done')));
  const edit = fal.FAKE.calls.find(c => c.model === fal.MODELS.artEdit);
  assert(edit && edit.input.image_urls.length === 1 && edit.input.aspect_ratio === '9:16', 'references go to the edit model');
  assert.strictEqual(fal.FAKE.calls.find(c => c.model === fal.MODELS.artFast).input.image_size, 'square_hd');
  const vc = fal.FAKE.calls.find(c => c.model === fal.MODELS.voice);
  assert.match(vc.input.audio_url, /^data:audio\/mpeg;base64,/);

  const voices = (await call('/api/voices')).j.voices;
  assert.strictEqual(voices.length, 1);
  await mk('song', { lyrics: '[Verse]\nKing of the drum\n[Chorus]\nMove accordingly', prompt: 'afrobeat', voice: voices[0].id, duration: 150 });
  await waitIdle();
  const sc = fal.FAKE.calls.find(c => c.model === fal.MODELS.song);
  assert.strictEqual(sc.input.vocal_id, vc && (await Promise.resolve(require('../src/db').get('SELECT vocal_id FROM voices').vocal_id)));
  assert.strictEqual(sc.input.duration, 150); assert.strictEqual(sc.input.model, 'mureka-9.5');

  // Library
  const all = (await call('/api/items?limit=100')).j;
  const types = all.items.map(i => i.type).sort();
  assert.deepStrictEqual(types.filter(t => t === 'image').length, 5); // 1 imported + 2 + 1 fast + 1 upscale
  assert.strictEqual(types.filter(t => t === 'stem').length, 4);
  const songItem = all.items.find(i => i.type === 'song' && i.source === 'kontraband');
  assert.strictEqual(songItem.title, 'King of the drum'); assert.strictEqual(songItem.meta.voice, 'Maic');
  assert.strictEqual((await call('/api/items?type=music')).j.total, 8); // song, sample, beat, 4 stems, new song
  assert.strictEqual((await call('/api/items?source=suno')).j.total, 1);
  assert.strictEqual((await call('/api/items?q=accordingly')).j.total, 1);
  const det = (await call('/api/items/' + so.j.item.id)).j;
  assert.strictEqual(det.children.length, 4, 'stems hang off the song');
  await call('/api/items/' + so.j.item.id, { method: 'PATCH', json: { fav: true, title: 'Renamed', type: 'beat' } });
  const ch = (await call('/api/items/' + so.j.item.id)).j.item;
  assert(ch.fav && ch.title === 'Renamed' && ch.type === 'beat');
  assert.strictEqual((await call('/api/items?fav=1')).j.total, 1);
  assert.strictEqual((await call('/api/items/' + so.j.item.id, { method: 'DELETE' })).j.ok, true);
  assert.strictEqual((await call('/api/items/' + so.j.item.id)).s, 404);

  // Failures come back with a reason
  fal.FAKE.failNext = 'fal turned this down for content reasons. Try different wording.';
  await mk('beat', { prompt: 'x' });
  await waitIdle();
  js = (await call('/api/jobs')).j.jobs;
  assert.strictEqual(js[0].status, 'failed'); assert.match(js[0].error, /content reasons/);

  // Status and prompt helper
  const st = (await call('/api/status')).j;
  assert(st.spent > 0 && st.stats.bytes > 0 && st.aiReady);
  assert.match((await call('/api/upgrade', { method: 'POST', json: { kind: 'art', idea: 'a drum' } })).j.prompt, /a drum/);

  // Signed public links
  const { publicLink } = require('../src/auth');
  const link = publicLink(im.j.item.id).replace('http://localhost/kontraband', '');
  assert.strictEqual((await fetch(B + link)).status, 200);
  assert.strictEqual((await fetch(B + link.replace(/.$/, 'x'))).status, 404);

  srv.close();
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('smoke: all good');
})().catch(e => { console.error(e); process.exit(1); });
