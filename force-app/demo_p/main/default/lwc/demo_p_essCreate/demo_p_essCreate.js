import { LightningElement, api, wire } from 'lwc';
import { NavigationMixin } from 'lightning/navigation';
import { CloseActionScreenEvent } from 'lightning/actions';
import { ShowToastEvent } from 'lightning/platformShowToastEvent';
import getMyHospitals from '@salesforce/apex/demo_p_EssCreateController.getMyHospitals';
import getCoOwnerCandidates from '@salesforce/apex/demo_p_EssCreateController.getCoOwnerCandidates';
import createEss from '@salesforce/apex/demo_p_EssCreateController.createEss';
import { isOnline } from 'c/demo_p_refreshLib';

/** New ESS (online only, D7): pick a hospital and optional co-owners. Opened from the hospital action or the tab. */
export default class Demo_p_essCreate extends NavigationMixin(LightningElement) {
    @api recordId; // hospital when opened from the Account action
    hospitals = [];
    candidates = [];
    accountId;
    coOwnerIds = [];
    busy = false;

    connectedCallback() { if (this.recordId) this.accountId = this.recordId; }

    @wire(getMyHospitals)
    handleHospitals(r) { if (r.data) this.hospitals = r.data.map((h) => ({ label: h.label, value: h.value })); }

    @wire(getCoOwnerCandidates, { accountId: '$accountId' })
    handleCand(r) { this.candidates = r.data ? r.data.map((c) => ({ label: c.label, value: c.value })) : []; }

    get offline() { return !isOnline(); }
    get hasCandidates() { return this.candidates.length > 0; }
    get createDisabled() { return !this.accountId || this.busy || this.offline; }

    handleHospital(e) { this.accountId = e.detail.value; this.coOwnerIds = []; }
    handleCoOwners(e) { this.coOwnerIds = e.detail.value; }
    handleCancel() { this.dispatchEvent(new CloseActionScreenEvent()); }

    async handleCreate() {
        this.busy = true;
        try {
            const visitId = await createEss({ accountId: this.accountId, coOwnerIds: this.coOwnerIds });
            this.dispatchEvent(new ShowToastEvent({ title: 'ESS created', variant: 'success' }));
            this.dispatchEvent(new CloseActionScreenEvent());
            this[NavigationMixin.Navigate]({ type: 'standard__recordPage', attributes: { recordId: visitId, objectApiName: 'Visit', actionName: 'view' } });
        } catch (err) {
            this.dispatchEvent(new ShowToastEvent({ title: 'Could not create the ESS', message: (err && err.body && err.body.message) || '', variant: 'error' }));
        } finally {
            this.busy = false;
        }
    }
}
