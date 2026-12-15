// KontraBand screens. Plain JavaScript, no build step.
'use strict';
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = c => c < 100 ? `${Math.round(c * 10) / 10}¢` : `$${(c / 100).toFixed(2)}`;
const size = b => b > 1e9 ? (b / 1e9).toFixed(1) + ' GB' : b > 1e6 ? (b / 1e6).toFixed(1) + ' MB' : Math.round(b / 1e3) + ' KB';
const MUSIC = ['beat', 'song', 'stem', 'audio'];
let STATUS = {};
let VOICES = [];

async function api(path, opts = {}) {
  const o = Object.assign({}, opts);
  if (o.json !== undefined) { o.body = JSON.stringify(o.json); o.headers = Object.assign({ 'content-type': 'application/json' }, o.headers); delete o.json; }
  const r = await fetch(path, o);
  if (r.status === 401) { location.reload(); throw new Error('Signed out.'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(j.error || 'Something went wrong.'), j);
  return j;
}
let toastTimer;
function toast(msg, bad) {
  const t = $('#toast'); t.textContent = msg; t.classList.toggle('bad', !!bad); t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), bad ? 6000 : 3000);
}
async function busy(btn, fn) {
  const was = btn.disabled; btn.disabled = true;
  try { return await fn(); } catch (e) { toast(e.message, true); } finally { btn.disabled = was; }
}

// ---------- tabs ----------
function showTab(name) {
  $$('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === name));
  $$('.tab').forEach(t => t.classList.toggle('on', t.id === 'tab-' + name));
  try { localStorage.setItem('kb-tab', name); } catch (e) {}
  if (name === 'library') loadLibrary(true);
  if (name === 'import') loadStatus();
}
$('#tabs').addEventListener('click', e => { const b = e.target.closest('button'); if (b) showTab(b.dataset.tab); });
$('#logout').addEventListener('click', async () => { await api('api/logout', { method: 'POST' }); location.reload(); });

// ---------- status ----------
async function loadStatus() {
  STATUS = await api('api/status');
  const bal = STATUS.balance == null ? '' : `fal balance <b>$${STATUS.balance.toFixed(2)}</b><br>`;
  $('#money').innerHTML = `${bal}This month <b>${money(STATUS.spent)}</b>`;
  $$('.ai-only').forEach(b => b.classList.toggle('hidden', !STATUS.aiReady));
  const s = STATUS.stats;
  const n = t => s.by[t] || 0;
  $('#storage').innerHTML = `${n('image')} pictures, ${n('beat')} beats, ${n('song')} songs, ${n('audio')} other audio, ${n('stem')} stems, ${n('video')} videos.<br>
    Using <b>${size(s.bytes)}</b>${s.free != null ? `. Free space on the server: <b>${size(s.free)}</b>` : ''}.`;
  $('#imp-limit').textContent = `Each file can be up to ${STATUS.maxUploadMb} MB.`;
  if (!STATUS.falReady) toast('FAL_KEY is missing on the server, so making things is off.', true);
}
function fillAspects() {
  const sel = $('#art-aspect');
  const names = { '1:1': 'Square 1:1', '16:9': 'Wide 16:9', '9:16': 'Tall 9:16', '4:3': '4:3', '3:4': '3:4', '3:2': '3:2', '2:3': '2:3', '21:9': 'Cinema 21:9', '4:5': 'Post 4:5' };
  sel.innerHTML = Object.entries(names).map(([v, n]) => `<option value="${v}">${n}</option>`).join('');
}

// ---------- cards ----------
function thumb(it) {
  if (it.type === 'image') return `<div class="thumb"><img loading="lazy" src="f/${it.id}" alt=""></div>`;
  if (it.type === 'video') return `<div class="thumb"><video src="f/${it.id}#t=0.5" preload="metadata" muted></video></div>`;
  return `<div class="thumb">${esc(it.type.toUpperCase())}</div>`;
}
function card(it) {
  return `<button class="card" data-id="${it.id}" type="button">${thumb(it)}<span class="tag">${esc(it.source === 'kontraband' ? it.type : it.source)}</span>${it.fav ? '<span class="star">★</span>' : ''}<div class="cap">${esc(it.title)}</div></button>`;
}
function track(it) {
  const sub = [it.type, it.source !== 'kontraband' ? it.source : '', it.meta && it.meta.voice ? 'voice: ' + it.meta.voice : ''].filter(Boolean).join(' · ');
  return `<div class="track"><div><div class="name">${it.fav ? '★ ' : ''}${esc(it.title)}</div><div class="sub">${esc(sub)}</div></div>
    <button class="btn ghost small" data-open="${it.id}" type="button">More</button>
    <audio controls preload="none" src="f/${it.id}"></audio></div>`;
}
document.addEventListener('click', e => {
  const c = e.target.closest('.card[data-id]');
  if (c && !c.closest('#picker')) return openItem(c.dataset.id);
  const o = e.target.closest('[data-open]');
  if (o) openItem(o.dataset.open);
});

async function loadLatest() {
  const [a, m] = await Promise.all([api('api/items?type=image&limit=12'), api('api/items?type=music&limit=10')]);
  $('#art-latest').innerHTML = a.items.map(card).join('') || '<p class="muted">Nothing yet.</p>';
  $('#music-latest').innerHTML = m.items.map(track).join('') || '<p class="muted">Nothing yet.</p>';
}

// ---------- making things ----------
async function quoteLabel(btn, kind, body, verb) {
  try { const q = await api('api/quote/' + kind, { method: 'POST', json: body }); btn.textContent = `${verb} · about ${money(q.cents)}`; }
  catch (e) { btn.textContent = verb; }
}
async function start(kind, body, btn, confirmOver = 100) {
  return busy(btn, async () => {
    const q = await api('api/quote/' + kind, { method: 'POST', json: body });
    if (q.cents >= confirmOver && !confirm(`This costs about ${money(q.cents)} on fal. Go ahead?`)) return;
    await api('api/jobs/' + kind, { method: 'POST', json: body });
    toast('Started. It shows in the box at the bottom.');
    pollJobs(true);
    return true;
  });
}

// Art
let refs = [];
const artBody = () => ({ prompt: $('#art-prompt').value, engine: $('#art-engine').value, aspect: $('#art-aspect').value, count: $('#art-count').value, resolution: $('#art-res').value, refs: refs.map(r => r.id) });
function drawRefs() {
  $('#art-refs').innerHTML = refs.map((r, i) => `<div class="ref" style="background-image:url('f/${r.id}')"><button data-rm="${i}" type="button" aria-label="Remove">×</button></div>`).join('');
  artQuote();
}
$('#art-refs').addEventListener('click', e => { const b = e.target.closest('[data-rm]'); if (b) { refs.splice(+b.dataset.rm, 1); drawRefs(); } });
function artQuote() {
  $$('.pro-only').forEach(el => el.classList.toggle('hidden', $('#art-engine').value !== 'pro'));
  const n = +$('#art-count').value;
  quoteLabel($('#art-go'), 'art', Object.assign(artBody(), { prompt: 'x' }), `Make ${n} picture${n > 1 ? 's' : ''}`);
}
['#art-engine', '#art-count', '#art-res', '#art-aspect'].forEach(s => $(s).addEventListener('change', artQuote));
$('#art-go').addEventListener('click', () => start('art', artBody(), $('#art-go')));
$('#art-upgrade').addEventListener('click', e => busy(e.target, async () => {
  const j = await api('api/upgrade', { method: 'POST', json: { kind: 'art', idea: $('#art-prompt').value } });
  $('#art-prompt').value = j.prompt;
}));
$('#art-ref-up').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try { const j = await uploadOne(f, { source: 'other', folder: 'Reference pictures' }); refs.push(j.item); drawRefs(); }
  catch (err) { toast(err.message, true); }
});
$('#art-ref-lib').addEventListener('click', () => openPicker());

// Picker for reference pictures
let pickerSel = new Set();
async function openPicker() {
  pickerSel = new Set(refs.map(r => r.id));
  const j = await api('api/items?type=image&limit=120');
  $('#picker-grid').innerHTML = j.items.map(card).join('') || '<p class="muted">No pictures yet.</p>';
  $$('#picker-grid .card').forEach(c => c.classList.toggle('picked', pickerSel.has(c.dataset.id)));
  $('#picker').showModal();
}
$('#picker-grid').addEventListener('click', e => {
  const c = e.target.closest('.card'); if (!c) return;
  const id = c.dataset.id;
  if (pickerSel.has(id)) pickerSel.delete(id); else if (pickerSel.size < 8) pickerSel.add(id); else toast('Up to 8 reference pictures.', true);
  c.classList.toggle('picked', pickerSel.has(id));
});
$('#picker-done').addEventListener('click', () => { refs = [...pickerSel].map(id => ({ id })); drawRefs(); $('#picker').close(); });

// Music
$('#music-mode').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  $$('#music-mode button').forEach(x => x.classList.toggle('on', x === b));
  $('#beat-panel').classList.toggle('hidden', b.dataset.m !== 'beat');
  $('#song-panel').classList.toggle('hidden', b.dataset.m !== 'song');
  songQuote();
});
const beatBody = () => ({ title: $('#beat-title').value, prompt: $('#beat-prompt').value, quality: $('#beat-quality').value, format: $('#beat-format').value });
function beatQuote() { quoteLabel($('#beat-go'), 'beat', Object.assign(beatBody(), { prompt: 'x' }), 'Make the beat'); }
$('#beat-quality').addEventListener('change', beatQuote);
$('#beat-go').addEventListener('click', () => start('beat', beatBody(), $('#beat-go')));
$('#beat-upgrade').addEventListener('click', e => busy(e.target, async () => {
  const j = await api('api/upgrade', { method: 'POST', json: { kind: 'beat', idea: $('#beat-prompt').value } });
  $('#beat-prompt').value = j.prompt;
}));
function songBody() {
  const v = $('#song-voice').value;
  return { title: $('#song-title').value, lyrics: $('#song-lyrics').value, prompt: $('#song-prompt').value, quality: $('#song-quality').value,
    duration: $('#song-length').value, format: $('#song-format').value,
    gender: ['male', 'female'].includes(v) ? v : '', voice: v.startsWith('v:') ? v.slice(2) : '' };
}
function songQuote() {
  $('#song-length').disabled = $('#song-quality').value !== 'best';
  if ($('#song-length').disabled) $('#song-length').value = '';
  const b = songBody(); if (!b.lyrics.trim() && !b.prompt.trim()) b.prompt = 'x';
  quoteLabel($('#song-go'), 'song', b, 'Make the song');
}
['#song-quality', '#song-voice', '#song-length'].forEach(s => $(s).addEventListener('change', songQuote));
let songT; $('#song-lyrics').addEventListener('input', () => { clearTimeout(songT); songT = setTimeout(songQuote, 600); });
$('#song-go').addEventListener('click', () => start('song', songBody(), $('#song-go')));

// Voice
async function loadVoices() {
  VOICES = (await api('api/voices')).voices;
  const keep = $('#song-voice').value;
  $('#song-voice').innerHTML = '<option value="">Any voice</option><option value="male">Male</option><option value="female">Female</option>' +
    VOICES.map(v => `<option value="v:${v.id}">My voice: ${esc(v.name)}</option>`).join('');
  if ([...$('#song-voice').options].some(o => o.value === keep)) $('#song-voice').value = keep;
  $('#voice-list').innerHTML = VOICES.map(v => `<div class="li"><span class="grow">${esc(v.name)}</span>
    ${v.sample_item ? `<button class="btn ghost small" data-open="${v.sample_item}" type="button">Sample</button>` : ''}
    <button class="btn ghost small" data-vren="${v.id}" type="button">Rename</button>
    <button class="btn ghost small danger" data-vdel="${v.id}" type="button">Delete</button></div>`).join('') || '<p class="muted">No voices yet.</p>';
}
$('#voice-list').addEventListener('click', async e => {
  const ren = e.target.closest('[data-vren]'), del = e.target.closest('[data-vdel]');
  try {
    if (ren) { const v = VOICES.find(x => x.id === ren.dataset.vren); const n = prompt('New name', v.name); if (n) { await api('api/voices/' + v.id, { method: 'PATCH', json: { name: n } }); loadVoices(); } }
    if (del && confirm('Delete this voice? You would pay again to clone it.')) { await api('api/voices/' + del.dataset.vdel, { method: 'DELETE' }); loadVoices(); }
  } catch (err) { toast(err.message, true); }
});
let sampleId = null;
$('#voice-up').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  try {
    toast('Uploading…');
    const j = await uploadOne(f, { source: 'other', folder: 'Voice samples' });
    sampleId = j.item.id;
    $('#voice-audio').src = 'f/' + sampleId;
    $('#voice-sample').classList.remove('hidden');
    toast('Uploaded. Pick the start point and press Clone.');
  } catch (err) { toast(err.message, true); }
});
$('#voice-go').addEventListener('click', () => {
  if (!sampleId) return toast('Upload a recording first.', true);
  start('voice', { item: sampleId, start: $('#voice-start').value, name: $('#voice-name').value }, $('#voice-go'));
});

// ---------- library ----------
let libOffset = 0, libType = '';
async function loadLibrary(reset) {
  if (reset) libOffset = 0;
  const p = new URLSearchParams({ offset: libOffset, limit: 60 });
  if (libType === 'fav') p.set('fav', '1'); else if (libType) p.set('type', libType);
  if ($('#lib-source').value) p.set('source', $('#lib-source').value);
  if ($('#lib-q').value.trim()) p.set('q', $('#lib-q').value.trim());
  const j = await api('api/items?' + p);
  const html = j.items.map(card).join('');
  if (reset) $('#lib-grid').innerHTML = html || '<p class="muted">Nothing here.</p>'; else $('#lib-grid').insertAdjacentHTML('beforeend', html);
  libOffset += j.items.length;
  $('#lib-count').textContent = `${j.total} item${j.total === 1 ? '' : 's'}`;
  $('#lib-more').classList.toggle('hidden', libOffset >= j.total);
}
$('#lib-type').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  libType = b.dataset.t; $$('#lib-type button').forEach(x => x.classList.toggle('on', x === b)); loadLibrary(true);
});
$('#lib-source').addEventListener('change', () => loadLibrary(true));
let qT; $('#lib-q').addEventListener('input', () => { clearTimeout(qT); qT = setTimeout(() => loadLibrary(true), 300); });
$('#lib-more').addEventListener('click', () => loadLibrary(false));

async function openItem(id) {
  const { item: it, children } = await api('api/items/' + id);
  const m = it.type === 'image' ? `<img src="f/${it.id}" alt="">` : it.type === 'video' ? `<video src="f/${it.id}" controls playsinline></video>` : `<audio src="f/${it.id}" controls autoplay></audio>`;
  const isAudio = MUSIC.includes(it.type) && it.type !== 'stem';
  $('#detail-body').innerHTML = `<div class="detail">
    <div class="detail-media">${m}</div>
    <label for="d-title">Name</label><input id="d-title" value="${esc(it.title)}" maxlength="200">
    <p class="hint">${esc(it.type)} · ${esc(it.source)}${it.folder ? ' · ' + esc(it.folder) : ''} · ${size(it.bytes)} · ${new Date(it.created).toLocaleDateString()}${it.meta && it.meta.voice ? ' · voice: ' + esc(it.meta.voice) : ''}</p>
    ${it.prompt ? `<label>Prompt</label><pre>${esc(it.prompt)}</pre>` : ''}
    ${it.lyrics ? `<label>Lyrics</label><pre>${esc(it.lyrics)}</pre>` : ''}
    <div class="row">
      <a class="btn small" href="f/${it.id}?dl=1">Download</a>
      <button class="btn ghost small" data-act="fav" type="button">${it.fav ? '★ Unfavorite' : '☆ Favorite'}</button>
      ${it.type === 'image' ? `<button class="btn ghost small" data-act="ref" type="button">Use as reference</button>
        <button class="btn ghost small" data-act="up2" type="button">Upscale 2x</button><button class="btn ghost small" data-act="up4" type="button">Upscale 4x</button>
        <button class="btn ghost small" data-act="reuse" type="button">Reuse prompt</button>` : ''}
      ${isAudio ? `<button class="btn ghost small" data-act="stems" type="button">Split into stems</button>` : ''}
      ${['beat', 'song', 'audio'].includes(it.type) ? `<select id="d-kind" aria-label="Kind"><option value="beat">Beat</option><option value="song">Song</option><option value="audio">Unsorted</option></select>` : ''}
      <button class="btn ghost small danger" data-act="del" type="button">Delete</button>
      <button class="btn small" data-act="close" type="button">Close</button>
    </div>
    ${children.length ? `<h3>Made from this</h3><div class="tracks">${children.map(c => c.type === 'image' ? card(c) : track(c)).join('')}</div>` : ''}
  </div>`;
  if ($('#d-kind')) $('#d-kind').value = it.type;
  const d = $('#detail');
  if (!d.open) d.showModal();
  const save = async o => { await api('api/items/' + it.id, { method: 'PATCH', json: o }); };
  $('#d-title').addEventListener('change', e => save({ title: e.target.value }).then(() => toast('Saved.')).catch(err => toast(err.message, true)));
  if ($('#d-kind')) $('#d-kind').addEventListener('change', e => save({ type: e.target.value }).then(() => toast('Saved.')).catch(err => toast(err.message, true)));
  $('#detail-body').querySelector('.row').addEventListener('click', async e => {
    const b = e.target.closest('[data-act]'); if (!b) return;
    const a = b.dataset.act;
    if (a === 'close') return d.close();
    if (a === 'fav') { await save({ fav: !it.fav }); return openItem(it.id); }
    if (a === 'ref') { if (!refs.some(r => r.id === it.id)) refs.push({ id: it.id }); drawRefs(); d.close(); $('#art-engine').value = 'pro'; showTab('art'); return toast('Added as a reference picture.'); }
    if (a === 'reuse') { $('#art-prompt').value = it.prompt; d.close(); showTab('art'); return; }
    if (a === 'up2' || a === 'up4') return start('upscale', { item: it.id, factor: a === 'up2' ? 2 : 4 }, b, 50);
    if (a === 'stems') return start('stems', { item: it.id }, b);
    if (a === 'del' && confirm('Delete this for good?')) {
      await busy(b, async () => { await api('api/items/' + it.id, { method: 'DELETE' }); d.close(); toast('Deleted.'); refreshViews(); });
    }
  });
}
$('#detail').addEventListener('close', () => { $$('#detail audio, #detail video').forEach(x => x.pause()); });
$('#detail').addEventListener('click', e => { if (e.target === $('#detail')) $('#detail').close(); });

// ---------- import ----------
function uploadOne(file, o) {
  return new Promise((resolve, reject) => {
    const p = new URLSearchParams({ name: file.name, source: o.source, as: o.as || 'audio', folder: o.folder || '', mtime: file.lastModified || '' });
    const x = new XMLHttpRequest();
    x.open('PUT', 'api/import?' + p);
    x.onload = () => { let j = {}; try { j = JSON.parse(x.responseText); } catch (e) {} if (x.status === 200) resolve(j); else reject(Object.assign(new Error(j.error || `Upload failed (${x.status}).`), j)); };
    x.onerror = () => reject(new Error('Upload failed (connection).'));
    x.send(file);
  });
}
let stopImport = false;
async function importFiles(list) {
  const ok = /\.(png|jpe?g|webp|gif|mp3|wav|flac|m4a|aac|ogg|mp4|mov|webm)$/i;
  const files = [...list].filter(f => ok.test(f.name));
  const ignored = list.length - files.length;
  if (!files.length) return toast('No pictures, audio or video in there.', true);
  const source = $('#imp-source').value, as = $('#imp-as').value, max = (STATUS.maxUploadMb || 95) * 1048576;
  let added = 0, dup = 0, bad = 0, done = 0;
  stopImport = false;
  $('#imp-stop').classList.remove('hidden');
  $('#imp-problems').innerHTML = '';
  $('#imp-progress').classList.remove('hidden');
  const show = () => {
    $('#imp-bar').style.width = (100 * done / files.length) + '%';
    $('#imp-text').textContent = `${done} of ${files.length} done · ${added} added · ${dup} already here · ${bad} problems${ignored ? ` · ${ignored} other files ignored` : ''}`;
  };
  const problem = (f, why) => { bad++; $('#imp-problems').insertAdjacentHTML('beforeend', `<li>${esc(f.webkitRelativePath || f.name)}: ${esc(why)}</li>`); };
  show();
  let i = 0;
  const worker = async () => {
    while (i < files.length && !stopImport) {
      const f = files[i++];
      const folder = (f.webkitRelativePath || '').split('/').slice(0, -1).join('/');
      if (f.size > max) problem(f, `bigger than ${STATUS.maxUploadMb} MB`);
      else {
        try { const j = await uploadOne(f, { source, as, folder }); if (j.duplicate) dup++; else added++; }
        catch (e) { problem(f, e.message); }
      }
      done++; show();
    }
  };
  await Promise.all([worker(), worker()]);
  $('#imp-stop').classList.add('hidden');
  toast(stopImport ? 'Import stopped.' : `Import finished: ${added} added.`);
  loadStatus(); refreshViews();
}
$('#imp-files').addEventListener('change', e => { const l = [...e.target.files]; e.target.value = ''; importFiles(l); });
$('#imp-folder').addEventListener('change', e => { const l = [...e.target.files]; e.target.value = ''; importFiles(l); });
$('#imp-stop').addEventListener('click', () => { stopImport = true; });

// ---------- jobs tray ----------
const KIND = { art: 'Art', upscale: 'Upscale', beat: 'Beat', song: 'Song', stems: 'Stems', voice: 'Voice' };
let pollT = null, seenDone = null, trayWasActive = null;
async function pollJobs(force) {
  clearTimeout(pollT);
  let jobs;
  try { jobs = (await api('api/jobs')).jobs; } catch (e) { pollT = setTimeout(pollJobs, 8000); return; }
  const active = jobs.filter(j => j.status === 'queued' || j.status === 'working');
  const recent = jobs.filter(j => !['queued', 'working'].includes(j.status) && Date.now() - (j.finished || 0) < 30 * 60e3);
  const finishedIds = new Set(jobs.filter(j => j.status === 'done' || j.status === 'failed').map(j => j.id));
  if (seenDone) {
    const fresh = jobs.filter(j => finishedIds.has(j.id) && !seenDone.has(j.id));
    if (fresh.length) {
      refreshViews();
      if (fresh.some(j => j.kind === 'voice')) loadVoices();
      const f = fresh.find(j => j.status === 'failed');
      toast(f ? `${KIND[f.kind]} failed: ${f.error}` : `${KIND[fresh[0].kind]} is ready.`, !!f);
      loadStatus();
    }
  }
  seenDone = finishedIds;
  const show = active.concat(recent).slice(0, 12);
  $('#tray').classList.toggle('hidden', !show.length);
  // Open while something is working; tuck away to a small button once all is finished.
  if (active.length && !trayWasActive) $('#tray').classList.remove('collapsed');
  if (!active.length && trayWasActive !== false) $('#tray').classList.add('collapsed');
  trayWasActive = active.length > 0;
  $('#tray-head').innerHTML = active.length ? `<span class="spin"></span> ${active.length} working…` : 'Recent jobs';
  $('#tray-list').innerHTML = show.map(j => `<li class="${j.status}"><span>${esc(KIND[j.kind])}: ${esc(j.label)}${j.status === 'failed' ? `<span class="why">${esc(j.error)}</span>` : ''}</span>
    <span class="st">${j.status === 'done' ? `done · ${money(j.cents)}` : j.status}</span></li>`).join('');
  if (active.length || force) pollT = setTimeout(pollJobs, active.length ? 3000 : 15000);
}
$('#tray-head').addEventListener('click', () => $('#tray').classList.toggle('collapsed'));

function refreshViews() {
  loadLatest().catch(() => {});
  if ($('#tab-library').classList.contains('on')) loadLibrary(true).catch(() => {});
}

// ---------- start ----------
(async () => {
  fillAspects();
  try { await loadStatus(); } catch (e) { toast(e.message, true); }
  let tab = 'art'; try { tab = localStorage.getItem('kb-tab') || 'art'; } catch (e) {}
  showTab(['art', 'music', 'voice', 'library', 'import'].includes(tab) ? tab : 'art');
  await Promise.all([loadLatest(), loadVoices()]).catch(e => toast(e.message, true));
  artQuote(); beatQuote(); songQuote();
  pollJobs(true);
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
