# FIM Recreate Guide — one guide for rebuilding Penumbra FIM (ESS + Audit) in the `Demo` org

| | |
|---|---|
| **Merged from** | `Docs/Rebuil_Guide.md` (catalogue of the **SIT release pack**, branch `release/pen-qa` @ `104e5f49`, 08-12-2026) and `PENUMBRA_FIM_RECREATION_GUIDE.md` in the project root (read from the **code** of the local download `PenumbraEssPackage`, plus read-only measurements of the `Demo` org, 10-12-2026) |
| **Target** | Org alias `Demo` (`ac1796120291278.my.salesforce.com`, API 68.0); project `C:\Users\HemanthKoti\Documents\LifeScience Demo` |
| **Status** | Reference + gap analysis + `Demo` conflict report. **Nothing has been built or deployed.** Every check of `Demo` was read-only (describes, SOQL, Tooling queries and `--dry-run` deploys) |
| **Companion files (kept)** | `Rebuil_Guide.md`: full component catalogue (§8–§19) and field tables (§20). `PENUMBRA_FIM_RECREATION_GUIDE.md`: code-level behaviour (state machine, holds, approvals, sharing engines, notification keys, Boomi contract) and generated reference tables (Parts 8–10) |

**Which source wins.** For *what exists in the solution* (component lists, setup clicks, scripts), the Rebuild guide is the authority, because it describes the SIT release. For *how a component behaves*, the recreation guide wins wherever it read the code. For *what `Demo` has*, only the measurements in this file count.

---

## 1. How the two sources compare

### 1.1 What each one is

| | Rebuild guide | Recreation guide |
|---|---|---|
| Built from | The SIT release manifests of `release/pen-qa` (a script read the branch) | The local download `PenumbraEssPackage/force-app` (code read component by component) |
| Size of solution described | 309 Apex (148 tests; 157 non-test classes catalogued in §8–§17), 113 LWC, 30 flows, 26 triggers, 26 custom objects/events/CMDT, 477 fields, 69 CMDT records, 42 reports, 6 dashboards | 133 Apex (56 tests), 99 LWC, 14 flows, 17 triggers, 23 object folders, 256 fields, **0 CMDT records** |
| Strength | Complete inventory; setup order; scripts; scheduled jobs; reports; audit design | Exact behaviour, verbatim strings, measured `Demo` state, dry-run gap list, smoke test |
| Weakness | Catalogue text is the first lines of each header comment; no target-org measurements | Only a subset of the solution, so the audit back end, expiry, hospital inventory and consignment ownership aren't in it |

### 1.2 The local package is a subset of the SIT pack

| Kind | SIT pack | Local package | In both | Only in SIT |
|---|---|---|---|---|
| Apex (non-test) | 157 | 78 | 77 | 80 |
| LWC | 113 | 99 | 99 | 14 |
| Flows | 30 | 14 | 14 | 16 |
| Triggers | 26 | 17 | 17 | 9 |
| Quick actions | 23 | 15 | 14 | 9 |
| Aura | 6 | 4 | 4 | 2 |
| VF pages | 2 | 1 | 1 | 1 |

Only in the local package: `PIM_testPricingViewController` (legacy test helper) and the quick action `Visit.start_Audit`.

**Only in the SIT pack (no code available on this laptop), grouped by feature:**

| Feature | SIT-only components | Impact on a demo |
|---|---|---|
| **Audit back end** | `PIM_AuditSubmitService`, `PIM_AuditReconEngine` + `AccountingPass`, `Aging`, `DriftGuard`, `ExchangePlanner`, `LotMovementPlanner`, `ExpectedSelector`, `Lines(+Selector)`, `Rates`, `ReconStatus`, `ReconSubscriber`, `SnapshotJob`, `Release*`, `Workbench*`, `Writeback*`, `Explain*`, `Generation*`, `CreateController`, `Quarter`, `QuarterMetricBatch`, `LocationRateBatch`, `NoScanSweepJob`, `ScanClearJob`, `ScanCapReminderJob`, `EscalationJob`, `Notifier(+Selector)`, `Report*`, `RegenerateReport`, `VisitSharing*`, `ShareSubscriber`, `Reorders`, `MovementConfig*`, `ErpPull*`, `LocationRoles`, `Category`, `CatalogueSelector`, `ScanLineTypes`, `ScanLineTypeBackfill`; LWC `pim_audLibModel`, `pim_audReconWorkbench`, `pim_audReconGrid`, `pim_audCreateAdHoc`, `pim_audCreateAdditional`, `pim_audGenerationPreview`, `pim_RefreshOffline_AuditVisit`; triggers `PIM_AuditSubmittedTrigger`, `PIM_AuditQuarterTrigger`, `PIM_AuditShareRequestTrigger`, `PIM_AuditMovementConfigTrigger`; flows `PIM_Audit_*`; VF `PIM_AuditReportPdf`; objects `PIM_Audit_*`, `PIM_ERP_Transaction__c`, `PIM_Location_Quarter_Metric__c`, `PIM_Recon_Doc_Type__c`, `PIM_Swap_Rule__c`, `Audit_Submitted__e`, `PIM_Audit_Share_Request__e`, CMDT `PIM_Recon_Setting__mdt` | The local audit screens can't compile without `pim_audLibModel`. **The audit must be rebuilt lightweight** from the §5.3 design |
| **Hospital inventory** | LWC `pim_essHospitalInventoryOnline`, tab `Hospital_InventoryOnline`, permission set `PIM_HospitalInventory` | Must be rebuilt (small). `PIM_EssMyInventoryController.getHospitalPickerStart` exists locally and may serve it (UNVERIFIED) |
| **Consignment ownership & segment** | `PIM_ConsignmentOwnerService/Selector/Batch`, `PIM_LocationSegmentService/Selector/Batch`, `PIM_InventoryOwnerCascadeQueueable` | Consignment Location owner = the hospital's primary TM for the segment. In a demo, set owners in the seed data instead |
| **ESS extras** | `PIM_ESSStockRecheck`, `PIM_ESSLinePlant`, `PIM_ESSOrderReasons` (+2 triggers), `PIM_ESSSerializedFlag`, `pim_visitNew`, `pimEssSplit`, flows `PIM_ESS_Discard_Rep`, `PIM_ESS_Hold_New_Address_Notice`, `PIM_ESS_PO_Processed_Stamp_ZTR`, `PIM_ESS_Replenishment_Shipped_Status`, quick actions `PIM_ESS_Hub_Online`, `Discard_ESS_Rep`, `PIM_Start_ESS_Offline`, `Send_Email` | Not needed for a demo, except `PIM_ESS_Hub_Online` (the rep's online Hub action), which must be created |
| **Expiry notices** | `PIM_AuditExpiryNotice`, `PIM_AuditExpiryEscalation`, `PIM_AuditExpiredSelector`, object `PIM_Expiry_Notice__c`, flows `PIM_Expiry_Notice`, `PIM_Expired_Stock_Escalation` | Optional; the 3-day job can create "expiring/expired" stock instead |
| **Addresses / SAP** | Flows `PIM_Address_Default_Switch`, `PIM_Address_Send_To_SAP`, `PIM_Integration_Log_to_Queue`; quick action `Retry_Sync_to_SAP`; trigger `PIM_IntegrationLogTrigger` | No SAP in the demo |
| **Chatter / misc** | `PIM_FeedTriggerHandler`, `PIM_FeedOwnershipService`, `FIM_FeedItemTriggerHandler`, 2 feed triggers; flows `PIM_Version_SKU_Link_Parent_Product`, `PIM_SerializedProduct_DetachOnConsume`, `PIM_Audit_Product_Is_Kit` | Not needed |

### 1.3 Where the two guides disagree (resolved)

| Topic | Rebuild guide | Recreation guide | Resolution |
|---|---|---|---|
| Name of ESS | "Sales Form" | "Electronic Sticker Sheet" | Both are used. The code's WorkType is `Electronic Sticker Sheet` (`Label.ESS_Travel_Stock_Case`); `PIM_EssOrderService` calls it "ESS Travel Stock Case" |
| `ESS_Status__c` values | Lists 12 incl. `Pending Approval`, `Inventory Discrepancy`, `Need Rep Response`, `Pending Complaint Submission` | 8 active + 5 **inactive** legacy values; holds are **flags**, not statuses | Use the recreation guide: active = `New`, `Incomplete`, `Submitted`, `PO Pending`, `PO Discrepancy`, `PO Processed`, `ESS Closed`, `Discard` |
| What the submit handler does | Adds stock recheck, plant per line, MIGO rows for Demo **and Opened/Unused**, serialized flag | Team → flags → Billing → replenishment → ESSDemo row only | The SIT version is newer; the local code is older. For a demo either works |
| Who sets PO statuses | Implies back office ("PO processed" flows) | No code writes them; UNVERIFIED (hand edit or Boomi) | For the demo, set by hand or by the 3-day job |
| Trigger switch names | `PIM_ESSLock`, `PIM_ESSApprovalRecall`, `PIM_AuditQuarterTrigger`, `PIM_LocationSegmentBatch` ("such as") | 10 names found in code | Union of both (§4.3) |
| Notification keys | 34 (`N_ESS_*`, `N_APR_*`, `N_AUD_*`, `N_EXP_*`, `N_SIL_10`) | 12 used by local code | Use 12 for ESS; add `N_AUD_*` only if audit notices are rebuilt |
| Briefcase | Keep `Penumbra_Inventory_Managment`; don't deploy `PIM_ESSOfflineVisits` | Briefcase hard-codes Order RT Id `012WF0000047wdEYAQ`; needs `targetEntityField` at API 68 | Both apply |
| `VisitType` | Not mentioned | `VisitType.Name` won't resolve in `Demo` formulas/flows (isolated dry runs) | Must be worked around (§4.1) |
| Account names matched | RT `Field Inventory Customers`, `Types__c = SOLD TO`, `Field_Inventory_Type__c = Institution` | Same RT (`Field_Inventory_Customers`) found in code | Use the Rebuild guide values |
| Org-wide defaults | Visit, Location, Account = **Private** (setup step 1) | Same assumption from the sharing code | Already Private in `Demo` (§7.1), so no change needed |

---

## 2. Solution map

```
Rep (mobile, online or offline)                         Back office / Recon (desktop)
 ├─ ESS on a Visit ── submit ──► ESS_Submitted__e ─► holds, approvals, lock, PDF, notices
 │     Order (RT ESS) + OrderItems (1 unit = 1 line)       └─► back-office hub, release, split, discard, PO status
 ├─ Audit on a Visit ── submit ──► Audit_Submitted__e ─► recon engine ─► workbench ─► release ─► SAP (via log)
 ├─ My Inventory (trunk / travel stock) · Hospital Inventory (consignment) · My Deliveries
 └─ Scan (camera / Bluetooth wedge / manual) ─► GS1 parse (01 GTIN, 10 lot, 17 expiry, 21 serial) ─► product + lot/serial match
Shared: account-team sharing, inventory ownership + sharing, notifications (event + CMDT), PDF (VF renderAs pdf),
        integration log (Boomi pulls rows 'In Queue'), app log, reports/dashboards
```

**Core objects.**
- `Visit` (one per ESS or audit; `VisitTypeId` → WorkType says which)
- `Order` (RT `ESS`) + `OrderItem` (ESS lines)
- `Scan_Line__c` (audit scans, reason and recon rows; RTs `Audit_Scan`, `Audit_Reason`, `Audit_Recon`, `Expiration_Disposition`)
- `Location`: **Travel Stock** = the rep's trunk; **Consignment** = stock at a hospital
- Stock: `ProductItem`, `SerializedProduct` (serials), `Non_Serialized_Product__c` (lots, `Quantity__c > 0` = stock)
- Replenishment: `ProductRequest` + lines + `Shipment`/`ProductTransfer`
- `Address` (ship-to, vetted)
- `PIM_ESS_Replenishment_Approval__c`, `PIM_Integration_Log__c`, `PIM_Log_Entry__c`

**Design rules that apply everywhere.**
- Offline screens use only cacheable `@wire` Apex, and each has an online twin.
- Priming follows `Visit.VisitorId`.
- Code is layered trigger → handler → service, with a fail-closed switch on each trigger.
- OWD is Private.
- One unit is one line.

---

## 3. What the target org needs before anything is deployed

| ID | Must have | `Demo` today (measured 10-12) |
|---|---|---|
| A1/A2 | Industries `enableMedicalDeviceEnabled`, `enableVisitInventoryEnabled` ON; objects ProductItem, ProductTransfer, Shipment, ProductItemTransaction, SerializedProduct exist | ✅ both ON; objects present |
| A4 | Visit record types + standard `view/edit/create` quick actions | ⚠️ **no Visit record types**; the pack ships none, so check whether any screen filters on one |
| A5 | `Visit.ParentVisitId` (split, additional audit scans) | ✅ present |
| A6/A8 | Standard `Address`; state/country picklists matching the source | ✅ Address present; state/country picklists **off** (§7.2 C13) |
| A7 | `enableS1OfflinePref` set on purpose | ✅ true |
| B2–B5 | PSLs Industries Visit, Mobile Offline App Plus; Mobile App Plus | ✅ Industries Visit 80 (20 used); Mobile Offline App Plus **10 (4 used)**, so at most 6 more offline users |
| — | Multi-currency if more than one currency | Multi-currency on, only USD active (§7.2 C13) |
| D1 | Exactly one active briefcase (the ESS/audit one) for test users | ⚠️ 4 active from other demos: `Cycle_Count`, `RSD_Region_Inventory`, `Territory_Inventory`, `ERPO` |

---

## 4. Dependencies and names the solution expects

### 4.1 Read by the code but not shipped (union of both guides + dry run)

Dry run of the local package to `Demo`: **2,712 components, 662 errors** (check-only; nothing saved). The full register, with error texts, is in the recreation guide Part 1. Summary:

| Group | Items | Demo approach |
|---|---|---|
| Switch / settings CMDT | `Trigger_Configuration__mdt` (+ Active rows), `FIM_Penumbra_Office_Address__mdt`, `FIM_Shipping_Methods__mdt`, `FIM_Invoice_Charge_Info__mdt`; custom settings `Penumbra_Settings__c`, `PEN_Pricing_Automation_Settings__c` | Stub |
| Pricing engine | `PEN_ViewBestPriceController/Service`, `PEN_BestPriceController`, `PEN_Pricing_*`, `PEN_Sales_Pricing__c`, `ProductWrapper`, `PIM_OfflineBestPrice*`; CPQ `SBQQ__ContractedPrice__c` (audit value) | Replace with price-book price |
| Account fields | `Types__c` (`SOLD TO`), `Field_Inventory_Type__c` (`Institution`), `Account_Number__c`, `Penumbra_Account_Number__c`, `Customer_Identifier__c`, `Primary_Neuro_TM__c`, `Primary_Vasc_TM__c`, `Primary_Embo_TM__c`, `Legal_Name__c`, `Customer_Group__c`; RT `Field_Inventory_Customers` | Stub |
| Other standard-object fields | `AccountTeamMember.Primary__c`; `Contact.FSO_Team__c`, `Contact.Field_Inventory_User__c`; `Product2.PEN_Catalog_Number__c`, `Product_Segment__c` (`GTIN__c` already exists in `Demo`, §7.2 C8), `Pricing_Product_Type__c`, `SAP_Material_Code__c`; `Pricebook2.PEN_Sales_Pricing__c`; `PricebookEntry.Country__c`; `User.Segment__c`, `Penumbra_Sales_Rep_ID__c`, `TravelStock_Location__c`; `OrderItem.PIM_Approval_Comment__c` | Stub |
| Visit audit fields | `Type__c`, `Audit_Status__c`, `Audit_Due_Date__c`, `Audit_Close_Date__c`, `Additional_Scan_Reason__c`, `Delegated_From__c`, `Original_Owner__c`, `Recon_*` and others (Rebuild §20 Visit table: 81 fields in the SIT pack) | Only what the lightweight audit needs |
| Legacy objects | `Inventory_Movement__c`, `Inventory_at_Location__c`, `Location__c`, `Replenishment__c`, `Lot_Movement__c`, `Customer_Address_Book__c`, `FIM_Error_Log__c` | Cut the references |
| Picklist values | `Order.Status` `Cancelled`; `Product2.Family` `REAL System Kit`; `ProductRequest.ShipmentType` `F1`,`F3`,`FC`,`F5`,`F4`,`F7`,`F8`,`FB`; `Address.AddressType` `New Home`; `Location.LocationType` `Travel Stock`, `Consignment` | Add (see §7.2 C7, C11 for what is already there) |
| Visit type | `VisitType.Name` in `Visit.SAP_Reference_Number__c`, flow `PIM_ESS_Order_Creation_on_Visit_record`, `Visit_Record_Page`, `Visit_Record_Page6`, **confirmed broken in `Demo`** ("Field VisitType does not exist") | Compare `VisitTypeId` to the WorkType Id instead |
| Placeholder product | `UNKNOWN` catalogue number, zero price in every currency | Seed data |

### 4.2 Names the code matches as text

| Kind | Value |
|---|---|
| WorkType | `Electronic Sticker Sheet` (ESS); audit work types via labels `PIM_Audit_WT_Consignment`, `PIM_Audit_WT_TravelStock`, `PIM_Audit_WT_Additional`, `PIM_Audit_WT_AdHoc` |
| Account | RT `Field Inventory Customers`; `Types__c` = `SOLD TO`; `Field_Inventory_Type__c` = `Institution` |
| Order RTs | `ESS`, `Orders` |
| Location type | `Travel Stock`, `Consignment` |
| Team roles | starting `RM ` (trailing space) or `SVP`; `AD Neuro`, `AD Vascular`; user role names starting `Area Director`, `VP` |
| Excluded from stock sharing | roles `Hospital Engagement Director`, `Field Reps` |
| Segments | product segment `10` = Neuro, `20` = Vascular; `Canada (10&20)`; currency `CAD` |
| Back office | custom permission `PIM_Back_Office_ESS_Create`; label `PIM_ESS_Split_Profiles` = `System Administrator, PEN Sales FIM`; profile `PIM_Ops_User` + role `CFSO` |
| Reasons for charge | `Invoice at Best Price - Charge` (default), `Opened/Unused - No Charge`*, `Complaint – Charge`, `Complaint – No Charge` (en-dash U+2013), `Demo In Field (Non-sterile use)`*, `Evaluation - No Charge`* (* = needs AD approval when replenished) |

### 4.3 Configuration records no deploy carries

| What | Records |
|---|---|
| `Trigger_Configuration__mdt` (fail-closed: no row = trigger silently off) | `PIM_AccountTeamMemberTrigger`, `PIM_LocationTrigger`, `PIM_ProductItemTrigger`, `PIM_SerializedProductTrigger`, `PIM_NonSerializedProductTrigger`, `PIM_VisitorTrigger`, `PIM_VisitTrigger`, `PIM_AuditSubmit`, `PIM_ESSLock`, `PIM_ESSApprovalRecall`, `PIM_AuditQuarterTrigger`, `PIM_LocationSegmentBatch` |
| `PIM_Notification_Setting__mdt` | ESS/approval: `N_ESS_01`, `02`, `02b`, `03`, `03b`, `04`, `05`, `06a`, `09`, `20`, `N_APR_01a`, `N_APR_02`. Audit/expiry (SIT): `N_AUD_01`–`13`, `N_EXP_*`, `N_SIL_10` |
| `PIM_SAP_Code__mdt` (SIT) | 17 rows (`ESS_ZTA_*`, `ESS_ZTR_*`, `ESS_ZTB_Replenishment`, `ESS_DEMO_*`, `AUDIT_*`, `INV_EXPIRATION_DISPOSITION_*`) |
| `PIM_Recon_Setting__mdt.Default` (SIT) | ERP window, grace days, generation day, release switches |
| Groups / queue members | `PIM_FSO_East/Central/West`, `PIM_ESS_Approval_Readers`, `PIM_ESS_Back_Office`, queue `PIM_ESS_Approval_Fallback` (users or groups, not roles), `PIM_Audit_Recon_Review/Editors` |
| WorkTypes | `Electronic Sticker Sheet` + the audit work types |
| Briefcase | One active (`Penumbra_Inventory_Managment`), Order RT Id re-pointed |
| Schedules | `PIM_InventorySharingBatch` (+ SIT audit jobs) |
| Process Automation | Automated Process user email = verified org-wide address; email approval response ON |

---

## 5. Workflows (summary; detail in the companion guides)

### 5.1 Account sharing (who sees which hospital and its ESSs)

- Org-wide default **Private** on Account, Visit and Location.
- **Account team membership is the access grain.** A rep sees a hospital and its consignment stock because they're on its account team. `PIM_AccountTeamMemberTrigger` → `PIM_AccountTeamMemberTriggerHandler` hands changed accounts/users to `PIM_InventorySharingService`, which recomputes shares.
- ESS records: `PIM_EssRecordSharingService` (via `PIM_VisitTrigger` after insert, queueable after commit, and `PIM_VisitorTrigger`) gives **Manual Read** on the Visit and its ESS Orders to co-owners (non-primary Visitors) and to the account's **primary TM(s)** (`Primary_Neuro/Vasc/Embo_TM__c`).
- Approvals: owner-type sharing rule `PIM_ESS_Approval_Readers_Read` gives Read on `PIM_ESS_Replenishment_Approval__c` to group `PIM_ESS_Approval_Readers`. The users also need `PIM_ESS_Approval_Read`.
- Audits (SIT): `PIM_AuditVisitSharingService` gives the Location's RM(s) and AD Read on audit Visits.
- Back office reads through `View All` in their permission sets (`PIM_Inventory_ViewAll`, `PIM_Order_ViewAll`).

### 5.2 Inventory: setup, ownership, sharing; trunk vs hospital

- **Trunk (travel stock)**: one `Location` per rep, `LocationType = Travel Stock`, owned by the rep. Owner sync (`PIM_InventoryOwnerService`): the Location is owned by the active user whose `Penumbra_Sales_Rep_ID__c` = `Location.Penumbra_Account_Number__c`. `ProductItem`, `SerializedProduct` and `Non_Serialized_Product__c` copy their parent's owner (triggers on each, cascade batch on owner change).
- **Hospital (consignment)**: `LocationType = Consignment`, `Location.Account__c` = hospital. Owner = the hospital's primary TM for the Location's segment (SIT `PIM_ConsignmentOwnerService`, not in the local package; set the owner in seed data).
- **Sharing of travel stock across a team** (`PIM_InventorySharingService`, `PIM_InventorySharingRules`): users on the same account team share Travel Stock by a segment matrix (Manual shares: Edit on Location, Read on stock), excluding roles `Hospital Engagement Director` and `Field Reps`. It runs from triggers and `PIM_InventorySharingBatch` (scope 1; schedule it nightly).
- **Stock rule**: a lot counts when `Quantity__c > 0`. Expiry is on the lot/serial row. "Expiring soon" in the audit is hard-coded at 90 days.
- **Screens**:
  - **My Inventory** (`pim_essMyInventoryOnline`, tab `My_InventoryOnline`) shows the rep's trunk stock with expiry banding and expiration disposition.
  - **Hospital Inventory** (`pim_essHospitalInventoryOnline`, tab `Hospital_InventoryOnline`) shows consignment stock by hospital. It's SIT-only, so it has to be rebuilt.
  - **My Deliveries** (`pim_essMyDeliveriesOnline`) shows ProductRequest → Shipment → ProductTransfer.

### 5.3 ESS (rep, online and offline)

1. **Create** (`pim_essCreate`, online only) inserts a Visit (`VisitTypeId` = `Electronic Sticker Sheet`, `AccountId` = hospital, `PlaceId` = rep's trunk Location, `ESS_Status__c = New`) and up to 5 co-owner Visitors. Flow `PIM_ESS_Order_Creation_on_Visit_record` creates the Order (RT `ESS`, `Draft`, price book flagged `PEN_Sales_Pricing__c`).
2. **Hub** (`PIM_ESS_Hub_Online` / `PIM_ESS_Hub_Offline`) has these spokes:
   - **Info**, with the patient field `Patient_Information__c`.
   - **Add Products**: scan or catalogue pick; 1 unit = 1 `OrderItem`. The first line moves the status `New` → `Incomplete` and sets `Started_Online__c` or `Started_Offline__c`.
   - **Replenishments**, with the address picker. A new address creates `Address` `Vetting_Status__c = Requested` and holds the line.
   - **Review & Submit**: the signature goes into `ESS_Signature_Image__c`.
3. **Submit** sets `ESS_Status__c = Submitted` and `Visit_Submitted_Date__c`. The Visit trigger sends bell `N_ESS_02` and publishes `ESS_Submitted__e`. Two flows also start on the submit: the approval request and the new-customer hold notice.
4. **Submit handler** (runs as Automated Process): FSO team → hold flags → Billing log row (unless held) → replenishment `ProductRequest`s → ESSDemo row. The PDF flow attaches the summary PDF.
5. **Lock**: `PIM_ESSLock` blocks rep edits once the status isn't `New`/`Incomplete`.

**Holds** (Visit flags; `ESS_Attention__c` shows the top one):

| Flag | Set when | Effect |
|---|---|---|
| 1 `Has_Inventory_Discrepancy__c` | Unknown barcode, not in trunk, no FG # or no Version SKU | No Billing, no replenishment, no Demo row |
| 2 `Has_New_Hospital__c` | ESS for a non-customer hospital | No Billing |
| 3 `Has_Complaint_Pending__c` | Line reason `Complaint – Charge` / `Complaint – No Charge` | No Billing |
| 4 `Has_Pending_Address_Review__c` | Indicator only: replenish line with a new address | That line's replenishment is held (`has_new_address__c`) |

**Approvals**: a replenished line with an approval reason gets `Needs_Approval__c`. An approval record goes to: a **Canada RM** (team role starting `RM ` and segment `Canada (10&20)`), else an **AD** (team role `AD Neuro`/`AD Vascular`, user role starting `Area Director`, same segment as the rep), else queue `PIM_ESS_Approval_Fallback`. The decision screen is `pim_essApprovalDecision`; flow `PIM_ESS_Approval_Reminder` sends reminders. After the decision, the approved lines are replenished.

**Statuses**: `New` → `Incomplete` → `Submitted` → (`PO Pending` | `PO Discrepancy`) → `PO Processed` → `ESS Closed`. `Discard` can happen at any point (back office). The PO statuses aren't written by any code.

### 5.4 Back office

- **Team lists** are Visit list views `ESS - East/Central/West - Unclaimed Billing/Non-Billing` and `ESS - No Team - Unclaimed`, shared to roles `CFSO`, `CS_Representative`, `CS_Supervisor`. Back office claims an ESS by setting `CFSO__c` (billing) or `FSO_Review_Owner__c` (non-billing). `FSO_Team__c` is stamped at submit from the rep's Field Inventory Contact.
- **Back-office ESS** ("Start ESS (Back Office)"): `pim_backOfficeEssCreate` → `pim_essBackOfficeHub` (Products / Replenish / Review) on `PIM_BackOfficeEssCreateController`.
- **Actions**:
  - Release Billing
  - Release Replenishment
  - Inventory fixed — release (em-dash U+2014)
  - Split (SIT `pimEssSplit`)
  - Discard (flow `PIM_ESS_Discard`)
  - Regenerate ESS PDF
  - Bulk Edit Lines
- **"Back office" has three definitions**: custom permission `PIM_Back_Office_ESS_Create`, profile label `PIM_ESS_Split_Profiles`, and membership of the fallback queue.

### 5.5 Audit and recon (design from the SIT pack)

1. **Generate**: quarterly audit Visits per Location (WorkTypes for consignment and travel stock audits), plus additional scans (child, `ParentVisitId`) and ad-hoc audits.
2. **Count (rep)**: `PIM_Audit_Open` / `PIM_Audit_Open_Offline` → Hub → Start → Scan (`Scan_Line__c` RT `Audit_Scan`, `Capture_Method__c` Camera/Scanner/Manual) → Expiry review → Discrepancy review (expected vs scanned) → Submit with photos. Only the owner counts; others get a read-only Hub. Reassign uses `pim_audDelegate`: consignment audits at status New, picked from the Location's account team, by Recon/RM/owner.
3. **Submit** sets `Audit_Status__c = Submitted` and publishes `Audit_Submitted__e`.
4. **Recon engine** compares expected stock (snapshot) with ERP movements (`PIM_ERP_Transaction__c`) and writes recon rows (`Audit_Recon`), lot movements and exchanges.
5. **Explain**: if open items remain, status = `Action Required`. The rep gives reasons (`Audit_Reason` rows), then status = `Analysis In Progress`.
6. **Recon workbench** releases postings to SAP via integration log rows. SAP codes: lot movement OUT Z68 / IN Z67, reason 0002; `TS_DEMO` Z66/0001; `TS_LOST` Z64/0004; `CON_EXPIRATION_REMOVAL` Z64/0003.
7. **Close**: `Audit Completed`, `Awaiting Customer Action` / `Awaiting Customer Reorder`. Missed audits become `No Scan Submitted`.

**Statuses**: New, In Progress, Submitted, Analysis In Progress, Action Required, Awaiting Customer Action, Awaiting Customer Reorder, Audit Completed, No Scan Submitted, Discarded.

**What exists locally**: the rep screens (`pim_aud*` hubs, scan, reviews, delegate; their submit/explain screens are skeletons), `Scan_Line__c` (56 fields), `PIM_AuditOfflinePrimeController`, `PIM_AuditDelegateController/Service`. Everything else is SIT-only (§1.2).

### 5.6 Offline

- Briefcase `Penumbra_Inventory_Managment` primes the rep's own Visits (owner/visitor), their Orders and lines, the rep's Locations, stock and products. Audit Visits are primed when `New`/`In Progress` and the rep is the visitor.
- Cacheable Apex is primed too: `PIM_EssOfflinePrimeController` (`getScanScope`, `getCatalogue`) and `PIM_AuditOfflinePrimeController` (`getAuditScope`, catalogue).
- Offline writes are uiRecordApi drafts. `Client_GUID__c` orders the scans. `Submitted_In_Offline_Mode__c` and `Started_Offline__c` record the mode, and an ESS stays in the mode that started it.
- The **Force Data Sync** global action (`Offline_Refresh_Data`, `pim_RefreshOffline`) re-fetches the Apex reads.
- Rules:
  - Re-prime after every deploy.
  - Use equals filters only on landing-page lists (iPhone).
  - Keep exactly one active briefcase.
  - A co-owner never gets the ESS offline.

### 5.7 Scanning

- **Camera**: `getBarcodeScanner`, bulk mode.
- **Bluetooth**: the scanner works in HID keyboard-wedge mode (focused input + Enter). There's no pairing code.
- **Manual entry**.
- **GS1 AIs**: 01 GTIN (14 digits; normalised to the org's 12-digit form by `PIM_EssGtin`), 10 lot, 17 expiry, 21 serial.
- Unknown barcode → the `UNKNOWN` product. Duplicate lot/serial → warning only.
- Test barcode sheets can be made from a data query.

### 5.8 Notifications, PDF, integration, logging

- **Notifications**: code publishes `PIM_Notification__e`. `PIM_NotificationService` reads `PIM_Notification_Setting__mdt` (channel, template, recipients, From) and sends a bell (`PIM_BackOffice_Notifications`, `PIM_Audit_Notifications`) and/or email (templates `PIM_ESS_*`, `PIM_Audit_*`). With no setting rows, nothing is sent.
- **PDF**: the ESS summary PDF is VF `PIM_ESS_SummaryReport` (renderAs pdf, office address CMDT), made server-side after submit. The audit report PDF is SIT-only.
- **Integration**: Salesforce never calls out. It writes `PIM_Integration_Log__c` rows at `In Queue` (BPMs Billing, Replenishment, Split, ESSDemo, NewRepAddress, Audit*). Boomi moves them to `Pulled from SF` → `Success`/`Failed` and writes `SAP_Document__c`. In the demo the rows stay `In Queue`; a demo job can flip them to `Success`.
- **App logging**: `PIM_AppLogger` → `PIM_Error_Log_Event__e` → `PIM_Log_Entry__c`.

### 5.9 Security (personas)

| Persona (PSG) | Who | Key access |
|---|---|---|
| `PIM_TM` | Rep (territory manager) | Base access, inventory read, order line delete, My Deliveries, approval read, offline PSL. **Plus `PIM_ESS_Reps`** (only `PIM_Build_Access` grants it) |
| `PIM_ATM`, `PIM_Clinical` | Associate rep, clinical specialist | As the rep, inventory half-edit |
| `PIM_RM`, `PIM_AD` | Regional manager, Area Director | Approval read, inventory half-edit |
| `PIM_BackOffice` / `PIM_BOAdmin` | FSO back office / admin | Back-office app + ESS create (`PIM_Back_Office_ESS_Create`), inventory/order view-all, log edit; BOAdmin adds the `Complete_ESS` tab |
| `PIM_Recon` / `PIM_ReconAdmin` | Audit recon | Recon read/edit, line delete; admin adds recon config |
| `PIM_FSO`, `PIM_SalesOps`, `PIM_ITAdminBSA`, `PIM_Integration` | Read-only ops, sales ops, IT, Boomi user | — |

Muting sets (SIT): `PIM_*_NoVisitDelete`, `PIM_FSO_ReadOnly`, `PIM_SalesOps_ReadOnly`.

---

## 6. Setup after deploy, scripts, data load order (from the Rebuild guide, with `Demo` notes)

**Setup clicks**, in order:
1. OWD Private on Visit, Location, Account (✅ already the case in `Demo`, §7.1).
2. Assign PSGs + PSLs.
3. Activate the one briefcase.
4. Page layout assignments (Order RT ESS, Product RT Version SKU, Scan Line RTs).
5. Activate the flows.
6. Make Product Transfer `Received` read-only.
7. Activate the record pages in the app.
8. Group and queue members.
9. Permission sets by hand.
10. Approval and email setup.
11. Create the `UNKNOWN` product.

**Scripts (SIT repo, not on this laptop)**: `audit-worktypes`, `audit-reason-codes`, `audit-escalation-steps`, `audit-swap-rules`, `audit-is-kit-backfill`, `audit-quarter-backfill`, `audit-visit-share-backfill`, the audit schedules, `ess-provision`, `ess-backoffice-scenarios`, `audit-demo-*`. They aren't available locally, so the demo needs its own seed and job scripts.

**Data load order**:
1. Users, roles, PSGs.
2. Accounts → account teams → Addresses.
3. Products (+ `UNKNOWN`) → price book entries per currency.
4. Locations (trunk per rep, consignment per hospital) → stock.
5. Owner/segment/sharing batches.
6. Config rows (work types, reason codes, quarters).
7. ERP transactions (recon).
8. Re-prime a device.

---
## 7. `Demo` org: measured state and conflicts (read-only check, 10-12-2026)

**How this was measured.**
- `sf sobject describe` on 40 objects, and SOQL/Tooling queries for triggers, record-triggered/scheduled flows, validation rules, duplicate rules, roles, profiles, briefcases, WorkTypes, currencies, OWD, scheduled jobs and record counts.
- A read-only retrieve of the overlapping flows, triggers and handler classes into the scratchpad.
- Field names compared: Rebuild guide §20 field tables (SIT pack), plus the local package fields, plus the dependency fields in §4.1.
- Nothing was written to the org.

### 7.1 Good news: no name collisions, OWD already right

| Check | Result |
|---|---|
| Apex / triggers / LWC / permission sets / PSGs / groups named `PIM*`/`PEN*`/`FIM*` | **None** in `Demo` (the only matches are `Pending*` classes, unrelated). Other metadata kinds with generic names **do** collide: see C19 |
| Required custom fields with no default on Visit, Order, OrderItem, Location, ProductItem, SerializedProduct, Account, Product2, Address, ProductRequest | **None**, so other demos' fields won't block seed data or the job |
| Pack custom objects, events and CMDT (26) | **None exist**, so no clash. `Log_Entry__c` (another demo) is separate from `PIM_Log_Entry__c` |
| OWD | **Already Private** on Account, Visit, Location, Order, ProductItem, SerializedProduct, Contact, ProductRequest, Shipment, ProductTransfer. Address and Visitor are controlled by parent. **No OWD change needed** (the Rebuild guide's setup step 1 is already met) |
| New fields on Visit (84), Location (19), Address (13), Order (10), Account (10) | No same-name fields in `Demo` |
| Duplicate rules | Only standard Lead and Contact rules. Creating rep Contacts may show a duplicate alert |
| Scheduled jobs | Only platform/SDO jobs; room for the demo jobs |

### 7.2 Conflicts and how to handle them

| # | Area | What `Demo` has | Why it matters for FIM | Handling (proposal, decide in the plan) |
|---|---|---|---|---|
| C1 | **Visit Apex trigger `VisitTrigger`** (unmanaged, other demo) | Runs on **every** Visit **unless** `System.isQueueable() \|\| System.isBatch()`. **Unfiltered steps:** insert/update grant **Edit** `VisitShare` to `Visit.VisitorId` (`VisitAccess`). Every insert enqueues `ProcedurePricingDiscrepancyQueueable` (1-minute delay) for all new Visit Ids; whether `ProcedurePricingDiscrepancy.getVisitData` filters to surgical Visits is UNVERIFIED. `updateStatus_field_handler.updateStatus` runs on every update (SOQL on `CustomNotificationType`, group `Inventory_Analyst`, Cycle Count rows). **Filtered to Cycle Count / Surgical Event Ids (no effect on FIM):** `updateDate`, `sendCustomNotification`, `FieldAuditorSharingService.onVisitsUpdated`, `VisitTriggerUtil.filterVisits` + ERPO queueables, and trigger `PopulateVisitAmount` | Runs next to `PIM_VisitTrigger` (order not guaranteed). Adds SOQL, one async job per insert transaction, and Edit shares. **A Schedulable that inserts Visits directly is neither queueable nor batch, so the trigger runs**; it is skipped only when the 3-day job inserts from a Queueable/Batch | Leave as is. Have the 3-day job insert Visits from a Queueable/Batch. Watch the Apex jobs queue in the smoke test. Don't edit another demo's code without the owner's OK |
| C2 | **Visitor Apex trigger `VisitorTrigger`** | Every Visitor row gets **Edit** on its Visit (`VisitAccess`, RowCause Manual) | The ESS design gives co-owners **Read** (`PIM_EssRecordSharingService`). In `Demo` co-owners will have **Edit** until submit. After submit, `PIM_ESSLock` still blocks rep edits | Accept for the demo and say so in the script, or ask the owning demo team for a WorkType guard |
| C3 | **Visit flows** (9 active) | `Distributor_Visit_Owner_Update`, `Visit_to_Order_Creation_and_Status_Sync` (**creates Orders**), `Update_Visit_On_Account_Change`, `Erpo_Surgery_fields_replication`, `Update_Product_Required_Status…`, `Prevent_Deletion…` all filter on `VisitTypeName__c = 'Surgical Event'`; `Visit_Territory_Cycle_Count_Delinked_Alert` and `Warning_Activity_Reminder_Cycle_Count` filter on Cycle Count fields; `Update_Visit_Name_for_CR` on `Credit__c`/`Rebill__c` | **None fires on ESS or audit Visits**, as long as the new WorkTypes aren't added to `VisitTypeName__c` | No action. Never set `Credit__c`/`Rebill__c` on FIM Visits |
| C4 | **`Visit.VisitTypeName__c`** (formula, other demo) | `CASE(VisitTypeId, '08qak000000RDNl','Surgical Event', '08qak000000QzO1','Cycle Count','')` | Shows the way around the **`VisitType.Name` problem** (§4.1): this org compares `VisitTypeId` to hard-coded Ids | Fix the pack's `Visit.SAP_Reference_Number__c`, the Order-creation flow and the two record pages the same way: compare `VisitTypeId` to the ESS WorkType Id (from a label/CMDT). Don't reuse `VisitTypeName__c` |
| C5 | **Order / OrderItem automation** | Managed triggers SBQQ, blng and vlocity_ins on Order and OrderItem; flows `Demo_Order_Default_Billing_Day` (before save, sets `blng__BillingDayOfMonth__c` if blank), `SDO_OMS_NEW_Create_Order_Summary` (only when Status = `Activated` and SalesChannel set), `SDO_OMS_Update_CPQ_Orders_for_OMS` (only with a CPQ quote), `Update_Visit_Procedure_Status_on_Order_RPO_Status_Update` (on `Status__c`). Active OrderItem validation rules from Billing: `Validate_billing_type`, `Validate_billing_frequency`, `RecurringChargeTypeMustHaveBillingType`, `CannotChangeBookingIndicatorOnActivation` | ESS Orders stay `Draft`, so the OMS flows don't fire. But **every ESS line insert runs the CPQ/Billing/Vlocity managed triggers and the Billing validation rules**. That's an unknown: they could block or slow line inserts | **First test of the build day:** insert one ESS Order + OrderItem as a rep. If Billing rules block it, set the Billing product fields on demo products (don't change the rules) |
| C6 | **Stock triggers `fa_Location_Trigger`, `fa_ProductItem_Trigger`, `fa_LotItem_Trigger`** (switch labels all `TRUE`) | ProductItem/SerializedProduct **before insert: owner = Location owner** (same rule as PIM). Location owner change cascades only for types in label `Location_Types_For_Trigger` = `TRUNK,FACILITY,CONSIGN,TOTE`. **After insert, Locations/ProductItems/SerializedProducts are shared** to active users with profiles in label `Inventory_Profiles` = `Sales`, `Distributor`, `Sales Representative` whose territory (`My_Territories__c` / `Territory_Global__c`) matches `Location.Territory__c` (no type filter on the share step; behaviour with a blank `Territory__c` UNVERIFIED, read from grep lines only) | The owner rules agree with PIM. Using **new** LocationType values (`Travel Stock`, `Consignment`) keeps the owner cascade out of FIM Locations. The territory sharing adds shares only if `Territory__c` is filled | Leave `Location.Territory__c` blank on FIM Locations. Give FIM demo reps a profile **not** in `Inventory_Profiles` |
| C7 | **Location types and existing stock** | `LocationType` values `TRUNK` (36), `CONSIGN` (6), `FACILITY`, `TOTE`, `Hospital`, `Van`, etc. → 94 Locations, **642 ProductItems, 4,439 SerializedProducts** owned by other demos | The code matches `Travel Stock` / `Consignment` as text; these values **don't exist** | **Add** `Travel Stock` and `Consignment` to the standard `LocationType` picklist. Don't rename `TRUNK`/`CONSIGN` (other demos use them). Keep FIM stock on its own Locations |
| C8 | **Same-name fields on standard objects** | `OrderItem.Is_Scanned__c` (Checkbox), `OrderItem.Lot_Number__c` (Text 200), `OrderItem.Unrecognized_Inventory__c` (Checkbox), `ProductRequest.Order__c` (→Order), `ProductRequestLineItem.Order_Product__c` (→OrderItem), `Shipment.Product_Request__c` (→ProductRequest): the earlier dry run reported these 6 as **changed** (not created) with no type error. Also `Product2.GTIN__c` (Text 14), which the pack doesn't ship but reads | No type error in the dry run, so they look reusable (not a field-by-field attribute diff). A deploy would **overwrite their labels, help text and length** for the other demos | Leave these 7 field files out of the deploy and reuse the org fields |
| C9 | **Type clash** | `Product2.Product_Line__c` is a **Picklist** in `Demo`; the pack has **Text** | A deploy fails or changes the type for other demos | Leave it out of the deploy. Check where the pack reads it; store demo values that exist in the picklist |
| C10 | **Record types** | Order: `SDO_Order_Business`, `SDO_Order_Consumer`. ProductRequest/Line: `Inventory_Movement`, `Replenishment`. Product2: 17 Industries RTs. Account: 31 incl. `Hospital` | The pack adds Order `ESS`, `Orders`, `Demo_Request`, `Real_Home_Use`; ProductRequest `ESS_Replenishment`, `Additional_Travel_Stock`, `Rep_to_Rep`; Product2 `Version_SKU`; Account `Field_Inventory_Customers`. **No name clash** | New RTs: assign them only to FIM profiles/permission sets so other demos' "new record" choices don't change. The briefcase's Order RT Id must point at the new `ESS` RT Id |
| C11 | **Picklist values the code needs** | `ProductRequest.ShipmentType`: Rush, Overnight, Next Business Day, Pick Up. `Address.AddressType`: Mailing, Shipping, Billing, Home. `Order.Status`: Activated, Delivered, Draft, Shipped. `Product2.Family`: Batteries, Kits, Product… `AccountTeamMember.TeamMemberRole`: incl. `Territory Manager`, `Regional Manager`, `Territory Associate`. `SerializedProduct.Status`: Available, Sent, Consumed, Damaged, Lost (✅) | Missing: ShipmentType `F1`,`F3`,`F4`,`F5`,`F7`,`F8`,`FB`,`FC`; AddressType `New Home`; Order.Status `Cancelled`; Family `REAL System Kit`; team roles starting `RM ` / `SVP` and `AD Neuro`, `AD Vascular` | Add the values (additive). Approvals need an `AD Neuro`/`AD Vascular` team member, otherwise everything goes to the fallback queue |
| C12 | **User roles and profiles** | 238 roles incl. `Territory Manager - *`, `Regional Sales Director - *`, `VP of Sales`. **No** role starting `Area Director`, no `CFSO`, `CS_Representative`, `CS_Supervisor`. Profiles: no `PIM_Ops_User` | The approval AD lookup needs a user role starting `Area Director`. Team list views share to `CFSO`/`CS_*` | Create roles `Area Director - Demo`, `CFSO`, `CS_Representative`, `CS_Supervisor` (additive). Back office uses an existing profile + `PIM_Back_Office_ESS_Create` |
| C13 | **Currency / addresses** | Multi-currency **on**, only **USD** active. State/country picklists **off** | The Canada path (`CAD`, `Canada (10&20)`) can't be shown without activating CAD, which is org-wide | US-only demo unless we agree to activate CAD. Use two-letter country codes (validation `PIM_Country_Two_Letter_Code`) |
| C14 | **Briefcases** | Active: `Cycle_Count`, `RSD_Region_Inventory`, `Territory_Inventory`, `ERPO` | Offline rule: one briefcase per user | Assign `Penumbra_Inventory_Managment` only to the FIM demo reps, and keep them out of the other four briefcases' assignments |
| C15 | **WorkTypes** | 55 WorkTypes; **no** `Electronic Sticker Sheet` or audit types | Code matches the names as text | Create `Electronic Sticker Sheet` + audit consignment / travel stock / additional / ad-hoc WorkTypes |
| C16 | **Licences** | Mobile Offline App Plus: **6 free** (10 total, 4 used). Industries Visit: 60 free | Each offline demo rep takes one | Plan ≤ 4 offline reps (2 is enough) |
| C17 | **Custom notification types** | 23 exist, none `PIM_*` | Bell notifications need `PIM_BackOffice_Notifications` (+ `PIM_Audit_Notifications`) | Deploy them (additive) |
| C19 | **Metadata with generic names that already exist** (a deploy would **overwrite** other demos' versions) | Layouts `Visit-Visit Layout`, `Location-Location Layout`; record page `Visit_Record_Page`; quick action `Visit.view`; 34 custom labels `fsc_*` (flow-screen-component labels, same names); `SharingRules` for `PIM_ESS_Replenishment_Approval__c` (dry run says "changed" because every object has a sharing-rules container). The local package ships no standard value sets, apps or email templates under existing names, and its objects carry no Visit/Location/Order action overrides | Visit and Location layouts and the Visit record page are shared with ERPO / Cycle Count / Territory demos | **Leave these out of the deploy.** Ship FIM copies under new names (`PIM_Visit_Layout`, `PIM_Location_Layout`, `PIM_Visit_Record_Page`) and assign them by FIM record type/profile or app. Keep the org's `fsc_*` labels as they are |
| C18 | **Product2 validation rules** | 11 active (selling/fulfilment/end-of-life dates, Billing type/frequency, maintenance) | Demo products must pass them | Load products with those date fields blank, or set them consistently |

### 7.3 Data already in `Demo`

| Object | Rows | Use for FIM demo? |
|---|---|---|
| Account | 182 (RT `Hospital` exists) | Create **new** FIM hospitals (RT `Field_Inventory_Customers`, `Types__c = SOLD TO`, `Field_Inventory_Type__c = Institution`) so other demos are untouched |
| AccountTeamMember | 60 | New teams on the new hospitals only |
| Product2 / PricebookEntry | 81 / 278 | New FIM products (GTIN, catalogue #, segment 10/20, `UNKNOWN`) in a price book flagged `PEN_Sales_Pricing__c` |
| Location / ProductItem / SerializedProduct | 94 / 642 / 4,439 | New `Travel Stock` + `Consignment` Locations only |
| Visit / Visitor / Order / OrderItem | 3 / 0 / 74 / 97 | Nothing to reuse |
| Address / ProductRequest / Shipment / ProductTransfer | 12 / 3 / 1 / 0 | New |
| Active users | 145 standard (23 System Administrator, 11 Sales, 21 Standard User, 4 Field Auditor, …) | Create or reuse ≤ 6 demo users: 2 reps (1 online, 1 offline), 1 co-owner/ATM, 1 RM/AD approver, 1 back office, 1 recon |

---

## 8. Inputs for the one-day rollout plan (next step: nothing built yet)

The plan and the 3-day scheduled job get designed in the next step. These are the facts and open decisions it starts from.

**Facts that shape the scope.**
1. The **local package covers ESS end to end**: create, Hub online/offline, lines, replenish, submit, holds, approvals, lock, PDF, back office, sharing, owner sync. It also has the **audit rep screens**, but they lack `pim_audLibModel` and every server class.
2. **Audit has to be rebuilt lightweight**: submit → compare scans with expected stock (`Quantity__c > 0` at the Location) → write discrepancy rows → status `Action Required` / `Audit Completed`. No ERP window, exchanges, release or SAP. **Hospital Inventory** must be rebuilt too.
3. The 662 dry-run errors fall into a few causes: stubs for missing fields/CMDT, a pricing replacement, `VisitType` → `VisitTypeId`, legacy-object references cut, picklist values, the briefcase fix, and the `Visit.Split_By__c` clash. Each is a known fix; none is a design question.
4. In `Demo`, the **additive** changes are: new picklist values, RTs, roles, WorkTypes, notification types, objects, fields, and the PIM code. The **shared** risks are C1, C2, C5, C6 and C14.

**Decisions for the plan.**

| # | Decision | Proposal |
|---|---|---|
| P1 | Demo users | 2 reps (online + offline), 1 co-owner, 1 AD approver, 1 back office, 1 recon. New users, or existing ones without `Sales`/`Distributor`/`Sales Representative` profiles |
| P2 | Segments / countries | US only (USD); Neuro (10) + Vascular (20); no Canada |
| P3 | Audit depth | Lightweight (above), online + offline count, a discrepancy review, no SAP |
| P4 | 3-day job scenarios | Day 1: new stock in trunk and hospital, ESS + audit Visits created. Day 2: lots age into ≤ 90 days, a held ESS, an approval. Day 3: lots expire, overdue audit, PO statuses advance. Online and offline reps each get their own. The job unschedules itself after day 3. Candidate extras: unknown barcode, duplicate lot, new address hold, complaint hold, new hospital hold, discard, delegation, an additional scan, a replenishment in transit (ProductRequest → Shipment), and a **reset script** |
| P5 | Shared-trigger risks C1/C2/C5 | Test early on build day; don't change other demos' code |
| P6 | Deploy method | A curated subset of the local package plus new lightweight components. Validate with `--dry-run`, then deploy only after sign-off |

### 8.1 Decisions taken (10-12-2026) → build specs

> **Superseded by the interview:** the up-to-date decision list is `demo_p_Build/00_Overview.md` §0 (D1–D28). The table below is the first draft and is kept only for history.

The plan now lives in **`Docs/demo_p_Build/`**: `00_Overview.md` plus one spec per stage (`01`–`09`). Decisions recorded there:

| Topic | Decision |
|---|---|
| Naming | Every API name starts with `demo_p_`; labels stay plain. A naming prefix, not a registered namespace |
| Isolation | Our own record types (Account, Order, Product2, ProductRequest, Visit `demo_p_ESS` / `demo_p_Audit`), app, 2 profiles, layouts, record pages, triggers, flows and jobs. Locations carry `demo_p_Is_Demo__c` (types `TRUNK` / `CONSIGN` are reused). One-line guards in other demos' unmanaged triggers ignore our records |
| Personas | TM, ATM, CS, AD, BO, BO Admin, Recon, Recon Admin (no RM, FSO, Sales Ops, IT, Integration) |
| Currency / price | USD only, Standard Price Book; no PEN pricing |
| Lightweight scope | ESS with approvals for the 3 no-charge reasons, holds, back office, audit with one compare service, offline, inventory sharing without batches. **No** integration log, app log, notification CMDT, sharing batches, SAP/recon engine |
| Volume | 5–10 records per object, ~15 lots |
| Audit / Hospital Inventory | Rebuilt lightweight (not available locally) |
| 3-day job | Schedulable that enqueues a Queueable per day, unschedules itself after day 3, plus run-on-demand and reset |

Measured on 10-12: Visit, Location, ProductItem, OrderItem, Shipment and Address have **no `RecordTypeId`** field in `Demo` today. Account, Order, Product2 and ProductRequest(+Line) do. The Standard Price Book is active.
