/**
 * demo_p Visit "view" router (target of the shared, object-wide Visit.view quick action).
 *
 * Visit.view belongs to another demo (LWC viewVisit). This router keeps their experience
 * unchanged and only switches to demo_p_visitViewer for demo_p record types:
 *   - RecordType.DeveloperName is demo_p_ESS / demo_p_Audit (or, if that optional field is not
 *     cached offline, recordTypeId is exactly one of those two record type Ids) -> demo_p_visitViewer
 *   - anything else (other / null record type), wire error, or no answer within FALLBACK_MS
 *     -> viewVisit (other demo's component, unmodified)
 * Decision is one-way: "theirs" may still upgrade to "ours" if demo_p data arrives late,
 * but "ours" never flips back and "theirs" is never unmounted for a non-demo_p record.
 *
 * Offline-safe: one LDS getRecord with constant field lists, static template, no Apex.
 */
import { LightningElement, api, wire } from 'lwc';
import { getRecord, getFieldValue } from 'lightning/uiRecordApi';

const FIELDS = ['Visit.Id'];
const OPTIONAL_FIELDS = ['Visit.RecordType.DeveloperName'];

const DEMO_P_DEV_NAMES = ['demo_p_ESS', 'demo_p_Audit'];
// Org-specific Ids of demo_p_ESS / demo_p_Audit (org alias Demo); used only when DeveloperName is absent.
const DEMO_P_RT_IDS = ['012ak00000FjctPAAR', '012ak00000FjctOAAR'];

const FALLBACK_MS = 1500;

const PENDING = 'pending';
const OURS = 'ours';
const THEIRS = 'theirs';

export default class Demo_p_visitViewRouter extends LightningElement {
    @api recordId;
    @api objectApiName;

    mode = PENDING;
    timer;

    connectedCallback() {
        // eslint-disable-next-line @lwc/lwc/no-async-operation
        this.timer = setTimeout(() => {
            this.timer = undefined;
            if (this.mode === PENDING) this.mode = THEIRS;
        }, FALLBACK_MS);
    }

    disconnectedCallback() {
        this.clearTimer();
    }

    clearTimer() {
        if (this.timer) {
            clearTimeout(this.timer);
            this.timer = undefined;
        }
    }

    @wire(getRecord, { recordId: '$recordId', fields: FIELDS, optionalFields: OPTIONAL_FIELDS })
    wiredVisit({ data, error }) {
        if (data) {
            if (this.mode === OURS) return;
            if (isDemoP(data)) {
                this.clearTimer();
                this.mode = OURS;
            } else if (this.mode === PENDING) {
                this.clearTimer();
                this.mode = THEIRS;
            }
        } else if (error && this.mode === PENDING) {
            this.clearTimer();
            this.mode = THEIRS;
        }
    }

    get isPending() {
        return this.mode === 'pending'; // literal, not PENDING: Komaci rejects module-level refs in getters
    }
    get isOurs() {
        return this.mode === 'ours';
    }
    get isTheirs() {
        return this.mode === 'theirs';
    }
    get objectName() {
        return this.objectApiName || 'Visit';
    }
}

function isDemoP(data) {
    const dev = getFieldValue(data, 'Visit.RecordType.DeveloperName');
    if (dev) return DEMO_P_DEV_NAMES.includes(dev);
    const rtId = data.recordTypeId;
    return !!rtId && DEMO_P_RT_IDS.includes(rtId);
}
