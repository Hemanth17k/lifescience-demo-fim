/**
 * demo_p ESS "Replenishment" tab: one counter per product = how many of its units to replenish.
 * Data model unchanged: the counter sets demo_p_Replenish__c on N of that product's lines (one unit per line).
 * - Only lines in TS Inventory count: at submit the server switches replenish off for a line its stock recheck
 *   doesn't find in the stock owner's trunk (demo_p_EssSubmitService), so the range is 0..(lines in TS Inventory).
 * - + switches on the rep's own-trunk lines first, then co-owners'; - switches off in the reverse order.
 * - Lines on the UNKNOWN product (unmatched barcodes) are not listed: they are never replenished.
 * - One "Replenish" toggle (2026-12-12, replaces Replenish all / none): on = every counter at its max, off = all at 0.
 *   It shows on only while every counter is at its max, so after a single - it shows off; tapping it then fills all again.
 * The hub applies the change on screen at once and writes it in the background (coalesced per line).
 */
import { LightningElement, api } from 'lwc';

export default class Demo_p_essLines extends LightningElement {
    @api ctx;
    @api lines = [];
    @api editable = false;

    /** Lines this tab works on: everything but the UNKNOWN product. */
    get shown() { return (this.lines || []).filter((l) => !l.unknownProduct); }
    get noLines() { return !this.lines || this.lines.length === 0; }
    get isEmpty() { return this.shown.length === 0; }
    get eligibleAll() { return this.shown.filter((l) => l.inTrunk); }
    get onCount() { return this.eligibleAll.filter((l) => l.replenish).length; }
    /** On only when every counter is at its max (and there is something to replenish). */
    get allOn() { const n = this.eligibleAll.length; return n > 0 && this.onCount === n; }
    get toggleDisabled() { return !this.editable || this.eligibleAll.length === 0; }
    get summary() {
        const n = this.eligibleAll.length;
        if (!n) return 'Nothing in TS Inventory to replenish';
        return 'Replenish ' + this.onCount + ' of ' + n + (n === 1 ? ' unit' : ' units');
    }

    /** lightning-input keeps its own checked state: keep it equal to the counters after every render. */
    renderedCallback() { this.syncToggle(); }
    syncToggle() {
        const t = this.template.querySelector('.replenish-toggle');
        if (t && t.checked !== this.allOn) t.checked = this.allOn;
    }

    /** Lines of one product that can be replenished, in the order + uses (own trunk first, then line order). */
    eligible(productId) {
        const own = [], other = [];
        for (const l of this.shown) {
            if (l.productId !== productId || !l.inTrunk) continue;
            (l.ownTrunk ? own : other).push(l);
        }
        return [...own, ...other];
    }

    get groups() {
        const order = [];
        const byProduct = new Map();
        for (const l of this.shown) {
            if (!byProduct.has(l.productId)) { byProduct.set(l.productId, []); order.push(l.productId); }
            byProduct.get(l.productId).push(l);
        }
        return order.map((pid) => {
            const all = byProduct.get(pid);
            const elig = this.eligible(pid);
            const on = elig.filter((l) => l.replenish).length;
            const notInTs = all.length - elig.length;
            const approval = elig.filter((l) => l.replenish && l.needsApproval).length;
            const parts = [all.length + (all.length === 1 ? ' unit' : ' units') + ' used', 'replenish ' + on + ' of ' + elig.length];
            return {
                productId: pid,
                name: all[0].name,
                on,
                max: elig.length,
                summary: parts.join(' · '),
                notInTsLabel: notInTs ? notInTs + (notInTs === 1 ? ' unit is' : ' units are') + ' not in TS Inventory and won\'t be replenished' : '',
                approvalLabel: approval ? approval + ' need' + (approval === 1 ? 's' : '') + ' AD approval' : '',
                minusDisabled: !this.editable || on === 0,
                plusDisabled: !this.editable || on >= elig.length
            };
        });
    }

    handleMinus(e) {
        const pid = e.currentTarget.dataset.id;
        const elig = this.eligible(pid);
        for (let i = elig.length - 1; i >= 0; i--) {
            if (elig[i].replenish) { this.fire([{ key: elig[i].key, replenish: false }]); return; }
        }
    }
    handlePlus(e) {
        const pid = e.currentTarget.dataset.id;
        const next = this.eligible(pid).find((l) => !l.replenish);
        if (next) this.fire([{ key: next.key, replenish: true }]);
    }
    /** On: every line in TS Inventory replenished (counters at max). Off: none (all counters 0). Hidden lines are cleared too. */
    handleToggle(e) {
        const on = !!e.detail.checked;
        const changes = [];
        for (const l of this.lines || []) {
            const want = on && l.inTrunk && !l.unknownProduct;
            if (!!l.replenish !== want) changes.push({ key: l.key, replenish: want });
        }
        if (changes.length && this.editable) this.fire(changes);
        else this.syncToggle(); // nothing to change: put the switch back to what the counters say
    }
    fire(changes) { this.dispatchEvent(new CustomEvent('replenishset', { detail: { changes } })); }
}
