import { LightningElement, api, wire } from 'lwc';
import { refreshApex } from '@salesforce/apex';
import { ShowToastEvent } from 'lightning/platformShowToastEvent';
import getEssContext from '@salesforce/apex/demo_p_EssController.getEssContext';
import getCoOwnerCandidates from '@salesforce/apex/demo_p_EssCreateController.getCoOwnerCandidates';
import addCoOwners from '@salesforce/apex/demo_p_EssCreateController.addCoOwners';
import removeCoOwner from '@salesforce/apex/demo_p_EssCreateController.removeCoOwner';
import { isOnline } from 'c/demo_p_refreshLib';

/** ESS co-owners (D22): list for everyone; add / remove for the creator, online, while the ESS is open. */
export default class Demo_p_essCoOwners extends LightningElement {
    @api recordId;
    ctxWire;
    ctx;
    candidates = [];
    picked;
    busy = false;

    @wire(getEssContext, { visitId: '$recordId' })
    handleCtx(r) { this.ctxWire = r; if (r.data) this.ctx = r.data; }

    @wire(getCoOwnerCandidates, { accountId: '$accountId' })
    handleCand(r) { if (r.data) this.candidates = r.data; }

    get accountId() { return this.ctx ? this.ctx.accountId : undefined; }
    get coOwners() { return this.ctx ? this.ctx.coOwners : []; }
    get isEmpty() { return this.coOwners.length === 0; }
    get canEdit() { return !!(this.ctx && this.ctx.isCreator && this.ctx.isOpen && isOnline()); }
    get options() {
        const have = new Set(this.coOwners.map((c) => c.userId));
        return this.candidates.filter((c) => !have.has(c.value) && c.value !== (this.ctx && this.ctx.ownerId)).map((c) => ({ label: c.label, value: c.value }));
    }
    get addDisabled() { return !this.picked || this.busy; }

    handlePick(e) { this.picked = e.detail.value; }
    async handleAdd() { await this.run(() => addCoOwners({ visitId: this.recordId, userIds: [this.picked] }), 'Co-owner added'); this.picked = null; }
    async handleRemove(e) { await this.run(() => removeCoOwner({ coOwnerId: e.target.dataset.id }), 'Co-owner removed'); }

    async run(fn, ok) {
        this.busy = true;
        try {
            await fn();
            this.toast(ok, '', 'success');
            await refreshApex(this.ctxWire);
        } catch (err) {
            this.toast('Could not change co-owners', (err && err.body && err.body.message) || '', 'error');
        } finally {
            this.busy = false;
        }
    }
    toast(title, message, variant) { this.dispatchEvent(new ShowToastEvent({ title, message, variant })); }
}
