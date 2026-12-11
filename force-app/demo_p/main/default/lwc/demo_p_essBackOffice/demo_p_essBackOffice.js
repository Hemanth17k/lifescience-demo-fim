/**
 * demo_p Stage 5: Back Office action on an ESS. Shows only the steps valid now
 * (PO Pending -> PO Processed -> Close; Discard for demo_p_Admin). Rules are enforced on the server.
 */
import { LightningElement, api } from 'lwc';
import { ShowToastEvent } from 'lightning/platformShowToastEvent';
import { CloseActionScreenEvent } from 'lightning/actions';
import { notifyRecordUpdateAvailable } from 'lightning/uiRecordApi';
import { RefreshEvent } from 'lightning/refresh';
import getState from '@salesforce/apex/demo_p_EssBackOfficeController.getState';
import apply from '@salesforce/apex/demo_p_EssBackOfficeController.apply';
import actOnRequest from '@salesforce/apex/demo_p_EssBackOfficeController.actOnRequest';

export default class Demo_p_essBackOffice extends LightningElement {
    _recordId;
    state;
    busy = false;

    @api
    get recordId() { return this._recordId; }
    set recordId(v) { this._recordId = v; if (v) this.load(); }

    async load() {
        try {
            this.state = await getState({ visitId: this._recordId });
        } catch (e) {
            this.toast('Could not load the ESS', this.msg(e), 'error');
        }
    }

    get choices() { return (this.state ? this.state.choices : []).map((c) => ({ ...c, variant: c.destructive ? 'destructive' : 'brand' })); }
    get noRequests() { return !(this.state && this.state.requests && this.state.requests.length); }
    get noChoices() { return this.choices.length === 0; }
    get pendingNote() {
        const p = this.state ? this.state.pendingLines : 0;
        return p ? ' ' + p + (p === 1 ? ' line still waits' : ' lines still wait') + ' for the AD.' : '';
    }

    async handleChoice(e) {
        const choice = e.target.dataset.value;
        this.busy = true;
        try {
            const status = await apply({ visitId: this._recordId, choice });
            this.toast('ESS is now ' + status, '', 'success');
            await notifyRecordUpdateAvailable([{ recordId: this._recordId }]);
            this.dispatchEvent(new RefreshEvent());
            this.close();
        } catch (err) {
            this.toast('Could not do that', this.msg(err), 'error');
            this.load();
        } finally {
            this.busy = false;
        }
    }

    /** Ship / Receive a replenishment request of this ESS; the panel stays open so the next step can follow. */
    async handleRequest(e) {
        const { id, action } = e.target.dataset;
        this.busy = true;
        try {
            const status = await actOnRequest({ visitId: this._recordId, requestId: id, action });
            this.toast(action === 'SHIP' ? 'Shipped: in transit' : 'Received into the trunk', 'Request is now ' + (status === 'In Progress' ? 'In transit' : status) + '.', 'success');
            await this.load();
            this.dispatchEvent(new RefreshEvent());
        } catch (err) {
            this.toast('Could not do that', this.msg(err), 'error');
            this.load();
        } finally {
            this.busy = false;
        }
    }

    close() { this.dispatchEvent(new CloseActionScreenEvent()); }
    msg(e) { return (e && e.body && e.body.message) || (e && e.message) || 'Unknown error'; }
    toast(title, message, variant) { this.dispatchEvent(new ShowToastEvent({ title, message, variant })); }
}
