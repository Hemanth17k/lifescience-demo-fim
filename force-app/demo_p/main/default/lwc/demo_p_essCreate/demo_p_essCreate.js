import { LightningElement, api, wire } from 'lwc';
import { NavigationMixin, CurrentPageReference } from 'lightning/navigation';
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

/** Identifies the page we are on, so a change means the user navigated (left or came back). */
function pageKey(ref) {
    if (!ref) return '';
    const a = ref.attributes || {};
    return [ref.type, a.apiName, a.recordId, a.objectApiName, a.actionName].join('|');
}

/**
 * New ESS (online only, D7): hospital and date (required), optional co-owners, type, notes and patient details.
 * Opened from the tab, or from the hospital action (hospital preset, Cancel/Open close the action).
 * One server call (createForm) returns everything the "Visit is scheduled" panel shows.
 * The form is cleared by Cancel and whenever the user leaves the page and comes back:
 * connected/disconnected callbacks cover a re-created component, the CurrentPageReference wire covers a cached (kept-alive) one.
 */
export default class Demo_p_essCreate extends NavigationMixin(LightningElement) {
    hospitals = [];
    candidates = [];
    accountId;
    visitDate;
    defaultDate;
    coOwnerIds = [];
    formType = '';
    notes = '';
    patientDetails = '';
    busy = false;
    created; // result of createForm: { visitId, visitName, visitDate, hospital, coOwners }
    gen = 0; // bumped by reset(); re-creates the inputs (clears validation messages) and drops late results
    lastPageKey;
    lastPageState;
    _recordId;

    /** Hospital when opened from the Account action (may arrive after connectedCallback). */
    @api
    get recordId() { return this._recordId; }
    set recordId(v) {
        this._recordId = v;
        if (v && !this.hasData && !this.created) this.accountId = v;
    }

    connectedCallback() { this.reset(); }
    disconnectedCallback() { this.reset(); }

    /**
     * Leaving or returning: a cached page is told about the page the user went to (key changes), or is re-sent
     * its own reference on return (same key and state). Same page with a different state is an in-page URL change: keep typing.
     */
    @wire(CurrentPageReference)
    handlePageRef(ref) {
        const key = pageKey(ref);
        const state = JSON.stringify((ref && ref.state) || {});
        if (this.lastPageKey !== undefined && (key !== this.lastPageKey || state === this.lastPageState)) this.reset();
        this.lastPageKey = key;
        this.lastPageState = state;
    }

    @wire(getMyHospitals)
    handleHospitals(r) { if (r.data) this.hospitals = r.data.map((h) => ({ label: h.label, value: h.value })); }

    @wire(getCoOwnerCandidates, { accountId: '$accountId' })
    handleCand(r) { this.candidates = r.data ? r.data.map((c) => ({ label: c.label, value: c.value })) : []; }

    /** Back to the empty initial state (the hospital action keeps its hospital). */
    reset() {
        this.gen += 1;
        this.busy = false;
        this.created = undefined;
        this.accountId = this._recordId || undefined;
        this.defaultDate = today();
        this.visitDate = this.defaultDate;
        this.coOwnerIds = [];
        this.formType = '';
        this.notes = '';
        this.patientDetails = '';
    }

    get isAction() { return !!this._recordId; }
    get formKeys() { return [{ key: 'form-' + this.gen }]; }
    get offline() { return !isOnline(); }
    get hasCandidates() { return !!this.accountId && this.candidates.length > 0; }
    /** Anything the user entered; the preset hospital and the default date alone don't count. */
    get hasData() {
        return (!!this.accountId && this.accountId !== this._recordId) || (this.visitDate || '') !== this.defaultDate ||
            (this.coOwnerIds || []).length > 0 || !!(this.formType || '').trim() || !!(this.notes || '').trim() || !!(this.patientDetails || '').trim();
    }
    get cancelDisabled() { return this.busy || (!this.hasData && !this.isAction); }
    get createDisabled() { return this.busy || this.offline || !this.accountId || !this.visitDate; }
    get createLabel() { return this.busy ? 'Creating…' : 'Create ESS'; }
    get hasCreatedCoOwners() { return !!(this.created && this.created.coOwners && this.created.coOwners.length); }
    get createdCoOwners() { return this.hasCreatedCoOwners ? this.created.coOwners.join(', ') : ''; }

    handleHospital(e) { this.accountId = e.detail.value; this.coOwnerIds = []; }
    handleDate(e) { this.visitDate = e.detail.value || ''; }
    handleCoOwners(e) { this.coOwnerIds = e.detail.value; }
    handleFormType(e) { this.formType = e.detail.value; }
    handleNotes(e) { this.notes = e.detail.value; }
    handlePatientDetails(e) { this.patientDetails = e.detail.value; }

    handleCancel() {
        this.reset();
        if (this.isAction) this.dispatchEvent(new CloseActionScreenEvent());
    }

    async handleCreate() {
        if (this.createDisabled) return;
        const gen = this.gen;
        this.busy = true;
        try {
            const res = await createForm({
                accountId: this.accountId, visitDate: this.visitDate, coOwnerIds: this.coOwnerIds,
                formType: this.formType, notes: this.notes, patientDetails: this.patientDetails
            });
            if (gen === this.gen) {
                this.created = res;
            } else {
                // the user left the page while saving: the form is already cleared, so just confirm
                this.dispatchEvent(new ShowToastEvent({ title: `ESS ${res.visitName} created`, variant: 'success' }));
            }
        } catch (err) {
            this.dispatchEvent(new ShowToastEvent({ title: 'Could not create the ESS', message: (err && err.body && err.body.message) || '', variant: 'error' }));
        } finally {
            if (gen === this.gen) this.busy = false;
        }
    }

    handleOpen() {
        const visitId = this.created.visitId;
        if (this.isAction) this.dispatchEvent(new CloseActionScreenEvent());
        this[NavigationMixin.Navigate]({ type: 'standard__recordPage', attributes: { recordId: visitId, objectApiName: 'Visit', actionName: 'view' } });
    }
}
