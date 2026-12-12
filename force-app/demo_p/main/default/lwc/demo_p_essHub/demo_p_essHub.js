/**
 * demo_p ESS Hub (Stage 4): one component for online and offline.
 * Reads: cacheable getEssContext + LDS related list of lines. Writes: lightning/uiRecordApi only (offline drafts).
 * All business rules run on the server when the status changes.
 * Opened only from the Open ESS quick action (layout action list on phones; record-page LWCs don't run offline).
 * Owner-only: OwnerId and status come from LDS getRecord (primed with the briefcase, so it also works offline) and
 * are compared with @salesforce/user/Id. Anyone else (co-owners, back office, approvers) gets a message and Close.
 */
import { LightningElement, api, wire } from 'lwc';
import { ShowToastEvent } from 'lightning/platformShowToastEvent';
import { createRecord, updateRecord, deleteRecord, getRecord, getFieldValue } from 'lightning/uiRecordApi';
import { CloseActionScreenEvent } from 'lightning/actions';
import USER_ID from '@salesforce/user/Id';
import VISIT_OWNER from '@salesforce/schema/Visit.OwnerId';
import VISIT_STATUS from '@salesforce/schema/Visit.demo_p_ESS_Status__c';
import VISIT_ORDER from '@salesforce/schema/Visit.demo_p_Order__c';
import { getRelatedListRecords } from 'lightning/uiRelatedListApi';
import { getObjectInfo } from 'lightning/uiObjectInfoApi';
import getEssContext from '@salesforce/apex/demo_p_EssController.getEssContext';
import getLines from '@salesforce/apex/demo_p_EssController.getLines';
import { refreshApex } from '@salesforce/apex';
import { registerRefreshHandler, unregisterRefreshHandler } from 'lightning/refresh';
import { refreshSilently, onReconnect, isOnline } from 'c/demo_p_refreshLib';

// Literal list (no .map) so Komaci can read the wire config statically and prime the related list.
const LINE_FIELDS = ['OrderItem.Id', 'OrderItem.Product2Id', 'OrderItem.PricebookEntryId', 'OrderItem.UnitPrice', 'OrderItem.Quantity',
    'OrderItem.demo_p_Lot_Number__c', 'OrderItem.demo_p_Serial_Number__c', 'OrderItem.demo_p_Expiration_Date__c', 'OrderItem.demo_p_Reason__c',
    'OrderItem.demo_p_Replenish__c', 'OrderItem.demo_p_Stock__c', 'OrderItem.demo_p_Stock_Owner__c', 'OrderItem.demo_p_Not_In_Stock__c',
    'OrderItem.demo_p_Approval_Status__c', 'OrderItem.demo_p_Client_Key__c'];
const OPEN = ['New', 'Incomplete']; // demo_p_EssService.OPEN
const sameId = (a, b) => !!a && !!b && String(a).slice(0, 15) === String(b).slice(0, 15);

export default class Demo_p_essHub extends LightningElement {
    @api recordId;
    ctxWire;
    linesWire;
    ctx;
    rawLines = [];      // from the LDS related-list wire (first load, offline drafts)
    freshLines = null;  // from getLines after a change while online; wins over the wire until we go offline
    refreshing = false;
    offline = !isOnline();
    busy = false;
    didInitialRefresh = false;
    unsubscribe;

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
        this.unsubscribe = onReconnect(() => this.refresh());
        // page refresh (AD decision card, back-office action) also reloads the hub
        this.refreshHandlerId = registerRefreshHandler(this.template.host, this.handlePageRefresh.bind(this));
    }
    disconnectedCallback() {
        if (this.unsubscribe) this.unsubscribe();
        if (this.refreshHandlerId) unregisterRefreshHandler(this.refreshHandlerId);
    }
    handlePageRefresh() { return this.refresh().then(() => true); }

    get visit() { return this.visitWire && this.visitWire.data; }
    get visitError() { return this.visitWire && this.visitWire.error; }
    get orderId() { return (this.visit && getFieldValue(this.visit, VISIT_ORDER)) || (this.ctx ? this.ctx.orderId : undefined); }
    get servedAt() { return this.ctx ? this.ctx.servedAt : null; }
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
    get editable() { return !!(this.isOwner === true && this.ctx && this.isOpen); }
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

    /** Lines flattened for the children, with names and badges worked out from primed data. */
    get lines() {
        if (!this.ctx) return [];
        const catalog = new Map(this.ctx.catalog.map((c) => [c.productId, c]));
        const trunkByOwner = new Map(this.ctx.trunks.map((t) => [t.ownerId, t]));
        const src = this.freshLines && isOnline() ? this.freshLines : this.rawLines;
        return src.map((r) => {
            const f = r.fields;
            const v = (k) => (f[k] ? f[k].value : null);
            const product = catalog.get(v('Product2Id')) || {};
            const owner = v('demo_p_Stock_Owner__c') || this.ctx.ownerId;
            const trunk = trunkByOwner.get(owner);
            const lot = v('demo_p_Lot_Number__c'), serial = v('demo_p_Serial_Number__c');
            const up = (x) => (x || '').toUpperCase();
            const inTrunk = v('demo_p_Not_In_Stock__c') ? false : !!(trunk && trunk.rows.some((s) => s.productId === v('Product2Id') &&
                (serial ? up(s.serialNumber) === up(serial) : up(s.lotNumber) === up(lot))));
            const reason = v('demo_p_Reason__c');
            const replenish = !!v('demo_p_Replenish__c');
            return {
                id: r.id, productId: v('Product2Id'), name: product.name || 'Product', catalogNumber: product.catalogNumber,
                lot, serial, ident: serial ? 'SN ' + serial : 'Lot ' + (lot || '-'), expiry: v('demo_p_Expiration_Date__c'),
                reason, replenish, unitPrice: v('UnitPrice'), stockOwner: owner, stockLabel: trunk ? trunk.label : 'Trunk',
                inTrunk, approvalStatus: v('demo_p_Approval_Status__c'),
                needsApproval: replenish && inTrunk && this.ctx.approvalReasons.includes(reason),
                noCharge: this.ctx.noChargeReasons.includes(reason)
            };
        });
    }

    async refresh() {
        this.offline = !isOnline();
        if (this.offline) return;
        this.refreshing = true;
        await refreshSilently({ key: 'essHub-' + this.recordId, wiredResults: [this.ctxWire, this.linesWire], recordIds: [this.recordId] });
        await this.refreshLinesQuietly();
        this.refreshing = false;
        this.offline = !isOnline();
    }

    async handleAddLine(e) {
        if (!this.editable) return;
        const fields = { ...e.detail, OrderId: this.ctx.orderId, Quantity: 1 };
        this.busy = true;
        try {
            await createRecord({ apiName: 'OrderItem', fields });
            if (this.status === 'New' && (this.freshLines || this.rawLines).length === 0) {
                await updateRecord({ fields: { Id: this.recordId, demo_p_ESS_Status__c: 'Incomplete', demo_p_Started_Offline__c: !isOnline() } });
            }
            this.toast('Added', '', 'success');
        } catch (err) {
            this.toast('Could not add the line', this.message(err), 'error');
        } finally {
            this.busy = false;
            this.refreshLinesQuietly();
        }
    }

    async handleUpdateLine(e) {
        if (!this.editable) return;
        try {
            await updateRecord({ fields: { Id: e.detail.id, ...e.detail.fields } });
        } catch (err) {
            this.toast('Could not change the line', this.message(err), 'error');
        } finally {
            this.refreshLinesQuietly();
        }
    }

    async handleDeleteLine(e) {
        if (!this.editable) return;
        try {
            await deleteRecord(e.detail.id);
        } catch (err) {
            this.toast('Could not delete the line', this.message(err), 'error');
        } finally {
            this.refreshLinesQuietly();
        }
    }

    async handleSubmit() {
        if (!this.editable) return;
        this.busy = true;
        try {
            await updateRecord({ fields: { Id: this.recordId, demo_p_ESS_Status__c: 'Submitted', demo_p_Submitted_Offline__c: !isOnline() } });
            this.toast(isOnline() ? 'ESS submitted' : 'ESS saved; it will submit when you are back online', '', 'success');
        } catch (err) {
            this.toast('Could not submit', this.message(err), 'error');
        } finally {
            this.busy = false;
            this.refresh();
        }
    }

    /**
     * After an add / change / delete: reload lines with a non-cached Apex read (refreshApex on the LDS related-list wire
     * did not refetch in testing) and refresh the context so the status line updates. Offline: the LDS draft shows instead.
     */
    async refreshLinesQuietly() {
        if (!isOnline()) { this.freshLines = null; return; }
        if (!this.orderId) return;
        try {
            const recs = await getLines({ orderId: this.orderId });
            this.freshLines = recs.map((r) => ({
                id: r.Id,
                fields: Object.fromEntries(LINE_FIELDS.map((f) => f.split('.')[1]).map((k) => [k, { value: r[k] === undefined ? null : r[k] }]))
            }));
            if (this.ctxWire) await refreshApex(this.ctxWire);
        } catch (e) {
            // signal dropped without navigator.onLine flipping: fall back to the LDS copy (shows offline drafts)
            this.freshLines = null;
            // eslint-disable-next-line no-console
            console.debug('demo_p lines refresh skipped', e);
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
