import { LightningElement, api, wire } from 'lwc';
import getHospitals from '@salesforce/apex/demo_p_InventoryController.getHospitals';
import { refreshSilently, onReconnect, isOnline } from 'c/demo_p_refreshLib';

export default class Demo_p_hospitalInventory extends LightningElement {
    // set on the hospital record page: that hospital only, no picker
    @api recordId;
    wired;
    data;
    selectedId;
    refreshing = false;
    offline = !isOnline();
    unsubscribe;
    didInitialRefresh = false;

    @wire(getHospitals)
    handle(result) {
        this.wired = result;
        if (!this.didInitialRefresh && (result.data || result.error)) {
            // first answer may come from the offline cache: refresh it silently once
            this.didInitialRefresh = true;
            Promise.resolve().then(() => this.refresh());
        }
        if (result.data) {
            this.data = result.data;
            if (this.recordId) {
                this.selectedId = this.recordId;
            } else if (!this.selectedId ||!this.data.places.some((p) => p.accountId === this.selectedId)) {
                this.selectedId = this.data.places.length ? this.data.places[0].accountId : null;
            }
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
        await refreshSilently({ key: 'hospitalInventory', wiredResults: [this.wired] });
        this.refreshing = false;
        this.offline = !isOnline();
    }

    get isPicker() {
        return !this.recordId;
    }
    get title() {
        return this.recordId ? 'Consignment Stock' : 'Hospital Inventory';
    }
    get options() {
        return (this.data?.places || []).map((p) => ({ label: p.accountName, value: p.accountId }));
    }
    get selected() {
        return (this.data?.places || []).find((p) => p.accountId === this.selectedId);
    }
    get hasHospitals() {
        return (this.data?.places || []).length > 0;
    }
    get servedAt() {
        return this.data?.servedAt;
    }
    handlePick(e) {
        this.selectedId = e.detail.value;
    }
}
