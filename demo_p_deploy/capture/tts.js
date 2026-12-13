#!/usr/bin/env node
'use strict';
// Narration via Microsoft Edge "Read aloud" neural voices (msedge-tts; no key, no account).
// Only the narration text is sent to the service.
//
//   node tts.js synth <lines.json|lines.txt> [--voice en-US-AndrewMultilingualNeural] [--rate +0%] [--pitch +0Hz]
//                     [--out <dir>] [--wav] [--force]
//   node tts.js compare "<text>" [--voices a,b,c] [--out <dir>] [--wav]
//   node tts.js voices [--lang en-US]
//
// Input formats for synth:
//   .txt  one narration line per line; blank lines and lines starting with # are skipped.
//         Optional id prefix: "s03_scan | Tara scans the products ..." (otherwise ids are 001, 002, ...).
//   .json ["line", ...]  or  [{ "id": "s03_scan", "text": "...", "voice": "...", "rate": "-5%" }, ...]
//         or { "voice": "...", "rate": "...", "lines": [ ...either form above... ] }
// Output: <out>/<id>.mp3 (+ <id>.wav with --wav) and <out>/manifest.json with each line's duration (ffprobe).
// Existing files whose text/voice/rate are unchanged are reused unless --force.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { MsEdgeTTS, OUTPUT_FORMAT } = require('msedge-tts');
const { cfg, outPath, probe, safeName, usageOf } = require('./common');
const usage = () => usageOf(__filename);

// Default picked from the samples: newer "Multilingual" voice, natural ~0.5 s pause at a semicolon, ~165 wpm.
// Alternatives: en-US-AvaMultilingualNeural (female; a little fast, try --rate -5%), en-US-AriaNeural, en-US-JennyNeural, en-US-GuyNeural.
const DEFAULT_VOICE = process.env.TTS_VOICE || 'en-US-AndrewMultilingualNeural';
const args = process.argv.slice(2);
const cmd = args[0];
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 && i + 1 < args.length ? args[i + 1] : d; };
const flag = (k) => args.includes(k);

const xmlEscape = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');

function parseInput(file) {
  const raw = fs.readFileSync(file, 'utf8').replace(/^﻿/, '');
  let defaults = {};
  let items;
  if (/\.json$/i.test(file)) {
    let j = JSON.parse(raw);
    if (!Array.isArray(j)) { defaults = { voice: j.voice, rate: j.rate, pitch: j.pitch }; j = j.lines || []; }
    items = j.map((x, i) => (typeof x === 'string' ? { text: x } : { ...x })).map((x, i) => ({ id: x.id || String(i + 1).padStart(3, '0'), ...x }));
  } else {
    items = raw.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).map((l, i) => {
      const m = l.match(/^([A-Za-z0-9._-]{1,60})\s*\|\s*(.+)$/);
      return m ? { id: m[1], text: m[2] } : { id: String(i + 1).padStart(3, '0'), text: l };
    });
  }
  return items.map((x) => ({ ...x, id: safeName(x.id), voice: x.voice || defaults.voice, rate: x.rate || defaults.rate, pitch: x.pitch || defaults.pitch }));
}

async function synthOne(text, voice, prosody, mp3File) {
  const tts = new MsEdgeTTS({ connectionTimeoutMs: 20000, synthesisTimeoutMs: 60000 });
  try {
    await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3);
    const { audioStream } = tts.toStream(xmlEscape(text), prosody);
    const chunks = [];
    await new Promise((resolve, reject) => {
      audioStream.on('data', (c) => chunks.push(c));
      audioStream.on('error', reject);
      audioStream.on('close', resolve);
      audioStream.on('end', resolve);
    });
    const buf = Buffer.concat(chunks);
    if (!buf.length) throw new Error('no audio returned (voice name wrong, or the endpoint refused the request)');
    fs.writeFileSync(mp3File, buf);
  } finally {
    try { tts.close(); } catch { /* ignore */ }
  }
}

function toWav(mp3, wav) {
  // 48 kHz stereo PCM: drops straight into a video timeline.
  execFileSync(cfg.ffmpeg, ['-y', '-v', 'error', '-i', mp3, '-ar', '48000', '-ac', '2', wav]);
}

// Pauses inside the clip (ffmpeg silencedetect), to judge pacing without listening.
function pauses(file) {
  try {
    const r = require('child_process').spawnSync(cfg.ffmpeg, ['-hide_banner', '-i', file, '-af', 'silencedetect=noise=-35dB:d=0.12', '-f', 'null', '-'], { encoding: 'utf8' });
    const out = r.stderr || '';
    const res = [];
    let start = null;
    for (const l of out.split(/\r?\n/)) {
      let m = l.match(/silence_start: ([\d.]+)/); if (m) start = parseFloat(m[1]);
      m = l.match(/silence_end: ([\d.]+) \| silence_duration: ([\d.]+)/); if (m) res.push({ at: Math.round((start || 0) * 100) / 100, len: Math.round(parseFloat(m[2]) * 100) / 100 });
    }
    return res;
  } catch { return []; }
}

async function synthList(items, outDir, defaults) {
  outDir = path.resolve(outDir);
  fs.mkdirSync(outDir, { recursive: true });
  const manPath = path.join(outDir, 'manifest.json');
  const old = fs.existsSync(manPath) ? JSON.parse(fs.readFileSync(manPath, 'utf8')) : { lines: [] };
  const oldById = Object.fromEntries((old.lines || []).map((l) => [l.id, l]));
  const lines = [];
  let total = 0;
  for (const it of items) {
    const voice = it.voice || defaults.voice;
    const prosody = {};
    if (it.rate || defaults.rate) prosody.rate = it.rate || defaults.rate;
    if (it.pitch || defaults.pitch) prosody.pitch = it.pitch || defaults.pitch;
    const mp3 = path.join(outDir, it.id + '.mp3');
    const prev = oldById[it.id];
    const same = prev && prev.text === it.text && prev.voice === voice && JSON.stringify(prev.prosody || {}) === JSON.stringify(prosody) && fs.existsSync(mp3);
    if (!same || flag('--force')) {
      let err;
      for (let attempt = 1; attempt <= 3; attempt++) {
        try { await synthOne(it.text, voice, prosody, mp3); err = null; break; } catch (e) { err = e; await new Promise((r) => setTimeout(r, 1500 * attempt)); }
      }
      if (err) throw new Error(`line ${it.id}: ${err.message}`);
    }
    const p = probe(mp3);
    const rec = { id: it.id, text: it.text, voice, prosody, file: mp3, durationSec: p ? p.durationSec : null, reused: !!same && !flag('--force') };
    if (flag('--wav')) { const wav = path.join(outDir, it.id + '.wav'); if (!same || !fs.existsSync(wav) || flag('--force')) toWav(mp3, wav); rec.wav = wav; }
    if (flag('--pauses')) rec.pauses = pauses(mp3);
    total += rec.durationSec || 0;
    lines.push(rec);
    console.log(`${it.id}\t${(rec.durationSec || 0).toFixed(2)} s\t${voice}${rec.reused ? '\t(reused)' : ''}\t${it.text.slice(0, 70)}`);
  }
  const man = { generated: new Date().toISOString(), totalSec: Math.round(total * 100) / 100, lines };
  fs.writeFileSync(manPath, JSON.stringify(man, null, 2));
  console.log(`total ${man.totalSec} s, ${lines.length} line(s); manifest ${manPath}`);
  return man;
}

(async () => {
  if (cmd === 'voices') {
    const tts = new MsEdgeTTS();
    const v = await tts.getVoices();
    const lang = opt('--lang', 'en-');
    for (const x of v.filter((x) => x.Locale.startsWith(lang))) console.log(`${x.ShortName}\t${x.Gender}\t${x.Locale}`);
    tts.close();
  } else if (cmd === 'synth' && args[1]) {
    const items = parseInput(args[1]);
    const out = opt('--out', path.join(cfg.outDir, 'tts', safeName(path.basename(args[1]).replace(/\.[^.]+$/, ''))));
    await synthList(items, out, { voice: opt('--voice', DEFAULT_VOICE), rate: opt('--rate'), pitch: opt('--pitch') });
  } else if (cmd === 'compare' && args[1]) {
    const voices = opt('--voices', 'en-US-AriaNeural,en-US-GuyNeural,en-US-JennyNeural,en-US-AvaMultilingualNeural,en-US-AndrewMultilingualNeural').split(',').map((s) => s.trim()).filter(Boolean);
    const out = opt('--out', path.join(cfg.outDir, 'tts', 'samples'));
    if (!flag('--pauses')) args.push('--pauses');
    const items = voices.map((v) => ({ id: v, text: args[1], voice: v }));
    const man = await synthList(items, out, { rate: opt('--rate') });
    for (const l of man.lines) {
      const words = l.text.split(/\s+/).length;
      const inner = (l.pauses || []).filter((p) => p.at > 0.05 && p.at + p.len < (l.durationSec || 0) - 0.05);
      console.log(`${l.voice}: ${l.durationSec} s, ${Math.round((words / l.durationSec) * 60)} wpm incl. edges; inner pauses ${inner.map((p) => `${p.len}s@${p.at}s`).join(', ') || 'none'}`);
    }
  } else {
    console.log(usage());
    process.exit(2);
  }
})().catch((e) => { console.error('ERROR: ' + e.message); process.exit(1); });
