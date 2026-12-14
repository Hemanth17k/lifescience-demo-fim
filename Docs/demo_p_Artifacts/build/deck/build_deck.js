/*
 * Field Inventory (FIM) user guide deck, Accellor look.
 * Builds out/FIM_User_Guide_Accellor.pptx from the screenshots in shots/ with PptxGenJS.
 *
 *   node build_deck.js
 *
 * Dependencies are not installed in the repo. Install them once, outside the repo or here:
 *   npm install pptxgenjs@4 sharp @napi-rs/canvas jszip react react-dom react-icons
 * and set DECK_DEPS to that folder (otherwise node_modules next to this script is used).
 * Processed images go to DECK_WORK (default: a temp folder). REF_DECK points at the AgentRx deck.
 *
 * Slide spec: 03_Deck_Outline.md, corrected by 06_Run_Log.md and by what the shots really show.
 * Callout boxes are in source-image pixels (phone 1280 x 2856, desktop 1920 x 1080).
 * The Accellor logos are read (never written) from the AgentRx reference deck in Downloads.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const DEPS = [process.env.DECK_DEPS, __dirname, 'C:/Users/HemanthKoti/AppData/Local/Temp/claude/s/617614976520/scratchpad/deckbuild']
  .filter(Boolean).find((d) => fs.existsSync(path.join(d, 'node_modules', 'pptxgenjs'))) || __dirname;
const need = (m) => require(require.resolve(m, { paths: [DEPS] }));
const PptxGenJS = need('pptxgenjs');
const sharp = need('sharp');
const JSZip = need('jszip');
const { createCanvas, loadImage } = need('@napi-rs/canvas');
const React = need('react');
const { renderToStaticMarkup } = need('react-dom/server');
const Fa = need('react-icons/fa');
const Md = need('react-icons/md');

const ART = path.resolve(__dirname, '..', '..');            // Docs/demo_p_Artifacts
const SHOTS = path.join(ART, 'shots');
const OUT_DIR = path.join(ART, 'out');
const OUT_FILE = path.join(OUT_DIR, 'FIM_User_Guide_Accellor.pptx');
const WORK = process.env.DECK_WORK || path.join(require('os').tmpdir(), 'fim_deck_work');   // processed images (not in the repo)
const REF_DECK = process.env.REF_DECK || 'C:/Users/HemanthKoti/Downloads/AgentRx-User-Guide-Accellor.pptx';
const REF_MEDIA = 'C:/Users/HemanthKoti/AppData/Local/Temp/claude/s/617614976520/scratchpad/refreview/deck/x/ppt/media';

// ---------------------------------------------------------------- theme
const C = {
  navy: '0A1F32', panel: '16324B', teal: '1F8078', lteal: '62D2C8', purple: '5B45B5',
  card: 'EDF2F5', light: 'C9D3DC', body: '3B4A57', grey: '606D7A', white: 'FFFFFF', bezel: '1B2733',
};
const THEME = {
  name: 'Accellor Field Inventory',
  colors: { dk1: C.body, lt1: C.white, dk2: C.navy, lt2: C.card, accent1: C.teal, accent2: C.purple,
    accent3: C.lteal, accent4: C.grey, accent5: C.panel, accent6: C.light, hlink: C.teal, folHlink: C.purple },
};
const FONT = 'Arial';
const SLIDE_W = 13.333, SLIDE_H = 7.5;
const KICKER = 'FIELD INVENTORY  ·  USER GUIDE';
const FOOTER = 'Field Inventory for Salesforce  ·  User Guide';

// ---------------------------------------------------------------- text measuring (fit check)
const mctx = createCanvas(16, 16).getContext('2d');
const LINE = 1.2;          // line height as a multiple of the font size
const SLACK = 1.05;        // measured widths are padded by 5 % to stay on the safe side of PowerPoint
const fitLog = [];
// paras: [[{t, size, bold}]] -> height in inches when wrapped at widthIn
function measure(paras, widthIn) {
  const maxW = widthIn * 72;
  let h = 0; let widest = 0;
  for (const runs of paras) {
    let lines = 1, cur = 0, lineSize = 0;
    for (const r of runs) {
      mctx.font = `${r.bold ? 'bold ' : ''}${r.size}px Arial`;
      lineSize = Math.max(lineSize, r.size);
      for (const tok of r.t.split(/(\s+)/)) {
        if (!tok) continue;
        const w = mctx.measureText(tok).width * SLACK;
        if (/^\s+$/.test(tok)) { cur += w; continue; }
        if (cur + w > maxW && cur > 0) { lines++; cur = w; } else cur += w;
        widest = Math.max(widest, w);
      }
    }
    if (widest > maxW) fitLog.push(`word wider than box (${(widest / 72).toFixed(2)} in > ${widthIn.toFixed(2)} in): ${runs.map((r) => r.t).join('')}`);
    h += lines * lineSize * LINE / 72;
  }
  return h;
}
let CUR_SLIDE = 0;
function checkFit(label, paras, w, h) {
  const need = measure(paras, w);
  if (need > h + 0.005) fitLog.push(`slide ${CUR_SLIDE}: "${label}" needs ${need.toFixed(2)} in, box is ${h.toFixed(2)} in`);
  return need;
}
// paras -> PptxGenJS text array
function runsOf(paras, color) {
  const out = [];
  paras.forEach((runs, pi) => runs.forEach((r, ri) => {
    const o = { fontSize: r.size, bold: !!r.bold, color: r.color || color, fontFace: FONT };
    if (ri === runs.length - 1 && pi < paras.length - 1) o.breakLine = true;
    out.push({ text: r.t, options: o });
  }));
  return out;
}

// ---------------------------------------------------------------- icons
function iconPng(Comp, color, px = 256) {
  const svg = renderToStaticMarkup(React.createElement(Comp, { color: '#' + color, size: px }));
  return sharp(Buffer.from(svg)).resize(px, px).png().toBuffer().then((b) => 'image/png;base64,' + b.toString('base64'));
}
const ICONS = {};
async function loadIcons() {
  const list = {
    tm: Fa.FaUserTie, atm: Fa.FaUser, cs: Fa.FaStethoscope, bo: Fa.FaBoxes, admin: Fa.FaUserCog,
    phone: Fa.FaMobileAlt, check: Fa.FaClipboardCheck, truck: Fa.FaTruck, count: Fa.FaClipboardList,
    where: Fa.FaMapMarkerAlt, eyeoff: Fa.FaEyeSlash, offline: Md.MdWifiOff, online: Md.MdWifi, sync: Fa.FaSyncAlt,
  };
  for (const [k, comp] of Object.entries(list)) {
    if (!comp) throw new Error('missing icon ' + k);
    ICONS[k] = { white: await iconPng(comp, C.white), teal: await iconPng(comp, C.teal) };
  }
}
const PERSONA = {
  tm: { name: 'Territory Manager', icon: 'tm' },
  atm: { name: 'Associate TM', icon: 'atm' },
  cs: { name: 'Clinical Specialist', icon: 'cs' },
  bo: { name: 'Back Office', icon: 'bo' },
};

// ---------------------------------------------------------------- logos (read only from the reference deck)
async function loadLogos() {
  const names = { dark: 'image-1-1.png', light: 'image-1004-1.png' };
  const out = {};
  let zip = null;
  if (fs.existsSync(REF_DECK)) zip = await JSZip.loadAsync(fs.readFileSync(REF_DECK));
  for (const [k, n] of Object.entries(names)) {
    let buf = null;
    if (zip && zip.file('ppt/media/' + n)) buf = await zip.file('ppt/media/' + n).async('nodebuffer');
    else if (fs.existsSync(path.join(REF_MEDIA, n))) buf = fs.readFileSync(path.join(REF_MEDIA, n));
    if (!buf) throw new Error('Accellor logo not found: ' + n);
    out[k] = 'image/png;base64,' + buf.toString('base64');
  }
  return out;
}

// ---------------------------------------------------------------- screenshots
// Every shot used. Shots are placed as captured: no pixel edits. The only changes are a crop
// (the two PDF shots, for legibility), downscaling, and rounded corners on phone shots.
const SHOT_DEFS = {
  P01: { f: 'phone/P01_menu.png' },
  P02: { f: 'phone/P02_my_inventory.png' },
  P04: { f: 'phone/P04_hospital_inventory.png' },
  P05: { f: 'phone/P05_new_ess_form.png' },
  P07b: { f: 'phone/P07b_add_panel_clean.png' },
  P08: { f: 'phone/P08_ess_lines.png' },
  P09: { f: 'phone/P09_replenishment.png' },
  P10: { f: 'phone/P10_submit_summary.png' },
  P11: { f: 'phone/P11_signature.png' },
  P12: { f: 'phone/P12_submitted_signed.png' },
  P12a: { f: 'phone/P12a_submitted_toast.png' },
  P12b: { f: 'phone/P12b_ess_pdf_phone.png' },
  P13: { f: 'phone/P13_my_delivery_shipped.png' },
  P14: { f: 'phone/P14_bell_audit_assigned.png' },
  P15: { f: 'phone/P15_audit_record.png' },
  P16: { f: 'phone/P16_audit_scan_list.png' },
  P17: { f: 'phone/P17_audit_discrepancy.png' },
  P18: { f: 'phone/P18_audit_expiry.png' },
  P19: { f: 'phone/P19_audit_submit_dialog.png' },
  D02: { f: 'desktop/D02_ess_submitted_list.png' },
  D03: { f: 'desktop/D03_ess_record.png' },
  D04: { f: 'desktop/D04_ess_pdf.png', crop: [563, 73, 1357, 830] },
  D05: { f: 'desktop/D05_back_office_dialog.png' },
  D06: { f: 'desktop/D06_ship_with_tracking.png' },
  D07: { f: 'desktop/D07_account_details_locations.png' },
  D08: { f: 'desktop/D08_trunk_location.png' },
  D09: { f: 'desktop/D09_create_audit_dialog.png' },
  D11: { f: 'desktop/D11_audit_tally.png' },
  D12c: { f: 'desktop/D12c_audit_completed.png' },
  D13: { f: 'desktop/D13_audit_pdf_v2.png', crop: [563, 73, 1357, 935] },
  D14: { f: 'desktop/D14_ess_closed.png' },
};
const PHONE_W = 860;              // phone shots are stored 860 px wide (about 340 dpi at 2.5 in)
const PHONE_RADIUS_IN = 0.12;     // screen corner radius
const PHONE_SHOT_H = 5.45;        // phone height on STEP-PHONE slides (outline asks 5.6; 5.45 clears the footer)
const IMG = {};
async function prepShots() {
  fs.mkdirSync(WORK, { recursive: true });
  for (const [id, d] of Object.entries(SHOT_DEFS)) {
    const src = path.join(SHOTS, d.f);
    const img = await loadImage(src);
    const crop = d.crop ? { x: d.crop[0], y: d.crop[1], w: d.crop[2] - d.crop[0], h: d.crop[3] - d.crop[1] }
      : { x: 0, y: 0, w: img.width, h: img.height };
    let buf = fs.readFileSync(src);
    let pipe = sharp(buf).extract({ left: crop.x, top: crop.y, width: crop.w, height: crop.h });
    const phone = d.f.startsWith('phone/');
    let outW = crop.w, outH = crop.h;
    if (phone) {
      outW = PHONE_W; outH = Math.round(crop.h * PHONE_W / crop.w);
      buf = await pipe.resize(outW, outH).png().toBuffer();
      const r = Math.round(PHONE_RADIUS_IN * outW / (PHONE_SHOT_H * crop.w / crop.h));
      const mask = Buffer.from(`<svg width="${outW}" height="${outH}"><rect x="0" y="0" width="${outW}" height="${outH}" rx="${r}" ry="${r}" fill="#fff"/></svg>`);
      pipe = sharp(buf).composite([{ input: mask, blend: 'dest-in' }]);
    }
    const file = path.join(WORK, id + '.png');
    await pipe.png({ compressionLevel: 9 }).toFile(file);
    IMG[id] = { id, file, crop, srcW: img.width, srcH: img.height, w: outW, h: outH, phone };
  }
}

// ---------------------------------------------------------------- deck
const pres = new PptxGenJS();
pres.layout = 'LAYOUT_WIDE';
pres.theme = { headFontFace: FONT, bodyFontFace: FONT };
pres.author = 'Accellor';
pres.company = 'Accellor';
pres.title = 'Field Inventory for Salesforce: User Guide';
pres.subject = 'Step-by-step user guide, demo org with synthetic data';
const SH = () => pres.shapes;

let LOGO;
function defineLayouts() {
  pres.defineSlideMaster({ title: 'TITLE', background: { color: C.navy }, objects: [] });
  pres.defineSlideMaster({
    title: 'SECTION', background: { color: C.navy },
    objects: [{ image: { x: 0.8, y: 0.6, w: 1.66, h: 0.34, data: LOGO.dark, altText: 'Accellor' } }],
  });
  const chrome = [
    { text: { text: KICKER, options: { x: 0.5, y: 0.2, w: 8, h: 0.25, fontFace: FONT, fontSize: 11, bold: true, color: C.teal, charSpacing: 1.5, margin: 0, valign: 'middle' } } },
    { image: { x: 0.5, y: 7.02, w: 1.17, h: 0.24, data: LOGO.light, altText: 'Accellor' } },
    { text: { text: FOOTER, options: { x: 1.85, y: 7.02, w: 6, h: 0.26, fontFace: FONT, fontSize: 10, color: C.grey, margin: 0, valign: 'middle' } } },
  ];
  const num = { x: 12.25, y: 7.02, w: 0.6, h: 0.26, fontFace: FONT, fontSize: 10, color: C.grey, align: 'right', margin: 0, valign: 'middle' };
  pres.defineSlideMaster({
    title: 'STEP', background: { color: C.white }, slideNumber: num,
    objects: [...chrome, { placeholder: { options: { name: 'title', type: 'title', x: 0.5, y: 0.47, w: 9.6, h: 0.65, fontFace: FONT, fontSize: 28, bold: true, color: C.navy, margin: 0, valign: 'middle' }, text: '' } }],
  });
  pres.defineSlideMaster({
    title: 'CONTENT', background: { color: C.white }, slideNumber: num,
    objects: [...chrome, { placeholder: { options: { name: 'title', type: 'title', x: 0.5, y: 0.47, w: 12.3, h: 0.75, fontFace: FONT, fontSize: 32, bold: true, color: C.navy, margin: 0, valign: 'middle' }, text: '' } }],
  });
}

let SECTION = 'Introduction';
let lastSection = null;
function newSlide(master, title) {
  CUR_SLIDE++;
  if (SECTION !== lastSection) { pres.addSection({ title: SECTION }); lastSection = SECTION; }
  const s = pres.addSlide({ masterName: master, sectionTitle: SECTION });
  if (title) s.addText(title, { placeholder: 'title' });
  return s;
}
function txt(s, paras, o) {
  // paras: array of arrays of runs, or a string; o: x y w h color + options
  const P = typeof paras === 'string' ? [[{ t: paras, size: o.size || 14, bold: o.bold }]] : paras;
  if (!o.noCheck) checkFit(o.label || P[0].map((r) => r.t).join('').slice(0, 40), P, o.w - 2 * (o.margin || 0), o.h - 2 * (o.margin || 0));
  s.addText(runsOf(P, o.color || C.body), {
    x: o.x, y: o.y, w: o.w, h: o.h, margin: o.margin ? o.margin * 72 : 0, valign: o.valign || 'top', align: o.align || 'left',
    fontFace: FONT, isTextBox: true, objectName: o.name, fit: 'none',
  });
}
function circle(s, x, y, d, fill, label, o = {}) {
  s.addText(String(label), {
    shape: SH().OVAL, x, y, w: d, h: d, fill: { color: fill },
    line: o.ring ? { color: C.white, width: o.ring } : { color: fill, width: 0.5 },
    fontFace: FONT, fontSize: o.size || 13, bold: true, color: o.color || C.white, align: 'center', valign: 'middle', margin: 0,
    objectName: o.name,
  });
}
function iconCircle(s, x, y, d, icon, fill = C.teal, scale = 0.5) {
  s.addShape(SH().OVAL, { x, y, w: d, h: d, fill: { color: fill }, line: { color: fill, width: 0.5 } });
  const iw = d * scale;
  s.addImage({ data: ICONS[icon].white, x: x + (d - iw) / 2, y: y + (d - iw) / 2, w: iw, h: iw, altText: '' });
}
function pill(s, persona) {
  const p = PERSONA[persona];
  s.addShape(SH().ROUNDED_RECTANGLE, { x: 10.3, y: 0.42, w: 2.55, h: 0.52, fill: { color: C.card }, line: { color: C.card, width: 0.5 }, rectRadius: 0.26 });
  s.addImage({ data: ICONS[p.icon].teal, x: 10.47, y: 0.53, w: 0.3, h: 0.3, altText: '' });
  txt(s, [[{ t: p.name, size: 13, bold: true }]], { x: 10.88, y: 0.42, w: 1.92, h: 0.52, color: C.teal, valign: 'middle', label: 'pill' });
}
function tipBox(s, tip, x, w, bottom = 6.75, minH = 1.0) {
  const pad = 0.16;
  const paras = [[{ t: 'Tip  ', size: 13, bold: true, color: C.teal }, { t: tip, size: 13 }]];
  const h = Math.max(minH, measure(paras, w - 2 * pad) + 2 * pad);
  const y = bottom - h;
  s.addShape(SH().ROUNDED_RECTANGLE, { x, y, w, h, fill: { color: C.card }, line: { color: C.card, width: 0.5 }, rectRadius: 0.12 });
  txt(s, paras, { x: x + pad, y: y + pad, w: w - 2 * pad, h: h - 2 * pad, valign: 'middle', label: 'tip' });
  return y;
}
function whereCard(s, where, x, y, w) {
  const pad = 0.16;
  const paras = [[{ t: 'Where', size: 13, bold: true, color: C.teal }], [{ t: where, size: 13 }]];
  const h = measure(paras, w - 0.62 - pad) + 2 * pad;
  s.addShape(SH().ROUNDED_RECTANGLE, { x, y, w, h, fill: { color: C.white }, line: { color: C.light, width: 1 }, rectRadius: 0.12 });
  s.addImage({ data: ICONS.where.teal, x: x + pad, y: y + pad + 0.02, w: 0.26, h: 0.26, altText: '' });
  txt(s, paras, { x: x + 0.52, y: y + pad, w: w - 0.52 - pad, h: h - 2 * pad, label: 'where' });
  return y + h;
}

// ---- screenshot placement and on-image callouts
function placeShot(s, id, x, y, maxW, maxH, o = {}) {
  const im = IMG[id];
  if (!im) throw new Error('unknown shot ' + id);
  let w = maxW, h = maxW * im.h / im.w;
  if (h > maxH) { h = maxH; w = maxH * im.w / im.h; }
  if (o.alignX === 'center') x += (maxW - w) / 2;
  const k = w / im.crop.w;   // inches per source pixel
  const map = {
    x, y, w, h, k,
    pt: ([px, py]) => [x + (px - im.crop.x) * k, y + (py - im.crop.y) * k],
    rect: ([x0, y0, x1, y1]) => ({ x: x + (x0 - im.crop.x) * k, y: y + (y0 - im.crop.y) * k, w: (x1 - x0) * k, h: (y1 - y0) * k }),
  };
  if (im.phone) {
    const bz = 0.055;
    s.addShape(SH().ROUNDED_RECTANGLE, {
      x: x - bz, y: y - bz, w: w + 2 * bz, h: h + 2 * bz, fill: { color: C.bezel }, line: { color: C.bezel, width: 0.5 },
      rectRadius: PHONE_RADIUS_IN + bz, shadow: { type: 'outer', color: '000000', opacity: 0.22, blur: 8, offset: 3, angle: 90 },
      objectName: 'Phone frame',
    });
  } else {
    s.addShape(SH().RECTANGLE, { x: x - 0.04, y: y - 0.04, w: w + 0.08, h: h + 0.08, fill: { color: C.light }, line: { color: C.light, width: 0.5 }, objectName: 'Screenshot frame' });
  }
  s.addImage({ path: im.file, x, y, w, h, altText: o.alt || 'Screenshot of Field Inventory in Salesforce (demo org, synthetic data)' });
  return map;
}
function shotCallouts(s, map, callouts, d) {
  for (const c of callouts) {
    if (!c.box) continue;
    const boxes = Array.isArray(c.box[0]) ? c.box : [c.box];
    for (const b of boxes) {
      const r = map.rect(b);
      s.addShape(SH().ROUNDED_RECTANGLE, {
        x: r.x, y: r.y, w: r.w, h: r.h, line: { color: C.purple, width: 2.25 },
        rectRadius: Math.min(0.08, Math.min(r.w, r.h) / 2), objectName: `Callout ${c.n} outline`,
      });
    }
    const first = map.rect(boxes[0]);
    let [bx, by] = c.b ? map.pt(c.b) : [first.x + first.w, first.y];
    bx = Math.min(Math.max(bx, map.x + d / 2), map.x + map.w - d / 2);
    by = Math.min(Math.max(by, map.y + d / 2), map.y + map.h - d / 2);
    if (c.lead) {   // short purple line from the box's right edge to a badge placed in clear space
      const x0 = first.x + first.w, x1 = bx - d / 2;
      if (x1 > x0) s.addShape(SH().LINE, { x: x0, y: by, w: x1 - x0, h: 0, line: { color: C.purple, width: 1.5 }, objectName: `Callout ${c.n} leader` });
    }
    circle(s, bx - d / 2, by - d / 2, d, C.purple, c.n, { ring: 1.5, size: d > 0.29 ? 13 : 12, name: `Callout ${c.n} badge` });
  }
}
// numbered list beside the shot; returns the bottom
function calloutList(s, callouts, x, y, w, maxBottom, minPitch = 0) {
  const d = 0.36, tx = x + 0.48, tw = w - 0.48;
  const items = callouts.map((c) => {
    const paras = [[{ t: c.h, size: 15, bold: true, color: C.navy }], [{ t: c.t, size: 13 }]];
    return { c, paras, h: measure(paras, tw) };
  });
  const total = items.reduce((a, i) => a + i.h, 0);
  let gap = 0.24;
  if (y + total + gap * (items.length - 1) > maxBottom) gap = Math.max(0.08, (maxBottom - y - total) / Math.max(1, items.length - 1));
  let cy = y;
  for (const it of items) {
    const isInfo = it.c.n === 'i';
    circle(s, x, cy - 0.01, d, isInfo ? C.teal : C.purple, it.c.n, { size: 13 });
    txt(s, it.paras, { x: tx, y: cy, w: tw, h: it.h, label: 'callout ' + it.c.n, noCheck: true });
    cy += Math.max(it.h + gap, minPitch);
  }
  const bottom = cy - gap;
  if (bottom > maxBottom + 0.01) fitLog.push(`slide ${CUR_SLIDE}: callout list ends at ${bottom.toFixed(2)} in, limit ${maxBottom.toFixed(2)} in`);
  return bottom;
}

// ---------------------------------------------------------------- slide builders
function stepPhone(spec) {
  const s = newSlide('STEP', spec.title);
  pill(s, spec.persona);
  const map = placeShot(s, spec.shot, 0.8, 1.25, 4, PHONE_SHOT_H, { alt: spec.alt });
  shotCallouts(s, map, spec.callouts, 0.26);
  const tipTop = tipBox(s, spec.tip, 9.3, 3.55);
  if (spec.where) whereCard(s, spec.where, 9.3, 1.3, 3.55);
  calloutList(s, spec.callouts, 3.8, 1.32, 5.0, 6.75, 0.9);
  s.addNotes(spec.notes);
  return s;
}
function stepDesktop(spec) {
  const s = newSlide('STEP', spec.title);
  pill(s, spec.persona);
  const tall = !!IMG[spec.shot].crop.x || IMG[spec.shot].crop.w < 1920;
  const map = placeShot(s, spec.shot, 0.5, 1.3, tall ? 8.4 : 8.1, tall ? 5.45 : 4.72, { alt: spec.alt });
  shotCallouts(s, map, spec.callouts, 0.3);
  const colX = tall ? map.x + map.w + 0.6 : map.x + map.w + 0.45;
  const colW = 12.85 - colX;
  const tipTop = tipBox(s, spec.tip, colX, colW);
  calloutList(s, spec.callouts, colX, 1.32, colW, tipTop - 0.25);
  s.addNotes(spec.notes);
  return s;
}
function sectionSlide(spec) {
  const s = newSlide('SECTION');
  iconCircle(s, 0.8, 1.2, 1.3, PERSONA[spec.persona].icon, C.teal, 0.5);
  if (spec.kicker) txt(s, [[{ t: spec.kicker, size: 14, bold: true }]], { x: 0.8, y: 2.6, w: 7.0, h: 0.28, color: C.lteal });
  txt(s, [[{ t: spec.name, size: 42, bold: true }]], { x: 0.8, y: 2.65, w: 7.0, h: 0.9, color: C.white, valign: 'middle' });
  txt(s, [[{ t: spec.desc, size: 18 }]], { x: 0.8, y: 3.6, w: 6.6, h: 1.4, color: C.light });
  let wy = 5.05;
  for (const [h, t] of [['Where you work', spec.where], ['Test login (demo org)', spec.login]]) {
    const paras = [[{ t: h, size: 14, bold: true, color: C.white }], [{ t, size: 14 }]];
    const bh = measure(paras, 6.6);
    txt(s, paras, { x: 0.8, y: wy, w: 6.6, h: bh + 0.02, color: C.light, label: h });
    wy += bh + 0.18;
  }
  s.addShape(SH().ROUNDED_RECTANGLE, { x: 8.0, y: 1.0, w: 4.8, h: 5.6, fill: { color: C.panel }, line: { color: C.panel, width: 0.5 }, rectRadius: 0.15 });
  txt(s, [[{ t: 'Your workflow at a glance', size: 16, bold: true }]], { x: 8.3, y: 1.2, w: 4.2, h: 0.5, color: C.white, valign: 'middle' });
  const n = spec.steps.length;
  const pitch = Math.min(0.92, 4.5 / n);
  spec.steps.forEach((st, i) => {
    const y = 1.95 + i * pitch;
    circle(s, 8.3, y + 0.02, 0.46, C.teal, i + 1, { size: 15 });
    txt(s, [[{ t: st, size: 14 }]], { x: 8.95, y: y - 0.1, w: 3.65, h: 0.7, color: C.card, valign: 'middle', label: 'workflow ' + (i + 1) });
  });
  s.addNotes(spec.notes);
  return s;
}

// ---------------------------------------------------------------- content
const TM = 'tm', BO = 'bo';

async function build() {
  LOGO = await loadLogos();
  await loadIcons();
  await prepShots();
  defineLayouts();

  // 1 ---------------------------------------------------------- cover
  {
    SECTION = 'Introduction';
    const s = newSlide('TITLE');
    s.addImage({ data: LOGO.dark, x: 0.8, y: 0.6, w: 2.43, h: 0.5, altText: 'Accellor' });
    txt(s, [[{ t: 'FIELD INVENTORY MANAGEMENT  ·  SALESFORCE', size: 12, bold: true }]], { x: 0.8, y: 1.45, w: 11, h: 0.3, color: C.lteal });
    txt(s, [[{ t: 'Field Inventory for Salesforce', size: 46, bold: true }]], { x: 0.8, y: 1.85, w: 11, h: 0.9, color: C.white, valign: 'middle' });
    txt(s, [[{ t: 'Simple step-by-step user guide for every role', size: 24 }]], { x: 0.8, y: 2.8, w: 11, h: 0.6, color: C.light });
    txt(s, [[{ t: 'Accellor  ·  Demo org with synthetic data  ·  December 2026', size: 14 }]], { x: 0.8, y: 3.45, w: 11, h: 0.4, color: C.lteal });
    ['tm', 'atm', 'cs', 'bo'].forEach((p, i) => {
      const x = 0.8 + i * 2.0;
      iconCircle(s, x, 4.6, 0.9, PERSONA[p].icon, C.teal, 0.5);
      txt(s, [[{ t: PERSONA[p].name, size: 12 }]], { x: x - 0.35, y: 5.6, w: 1.6, h: 0.5, color: C.white, align: 'center', label: 'persona' });
    });
    s.addNotes('This guide follows one scripted demo run, so every screenshot shows the same ESS at Northgate General and the same Audit Trunk. It has one section per role, in the order the work flows. All names, hospitals, products and numbers are synthetic demo data.');
  }

  // 2 ---------------------------------------------------------- what it does
  {
    const s = newSlide('CONTENT', 'What Field Inventory does, in plain words');
    const cards = [
      ['phone', 'A rep records what was used', 'After a case, the rep adds each unit to an electronic sticker sheet (ESS) on the phone, even without signal.'],
      ['check', 'Salesforce checks and prices it', "Each line is checked against the rep's trunk, priced by its reason for charge and logged for SAP."],
      ['truck', 'Back Office ships replacements', 'A replacement request is raised at submit; Back Office ships it with a tracking number and receives it into the trunk.'],
      ['count', 'The Audit counts stock', 'Back Office creates an Audit Trunk or an Audit Consignment; the rep counts, Salesforce compares, and Back Office explains each difference.'],
    ];
    const B = (t) => ({ t, size: 15, bold: true, color: C.navy });
    const R = (t) => ({ t, size: 15 });
    txt(s, [[R('Two workflows: the '), B('ESS'), R(' (record a case and order replacements) and the '), B('Audit'), R(' (count stock: '), B('Audit Trunk'), R(" for a rep's trunk, "), B('Audit Consignment'), R(" for a hospital's consignment).")]],
      { x: 0.5, y: 1.28, w: 12.3, h: 0.55, color: C.body, label: 'two workflows' });
    const cy = 1.98, ch = 3.57;
    cards.forEach(([ic, h, t], i) => {
      const x = 0.5 + i * 3.15;
      s.addShape(SH().ROUNDED_RECTANGLE, { x, y: cy, w: 2.9, h: ch, fill: { color: C.card }, line: { color: C.card, width: 0.5 }, rectRadius: 0.12 });
      iconCircle(s, x + 0.3, cy + 0.25, 0.8, ic, i === 3 ? C.purple : C.teal);
      txt(s, [[{ t: h, size: 17, bold: true }]], { x: x + 0.3, y: cy + 1.15, w: 2.4, h: 0.62, color: C.navy, valign: 'top' });
      txt(s, [[{ t, size: 14 }]], { x: x + 0.3, y: cy + 1.8, w: 2.4, h: 1.65, color: C.body });
      if (i < 2) txt(s, [[{ t: '›', size: 32, bold: true }]], { x: x + 2.9, y: cy + 1.4, w: 0.25, h: 0.6, color: C.teal, align: 'center', valign: 'middle', noCheck: true });
    });
    txt(s, [[{ t: 'Demo note  ', size: 15, bold: true, color: C.purple }, { t: 'All data is synthetic. SAP posting is simulated: the Sent to SAP panel shows what would be sent. In this demo, units used on an ESS are not taken off the trunk count.', size: 15 }]],
      { x: 0.5, y: 5.8, w: 12.3, h: 0.75, color: C.body, valign: 'middle', label: 'demo note' });
    s.addNotes("Field Inventory has two workflows: the ESS, where a rep records a unit used and gets it replaced (the first three tiles), and the Audit, which keeps a trunk or a hospital's consignment right. Salesforce does the checking, pricing and routing, and people make the decisions. Point out the demo note now, so the simulated SAP posting and the trunk-count rule don't surprise anyone later.");
  }

  // 3 ---------------------------------------------------------- who uses it
  {
    const s = newSlide('CONTENT', 'Who uses Field Inventory');
    const top = [
      ['tm', 'Territory Manager', 'Records units used, follows replacements and counts the trunk.', 'Where: phone · My Inventory, New ESS, My Delivery', 'Demo user: Tara Mendez'],
      ['atm', 'Associate TM', 'Same tasks as the TM, for their own hospitals and trunk.', 'Where: phone · same screens', 'Demo user: Alex Turner'],
      ['cs', 'Clinical Specialist', "Same tasks; often a co-owner on a TM's ESS.", 'Where: phone · same screens', 'Demo user: Casey Shah'],
    ];
    const bottom = [
      ['bo', 'Back Office', 'Moves each ESS to closed, ships and receives replacements, creates Audits and reconciles them.', 'Where: desktop · Visits, Locations, Back Office action', 'Demo user: Jordan Price'],
      ['admin', 'Admin (demo only)', 'Sets up users, teams and data; not part of the daily flow.', null, null],
    ];
    const card = (c, x, y, w, h) => {
      const [ic, name, line, where, who] = c;
      s.addShape(SH().ROUNDED_RECTANGLE, { x, y, w, h, fill: { color: C.card }, line: { color: C.card, width: 0.5 }, rectRadius: 0.12 });
      iconCircle(s, x + 0.25, y + 0.3, 0.8, ic, ic === 'admin' ? C.grey : C.teal);
      const paras = [[{ t: name, size: 17, bold: true, color: C.navy }], [{ t: line, size: 14 }]];
      if (where) paras.push([{ t: where, size: 13, color: C.teal }]);
      if (who) paras.push([{ t: who, size: 13, color: C.grey }]);
      txt(s, paras, { x: x + 1.3, y: y + 0.25, w: w - 1.5, h: h - 0.4, label: name });
    };
    top.forEach((c, i) => card(c, 0.5 + i * 4.15, 1.45, 3.95, 2.3));
    bottom.forEach((c, i) => card(c, 0.5 + i * 6.225, 4.0, 6.025, 1.95));
    s.addNotes('Three field roles share the same phone screens; what differs is which hospitals and trunks each one sees. Back Office works on the desktop. Access comes from the hospital account teams, which page 3 of the end-to-end PDF shows in detail.');
  }

  // 4 ---------------------------------------------------------- phone navigation
  stepPhone({
    title: 'Finding your way on the phone', persona: TM, shot: 'P01', where: 'Salesforce mobile app → Menu (bottom right)',
    callouts: [
      { n: 1, h: 'Field Inventory', t: 'Your app; its name shows at the top of the menu.', box: [20, 640, 560, 780], b: [620, 710] },
      { n: 2, h: 'My Inventory and Hospital Inventory', t: 'Your trunk, and the consignment stock at your hospitals.', box: [20, 2015, 820, 2280], b: [880, 2147] },
      { n: 3, h: 'New ESS', t: 'Starts an electronic sticker sheet; it needs a connection.', box: [20, 2300, 820, 2430], b: [880, 2365] },
      { n: 4, h: 'My Delivery', t: 'Replacements on their way to your trunk, with tracking.', box: [20, 2450, 820, 2585], b: [880, 2517] },
      { n: 5, h: 'Visits', t: 'Your ESSs and Audits, in lists such as My ESS – Open.', box: [20, 1865, 820, 1995], b: [880, 1930] },
    ],
    tip: 'Associate TMs and Clinical Specialists see the same menu.',
    notes: "The rep's whole day fits in this menu. Inventory tabs are for looking, New ESS and Visits are for doing, and My Delivery closes the loop. The same app runs on the desktop, but reps mostly use the phone.",
  });

  // 5 ---------------------------------------------------------- desktop navigation
  stepDesktop({
    title: 'Finding your way on the desktop', persona: BO, shot: 'D02',
    callouts: [
      { n: 1, h: 'App Launcher', t: 'The dotted square opens the app list; pick Field Inventory.', box: [14, 52, 200, 92], b: [214, 112] },
      { n: 2, h: 'Tabs', t: 'Each role sees only its own tabs; Back Office has Accounts, Contacts, Visits and Locations.', box: [212, 52, 660, 92], b: [684, 40] },
      { n: 3, h: 'Search', t: 'Type an ESS or Audit number to jump to it.', box: [712, 6, 1118, 44], b: [1152, 25] },
      { n: 4, h: 'Notifications', t: 'The bell lists new ESSs and other updates.', box: [1810, 3, 1860, 45], b: [1790, 72] },
    ],
    tip: 'Pin the list views you use most, such as ESS – Submitted.',
    notes: "Back Office doesn't need the inventory tabs; they work from Visits list views and record pages. Locations is where Audits start. Search by record number is the fastest way to an ESS someone mentions on the phone.",
  });

  // 6 ---------------------------------------------------------- TM section
  SECTION = 'Territory Manager';
  sectionSlide({
    persona: TM, name: 'Territory Manager',
    desc: 'You record every unit used at a hospital, follow the replacements to your trunk and keep your trunk counted. Most of it happens on your phone.',
    where: 'Field Inventory on the Salesforce mobile app  ·  My Inventory, Hospital Inventory, New ESS, My Delivery, Visits',
    login: 'Tara Mendez  ·  username starts with dptm  ·  password from the demo admin',
    steps: ['Check your trunk', 'Start an ESS for the case', 'Add each unit and check the lines', 'Choose replacements, sign and submit', 'Follow deliveries', 'Count your trunk when asked'],
    notes: 'Tara owns the trunk and the three Field Inventory hospitals in this demo. The next ten slides follow one case at Northgate General from the trunk check to the delivery. Counting an Audit has its own section later.',
  });

  // 7
  stepPhone({
    title: 'Step 1 · Check your trunk', persona: TM, shot: 'P02', where: 'Menu → My Inventory',
    callouts: [
      { n: 1, h: 'Your trunk', t: 'My Inventory shows only your own trunk, grouped by product.', box: [25, 645, 520, 725], b: [585, 685] },
      { n: 2, h: 'Expired count', t: 'How many units in the trunk are past their expiry date.', box: [25, 742, 262, 834], b: [325, 788] },
      { n: 3, h: 'All / Expired', t: 'Tap Expired to see only the units to pull.', box: [25, 848, 490, 1004], b: [555, 926] },
      { n: 4, h: 'Expired tag', t: 'Each expired lot or serial is tagged in red, here Guide Sheath 8F LGS2311.', box: [930, 1898, 1132, 1992], b: [865, 1945] },
      { n: 5, h: 'Updated', t: 'When the list was last loaded; the arrow beside it reloads.', box: [668, 510, 1086, 600], b: [605, 555] },
    ],
    tip: 'In this demo, units used on an ESS stay on this list; Back Office reconciles them at the next Audit.',
    notes: "Tara's trunk has 13 units in 7 rows, and one guide sheath has expired. Trunks shared by teammates are not listed here. My Inventory is an online screen, so it needs signal.",
  });

  // 8
  stepPhone({
    title: 'Step 2 · Start a new ESS', persona: TM, shot: 'P05', where: 'Menu → New ESS',
    callouts: [
      { n: 1, h: 'Hospital', t: "Pick the hospital; you see the hospitals where you're on the team.", box: [25, 615, 1255, 800], b: [1150, 615] },
      { n: 2, h: 'Date', t: 'Today is filled in; change it for an earlier case.', box: [25, 840, 1255, 1060], b: [1150, 840] },
      { n: 3, h: 'Co-owners (optional)', t: 'Tick colleagues on the case: units from their trunks can go on this ESS; they get read access and the PDF.', box: [25, 1110, 520, 1295], b: [585, 1202] },
      { n: 4, h: 'Type', t: 'A short label for the case, here Cath Labs Neuro Case(demo). Notes, below, is for anything Back Office should know.', box: [25, 1385, 1255, 1595], b: [1150, 1385] },
      { n: 5, h: 'Create ESS', t: 'Needs signal; after that you can add lines offline.', box: [305, 2262, 665, 2410], b: [730, 2336] },
    ],
    tip: 'After Create ESS, “Visit is scheduled” shows the ESS number; tap Open.',
    notes: 'Here Tara picks Northgate General and adds Casey Shah, the Clinical Specialist on the case, as co-owner, so units from Casey’s trunk can be used on this ESS. Co-owners can also read the ESS and get its PDF by email. The ESS number in this run is 00002343; Patient Details stays blank because the demo uses synthetic data only.',
  });

  // 9
  stepPhone({
    title: 'Step 3 · Add each unit', persona: TM, shot: 'P07b', where: 'ESS → Add Products → Add',
    callouts: [
      { n: 1, h: 'Stock from', t: "Whose trunk the next unit comes from: yours or a co-owner's.", box: [35, 312, 1246, 466], b: [700, 322] },
      { n: 2, h: 'Scan', t: 'On a real phone, tap Scan and point at the label; one scan fills the line.', box: [312, 495, 1246, 634], b: [1180, 500] },
      { n: 3, h: 'Add', t: 'Opens the Lot / Serial box, to type a number instead of scanning.', box: [35, 495, 298, 634], b: [60, 495] },
      { n: 4, h: 'Lot / Serial box', t: 'Type the lot or serial, then Enter; here LMC2402.', box: [55, 815, 1225, 1045], b: [1150, 815] },
      { n: 5, h: 'Added line', t: 'The unit appears below with its price and trunk; here Microcatheter 021 from your trunk.', box: [40, 1417, 1245, 1838], b: [700, 1417] },
    ],
    tip: 'A lot added twice adds a second unit; the same serial twice is refused.',
    notes: 'In these screenshots each unit is typed with Add; Scan is greyed out because the test phone had no camera. On a real phone, Scan reads the label barcode, which carries the product, lot or serial and expiry. Both ways give the same line.',
  });

  // 10
  stepPhone({
    title: 'Step 4 · Check each line', persona: TM, shot: 'P08', where: 'ESS → Add Products',
    callouts: [
      { n: 1, h: 'From Tara Mendez', t: 'The lot is in your trunk.', box: [50, 2355, 430, 2425], b: [720, 2390], lead: true },
      { n: 2, h: 'Not in TS Inventory', t: "Salesforce has no stock record of this lot or serial; you pick the product and can still charge it.", box: [50, 1912, 440, 1984], b: [770, 1948], lead: true },
      { n: 3, h: 'Reason for charge', t: 'Invoice at Best Price - Charge is the default; pick another per line if needed.', box: [50, 2005, 1232, 2180], b: [1000, 2005] },
      { n: 4, h: 'Delete', t: 'Removes a line added by mistake.', box: [1072, 1795, 1226, 1948], b: [1005, 1830] },
    ],
    tip: 'Lines appear at once and save in the background; wait for “Saving…” to clear.',
    notes: "This ESS has two units: Tara's microcatheter and a coil that Salesforce has no stock record of, so Tara picked the product and the line is marked Not in TS Inventory. That line can still be charged, and both lines are charged at the best price.",
  });

  // 11
  stepPhone({
    title: 'Step 5 · Choose what to replenish', persona: TM, shot: 'P09', where: 'ESS → Replenishment',
    callouts: [
      { n: 1, h: 'Replenish', t: 'One switch for all units; it shows how many will be replaced.', box: [30, 622, 1250, 806], b: [950, 622] },
      { n: 2, h: '− / +', t: 'Set how many units of each product you want back.', box: [835, 840, 1225, 1205], b: [770, 1022] },
    ],
    tip: 'A replacement goes back to the trunk the unit came from; Not in TS lines go to your own trunk.',
    notes: 'Every line is set to be replaced by default, so Tara leaves both on: two of two units. At submit, one replenishment request goes straight to Back Office. Unknown barcodes never appear here, because there is no real product to send.',
  });

  // 12
  stepPhone({
    title: 'Step 6 · Review the ESS', persona: TM, shot: 'P10', where: 'ESS → Submit',
    callouts: [
      { n: 1, h: 'Visit', t: 'Hospital, date, rep, co-owners, type and notes.', box: [25, 655, 1255, 1135], b: [1150, 655] },
      { n: 2, h: 'Order', t: 'The ESS order Back Office will see, here 00000838; the ESS itself is 00002343.', box: [250, 962, 460, 1018], b: [1190, 990], lead: true },
      { n: 3, h: 'Lines', t: 'Each unit with its lot or serial, where it came from, its reason and price.', box: [25, 1255, 1255, 2025], b: [760, 1255] },
      { n: 4, h: 'Total charge', t: 'Here $1,350.00: $450 for the microcatheter and $900 for the coil.', box: [25, 2080, 1255, 2165], b: [760, 2080] },
    ],
    tip: 'A barcode that matches no product becomes an Unknown product line; it is never replenished.',
    notes: 'The Submit tab is the last check before anything leaves the phone. Prices are list prices from the standard price book. Free reasons would show No charge here.',
  });

  // 13
  stepPhone({
    title: 'Step 7 · Sign and submit', persona: TM, shot: 'P11', where: 'ESS → Submit → Authorization signature',
    callouts: [
      { n: 1, h: 'Full name', t: 'The person signing at the hospital, here Dr Morgan Lee.', box: [25, 785, 1255, 995], b: [1150, 785] },
      { n: 2, h: 'Title', t: 'Their job title, here Cath Lab Manager.', box: [25, 1035, 1255, 1245], b: [1150, 1035] },
      { n: 3, h: 'Draw / Type', t: 'Draw with a finger, or type the name in a signature font.', box: [30, 1335, 400, 1435], b: [470, 1385] },
      { n: 4, h: 'Signature', t: 'Optional; if you fill in one of the three, fill in all three.', box: [25, 1700, 1255, 2155], b: [1150, 1712] },
      { n: 5, h: 'Submit ESS', t: 'Sends the ESS; offline it waits and submits when you reconnect.', box: [30, 2258, 1250, 2398], b: [1150, 2258] },
    ],
    tip: 'Once the PDF is made, the signature image is deleted; the name, title and time are kept.',
    notes: 'The signature is optional, but all-or-nothing, so a half-filled block cannot be submitted. In this run it is typed, which gives the same image as drawing. Everything after this tap happens on the server, also when the phone was offline.',
  });

  // 14 ---------------------------------------------------------- after submit (three phones)
  {
    const s = newSlide('STEP', 'Step 8 · After you submit');
    pill(s, TM);
    const H = 5.05, y = 1.3;
    const shots = [
      ['P12a', 'Right after Submit ESS', [{ n: 1, box: [40, 355, 1240, 572], b: [1180, 572] }]],
      ['P12', 'The ESS, now read-only', [{ n: 2, box: [25, 1885, 1255, 2385], b: [1150, 1885] }]],
      ['P12b', 'The customer PDF', [{ n: 3, box: [30, 182, 1145, 292], b: [1185, 330] }]],
    ];
    shots.forEach(([id, cap, cos], i) => {
      const x = 0.7 + i * 2.62;
      const map = placeShot(s, id, x, y, 3, H);
      shotCallouts(s, map, cos, 0.26);
      txt(s, [[{ t: cap, size: 12 }]], { x: x - 0.2, y: y + H + 0.12, w: map.w + 0.4, h: 0.3, color: C.grey, align: 'center', label: 'caption' });
    });
    const callouts = [
      { n: 1, h: 'Message', t: 'The ESS is submitted; the PDF will be saved in Files and emailed. Back Office gets an “ESS submitted” bell.' },
      { n: 2, h: 'Signed by', t: 'Who signed, their title and when.' },
      { n: 3, h: 'Customer PDF', t: 'Saved in Files on the ESS a moment later; open it there when online. The email “ESS 00002343 submitted — Northgate General” brings it, attached, to you and the co-owners.' },
    ];
    const colX = 8.85, colW = 12.85 - colX;
    const tipTop = tipBox(s, 'A submitted ESS is locked; ask Back Office if something must change.', colX, colW);
    calloutList(s, callouts, colX, 1.32, colW, tipTop - 0.25);
    s.addNotes('At submit Salesforce checks each line against the trunk, prices it and raises one replenishment request for both units. The email “ESS 00002343 submitted — Northgate General”, with the PDF attached, goes to Tara and Casey, and Back Office gets an “ESS submitted” bell; the email is logged on the ESS activity timeline. Nothing is taken off a trunk in this demo.');
  }

  // 15
  stepPhone({
    title: 'Step 9 · Follow your deliveries', persona: TM, shot: 'P13', where: 'Menu → My Delivery',
    callouts: [
      { n: 1, h: 'Shipped', t: 'Your replacement is on its way, with its tracking number.', box: [45, 622, 1020, 862], b: [700, 622] },
      { n: 2, h: 'Track ↗', t: "Opens the carrier's tracking page in your browser.", box: [1048, 795, 1232, 862], b: [1140, 730] },
      { n: 3, h: 'Progress line', t: 'Requested, Shipped, Delivered.', box: [45, 888, 1235, 1012], b: [890, 1012] },
      { n: 4, h: 'Products', t: 'What is in the shipment: one microcatheter and one coil.', box: [45, 1078, 1235, 1222], b: [1050, 1222] },
      { n: 5, h: 'Earlier requests', t: 'Older requests from earlier demo runs, still at Requested.', box: [35, 1290, 1250, 2555], b: [1000, 2568] },
      { n: 6, h: 'Refresh', t: 'Gets the latest; works only online.', box: [1148, 498, 1245, 578], b: [1060, 538] },
    ],
    tip: 'A card shows for three days from its latest step; the newest is on top.',
    notes: "The top card is this ESS's request, shipped by Back Office with tracking number 794600151213. The cards below it are older requests left from earlier demo runs. My Delivery is an online screen.",
  });

  // 16
  stepPhone({
    title: 'Step 10 · Read your notifications', persona: TM, shot: 'P14', where: 'Bell icon, top right',
    callouts: [
      { n: 1, h: 'Audit assigned', t: 'Back Office wants your trunk counted by the due date, here 12/20/2026.', box: [20, 470, 1260, 805], b: [1185, 795] },
      { n: 2, h: 'Older notifications', t: 'Audit messages from earlier demo runs; the newest is always on top.', box: [20, 830, 1260, 2565], b: [1185, 1400] },
    ],
    tip: 'You also get an “Audit result” bell when a result changes, and “Replenishment received” when a replacement arrives.',
    notes: 'Notifications tell the rep when someone else has acted. Tapping one opens the record. Here Back Office has asked Tara to count the trunk, which the Counting an Audit section shows.',
  });

  // 17 ---------------------------------------------------------- Back office section
  SECTION = 'Back Office';
  sectionSlide({
    persona: BO, name: 'Back Office',
    desc: 'You move each ESS from submitted to closed, ship and receive replacements, create Audits and explain differences.',
    where: 'Field Inventory app on the desktop  ·  Visits, Locations  ·  Back Office action on the ESS',
    login: 'Jordan Price  ·  username starts with dpbo  ·  password from the demo admin',
    steps: ['Find submitted ESSs', 'Mark PO Pending, then PO Processed', 'Ship with tracking, later Receive', 'Create Audits on a location', 'Reconcile and close'],
    notes: 'In the demo one Back Office user holds all four office roles: processing, admin, reconciliation and Audit creation. They can be split between people later. Jordan sees every Field Inventory record read-only and changes it only through these actions.',
  });

  // 18
  stepDesktop({
    title: 'Step 1 · Find submitted ESSs', persona: BO, shot: 'D02',
    callouts: [
      { n: 1, h: 'Notifications', t: 'The bell tells you each time a rep submits an ESS.', box: [1810, 3, 1860, 45], b: [1790, 72] },
      { n: 2, h: 'ESS – Submitted', t: 'The list view of ESSs waiting for you.', box: [70, 135, 310, 185], b: [382, 160] },
      { n: 3, h: 'The ESS', t: 'Click the number, here 00002343 at Northgate General.', box: [18, 505, 1902, 542], b: [600, 572] },
    ],
    tip: 'ESS – PO Pending and ESS – Closed & Discarded show the later stages.',
    notes: 'Every submitted ESS lands in the same list, whatever the hospital; the six rows above ours are test ESSs from earlier demo runs. The notification links straight to the ESS. Pin this list view as the default.',
  });

  // 19
  stepDesktop({
    title: 'Step 2 · Open a submitted ESS', persona: BO, shot: 'D03',
    callouts: [
      { n: 1, h: 'Status', t: 'Submitted; the next steps are yours.', box: [1098, 212, 1252, 264], b: [1285, 238] },
      { n: 2, h: 'Back Office', t: 'One button for every Back Office step.', box: [1782, 128, 1894, 172], b: [1748, 150] },
      { n: 3, h: 'Sent to SAP', t: 'What would go to SAP; SAP posting is simulated.', box: [1296, 298, 1904, 440], b: [1580, 298] },
      { n: 4, h: 'Signature', t: 'Who signed at the hospital, and when.', box: [30, 742, 1268, 882], b: [1240, 742] },
      { n: 5, h: 'Activity', t: 'Each email the ESS sends is logged.', box: [1372, 700, 1890, 756], b: [1730, 690] },
      { n: 6, h: 'Files', t: 'The customer PDF, saved at submit.', box: [1300, 870, 1902, 975], b: [1580, 870] },
    ],
    tip: 'Records are read-only for you; change an ESS only through Back Office.',
    notes: 'The Sent to SAP panel already shows billing for two charge lines and the replenishment request PR-0621. Nothing on this page posts to a real SAP system. The PDF in Files is the one emailed to Tara and Casey.',
  });

  // 20
  stepDesktop({
    title: 'Step 3 · Check the customer PDF', persona: BO, shot: 'D04', alt: 'Customer PDF of ESS 00002343 (demo org, synthetic data)',
    callouts: [
      { n: 1, h: 'ESS number', t: '00002343.', box: [1236, 168, 1310, 202], b: [1200, 185] },
      { n: 2, h: 'Account and date', t: 'The hospital and the case date.', box: [608, 222, 1310, 268], b: [940, 245] },
      { n: 3, h: 'TS Owner', t: 'The trunk owner for each unit; here Tara for both.', box: [702, 322, 792, 438], b: [747, 298] },
      { n: 4, h: 'Reason and price', t: "Each line's reason for charge and unit price.", box: [1040, 322, 1308, 438], b: [1120, 298] },
      { n: 5, h: 'Total', t: '$1,350.00.', box: [1155, 448, 1308, 474], b: [1118, 461] },
      { n: 6, h: 'Facility signature', t: 'Name, title, time and signature.', box: [608, 490, 1310, 690], b: [800, 490] },
      { n: 7, h: 'Representatives', t: 'Primary owner and co-owners.', box: [608, 710, 1310, 798], b: [1100, 710] },
    ],
    tip: 'The PDF never shows internal flags such as Not in TS Inventory, or the notes.',
    notes: 'This is the page the hospital sees, branded "Demo" in this org. It was emailed to Tara and Casey and saved on the ESS. Northgate General has no billing address in the demo data, so only its name prints.',
  });

  // 21
  stepDesktop({
    title: 'Step 4 · Move the PO status', persona: BO, shot: 'D05',
    callouts: [
      { n: 1, h: 'Status', t: 'Where the ESS is now.', box: [550, 364, 692, 390], b: [722, 377] },
      { n: 2, h: 'Mark PO Pending', t: 'Then Mark PO Processed, then Close ESS: only the next valid step shows.', box: [1214, 404, 1360, 444], b: [1175, 424] },
      { n: 3, h: 'Replenishment', t: 'The request on this ESS, PR-0621, to ship and later receive.', box: [556, 557, 1364, 676], b: [1100, 557] },
    ],
    tip: 'Discard ESS shows only for Back Office admins; it changes no stock.',
    notes: 'PO Pending stands for asking SAP for the purchase order, and PO Processed for SAP confirming it; SAP posting is simulated here. Each step adds a line to the Sent to SAP panel. Steps only move forward.',
  });

  // 22
  stepDesktop({
    title: 'Step 5 · Ship with a tracking number', persona: BO, shot: 'D06',
    callouts: [
      { n: 1, h: 'Request', t: "PR-0621: 2 units for Tara's trunk.", box: [560, 566, 772, 604], b: [802, 585] },
      { n: 2, h: 'Tracking Number', t: 'Digits only, for example 794600151213; optional.', box: [560, 610, 1284, 668], b: [1100, 610] },
      { n: 3, h: 'Ship', t: "The rep's My Delivery then shows Shipped with a Track link.", box: [1292, 597, 1359, 635], b: [1325, 664] },
    ],
    tip: "Receive, later, adds the units to the rep's trunk; the rep gets a “Replenishment received” bell.",
    notes: 'Shipping is done inside the ESS Back Office action, so Back Office never needs the product request pages. The tracking number in this demo is a sample. Only digits are accepted; spaces are removed.',
  });

  // 23
  stepDesktop({
    title: "Step 6 · See a hospital's Locations", persona: BO, shot: 'D07',
    callouts: [
      { n: 1, h: 'Locations', t: "On the hospital's Details tab; shown to Back Office and admins only.", box: [34, 575, 1264, 773], b: [1100, 575] },
      { n: 2, h: 'Consignment - Northgate General', t: "The hospital's consignment stock location.", box: [88, 696, 905, 723], b: [500, 709] },
    ],
    tip: 'Click a location to see its stock and Audits.',
    notes: 'Reps see consignment stock through Hospital Inventory; Back Office goes through Locations. From a location page Back Office can also create an Audit. Trunks are locations too, owned by their rep.',
  });

  // 24
  stepDesktop({
    title: "Step 7 · Open the trunk's location", persona: BO, shot: 'D08',
    callouts: [
      { n: 1, h: 'Location', t: 'TM Trunk - Tara Mendez, type TRUNK.', box: [25, 120, 385, 242], b: [420, 180] },
      { n: 2, h: 'Create Audit', t: 'Asks the owner to count this location.', box: [1778, 128, 1890, 164], b: [1745, 146] },
      { n: 3, h: 'Inventory', t: 'Stock rows with lot, serial, quantity and expiry.', box: [17, 280, 1282, 656], b: [1100, 280] },
      { n: 4, h: 'Audits', t: 'Past and open Audits of this location.', box: [17, 712, 1282, 794], b: [1100, 712] },
    ],
    tip: 'Find trunks and consignments under Locations → FIM Locations.',
    notes: 'An Audit can be created for any trunk (Audit Trunk) or hospital consignment (Audit Consignment). This trunk holds 13 units in 7 rows on the day of the run. Create Audit appears only for users allowed to create Audits.',
  });

  // 25
  stepDesktop({
    title: 'Step 8 · Create the Audit', persona: BO, shot: 'D09',
    callouts: [
      { n: 1, h: 'Assign to', t: "Defaults to the location's owner, here Tara Mendez.", box: [554, 482, 1366, 537], b: [1100, 482] },
      { n: 2, h: 'Due date', t: 'Defaults to seven days from today.', box: [554, 549, 1366, 605], b: [1100, 549] },
      { n: 3, h: 'Create', t: 'Opens the new Audit; the rep gets an “Audit assigned” bell.', box: [1290, 633, 1366, 669], b: [1325, 702] },
    ],
    tip: "If the location already has an open Audit, you're warned first.",
    notes: 'Create Audit on a trunk makes an Audit Trunk, and on a hospital consignment location an Audit Consignment; it is assigned by default to the location\'s owner and due in 7 days. In this run Jordan creates Audit Trunk 00002344 for Tara, due 12/20/2026, and Tara gets “Audit assigned” on the phone. The next section shows the count from Tara\'s side.',
  });

  // 26 ---------------------------------------------------------- counting section
  SECTION = 'Counting an Audit';
  sectionSlide({
    persona: TM, kicker: 'TERRITORY MANAGER', name: 'Counting an Audit',
    desc: 'When Back Office asks, you count every unit in your trunk or at a hospital and submit. The same screens serve an Audit Trunk and an Audit Consignment.',
    where: 'Phone  ·  the notification, or Visits → My Audits – Open → Open Audit',
    login: 'Tara Mendez  ·  username starts with dptm',
    steps: ['Open the Audit', 'Add each item and set quantities', 'Check differences and expiry', 'Submit'],
    notes: 'An Audit never changes stock: it records a count and explains differences. The same screens count an Audit Trunk or an Audit Consignment, and Salesforce does the comparison. Counting also works offline once the Audit has been opened online.',
  });

  // 27
  stepPhone({
    title: 'Step 1 · Open the Audit', persona: TM, shot: 'P15', where: 'The notification, or Visits → My Audits – Open',
    callouts: [
      { n: 1, h: 'Audit', t: '00002344 for TM Trunk - Tara Mendez.', box: [25, 330, 1255, 665], b: [1150, 330] },
      { n: 2, h: 'Due date', t: '12/20/2026.', box: [25, 2345, 700, 2480], b: [765, 2412] },
      { n: 3, h: 'Open Audit', t: 'Shows only to you, while the Audit is open.', box: [15, 1045, 1265, 1190], b: [1150, 1190] },
    ],
    tip: 'Counting works offline once you have opened the Audit online.',
    notes: 'Tapping the notification opens the Audit record. Open Audit starts the counting screen; the first count moves the Audit to In Progress. Reps cannot change counts once the Audit is submitted.',
  });

  // 28
  stepPhone({
    title: 'Step 2 · Count every unit', persona: TM, shot: 'P16', where: 'Open Audit → Scan',
    callouts: [
      { n: 1, h: 'Scan (13)', t: 'Units counted so far.', box: [62, 712, 392, 818], b: [425, 765] },
      { n: 2, h: 'Add', t: 'Type each lot or serial number, then Enter or Count it.', box: [30, 905, 300, 1045], b: [40, 905] },
      { n: 3, h: 'Scan', t: 'On a real phone, tap Scan and point at each label instead.', box: [310, 905, 1250, 1045], b: [1150, 905] },
      { n: 4, h: 'Quantity', t: 'For a lot, type how many units you counted.', box: [832, 2325, 1072, 2478], b: [790, 2325] },
      { n: 5, h: "Not in this location's stock", t: "Counted, but this location shouldn't have it; you pick the product.", box: [50, 2425, 570, 2495], b: [632, 2460] },
      { n: 'i', h: 'Submit', t: 'At the bottom of every tab; scroll down to it.' },
    ],
    tip: 'A serial counts once; the same serial again is refused.',
    notes: 'Tara counts eight items, 13 units, including the expired guide sheath. One microcatheter is gone, because Tara used it on the ESS. A catheter from the Northgate consignment turned up in the trunk.',
  });

  // 29
  stepPhone({
    title: 'Step 3 · Check the differences', persona: TM, shot: 'P17', where: 'Open Audit → Discrepancy',
    callouts: [
      { n: 1, h: 'Summary', t: 'Units counted against units Salesforce has, then matches, missing and extra.', box: [28, 642, 730, 784], b: [800, 713] },
      { n: 2, h: 'Missing  −1', t: 'Microcatheter 021: expected 2, counted 1.', box: [28, 895, 1255, 1095], b: [1150, 1095] },
      { n: 3, h: 'Extra  +1', t: "Aspiration Catheter 6F LASP2408: counted, but not in this trunk's stock.", box: [28, 1238, 1255, 1432], b: [1150, 1432] },
      { n: 4, h: 'Matched', t: 'Tap to see the six items that match.', box: [28, 1505, 1255, 1600], b: [800, 1552] },
    ],
    tip: 'This is a preview; the tally made at submit is what counts.',
    notes: "The Discrepancy tab lets the rep recount before submitting. Both differences are real and explainable, which is exactly what Back Office will do with Recon. In this demo the ESS doesn't take the used microcatheter off the trunk, so it shows as missing.",
  });

  // 30
  stepPhone({
    title: 'Step 4 · Check expiry', persona: TM, shot: 'P18', where: 'Open Audit → Expiry',
    callouts: [
      { n: 1, h: 'Summary', t: '1 expired · 1 expiring within 90 days.', box: [28, 826, 730, 898], b: [790, 862] },
      { n: 2, h: 'Expired', t: 'Guide Sheath 8F LGS2311, in red.', box: [28, 935, 1255, 1195], b: [1150, 1195] },
      { n: 3, h: 'Expiring within 90 days', t: 'Microcatheter 021 LMC2402, in amber.', box: [28, 1262, 1255, 1525], b: [1150, 1525] },
      { n: 4, h: 'OK', t: 'Tap to expand the rest.', box: [28, 1600, 1255, 1705], b: [800, 1652] },
    ],
    tip: 'Pull expired units from the trunk; the Audit itself never changes stock.',
    notes: 'The Expiry tab covers the location stock, plus counted items whose barcode carried an expiry date. The 90-day window is a setting. This screenshot was taken just before the last item was counted, so its tab labels read 12 and 3.',
  });

  // 31
  stepPhone({
    title: 'Step 5 · Submit the count', persona: TM, shot: 'P19', where: 'Open Audit → Submit',
    callouts: [
      { n: 1, h: 'Message', t: 'Tells you how many items differ.', box: [180, 1340, 1050, 1468], b: [1110, 1404] },
      { n: 2, h: 'OK', t: "Submits the count; after this you can't add counts. The result comes by email and as an “Audit result” bell.", box: [676, 1534, 852, 1688], b: [920, 1611] },
    ],
    tip: 'A report PDF is saved on the Audit; an email with the result goes to you and Back Office.',
    notes: 'At submit Salesforce snapshots the expected stock and builds the tally; here two items differ, so the Audit becomes Discrepancy and Tara gets an “Audit result” bell. The email “Audit 00002344 submitted — TM Trunk - Tara Mendez” goes to Tara and to Jordan, who created the Audit; it carries the result, here “Discrepancy — 1 missing, 1 extra”, and an expiry summary, with no attachment. The Audit Report PDF stays in Files, and the email is logged on the Audit activity timeline.',
  });

  // 32 ---------------------------------------------------------- back office: audit results
  SECTION = 'Back Office · Audit results';
  stepDesktop({
    title: 'Step 9 · Read the tally', persona: BO, shot: 'D11',
    callouts: [
      { n: 1, h: 'Status', t: 'Discrepancy.', box: [574, 214, 662, 262], b: [700, 238] },
      { n: 2, h: 'Expired', t: 'Shown in red.', box: [420, 620, 562, 643], b: [598, 631] },
      { n: 3, h: 'Missing −1', t: "Used on the ESS; this demo doesn't take ESS use off the trunk.", box: [30, 714, 1266, 767], b: [862, 740] },
      { n: 4, h: 'Extra +1', t: "The hospital's catheter, found in the trunk.", box: [30, 442, 1266, 495], b: [862, 468] },
      { n: 5, h: 'Recon', t: 'Your column: units you can explain.', box: [936, 360, 1188, 818], b: [1060, 345] },
      { n: 6, h: 'Formula', t: 'Diff = Scanned + Accounted + Recon − Expected.', box: [24, 828, 1252, 866], b: [700, 884] },
    ],
    tip: 'Audits – Discrepancy lists every Audit waiting for you.',
    notes: 'Expected is the stock Salesforce had at submit; Scanned is the rep count. Accounted only covers ESSs from before 13 December 2026, so it is zero here. Jordan explains the two differences in Recon.',
  });

  // 33
  stepDesktop({
    title: 'Step 10 · Reconcile and run', persona: BO, shot: 'D12c',
    callouts: [
      { n: 1, h: 'Recon', t: "+1 for the unit used on the ESS, −1 for the hospital's unit.", box: [[936, 448, 1186, 488], [936, 721, 1186, 761]], b: [1060, 420] },
      { n: 2, h: 'Diff', t: 'All zero.', box: [1214, 360, 1264, 818], b: [1290, 590] },
      { n: 3, h: 'Status', t: 'Completed; the rep gets an “Audit result” bell.', box: [574, 214, 662, 262], b: [700, 238] },
      { n: 4, h: 'Run', t: 'While you type Recon values it reads Save Recon & Run, which saves and recalculates in one click.', box: [1205, 308, 1265, 341], b: [1168, 324] },
    ],
    tip: 'Recon only explains differences: it never changes stock, and no second email is sent.',
    notes: 'The Diff updates while you type, and Save Recon & Run stores it. When every Diff is zero, the Audit is Completed and Tara gets “Audit result — Completed” as a bell; a new Audit Report PDF version is saved, with no second email. The reasons are given in the narration; Recon itself stores numbers only.',
  });

  // 34
  stepDesktop({
    title: 'Step 11 · Read the Audit Report', persona: BO, shot: 'D13', alt: 'Audit Report PDF, version 2 (demo org, synthetic data)',
    callouts: [
      { n: 1, h: 'Reconciled', t: 'The date Back Office reconciled.', box: [610, 328, 692, 366], b: [730, 347] },
      { n: 2, h: 'Recon column', t: '+1 and −1, next to Expected and Counted.', box: [1255, 424, 1307, 682], b: [1225, 398] },
      { n: 3, h: 'Status', t: 'Stays Submitted; the Audit result is on the Audit record.', box: [610, 280, 684, 318], b: [722, 299] },
    ],
    tip: 'Reconciling saves this version with no second email; the first, made at submit, has no Recon column, and both stay in Files.',
    notes: 'Reconciling saves a new version of the same report, so the history is kept. No second email is sent. An Audit Trunk shows a dash for the account.',
  });

  // 35
  stepDesktop({
    title: 'Step 12 · Receive and close', persona: BO, shot: 'D14',
    callouts: [
      { n: 1, h: 'ESS Closed', t: 'The last Back Office step.', box: [1098, 212, 1252, 264], b: [1285, 238] },
      { n: 2, h: 'Sent to SAP', t: 'Every Back Office step leaves a line. SAP posting is simulated.', box: [1296, 298, 1904, 500], b: [1580, 298] },
      { n: 3, h: 'Files', t: 'The customer PDF stays on the ESS.', box: [1300, 935, 1902, 1035], b: [1580, 935] },
    ],
    tip: "Receive adds a new stock row per unit, with a new lot or serial, to the rep's trunk; the rep gets a “Replenishment received” bell.",
    notes: "Jordan receives the request, which adds lot R261213011 and serial S261213012 to Tara's trunk and turns the My Delivery card to Delivered; Tara gets a “Replenishment received” bell. Then Jordan closes the ESS. The Audit ran before the receive, so the new units were never part of its count.",
  });

  // 36 ---------------------------------------------------------- ATM and CS
  SECTION = 'Reference';
  {
    const s = newSlide('CONTENT', 'Associate TM and Clinical Specialist');
    const map = placeShot(s, 'P04', 0.85, 1.4, 4, 4.95, { alt: 'Hospital Inventory on the phone (demo org, synthetic data)' });
    txt(s, [[{ t: 'Same screens for every rep', size: 12 }]], { x: 0.35, y: 6.45, w: map.w + 1.0, h: 0.3, color: C.grey, align: 'center' });
    const cards = [
      ['atm', 'Associate TM (Alex Turner)', 'Own trunk. On the team at Lakeside Medical Center and the three shared accounts. Sees Tara’s trunk read-only.'],
      ['cs', 'Clinical Specialist (Casey Shah)', 'Own trunk. On the team at Northgate General and the three shared accounts. Sees Tara’s trunk read-only. Co-owns this run’s ESS, so their stock can go on it.'],
      ['eyeoff', 'What’s different', "The ATM and the CS don't see each other's trunk. Take a rep off a hospital team and that hospital, its stock and the TM's trunk disappear for them at once."],
    ];
    cards.forEach(([ic, h, t], i) => {
      const y = 1.4 + i * 1.32, x = 3.95, w = 8.9;
      s.addShape(SH().ROUNDED_RECTANGLE, { x, y, w, h: 1.17, fill: { color: C.card }, line: { color: C.card, width: 0.5 }, rectRadius: 0.12 });
      iconCircle(s, x + 0.25, y + 0.2, 0.75, ic, C.teal);
      txt(s, [[{ t: h, size: 16, bold: true, color: C.navy }], [{ t, size: 14 }]], { x: x + 1.2, y: y + 0.14, w: w - 1.4, h: 0.95, label: h });
    });
    tipBox(s, "A co-owner's trunk is offered under Stock from only if you share one of the three Field Inventory hospitals; otherwise their units show as Not in TS Inventory.", 3.95, 8.9, 6.4, 0.8);
    s.addNotes('Associate TMs and Clinical Specialists use exactly the same phone screens and can create and submit their own ESSs. What changes is what they see, which follows the hospital teams. The shot shows Hospital Inventory as the TM sees it; the others see fewer hospitals.');
  }

  // 37 ---------------------------------------------------------- offline
  {
    const s = newSlide('CONTENT', 'Working without signal');
    const map = placeShot(s, 'P08', 0.85, 1.4, 4, 4.95, { alt: 'An open ESS with two lines on the phone (demo org, synthetic data)' });
    txt(s, [[{ t: 'An open ESS or Audit keeps working without signal', size: 12 }]], { x: 0.25, y: 6.42, w: map.w + 1.2, h: 0.42, color: C.grey, align: 'center' });
    const cards = [
      ['offline', 'Works offline (after opening it once online)', 'An open ESS: add lines, reasons, replenishment, sign and submit. An open Audit: count, quantities, submit.'],
      ['online', 'Needs a connection', 'My Inventory, Hospital Inventory, New ESS, co-owners, My Delivery, every Back Office step, the tally and Recon, Create Audit.'],
      ['sync', 'When you reconnect', 'Changes upload in order, and Salesforce runs the same checks as online; the ESS shows Submitted Offline.'],
    ];
    cards.forEach(([ic, h, t], i) => {
      const y = 1.4 + i * 1.32, x = 3.95, w = 8.9;
      s.addShape(SH().ROUNDED_RECTANGLE, { x, y, w, h: 1.17, fill: { color: C.card }, line: { color: C.card, width: 0.5 }, rectRadius: 0.12 });
      iconCircle(s, x + 0.25, y + 0.2, 0.75, ic, i === 0 ? C.purple : C.teal);
      txt(s, [[{ t: h, size: 16, bold: true, color: C.navy }], [{ t, size: 14 }]], { x: x + 1.2, y: y + 0.14, w: w - 1.4, h: 0.95, label: h });
    });
    tipBox(s, 'Each morning, open your open ESSs and Audits once with signal.', 3.95, 8.9, 6.4, 0.8);
    s.addNotes('Offline work is saved on the phone as drafts and sent when the signal returns. All the business rules run on the server after the upload, so offline and online give the same result. My Inventory and Hospital Inventory are online screens; only an open ESS or an open Audit keeps working without signal.');
  }

  // 38 ---------------------------------------------------------- glossary
  {
    const s = newSlide('CONTENT', 'Words you will see');
    const words = [
      ['ESS', 'Electronic sticker sheet: the record of units used in one case.'],
      ['Trunk (TS)', 'The stock a rep carries; "TS" means trunk stock.'],
      ['Not in TS Inventory', 'Salesforce has no stock record of this lot or serial; the line can still be charged.'],
      ['Consignment', 'Stock kept at the hospital.'],
      ['Lot / serial', 'A lot covers many units; a serial is one unit.'],
      ['Reason for charge', 'Why a unit is charged or free, such as Invoice at Best Price - Charge.'],
      ['Replenish', 'Ask for a replacement unit for the trunk.'],
      ['Tracking number', "The carrier's number for a shipment; My Delivery links to it."],
      ['PO Pending → PO Processed → ESS Closed', "Back Office's steps after submit."],
      ['Sent to SAP', 'The log of what would go to SAP; SAP posting is simulated in this demo.'],
      ['Recon / Diff', 'Units Back Office explains / what is still unexplained.'],
      ['Expired / Expiring', 'Past expiry / expiring within 90 days.'],
    ];
    words.forEach(([h, t], i) => {
      const col = i % 3, row = Math.floor(i / 3);
      const x = 0.5 + col * 4.15, y = 1.4 + row * 1.33, w = 3.95, hh = 1.18;
      s.addShape(SH().ROUNDED_RECTANGLE, { x, y, w, h: hh, fill: { color: C.card }, line: { color: C.card, width: 0.5 }, rectRadius: 0.1 });
      txt(s, [[{ t: h, size: 15, bold: true, color: C.teal }], [{ t, size: 13 }]], { x: x + 0.25, y: y + 0.12, w: w - 0.45, h: hh - 0.24, valign: 'middle', label: h });
    });
    s.addNotes('These words appear on the screens exactly as written here. "TS" always means trunk stock. Diff is zero when a count is fully explained.');
  }

  // 39 ---------------------------------------------------------- need help
  {
    const s = newSlide('TITLE');
    s.addImage({ data: LOGO.dark, x: 0.8, y: 0.6, w: 1.66, h: 0.34, altText: 'Accellor' });
    txt(s, [[{ t: 'Need help?', size: 44, bold: true }]], { x: 0.8, y: 1.3, w: 11, h: 0.9, color: C.white, valign: 'middle' });
    const rows = [
      ["Can't see a tab?", 'Each role sees only its own tabs. Ask the admin to check your Field Inventory access.'],
      ['The ESS says "Preparing the ESS…"?', 'Wait a few seconds; if it takes long, tap Try again.'],
      ['A line says "Not saved"?', 'Tap Retry, or Remove the line and add it again.'],
      ['Demo note', 'Data is synthetic, SAP posting is simulated, and record numbers change when the demo data is rebuilt.'],
    ];
    rows.forEach(([h, t], i) => {
      const y = 2.6 + i * 1.05;
      circle(s, 0.8, y + 0.05, 0.5, C.teal, i + 1, { size: 16 });
      txt(s, [[{ t: h, size: 16, bold: true, color: C.white }], [{ t, size: 16 }]], { x: 1.55, y, w: 10.5, h: 0.9, color: C.light, label: h });
    });
    s.addNotes('Most questions are about access, and access follows the hospital teams and the role permission set. The ESS and Audit screens save in the background and retry safely. Point people to the demo admin for logins.');
  }

  // ---------------------------------------------------------- write
  fs.mkdirSync(OUT_DIR, { recursive: true });
  await pres.writeFile({ fileName: OUT_FILE });
  await applyThemeColors(OUT_FILE);
  console.log('wrote', OUT_FILE, (fs.statSync(OUT_FILE).size / 1048576).toFixed(1) + ' MB', CUR_SLIDE + ' slides');
  await checkFile(OUT_FILE);
  if (fitLog.length) { console.log('FIT PROBLEMS:\n  ' + fitLog.join('\n  ')); process.exitCode = 2; } else console.log('fit check: ok');
}

// Writes the brand palette into the theme (pptxgenjs ships Office's palette), like the pptx skill's apply_theme.js.
async function applyThemeColors(file) {
  const zip = await JSZip.loadAsync(fs.readFileSync(file));
  const part = 'ppt/theme/theme1.xml';
  const xml = await zip.file(part).async('string');
  const slots = ['dk1', 'lt1', 'dk2', 'lt2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'];
  const scheme = `<a:clrScheme name="${THEME.name}">` + slots.map((k) => `<a:${k}><a:srgbClr val="${THEME.colors[k]}"/></a:${k}>`).join('') + '</a:clrScheme>';
  const out = xml.replace(/<a:clrScheme\b[\s\S]*?<\/a:clrScheme>/, scheme).replace(/(<a:(?:theme|fontScheme)\b[^>]*?\bname=")[^"]*"/g, `$1${THEME.name}"`);
  if (!out.includes(scheme)) throw new Error('theme color scheme not replaced');
  zip.file(part, out);
  fs.writeFileSync(file, await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' }));
}

// Light file check (no Office here): every XML part is well formed, slide count, notes on every slide, banned words.
async function checkFile(file) {
  const zip = await JSZip.loadAsync(fs.readFileSync(file));
  const problems = [];
  const slides = Object.keys(zip.files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n));
  if (slides.length !== 39) problems.push(`expected 39 slides, found ${slides.length}`);
  const banned = [/demo_p/i, /\(confirm\)/i, /\bAD\b/, /area director/i, /approv/i, /\bDr\. /, /\b(he|she|his|her|him|hers)\b/i];
  for (const n of Object.keys(zip.files)) {
    if (!n.endsWith('.xml') && !n.endsWith('.rels')) continue;
    const x = await zip.file(n).async('string');
    const open = (x.match(/<[A-Za-z][^>]*[^/]>/g) || []).length, close = (x.match(/<\/[^>]+>/g) || []).length;
    if (!x.startsWith('<?xml')) problems.push(`${n}: no XML declaration`);
    if (/&(?!amp;|lt;|gt;|quot;|apos;|#)/.test(x)) problems.push(`${n}: bare ampersand`);
    if (/^ppt\/(slides|notesSlides)\//.test(n)) {
      const text = (x.match(/<a:t>([^<]*)<\/a:t>/g) || []).map((t) => t.slice(5, -6)).join(' ');
      for (const b of banned) if (b.test(text)) problems.push(`${n}: banned text ${b}`);
    }
    if (open < close) problems.push(`${n}: more closing tags than opening tags`);
  }
  for (let i = 1; i <= slides.length; i++) {
    const rel = await zip.file(`ppt/slides/_rels/slide${i}.xml.rels`).async('string');
    if (!/notesSlide/.test(rel)) problems.push(`slide ${i}: no speaker notes`);
  }
  if (problems.length) { console.log('FILE CHECK PROBLEMS:\n  ' + problems.join('\n  ')); process.exitCode = 3; } else console.log('file check: ok (39 slides, notes on every slide, no banned words)');
}

build().catch((e) => { console.error(e); process.exit(1); });
