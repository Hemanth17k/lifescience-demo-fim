/**
 * demo_p ESS "Add Products" tab: capture units and edit the lines (reason for charge, delete).
 * - Scan: phone camera, multi-scan (c/demo_p_scanLib). Every scan becomes one line at once; the hub saves it in the background.
 * - Add: a Lot / Serial input. Found in a primed trunk (mine or a co-owner's) -> line for that stock's product.
 *   Not found -> pick the product from the primed catalogue -> line marked "Not in TS Inventory".
 *   "In TS Inventory" (2026-12-13, user decision) = the lot / serial is present in the trunk at all, any quantity (a used-up
 *   row with quantity 0 too). A line takes no unit from the trunk and links no stock row (demo_p_Stock__c stays empty); it
 *   only records the trunk it is from (demo_p_Stock_Owner__c), where its replenishment goes.
 *   A full barcode typed or wedge-scanned into the same input is handled like a camera scan.
 * Duplicate rules (same serial blocked, same lot warned) are checked by the hub, which sees lines of the same scan batch.
 * No server calls here: everything matches the primed getEssContext data, so it works offline.
 */
import { LightningElement, api } from 'lwc';
import { resolveScan, parseGs1, findStockInTrunks, findTrunkStockByCode, newKey, cameraAvailable, scanWithCamera } from 'c/demo_p_scanLib';

const DEFAULT_REASON = 'Invoice at Best Price - Charge';

export default class Demo_p_essAddProducts extends LightningElement {
    @api ctx;
    @api lines = [];
    @api editable = false;
    @api notice;          // { text, cls } from the hub: last add / duplicate result
    stockOwner;
    manualOpen = false;
    notFoundCode = '';    // lot / serial typed that no trunk has: waiting for the product
    hintProductId = null; // product of a catalogue-number / GTIN-only scan: the next lot / serial is for it
    message = '';
    messageCls = '';

    get owner() { return this.stockOwner || (this.ctx ? this.ctx.ownerId : null); }
    get trunks() { return this.ctx ? this.ctx.trunks : []; }
    get stockOptions() { return this.trunks.map((t) => ({ label: t.label, value: t.ownerId })); }
    get showStockFrom() { return this.stockOptions.length > 1; }
    get catalog() { return this.ctx ? this.ctx.catalog : []; }
    get productOptions() { return this.catalog.filter((c) => c.catalogNumber !== 'UNKNOWN').map((c) => ({ label: `${c.name} (${c.catalogNumber})`, value: c.productId })); }
    get reasonOptions() { return (this.ctx ? this.ctx.reasons : []).map((r) => ({ label: r, value: r })); }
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
        return [...(this.lines || [])].reverse().map((l) => ({
            ...l,
            notInTs: !l.inTrunk,
            priceLabel: l.noCharge ? 'No charge' : '$' + Number(l.unitPrice || 0).toFixed(2)
        }));
    }
    get isEmpty() { return !this.lines || this.lines.length === 0; }
    get countLabel() { const n = (this.lines || []).length; return n + (n === 1 ? ' unit' : ' units'); }

    handleStockFrom(e) { this.stockOwner = e.detail.value; }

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
        if (parseGs1(raw).isGs1) { this.addFromScan(raw); this.focusManual(); return; }

        const hint = this.hintProduct;
        if (hint) {
            this.hintProductId = null;
            const lot = hint.serialized ? null : raw, serial = hint.serialized ? raw : null;
            this.addLine(hint, lot, serial, null, findStockInTrunks(this.trunks, hint.productId, lot, serial, this.owner));
            this.focusManual();
            return;
        }
        const hit = findTrunkStockByCode(this.trunks, raw, this.owner);
        const product = hit ? this.catalog.find((c) => c.productId === hit.row.productId) : null;
        if (product) {
            this.addLine(product, hit.isSerial ? null : hit.row.lotNumber, hit.isSerial ? hit.row.serialNumber : null, hit.row.expirationDate, hit);
            this.focusManual();
            return;
        }
        // a catalogue number, or a bare GTIN (EAN-13 / UPC-A / GTIN-14 typed or wedge-scanned): names the product only
        const named = resolveScan(raw, this.catalog).product;
        if (named && named.catalogNumber !== 'UNKNOWN') {
            this.hintProductId = named.productId;
            this.say(raw + ' is ' + named.name + '. Type its ' + (named.serialized ? 'serial' : 'lot') + ' number.', 'slds-text-color_weak');
            this.focusManual();
            return;
        }
        this.notFoundCode = raw;
        this.say(raw + ' is not in TS Inventory. Pick the product to add it.', 'slds-text-color_warning');
    }
    handlePickProduct(e) {
        const p = this.catalog.find((c) => c.productId === e.detail.value);
        const code = this.notFoundCode;
        this.notFoundCode = '';
        if (!p || !code) return;
        this.say('');
        this.addLine(p, p.serialized ? null : code, p.serialized ? code : null, null, null);
        this.focusManual();
    }
    handleManualCancel() {
        this.manualOpen = false;
        this.notFoundCode = '';
        this.hintProductId = null;
        this.say('');
    }

    // ---------- camera ----------
    handleCamera() { scanWithCamera((raw) => this.addFromScan(raw)).catch(() => {}); }

    addFromScan(raw) {
        if (!raw || !raw.trim()) return;
        const r = resolveScan(raw, this.catalog);
        if (r.unknown) {
            const unknown = this.catalog.find((c) => c.catalogNumber === 'UNKNOWN');
            if (!unknown) { this.say('Unknown barcode: ' + raw, 'slds-text-color_error'); return; }
            // OrderItem.demo_p_Lot_Number__c is Text(40): a longer barcode failed to save ("data value too large")
            this.addLine(unknown, r.raw.substring(0, 40), null, null, null, true);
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
        this.addLine(r.product, lot, serial, r.expiry, findStockInTrunks(this.trunks, r.product.productId, lot, serial, this.owner));
    }

    /**
     * hit = { row, trunk } from a primed trunk (any quantity), or null (line marked Not in TS Inventory; still replenished, to the
     * stock owner's trunk). No demo_p_Stock__c (2026-12-13): a line no longer links or takes a stock row.
     */
    addLine(product, lot, serial, expiry, hit, isUnknown = false) {
        if (!this.editable) return;
        const fields = {
            PricebookEntryId: product.pricebookEntryId,
            UnitPrice: product.price,
            demo_p_Lot_Number__c: lot,
            demo_p_Serial_Number__c: serial,
            demo_p_Expiration_Date__c: expiry || (hit ? hit.row.expirationDate : null),
            // the trunk the unit was found in: the submit checks the lot / serial is there (In TS) and replenishes that trunk
            demo_p_Stock_Owner__c: hit ? hit.trunk.ownerId : this.owner,
            demo_p_Reason__c: DEFAULT_REASON,
            demo_p_Replenish__c: !isUnknown, // every real product replenishes by default; unmatched barcodes never
            demo_p_Client_Key__c: newKey()
        };
        this.fire('addline', { fields, productId: product.productId, unknown: isUnknown });
    }

    // ---------- line edits ----------
    handleReason(e) { this.fire('updateline', { key: e.target.dataset.key, fields: { demo_p_Reason__c: e.detail.value } }); }
    handleDelete(e) { this.fire('deleteline', { key: e.currentTarget.dataset.key }); }
    handleRetry(e) { this.fire('retryline', { key: e.currentTarget.dataset.key }); }
    handleRemove(e) { this.fire('removeline', { key: e.currentTarget.dataset.key }); }

    say(text, cls) { this.message = text; this.messageCls = cls || ''; }
    fire(name, detail) { this.dispatchEvent(new CustomEvent(name, { detail })); }
}
