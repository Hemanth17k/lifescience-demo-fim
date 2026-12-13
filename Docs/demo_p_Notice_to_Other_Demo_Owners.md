# Notice: demo_p (Field Inventory) changes in our shared Salesforce org

**demo_p** is a small "Field Inventory" demo in this org. It covers two workflows on the standard Visit object:
- **ESS**, an electronic sticker sheet for product used in a case;
- **Audit**, a stock count.

Its own components all start with `demo_p_`. This notice lists what it changed that touches other demos or shared setup, as of 13 Dec 2026. The full log, with evidence and rollback steps, is in `Docs/demo_p_Shared_Org_Change_Log.md`.

## What we changed that touches your demo or shared items

**Surgical / cycle-count demo** (Visit, Location and ProductItem automation, offline Visit view):
- **A one-line guard at the top of 4 of your triggers:** `VisitTrigger`, `PopulateVisitAmount`, `fa_Location_Trigger` and `fa_ProductItem_Trigger`.
  - The trigger returns early only when *every* record in the batch is a demo_p record (our Visit record types, or Locations flagged `demo_p_Is_Demo__c`).
  - Your records behave exactly as before. Your 9 test classes (51 methods) pass. Deployed 11 Dec.
- **Flow `Demo_Order_Default_Billing_Day`:** version 2 is active. It is the same flow, plus a start condition that skips demo_p ESS Orders (`demo_p_Visit__c` is empty). Version 1 is still in the org, inactive.
- **Offline action `Visit.view`:** now points to our component `demo_p_visitViewRouter`.
  - It shows your `viewVisit` unchanged for every visit that is not a demo_p ESS or Audit.
  - `viewVisit` itself was not modified. Changed 12 Dec.

**Everyone (shared setup):**
- **New offline action `Account.view`** (`demo_p_accountViewer`): accounts opened offline in the mobile app now show this card for every record type. Before, there was no offline Account view.
- **System Administrator profile:** the Field Inventory app is visible (not the default), 3 FIM tabs are on, and there are layout assignments for our record types only. Nothing else on the profile changed.
- **Additive changes:**
  - the first record types on Visit (`demo_p_ESS`, `demo_p_Audit`), visible only to our two profiles;
  - Account Team roles `TM`, `ATM`, `CS` and `AD`, which also appear in the Opportunity Team role list;
  - one Account sharing rule between our roles;
  - WorkTypes "Electronic Sticker Sheet" and "Inventory Audit";
  - 6 demo products in the Standard Price Book;
  - `demo_p_` fields, layouts and list views (list views are shared to our roles only).
- **Our triggers on Visit, OrderItem, Location, ProductItem and AccountTeamMember:** they run in every save on those objects, but ignore records that aren't ours and can be switched off at once with one setting.
- **5 demo users:** they use Salesforce and Industries Visit licences, and 3 of the 10 Mobile Offline App Plus licences.

## What you need to know or do

- **If you redeploy any of the 4 triggers or the billing flow** from your own source, the guard line will disappear and your automation will run on our records. Please keep the line, or tell us first and we will re-apply it.
- **Don't remove the guard dependencies on our side.** The guards depend on our class `demo_p_OtherDemoGuard` and our field `Order.demo_p_Visit__c`. If demo_p is ever removed, we will take the guards out first.
- **If you redeploy `Visit.view`**, our ESS / Audit visits will fall back to your offline view. **If you change `viewVisit`'s inputs**, our router may need a small update. Please tell us first.
- **Offline accounts** now open in our `Account.view` card. Tell us if your demo needs something different there.
- **Org setting being confirmed:** the org-wide mobile setting `enableS1OfflinePref` was switched off on 13 Dec, 16:37 IST, under our admin login. No deploy did this. We are confirming who changed it and will restore it if it was not intended. Until then it may affect offline in every demo.

## Data on shared records

- **51 base-demo accounts** (record type `SDO_Account_Simple`): read-only sharing to our group, plus read shares on their 76 Orders, 215 Assets and 1 Service Contract. No fields changed by this. Undo: `unshare_accounts.apex`, `unshare_related.apex`.
- **Accusage, Inc., Allied Technologies and Plasmosis, Inc.:**
  - our 4 users are on each account team (12 rows, read access);
  - `Type` changed to **Hospital** (was Mid-Market, Enterprise and Mid-Market);
  - our own hospital code field is filled in;
  - one demo_p consignment location with stock on each;
  - one demo ESS and one Audit on Accusage.
  - Undo scripts: `unteam_shared_accounts.apex`, `untype_shared_accounts.apex`, `unset_hospital_codes_shared_accounts.apex`, `unconsign_shared_accounts.apex`.
- All rollback scripts are in `demo_p_deploy/` and remove exactly what we added. A pre-change backup of your 4 triggers, the flow, the team-role list and the Account sharing rules is in `backup/touched_before_demo_p/`.

## Conflicts we hit and how we handled them

- **11 Dec, ~7 minutes after our first deploy:** our ProductItem trigger blocked ProductItem inserts by users who can't see our fields, which made 23 of your 51 tests fail. We fixed it by pinning our code to API 61. Your tests have passed 51/51 since.
- **Offline view:** offline, our visits showed your surgery / cycle-count fields, which is why `Visit.view` was repointed with a fallback to `viewVisit`.
- **Phone Visit New:** your override `erpoNewSurgeryScheduleWrapper` shows a record-type picker to our users only. We left your override unchanged.
- **File links:** `RosterEntitiesCreationTrigger` refuses file links on emails without a Case, so we store the PDF as an attachment instead. Your trigger is unchanged.
- **Order saves:** the managed CPQ, Billing and XOM triggers and the process `SDO_B2BCommerce_Update_Contact_in_Order` run on our Order saves. We create our Orders in the background and changed nothing of yours.
- **Shared values:** an Account record type named "Hospital" already existed, so ours is "FIM Hospital". Location types TRUNK / CONSIGN are shared, so ours carry a flag.

## Who to contact

The demo_p owner, before redeploying any of the components above, or if you see anything unexpected on your records.
