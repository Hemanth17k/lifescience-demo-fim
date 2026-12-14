# Baseline: offline "view" state before demo_p changes (retrieved 2026-12-12 from org Demo)

Read-only snapshot, not for deploy. Taken before planning record-type-aware offline viewers.

Org state of the reserved `view` quick action (object-wide offline record view):
- Visit.view   -> LWC `viewVisit` (other demo, owner Srihari, last modified 2026-12-07). Fixed list of
                  surgery / cycle-count fields; no record-type logic, so our ESS/Audit visits show the
                  other demo's surgery and cycle-count fields offline, not ours.
- Account.view -> does not exist
- Order.view   -> does not exist
- Also `view` on Tray__c, Visit_Participant__c, Cycle_Count_Locations__c (other demo), untouched.

demo_p's own viewers (deployed in 9a4071b, not on any layout): Visit/Account/Order.demo_p_View ->
demo_p_visitViewer / demo_p_accountViewer / demo_p_orderViewer.

Folders:
- mdapi_qa/  : the four quick actions above (Visit.view + our three demo_p_View)
- mdapi_ctx/ : viewVisit LWC, our Visit ESS/ESS Office/Audit, Hospital and ESS Order layouts and flexipages

Change after this snapshot (2026-12-12): Visit.view now -> `demo_p_visitViewRouter` (source:
force-app/demo_p/main/default/quickActions/Visit.view.quickAction-meta.xml). This is another demo's action
repointed by demo_p; the router shows viewVisit unchanged for all non-demo_p visits. Rollback: ROLLBACK.md
(single-action folder rollback_visit_view/).

Change (2026-12-12, later): Account.view CREATED -> `demo_p_accountViewer` (all account record types; hospital extras for
demo_p_Hospital). Deploy 0Afak00000wWYzdCAG. Rollback: ROLLBACK.md (rollback_account_view/, destructive delete of Account.view).
Viewers/router rewritten to pass @salesforce/eslint-plugin-lwc-graph-analyzer (Komaci) with 0 findings.
