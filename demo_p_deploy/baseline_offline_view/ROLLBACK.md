# Rollback: Visit.view back to the other demo's viewVisit

On 2026-12-12 demo_p repointed the shared quick action `Visit.view` (owner: other demo, Srihari) from LWC
`viewVisit` to `demo_p_visitViewRouter` (deploy 0Afak00000wWKa5CAG). The router renders `viewVisit` unchanged
for every visit that is not demo_p_ESS / demo_p_Audit. `viewVisit` itself was never modified.

To restore the original `Visit.view` exactly (only that one action; validated with --dry-run, 0Afak00000wWKtRCAW):

```
sf project deploy start -o Demo --metadata-dir demo_p_deploy/baseline_offline_view/rollback_visit_view --wait 20
```

`rollback_visit_view/` holds a single-member package.xml plus the baseline `Visit.view.quickAction`
(`<lightningWebComponent>viewVisit</lightningWebComponent>`). Do NOT deploy `mdapi_qa/` for this: its
package.xml also contains Account/Order/Visit.demo_p_View.

After rollback the `demo_p_visitViewRouter` bundle stays in the org unused (harmless). Also delete or revert
`force-app/demo_p/main/default/quickActions/Visit.view.quickAction-meta.xml` so a later demo_p deploy does not
repoint it again.

# Rollback: Account.view (created by demo_p)

On 2026-12-12 demo_p CREATED the reserved, object-wide `Account.view` quick action (no other demo had one;
checked via QuickActionDefinition) -> LWC `demo_p_accountViewer` (general account card for every record type,
Hospital Code only for demo_p_Hospital). Deploy 0Afak00000wWYzdCAG. Before this, accounts opened offline in the
Salesforce mobile app showed "This object isn't configured for offline access".

To remove it again (deletes only that one action):

```
sf project deploy start -o Demo --metadata-dir demo_p_deploy/baseline_offline_view/rollback_account_view --wait 20
```

Also delete `force-app/demo_p/main/default/quickActions/Account.view.quickAction-meta.xml` so a later demo_p deploy
does not recreate it. `demo_p_accountViewer` stays (still used by Account.demo_p_View).
