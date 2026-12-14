import { LightningElement, wire } from 'lwc';
import getTrunks from '@salesforce/apex/demo_p_InventoryController.getTrunks';
import { refreshSilently, onReconnect, isOnline } from 'c/demo_p_refreshLib';

export default class Demo_p_trunkInventory extends LightningElement {
    wired;
    data;
    refreshing = false;
    offline = !isOnline();
    unsubscribe;
    didInitialRefresh = false;

    @wire(getTrunks)
    handle(result) {
        this.wired = result;
        if (!this.didInitialRefresh && (result.data || result.error)) {
            // first answer may come from the offline cache: refresh it silently once
            this.didInitialRefresh = true;
            Promise.resolve().then(() => this.refresh());
        }
        if (result.data) {
            this.data = result.data;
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
        await refreshSilently({ key: 'trunkInventory', wiredResults: [this.wired] });
        this.refreshing = false;
        this.offline = !isOnline();
    }

    // Everyone sees only their own trunk (trunks shared with co-workers are not shown here).
    get myTrunk() {
        return (this.data?.places || []).find((p) => p.isMine);
    }
    get servedAt() {
        return this.data?.servedAt;
    }
}
