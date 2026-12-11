/**
 * demo_p Stage 5: Ship / Receive on a replenishment ProductRequest (back office).
 * Submitted --Ship--> In Progress (in transit) --Receive--> Received (+ stock rows in the trunk, bell to the rep).
 */
import { LightningElement, api } from 'lwc';
import { ShowToastEvent } from 'lightning/platformShowToastEvent';
import { CloseActionScreenEvent } from 'lightning/actions';
import { notifyRecordUpdateAvailable } from 'lightning/uiRecordApi';
import { RefreshEvent } from 'lightning/refresh';
import getState from '@salesforce/apex/demo_p_ReplenishmentController.getState';
import act from '@salesforce/apex/demo_p_ReplenishmentController.act';

export default class Demo_p_replenishmentAction extends LightningElement {
    _recordId;
    state;
    busy = false;

    @api
    get recordId() { return this._recordId; }
    set recordId(v) { this._recordId = v; if (v) this.load(); }

    async load() {
        try {
            this.state = await getState({ requestId: this._recordId });
        } catch (e) {
            this.toast('Could not load the request', this.msg(e), 'error');
        }
    }

    get unitWord() { return this.state && this.state.units === 1 ? 'unit' : 'units'; }
    get statusLabel() { return this.state && this.state.status === 'In Progress' ? 'In transit' : (this.state ? this.state.status : ''); }
    get nothingToDo() { return this.state && !this.state.canShip && !this.state.canReceive; }

    async handleAct(e) {
        const action = e.target.dataset.action;
        this.busy = true;
        try {
            const status = await act({ requestId: this._recordId, action });
            this.toast(action === 'SHIP' ? 'Shipped: in transit' : 'Received into the trunk', 'Request is now ' + (status === 'In Progress' ? 'In transit' : status) + '.', 'success');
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

    close() { this.dispatchEvent(new CloseActionScreenEvent()); }
    msg(e) { return (e && e.body && e.body.message) || (e && e.message) || 'Unknown error'; }
    toast(title, message, variant) { this.dispatchEvent(new ShowToastEvent({ title, message, variant })); }
}
