/**
 * demo_p Audit "Expiry" tab (2026-12-13): expired / expiring / OK items of the Location's expected stock plus counted items
 * with an expiry that aren't in that stock (one entry per product + lot / serial; qty from stock, else the units counted).
 * The window N is demo_p_Settings__c.demo_p_Expiring_Days__c (90 until the primed scope carries it). Worked out by the hub
 * from primed data (c/demo_p_auditLib buildExpiry), so it works offline; the tab label count is expired + expiring.
 */
import { LightningElement, api } from 'lwc';

const EMPTY = { days: 90, expired: [], expiring: [], ok: [], count: 0 };

export default class Demo_p_auditExpiry extends LightningElement {
    @api expiry;
    okOpen = false;

    get x() { return this.expiry || EMPTY; }
    get expiredRows() { return this.x.expired; }
    get expiringRows() { return this.x.expiring; }
    get okRows() { return this.x.ok; }
    get hasExpired() { return this.x.expired.length > 0; }
    get hasExpiring() { return this.x.expiring.length > 0; }
    get hasOk() { return this.x.ok.length > 0; }
    get okCount() { return this.x.ok.length; }
    get isEmpty() { return !this.hasExpired && !this.hasExpiring && !this.hasOk; }
    get expiringTitle() { return 'Expiring within ' + this.x.days + ' days'; }
    get summary() {
        const e = this.x.expired.length, s = this.x.expiring.length;
        if (!e && !s) return 'Nothing expired or expiring within ' + this.x.days + ' days';
        return e + ' expired · ' + s + ' expiring within ' + this.x.days + ' days';
    }
    get okExpanded() { return this.okOpen ? 'true' : 'false'; }
    get okChevron() { return this.okOpen ? '▾' : '▸'; }

    toggleOk() { this.okOpen = !this.okOpen; }
}
