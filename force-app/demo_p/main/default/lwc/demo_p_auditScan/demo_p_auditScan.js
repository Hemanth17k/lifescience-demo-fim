/**
 * demo_p Audit scan (Stage 6): same capture modes and scan library as the ESS. One scan = one row.
 * Lot items can carry a quantity; serial items are always 1 and can't be counted twice.
 * Unknown barcodes become a row with no product (the barcode text is kept), so the office sees them on the tally.
 */
import { LightningElement, api } from 'lwc';
import { ShowToastEvent } from 'lightning/platformShowToastEvent';
import { resolveScan, newKey, cameraAvailable, scanWithCamera } from 'c/demo_p_scanLib';

export default class Demo_p_auditScan extends LightningElement {
    @api scope;
    @api editable = false;
    _scans = [];
    scanText = '';
    manualProduct;
    manualLotSerial = '';
    manualQty = 1;

    @api
    get scans() { return this._scans; }
    set scans(v) { this._scans = (v || []).map((s) => ({ ...s, canQty: !s.serial && !s.unknown })); }

    get catalog() { return this.scope ? this.scope.catalog : []; }
    get productOptions() { return this.catalog.map((c) => ({ label: `${c.name} (${c.catalogNumber})`, value: c.productId })); }
    get hasCamera() { return cameraAvailable(); }
    get disabled() { return !this.editable; }
    get noScans() { return this._scans.length === 0; }
    get manualIsSerial() { const p = this.catalog.find((c) => c.productId === this.manualProduct); return p ? p.serialized : false; }
    get manualPlaceholder() { return this.manualIsSerial ? 'Serial number' : 'Lot number'; }
    get manualShowQty() { return !this.manualIsSerial; }

    handleScanText(e) { this.scanText = e.target.value; }
    handleScanKey(e) {
        if (e.key === 'Enter') {
            e.preventDefault();
            const raw = this.scanText;
            this.scanText = '';
            this.template.querySelector('.scan-input').value = '';
            this.addFromScan(raw, 'Scanner');
        }
    }
    handleCamera() { scanWithCamera((raw) => this.addFromScan(raw, 'Camera')).catch(() => {}); }
    handleManualProduct(e) { this.manualProduct = e.detail.value; }
    handleManualLot(e) { this.manualLotSerial = e.target.value; }
    handleManualQty(e) { this.manualQty = Number(e.target.value) || 1; }
    handleManualAdd() {
        const p = this.catalog.find((c) => c.productId === this.manualProduct);
        const t = (this.manualLotSerial || '').trim();
        if (!p || !t) { this.toast('Pick a product and type its ' + (this.manualIsSerial ? 'serial' : 'lot'), '', 'warning'); return; }
        this.addScan(p, p.serialized ? null : t, p.serialized ? t : null, null, 'Manual', p.serialized ? 1 : Math.max(1, this.manualQty));
        this.manualLotSerial = '';
        this.manualQty = 1;
    }

    addFromScan(raw, method) {
        if (!raw || !raw.trim()) return;
        const r = resolveScan(raw, this.catalog);
        if (r.unknown) {
            this.addScan(null, r.raw.substring(0, 40), null, null, method, 1);
            this.toast('Unknown barcode counted', 'The office will see it on the tally.', 'warning');
            return;
        }
        let lot = r.lot, serial = r.serial;
        if (r.product.serialized && !serial && lot) { serial = lot; lot = null; }
        if (!lot && !serial) {
            this.manualProduct = r.product.productId;
            this.manualLotSerial = '';
            this.toast(r.product.name, 'Type its ' + (r.product.serialized ? 'serial' : 'lot') + ' number below, then Add.', 'info');
            Promise.resolve().then(() => { const i = this.template.querySelector('.manual-lot'); if (i) i.focus(); });
            return;
        }
        this.addScan(r.product, lot, serial, r.expiry, method, 1);
    }

    addScan(product, lot, serial, expiry, method, qty) {
        if (!this.editable) return;
        const up = (x) => (x || '').toUpperCase();
        if (serial && this._scans.some((s) => up(s.serial) === up(serial))) {
            this.toast('Already counted', 'Serial ' + serial + ' is already on this audit.', 'error');
            return;
        }
        const fields = {
            demo_p_Product__c: product ? product.productId : null,
            demo_p_Lot_Number__c: lot,
            demo_p_Serial_Number__c: serial,
            demo_p_Expiration_Date__c: expiry,
            demo_p_Quantity__c: qty,
            demo_p_Capture_Method__c: method,
            demo_p_Client_Key__c: newKey()
        };
        this.dispatchEvent(new CustomEvent('addscan', { detail: fields }));
        if (product) this.toast('Counted', product.name + (serial ? ' · SN ' + serial : ' · Lot ' + lot), 'success');
    }

    handleQty(e) {
        const q = Math.max(1, Number(e.target.value) || 1);
        this.dispatchEvent(new CustomEvent('updatescan', { detail: { id: e.target.dataset.id, fields: { demo_p_Quantity__c: q } } }));
    }
    handleDelete(e) { this.dispatchEvent(new CustomEvent('deletescan', { detail: { id: e.target.dataset.id } })); }

    toast(title, message, variant) { this.dispatchEvent(new ShowToastEvent({ title, message, variant })); }
}
