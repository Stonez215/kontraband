// FFmpeg helpers and file-type detection.
const { execFile } = require('child_process');

function ff(args) {
  return new Promise((resolve, reject) => {
    execFile('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { timeout: 10 * 60e3 }, (err, out, errOut) => {
      if (err) reject(new Error('ffmpeg: ' + String(errOut || err.message).slice(0, 300))); else resolve();
    });
  });
}
// Length in seconds, or null.
function duration(file) {
  return new Promise(resolve => {
    execFile('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file], { timeout: 60e3 }, (err, out) => {
      const d = parseFloat(out); resolve(err || !Number.isFinite(d) ? null : d);
    });
  });
}

const TYPES = {
  png: ['image', 'image/png'], jpg: ['image', 'image/jpeg'], jpeg: ['image', 'image/jpeg'], webp: ['image', 'image/webp'], gif: ['image', 'image/gif'],
  mp3: ['audio', 'audio/mpeg'], wav: ['audio', 'audio/wav'], flac: ['audio', 'audio/flac'], m4a: ['audio', 'audio/mp4'], aac: ['audio', 'audio/aac'], ogg: ['audio', 'audio/ogg'],
  mp4: ['video', 'video/mp4'], mov: ['video', 'video/quicktime'], webm: ['video', 'video/webm'],
};
const ext = name => (/\.([a-z0-9]+)$/i.exec(String(name || '')) || [])[1]?.toLowerCase() || '';
const typeOf = name => TYPES[ext(name)] || null;
const extForMime = mime => (Object.entries(TYPES).find(([, v]) => v[1] === mime) || ['bin'])[0];

module.exports = { ff, duration, typeOf, ext, extForMime, TYPES };

// Width and height of a picture, or null.
function dims(file) {
  return new Promise(resolve => {
    execFile('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0:s=x', file], { timeout: 60e3 }, (err, out) => {
      const m = /(\d+)x(\d+)/.exec(String(out)); resolve(err || !m ? null : { w: +m[1], h: +m[2] });
    });
  });
}
module.exports.dims = dims;
