/**
 * demo_p Audit: pure helpers for the Open Audit tabs (2026-12-13). No server calls and no wires: everything is worked out
 * from the primed getAuditScope (catalogue + expected stock at the Location) and the counted rows, so it works offline.
 * - buildDiscrepancy: counted vs expected per item, a preview against the stock Salesforce has now (the server tally at
 *   submit is what counts). Item key = product + serial, or product + lot; unknown barcodes are items of their own.
 * - buildExpiry: expired / expiring / OK items of the Location's stock plus counted items with an expiry that aren't in it.
 *   Bands as demo_p_InventoryController.band and the NSP demo_p_Expiry_Band__c formula: no date = OK, before today =
 *   Expired, within N days (demo_p_Settings__c.demo_p_Expiring_Days__c, default 90) = Expiring, else OK.
 */
const up = (x) => (x || '').trim().toUpperCase();
const MINUS = '−';

/** Same key as the review preview and demo_p_AuditTallyService (serial wins over lot). */
export function itemKey(productId, lot, serial) {
    if (!productId) return 'UNKNOWN|' + up(lot);
    return serial ? productId + '|S|' + up(serial) : productId + '|L|' + up(lot);
}

/** 'YYYY-MM-DD' -> "Oct 27, 2026" (date-only values: formatted in UTC so the day doesn't shift). */
export function fmtDate(d) {
    return d ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(d)) : '';
}

/** Today on this device as 'YYYY-MM-DD' (the rep's day, like Date.today() for the user on the server). */
export function todayIso() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}

const dayNo = (iso) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
    return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86400000 : null;
};

const identOf = (productId, lot, serial) => (!productId ? lot || '' : serial ? 'SN ' + serial : 'Lot ' + (lot || '-'));
const byName = (a, b) => (a.name || '').localeCompare(b.name || '') || (a.ident || '').localeCompare(b.ident || '');

/**
 * scope: getAuditScope result; scans: [{ productId, lot, serial, quantity, expiry }] (the hub's counted rows).
 * Returns { counted, expected, matchCount, missingUnits, extraUnits, offCount, missing[], extra[], matched[], extraAllUnstocked }.
 */
export function buildDiscrepancy(scope, scans) {
    const out = { counted: 0, expected: 0, matchCount: 0, missingUnits: 0, extraUnits: 0, offCount: 0, missing: [], extra: [], matched: [], extraAllUnstocked: true };
    if (!scope) return out;
    const catalog = new Map((scope.catalog || []).map((c) => [c.productId, c]));
    const items = new Map();
    const item = (productId, lot, serial) => {
        const key = itemKey(productId, lot, serial);
        if (!items.has(key)) {
            const p = productId ? catalog.get(productId) : null;
            items.set(key, {
                key, unknown: !productId,
                name: !productId ? 'Unknown product' : p ? p.name : 'Product',
                catalogNumber: p ? p.catalogNumber : '',
                ident: identOf(productId, lot, serial),
                expected: 0, counted: 0
            });
        }
        return items.get(key);
    };
    for (const s of scope.expected || []) {
        const q = Number(s.quantity) || 0;
        item(s.productId, s.lotNumber, s.serialNumber).expected += q;
        out.expected += q;
    }
    for (const s of scans || []) {
        const q = Number(s.quantity) || 0;
        item(s.productId, s.lot, s.serial).counted += q;
        out.counted += q;
    }
    for (const r of items.values()) {
        const d = r.counted - r.expected;
        r.diff = d;
        r.diffLabel = d > 0 ? '+' + d : d < 0 ? MINUS + Math.abs(d) : '0';
        r.detail = [r.catalogNumber, r.ident].filter(Boolean).join(' · ');
        r.figures = 'Expected ' + r.expected + ' · Counted ' + r.counted;
        if (d < 0) { out.missing.push(r); out.missingUnits -= d; }
        else if (d > 0) { out.extra.push(r); out.extraUnits += d; if (r.expected > 0) out.extraAllUnstocked = false; }
        else out.matched.push(r);
    }
    out.missing.sort(byName);
    out.extra.sort((a, b) => (a.unknown === b.unknown ? byName(a, b) : a.unknown ? 1 : -1)); // unknown barcodes last
    out.matched.sort(byName);
    out.matchCount = out.matched.length;
    out.offCount = out.missing.length + out.extra.length;
    return out;
}

/**
 * Expiry bands for the Location's stock (qty from stock) plus counted items that carry an expiry and aren't in stock
 * (qty = units counted). One entry per item (product + lot / serial); the earliest expiry if stock rows differ.
 * Returns { days, expired[], expiring[], ok[], count } (count = expired + expiring items).
 */
export function buildExpiry(scope, scans, today, days) {
    const span = Number.isFinite(Number(days)) && days !== null && days !== undefined && days !== '' ? Number(days) : 90;
    const out = { days: span, expired: [], expiring: [], ok: [], count: 0 };
    if (!scope) return out;
    const catalog = new Map((scope.catalog || []).map((c) => [c.productId, c]));
    const earliest = (a, b) => (!a ? b || null : !b ? a : a < b ? a : b);
    const items = new Map();
    for (const s of scope.expected || []) {
        if (!s.productId) continue;
        const key = itemKey(s.productId, s.lotNumber, s.serialNumber);
        const r = items.get(key) || { key, productId: s.productId, lot: s.lotNumber, serial: s.serialNumber, qty: 0, expiry: null };
        r.qty += Number(s.quantity) || 0;
        r.expiry = earliest(r.expiry, s.expirationDate);
        items.set(key, r);
    }
    const countedOnly = new Map();
    for (const s of scans || []) {
        if (!s.productId) continue; // unknown barcodes have no product and no expiry
        const key = itemKey(s.productId, s.lot, s.serial);
        const stocked = items.get(key);
        if (stocked) { if (!stocked.expiry && s.expiry) stocked.expiry = s.expiry; continue; }
        const r = countedOnly.get(key) || { key, productId: s.productId, lot: s.lot, serial: s.serial, qty: 0, expiry: null };
        r.qty += Number(s.quantity) || 0;
        r.expiry = earliest(r.expiry, s.expiry);
        countedOnly.set(key, r);
    }
    for (const [key, r] of countedOnly) if (r.expiry) items.set(key, r);

    const t = dayNo(today);
    for (const r of items.values()) {
        const p = catalog.get(r.productId) || {};
        const ident = identOf(r.productId, r.lot, r.serial);
        const e = dayNo(r.expiry);
        let band = 'ok';
        if (e !== null && t !== null) band = e < t ? 'expired' : e - t <= span ? 'expiring' : 'ok';
        const row = {
            key: r.key, name: p.name || 'Product', expiry: r.expiry,
            detail: [p.catalogNumber, ident, 'Qty ' + r.qty].filter(Boolean).join(' · '),
            dateLabel: !r.expiry ? 'No expiry date' : (band === 'expired' ? 'Expired ' : 'Expires ') + fmtDate(r.expiry)
        };
        out[band].push(row);
    }
    const byExpiry = (a, b) => (a.expiry && b.expiry ? (a.expiry < b.expiry ? -1 : a.expiry > b.expiry ? 1 : byName(a, b)) : a.expiry ? -1 : b.expiry ? 1 : byName(a, b));
    out.expired.sort(byExpiry);
    out.expiring.sort(byExpiry);
    out.ok.sort(byExpiry);
    out.count = out.expired.length + out.expiring.length;
    return out;
}
