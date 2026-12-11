import { LightningElement, api } from 'lwc';

export default class Demo_p_essLines extends LightningElement {
    @api ctx;
    @api lines = [];
    @api editable = false;

    get reasonOptions() { return (this.ctx ? this.ctx.reasons : []).map((r) => ({ label: r, value: r })); }
    get rows() {
        return (this.lines || []).map((l) => ({ ...l, replenishDisabled: !this.editable || !l.inTrunk, notInTrunk: !l.inTrunk,
            priceLabel: l.noCharge ? 'No charge' : (l.unitPrice != null ? '$' + Number(l.unitPrice).toFixed(2) : '') }));
    }
    get isEmpty() { return !this.lines || this.lines.length === 0; }
    get disabled() { return !this.editable; }

    handleReason(e) { this.fire('updateline', { id: e.target.dataset.id, fields: { demo_p_Reason__c: e.detail.value } }); }
    handleReplenish(e) { this.fire('updateline', { id: e.target.dataset.id, fields: { demo_p_Replenish__c: e.target.checked } }); }
    handleDelete(e) { this.fire('deleteline', { id: e.target.dataset.id }); }
    fire(name, detail) { this.dispatchEvent(new CustomEvent(name, { detail })); }
}
