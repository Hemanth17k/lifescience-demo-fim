/**
 * demo_p account page (Field Inventory app): the Account Team tab.
 * Reads AccountTeamMembers through the UI API (lightning/uiRelatedListApi), so it doesn't depend on the account's page
 * layout (Related List - Single shows nothing when the layout lacks Account Team) and needs no Apex. AccountTeamMembers
 * isn't Dynamic Related List enabled, hence this component (2026-12-13).
 */
import { LightningElement, api, wire } from 'lwc';
import { getRelatedListRecords } from 'lightning/uiRelatedListApi';

const ROLE_ORDER = ['TM', 'ATM', 'CS', 'AD'];
const F = 'AccountTeamMember.';

export default class Demo_p_accountTeam extends LightningElement {
    @api recordId;
    rows = [];
    loaded = false;
    failed = false;

    @wire(getRelatedListRecords, {
        parentRecordId: '$recordId',
        relatedListId: 'AccountTeamMembers',
        fields: [F + 'Id', F + 'User.Name', F + 'TeamMemberRole', F + 'AccountAccessLevel'],
        pageSize: 50
    })
    wired({ data, error }) {
        if (data) {
            const v = (r, k) => (r.fields[k] ? r.fields[k].displayValue || r.fields[k].value : null);
            this.rows = data.records
                .map((r) => ({
                    id: r.id,
                    name: r.fields.User && r.fields.User.value ? r.fields.User.value.fields.Name.value : '—',
                    role: v(r, 'TeamMemberRole') || '—',
                    access: v(r, 'AccountAccessLevel') || '—'
                }))
                .sort((a, b) => this.rank(a.role) - this.rank(b.role) || a.name.localeCompare(b.name));
            this.loaded = true;
            this.failed = false;
        } else if (error) {
            this.rows = [];
            this.loaded = true;
            this.failed = true;
        }
    }

    rank(role) {
        const i = ROLE_ORDER.indexOf(role);
        return i === -1 ? ROLE_ORDER.length : i;
    }

    get title() { return 'Account Team (' + this.rows.length + ')'; }
    get hasRows() { return this.rows.length > 0; }
    get showEmpty() { return this.loaded && !this.failed && this.rows.length === 0; }
}
