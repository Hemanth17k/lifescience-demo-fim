import { LightningElement, api } from 'lwc';
import { ShowToastEvent } from 'lightning/platformShowToastEvent';
import { resolveScan, matchStock, newKey, cameraAvailable, scanWithCamera } from 'c/demo_p_scanLib';

const DEFAULT_REASON = 'Invoice at Best Price - Charge';

export default class Demo_p_essAddProducts extends LightningElement {
    @api ctx;
    @api lines = [];
    @api editable = false;
    stockOwner;
    scanText = '';
    manualProduct;
    manualLotSerial = '';

    get owner() { return this.stockOwner || (this.ctx ? this.ctx.ownerId : null); }
    get stockOptions() { return (this.ctx ? this.ctx.trunks : []).map((t) => ({ label: t.label, value: t.ownerId })); }
    get showStockFrom() { return this.stockOptions.length > 1; }
    get trunk() { return (this.ctx ? this.ctx.trunks : []).find((t) => t.ownerId === this.owner); }
    get catalog() { return this.ctx ? this.ctx.catalog : []; }
    get productOptions() { return this.catalog.filter((c) => c.catalogNumber !== 'UNKNOWN').map((c) => ({ label: `${c.name} (${c.catalogNumber})`, value: c.productId })); }
    get hasCamera() { return cameraAvailable(); }
    get disabled() { return !this.editable; }
    get manualIsSerial() { const p = this.catalog.find((c) => c.productId === this.manualProduct); return p ? p.serialized : false; }
    get manualPlaceholder() { return this.manualIsSerial ? 'Serial number' : 'Lot number'; }

    handleStockFrom(e) { this.stockOwner = e.detail.value; }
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
    handleManualAdd() {
        const p = this.catalog.find((c) => c.productId === this.manualProduct);
        if (!p || !this.manualLotSerial) { this.toast('Pick a product and type its ' + (this.manualIsSerial ? 'serial' : 'lot'), '', 'warning'); return; }
        this.addLine(p, p.serialized ? null : this.manualLotSerial.trim(), p.serialized ? this.manualLotSerial.trim() : null, null);
        this.manualLotSerial = '';
    }

    addFromScan(raw, method) {
        if (!raw || !raw.trim()) return;
        const r = resolveScan(raw, this.catalog);
        if (r.unknown) {
            const unknown = this.catalog.find((c) => c.catalogNumber === 'UNKNOWN');
            if (!unknown) { this.toast('Unknown barcode', raw, 'error'); return; }
            this.addLine(unknown, r.raw.substring(0, 80), null, null, true);
            return;
        }
        let lot = r.lot, serial = r.serial;
        if (r.product.serialized && !serial && lot) { serial = lot; lot = null; }
        if (!lot && !serial) {
            // Catalogue number (or GS1 without lot/serial): pick the product below and ask for the lot / serial.
            this.manualProduct = r.product.productId;
            this.manualLotSerial = '';
            this.toast(r.product.name, 'Type its ' + (r.product.serialized ? 'serial' : 'lot') + ' number below, then Add.', 'info');
            Promise.resolve().then(() => { const i = this.template.querySelector('.manual-lot'); if (i) i.focus(); });
            return;
        }
        this.addLine(r.product, lot, serial, r.expiry);
    }

    addLine(product, lot, serial, expiry, isUnknown = false) {
        if (!this.editable) return;
        const up = (x) => (x || '').toUpperCase();
        if (serial && this.lines.some((l) => up(l.serial) === up(serial))) {
            this.toast('Already on this ESS', 'Serial ' + serial + ' is already a line.', 'error');
            return;
        }
        if (!serial && lot && !isUnknown && this.lines.some((l) => l.productId === product.productId && up(l.lot) === up(lot))) {
            this.toast('Same lot again', 'Lot ' + lot + ' is already on this ESS. Added another unit.', 'warning');
        }
        const stock = isUnknown ? null : matchStock(this.trunk ? this.trunk.rows : [], product.productId, lot, serial);
        if (!isUnknown && !stock) this.toast('Not in this trunk', product.name + ' isn\'t in ' + (this.trunk ? this.trunk.label : 'the trunk') + '. Added; it won\'t be replenished.', 'warning');
        const fields = {
            PricebookEntryId: product.pricebookEntryId,
            UnitPrice: product.price,
            demo_p_Lot_Number__c: lot,
            demo_p_Serial_Number__c: serial,
            demo_p_Expiration_Date__c: expiry || (stock ? stock.expirationDate : null),
            demo_p_Stock__c: stock ? stock.id : null,
            demo_p_Stock_Owner__c: this.owner,
            demo_p_Reason__c: DEFAULT_REASON,
            demo_p_Replenish__c: !!stock,
            demo_p_Client_Key__c: newKey()
        };
        this.dispatchEvent(new CustomEvent('addline', { detail: fields }));
    }

    toast(title, message, variant) { this.dispatchEvent(new ShowToastEvent({ title, message, variant })); }
}
