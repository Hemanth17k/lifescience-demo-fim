// Builds out/FIM_End_to_End_and_Persona_Access_Accellor.pdf and out/doc_preview/page1..5.png from index.html.
// Usage (from any folder):  node "Docs/demo_p_Artifacts/build/doc/build.js"
// Needs Google Chrome and playwright-core from demo_p_deploy/capture/node_modules.
// assets/accellor-logo.png is the Accellor logo used by the reference deck.
'use strict';
const fs = require('fs');
const path = require('path');

const HERE = __dirname;
const ROOT = path.resolve(HERE, '..', '..', '..', '..');
const OUT = path.resolve(HERE, '..', '..', 'out');
const PDF = path.join(OUT, 'FIM_End_to_End_and_Persona_Access_Accellor.pdf');
const PREV = path.join(OUT, 'doc_preview');
const { chromium } = require(path.join(ROOT, 'demo_p_deploy', 'capture', 'node_modules', 'playwright-core'));

const PAGES = 5;
const W = 1056, H = 816;   // 11 x 8.5 in at 96 px/in

(async () => {
  const logo = path.join(HERE, 'assets', 'accellor-logo.png');
  if (!fs.existsSync(logo)) throw new Error('Missing ' + logo + ' (copy the Accellor logo there; see README note in build.js)');
  fs.mkdirSync(PREV, { recursive: true });

  const browser = await chromium.launch({ channel: 'chrome' });
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 2 });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto('file:///' + path.join(HERE, 'index.html').replace(/\\/g, '/'));
  await page.emulateMedia({ media: 'print' });
  await page.waitForFunction(() => window.__ready === true);
  await page.evaluate(() => document.fonts.ready);

  // ---- layout checks ----
  const issues = await page.evaluate(({ W, H }) => {
    const out = window.__qa();
    const over = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    document.querySelectorAll('.page').forEach((pg, i) => {
      const P = pg.getBoundingClientRect();
      if (Math.round(P.width) !== W || Math.round(P.height) !== H) out.push(`page ${i + 1}: size ${P.width}x${P.height}`);
      const blocks = [...pg.querySelectorAll(':scope > .head, :scope > .body, :scope > .lower, :scope > .foot, :scope > .logo')];
      const rect = b => {   // real extent of a block, including absolutely placed children
        const r = b.getBoundingClientRect();
        let { left, top, right, bottom } = r;
        b.querySelectorAll('*').forEach(c => { const q = c.getBoundingClientRect(); if (q.width && q.height) { left = Math.min(left, q.left); top = Math.min(top, q.top); right = Math.max(right, q.right); bottom = Math.max(bottom, q.bottom); } });
        return { left, top, right, bottom, cls: b.className };
      };
      const R = blocks.map(rect);
      R.forEach(r => {
        if (r.left < P.left + 20 || r.right > P.right - 20 || r.top < P.top + 8 || r.bottom > P.bottom - 10)
          out.push(`page ${i + 1}: ${r.cls} near or past the page edge (${Math.round(r.left - P.left)},${Math.round(r.top - P.top)})-(${Math.round(r.right - P.left)},${Math.round(r.bottom - P.top)})`);
      });
      for (let a = 0; a < R.length; a++) for (let b = a + 1; b < R.length; b++) {
        const A = { ...R[a], bottom: R[a].bottom + 6 }, B = { ...R[b], bottom: R[b].bottom + 6 };
        if (over(A, B) && !(/logo/.test(R[a].cls) && /head/.test(R[b].cls)) && !(/head/.test(R[a].cls) && /logo/.test(R[b].cls)))
          out.push(`page ${i + 1}: ${R[a].cls} and ${R[b].cls} overlap or are closer than 6px`);
      }
      // the logo must not sit on the title text
      const logo = pg.querySelector('.logo').getBoundingClientRect();
      pg.querySelectorAll('.kicker, .title, .subtitle').forEach(t => {
        const rg = document.createRange(); rg.selectNodeContents(t);
        [...rg.getClientRects()].forEach(q => { if (over(q, logo)) out.push(`page ${i + 1}: ${t.className} text under the logo`); });
      });
    });
    // table cells: nothing clipped
    document.querySelectorAll('table.mx td, table.mx th').forEach(c => { if (c.scrollWidth > c.clientWidth + 1) out.push('table cell too wide: ' + c.textContent.slice(0, 40)); });
    return out;
  }, { W, H });

  // ---- text checks: no API names, no client name, no approval process, glossary casing ----
  const text = await page.evaluate(() => document.body.innerText + ' ' +
    [...document.querySelectorAll('svg text')].map(t => t.textContent).join(' '));
  const banned = [/demo_p/i, /__c\b/, /\bDana\b/, /\b(he|she|him|her|his|hers)\b/i,
    /\baudits?\b/,                                   // Audit is always capitalised
    /\bback[- ]office\b|\bBack office\b|\bback Office\b|\bBack-Office\b/];   // and so is Back Office
  banned.forEach(re => { const m = text.match(re); if (m) issues.push(`banned text ${re}: "${m[0]}"`); });
  const ad = (text.match(/area director/gi) || []).length;
  if (ad !== 0) issues.push(`"area director" appears ${ad} times (want 0)`);
  ['$1,350.00', '794600151213', '+1 / −1', '13 expected', 'simulated'].forEach(s => { if (!text.includes(s)) issues.push('missing ' + s); });

  // ---- PDF ----
  await page.pdf({ path: PDF, width: '11in', height: '8.5in', landscape: false, printBackground: true, preferCSSPageSize: true,
    margin: { top: 0, right: 0, bottom: 0, left: 0 } });
  const raw = fs.readFileSync(PDF, 'latin1');
  const count = (raw.match(/\/Type\s*\/Page(?![s\w])/g) || []).length;
  if (count !== PAGES) issues.push(`PDF has ${count} pages (want ${PAGES})`);

  // ---- previews: each page element at 2x, print media ----
  for (let i = 1; i <= PAGES; i++) {
    await page.locator('#p' + i).screenshot({ path: path.join(PREV, `page${i}.png`) });
  }
  await browser.close();

  console.log('PDF:', PDF, `(${count} pages, ${(fs.statSync(PDF).size / 1024).toFixed(0)} KB)`);
  console.log('Previews:', PREV);
  if (errors.length) console.log('Browser errors:\n  ' + errors.join('\n  '));
  if (issues.length) { console.log(`QA issues (${issues.length}):\n  ` + issues.join('\n  ')); process.exitCode = 1; }
  else console.log('QA: no issues');
})().catch(e => { console.error(e); process.exit(2); });
