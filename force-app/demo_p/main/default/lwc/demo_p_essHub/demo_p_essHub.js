/**
 * demo_p ESS Hub (Stage 4): one component for online and offline.
 * Reads: cacheable getEssContext + LDS related list of lines. Writes: lightning/uiRecordApi only (offline drafts).
 * All business rules run on the server when the status changes.
 * Opened only from the Open ESS quick action (layout action list on phones; record-page LWCs don't run offline).
 * Owner-only: OwnerId and status come from LDS getRecord (primed with the briefcase, so it also works offline) and
 * are compared with @salesforce/user/Id. Anyone else (co-owners, back office, approvers) gets a message and Close.
 *
 * Writes are optimistic (2026-12-12): an add / reason / replenish / delete changes the screen at once through a session
 * overlay keyed by demo_p_Client_Key__c, and a serial background queue does the LDS write (one OrderItem write at a
 * time: each insert also updates the parent Order, so parallel writes would only wait on its row lock).
 * The lines shown are the union of the LDS wire (primed, offline drafts), the online getLines copy and the overlay;
 * no source hides another. One online getLines reconciles after the queue drains.
 *
 * Header (2026-12-12, 04_ESS.md §4.10): only the card title; the data-age chip / refresh icon and the hospital + status line are
 * gone. refresh() still runs on open, on reconnect (onReconnect) and on a page refresh (registerRefreshHandler).
 * Submit: waits for the queue, then ONE updateRecord on the Visit (status, offline flag and the optional signature), so an
 * offline submit is a single draft. The server makes the PDF after the status change (demo_p_EssPdfJob).
 *
 * The Order (2026-12-13, 04_ESS.md §4.13): the server makes it right after the create request (demo_p_EssOrderJob), so a
 * brand-new ESS can open before it exists, and lines (createRecord, also offline drafts) need its Id. Until then an open ESS
 * shows "Preparing the ESS…" instead of the tabs: online it asks getOrderState (imperative, not cached) every few seconds;
 * a failure (or a long wait) offers Try again (retryOrder). Offline it says to open the ESS once online. The wire configs are
 * unchanged; the Order found by the poll is a third source for orderId until the LDS Visit and the cached context have it.
 */
import { LightningElement, api, wire } from 'lwc';
import { ShowToastEvent } from 'lightning/platformShowToastEvent';
import { createRecord, updateRecord, deleteRecord, getRecord, getFieldValue, notifyRecordUpdateAvailable } from 'lightning/uiRecordApi';
import { refreshApex } from '@salesforce/apex';
import { CloseActionScreenEvent } from 'lightning/actions';
import USER_ID from '@salesforce/user/Id';
import VISIT_OWNER from '@salesforce/schema/Visit.OwnerId';
import VISIT_STATUS from '@salesforce/schema/Visit.demo_p_ESS_Status__c';
import VISIT_ORDER from '@salesforce/schema/Visit.demo_p_Order__c';
import { getRelatedListRecords } from 'lightning/uiRelatedListApi';
import { getObjectInfo } from 'lightning/uiObjectInfoApi';
import getEssContext from '@salesforce/apex/demo_p_EssController.getEssContext';
import getLines from '@salesforce/apex/demo_p_EssController.getLines';
import getOrderState from '@salesforce/apex/demo_p_EssController.getOrderState';
import retryOrder from '@salesforce/apex/demo_p_EssController.retryOrder';
import { registerRefreshHandler, unregisterRefreshHandler } from 'lightning/refresh';
import { refreshSilently, onReconnect, isOnline } from 'c/demo_p_refreshLib';

// Literal list (no .map) so Komaci can read the wire config statically and prime the related list.
const LINE_FIELDS = ['OrderItem.Id', 'OrderItem.Product2Id', 'OrderItem.PricebookEntryId', 'OrderItem.UnitPrice', 'OrderItem.Quantity',
    'OrderItem.demo_p_Lot_Number__c', 'OrderItem.demo_p_Serial_Number__c', 'OrderItem.demo_p_Expiration_Date__c', 'OrderItem.demo_p_Reason__c',
    'OrderItem.demo_p_Replenish__c', 'OrderItem.demo_p_Stock__c', 'OrderItem.demo_p_Stock_Owner__c', 'OrderItem.demo_p_Not_In_Stock__c',
    'OrderItem.demo_p_Approval_Status__c', 'OrderItem.demo_p_Client_Key__c'];
const OPEN = ['New', 'Incomplete']; // demo_p_EssService.OPEN
const sameId = (a, b) => !!a && !!b && String(a).slice(0, 15) === String(b).slice(0, 15);
const up = (x) => (x || '').toUpperCase();
/** Row key: the client key every line we create carries; the record id for anything else. */
const keyOf = (r) => { const f = (r && r.fields) || {}; return (f.demo_p_Client_Key__c && f.demo_p_Client_Key__c.value) || r.id; };
/** Same key as demo_p_EssSubmitService.key (serial wins over lot), per stock owner. */
const stockKey = (owner, productId, lot, serial) => owner + '|' + productId + '|' + (serial ? 'S|' + up(serial) : 'L|' + up(lot));
const isDeletedDraft = (r) => !!(r && r.drafts && r.drafts.deleted);
const FLUSH_MS = 400;      // replenish / reason taps are coalesced per line, then written
const RECONCILE_MS = 800;  // one getLines after the queue drains (online)
const RECONNECT_RELOAD_MS = 8000; // second getLines after reconnecting, once the draft queue has uploaded
const ORDER_POLL_MS = 2500;  // "Preparing the ESS…": getOrderState while the Order is missing (online)
const ORDER_SLOW_MS = 40000; // then Try again is offered too (the Order save alone can stall 7–30 s)
const TABS = [{ id: 'add', label: 'Add Products' }, { id: 'replenish', label: 'Replenishment' }, { id: 'submit', label: 'Submit' }];

export default class Demo_p_essHub extends LightningElement {
    @api recordId;
    ctxWire;
    linesWire;
    ctx;
    rawLines = [];      // LDS related-list wire (primed; offline drafts)
    freshLines = null;  // getLines while online (server copy); merged with the wire, never replacing it
    refreshing = false;
    offline = !isOnline();
    busy = false;
    didInitialRefresh = false;
    unsubscribe;
    notice = null;      // { text, cls } last add warning / block, shown on Add Products
    rev = 0;            // bumped whenever the overlay below changes (Maps aren't reactive)
    activeTab = 'add';  // custom tab bar (2026-12-12): Add Products / Replenishment / Submit
    submitting = false; // in-flight guard: Submit is always enabled, a double tap must not make a second write / draft
    submitResult = null; // { offline } after this session's submit; the Submit tab shows the done message

    // Session overlay + write queue (not reactive; read through rev)
    pendingAdds = new Map(); // clientKey -> { key, productId, fields, state: queued|saving|saved|error, id, error, note }
    edits = new Map();       // key -> { want, orig, lastSent, changed: Set, inflight, doneSeq }
    removed = new Set();     // keys deleted in this session (hidden at once; kept hidden for the session)
    tasks = [];
    running = false;
    seq = 0;
    idleWaiters = [];
    visitStartQueued = false;
    flushTimer;
    reconcileTimer;
    reconnectTimer;
    alive = false;

    // "Preparing the ESS…" (no Order yet)
    readyOrderId = null;  // found by getOrderState / retryOrder, before the LDS Visit and the cached context have it
    orderProblem = '';    // the server's failure text (job or Try again): shown with Try again, polling stops
    orderSlow = false;    // still no Order after ORDER_SLOW_MS: Try again is offered next to the spinner
    retryingOrder = false;
    orderPollTimer;
    orderPollBusy = false;
    orderWaitSince = 0;

    @wire(getEssContext, { visitId: '$recordId' })
    handleCtx(result) {
        this.ctxWire = result;
        if (result.data) this.ctx = result.data;
        if (!this.didInitialRefresh && (result.data || result.error)) {
            this.didInitialRefresh = true;
            Promise.resolve().then(() => this.refresh());
        }
    }

    /**
     * Property wire (not a handler) so the lines wire below can chain on its output: Komaci can then prime the
     * OrderItems related list from the briefcase. Before, parentRecordId came from the Apex context via a getter,
     * which the analyzer rejects (no-wire-config-property-uses-getter-function-returning-non-literal), so the lines
     * were never primed.
     */
    @wire(getRecord, { recordId: '$recordId', fields: [VISIT_OWNER, VISIT_STATUS, VISIT_ORDER] })
    visitWire;

    /**
     * Not read by the UI: makes briefcase priming cache the OrderItem object metadata, which LDS needs to create
     * offline drafts (createRecord) for an object that has no briefcase rule of its own. Static config, so Komaci primes it.
     */
    @wire(getObjectInfo, { objectApiName: 'OrderItem' })
    draftObjectInfo;

    @wire(getRelatedListRecords, { parentRecordId: '$visitWire.data.fields.demo_p_Order__c.value', relatedListId: 'OrderItems', fields: LINE_FIELDS, pageSize: 200 })
    handleLines(result) {
        this.linesWire = result;
        if (result.data) this.rawLines = result.data.records || [];
    }

    connectedCallback() {
        this.alive = true;
        this.unsubscribe = onReconnect(() => {
            this.refresh(); // sets offline = false: the re-render restarts the Order check (renderedCallback)
            // offline drafts upload right after reconnecting; read the server copy again once they are in
            clearTimeout(this.reconnectTimer);
            // eslint-disable-next-line @lwc/lwc/no-async-operation
            this.reconnectTimer = setTimeout(() => { if (this.alive) this.reloadLines(); }, RECONNECT_RELOAD_MS);
        });
        // page refresh (AD decision card, back-office action) also reloads the hub
        this.refreshHandlerId = registerRefreshHandler(this.template.host, this.handlePageRefresh.bind(this));
    }
    disconnectedCallback() {
        this.alive = false;
        if (this.unsubscribe) this.unsubscribe();
        if (this.refreshHandlerId) unregisterRefreshHandler(this.refreshHandlerId);
        // closing the screen must not lose taps still waiting for the debounce; the queue finishes on its own
        clearTimeout(this.flushTimer);
        clearTimeout(this.reconcileTimer);
        clearTimeout(this.reconnectTimer);
        clearTimeout(this.orderPollTimer);
        this.orderPollTimer = null;
        this.flushEdits();
    }
    renderedCallback() { this.watchOrder(); }
    handlePageRefresh() { return this.refresh().then(() => true); }

    get visit() { return this.visitWire && this.visitWire.data; }
    get visitError() { return this.visitWire && this.visitWire.error; }
    get orderId() {
        return (this.visit && getFieldValue(this.visit, VISIT_ORDER)) || (this.ctx ? this.ctx.orderId : undefined) || this.readyOrderId || undefined;
    }
    /** true / false once LDS has the visit; undefined while loading. Fails closed: no record, no access. */
    get isOwner() { return this.visit ? sameId(getFieldValue(this.visit, VISIT_OWNER), USER_ID) : undefined; }
    get blockedMessage() {
        if (this.isOwner === false) return 'Only the visit owner can open this ESS.';
        if (!this.visit && this.visitError) return 'This ESS is not available on this device. Only the visit owner can open this ESS.';
        return '';
    }
    get showHub() { return this.isOwner === true && !!this.ctx; }
    get status() { return (this.visit && getFieldValue(this.visit, VISIT_STATUS)) || (this.ctx ? this.ctx.status : ''); }
    get isOpen() { return OPEN.includes(this.status); }
    /** Lines need the Order: nothing is editable (add, reason, replenish, submit) until it exists. */
    get editable() { return !!(this.isOwner === true && this.ctx && this.isOpen && this.orderId); }
    /** An open ESS whose Order the server hasn't made yet: "Preparing the ESS…" instead of the tabs. */
    get preparing() { return this.showHub && this.isOpen && !this.orderId; }
    get prepOffline() { return this.preparing && this.offline; }
    get prepFailed() { return this.preparing && !this.offline && !this.retryingOrder && !!this.orderProblem; }
    get showOrderRetry() { return this.orderSlow && !this.retryingOrder; }
    get readOnlyReason() {
        if (!this.ctx || this.isOpen) return '';
        return 'This ESS is ' + this.status + '. It is read-only.';
    }
    /** Set by c-demo_p_open-form-button (record page): Close then tells it to hide the hub instead of closing a quick action. */
    @api embedded = false;
    handleClose() {
        if (this.embedded) this.dispatchEvent(new CustomEvent('hubclose'));
        else this.dispatchEvent(new CloseActionScreenEvent());
    }

    // ---------- tab bar ----------
    get tabs() {
        return TABS.map((t) => {
            const on = t.id === this.activeTab;
            return { ...t, selected: on ? 'true' : 'false', tabindex: on ? '0' : '-1', cls: on ? 'ess-tab ess-tab_active' : 'ess-tab' };
        });
    }
    get addPanelCls() { return this.activeTab === 'add' ? 'ess-panel' : 'ess-panel ess-panel_hidden'; }
    get replenishPanelCls() { return this.activeTab === 'replenish' ? 'ess-panel' : 'ess-panel ess-panel_hidden'; }
    get submitPanelCls() { return this.activeTab === 'submit' ? 'ess-panel' : 'ess-panel ess-panel_hidden'; }
    handleTab(e) { this.activeTab = e.currentTarget.dataset.id; }
    /** Arrow keys move between tabs (WAI-ARIA tabs pattern). */
    handleTabKey(e) {
        const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (!step) return;
        e.preventDefault();
        const i = TABS.findIndex((t) => t.id === this.activeTab);
        this.activeTab = TABS[(i + step + TABS.length) % TABS.length].id;
        Promise.resolve().then(() => { const b = this.template.querySelector('.ess-tab_active'); if (b) b.focus(); });
    }

    /** Lines for the children (creation order). rev makes the template re-read after overlay changes. */
    get lines() { return this.rev >= 0 ? this.buildLines(false) : []; }
    get failedCount() {
        if (this.rev < 0) return 0;
        let n = 0;
        for (const p of this.pendingAdds.values()) if (p.state === 'error') n++;
        return n;
    }

    /**
     * Server / LDS records merged. Online the getLines copy is the truth for saved lines; from the wire it adds only
     * records that carry LDS draft metadata (created offline, not uploaded yet). A plain wire-only record is a stale
     * cache entry (the related list isn't refetched online), e.g. a line deleted elsewhere, so it is not shown.
     * This session's own adds are covered by the overlay until getLines returns them.
     */
    baseRecords() {
        const raw = (this.rawLines || []).filter((r) => !isDeletedDraft(r));
        if (!(this.freshLines && isOnline())) return raw;
        const rawByKey = new Map(raw.map((r) => [keyOf(r), r]));
        const freshKeys = new Set(this.freshLines.map(keyOf));
        // a wire record with a pending draft (edited offline, not yet synced) is newer than the server copy
        const out = this.freshLines.map((r) => { const w = rawByKey.get(keyOf(r)); return w && w.drafts ? w : r; });
        for (const r of raw) if (r.drafts && !freshKeys.has(keyOf(r))) out.push(r);
        return out;
    }

    /** Flattened lines with names, trunk and badges worked out from primed data, and the overlay applied. */
    buildLines(includeRemoved) {
        if (!this.ctx) return [];
        const ctx = this.ctx;
        const catalog = new Map(ctx.catalog.map((c) => [c.productId, c]));
        // an offline createRecord draft has PricebookEntryId but no Product2Id (the server fills it in)
        const productByPbe = new Map(ctx.catalog.map((c) => [c.pricebookEntryId, c.productId]));
        const trunkByOwner = new Map(ctx.trunks.map((t) => [t.ownerId, t]));
        // whose trunk a line's stock is from: the ESS owner or a co-owner (names are in the primed context)
        const nameByOwner = new Map([[ctx.ownerId, ctx.ownerName], ...(ctx.coOwners || []).map((c) => [c.userId, c.name])]);
        const src = this.baseRecords().map((r) => ({ key: keyOf(r), id: r.id, value: (k) => (r.fields[k] ? r.fields[k].value : null), state: 'saved' }));
        const seen = new Set(src.map((s) => s.key));
        for (const p of this.pendingAdds.values()) {
            if (seen.has(p.key)) continue;
            src.push({ key: p.key, id: p.id, state: p.state, error: p.error, note: p.note,
                value: (k) => (k === 'Product2Id' ? p.productId : (p.fields[k] === undefined ? null : p.fields[k])) });
        }
        // what the submit's stock recheck will find: rows of the stock owner's trunk, one unit per line, in line order
        const capacity = new Map();
        for (const t of ctx.trunks) for (const s of t.rows) {
            const k = stockKey(t.ownerId, s.productId, s.lotNumber, s.serialNumber);
            capacity.set(k, (capacity.get(k) || 0) + (Number(s.quantity) || 0));
        }
        const used = new Map();
        const open = this.isOpen;
        const out = [];
        for (const s of src) {
            if (!includeRemoved && this.removed.has(s.key)) continue;
            const e = this.edits.get(s.key);
            const v = (k) => (e && e.want[k] !== undefined ? e.want[k] : s.value(k));
            const productId = v('Product2Id') || productByPbe.get(v('PricebookEntryId')) || null;
            const product = catalog.get(productId) || {};
            const owner = v('demo_p_Stock_Owner__c') || ctx.ownerId;
            const trunk = trunkByOwner.get(owner);
            const lot = v('demo_p_Lot_Number__c'), serial = v('demo_p_Serial_Number__c');
            let inTrunk;
            if (!open) inTrunk = !v('demo_p_Not_In_Stock__c'); // submitted: the server's answer
            else {
                const k = stockKey(owner, productId, lot, serial);
                inTrunk = !v('demo_p_Not_In_Stock__c') && (used.get(k) || 0) < (capacity.get(k) || 0);
                if (inTrunk) used.set(k, (used.get(k) || 0) + 1);
            }
            const reason = v('demo_p_Reason__c');
            const replenish = !!v('demo_p_Replenish__c');
            const noCharge = ctx.noChargeReasons.includes(reason);
            const price = noCharge ? 0 : (Number(v('UnitPrice')) || Number(product.price) || 0);
            const approvalStatus = v('demo_p_Approval_Status__c');
            const ownerName = nameByOwner.get(owner) || (trunk ? trunk.label : '');
            out.push({
                key: s.key, id: s.id, productId, name: product.name || 'Product', catalogNumber: product.catalogNumber,
                unknownProduct: product.catalogNumber === 'UNKNOWN',
                lot, serial, ident: serial ? 'SN ' + serial : 'Lot ' + (lot || '-'), expiry: v('demo_p_Expiration_Date__c'),
                reason, replenish, unitPrice: price, stockOwner: owner, stockLabel: ownerName || 'Trunk',
                // "From Tara Mendez": the trunk the unit is taken from; lines not in TS Inventory show that label instead
                fromLabel: inTrunk && ownerName ? 'From ' + ownerName : '',
                ownTrunk: owner === ctx.ownerId, inTrunk,
                approvalStatus: approvalStatus && approvalStatus !== 'Not Required' ? approvalStatus : null,
                // AD approval: replenish + an approval reason, whatever the trunk (not-in-TS lines replenish too)
                needsApproval: replenish && product.catalogNumber !== 'UNKNOWN' && ctx.approvalReasons.includes(reason), noCharge,
                state: s.state, saving: s.state === 'queued' || s.state === 'saving', failed: s.state === 'error',
                error: s.error, note: s.note
            });
        }
        return out;
    }

    async refresh() {
        this.offline = !isOnline();
        if (this.offline) return;
        this.refreshing = true;
        await refreshSilently({ key: 'essHub-' + this.recordId, wiredResults: [this.ctxWire, this.linesWire], recordIds: [this.recordId] });
        await this.reloadLines();
        this.refreshing = false;
        this.offline = !isOnline();
    }

    // ---------- "Preparing the ESS…": the Order is made right after the create (demo_p_EssOrderJob) ----------

    /** Schedules the next getOrderState while preparing, online, alive and not failed (one timer at a time). */
    watchOrder() {
        if (!this.alive || !this.preparing || this.offline || this.orderPollTimer || this.orderPollBusy || this.retryingOrder || this.orderProblem) return;
        if (!this.orderWaitSince) this.orderWaitSince = Date.now();
        // eslint-disable-next-line @lwc/lwc/no-async-operation
        this.orderPollTimer = setTimeout(() => this.pollOrder(), ORDER_POLL_MS);
    }

    async pollOrder() {
        this.orderPollTimer = null;
        if (!this.alive || !this.preparing) return;
        if (!isOnline()) { this.offline = true; return; } // the offline message; onReconnect restarts the check
        this.orderPollBusy = true;
        try {
            this.applyOrderState(await getOrderState({ visitId: this.recordId }));
        } catch (e) {
            // eslint-disable-next-line no-console
            console.debug('demo_p order check skipped', e); // quiet: the next check tries again
        } finally {
            this.orderPollBusy = false;
            if (!this.orderSlow && Date.now() - this.orderWaitSince > ORDER_SLOW_MS) this.orderSlow = true;
            this.watchOrder();
        }
    }

    /** { orderId, state: ready | pending | failed, message } from getOrderState / retryOrder. */
    applyOrderState(s) {
        if (!s) return;
        if (s.orderId) {
            this.readyOrderId = s.orderId;
            this.orderProblem = '';
            this.orderSlow = false;
            // the LDS Visit (the lines wire chains on its demo_p_Order__c) and the cached context get it too, so the next open,
            // also offline, has it; not refreshSilently: its per-key guard skips while the open-time refresh is in flight
            Promise.allSettled([notifyRecordUpdateAvailable([{ recordId: this.recordId }]), this.ctxWire ? refreshApex(this.ctxWire) : null]);
            return;
        }
        this.orderProblem = s.state === 'failed' ? s.message || 'The order could not be created.' : '';
    }

    /** Try again: the server makes the Order in this request (locked and idempotent next to the job). Online only. */
    async handleRetryOrder() {
        if (this.retryingOrder) return;
        this.offline = !isOnline();
        if (this.offline) return;
        this.retryingOrder = true;
        this.orderProblem = '';
        this.orderSlow = false;
        clearTimeout(this.orderPollTimer);
        this.orderPollTimer = null;
        try {
            this.applyOrderState(await retryOrder({ visitId: this.recordId }));
        } catch (err) {
            this.orderProblem = this.message(err);
        } finally {
            this.retryingOrder = false;
            this.orderWaitSince = Date.now();
            this.watchOrder();
        }
    }

    /** Online-only server copy of the lines (getLines is not cacheable). On failure the previous copy + the wire stay. */
    async reloadLines() {
        if (!isOnline() || !this.orderId) return false;
        try {
            const recs = await getLines({ orderId: this.orderId });
            const names = LINE_FIELDS.map((f) => f.split('.')[1]);
            this.freshLines = recs.map((r) => ({ id: r.Id, fields: Object.fromEntries(names.map((k) => [k, { value: r[k] === undefined ? null : r[k] }])) }));
            return true;
        } catch (e) {
            // eslint-disable-next-line no-console
            console.debug('demo_p lines refresh skipped', e);
            return false;
        }
    }

    // ---------- child events (all return at once; the queue writes in the background) ----------

    handleAddLine(e) {
        if (!this.editable) return;
        const { fields, productId, unknown } = e.detail;
        const serial = fields.demo_p_Serial_Number__c, lot = fields.demo_p_Lot_Number__c;
        const current = this.buildLines(false); // includes adds from the same multi-scan batch (synchronous state)
        const product = this.ctx.catalog.find((c) => c.productId === productId);
        const label = (product ? product.name : 'Product') + ' · ' + (serial ? 'SN ' + serial : 'Lot ' + lot);
        if (serial && current.some((l) => up(l.serial) === up(serial))) {
            this.notice = { text: 'Already on this ESS: ' + label + '. Not added.', cls: 'slds-text-color_error' };
            this.toast('Already on this ESS', 'Serial ' + serial + ' is already a line.', 'error');
            return;
        }
        let note = null;
        if (!serial && lot && !unknown && current.some((l) => l.productId === productId && up(l.lot) === up(lot))) {
            note = 'Same lot again';
            this.notice = { text: 'Same lot again: ' + label + ' is already on this ESS. Added another unit.', cls: 'slds-text-color_warning' };
        } else {
            this.notice = { text: 'Added ' + label + '.', cls: 'slds-text-color_success' };
        }
        const key = fields.demo_p_Client_Key__c;
        this.pendingAdds.set(key, { key, productId, fields: { ...fields, OrderId: this.orderId, Quantity: 1 }, state: 'queued', note });
        this.enqueue({ type: 'create', key });
    }

    handleUpdateLine(e) {
        if (!this.editable) return;
        this.setEdits([{ key: e.detail.key, fields: e.detail.fields }]);
    }

    handleReplenishSet(e) {
        if (!this.editable) return;
        this.setEdits((e.detail.changes || []).map((c) => ({ key: c.key, fields: { demo_p_Replenish__c: !!c.replenish } })));
    }

    handleDeleteLine(e) {
        if (!this.editable) return;
        const key = e.detail.key;
        const p = this.pendingAdds.get(key);
        if (p && (p.state === 'queued' || p.state === 'error')) {
            // never reached the server: drop it (a queued create skips a missing entry)
            this.pendingAdds.delete(key);
            this.edits.delete(key);
            this.touch();
            return;
        }
        this.removed.add(key);
        this.touch();
        this.enqueue({ type: 'delete', key });
    }

    handleRetryLine(e) {
        if (!this.editable) return;
        const p = this.pendingAdds.get(e.detail.key);
        if (!p || p.state !== 'error') return;
        p.state = 'queued';
        p.error = null;
        p.retry = true;
        this.enqueue({ type: 'create', key: p.key });
    }

    // ---------- edits: coalesced per line, written after a short pause ----------

    setEdits(changes) {
        const byKey = new Map(this.buildLines(true).map((l) => [l.key, l]));
        const current = { demo_p_Reason__c: 'reason', demo_p_Replenish__c: 'replenish' };
        for (const c of changes) {
            const line = byKey.get(c.key);
            if (!line) continue;
            let e = this.edits.get(c.key);
            if (!e) { e = { want: {}, orig: {}, lastSent: {}, changed: new Set(), inflight: 0, doneSeq: 0 }; this.edits.set(c.key, e); }
            for (const [f, val] of Object.entries(c.fields)) {
                if (!(f in e.orig)) e.orig[f] = current[f] ? line[current[f]] : null;
                e.want[f] = val;
                e.changed.add(f);
            }
        }
        this.touch();
        clearTimeout(this.flushTimer);
        // eslint-disable-next-line @lwc/lwc/no-async-operation
        this.flushTimer = setTimeout(() => this.flushEdits(), FLUSH_MS);
    }

    /** Turns changed fields into update tasks; values equal to what the server already has are not written. */
    flushEdits() {
        for (const [key, e] of this.edits) {
            if (!e.changed.size) continue;
            const p = this.pendingAdds.get(key);
            if (p && (p.state === 'queued' || p.state === 'error')) { e.changed.clear(); continue; } // the create carries them
            const diff = {};
            for (const f of e.changed) {
                const prev = f in e.lastSent ? e.lastSent[f] : e.orig[f];
                if (e.want[f] !== prev) diff[f] = e.want[f];
            }
            e.changed.clear();
            if (!Object.keys(diff).length) continue;
            Object.assign(e.lastSent, diff);
            e.inflight++;
            this.enqueue({ type: 'update', key, fields: diff });
        }
        this.touch();
    }

    // ---------- the queue ----------

    touch() { this.rev++; }

    enqueue(task) {
        this.tasks.push(task);
        this.touch();
        this.pump();
    }

    async pump() {
        if (this.running) return;
        this.running = true;
        clearTimeout(this.reconcileTimer);
        try {
            while (this.tasks.length) {
                const t = this.tasks.shift();
                this.touch();
                try {
                    // eslint-disable-next-line no-await-in-loop
                    await this.runTask(t);
                } catch (err) {
                    // eslint-disable-next-line no-console
                    console.debug('demo_p ESS write failed', err);
                }
                this.touch();
            }
        } finally {
            this.running = false;
            this.touch();
            const waiters = this.idleWaiters;
            this.idleWaiters = [];
            waiters.forEach((w) => w());
            if (isOnline() && this.alive) {
                // eslint-disable-next-line @lwc/lwc/no-async-operation
                this.reconcileTimer = setTimeout(() => this.reconcile(), RECONCILE_MS);
            }
        }
    }

    idle() {
        if (!this.running && !this.tasks.length) return Promise.resolve();
        return new Promise((resolve) => this.idleWaiters.push(resolve));
    }

    runTask(t) {
        if (t.type === 'create') return this.runCreate(t.key);
        if (t.type === 'update') return this.runUpdate(t.key, t.fields);
        if (t.type === 'delete') return this.runDelete(t.key);
        if (t.type === 'visit') return this.runVisitStart();
        return Promise.resolve();
    }

    async runCreate(key) {
        const p = this.pendingAdds.get(key);
        if (!p || p.state === 'saved' || p.state === 'saving') return;
        if (p.retry && isOnline()) {
            // the failed call may have reached the server (timeout): look before inserting the same client key twice
            p.retry = false;
            if ((await this.reloadLines()) && this.freshLines.some((r) => keyOf(r) === key)) {
                p.state = 'saved';
                p.id = (this.freshLines.find((r) => keyOf(r) === key) || {}).id;
                return;
            }
        }
        const e = this.edits.get(key);
        const fields = { ...p.fields, ...(e ? e.want : {}) };
        // taps made while this create is in flight are diffed against what it sends (they queue an update behind it)
        if (e) Object.assign(e.lastSent, e.want);
        p.state = 'saving';
        this.touch();
        try {
            const rec = await createRecord({ apiName: 'OrderItem', fields });
            p.id = rec.id;
            p.fields = fields;
            p.state = 'saved';
            this.seq++;
            if (e) e.doneSeq = this.seq;
            this.queueVisitStart();
        } catch (err) {
            p.state = 'error';
            p.error = this.message(err);
            if (e) e.lastSent = {}; // nothing was written; a retry sends the wanted values again
        }
    }

    async runUpdate(key, fields) {
        const e = this.edits.get(key);
        const id = this.idFor(key);
        try {
            if (!id) return; // line gone (deleted, or its create failed: a retry carries the edit)
            await updateRecord({ fields: { Id: id, ...fields } });
            this.seq++;
            if (e) e.doneSeq = this.seq;
        } catch (err) {
            this.edits.delete(key); // back to the stored value; the reconcile shows what the server has
            this.toast('Could not change the line', this.message(err), 'error');
        } finally {
            if (e) e.inflight--;
        }
    }

    async runDelete(key) {
        const id = this.idFor(key);
        if (!id) { this.pendingAdds.delete(key); return; }
        try {
            await deleteRecord(id);
            this.seq++;
            this.pendingAdds.delete(key);
            this.edits.delete(key);
        } catch (err) {
            this.removed.delete(key);
            this.toast('Could not delete the line', this.message(err), 'error');
        }
    }

    idFor(key) {
        const p = this.pendingAdds.get(key);
        if (p && p.id) return p.id;
        const l = this.buildLines(true).find((x) => x.key === key);
        return l && l.state === 'saved' ? l.id : null;
    }

    /** First line moves the ESS to Incomplete (the server trigger does it too); offline it also records Started Offline. */
    queueVisitStart() {
        if (this.visitStartQueued || this.status !== 'New') return;
        this.visitStartQueued = true;
        this.tasks.push({ type: 'visit' }); // runs after the creates already queued; pump is running
    }

    async runVisitStart() {
        try {
            await updateRecord({ fields: { Id: this.recordId, demo_p_ESS_Status__c: 'Incomplete', demo_p_Started_Offline__c: !isOnline() } });
        } catch (err) {
            // eslint-disable-next-line no-console
            console.debug('demo_p ESS start flag skipped', err);
        }
    }

    /** After the queue drains (online): one server read; drop overlay entries the server copy now shows. */
    async reconcile() {
        if (this.running || this.tasks.length) return;
        if (!(await this.reloadLines())) return;
        const fresh = new Map(this.freshLines.map((r) => [keyOf(r), r]));
        for (const [key, p] of this.pendingAdds) if (p.state === 'saved' && fresh.has(key)) this.pendingAdds.delete(key);
        for (const [key, e] of this.edits) {
            const r = fresh.get(key);
            if (!r || e.inflight || e.changed.size || this.running) continue;
            const settled = Object.keys(e.want).every((f) => (r.fields[f] ? r.fields[f].value : null) === e.want[f]);
            if (settled) this.edits.delete(key);
        }
        this.touch();
    }

    /**
     * Submit tab: the signature was validated there (detail.signature: { name, title, dataUrl } or null).
     * Silently waits for the line queue; a line that failed to save blocks the submit with a toast. Then one updateRecord.
     */
    async handleSubmit(e) {
        if (!this.editable || this.submitting) return;
        this.submitting = true;
        this.busy = true;
        const sig = e && e.detail ? e.detail.signature : null;
        try {
            clearTimeout(this.flushTimer);
            this.flushEdits();
            await this.idle();
            if (this.failedCount) {
                this.toast('Some lines did not save', 'Retry or remove them on Add Products, then submit.', 'error');
                return;
            }
            if (!this.buildLines(false).length) {
                this.toast('Nothing to submit', 'Add at least one product on Add Products, then submit.', 'warning');
                return;
            }
            const offline = !isOnline();
            const fields = { Id: this.recordId, demo_p_ESS_Status__c: 'Submitted', demo_p_Submitted_Offline__c: offline };
            if (sig && sig.dataUrl) {
                fields.demo_p_Signature__c = sig.dataUrl;
                fields.demo_p_Signed_By__c = sig.name;
                fields.demo_p_Signer_Title__c = sig.title;
                fields.demo_p_Signed_On__c = new Date().toISOString();
            }
            await updateRecord({ fields });
            this.submitResult = { offline };
            this.toast(offline ? 'ESS saved; it will submit when you are back online. The PDF will follow.'
                : 'ESS submitted. The PDF will be saved in Files and emailed.', '', 'success');
        } catch (err) {
            this.toast('Could not submit', this.message(err), 'error');
        } finally {
            this.busy = false;
            this.submitting = false;
            this.refresh();
        }
    }

    message(err) {
        const b = err && err.body;
        if (b && b.output && b.output.errors && b.output.errors.length) return b.output.errors[0].message;
        if (b && b.output && b.output.fieldErrors) {
            const fe = Object.values(b.output.fieldErrors)[0];
            if (fe && fe.length) return fe[0].message;
        }
        if (Array.isArray(b) && b.length && b[0].message) return b[0].message;
        if (b && b.message) return b.message;
        if (err && err.message) return err.message;
        return isOnline() ? 'Could not reach Salesforce. Check the connection, then Retry.' : 'No connection. Retry when you are back online.';
    }
    toast(title, message, variant) { this.dispatchEvent(new ShowToastEvent({ title, message, variant })); }
}
