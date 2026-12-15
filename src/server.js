// KontraBand: private art and music studio. One owner, one password.
const fs = require('fs');
const path = require('path');
const express = require('express');
const auth = require('./auth');
const lib = require('./library');
const jobs = require('./jobs');
const fal = require('./fal');
const ai = require('./ai');
const media = require('./media');
const { all, get, run } = require('./db');

const BASE = auth.base();
const PUB = path.join(__dirname, '..', 'public');
const MAX_UPLOAD = (parseInt(process.env.MAX_UPLOAD_MB, 10) || 95) * 1024 * 1024;
const SOURCES = ['midjourney', 'suno', 'higgsfield', 'other'];

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', true);
const r = express.Router();
const page = name => (req, res) => res.set('Cache-Control', 'no-store').sendFile(path.join(PUB, name));

app.use((req, res, next) => {
  res.set('X-Content-Type-Options', 'nosniff');
  res.set('Referrer-Policy', 'same-origin');
  res.set('X-Frame-Options', 'DENY');
  next();
});

r.get('/health', (req, res) => res.json({ ok: true }));
r.get('/', (req, res, next) => auth.signedIn(req) ? page('index.html')(req, res, next) : page('login.html')(req, res, next));
r.use(express.static(PUB, { index: false, maxAge: '1h' }));

r.post('/api/login', express.json({ limit: '10kb' }), (req, res) => {
  if (auth.tooMany(req.ip)) return res.status(429).json({ error: 'Too many tries. Wait 15 minutes.' });
  if (!auth.checkPassword(req.body && req.body.password)) return res.status(401).json({ error: 'Wrong password.' });
  auth.setCookie(res, auth.makeSession(), auth.MAX_AGE);
  res.json({ ok: true });
});
r.post('/api/logout', (req, res) => { auth.setCookie(res, '', 0); res.json({ ok: true }); });

// Short-lived links fal uses to fetch our files. No sign-in, but signed and expiring.
r.get('/pub/:id/:e/:s', (req, res) => {
  if (!auth.validLink(req.params.id, req.params.e, req.params.s)) return res.status(404).end();
  const it = lib.raw(req.params.id);
  if (!it) return res.status(404).end();
  res.type(it.mime).sendFile(lib.filePath(it));
});

// Everything below needs the owner signed in.
r.use((req, res, next) => auth.signedIn(req) ? next() : res.status(401).json({ error: 'Sign in again.' }));

r.get('/f/:id', (req, res) => {
  const it = lib.raw(req.params.id);
  if (!it) return res.status(404).end();
  if (req.query.dl) {
    const name = (it.title.replace(/[^\p{L}\p{N} ._-]+/gu, '').trim() || 'file') + '.' + it.file.split('.').pop();
    res.attachment(name);
  }
  res.set('Cache-Control', 'private, max-age=86400').type(it.mime).sendFile(lib.filePath(it));
});

const ok = fn => async (req, res) => {
  try { await fn(req, res); } catch (e) {
    if (e instanceof jobs.InputError) return res.status(400).json({ error: e.message });
    console.error(req.method, req.path, e);
    res.status(500).json({ error: e.message || 'Something went wrong.' });
  }
};

r.get('/api/status', ok(async (req, res) => {
  res.json({ stats: lib.stats(), spent: jobs.spentThisMonth(), balance: await fal.balance(), aiReady: ai.ready(),
    falReady: fal.fakeMode() || !!process.env.FAL_KEY, aspects: jobs.ASPECTS, maxUploadMb: Math.floor(MAX_UPLOAD / 1048576) });
}));

r.get('/api/items', ok((req, res) => {
  const q = req.query;
  res.json(lib.list({ type: q.type, source: q.source, q: String(q.q || '').slice(0, 100), fav: q.fav === '1', parent: q.parent,
    offset: parseInt(q.offset, 10) || 0, limit: parseInt(q.limit, 10) || 60 }));
}));
r.get('/api/items/:id', ok((req, res) => {
  const it = lib.one(req.params.id);
  if (!it) return res.status(404).json({ error: 'Not found.' });
  res.json({ item: it, children: lib.list({ parent: it.id, limit: 50 }).items });
}));
r.patch('/api/items/:id', express.json({ limit: '50kb' }), ok((req, res) => {
  if (!lib.raw(req.params.id)) return res.status(404).json({ error: 'Not found.' });
  res.json({ item: lib.update(req.params.id, req.body || {}) });
}));
r.delete('/api/items/:id', ok((req, res) => {
  if (get('SELECT 1 FROM voices WHERE sample_item = ?', req.params.id)) run('UPDATE voices SET sample_item = NULL WHERE sample_item = ?', req.params.id);
  res.json({ ok: lib.remove(req.params.id) });
}));

// Import one file. The body is the file itself; details ride in the address.
r.put('/api/import', ok(async (req, res) => {
  const name = String(req.query.name || '').slice(0, 300);
  const t = media.typeOf(name);
  if (!t) return res.status(400).json({ error: 'Not a picture, audio or video file.', skipped: true });
  const len = parseInt(req.headers['content-length'], 10);
  if (len > MAX_UPLOAD) return res.status(413).json({ error: `Bigger than ${Math.floor(MAX_UPLOAD / 1048576)} MB.`, skipped: true });
  const source = SOURCES.includes(req.query.source) ? req.query.source : 'other';
  let type = t[0];
  if (type === 'audio' && ['beat', 'song'].includes(req.query.as)) type = req.query.as;
  const mtime = parseInt(req.query.mtime, 10);
  const tmp = lib.tmpFile(media.ext(name));
  await new Promise((resolve, reject) => {
    let n = 0, done = false;
    const out = fs.createWriteStream(tmp);
    const fail = e => { if (done) return; done = true; out.destroy(); fs.rmSync(tmp, { force: true }); reject(e); };
    req.on('data', c => { n += c.length; if (n > MAX_UPLOAD) { req.unpipe(out); fail(Object.assign(new jobs.InputError('File too big.'), {})); } });
    req.on('error', fail);
    out.on('error', fail);
    out.on('finish', () => { if (!done) { done = true; resolve(); } });
    req.pipe(out);
  });
  const { item, duplicate } = await lib.add(tmp, {
    type, mime: t[1], name, title: name.replace(/\.[^.]+$/, ''), source,
    folder: String(req.query.folder || '').slice(0, 300),
    created: mtime > 0 && mtime < Date.now() + 864e5 ? mtime : undefined,
  });
  res.json({ item, duplicate });
}));

r.post('/api/quote/:kind', express.json({ limit: '100kb' }), ok(async (req, res) => {
  const p = await jobs.plan(req.params.kind, req.body || {});
  res.json({ cents: p.cents });
}));
r.post('/api/jobs/:kind', express.json({ limit: '100kb' }), ok(async (req, res) => {
  if (!fal.fakeMode() && !process.env.FAL_KEY) return res.status(400).json({ error: 'FAL_KEY is missing in the .env file on the server.' });
  res.json({ job: await jobs.create(req.params.kind, req.body || {}) });
}));
r.get('/api/jobs', ok((req, res) => res.json({ jobs: jobs.recent(40) })));

r.post('/api/upgrade', express.json({ limit: '20kb' }), ok(async (req, res) => {
  try { res.json({ prompt: await ai.upgrade(req.body && req.body.kind, req.body && req.body.idea) }); }
  catch (e) { res.status(400).json({ error: e.message }); }
}));

r.get('/api/voices', ok((req, res) => res.json({ voices: all('SELECT id, name, sample_item, created FROM voices ORDER BY created DESC') })));
r.patch('/api/voices/:id', express.json({ limit: '10kb' }), ok((req, res) => {
  const name = String((req.body && req.body.name) || '').trim().slice(0, 60);
  if (!name) return res.status(400).json({ error: 'Type a name.' });
  run('UPDATE voices SET name = ? WHERE id = ?', name, req.params.id);
  res.json({ ok: true });
}));
r.delete('/api/voices/:id', ok((req, res) => { run('DELETE FROM voices WHERE id = ?', req.params.id); res.json({ ok: true }); }));

// /kontraband (no slash) goes to /kontraband/ so the page's relative links work.
app.get(BASE, (req, res, next) => req.originalUrl.split('?')[0] === BASE ? res.redirect(301, BASE + '/') : next());
app.use(BASE, r);
app.get('/', (req, res) => res.redirect(BASE + '/'));

if (require.main === module) {
  if ((process.env.ADMIN_PASSWORD || '').length < 8) console.warn('ADMIN_PASSWORD is missing or shorter than 8 characters: nobody can sign in.');
  if (!process.env.FAL_KEY && !fal.fakeMode()) console.warn('FAL_KEY is missing: making things is off until it is set.');
  jobs.startup();
  const port = parseInt(process.env.PORT, 10) || 3100;
  app.listen(port, () => console.log(`KontraBand on :${port}${BASE}`));
}
module.exports = app;
