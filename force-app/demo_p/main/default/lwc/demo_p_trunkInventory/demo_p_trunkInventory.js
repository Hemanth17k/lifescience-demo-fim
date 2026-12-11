import { LightningElement, wire } from 'lwc';
import getTrunks from '@salesforce/apex/demo_p_InventoryController.getTrunks';
import { refreshSilently, onReconnect, isOnline } from 'c/demo_p_refreshLib';

export default class Demo_p_trunkInventory extends LightningElement {
    wired;
    data;
    selectedId;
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
            if (!this.selectedId || !this.data.places.some((p) => p.id === this.selectedId)) {
                this.selectedId = this.data.places.length ? this.data.places[0].id : null;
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
        await refreshSilently({ key: 'trunkInventory', wiredResults: [this.wired] });
        this.refreshing = false;
        this.offline = !isOnline();
    }

    get options() {
        return (this.data?.places || []).map((p) => ({ label: p.isMine ? `${p.name} (mine)` : `${p.name} · ${p.ownerName} · read-only`, value: p.id }));
    }
    get selected() {
        return (this.data?.places || []).find((p) => p.id === this.selectedId);
    }
    get hasTrunks() {
        return (this.data?.places || []).length > 0;
    }
    get servedAt() {
        return this.data?.servedAt;
    }
    get readOnly() {
        return this.selected && !this.selected.isMine;
    }
    handlePick(e) {
        this.selectedId = e.detail.value;
    }
}
