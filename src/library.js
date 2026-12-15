// The library: every image, beat, song, stem and video, made here or imported.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { FILES, TMP, newId, now, get, all, run } = require('./db');
const media = require('./media');

const hashFile = file => new Promise((resolve, reject) => {
  const h = crypto.createHash('sha256');
  fs.createReadStream(file).on('data', d => h.update(d)).on('end', () => resolve(h.digest('hex'))).on('error', reject);
});
const tmpFile = (ext = 'bin') => path.join(TMP, newId() + '.' + ext);
const filePath = item => path.join(FILES, item.file);

function move(from, to) {
  try { fs.renameSync(from, to); } catch (e) { fs.copyFileSync(from, to); fs.rmSync(from, { force: true }); }
}

// Adds a finished file. Returns { item, duplicate }. A file already in the library is not added twice.
async function add(tmp, o) {
  const hash = await hashFile(tmp);
  const dup = get('SELECT * FROM items WHERE hash = ?', hash);
  if (dup) { fs.rmSync(tmp, { force: true }); return { item: shape(dup), duplicate: true }; }
  const id = newId();
  const ext = o.ext || media.ext(o.name) || media.extForMime(o.mime);
  const file = `${id}.${ext}`;
  move(tmp, path.join(FILES, file));
  const bytes = fs.statSync(path.join(FILES, file)).size;
  run(`INSERT INTO items (id, type, title, prompt, lyrics, source, folder, file, mime, bytes, hash, parent_id, meta, fav, created)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
    id, o.type, String(o.title || 'Untitled').slice(0, 200), String(o.prompt || '').slice(0, 5000), String(o.lyrics || '').slice(0, 6000),
    o.source || 'kontraband', String(o.folder || '').slice(0, 300), file, o.mime, bytes, hash, o.parent_id || null,
    JSON.stringify(o.meta || {}), o.created || now());
  return { item: shape(get('SELECT * FROM items WHERE id = ?', id)), duplicate: false };
}

function shape(r) {
  if (!r) return null;
  let meta = {}; try { meta = JSON.parse(r.meta); } catch (e) {}
  return { id: r.id, type: r.type, title: r.title, prompt: r.prompt, lyrics: r.lyrics, source: r.source, folder: r.folder,
    mime: r.mime, bytes: r.bytes, parent_id: r.parent_id, meta, fav: !!r.fav, created: r.created };
}

const GROUPS = { music: ['beat', 'song', 'stem', 'audio'], art: ['image'], video: ['video'] };

function list({ type, source, q, fav, parent, offset = 0, limit = 60 } = {}) {
  const where = [], args = [];
  if (type && GROUPS[type]) { where.push(`type IN (${GROUPS[type].map(() => '?').join(',')})`); args.push(...GROUPS[type]); }
  else if (type) { where.push('type = ?'); args.push(type); }
  if (source) { where.push('source = ?'); args.push(source); }
  if (fav) where.push('fav = 1');
  if (parent) { where.push('parent_id = ?'); args.push(parent); }
  if (q) { where.push('(title LIKE ? OR prompt LIKE ? OR lyrics LIKE ? OR folder LIKE ?)'); const l = `%${q}%`; args.push(l, l, l, l); }
  const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const total = get(`SELECT COUNT(*) n FROM items ${w}`, ...args).n;
  const rows = all(`SELECT * FROM items ${w} ORDER BY created DESC, rowid DESC LIMIT ? OFFSET ?`, ...args, Math.min(200, limit), Math.max(0, offset));
  return { total, items: rows.map(shape) };
}
const one = id => shape(get('SELECT * FROM items WHERE id = ?', id));
const raw = id => get('SELECT * FROM items WHERE id = ?', id);

function update(id, o) {
  if (o.title !== undefined) run('UPDATE items SET title = ? WHERE id = ?', String(o.title).slice(0, 200) || 'Untitled', id);
  if (o.fav !== undefined) run('UPDATE items SET fav = ? WHERE id = ?', o.fav ? 1 : 0, id);
  if (o.type !== undefined && ['beat', 'song', 'audio'].includes(o.type)) {
    const r = raw(id); if (r && ['beat', 'song', 'audio'].includes(r.type)) run('UPDATE items SET type = ? WHERE id = ?', o.type, id);
  }
  if (o.lyrics !== undefined) run('UPDATE items SET lyrics = ? WHERE id = ?', String(o.lyrics).slice(0, 6000), id);
  return one(id);
}

function remove(id) {
  const r = raw(id);
  if (!r) return false;
  run('UPDATE items SET parent_id = NULL WHERE parent_id = ?', id);
  run('DELETE FROM items WHERE id = ?', id);
  fs.rmSync(path.join(FILES, r.file), { force: true });
  return true;
}

function stats() {
  const rows = all('SELECT type, COUNT(*) n, SUM(bytes) b FROM items GROUP BY type');
  const by = {}; let bytes = 0;
  for (const r of rows) { by[r.type] = r.n; bytes += r.b || 0; }
  let free = null;
  try { const s = fs.statfsSync(FILES); free = s.bavail * s.bsize; } catch (e) {}
  return { by, bytes, free };
}

module.exports = { add, list, one, raw, update, remove, stats, filePath, tmpFile, hashFile };
