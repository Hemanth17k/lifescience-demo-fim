import { LightningElement, api } from 'lwc';

export default class Demo_p_essReview extends LightningElement {
    @api ctx;
    @api lines = [];
    @api editable = false;
    @api saving = 0;   // writes still queued in the hub (Submit waits for them)
    @api failed = 0;   // adds that didn't save (Submit is blocked until retried or removed)

    get units() { return (this.lines || []).length; }
    get chargeTotal() {
        const t = (this.lines || []).filter((l) => !l.noCharge).reduce((s, l) => s + (Number(l.unitPrice) || 0), 0);
        return '$' + t.toFixed(2);
    }
    get approvalCount() { return (this.lines || []).filter((l) => l.needsApproval).length; }
    get notInTrunkCount() { return (this.lines || []).filter((l) => !l.inTrunk).length; }
    get replenishCount() { return (this.lines || []).filter((l) => l.replenish && l.inTrunk && !l.needsApproval).length; }
    get cannotSubmit() { return !this.editable || this.units === 0 || this.failed > 0; }
    get inTransit() { return this.ctx ? this.ctx.inTransit : 0; }
    get savingNote() { return this.saving > 0 ? 'Saving ' + this.saving + (this.saving === 1 ? ' change' : ' changes') + '. Submit waits for them.' : ''; }
    get failedNote() { return this.failed > 0 ? this.failed + (this.failed === 1 ? ' line' : ' lines') + ' did not save. Retry or remove ' + (this.failed === 1 ? 'it' : 'them') + ' on Add Products.' : ''; }
    handleSubmit() { this.dispatchEvent(new CustomEvent('submit')); }
}
