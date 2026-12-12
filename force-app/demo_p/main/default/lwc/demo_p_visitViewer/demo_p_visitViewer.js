/**
 * demo_p Visit viewer: read-only ESS / Audit summary for the phone.
 * Offline-safe: one LDS getRecord with constant field lists (Komaci primes it from
 * the demo_p_Field_Inventory briefcase), static template, no Apex. Getters are return-only and read
 * this.record directly (no helper functions) so @salesforce/eslint-plugin-lwc-graph-analyzer passes.
 */
import { LightningElement, api, wire } from 'lwc';
import { getRecord } from 'lightning/uiRecordApi';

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

    get hasData() {
        return !!this.record?.data;
    }
    get hasError() {
        return !!this.record?.error && !this.record?.data;
    }

    /** ESS vs Audit: record type developer name, falling back to the label / audit status when the RecordType row is not cached. */
    get isAudit() {
        return this.record?.data?.fields?.RecordType?.value?.fields?.DeveloperName?.value
            ? this.record.data.fields.RecordType.value.fields.DeveloperName.value === 'demo_p_Audit'
            : this.record?.data?.recordTypeInfo?.name
              ? this.record.data.recordTypeInfo.name === 'Audit'
              : !!this.record?.data?.fields?.demo_p_Audit_Status__c?.value;
    }
    get title() {
        return (this.isAudit ? 'Audit ' : 'ESS ') + (this.record?.data?.fields?.Name?.value ?? '');
    }
    get iconName() {
        return this.isAudit ? 'standard:task2' : 'standard:visit_templates';
    }

    // ESS
    get accountName() {
        return this.record?.data?.fields?.Account?.value?.fields?.Name?.value || '—';
    }
    get visitNumber() {
        return this.record?.data?.fields?.Name?.value || '—';
    }
    /** ESS Visit Date (date only); older or uncached records fall back to the planned start datetime. */
    get visitDay() {
        return this.record?.data?.fields?.demo_p_Visit_Date__c?.value;
    }
    get visitDate() {
        return this.record?.data?.fields?.PlannedVisitStartTime?.value;
    }
    get essStatus() {
        return this.record?.data?.fields?.demo_p_ESS_Status__c?.displayValue || this.record?.data?.fields?.demo_p_ESS_Status__c?.value || '—';
    }
    get visitType() {
        return this.record?.data?.fields?.demo_p_Visit_Type_Name__c?.value || '—';
    }
    get orderNumber() {
        return this.record?.data?.fields?.demo_p_Order__r?.value?.fields?.OrderNumber?.value || '—';
    }
    get formType() {
        return this.record?.data?.fields?.demo_p_Form_Type__c?.value || '—';
    }
    get notes() {
        return this.record?.data?.fields?.demo_p_Notes__c?.value || '—';
    }

    // Audit
    get placeName() {
        return this.record?.data?.fields?.Place?.value?.fields?.Name?.value || '—';
    }
    get auditStatus() {
        return this.record?.data?.fields?.demo_p_Audit_Status__c?.displayValue || this.record?.data?.fields?.demo_p_Audit_Status__c?.value || '—';
    }
    get auditType() {
        return this.record?.data?.fields?.demo_p_Audit_Type__c?.displayValue || this.record?.data?.fields?.demo_p_Audit_Type__c?.value || '—';
    }
    get dueDate() {
        return this.record?.data?.fields?.demo_p_Due_Date__c?.value;
    }
}
