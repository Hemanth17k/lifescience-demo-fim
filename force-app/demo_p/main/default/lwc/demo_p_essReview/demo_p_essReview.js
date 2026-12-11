import { LightningElement, api } from 'lwc';

export default class Demo_p_essReview extends LightningElement {
    @api ctx;
    @api lines = [];
    @api editable = false;

    get units() { return (this.lines || []).length; }
    get chargeTotal() {
        const t = (this.lines || []).filter((l) => !l.noCharge).reduce((s, l) => s + (Number(l.unitPrice) || 0), 0);
        return '$' + t.toFixed(2);
    }
    get approvalCount() { return (this.lines || []).filter((l) => l.needsApproval).length; }
    get notInTrunkCount() { return (this.lines || []).filter((l) => !l.inTrunk).length; }
    get replenishCount() { return (this.lines || []).filter((l) => l.replenish && !l.needsApproval).length; }
    get cannotSubmit() { return !this.editable || this.units === 0; }
    get inTransit() { return this.ctx ? this.ctx.inTransit : 0; }
    handleSubmit() { this.dispatchEvent(new CustomEvent('submit')); }
}
