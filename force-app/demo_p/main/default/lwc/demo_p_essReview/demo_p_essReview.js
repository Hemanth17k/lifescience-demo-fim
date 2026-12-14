/**
 * demo_p ESS Submit tab (rebuilt 2026-12-12, 04_ESS.md §4.10). Child of demo_p_essHub; no wires (it sits under the hub's
 * lwc:elseif, which the priming analyzer doesn't follow), so everything it shows comes from the hub: ctx (primed getEssContext)
 * and the hub's merged lines.
 *  - VISIT block, ALL PRODUCTS grouped by product, TOTAL CHARGE.
 *  - AUTHORIZATION SIGNATURE (optional): full name, title, signature (draw or type). Any one filled makes all three required;
 *    errors show on the Submit tap.
 *  - Submit is always enabled. It only validates the signature and fires `submit` with the signature; the hub waits for the
 *    line saves, checks failed lines and does the one updateRecord (offline: one draft).
 *  - View PDF (online only): after an online submit it polls getEssPdf (imperative, not cacheable) until the job has saved it.
 */
import { LightningElement, api } from 'lwc';
import { NavigationMixin } from 'lightning/navigation';
import getEssPdf from '@salesforce/apex/demo_p_EssController.getEssPdf';
import { isOnline } from 'c/demo_p_refreshLib';

const DASH = '—';
const UNKNOWN_NAME = 'Unknown Product';
const BILLING_PRICES = 'Billing will price the line';
const POLL_MS = 4000;
const POLL_TRIES = 30; // about 2 minutes
const DAY_FMT = { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' };

/** 'YYYY-MM-DD' (a Date field) as '24 Jan 2027', without any time-zone shift. */
function fmtDay(s) {
    if (!s) return '';
    try {
        return new Intl.DateTimeFormat('en-GB', DAY_FMT).format(new Date(String(s).slice(0, 10) + 'T00:00:00Z'));
    } catch (e) {
        return String(s);
    }
}
function money(n) {
    return '$' + (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export default class Demo_p_essReview extends NavigationMixin(LightningElement) {
    @api ctx;
    @api lines = [];
    @api editable = false;

    /** Set by the hub after this session's submit: { offline }. */
    @api
    get submitted() { return this._submitted; }
    set submitted(v) {
        const was = this._submitted;
        this._submitted = v;
        if (v && v !== was && !v.offline) this.startPdfPoll();
    }
    _submitted = null;

    signName = '';
    signTitle = '';
    sigError = '';
    showErrors = false;  // after the first Submit tap with a partial signature, errors follow every change
    pdfDocId = null;
    pollTimer;
    pollTries = 0;
    lookedUp = false;
    alive = false;

    connectedCallback() { this.alive = true; }
    disconnectedCallback() {
        this.alive = false;
        clearTimeout(this.pollTimer);
    }
    renderedCallback() {
        // a submitted ESS opened later: one online look for its PDF
        if (!this.lookedUp && this.ctx && !this.editable && !this._submitted && isOnline()) {
            this.lookedUp = true;
            this.lookupPdf();
        }
    }

    // ---------- VISIT ----------
    get hospital() { return (this.ctx && this.ctx.hospital) || DASH; }
    get visitDateLabel() { return (this.ctx && fmtDay(this.ctx.visitDate)) || DASH; }
    get rep() { return (this.ctx && this.ctx.ownerName) || DASH; }
    get coOwnerNames() {
        const c = (this.ctx && this.ctx.coOwners) || [];
        return c.length ? c.map((x) => x.name).join(', ') : 'None';
    }
    get orderNumber() { return (this.ctx && this.ctx.orderNumber) || DASH; }
    get formType() { return (this.ctx && this.ctx.formType) || DASH; }
    get notes() { return (this.ctx && this.ctx.notes) || DASH; }

    // ---------- ALL PRODUCTS ----------
    // Unknown-product lines (unmatched barcodes): shown as "Unknown Product" without a catalogue number; Billing prices
    // them, so they show "Billing will price the line" and stay out of the total (same rule as the PDF).
    get groups() {
        const by = new Map();
        for (const l of this.lines || []) {
            const k = l.unknownProduct ? 'UNKNOWN' : l.productId || l.name;
            let g = by.get(k);
            if (!g) {
                g = l.unknownProduct
                    ? { key: 'UNKNOWN', name: UNKNOWN_NAME, catalogNumber: '', unknown: true, qty: 0, lines: [] }
                    : { key: String(k), name: l.name || 'Product', catalogNumber: l.catalogNumber || DASH, unknown: false, qty: 0, lines: [] };
                by.set(k, g);
            }
            g.qty += 1;
            g.lines.push({
                key: l.key,
                ident: l.ident,
                expiryLabel: l.expiry ? 'Exp ' + fmtDay(l.expiry) : '',
                sourceLabel: l.inTrunk ? l.fromLabel || 'From ' + (l.stockLabel || 'trunk') : 'Not in TS Inventory',
                sourceCls: l.inTrunk ? 'ln-sub' : 'ln-sub ln-warn',
                reason: l.reason || DASH,
                priceLabel: l.unknownProduct ? BILLING_PRICES : l.noCharge ? 'No charge' : money(l.unitPrice)
            });
        }
        return [...by.values()].sort((a, b) => (a.unknown === b.unknown ? a.name.localeCompare(b.name) : a.unknown ? 1 : -1));
    }
    get hasGroups() { return (this.lines || []).length > 0; }
    get totalCharge() {
        return money((this.lines || []).filter((l) => !l.noCharge && !l.unknownProduct).reduce((s, l) => s + (Number(l.unitPrice) || 0), 0));
    }
    get hasBillingPriced() { return (this.lines || []).some((l) => l.unknownProduct); }

    // ---------- after submit / read-only ----------
    get showDone() { return !!this._submitted; }
    get doneMessage() {
        return this._submitted && this._submitted.offline
            ? 'ESS saved; it will submit when you are back online. The PDF will follow.'
            : 'ESS submitted. The PDF will be saved in Files and emailed.';
    }
    get signedSummary() {
        const c = this.ctx || {};
        if (!c.signedBy) return 'Not signed.';
        const parts = ['Signed by ' + c.signedBy];
        if (c.signerTitle) parts.push(c.signerTitle);
        if (c.signedOn) {
            try {
                parts.push(new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(c.signedOn)));
            } catch (e) { /* leave the date out */ }
        }
        return parts.join(', ');
    }

    // ---------- signature ----------
    get sigInvalid() { return !!this.sigError; }
    handleName(e) { this.signName = e.detail.value || ''; this.revalidate(); }
    handleTitle(e) { this.signTitle = e.detail.value || ''; this.revalidate(); }
    handleSig() { this.revalidate(); }
    revalidate() { if (this.showErrors) this.validate(); }

    /** Field-level errors for a partial signature. Returns { ok, any }. */
    validate() {
        const name = this.signName.trim(), title = this.signTitle.trim();
        const pad = this.template.querySelector('c-demo_p_signature-pad');
        const hasSig = !!pad && !pad.isEmpty();
        const any = !!(name || title || hasSig);
        const nameErr = any && !name ? 'Enter the full name of the person signing.' : '';
        const titleErr = any && !title ? 'Enter their title.' : '';
        this.sigError = any && !hasSig ? 'Add a signature: draw it or type it.' : '';
        const n = this.template.querySelector('lightning-input.sig-name');
        const t = this.template.querySelector('lightning-input.sig-title');
        if (n) { n.setCustomValidity(nameErr); n.reportValidity(); }
        if (t) { t.setCustomValidity(titleErr); t.reportValidity(); }
        return { ok: !nameErr && !titleErr && !this.sigError, any, nameErr, titleErr };
    }

    handleSubmit() {
        this.showErrors = true;
        const v = this.validate();
        if (!v.ok) {
            const first = v.nameErr ? 'lightning-input.sig-name' : v.titleErr ? 'lightning-input.sig-title' : 'c-demo_p_signature-pad';
            const el = this.template.querySelector(first);
            if (el && el.focus) el.focus();
            if (el && el.scrollIntoView) el.scrollIntoView({ block: 'center' });
            return;
        }
        let signature = null;
        if (v.any) {
            const s = this.template.querySelector('c-demo_p_signature-pad').getSignature();
            if (!s || s.error) {
                this.sigError = s ? s.error : 'Add a signature: draw it or type it.';
                return;
            }
            signature = { name: this.signName.trim(), title: this.signTitle.trim(), dataUrl: s.dataUrl, chars: s.chars };
        }
        this.dispatchEvent(new CustomEvent('submit', { detail: { signature } }));
    }

    // ---------- View PDF (online only) ----------
    startPdfPoll() {
        clearTimeout(this.pollTimer);
        this.pollTries = 0;
        this.pdfDocId = null;
        this.schedulePoll();
    }
    schedulePoll() {
        if (!this.alive) return;
        // eslint-disable-next-line @lwc/lwc/no-async-operation
        this.pollTimer = setTimeout(async () => {
            this.pollTries++;
            const found = await this.lookupPdf();
            if (!found && this.alive && this.pollTries < POLL_TRIES) this.schedulePoll();
        }, POLL_MS);
    }
    async lookupPdf() {
        if (!isOnline() || !this.ctx) return false;
        try {
            const f = await getEssPdf({ visitId: this.ctx.visitId });
            if (f && f.documentId) {
                this.pdfDocId = f.documentId;
                return true;
            }
        } catch (e) {
            // eslint-disable-next-line no-console
            console.debug('demo_p ESS PDF lookup skipped', e);
        }
        return false;
    }
    handleViewPdf() {
        if (!this.pdfDocId) return;
        this[NavigationMixin.Navigate]({ type: 'standard__namedPage', attributes: { pageName: 'filePreview' }, state: { selectedRecordId: this.pdfDocId } });
    }
}
