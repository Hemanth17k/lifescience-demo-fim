#!/usr/bin/env node
'use strict';
// Android phone capture helper (wraps adb). Works with a remote adb server (ADB_HOST / ADB_PORT / ADB_SERIAL).
//
//   node phone.js shot <name>                      screenshot -> out/phone/<name>.png
//   node phone.js dump [--all] [--save <name>]     visible text / content-desc elements with bounds (uiautomator)
//   node phone.js tap <x> <y>
//   node phone.js tapText "<text>" [--contains] [--nth N | --last] [--timeout S]
//   node phone.js waitText "<text>" [timeoutSec] [--exact] [--gone]
//   node phone.js type "<text>" [--clear] [--noverify]
//                                                  types into the focused field, then checks the field's text (retypes
//                                                  slowly once if a WebView dropped keys). Never presses Enter.
//   node phone.js clear                            empties the focused field (Ctrl+A, Del; falls back to backspaces)
//   node phone.js key BACK|ENTER|HOME|TAB|DEL|APP_SWITCH|<keycode>
//   node phone.js swipe <x1> <y1> <x2> <y2> [ms]
//   node phone.js scrollDown [n] | scrollUp [n]
//   node phone.js record <name> <seconds> [--bitrate 8M] [--size WxH|native] [--cfr]
//                                                  screenrecord (max 180 s, no audio) -> out/phone/<name>.mp4
//                                                  (--cfr also writes <name>_cfr.mp4 at a constant 30 fps for editors)
//   node phone.js recordStop                       stops a running record early (the record command then pulls the file)
//   node phone.js demo on|off                      clean status bar (clock 9:41, full battery, wifi only, no notification icons)
//   node phone.js launch                           bring the Salesforce app to the front
//   node phone.js info                             device, screen size, focused activity, demo-mode setting
//   node phone.js autocap <folder> [intervalSec=1.5] [--duration S]
//                                                  passive capture while a person drives the phone: a screencap every
//                                                  interval, saved only when the screen changed (status-bar clock ignored)
//                                                  -> out/phone/<folder>/0001_18-52-03.png + index.csv.
//                                                  Stop with Ctrl+C or by creating out/phone/<folder>/STOP.
//   node phone.js pick <folder> <seq|file> <shotName>   copy a chosen frame to out/phone/<shotName>.png
//   node phone.js pick <folder> <list.txt>         same, for lines "<seq|file> <shotName>" (e.g. "12 P05_ess_lines")
//   node phone.js run <steps.txt>                  run a list of the commands above, one per line; extra steps:
//                                                  sleep <s> | recordStart <name> [maxSec] | recordStop | # comment
const fs = require('fs');
const path = require('path');
const { execFile, spawn } = require('child_process');
const { cfg, outPath, probe, safeName, usageOf } = require('./common');
const usage = () => usageOf(__filename);

const APP_PKG = process.env.PHONE_APP || 'com.salesforce.chatter';
// The emulator's H.264 encoder rejects 1280x2856; 1088x2432 is the largest tested size with the same aspect ratio.
// Without --size, screenrecord would fall back to a pillarboxed 720x1280.
const REC_SIZE = process.env.PHONE_REC_SIZE || '1088x2432';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const KEYS = { BACK: 4, HOME: 3, ENTER: 66, TAB: 61, DEL: 67, BACKSPACE: 67, APP_SWITCH: 187, RECENTS: 187, MENU: 82, ESCAPE: 111, ESC: 111, SEARCH: 84, POWER: 26, WAKEUP: 224, UP: 19, DOWN: 20, LEFT: 21, RIGHT: 22, PAGE_UP: 92, PAGE_DOWN: 93, MOVE_END: 123, MOVE_HOME: 122 };

function adbArgs(rest) {
  const a = [];
  if (cfg.adbHost) a.push('-H', cfg.adbHost, '-P', String(cfg.adbPort));
  if (cfg.adbSerial) a.push('-s', cfg.adbSerial);
  return a.concat(rest);
}

// Runs adb without a shell. Returns stdout (Buffer when binary).
function adb(rest, { binary = false, timeout = 60000, allowFail = false } = {}) {
  return new Promise((resolve, reject) => {
    execFile(cfg.adb, adbArgs(rest), { encoding: binary ? 'buffer' : 'utf8', maxBuffer: 128 * 1024 * 1024, timeout, windowsHide: true }, (err, stdout, stderr) => {
      if (err && !allowFail) { err.message = `adb ${rest.join(' ')} failed: ${String(stderr || err.message).trim()}`; reject(err); } else resolve(stdout);
    });
  });
}
// One device-shell command line (the device's sh parses it).
const sh = (line, o) => adb(['shell', line], o);
const shQuote = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;

let screen = null;
async function screenSize() {
  if (screen) return screen;
  const out = await sh('wm size');
  const m = out.match(/Override size: (\d+)x(\d+)/) || out.match(/Physical size: (\d+)x(\d+)/);
  screen = m ? { w: +m[1], h: +m[2] } : { w: 1080, h: 2400 };
  return screen;
}

// ---------- screenshots ----------
async function shot(name) {
  const buf = await adb(['exec-out', 'screencap', '-p'], { binary: true });
  if (buf.length < 8 || buf.readUInt32BE(0) !== 0x89504e47) throw new Error('screencap did not return a PNG');
  const file = outPath('phone', safeName(name) + '.png');
  fs.writeFileSync(file, buf);
  console.log(`saved ${file} (${buf.readUInt32BE(16)}x${buf.readUInt32BE(20)}, ${Math.round(buf.length / 1024)} KB)`);
  return file;
}

// ---------- uiautomator ----------
const decode = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16))).replace(/&amp;/g, '&');

async function dumpXml() {
  let lastErr = '';
  for (let attempt = 1; attempt <= 4; attempt++) {
    let out = await sh('uiautomator dump /dev/tty', { allowFail: true, timeout: 45000 }).catch((e) => String(e.message));
    out = String(out || '');
    const i = out.indexOf('<?xml');
    const j = out.lastIndexOf('</hierarchy>');
    if (i >= 0 && j > i) return out.slice(i, j + '</hierarchy>'.length);
    // fallback: dump to a file, then cat it
    await sh('uiautomator dump /sdcard/capture_ui.xml', { allowFail: true, timeout: 45000 });
    out = String(await sh('cat /sdcard/capture_ui.xml', { allowFail: true }) || '');
    if (out.includes('</hierarchy>')) return out.slice(out.indexOf('<?xml'));
    lastErr = out.slice(0, 200);
    await sleep(800 * attempt);
  }
  throw new Error('uiautomator dump failed: ' + lastErr);
}

// Flat list of nodes, each with its parents' clickability and a visible flag.
function parseNodes(xml, scr) {
  const nodes = [];
  const stack = [];
  const re = /<node\b([^>]*?)(\/?)>|<\/node>/g;
  let m;
  while ((m = re.exec(xml))) {
    if (m[0] === '</node>') { stack.pop(); continue; }
    const a = {};
    m[1].replace(/([\w-]+)="([^"]*)"/g, (_, k, v) => { a[k] = decode(v); });
    const b = (a.bounds || '').match(/\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]/);
    const bounds = b ? [+b[1], +b[2], +b[3], +b[4]] : [0, 0, 0, 0];
    const parent = stack[stack.length - 1];
    const n = {
      text: (a.text || '').trim(), desc: (a['content-desc'] || '').trim(), id: a['resource-id'] || '', cls: (a.class || '').replace(/^android\.(widget|view|webkit)\./, ''),
      clickable: a.clickable === 'true', inClickable: a.clickable === 'true' || (parent ? parent.inClickable : false), inWebView: /WebView/.test(a.class || '') || (parent ? parent.inWebView : false),
      bounds, cx: Math.round((bounds[0] + bounds[2]) / 2), cy: Math.round((bounds[1] + bounds[3]) / 2),
      focused: a.focused === 'true', hint: (a.hint || '').trim(), editable: /EditText/.test(a.class || ''),
    };
    const w = bounds[2] - bounds[0], h = bounds[3] - bounds[1];
    n.visible = w > 1 && h > 1 && bounds[2] > 0 && bounds[3] > 0 && (!scr || (bounds[0] < scr.w && bounds[1] < scr.h));
    nodes.push(n);
    if (m[2] !== '/') stack.push(n);
  }
  return nodes;
}

async function nodesNow() { return parseNodes(await dumpXml(), await screenSize()); }
const label = (n) => (n.text && n.desc && n.text !== n.desc ? `${n.text} [desc: ${n.desc}]` : n.text || n.desc);

function findMatches(nodes, text, { contains = false } = {}) {
  const t = text.toLowerCase();
  const vis = nodes.filter((n) => n.visible && (n.text || n.desc));
  const exact = vis.filter((n) => n.text === text || n.desc === text);
  const exactI = vis.filter((n) => n.text.toLowerCase() === t || n.desc.toLowerCase() === t);
  const cont = vis.filter((n) => n.text.toLowerCase().includes(t) || n.desc.toLowerCase().includes(t));
  let list = exact.length ? exact : exactI.length ? exactI : contains ? cont : [];
  // A WebView often exposes the same label twice (container + text) at the same spot: keep one.
  list = list.filter((n, i) => list.findIndex((o) => o.cx === n.cx && o.cy === n.cy && label(o) === label(n)) === i);
  // Prefer elements that sit inside something clickable (e.g. the "Visits" tab over the "Visits" page title).
  const clickable = list.filter((n) => n.inClickable);
  if (clickable.length) list = clickable;
  return list;
}

async function dump(opts) {
  const xml = await dumpXml();
  if (opts.save) { const f = outPath('phone/dumps', safeName(opts.save) + '.xml'); fs.writeFileSync(f, xml); console.log(`saved ${f}`); }
  const nodes = parseNodes(xml, await screenSize());
  const shown = nodes.filter((n) => (opts.all || n.visible) && (n.text || n.desc));
  for (const n of shown) console.log(`[${n.bounds.join(',')}] c=${n.cx},${n.cy}${n.inClickable ? ' tap' : ''}${n.inWebView ? ' web' : ''}  ${JSON.stringify(label(n))}  (${n.cls}${n.id ? ' ' + n.id.replace(/^.*:id\//, '#') : ''})`);
  const webviews = nodes.filter((n) => /WebView/.test(n.cls)).length;
  const webText = shown.filter((n) => n.inWebView).length;
  console.log(`-- ${shown.length} text element(s); ${webviews} WebView(s), ${webText} text element(s) inside WebViews; ${nodes.length} nodes total`);
  return nodes;
}

async function tapXY(x, y) { await sh(`input tap ${Math.round(x)} ${Math.round(y)}`); }

async function tapText(text, opts) {
  const deadline = Date.now() + (opts.timeout || 0) * 1000;
  for (;;) {
    const list = findMatches(await nodesNow(), text, opts);
    if (list.length) {
      const idx = opts.last ? list.length - 1 : Math.min(opts.nth || 0, list.length - 1);
      const n = list[idx];
      if (list.length > 1) console.log(`${list.length} matches: ${list.map((x, i) => `#${i} "${label(x)}" @${x.cx},${x.cy}`).join(' | ')}`);
      await tapXY(n.cx, n.cy);
      console.log(`tapped "${label(n)}" at ${n.cx},${n.cy}`);
      return n;
    }
    if (Date.now() >= deadline) throw new Error(`text not found on screen: "${text}"`);
    await sleep(1000);
  }
}

async function waitText(text, timeoutSec, opts) {
  const t0 = Date.now();
  const deadline = t0 + timeoutSec * 1000;
  for (;;) {
    const found = findMatches(await nodesNow(), text, { contains: !opts.exact });
    if (opts.gone ? !found.length : found.length) {
      console.log(`${opts.gone ? 'gone' : 'found'} "${text}" after ${((Date.now() - t0) / 1000).toFixed(1)} s${found.length ? ` at ${found[0].cx},${found[0].cy}` : ''}`);
      return true;
    }
    if (Date.now() >= deadline) throw new Error(`timeout after ${timeoutSec} s waiting for "${text}"${opts.gone ? ' to disappear' : ''}`);
    await sleep(1000);
  }
}

// ---------- input ----------
// `input text` takes %s for a space; the chunk is single-quoted for the device shell. Printable ASCII only.
const sendText = (s) => sh(`input text ${shQuote(s.replace(/ /g, '%s'))}`);

// The focused input field (native EditText or an <input> inside the WebView), or null.
async function focusedField() {
  const nodes = await nodesNow();
  return nodes.find((n) => n.focused && n.editable) || nodes.find((n) => n.focused) || null;
}
// uiautomator (this Android build has no `hint` attribute) reports an empty field's placeholder as its text,
// so "empty" is recognised by placeholders learnt while clearing.
const placeholders = new Set();
const fieldValue = (n) => (!n ? '' : (n.hint && n.text === n.hint) || placeholders.has(n.text) ? '' : n.text);

async function clearField() {
  let f = await focusedField();
  if (!f) throw new Error('no focused input field to clear (tap the field first)');
  const old = fieldValue(f);
  if (!old) { console.log('field already empty'); return; }
  await sh('input keycombination 113 29', { allowFail: true }); // Ctrl+A (Android 13+)
  await sh('input keyevent 67');
  await sleep(400);
  f = await focusedField();
  if (f && f.text.includes(old)) {
    // fallback: move to the end and backspace over everything
    await sh(`input keyevent 123 ${Array(old.length + 4).fill(67).join(' ')}`);
    await sleep(400);
    f = await focusedField();
  }
  // Whatever is left after both methods is the placeholder (or nothing).
  if (f && f.text) placeholders.add(f.text);
  console.log(f && f.text.includes(old) ? `field still shows "${f.text}"; treating it as the placeholder` : `cleared field${f && f.text ? ` (placeholder "${f.text}")` : ''}`);
}

// Types into the focused field and checks the result. Never presses Enter (use `key ENTER` for that).
async function typeText(text, opts = {}) {
  if (/[^\x20-\x7e]/.test(text)) throw new Error('input text supports printable ASCII only');
  if (opts.clear) await clearField();
  for (let i = 0; i < text.length; i += 8) { await sendText(text.slice(i, i + 8)); if (i + 8 < text.length) await sleep(120); }
  if (opts.noverify) { console.log(`typed ${JSON.stringify(text)} (not verified)`); return; }
  await sleep(500);
  let f = await focusedField();
  let got = fieldValue(f);
  if (!got.includes(text)) {
    // WebViews can drop or reorder fast key events: clear, then type one character at a time.
    console.log(`field shows "${got}", clearing and retyping slowly`);
    await clearField().catch(() => {});
    for (const ch of text) { await sendText(ch); await sleep(90); }
    await sleep(600);
    f = await focusedField();
    got = fieldValue(f);
  }
  if (!f) throw new Error('no focused input field after typing (tap the field first)');
  if (!got.includes(text)) throw new Error(`typing check failed: field shows "${got}", expected it to contain "${text}"`);
  console.log(`typed ${JSON.stringify(text)}; field now "${got}"`);
}
async function key(k) {
  const code = /^\d+$/.test(k) ? k : KEYS[String(k).toUpperCase().replace(/^KEYCODE_/, '')];
  if (!code) throw new Error(`unknown key ${k}; use one of ${Object.keys(KEYS).join(', ')} or a number`);
  await sh(`input keyevent ${code}`);
  console.log(`key ${k}`);
}
async function swipe(x1, y1, x2, y2, ms = 400) { await sh(`input swipe ${x1} ${y1} ${x2} ${y2} ${ms}`); }
async function scroll(dir, n = 1) {
  const { w, h } = await screenSize();
  for (let i = 0; i < n; i++) {
    const [a, b] = dir === 'down' ? [0.72, 0.32] : [0.32, 0.72];
    await swipe(Math.round(w / 2), Math.round(h * a), Math.round(w / 2), Math.round(h * b), 450);
    await sleep(500);
  }
  console.log(`scrolled ${dir} x${n}`);
}

// ---------- recording ----------
const REMOTE_DIR = '/sdcard/Movies';
let bgRecord = null;
function startRecord(name, seconds, opts = {}) {
  seconds = Math.max(1, Math.min(180, Math.round(seconds || 180)));
  const remote = `${REMOTE_DIR}/capture_${safeName(name)}.mp4`;
  const parts = ['screenrecord', '--time-limit', String(seconds), '--bit-rate', String(parseRate(opts.bitrate || '8M'))];
  const size = opts.size || REC_SIZE;
  if (size && size !== 'native') parts.push('--size', size);
  parts.push(remote);
  const child = spawn(cfg.adb, adbArgs(['shell', parts.join(' ')]), { windowsHide: true });
  let err = '';
  child.stdout.on('data', (d) => { err += d; });
  child.stderr.on('data', (d) => { err += d; });
  const done = new Promise((resolve) => child.on('close', (code) => resolve({ code, err: err.trim() })));
  console.log(`recording ${name} (max ${seconds} s) -> ${remote}`);
  return { name, remote, child, done, started: Date.now(), cfr: !!opts.cfr };
}
function parseRate(s) { const m = String(s).match(/^(\d+(?:\.\d+)?)([MK]?)$/i); if (!m) return 8000000; return Math.round(+m[1] * (m[2].toUpperCase() === 'M' ? 1e6 : m[2].toUpperCase() === 'K' ? 1e3 : 1)); }
async function finishRecord(rec) {
  const res = await rec.done;
  await sleep(1200); // let the muxer finalise the file
  const local = outPath('phone', safeName(rec.name) + '.mp4');
  await adb(['pull', rec.remote, local], { timeout: 300000 });
  await sh(`rm -f ${shQuote(rec.remote)}`, { allowFail: true });
  const p = probe(local);
  const v = p && p.streams.find((s) => s.type === 'video');
  console.log(`saved ${local} (${p ? p.durationSec : '?'} s, ${p ? Math.round(p.sizeBytes / 1024) : '?'} KB, ${v ? `${v.width}x${v.height}, ${v.frames} frames` : 'no video stream'})${res.err ? ' screenrecord said: ' + res.err.slice(0, 300) : ''}`);
  if (!p || !p.durationSec) throw new Error('recording is empty or unreadable');
  if (rec.cfr) {
    const cfr = local.replace(/\.mp4$/, '_cfr.mp4');
    require('child_process').execFileSync(cfg.ffmpeg, ['-y', '-v', 'error', '-i', local, '-vf', 'fps=30', '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', cfr]);
    console.log(`saved ${cfr} (constant 30 fps)`);
  }
  return local;
}
async function stopRecord() { await sh('pkill -INT screenrecord', { allowFail: true }); console.log('sent stop to screenrecord'); }

// ---------- status bar demo mode ----------
async function demo(mode) {
  const b = (extra) => sh(`am broadcast -a com.android.systemui.demo -e command ${extra}`);
  if (mode === 'on') {
    await sh('settings put global sysui_demo_allowed 1');
    await b('enter');
    await b('clock -e hhmm 0941');
    await b('battery -e level 100 -e plugged false -e powersave false');
    await b('network -e wifi show -e level 4 -e fully true');
    await b('network -e mobile hide -e nosim hide'); // the emulator's mobile icon renders as a faded "3G"; wifi only looks cleaner
    await b('network -e airplane hide');
    await b('notifications -e visible false');
    await b('status -e volume hide -e bluetooth hide -e location hide -e alarm hide -e sync hide -e tty hide -e eri hide -e mute hide -e speakerphone hide');
  } else if (mode === 'off') {
    await b('exit');
    await sh('settings put global sysui_demo_allowed 0');
  } else throw new Error('demo on|off');
  console.log(`demo mode ${mode}; sysui_demo_allowed=${(await sh('settings get global sysui_demo_allowed')).trim()}`);
}

async function launch() {
  await sh(`monkey -p ${APP_PKG} -c android.intent.category.LAUNCHER 1`, { allowFail: true });
  console.log(`launched ${APP_PKG}`);
}
async function info() {
  const s = await screenSize();
  const focus = (await sh('dumpsys window | grep -E "mCurrentFocus"', { allowFail: true })).trim();
  console.log(`adb ${cfg.adbHost ? cfg.adbHost + ':' + cfg.adbPort : 'local'} serial=${cfg.adbSerial}; android ${(await sh('getprop ro.build.version.release')).trim()} (sdk ${(await sh('getprop ro.build.version.sdk')).trim()}); screen ${s.w}x${s.h}; demo allowed=${(await sh('settings get global sysui_demo_allowed')).trim()}`);
  console.log(focus);
}

// ---------- autocap: passive capture while someone else drives the phone ----------
// Minimal PNG decoder (8-bit RGB/RGBA, non-interlaced, as produced by screencap) -> { w, h, bpp, px }.
function decodePng(buf) {
  const zlib = require('zlib');
  let pos = 8, w = 0, h = 0, colorType = 6, depth = 8, interlace = 0;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos); const type = buf.toString('ascii', pos + 4, pos + 8); const data = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); depth = data[8]; colorType = data[9]; interlace = data[12]; }
    else if (type === 'IDAT') idat.push(data);
    else if (type === 'IEND') break;
    pos += 12 + len;
  }
  if (depth !== 8 || interlace || (colorType !== 6 && colorType !== 2)) throw new Error(`unsupported PNG (depth ${depth}, colour type ${colorType})`);
  const bpp = colorType === 6 ? 4 : 3; const stride = w * bpp;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const px = Buffer.alloc(stride * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)]; const src = y * (stride + 1) + 1; const out = y * stride; const prev = out - stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? px[out + x - bpp] : 0; const b = y > 0 ? px[prev + x] : 0; const c = x >= bpp && y > 0 ? px[prev + x - bpp] : 0;
      let v = raw[src + x];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const p = a + b - c; const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      px[out + x] = v & 255;
    }
  }
  return { w, h, bpp, px };
}
// Mean luminance of each cell x cell block, skipping the top `skipTop` rows (status bar clock).
function lumaGrid(img, cell, skipTop) {
  const cols = Math.ceil(img.w / cell), rows = Math.ceil((img.h - skipTop) / cell);
  const sum = new Float64Array(cols * rows), cnt = new Uint32Array(cols * rows);
  for (let y = skipTop; y < img.h; y += 2) { // every 2nd pixel is plenty for change detection
    const r = Math.floor((y - skipTop) / cell); const base = y * img.w * img.bpp;
    for (let x = 0; x < img.w; x += 2) {
      const i = base + x * img.bpp; const k = r * cols + Math.floor(x / cell);
      sum[k] += 0.299 * img.px[i] + 0.587 * img.px[i + 1] + 0.114 * img.px[i + 2]; cnt[k]++;
    }
  }
  const g = new Uint8Array(cols * rows);
  for (let k = 0; k < g.length; k++) g[k] = cnt[k] ? Math.round(sum[k] / cnt[k]) : 0;
  return g;
}
const changedCells = (a, b, tol) => { if (!a || !b || a.length !== b.length) return Infinity; let n = 0; for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > tol) n++; return n; };
const hhmmss = (d) => [d.getHours(), d.getMinutes(), d.getSeconds()].map((x) => String(x).padStart(2, '0')).join('-');
// Local wall-clock time (same clock as the file names), e.g. 2026-12-13 18:52:03.
const localStamp = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${hhmmss(d).replace(/-/g, ':')}`;

async function autocap(folder, intervalSec, opts) {
  const dir = path.resolve(cfg.outDir, 'phone', folder || 'autocap'); // absolute paths are kept as given
  fs.mkdirSync(dir, { recursive: true });
  const stopFile = path.join(dir, 'STOP');
  if (fs.existsSync(stopFile)) { fs.unlinkSync(stopFile); console.log('removed an old STOP file'); }
  const index = path.join(dir, 'index.csv');
  if (!fs.existsSync(index)) fs.writeFileSync(index, 'seq,local_time,file,changed_cells\n');
  let seq = Math.max(0, ...fs.readdirSync(dir).map((f) => (f.match(/^(\d{4,})_.*\.png$/) || [])[1]).filter(Boolean).map(Number));
  const interval = Math.max(0.3, +intervalSec || 1.5) * 1000;
  const cell = +(opts.cell || 16), tol = +(opts.tol || 6), minCells = +(opts['min-cells'] || 2);
  const endAt = opts.duration ? Date.now() + +opts.duration * 1000 : Infinity;
  const recent = []; // grids of the last 3 saved frames (so a blinking cursor A/B/A doesn't keep saving)
  let stop = false, polls = 0, saved = 0, errors = 0, skipTop = null;
  if (seq > 0) { // resuming: compare against the folder's last saved frame
    try {
      const last = fs.readdirSync(dir).filter((f) => +(f.split('_')[0]) === seq && f.endsWith('.png'))[0];
      const img = decodePng(fs.readFileSync(path.join(dir, last)));
      skipTop = opts['ignore-top'] !== undefined ? +opts['ignore-top'] : Math.round(img.h * 0.056);
      recent.push(lumaGrid(img, cell, skipTop));
      console.log(`resuming after ${last}`);
    } catch { /* start fresh */ }
  }
  process.on('SIGINT', () => { stop = true; console.log('\nstopping (Ctrl+C)...'); });
  console.log(`autocap -> ${dir}\n  every ${interval / 1000} s; saves only changed screens. Stop with Ctrl+C or by creating ${stopFile}`);
  while (!stop && Date.now() < endAt && !fs.existsSync(stopFile)) {
    const t0 = Date.now();
    try {
      const buf = await adb(['exec-out', 'screencap', '-p'], { binary: true, timeout: 30000 });
      if (buf.length < 8 || buf.readUInt32BE(0) !== 0x89504e47) throw new Error('screencap did not return a PNG');
      const img = decodePng(buf);
      if (skipTop === null) skipTop = opts['ignore-top'] !== undefined ? +opts['ignore-top'] : Math.round(img.h * 0.056); // ~160 px on 2856
      const g = lumaGrid(img, cell, skipTop);
      polls++; errors = 0;
      const diffs = recent.map((r) => changedCells(g, r, tol));
      const minDiff = diffs.length ? Math.min(...diffs) : Infinity;
      if (minDiff >= minCells) {
        seq++;
        const now = new Date();
        const file = `${String(seq).padStart(4, '0')}_${hhmmss(now)}.png`;
        fs.writeFileSync(path.join(dir, file), buf);
        fs.appendFileSync(index, `${seq},${localStamp(now)},${file},${minDiff === Infinity ? '' : minDiff}\n`);
        recent.unshift(g); if (recent.length > 3) recent.pop();
        saved++;
        console.log(`${file}${minDiff === Infinity ? ' (first)' : ` (${minDiff} cells changed)`}`);
      }
    } catch (e) {
      errors++;
      const wait = Math.min(15000, 1000 * 2 ** Math.min(errors, 4));
      console.log(`adb/screencap error #${errors}: ${String(e.message).split('\n')[0].slice(0, 160)}; retrying in ${wait / 1000} s`);
      await sleep(wait);
      continue;
    }
    const left = interval - (Date.now() - t0);
    if (left > 0) await sleep(left);
  }
  if (fs.existsSync(stopFile)) { fs.unlinkSync(stopFile); console.log('STOP file found'); }
  console.log(`autocap done: ${polls} screen(s) checked, ${saved} saved in this run; index ${index}`);
}

// Copy chosen autocap frames to shot names: pick <folder> <seq|file> <shotName>  or  pick <folder> <list.txt>
// (list lines: "<seq|file> <shotName>", e.g. "12 P05_ess_lines"). Copies go to out/phone/<shotName>.png.
function pick(folder, a, b) {
  const dir = path.resolve(cfg.outDir, 'phone', folder || 'autocap');
  const files = fs.readdirSync(dir).filter((f) => /^\d{4,}_.*\.png$/.test(f));
  const find = (ref) => {
    if (files.includes(ref)) return ref;
    if (/^\d+$/.test(ref)) { const f = files.find((x) => +x.split('_')[0] === +ref); if (f) return f; }
    throw new Error(`no frame "${ref}" in ${dir}`);
  };
  let pairs;
  if (b) pairs = [[a, b]];
  else if (a && fs.existsSync(a)) pairs = fs.readFileSync(a, 'utf8').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).map((l) => l.split(/[\s,]+/));
  else throw new Error('usage: pick <folder> <seq|file> <shotName>  |  pick <folder> <list.txt>');
  for (const [ref, name] of pairs) {
    const src = path.join(dir, find(ref));
    const dst = outPath('phone', safeName(name.replace(/\.png$/i, '')) + '.png');
    fs.copyFileSync(src, dst);
    console.log(`${path.basename(src)} -> ${dst}`);
  }
}

// ---------- command dispatch ----------
function parseOpts(argv) {
  const pos = [];
  const o = {};
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--contains' || k === '--last' || k === '--all' || k === '--exact' || k === '--gone' || k === '--cfr' || k === '--clear' || k === '--noverify') o[k.slice(2)] = true;
    else if (['--nth', '--timeout', '--save', '--bitrate', '--size', '--duration', '--cell', '--tol', '--min-cells', '--ignore-top'].includes(k)) o[k.slice(2)] = argv[++i];
    else pos.push(k);
  }
  if (o.nth) o.nth = +o.nth;
  if (o.timeout) o.timeout = +o.timeout;
  return { pos, o };
}

async function runOne(argv) {
  const { pos, o } = parseOpts(argv);
  const [c, ...p] = pos;
  switch (c) {
    case 'shot': return shot(p[0] || 'shot_' + Date.now());
    case 'dump': return dump(o);
    case 'tap': return tapXY(+p[0], +p[1]).then(() => console.log(`tapped ${p[0]},${p[1]}`));
    case 'tapText': return tapText(p[0], o);
    case 'waitText': return waitText(p[0], +(p[1] || 20), o);
    case 'type': return typeText(p.join(' '), o);
    case 'clear': return clearField();
    case 'key': return key(p[0]);
    case 'swipe': return swipe(+p[0], +p[1], +p[2], +p[3], +(p[4] || 400)).then(() => console.log('swiped'));
    case 'scrollDown': return scroll('down', +(p[0] || 1));
    case 'scrollUp': return scroll('up', +(p[0] || 1));
    case 'record': { const r = startRecord(p[0] || 'rec_' + Date.now(), +(p[1] || 30), o); return finishRecord(r); }
    case 'recordStart': if (bgRecord) throw new Error('a recording is already running'); bgRecord = startRecord(p[0] || 'rec_' + Date.now(), +(p[1] || 180), o); await sleep(1500); return;
    case 'recordStop': if (bgRecord) { await stopRecord(); const r = bgRecord; bgRecord = null; return finishRecord(r); } return stopRecord();
    case 'sleep': await sleep(+(p[0] || 1) * 1000); return;
    case 'demo': return demo(p[0]);
    case 'launch': return launch();
    case 'info': return info();
    case 'run': return runFile(p[0]);
    case 'autocap': return autocap(p[0], p[1], o);
    case 'pick': return pick(p[0], p[1], p[2]);
    default: throw new Error(`unknown command: ${c || '(none)'}`);
  }
}

// Shell-like split: keeps "quoted strings" together.
function splitLine(line) { const out = []; line.replace(/"((?:\\.|[^"\\])*)"|'([^']*)'|(\S+)/g, (_, a, b, c) => { out.push(a !== undefined ? a.replace(/\\(.)/g, '$1') : b !== undefined ? b : c); }); return out; }

async function runFile(file) {
  const lines = fs.readFileSync(file, 'utf8').split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].trim();
    if (!l || l.startsWith('#')) continue;
    console.log(`> ${l}`);
    try { await runOne(splitLine(l)); } catch (e) {
      if (bgRecord) { await stopRecord(); await finishRecord(bgRecord).catch(() => {}); bgRecord = null; }
      throw new Error(`${path.basename(file)}:${i + 1}: ${e.message}`);
    }
  }
  if (bgRecord) { console.log('recording still running at end of file; stopping it'); await runOne(['recordStop']); }
}

if (require.main !== module) { module.exports = { decodePng, lumaGrid, changedCells, parseNodes, findMatches }; return; }

(async () => {
  const argv = process.argv.slice(2);
  if (!argv.length || argv[0] === 'help' || argv[0] === '--help') {
    console.log(usage());
    process.exit(argv.length ? 0 : 2);
  }
  await runOne(argv);
})().catch((e) => { console.error('ERROR: ' + e.message); process.exit(1); });
