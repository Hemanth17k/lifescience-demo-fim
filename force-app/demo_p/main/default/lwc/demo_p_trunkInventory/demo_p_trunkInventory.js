import { LightningElement, wire } from 'lwc';
import getTrunks from '@salesforce/apex/demo_p_InventoryController.getTrunks';
import { refreshSilently, onReconnect, isOnline } from 'c/demo_p_refreshLib';

export default class Demo_p_trunkInventory extends LightningElement {
    wired;
    data;
    pickedId;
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

    // Reps see only their own trunk (trunks shared with co-workers are not shown here).
    // Users without a trunk (AD, Back Office) pick from the trunks they can see.
    get places() {
        return this.data?.places || [];
    }
    get myTrunk() {
        return this.places.find((p) => p.isMine);
    }
    get showPicker() {
        return !this.myTrunk && this.places.length > 0;
    }
    get options() {
        return this.places.map((p) => ({ label: p.name, value: p.id }));
    }
    get trunk() {
        if (this.myTrunk) return this.myTrunk;
        return this.places.find((p) => p.id === this.pickedId) || this.places[0];
    }
    get trunkId() {
        return this.trunk?.id;
    }
    handlePick(e) {
        this.pickedId = e.detail.value;
    }
    get servedAt() {
        return this.data?.servedAt;
    }
}
