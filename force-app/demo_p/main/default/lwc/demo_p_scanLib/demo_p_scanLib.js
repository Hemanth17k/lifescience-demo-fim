/**
 * demo_p lightweight FIM demo: barcode capture + GS1 parsing shared by ESS and Audit (Stages 4, 6).
 * No server calls: everything matches against data the Hub already primed (works offline).
 */
import { getBarcodeScanner } from 'lightning/mobileCapabilities';

const GS = String.fromCharCode(29);
// fixed-length AIs we read; 10 (lot) and 21 (serial) are variable length, ended by GS or end of text
const FIXED = { '01': 14, '17': 6, '11': 6 };

/** Parses GS1 element strings like "(01)00000000100016(17)281231(10)LASP2401" or the raw FNC1 form. */
export function parseGs1(raw) {
    const out = { raw, gtin: null, lot: null, serial: null, expiry: null, isGs1: false };
    if (!raw) return out;
    let s = String(raw).trim().replace(/^\]C1|^\]d2|^\]Q3/, '');
    if (s.includes('(')) s = s.replace(/\((\d{2})\)/g, GS + '$1').replace(/^\x1d/, '');
    let i = 0;
    while (i < s.length - 1) {
        if (s[i] === GS) { i++; continue; }
        const ai = s.substr(i, 2);
        i += 2;
        if (FIXED[ai]) {
            const v = s.substr(i, FIXED[ai]);
            i += FIXED[ai];
            if (ai === '01') out.gtin = v;
            if (ai === '17') out.expiry = yymmdd(v);
        } else if (ai === '10' || ai === '21') {
            let end = s.indexOf(GS, i);
            if (end < 0) end = s.length;
            const v = s.substring(i, end);
            i = end;
            if (ai === '10') out.lot = v; else out.serial = v;
        } else {
            return out; // not GS1 (or an AI we don't read): caller treats it as plain text
        }
    }
    out.isGs1 = !!out.gtin;
    return out;
}

function yymmdd(v) {
    if (!/^\d{6}$/.test(v)) return null;
    const y = 2000 + Number(v.substr(0, 2));
    const m = Number(v.substr(2, 2));
    let d = Number(v.substr(4, 2));
    if (d === 0) d = new Date(Date.UTC(y, m, 0)).getUTCDate(); // GS1: day 00 = last day of month
    return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** GTIN-14 -> the 12-digit form stored on Product2 (D: "14 -> 12"), tolerant of 12/13/14 digits. */
export function gtinKeys(gtin) {
    if (!gtin) return [];
    const d = String(gtin).replace(/\D/g, '');
    const keys = new Set([d]);
    if (d.length === 14) { keys.add(d.substring(2)); keys.add(d.substring(1)); }
    if (d.length === 13) keys.add(d.substring(1));
    return [...keys];
}

/**
 * Resolves a scan (GS1 or a catalogue number) against the primed catalogue.
 * catalog: [{productId, name, catalogNumber, gtin, serialized, ...}]. Returns {product, lot, serial, expiry, unknown, raw}.
 */
export function resolveScan(raw, catalog) {
    const p = parseGs1(raw);
    let product = null;
    if (p.isGs1) {
        const keys = gtinKeys(p.gtin);
        product = catalog.find((c) => c.gtin && keys.includes(String(c.gtin).replace(/\D/g, '')));
    } else {
        const t = String(raw || '').trim().toUpperCase();
        product = catalog.find((c) => (c.catalogNumber || '').toUpperCase() === t);
    }
    return { product: product || null, lot: p.lot, serial: p.serial, expiry: p.expiry, unknown: !product, raw: String(raw || '').trim() };
}

/** Finds the first stock row for product + serial (or lot) with quantity left. */
export function matchStock(rows, productId, lot, serial) {
    const up = (x) => (x || '').toUpperCase();
    return (rows || []).find((r) => r.productId === productId && r.quantity > 0 &&
        (serial ? up(r.serialNumber) === up(serial) : up(r.lotNumber) === up(lot))) || null;
}

/** Trunks with the preferred owner's trunk first (then the context order: creator, co-owners). */
function trunksFirst(trunks, preferOwnerId) {
    const list = trunks || [];
    return [...list.filter((t) => t.ownerId === preferOwnerId), ...list.filter((t) => t.ownerId !== preferOwnerId)];
}

/**
 * ESS: stock row for a known product + lot / serial in any primed trunk (preferred owner first).
 * Returns { row, trunk } or null. Audit doesn't use this.
 */
export function findStockInTrunks(trunks, productId, lot, serial, preferOwnerId) {
    for (const t of trunksFirst(trunks, preferOwnerId)) {
        const row = matchStock(t.rows, productId, lot, serial);
        if (row) return { row, trunk: t };
    }
    return null;
}

/**
 * ESS manual add: a typed lot or serial number, product unknown. Serial numbers win over lots; preferred owner's trunk first.
 * Returns { row, trunk, isSerial } or null.
 */
export function findStockByCode(trunks, code, preferOwnerId) {
    const up = (x) => (x || '').trim().toUpperCase();
    const c = up(code);
    if (!c) return null;
    const ordered = trunksFirst(trunks, preferOwnerId);
    for (const t of ordered) {
        const row = (t.rows || []).find((r) => r.quantity > 0 && r.serialNumber && up(r.serialNumber) === c);
        if (row) return { row, trunk: t, isSerial: true };
    }
    for (const t of ordered) {
        const row = (t.rows || []).find((r) => r.quantity > 0 && !r.serialNumber && up(r.lotNumber) === c);
        if (row) return { row, trunk: t, isSerial: false };
    }
    return null;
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

/** Opens the phone camera scanner; resolves with the raw text of each scan until the user closes it. */
export function scanWithCamera(onScan) {
    const scanner = getBarcodeScanner();
    const types = [scanner.barcodeTypes.DATA_MATRIX, scanner.barcodeTypes.CODE_128, scanner.barcodeTypes.QR, scanner.barcodeTypes.EAN_13, scanner.barcodeTypes.UPC_A];
    return scanner
        .scan({ barcodeTypes: types, scannerSize: 'FULLSCREEN', cameraFacing: 'BACK', showSuccessCheckMark: true, enableScanLine: true, enableBulkScan: false,
                enableMultiScan: true, instructionText: 'Scan the product label' })
        .then((results) => (results || []).forEach((r) => onScan(r.value)))
        .finally(() => scanner.dismiss());
}
