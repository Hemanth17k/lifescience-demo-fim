import { LightningElement, api } from 'lwc';

export default class Demo_p_uiDataAge extends LightningElement {
    @api servedAt;
    @api refreshing = false;
    @api offline = false;

    get time() {
        if (!this.servedAt) return '';
        try {
            return new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' }).format(new Date(this.servedAt));
        } catch (e) {
            return '';
        }
    }
    get label() {
        if (this.refreshing) return 'Updating…';
        if (this.offline) return this.time ? `Saved data · updated ${this.time}` : 'Saved data';
        return this.time ? `Updated ${this.time}` : '';
    }
    get chipClass() {
        return 'chip slds-text-body_small ' + (this.offline ? 'chip_offline' : 'chip_online');
    }
    handleRefresh() {
        this.dispatchEvent(new CustomEvent('refresh'));
    }
}
