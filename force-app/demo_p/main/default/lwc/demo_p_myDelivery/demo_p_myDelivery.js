/**
 * demo_p My Delivery tab (Docs/demo_p_Build/10_My_Delivery.md).
 * Real cards: the rep's replenishment requests to their own trunk from the cacheable demo_p_DeliveryController.getMyDeliveries
 * (the last list loaded online shows offline), plus the static demo cards (./demoDeliveries), always; one list sorted by date, newest first.
 * The 3-day window is applied again on the phone (today in the user's Salesforce time zone), so a list cached days ago doesn't
 * keep old cards.
 * Refresh (top right) re-reads the server online only; offline it shows a short note.
 * Track (c-demo_p_track-link) opens FedEx tracking in the browser. It is a child component so this class extends LightningElement
 * directly: the offline analyzer (Komaci) can't resolve a mixin parent class, which would make this wire unanalyzable.
 */
import { LightningElement, wire } from 'lwc';
import LOCALE from '@salesforce/i18n/locale';
import TIME_ZONE from '@salesforce/i18n/timeZone';
import getMyDeliveries from '@salesforce/apex/demo_p_DeliveryController.getMyDeliveries';
import { refreshSilently, onReconnect, isOnline } from 'c/demo_p_refreshLib';
import { demoDeliveries, addDays, isoDate, WINDOW_DAYS } from './demoDeliveries';

const STEPS = ['Requested', 'Shipped', 'Delivered'];

/** 'Dec 13, 2026' for '2026-12-13' (a calendar day: no time-zone shift). */
function formatDay(iso) {
    if (!iso) return '';
    const [y, m, d] = String(iso).split('-').map(Number);
    try {
        return new Intl.DateTimeFormat(LOCALE, { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d)));
    } catch (e) {
        return String(iso);
    }
}

/** Today in the Salesforce user's time zone (the server's window uses it too); the phone's date if that can't be worked out. */
function userToday(now) {
    try {
        const parts = new Intl.DateTimeFormat('en-US', { timeZone: TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(now);
        const part = (type) => Number(parts.find((p) => p.type === type).value);
        return new Date(part('year'), part('month') - 1, part('day'));
    } catch (e) {
        return now;
    }
}

export default class Demo_p_myDelivery extends LightningElement {
    wired;
    real = [];
    loadFailed = false;
    refreshing = false;
    offlineNote = false;
    unsubscribe;
    didInitialRefresh = false;

    @wire(getMyDeliveries)
    handle(result) {
        this.wired = result;
        if (!this.didInitialRefresh && (result.data || result.error)) {
            // the first answer may come from the offline cache: refresh it silently once (online only)
            this.didInitialRefresh = true;
            Promise.resolve().then(() => this.refresh(false));
        }
        if (result.data) {
            this.real = result.data.deliveries || [];
            this.loadFailed = false;
        } else if (result.error) {
            this.loadFailed = true;
        }
    }

    connectedCallback() {
        this.unsubscribe = onReconnect(() => this.refresh(false));
    }
    disconnectedCallback() {
        if (this.unsubscribe) this.unsubscribe();
    }

    async refresh(tapped) {
        if (!isOnline()) {
            if (tapped) this.offlineNote = true;
            return;
        }
        this.offlineNote = false;
        if (!this.wired || this.refreshing) return;
        this.refreshing = true;
        await refreshSilently({ key: 'myDelivery', wiredResults: [this.wired] });
        this.refreshing = false;
    }
    handleRefresh(e) {
        if (e && e.currentTarget) e.currentTarget.blur();
        this.refresh(true);
    }

    /**
     * Real cards in the window and the demo cards in one list, sorted by the card's date (newest first).
     * Real cards: window in the user's time zone, as on the server. Demo cards: the phone's date (spec).
     */
    get cards() {
        const now = new Date();
        const firstDay = isoDate(addDays(userToday(now), 1 - WINDOW_DAYS));
        const real = (this.real || []).filter((d) => d.stepDate && d.stepDate >= firstDay);
        // one list, newest date first (2026-12-13); on the same day real cards stay above the demo cards
        return [...real, ...demoDeliveries(now)]
            .map((d, i) => ({ d, i }))
            .sort((a, b) => String(b.d.stepDate || '').localeCompare(String(a.d.stepDate || '')) || a.i - b.i)
            .map(({ d }) => this.toCard(d));
    }

    get showLoadNote() {
        return this.loadFailed && !this.offlineNote && !(this.real && this.real.length);
    }

    toCard(d) {
        const step = Math.max(1, STEPS.indexOf(d.status) + 1);
        const done = (n) => (n <= step ? ' done' : '');
        return {
            key: d.id,
            status: d.status,
            cardClass: `delivery slds-box slds-box_x-small slds-m-bottom_small delivery_${String(d.status).toLowerCase()}`,
            badgeClass: `badge badge_${String(d.status).toLowerCase()}`,
            dateLine: `${d.status} ${formatDay(d.stepDate)}`,
            trackingNumber: d.trackingNumber || null,
            track: [
                { key: 'd1', cls: 'dot' + done(1) },
                { key: 's1', cls: 'seg' + done(2) },
                { key: 'd2', cls: 'dot' + done(2) },
                { key: 's2', cls: 'seg' + done(3) },
                { key: 'd3', cls: 'dot' + done(3) }
            ],
            labels: STEPS.map((label, i) => ({ key: label, label, cls: 'step-label' + done(i + 1) })),
            lines: (d.lines || []).map((l, i) => ({
                key: `${d.id}-${i}`,
                productCode: l.productCode,
                productName: l.productName,
                qty: `× ${Number(l.quantity)}`
            }))
        };
    }
}
