'use strict';
// Shared paths and helpers for phone.js, desktop.js and tts.js. Every path can be overridden by an env var.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const LOCAL = process.env.LOCALAPPDATA || path.join(require('os').homedir(), 'AppData', 'Local');

const cfg = {
  outDir: process.env.CAPTURE_OUT || path.join(__dirname, 'out'),
  adb: process.env.ADB_PATH || path.join(LOCAL, 'Programs', 'Android', 'platform-tools', 'adb.exe'),
  // Remote adb server (the emulator runs on another laptop). Set ADB_HOST="" to use a local adb server.
  adbHost: process.env.ADB_HOST === undefined ? '10.101.202.80' : process.env.ADB_HOST,
  adbPort: process.env.ADB_PORT || '5037',
  adbSerial: process.env.ADB_SERIAL || 'emulator-5556',
  ffmpegDir: process.env.FFMPEG_DIR || path.join(LOCAL, 'Programs', 'ffmpeg'),
  sfOrg: process.env.SF_ORG || 'Demo',
};
cfg.ffmpeg = path.join(cfg.ffmpegDir, process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
cfg.ffprobe = path.join(cfg.ffmpegDir, process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe');

function outPath(sub, file) {
  const d = path.join(cfg.outDir, sub);
  fs.mkdirSync(d, { recursive: true });
  return path.join(d, file);
}

// Media duration/size/streams (ffprobe), or null.
function probe(file) {
  try {
    const raw = execFileSync(cfg.ffprobe, ['-v', 'error', '-show_entries', 'format=duration,size:stream=codec_type,codec_name,width,height,nb_frames,avg_frame_rate', '-of', 'json', file], { encoding: 'utf8' });
    const j = JSON.parse(raw);
    return {
      durationSec: j.format && j.format.duration ? Math.round(parseFloat(j.format.duration) * 1000) / 1000 : null,
      sizeBytes: j.format && j.format.size ? parseInt(j.format.size, 10) : null,
      streams: (j.streams || []).map((s) => ({ type: s.codec_type, codec: s.codec_name, width: s.width, height: s.height, frames: s.nb_frames, fps: s.avg_frame_rate })),
    };
  } catch (e) {
    return null;
  }
}

const safeName = (s) => String(s).replace(/[^A-Za-z0-9._-]+/g, '_').replace(/^_+|_+$/g, '') || 'capture';

// The script's leading // comment block (after the shebang and 'use strict'), as help text.
function usageOf(file) {
  const out = [];
  for (const l of fs.readFileSync(file, 'utf8').split(/\r?\n/).slice(2)) {
    if (!l.startsWith('//')) break;
    out.push(l.replace(/^\/\/ ?/, ''));
  }
  return out.join('\n');
}

module.exports = { cfg, outPath, probe, safeName, usageOf };
