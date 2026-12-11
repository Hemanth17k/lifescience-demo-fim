# Stage 1 — Foundation: org prep, data model, settings, guards

**Batch:** A. **Depends on:** nothing. **Estimate:** 0.9 h. **Decisions:** D1–D5, D8, D11, D13, D16 (`00_Overview.md` §0).

## 1.1 Goal

- Additive org changes.
- A data model with only the fields a screen, rule or job uses.
- One settings record.
- The guards in other demos' triggers.

## 1.2 Org prep

| # | Step | Check |
|---|---|---|
| 1 | Visit record types `demo_p_ESS` (ESS), `demo_p_Audit` (Audit), deployed first | Describe Visit shows `RecordTypeId` + both RTs |
| 2 | WorkTypes `Electronic Sticker Sheet`, `Inventory Audit` (insert by script) | Ids stored in settings |
| 3 | `AccountTeamMember.TeamMemberRole` values `TM`, `ATM`, `CS`, `AD` | Describe shows them |
| 4 | Custom notification type `demo_p_Field_Inventory` (desktop + mobile) | Exists |
| 5 | Currency: none (USD, already corporate). Location types: none (reuse `TRUNK`, `CONSIGN`) | — |

## 1.3 Data model: fields on standard objects

| Object | Field (API) | Type | Purpose |
|---|---|---|---|
| Account | `demo_p_Hospital_Code__c` | Text(20) | Shown on screens |
| Product2 | `demo_p_GTIN__c` | Text(14) | Barcode match |
| Product2 | `demo_p_Catalog_Number__c` | Text(40) | Catalogue pick / manual entry |
| Product2 | `demo_p_Segment__c` | Picklist Neuro, Vascular | Display / filter |
| Product2 | `demo_p_Is_Serialized__c` | Checkbox | Serial = 1 unit per row |
| Location | `demo_p_Is_Demo__c` | Checkbox | Isolation key |
| Location | `demo_p_Account__c` | Lookup(Account) | `CONSIGN` → hospital |
| Location | `demo_p_Rep__c` | Lookup(User) | `TRUNK` → its rep (owner follows it) |
| Visit | `demo_p_ESS_Status__c` | Picklist: New, Incomplete, Submitted, PO Pending, PO Processed, ESS Closed, Discard | ESS life cycle |
| Visit | `demo_p_Approval_Lines_Pending__c` | Number(3,0) | Lines waiting for the AD (set by Apex) |
| Visit | `demo_p_Approver__c` | Lookup(User) | AD for this ESS |
| Visit | `demo_p_SAP_Log__c` | Long Text(5000) | "Sent to SAP (simulated)" panel lines (D11) |
| Visit | `demo_p_Audit_Status__c` | Picklist: New, In Progress, Submitted, Discrepancy, Completed, No Scan Submitted | Audit life cycle |
| Visit | `demo_p_Audit_Type__c` | Picklist: Consignment, Trunk | What is counted |
| Visit | `demo_p_Due_Date__c` | Date | Overdue → No Scan Submitted |
| Visit | `demo_p_First_Scan_On__c` | Date/Time | Audit: first scan (Accounted window, Stage 6) |
| Visit | `demo_p_Started_Offline__c`, `demo_p_Submitted_Offline__c` | Checkbox ×2 | Online / offline proof |
| Visit | `demo_p_Submitted_On__c` | Date/Time | ESS and audit submit stamp (= Expected snapshot time) |
| Visit | `demo_p_Order__c` | Lookup(Order) | The ESS order |
| Visit | `demo_p_Scenario__c` | Text(40) | Tag for reset |
| Order | `demo_p_Visit__c` | Lookup(Visit) | Back link |
| OrderItem | `demo_p_Stock_Owner__c` | Lookup(User) | Whose trunk the unit comes from: creator or a co-owner (D23) |
| OrderItem | `demo_p_Stock__c` | Lookup(`demo_p_Non_Serialized_Product__c`) | Stock row used; blank = not in that trunk |
| OrderItem | `demo_p_Lot_Number__c`, `demo_p_Serial_Number__c` | Text(40) ×2 | As scanned |
| OrderItem | `demo_p_Expiration_Date__c` | Date | As scanned |
| OrderItem | `demo_p_Reason__c` | Picklist (§1.5) | Reason for charge |
| OrderItem | `demo_p_Replenish__c` | Checkbox | Rep asks for a replacement |
| OrderItem | `demo_p_Needs_Approval__c` | Formula Checkbox | Replenish and reason is one of the 3 approval reasons |
| OrderItem | `demo_p_Approval_Status__c` | Picklist: Not Required, Pending, Approved, Rejected | Per-line approval (D13) |
| OrderItem | `demo_p_Approval_Comment__c` | Text(255) | AD comment |
| OrderItem | `demo_p_Not_In_Stock__c` | Checkbox | Set at submit (D12) |
| OrderItem | `demo_p_Client_Key__c` | Text(36), External Id, unique | Offline draft dedupe |
| ProductRequest | `demo_p_Visit__c` | Lookup(Visit) | ESS that raised it |
| ProductRequestLineItem | `demo_p_Order_Product__c` | Lookup(OrderItem) | Line that raised it |

## 1.4 Custom objects

**`demo_p_Non_Serialized_Product__c`** (label *Non Serialized Product*, D8). One row = a lot (quantity) or a serial (quantity 1). OWD Private; sharing in Stage 3.

| Field | Type |
|---|---|
| Name | Auto Number `NSP-{0000}` |
| `demo_p_Location__c` | Lookup(Location), required |
| `demo_p_Product_Item__c` | Lookup(ProductItem), set by Apex |
| `demo_p_Product__c` | Lookup(Product2), required |
| `demo_p_Lot_Number__c`, `demo_p_Serial_Number__c` | Text(40) |
| `demo_p_Expiration_Date__c` | Date |
| `demo_p_Quantity__c` | Number(5,0); > 0 = in stock |
| `demo_p_Expiry_Band__c` | Formula Text: `Expired` / `Expiring` (≤ 90 days) / `OK` |
| `demo_p_Scenario__c` | Text(40) |

**`demo_p_Scan_Line__c`** (label *Audit Line*). Two row types, like the original's scan rows and recon rows. OWD Private.

| Field | Type | Scan row | Tally row |
|---|---|---|---|
| `demo_p_Visit__c` | Lookup(Visit), required | ✓ | ✓ |
| `demo_p_Row_Type__c` | Picklist: Scan, Tally | Scan | Tally |
| `demo_p_Product__c` | Lookup(Product2) | ✓ (blank = unknown barcode) | ✓ |
| `demo_p_Stock__c` | Lookup(`demo_p_Non_Serialized_Product__c`) | — | Matched stock row |
| `demo_p_Lot_Number__c`, `demo_p_Serial_Number__c` | Text(40) | ✓ | ✓ (item key) |
| `demo_p_Expiration_Date__c` | Date | ✓ | ✓ |
| `demo_p_Quantity__c` | Number(5,0), default 1 | ✓ | — |
| `demo_p_Capture_Method__c` | Picklist: Camera, Scanner, Manual | ✓ | — |
| `demo_p_Scanned__c` | Number(5,0) | — | ✓ |
| `demo_p_Expected__c` | Number(5,0) | — | ✓ (snapshot at submit) |
| `demo_p_Accounted__c` | Number(5,0) | — | ✓ (auto, Stage 6) |
| `demo_p_Recon__c` | Number(5,0), default 0 | — | ✓ (office edits) |
| `demo_p_Diff__c` | Formula Number: `Scanned + Accounted + Recon − Expected` | — | ✓ |
| `demo_p_Is_Expired__c` | Checkbox | — | ✓ |
| `demo_p_Client_Key__c` | Text(36), External Id, unique | ✓ | — |

**`demo_p_ESS_Co_Owner__c`** (label *ESS Co-Owner*, D22). One row per co-owner. **Owner = the co-owner**, so the briefcase can pick it up with "owned by me". OWD Public Read Only (it holds only names). Rows are written by Apex only.

| Field | Type |
|---|---|
| `demo_p_Visit__c` | Lookup(Visit), required |
| `demo_p_User__c` | Lookup(User), required (also set as OwnerId) |
| `demo_p_Unique_Key__c` | Text(40), unique: VisitId + UserId |

We don't use the standard `Visitor` object, which another demo's trigger acts on, so `VisitorTrigger` needs no guard.

**`demo_p_Settings__c`** (hierarchy custom setting, org default):

| Field | Purpose |
|---|---|
| `demo_p_Triggers_On__c` | Kill switch for every `demo_p` trigger |
| `demo_p_Expiring_Days__c` (90) | Expiry band |
| `demo_p_Back_Office_User__c` (Text 18) | Fallback approver + bell recipient |
| `demo_p_ESS_WorkType_Id__c`, `demo_p_Audit_WorkType_Id__c` | WorkType Ids |
| `demo_p_Scenario_Run__c` (Number) | 0–2, used by Stage 8 |

## 1.5 Reason-for-charge values (`OrderItem.demo_p_Reason__c`)

`*` = AD approval needed when replenished.

| Value | Charge |
|---|---|
| Invoice at Best Price - Charge (default) | Charge |
| Opened/Unused - No Charge* | No charge |
| Complaint - Charge | Charge |
| Complaint - No Charge | No charge |
| Demo In Field (Non-sterile use)* | No charge |
| Evaluation - No Charge* | No charge |

Plain hyphens are used (the source uses an en-dash in "Complaint – Charge").

## 1.6 Shared Apex

| Class | What it does |
|---|---|
| `demo_p_Config` | Settings; `triggersOn()`; RT Ids by DeveloperName; `isEssVisit`, `isAuditVisit`, `isOurLocation` |
| `demo_p_Notify` | `bell(Set<Id> userIds, String title, String body, Id targetId)` for type `demo_p_Field_Inventory`; failures swallowed (a bell never breaks a save) |
| `demo_p_OtherDemoGuard` | `allOurs(List<SObject>)`, used only by the guards (overview §3.1) |

Trigger shape:

```apex
trigger demo_p_VisitTrigger on Visit (before insert, before update, after insert, after update) {
    if (!demo_p_Config.triggersOn()) return;
    demo_p_VisitTriggerHandler.run(Trigger.operationType, Trigger.new, Trigger.oldMap); // filters to our RTs first
}
```

## 1.7 Guards in other demos' code

1. Retrieve `VisitTrigger`, `PopulateVisitAmount`, `fa_Location_Trigger`, `fa_ProductItem_Trigger`, and flow `Demo_Order_Default_Billing_Day`.
2. Find their test classes (Tooling `ApexCodeCoverageAggregate`).
3. Add the guard line / entry condition.
4. Deploy with `RunSpecifiedTests` (our guard test + their tests). If one of their tests already fails before our change, record it and agree with the owner first.

## 1.8 Acceptance

- [ ] Dry run clean; deployed after sign-off.
- [ ] Visit RTs exist; WorkType Ids in settings.
- [ ] Guards deployed and the other demos' tests pass.
- [ ] Switch off: a test Visit with our RT runs none of our code.
- [ ] Guard on: insert a Visit with our RT; no `ProcedurePricingDiscrepancyQueueable` job is queued.

## 1.9 What the batch A dry runs showed (11-12-2026)

| Finding | What changed |
|---|---|
| `Demo` already has an Account RT labelled *Hospital* | Our RT `demo_p_Hospital` is labelled **FIM Hospital** |
| Visit's standard `Status` can't be limited per record type | Our RTs only carry our own picklists (ESS Status, Audit Status, Audit Type) |
| The billing flow's start filter can't read the RecordType name | Its guard is **`demo_p_Visit__c` is null**, which only our ESS Orders fill in. The flow now depends on that field: remove the guard before removing the field |
| Dry runs here ran **0 Apex tests**, even with RunSpecifiedTests and even for our own test class. The cause isn't confirmed; `Demo` is an Enterprise Edition **trial** | A dry run proves only that metadata and code are valid. Our tests (`demo_p_Stage1Test`, `demo_p_InventoryTest`) and the other demos' tests (`fa_Location_Trigger_Test`, `fa_ProductItem_Trigger_test`, `visitTrigger_custom_test`, `VisitAmountTest`, …) run with `sf apex run test`: theirs **before** the deploy as a baseline (needs your OK), all of them **after**. The real deploy still passes RunSpecifiedTests, and we check the test count |
| The other demos' `fa_Location_Trigger` and `fa_ProductItem_Trigger` are switched **on** (labels `Execute_Location_Trigger`, `Execute_Product_Item_Update_Owner_Trigger` = TRUE) | Those two guards are needed. Our inventory code must deploy **together with** the guards, otherwise `fa_ProductItem_Trigger` would also set owners and shares on our stock |
| `ProductItem` needs an inventory Location | Our trigger sets `IsInventoryLocation = true` on our `TRUNK` / `CONSIGN` Locations |
| Permission sets are checked one by one | Each set that grants Visit also grants Location read (View All with View All); Account read needs Contact read; ProductItem read needs Product2 read |
| Layouts must carry some system-required fields | Account layout has `ParentId`; Location layout has `ParentLocationId` and a required `LocationType` |
| Adding team roles replaces the whole `SalesTeamRole` list | Our file is the retrieved list plus `TM`, `ATM`, `CS`, `AD`. These values also appear for **opportunity** teams |
| **Our Apex must be API 61.0, not 68.0** (found after the first deploy, 11-12-2026) | At API 68.0 our SOQL and DML ran with the running user's field access. Users of other demos can't see our fields, so `demo_p_ProductItemTrigger` failed their ProductItem inserts (23 of their 51 test methods failed). All our classes and triggers are now **61.0**, the same as the other demos' code, and their tests pass again. LWCs stay at 68.0 |
| Admin running setup, tests and jobs | Record types and fields aren't on the System Administrator profile. Permission set **`demo_p_Admin_Setup`** (*FIM Demo Admin*) gives our RTs, fields, objects and custom permissions, and is assigned to the admin user. The profile isn't touched |
| Test users | Test reps get `demo_p_Base` + the Industries Visit licence, like real reps; without read access they can't own stock rows |
| Packaging | Our code: `force-app/demo_p` (manifest `manifest/demo_p_batchA.xml`). Guards: `demo_p_deploy/guards_mdapi`, outside `force-app`. `demo_p_deploy/build_package.js` merges both into one package (143 components; dry run clean 11-12-2026). Separate stage manifests would fail, because later stages need the earlier fields |
