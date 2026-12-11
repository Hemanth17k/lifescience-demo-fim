import { LightningElement, api, wire } from 'lwc';
import { getRecord, getFieldValue } from 'lightning/uiRecordApi';
import SAP from '@salesforce/schema/Visit.demo_p_SAP_Log__c';

// Log lines are "HH:mm  message" (demo_p_EssService.appendSap). The billing line is shown as "Billing log  Success".
const BILLING = /^(\d{1,2}:\d{2})?\s*Billing log created\b/;

/** Read-only "Sent to SAP" card. LDS read, so it shows offline after sync. */
export default class Demo_p_essSapPanel extends LightningElement {
    @api recordId;
    @wire(getRecord, { recordId: '$recordId', fields: [SAP] }) visit;
    get entries() {
        const log = getFieldValue(this.visit.data, SAP);
        return log
            ? log.split('\n').filter((l) => l.trim()).map((text, i) => {
                const m = text.match(BILLING);
                return { key: i, text, isBilling: !!m, time: m && m[1] ? m[1] : '' };
            })
            : [];
    }
    get isEmpty() { return this.entries.length === 0; }
}
