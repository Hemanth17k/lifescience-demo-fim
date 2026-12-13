/**
 * demo_p Stage 6: "Create Audit" on a Location (Recon Admin). Assignee defaults to the Location owner.
 * The assignee gets a bell from the server.
 */
import { LightningElement, api } from 'lwc';
import { NavigationMixin } from 'lightning/navigation';
import { ShowToastEvent } from 'lightning/platformShowToastEvent';
import { CloseActionScreenEvent } from 'lightning/actions';
import getDefaults from '@salesforce/apex/demo_p_AuditCreateController.getDefaults';
import create from '@salesforce/apex/demo_p_AuditCreateController.create';

export default class Demo_p_auditCreate extends NavigationMixin(LightningElement) {
    _recordId;
    d;
    assigneeId;
    dueDate;
    busy = false;

    @api
    get recordId() { return this._recordId; }
    set recordId(v) { this._recordId = v; if (v) this.load(); }

    async load() {
        try {
            this.d = await getDefaults({ locationId: this._recordId });
            this.assigneeId = this.d.assigneeId;
            this.dueDate = this.d.dueDate;
        } catch (e) {
            this.toast('Could not load the location', this.msg(e), 'error');
        }
    }

    get blocked() {
        if (!this.d) return '';
        if (!this.d.allowed) return 'Only Recon Admin can create audits.';
        if (!this.d.auditable) return 'Only Field Inventory trunks and hospital consignment locations can be audited.';
        return '';
    }
    get cannotCreate() { return !this.d || !!this.blocked || !this.assigneeId || this.busy; }

    handleAssignee(e) { this.assigneeId = e.detail.value; }
    handleDue(e) { this.dueDate = e.target.value; }

    async handleCreate() {
        this.busy = true;
        try {
            const id = await create({ locationId: this._recordId, dueDate: this.dueDate, assigneeId: this.assigneeId });
            this.toast('Audit created', 'The assignee has been notified.', 'success');
            // Open the new audit Visit, then close the action (navigate first: once the action closes, this component is torn down).
            if (id) {
                this[NavigationMixin.Navigate]({ type: 'standard__recordPage', attributes: { recordId: id, objectApiName: 'Visit', actionName: 'view' } });
            }
            this.close();
        } catch (err) {
            this.toast('Could not create the audit', this.msg(err), 'error');
        } finally {
            this.busy = false;
        }
    }

    close() { this.dispatchEvent(new CloseActionScreenEvent()); }
    msg(e) { return (e && e.body && e.body.message) || (e && e.message) || 'Unknown error'; }
    toast(title, message, variant) { this.dispatchEvent(new ShowToastEvent({ title, message, variant })); }
}
