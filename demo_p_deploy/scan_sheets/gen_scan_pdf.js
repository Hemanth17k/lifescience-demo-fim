#!/usr/bin/env node
/**
 * demo_p FIM demo: printable scan sheet ("<Rep> Inventory.pdf") with one GS1-128 barcode per stock line,
 * for testing the ESS / Audit scanner (lwc/demo_p_scanLib) with the Salesforce mobile app.
 *
 * Read-only: pulls data from the org with `sf data query --json`, changes nothing.
 * Sections: the rep's trunk(s), then each hospital consignment location of the rep (owned by the rep, or on the
 * hospital's account team), then a few test barcodes (unknown product, malformed, catalogue number, used-up stock).
 *
 * Barcode payload = what demo_p_scanLib.parseGs1 reads: FNC1, (01) GTIN-14 (Product2.demo_p_GTIN__c, 14 digits with a valid
 * GS1 check digit; a shorter GTIN is left-padded with zeros), (17) expiry YYMMDD, then exactly one variable-length AI last:
 * (10) lot, or (21) serial for serialized products, so no FNC1 separator is ever needed.
 * Before the PDF is written, every payload is encoded with bwip-js GS1 lint ON (check digit, dates, AI syntax) and checked
 * against the real demo_p_scanLib.js (resolveScan + matchStock). Any failure stops the script and writes nothing.
 *
 * Usage (needs pdfkit and bwip-js; install them outside the repo and point NODE_PATH at that node_modules):
 *   node gen_scan_pdf.js [--user 005...] [--org Demo] [--out "<file>.pdf"] [--date YYYY-MM-DD]
 */
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { execSync } = require('child_process');

let PDFDocument, bwipjs;
try {
    PDFDocument = require('pdfkit');
    bwipjs = require('bwip-js');
} catch (e) {
    console.error('Missing pdfkit / bwip-js. Install them in a folder outside the repo and set NODE_PATH, e.g.\n' +
        '  npm i --prefix "$TEMP/scan_pdf" pdfkit bwip-js\n  NODE_PATH="$TEMP/scan_pdf/node_modules" node gen_scan_pdf.js');
    process.exit(1);
}

// ---------- args ----------
const args = {};
for (let i = 2; i < process.argv.length; i++) {
    const a = process.argv[i];
    if (a.startsWith('--')) args[a.slice(2)] = process.argv[i + 1] && !process.argv[i + 1].startsWith('--') ? process.argv[++i] : true;
}
const USER_ID = args.user || '005ak00000qSYFJAA4'; // Tara Mendez
const ORG = args.org || 'Demo';
const TODAY = args.date || localToday();
if (!/^[a-zA-Z0-9]{15,18}$/.test(USER_ID)) fail('Bad --user id');
if (!/^\d{4}-\d{2}-\d{2}$/.test(TODAY)) fail('Bad --date, use YYYY-MM-DD');
const SOON_DAYS = 90;

function localToday() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function fail(msg) { console.error(msg); process.exit(1); }
function addDays(iso, n) {
    const d = new Date(iso + 'T00:00:00Z');
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
}

// ---------- org data (read-only) ----------
function query(soql) {
    let last;
    for (let attempt = 1; attempt <= 3; attempt++) { // sf exits non-zero on network blips: retry a couple of times
        let out;
        try {
            out = execSync(`sf data query --json -o ${ORG} -q "${soql.replace(/\s+/g, ' ')}"`,
                { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'] });
        } catch (e) {
            out = e.stdout || '';
        }
        try {
            const r = JSON.parse(out);
            if (r.status === 0) return r.result.records;
            last = r.message || out;
        } catch (e) {
            last = out || e.message;
        }
    }
    return fail(`Query failed (org "${ORG}"): ${String(last).slice(0, 300)}\n  ${soql.replace(/\s+/g, ' ').slice(0, 200)}...`);
}
const ids = (list) => list.map((x) => `'${x}'`).join(',');

const user = query(`SELECT Id, Name FROM User WHERE Id = '${USER_ID}'`)[0];
if (!user) fail('No user ' + USER_ID);

const trunks = query(`SELECT Id, Name FROM Location WHERE demo_p_Is_Demo__c = true AND LocationType = 'TRUNK'
                      AND demo_p_Rep__c = '${USER_ID}' ORDER BY Name`);
const consignSel = `SELECT Id, Name, demo_p_Account__c, demo_p_Account__r.Name FROM Location
                    WHERE demo_p_Is_Demo__c = true AND LocationType = 'CONSIGN'`;
const consignMap = new Map();
for (const l of query(`${consignSel} AND OwnerId = '${USER_ID}' ORDER BY Name`)) consignMap.set(l.Id, l);
for (const l of query(`${consignSel} AND demo_p_Account__c IN (SELECT AccountId FROM AccountTeamMember WHERE UserId = '${USER_ID}') ORDER BY Name`)) consignMap.set(l.Id, l);
const consigns = [...consignMap.values()].sort((a, b) => hospitalName(a).localeCompare(hospitalName(b)));
function hospitalName(l) { return l.demo_p_Account__r ? l.demo_p_Account__r.Name : l.Name.replace(/^Consignment - /, ''); }

const locIds = [...trunks, ...consigns].map((l) => l.Id);
if (!locIds.length) fail(`${user.Name} has no demo trunk or consignment location.`);

const STOCK_FIELDS = `Id, demo_p_Location__c, demo_p_Product__c, demo_p_Product__r.Name, demo_p_Product__r.demo_p_Catalog_Number__c,
    demo_p_Product__r.demo_p_GTIN__c, demo_p_Product__r.demo_p_Is_Serialized__c, demo_p_Lot_Number__c, demo_p_Serial_Number__c,
    demo_p_Expiration_Date__c, demo_p_Quantity__c, demo_p_Product_Item__c`;
const stock = query(`SELECT ${STOCK_FIELDS} FROM demo_p_Non_Serialized_Product__c WHERE demo_p_Location__c IN (${ids(locIds)})
    AND demo_p_Quantity__c > 0 AND demo_p_Product__r.RecordType.DeveloperName = 'demo_p_Device'
    ORDER BY demo_p_Product__r.Name, demo_p_Expiration_Date__c, demo_p_Lot_Number__c, demo_p_Serial_Number__c`);
// used-up trunk stock (qty 0): In TS Inventory for the ESS since 2026-12-13 (any quantity), not expected stock for an Audit
const usedUp = trunks.length ? query(`SELECT ${STOCK_FIELDS} FROM demo_p_Non_Serialized_Product__c WHERE demo_p_Location__c IN (${ids(trunks.map((t) => t.Id))})
    AND demo_p_Quantity__c <= 0 AND demo_p_Product__r.RecordType.DeveloperName = 'demo_p_Device' ORDER BY demo_p_Product__r.Name LIMIT 1`) : [];

// the ESS catalogue, built exactly like demo_p_EssController.getEssContext
const catalog = query(`SELECT Id, Product2Id, Product2.Name, Product2.demo_p_Catalog_Number__c, Product2.demo_p_GTIN__c, Product2.demo_p_Is_Serialized__c
    FROM PricebookEntry WHERE Pricebook2.IsStandard = true AND IsActive = true AND Product2.IsActive = true
    AND Product2.RecordType.DeveloperName = 'demo_p_Device' ORDER BY Product2.Name`).map((e) => ({
    productId: e.Product2Id, pricebookEntryId: e.Id, name: e.Product2.Name, catalogNumber: e.Product2.demo_p_Catalog_Number__c,
    gtin: e.Product2.demo_p_GTIN__c, serialized: e.Product2.demo_p_Is_Serialized__c === true
}));
const productItemIds = new Set(stock.length ? query(`SELECT Id FROM ProductItem WHERE Id IN (${ids([...new Set(stock.map((s) => s.demo_p_Product_Item__c).filter(Boolean))])})`).map((p) => p.Id) : []);

// ---------- barcode payloads ----------
const TEST_GTIN = '09520123999995'; // demo prefix 952, valid check digit, not a demo_p product
function gtin14(g) { const d = String(g || '').replace(/\D/g, ''); return d.padStart(14, '0'); }
function yymmdd(iso) { return iso ? iso.slice(2, 4) + iso.slice(5, 7) + iso.slice(8, 10) : null; }
function payloadFor(s) {
    const p = s.demo_p_Product__r;
    if (!p.demo_p_GTIN__c) return null;
    let hri = `(01)${gtin14(p.demo_p_GTIN__c)}`;
    if (s.demo_p_Expiration_Date__c) hri += `(17)${yymmdd(s.demo_p_Expiration_Date__c)}`;
    // exactly one variable-length AI, always last, so no GS separator is ever needed
    hri += s.demo_p_Serial_Number__c ? `(21)${s.demo_p_Serial_Number__c}` : `(10)${s.demo_p_Lot_Number__c}`;
    return hri;
}
const plainOf = (hri) => hri.replace(/[()]/g, ''); // what the phone returns for GS1-128 (FNC1 dropped)

function lineOf(s) {
    const exp = s.demo_p_Expiration_Date__c;
    return {
        row: s, productId: s.demo_p_Product__c, name: s.demo_p_Product__r.Name, catalogNumber: s.demo_p_Product__r.demo_p_Catalog_Number__c,
        gtin: s.demo_p_Product__r.demo_p_GTIN__c, serial: s.demo_p_Serial_Number__c, lot: s.demo_p_Lot_Number__c, expiry: exp, qty: s.demo_p_Quantity__c,
        expired: !!exp && exp < TODAY, soon: !!exp && exp >= TODAY && exp <= addDays(TODAY, SOON_DAYS),
        hri: payloadFor(s), symbology: 'gs1-128'
    };
}

const sections = [];
for (const t of trunks) {
    sections.push({ kind: 'trunk', title: `Trunk stock – ${user.Name}`, location: t, lines: stock.filter((s) => s.demo_p_Location__c === t.Id).map(lineOf),
        note: `Scan in the ESS > Add Products. Valid lines are added "From ${user.Name}" (In TS Inventory) and replenished to this trunk; nothing is taken from the trunk (2026-12-13). Expired lines: the ESS takes the expiry from the barcode but does not warn today; the Audit tally marks them (expired).` });
}
for (const c of consigns) {
    sections.push({ kind: 'consign', title: `Hospital consignment – ${hospitalName(c)}`, location: c, lines: stock.filter((s) => s.demo_p_Location__c === c.Id).map(lineOf),
        note: 'Hospital-owned stock: scan in an Audit of this location (matches the expected stock). In an ESS these are not in your trunk: added with the label "Not in TS Inventory", not replenished.' });
}
const tests = [
    { label: 'Unknown product (GTIN not in the catalogue)', hri: `(01)${TEST_GTIN}(17)281231(10)TESTLOT01`, symbology: 'gs1-128',
      expect: 'Not found: ESS adds an "Unknown product (unmatched barcode)" line (not listed on Replenishment); Audit counts an unknown row.', check: 'unknown' },
    { label: 'Malformed GS1 (truncated GTIN, plain Code 128 text)', hri: '(01)12345', symbology: 'code128',
      expect: 'Not found: treated like an unknown barcode (same as above).', check: 'unknown' }
];
const trunkStock = sections.length && sections[0].kind === 'trunk' ? sections[0].lines : [];
if (trunkStock.length) {
    tests.push({ label: `Catalogue number only (${trunkStock[0].catalogNumber})`, hri: trunkStock[0].catalogNumber, symbology: 'code128',
        expect: `Product found (${trunkStock[0].name}); no lot/serial in the code, so the app asks you to type it and tap Add.`, check: 'catalog', productId: trunkStock[0].productId });
}
if (usedUp.length) {
    const u = lineOf(usedUp[0]);
    tests.push({ label: `Used-up trunk stock (${u.name}, ${u.serial ? 'SN ' + u.serial : 'Lot ' + u.lot}, qty 0)`, hri: u.hri, symbology: 'gs1-128',
        expect: 'ESS: the lot / serial is in the trunk, so the line is In TS Inventory ("From <rep>") although none is left (any quantity counts since 2026-12-13). Audit: not expected stock (quantity 0), so it counts as extra.', check: 'nostock', productId: u.productId });
}

// ---------- validation against the real demo_p_scanLib.js ----------
const LIB = path.join(__dirname, '..', '..', 'force-app', 'demo_p', 'main', 'default', 'lwc', 'demo_p_scanLib', 'demo_p_scanLib.js');
const libSrc = fs.readFileSync(LIB, 'utf8').replace(/^import .*$/m, '').replace(/^export /gm, '') + '\n;({ parseGs1, resolveScan, matchStock, findStockInTrunks, gtinValid });';
const lib = vm.runInNewContext(libSrc, { window: {} });
const toEssRows = (rows) => rows.map((r) => ({ id: r.Id, productId: r.demo_p_Product__c, lotNumber: r.demo_p_Lot_Number__c, serialNumber: r.demo_p_Serial_Number__c,
    expirationDate: r.demo_p_Expiration_Date__c, quantity: r.demo_p_Quantity__c }));
const errors = [];
// every product GTIN on the sheet must be a real GTIN (14 digits after padding, correct GS1 check digit)
for (const c of catalog) {
    if (c.catalogNumber === 'UNKNOWN') continue;
    if (!c.gtin || !lib.gtinValid(gtin14(c.gtin))) errors.push(`${c.catalogNumber}: GTIN ${c.gtin} has a wrong GS1 check digit`);
}
// encode every symbol now, with bwip-js GS1 lint on (FNC1, AI syntax, (01) check digit, (17) date), before the PDF is opened
const encoded = new Map();
function encode(hri, sym) {
    const k = sym + '|' + hri;
    if (!encoded.has(k)) encoded.set(k, bwipjs.raw(sym, hri, {})[0]);
    return encoded.get(k);
}
function tryEncode(tag, hri, sym) {
    try { encode(hri, sym); } catch (e) { errors.push(`${tag}: bwip-js rejects ${hri}: ${String(e.message || e).split('\n')[0]}`); }
}
function scanAs(raw, rows) { // the same steps as demo_p_essAddProducts.addFromScan / demo_p_auditScan.addFromScan
    const r = lib.resolveScan(raw, catalog);
    if (r.unknown) return { unknown: true };
    let lot = r.lot, serial = r.serial;
    if (r.product.serialized && !serial && lot) { serial = lot; lot = null; }
    return { product: r.product, lot, serial, expiry: r.expiry, stock: lot || serial ? lib.matchStock(rows, r.product.productId, lot, serial) : null };
}
const rawForms = (hri, sym) => (sym === 'gs1-128' ? [plainOf(hri), ']C1' + plainOf(hri), hri, String.fromCharCode(29) + plainOf(hri)] : [hri]);
let checked = 0;
for (const sec of sections) {
    const rows = toEssRows(stock.filter((s) => s.demo_p_Location__c === sec.location.Id));
    for (const l of sec.lines) {
        const tag = `${sec.title} / ${l.catalogNumber} ${l.serial || l.lot}`;
        if (!l.hri) { errors.push(`${tag}: product has no GTIN`); continue; }
        tryEncode(tag, l.hri, l.symbology);
        if (!l.row.demo_p_Product_Item__c || !productItemIds.has(l.row.demo_p_Product_Item__c)) errors.push(`${tag}: no ProductItem behind this stock row`);
        for (const raw of rawForms(l.hri, l.symbology)) {
            const s = scanAs(raw, rows);
            checked++;
            if (s.unknown || s.product.productId !== l.productId) { errors.push(`${tag}: ${JSON.stringify(raw)} resolves to the wrong product`); continue; }
            if ((s.serial || null) !== (l.serial || null) || (s.lot || null) !== (l.lot || null)) errors.push(`${tag}: lot/serial mismatch`);
            if (s.expiry !== (l.expiry || null)) errors.push(`${tag}: expiry ${s.expiry} != ${l.expiry}`);
            if (!s.stock || s.stock.id !== l.row.Id) errors.push(`${tag}: matchStock did not return this stock row`);
        }
    }
}
const trunkRows = toEssRows(stock.filter((s) => trunks.length && s.demo_p_Location__c === trunks[0].Id));
for (const t of tests) {
    tryEncode(`Test "${t.label}"`, t.hri, t.symbology);
    for (const raw of rawForms(t.hri, t.symbology)) {
        const s = scanAs(raw, trunkRows);
        checked++;
        const ok = t.check === 'unknown' ? s.unknown
            : t.check === 'catalog' ? !s.unknown && s.product.productId === t.productId && !s.lot && !s.serial
            // used-up row: no Audit match (matchStock, quantity left only), but In TS for the ESS (findStockInTrunks, any quantity)
            : !s.unknown && s.product.productId === t.productId && !s.stock
              && !!lib.findStockInTrunks([{ ownerId: null, rows: toEssRows(usedUp) }], s.product.productId, s.lot, s.serial, null);
        if (!ok) errors.push(`Test "${t.label}": ${JSON.stringify(raw)} did not give the expected result (${t.check})`);
    }
}
if (errors.length) fail('Validation failed:\n  ' + errors.join('\n  '));
console.log(`Encoded ${encoded.size} symbols with bwip-js GS1 lint on; validated ${checked} scans against demo_p_scanLib.js: all lines resolve to their product and stock row.`);

// ---------- PDF ----------
const OUT = args.out || path.join(__dirname, `${user.Name} Inventory.pdf`);
const doc = new PDFDocument({ size: 'A4', margins: { top: 40, bottom: 50, left: 40, right: 40 }, bufferPages: true,
    info: { Title: `${user.Name} Inventory`, Author: 'demo_p FIM demo', Subject: 'Demo data – demo_p scan sheet' } });
doc.pipe(fs.createWriteStream(OUT));
const W = doc.page.width, L = 40, R = W - 40, CW = R - L;
const C = { ink: '#1b1f24', muted: '#6b7280', line: '#9aa1ab', band: '#f4f5f7', red: '#c0262d', redBg: '#fdecec', amber: '#a15c00', amberBg: '#fff4e0' };
const BOTTOM = () => doc.page.height - 50;
const ROW_H = 76, HEAD_H = 40, BC_W = 300, BC_H = 40;

function drawBarcode(hri, sym, x, y, maxW, h) {
    const enc = encode(hri, sym); // encoded (and GS1-linted) during validation
    const modules = enc.sbs.reduce((a, b) => a + b, 0) + 20; // + quiet zones
    const X = Math.min(maxW / modules, 1.6);
    let cx = x + maxW - modules * X + 10 * X; // right-aligned, 10-module quiet zone on both sides
    enc.sbs.forEach((w, i) => { if (i % 2 === 0) doc.rect(cx, y, w * X, h).fill('#000'); cx += w * X; });
    doc.font('Courier-Bold').fontSize(9.5).fillColor('#000').text(hri, x, y + h + 4, { width: maxW - 10 * X, align: 'right', lineBreak: false });
}
function label(t, x, y) { doc.font('Helvetica').fontSize(7).fillColor(C.muted).text(t.toUpperCase(), x, y, { lineBreak: false, characterSpacing: 0.3 }); }
function value(t, x, y, opt = {}) { doc.font(opt.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(opt.size || 10.5).fillColor(opt.color || C.ink).text(String(t), x, y, { lineBreak: false, width: opt.width }); }
function tag(t, x, y, fg, bg) {
    doc.font('Helvetica-Bold').fontSize(7.5);
    const w = doc.widthOfString(t) + 8;
    doc.roundedRect(x, y, w, 12, 2).fill(bg);
    doc.fillColor(fg).text(t, x + 4, y + 2.5, { lineBreak: false });
}

function pageHeader(title, location, cont) {
    let y = doc.page.margins.top;
    doc.font('Helvetica-Bold').fontSize(17).fillColor(C.ink).text(title + (cont ? ' (continued)' : ''), L, y, { lineBreak: false });
    y += 24;
    doc.font('Helvetica').fontSize(9).fillColor(C.muted)
        .text(`Location: ${location.Name}     Rep: ${user.Name}     Generated: ${TODAY}     Demo data – demo_p`, L, y, { lineBreak: false });
    return y + 18;
}
function sectionIntro(sec, y) {
    const n = sec.lines.length, ex = sec.lines.filter((l) => l.expired).length;
    doc.font('Helvetica').fontSize(8.5).fillColor(C.ink).text(sec.note, L, y, { width: CW });
    y = doc.y + 3;
    doc.font('Helvetica-Bold').fontSize(8.5).fillColor(C.muted).text(`${n} line${n === 1 ? '' : 's'}: ${n - ex} valid, ${ex} expired (expired = expiry before ${TODAY})`, L, y, { lineBreak: false });
    return y + 18;
}
function groupCards(lines) { // one card per product, like the sample
    const g = new Map();
    for (const l of lines) { if (!g.has(l.productId)) g.set(l.productId, []); g.get(l.productId).push(l); }
    return [...g.values()];
}
function drawCard(lines, y) {
    const h = HEAD_H + lines.length * ROW_H;
    const f = lines[0];
    doc.save();
    doc.roundedRect(L, y, CW, h, 6).clip();
    doc.rect(L, y, CW, HEAD_H).fill(C.band);
    lines.forEach((l, i) => { if (l.expired) doc.rect(L, y + HEAD_H + i * ROW_H, CW, ROW_H).fill(C.redBg); });
    doc.restore();
    doc.roundedRect(L, y, CW, h, 6).lineWidth(0.8).stroke(C.line);
    doc.moveTo(L, y + HEAD_H).lineTo(R, y + HEAD_H).lineWidth(0.8).stroke(C.line);
    label('Name', L + 12, y + 8); value(f.name, L + 12, y + 19, { bold: true, size: 11.5, width: 190 });
    label('Catalogue', L + 215, y + 8); value(f.catalogNumber, L + 215, y + 19, { bold: true, size: 11.5 });
    label('GTIN', L + 330, y + 8); value(f.gtin || '-', L + 330, y + 19, { size: 10 });
    label('Tracking', L + 430, y + 8); value(f.serial ? 'Serialized' : 'Lot', L + 430, y + 19, { size: 10 });
    lines.forEach((l, i) => {
        const ry = y + HEAD_H + i * ROW_H;
        if (i > 0) doc.moveTo(L, ry).lineTo(R, ry).lineWidth(0.4).stroke('#d5d9de');
        label(l.serial ? 'Serial' : 'Lot', L + 12, ry + 14); value(l.serial || l.lot, L + 12, ry + 25, { bold: true });
        label('Qty', L + 105, ry + 14); value(l.qty, L + 105, ry + 25, { bold: true });
        label('Expiry', L + 135, ry + 14); value(l.expiry || '-', L + 135, ry + 25, { color: l.expired ? C.red : C.ink, bold: l.expired });
        if (l.expired) tag('EXPIRED', L + 135, ry + 42, '#fff', C.red);
        else if (l.soon) tag(`EXPIRES SOON`, L + 135, ry + 42, C.amber, C.amberBg);
        drawBarcode(l.hri, l.symbology, R - BC_W - 10, ry + 10, BC_W, BC_H);
    });
    return y + h + 12;
}

let first = true;
for (const sec of sections) {
    if (!first) doc.addPage();
    let y = doc.page.margins.top;
    if (first) {
        doc.font('Helvetica-Bold').fontSize(20).fillColor(C.ink).text(`${user.Name} Inventory`, L, y, { lineBreak: false });
        doc.font('Helvetica').fontSize(9).fillColor(C.muted).text(`Scan sheet for the demo_p FIM demo · ${sections.length} location${sections.length === 1 ? '' : 's'} + test barcodes · ` +
            `GS1-128: (01) GTIN (17) expiry (10) lot | (21) serial`, L, y + 26, { lineBreak: false });
        doc.moveTo(L, y + 42).lineTo(R, y + 42).lineWidth(0.6).stroke(C.line);
        doc.y = y + 52;
        y = y + 54;
        doc.font('Helvetica-Bold').fontSize(15).fillColor(C.ink).text(sec.title, L, y, { lineBreak: false });
        doc.font('Helvetica').fontSize(9).fillColor(C.muted).text(`Location: ${sec.location.Name}     Rep: ${user.Name}     Generated: ${TODAY}     Demo data – demo_p`, L, y + 21, { lineBreak: false });
        y += 38;
    } else {
        y = pageHeader(sec.title, sec.location, false);
    }
    first = false;
    y = sectionIntro(sec, y);
    if (!sec.lines.length) { value('No stock with quantity > 0 at this location.', L, y, { color: C.muted }); continue; }
    for (const card of groupCards(sec.lines)) {
        const h = HEAD_H + card.length * ROW_H;
        if (y + h > BOTTOM()) { doc.addPage(); y = pageHeader(sec.title, sec.location, true); }
        y = drawCard(card, y);
    }
}

// test barcodes
doc.addPage();
let ty = doc.page.margins.top;
doc.font('Helvetica-Bold').fontSize(17).fillColor(C.ink).text('Test barcodes', L, ty, { lineBreak: false });
doc.font('Helvetica').fontSize(9).fillColor(C.muted).text(`Negative / edge cases for the scanner     Generated: ${TODAY}     Demo data – demo_p`, L, ty + 24, { lineBreak: false });
ty += 46;
for (const t of tests) {
    const h = 106;
    if (ty + h > BOTTOM()) { doc.addPage(); ty = doc.page.margins.top; }
    doc.roundedRect(L, ty, CW, h, 6).lineWidth(0.8).stroke(C.line);
    label('Test', L + 12, ty + 12);
    doc.font('Helvetica-Bold').fontSize(10.5).fillColor(C.ink).text(t.label, L + 12, ty + 23, { width: 190 });
    const ey = doc.y + 6;
    label('Expected', L + 12, ey);
    doc.font('Helvetica').fontSize(8.5).fillColor(C.ink).text(t.expect, L + 12, ey + 10, { width: 190 });
    drawBarcode(t.hri, t.symbology, R - BC_W - 10, ty + 16, BC_W, BC_H);
    ty += h + 12;
}

const range = doc.bufferedPageRange();
for (let i = 0; i < range.count; i++) {
    doc.switchToPage(range.start + i);
    const fy = doc.page.height - 32;
    doc.page.margins.bottom = 0;
    doc.font('Helvetica').fontSize(7.5).fillColor(C.muted)
        .text(`${user.Name} Inventory · Demo data – demo_p (not real stock) · Generated ${TODAY}`, L, fy, { lineBreak: false })
        .text(`Page ${i + 1} of ${range.count}`, R - 80, fy, { width: 80, align: 'right', lineBreak: false });
}
doc.end();

const total = sections.reduce((a, s) => a + s.lines.length, 0);
for (const s of sections) console.log(`  ${s.title}: ${s.lines.length} lines (${s.lines.filter((l) => !l.expired).length} valid, ${s.lines.filter((l) => l.expired).length} expired)`);
console.log(`  Test barcodes: ${tests.length}`);
console.log(`Wrote ${OUT} (${total} stock lines)`);
