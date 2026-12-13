#!/usr/bin/env node
'use strict';
// Narrated FIM demo video, v2 (1920x1080, 30 fps, H.264 + AAC) from the stills in ../../shots, scene data in scenes.js.
// No headline or subtitles on screen: the narration goes to the .srt, one cue per sentence.
//
//   node build.js all      --work <dir> [--voice en-US-AndrewMultilingualNeural] [--draft]
//   node build.js <step>   --work <dir> [--only S03,S18] [--draft]       steps: tts plan render clips assemble qa
//
// tts       one Edge neural voice request per sentence, with word timings (msedge-tts from demo_p_deploy/capture;
//           only the narration text is sent); speech start and end measured with ffmpeg silencedetect
// plan      sentences placed by measured speech (0.5 s between sentences, 0.8 s of quiet after the last one);
//           each highlight / zoom card / card state appears at its cue word; desktop push-in per scene
// render    frames with Playwright (Chrome): phone + zoom card, desktop shot states at 2x, email cards, label layer;
//           explainer cards come from ../../shots/cards (<card>_s<k>.png + cards.json), else a navy placeholder
// clips     one clip per scene with ffmpeg (state crossfades; desktop: slow push-in with zoompan)
// assemble  0.4 s crossfades between scenes, narration mix, loudness -16 LUFS, MP4 + SRT in ../../out
// qa        loudness, per-sentence A/V sync, state timing, contact sheet (../../out/video_preview/contact.png)
// --draft   1280x720 fast encode to ../../out/FIM_Demo_Video_Accellor_DRAFT.mp4 (no SRT)
//
// Work files (frames, clips, audio) go to --work. Nothing under shots/ is changed.
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { execFileSync, spawnSync } = require('child_process');
const { scenes: ALL, spoken } = require('./scenes');

const ART = path.resolve(__dirname, '..', '..');
const REPO = path.resolve(ART, '..', '..');
const CAPTURE = path.join(REPO, 'demo_p_deploy', 'capture');
const SHOTS = path.join(ART, 'shots');
const CARDS = path.join(SHOTS, 'cards');
const OUT = path.join(ART, 'out');
const LOCAL = process.env.LOCALAPPDATA || path.join(require('os').homedir(), 'AppData', 'Local');
const FFDIR = process.env.FFMPEG_DIR || path.join(LOCAL, 'Programs', 'ffmpeg');
const EXE = process.platform === 'win32' ? '.exe' : '';
const FFMPEG = path.join(FFDIR, 'ffmpeg' + EXE);
const FFPROBE = path.join(FFDIR, 'ffprobe' + EXE);

const args = process.argv.slice(2);
const step = args[0];
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 && i + 1 < args.length ? args[i + 1] : d; };
const WORK = path.resolve(opt('--work', process.env.VIDEO_WORK || ''));
const VOICE = opt('--voice', 'en-US-AndrewMultilingualNeural');
const ONLY = (opt('--only', '') || '').split(',').filter(Boolean);
const DRAFT = args.includes('--draft');
const OUT_MP4 = path.join(OUT, DRAFT ? 'FIM_Demo_Video_Accellor_DRAFT.mp4' : 'FIM_Demo_Video_Accellor.mp4');
const OUT_SRT = path.join(OUT, 'FIM_Demo_Video_Accellor.srt');
if (!step || !opt('--work', process.env.VIDEO_WORK)) {
  console.log(fs.readFileSync(__filename, 'utf8').split(/\r?\n/).slice(2).filter((l) => l.startsWith('//')).map((l) => l.slice(3)).join('\n'));
  process.exit(2);
}

// ---- Look and timing ---------------------------------------------------------------------------------------------
const W = 1920, H = 1080, FPS = 30;
const OW = DRAFT ? 1280 : W, OH = DRAFT ? 720 : H;   // output size
const ASPECT = W / H;
const XF = 0.4;                    // crossfade between scenes (and between the two halves of an email scene)
const SX = 0.3;                    // crossfade between states inside a scene
const VOICE_AT = 0.3;              // first sentence's audio starts this far into the scene
const GAP = 0.5;                   // quiet between two sentences of one scene
const TAIL = 0.8;                  // quiet after the last sentence before the next scene starts
const CUE_LEAD = 0.15;             // a state starts fading in this far before its cue word
const FIRST_STATE_AT = 0.5;        // earliest first highlight / zoom card
const MIN_STATE_GAP = 0.7;         // shortest time a state stays on screen
const C = { navy: '#0A1F32', teal: '#1F8078', tealOnNavy: '#62D2C8', purple: '#5B45B5', grey: '#C9D3DC', muted: '#8FA3B5' };
// Phone: 1280x2856 screen at 0.33, 14 px bezel; the zoom card sits right of it.
const PH = { scale: 0.33, x: 180, y: 20, bezel: 14, cardX: 740, cardW: 1000, cardMaxH: 980, zMax: 1.25 };
PH.w = Math.round(1280 * PH.scale); PH.h = Math.round(2856 * PH.scale);
// Email card: subject crop above the body crop, both at the same scale, on a white card.
const EC = { s: 0.94, pad: 26, gap: 14 };

const frames = (s) => Math.round(s * FPS);
const ceilFrame = (s) => Math.ceil(s * FPS - 1e-6) / FPS;
const roundFrame = (s) => Math.round(s * FPS) / FPS;
const fileUrl = (p) => pathToFileURL(p).href;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const mkdir = (d) => { fs.mkdirSync(d, { recursive: true }); return d; };
const wp = (...p) => path.join(WORK, ...p);
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const want = (s) => !ONLY.length || ONLY.includes(s.id);
const pngSize = (f) => { const b = fs.readFileSync(f); return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) }; };
const shotDesk = (f) => path.join(SHOTS, 'desktop', f);
function fmt(s) { const m = Math.floor(s / 60); return `${m}:${(s - m * 60).toFixed(1).padStart(4, '0')}`; }

function ff(argv, opts = {}) {
  const r = spawnSync(FFMPEG, ['-hide_banner', '-nostdin', '-y', ...argv], { encoding: 'utf8', maxBuffer: 1 << 28, ...opts });
  if (r.status !== 0) throw new Error('ffmpeg failed: ' + (r.stderr || '').split(/\r?\n/).slice(-15).join('\n'));
  return r.stderr || '';
}
function probeJson(file, extra = []) {
  return JSON.parse(execFileSync(FFPROBE, ['-v', 'error', ...extra, '-of', 'json', file], { encoding: 'utf8', maxBuffer: 1 << 26 }));
}

// ---- tts -----------------------------------------------------------------------------------------------------------
const sentenceId = (s, j) => `${s.id}_${j}`;
const norm = (w) => String(w).toLowerCase().replace(/[’]/g, "'").replace(/[^a-z0-9']/g, '');
const tokens = (text) => text.split(/\s+/).map(norm).filter(Boolean);

async function synthOne(text, mp3) {
  const { MsEdgeTTS, OUTPUT_FORMAT } = require(path.join(CAPTURE, 'node_modules', 'msedge-tts'));
  const xml = String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
  const tts = new MsEdgeTTS({ connectionTimeoutMs: 20000, synthesisTimeoutMs: 60000 });
  try {
    await tts.setMetadata(VOICE, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3, { wordBoundaryEnabled: true });
    const { audioStream, metadataStream } = tts.toStream(xml);
    const chunks = [], meta = [];
    metadataStream.on('data', (c) => { for (const m of JSON.parse(c.toString()).Metadata || []) if (m.Type === 'WordBoundary') meta.push(m.Data); });
    await new Promise((resolve, reject) => {
      audioStream.on('data', (c) => chunks.push(c));
      audioStream.on('error', reject);
      audioStream.on('close', resolve);
      audioStream.on('end', resolve);
    });
    const buf = Buffer.concat(chunks);
    if (!buf.length) throw new Error('no audio returned');
    const words = meta.map((d) => ({ w: d.text.Text, t: d.Offset / 1e7, d: d.Duration / 1e7 }));
    // A truncated stream ends early: the last word timing must be the sentence's last word.
    const want = tokens(text), got = words.map((x) => norm(x.w)).filter(Boolean);
    if (!got.length || got[got.length - 1] !== want[want.length - 1]) throw new Error(`incomplete: last word "${got[got.length - 1]}" (expected "${want[want.length - 1]}")`);
    fs.writeFileSync(mp3, buf);
    return words;
  } finally {
    try { tts.close(); } catch { /* ignore */ }
  }
}
// Speech start and end inside a clip (silence at -38 dB, 20 ms), the same detector the sync check uses.
function speechEdges(file) {
  const o = ff(['-i', file, '-af', 'silencedetect=noise=-38dB:d=0.02', '-f', 'null', '-']);
  const dur = parseFloat(probeJson(file, ['-show_entries', 'format=duration']).format.duration);
  const sil = [];
  let st = null;
  for (const l of o.split(/\r?\n/)) {
    let m = l.match(/silence_start: (-?[\d.e-]+)/); if (m) st = Math.max(0, parseFloat(m[1]));
    m = l.match(/silence_end: ([\d.]+)/); if (m) { sil.push([st, parseFloat(m[1])]); st = null; }
  }
  if (st !== null) sil.push([st, dur]);
  const lead = sil.length && sil[0][0] <= 0.01 ? sil[0][1] : 0;
  const last = sil[sil.length - 1];
  const end = last && last[1] >= dur - 0.03 && last[0] > lead ? last[0] : dur;
  return { dur, lead, end };
}

async function stepTts() {
  const dir = mkdir(wp('tts'));
  const jobs = [];
  for (const s of ALL) (s.say || []).forEach((text, j) => jobs.push({ id: sentenceId(s, j), text: spoken(text), written: text }));
  let next = 0, done = 0;
  async function worker() {
    while (next < jobs.length) {
      const job = jobs[next++];
      const mp3 = path.join(dir, job.id + '.mp3'), meta = path.join(dir, job.id + '.json');
      if (fs.existsSync(meta) && fs.existsSync(mp3)) {
        const old = readJson(meta);
        if (old.text === job.text && old.voice === VOICE) { done++; continue; }
      }
      let words, err;
      for (let a = 1; a <= 8; a++) {
        try { words = await synthOne(job.text, mp3); err = null; break; } catch (e) { err = e; await new Promise((r) => setTimeout(r, 1500 * a)); }
      }
      if (err) throw new Error(`${job.id}: ${err.message}`);
      const edges = speechEdges(mp3);
      fs.writeFileSync(meta, JSON.stringify({ id: job.id, text: job.text, written: job.written, voice: VOICE, words, ...edges }, null, 1));
      console.log(`${job.id}\t${edges.dur.toFixed(2)} s\tspeech ${edges.lead.toFixed(2)}-${edges.end.toFixed(2)}\t${job.written}`);
      done++;
    }
  }
  await Promise.all([worker(), worker(), worker()]);
  const total = jobs.reduce((a, j) => { const m = readJson(path.join(dir, j.id + '.json')); return a + m.end - m.lead; }, 0);
  console.log(`narration: ${jobs.length} sentences, ${total.toFixed(1)} s of speech, ${jobs.reduce((a, j) => a + j.written.split(/\s+/).length, 0)} words, voice ${VOICE}`);
}

// ---- visuals per scene (used by plan and render) -----------------------------------------------------------------
// Each scene is one or two parts; a part is a list of states (frames) plus, for 'kb' parts, a camera push.
function cardsIndex() {
  const f = path.join(CARDS, 'cards.json');
  return fs.existsSync(f) ? readJson(f) : null;
}
// The card agent's states: [{ file, sentence }] (file names <card>_s<k>.png), tolerant of a few shapes of cards.json.
function cardStates(s, idx) {
  const fileOf = (k) => path.join(CARDS, `${s.card}_s${k}.png`);
  let list = null;
  if (idx) {
    let e = idx[s.card] || idx[s.id] || (idx.cards && (Array.isArray(idx.cards) ? idx.cards.find((c) => c.id === s.card || c.card === s.card || c.scene === s.id) : idx.cards[s.card] || idx.cards[s.id]));
    if (e && !Array.isArray(e)) e = e.states || e.sentences || e.map;
    if (Array.isArray(e)) {
      list = e.map((x, k) => {
        if (typeof x === 'number') return { file: fileOf(k), sentence: x };
        const fn = x.file || x.png || x.image;
        // cards.json: "at" = 1-based narration sentence at which the state appears, 0 = from the start of the card
        const sent = x.at !== undefined ? (+x.at > 0 ? +x.at - 1 : null) : [x.sentence, x.sentenceIndex].find((v) => v !== undefined);
        return { file: fn ? path.resolve(CARDS, fn) : fileOf(k), sentence: sent === undefined || sent === null ? null : +sent, word: x.word || x.cue || null };
      });
    }
  }
  if (!list) {
    const n = []; for (let k = 0; fs.existsSync(fileOf(k)); k++) n.push({ file: fileOf(k), sentence: k === 0 ? null : Math.min(k, (s.say || []).length - 1) });
    if (n.length) list = n;
  }
  if (!list || list.some((x) => !fs.existsSync(x.file))) return null;
  return list;
}
function visuals(s) {
  const fr = (part, k) => wp('frames', `${s.id}_p${part}_s${k}.png`);
  if (s.type === 'phone') {
    return { overlay: null, parts: [{ kind: 'still', states: [{ file: fr(0, 0), cue: null, render: { phone: 0 } }, ...s.focus.map((f, k) => ({ file: fr(0, k + 1), cue: f.at, render: { phone: k + 1 } }))] }] };
  }
  if (s.type === 'desktop') {
    return { overlay: wp('frames', `${s.id}_ov.png`), parts: [{ kind: 'kb', cam: s.cam, states: [{ file: fr(0, 0), cue: null, render: { img: s.states[0].img, hl: [] } }, ...s.states.map((st, k) => ({ file: fr(0, k + 1), cue: st.at, render: { img: st.img, hl: st.hl } }))] }] };
  }
  if (s.type === 'email') {
    const hasCard = fs.existsSync(shotDesk(s.card.subject)) && fs.existsSync(shotDesk(s.card.body));
    const timeline = { kind: 'kb', cam: s.then.cam, states: [{ file: fr(hasCard ? 1 : 0, 0), cue: hasCard ? s.then.at : null, render: { img: s.then.img, hl: s.then.hl } }] };
    if (!hasCard) {
      timeline.states.unshift({ file: fr(0, 9), cue: null, render: { img: s.then.img, hl: [] } });
      timeline.states[1].cue = s.then.at;
      return { overlay: wp('frames', `${s.id}_ov.png`), parts: [timeline], note: 'Outlook crops missing: activity timeline only' };
    }
    const email = { kind: 'kb', cam: { from: [960, 540, 1800], to: [745, 545, 1450] }, states: [
      { file: fr(0, 0), cue: null, render: { email: s.card, hl: [] } },
      { file: fr(0, 1), cue: s.card.at, render: { email: s.card, hl: s.card.hl } }] };
    return { overlay: wp('frames', `${s.id}_ov.png`), parts: [email, timeline] };
  }
  if (s.type === 'card') {
    const list = cardStates(s, cardsIndex());
    if (!list) return { overlay: null, placeholder: true, parts: [{ kind: 'still', states: [{ file: fr(0, 0), cue: null, render: { placeholder: s.title } }] }] };
    return { overlay: null, parts: [{ kind: 'still', states: list.map((x, k) => ({ file: x.file, cue: k === 0 || x.sentence === null ? null : (x.word ? `${x.sentence}:${x.word}` : String(x.sentence)), sentenceShare: x.sentence })) }] };
  }
  throw new Error(`${s.id}: unknown type ${s.type}`);
}

// ---- plan ----------------------------------------------------------------------------------------------------------
function clampCam([cx, cy, w], id) {
  w = Math.min(w, W);
  const h = w / ASPECT;
  const ncx = Math.min(Math.max(cx, w / 2), W - w / 2);
  const ncy = Math.min(Math.max(cy, h / 2), H - h / 2);
  if (Math.abs(ncx - cx) > 0.5 || Math.abs(ncy - cy) > 0.5) console.log(`  ${id}: camera moved inside the image (${cx},${cy}) -> (${Math.round(ncx)},${Math.round(ncy)})`);
  return [ncx, ncy, w];
}

function stepPlan() {
  let t = 0;
  const out = [];
  const warn = [];
  const covered = [];
  ALL.forEach((s, i) => {
    const last = i === ALL.length - 1;
    // 1. sentences, placed by measured speech: first audio at VOICE_AT, then GAP between speech end and next start
    const sent = (s.say || []).map((text, j) => {
      const f = wp('tts', sentenceId(s, j) + '.json');
      if (!fs.existsSync(f)) throw new Error(`${s.id}: no voice for sentence ${j}; run the tts step`);
      const m = readJson(f);
      if (m.text !== spoken(text) || m.voice !== VOICE) throw new Error(`${s.id}: sentence ${j} changed; run the tts step`);
      return { ...m, file: wp('tts', sentenceId(s, j) + '.mp3'), written: text };
    });
    let prevEnd = null;
    for (const m of sent) {
      m.fileAt = prevEnd === null ? VOICE_AT : prevEnd + GAP - m.lead;
      m.onset = m.fileAt + m.lead;
      m.speechEnd = m.fileAt + m.end;
      // word times in scene time: the first word lines up with the measured speech start
      const corr = m.words.length ? m.lead - m.words[0].t : 0;
      m.wordTimes = m.words.map((w) => ({ w: norm(w.w), t: m.fileAt + w.t + corr }));
      prevEnd = m.speechEnd;
    }
    const speechEnd = prevEnd === null ? 0 : prevEnd;
    const slot = ceilFrame(Math.max(s.min || 0, sent.length ? speechEnd + TAIL : 0));
    const L = slot + (last ? 0 : XF);
    // 2. cue -> time
    const cueTime = (cue) => {
      if (cue === null || cue === undefined) return null;
      const [js, phrase] = String(cue).split(/:(.+)/);
      const j = parseInt(js, 10);
      const m = sent[j];
      if (!m) throw new Error(`${s.id}: cue "${cue}" names sentence ${j}, which does not exist`);
      if (!phrase) return m.onset;
      const want = tokens(spoken(phrase));
      const ws = m.wordTimes.map((x) => x.w);
      for (let k = 0; k + want.length <= ws.length; k++) if (want.every((w, q) => ws[k + q] === w)) return m.wordTimes[k].t;
      throw new Error(`${s.id}: cue words "${phrase}" not found in sentence ${j} (${ws.join(' ')})`);
    };
    // 3. states and parts
    const vis = visuals(s);
    const parts = [];
    let prevT = 0;
    vis.parts.forEach((p, pi) => {
      const states = p.states.map((st, k) => {
        let at;
        if (pi === 0 && k === 0) at = 0;
        else {
          const ct = cueTime(st.cue);
          at = ct === null ? (pi === 0 ? FIRST_STATE_AT : prevT + MIN_STATE_GAP) : ct - CUE_LEAD;
          const lo = pi === 0 && k === 1 ? FIRST_STATE_AT : prevT + MIN_STATE_GAP;
          const hi = L - XF - 0.8;
          const want = at;
          at = Math.min(Math.max(at, lo), hi);
          if (Math.abs(at - want) > 0.25) warn.push(`${s.id}: state p${pi}s${k} (${st.cue}) moved ${want.toFixed(2)} -> ${at.toFixed(2)} s`);
        }
        at = roundFrame(at);
        prevT = at;
        return { file: st.file, t: at, cue: st.cue || null };
      });
      parts.push({ kind: p.kind, t0: states[0].t, states, cam: p.cam ? { from: clampCam(p.cam.from, s.id), to: clampCam(p.cam.to, s.id) } : null });
    });
    parts.forEach((p, pi) => { p.t1 = pi < parts.length - 1 ? parts[pi + 1].t0 : L; });
    for (const hit of coverCheck(s, vis, parts)) covered.push(hit);
    const rec = {
      id: s.id, type: s.type, start: roundFrame(t), slot, L, parts, overlay: vis.overlay, placeholder: !!vis.placeholder, note: vis.note || null,
      voices: sent.map((m, j) => ({ j, file: m.file, at: roundMs(t + m.fileAt), onset: roundMs(t + m.onset), end: roundMs(t + m.speechEnd), text: m.written })),
    };
    out.push(rec);
    t += slot;
  });
  const total = roundFrame(t);
  fs.writeFileSync(wp('timeline.json'), JSON.stringify({ fps: FPS, total, xf: XF, scenes: out }, null, 1));
  for (const r of out) console.log(`${r.id.padEnd(5)}\t${fmt(r.start)}\t${r.slot.toFixed(2)} s\t${r.voices.length} sent.\tstates ${r.parts.map((p) => p.states.map((x) => x.t.toFixed(2)).join(' ')).join(' | ')}${r.placeholder ? '\t(placeholder card)' : ''}${r.note ? '\t' + r.note : ''}`);
  for (const w of warn) console.log('  ' + w);
  const words = out.reduce((a, r) => a + r.voices.reduce((b, v) => b + v.text.split(/\s+/).length, 0), 0);
  console.log(`total ${fmt(total)} (${total.toFixed(2)} s), ${out.length} scenes (${out.filter((r) => r.voices.length).length} narrated), ${out.reduce((a, r) => a + r.voices.length, 0)} sentences, ${words} words`);
  const unchecked = ALL.filter((s) => s.label && !fs.existsSync(wp('frames', `${s.id}_ov.json`))).map((s) => s.id);
  if (unchecked.length) console.log(`  label/pill cover check skipped (run render first): ${unchecked.join(' ')}`);
  if (covered.length) throw new Error(`the label or honesty pill covers a highlight:\n  ${covered.join('\n  ')}`);
  console.log('label/pill cover check: no highlight under the label or a pill');
}
const roundMs = (x) => Math.round(x * 1000) / 1000;

// The label (bottom left) and the honesty pill (top right) sit on top of the picture: no highlight may be under them
// at any time it is shown, with the camera where it is then. Label and pill rectangles are measured by render.
function rectsMeet(a, b) { return a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3]; }
function coverCheck(s, vis, parts) {
  const f = wp('frames', `${s.id}_ov.json`);
  if (!fs.existsSync(f)) return [];
  const ov = readJson(f);
  const blockers = [ov.label, ov.tag].filter(Boolean).map(([l, t, r, b]) => [l - 4, t - 4, r + 4, b + 4]);
  const hits = [];
  const note = (k, pi, t, box, bl) => hits.push(`${s.id} p${pi}s${k} at ${t.toFixed(2)} s: box ${box.map(Math.round).join(',')} under ${bl === blockers[0] ? 'label' : 'pill'}`);
  parts.forEach((p, pi) => {
    const hasNext = pi < parts.length - 1;
    const Np = frames(p.t1 - p.t0 + (hasNext ? XF : 0));
    const camAt = (t) => {
      const on = Math.min(Math.max(frames(t - p.t0), 0), Np - 1);
      const E = 0.5 - 0.5 * Math.cos(Math.PI * on / Math.max(1, Np - 1));
      const [cx0, cy0, w0] = p.cam.from, [cx1, cy1, w1] = p.cam.to;
      return [cx0 + (cx1 - cx0) * E, cy0 + (cy1 - cy0) * E, w0 + (w1 - w0) * E];
    };
    p.states.forEach((st, k) => {
      const src = vis.parts[pi].states[k].render || {};
      const tEnd = k < p.states.length - 1 ? p.states[k + 1].t : p.t1;
      let boxes = [];
      if (s.type === 'phone' && src.phone > 0) boxes = [phoneGeom(s, src.phone).card];
      else if (src.email) { const e = emailLayout(src.email); boxes = (src.hl || []).map(([a, b, c, d]) => [e.bx + a * EC.s, e.by + b * EC.s, e.bx + c * EC.s, e.by + d * EC.s]); }
      else if (src.hl) boxes = src.hl;
      for (const box0 of boxes) {
        for (let q = 0; q <= 6; q++) {
          const t = st.t + (tEnd - st.t) * q / 6;
          let box = box0;
          if (p.kind === 'kb') {
            const [cx, cy, w] = camAt(t), sc = W / w, x0 = cx - w / 2, y0 = cy - w / ASPECT / 2;
            box = [(box0[0] - 9 - x0) * sc, (box0[1] - 9 - y0) * sc, (box0[2] + 9 - x0) * sc, (box0[3] + 9 - y0) * sc];
          }
          const bl = blockers.find((b) => rectsMeet(box, b));
          if (bl) { note(k, pi, t, box, bl); break; }
        }
      }
    });
  });
  return hits;
}

// ---- render --------------------------------------------------------------------------------------------------------
const BASE_CSS = `
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:${W}px;height:${H}px;overflow:hidden;font-family:Arial,Helvetica,sans-serif}
body{background:${C.navy};position:relative}
.label{position:absolute;left:32px;bottom:28px;background:${C.teal};color:#fff;font-weight:700;font-size:20px;letter-spacing:2.5px;padding:8px 18px 7px;border-radius:6px;line-height:1.15;white-space:nowrap;box-shadow:0 0 0 1.5px rgba(255,255,255,.55),0 6px 18px rgba(0,0,0,.35)}
.label .sep{opacity:.7;padding:0 12px}
.tag{position:absolute;right:24px;top:20px;background:rgba(10,31,50,.92);color:#DCE4EB;font-size:18px;line-height:1.2;padding:7px 14px;border-radius:6px;border:1px solid rgba(201,211,220,.5);white-space:nowrap}
`;
const labelHtml = (s) => (s.label ? `<div class="label" id="label">${esc(s.label[0])}<span class="sep">|</span>${esc(s.label[1])}</div>` : '');
const tagHtml = (s) => (s.tag ? `<div class="tag" id="tag">${esc(s.tag)}</div>` : '');
const page = (css, body, transparent) => `<!doctype html><html><head><meta charset="utf-8"><style>${BASE_CSS}${transparent ? 'html,body{background:transparent}' : ''}${css}</style></head><body>${body}</body></html>`;

function placeholderHtml(title) {
  return page(`.t{position:absolute;left:0;top:0;width:${W}px;height:${H}px;display:flex;align-items:center;justify-content:center;color:#3E5468;font-size:44px;font-weight:700}`, `<div class="t">${esc(title)}</div>`);
}

// Outline on the phone and the zoom card for focus k (display px).
function phoneGeom(s, k) {
  const sx = PH.x + PH.bezel, sy = PH.y + PH.bezel;
  const [x1, y1, x2, y2] = s.focus[k - 1].r;
  const rw = x2 - x1, rh = y2 - y1;
  const oL = Math.max(sx, sx + x1 * PH.scale - 3), oT = Math.max(sy, sy + y1 * PH.scale - 3);
  const oR = Math.min(sx + PH.w, sx + x2 * PH.scale + 3), oB = Math.min(sy + PH.h, sy + y2 * PH.scale + 3);
  const z = Math.min(PH.cardW / rw, PH.cardMaxH / rh, PH.zMax);
  const cw = Math.round(rw * z), ch = Math.round(rh * z);
  const cL = Math.round(PH.cardX + (PH.cardW - cw) / 2) - 4;
  const cT = Math.round(Math.min(Math.max((oT + oB) / 2 - ch / 2, 24), H - 24 - ch - 8));
  return { x1, y1, z, cw, ch, ol: [oL, oT, oR, oB], card: [cL, cT, cL + cw + 8, cT + ch + 8] };
}

function phoneHtml(s, k) {
  const shot = path.join(SHOTS, 'phone', s.shot);
  const sx = PH.x + PH.bezel, sy = PH.y + PH.bezel;
  const css = `
.phone{position:absolute;left:${PH.x}px;top:${PH.y}px;width:${PH.w + 2 * PH.bezel}px;height:${PH.h + 2 * PH.bezel}px;border-radius:58px;background:linear-gradient(150deg,#22313F,#070D14 60%);box-shadow:0 28px 70px rgba(0,0,0,.55),0 0 0 1.5px #3B5166}
.screen{position:absolute;left:${sx}px;top:${sy}px;width:${PH.w}px;height:${PH.h}px;border-radius:44px;overflow:hidden;background:#fff}
.screen img{display:block;width:${1280 * PH.scale}px;height:${2856 * PH.scale}px}
.ol{position:absolute;border:3px solid ${C.purple};border-radius:8px;box-shadow:0 0 0 1.5px #fff,0 0 16px rgba(91,69,181,.55)}
.card{position:absolute;overflow:hidden;border-radius:12px;border:4px solid ${C.purple};box-shadow:0 0 0 2px rgba(255,255,255,.92),0 24px 60px rgba(0,0,0,.5);background:#fff}
.card img{position:absolute;display:block}
svg{position:absolute;left:0;top:0}`;
  let extra = '';
  if (k > 0) {
    const { x1, y1, z, cw, ch, ol: [oL, oT, oR, oB], card: [cL, cT, , cBot] } = phoneGeom(s, k);
    extra = `<svg width="${W}" height="${H}"><polygon points="${oR},${oT} ${cL},${cT} ${cL},${cBot} ${oR},${oB}" fill="rgba(124,102,224,.13)"/>
<line x1="${oR}" y1="${oT}" x2="${cL}" y2="${cT}" stroke="rgba(167,155,235,.9)" stroke-width="2"/><line x1="${oR}" y1="${oB}" x2="${cL}" y2="${cBot}" stroke="rgba(167,155,235,.9)" stroke-width="2"/></svg>
<div class="ol" style="left:${oL}px;top:${oT}px;width:${oR - oL}px;height:${oB - oT}px"></div>
<div class="card" style="left:${cL}px;top:${cT}px;width:${cw + 8}px;height:${ch + 8}px"><img src="${fileUrl(shot)}" style="left:${-x1 * z}px;top:${-y1 * z}px;width:${1280 * z}px;height:${2856 * z}px"></div>`;
  }
  return page(css, `<div class="phone"></div><div class="screen"><img src="${fileUrl(shot)}"></div>${extra}${tagHtml(s)}${labelHtml(s)}`);
}

const HL_CSS = `.hl{position:absolute;border:4px solid ${C.purple};border-radius:10px;box-shadow:0 0 0 2px #fff,0 0 0 7px rgba(91,69,181,.22)}`;
const hlBoxes = (hl, dx = 0, dy = 0, sc = 1) => (hl || []).map(([x1, y1, x2, y2]) => `<div class="hl" style="left:${dx + x1 * sc - 7}px;top:${dy + y1 * sc - 7}px;width:${(x2 - x1) * sc + 14}px;height:${(y2 - y1) * sc + 14}px"></div>`).join('');

function desktopStateHtml(img, hl) {
  // The screenshot as captured (scaled only), with the highlight outline on top.
  const css = `body{background:#fff}.shot{position:absolute;left:0;top:0;width:${W}px;height:${H}px}${HL_CSS}`;
  return page(css, `<img class="shot" src="${fileUrl(shotDesk(img))}">${hlBoxes(hl)}`);
}
function emailLayout(card) {
  const sub = pngSize(shotDesk(card.subject)), body = pngSize(shotDesk(card.body));
  const cw = Math.round(Math.max(sub.w, body.w) * EC.s) + 2 * EC.pad;
  const ch = Math.round((sub.h + body.h) * EC.s) + EC.gap + 2 * EC.pad;
  const x = Math.round((W - cw) / 2), y = Math.round((H - ch) / 2);
  return { sub, body, x, y, cw, ch, bx: x + EC.pad, by: y + EC.pad + Math.round(sub.h * EC.s) + EC.gap };
}
function emailHtml(card, hl) {
  // The two Outlook crops as captured (scaled only) on one white card; the highlight is drawn on top.
  const e = emailLayout(card);
  const css = `.ec{position:absolute;left:${e.x}px;top:${e.y}px;width:${e.cw}px;height:${e.ch}px;background:#fff;border-radius:14px;box-shadow:0 24px 60px rgba(0,0,0,.5)}
.im{position:absolute;display:block}${HL_CSS}`;
  return page(css, `<div class="ec"></div><img class="im" src="${fileUrl(shotDesk(card.subject))}" style="left:${e.x + EC.pad}px;top:${e.y + EC.pad}px;width:${e.sub.w * EC.s}px;height:${e.sub.h * EC.s}px">
<img class="im" src="${fileUrl(shotDesk(card.body))}" style="left:${e.bx}px;top:${e.by}px;width:${e.body.w * EC.s}px;height:${e.body.h * EC.s}px">${hlBoxes(hl, e.bx, e.by, EC.s)}`);
}
const overlayHtml = (s) => page('', `${tagHtml(s)}${labelHtml(s)}`, true);

async function stepRender() {
  const { chromium } = require(path.join(CAPTURE, 'node_modules', 'playwright-core'));
  mkdir(wp('frames'));
  const tmp = mkdir(wp('html'));
  const browser = await chromium.launch({ channel: 'chrome' });
  const p1 = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  const p2 = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 2 });
  async function shoot(pg, html, file, transparent) {
    const h = path.join(tmp, path.basename(file, '.png') + '.html');
    fs.writeFileSync(h, html);
    await pg.goto(fileUrl(h));
    await pg.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.images].map((i) => (i.complete ? 0 : new Promise((r) => { i.onload = i.onerror = r; })))); });
    const bad = await pg.evaluate(() => [...document.images].filter((i) => !i.naturalWidth).map((i) => i.src));
    if (bad.length) throw new Error('image did not load: ' + bad.join(', '));
    await pg.screenshot({ path: file, omitBackground: !!transparent });
  }
  // label and pill rectangles, for the cover check in plan
  async function measureOv(pg, s) {
    const m = await pg.evaluate(() => {
      const r = (id) => { const e = document.getElementById(id); if (!e) return null; const b = e.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom].map(Math.round); };
      return { label: r('label'), tag: r('tag') };
    });
    fs.writeFileSync(wp('frames', `${s.id}_ov.json`), JSON.stringify(m));
  }
  for (const s of ALL.filter(want)) {
    const vis = visuals(s);
    for (const p of vis.parts) {
      for (const st of p.states) {
        const r = st.render;
        if (!r) continue; // a card from shots/cards
        if (r.placeholder !== undefined) await shoot(p1, placeholderHtml(r.placeholder), st.file);
        else if (r.phone !== undefined) { await shoot(p1, phoneHtml(s, r.phone), st.file); if (r.phone === 0) await measureOv(p1, s); }
        else if (r.email) await shoot(p2, emailHtml(r.email, r.hl), st.file);
        else await shoot(p2, desktopStateHtml(r.img, r.hl), st.file);
      }
    }
    if (vis.overlay) { await shoot(p1, overlayHtml(s), vis.overlay, true); await measureOv(p1, s); }
    console.log(`rendered ${s.id}${vis.placeholder ? ' (placeholder card)' : ''}${vis.note ? ' (' + vis.note + ')' : ''}`);
  }
  await browser.close();
}

// ---- clips ---------------------------------------------------------------------------------------------------------
function stepClips() {
  const tl = readJson(wp('timeline.json'));
  const dir = mkdir(wp(DRAFT ? 'clips_draft' : 'clips'));
  for (const r of tl.scenes.filter(want)) {
    const N = frames(r.L);
    const inputs = [];
    const g = [];
    let n = 0;
    const partOut = [];
    r.parts.forEach((p, pi) => {
      const hasNext = pi < r.parts.length - 1;
      const Lp = p.t1 - p.t0 + (hasNext ? XF : 0);
      const Np = frames(Lp);
      const first = n;
      p.states.forEach((st, k) => {
        const end = k < p.states.length - 1 ? p.states[k + 1].t + SX : p.t0 + Lp;
        const len = end - st.t + 2 / FPS;
        inputs.push('-loop', '1', '-framerate', String(FPS), '-t', len.toFixed(4), '-i', st.file);
        g.push(`[${n}:v]format=yuv444p,setsar=1,settb=AVTB,fps=${FPS}[i${n}]`);
        n++;
      });
      let cur = `i${first}`;
      for (let k = 1; k < p.states.length; k++) { g.push(`[${cur}][i${first + k}]xfade=transition=fade:duration=${SX}:offset=${(p.states[k].t - p.t0).toFixed(4)}[p${pi}x${k}]`); cur = `p${pi}x${k}`; }
      if (p.kind === 'kb') {
        const [cx0, cy0, w0] = p.cam.from, [cx1, cy1, w1] = p.cam.to;
        const E = `(0.5-0.5*cos(PI*min(on,${Np - 1})/${Math.max(1, Np - 1)}))`;
        const w = `(${w0.toFixed(3)}+(${(w1 - w0).toFixed(3)})*${E})`;
        const cx = `(${cx0.toFixed(3)}+(${(cx1 - cx0).toFixed(3)})*${E})`;
        const cy = `(${cy0.toFixed(3)}+(${(cy1 - cy0).toFixed(3)})*${E})`;
        g.push(`[${cur}]zoompan=z='${2 * W}/(2*${w})':x='2*${cx}-${w}':y='2*${cy}-${w}/${ASPECT.toFixed(6)}':d=1:s=${OW}x${OH}:fps=${FPS},trim=end_frame=${Np},setsar=1,format=yuv444p,settb=AVTB,fps=${FPS}[part${pi}]`);
      } else {
        g.push(`[${cur}]${OW !== W ? `scale=${OW}:${OH}:flags=lanczos,` : ''}trim=end_frame=${Np},setsar=1,format=yuv444p,settb=AVTB,fps=${FPS}[part${pi}]`);
      }
      partOut.push(`part${pi}`);
    });
    let cur = partOut[0];
    for (let pi = 1; pi < partOut.length; pi++) { g.push(`[${cur}][${partOut[pi]}]xfade=transition=fade:duration=${XF}:offset=${r.parts[pi].t0.toFixed(4)}[join${pi}]`); cur = `join${pi}`; }
    if (r.overlay) {
      inputs.push('-loop', '1', '-framerate', String(FPS), '-t', (r.L + 0.2).toFixed(3), '-i', r.overlay);
      g.push(`[${n}:v]${OW !== W ? `scale=${OW}:${OH}:flags=lanczos,` : ''}format=rgba,settb=AVTB,fps=${FPS}[ov]`);
      g.push(`[${cur}][ov]overlay=0:0:format=auto,format=yuv444p[out]`);
    } else {
      g.push(`[${cur}]format=yuv444p[out]`);
    }
    const file = path.join(dir, `${r.id}.mp4`);
    ff([...inputs, '-filter_complex', g.join(';'), '-map', '[out]', '-frames:v', String(N), '-r', String(FPS), '-c:v', 'libx264', '-preset', DRAFT ? 'veryfast' : 'fast', '-crf', DRAFT ? '14' : '10', '-pix_fmt', 'yuv444p', file]);
    const got = probeJson(file, ['-count_frames', '-select_streams', 'v:0', '-show_entries', 'stream=nb_read_frames,width,height']).streams[0];
    if (parseInt(got.nb_read_frames, 10) !== N) throw new Error(`${r.id}: clip has ${got.nb_read_frames} frames, expected ${N}`);
    console.log(`clip ${r.id}\t${N} frames\t${r.L.toFixed(2)} s\t${got.width}x${got.height}`);
  }
}

// ---- assemble ------------------------------------------------------------------------------------------------------
function stepAssemble() {
  const tl = readJson(wp('timeline.json'));
  const list = tl.scenes;
  const NT = frames(tl.total);
  // 1. video: crossfade chain; each transition starts at the next scene's slot start.
  const inputs = [];
  list.forEach((r) => inputs.push('-i', wp(DRAFT ? 'clips_draft' : 'clips', `${r.id}.mp4`)));
  const g = list.map((r, i) => `[${i}:v]settb=AVTB,fps=${FPS},format=yuv444p,setsar=1[c${i}]`);
  let cur = 'c0';
  for (let i = 1; i < list.length; i++) { g.push(`[${cur}][c${i}]xfade=transition=fade:duration=${XF}:offset=${list[i].start.toFixed(4)}[v${i}]`); cur = `v${i}`; }
  g.push(`[${cur}]format=yuv420p[vout]`);
  const video = wp(DRAFT ? 'video_noaudio_draft.mp4' : 'video_noaudio.mp4');
  const venc = DRAFT ? ['-preset', 'veryfast', '-crf', '20'] : ['-preset', 'slow', '-crf', '17', '-tune', 'stillimage'];
  ff([...inputs, '-filter_complex', g.join(';'), '-map', '[vout]', '-frames:v', String(NT), '-r', String(FPS), '-c:v', 'libx264', ...venc, '-profile:v', 'high', '-level', '4.2', '-pix_fmt', 'yuv420p', '-an', video]);
  // 2. narration: each sentence at its planned time (sample-exact), mono 48 kHz.
  const SR = 48000;
  const total = new Float32Array(Math.ceil(tl.total * SR));
  for (const r of list) for (const v of r.voices) {
    const raw = execFileSync(FFMPEG, ['-v', 'error', '-i', v.file, '-f', 'f32le', '-ac', '1', '-ar', String(SR), '-'], { maxBuffer: 1 << 27 });
    const pcm = new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4);
    const at = Math.round(v.at * SR);
    if (at < 0 || at + pcm.length > total.length) throw new Error(`${r.id} sentence ${v.j}: narration outside the video`);
    for (let j = 0; j < pcm.length; j++) total[at + j] += pcm[j];
  }
  const wav = wp('narration_mix.wav');
  writeWav(wav, total, SR);
  // 3. loudness to -16 LUFS with true peak <= -1.5 dBTP and no dynamic processing: the TTS has an ~19 dB peak to
  //    loudness ratio, so a plain gain would clip. Gain, then a fast peak limiter at -2.5 dBFS run at 192 kHz (catches
  //    inter-sample peaks), then loudnorm in linear mode (a fixed gain) for the last fraction of a dB.
  const measure = (af) => { const o = ff(['-i', wav, '-af', `${af}loudnorm=I=-16:TP=-1.5:LRA=11:print_format=json`, '-f', 'null', '-']); return JSON.parse(o.slice(o.lastIndexOf('{'), o.lastIndexOf('}') + 1)); };
  const j0 = measure('');
  const pre = `aresample=192000,volume=${(-16 - parseFloat(j0.input_i) + 0.2).toFixed(2)}dB,alimiter=limit=0.75:attack=2:release=60:level=false,aresample=48000,`;
  const j = measure(pre);
  const ln = `loudnorm=I=-16:TP=-1.5:LRA=11:measured_I=${j.input_i}:measured_TP=${j.input_tp}:measured_LRA=${j.input_lra}:measured_thresh=${j.input_thresh}:offset=${j.target_offset}:linear=true:print_format=json`;
  mkdir(OUT);
  const mux = ff(['-i', video, '-i', wav, '-map', '0:v', '-map', '1:a', '-af', `${pre}${ln},aresample=48000`, '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-ac', '2', '-t', tl.total.toFixed(4), '-movflags', '+faststart', OUT_MP4]);
  const nt = (mux.match(/"normalization_type" : "(\w+)"/) || [])[1];
  if (nt !== 'linear') throw new Error(`loudnorm used ${nt} normalization, expected linear`);
  // 4. subtitles: one cue per sentence, from its speech start to its speech end + 0.4 s (never into the next cue).
  if (!DRAFT) {
    const cues = list.flatMap((r) => r.voices.map((v) => ({ s: v.onset, e: v.end + 0.4, text: v.text })));
    cues.forEach((c, i) => { if (i < cues.length - 1) c.e = Math.min(c.e, cues[i + 1].s - 0.05); });
    fs.writeFileSync(OUT_SRT, cues.map((c, i) => `${i + 1}\n${srtTime(c.s)} --> ${srtTime(c.e)}\n${c.text}\n`).join('\n'));
    console.log(`wrote ${OUT_SRT} (${cues.length} cues)`);
  }
  console.log(`wrote ${OUT_MP4} (${fmt(tl.total)})\nraw mix I ${j0.input_i} LUFS / TP ${j0.input_tp} dBTP; after gain + limiter I ${j.input_i} LUFS / TP ${j.input_tp} dBTP; final loudnorm ${nt}`);
}
function srtTime(s) {
  const ms = Math.round(s * 1000);
  const h = Math.floor(ms / 3600000), m = Math.floor(ms / 60000) % 60, sec = Math.floor(ms / 1000) % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')},${String(ms % 1000).padStart(3, '0')}`;
}
function writeWav(file, f32, sr) {
  const n = f32.length, buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8); buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(sr, 24); buf.writeUInt32LE(sr * 2, 28);
  buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(f32[i] * 32767))), 44 + i * 2);
  fs.writeFileSync(file, buf);
}

// ---- qa ------------------------------------------------------------------------------------------------------------
async function stepQa() {
  const tl = readJson(wp('timeline.json'));
  const list = tl.scenes;
  const report = { file: OUT_MP4 };
  const qd = mkdir(wp('qa'));
  // container and streams
  const pj = probeJson(OUT_MP4, ['-show_entries', 'format=duration,size:stream=codec_type,codec_name,profile,width,height,r_frame_rate,pix_fmt,sample_rate,channels,start_time,duration']);
  report.format = pj.format; report.streams = pj.streams;
  // loudness of the final audio
  const eb = ff(['-i', OUT_MP4, '-map', '0:a', '-af', 'ebur128=peak=true', '-f', 'null', '-']);
  const sum = eb.slice(eb.lastIndexOf('Summary:'));
  report.loudness = { I: (sum.match(/I:\s+(-?[\d.]+) LUFS/) || [])[1], truePeak: (sum.match(/Peak:\s+(-?[\d.]+) dBFS/) || [])[1] };
  // A/V sync per sentence: speech onsets in the final file vs. the planned speech start of every sentence
  const sd = ff(['-i', OUT_MP4, '-map', '0:a', '-af', 'silencedetect=noise=-38dB:d=0.25', '-f', 'null', '-']);
  const onsets = [...sd.matchAll(/silence_end: ([\d.]+)/g)].map((m) => parseFloat(m[1]));
  report.sync = list.flatMap((r) => r.voices.map((v) => {
    const near = onsets.reduce((a, o) => (Math.abs(o - v.onset) < Math.abs(a - v.onset) ? o : a), Infinity);
    return { id: `${r.id}_${v.j}`, expected: v.onset, detected: near, deltaMs: Math.round((near - v.onset) * 1000) };
  }));
  report.syncMaxAbsMs = Math.max(...report.sync.map((x) => Math.abs(x.deltaMs)));
  // state timing: the frame 0.25 s after each cued state's fade must match that state's PNG better than the one before
  const psnr = (a, b) => { const o = ff(['-i', a, '-i', b, '-lavfi', `[0:v]scale=${W}:${H},format=yuv444p[a];[1:v]scale=${W}:${H},format=yuv444p[b];[a][b]psnr`, '-f', 'null', '-']); return parseFloat((o.match(/average:([\d.inf]+)/) || [])[1]); };
  report.states = [];
  for (const r of list) {
    const p = r.parts[0];
    if (p.kind !== 'still' || p.states.length < 2) continue;
    for (let k = 1; k < p.states.length; k++) {
      const t = r.start + p.states[k].t + SX + 0.05;
      const f = path.join(qd, `${r.id}_s${k}_at.png`);
      ff(['-ss', t.toFixed(3), '-i', OUT_MP4, '-frames:v', '1', f]);
      const b = path.join(qd, `${r.id}_s${k}_before.png`);
      ff(['-ss', (r.start + p.states[k].t - 0.1).toFixed(3), '-i', OUT_MP4, '-frames:v', '1', b]);
      report.states.push({ id: r.id, k, t: +t.toFixed(3), afterVsThis: psnr(f, p.states[k].file), afterVsPrev: psnr(f, p.states[k - 1].file), beforeVsPrev: psnr(b, p.states[k - 1].file), beforeVsThis: psnr(b, p.states[k].file) });
    }
  }
  // contact sheet: one frame per scene near its end (all highlights on), plus the first half of the email scenes
  const pv = mkdir(path.join(OUT, 'video_preview'));
  const tiles = [];
  for (const r of list) {
    if (r.parts.length > 1) tiles.push({ id: `${r.id} (email)`, t: r.start + r.parts[1].t0 - 0.2 });
    tiles.push({ id: r.id, t: r.type === 'card' && r.parts[0].states.length === 1 ? r.start + r.slot / 2 : r.start + r.slot - 0.45 });
  }
  tiles.forEach((x, i) => { x.f = path.join(qd, `tile_${String(i).padStart(2, '0')}.png`); ff(['-ss', x.t.toFixed(3), '-i', OUT_MP4, '-frames:v', '1', x.f]); });
  const { chromium } = require(path.join(CAPTURE, 'node_modules', 'playwright-core'));
  const cols = 5, tw = 372, th = 209, gap = 12, lab = 24;
  const rows = Math.ceil(tiles.length / cols);
  const sw = cols * tw + (cols + 1) * gap, sh = rows * (th + lab) + (rows + 1) * gap;
  const html = `<!doctype html><html><body style="margin:0;background:#1b2733;width:${sw}px;height:${sh}px;font:bold 15px Arial;color:#e8eef3">${tiles.map((x, i) => {
    const c = i % cols, rr = Math.floor(i / cols);
    return `<div style="position:absolute;left:${gap + c * (tw + gap)}px;top:${gap + rr * (th + lab + gap)}px"><div style="height:${lab}px">${x.id} · ${fmt(x.t)}</div><img src="${fileUrl(x.f)}" style="width:${tw}px;height:${th}px;display:block"></div>`;
  }).join('')}</body></html>`;
  const hf = path.join(qd, 'contact.html');
  fs.writeFileSync(hf, html);
  const b = await chromium.launch({ channel: 'chrome' });
  const pg = await b.newPage({ viewport: { width: sw, height: sh } });
  await pg.goto(fileUrl(hf));
  await pg.evaluate(async () => Promise.all([...document.images].map((i) => (i.complete ? 0 : new Promise((r) => { i.onload = i.onerror = r; })))));
  await pg.screenshot({ path: path.join(pv, 'contact.png') });
  await b.close();
  report.contactSheet = path.join(pv, 'contact.png');
  // SRT: glossary casing, and no offline claim about My Inventory / Hospital Inventory
  if (fs.existsSync(OUT_SRT)) {
    const srt = fs.readFileSync(OUT_SRT, 'utf8');
    const bad = [];
    for (const [re, why] of [[/\b(?:ess|Ess)\b/g, 'ESS casing'], [/\baudit(?:s)?\b/g, 'Audit casing'], [/\bAudit trunk\b|\baudit Trunk\b/g, 'Audit Trunk casing'], [/\bAudit consignment\b/g, 'Audit Consignment casing'], [/\bback office\b|\bBack office\b|\bback Office\b/g, 'Back Office casing']]) for (const m of srt.matchAll(re)) bad.push(`${why}: "${m[0]}"`);
    for (const line of srt.split(/\r?\n/)) if (/(My|Hospital) Inventory/.test(line) && /offline|without signal/i.test(line)) bad.push(`offline claim: ${line}`);
    report.srt = { cues: (srt.match(/-->/g) || []).length, problems: bad };
  }
  fs.writeFileSync(wp('qa.json'), JSON.stringify(report, null, 2));
  const v = pj.streams.find((x) => x.codec_type === 'video'), a = pj.streams.find((x) => x.codec_type === 'audio');
  console.log(`video ${v.codec_name} ${v.profile} ${v.width}x${v.height} ${v.r_frame_rate} ${v.pix_fmt} start ${v.start_time} dur ${v.duration}`);
  console.log(`audio ${a.codec_name} ${a.sample_rate} Hz ${a.channels} ch start ${a.start_time} dur ${a.duration}`);
  console.log(`file ${(pj.format.size / 1048576).toFixed(1)} MB, ${fmt(+pj.format.duration)}; loudness I ${report.loudness.I} LUFS, true peak ${report.loudness.truePeak} dBFS`);
  console.log(`sync: max |delta| ${report.syncMaxAbsMs} ms over ${report.sync.length} sentences; worst ${report.sync.slice().sort((x, y) => Math.abs(y.deltaMs) - Math.abs(x.deltaMs)).slice(0, 4).map((x) => `${x.id} ${x.deltaMs}`).join(', ')}`);
  // before the fade the frame is the previous state, after it this state
  const badStates = report.states.filter((x) => !(x.afterVsThis > x.afterVsPrev + 3) || !(x.beforeVsPrev > x.beforeVsThis + 3));
  console.log(`state timing: ${report.states.length} phone/card state changes checked, ${badStates.length} suspicious${badStates.length ? ': ' + badStates.map((x) => `${x.id}s${x.k}`).join(', ') : ''}`);
  if (report.srt) console.log(`srt: ${report.srt.cues} cues, ${report.srt.problems.length} problem(s)${report.srt.problems.length ? ': ' + report.srt.problems.join('; ') : ''}`);
  console.log(`contact sheet ${report.contactSheet}`);
}

(async () => {
  const steps = { tts: stepTts, plan: stepPlan, render: stepRender, clips: stepClips, assemble: stepAssemble, qa: stepQa };
  const run = step === 'all' ? Object.keys(steps) : [step];
  for (const s of run) {
    if (!steps[s]) throw new Error('unknown step ' + s);
    console.log(`== ${s}`);
    await steps[s]();
  }
})().catch((e) => { console.error('ERROR: ' + e.message); process.exit(1); });
