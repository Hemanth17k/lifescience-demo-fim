/**
 * demo_p Audit review (Stage 6): client-side preview of counted vs current stock (works offline from primed data),
 * so the rep can rescan before submitting. The server snapshot at submit is what counts.
 */
import { LightningElement, api } from 'lwc';
import LightningConfirm from 'lightning/confirm';

const up = (x) => (x || '').trim().toUpperCase();
const keyOf = (productId, lot, serial) => (!productId ? 'UNKNOWN|' + up(lot) : serial ? productId + '|S|' + up(serial) : productId + '|L|' + up(lot));

export default class Demo_p_auditReview extends LightningElement {
    @api scope;
    @api scans = [];
    @api editable = false;

    get rows() {
        if (!this.scope) return [];
        const names = new Map(this.scope.catalog.map((c) => [c.productId, c.name]));
        const m = new Map();
        const row = (k, productId, lot, serial) => {
            if (!m.has(k)) m.set(k, { key: k, name: productId ? names.get(productId) || 'Product' : 'Unknown barcode',
                ident: serial ? 'SN ' + serial : productId ? 'Lot ' + (lot || '-') : lot, scanned: 0, expected: 0 });
            return m.get(k);
        };
        for (const s of this.scope.expected) row(keyOf(s.productId, s.lotNumber, s.serialNumber), s.productId, s.lotNumber, s.serialNumber).expected += Number(s.quantity);
        for (const s of this.scans || []) row(keyOf(s.productId, s.lot, s.serial), s.productId, s.lot, s.serial).scanned += Number(s.quantity);
        return [...m.values()].map((r) => {
            const d = r.scanned - r.expected;
            return { ...r, diff: d, label: d === 0 ? 'OK' : d < 0 ? d + ' missing' : '+' + d + ' extra',
                badgeClass: d < 0 ? 'slds-text-color_error' : 'slds-text-color_success' };
        });
    }
    get offRows() { return this.rows.filter((r) => r.diff !== 0); }
    get counted() { return (this.scans || []).reduce((s, r) => s + Number(r.quantity), 0); }
    get expectedUnits() { return (this.scope ? this.scope.expected : []).reduce((s, r) => s + Number(r.quantity), 0); }
    get matchCount() { return this.rows.length - this.offRows.length; }
    get offCount() { return this.offRows.length; }
    get cannotSubmit() { return !this.editable; }

    async handleSubmit() {
        const msg = this.offCount
            ? this.offCount + (this.offCount === 1 ? ' item differs' : ' items differ') + ' from the stock Salesforce has. Submit anyway? You can\'t add scans afterwards.'
            : 'Everything matches. Submit the audit? You can\'t add scans afterwards.';
        const ok = await LightningConfirm.open({ message: msg, label: 'Submit audit', theme: this.offCount ? 'warning' : 'success' });
        if (ok) this.dispatchEvent(new CustomEvent('submit'));
    }
}
