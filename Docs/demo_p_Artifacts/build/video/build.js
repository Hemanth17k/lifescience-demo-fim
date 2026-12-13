#!/usr/bin/env node
'use strict';
// Narrated FIM demo video (1920x1080, 30 fps, H.264 + AAC) from the stills in ../../shots, scene data in scenes.js.
//
//   node build.js all      --work <dir> --logo <accellor-logo-on-dark.png> [--voice en-US-AndrewMultilingualNeural]
//   node build.js <step>   --work <dir> [--logo <png>] [--only V03,V18]      steps: tts plan render clips assemble qa
//
// tts       narration via ../../../../demo_p_deploy/capture/tts.js (Edge neural voice; only the caption text is sent)
// plan      scene slot = max(script duration, narration + 0.6 s), whole frames; voice starts 0.3 s into the slot
// render    frames with Playwright (Chrome): cards, phone + zoom card, desktop shot states at 2x, caption band
// clips     one clip per scene with ffmpeg (state crossfades; desktop: slow push-in with zoompan)
// assemble  0.4 s crossfades between scenes, narration mix, two-pass loudnorm to -16 LUFS, MP4 + SRT in ../../out
// qa        contact sheet (../../out/video_preview/contact.png), loudness, A/V sync, caption fit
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
const OUT = path.join(ART, 'out');
const OUT_MP4 = path.join(OUT, 'FIM_Demo_Video_Accellor.mp4');
const OUT_SRT = path.join(OUT, 'FIM_Demo_Video_Accellor.srt');
const LOCAL = process.env.LOCALAPPDATA || path.join(require('os').homedir(), 'AppData', 'Local');
const FFDIR = process.env.FFMPEG_DIR || path.join(LOCAL, 'Programs', 'ffmpeg');
const EXE = process.platform === 'win32' ? '.exe' : '';
const FFMPEG = path.join(FFDIR, 'ffmpeg' + EXE);
const FFPROBE = path.join(FFDIR, 'ffprobe' + EXE);

const args = process.argv.slice(2);
const step = args[0];
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 && i + 1 < args.length ? args[i + 1] : d; };
const WORK = path.resolve(opt('--work', process.env.VIDEO_WORK || ''));
const LOGO = opt('--logo', process.env.ACCELLOR_LOGO);
const VOICE = opt('--voice', 'en-US-AndrewMultilingualNeural');
const ONLY = (opt('--only', '') || '').split(',').filter(Boolean);
if (!step || !opt('--work', process.env.VIDEO_WORK)) {
  console.log(fs.readFileSync(__filename, 'utf8').split(/\r?\n/).slice(2).filter((l) => l.startsWith('//')).map((l) => l.slice(3)).join('\n'));
  process.exit(2);
}

// ---- Look and timing ---------------------------------------------------------------------------------------------
const W = 1920, H = 1080, FPS = 30;
const IMG_H = 915;                 // image area above the caption band
const XF = 0.4;                    // crossfade between scenes
const SX = 0.3;                    // crossfade between states inside a scene
const VOICE_AT = 0.3;              // narration starts this far into the scene slot
const PAD = 0.6;                   // slot >= narration + PAD
const FIRST_STATE_AT = 0.5;        // first highlight / zoom card fades in here
const C = { navy: '#0A1F32', teal: '#1F8078', tealOnNavy: '#62D2C8', purple: '#5B45B5', grey: '#C9D3DC', muted: '#8FA3B5' };
// Phone: 1280x2856 screen at 0.3 -> 384x857, 14 px bezel, group (phone + gap + zoom area) centred.
const PH = { scale: 0.3, x: 299, y: 15, bezel: 14, w: 384, h: 857, cardX: 821, cardW: 800, cardMaxH: 760, zMax: 1.25 };
// Desktop: 2x state images padded to the image-area aspect so zoompan keeps the aspect.
const ASPECT = W / IMG_H;
const D2 = { padW: 4532, padX: 346, w: 3840, h: 2160 };

const frames = (s) => Math.round(s * FPS);
const ceilFrame = (s) => Math.ceil(s * FPS - 1e-6) / FPS;
const fileUrl = (p) => pathToFileURL(p).href;
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const mkdir = (d) => { fs.mkdirSync(d, { recursive: true }); return d; };
const wp = (...p) => path.join(WORK, ...p);
const readJson = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const active = () => ALL.filter((s) => !s.dropped);
const want = (s) => !ONLY.length || ONLY.includes(s.id);

function ff(argv, opts = {}) {
  const r = spawnSync(FFMPEG, ['-hide_banner', '-nostdin', '-y', ...argv], { encoding: 'utf8', maxBuffer: 1 << 28, ...opts });
  if (r.status !== 0) throw new Error('ffmpeg failed: ' + (r.stderr || '').split(/\r?\n/).slice(-15).join('\n'));
  return r.stderr || '';
}
function probeJson(file, extra = []) {
  return JSON.parse(execFileSync(FFPROBE, ['-v', 'error', ...extra, '-of', 'json', file], { encoding: 'utf8', maxBuffer: 1 << 26 }));
}

// ---- tts -----------------------------------------------------------------------------------------------------------
// One tts.js call per line (each with its own folder and manifest), so an occasional dropped connection from the
// service costs one retry of one line, and unchanged lines are reused.
function stepTts() {
  const dir = mkdir(wp('tts'));
  const lines = active().filter((s) => s.caption).map((s) => ({ id: s.id, text: s.say || spoken(s.caption) }));
  fs.writeFileSync(wp('narration.json'), JSON.stringify({ voice: VOICE, lines }, null, 2));
  const all = [];
  for (const l of lines) {
    const one = path.join(dir, `${l.id}.json`);
    fs.writeFileSync(one, JSON.stringify({ voice: VOICE, lines: [l] }));
    let ok = false;
    for (let attempt = 1; attempt <= 6 && !ok; attempt++) {
      const r = spawnSync(process.execPath, [path.join(CAPTURE, 'tts.js'), 'synth', one, '--out', path.join(dir, l.id), '--voice', VOICE, '--pauses'], { encoding: 'utf8' });
      ok = r.status === 0;
      if (!ok) { console.log(`  ${l.id}: attempt ${attempt} failed: ${(r.stderr || r.stdout || '').trim().split(/\r?\n/).pop()}`); spawnSync(process.execPath, ['-e', 'setTimeout(()=>{},3000*' + attempt + ')']); }
    }
    if (!ok) throw new Error(`${l.id}: narration failed after 6 attempts`);
    const rec = readJson(path.join(dir, l.id, 'manifest.json')).lines[0];
    all.push(rec);
    console.log(`${l.id}\t${rec.durationSec.toFixed(2)} s${rec.reused ? '\t(reused)' : ''}\t${l.text}`);
  }
  const total = all.reduce((a, l) => a + l.durationSec, 0);
  fs.writeFileSync(path.join(dir, 'manifest.json'), JSON.stringify({ voice: VOICE, totalSec: Math.round(total * 100) / 100, lines: all }, null, 2));
  console.log(`narration ${total.toFixed(1)} s in ${all.length} lines, voice ${VOICE}`);
}

// ---- plan ----------------------------------------------------------------------------------------------------------
function innerPauses(line) {
  const d = line.durationSec;
  return (line.pauses || []).filter((p) => p.at > 0.05 && p.at + p.len < d - 0.05);
}
function edgeSilence(line) {
  const ps = line.pauses || [];
  const lead = ps.length && ps[0].at <= 0.05 ? ps[0].len : 0;
  const last = ps[ps.length - 1];
  const trail = last && last.at + last.len >= line.durationSec - 0.05 ? last.len : 0;
  return { lead, trail };
}
function clampCam([cx, cy, w], id) {
  w = Math.min(w, 1920, 1080 * ASPECT);
  const h = w / ASPECT;
  const ncx = Math.min(Math.max(cx, w / 2), 1920 - w / 2);
  const ncy = Math.min(Math.max(cy, h / 2), 1080 - h / 2);
  if (Math.abs(ncx - cx) > 0.5 || Math.abs(ncy - cy) > 0.5) console.log(`  ${id}: camera moved inside the image (${cx},${cy}) -> (${Math.round(ncx)},${Math.round(ncy)})`);
  return [ncx, ncy, w];
}

function stepPlan() {
  const man = readJson(wp('tts', 'manifest.json'));
  const byId = Object.fromEntries(man.lines.map((l) => [l.id, l]));
  const list = active();
  let t = 0;
  const out = [];
  list.forEach((s, i) => {
    const last = i === list.length - 1;
    const line = byId[s.id];
    if (s.caption && !line) throw new Error(`${s.id}: no narration in the manifest; run the tts step`);
    if (line && line.text !== (s.say || spoken(s.caption))) throw new Error(`${s.id}: narration text changed; run the tts step`);
    const narr = line ? line.durationSec : 0;
    const slot = ceilFrame(Math.max(s.dur, line ? narr + PAD : 0));
    const L = slot + (last ? 0 : XF);
    // State start times: 0 = bare (no highlight); then one per focus / highlight state.
    const n = s.type === 'phone' ? s.focus.length : s.type === 'desktop' ? s.states.length : 0;
    const T = [0];
    if (n >= 1) T.push(FIRST_STATE_AT);
    for (let k = 2; k <= n; k++) {
      // Switch at the narration pause nearest to the share of the line this state starts at; else at that share.
      const share = (k - 1) / n;
      const ps = innerPauses(line).filter((p) => p.len >= 0.12);
      let at = VOICE_AT + narr * share;
      if (ps.length) {
        const best = ps.reduce((a, p) => (Math.abs(p.at + p.len / 2 - narr * share) < Math.abs(a.at + a.len / 2 - narr * share) ? p : a));
        at = VOICE_AT + best.at + best.len / 2 - SX / 2;
      }
      at = Math.min(Math.max(at, T[k - 1] + 1.3), L - XF - 1.0);
      T.push(Math.round(at * FPS) / FPS);
    }
    const rec = { id: s.id, type: s.type, start: Math.round(t * FPS) / FPS, slot, L, T, narr, caption: s.caption || null };
    if (line) Object.assign(rec, { voice: line.file, voiceAt: rec.start + VOICE_AT, edge: edgeSilence(line) });
    if (s.type === 'desktop') rec.cam = { from: clampCam(s.cam.from, s.id), to: clampCam(s.cam.to, s.id) };
    out.push(rec);
    t += slot;
  });
  const total = Math.round(t * FPS) / FPS;
  fs.writeFileSync(wp('timeline.json'), JSON.stringify({ fps: FPS, total, xf: XF, voiceAt: VOICE_AT, scenes: out }, null, 2));
  for (const r of out) console.log(`${r.id}\t${fmt(r.start)}\t${r.slot.toFixed(2)} s\tnarr ${r.narr.toFixed(2)}\tstates ${r.T.map((x) => x.toFixed(2)).join(' ')}`);
  console.log(`total ${fmt(total)} (${total.toFixed(2)} s), ${out.length} scenes, ${out.filter((r) => r.caption).length} narrated`);
}
function fmt(s) { const m = Math.floor(s / 60); return `${m}:${(s - m * 60).toFixed(1).padStart(4, '0')}`; }

// ---- render --------------------------------------------------------------------------------------------------------
const BASE_CSS = `
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:${W}px;height:${H}px;overflow:hidden;font-family:Arial,Helvetica,sans-serif}
body{background:${C.navy};position:relative}
.band{position:absolute;left:0;top:${IMG_H}px;width:${W}px;height:${H - IMG_H}px;background:${C.navy};display:flex;flex-direction:column;align-items:center;justify-content:center;gap:13px}
.label{background:${C.teal};color:#fff;font-weight:700;font-size:20px;letter-spacing:2.5px;padding:7px 18px 6px;border-radius:6px;line-height:1.15;white-space:nowrap}
.label .sep{opacity:.7;padding:0 12px}
.cap{color:#fff;font-size:34px;line-height:1.25;max-width:1720px;text-align:center}
.tag{position:absolute;right:24px;top:20px;background:rgba(10,31,50,.92);color:#DCE4EB;font-size:18px;line-height:1.2;padding:7px 14px;border-radius:6px;border:1px solid rgba(201,211,220,.5);white-space:nowrap}
`;
const bandHtml = (s) => `<div class="band"><div class="label" id="label">${esc(s.label[0])}<span class="sep">|</span>${esc(s.label[1])}</div><div class="cap" id="cap">${esc(s.caption)}</div></div>`;
const tagHtml = (s) => (s.tag ? `<div class="tag" id="tag">${esc(s.tag)}</div>` : '');
const page = (css, body, transparent) => `<!doctype html><html><head><meta charset="utf-8"><style>${BASE_CSS}${transparent ? 'html,body{background:transparent}' : ''}${css}</style></head><body>${body}</body></html>`;

function cardHtml(s) {
  const logoH = s.type === 'section' ? 40 : 56;
  const css = `
.logo{position:absolute;left:160px;top:${s.type === 'section' ? 80 : 92}px;height:${logoH}px}
.col{position:absolute;left:160px;top:0;width:1600px;height:${H}px;display:flex;flex-direction:column;justify-content:center}
.bar{width:112px;height:8px;background:${C.purple};margin-bottom:34px;border-radius:1px}
.kicker{color:${C.tealOnNavy};font-weight:700;font-size:24px;letter-spacing:4px;margin-bottom:20px}
.title{color:#fff;font-weight:700;font-size:${s.type === 'section' ? 64 : 76}px;line-height:1.12}
.sub{color:${C.grey};font-size:${s.type === 'section' ? 30 : 34}px;margin-top:24px;line-height:1.3}
.note{color:${C.muted};font-size:24px;margin-top:44px}
.foot{position:absolute;left:0;bottom:0;width:${W}px;height:6px;background:linear-gradient(90deg,${C.teal},${C.purple})}`;
  const body = `<img class="logo" src="${fileUrl(LOGO)}">
<div class="col"><div class="bar"></div>${s.kicker ? `<div class="kicker">${esc(s.kicker)}</div>` : ''}<div class="title">${esc(s.title)}</div>
${s.sub ? `<div class="sub">${esc(s.sub)}</div>` : ''}${s.note ? `<div class="note">${esc(s.note)}</div>` : ''}</div><div class="foot"></div>`;
  return page(css, body);
}

function phoneHtml(s, k) {
  const shot = path.join(SHOTS, 'phone', s.shot);
  const sx = PH.x + PH.bezel, sy = PH.y + PH.bezel;
  const css = `
.phone{position:absolute;left:${PH.x}px;top:${PH.y}px;width:${PH.w + 2 * PH.bezel}px;height:${PH.h + 2 * PH.bezel}px;border-radius:54px;background:linear-gradient(150deg,#22313F,#070D14 60%);box-shadow:0 28px 70px rgba(0,0,0,.55),0 0 0 1.5px #3B5166}
.screen{position:absolute;left:${sx}px;top:${sy}px;width:${PH.w}px;height:${PH.h}px;border-radius:40px;overflow:hidden;background:#fff}
.screen img{display:block;width:${1280 * PH.scale}px;height:${2856 * PH.scale}px}
.ol{position:absolute;border:3px solid ${C.purple};border-radius:8px;box-shadow:0 0 0 1.5px #fff,0 0 16px rgba(91,69,181,.55)}
.card{position:absolute;overflow:hidden;border-radius:12px;border:4px solid ${C.purple};box-shadow:0 0 0 2px rgba(255,255,255,.92),0 24px 60px rgba(0,0,0,.5);background:#fff}
.card img{position:absolute;display:block}
svg{position:absolute;left:0;top:0}
.band{background:transparent}`;
  let extra = '';
  if (k > 0) {
    const [x1, y1, x2, y2] = s.focus[k - 1].r;
    const rw = x2 - x1, rh = y2 - y1;
    // outline on the phone (display px), kept inside the screen
    const oL = Math.max(sx, sx + x1 * PH.scale - 3), oT = Math.max(sy, sy + y1 * PH.scale - 3);
    const oR = Math.min(sx + PH.w, sx + x2 * PH.scale + 3), oB = Math.min(sy + PH.h, sy + y2 * PH.scale + 3);
    const z = Math.min(PH.cardW / rw, PH.cardMaxH / rh, PH.zMax);
    const cw = Math.round(rw * z), ch = Math.round(rh * z);
    const cL = Math.round(PH.cardX + (PH.cardW - cw) / 2) - 4;
    const cT = Math.round(Math.min(Math.max((oT + oB) / 2 - ch / 2, 22), IMG_H - 18 - ch)) - 4;
    const cR = cL, cTop = cT, cBot = cT + ch + 8;
    extra = `<svg width="${W}" height="${H}"><polygon points="${oR},${oT} ${cR},${cTop} ${cR},${cBot} ${oR},${oB}" fill="rgba(124,102,224,.13)"/>
<line x1="${oR}" y1="${oT}" x2="${cR}" y2="${cTop}" stroke="rgba(167,155,235,.9)" stroke-width="2"/><line x1="${oR}" y1="${oB}" x2="${cR}" y2="${cBot}" stroke="rgba(167,155,235,.9)" stroke-width="2"/></svg>
<div class="ol" style="left:${oL}px;top:${oT}px;width:${oR - oL}px;height:${oB - oT}px"></div>
<div class="card" style="left:${cL}px;top:${cT}px;width:${cw + 8}px;height:${ch + 8}px"><img src="${fileUrl(shot)}" style="left:${-x1 * z}px;top:${-y1 * z}px;width:${1280 * z}px;height:${2856 * z}px"></div>`;
  }
  const body = `<div class="phone"></div><div class="screen"><img src="${fileUrl(shot)}"></div>${extra}${tagHtml(s)}${bandHtml(s)}`;
  return page(css, body);
}

function desktopStateHtml(img, hl) {
  // The screenshot as captured (scaled only), with the highlight outline on top.
  const shot = path.join(SHOTS, 'desktop', img);
  const boxes = (hl || []).map(([x1, y1, x2, y2]) => `<div class="hl" style="left:${x1 - 7}px;top:${y1 - 7}px;width:${x2 - x1 + 14}px;height:${y2 - y1 + 14}px"></div>`).join('');
  const css = `body{background:#fff}.shot{position:absolute;left:0;top:0;width:1920px;height:1080px}
.hl{position:absolute;border:4px solid ${C.purple};border-radius:10px;box-shadow:0 0 0 2px #fff,0 0 0 7px rgba(91,69,181,.22)}`;
  return page(css, `<img class="shot" src="${fileUrl(shot)}">${boxes}`);
}
const desktopBandHtml = (s) => page('', `${tagHtml(s)}${bandHtml(s)}`, true);

async function stepRender() {
  if (!LOGO || !fs.existsSync(LOGO)) throw new Error('--logo <Accellor logo PNG for dark backgrounds> is required for render');
  const { chromium } = require(path.join(CAPTURE, 'node_modules', 'playwright-core'));
  const dir = mkdir(wp('frames'));
  const tmp = mkdir(wp('html'));
  const browser = await chromium.launch({ channel: 'chrome' });
  const p1 = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  const p2 = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 2 });
  const qaFile = wp('caption_qa.json');
  const qa = fs.existsSync(qaFile) ? readJson(qaFile) : {};
  async function shoot(pg, html, file, transparent) {
    const h = path.join(tmp, path.basename(file, '.png') + '.html');
    fs.writeFileSync(h, html);
    await pg.goto(fileUrl(h));
    await pg.evaluate(async () => { await document.fonts.ready; await Promise.all([...document.images].map((i) => (i.complete ? 0 : new Promise((r) => { i.onload = i.onerror = r; })))); });
    const bad = await pg.evaluate(() => [...document.images].filter((i) => !i.naturalWidth).map((i) => i.src));
    if (bad.length) throw new Error('image did not load: ' + bad.join(', '));
    await pg.screenshot({ path: file, omitBackground: !!transparent });
  }
  async function measure(pg, s) {
    const m = await pg.evaluate(() => {
      const r = (id) => { const e = document.getElementById(id); if (!e) return null; const b = e.getBoundingClientRect(); return { l: b.left, t: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height }; };
      const cap = document.getElementById('cap');
      return { cap: r('cap'), label: r('label'), tag: r('tag'), lh: parseFloat(getComputedStyle(cap).lineHeight) };
    });
    const lines = Math.round(m.cap.h / m.lh);
    const problems = [];
    if (lines > 2) problems.push(`caption has ${lines} lines`);
    if (m.label.t < IMG_H + 6) problems.push(`label top ${m.label.t.toFixed(0)} is above the band`);
    if (m.cap.b > H - 8) problems.push(`caption bottom ${m.cap.b.toFixed(0)} leaves the band`);
    if (m.cap.l < 40 || m.cap.r > W - 40) problems.push('caption wider than the band');
    if (m.tag && (m.tag.l < W / 2 || m.tag.b > IMG_H)) problems.push('honesty tag out of place');
    qa[s.id] = { lines, captionBox: [Math.round(m.cap.l), Math.round(m.cap.t), Math.round(m.cap.r), Math.round(m.cap.b)], labelTop: Math.round(m.label.t), problems };
    if (problems.length) throw new Error(`${s.id}: ${problems.join('; ')}`);
  }
  for (const s of active().filter(want)) {
    if (s.type === 'title' || s.type === 'section' || s.type === 'closing') {
      await shoot(p1, cardHtml(s), path.join(dir, `${s.id}_s0.png`));
    } else if (s.type === 'phone') {
      for (let k = 0; k <= s.focus.length; k++) await shoot(p1, phoneHtml(s, k), path.join(dir, `${s.id}_s${k}.png`));
      await measure(p1, s);
    } else if (s.type === 'desktop') {
      await shoot(p1, desktopBandHtml(s), path.join(dir, `${s.id}_band.png`), true);
      await measure(p1, s);
      await shoot(p2, desktopStateHtml(s.states[0].img, []), path.join(dir, `${s.id}_s0.png`));
      for (let k = 1; k <= s.states.length; k++) await shoot(p2, desktopStateHtml(s.states[k - 1].img, s.states[k - 1].hl), path.join(dir, `${s.id}_s${k}.png`));
    }
    console.log(`rendered ${s.id}`);
  }
  fs.writeFileSync(qaFile, JSON.stringify(qa, null, 2));
  await browser.close();
}

// ---- clips ---------------------------------------------------------------------------------------------------------
function stepClips() {
  const tl = readJson(wp('timeline.json'));
  const dir = mkdir(wp('clips'));
  const fr = wp('frames');
  for (const r of tl.scenes.filter(want)) {
    const N = frames(r.L);
    const states = r.T.map((t0, k) => ({ file: path.join(fr, `${r.id}_s${k}.png`), t0, len: (k < r.T.length - 1 ? r.T[k + 1] + SX : r.L) - t0 + 2 / FPS }));
    const inputs = [];
    states.forEach((st) => inputs.push('-loop', '1', '-framerate', String(FPS), '-t', st.len.toFixed(4), '-i', st.file));
    const isDesk = r.type === 'desktop';
    const g = [];
    states.forEach((st, k) => g.push(`[${k}:v]${isDesk ? `pad=${D2.padW}:${D2.h}:${D2.padX}:0:color=0x0A1F32,` : ''}format=yuv444p,setsar=1,settb=AVTB,fps=${FPS}[a${k}]`));
    let cur = 'a0';
    for (let k = 1; k < states.length; k++) { g.push(`[${cur}][a${k}]xfade=transition=fade:duration=${SX}:offset=${r.T[k].toFixed(4)}[x${k}]`); cur = `x${k}`; }
    if (isDesk) {
      const [cx0, cy0, w0] = r.cam.from, [cx1, cy1, w1] = r.cam.to;
      const E = `(0.5-0.5*cos(PI*on/${Math.max(1, N - 1)}))`;
      const w = `(${w0.toFixed(3)}+(${(w1 - w0).toFixed(3)})*${E})`;
      const cx = `(${cx0.toFixed(3)}+(${(cx1 - cx0).toFixed(3)})*${E})`;
      const cy = `(${cy0.toFixed(3)}+(${(cy1 - cy0).toFixed(3)})*${E})`;
      inputs.push('-loop', '1', '-framerate', String(FPS), '-t', (r.L + 0.2).toFixed(3), '-i', path.join(fr, `${r.id}_band.png`));
      const bi = states.length;
      g.push(`[${cur}]zoompan=z='${D2.padW}/(2*${w})':x='${D2.padX}+2*${cx}-${w}':y='2*${cy}-${w}/${ASPECT.toFixed(6)}':d=1:s=${W}x${IMG_H}:fps=${FPS},setsar=1,pad=${W}:${H}:0:0:color=0x0A1F32[zp]`);
      g.push(`[${bi}:v]format=rgba,settb=AVTB,fps=${FPS}[band]`);
      g.push(`[zp][band]overlay=0:0:format=auto,format=yuv444p[out]`);
    } else {
      g.push(`[${cur}]format=yuv444p[out]`);
    }
    const file = path.join(dir, `${r.id}.mp4`);
    ff([...inputs, '-filter_complex', g.join(';'), '-map', '[out]', '-frames:v', String(N), '-r', String(FPS), '-c:v', 'libx264', '-preset', 'fast', '-crf', '10', '-pix_fmt', 'yuv444p', file]);
    const got = probeJson(file, ['-count_frames', '-select_streams', 'v:0', '-show_entries', 'stream=nb_read_frames,width,height']).streams[0];
    if (parseInt(got.nb_read_frames, 10) !== N) throw new Error(`${r.id}: clip has ${got.nb_read_frames} frames, expected ${N}`);
    console.log(`clip ${r.id}\t${N} frames\t${r.L.toFixed(2)} s`);
  }
}

// ---- assemble ------------------------------------------------------------------------------------------------------
function stepAssemble() {
  const tl = readJson(wp('timeline.json'));
  const list = tl.scenes;
  const NT = frames(tl.total);
  // 1. video: crossfade chain; each transition starts at the next scene's slot start.
  const inputs = [];
  list.forEach((r) => inputs.push('-i', wp('clips', `${r.id}.mp4`)));
  const g = list.map((r, i) => `[${i}:v]settb=AVTB,fps=${FPS},format=yuv444p,setsar=1[c${i}]`);
  let cur = 'c0';
  for (let i = 1; i < list.length; i++) { g.push(`[${cur}][c${i}]xfade=transition=fade:duration=${XF}:offset=${list[i].start.toFixed(4)}[v${i}]`); cur = `v${i}`; }
  g.push(`[${cur}]format=yuv420p[vout]`);
  const video = wp('video_noaudio.mp4');
  ff([...inputs, '-filter_complex', g.join(';'), '-map', '[vout]', '-frames:v', String(NT), '-r', String(FPS), '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-tune', 'stillimage', '-profile:v', 'high', '-level', '4.2', '-pix_fmt', 'yuv420p', '-an', video]);
  // 2. narration: each line placed at its scene start + VOICE_AT (sample-exact), mono 48 kHz.
  const SR = 48000;
  const total = new Float32Array(Math.ceil(tl.total * SR));
  for (const r of list.filter((x) => x.voice)) {
    const raw = execFileSync(FFMPEG, ['-v', 'error', '-i', r.voice, '-f', 'f32le', '-ac', '1', '-ar', String(SR), '-'], { maxBuffer: 1 << 27 });
    const pcm = new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4);
    const at = Math.round(r.voiceAt * SR);
    if (at + pcm.length > total.length) throw new Error(`${r.id}: narration runs past the end`);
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
  // 4. subtitles from the real timeline: voice start to scene end - 0.3 s.
  let n = 0;
  const srt = list.filter((r) => r.caption).map((r) => `${++n}\n${srtTime(r.voiceAt)} --> ${srtTime(r.start + r.slot - 0.3)}\n${r.caption}\n`).join('\n');
  fs.writeFileSync(OUT_SRT, srt);
  console.log(`wrote ${OUT_MP4}\nwrote ${OUT_SRT}\nraw mix I ${j0.input_i} LUFS / TP ${j0.input_tp} dBTP; after gain + limiter I ${j.input_i} LUFS / TP ${j.input_tp} dBTP; final loudnorm ${nt}`);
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
  // container and streams
  const pj = probeJson(OUT_MP4, ['-show_entries', 'format=duration,size:stream=codec_type,codec_name,profile,width,height,r_frame_rate,pix_fmt,sample_rate,channels,start_time,duration']);
  report.format = pj.format; report.streams = pj.streams;
  // loudness of the final audio
  const eb = ff(['-i', OUT_MP4, '-map', '0:a', '-af', 'ebur128=peak=true', '-f', 'null', '-']);
  const sum = eb.slice(eb.lastIndexOf('Summary:'));
  report.loudness = { I: (sum.match(/I:\s+(-?[\d.]+) LUFS/) || [])[1], truePeak: (sum.match(/Peak:\s+(-?[\d.]+) dBFS/) || [])[1] };
  // A/V sync: speech onsets in the final file vs. the planned voice start of every narrated scene
  const sd = ff(['-i', OUT_MP4, '-map', '0:a', '-af', 'silencedetect=noise=-38dB:d=0.25', '-f', 'null', '-']);
  const onsets = [...sd.matchAll(/silence_end: ([\d.]+)/g)].map((m) => parseFloat(m[1]));
  // each clip's own lead-in silence, measured with the same detector settings (a short lead is not in the manifest)
  const leadOf = (file) => { const o = ff(['-i', file, '-af', 'silencedetect=noise=-38dB:d=0.02', '-f', 'null', '-']); const m = o.match(/silence_start: (-?[\d.e-]+)[\s\S]*?silence_end: ([\d.]+)/); return m && parseFloat(m[1]) <= 0.01 ? parseFloat(m[2]) : 0; };
  report.sync = list.filter((r) => r.voice).map((r) => {
    const expect = r.voiceAt + leadOf(r.voice);
    const near = onsets.reduce((a, o) => (Math.abs(o - expect) < Math.abs(a - expect) ? o : a), Infinity);
    return { id: r.id, expected: +expect.toFixed(3), detected: near, deltaMs: Math.round((near - expect) * 1000) };
  });
  report.syncMaxAbsMs = Math.max(...report.sync.map((x) => Math.abs(x.deltaMs)));
  // frame at the speech onset of three scenes: it must be that scene's first state, not the previous scene
  const pick = ['V05', 'V20', 'V35'].map((id) => list.findIndex((r) => r.id === id)).filter((i) => i > 0);
  const qd = mkdir(wp('qa'));
  report.onsetFrames = pick.map((i) => {
    const r = list[i], prev = list[i - 1];
    const s = report.sync.find((x) => x.id === r.id);
    const f = path.join(qd, `${r.id}_onset.png`);
    ff(['-ss', s.detected.toFixed(3), '-i', OUT_MP4, '-frames:v', '1', f]);
    const fr = probeJson(OUT_MP4, ['-select_streams', 'v:0', '-read_intervals', `${(s.detected - 0.05).toFixed(3)}%+0.1`, '-show_entries', 'frame=pts_time']).frames.map((x) => +x.pts_time);
    const psnr = (a, b) => { const o = ff(['-i', a, '-i', b, '-lavfi', '[0:v]format=yuv444p[a];[1:v]scale=1920:1080,format=yuv444p[b];[a][b]psnr', '-f', 'null', '-']); return parseFloat((o.match(/average:([\d.inf]+)/) || [])[1]); };
    const prevLast = path.join(wp('frames'), `${prev.id}_s${prev.T.length - 1}.png`);
    return { id: r.id, onset: s.detected, framePts: fr, psnrThisScene: psnr(f, path.join(wp('frames'), `${r.id}_s0.png`)), psnrPrevScene: prev.type === 'desktop' ? null : psnr(f, prevLast) };
  });
  // caption fit (measured in the render step)
  const cq = readJson(wp('caption_qa.json'));
  report.captions = { checked: Object.keys(cq).length, maxLines: Math.max(...Object.values(cq).map((x) => x.lines)), problems: Object.entries(cq).filter(([, v]) => v.problems.length) };
  // contact sheet: one frame per scene, near the end of its slot (all highlights on)
  const pv = mkdir(path.join(OUT, 'video_preview'));
  const tiles = list.map((r) => {
    const t = r.type === 'title' || r.type === 'section' || r.type === 'closing' ? r.start + r.slot / 2 : r.start + r.slot - 0.45;
    const f = path.join(qd, `${r.id}_end.png`);
    ff(['-ss', t.toFixed(3), '-i', OUT_MP4, '-frames:v', '1', f]);
    return { id: r.id, t, f };
  });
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
  fs.writeFileSync(wp('qa.json'), JSON.stringify(report, null, 2));
  const v = pj.streams.find((x) => x.codec_type === 'video'), a = pj.streams.find((x) => x.codec_type === 'audio');
  console.log(`video ${v.codec_name} ${v.profile} ${v.width}x${v.height} ${v.r_frame_rate} ${v.pix_fmt} start ${v.start_time} dur ${v.duration}`);
  console.log(`audio ${a.codec_name} ${a.sample_rate} Hz ${a.channels} ch start ${a.start_time} dur ${a.duration}`);
  console.log(`file ${(pj.format.size / 1048576).toFixed(1)} MB, ${fmt(+pj.format.duration)}; loudness I ${report.loudness.I} LUFS, true peak ${report.loudness.truePeak} dBFS`);
  console.log(`sync: max |delta| ${report.syncMaxAbsMs} ms over ${report.sync.length} lines`);
  for (const o of report.onsetFrames) console.log(`onset ${o.id} @ ${o.onset}s frames ${o.framePts.join(',')} PSNR this ${o.psnrThisScene} dB, previous ${o.psnrPrevScene}`);
  console.log(`captions: ${report.captions.checked} checked, max ${report.captions.maxLines} line(s), ${report.captions.problems.length} problem(s)`);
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
