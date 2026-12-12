/**
 * demo_p Visit viewer: read-only ESS / Audit summary for the phone.
 * Offline-safe: one LDS getRecord with constant field lists (Komaci primes it from
 * the demo_p_Field_Inventory briefcase), static template, no Apex.
 */
import { LightningElement, api, wire } from 'lwc';
import { getRecord, getFieldValue, getFieldDisplayValue } from 'lightning/uiRecordApi';

const FIELDS = ['Visit.Name'];
const OPTIONAL_FIELDS = [
    'Visit.RecordType.DeveloperName',
    'Visit.Account.Name',
    'Visit.Place.Name',
    'Visit.PlannedVisitStartTime',
    'Visit.demo_p_Visit_Date__c',
    'Visit.demo_p_ESS_Status__c',
    'Visit.demo_p_Visit_Type_Name__c',
    'Visit.demo_p_Order__r.OrderNumber',
    'Visit.demo_p_Form_Type__c',
    'Visit.demo_p_Notes__c',
    'Visit.demo_p_Audit_Status__c',
    'Visit.demo_p_Audit_Type__c',
    'Visit.demo_p_Due_Date__c'
];

export default class Demo_p_visitViewer extends LightningElement {
    @api recordId;
    @api objectApiName;

    @wire(getRecord, { recordId: '$recordId', fields: FIELDS, optionalFields: OPTIONAL_FIELDS })
    record;

    get data() {
        return this.record && this.record.data;
    }
    get hasData() {
        return !!this.data;
    }
    get hasError() {
        return !!(this.record && this.record.error) && !this.data;
    }

    val(field) {
        return this.data ? getFieldValue(this.data, field) : null;
    }
    disp(field) {
        if (!this.data) return null;
        const d = getFieldDisplayValue(this.data, field);
        return d !== null && d !== undefined ? d : getFieldValue(this.data, field);
    }

    /** ESS vs Audit: record type developer name, falling back to the label / audit status when the RecordType row is not cached. */
    get isAudit() {
        const dev = this.val('Visit.RecordType.DeveloperName');
        if (dev) return dev === 'demo_p_Audit';
        const label = this.data && this.data.recordTypeInfo && this.data.recordTypeInfo.name;
        if (label) return label === 'Audit';
        return !!this.val('Visit.demo_p_Audit_Status__c');
    }
    get title() {
        return (this.isAudit ? 'Audit ' : 'ESS ') + (this.val('Visit.Name') || '');
    }
    get iconName() {
        return this.isAudit ? 'standard:task2' : 'standard:visit_templates';
    }

    // ESS
    get accountName() { return this.val('Visit.Account.Name') || '—'; }
    get visitNumber() { return this.val('Visit.Name') || '—'; }
    /** ESS Visit Date (date only); older or uncached records fall back to the planned start datetime. */
    get visitDay() { return this.val('Visit.demo_p_Visit_Date__c'); }
    get visitDate() { return this.val('Visit.PlannedVisitStartTime'); }
    get essStatus() { return this.disp('Visit.demo_p_ESS_Status__c') || '—'; }
    get visitType() { return this.val('Visit.demo_p_Visit_Type_Name__c') || '—'; }
    get orderNumber() { return this.val('Visit.demo_p_Order__r.OrderNumber') || '—'; }
    get formType() { return this.val('Visit.demo_p_Form_Type__c') || '—'; }
    get notes() { return this.val('Visit.demo_p_Notes__c') || '—'; }

    // Audit
    get placeName() { return this.val('Visit.Place.Name') || '—'; }
    get auditStatus() { return this.disp('Visit.demo_p_Audit_Status__c') || '—'; }
    get auditType() { return this.disp('Visit.demo_p_Audit_Type__c') || '—'; }
    get dueDate() { return this.val('Visit.demo_p_Due_Date__c'); }
}
