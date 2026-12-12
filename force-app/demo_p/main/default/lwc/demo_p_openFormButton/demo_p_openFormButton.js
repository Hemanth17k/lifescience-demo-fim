/**
 * demo_p "Open ESS" / "Open Audit" button for the Visit record page (phones, online).
 * Phones ignore the dynamic highlights panel's actions (mobile dynamic actions for standard objects are off in this org), and a
 * record-page LWC can't invoke a quick action, so this opens the same screen (c-demo_p_ess-hub / c-demo_p_audit-hub) inline.
 * The page's visibility rule shows it only on phones while the visit is open; the button also hides for non-owners
 * (the hubs block anyone but the owner anyway). Offline the layout's Open ESS / Open Audit quick action still does the job.
 */
import { LightningElement, api, wire } from 'lwc';
import { getRecord, getFieldValue } from 'lightning/uiRecordApi';
import USER_ID from '@salesforce/user/Id';
import VISIT_OWNER from '@salesforce/schema/Visit.OwnerId';

export default class Demo_p_openFormButton extends LightningElement {
    @api recordId;
    /** 'ESS' or 'Audit' (set on the record page). */
    @api formType = 'ESS';
    open = false;
    embedded = true;
    ownerId;

    @wire(getRecord, { recordId: '$recordId', fields: [VISIT_OWNER] })
    handleVisit({ data }) {
        if (data) this.ownerId = getFieldValue(data, VISIT_OWNER);
    }

    get isAudit() { return this.formType === 'Audit'; }
    get label() { return this.isAudit ? 'Open Audit' : 'Open ESS'; }
    get isOwner() { return !!this.ownerId && this.ownerId === USER_ID; }
    get showButton() { return this.isOwner && !this.open; }

    handleOpen() { this.open = true; }
    handleHubClose() { this.open = false; }
}
