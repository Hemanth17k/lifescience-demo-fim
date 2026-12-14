/**
 * demo_p Audit "Scan" tab (Stage 6; laid out like the ESS Add Products tab since 2026-12-13). One scan = one row.
 * - Scan: phone camera, multi-scan (c/demo_p_scanLib), starting at 2x zoom (scanLib CAMERA_ZOOM, shared with the ESS).
 *   Every scan becomes a row at once; the hub saves it in the background.
 * - Add: one Lot / Serial input (type, or wedge-scan a barcode). Matched against the Location's expected stock (primed
 *   getAuditScope): found -> row for that stock's product, with its expiry. A GS1 barcode is handled like a camera scan;
 *   a catalogue number or bare GTIN names the product and asks for its lot / serial. Not found -> pick the product ->
 *   row marked "Not in this location's stock".
 * - Rows: newest first; lot items carry an editable qty, serial items are always 1. Unknown camera barcodes become a row
 *   with no product (the barcode text is kept), so the office sees them on the tally.
 * The duplicate-serial rule is checked by the hub, which sees the rows of the same scan batch. No server calls here.
 */
import { LightningElement, api } from 'lwc';
import { resolveScan, parseGs1, findStockByCode, matchStock, newKey, cameraAvailable, scanWithCamera } from 'c/demo_p_scanLib';
import { itemKey, fmtDate } from 'c/demo_p_auditLib';

export default class Demo_p_auditScan extends LightningElement {
    @api scope;
    @api scans = [];
    @api editable = false;
    @api notice;          // { text, cls } from the hub: last add / duplicate result
    manualOpen = false;
    notFoundCode = '';    // lot / serial typed that the location's stock doesn't have: waiting for the product
    hintProductId = null; // product of a catalogue-number / GTIN-only scan: the next lot / serial is for it
    message = '';
    messageCls = '';

    get catalog() { return this.scope ? this.scope.catalog || [] : []; }
    get expected() { return this.scope ? this.scope.expected || [] : []; }
    get productOptions() { return this.catalog.map((c) => ({ label: `${c.name} (${c.catalogNumber})`, value: c.productId })); }
    get hasCamera() { return cameraAvailable(); }
    get noCamera() { return !this.hasCamera; }
    get disabled() { return !this.editable; }
    get scanDisabled() { return !this.editable || !this.hasCamera; }
    get addVariant() { return this.manualOpen ? 'brand-outline' : 'neutral'; }
    get askProduct() { return !!this.notFoundCode; }
    get hintProduct() { return this.hintProductId ? this.catalog.find((c) => c.productId === this.hintProductId) : null; }
    get manualLabel() { return this.hintProduct ? 'Lot / Serial number for ' + this.hintProduct.name : 'Lot / Serial number'; }
    get noticeText() { return this.notice ? this.notice.text : ''; }
    get noticeCls() { return 'slds-text-body_small slds-m-top_x-small ' + (this.notice ? this.notice.cls : ''); }
    get messageClass() { return 'slds-text-body_small slds-m-top_x-small ' + this.messageCls; }
    /** Newest first, so a scan shows at the top. */
    get rows() {
        const stocked = new Set(this.expected.map((s) => itemKey(s.productId, s.lotNumber, s.serialNumber)));
        return [...(this.scans || [])].reverse().map((s) => ({
            ...s,
            canQty: !s.serial && !s.unknown,
            qtyLabel: 'Qty ' + s.quantity,
            detail: [s.catalogNumber, s.ident, s.expiry ? 'Exp ' + fmtDate(s.expiry) : ''].filter(Boolean).join(' · '),
            notExpected: !s.unknown && !stocked.has(itemKey(s.productId, s.lot, s.serial))
        }));
    }
    get isEmpty() { return !this.scans || this.scans.length === 0; }
    get countLabel() { const n = (this.scans || []).reduce((t, s) => t + (Number(s.quantity) || 0), 0); return n + (n === 1 ? ' unit' : ' units'); }

    // ---------- manual ----------
    handleToggleManual() {
        this.manualOpen = !this.manualOpen;
        this.notFoundCode = '';
        this.hintProductId = null;
        this.say('');
        if (this.manualOpen) this.focusManual();
    }
    focusManual() {
        Promise.resolve().then(() => { const i = this.template.querySelector('.manual-input'); if (i) i.focus(); });
    }
    handleManualKey(e) {
        if (e.key === 'Enter') {
            e.preventDefault();
            this.submitManual();
        }
    }
    handleManualFind() { this.submitManual(); }
    submitManual() {
        const input = this.template.querySelector('.manual-input');
        const raw = ((input && input.value) || '').trim();
        if (!raw || !this.editable) return;
        if (input) input.value = '';
        this.notFoundCode = '';
        this.say('');
        // a full barcode from a wedge scanner (or typed): same as a camera scan
        if (parseGs1(raw).isGs1) { this.addFromScan(raw, 'Scanner'); this.focusManual(); return; }

        const hint = this.hintProduct;
        if (hint) {
            this.hintProductId = null;
            const lot = hint.serialized ? null : raw, serial = hint.serialized ? raw : null;
            const row = matchStock(this.expected, hint.productId, lot, serial);
            this.addScan(hint, lot, serial, row ? row.expirationDate : null, 'Manual');
            this.focusManual();
            return;
        }
        // the location's stock as one "trunk": serial numbers win over lots (same rule as the ESS Add box)
        const hit = findStockByCode([{ ownerId: null, rows: this.expected }], raw, null);
        const product = hit ? this.catalog.find((c) => c.productId === hit.row.productId) : null;
        if (product) {
            this.addScan(product, hit.isSerial ? null : hit.row.lotNumber, hit.isSerial ? hit.row.serialNumber : null, hit.row.expirationDate, 'Manual');
            this.focusManual();
            return;
        }
        // a catalogue number, or a bare GTIN (EAN-13 / UPC-A / GTIN-14 typed or wedge-scanned): names the product only
        const named = resolveScan(raw, this.catalog).product;
        if (named) {
            this.hintProductId = named.productId;
            this.say(raw + ' is ' + named.name + '. Type its ' + (named.serialized ? 'serial' : 'lot') + ' number.', 'slds-text-color_weak');
            this.focusManual();
            return;
        }
        this.notFoundCode = raw;
        this.say(raw + " is not in this location's stock. Pick the product to count it.", 'msg_warning');
    }
    handlePickProduct(e) {
        const p = this.catalog.find((c) => c.productId === e.detail.value);
        const code = this.notFoundCode;
        this.notFoundCode = '';
        if (!p || !code) return;
        this.say('');
        this.addScan(p, p.serialized ? null : code, p.serialized ? code : null, null, 'Manual');
        this.focusManual();
    }
    handleManualCancel() {
        this.manualOpen = false;
        this.notFoundCode = '';
        this.hintProductId = null;
        this.say('');
    }

    // ---------- camera ----------
    handleCamera() { scanWithCamera((raw) => this.addFromScan(raw, 'Camera')).catch(() => {}); }

    addFromScan(raw, method) {
        if (!raw || !raw.trim()) return;
        const r = resolveScan(raw, this.catalog);
        if (r.unknown) {
            // demo_p_Lot_Number__c is Text(40): keep the first 40 characters of a long barcode
            this.addScan(null, r.raw.substring(0, 40), null, null, method);
            return;
        }
        let lot = r.lot, serial = r.serial;
        if (r.product.serialized && !serial && lot) { serial = lot; lot = null; }
        if (!lot && !serial) {
            // catalogue number or GS1 without lot / serial: ask for it in the Add box
            this.manualOpen = true;
            this.notFoundCode = '';
            this.hintProductId = r.product.productId;
            this.say(r.product.name + ': type its ' + (r.product.serialized ? 'serial' : 'lot') + ' number.', 'slds-text-color_weak');
            this.focusManual();
            return;
        }
        const row = matchStock(this.expected, r.product.productId, lot, serial);
        this.addScan(r.product, lot, serial, r.expiry || (row ? row.expirationDate : null), method);
    }

    /** product null = unknown barcode (lot holds the barcode text). Capture method: Camera / Scanner / Manual (restricted picklist). */
    addScan(product, lot, serial, expiry, method) {
        if (!this.editable) return;
        const fields = {
            demo_p_Product__c: product ? product.productId : null,
            demo_p_Lot_Number__c: lot,
            demo_p_Serial_Number__c: serial,
            demo_p_Expiration_Date__c: expiry || null,
            demo_p_Quantity__c: 1,
            demo_p_Capture_Method__c: method,
            demo_p_Client_Key__c: newKey()
        };
        this.fire('addscan', { fields });
    }

    // ---------- row edits ----------
    /** Qty of a lot row. An empty box while typing is left alone; the blur puts the saved value back if nothing valid was typed. */
    handleQty(e) {
        const q = parseInt(e.target.value, 10);
        if (!(q >= 1)) return;
        this.fire('updatescan', { key: e.target.dataset.key, fields: { demo_p_Quantity__c: q } });
    }
    handleQtyBlur(e) {
        const q = parseInt(e.target.value, 10);
        if (q >= 1) return;
        const s = (this.scans || []).find((x) => x.key === e.target.dataset.key);
        if (s) e.target.value = String(s.quantity);
    }
    handleDelete(e) { this.fire('deletescan', { key: e.currentTarget.dataset.key }); }
    handleRetry(e) { this.fire('retryscan', { key: e.currentTarget.dataset.key }); }
    handleRemove(e) { this.fire('removescan', { key: e.currentTarget.dataset.key }); }

    say(text, cls) { this.message = text; this.messageCls = cls || ''; }
    fire(name, detail) { this.dispatchEvent(new CustomEvent(name, { detail })); }
}
