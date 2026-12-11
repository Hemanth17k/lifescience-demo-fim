/**
 * demo_p Stage 5: AD (or Back Office) decides each line that asks for free replacement stock.
 * Shown only to someone who can decide, while lines are pending. Online only; reads are not cached.
 */
import { LightningElement, api } from 'lwc';
import { ShowToastEvent } from 'lightning/platformShowToastEvent';
import { notifyRecordUpdateAvailable } from 'lightning/uiRecordApi';
import { RefreshEvent } from 'lightning/refresh';
import getPending from '@salesforce/apex/demo_p_EssApprovalController.getPending';
import decide from '@salesforce/apex/demo_p_EssApprovalController.decide';

export default class Demo_p_essApprovalDecision extends LightningElement {
    _recordId;
    state;
    choices = {};   // lineId -> 'approve' | 'reject'
    comments = {};  // lineId -> text
    busy = false;
    options = [{ label: 'Approve', value: 'approve' }, { label: 'Reject', value: 'reject' }];

    @api
    get recordId() { return this._recordId; }
    set recordId(v) { this._recordId = v; if (v) this.load(); }

    async load() {
        try {
            this.state = await getPending({ visitId: this._recordId });
        } catch (e) {
            this.state = null;
        }
    }

    get show() { return !!(this.state && this.state.canDecide && this.state.pending.length); }
    get title() { const n = this.state ? this.state.pending.length : 0; return n + (n === 1 ? ' line needs' : ' lines need') + ' your decision'; }
    get rows() {
        return (this.state ? this.state.pending : []).map((r) => ({
            ...r, choice: this.choices[r.id] || null, comment: this.comments[r.id] || '',
            priceLabel: r.listPrice == null ? '-' : '$' + Number(r.listPrice).toFixed(2)
        }));
    }
    get decidedCount() { return Object.values(this.choices).filter(Boolean).length; }
    get saveLabel() { const n = this.decidedCount; return n ? 'Save ' + n + (n === 1 ? ' decision' : ' decisions') : 'Save decisions'; }
    get saveDisabled() { return this.busy || this.decidedCount === 0; }

    handleChoice(e) { this.choices = { ...this.choices, [e.target.dataset.id]: e.detail.value }; }
    handleComment(e) { this.comments = { ...this.comments, [e.target.dataset.id]: e.target.value }; }

    async handleSave() {
        const decisions = Object.keys(this.choices).filter((id) => this.choices[id])
            .map((id) => ({ lineId: id, approve: this.choices[id] === 'approve', comment: this.comments[id] || null }));
        this.busy = true;
        try {
            const r = await decide({ visitId: this._recordId, decisions });
            const parts = [];
            if (r.approved) parts.push(r.approved + ' approved');
            if (r.rejected) parts.push(r.rejected + ' rejected');
            this.toast('Decisions saved', parts.join(', ') + (r.stillPending ? ' · ' + r.stillPending + ' still waiting' : ''), 'success');
            this.choices = {};
            this.comments = {};
            await this.load();
            await notifyRecordUpdateAvailable([{ recordId: this._recordId }]);
            this.dispatchEvent(new RefreshEvent());
        } catch (e) {
            this.toast('Could not save the decisions', (e && e.body && e.body.message) || 'Unknown error', 'error');
        } finally {
            this.busy = false;
        }
    }

    toast(title, message, variant) { this.dispatchEvent(new ShowToastEvent({ title, message, variant })); }
}
