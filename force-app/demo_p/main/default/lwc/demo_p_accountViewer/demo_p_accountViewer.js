/**
 * demo_p Account viewer: read-only hospital summary for the phone.
 * Offline-safe: one LDS getRecord with constant field lists (Komaci primes it from
 * the demo_p_Field_Inventory briefcase), static template, no Apex.
 * Owner / Parent names are optional: those records may not be cached offline.
 */
import { LightningElement, api, wire } from 'lwc';
import { getRecord, getFieldValue } from 'lightning/uiRecordApi';

const FIELDS = ['Account.Name'];
const OPTIONAL_FIELDS = ['Account.demo_p_Hospital_Code__c', 'Account.Phone', 'Account.Owner.Name', 'Account.Parent.Name'];

export default class Demo_p_accountViewer extends LightningElement {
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

    get title() { return this.val('Account.Name') || 'Hospital'; }
    get name() { return this.val('Account.Name') || '—'; }
    get hospitalCode() { return this.val('Account.demo_p_Hospital_Code__c') || '—'; }
    get phone() { return this.val('Account.Phone'); }
    get ownerName() { return this.val('Account.Owner.Name') || '—'; }
    get parentName() { return this.val('Account.Parent.Name') || '—'; }
}
