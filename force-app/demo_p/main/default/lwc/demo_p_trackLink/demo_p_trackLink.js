/**
 * demo_p My Delivery: "Track ↗" for one tracking number; opens the FedEx tracking page in the browser.
 * Its own component so that demo_p_myDelivery extends LightningElement directly: the offline analyzer (Komaci) can't resolve
 * a class that extends a mixin (NavigationMixin), and that would make the tab's wire unanalyzable. No wires here.
 */
import { LightningElement, api } from 'lwc';
import { NavigationMixin } from 'lightning/navigation';

const FEDEX_TRACK = 'https://www.fedex.com/fedextrack/?trknbr=';

export default class Demo_p_trackLink extends NavigationMixin(LightningElement) {
    @api trackingNumber;

    handleClick(e) {
        if (e && e.currentTarget) e.currentTarget.blur();
        if (!this.trackingNumber) return;
        this[NavigationMixin.Navigate]({ type: 'standard__webPage', attributes: { url: FEDEX_TRACK + encodeURIComponent(this.trackingNumber) } });
    }
}
