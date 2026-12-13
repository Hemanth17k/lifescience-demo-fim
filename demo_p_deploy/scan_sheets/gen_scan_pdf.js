#!/usr/bin/env node
/**
 * demo_p FIM demo: printable scan sheet ("<Rep> Inventory.pdf") with, per stock line, a GS1-128 barcode and a
 * GS1 DataMatrix holding the same element string, for testing the ESS / Audit scanner (lwc/demo_p_scanLib) with the
 * Salesforce mobile app.
 *
 * Read-only: pulls data from the org with `sf data query --json`, changes nothing.
 * Sections: the rep's trunk(s), then each hospital consignment location of the rep (owned by the rep, or on the
 * hospital's account team), then a few test barcodes (unknown product, malformed, catalogue number, used-up stock).
 *
 * Barcode payload = what demo_p_scanLib.parseGs1 reads: FNC1, (01) GTIN-14 (Product2.demo_p_GTIN__c, 14 digits with a valid
 * GS1 check digit; a shorter GTIN is left-padded with zeros), (17) expiry YYMMDD, then exactly one variable-length AI last:
 * (10) lot, or (21) serial for serialized products, so no FNC1 separator is ever needed (in either symbol).
 * Layout (2026-12-13): each line is one row; product details on top, then the GS1-128 across most of the width
 * (X >= 1.3 pt, 55 pt bars) and the DataMatrix at the right, both on a white box (quiet zones + HRI) even on expired rows.
 * Before the PDF is written, every symbol is encoded with bwip-js GS1 lint ON (check digit, dates, AI syntax), the GS1-128
 * X dimension is checked, and every scan form (GS1-128 and DataMatrix) is checked against the real demo_p_scanLib.js
 * (resolveScan + matchStock). Any failure stops the script and writes nothing.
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
        hri: payloadFor(s), symbology: 'gs1-128', dm: true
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
// dm = also print a GS1 DataMatrix with the same element string (GS1 payloads only; the plain Code 128 tests stay linear)
const tests = [
    { label: 'Unknown product (GTIN not in the catalogue)', hri: `(01)${TEST_GTIN}(17)281231(10)TESTLOT01`, symbology: 'gs1-128', dm: true,
      expect: 'Not found: ESS adds an "Unknown product (unmatched barcode)" line (not listed on Replenishment); Audit counts an unknown row. Same result for the GS1-128 and the DataMatrix.', check: 'unknown' },
    { label: 'Malformed GS1 (truncated GTIN, plain Code 128 text)', hri: '(01)12345', symbology: 'code128', dm: false,
      expect: 'Not found: treated like an unknown barcode (same as above).', check: 'unknown' }
];
const trunkStock = sections.length && sections[0].kind === 'trunk' ? sections[0].lines : [];
if (trunkStock.length) {
    tests.push({ label: `Catalogue number only (${trunkStock[0].catalogNumber})`, hri: trunkStock[0].catalogNumber, symbology: 'code128', dm: false,
        expect: `Product found (${trunkStock[0].name}); no lot/serial in the code, so the app asks you to type it and tap Add.`, check: 'catalog', productId: trunkStock[0].productId });
}
if (usedUp.length) {
    const u = lineOf(usedUp[0]);
    tests.push({ label: `Used-up trunk stock (${u.name}, ${u.serial ? 'SN ' + u.serial : 'Lot ' + u.lot}, qty 0)`, hri: u.hri, symbology: 'gs1-128', dm: true,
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
// encode every symbol now, with bwip-js GS1 lint on (FNC1, AI syntax, (01) check digit, (17) date), before the PDF is opened.
// sym: 'gs1-128' | 'code128' (linear: enc.sbs = bar/space widths) | 'gs1datamatrix' (enc.pixs = pixx * pixy modules, row-major)
const encoded = new Map();
function encode(hri, sym) {
    const k = sym + '|' + hri;
    if (!encoded.has(k)) encoded.set(k, bwipjs.raw(sym, hri, {})[0]);
    return encoded.get(k);
}
function tryEncode(tag, hri, sym) {
    try { encode(hri, sym); } catch (e) { errors.push(`${tag}: bwip-js rejects ${hri} as ${sym}: ${String(e.message || e).split('\n')[0]}`); }
}
function scanAs(raw, rows) { // the same steps as demo_p_essAddProducts.addFromScan / demo_p_auditScan.addFromScan
    const r = lib.resolveScan(raw, catalog);
    if (r.unknown) return { unknown: true };
    let lot = r.lot, serial = r.serial;
    if (r.product.serialized && !serial && lot) { serial = lot; lot = null; }
    return { product: r.product, lot, serial, expiry: r.expiry, stock: lot || serial ? lib.matchStock(rows, r.product.productId, lot, serial) : null };
}
// What the phone returns. GS1-128: FNC1 dropped or sent as GS, "]C1" in front on Tara's phone, or the bracketed text.
// GS1 DataMatrix: the element string without parentheses (FNC1 in first position is implied; no GS, because the only
// variable-length AI is last), possibly with the "]d2" symbology identifier in front.
const rawForms = (hri, sym) => (sym === 'gs1-128' ? [plainOf(hri), ']C1' + plainOf(hri), hri, String.fromCharCode(29) + plainOf(hri)] : [hri]);
const dmForms = (hri) => [plainOf(hri), ']d2' + plainOf(hri)];
const scanForms = (x) => [...rawForms(x.hri, x.symbology).map((raw) => ({ raw, sym: x.symbology })),
    ...(x.dm ? dmForms(x.hri).map((raw) => ({ raw, sym: 'DataMatrix' })) : [])];
let checked = 0, checkedDm = 0;
for (const sec of sections) {
    const rows = toEssRows(stock.filter((s) => s.demo_p_Location__c === sec.location.Id));
    for (const l of sec.lines) {
        const tag = `${sec.title} / ${l.catalogNumber} ${l.serial || l.lot}`;
        if (!l.hri) { errors.push(`${tag}: product has no GTIN`); continue; }
        tryEncode(tag, l.hri, l.symbology);
        if (l.dm) tryEncode(tag, l.hri, 'gs1datamatrix');
        if (!l.row.demo_p_Product_Item__c || !productItemIds.has(l.row.demo_p_Product_Item__c)) errors.push(`${tag}: no ProductItem behind this stock row`);
        for (const { raw, sym } of scanForms(l)) {
            const s = scanAs(raw, rows);
            checked++;
            if (sym === 'DataMatrix') checkedDm++;
            const where = `${tag} (${sym} ${JSON.stringify(raw)})`;
            if (s.unknown || s.product.productId !== l.productId) { errors.push(`${where}: resolves to the wrong product`); continue; }
            if ((s.serial || null) !== (l.serial || null) || (s.lot || null) !== (l.lot || null)) errors.push(`${where}: lot/serial mismatch`);
            if (s.expiry !== (l.expiry || null)) errors.push(`${where}: expiry ${s.expiry} != ${l.expiry}`);
            if (!s.stock || s.stock.id !== l.row.Id) errors.push(`${where}: matchStock did not return this stock row`);
        }
    }
}
const trunkRows = toEssRows(stock.filter((s) => trunks.length && s.demo_p_Location__c === trunks[0].Id));
for (const t of tests) {
    tryEncode(`Test "${t.label}"`, t.hri, t.symbology);
    if (t.dm) tryEncode(`Test "${t.label}"`, t.hri, 'gs1datamatrix');
    for (const { raw, sym } of scanForms(t)) {
        const s = scanAs(raw, trunkRows);
        checked++;
        if (sym === 'DataMatrix') checkedDm++;
        const ok = t.check === 'unknown' ? s.unknown
            : t.check === 'catalog' ? !s.unknown && s.product.productId === t.productId && !s.lot && !s.serial
            // used-up row: no Audit match (matchStock, quantity left only), but In TS for the ESS (findStockInTrunks, any quantity)
            : !s.unknown && s.product.productId === t.productId && !s.stock
              && !!lib.findStockInTrunks([{ ownerId: null, rows: toEssRows(usedUp) }], s.product.productId, s.lot, s.serial, null);
        if (!ok) errors.push(`Test "${t.label}" (${sym} ${JSON.stringify(raw)}): did not give the expected result (${t.check})`);
    }
}
if (errors.length) fail('Validation failed:\n  ' + errors.join('\n  '));

// ---------- layout + size check (before the PDF is opened) ----------
// Each stock line is one row: details on top, then a white box with the GS1-128 across most of the width and the
// DataMatrix at the right. Expired rows are pink everywhere except that box.
const PAGE_W = 595.28;                  // A4 width in pt (pdfkit 'A4' = 595.28 x 841.89)
const L = 40, R = PAGE_W - 40, CW = R - L;
const PAD = 12;                         // text inset in a row / test card
const BAND_INSET = 6;                   // white barcode box inset from the row edge
const BAR_H = 55, BAR_TOP = 4;          // GS1-128 bar height; white above the bars
const QZ = 10, X_MIN = 1.3, X_MAX = 1.6; // GS1-128 quiet zone (modules) each side; X dimension range (pt)
const HRI_SIZE = 10, HRI_GAP = 3;       // human-readable text under the bars
const BAND_H = BAR_TOP + BAR_H + HRI_GAP + HRI_SIZE + 4; // height of the white box
const DMX = 2.2, DM_QZ = 2;             // GS1 DataMatrix module (pt) and quiet zone (modules) each side
const GAP = 12;                         // between the GS1-128 quiet zone and the DataMatrix quiet zone
const isDm = (k) => k.startsWith('gs1datamatrix|');
const DM_PIX = Math.max(0, ...[...encoded].filter(([k]) => isDm(k)).map(([, e]) => Math.max(e.pixx, e.pixy)));
const DM_BOX = (DM_PIX + 2 * DM_QZ) * DMX; // width of the DataMatrix column (largest symbol + quiet zones), same on every row
const modulesOf = (enc) => enc.sbs.reduce((a, b) => a + b, 0);
function xOf(hri, sym, dm) { // GS1-128 / Code 128 X dimension: as wide as the slot allows, capped at X_MAX
    const slot = CW - 2 * BAND_INSET - (dm ? DM_BOX + GAP : 0);
    return Math.min(slot / (modulesOf(encode(hri, sym)) + 2 * QZ), X_MAX);
}
const gs1Items = [...sections.flatMap((s) => s.lines), ...tests].filter((x) => x.symbology === 'gs1-128');
const xs = gs1Items.map((x) => ({ x: xOf(x.hri, x.symbology, x.dm), hri: x.hri, mods: modulesOf(encode(x.hri, x.symbology)) }));
for (const v of xs) if (v.x < X_MIN) errors.push(`${v.hri}: GS1-128 X = ${v.x.toFixed(3)} pt (${v.mods} modules) is below ${X_MIN} pt`);
if (DM_BOX > BAR_H + 2 * BAR_TOP) errors.push(`DataMatrix ${DM_PIX}x${DM_PIX} at ${DMX} pt (${DM_BOX.toFixed(1)} pt with quiet zone) is taller than the barcode band`);
if (errors.length) fail('Layout check failed:\n  ' + errors.join('\n  '));
const xMin = xs.reduce((a, v) => (v.x < a.x ? v : a), xs[0] || { x: 0 }), xMax = xs.reduce((a, v) => (v.x > a.x ? v : a), xs[0] || { x: 0 });
const mm = (pt) => (pt / 72 * 25.4).toFixed(2);
const nDm = [...encoded.keys()].filter(isDm).length;
console.log(`Encoded ${encoded.size} symbols (${encoded.size - nDm} linear, ${nDm} DataMatrix) with bwip-js GS1 lint on; validated ${checked} scans against demo_p_scanLib.js ` +
    `(${checked - checkedDm} linear forms, ${checkedDm} DataMatrix forms): all lines resolve to their product and stock row.`);
if (xs.length) console.log(`GS1-128: X ${xMin.x.toFixed(3)} pt (${mm(xMin.x)} mm, ${xMin.mods} modules, ${xMin.hri}) to ${xMax.x.toFixed(3)} pt (${mm(xMax.x)} mm, ${xMax.mods} modules), bars ${BAR_H} pt (${mm(BAR_H)} mm). ` +
    `DataMatrix: up to ${DM_PIX}x${DM_PIX} at ${DMX} pt/module (${mm(DMX)} mm), symbol ${mm(DM_PIX * DMX)} mm, ${DM_QZ}-module quiet zone.`);

// ---------- PDF ----------
const OUT = args.out || path.join(__dirname, `${user.Name} Inventory.pdf`);
const doc = new PDFDocument({ size: 'A4', margins: { top: 40, bottom: 50, left: 40, right: 40 }, bufferPages: true,
    info: { Title: `${user.Name} Inventory`, Author: 'demo_p FIM demo', Subject: 'Demo data – demo_p scan sheet' } });
doc.pipe(fs.createWriteStream(OUT));
const C = { ink: '#1b1f24', muted: '#6b7280', line: '#9aa1ab', red: '#c0262d', redBg: '#fdecec', amber: '#a15c00', amberBg: '#fff4e0' };
const BOTTOM = () => doc.page.height - 50;
const DETAILS_H = 40, ROW_H = DETAILS_H + BAND_H + 6, ROW_GAP = 8; // row: two lines of details, then the barcode band

/**
 * The barcode band at y: a white box (GS1-128 + 10-module quiet zones + HRI, and the DataMatrix column with its quiet zone
 * and "2D" caption), then the GS1-128 from the left and, if dm, the GS1 DataMatrix at the right, centred on the bars.
 * Each symbol is one path filled once (abutting rects filled one by one can show hairline seams on screen).
 */
function drawBand(hri, sym, dm, y) {
    const enc = encode(hri, sym); // encoded (and GS1-linted) during validation
    const X = xOf(hri, sym, dm), mods = modulesOf(enc);
    const x0 = L + BAND_INSET, x1 = R - BAND_INSET;
    const barY = y + BAR_TOP, hriY = barY + BAR_H + HRI_GAP;
    doc.rect(x0, y, dm ? x1 - x0 : (mods + 2 * QZ) * X, BAND_H).fill('#fff');
    let cx = x0 + QZ * X;
    enc.sbs.forEach((w, i) => { if (i % 2 === 0) doc.rect(cx, barY, w * X, BAR_H); cx += w * X; });
    doc.fill('#000');
    doc.font('Courier-Bold').fontSize(HRI_SIZE).fillColor('#000').text(hri, x0 + QZ * X, hriY, { width: mods * X, align: 'center', lineBreak: false });
    if (!dm) return;
    const d = encode(hri, 'gs1datamatrix');
    const dx = x1 - DM_BOX / 2 - (d.pixx * DMX) / 2, dy = barY + BAR_H / 2 - (d.pixy * DMX) / 2;
    for (let r = 0; r < d.pixy; r++) { // one rect per horizontal run of dark modules
        for (let c = 0; c < d.pixx;) {
            if (!d.pixs[r * d.pixx + c]) { c++; continue; }
            let e = c;
            while (e < d.pixx && d.pixs[r * d.pixx + e]) e++;
            doc.rect(dx + c * DMX, dy + r * DMX, (e - c) * DMX, DMX);
            c = e;
        }
    }
    doc.fill('#000');
    doc.font('Helvetica-Bold').fontSize(7).fillColor(C.muted).text('2D', x1 - DM_BOX, hriY + 1.5, { width: DM_BOX, align: 'center', lineBreak: false });
}
function label(t, x, y) { doc.font('Helvetica').fontSize(7).fillColor(C.muted).text(t.toUpperCase(), x, y, { lineBreak: false, characterSpacing: 0.3 }); }
function field(lbl, val, x, y, color) { // small-caps label + bold value on one baseline; returns the right edge
    const t = lbl.toUpperCase();
    doc.font('Helvetica').fontSize(7).fillColor(C.muted).text(t, x, y + 2.5, { lineBreak: false, characterSpacing: 0.3 });
    const vx = x + doc.widthOfString(t, { characterSpacing: 0.3 }) + 5;
    doc.font('Helvetica-Bold').fontSize(10.5).fillColor(color || C.ink).text(String(val), vx, y, { lineBreak: false });
    return vx + doc.widthOfString(String(val));
}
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
function drawRow(l, y) { // one stock line: name, catalogue, GTIN / lot or serial, qty, expiry, tag / barcode band
    if (l.expired) doc.roundedRect(L, y, CW, ROW_H, 6).fill(C.redBg);
    doc.roundedRect(L, y, CW, ROW_H, 6).lineWidth(0.8).stroke(C.line);
    const x = L + PAD;
    doc.font('Helvetica-Bold').fontSize(11.5).fillColor(C.ink).text(l.name, x, y + 8, { lineBreak: false });
    const cx = x + doc.widthOfString(l.name) + 10;
    doc.font('Helvetica-Bold').fontSize(10).fillColor(C.muted).text(l.catalogNumber, cx, y + 9.3, { lineBreak: false });
    doc.font('Helvetica').fontSize(8.5).fillColor(C.muted)
        .text(`GTIN ${l.gtin}  ·  ${l.serial ? 'Serialized' : 'Lot-tracked'}`, x, y + 10, { width: CW - 2 * PAD, align: 'right', lineBreak: false });
    let fx = field(l.serial ? 'Serial' : 'Lot', l.serial || l.lot, x, y + 24) + 20;
    fx = field('Qty', l.qty, fx, y + 24) + 20;
    fx = field('Expiry', l.expiry || '-', fx, y + 24, l.expired ? C.red : C.ink) + 10;
    if (l.expired) tag('EXPIRED', fx, y + 23.5, '#fff', C.red);
    else if (l.soon) tag('EXPIRES SOON', fx, y + 23.5, C.amber, C.amberBg);
    drawBand(l.hri, l.symbology, l.dm, y + DETAILS_H);
    return y + ROW_H + ROW_GAP;
}

let first = true;
for (const sec of sections) {
    if (!first) doc.addPage();
    let y = doc.page.margins.top;
    if (first) {
        doc.font('Helvetica-Bold').fontSize(20).fillColor(C.ink).text(`${user.Name} Inventory`, L, y, { lineBreak: false });
        doc.font('Helvetica').fontSize(9).fillColor(C.muted).text(`Scan sheet for the demo_p FIM demo · ${sections.length} location${sections.length === 1 ? '' : 's'} + test barcodes · ` +
            `data: (01) GTIN (17) expiry (10) lot | (21) serial`, L, y + 26, { lineBreak: false });
        doc.font('Helvetica').fontSize(8.5).fillColor(C.ink).text('Each stock line has the same data twice: a GS1-128 (1D) and a GS1 DataMatrix (2D, reads more easily). ' +
            'Scan one of the two, not both in the same multi-scan (a lot captured twice is added twice).', L, y + 39, { width: CW });
        y = doc.y + 5;
        doc.moveTo(L, y).lineTo(R, y).lineWidth(0.6).stroke(C.line);
        y += 10;
        doc.font('Helvetica-Bold').fontSize(15).fillColor(C.ink).text(sec.title, L, y, { lineBreak: false });
        doc.font('Helvetica').fontSize(9).fillColor(C.muted).text(`Location: ${sec.location.Name}     Rep: ${user.Name}     Generated: ${TODAY}     Demo data – demo_p`, L, y + 21, { lineBreak: false });
        y += 38;
    } else {
        y = pageHeader(sec.title, sec.location, false);
    }
    first = false;
    y = sectionIntro(sec, y);
    if (!sec.lines.length) { doc.font('Helvetica').fontSize(10.5).fillColor(C.muted).text('No stock with quantity > 0 at this location.', L, y, { lineBreak: false }); continue; }
    for (const l of sec.lines) { // rows are never split: a row that doesn't fit starts the next page
        if (y + ROW_H > BOTTOM()) { doc.addPage(); y = pageHeader(sec.title, sec.location, true); }
        y = drawRow(l, y);
    }
}

// test barcodes: same band as the stock rows; GS1 payloads get the DataMatrix too, the plain Code 128 tests stay linear
doc.addPage();
let ty = doc.page.margins.top;
doc.font('Helvetica-Bold').fontSize(17).fillColor(C.ink).text('Test barcodes', L, ty, { lineBreak: false });
doc.font('Helvetica').fontSize(9).fillColor(C.muted).text(`Negative / edge cases for the scanner     Generated: ${TODAY}     Demo data – demo_p`, L, ty + 24, { lineBreak: false });
ty += 46;
for (const t of tests) {
    const tw = CW - 2 * PAD;
    const titleH = doc.font('Helvetica-Bold').fontSize(11).heightOfString(t.label, { width: tw });
    const expH = doc.font('Helvetica').fontSize(8.5).heightOfString(t.expect, { width: tw });
    const ey = 20 + titleH + 6, bandY = ey + 10 + expH + 8, h = bandY + BAND_H + 6;
    if (ty + h > BOTTOM()) { doc.addPage(); ty = doc.page.margins.top; }
    doc.roundedRect(L, ty, CW, h, 6).lineWidth(0.8).stroke(C.line);
    label('Test', L + PAD, ty + 9);
    doc.font('Helvetica-Bold').fontSize(11).fillColor(C.ink).text(t.label, L + PAD, ty + 20, { width: tw });
    label('Expected', L + PAD, ty + ey);
    doc.font('Helvetica').fontSize(8.5).fillColor(C.ink).text(t.expect, L + PAD, ty + ey + 10, { width: tw });
    drawBand(t.hri, t.symbology, t.dm, ty + bandY);
    ty += h + ROW_GAP;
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
