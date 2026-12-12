/**
 * demo_p Audit Hub (Stage 6): one component for online and offline, like the ESS Hub.
 * Reads: cacheable getAuditScope (catalog + expected stock) + LDS related list of scan rows.
 * Writes: lightning/uiRecordApi only (offline drafts). The tally is built on the server at submit.
 * Opened only from the Open Audit quick action (layout action list on phones; record-page LWCs don't run offline).
 * Owner-only: OwnerId and status come from LDS getRecord (primed with the briefcase, so it also works offline) and
 * are compared with @salesforce/user/Id. Anyone else gets a message and Close.
 */
import { LightningElement, api, wire } from 'lwc';
import { ShowToastEvent } from 'lightning/platformShowToastEvent';
import { createRecord, updateRecord, deleteRecord, getRecord, getFieldValue } from 'lightning/uiRecordApi';
import { CloseActionScreenEvent } from 'lightning/actions';
import USER_ID from '@salesforce/user/Id';
import VISIT_OWNER from '@salesforce/schema/Visit.OwnerId';
import VISIT_STATUS from '@salesforce/schema/Visit.demo_p_Audit_Status__c';
import { getRelatedListRecords } from 'lightning/uiRelatedListApi';
import { getObjectInfo } from 'lightning/uiObjectInfoApi';
import { refreshApex } from '@salesforce/apex';
import { RefreshEvent, registerRefreshHandler, unregisterRefreshHandler } from 'lightning/refresh';
import getAuditScope from '@salesforce/apex/demo_p_AuditController.getAuditScope';
import getScans from '@salesforce/apex/demo_p_AuditController.getScans';
import { refreshSilently, onReconnect, isOnline } from 'c/demo_p_refreshLib';

const fmtDate = (d) => (d ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(d)) : '');
const OBJ = 'demo_p_Scan_Line__c';
// Literal list (no .map) so Komaci can read the wire config statically and prime the related list.
const SCAN_FIELDS = ['demo_p_Scan_Line__c.Id', 'demo_p_Scan_Line__c.demo_p_Product__c', 'demo_p_Scan_Line__c.demo_p_Lot_Number__c',
    'demo_p_Scan_Line__c.demo_p_Serial_Number__c', 'demo_p_Scan_Line__c.demo_p_Expiration_Date__c', 'demo_p_Scan_Line__c.demo_p_Quantity__c',
    'demo_p_Scan_Line__c.demo_p_Capture_Method__c', 'demo_p_Scan_Line__c.demo_p_Client_Key__c', 'demo_p_Scan_Line__c.demo_p_Row_Type__c'];
const OPEN = ['New', 'In Progress']; // demo_p_AuditLock.OPEN
const sameId = (a, b) => !!a && !!b && String(a).slice(0, 15) === String(b).slice(0, 15);

export default class Demo_p_auditHub extends LightningElement {
    @api recordId;
    scopeWire;
    scansWire;
    scope;
    visit;              // LDS Visit (OwnerId, status; offline drafts included)
    visitError;
    rawScans = [];
    freshScans = null;
    refreshing = false;
    offline = !isOnline();
    busy = false;
    didInitialRefresh = false;
    unsubscribe;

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
        this.unsubscribe = onReconnect(() => this.refresh());
        this.refreshHandlerId = registerRefreshHandler(this.template.host, this.handlePageRefresh.bind(this));
    }
    disconnectedCallback() {
        if (this.unsubscribe) this.unsubscribe();
        if (this.refreshHandlerId) unregisterRefreshHandler(this.refreshHandlerId);
    }
    handlePageRefresh() { return this.refresh().then(() => true); }

    get dueLabel() { return this.scope ? fmtDate(this.scope.dueDate) : ''; }
    get servedAt() { return this.scope ? this.scope.servedAt : null; }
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
    get scanTabLabel() { const n = this.scans.reduce((s, r) => s + r.quantity, 0); return 'Scan (' + n + ')'; }

    /** Scan rows flattened for the children, newest first. */
    get scans() {
        if (!this.scope) return [];
        const catalog = new Map(this.scope.catalog.map((c) => [c.productId, c]));
        const src = this.freshScans && isOnline() ? this.freshScans : this.rawScans;
        return src
            .map((r) => {
                const f = r.fields;
                const v = (k) => (f[k] ? f[k].value : null);
                const p = catalog.get(v('demo_p_Product__c'));
                const lot = v('demo_p_Lot_Number__c'), serial = v('demo_p_Serial_Number__c');
                return {
                    id: r.id, rowType: v('demo_p_Row_Type__c'), productId: v('demo_p_Product__c'), name: p ? p.name : 'Unknown barcode',
                    catalogNumber: p ? p.catalogNumber : '', serialized: !!(p && p.serialized), lot, serial,
                    ident: serial ? 'SN ' + serial : (p ? 'Lot ' + (lot || '-') : lot || ''), quantity: Number(v('demo_p_Quantity__c') || 1),
                    expiry: v('demo_p_Expiration_Date__c'), method: v('demo_p_Capture_Method__c'), unknown: !p
                };
            })
            .filter((r) => r.rowType !== 'Tally')
            .reverse();
    }

    async refresh() {
        this.offline = !isOnline();
        if (this.offline) return;
        this.refreshing = true;
        await refreshSilently({ key: 'auditHub-' + this.recordId, wiredResults: [this.scopeWire, this.scansWire], recordIds: [this.recordId] });
        await this.refreshScansQuietly();
        this.refreshing = false;
        this.offline = !isOnline();
    }

    async handleAddScan(e) {
        if (!this.editable) return;
        this.busy = true;
        try {
            await createRecord({ apiName: OBJ, fields: { ...e.detail, demo_p_Visit__c: this.recordId, demo_p_Row_Type__c: 'Scan' } });
            if (this.status === 'New' && !isOnline()) {
                await updateRecord({ fields: { Id: this.recordId, demo_p_Audit_Status__c: 'In Progress', demo_p_Started_Offline__c: true } });
            }
        } catch (err) {
            this.toast('Could not add the scan', this.message(err), 'error');
        } finally {
            this.busy = false;
            this.refreshScansQuietly();
        }
    }

    async handleUpdateScan(e) {
        if (!this.editable) return;
        try {
            await updateRecord({ fields: { Id: e.detail.id, ...e.detail.fields } });
        } catch (err) {
            this.toast('Could not change the scan', this.message(err), 'error');
        } finally {
            this.refreshScansQuietly();
        }
    }

    async handleDeleteScan(e) {
        if (!this.editable) return;
        try {
            await deleteRecord(e.detail.id);
        } catch (err) {
            this.toast('Could not remove the scan', this.message(err), 'error');
        } finally {
            this.refreshScansQuietly();
        }
    }

    async handleSubmit() {
        if (!this.editable) return;
        this.busy = true;
        try {
            await updateRecord({ fields: { Id: this.recordId, demo_p_Audit_Status__c: 'Submitted', demo_p_Submitted_Offline__c: !isOnline() } });
            this.toast(isOnline() ? 'Audit submitted' : 'Audit saved; it will submit when you are back online',
                isOnline() ? 'The tally is ready on this page.' : '', 'success');
            // tally card (and the rest of the page) reload
            this.dispatchEvent(new RefreshEvent());
        } catch (err) {
            this.toast('Could not submit', this.message(err), 'error');
        } finally {
            this.busy = false;
            this.refresh();
        }
    }

    /** Non-cached reload after a change (same reason as the ESS Hub); offline the LDS draft shows instead. */
    async refreshScansQuietly() {
        if (!isOnline()) { this.freshScans = null; return; }
        try {
            const recs = await getScans({ visitId: this.recordId });
            this.freshScans = recs.map((r) => ({
                id: r.Id,
                fields: Object.fromEntries(SCAN_FIELDS.map((f) => f.split('.')[1]).map((k) => [k, { value: r[k] === undefined ? null : r[k] }]))
            }));
            if (this.scopeWire) await refreshApex(this.scopeWire);
        } catch (e) {
            // signal dropped without navigator.onLine flipping: fall back to the LDS copy (shows offline drafts)
            this.freshScans = null;
            // eslint-disable-next-line no-console
            console.debug('demo_p scans refresh skipped', e);
        }
    }

    message(err) {
        const b = err && err.body;
        if (b && b.output && b.output.errors && b.output.errors.length) return b.output.errors[0].message;
        if (b && b.message) return b.message;
        return (err && err.message) || 'Unknown error';
    }
    toast(title, message, variant) { this.dispatchEvent(new ShowToastEvent({ title, message, variant })); }
}
