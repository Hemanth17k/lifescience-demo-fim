import { LightningElement, api, wire } from 'lwc';
import { getRecord, getFieldValue } from 'lightning/uiRecordApi';
import SAP from '@salesforce/schema/Visit.demo_p_SAP_Log__c';

/** Read-only "Sent to SAP (simulated)" card. LDS read, so it shows offline after sync. */
export default class Demo_p_essSapPanel extends LightningElement {
    @api recordId;
    @wire(getRecord, { recordId: '$recordId', fields: [SAP] }) visit;
    get entries() {
        const log = getFieldValue(this.visit.data, SAP);
        return log ? log.split('\n').filter((l) => l.trim()).map((text, i) => ({ key: i, text })) : [];
    }
    get isEmpty() { return this.entries.length === 0; }
}
