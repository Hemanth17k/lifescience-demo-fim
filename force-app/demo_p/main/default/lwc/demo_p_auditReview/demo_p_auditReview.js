/**
 * demo_p Audit "Discrepancy" tab (Stage 6; replaces "Review & Submit" on 2026-12-13): counted vs expected per item, a
 * client-side preview against the stock Salesforce has now (primed getAuditScope, so it works offline) so the rep can
 * rescan before submitting. The server snapshot at submit is what counts.
 * The hub works the figures out (c/demo_p_auditLib buildDiscrepancy) and passes them in; the tab label count is the same.
 * Missing / Extra / Matched (collapsed). Submit keeps the confirm dialog and the editable rule; the hub waits for its scan
 * queue before the status write.
 */
import { LightningElement, api } from 'lwc';
import LightningConfirm from 'lightning/confirm';

const EMPTY = { counted: 0, expected: 0, matchCount: 0, missingUnits: 0, extraUnits: 0, offCount: 0, missing: [], extra: [], matched: [], extraAllUnstocked: true };

export default class Demo_p_auditReview extends LightningElement {
    @api discrepancy;
    @api editable = false;
    matchedOpen = false;

    get d() { return this.discrepancy || EMPTY; }
    get unitsLabel() { return 'Counted ' + this.d.counted + ' · Expected ' + this.d.expected; }
    get matchCount() { return this.d.matchCount; }
    get matchLabel() { return this.d.matchCount + (this.d.matchCount === 1 ? ' match' : ' matches'); }
    get missingLabel() { return (this.d.missingUnits ? '−' + this.d.missingUnits : '0') + ' missing'; }
    get extraLabel() { return (this.d.extraUnits ? '+' + this.d.extraUnits : '0') + ' extra'; }
    get missingRows() { return this.d.missing; }
    get extraRows() { return this.d.extra; }
    get matchedRows() { return this.d.matched; }
    get hasMissing() { return this.d.missing.length > 0; }
    get hasExtra() { return this.d.extra.length > 0; }
    get hasMatched() { return this.d.matched.length > 0; }
    get isEmpty() { return !this.hasMissing && !this.hasExtra && !this.hasMatched; }
    /** As drawn when every extra item has no stock here; an over-count of a stocked item is "more than" the stock. */
    get extraSub() { return this.d.extraAllUnstocked ? "(not in this location's stock)" : "(not in, or more than, this location's stock)"; }
    get matchedExpanded() { return this.matchedOpen ? 'true' : 'false'; }
    get matchedChevron() { return this.matchedOpen ? '▾' : '▸'; }
    get cannotSubmit() { return !this.editable; }

    toggleMatched() { this.matchedOpen = !this.matchedOpen; }

    async handleSubmit() {
        const off = this.d.offCount;
        const msg = off
            ? off + (off === 1 ? ' item differs' : ' items differ') + ' from the stock Salesforce has. Submit anyway? You can\'t add scans afterwards.'
            : 'Everything matches. Submit the audit? You can\'t add scans afterwards.';
        const ok = await LightningConfirm.open({ message: msg, label: 'Submit audit', theme: off ? 'warning' : 'success' });
        if (ok) this.dispatchEvent(new CustomEvent('submit'));
    }
}
