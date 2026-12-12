/**
 * demo_p Order viewer: read-only ESS order summary for the phone.
 * Offline-safe: one LDS getRecord with constant field lists (Komaci primes it from
 * the demo_p_Field_Inventory briefcase), static template, no Apex.
 */
import { LightningElement, api, wire } from 'lwc';
import { getRecord, getFieldValue, getFieldDisplayValue } from 'lightning/uiRecordApi';
import CURRENCY from '@salesforce/i18n/currency';

const FIELDS = ['Order.OrderNumber'];
const OPTIONAL_FIELDS = [
    'Order.Account.Name',
    'Order.demo_p_Visit__r.Name',
    'Order.Status',
    'Order.TotalAmount',
    'Order.EffectiveDate',
    'Order.CurrencyIsoCode'
];

export default class Demo_p_orderViewer extends LightningElement {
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

    get title() { return 'Order ' + (this.val('Order.OrderNumber') || ''); }
    get orderNumber() { return this.val('Order.OrderNumber') || '—'; }
    get accountName() { return this.val('Order.Account.Name') || '—'; }
    get visitName() { return this.val('Order.demo_p_Visit__r.Name') || '—'; }
    get status() {
        const d = this.data ? getFieldDisplayValue(this.data, 'Order.Status') : null;
        return d || this.val('Order.Status') || '—';
    }
    get totalAmount() { return this.val('Order.TotalAmount'); }
    get hasAmount() { return this.totalAmount !== null && this.totalAmount !== undefined; }
    get currencyCode() { return this.val('Order.CurrencyIsoCode') || CURRENCY; }
    get effectiveDate() { return this.val('Order.EffectiveDate'); }
}
