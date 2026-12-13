# demo_p: shared-org change log

This log lists everything the demo_p (Field Inventory) work changed in the shared Salesforce org that is owned by, or shared with, other demos. It also lists every conflict we hit with another demo and how it was resolved.

**About this log:**
- It is internal, so it uses API names throughout.
- It was built read-only on 2026-12-13. Nothing was deployed, no Apex was run and no record was edited to produce it.
- Times are UTC. IST is UTC+5:30.

**The org:**
- Org Id `00Dak00001W3zBDEAZ`. My Domain `accellorerpo`.
- CLI alias today: **`DemoP`**, user `hemanth.medtech@accellor.com` (005ak00000ppKs9).
- Every write in the transcripts used the alias **`Demo`**, and so do all rollback scripts and docs (`sf … -o Demo`).
- `DemoP` is the same org: the documented deploy ids `0Afak00000wWKa5CAG` and `0Afak00000wWYzdCAG` resolve in its DeployRequest table.
- **Before running any rollback below, replace `-o Demo` with `-o DemoP`, or re-create the `Demo` alias.**

**Evidence codes used in the tables:**

| Code | Source |
|---|---|
| **AT** | A SetupAuditTrail row. All 55,432 rows from 2026-12-01 were exported. The CLI user has 3,346 rows, from 2026-12-09T18:59 to 2026-12-13T17:04. |
| **DR** | A Tooling DeployRequest. 292 since 2026-12-10, all by the CLI user: 126 real and 166 check-only. **No other user deployed anything to the org in that period.** |
| **Q** | A read-only SOQL query run 2026-12-13. |
| **R** | A metadata retrieve into the scratch folder (`…\scratchpad\changelog\`) on 2026-12-13. This includes all 98 profiles with our record types, app and tabs. |
| **BK** | The pre-demo_p backup zip `backup/touched_before_demo_p/Demo_touched_components_baseline_2026-12-11.zip` (commit `47f737d`). It holds the 4 other-demo triggers, the billing flow, `SalesTeamRole` and `Account.sharingRules`. |
| **TX** | A session transcript, grepped only. This covers the main session plus about 38 sub-agent transcripts. |
| **git** | A commit on `demo_p/batch-a`. |

---

## 1. Summary

**Risk rubric.** Each row was rated when it was written, and the counts below were taken from the table rows.

| Rating | Meaning |
|---|---|
| **High** | We changed a component or a record field that **another demo owns**, or an org-wide setting, and the change is live today. Or a redeploy or removal by either side breaks the other. |
| **Medium** | Shared or standard setup that other demos' users or admins can see, or that couples our code to shared objects or scarce resources. |
| **Low** | Additive and scoped to our users, groups, roles, app or our own records. |
| **Info** | Reverted, or never deployed. Listed so nothing is missed. |

**Counts:**

| Section | High | Medium | Low | Info | Rows |
|---|---|---|---|---|---|
| 2. Metadata (M1–M25) | 6 | 4 | 14 | 1 | 25 |
| 3. Data (D1–D13) | 1 | 2 | 8 | 2 | 13 |
| 5. Org-wide settings (O1–O4) | 1 | 0 | 1 | 2 | 4 |
| **Total** | **8** | **6** | **23** | **5** | **42** |

Section 4 also lists **24 conflicts (C1–C24)**:
- 4 still carry the High risk of the rows they point to: C3, C4 and C5 (the guards, M1–M5) and C6 (`Visit.view`, M6).
- The other 20 are Low or None.

**Still affecting other demos today** (all verified live on 2026-12-13):
1. Guard lines are live in 4 other-demo triggers: `VisitTrigger` (created by Pravin), and `PopulateVisitAmount`, `fa_Location_Trigger` and `fa_ProductItem_Trigger` (Srihari's).
   - Their flow `Demo_Order_Default_Billing_Day` runs **our** version 2. Their version 1 is Obsolete.
   - These triggers and the flow now depend on our `demo_p_OtherDemoGuard` class and our field `Order.demo_p_Visit__c`.
2. Their `Visit.view` offline action points to our `demo_p_visitViewRouter`, not to their `viewVisit`.
3. `Account.view`, the offline record view for **every** account in the org, is ours.
4. `Account.Type` was changed from Mid-Market / Enterprise / Mid-Market to **Hospital** on 3 base-demo accounts: Accusage, Allied Technologies and Plasmosis.
5. The org-wide mobile setting `enableS1OfflinePref` is now **false**.
   - It was `true` on 2026-12-12 (TX).
   - The AT row `s1OfflinePrefOnOff` at 2026-12-13T11:07:48 is by the CLI user's login. No Claude command made this change. See O1.
6. The **System Administrator** profile, which every demo's admins use, shows our app and 3 of our tabs (DefaultOn) and has 5 of our layout assignments.

---

## 2. Changes to shared or standard metadata

How the **owner** column reads:
- **other demo:** owned by another demo.
- **standard-shared:** a standard or shared org component.
- **ours on shared:** our component placed on a standard or shared object.

| # | Area | Component | What we changed | Owner | Why | Roll back with | Current state (verified 2026-12-13) and evidence | Risk to other demos |
|---|---|---|---|---|---|---|---|---|
| M1 | Apex trigger | `VisitTrigger` (Visit) | Added 2 lines at the top: a comment and `if (demo_p_OtherDemoGuard.allOurs(Trigger.new)) return;`. Nothing else changed (diff vs BK). | other demo (created by pravin.medtech, last changed by srihari.medtech 12-07) | Stop their Visit automation from running on batches made only of demo_p_ESS / demo_p_Audit visits (00_Overview §3.1). **The user approved this** (applies to M1–M5): TX 2026-12-10 16:58 "add one logic to ignore our records"; 2026-12-11 03:35 "we can deploy"; 03:36 choice "Run their tests first, then deploy". **The owners were not told** (P5). | Deploy the BK copy of `triggers/VisitTrigger.trigger`, with their tests (`tests_others_list.txt`, 9 classes / 51 methods). **Do this before deleting `demo_p_OtherDemoGuard`**: the trigger won't compile without it. | Guard is live. LastModifiedBy CLI user at 2026-12-11T03:53:47 (Q `ApexTrigger`). AT `changedApexTrigger` 03:53:47. DR `0Afak00000wOIK9CAO` (142 components, the only deploy that ever included the guards). Source: `demo_p_deploy/guards_mdapi`. | **High.** Live edit to their code. If they redeploy from their own source the guard vanishes silently, and their automation then runs on our visits. If we remove our class first, their trigger breaks. |
| M2 | Apex trigger | `PopulateVisitAmount` (Visit) | Same guard line. | other demo (srihari) | Same as M1. | BK copy, as for M1. | Live. Same AT, DR and Q as M1. | **High**, same as M1. |
| M3 | Apex trigger | `fa_Location_Trigger` (Location) | Same guard line. A batch counts as ours when every row has `demo_p_Is_Demo__c = true`. | other demo (srihari, cycle count) | Their trigger is switched on (`Execute_Location_Trigger` = TRUE) and would set owners and shares on our TRUNK / CONSIGN Locations (01_Foundation §1.9). | BK copy, as for M1. | Live. Same AT, DR and Q as M1. | **High**, same as M1. |
| M4 | Apex trigger | `fa_ProductItem_Trigger` (ProductItem) | Same guard line. A batch counts as ours when its parent Location is ours. | other demo (srihari) | Same as M3 (`Execute_Product_Item_Update_Owner_Trigger` = TRUE). | BK copy, as for M1. | Live. Same AT, DR and Q as M1. | **High**, same as M1. |
| M5 | Flow | `Demo_Order_Default_Billing_Day` | Version 2 adds a start filter `demo_p_Visit__c IsNull` (diff vs BK). The filter is on the field, because the start filter can't read RecordType. | other demo (srihari, created 12-07) | The flow would set the billing day on our ESS Orders. Our Orders set `blng__BillingDayOfMonth__c` themselves (04_ESS). | Activate version 1 (`301ak00004RYORsAAP`, now Obsolete) in Setup → Flows, or deploy the BK flow. **Do this before deleting `Order.demo_p_Visit__c`.** | Version 2 (`301ak00004UL15fAAD`) is Active, LastModifiedBy CLI user 2026-12-11T03:53:38 (Q Tooling `Flow`). AT `createdinteractiondefversion` / `deactivated…` v1 / `activated…` v2 at 03:53:29–38. DR `wOIK9`. | **High.** Their flow now runs our version and depends on our field. |
| M6 | Quick action (offline record view) | `Visit.view` | Repointed from their LWC `viewVisit` to our LWC `demo_p_visitViewRouter`. The router shows `viewVisit` unchanged for every visit that is not demo_p_ESS / demo_p_Audit. `viewVisit` itself was not touched. | other demo (srihari, created 12-07) | Offline, our ESS / Audit visits showed their surgery and cycle-count fields. The user approved on 2026-12-12 at 11:38 ("Visit yes but we shouldn't break other one's"). A note to Srihari was drafted at 11:49 but **not sent** (TX). | `sf project deploy start -o DemoP --metadata-dir demo_p_deploy/baseline_offline_view/rollback_visit_view --wait 20` (only dry-run so far, `wWKtR`). Then delete or revert `force-app/.../quickActions/Visit.view.quickAction-meta.xml`. | Points to `demo_p_visitViewRouter` (R). QuickActionDefinition `view`/Visit created by srihari, LastModifiedBy CLI user 2026-12-12T11:45:02 (Q). `viewVisit` last modified by srihari 2026-12-07 (Q). DR `0Afak00000wWKa5CAG`. git `4290601`. Not in AT (edits to a quick action are not audited). | **High.** Their offline Visit view now runs through our code. If they redeploy `Visit.view`, our offline view breaks. If they change `viewVisit`'s API, their own view may break inside our router. |
| M7 | Quick action (offline record view) | `Account.view` (new) | **Created** the reserved, object-wide offline view for Account, using LWC `demo_p_accountViewer`. It covers every record type; the Hospital Code shows only for demo_p_Hospital. Before this, accounts opened offline showed "not configured for offline". | standard-shared (we created it; no demo had one) | Offline account view for our reps. Approval is **inferred only** (TX 2026-12-12 13:07, "is view done as api name for action"). No explicit OK was given for the org-wide effect, which also reaches the other briefcases (ERPO, RSD_Region_Inventory, Service_Appointments). | `--metadata-dir demo_p_deploy/baseline_offline_view/rollback_account_view` (destructive; only dry-run so far). Then delete `force-app/.../quickActions/Account.view.quickAction-meta.xml`. | Exists, created and last modified by the CLI user 2026-12-12T13:25:18 (Q). AT `createdQuickActionCustom` "Created Action on Account: view" at 13:25:18. DR `0Afak00000wWYzdCAG`. git `b0db118`. | **Medium.** Every demo's mobile users now get our viewer for any account opened offline. |
| M8 | Profile | **System Administrator** (`Admin`) | <ul><li>Field Inventory app Visible (not default).</li><li>Tabs `demo_p_New_ESS`, `demo_p_Hospital_Inventory`, `demo_p_Trunk_Inventory` Hidden → DefaultOn.</li><li>`demo_p_Non_Serialized_Product__c` DefaultOn, then back to Hidden.</li><li>5 layout assignments:<ul><li>Account FIM Hospital → demo_p Hospital Layout (was Account Layout)</li><li>ProductRequest FIM Replenishment → demo_p Replenishment Office Layout</li><li>Visit ESS → demo_p ESS Office Layout</li><li>Visit Audit → demo_p Audit Layout (both Visit rows were Visit Layout)</li><li>Order ESS → demo_p ESS Order Layout (was Order Layout)</li></ul></li></ul>Our record types are **not** visible on this profile (R). | standard-shared | The user asked for this: TX 2026-12-11 08:58 "can we share with system admin too"; 05_Approvals §5. Commit `ae0f9c4`. | No rollback file. Deploy a partial `Admin` profile with app `visible=false`, the 3 tabs `Hidden`, and the 5 layout assignments back to the previous layouts listed in AT. The layout assignments also disappear once our record types are deleted. | Current (R, all 98 profiles scanned): app visible; the 3 tabs DefaultOn; Non Serialized Product and My Delivery Hidden; no demo_p record type visible. AT `profileTabsetChangedStandard`, `profileCustAppStandard`, `profilePageLayoutChangedStandard` at 2026-12-11T10:53:43, 12:19:41 and 13:53:16. DR `0Afak00000wR6BECA0`. Source: `force-app/.../profiles/Admin.profile-meta.xml`. | **Medium.** Every admin of every demo sees the Field Inventory app in the App Launcher and 3 FIM tabs. Their own pages are unchanged. |
| M9 | Record types | `Visit.demo_p_ESS`, `Visit.demo_p_Audit` | The **first record types on Visit** (Visit had only Master). Compact layout mapping for both went from System Default to "Inherit from Primary". | standard-shared object | Our two workflows (01_Foundation). The user decided this (TX 2026-12-10 16:58). | Delete only after every demo_p Visit is deleted (destructive deploy of both record types). | Exactly these 2 record types are on Visit (R). Visible only on profiles `demo_p Field User` / `demo_p Office User` (all 98 scanned, R) and on perm set `demo_p_Admin_Setup`. AT `updatedCompactLayoutMapping` 2026-12-11T03:53:13. DR `wOIK9`. | **Medium.** Visit now has `RecordTypeId`. Other profiles see no record types, so they keep creating Master visits. The phone record-type picker is covered in C7. |
| M10 | Apex triggers (ours) on shared standard objects | `demo_p_VisitTrigger` (Visit), `demo_p_OrderItemTrigger` (OrderItem), `demo_p_LocationTrigger` (Location), `demo_p_ProductItemTrigger` (ProductItem), `demo_p_AccountTeamMemberTrigger` (AccountTeamMember) | New triggers. They run in **every** transaction on these objects, including other demos'. Each returns at once when kill switch `demo_p_Settings__c.demo_p_Triggers_On__c` is off, then filters to our records. The AccountTeamMember trigger collects the account and user ids of every team-row change before filtering. | ours on shared | ESS, stock and sharing logic. | Turn the kill switch off (instant), or destructive deploy. | All 8 of our triggers are Active (Q `ApexTrigger`). Kill switch on: `demo_p_Triggers_On__c = true`, org default, LastModified 2026-12-13T12:30:34 (Q). AT `createdApexTrigger` 2026-12-11T03:53:47, 05:21:13 and 11:02:41. | **Medium.** It adds CPU and SOQL to other demos' saves on these objects. C1 shows the failure mode, which is fixed. |
| M11 | Standard value set | `SalesTeamRole` | Added `TM`, `ATM`, `CS`, `AD`. The 11 existing values are unchanged (diff vs BK). | standard-shared | Account team roles for our sharing model. Approval inferred from the batch A sign-off (TX 2026-12-11 02:35). | Deploy the BK `SalesTeamRole` after deleting the team rows that use these roles (D3 plus the seed rows on our hospitals). Then check in Setup that the values are gone. | 15 values (R). AT `createdPicklistWithColor` ×4 at 2026-12-11T03:52:43. DR `wOIK9`. | **Low.** Additive, but the values appear in every demo's Account Team **and Opportunity Team** role pickers. |
| M12 | Sharing rules | `Account.sharingRules`, new owner rule `demo_p_Hospitals_to_Back_Office` | One rule: owned by role and subordinates `demo_p_AD`, shared to role `demo_p_Back_Office`, Account Read, Contact/Opportunity/Case None. The other 36 Account rules are unchanged (36 → 37 vs BK). Deploying it started an org-wide Account sharing recalculation. | ours on shared | Back Office sees our hospitals. | No rollback file. Destructive deploy of `SharingOwnerRule` `Account.demo_p_Hospitals_to_Back_Office`. | 37 rules (R). AT `insertSharingRuleWithPrincipals` 2026-12-11T03:54:06, then `recalcSharingRuleStart` / `Complete` 03:54:20–03:54:35. | **Low.** Only our roles are involved. The 15 s recalculation is over. |
| M13 | Record types on other standard objects | `Account.demo_p_Hospital` (label "FIM Hospital"), `Order.demo_p_ESS`, `Product2.demo_p_Device`, `ProductRequest.demo_p_Replenishment`, `ProductRequestLineItem.demo_p_Replenishment` | New record types. The compact layout mapping for each went from System Default to "Inherit from Primary". | ours on shared | Isolation keys (00_Overview §3). | Destructive deploy after our records are deleted. | Present (R). Visible only on our 2 profiles and `demo_p_Admin_Setup` (R, 98 profiles). AT `updatedCompactLayoutMapping` 2026-12-11T03:53:13. | **Low.** Another account record type named "Hospital" already existed, so ours is labelled "FIM Hospital" (C11). |
| M14 | Custom fields on standard objects | 48 `demo_p_` fields: Visit 22, OrderItem 12, Product2 4, ProductRequest 4, Location 3, Account 1, Order 1, ProductRequestLineItem 1 | New fields only. FLS comes only from our perm sets and profiles. | ours on shared | Data model. | Destructive deploy. **Do M5 (the flow) before deleting `Order.demo_p_Visit__c`.** | Present. AT `createdCF*` 2026-12-11 onwards. `Account.demo_p_Hospital_Code__c` holds values on 3 base-demo accounts (D5). | **Low.** |
| M15 | Page layouts on standard objects | `Account-demo_p Hospital Layout`, `Location-demo_p Location Layout`, `Location-demo_p Location Office Layout`, `Order-demo_p ESS Order Layout`, `ProductRequest-demo_p Replenishment (Office) Layout`, `Visit-demo_p ESS Layout`, `Visit-demo_p ESS Office Layout`, `Visit-demo_p Audit Layout` | Our own layouts. Assigned to our 2 profiles, plus System Administrator for our record types (M8). **No other demo's layout was edited.** | ours on shared | Our pages. | Destructive deploy. | AT `accountlayout`, `orderlayout` and `profilePageLayoutChanged*`. All edits are on demo_p layouts only (AT, CLI user). | **Low.** |
| M16 | List views on standard objects | 15 views: Visit ×11, ProductRequest ×2, Account `demo_p_FIM_Hospitals`, Location `demo_p_FIM_Locations` | New list views, each shared only to our groups or roles (`demo_p_Reps`, `demo_p_Field_Offline`, `demo_p_AD`, `demo_p_Back_Office`). | ours on shared | Back-office queues. | Destructive deploy. | Source `sharedTo` checked for all 15. git `877e255`, `fba5b64`, `deedf76`. | **Low.** |
| M17 | Quick actions on standard objects (ours) | `Account.demo_p_New_ESS`, `Account.demo_p_View`, `Location.demo_p_Create_Audit`, `Order.demo_p_View`, `ProductRequest.demo_p_Replenishment_Action`, `Visit.demo_p_Back_Office_Action`, `Visit.demo_p_Open_ESS`, `Visit.demo_p_Open_Audit`, `Visit.demo_p_View` | New actions, placed only on our layouts and pages. `Visit.demo_p_View` is unused (open item 5 in memory). | ours on shared | Our screens. | Destructive deploy. | AT `createdQuickActionCustom` 2026-12-11 / 12. | **Low.** |
| M18 | Lightning page activations | Field Inventory app (`demo_p_Field_Inventory`) | Page assignments are **app-scoped**, by app × profile × record type, for profiles `demo_p Field User`, `demo_p Office User` and **`Admin`**:<ul><li>Account (`demo_p_Hospital` **and `SDO_Account_Simple`**) → `demo_p_Account_Page`</li><li>Visit ESS / Audit → our pages</li><li>Order ESS → `demo_p_Order_ESS_Page`</li><li>App default Location → `demo_p_Location_Page`</li></ul>**No org-default activation.** The object-level View overrides on Visit (`SalesLayout_v2`), Account, Contact and Product2 (SDO pages) are other demos' and unchanged (R). | ours on shared | Our record pages inside our app. | Redeploy the app without them, or deactivate in Lightning App Builder. | R of `demo_p_Field_Inventory.app` (16 assignments). AT `createdActionOverride` "View (Lightning Page null)" ×2 at 2026-12-13T06:58:22 (the app-level Location default). git `4c0bd86`, `fba5b64`. | **Low.** Only inside our app. An admin who opens an SDO account **in our app** sees our Account page. |
| M19 | Layout assignments on our profiles that use other demos' layouts | `SDO - Account`, `SDO - Contact`, `Account Layout` (Account/Contact, Master and SDO record types); `Order Product Layout` (OrderItem) | We changed our profiles only. The layouts themselves are unchanged. | other demo's layouts, our profiles | Account and Contact pages for our users. | Remove the assignments from our profiles. | AT `profilePageLayoutChangedCustom` 2026-12-12T11:57:14 and 2026-12-13T11:23:15. DR `0Afak00000wWFaQCAW` (`demo_p_deploy/profile_layout_fix`). git `4434bb7`, `3eef393`. | **Low.** This is a dependency: if SDO renames or deletes those layouts, our profiles need fixing. |
| M20 | Roles | `demo_p_AD` (FIM Area Director) and `demo_p_Back_Office` at the **top level** (no parent); `demo_p_TM`, `demo_p_ATM`, `demo_p_CS` under `demo_p_AD` | New roles. | ours on shared hierarchy | Sharing model. | Destructive deploy after the users are moved off them. | AT `createdrole` ×5 at 2026-12-11T03:52:43. | **Low.** Visible in the org's role hierarchy. |
| M21 | Public groups | `demo_p_Field_Offline` (FIM Field Offline), `demo_p_Reps` (FIM Reps) | New groups. `demo_p_Field_Offline` also contains the **shared admin user** `hemanth.medtech` (added 2026-12-11T13:37:13). | ours | Briefcase assignment and the read share (D1). | Delete the groups or remove the admin user. | Members: the 5 demo users + admin / 3 reps (Q `GroupMember`). AT `createdgroup`, `groupMemberAdded`. | **Low.** Through this group the admin user receives the D1 / D2 shares and the briefcase. |
| M22 | Briefcase | `demo_p_Field_Inventory` | New briefcase, assigned to group `demo_p_Field_Offline`. The Account rule is **unfiltered** (every account the user can see). Linked to the connected apps **Salesforce for iOS / Android** (the user did this in Briefcase Builder; it can't be deployed). | ours | Offline. | Deactivate or delete the briefcase. | AT `briefcaseConnectedAppCreate` ×2 at 2026-12-12T12:59:11; rule changes 12-11 / 12-12. A direct assignment to the admin user was made at 12:42:59 and removed at 12:45:41 (a Claude sub-agent experiment; net effect none). | **Low.** The admin user is in the group and can see everything, so the admin's own phone would download every account. |
| M23 | Custom notification type and delivery settings | `demo_p_Field_Inventory` (0MLak0000038WPBGA2) | New type, enabled for `Chatter_for_iOS` and `Chatter_for_Android`. | ours | Bells. | Disable in Setup → Notification Delivery Settings; destructive deploy. | Q `CustomNotificationType`. AT `changeAppNotificationSettingEnabledToOn` ×2 at 2026-12-13T14:14:09. This was **not** done by a Claude command; most likely the user did it in Setup right after asking about missing notifications (TX 14:13). | **Low.** Only our notification type. |
| M24 | Debug logging setup | Tooling `DebugLevel` `demo_p_slowcreate` + 4 `TraceFlag`s (2026-12-13, sub-agent a69c8c4b) | Created and not deleted. The TraceFlags expire on their own; the DebugLevel stays. Earlier DebugLevels and TraceFlags (12-11, 12-12) were deleted. | ours in shared Setup | Diagnosing slow ESS create. | Delete the DebugLevel in Setup → Debug Levels. | TX (command sweep). Not re-queried. | **Low.** Clutter only. |
| M25 | Visit list-view button | `demo_p_deploy/visit_list_button/` (`Visit.object` with `searchLayouts` `listViewButtons` = `Schedule_Procedure` + `demo_p_New_Form`) | **Never deployed** (parked in `a9720d1`). In the org, Visit still has only `Schedule_Procedure` (Q Tooling `WebLink`; R `Visit.object`). | n/a | — | Don't deploy it without re-retrieving Visit: it rewrites Visit's `searchLayouts`, which hold the other demo's `Schedule_Procedure` button. | Not in the org. | **Info.** |

---

## 3. Changes to shared data

Our own records are not listed, except where they sit on another demo's records. Our own records are: our 3 `demo_p_Hospital` accounts (Northgate General, Lakeside Medical Center, Maple Ridge Hospital, owned by Tara), the 3 trunks, the 3 hospital consignments, stock, ESS / Audit visits, orders and replenishments.

| # | Data | What we did | Owner of the records | Why | Rollback script | Current state (verified 2026-12-13) | Risk |
|---|---|---|---|---|---|---|---|
| D1 | `AccountShare` (Manual, Read; Opportunity, Case and Contact Read) | 51 manual Read shares to group `demo_p_Field_Offline` on 51 `SDO_Account_Simple` accounts (the list is in `demo_p_deploy/shared_accounts.csv`). The accounts themselves were not changed by this script. | other demo (SDO base data, created by pravin 12-01) | Our users and admin can read the base-demo accounts and their contacts, opportunities and cases. User request: TX 2026-12-12 11:36 ("like 50 of them for each of our users") and 12:55. Note that manual shares are dropped if an account's owner changes. | `demo_p_deploy/unshare_accounts.apex` (deletes exactly these). | **51** rows, all `SDO_Account_Simple` (Q). TX: run 2026-12-12T11:46, re-run 13:04–13:23 (51 updated). git `4c0bd86`, `46400dc`. | **Low.** Additive read for our group only. |
| D2 | Manual `OrderShare`, `AssetShare`, `ServiceContractShare` (Read) | Shares to `demo_p_Field_Offline` on the Orders, Assets and Service Contracts of those 51 accounts and of our 3 hospitals. | other demo | Same as D1 (those objects have their own Private OWD). Covers only the records that existed when the script ran. | `demo_p_deploy/unshare_related.apex` | **76** OrderShare, **215** AssetShare, **1** ServiceContractShare (Q). TX: 2026-12-12 13:04–13:23. | **Low.** |
| D3 | `AccountTeamMember` | **12 rows** on 3 base-demo accounts: Tara `TM`, Alex `ATM`, Casey `CS` and Dana `AD` on each of **Accusage, Inc.** (`001ak00004NuU63AAF`, owner Paul Partner), **Allied Technologies** (`001ak00004NuTm8AAF`, owner Bill South) and **Plasmosis, Inc.** (`001ak00004NuU5mAAF`, owner Pravin). Account Read; Opportunity, Case and Contact None. | other demo's accounts | New ESS picker. The user chose this: TX 2026-12-13 05:36, answer "Add our team" / "our 3 and 3 more"; 02_Security §2.2a. | `demo_p_deploy/unteam_shared_accounts.apex` (deletes the 12 Ids in `team_shared_accounts_rows.csv`). | **12** rows, created 2026-12-13T06:00:33. They are the **only** team rows on these accounts (Q). | **Medium.** Visible in the Account Team list on other demos' accounts. Our `demo_p_AccountTeamMemberTrigger` reacts to them. |
| D4 | `Account.Type` (standard field) | Set to **Hospital** on the same 3 accounts. Before: Accusage Mid-Market, Allied Enterprise, Plasmosis Mid-Market (taken from the script header; **Type has no field history**, Q `AccountHistory`). | **other demo's records, standard field** | Hospital-type accounts for the demo. **The user asked for this:** TX 2026-12-13 06:41, "can we change them to hopital as type on account". git `238d5e3`. | `demo_p_deploy/untype_shared_accounts.apex` (restores those 3 values). | **Hospital** on all 3 (Q). Run 2026-12-13T07:00 (TX). These 3 are the only non-demo_p accounts last modified by us (Q). | **High.** We changed a standard field on records another demo owns and may report or filter on. It contradicts 02_Security §2.2a ("We don't change these accounts' owner, record type or fields"). |
| D5 | `Account.demo_p_Hospital_Code__c` (our field) | Set to `HOSP-D` / `HOSP-E` / `HOSP-F` on the same 3 accounts. | other demo's records, our field | Lets the requested "FIM Hospitals" list view filter on code, because `Type = Hospital` is already used by 12 other accounts. **No explicit user approval found** (TX): this was Claude's choice. | `demo_p_deploy/unset_hospital_codes_shared_accounts.apex` | Set (Q). LastModified 2026-12-13T11:02:49 by the CLI user (Q). | **Low.** The field is invisible to other demos, but this bumped LastModifiedDate / By on their accounts. |
| D6 | `Location` (CONSIGN) + `ProductItem` + `demo_p_Non_Serialized_Product__c` + `LocationShare` | 3 consignment Locations linked to the 3 accounts by our lookup `demo_p_Account__c`: `Consignment - Accusage, Inc.` (131ak000002AeZJAA0), `… - Allied Technologies` (…AeZKAA0) and `… - Plasmosis, Inc.` (…AeZLAA0). Owned by Tara, `demo_p_Is_Demo__c = true`, with 10 stock rows, their ProductItems and manual shares to the team rows. | ours, placed on other demo's accounts | Option (b). The user approved: TX 2026-12-13 06:41 "2 yes" and 08:05 "3 yes". A dry run first made the **account owner** (another demo's user) the Location owner; this was fixed to the TM team row before the real run (C21). | `demo_p_deploy/unconsign_shared_accounts.apex` | All 3 exist, created 2026-12-13T08:39:49 (Q). TX: `consign_real` at 08:39 after release `wZGEz`. **The script's header still says "NOT RUN YET"; that is stale.** | **Low.** Our records. The guards (M3, M4) keep the other demo's Location and ProductItem triggers off them. |
| D7 | Our transactions on a base-demo account | 1 demo_p ESS Visit, 1 demo_p Audit Visit and 1 demo_p_ESS Order on **Accusage, Inc.** | ours, on other demo's account | Demo of an ESS on a shared account. | Delete through our screens, or `unconsign` (deletes audits on those Locations). | Counts (Q, grouped by account). None on Allied or Plasmosis. | **Low.** Shows in Accusage's related lists for anyone with access (OWD Private). |
| D8 | Users and licences | 5 users: Tara Mendez `dptm`, Alex Turner `dpatm`, Casey Shah `dpcs`, Dana Adler `dpad`, Jordan Price `dpbo` (`*.demo_p@fimdemo-00dak00001w3zbd.com`).<br>They use 5 **Salesforce** licences and these permission set licences: **Industries Visit** ×5, **Mobile Offline App Plus User** ×3 (Tara, Alex, Casey), **Health Cloud Starter** ×1 (Tara, assigned outside Claude at 12:36). | standard-shared licence pool | Personas (00_Overview §4). Seed approved (TX 2026-12-11, answer "Yes, run both steps"). | No script. Deactivate the users (they can't be deleted) and remove the PSL assignments. | All active (Q). PSL pool today: Mobile Offline App Plus **8/10 used** (4 ours, counting the admin), Industries Visit 27/80 (6 ours), Health Cloud Starter 3/10 (2 ours) (Q). AT `createduser` ×5 and `PermSetLicenseAssign` at 2026-12-11T04:24. | **Medium.** Scarce Mobile Offline PSLs are held by our users. |
| D9 | The shared admin user `hemanth.medtech` (the CLI user) | Got all 10 of our perm sets (incl. `demo_p_Admin_Setup` "FIM Demo Admin"), PSL and PS **Mobile Offline App Plus User**, **Industries Visit** and **Health Cloud Starter**, Flow User and Offline User flags on, and membership of `demo_p_Field_Offline`. | standard-shared (admin user) | Admin runs setup, tests and Login-As (01_Foundation §1.9). The perm sets were assigned by Claude. The PSLs and flags at 03:50–03:51 were **not** assigned by a Claude command; most likely the user did it in Setup after asking "can you check offline license is there or not" (TX 03:49). | Remove the assignments in Setup (no script). | Q `PermissionSetAssignment` (10 rows), `PermissionSetLicenseAssign`. AT 2026-12-11T03:50–03:57 and 08:29:53. | **Low.** Affects that admin login only. |
| D10 | `WorkType` | **Electronic Sticker Sheet** (`08qak000000RnsfAAC`) and **Inventory Audit** (`08qak000000RnsgAAC`), with shares, stored in `demo_p_Settings__c`. | standard-shared object | Visit WorkType for ESS / Audit. | Delete after our Visits are deleted (no script). | Both exist, created 2026-12-11T04:24:13 (Q). | **Low.** They show in every demo's WorkType lookups. |
| D11 | `Product2` + `PricebookEntry` | 6 `demo_p_Device` products with **6 entries in the Standard Price Book**. `update_gtins` changed 5 of them on 2026-12-12 (TX). | standard-shared price book | Device catalogue. | Delete the products and entries after our orders are deleted (no script). | 6 standard price book entries (Q). | **Low.** They appear in other demos' product and price book pickers. |
| D12 | Tara's profile | Changed `demo_p Field User` → **System Administrator** at 2026-12-11T12:40:50, and back at 12:58:09. **Not done by a Claude command** (TX); the back-change was a Claude `data update`. | ours | The user did it to troubleshoot (TX 12:43: "when i assign system admin it's working right"). The cause found was missing API Enabled, which was added to `demo_p_Base` with the user's OK at 12:57. Claude then switched her back. | — | Reverted: profile is `demo_p Field User` (Q). AT `changedprofileforusercusttostd` / `stdtocust`. | **Info.** |
| D13 | Perm set `demo_p_Admin_Setup` | 17 user-management permissions turned on (Manage Users, Manage Roles, Reset Passwords, Manage Sharing, …) at 2026-12-11T08:22:36, then all turned off at 11:02:53. | ours (assigned to the shared admin) | Most likely the user enabled "Manage MFA in API" on this perm set in Setup (TX 08:22 "ok enabled"), and Salesforce added the dependent permissions. Our source never had them, so Claude's next redeploy of the perm set (Stage 6, 11:02) removed them all. | — | Off (AT `PermSetDisableUserPerm` ×17). **Any future deploy of `demo_p_Admin_Setup` strips permissions added by hand.** | **Info.** |

The 12-13 throwaway records (3 audits and 1 ESS Visit) were created and deleted (TX). Whether the throwaway ESS's Order was also deleted is not visible (see Gaps).

---

## 4. Conflicts we hit

| # | What happened | Demo / component | How we resolved it | Residual risk |
|---|---|---|---|---|
| C1 | After the first deploy (2026-12-11T03:52, our Apex at API 68.0), our SOQL and DML ran with the running user's field access. Other demos' users can't see our fields, so **`demo_p_ProductItemTrigger` failed their ProductItem inserts: 23 of their 51 test methods failed.** | Srihari's cycle-count demo (`fa_ProductItem_Trigger_test` and others) | All our classes and triggers moved to **API 61.0**, redeployed at 04:00:23 (`0Afak00000wOKKLCA4`). Their tests then passed 51/51 (09_Verification §9.1; 01_Foundation §1.9). | **None now.** For about 7 minutes (03:53–04:00 UTC on 12-11), real ProductItem inserts by other demos' users could have failed. |
| C2 | Their test `fa_Location_Trigger_Handler_Test.setup` was **already timing out** before our change (41/42 baseline). | Srihari | Recorded as pre-existing (09_Verification). | Low. Theirs to fix. |
| C3 | Their `fa_Location_Trigger` and `fa_ProductItem_Trigger` are switched on and would set owners and shares on our TRUNK / CONSIGN stock (`LocationType` values are shared). | Srihari | Guards M3 and M4, shipped in the same package as our inventory code. | See M3 / M4. |
| C4 | Their flow `Demo_Order_Default_Billing_Day` sets the billing day on every Order. Its start filter can't read RecordType. | Srihari | Guard on `demo_p_Visit__c IsNull` (M5). Our ESS Orders set `blng__BillingDayOfMonth__c = '1'` themselves. | See M5. The flow depends on our field. |
| C5 | Their `VisitTrigger` / `PopulateVisitAmount` (pricing discrepancy queueable, visit amount) would run on our visits. | Pravin / Srihari | Guards M1 and M2. Acceptance: no `ProcedurePricingDiscrepancyQueueable` for our visits. | See M1 / M2. |
| C6 | Offline, our ESS / Audit visits opened in their `Visit.view` (`viewVisit`), which showed their surgery and cycle-count fields. | Srihari (`Visit.view`, `viewVisit`) | Repointed `Visit.view` to our router, which falls back to `viewVisit` (M6). Baseline and rollback are in `demo_p_deploy/baseline_offline_view/`. | **High.** Two-way coupling (M6). Their own visits opened offline under the router are not phone-proven. |
| C7 | On the phone, Visit **New** shows a record-type picker for our users. This comes from our 2 Visit record types plus their phone New override `erpoNewSurgeryScheduleWrapper` (`skipRecordTypeSelect = false`). | Srihari (Visit New override, Small form factor) | The user said **no** to flipping their flag. The picker is accepted, and their override is untouched. Our record types can't come off our profiles, or the Apex insert fails ("RT not valid for user"). | Low. Only our users see the picker. Other profiles have no Visit record types (R). |
| C8 | `RosterEntitiesCreationTrigger` (on ContentDocumentLink) refuses every file link to an EmailMessage without a Case (ListException). Our ESS / Audit PDF could not be linked to the logged email. | Roster package / other demo | `demo_p_EmailLog` attaches an **Attachment copy** instead (header comment; 04_ESS). | Low. |
| C9 | `SDO_Tool_SalesforceRewind_Task` and the managed `XOMTaskTrigger` fire on the Email Task behind our logged EmailMessage. | SDO / XOM (vlocity) | Checked with a rolled-back probe as admin: both accept it. No change made. | Low. A future change on their side could break our email logging, not theirs. |
| C10 | Saving an ESS Order runs 3 managed packages' Order triggers (SBQQ, blng, vlocity_ins) and the other demo's process `SDO_B2BCommerce_Update_Contact_in_Order`. This caused 7–30 s stalls, and billing required fields failed our first Order inserts (05:24–07:18 on 12-11). | CPQ / Billing / XOM packages, SDO | Order creation moved to a Queueable (`117e484`, user "3 yes"). `demo_p_Base` was given read on about 374 managed fields and 16–19 Billing / CPQ objects (`demo_p_deploy/managed_read_fields.json`). Billing day is set by us. Excluding their process builder would need their OK; not done. | Low. The managed triggers can't be guarded and still stamp SBQQ / blng defaults on our Orders. They have not been tested on the shared accounts: one supervised ESS on Accusage is still pending. |
| C11 | An Account record type labelled "Hospital" already exists. | base demo | Ours is labelled **FIM Hospital** (`demo_p_Hospital`). | None. |
| C12 | The shared System Administrator profile has **Edit Read Only Fields**, so admins can edit our read-only Dynamic Forms fields. | standard profile | Left alone (decision 2026-12-13; `be0b35e` not reverted). | Low. |
| C13 | Our users had no layout for SDO account and contact record types, so Account and Contact pages failed for them. | SDO layouts | Assigned the SDO layouts to **our** profiles (M19). | Low. We depend on the SDO layouts. |
| C14 | Adding team roles **replaces the whole `SalesTeamRole` list** on deploy. | standard value set | Our file is the retrieved list plus our 4 values (M11; diff vs BK shows additions only). | Low. A later deploy of an outdated copy by anyone would drop values. |
| C15 | Briefcases deployed as metadata are not linked to the mobile apps, so the briefcase showed 0 records. | platform | The user linked it to Salesforce for iOS / Android in Briefcase Builder (AT 2026-12-12T12:59:11). | Re-check the link after any briefcase deploy. |
| C16 | Other demos' Visit flows run only for their own `VisitTypeName__c` ("Surgical Event" / "Cycle Count" / Credit / Rebill). Ours is null. Re-checked 2026-12-12 17:59 and 2026-12-13 05:57 (TX). | Srihari | No guard needed (00_Overview §3.1). | Low. It would matter if they widen their entry criteria. **Latent:** an ESS given VisitType "Surgical Event" would start his owner-reassign and order-creation flows. |
| C17 | The pre-build conflict check on 2026-12-10 (C1–C19 in TX) found these clashes:<ul><li>7 field names clash with ours.</li><li>`Product_Line__c` is a picklist in the org but text in the reference pack.</li><li>USD is the only currency.</li><li>`VisitorTrigger` grants Edit to visitors.</li><li>A plain deploy of the reference pack would overwrite the Visit / Location layouts, the Visit page and `Visit.view`.</li></ul> | all | We used the `demo_p_` prefix and our own record types, layouts and pages. We built our own co-owner object, so `VisitorTrigger` is untouched. We reuse TRUNK / CONSIGN with the `demo_p_Is_Demo__c` flag. We added no CAD currency and no new location types (user declined both). | Low. |
| C18 | On the phone, Visit New / Edit are the other demo's Aura overrides (`erpoNewSurgeryScheduleWrapper` / `erpoEditSurgeryScheduleWrapper`), which warn every non-admin. The desktop Visit list has no New button. | Srihari | We built our own entry points (New ESS tab, Create Audit, Open ESS / Open Audit). Their overrides are untouched. | Low. |
| C19 | Mobile dynamic actions are **off** org-wide. | org setting | Not changed. Status checks inside our LWCs are used instead. | None. |
| C20 | On 2026-12-11 (~08:50–10:51) every deploy failed with HTTP 405. | My Domain rename to `accellorerpo` (srihari's audit rows; not ours) | The user logged the CLI in again. | None. |
| C21 | Our Location trigger made the **account owner** the owner of a CONSIGN Location. On the shared accounts that would have been another demo's user (Paul Partner, Bill South, Pravin). The co-owner list also offered Bill South. | base-demo users | Found in the 2026-12-13 dry run (07:10). The owner is now the account's TM team row, and the co-owner rule ignores other demos' owners. Fixed before the real run (user "3 yes", 08:05). | None. No live record got a wrong owner. |
| C22 | Their Visit flows add about 45 SOQL queries in test context. Two of our tests hit SOQL 101 in release `wZGEz`; the other demos' tests passed. | Srihari's flows | `startTest` / `stopTest` splits in our tests (`d0d1a2c`, `6fdf437`, `259b3f5`). | Low. A governor-limit risk in big mixed transactions. |
| C23 | Kill-switch windows: during each Apex release (5–8 min) the switch is off. Records saved in that window get none of our automation; Visit 00001721 got no Order and was repaired with Order 00000482. A seed rerun also turned the switch on for about 20 s. | ours | Releases toggle the switch off and back on, and it is verified after each one. | Low. Only our records. |
| C24 | The Account Team related list isn't on the other demo's Account layout, and it can't be used as a Dynamic Related List. | SDO layouts | We built our own LWC tab (`demo_p_accountTeam`, `35eed75`). Their layout is unchanged. | None. |

**Test runs against other demos:**
- Every Apex release ran the other demos' 9 test classes / 51 methods (`scratchpad\tests_others_list.txt`): `fa_ProductItem_Trigger_test`, `fa_Location_Trigger_Test`, `visitTrigger_custom_test`, `VisitTriggerUtilTest`, `Erpo_VisitTriggerHandler_Test`, `VisitAmountTest`, `fa_ProductItem_Trigger_Handler_test`, `VisitAccessTest` and `fa_Location_Trigger_Handler_Test`.
- Recorded passes: 51/51 on 12-11 after the API fix, at 13:20 on 12-11, in `apex_window` on 12-12 16:29–16:59, and in the 12-13 releases `wZGEz`, `wZJrB` and `wZbMf` (TX, 04_ESS: `707ak00002JacHJ`).
- The result for the last release `wZvDJ` (12-13 11:57) is not logged (see Gaps).
- Each Apex release toggled the kill switch off and on. It is **on** now (Q).

---

## 5. Org-wide settings touched, and things done at the user's request

| # | Setting | What happened | Who / why | Current state | Risk |
|---|---|---|---|---|---|
| O1 | Mobile setting **`enableS1OfflinePref`** (Setup → Salesforce Mobile App offline / caching), org-wide | AT `s1OfflinePrefOnOff` at **2026-12-13T11:07:48** (16:37 IST) by the CLI user's login. "OnOff" means it was turned off. | **Not done by any Claude command.** No real deploy ran at that time (DR: only check-only deploys at 11:06–11:07, then real 1-component page deploys at 11:08:23 / 11:09:03), and no transcript command ever deployed Mobile settings. It must have been changed in Setup under the admin login. Around then the user was testing as that login on browser and phone (TX 10:59). It was never discussed or approved in the transcripts. 07_Offline §7.8 says the setting "was already on (shared org; not changed)". Read-only retrieves on 12-10, 12-11 and 12-12 (last at 12:28–12:35) all read `true` (TX). | **`false`** (R `Mobile.settings`, 2026-12-13). | **High.** Org-wide, live, and it affects every demo's mobile offline behaviour. Confirm with the user who switched it and whether to switch it back. |
| O2 | `enableAdminLoginAsAnyUser` (Login-As) | Not changed. The admin used Login-As as our 5 users (111 `suOrgAdminLogin` rows) for browser tests and captures. | — | `true` (R `Security.settings`). No AT change in the period. | **Info.** |
| O3 | Email deliverability | Not changed (no AT row) and never checked. Claude asked the user to check it on 12-11 at 02:35 and 11:44, with no confirmation (00_Overview P2, still Open). Emails do go out: Dana got the AD approval email on 12-11, and the ESS 00002343 PDF was emailed on 12-13 (TX). So it is not "No access". | — | Unknown level (see Gaps). | **Info.** |
| O4 | Account sharing recalculation | Started by the deploy of our sharing rule (M12). | Deploy `wOIK9` | Completed 2026-12-11T03:54:35 (AT). | **Low.** |

**Org-wide items not changed** (no AT row in 2026-12-10..13 by any user):
- Account Teams enablement (already on)
- org-wide email addresses (only `sdo@salesforce.com`, created 12-01 by pravin, Q)
- OWDs (Private, unchanged)
- mobile dynamic actions (off, not changed; C19)
- password policy and MFA (checked only)
- Visit feed tracking (off)
- session and security settings
- My Domain

**Declined by the user:** CAD currency, new location types, the `skipRecordTypeSelect` flip, and the Visit list button (M25).
- The My Domain rename and `useSandboxOrgDomainPrefOffOn` were by srihari on 12-11. They broke some of our REST deploy retries (TX), but they are not ours.

**Done at the user's explicit request:**

| Change | Evidence (TX = user message, UTC) |
|---|---|
| Guards in other demos' triggers and flow (M1–M5) | 2026-12-10 16:58; 2026-12-11 03:35; 03:36 "Run their tests first, then deploy" |
| Visit record types (M9) | 2026-12-10 16:58 |
| System Administrator gets the app, tabs and layouts (M8) | 2026-12-11 08:58 "can we share with system admin too" |
| `Visit.view` repoint (M6) | 2026-12-12 11:38 "Visit yes but we shouldn't break other one's" |
| Account page for `SDO_Account_Simple` in our app (M18) | 2026-12-12 11:36 |
| Account read shares (D1, D2) | 2026-12-12 11:36 and 12:55 |
| Team rows on 3 base-demo accounts (D3) | 2026-12-13 05:36 |
| Type = Hospital on those accounts (D4) | 2026-12-13 06:41 |
| Consignments on those accounts (D6) | 2026-12-13 06:41 / 08:05 |
| Briefcase app link (C15, M22) | Done by the user in Briefcase Builder |
| Visit New override left alone (C7) | 2026-12-13 09:46, "1 no" |

**Not explicitly approved:**
- `Account.view` (M7): inferred only.
- Hospital codes on the 3 base-demo accounts (D5): no approval found.
- `SalesTeamRole` values (M11): inferred from the batch sign-off.

---

## 6. Open items and coordination with other demo owners

1. **Tell Srihari and Pravin about the guards** (M1–M5). Item P5 in `00_Overview §9`, "tell the owners before Stage 1 is deployed", is **still Open**: no evidence they were told.
   - Ask them to keep the guard line if they redeploy `VisitTrigger`, `PopulateVisitAmount`, `fa_Location_Trigger`, `fa_ProductItem_Trigger` or `Demo_Order_Default_Billing_Day`.
   - Or ask them to tell us, so we can re-apply the guards with `node demo_p_deploy/build_package.js` (see `demo_p_deploy/README.md`).
2. **`Visit.view`** (M6). If Srihari redeploys his `Visit.view`, our ESS / Audit offline view falls back to his fields. If he changes `viewVisit`'s public API, the router needs a check.
3. **`Account.view`** (M7). Tell the other demo owners that the offline account view in this org is now ours, and that it applies to every record type.
4. **O1 `enableS1OfflinePref` is off.** Confirm who turned it off on 2026-12-13 and whether to restore it. It affects every demo's offline.
5. **D4 `Account.Type` on the 3 base-demo accounts.** Decide whether to keep it or run `untype_shared_accounts.apex`. Tell the owners (Paul Partner, Bill South and Pravin's accounts) either way. The 12 team rows (D3) and the consignments (D6) are on the same accounts.
6. **Removal order** if demo_p is ever taken out (09_Verification §9.4, extended here):
   1. Guards out of the 4 triggers, and flow v1 reactivated (BK). Only then delete `demo_p_OtherDemoGuard` and `Order.demo_p_Visit__c`.
   2. `rollback_visit_view`, then `rollback_account_view`. Only then delete `demo_p_visitViewRouter` / `demo_p_accountViewer`.
   3. The data rollback scripts: `unconsign`, `unteam`, `untype`, `unset_hospital_codes`, `unshare_related` and `unshare_accounts`.
   4. The System Administrator profile reset (M8), the sharing rule (M12) and the `SalesTeamRole` values (M11).
   5. Users deactivated, PSLs freed, WorkTypes, products and price book entries deleted.
7. **Stale docs and scripts:**
   - `consign_shared_accounts.apex` / `unconsign_shared_accounts.apex` headers say "NOT RUN YET".
   - 02_Security §2.2a says the 3 accounts' fields are not changed.
   - 07_Offline §7.8 says `enableS1OfflinePref` is on and unchanged.
   - The memory note and all scripts use alias `Demo`; the CLI alias is now `DemoP`.
   - 01_Foundation §1.9 says "The profile isn't touched" about System Administrator; it was touched later (M8).
8. **Licences.** Mobile Offline App Plus is at 8/10. Free ours (D8, D9) if another demo needs them.
9. Delete the leftover DebugLevel `demo_p_slowcreate` (M24) and the unused `Visit.demo_p_View` (M17). The deletion is pending the user's OK.
10. **Hospital codes on the 3 base-demo accounts (D5)** had no explicit approval. Confirm with the user, or run `unset_hospital_codes_shared_accounts.apex`.
11. **Scope of "51/51".** The other-demo tests we run cover only the 9 classes behind the guarded triggers. They do not cover their flows, the managed packages, or the Account / ContentDocumentLink / Task triggers.
12. **Extra queries in other demos' saves.** Our `demo_p_AccountTeamMemberTrigger` and ProductItem insert path still add a query to other demos' transactions. Trimming them was offered but not approved.
13. **The private GitHub repo holds other demos' metadata.** `backup/` (`Demo_org_baseline.xml` and the BK zip) is in it. Keep the repo private, or tell the owners.
14. **Hand-added permissions.** Any redeploy of `demo_p_Admin_Setup` strips permissions added in Setup (D13). Re-add "Manage MFA in API" if the user still needs it.
15. **Managed packages on the shared accounts.** One supervised ESS on Accusage is still pending.

---

## 7. Gaps

- **Who changed `enableS1OfflinePref`** (O1). The AT row records only the login (the CLI user's), not whether it was a person in Setup. No Claude command did it (TX command sweep), so it was presumably done by hand in Setup.
- **Email deliverability level**: there is no API for it.
- **Original `Account.Type` values** (D4) come only from the script header. Type is not history-tracked. The transcript of the run (TX 2026-12-13T07:00) shows the same values.
- **Pre-demo_p System Administrator profile**: it is not in BK. Its previous state comes from the AT "changed from … to …" rows only (M8).
- **Quick action edits are not in AT.** `Visit.view` is evidenced by QuickActionDefinition LastModifiedBy, the deploy id and git, not by an AT row.
- **Our Apex has no per-transaction effect visible** on other demos' records. Beyond C1, we have no runtime logs showing our triggers' cost in their transactions.
- **Missing transcript details:**
  - Some 12-11 and 12-12 deploys show "Succeeded" with no captured id. Every id is in the DR table, but not always mapped to a transcript line.
  - The other demos' test result for release `wZvDJ` (2026-12-13 11:57) is not logged.
  - Whether the 12-13 throwaway ESS's Order was deleted is not visible.
- **User `salesforceadmin@accellor.com.medtech`** (alias `agent`, System Administrator, role CFO) was created under the CLI user's login on 2026-12-10T10:51. That was before demo_p was deployed, and no session shows any activity between ~09:59 and 16:36 that day (TX). It is not demo_p and not Claude, so it is left out of the tables.
- **Who did the Setup-only changes.** O1, the 03:50 admin PSLs (D9), Tara's 12:32–12:40 PSLs and profile change (D8, D12) and the 14:14 notification delivery (M23) are attributed to the user, because no Claude command matches them. The AT row shows only the login.
- **The 12-10 check-only deploy of 2,712 components** (`0Afak00000wF4wLCAS`, Failed) was a dry run with no change to the org. It is not attributed further.
- **How this log was built:** transcripts were grepped, not read in full. Findings rely on two sweep passes: commands, and conflicts / approvals.
