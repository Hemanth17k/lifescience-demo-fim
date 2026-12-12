/**
 * demo_p Audit tally card (Stage 6). Office (demo_p_Recon) types Recon per item and presses Run;
 * Diff updates as Recon is typed. Reps and ADs see the result read-only. Shown once the audit is submitted.
 * Online only, by design: this card sits on the Audit record page (not in the offline Open Audit quick action), the tally
 * is built by the server when the synced status becomes Submitted, and Run is an office step. Offline, load() fails
 * quietly (card hidden) and Run says it needs a connection instead of failing.
 */
import { LightningElement, api } from 'lwc';
import { ShowToastEvent } from 'lightning/platformShowToastEvent';
import { notifyRecordUpdateAvailable } from 'lightning/uiRecordApi';
import { RefreshEvent, registerRefreshHandler, unregisterRefreshHandler } from 'lightning/refresh';
const fmtDate = (d) => (d ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(d)) : '');
import getTally from '@salesforce/apex/demo_p_AuditTallyController.getTally';
import saveAndRun from '@salesforce/apex/demo_p_AuditTallyController.saveAndRun';
import { isOnline } from 'c/demo_p_refreshLib';

export default class Demo_p_auditTally extends LightningElement {
    _recordId;
    tally;
    edits = {};   // rowId -> recon
    busy = false;

    @api
    get recordId() { return this._recordId; }
    set recordId(v) { this._recordId = v; if (v) this.load(); }

    connectedCallback() { this.refreshHandlerId = registerRefreshHandler(this.template.host, this.handlePageRefresh.bind(this)); }
    disconnectedCallback() { if (this.refreshHandlerId) unregisterRefreshHandler(this.refreshHandlerId); }
    handlePageRefresh() { return this.load().then(() => true); }

    async load() {
        try {
            this.tally = await getTally({ visitId: this._recordId });
            this.edits = {};
        } catch (e) {
            this.tally = null;
        }
    }

    get show() { return !!(this.tally && this.tally.hasResult); }
    get rows() {
        return (this.tally ? this.tally.rows : []).map((r) => {
            const recon = this.edits[r.id] !== undefined ? this.edits[r.id] : r.recon;
            const diff = r.scanned + r.accounted + recon - r.expected;
            return { ...r, recon, diff, expiry: fmtDate(r.expiry), diffLabel: diff > 0 ? '+' + diff : String(diff),
                diffClass: 'slds-text-align_right ' + (diff === 0 ? 'slds-text-color_success' : 'slds-text-color_error slds-text-title_bold'),
                expiryClass: r.expired ? 'slds-text-color_error' : '' };
        });
    }
    get offNow() { return this.rows.filter((r) => r.diff !== 0).length; }
    get title() {
        if (!this.tally) return 'Audit tally';
        return 'Audit tally · ' + this.tally.status + (this.tally.offCount ? ' (' + this.tally.offCount + (this.tally.offCount === 1 ? ' item off)' : ' items off)') : '');
    }
    get runLabel() { return Object.keys(this.edits).length ? 'Save Recon & Run' : 'Run'; }

    handleRecon(e) {
        const v = e.target.value === '' || e.target.value === null ? 0 : parseInt(e.target.value, 10);
        this.edits = { ...this.edits, [e.target.dataset.id]: Number.isNaN(v) ? 0 : v };
    }

    async handleRun() {
        if (!isOnline()) {
            this.toast('Run needs a connection', 'The tally is built on the server once the audit has synced. Try again when you are online.', 'info');
            return;
        }
        this.busy = true;
        try {
            const changes = Object.entries(this.edits).map(([id, recon]) => ({ id, recon }));
            this.tally = await saveAndRun({ visitId: this._recordId, changes });
            this.edits = {};
            this.toast('Audit is ' + this.tally.status, this.tally.offCount ? this.tally.offCount + ' item(s) still off.' : 'Every item balances.',
                this.tally.offCount ? 'warning' : 'success');
            await notifyRecordUpdateAvailable([{ recordId: this._recordId }]);
            this.dispatchEvent(new RefreshEvent());
        } catch (err) {
            this.toast('Could not run the tally', (err && err.body && err.body.message) || (err && err.message) || 'Unknown error', 'error');
        } finally {
            this.busy = false;
        }
    }

    toast(title, message, variant) { this.dispatchEvent(new ShowToastEvent({ title, message, variant })); }
}
