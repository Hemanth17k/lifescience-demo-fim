/**
 * demo_p Visit viewer: read-only ESS / Audit summary for the phone.
 * Offline-safe: one LDS getRecord with constant field lists (Komaci primes it from
 * the demo_p_Field_Inventory briefcase), static template, no Apex. Getters are return-only and read
 * this.record directly (no helper functions) so @salesforce/eslint-plugin-lwc-graph-analyzer passes.
 *
 * "Open ESS" / "Open Audit" (same as demo_p_openFormButton on the online record page): shown to the visit
 * owner while the visit is open (ESS New/Incomplete, Audit New/In Progress). Tapping it swaps the card for
 * c-demo_p_ess-hub / c-demo_p_audit-hub (embedded) with a Close button. The hub is gated on `open` only, so a
 * submit inside the hub (status flips via LDS) does not unmount it. Hub branches use if:true / if:false:
 * the analyzer drops children of lwc:if / lwc:else from its graph. Offline the hub reads what the Open ESS /
 * Open Audit quick actions (same hubs, same recordId) primed; it is not primed through this viewer (see 07_Offline.md §7.9).
 */
import { LightningElement, api, wire } from 'lwc';
import { getRecord } from 'lightning/uiRecordApi';
import USER_ID from '@salesforce/user/Id';

const FIELDS = ['Visit.Name'];
const OPTIONAL_FIELDS = [
    'Visit.OwnerId',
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

    /** true while the embedded hub is shown in place of the read-only card. */
    open = false;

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

    // Open ESS / Open Audit
    get isOwner() {
        return !!this.record?.data?.fields?.OwnerId?.value && this.record.data.fields.OwnerId.value === USER_ID;
    }
    /** Open = ESS New/Incomplete, Audit New/In Progress (picklist API values; same lists as the hubs). */
    get isOpenVisit() {
        return this.isAudit
            ? this.record?.data?.fields?.demo_p_Audit_Status__c?.value === 'New' || this.record?.data?.fields?.demo_p_Audit_Status__c?.value === 'In Progress'
            : this.record?.data?.fields?.demo_p_ESS_Status__c?.value === 'New' || this.record?.data?.fields?.demo_p_ESS_Status__c?.value === 'Incomplete';
    }
    get showOpenButton() {
        return this.isOwner && this.isOpenVisit;
    }
    get openLabel() {
        return this.isAudit ? 'Open Audit' : 'Open ESS';
    }

    handleOpen() {
        this.open = true;
    }
    handleHubClose() {
        this.open = false;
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
