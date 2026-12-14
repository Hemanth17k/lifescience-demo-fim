/**
 * demo_p Location page: "Audits" card = the audit Visits of this Location (Visit.PlaceId, record type demo_p_Audit).
 * A standard related list is not possible here: Visit has no related list on Location that the UI API supports
 * (Places / VisitLocation), and ESS Visits also point their PlaceId at the rep's trunk, so the list must filter by record type.
 * Read-only, LDS GraphQL (no Apex). Each audit number opens the audit Visit.
 */
import { LightningElement, api, wire } from 'lwc';
import { gql, graphql, refreshGraphQL } from 'lightning/uiGraphQLApi';

const COLUMNS = [
    { label: 'Audit', fieldName: 'url', type: 'url', typeAttributes: { label: { fieldName: 'name' }, target: '_self' } },
    { label: 'Type', fieldName: 'auditType' },
    { label: 'Status', fieldName: 'status' },
    { label: 'Due Date', fieldName: 'dueDate', type: 'date-local', typeAttributes: { year: 'numeric', month: 'short', day: '2-digit' } },
    { label: 'Submitted On', fieldName: 'submittedOn', type: 'date', typeAttributes: { year: 'numeric', month: 'short', day: '2-digit' } },
    { label: 'Assigned To', fieldName: 'owner' }
];

export default class Demo_p_locationAudits extends LightningElement {
    @api recordId;
    columns = COLUMNS;
    rows = [];
    error;
    loaded = false;
    _wired;

    @wire(graphql, {
        query: gql`
            query demoPLocationAudits($locationId: ID) {
                uiapi {
                    query {
                        Visit(
                            where: { and: [{ PlaceId: { eq: $locationId } }, { RecordType: { DeveloperName: { eq: "demo_p_Audit" } } }] }
                            orderBy: { CreatedDate: { order: DESC } }
                            first: 50
                        ) {
                            edges {
                                node {
                                    Id
                                    Name { value }
                                    demo_p_Audit_Type__c { value displayValue }
                                    demo_p_Audit_Status__c { value displayValue }
                                    demo_p_Due_Date__c { value }
                                    demo_p_Submitted_On__c { value }
                                    Owner { ... on User { Name { value } } }
                                }
                            }
                        }
                    }
                }
            }
        `,
        variables: '$variables'
    })
    wiredAudits(result) {
        this._wired = result;
        const { data, errors } = result;
        if (data) {
            const edges = data.uiapi?.query?.Visit?.edges || [];
            this.rows = edges.map(({ node }) => ({
                id: node.Id,
                url: '/lightning/r/Visit/' + node.Id + '/view',
                name: node.Name?.value,
                auditType: node.demo_p_Audit_Type__c?.displayValue || node.demo_p_Audit_Type__c?.value,
                status: node.demo_p_Audit_Status__c?.displayValue || node.demo_p_Audit_Status__c?.value,
                dueDate: node.demo_p_Due_Date__c?.value,
                submittedOn: node.demo_p_Submitted_On__c?.value,
                owner: node.Owner?.Name?.value
            }));
            this.error = undefined;
            this.loaded = true;
        } else if (errors) {
            this.error = (errors[0] && errors[0].message) || 'Could not load the audits.';
            this.loaded = true;
        }
    }

    get variables() {
        return { locationId: this.recordId };
    }

    /** Back on the page after creating or working an audit: re-read so the list is current. */
    connectedCallback() {
        if (this._wired) refreshGraphQL(this._wired);
    }

    get title() {
        return 'Audits (' + this.rows.length + ')';
    }
    get hasRows() {
        return this.rows.length > 0;
    }
    get isEmpty() {
        return this.loaded && !this.error && this.rows.length === 0;
    }
}
