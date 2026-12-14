#!/usr/bin/env node
'use strict';
// Renders the narrated explainer cards of the demo video (cards.html + cards.css) to 1920x1080 PNGs, one per
// highlight state, plus cards.json (state -> narration sentence) and a contact sheet.
//
//   node render_cards.js [--only S02,S09]
//
// Output: ../../../shots/cards/<ID>_s<k>.png, cards.json, contact.png. Needs Google Chrome (or Edge) and
// playwright-core from demo_p_deploy/capture/node_modules. Layout checks (text overflow, 96 px margins) are
// printed as warnings.
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const ART = path.resolve(__dirname, '..', '..', '..');
const REPO = path.resolve(ART, '..', '..');
const OUT = path.join(ART, 'shots', 'cards');
const HTML = path.join(__dirname, 'cards.html');
const { chromium } = require(path.join(REPO, 'demo_p_deploy', 'capture', 'node_modules', 'playwright-core'));

const W = 1920, H = 1080, MARGIN = 96;
const args = process.argv.slice(2);
const oi = args.indexOf('--only');
const ONLY = oi >= 0 ? (args[oi + 1] || '').split(',').filter(Boolean) : [];

// map[i] = state shown while sentence i+1 is spoken. A state appears at the first sentence that maps to it;
// s0 always shows from the start of the card.
const CARDS = [
  { id: 'S01', title: 'Field Inventory for Salesforce', map: [0, 0], sentences: [
    'Field Inventory for Salesforce.',
    'Reps work on their phones, and Back Office works on the desktop.'] },
  { id: 'S02', title: 'Two workflows', map: [0, 1, 2], sentences: [
    'Field Inventory has two workflows.',
    'The ESS, or Electronic Sticker Sheet, records the units used in a hospital case and orders replacements.',
    'The Audit counts stock: an Audit Trunk counts a rep\'s trunk, and an Audit Consignment counts a hospital\'s shelf stock.'],
    states: ['all', 'ESS tile', 'Audit tile with Audit Trunk and Audit Consignment'] },
  { id: 'S03', title: 'Phone and desktop', map: [1, 2, 3], sentences: [
    'Reps, that is Territory Managers, Associate TMs and Clinical Specialists, use the Salesforce mobile app.',
    'Back Office uses the desktop.',
    'Each ESS and Audit is a Salesforce record with a status, bell notifications and PDFs saved in Files.'],
    states: ['all', 'Rep · phone panel', 'Back Office · desktop panel', 'Salesforce record strip'] },
  { id: 'SEC1', title: 'Finding your way', map: [], sentences: [], silent: true },
  { id: 'S09', title: 'Workflow 1 · ESS', map: [0, 1, 2], sentences: [
    'Workflow one, the ESS.',
    'The rep records and signs the case on the phone, Salesforce prices it and orders the replacements, and Back Office ships them and closes the ESS.',
    'Emails and notifications tell each person when it\'s their turn.'],
    states: ['all', 'three lanes', 'Emails and notifications row'] },
  { id: 'S25', title: 'Workflow 2 · Audit', map: [0, 1, 2, 3], sentences: [
    'Workflow two, the Audit.',
    'Back Office asks for a count, the rep counts on the phone, Salesforce compares it with the stock it expects, and Back Office explains each difference.',
    'An Audit never changes stock.',
    'Emails and notifications keep the rep and Back Office informed.'],
    states: ['all', 'four steps', 'Audit Trunk, Audit Consignment and the note', 'Emails and notifications row'] },
  { id: 'S37', title: 'Offline and online', map: [1, 2], sentences: [
    'On the phone, an open ESS or Audit keeps working without signal and uploads when the phone reconnects.',
    'My Inventory, Hospital Inventory, My Delivery and every Back Office step need a connection.'],
    states: ['all', 'Works offline and When the phone reconnects', 'Online only'] },
  { id: 'S38', title: 'Closing', map: [0], sentences: [
    'Two workflows on one platform: reps record and count on their phones, and Back Office processes, ships and reconciles in Salesforce.'] }
];

function statesOf(c) {
  const n = Math.max(0, ...c.map) + 1;
  return Array.from({ length: n }, (_, k) => {
    const covers = c.map.map((s, i) => (s === k ? i + 1 : 0)).filter(Boolean);
    return {
      state: 's' + k,
      png: `${c.id}_s${k}.png`,
      at: k === 0 ? 0 : covers[0],
      sentences: covers,
      shows: (c.states && c.states[k]) || 'all'
    };
  });
}

// Layout checks run in the page: text that overflows its box, and content inside the 96 px safe margin.
function checkLayout(id) {
  const f = document.getElementById(id);
  const out = [];
  const name = (el) => el.className ? `${el.tagName.toLowerCase()}.${String(el.className).split(' ').join('.')}` : el.tagName.toLowerCase();
  f.querySelectorAll('*').forEach((el) => {
    if (el.closest('.topbar')) return;
    const cs = getComputedStyle(el);
    if (cs.display === 'none') return;
    if (el.scrollWidth > el.clientWidth + 1 && cs.overflow !== 'visible' && el.clientWidth) out.push(`overflow-x ${name(el)} ${el.scrollWidth}>${el.clientWidth}`);
    if (el.scrollHeight > el.clientHeight + 1 && cs.overflow !== 'visible' && el.clientHeight) out.push(`overflow-y ${name(el)} ${el.scrollHeight}>${el.clientHeight}`);
    if (el.tagName === 'svg' || el.closest('svg')) return;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return;
    if (r.left < 96 - 0.5 || r.right > 1920 - 96 + 0.5 || r.top < 60 || r.bottom > 1080 - 96 + 0.5) {
      if (!el.classList.contains('frame')) out.push(`margin ${name(el)} [${Math.round(r.left)},${Math.round(r.top)},${Math.round(r.right)},${Math.round(r.bottom)}]`);
    }
  });
  // inline text that wraps inside nowrap chips or runs past its tile
  // text under the 26 px floor (the small footer .fine is allowed)
  f.querySelectorAll('*').forEach((el) => {
    if (el.closest('.fine')) return;
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    const px = parseFloat(getComputedStyle(el).fontSize);
    if (own && px < 26) out.push(`font ${px}px ${name(el)} '${el.textContent.trim().slice(0, 30)}'`);
  });
  f.querySelectorAll('.tile, .node, .chip, .card, .panel, .lane, .link').forEach((el) => {
    const r = el.getBoundingClientRect();
    el.querySelectorAll('.tt, .td, .nt, .nd, .ctx, .ct, .cs, .stt, .lbl, .who, .pt, .lc, .lt, .ls, .rt').forEach((t) => {
      const q = t.getBoundingClientRect();
      if (q.right > r.right + 0.5 || q.bottom > r.bottom + 0.5) out.push(`spill ${name(t)} "${t.textContent.trim().slice(0, 30)}"`);
    });
  });
  return [...new Set(out)];
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ headless: true, channel: 'chrome' })
    .catch(() => chromium.launch({ headless: true, channel: 'msedge' }));
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  await page.goto(pathToFileURL(HTML).href);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth > 0));

  const manifest = { size: [W, H], dir: 'shots/cards', format: 'states[k].at = 1-based narration sentence at which state k appears; 0 = from the start of the card. states[k].sentences = sentences spoken while it shows.', cards: [] };
  const rendered = [];
  let warnings = 0;
  for (const c of CARDS) {
    const states = statesOf(c);
    manifest.cards.push({ id: c.id, title: c.title, silent: !!c.silent, sentences: c.sentences, states });
    if (ONLY.length && !ONLY.includes(c.id)) { states.forEach((s) => rendered.push({ id: c.id, ...s })); continue; }
    for (let k = 0; k < states.length; k++) {
      const lit = await page.evaluate(([id, kk]) => window.show(id, kk), [c.id, k]);
      if (k > 0 && !lit) { console.warn(`! ${c.id} s${k}: nothing lit`); warnings++; }
      if (k === 0) {
        const issues = await page.evaluate(checkLayout, c.id);
        issues.forEach((m) => { console.warn(`! ${c.id}: ${m}`); warnings++; });
      }
      const file = path.join(OUT, states[k].png);
      await page.screenshot({ path: file, clip: { x: 0, y: 0, width: W, height: H } });
      rendered.push({ id: c.id, ...states[k] });
      console.log('  ' + path.relative(ART, file));
    }
  }
  fs.writeFileSync(path.join(OUT, 'cards.json'), JSON.stringify(manifest, null, 2) + '\n');

  // Contact sheet: every state at 25 %, four per row, labelled.
  const cols = 4, tw = W / 4, th = H / 4, gap = 16, labH = 30;
  const rows = Math.ceil(rendered.length / cols);
  const sheetW = cols * tw + (cols + 1) * gap, sheetH = rows * (th + labH) + (rows + 1) * gap;
  const cells = rendered.map((r, i) => {
    const x = gap + (i % cols) * (tw + gap), y = gap + Math.floor(i / cols) * (th + labH + gap);
    const src = pathToFileURL(path.join(OUT, r.png)).href;
    return `<div style="position:absolute;left:${x}px;top:${y}px;width:${tw}px"><img src="${src}" style="display:block;width:${tw}px;height:${th}px;outline:1px solid #456">`
      + `<div style="font:15px Arial;color:#DCE4EB;margin-top:6px">${r.png} · at ${r.at === 0 ? 'start' : 'sentence ' + r.at} · ${r.shows}</div></div>`;
  }).join('');
  const sheet = await browser.newPage({ viewport: { width: sheetW, height: sheetH } });
  const tmp = path.join(require('os').tmpdir(), 'fim_cards_contact.html');
  fs.writeFileSync(tmp, `<html><body style="margin:0;background:#111c27;width:${sheetW}px;height:${sheetH}px;position:relative">${cells}</body></html>`);
  await sheet.goto(pathToFileURL(tmp).href);
  await sheet.waitForFunction(() => [...document.images].every((i) => i.complete));
  await sheet.screenshot({ path: path.join(OUT, 'contact.png'), clip: { x: 0, y: 0, width: sheetW, height: sheetH } });
  await browser.close();
  console.log(`${rendered.length} states, cards.json, contact.png in ${OUT}${warnings ? ` · ${warnings} layout warnings` : ' · layout clean'}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
