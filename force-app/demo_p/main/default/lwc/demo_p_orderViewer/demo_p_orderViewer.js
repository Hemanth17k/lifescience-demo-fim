/**
 * demo_p Order viewer: read-only ESS order summary for the phone.
 * Offline-safe: one LDS getRecord with constant field lists (Komaci primes it from
 * the demo_p_Field_Inventory briefcase), static template, no Apex. Getters are return-only and read
 * this.record directly (no helper functions) so @salesforce/eslint-plugin-lwc-graph-analyzer passes.
 */
import { LightningElement, api, wire } from 'lwc';
import { getRecord } from 'lightning/uiRecordApi';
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

    get hasData() {
        return !!this.record?.data;
    }
    get hasError() {
        return !!this.record?.error && !this.record?.data;
    }

    get title() {
        return 'Order ' + (this.record?.data?.fields?.OrderNumber?.value ?? '');
    }
    get orderNumber() {
        return this.record?.data?.fields?.OrderNumber?.value || '—';
    }
    get accountName() {
        return this.record?.data?.fields?.Account?.value?.fields?.Name?.value || '—';
    }
    get visitName() {
        return this.record?.data?.fields?.demo_p_Visit__r?.value?.fields?.Name?.value || '—';
    }
    get status() {
        return this.record?.data?.fields?.Status?.displayValue || this.record?.data?.fields?.Status?.value || '—';
    }
    get totalAmount() {
        return this.record?.data?.fields?.TotalAmount?.value;
    }
    get hasAmount() {
        return this.record?.data?.fields?.TotalAmount?.value !== null && this.record?.data?.fields?.TotalAmount?.value !== undefined;
    }
    get currencyCode() {
        return this.record?.data?.fields?.CurrencyIsoCode?.value || CURRENCY;
    }
    get effectiveDate() {
        return this.record?.data?.fields?.EffectiveDate?.value;
    }
}
