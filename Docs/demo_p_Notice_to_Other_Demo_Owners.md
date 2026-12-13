# Notice: demo_p (Field Inventory) changes in our shared Salesforce org

**demo_p** is a small "Field Inventory" demo in this org. It has two workflows on the standard Visit object:
- **ESS**, an electronic sticker sheet for product used in a case;
- **Audit**, a stock count.

All its own components start with `demo_p_`. Below is what it changed that touches other demos or shared setup, as of 13 Dec 2026. A full change log, with rollback steps, is available from the demo_p owner.

## What we changed that touches your demo or shared items

**Surgical / cycle-count demo:**
- **Guard line in 4 of your triggers.** A one-line guard sits at the top of `VisitTrigger`, `PopulateVisitAmount`, `fa_Location_Trigger` and `fa_ProductItem_Trigger`.
  - Each trigger returns early only when *every* record in the batch is a demo_p record. Your records behave as before.
  - Your 9 test classes (51 methods) passed at every logged run since 11 Dec.
- **Billing flow.** `Demo_Order_Default_Billing_Day` now runs version 2. It is the same flow plus one start condition that skips demo_p ESS Orders. Version 1 is still in the org, inactive.
- **Offline `Visit.view`.** It now points to our `demo_p_visitViewRouter`, which shows your `viewVisit` unchanged for every non-demo_p visit. `viewVisit` itself was not modified.

**Everyone (shared setup):**
- **New offline `Account.view`** (`demo_p_accountViewer`). Accounts opened offline in the mobile app now show this card, for every record type. Before this, Account had no offline view.
- **System Administrator profile.** The Field Inventory app is visible, 3 FIM tabs are on, and our record types have layout assignments. Nothing else on the profile changed.
- **Our Back Office demo user** has View All on Visit, Order, Location, ProductItem and ProductRequest (perm sets `demo_p_BO` / `demo_p_Recon`), so it can read those records across the org.
- **Additive changes:**
  - Visit record types `demo_p_ESS` / `demo_p_Audit`, visible only to our profiles;
  - Account Team roles `TM`, `ATM`, `CS` and `AD`, which also show for Opportunity Teams;
  - one Account sharing rule between our roles;
  - 2 WorkTypes;
  - 6 products in the Standard Price Book;
  - `demo_p_` fields, layouts and list views.
- **Our triggers.** They run on Visit, OrderItem, Location, ProductItem and AccountTeamMember saves. They ignore records that aren't ours, and one setting switches them off.
- **Licences.** Our 5 demo users hold Salesforce and Industries Visit licences, and 3 of the 10 Mobile Offline licences.

## What you need to know or do

- **Before redeploying the 4 triggers or the billing flow from your source**, please keep the guard line, or tell us so we can re-apply it. Without it, your automation runs on our records.
- **Dependencies on our side.** The guards depend on our class `demo_p_OtherDemoGuard` and our field `Order.demo_p_Visit__c`. If demo_p is removed, we take the guards out first.
- **`Visit.view` and `viewVisit`.** If you redeploy `Visit.view`, our visits fall back to your offline view. If you change `viewVisit`'s inputs, our router may need an update. Please tell us first.
- **Offline accounts.** Tell us if your demo needs a different offline Account view.
- **Mobile offline setting.** The org-wide setting `enableS1OfflinePref` was switched off on 13 Dec at 16:37 IST. No deploy did this. We are confirming who changed it, and we will restore it if it was not intended.

## Data on shared records

- **51 base-demo accounts** (`SDO_Account_Simple`) are shared read-only with our group. So are their 76 Orders, 215 Assets and 1 Service Contract. No fields were changed.
- **Accusage, Inc., Allied Technologies and Plasmosis, Inc.:**
  - our 4 users are on each account team (read access);
  - `Type` is now **Hospital** (it was Mid-Market, Enterprise and Mid-Market);
  - our hospital code field is filled in;
  - each has one demo_p consignment location with stock;
  - Accusage has one demo ESS and one Audit.
- **Rollback.** Every item has a rollback script that removes exactly what we added. A pre-change backup of your 4 triggers, the flow, the team-role list and the Account sharing rules is kept.

## Conflicts we hit and how we handled them

- **11 Dec, test failures.** For about 7 minutes after our first deploy, our ProductItem trigger would have blocked ProductItem inserts by users who can't see our fields: 23 of your 51 tests failed. We pinned our code to API 61, and your tests have passed since.
- **Offline fields.** Our visits showed your surgery / cycle-count fields offline, so `Visit.view` got a router that falls back to `viewVisit`.
- **Record-type picker.** Your phone Visit New override shows a record-type picker to our users only. We left your override unchanged.
- **File links.** `RosterEntitiesCreationTrigger` refuses file links on emails without a Case, so we attach our PDF as an attachment instead.
- **Order saves.** The managed CPQ / Billing / XOM triggers and `SDO_B2BCommerce_Update_Contact_in_Order` run on our Order saves. We create our Orders in the background and changed nothing of yours.
- **Shared names and types.**
  - An Account record type "Hospital" already existed, so ours is "FIM Hospital".
  - The Location types TRUNK and CONSIGN are shared, so our locations carry a flag.

## Who to contact

The demo_p owner: before redeploying any of the components above, if you need a change rolled back, or if you see anything unexpected on your records.
