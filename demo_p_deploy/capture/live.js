#!/usr/bin/env node
'use strict';
// Live desktop driver for a scripted demo run: one browser session (admin frontdoor, optional Login-As), driven
// step by step over a localhost HTTP API, so an operator can click real actions (Back Office, Ship, Create Audit...)
// and take shots between steps. Unlike desktop.js this one DOES click actions: use it only for an approved demo run.
//
//   node live.js [--as jordan|admin|"Full Name"] [--port 7788] [--scale 1]
//   curl "localhost:7788/goto?url=/lightning/r/Visit/<id>/view"
//   curl "localhost:7788/shot?name=D03_ess_record[&full=1]"
//   curl "localhost:7788/click?text=Back Office"  |  click?role=button&name=Ship  |  click?css=...  [&nth=0]
//   curl "localhost:7788/fill?label=Tracking Number&value=794600151213"  |  fill?css=...&value=...
//   curl "localhost:7788/text"   (visible text of the page, for checking)
//   curl "localhost:7788/as?user=jordan"   (ends the current Login-As and starts another)
//   curl "localhost:7788/quit"   (logs out of Login-As and closes)
// Session ids and tokens are never printed.
const http = require('http');
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const { chromium } = require('playwright-core');
const { cfg, outPath, safeName } = require('./common');

const ALIASES = { jordan: 'Jordan Price', dana: 'Dana Adler', tara: 'Tara Mendez' };
const BANNER_CSS = [
  '.oneSystemMessage, .system-message, .slds-notify_alert.system-message, div[class*="SystemMessage"] { display: none !important; }',
  '.forceDockingPanel:has(.forceFeatureDiscoveryDockedContent), .forceFeatureDiscoveryDockedContent { display: none !important; }',
].join('\n');
const secrets = [];
const redact = (s) => {
  s = String(s == null ? '' : s);
  for (const x of secrets) if (x && x.length > 8) s = s.split(x).join('[REDACTED]');
  return s.replace(/([?&](sid|otp|token|oauth_token|access_token|frontdoor|session|startURL)[^=]*=)[^&#\s"']+/gi, '$1[REDACTED]').replace(/00D[a-zA-Z0-9]{12,15}![A-Za-z0-9._\-]{20,}/g, '[REDACTED_SID]');
};
const log = (...m) => console.log(redact(m.join(' ')));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function bestEffort(p, ms) { try { await Promise.race([p, sleep(ms).then(() => { throw new Error('timeout'); })]); return true; } catch { return false; } }
function sfJson(args) {
  const raw = execSync(`sf ${args} --json`, { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8', timeout: 180000 });
  return JSON.parse(raw.slice(raw.indexOf('{')));
}
const soql = (q) => sfJson(`data query -o ${cfg.sfOrg} -q "${q.replace(/"/g, '\\"')}"`).result.records;

async function settle(page, extraMs = 800) {
  await bestEffort(page.waitForLoadState('networkidle', { timeout: 12000 }), 13000);
  page.setDefaultTimeout(15000);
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
  await sleep(extraMs);
}
async function currentUser(page) {
  for (let i = 0; i < 45; i++) {
    const uid = await page.evaluate(() => { try { return $A.get('$SObjectType.CurrentUser.Id'); } catch (e) { return null; } }).catch(() => null);
    if (uid) return uid;
    await sleep(1000);
  }
  return null;
}
function loc(page, q) {
  let l;
  if (q.css) l = page.locator(q.css);
  else if (q.role) l = page.getByRole(q.role, { name: q.name, exact: q.exact !== '0' });
  else if (q.label) l = page.getByLabel(q.label, { exact: q.exact === '1' });
  else if (q.text) l = page.getByText(q.text, { exact: q.exact !== '0' });
  else throw new Error('need css, role+name, label or text');
  l = l.filter({ visible: true });
  return q.nth !== undefined ? l.nth(+q.nth) : l.first();
}

(async () => {
  const args = process.argv.slice(2);
  const opt = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
  const port = +opt('port', 7788);
  const scale = +opt('scale', 1);
  const appId = soql("SELECT DurableId FROM AppDefinition WHERE DeveloperName = 'demo_p_Field_Inventory'")[0].DurableId;
  const orgId = soql('SELECT Id FROM Organization')[0].Id;
  const fd = sfJson(`org open -o ${cfg.sfOrg} --url-only`).result.url;
  try { const u = new URL(fd); for (const [, v] of u.searchParams) if (v && v.length > 15) secrets.push(v, encodeURIComponent(v)); } catch { /* ignore */ }
  secrets.push(fd);
  const myDomain = new URL(fd).origin;
  const lightning = myDomain.replace('.my.salesforce.com', '.lightning.force.com');
  const toUrl = (u) => (/^https?:/i.test(u) ? u : /^\/lightning\//.test(u) && !/^\/lightning\/(app|setup|cmp)\//.test(u) ? `${lightning}/lightning/app/${appId}/${u.replace(/^\/lightning\//, '')}` : lightning + u);

  const browser = await chromium.launch({ headless: true, channel: 'chrome' }).catch(() => chromium.launch({ headless: true, channel: 'msedge' }));
  const ctx = await browser.newContext({ viewport: { width: 1920, height: 1080 }, deviceScaleFactor: scale });
  const page = await ctx.newPage();
  await page.goto(fd, { waitUntil: 'domcontentloaded', timeout: 90000 });
  await bestEffort(page.waitForLoadState('networkidle', { timeout: 30000 }), 31000);
  const adminId = await currentUser(page);
  if (!adminId) throw new Error('admin login failed');
  let who = 'admin';
  let su = false;

  async function loginAs(name) {
    if (su) { await page.goto(`${myDomain}/secur/logout.jsp`, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {}); su = false; await page.goto(fd, { waitUntil: 'domcontentloaded', timeout: 90000 }); await currentUser(page); }
    if (!name || name === 'admin') { who = 'admin'; return; }
    const full = ALIASES[name.toLowerCase()] || name;
    const u = soql(`SELECT Id, Name FROM User WHERE Name = '${full.replace(/'/g, "\\'")}' AND IsActive = true`);
    if (u.length !== 1) throw new Error('user not found: ' + full);
    const home = encodeURIComponent(`/lightning/app/${appId}`);
    su = true;
    await page.goto(`${myDomain}/servlet/servlet.su?oid=${orgId}&suorgadminid=${u[0].Id}&retURL=${home}&targetURL=${home}`, { waitUntil: 'domcontentloaded', timeout: 90000 }).catch(() => {});
    await bestEffort(page.waitForLoadState('networkidle', { timeout: 30000 }), 31000);
    const uid = await currentUser(page);
    if (!uid || uid.slice(0, 15) !== u[0].Id.slice(0, 15)) throw new Error('identity check failed for ' + full);
    who = u[0].Name;
  }
  await loginAs(opt('as', 'jordan'));
  log(`ready as ${who} on port ${port}`);

  const css = async () => page.addStyleTag({ content: BANNER_CSS }).catch(() => {});
  const handlers = {
    goto: async (q) => { await page.goto(toUrl(q.url), { waitUntil: 'domcontentloaded', timeout: 90000 }); await css(); await settle(page, +(q.wait || 1000)); return 'at ' + redact(page.url()); },
    shot: async (q) => { await css(); await settle(page, +(q.wait || 800)); const f = outPath('desktop', safeName(q.name) + '.png'); await page.screenshot({ path: f, fullPage: q.full === '1' }); return 'saved ' + f; },
    click: async (q) => { const l = loc(page, q); await l.click({ timeout: 15000 }); await settle(page, +(q.wait || 800)); return 'clicked'; },
    fill: async (q) => { const l = loc(page, q); await l.fill(q.value, { timeout: 15000 }); return 'filled'; },
    press: async (q) => { await page.keyboard.press(q.key); await settle(page, 500); return 'pressed ' + q.key; },
    select: async (q) => { const l = loc(page, q); await l.selectOption(q.value, { timeout: 15000 }); return 'selected'; },
    scroll: async (q) => { if (q.css || q.text || q.role || q.label) await loc(page, q).scrollIntoViewIfNeeded({ timeout: 10000 }); else await page.mouse.wheel(0, +(q.dy || 600)); await settle(page, 500); return 'scrolled'; },
    text: async () => (await page.evaluate(() => document.body.innerText)).slice(0, 20000),
    boxes: async (q) => { const bb = await loc(page, q).boundingBox({ timeout: 8000 }); return JSON.stringify(bb); },
    as: async (q) => { await loginAs(q.user); return 'now ' + who; },
    whoami: async () => who,
    quit: async () => { if (su) await page.goto(`${myDomain}/secur/logout.jsp`, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch(() => {}); await browser.close(); setTimeout(() => process.exit(0), 200); return 'bye'; },
  };
  let busy = Promise.resolve();
  http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const q = Object.fromEntries(u.searchParams);
    const h = handlers[u.pathname.slice(1)];
    busy = busy.then(async () => {
      let out;
      try { out = h ? await Promise.race([h(q), sleep(+(q.timeout || 90) * 1000).then(() => { throw new Error('command timed out'); })]) : 'unknown command'; } catch (e) { out = 'ERROR ' + redact(e.message).split('\n')[0]; await page.screenshot({ path: outPath('desktop', '_last_error.png') }).catch(() => {}); }
      log(`${u.pathname} ${redact(JSON.stringify(q))} -> ${String(out).slice(0, 120).replace(/\n/g, ' ')}`);
      res.end(redact(String(out)) + '\n');
    });
  }).listen(port, '127.0.0.1');
})().catch((e) => { console.error(redact(e.message)); process.exit(1); });
