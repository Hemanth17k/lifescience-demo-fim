/**
 * demo_p lightweight FIM demo: barcode capture + GS1 parsing shared by ESS and Audit (Stages 4, 6).
 * No server calls: everything matches against data the Hub already primed (works offline).
 * Stock matching differs (2026-12-13): Audit (matchStock, findStockByCode) only matches rows with quantity left; ESS
 * (findStockInTrunks, findTrunkStockByCode) matches any row of the lot / serial, quantity 0 included.
 */
import { getBarcodeScanner } from 'lightning/mobileCapabilities';

const GS = String.fromCharCode(29); // what a scanner sends for an FNC1 separator
// AIs with a predefined length (GS1 General Specifications): never followed by a separator
const FIXED = { '00': 18, '01': 14, '02': 14, '11': 6, '12': 6, '13': 6, '15': 6, '16': 6, '17': 6, '20': 2 };
// 2-digit variable-length AIs: end at GS / FNC1 or at the end of the data
const VARIABLE = ['10', '21', '22', '30', '37', '90', '91', '92', '93', '94', '95', '96', '97', '98', '99'];

/**
 * Parses a GS1 element string. Accepts what scanners return for GS1-128 / GS1 DataMatrix / GS1 QR / DataBar:
 * - the raw form, FNC1 dropped or sent as GS (ASCII 29), e.g. "01095201230000111728011410LASP2401";
 * - with a symbology identifier in front ("]C1", "]d2", "]Q3", "]e0"; the Salesforce app on Tara's phone sent "]C1");
 * - the human-readable bracket form "(01)09520123000011(17)280114(10)LASP2401".
 * isGs1 = an (01) GTIN of 14 digits was read; gtinValid = its GS1 check digit is right.
 * text = the input without a symbology identifier (for the plain-text lookups in resolveScan).
 */
export function parseGs1(raw) {
    const out = { raw, text: '', gtin: null, gtinValid: false, lot: null, serial: null, expiry: null, isGs1: false };
    if (!raw) return out;
    let s = String(raw).trim();
    if (/^\][A-Za-z][0-9A-Za-z]/.test(s)) s = s.substring(3); // ISO/IEC 15424 symbology identifier
    out.text = s;
    if (s.startsWith('(')) {
        const re = /\((\d{2,4})\)([^(]*)/g;
        let m;
        let pos = 0;
        while ((m = re.exec(s)) !== null && m.index === pos) {
            take(out, m[1], m[2].split(GS).join(''));
            pos = re.lastIndex;
        }
    } else {
        let i = 0;
        while (i < s.length) {
            if (s[i] === GS) { i++; continue; }
            const ai = s.substr(i, 2);
            if (FIXED[ai]) {
                const v = s.substr(i + 2, FIXED[ai]);
                if (v.length !== FIXED[ai] || !/^\d+$/.test(v)) break; // truncated / misread: keep what was read
                take(out, ai, v);
                i += 2 + v.length;
            } else if (VARIABLE.includes(ai)) {
                let end = s.indexOf(GS, i + 2);
                if (end < 0) end = s.length;
                take(out, ai, s.substring(i + 2, end));
                i = end;
            } else {
                break; // not GS1, or an AI we can't skip: stop here
            }
        }
    }
    out.isGs1 = !!out.gtin;
    out.gtinValid = gtinValid(out.gtin);
    return out;
}

function take(out, ai, v) {
    if (ai === '01') { if (/^\d{14}$/.test(v)) out.gtin = v; }
    else if (ai === '17') out.expiry = yymmdd(v);
    else if (ai === '10') out.lot = v || null;
    else if (ai === '21') out.serial = v || null;
}

/** GS1 date YYMMDD -> YYYY-MM-DD. Century per the GS1 rule (within -49..+50 years of today); day 00 = last day of the month. */
function yymmdd(v) {
    if (!/^\d{6}$/.test(v)) return null;
    const now = new Date().getUTCFullYear();
    let y = Math.floor(now / 100) * 100 + Number(v.substr(0, 2));
    if (y - now >= 51) y -= 100;
    else if (y - now <= -50) y += 100;
    const m = Number(v.substr(2, 2));
    if (m < 1 || m > 12) return null;
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    let d = Number(v.substr(4, 2));
    if (d === 0) d = last;
    else if (d > last) return null;
    return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** true if g is a GTIN-8/12/13/14 (digits only) with a correct GS1 mod-10 check digit. */
export function gtinValid(g) {
    const d = String(g || '');
    if (!/^(\d{8}|\d{12,14})$/.test(d)) return false;
    let sum = 0;
    for (let i = d.length - 2, w = 3; i >= 0; i--, w = 4 - w) sum += Number(d[i]) * w; // weights 3,1,3,... from the right
    return (10 - (sum % 10)) % 10 === Number(d[d.length - 1]);
}

/**
 * Any GTIN-8/12/13/14 as its 14-digit form: left-padded with zeros, which keeps the check digit valid (GS1 stores
 * GTINs right-justified in 14 digits). Product2.demo_p_GTIN__c holds the 14-digit form since 2026-12-12; older 12-digit
 * values still match. A GTIN-14 with an indicator digit 1-9 (a case / pack) is a different trade item and doesn't match.
 */
export function gtin14(g) {
    const d = String(g || '').replace(/\D/g, '');
    return /^(\d{8}|\d{12,14})$/.test(d) ? d.padStart(14, '0') : null;
}

/** Match keys for a GTIN (kept for callers of the old API): its 14-digit form. */
export function gtinKeys(gtin) {
    const k = gtin14(gtin);
    return k ? [k] : [];
}

/**
 * Resolves a scan against the primed catalogue: a GS1 code (by GTIN), a catalogue number, or a bare GTIN
 * (EAN-13 / UPC-A / UPC-E expanded by the scanner / EAN-8 / ITF-14 carry only the digits).
 * catalog: [{productId, name, catalogNumber, gtin, serialized, ...}]. Returns {product, lot, serial, expiry, unknown, raw}.
 */
export function resolveScan(raw, catalog) {
    const p = parseGs1(raw);
    const list = catalog || [];
    const byGtin = (g) => { const k = gtin14(g); return k ? list.find((c) => c.gtin && gtin14(c.gtin) === k) : null; };
    let product = null;
    if (p.isGs1) {
        product = p.gtinValid ? byGtin(p.gtin) : null; // a wrong check digit is a misread or a bad label
    } else {
        const t = p.text.toUpperCase();
        product = list.find((c) => (c.catalogNumber || '').toUpperCase() === t) || null;
        if (!product && gtinValid(t)) product = byGtin(t);
    }
    return { product: product || null, lot: p.lot, serial: p.serial, expiry: p.expiry, unknown: !product, raw: String(raw || '').trim() };
}

/** Audit: finds the first stock row for product + serial (or lot) with quantity left. */
export function matchStock(rows, productId, lot, serial) {
    const up = (x) => (x || '').toUpperCase();
    return (rows || []).find((r) => r.productId === productId && r.quantity > 0 &&
        (serial ? up(r.serialNumber) === up(serial) : up(r.lotNumber) === up(lot))) || null;
}

/**
 * ESS (2026-12-13, user decision): a stock row for product + serial (or lot), WHATEVER its quantity. "In TS Inventory"
 * means the lot / serial is present in the trunk at all, a used-up row (quantity 0) included; an ESS line takes nothing.
 */
function presentRow(rows, productId, lot, serial) {
    const up = (x) => (x || '').toUpperCase();
    return (rows || []).find((r) => r.productId === productId &&
        (serial ? up(r.serialNumber) === up(serial) : up(r.lotNumber) === up(lot))) || null;
}

/** Trunks with the preferred owner's trunk first (then the context order: creator, co-owners). */
function trunksFirst(trunks, preferOwnerId) {
    const list = trunks || [];
    return [...list.filter((t) => t.ownerId === preferOwnerId), ...list.filter((t) => t.ownerId !== preferOwnerId)];
}

/**
 * ESS: stock row for a known product + lot / serial in any primed trunk (preferred owner first), any quantity (presentRow).
 * Returns { row, trunk } or null. Audit doesn't use this.
 */
export function findStockInTrunks(trunks, productId, lot, serial, preferOwnerId) {
    for (const t of trunksFirst(trunks, preferOwnerId)) {
        const row = presentRow(t.rows, productId, lot, serial);
        if (row) return { row, trunk: t };
    }
    return null;
}

/** A typed lot or serial number, product unknown: serial numbers win over lots; preferred owner's trunk first. */
function stockByCode(trunks, code, preferOwnerId, anyQuantity) {
    const up = (x) => (x || '').trim().toUpperCase();
    const c = up(code);
    if (!c) return null;
    const ordered = trunksFirst(trunks, preferOwnerId);
    const usable = (r) => anyQuantity || r.quantity > 0;
    for (const t of ordered) {
        const row = (t.rows || []).find((r) => usable(r) && r.serialNumber && up(r.serialNumber) === c);
        if (row) return { row, trunk: t, isSerial: true };
    }
    for (const t of ordered) {
        const row = (t.rows || []).find((r) => usable(r) && !r.serialNumber && up(r.lotNumber) === c);
        if (row) return { row, trunk: t, isSerial: false };
    }
    return null;
}

/**
 * Audit "Add": a typed lot or serial number among rows with quantity left. Returns { row, trunk, isSerial } or null.
 * (The ESS manual add uses findTrunkStockByCode.)
 */
export function findStockByCode(trunks, code, preferOwnerId) {
    return stockByCode(trunks, code, preferOwnerId, false);
}

/**
 * ESS manual add (2026-12-13): a typed lot or serial number in the primed trunks, any quantity (a used-up row is still
 * "in TS Inventory"). Serial numbers win over lots; preferred owner's trunk first. Returns { row, trunk, isSerial } or null.
 */
export function findTrunkStockByCode(trunks, code, preferOwnerId) {
    return stockByCode(trunks, code, preferOwnerId, true);
}

export function newKey() {
    if (window.crypto && window.crypto.randomUUID) return window.crypto.randomUUID();
    return 'k-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

export function cameraAvailable() {
    try {
        return getBarcodeScanner().isAvailable();
    } catch (e) {
        return false;
    }
}

/**
 * Symbologies found on medical device / UDI labels and their outer packs. Names follow BarcodeScanner.barcodeTypes
 * (Mobile and Offline Developer Guide, "BarcodeScanner Constants"). AZTEC and the GS1 DataBar names aren't listed
 * there for every app version: a name the running app doesn't define is left out (no undefined entries).
 */
const WANTED_TYPES = ['CODE_128', 'DATA_MATRIX', 'QR', 'EAN_13', 'EAN_8', 'UPC_A', 'UPC_E', 'CODE_39', 'CODE_93', 'ITF', 'PDF_417',
    'AZTEC', 'GS1_DATABAR', 'GS1_DATABAR_EXPANDED', 'GS1_DATABAR_LIMITED'];

export function scanTypes(scanner) {
    const all = (scanner && scanner.barcodeTypes) || {};
    return [...new Set(WANTED_TYPES.map((n) => all[n]).filter((t) => t !== undefined && t !== null))];
}

/**
 * Camera start zoom for ESS and Audit (2026-12-13, user decision): BarcodeScannerOptions.initialZoomFactor, the camera's
 * starting magnification (declared in Salesforce's @salesforce/lightning-types BarcodeScannerOptions: default 1.0, a value
 * outside what the camera supports is clamped to its min / max, pinch-to-zoom still works). 2x helps with the small labels.
 */
export const CAMERA_ZOOM = 2;

/**
 * Opens the phone camera scanner; resolves with the raw text of each scan until the user closes it.
 * opts.zoom (optional) overrides CAMERA_ZOOM for one caller.
 */
export function scanWithCamera(onScan, opts) {
    const scanner = getBarcodeScanner();
    const zoom = opts && Number(opts.zoom) > 0 ? Number(opts.zoom) : CAMERA_ZOOM;
    const options = { scannerSize: 'XLARGE', cameraFacing: 'BACK', showSuccessCheckMark: true, enableScanLine: true, enableBulkScan: false,
        enableMultiScan: true, instructionText: 'Scan the product label', initialZoomFactor: zoom };
    const types = scanTypes(scanner);
    if (types.length) options.barcodeTypes = types; // none known: leave it out, the scanner then reads every type it supports
    return scanner
        .scan(options)
        .then((results) => (results || []).forEach((r) => onScan(r.value)))
        .finally(() => scanner.dismiss());
}
