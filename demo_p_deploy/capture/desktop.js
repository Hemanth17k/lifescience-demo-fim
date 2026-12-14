#!/usr/bin/env node
'use strict';
// Desktop (Lightning) screenshots with Playwright: admin frontdoor login (sf CLI), optional Login-As, Field Inventory app.
// Read-only: it only navigates; clicks are limited to navigation (tabs/links) and action-like labels are refused.
//
//   node desktop.js shot --url <lightning path|URL> --name <name> [--as admin|jordan|dana|tara|"Full Name"]
//                        [--scale 1|2] [--wait-text "<text>"] [--box "<label>=css:<selector>"] [--box "<label>=text:<text>"]
//                        [--box "<label>=role:<role>:<name>"] [--clip "css:<selector>"] [--full] [--debug-boxes]
//                        [--keep-banner] [--headed] [--inspect "<text>"]  (--inspect logs the element chain around <text>)
//   node desktop.js plan <plan.json>      several shots in one login session (format below)
//
// URL: a path like /lightning/o/Visit/list?filterName=All_ESS is opened inside the Field Inventory app
//      (/lightning/app/<appId>/o/Visit/list?...). Full https URLs and /lightning/setup/... are opened as given.
// Output: out/desktop/<name>.png (1920x1080 viewport; --scale 2 gives a 3840x2160 PNG) and <name>.boxes.json with
//         each box in CSS px ("css") and in PNG px ("px" = css x scale). --debug-boxes also writes <name>_boxes.png.
// Plan file:
//   { "as": "jordan", "scale": 2, "shots": [
//       { "name": "D10_ess_list", "url": "/lightning/o/Visit/list?filterName=All_ESS", "waitText": "All ESS",
//         "steps": [ { "click": { "text": "Related" } }, { "waitText": "Lines" }, { "sleep": 1 } ],
//         "boxes": [ { "label": "list", "css": ".forceListViewManager" }, { "label": "new", "role": "button", "name": "New" } ],
//         "clip": { "css": "records-record-layout-section" }, "full": false } ] }
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const { chromium } = require('playwright-core');
const { cfg, outPath, safeName, usageOf } = require('./common');

const APP_DEV_NAME = process.env.SF_APP || 'demo_p_Field_Inventory';
const ALIASES = { jordan: 'Jordan Price', dana: 'Dana Adler', tara: 'Tara Mendez' };
// Hidden by default (CSS only, nothing is dismissed or saved) so deck shots look like the user's own session:
// the Login-As banner / system messages, and in-app feature prompts such as "Go Mobile - Take This Page Anywhere"
// (a docked panel holding .forceFeatureDiscoveryDockedContent; other docked/utility panels are left alone).
const BANNER_CSS = [
  '.oneSystemMessage, .system-message, .slds-notify_alert.system-message, div[class*="SystemMessage"] { display: none !important; }',
  '.forceDockingPanel:has(.forceFeatureDiscoveryDockedContent), .forceFeatureDiscoveryDockedContent { display: none !important; }',
].join('\n');
// Labels that look like actions which change data: never clicked by a plan step.
const DENY = /\b(save|submit|create|new|delete|remove|approve|reject|recall|edit|clone|send|confirm|finish|add|discard|ship|deliver|sign|upload|import|assign|change owner|mark|complete|close|cancel|log a call|post|share|follow|run|replenish|request|generate)\b/i;

// ---------- secrets / logging ----------
const secrets = [];
const redact = (s) => {
  s = String(s == null ? '' : s);
  for (const x of secrets) if (x && x.length > 8) s = s.split(x).join('[REDACTED]');
  return s.replace(/([?&](sid|otp|token|oauth_token|access_token|frontdoor|session|startURL)[^=]*=)[^&#\s"']+/gi, '$1[REDACTED]').replace(/00D[a-zA-Z0-9]{12,15}![A-Za-z0-9._\-]{20,}/g, '[REDACTED_SID]');
};
const LOG = [];
const log = (...m) => { const s = redact(m.join(' ')); LOG.push(s); console.log(s); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function bestEffort(p, ms) { try { await Promise.race([p, sleep(ms).then(() => { throw new Error('timeout'); })]); return true; } catch { return false; } }

// ---------- sf CLI lookups (no tokens printed) ----------
function sfJson(args) {
  const raw = execSync(`sf ${args} --json`, { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', timeout: 180000 });
  return JSON.parse(raw.slice(raw.indexOf('{')));
}
const soql = (q) => sfJson(`data query -o ${cfg.sfOrg} -q "${q.replace(/"/g, '\\"')}"`).result.records;
// Non-secret Ids (app, org, users) are cached in out/desktop/.ids.json to skip slow CLI calls. Delete it to refresh.
const CACHE = path.join(cfg.outDir, 'desktop', '.ids.json');
function cached(key, fn) {
  let c = {};
  try { c = JSON.parse(fs.readFileSync(CACHE, 'utf8')); } catch { /* none yet */ }
  const k = cfg.sfOrg + '|' + key;
  if (c[k] !== undefined) return c[k];
  const v = fn();
  if (v !== undefined && v !== null) { c[k] = v; fs.mkdirSync(path.dirname(CACHE), { recursive: true }); fs.writeFileSync(CACHE, JSON.stringify(c, null, 2)); }
  return v;
}
function frontdoor() {
  const url = sfJson(`org open -o ${cfg.sfOrg} --url-only`).result.url;
  try { const u = new URL(url); for (const [, v] of u.searchParams) if (v && v.length > 15) secrets.push(v, encodeURIComponent(v)); } catch { /* ignore */ }
  secrets.push(url);
  return url;
}

// ---------- page helpers ----------
// Waits until Lightning has settled: network quiet-ish, no visible spinners/placeholders, then a short DOM-quiet window.
async function settle(page, extraMs = 800) {
  await bestEffort(page.waitForLoadState('networkidle', { timeout: 12000 }), 13000);
  const t0 = Date.now();
  let clean = 0;
  while (Date.now() - t0 < 30000 && clean < 3) {
    const busy = await page.evaluate(() => {
      const sel = 'lightning-spinner, .slds-spinner_container, .slds-spinner, .forceListViewPlaceholder, .stencil, force-placeholder2, .slds-is-loading, .loadingIndicator, .slds-skeleton';
      const seen = new Set();
      const walk = (root, out) => { for (const e of root.querySelectorAll(sel)) out.push(e); for (const e of root.querySelectorAll('*')) if (e.shadowRoot && !seen.has(e)) { seen.add(e); walk(e.shadowRoot, out); } return out; };
      return walk(document, []).filter((e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && cs.opacity !== '0'; }).length;
    }).catch(() => 1);
    clean = busy ? 0 : clean + 1;
    await sleep(350);
  }
  await page.evaluate(() => new Promise((resolve) => {
    let last = Date.now();
    const mo = new MutationObserver(() => { last = Date.now(); });
    mo.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    const t0 = Date.now();
    const tick = () => { if (Date.now() - last > 700 || Date.now() - t0 > 8000) { mo.disconnect(); resolve(); } else setTimeout(tick, 100); };
    tick();
  })).catch(() => {});
  await sleep(extraMs);
}

function locatorFor(page, spec) {
  let loc;
  if (spec.css) loc = page.locator(spec.css);
  else if (spec.text) loc = page.getByText(spec.text, { exact: spec.exact !== false });
  else if (spec.role) loc = page.getByRole(spec.role, { name: spec.name, exact: spec.exact !== false });
  else throw new Error('box/clip/click needs css, text or role: ' + JSON.stringify(spec));
  loc = loc.filter({ visible: true }); // Lightning keeps hidden copies of many elements
  return spec.nth !== undefined ? loc.nth(spec.nth) : loc.first();
}

// "label=css:.x" | "label=text:Hello" | "label=role:button:New"
function parseBoxArg(s) {
  const m = s.match(/^([^=]+)=(css|text|role):(.+)$/);
  if (!m) throw new Error(`bad --box "${s}"`);
  if (m[2] === 'role') { const [role, ...name] = m[3].split(':'); return { label: m[1], role, name: name.join(':') }; }
  return { label: m[1], [m[2]]: m[3] };
}

async function measure(page, boxes, scale) {
  const out = [];
  for (const b of boxes || []) {
    const rec = { label: b.label || b.css || b.text || b.name, query: { ...b, label: undefined }, found: false };
    try {
      const bb = await locatorFor(page, b).boundingBox({ timeout: 5000 });
      if (bb) {
        rec.found = true;
        rec.css = { x: Math.round(bb.x), y: Math.round(bb.y), w: Math.round(bb.width), h: Math.round(bb.height) };
        rec.px = { x: Math.round(bb.x * scale), y: Math.round(bb.y * scale), w: Math.round(bb.width * scale), h: Math.round(bb.height * scale) };
      }
    } catch (e) { rec.error = redact(e.message).split('\n')[0]; }
    out.push(rec);
  }
  return out;
}

async function drawBoxes(page, boxes) {
  await page.evaluate((bs) => {
    for (const b of bs) {
      if (!b.css) continue;
      const d = document.createElement('div');
      d.className = '__capbox';
      Object.assign(d.style, { position: 'fixed', left: b.css.x - 3 + 'px', top: b.css.y - 3 + 'px', width: b.css.w + 6 + 'px', height: b.css.h + 6 + 'px', outline: '3px solid #e8112d', borderRadius: '4px', zIndex: 2147483647, pointerEvents: 'none' });
      const t = document.createElement('span');
      t.textContent = b.label;
      Object.assign(t.style, { position: 'absolute', left: '0', top: '-22px', background: '#e8112d', color: '#fff', font: '12px/18px sans-serif', padding: '0 4px' });
      d.appendChild(t);
      document.body.appendChild(d);
    }
  }, boxes);
}

async function guardedClick(page, spec) {
  const loc = locatorFor(page, spec);
  const label = ((await loc.innerText({ timeout: 10000 }).catch(() => '')) || (await loc.getAttribute('title').catch(() => '')) || (await loc.getAttribute('aria-label').catch(() => '')) || '').trim();
  const type = await loc.getAttribute('type').catch(() => null);
  if (DENY.test(label) || DENY.test(spec.text || spec.name || '') || type === 'submit') throw new Error(`refusing to click "${label || spec.text || spec.name}" (looks like an action; desktop.js is read-only)`);
  await loc.click({ timeout: 10000 });
  log(`clicked "${label.slice(0, 60)}"`);
}

// ---------- main flow ----------
async function session(plan) {
  const who = String(plan.as || 'admin');
  const scale = +(plan.scale || 1);
  const shots = plan.shots || [];
  if (!shots.length) throw new Error('no shots');
  const appId = cached('app:' + APP_DEV_NAME, () => (soql(`SELECT DurableId FROM AppDefinition WHERE DeveloperName = '${APP_DEV_NAME}'`)[0] || {}).DurableId);
  if (!appId) throw new Error(`app ${APP_DEV_NAME} not found`);
  let target = null;
  if (who.toLowerCase() !== 'admin') {
    const name = ALIASES[who.toLowerCase()] || who;
    target = cached('user:' + name, () => {
      const rows = soql(`SELECT Id, Name FROM User WHERE (Name = '${name.replace(/'/g, "\\'")}' OR Username = '${name.replace(/'/g, "\\'")}') AND IsActive = true`);
      if (rows.length !== 1) throw new Error(`user "${name}" not found (or not unique)`);
      return { Id: rows[0].Id, Name: rows[0].Name };
    });
  }
  const orgId = cached('org', () => soql('SELECT Id FROM Organization')[0].Id);
  const fd = frontdoor();
  const myDomain = new URL(fd).origin;
  const lightning = myDomain.replace('.my.salesforce.com', '.lightning.force.com');
  const toUrl = (u) => {
    if (/^https?:/i.test(u)) return u;
    if (/^\/lightning\//.test(u) && !/^\/lightning\/(app|setup|cmp)\//.test(u)) return `${lightning}/lightning/app/${appId}/${u.replace(/^\/lightning\//, '')}`;
    return lightning + u;
  };

  let browser, page, suStarted = false, failed = 0;
  const results = [];
  try {
    const launch = { headless: !plan.headed };
    browser = await chromium.launch({ ...launch, channel: 'chrome' }).catch(() => chromium.launch({ ...launch, channel: 'msedge' }));
    const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: scale });
    page = await ctx.newPage();
    await page.goto(fd, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await bestEffort(page.waitForLoadState('networkidle', { timeout: 30000 }), 31000);
    const adminId = await currentUser(page);
    if (!adminId) throw new Error('admin login failed (no CurrentUser)');
    const firstPath = new URL(toUrl(shots[0].url)).pathname + new URL(toUrl(shots[0].url)).search;
    if (target) {
      const enc = encodeURIComponent(firstPath);
      suStarted = true;
      await page.goto(`${myDomain}/servlet/servlet.su?oid=${orgId}&suorgadminid=${target.Id}&retURL=${enc}&targetURL=${enc}`, { waitUntil: 'domcontentloaded', timeout: 90000 }).catch(() => {});
      await bestEffort(page.waitForLoadState('networkidle', { timeout: 30000 }), 31000);
    }
    let checked = false;
    for (const s of shots) {
      const name = safeName(s.name || 'desktop_' + Date.now());
      const rec = { name, url: s.url, as: target ? target.Name : 'admin' };
      try {
        await page.goto(toUrl(s.url), { waitUntil: 'domcontentloaded', timeout: 90000 });
        if (!checked) { // identity check before the first screenshot
          const uid = await currentUser(page);
          const want = target ? target.Id.slice(0, 15) : adminId.slice(0, 15);
          if (!uid || uid.slice(0, 15) !== want) throw new Error(`identity check failed: CurrentUser.Id=${uid}, expected ${want}`);
          log(`signed in as ${rec.as} (CurrentUser.Id ${uid}; identity check passed)`);
          checked = true;
        }
        if (!plan.keepBanner && !s.keepBanner) await page.addStyleTag({ content: BANNER_CSS }).catch(() => {});
        await settle(page);
        for (const st of s.steps || []) {
          if (st.click) { await guardedClick(page, st.click); await settle(page, 500); }
          else if (st.waitText) await page.getByText(st.waitText, { exact: false }).filter({ visible: true }).first().waitFor({ timeout: (st.timeout || 30) * 1000 });
          else if (st.sleep) await sleep(st.sleep * 1000);
          else if (st.scrollTo) await locatorFor(page, st.scrollTo).scrollIntoViewIfNeeded({ timeout: 10000 });
          else throw new Error('unknown step ' + JSON.stringify(st));
        }
        if (s.waitText) await page.getByText(s.waitText, { exact: false }).filter({ visible: true }).first().waitFor({ timeout: 45000 });
        if (!plan.keepBanner && !s.keepBanner) await page.addStyleTag({ content: BANNER_CSS }).catch(() => {});
        await settle(page, s.extraMs || 1000);
        const png = outPath('desktop', name + '.png');
        let clip;
        if (s.clip) {
          const bb = await locatorFor(page, s.clip).boundingBox({ timeout: 10000 });
          const pad = s.clip.pad !== undefined ? s.clip.pad : 8;
          if (bb) clip = { x: Math.max(0, bb.x - pad), y: Math.max(0, bb.y - pad), width: Math.min(1920, bb.width + pad * 2), height: bb.height + pad * 2 };
        }
        if (s.inspect) await inspect(page, s.inspect);
        await page.screenshot({ path: png, fullPage: !!s.full && !clip, clip });
        rec.png = png;
        rec.boxes = await measure(page, s.boxes, scale);
        if (clip) for (const b of rec.boxes) if (b.css) { b.css.x -= Math.round(clip.x); b.css.y -= Math.round(clip.y); b.px = { x: Math.round(b.css.x * scale), y: Math.round(b.css.y * scale), w: b.px.w, h: b.px.h }; }
        const meta = { name, png, url: redact(page.url()), as: rec.as, viewport: { width: 1920, height: 1080 }, scale, clip: clip || null, boxes: rec.boxes, taken: new Date().toISOString() };
        fs.writeFileSync(outPath('desktop', name + '.boxes.json'), redact(JSON.stringify(meta, null, 2)));
        if ((s.debugBoxes || plan.debugBoxes) && rec.boxes.some((b) => b.css)) {
          await drawBoxes(page, rec.boxes.map((b) => (clip && b.css ? { ...b, css: { ...b.css, x: b.css.x + clip.x, y: b.css.y + clip.y } } : b)));
          await page.screenshot({ path: outPath('desktop', name + '_boxes.png'), clip });
          await page.evaluate(() => document.querySelectorAll('.__capbox').forEach((e) => e.remove()));
        }
        log(`saved ${png}${rec.boxes.length ? `; boxes: ${rec.boxes.map((b) => `${b.label}${b.found ? ` [${b.css.x},${b.css.y} ${b.css.w}x${b.css.h}]` : ' (not found)'}`).join(', ')}` : ''}`);
      } catch (e) {
        failed++;
        rec.error = redact(e.message).split('\n')[0];
        log(`ERROR in shot ${name}: ${rec.error}`);
        await page.screenshot({ path: outPath('desktop', name + '_ERROR.png') }).catch(() => {});
        if (/identity check/.test(e.message)) throw e;
      }
      results.push(rec);
    }
  } finally {
    if (suStarted && page) { await page.goto(`${myDomain}/secur/logout.jsp`, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {}); log('Login-As session ended (logged out)'); }
    if (browser) await browser.close().catch(() => {});
  }
  return { results, failed };
}

// Prints the tag/class chain and box of the first visible element containing <text>: helps write box/clip selectors.
async function inspect(page, text) {
  const loc = page.getByText(text, { exact: false }).filter({ visible: true }).first();
  const info = await loc.evaluate((el) => {
    const chain = [];
    for (let e = el, i = 0; e && i < 14; i++) {
      const r = e.getBoundingClientRect ? e.getBoundingClientRect() : { x: 0, y: 0, width: 0, height: 0 };
      const cls = e.classList && e.classList.length ? '.' + [...e.classList].slice(0, 4).join('.') : '';
      chain.push(`${e.tagName ? e.tagName.toLowerCase() : '#root'}${e.id ? '#' + e.id : ''}${cls} [${Math.round(r.x)},${Math.round(r.y)} ${Math.round(r.width)}x${Math.round(r.height)}]`);
      e = e.parentElement || (e.getRootNode && e.getRootNode().host) || null;
    }
    return chain;
  }, null, { timeout: 10000 }).catch((e) => ['(not found: ' + e.message.split('\n')[0] + ')']);
  log(`inspect "${text}":\n  ${info.join('\n  ')}`);
}

async function currentUser(page) {
  for (let i = 0; i < 45; i++) {
    const uid = await page.evaluate(() => { try { return $A.get('$SObjectType.CurrentUser.Id'); } catch (e) { return null; } }).catch(() => null);
    if (uid) return uid;
    await sleep(1000);
  }
  return null;
}

// ---------- CLI ----------
function parseArgs(argv) {
  const o = { boxes: [] };
  const pos = [];
  for (let i = 0; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--box') o.boxes.push(parseBoxArg(argv[++i]));
    else if (k === '--clip') { const m = argv[++i].match(/^(css|text):(.+)$/); if (!m) throw new Error('--clip css:<selector> | text:<text>'); o.clip = { [m[1]]: m[2] }; }
    else if (['--full', '--debug-boxes', '--keep-banner', '--headed'].includes(k)) o[k.slice(2).replace(/-(\w)/g, (_, c) => c.toUpperCase())] = true;
    else if (k.startsWith('--')) o[k.slice(2).replace(/-(\w)/g, (_, c) => c.toUpperCase())] = argv[++i];
    else pos.push(k);
  }
  return { pos, o };
}

(async () => {
  const { pos, o } = parseArgs(process.argv.slice(2));
  let plan, logName;
  if (pos[0] === 'shot' && o.url && o.name) {
    plan = { as: o.as || 'admin', scale: o.scale || 1, headed: o.headed, keepBanner: o.keepBanner, shots: [{ name: o.name, url: o.url, waitText: o.waitText, boxes: o.boxes, clip: o.clip, full: o.full, debugBoxes: o.debugBoxes, inspect: o.inspect }] };
    logName = safeName(o.name);
  } else if (pos[0] === 'plan' && pos[1]) {
    plan = JSON.parse(fs.readFileSync(pos[1], 'utf8'));
    if (o.as) plan.as = o.as;
    if (o.scale) plan.scale = o.scale;
    if (o.headed) plan.headed = true;
    if (o.debugBoxes) plan.debugBoxes = true;
    logName = safeName(path.basename(pos[1]).replace(/\.json$/i, ''));
  } else {
    console.log(usageOf(__filename));
    process.exit(2);
  }
  let exit = 0;
  try {
    const { failed } = await session(plan);
    if (failed) exit = 1;
  } catch (e) {
    exit = 1;
    log('ERROR: ' + redact(e.message).split('\n')[0]);
  } finally {
    fs.writeFileSync(outPath('desktop', logName + '.log'), redact(LOG.join('\n')) + '\n');
    process.exit(exit);
  }
})();
