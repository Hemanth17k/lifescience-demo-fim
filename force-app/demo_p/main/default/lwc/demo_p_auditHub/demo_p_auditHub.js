/**
 * demo_p Audit Hub (Stage 6): one component for online and offline, like the ESS Hub.
 * Reads: cacheable getAuditScope (catalog + expected stock) + LDS related list of scan rows.
 * Writes: lightning/uiRecordApi only (offline drafts). The tally is built on the server at submit.
 * Opened only from the Open Audit quick action (layout action list on phones; record-page LWCs don't run offline).
 * Owner-only: OwnerId and status come from LDS getRecord (primed with the briefcase, so it also works offline) and
 * are compared with @salesforce/user/Id. Anyone else gets a message and Close.
 *
 * 2026-12-13 (06_Audit.md §6.7), the ESS Hub pattern (04_ESS.md §4.8-4.10):
 * - Header: the card title only (no data-age chip / refresh, no location / status / due lines). refresh() still runs on
 *   open, on reconnect and on a page refresh.
 * - Tabs: a plain bar Scan (units) | Discrepancy (items off) | Expiry (expired + expiring items). All panels stay rendered.
 * - Writes are optimistic: an add / qty change / delete changes the screen at once through a session overlay keyed by
 *   demo_p_Client_Key__c, and a serial background queue does the LDS write (createRecord / updateRecord / deleteRecord;
 *   offline the same calls make drafts). Before, each add waited for createRecord, then getScans, then refreshApex of the
 *   scope, behind a spinner. The rows shown are the union of the LDS wire (primed, offline drafts), the online getScans copy
 *   and the overlay; one getScans reconciles after the queue drains. Submit waits for the queue, then one updateRecord.
 * - Discrepancy / Expiry are worked out on the device from the primed scope + these rows (c/demo_p_auditLib).
 * - Submit (user feedback 2026-12-13): one "Submit" button under the three panels, so it is at the bottom of every tab;
 *   same confirm dialog, disabled when not editable, waits for the queue. No note for an unknown barcode.
 */
import { LightningElement, api, wire } from 'lwc';
import { ShowToastEvent } from 'lightning/platformShowToastEvent';
import { createRecord, updateRecord, deleteRecord, getRecord, getFieldValue } from 'lightning/uiRecordApi';
import { CloseActionScreenEvent } from 'lightning/actions';
import LightningConfirm from 'lightning/confirm';
import USER_ID from '@salesforce/user/Id';
import VISIT_OWNER from '@salesforce/schema/Visit.OwnerId';
import VISIT_STATUS from '@salesforce/schema/Visit.demo_p_Audit_Status__c';
import { getRelatedListRecords } from 'lightning/uiRelatedListApi';
import { getObjectInfo } from 'lightning/uiObjectInfoApi';
import { RefreshEvent, registerRefreshHandler, unregisterRefreshHandler } from 'lightning/refresh';
import getAuditScope from '@salesforce/apex/demo_p_AuditController.getAuditScope';
import getScans from '@salesforce/apex/demo_p_AuditController.getScans';
import { refreshSilently, onReconnect, isOnline } from 'c/demo_p_refreshLib';
import { buildDiscrepancy, buildExpiry, todayIso } from 'c/demo_p_auditLib';

const OBJ = 'demo_p_Scan_Line__c';
// Literal list (no .map) so Komaci can read the wire config statically and prime the related list.
const SCAN_FIELDS = ['demo_p_Scan_Line__c.Id', 'demo_p_Scan_Line__c.demo_p_Product__c', 'demo_p_Scan_Line__c.demo_p_Lot_Number__c',
    'demo_p_Scan_Line__c.demo_p_Serial_Number__c', 'demo_p_Scan_Line__c.demo_p_Expiration_Date__c', 'demo_p_Scan_Line__c.demo_p_Quantity__c',
    'demo_p_Scan_Line__c.demo_p_Capture_Method__c', 'demo_p_Scan_Line__c.demo_p_Client_Key__c', 'demo_p_Scan_Line__c.demo_p_Row_Type__c'];
const OPEN = ['New', 'In Progress']; // demo_p_AuditLock.OPEN
const sameId = (a, b) => !!a && !!b && String(a).slice(0, 15) === String(b).slice(0, 15);
const up = (x) => (x || '').toUpperCase();
/** Row key: the client key every scan we create carries; the record id for anything else. */
const keyOf = (r) => { const f = (r && r.fields) || {}; return (f.demo_p_Client_Key__c && f.demo_p_Client_Key__c.value) || r.id; };
const isDeletedDraft = (r) => !!(r && r.drafts && r.drafts.deleted);
const DUPLICATE = 'already on the audit'; // demo_p_ScanLineHandler client-key dedupe: the row is there already
const FLUSH_MS = 400;      // qty typing is coalesced per row, then written
const RECONCILE_MS = 800;  // one getScans after the queue drains (online)
const RECONNECT_RELOAD_MS = 8000; // second getScans after reconnecting, once the draft queue has uploaded
const TABS = ['scan', 'discrepancy', 'expiry'];

export default class Demo_p_auditHub extends LightningElement {
    @api recordId;
    scopeWire;
    scansWire;
    scope;
    visit;              // LDS Visit (OwnerId, status; offline drafts included)
    visitError;
    rawScans = [];      // LDS related-list wire (primed; offline drafts)
    freshScans = null;  // getScans while online (server copy); merged with the wire, never replacing it
    refreshing = false;
    offline = !isOnline();
    busy = false;
    didInitialRefresh = false;
    unsubscribe;
    notice = null;      // { text, cls } last add result, shown on Scan
    rev = 0;            // bumped whenever the overlay below changes (Maps aren't reactive)
    activeTab = 'scan';
    submitting = false; // in-flight guard: a double tap must not make a second write / draft

    // Session overlay + write queue (not reactive; read through rev)
    pendingAdds = new Map(); // clientKey -> { key, fields, state: queued|saving|saved|error, id, error, retry }
    edits = new Map();       // key -> { want, orig, lastSent, changed: Set, inflight }
    removed = new Set();     // keys deleted in this session (hidden at once)
    tasks = [];
    running = false;
    idleWaiters = [];
    visitStartQueued = false;
    flushTimer;
    reconcileTimer;
    reconnectTimer;
    alive = false;

    @wire(getAuditScope, { visitId: '$recordId' })
    handleScope(result) {
        this.scopeWire = result;
        if (result.data) this.scope = result.data;
        if (!this.didInitialRefresh && (result.data || result.error)) {
            this.didInitialRefresh = true;
            Promise.resolve().then(() => this.refresh());
        }
    }

    @wire(getRecord, { recordId: '$recordId', fields: [VISIT_OWNER, VISIT_STATUS] })
    handleVisit({ data, error }) {
        if (data) { this.visit = data; this.visitError = undefined; }
        else if (error) this.visitError = error;
    }

    /**
     * Not read by the UI: makes briefcase priming cache the demo_p_Scan_Line__c object metadata, which LDS needs to create
     * offline drafts (createRecord) for an object that has no briefcase rule of its own. Static config, so Komaci primes it.
     */
    @wire(getObjectInfo, { objectApiName: 'demo_p_Scan_Line__c' })
    draftObjectInfo;

    @wire(getRelatedListRecords, { parentRecordId: '$recordId', relatedListId: 'demo_p_Audit_Lines__r', fields: SCAN_FIELDS, pageSize: 500 })
    handleScans(result) {
        this.scansWire = result;
        if (result.data) this.rawScans = result.data.records || [];
    }

    connectedCallback() {
        this.alive = true;
        this.unsubscribe = onReconnect(() => {
            this.refresh();
            // offline drafts upload right after reconnecting; read the server copy again once they are in
            clearTimeout(this.reconnectTimer);
            // eslint-disable-next-line @lwc/lwc/no-async-operation
            this.reconnectTimer = setTimeout(() => { if (this.alive) this.reloadScans(); }, RECONNECT_RELOAD_MS);
        });
        this.refreshHandlerId = registerRefreshHandler(this.template.host, this.handlePageRefresh.bind(this));
    }
    disconnectedCallback() {
        this.alive = false;
        if (this.unsubscribe) this.unsubscribe();
        if (this.refreshHandlerId) unregisterRefreshHandler(this.refreshHandlerId);
        // closing the screen must not lose a qty still waiting for the debounce; the queue finishes on its own
        clearTimeout(this.flushTimer);
        clearTimeout(this.reconcileTimer);
        clearTimeout(this.reconnectTimer);
        this.flushEdits();
    }
    handlePageRefresh() { return this.refresh().then(() => true); }

    /** true / false once LDS has the visit; undefined while loading. Fails closed: no record, no access. */
    get isOwner() { return this.visit ? sameId(getFieldValue(this.visit, VISIT_OWNER), USER_ID) : undefined; }
    get blockedMessage() {
        if (this.isOwner === false) return 'Only the visit owner can open this audit.';
        if (!this.visit && this.visitError) return 'This audit is not available on this device. Only the visit owner can open this audit.';
        return '';
    }
    get showHub() { return this.isOwner === true && !!this.scope; }
    get status() { return (this.visit && getFieldValue(this.visit, VISIT_STATUS)) || (this.scope ? this.scope.status : ''); }
    get isOpen() { return OPEN.includes(this.status); }
    get editable() { return !!(this.isOwner === true && this.scope && this.isOpen); }
    get readOnlyReason() {
        if (!this.scope || this.isOpen) return '';
        return 'This audit is ' + this.status + '. Counting is closed; the tally shows the result.';
    }
    /** Set by c-demo_p_open-form-button (record page): Close then tells it to hide the hub instead of closing a quick action. */
    @api embedded = false;
    handleClose() {
        if (this.embedded) this.dispatchEvent(new CustomEvent('hubclose'));
        else this.dispatchEvent(new CloseActionScreenEvent());
    }

    // ---------- tab bar ----------
    get tabs() {
        const units = this.scans.reduce((s, r) => s + r.quantity, 0);
        const labels = {
            scan: 'Scan (' + units + ')',
            discrepancy: 'Discrepancy (' + this.discrepancy.offCount + ')',
            expiry: 'Expiry (' + this.expiry.count + ')'
        };
        return TABS.map((id) => {
            const on = id === this.activeTab;
            return { id, label: labels[id], selected: on ? 'true' : 'false', tabindex: on ? '0' : '-1', cls: on ? 'audit-tab audit-tab_active' : 'audit-tab' };
        });
    }
    get scanPanelCls() { return this.activeTab === 'scan' ? 'audit-panel' : 'audit-panel audit-panel_hidden'; }
    get discrepancyPanelCls() { return this.activeTab === 'discrepancy' ? 'audit-panel' : 'audit-panel audit-panel_hidden'; }
    get expiryPanelCls() { return this.activeTab === 'expiry' ? 'audit-panel' : 'audit-panel audit-panel_hidden'; }
    handleTab(e) { this.activeTab = e.currentTarget.dataset.id; }
    /** Arrow keys move between tabs (WAI-ARIA tabs pattern). */
    handleTabKey(e) {
        const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (!step) return;
        e.preventDefault();
        const i = TABS.indexOf(this.activeTab);
        this.activeTab = TABS[(i + step + TABS.length) % TABS.length];
        Promise.resolve().then(() => { const b = this.template.querySelector('.audit-tab_active'); if (b) b.focus(); });
    }

    // ---------- what the tabs show ----------
    /** Counted rows for the children (creation order). rev makes the template re-read after overlay changes. */
    get scans() { return this.rev >= 0 ? this.buildScans(false) : []; }
    /** Counted vs expected per item (preview against the primed stock). */
    get discrepancy() { return buildDiscrepancy(this.scope, this.scans); }
    /** Expired / expiring items; the window comes with the scope (demo_p_Settings__c), 90 days until the scope carries it. */
    get expiry() { return buildExpiry(this.scope, this.scans, todayIso(), this.scope ? this.scope.expiringDays : undefined); }
    get failedCount() {
        if (this.rev < 0) return 0;
        let n = 0;
        for (const p of this.pendingAdds.values()) if (p.state === 'error') n++;
        return n;
    }

    /**
     * Server / LDS records merged. Online the getScans copy is the truth for saved rows; from the wire it adds only records
     * that carry LDS draft metadata (created offline, not uploaded yet). A plain wire-only record is a stale cache entry
     * (the related list isn't refetched online), e.g. a row deleted elsewhere, so it is not shown.
     * This session's own adds are covered by the overlay until getScans returns them.
     */
    baseRecords() {
        const raw = (this.rawScans || []).filter((r) => !isDeletedDraft(r));
        if (!(this.freshScans && isOnline())) return raw;
        const rawByKey = new Map(raw.map((r) => [keyOf(r), r]));
        const freshKeys = new Set(this.freshScans.map(keyOf));
        // a wire record with a pending draft (edited offline, not yet synced) is newer than the server copy
        const out = this.freshScans.map((r) => { const w = rawByKey.get(keyOf(r)); return w && w.drafts ? w : r; });
        for (const r of raw) if (r.drafts && !freshKeys.has(keyOf(r))) out.push(r);
        return out;
    }

    /** Flattened scan rows (tally rows left out) with names from the primed catalogue, and the overlay applied. */
    buildScans(includeRemoved) {
        if (!this.scope) return [];
        const catalog = new Map(this.scope.catalog.map((c) => [c.productId, c]));
        const src = this.baseRecords().map((r) => ({ key: keyOf(r), id: r.id, value: (k) => (r.fields[k] ? r.fields[k].value : null), state: 'saved' }));
        const seen = new Set(src.map((s) => s.key));
        for (const p of this.pendingAdds.values()) {
            if (seen.has(p.key)) continue;
            src.push({ key: p.key, id: p.id, state: p.state, error: p.error, value: (k) => (p.fields[k] === undefined ? null : p.fields[k]) });
        }
        const out = [];
        for (const s of src) {
            if (!includeRemoved && this.removed.has(s.key)) continue;
            const e = this.edits.get(s.key);
            const v = (k) => (e && e.want[k] !== undefined ? e.want[k] : s.value(k));
            if (v('demo_p_Row_Type__c') === 'Tally') continue;
            const productId = v('demo_p_Product__c') || null;
            const p = productId ? catalog.get(productId) : null;
            const lot = v('demo_p_Lot_Number__c'), serial = v('demo_p_Serial_Number__c');
            out.push({
                key: s.key, id: s.id, productId, unknown: !productId,
                name: p ? p.name : productId ? 'Product' : 'Unknown barcode',
                catalogNumber: p ? p.catalogNumber : '', serialized: !!(p && p.serialized), lot, serial,
                ident: serial ? 'SN ' + serial : productId ? 'Lot ' + (lot || '-') : lot || '',
                quantity: Number(v('demo_p_Quantity__c') || 1), expiry: v('demo_p_Expiration_Date__c'), method: v('demo_p_Capture_Method__c'),
                state: s.state, saving: s.state === 'queued' || s.state === 'saving', failed: s.state === 'error', error: s.error
            });
        }
        return out;
    }

    async refresh() {
        this.offline = !isOnline();
        if (this.offline) return;
        this.refreshing = true;
        await refreshSilently({ key: 'auditHub-' + this.recordId, wiredResults: [this.scopeWire, this.scansWire], recordIds: [this.recordId] });
        await this.reloadScans();
        this.refreshing = false;
        this.offline = !isOnline();
    }

    /** Online-only server copy of the scan rows (getScans is not cacheable). On failure the previous copy + the wire stay. */
    async reloadScans() {
        if (!isOnline() || !this.recordId) return false;
        try {
            const recs = await getScans({ visitId: this.recordId });
            const names = SCAN_FIELDS.map((f) => f.split('.')[1]);
            this.freshScans = recs.map((r) => ({ id: r.Id, fields: Object.fromEntries(names.map((k) => [k, { value: r[k] === undefined ? null : r[k] }])) }));
            return true;
        } catch (e) {
            // eslint-disable-next-line no-console
            console.debug('demo_p scans refresh skipped', e);
            return false;
        }
    }

    // ---------- child events (all return at once; the queue writes in the background) ----------

    /** detail.fields: the scan row as built by c-demo_p_audit-scan (product, lot / serial, expiry, qty 1, method, client key). */
    handleAddScan(e) {
        if (!this.editable) return;
        const fields = e.detail.fields;
        const serial = fields.demo_p_Serial_Number__c, lot = fields.demo_p_Lot_Number__c;
        const current = this.buildScans(false); // includes adds from the same multi-scan batch (synchronous state)
        const product = fields.demo_p_Product__c ? this.scope.catalog.find((c) => c.productId === fields.demo_p_Product__c) : null;
        const label = product ? product.name + ' · ' + (serial ? 'SN ' + serial : 'Lot ' + (lot || '-')) : '';
        if (serial && current.some((s) => up(s.serial) === up(serial))) {
            this.notice = { text: 'Already counted: ' + (label || serial) + '. Not added.', cls: 'slds-text-color_error' };
            this.toast('Already counted', 'Serial ' + serial + ' is already on this audit.', 'error');
            return;
        }
        if (!product) {
            this.notice = null; // unknown barcode: no note (user feedback 2026-12-13); the row shows in the list and under Extra
        } else {
            const sameLot = serial ? 0 : current.filter((s) => s.productId === product.productId && !s.serial && up(s.lot) === up(lot))
                .reduce((n, s) => n + s.quantity, 0);
            this.notice = sameLot
                ? { text: 'Counted ' + label + ' again: ' + (sameLot + 1) + ' units of this lot.', cls: 'slds-text-color_success' }
                : { text: 'Counted ' + label + '.', cls: 'slds-text-color_success' };
        }
        const key = fields.demo_p_Client_Key__c;
        this.pendingAdds.set(key, { key, fields: { ...fields, demo_p_Visit__c: this.recordId, demo_p_Row_Type__c: 'Scan' }, state: 'queued' });
        this.enqueue({ type: 'create', key });
    }

    handleUpdateScan(e) {
        if (!this.editable) return;
        this.setEdits([{ key: e.detail.key, fields: e.detail.fields }]);
    }

    handleDeleteScan(e) {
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

    handleRetryScan(e) {
        if (!this.editable) return;
        const p = this.pendingAdds.get(e.detail.key);
        if (!p || p.state !== 'error') return;
        p.state = 'queued';
        p.error = null;
        p.retry = true;
        this.enqueue({ type: 'create', key: p.key });
    }

    // ---------- qty edits: coalesced per row, written after a short pause ----------

    setEdits(changes) {
        const byKey = new Map(this.buildScans(true).map((s) => [s.key, s]));
        for (const c of changes) {
            const row = byKey.get(c.key);
            if (!row) continue;
            let e = this.edits.get(c.key);
            if (!e) { e = { want: {}, orig: {}, lastSent: {}, changed: new Set(), inflight: 0 }; this.edits.set(c.key, e); }
            for (const [f, val] of Object.entries(c.fields)) {
                if (!(f in e.orig)) e.orig[f] = f === 'demo_p_Quantity__c' ? row.quantity : null;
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

    // ---------- the queue (one write at a time, in order; offline the drafts keep that order) ----------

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
                    console.debug('demo_p audit write failed', err);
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
            if ((await this.reloadScans()) && this.freshScans.some((r) => keyOf(r) === key)) {
                p.state = 'saved';
                p.id = (this.freshScans.find((r) => keyOf(r) === key) || {}).id;
                return;
            }
        }
        const e = this.edits.get(key);
        const fields = { ...p.fields, ...(e ? e.want : {}) };
        // qty typed while this create is in flight is diffed against what it sends (it queues an update behind it)
        if (e) Object.assign(e.lastSent, e.want);
        p.state = 'saving';
        this.touch();
        try {
            const rec = await createRecord({ apiName: OBJ, fields });
            p.id = rec.id;
            p.fields = fields;
            p.state = 'saved';
            if (!isOnline()) this.queueVisitStart();
        } catch (err) {
            const msg = this.message(err);
            if (msg.includes(DUPLICATE)) { p.state = 'saved'; p.fields = fields; return; } // the server has this client key already
            p.state = 'error';
            p.error = msg;
            if (e) e.lastSent = {}; // nothing was written; a retry sends the wanted values again
        }
    }

    async runUpdate(key, fields) {
        const e = this.edits.get(key);
        const id = this.idFor(key);
        try {
            if (!id) return; // row gone (deleted, or its create failed: a retry carries the edit)
            await updateRecord({ fields: { Id: id, ...fields } });
        } catch (err) {
            this.edits.delete(key); // back to the stored value; the reconcile shows what the server has
            this.toast('Could not change the scan', this.message(err), 'error');
        } finally {
            if (e) e.inflight--;
        }
    }

    async runDelete(key) {
        const id = this.idFor(key);
        if (!id) { this.pendingAdds.delete(key); return; }
        try {
            await deleteRecord(id);
            this.pendingAdds.delete(key);
            this.edits.delete(key);
        } catch (err) {
            this.removed.delete(key);
            this.toast('Could not remove the scan', this.message(err), 'error');
        }
    }

    idFor(key) {
        const p = this.pendingAdds.get(key);
        if (p && p.id) return p.id;
        const l = this.buildScans(true).find((x) => x.key === key);
        return l && l.state === 'saved' ? l.id : null;
    }

    /**
     * Offline only, as before: the first scan moves the audit New -> In Progress and records Started Offline. Online the
     * scan-line trigger does it (also after an offline sync). Runs after the creates already queued.
     */
    queueVisitStart() {
        if (this.visitStartQueued || this.status !== 'New') return;
        this.visitStartQueued = true;
        this.tasks.push({ type: 'visit' });
    }

    async runVisitStart() {
        try {
            await updateRecord({ fields: { Id: this.recordId, demo_p_Audit_Status__c: 'In Progress', demo_p_Started_Offline__c: true } });
        } catch (err) {
            // eslint-disable-next-line no-console
            console.debug('demo_p audit start flag skipped', err);
        }
    }

    /** After the queue drains (online): one server read; drop overlay entries the server copy now shows. */
    async reconcile() {
        if (this.running || this.tasks.length) return;
        if (!(await this.reloadScans())) return;
        const fresh = new Map(this.freshScans.map((r) => [keyOf(r), r]));
        for (const [key, p] of this.pendingAdds) if (p.state === 'saved' && fresh.has(key)) this.pendingAdds.delete(key);
        for (const [key, e] of this.edits) {
            const r = fresh.get(key);
            if (!r || e.inflight || e.changed.size || this.running) continue;
            const settled = Object.keys(e.want).every((f) => Number(r.fields[f] ? r.fields[f].value : null) === Number(e.want[f]));
            if (settled) this.edits.delete(key);
        }
        this.touch();
    }

    // ---------- submit (one Submit button under the panels, so it sits at the bottom of every tab) ----------

    get cannotSubmit() { return !this.editable; }

    /** Submit tapped on any tab: the confirm dialog the Review & Submit tab had, worded from the Discrepancy figures. */
    async handleSubmitTap() {
        if (!this.editable || this.submitting) return;
        const off = this.discrepancy.offCount;
        const msg = off
            ? off + (off === 1 ? ' item differs' : ' items differ') + ' from the stock Salesforce has. Submit anyway? You can\'t add scans afterwards.'
            : 'Everything matches. Submit the audit? You can\'t add scans afterwards.';
        const ok = await LightningConfirm.open({ message: msg, label: 'Submit audit', theme: off ? 'warning' : 'success' });
        if (ok) await this.handleSubmit();
    }

    /** After the confirm: waits for the scan queue, stops on a row that didn't save, then one updateRecord. */
    async handleSubmit() {
        if (!this.editable || this.submitting) return;
        this.submitting = true;
        this.busy = true;
        try {
            clearTimeout(this.flushTimer);
            this.flushEdits();
            await this.idle();
            if (this.failedCount) {
                this.toast('Some scans did not save', 'Retry or remove them on Scan, then submit.', 'error');
                return;
            }
            const offline = !isOnline();
            await updateRecord({ fields: { Id: this.recordId, demo_p_Audit_Status__c: 'Submitted', demo_p_Submitted_Offline__c: offline } });
            this.toast(offline ? 'Audit saved; it will submit when you are back online' : 'Audit submitted',
                offline ? '' : 'The tally is ready on this page.', 'success');
            // tally card (and the rest of the page) reload
            this.dispatchEvent(new RefreshEvent());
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
