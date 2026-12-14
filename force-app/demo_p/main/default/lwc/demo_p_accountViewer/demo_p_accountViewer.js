/**
 * demo_p Account viewer: target of the object-wide Account.view quick action (the Salesforce
 * mobile app's offline record view) and of Account.demo_p_View.
 *
 * Account.view applies to EVERY account (all record types, all demos), so this shows a general
 * account card for any account and adds the demo_p hospital extras (Hospital Code) only for the
 * demo_p_Hospital record type.
 *
 * Offline-safe / Komaci-analyzable (checked with @salesforce/eslint-plugin-lwc-graph-analyzer):
 *   - one LDS getRecord with constant field lists; everything except Name is in optionalFields so a
 *     missing field or missing FLS (other demos' users) never fails the wire
 *   - getters contain only a return statement and read this.record directly (no helper/class or
 *     module functions, no module-level constants in getters)
 *   - no Apex, static template
 */
import { LightningElement, api, wire } from 'lwc';
import { getRecord } from 'lightning/uiRecordApi';

const FIELDS = ['Account.Name'];
const OPTIONAL_FIELDS = [
    'Account.RecordTypeId',
    'Account.RecordType.DeveloperName',
    'Account.RecordType.Name',
    'Account.Type',
    'Account.Industry',
    'Account.Phone',
    'Account.Website',
    'Account.AccountNumber',
    'Account.BillingStreet',
    'Account.BillingCity',
    'Account.BillingState',
    'Account.BillingPostalCode',
    'Account.BillingCountry',
    'Account.Owner.Name',
    'Account.Parent.Name',
    'Account.Description',
    'Account.demo_p_Hospital_Code__c'
];

export default class Demo_p_accountViewer extends LightningElement {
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

    /** demo_p_Hospital by developer name; falls back to the org's record type Id if RecordType is not cached. */
    get isHospital() {
        return (
            this.record?.data?.fields?.RecordType?.value?.fields?.DeveloperName?.value === 'demo_p_Hospital' ||
            this.record?.data?.recordTypeId === '012ak00000FjctJAAR'
        );
    }

    get title() {
        return this.record?.data?.fields?.Name?.value ?? 'Account';
    }
    get recordTypeLabel() {
        return this.record?.data?.fields?.RecordType?.value?.fields?.Name?.value ?? this.record?.data?.recordTypeInfo?.name ?? '';
    }
    get name() {
        return this.record?.data?.fields?.Name?.value ?? '—';
    }
    get hospitalCode() {
        return this.record?.data?.fields?.demo_p_Hospital_Code__c?.value ?? '—';
    }
    get accountNumber() {
        return this.record?.data?.fields?.AccountNumber?.value ?? '—';
    }
    get type() {
        return this.record?.data?.fields?.Type?.displayValue ?? this.record?.data?.fields?.Type?.value ?? '—';
    }
    get industry() {
        return this.record?.data?.fields?.Industry?.displayValue ?? this.record?.data?.fields?.Industry?.value ?? '—';
    }
    get phone() {
        return this.record?.data?.fields?.Phone?.value;
    }
    get website() {
        return this.record?.data?.fields?.Website?.value;
    }
    get billingStreet() {
        return this.record?.data?.fields?.BillingStreet?.value ?? '';
    }
    get billingCity() {
        return this.record?.data?.fields?.BillingCity?.value ?? '';
    }
    get billingState() {
        return this.record?.data?.fields?.BillingState?.value ?? '';
    }
    get billingPostalCode() {
        return this.record?.data?.fields?.BillingPostalCode?.value ?? '';
    }
    get billingCountry() {
        return this.record?.data?.fields?.BillingCountry?.value ?? '';
    }
    get hasBillingAddress() {
        return !!(
            this.record?.data?.fields?.BillingStreet?.value ||
            this.record?.data?.fields?.BillingCity?.value ||
            this.record?.data?.fields?.BillingState?.value ||
            this.record?.data?.fields?.BillingPostalCode?.value ||
            this.record?.data?.fields?.BillingCountry?.value
        );
    }
    get ownerName() {
        return this.record?.data?.fields?.Owner?.value?.fields?.Name?.value ?? '—';
    }
    get parentName() {
        return this.record?.data?.fields?.Parent?.value?.fields?.Name?.value ?? '—';
    }
    get description() {
        return this.record?.data?.fields?.Description?.value;
    }
}
