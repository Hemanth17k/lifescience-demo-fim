import { LightningElement, api, wire } from 'lwc';
import { NavigationMixin } from 'lightning/navigation';
import { CloseActionScreenEvent } from 'lightning/actions';
import { ShowToastEvent } from 'lightning/platformShowToastEvent';
import getMyHospitals from '@salesforce/apex/demo_p_EssCreateController.getMyHospitals';
import getCoOwnerCandidates from '@salesforce/apex/demo_p_EssCreateController.getCoOwnerCandidates';
import createForm from '@salesforce/apex/demo_p_EssCreateController.createForm';
import { isOnline } from 'c/demo_p_refreshLib';

/** Local today as YYYY-MM-DD (toISOString would give the UTC date). */
function today() {
    const d = new Date();
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/**
 * New Form (online only, D7): hospital, date, optional co-owners, type, notes and patient details.
 * Opened from the hospital action (hospital preset) or the tab. After create it shows a summary with Open / New Form.
 */
export default class Demo_p_essCreate extends NavigationMixin(LightningElement) {
    @api recordId; // hospital when opened from the Account action
    hospitals = [];
    candidates = [];
    accountId;
    visitDate = today();
    coOwnerIds = [];
    formType = '';
    notes = '';
    patientDetails = '';
    busy = false;
    created; // result of createForm: { visitId, visitName, visitDate, hospital, coOwners }

    connectedCallback() { if (this.recordId) this.accountId = this.recordId; }

    @wire(getMyHospitals)
    handleHospitals(r) { if (r.data) this.hospitals = r.data.map((h) => ({ label: h.label, value: h.value })); }

    @wire(getCoOwnerCandidates, { accountId: '$accountId' })
    handleCand(r) { this.candidates = r.data ? r.data.map((c) => ({ label: c.label, value: c.value })) : []; }

    get offline() { return !isOnline(); }
    get hasCandidates() { return !!this.accountId && this.candidates.length > 0; }
    get createDisabled() { return !this.accountId || !this.visitDate || this.busy || this.offline; }
    get hasCreatedCoOwners() { return !!(this.created && this.created.coOwners && this.created.coOwners.length); }
    get createdCoOwners() { return this.hasCreatedCoOwners ? this.created.coOwners.join(', ') : ''; }

    handleHospital(e) { this.accountId = e.detail.value; this.coOwnerIds = []; }
    handleDate(e) { this.visitDate = e.detail.value; }
    handleCoOwners(e) { this.coOwnerIds = e.detail.value; }
    handleFormType(e) { this.formType = e.detail.value; }
    handleNotes(e) { this.notes = e.detail.value; }
    handlePatientDetails(e) { this.patientDetails = e.detail.value; }
    handleCancel() { this.dispatchEvent(new CloseActionScreenEvent()); }

    async handleCreate() {
        this.busy = true;
        try {
            this.created = await createForm({
                accountId: this.accountId, visitDate: this.visitDate, coOwnerIds: this.coOwnerIds,
                formType: this.formType, notes: this.notes, patientDetails: this.patientDetails
            });
        } catch (err) {
            this.dispatchEvent(new ShowToastEvent({ title: 'Could not create the ESS', message: (err && err.body && err.body.message) || '', variant: 'error' }));
        } finally {
            this.busy = false;
        }
    }

    handleOpen() {
        const visitId = this.created.visitId;
        this.dispatchEvent(new CloseActionScreenEvent());
        this[NavigationMixin.Navigate]({ type: 'standard__recordPage', attributes: { recordId: visitId, objectApiName: 'Visit', actionName: 'view' } });
    }

    /** Start another form; the hospital action keeps its hospital. */
    handleNewForm() {
        this.created = undefined;
        this.accountId = this.recordId || undefined;
        this.visitDate = today();
        this.coOwnerIds = [];
        this.formType = '';
        this.notes = '';
        this.patientDetails = '';
    }
}
