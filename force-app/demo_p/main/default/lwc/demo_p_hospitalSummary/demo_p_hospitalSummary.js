import { LightningElement, api, wire } from 'lwc';
import { NavigationMixin } from 'lightning/navigation';
import getSummary from '@salesforce/apex/demo_p_HospitalSummaryController.getSummary';
import { refreshSilently, onReconnect, isOnline } from 'c/demo_p_refreshLib';

export default class Demo_p_hospitalSummary extends NavigationMixin(LightningElement) {
    @api recordId;
    wired;
    data;
    error;
    refreshing = false;
    offline = !isOnline();
    unsubscribe;
    didInitialRefresh = false;

    @wire(getSummary, { accountId: '$recordId' })
    handle(result) {
        this.wired = result;
        if (!this.didInitialRefresh && (result.data || result.error)) {
            // first answer may come from the offline cache: refresh it silently once
            this.didInitialRefresh = true;
            Promise.resolve().then(() => this.refresh());
        }
        if (result.data) {
            this.data = result.data;
            this.error = undefined;
        } else if (result.error && !this.data) {
            this.error = result.error;
        }
    }

    connectedCallback() {
        this.unsubscribe = onReconnect(() => this.refresh());
    }
    disconnectedCallback() {
        if (this.unsubscribe) this.unsubscribe();
    }

    async refresh() {
        this.offline = !isOnline();
        if (this.offline || !this.wired) return;
        this.refreshing = true;
        await refreshSilently({ key: 'hospitalSummary', wiredResults: [this.wired] });
        this.refreshing = false;
        this.offline = !isOnline();
    }

    get servedAt() {
        return this.data?.servedAt;
    }
    get hasData() {
        return !!this.data;
    }
    get expiredClass() {
        return 'slds-text-heading_medium' + (this.data?.expiredUnits > 0 ? ' slds-text-color_error' : '');
    }
    get hasLastAudit() {
        return !!this.data?.lastAuditId;
    }
    openLastAudit(e) {
        e.preventDefault();
        this[NavigationMixin.Navigate]({
            type: 'standard__recordPage',
            attributes: { recordId: this.data.lastAuditId, actionName: 'view' }
        });
    }
}
