​# FIM Rebuild Guide — make the same solution in a new org, from a new laptop

**Source of truth:** branch `release/pen-qa` of `it-app/PRISM-dev`, head `104e5f49` (08-12-2026). This branch records what is deployed to the SIT org.
**Scope of this file:** only the components in the SIT release manifests (`manifest/releases/2026-12-05-sit-9/`: `package.xml`, `package-separate.xml`, the two 08-12 follow-ups), minus the two `destructiveChanges-*.xml` files. The branch tree holds all of `main`; many other folders (prototypes `proto_*`, legacy `FIM_*` / `PEN_*`, `erpo_*`) are NOT part of the solution.
**Known gap:** patch-5 (PR #456, test fixes) went to SIT on 09-12 and is not on this branch yet. `main` has moved on: 106 files under `force-app` differ from this branch on 10-12. Those changes are NOT in SIT and NOT in this guide.
**Generated:** 10-12-2026 by a script that reads the branch. The "What it does" text in each catalogue comes from the code's own header comment or `js-meta.xml` description. Where this file and a spec disagree, the code on the branch wins.

**Size of the pack:** CustomLabel 1462 · CustomField 477 · ApexClass 309 · LightningComponentBundle 113 · CustomMetadata 69 · ListView 42 · Report 42 · Layout 37 · EmailTemplate 36 · Flow 30 · ApexTrigger 26 · CustomObject 26 · PermissionSet 26 · FlexiPage 24 · QuickAction 23 · CompactLayout 17 · SharingRules 15 · CustomTab 14 · PermissionSetGroup 13 · RecordType 12 · ReportType 10 · Group 9 · MutingPermissionSet 8 · StaticResource 8 · CustomPermission 7 · AuraDefinitionBundle 6 · Dashboard 6 · ValidationRule 6 · WebLink 6 · ContentAsset 3 · PlatformEventSubscriberConfig 3 · StandardValueSet 3 · ApexPage 2 · CustomApplication 2 · CustomNotificationType 2 · ApexComponent 1 · BriefcaseDefinition 1 · Queue 1 · SharingCriteriaRule 1 · SharingOwnerRule 1 · SharingReason 1. Of the Apex classes, 148 are test classes.

---

## 0. How to use this file

You have two ways to rebuild:

| Way | When | What you do |
|---|---|---|
| **A. Deploy the pack** | The new org can hold the same platform features (section 2) | Clone the repo, deploy the release manifest (section 3), then do setup, scripts and data (sections 4–6). |
| **B. Rebuild by hand** | A different org shape (for example a demo org without SAP, CPQ or the legacy FIM app) | Use sections 7–20 as the blueprint: workflow, objects, components, config. Stub or remove the dependencies in section 2.3. |

For a demo org, use way A for the PIM pack and cut what section 2.3 lists. Do not try to bring the legacy `FIM_*` / `PEN_*` code.

---

## 1. New laptop set-up

1. Install: Git, Node.js LTS (for Jest, Prettier, ESLint), Salesforce CLI (`sf`), VS Code with the Salesforce Extension Pack, Python 3 (for the helper scripts).
2. Clone and switch to the branch:
   ```
   git clone <PRISM-dev repo URL>
   cd PRISM-dev
   git checkout release/pen-qa
   npm install
   ```
3. Log in to the target org: `sf org login web -a <alias> -r https://test.salesforce.com` (sandbox) or `https://login.salesforce.com` (production, developer, demo org).
4. `sfdx-project.json` uses API `67.0`. Keep it. A retrieve at API 62 drops `viewAllFields` and looks like lost access.
5. Run the LWC tests once to prove the install: `npx jest --silent -w 2`. Full parallel runs can make some suites flaky; run a failing suite alone before you believe it.
6. On Windows: run `sf` from PowerShell (Git Bash breaks `%` in SOQL). Keep the clone path short (long paths are off by default).
7. Read `docs/dev-notes/05_REPO_SETUP.md` for the repo rules (hooks, Prettier, naming).

---

## 2. What the target org must have before the deploy

Full detail and the checks for each row: `docs/RELEASE_RUNBOOK.md` §1 (rows A1–K3).

### 2.1 Platform and licences

| ID | Must have | Why |
|---|---|---|
| A1/A2 | Industries settings `enableMedicalDeviceEnabled` and `enableVisitInventoryEnabled` = ON (Settings: Industries) | Without them `ProductItem`, `ProductTransfer`, `Shipment`, `ProductItemTransaction`, `SerializedProduct` do not exist and the deploy fails. Turn on BEFORE the first deploy. |
| A4 | Visit record types and the standard `view`/`edit`/`create` quick actions on Visit | The offline entry point and the Hubs sit on the Visit page. |
| A5 | `Visit.ParentVisitId` and the channel field | The ESS split and audit "additional scans" use the parent-visit link. Needs the add-on entitlement. |
| A6/A8 | The standard `Address` object; state and country picklists ON, same values as the source | Address rows load and validate against these values. |
| A7 | Mobile setting `enableS1OfflinePref` set on purpose | Offline in the Salesforce mobile app. |
| B2/B3/B5 | Licences: Industries Visit PSL, Offline Mobile PSL, Mobile App Plus | Reps need them for Visits and offline. |
| — | Omnichannel Inventory is NOT needed. Field Service settings do not matter (A3). | |
| — | Multi-currency ON if you use more than one currency (prices are per currency). | |
| — | Salesforce mobile app with Offline (briefcase) available. | Section 10. |

### 2.2 Data the code expects to find

- **Accounts** with record type and type fields the ESS uses (`Types__c`, `Field_Inventory_Type__c`, `Account_Number__c`, `Primary_Neuro_TM__c`, `Primary_Vasc_TM__c`, `Primary_Embo_TM__c`, `Legal_Name__c`, `Customer_Group__c`).
- **Account team members** for each rep (`Primary__c` flag). This is the access grain of the ESS (runbook C2).
- **Products** (`Product2`) with `PEN_Catalog_Number__c` (catalogue number; 22 PIM classes read it) and the `Version_SKU` record type (in the pack).
- **Price book entries** per product per currency.
- **Locations** (travel stock and consignment), each with `ProductItem` / `SerializedProduct` / `Non_Serialized_Product__c` stock.
- **Users**: reps with `Penumbra_Sales_Rep_ID__c`, a travel stock Location (`TravelStock_Location__c`), a role in the role hierarchy (RM / AD above TM).
- **One placeholder product** with catalogue number `UNKNOWN`, zero price in every currency (runbook MC-UNKNOWN-PLACEHOLDER). Unknown barcodes land on it.

### 2.3 Items the pack reads but does NOT ship (legacy org dependencies)

These live in the source org already. A new org needs them, a stub, or a code cut.

| Item | Read by | In a demo org |
|---|---|---|
| `Product2.PEN_Catalog_Number__c` | catalogue, scan, audit, ESS selectors (22 classes) | Create the field (Text). Required. |
| `PEN_Sales_Pricing__c` (object) and `PEN_ViewBestPriceController` / `PEN_ViewBestPriceService` / `PEN_Pricing_*` | `PIM_EssPricingService`, `PIM_EssPricingController`, `PIM_EssPriceResolver`, `PIM_EssOfflineSegmentService`, order-creation flow | Stub the best-price call to return the price book price, or bring the PEN pricing classes. |
| CPQ (`SBQQ__ContractedPrice__c`) | `PIM_AuditReconNightlySelector` (missing value at contracted price) | Install CPQ, or return the list price. |
| `FIM_Penumbra_Office_Address__mdt` | ESS and audit PDF (office address footer) | Create the CMDT with the same fields and one row. |
| `FIM_Shipping_Methods__mdt`, `FIM_Invoice_Charge_Info__mdt` | offline scope, `pim_essLibModel` | Create the CMDTs. |
| `Trigger_Configuration__mdt` | trigger guard of several PIM handlers (lock, recall, audit quarter, Location segment) | Create the CMDT; add Active rows (runbook H1, J1, K1). |
| `Customer_Address_Book__c` | offline address picker | Create the object, or load Address rows only. |
| `FIM_ConsignmentLoc_OwnerUpdate_US`, `FIM_LotExpiryEMailController`, `PEN_LotExpirtRepEmail_ConSignment`, `FIM_LocationScanRateJob*`, `FIM_CalculateDiscrepancyRate`, `FIM_DiffreportUnderFiles` | named in PIM code (switch-offs and comments of legacy jobs) | Check each reference. Most are comments or "turn the legacy job off" calls. |
| `FIM_FeedItemTriggerHandler` (in the pack) | Chatter on legacy FIM objects | Keep: it ships with the pack. |
| Legacy objects `Inventory_Movement__c`, `Inventory_at_Location__c`, `Location__c`, `Replenishment__c` | old FIM screens, sharing rules on `Location__c` | Only for co-existence with the legacy app. In a fresh org, remove the `Location__c` sharing rules from the pack. |

To list them again: run `deps.py` (section 21). It scans Apex, LWC and flows only; the first validate (section 3) finds the rest (permission sets, layouts, reports).

### 2.4 Names the code matches as text

The code finds these by name. Make them with the same names, or change the constants.

| Kind | Value | Used by |
|---|---|---|
| Account | record type `Field Inventory Customers`; `Types__c` = `SOLD TO`; `Field_Inventory_Type__c` = `Institution` (hospital) | ESS create, back-office create |
| Order record types | `ESS`, `Orders` (in the pack) | ESS order lookup |
| Location type | `Travel Stock`, `Consignment` | inventory, audit, ownership |
| Roles | names that start with `RM ` or `SVP`; `AD Neuro`, `AD Vascular`, `Area Director`, `VP` | audit roles, approvals, reassign picker |
| Roles left out of stock sharing | `Hospital Engagement Director`, `Field Reps` | `PIM_InventorySharingRules` |
| Segments | product segment `10` = Neuro, `20` = Vascular; names `Neuro`, `Vascular`, `Canada`; `Canada (10&20)`; currency `CAD` | ownership, approvals |
| Profile + role | profile `PIM_Ops_User` with role `CFSO` (back-office users) | back-office user selector |
| Work types | audit work type names, read through custom labels (`audit-worktypes.apex`) | audit create and queries |
| Trigger switches | `Trigger_Configuration__mdt` rows such as `PIM_ESSLock`, `PIM_ESSApprovalRecall`, `PIM_AuditQuarterTrigger`, `PIM_LocationSegmentBatch` | fail closed: no Active row = trigger off |

---

## 3. Deploy (way A)

Full steps: `docs/RELEASE_RUNBOOK.md` §3.5–3.7.

1. Turn on the platform toggles (2.1). Nothing deploys before A1 passes.
2. FIRST remove from a copy of the manifest what the target must not get. A quick deploy ships exactly what was validated, so trim before you validate.
   - Briefcase `PIM_ESSOfflineVisits` (test briefcase; deleted from SIT, see `destructiveChanges-briefcase.xml`).
   - The do-not-use fields in `destructiveChanges-do-not-use-fields.xml`.
   - In a fresh org: the `Location__c` sharing rules and anything in 2.3 you do not bring.
3. Validate the trimmed manifest. CLAUDE.md rule 1: validate only; the deploy is the developer's call.
   ```
   sf project deploy validate -x <trimmed package.xml> -o <alias> -l RunLocalTests --wait 120
   ```
   The first validate on a new org is the real dependency test: it lists every missing field, object and class. Tests that need source-org profiles, roles or users fail under `RunLocalTests`; in a demo org use `RunSpecifiedTests`, or `NoTestRun` where the org type allows it.
4. Deploy the main manifest (`sf project deploy quick --job-id <validate id>`), then the two follow-up manifests (`package-followup-2026-12-08.xml`, `package-followup-2026-12-08-address.xml`).
5. Deploy the members of `package-separate.xml` (CustomApplication `Alpha_AI`, Layout `Address-Address Layout`, Layout `Global-Global Layout`, Layout `Location-Location Layout`, Layout `ProductRequest-Product Request Layout`, Layout `ProductRequestLineItem-Product Request Line Item Layout`, Layout `Visit-Visit Layout`, QuickAction `Visit.Send_Email`) one by one (`sf project deploy start -m "Layout:<name>"`). They are separate because they can overwrite tab and page assignments.
6. User access policies arrive OFF (status Design). Turn them on in section 4 only.
7. Before any later deploy to an org that people use: retrieve, diff, merge. Never overwrite a teammate's org change.

---

## 4. Setup clicks after the deploy

From runbook §4. Do them in this order.

1. Org-wide defaults: Visit, Location, Account = Private. The pack ships no sharing model for standard objects, and the sharing services expect Private. Chatter feed tracking on Visit ON; SLDS 2 (Cosmos theme) ON.
2. Assign permission set groups and the PSLs to users (section 18).
3. Briefcase: activate `Penumbra_Inventory_Managment`. Exactly one briefcase is active.
4. Page layout assignment: Order record type ESS → `ESS Order Layout`; Product record type Version SKU → `Version SKU Layout`; Scan Line: default record type `Audit_Scan` for audit reps + the four Scan Line layouts.
5. Activate flow `PIM_Version_SKU_Link_Parent_Product`.
6. Product Transfer `Received` read-only on every profile.
7. Activate the record pages (`Visit_Record_Page3`, `ESS_Order_Page`, Location, Product Request, Shipment …) in the Field Inventory Management app; set compact layouts.
8. Groups: `PIM_ESS_Approval_Readers` (AD, SVP roles, back office), `PIM_FSO_East/Central/West` (back office per team), queue `PIM_ESS_Approval_Fallback` (real members), `PIM_Audit_Recon_Review`, `PIM_Audit_Recon_Editors`, `PIM_ESS_Back_Office`, `PIM_Audit_Expiry_Notice_Reviewers`.
9. Permission sets by hand: `PIM_Audit_Recon_Releaser` (who may send audit postings to SAP), `PIM_Audit_Reminder_Admin`, add `PIM_Audit_Expiry_Notice_ViewAll` to the back-office groups.
10. Approval and email setup (runbook H6–H10): Process Automation user email = verified org-wide address; email approval response ON; org-wide "From" address on the notification settings; Deliverability = All email while you test.
11. User access policies (if you use the rollout model): add users to `PIM_Rollout_Users`, then activate one policy per persona.
12. Create the `UNKNOWN` placeholder product.
13. Each year: add the next four quarters to the audit leadership dashboard filter.

---

## 5. Scripts and scheduled jobs

Run with `sf apex run -o <alias> -f scripts/apex/<file>`. Scheduled jobs run as the user who schedules them: use one service user that holds a PIM permission set (missing FLS on that user gives runtime errors).

| Step | Script / call | What it does |
|---|---|---|
| Audit work types | `audit-worktypes.apex` | Creates the audit WorkTypes. Code finds them by name through custom labels: never rename them. |
| Reason codes | `audit-reason-codes.apex` | Loads `PIM_Audit_Reason_Code__c` rows (adds missing only). |
| Reminder ladder | `audit-escalation-steps.apex` | Three reminder steps, 7 days apart (owner → owner + RM → owner + RM + AD). |
| Swap rules | `audit-swap-rules.apex` | Exchange allow-list: 174 category pairs both ways = 348 `PIM_Swap_Rule__c`. |
| Recon Chatter group | `audit-recon-chatter-group.apex` | Makes the recon Chatter group so reps can @mention recon. |
| Kit flag | `audit-is-kit-backfill.apex` | Sets `Product2.Audit_Is_Kit__c` when the catalogue number contains KIT. Run after each product load. |
| Quarter backfill | `audit-quarter-backfill.apex` | Links audits to `PIM_Audit_Quarter__c`. |
| Visit share backfill | `audit-visit-share-backfill.apex` | Read shares on audits for RM/AD (silent). |
| Generation | `audit-generation-schedule.apex` | Schedules `PIM_AuditGenerationJob` (quarterly audits from `PIM_Audit_Generation_Criteria__c`). |
| No-scan sweep | `audit-no-scan-sweep-schedule.apex` | Nightly: audits past grace → `No Scan Submitted`. |
| Scan clear | `audit-scan-clear-schedule.apex` | Nightly 01:30: clears scans of audits idle 7 days. |
| Scan cap reminder | `audit-scan-cap-reminder-schedule.apex` | Reminder when an audit nears the scan cap. |
| Recon nightly | `System.schedule('PIM_AuditReconNightly', '0 0 2 * * ?', new PIM_AuditReconNightlyBatch());` | Re-checks open audits after the nightly ERP feed. |
| Location segment | `Database.executeBatch(new PIM_LocationSegmentBatch(), 50);` then schedule nightly | Sets segment + franchise on Locations from their stock. |
| Others (schedulable in the pack) | `PIM_AuditErpPullNightly`, `PIM_AuditEscalationJob`, `PIM_AuditLocationRateBatch`, `PIM_AuditQuarterMetricBatch`, `PIM_AuditReportRetryJob`, `PIM_ConsignmentOwnerBatch`, `PIM_InventorySharingBatch` | ERP pull, reminders, location rates, quarter metrics, PDF retry, consignment owner, inventory sharing sweep. |

ESS demo data scripts: `ess-provision.apex`, `ess-backoffice-scenarios.apex`, `ess-b2-sample.apex`, `ess-e15-sample.apex`. Audit demo data: `audit-demo-new-empty.apex`, `audit-demo-travel-stock.apex`. Read each script before you run it: some name records of the source org.

---

## 6. Data load order

1. Users, roles, permission set groups.
2. Accounts → Account team members → Addresses (state/country values must match).
3. Products (incl. `UNKNOWN`) → price books / entries per currency → `audit-is-kit-backfill`.
4. Locations (travel stock per rep, consignment per account) → stock (`ProductItem`, `SerializedProduct`, `Non_Serialized_Product__c` with `Quantity__c > 0`).
5. Run `PIM_LocationSegmentBatch`, `PIM_ConsignmentOwnerBatch`, `PIM_InventorySharingBatch` so owners and shares are right.
6. Config rows: work types, reason codes, escalation steps, swap rules, `PIM_Recon_Doc_Type__c`, audit quarters.
7. For recon tests: `PIM_ERP_Transaction__c` rows (Data Import Wizard).
8. Re-prime one rep on a device and prove the offline flow before you hand over.

Stock rule: a non-serialized lot counts as stock when `Quantity__c > 0`. Do not filter on `IsActive__c` / `Is_Active__c`.

---

## 7. Solution map

```
Rep (mobile, online or offline)                    Back office / Recon (desktop)
 ├─ ESS (Sales Form) on a Visit ── submit ──► ESS_Submitted__e ─► holds, approvals, lock, PDF, emails
 │     Order + Order Products                         └─► Back Office app: Complete ESS, release, split, PO
 ├─ Audit on a Visit ── submit ──► Audit_Submitted__e ─► recon engine ─► workbench ─► release ─► SAP (via log)
 ├─ My Inventory / My Deliveries / Hospital Inventory (stock, replenishment, shipments)
 └─ Scan (camera / Bluetooth wedge / manual) ─► GS1 parse ─► product + lot / serial match
Shared: notifications (event + CMDT), PDF (VF renderAs pdf), sharing services, integration log (Boomi ↔ SAP), reports + dashboards
```

Core objects: `Visit` (one per ESS or audit), `Order` + `OrderItem` (ESS lines), `Scan_Line__c` (audit scans, reasons, recon rows), `Location` + `ProductItem` / `SerializedProduct` / `Non_Serialized_Product__c` (stock), `ProductRequest` + lines + `Shipment` (replenishment), `Address`.

Design rules that apply everywhere:
- Offline screens use only cacheable `@wire` Apex. Imperative Apex fails offline. Each offline screen has an online twin (`…Offline` / `…Online`).
- Every insert or hand-over of an audit sets `VisitorId = OwnerId`. Priming follows `VisitorId`.
- Trigger → handler → service. Triggers have a switch (`PIM_TriggerSwitch`, `Trigger_Configuration__mdt`).
- UI look: stock SLDS, Salesforce blue for actions, mobile first (`docs/DESIGN.md`).

---

## 8. ESS (Sales Form) workflow

**Purpose:** the rep records products used or sold at a hospital, from travel stock or consignment, signs, and submits. Back office turns it into a PO / billing and a replenishment.

**Flow (rep):**
1. **Create:** Visit `New` opens `pim_visitNew` (chooser) → `pim_essCreate`. Back office uses `pim_backOfficeEssCreate` / `pim_essBackOfficeCreate`. An `Order` with record type `ESS` is made under the Visit.
2. **Hub:** quick action `PIM_ESS_Hub_Online` / `PIM_ESS_Hub_Offline` opens `pim_essHubOnline` / `pim_essHubOffline`. The Hub lists the spokes and their state.
3. **Spokes:** Info (`pim_essInfo*`), Add Products (`pim_essAddProducts*`: scan or catalogue picker; lot, serial, expiry, price, reason for charge), Address (`pim_essAddressPicker*`, new address goes on hold), Replenishments (`pim_essReplenishments*`), Review & Submit (`pim_essReviewSubmit*` with `pim_essSignaturePad`).
4. **Price:** `PIM_EssPricingService` / `PIM_EssPriceResolver` give the best price per line (PEN pricing + contracted price). Reason for charge drives charge or no charge.
5. **Submit:** stamps the Visit and fires `ESS_Submitted__e`. Three paths run:
   - `PIM_ESSSubmitHandler` (event subscriber), in this order: FSO team from the rep's Field Inventory contact + notice to back office and co-owners → stock recheck (`PIM_ESSStockRecheck`, `Unrecognized_Inventory__c` per line) → flags that act as holds (`Has_Inventory_Discrepancy__c`, `Has_Complaint_Pending__c`, `Has_Pending_Address_Review__c`) and the serialized-by-hand flag → one Billing integration log row → replenishment requests (`PIM_ESSReplenishmentService`) → plant per line (`PIM_ESSLinePlant`) → MIGO log rows for Demo In Field / Opened-Unused lines. One ESS never blocks another; back office recovers a failed ESS with the Release buttons.
   - Triggers `PIM_ESSOrderReasonsOnOrder` / `PIM_ESSOrderReasonsOnOrderItem` set the SAP order reasons (`PIM_ESSOrderReasons`).
   - Flows: `ESS_Summary_PDF_on_Submit` (PDF), `PIM_ESS_Approval_Request_on_Submit` (approvals), `PIM_ESS_Hold_*_Notice` (hold emails).
6. **Lock:** after submit the rep cannot change the ESS (`PIM_ESSLock` triggers on Visit, Visitor, OrderItem). Back office passes the lock with `PIM_Back_Office_ESS_Create`.

**Flow (approvals):** lines with a reason that needs approval get `PIM_Approval_Status__c = Pending`. Flows `PIM_ESS_Approval_Request_on_Submit`, `PIM_ESS_Replenishment_Approval`, `PIM_ESS_Approval_Post_Decision`, `PIM_ESS_Approval_Reminder`, `PIM_ESS_Approval_Recall_on_Discard`. The Area Director decides on the record (`pim_essApprovalDecision`) or by email reply (APPROVE / REJECT). Fallback queue: `PIM_ESS_Approval_Fallback`. Recall when back office deletes the last waiting line or the ESS is discarded (`PIM_ESSApprovalRecall`).

**Flow (back office):** app `PIM_Back_Office`, tab `Complete ESS`. `pim_essBackOfficeHub` → review, lines, products, replenish, complete. Release actions: `PIM_ESS_Release_Billing`, `PIM_ESS_Release_Replenishment`, `PIM_ESS_Inventory_Fixed_Release` (`pim_essRelease*`, `PIM_ESSReleaseController`). Split one ESS into children (`Split_ESS`, `pimEssSplit`, `PIM_ESS_SplitController`). PO processed: flows `PIM_ESS_PO_Processed_Notice` / `_Stamp_ZTR`. Discard: `Discard_ESS` / `Discard_ESS_Rep`.

**Statuses:** `Visit.ESS_Status__c`: New, Incomplete, Submitted, Pending Approval, PO Pending, PO Discrepancy, PO Processed, Inventory Discrepancy, Need Rep Response, Pending Complaint Submission, ESS Closed, Discard. Full list in the data model (section 20).

**Config:** `PIM_SAP_Code__mdt` (ESS reason → SAP order reason), `PIM_Notification_Setting__mdt` `N_ESS_*` / `N_APR_*`, FSO team groups, the approval queue and readers group.

**Specs:** `docs/dev-notes/03` (Hub), `09` (shipping), `10`/`17` (replenishment), `11` (review/submit), `14` (back office), `15`/`19` (approvals), `16` (status and holds), `18` (new address), `25` (additional travel stock), `26` (returns), `27` (rep to rep). For 25–27 only the `ProductRequest` record types are in the SIT pack; their rep screens are not.

Offline twins of these screens (`…Offline`) are in section 10.

| Type | Name | What it does (from the code) | Target / kind |
|---|---|---|---|
| Apex | `PIM_BackOfficeESSController` | The only @AuraEnabled surface for the two back-office ESS screens, pim_essBackOfficeCreate and pim_essBackOfficeComplete. WHAT THOSE SCREENS ARE. A field service operati… |  |
| Apex | `PIM_BackOfficeEssCreateController` | PIM_BackOfficeEssCreateController Back-office ESS: create the Visit, key the lines, choose replenishments, submit. Sibling of PIM_EssCreateOnlineController. Differences:… |  |
| Apex | `PIM_BackOfficeUserSelector` | Who "all back office" is for notifications: active users holding the custom permission PIM_Back_Office_ESS_Create, the same test the release, split and lock use. Directl… |  |
| Apex | `PIM_ESSActivityController` | The ESS activity panel's one read: what happened to each line on the ESS, and what reached SAP. lines — one row per line on the ESS's Order, from one query. A replenish … |  |
| Apex | `PIM_ESSApprovalDecisionController` | The Area Director's per-line decision on an ESS approval, behind the record-page screen pim_essApprovalDecision on PIM_ESS_Replenishment_Approval__c, desktop and phone. … |  |
| Apex | `PIM_ESSApprovalPostDecision` | The approval post-decision step: the background step after the Area Director stage of the ESS approval flow, called through the PIM_ESS_Approval_Post_Decision flow. It r… |  |
| Apex | `PIM_ESSApprovalRecall` | Recalls an Area Director approval that has nothing left to decide. Two ways in, both while the approval is pending: - onDelete: back office deletes lines (a rep cannot: … |  |
| Apex | `PIM_ESSApprovalRequest` | Raises the Area Director approval when an ESS is submitted. Called by the PIM_ESS_Approval_Request_on_Submit flow when Visit.ESS_Status__c becomes Submitted, as the subm… |  |
| Apex | `PIM_ESSHoldEvaluator` | Which SAP documents an ESS is holding back, read from the Visit's indicator flags. ztb — the inventory discrepancy (flag 1). The replenishment push creates NOTHING for t… |  |
| Apex | `PIM_ESSLinePlant` | The Plant of the stock an ESS line used. Boomi sends it with the two MIGO messages: Demo In Field (ESSDemo) and Opened/Unused (ESSOpenOrUnused). lookup — the rep's stock… |  |
| Apex | `PIM_ESSLock` | A submitted ESS cannot be changed by a rep — not its lines, not the Visit, not its co-owners — from any screen, online or offline, app or desktop. Enforced here, on the … |  |
| Apex | `PIM_ESSOrderReasons` | The SAP order reasons Salesforce stores on each ESS document. Boomi passes them through. ZTB: ProductRequest.SAP_Order_Reason__c, set once when PIM_ESSReplenishmentServi… |  |
| Apex | `PIM_ESSReleaseController` | The three back-office release buttons on an ESS (a Visit). Each takes Visit ids and answers one Outcome per Visit; one ESS never blocks another. None of them writes ESS_… |  |
| Apex | `PIM_ESSReplenishmentService` | Raises the replenishment for ESS Orders: one ProductRequest per Order + travel-stock Location, one line per OrderItem, one Integration Log row per request. Boomi turns e… |  |
| Apex | `PIM_ESSSerializedFlag` | Visit.PIM_Serialized_Post_By_Hand__c on an ESS: SAP's goods-movement interface cannot post a serialized product, so Boomi skips such lines on the two MIGO messages and b… |  |
| Apex | `PIM_ESSStockRecheck` | Recomputes OrderItem.Unrecognized_Inventory__c ("Not in TS Inventory") on every line of the given ESSs from the stock as it is now, so the flag submit reads is not the o… |  |
| Apex | `PIM_ESSSubmitHandler` | The one subscriber that does everything after an ESS is submitted, in a fixed order: 0. Keep real submits — drop ids that are not Visits (the event also carries legacy I… |  |
| Apex | `PIM_ESSVisitService` | Parameterised copies of PIM_EssCreateOnlineController's create-path helpers, so the back-office path can act FOR A SELECTED REP instead of for the running user. The rep … |  |
| Apex | `PIM_ESS_SplitController` | PIM_ESS_SplitController Everything the Split ESS wizard needs, in one class. Splits a submitted ESS - a Visit - into the original plus one new child Visit, moving the Or… |  |
| Apex | `PIM_EssAddProductsController` | The @AuraEnabled surface for ESS lines: the Add Products screen through pim_essHubOnline, and the back-office completion screen (getLines, updateLines). Thin by design: … |  |
| Apex | `PIM_EssCreateOnlineController` | Create ESS (online only). Creates a lean Visit, which is what primes it offline. Hospital -> AccountId Location -> PlaceId: the rep's own travel stock, worked out here, … |  |
| Apex | `PIM_EssLineService` | Resolves a scanned or manually-keyed barcode into the line the screen will record. ONE RESOLUTION PATH, THREE ENTRY POINTS. A camera scan, a Bluetooth wedge scan and a m… |  |
| Apex | `PIM_EssLineWriter` | All DML for ESS lines. Nothing else in this feature writes an OrderItem. ONE STATEMENT PER CALL. Every method takes a list and issues a single insert, update or delete, … |  |
| Apex | `PIM_EssOrderService` | Finds the Order that holds an ESS's lines. THIS CLASS NEVER CREATES AN ORDER. Automation upstream creates and links one when a Visit of type "ESS Travel Stock Case" is c… |  |
| Apex | `PIM_EssPriceResolver` | Resolves the PricebookEntry and unit price an ESS OrderItem is written against. Layer: Service. `with sharing`, because it resolves entries as the rep who is writing the… |  |
| Apex | `PIM_EssPricingController` | The ESS pricing read: every SKU and catalogue item price an ESS screen can show for one account. Layer: Controller. `with sharing`, because it runs as the rep and must r… |  |
| Apex | `PIM_EssPricingService` | Service for the ESS pricing read: what the pricing dashboard shows for one account, expanded to the Version SKUs a rep scans. `with sharing`, because it reads as the rep… |  |
| Apex | `PIM_EssPricingWrapper` | DTOs for the ESS pricing read that PIM_EssPricingController returns for one account. `with sharing` has no effect on a DTO; it is declared to follow the class rule. Laye… |  |
| Apex | `PIM_EssProductSelector` | Resolves the product a barcode names, from its GTIN alone. THIS RUNS FIRST ON EVERY SCAN, BEFORE ANY INVENTORY IS READ. The GTIN names the product outright, and the prod… |  |
| Apex | `PIM_EssRecordSharingQueueable` | Shares new ESS Visits after the creating transaction commits. By then the ESS Order-creation flow has run and the co-owner Visitor rows inserted in the same transaction … |  |
| Apex | `PIM_EssRecordSharingService` | ESS record sharing. The readers of an Electronic Sticker Sheet Visit are its co-owners (non-primary Visitor Users) and the Account's primary TM(s) for the primary Visito… |  |
| Apex | `PIM_VisitTriggerHandler` | A Visit created with ESS status New is shared once the transaction commits; the ESS type check is in the service. |  |
| Apex | `PIM_VisitorTriggerHandler` | Context routing for PIM_VisitorTrigger. A co-owner row (IsPrimaryResource = false, assignee is a User) added to an ESS Visit gets Read on the Visit and its ESS Orders; a… |  |
| Aura | `PIM_ESSCreateOnlineOverride` |  |  |
| Aura | `PIM_ESSStartAction` |  |  |
| Flow | `PIM_ESS_Approval_Post_Decision` | PIM ESS approval: the background step after the Area Director stage. Calls PIM_ESSApprovalPostDecision with the approval record Id. The approval flow names it as its ste… | AutoLaunchedFlow |
| Flow | `PIM_ESS_Approval_Recall_on_Discard` | PIM ESS approval recall: when an ESS goes to Discard (a hand edit by back office), PIM_ESSApprovalRecall sets its waiting lines to Not Required, keeping the approval lin… | AutoLaunchedFlow / RecordAfterSave on PIM_Error_Log_Event__e |
| Flow | `PIM_ESS_Approval_Request_on_Submit` | PIM ESS approval: when an ESS is submitted (ESS_Status__c becomes Submitted, update only — a split child is inserted already Submitted), PIM_ESSApprovalRequest creates t… | AutoLaunchedFlow / RecordAfterSave on PIM_Error_Log_Event__e |
| Flow | `PIM_ESS_Approval_Work_Guide` | PIM ESS approval: the screen the approval step names, shown only if someone opens the item in the Work Guide. One decision for every line still waiting, like an email re… | Flow |
| Flow | `PIM_ESS_Bulk_Edit_Lines` | A blank input leaves that field as it was. | Flow on User |
| Flow | `PIM_ESS_Discard` | Back office discards an ESS: sets Visit.ESS_Status__c to Discard, at any point in the ESS life cycle. The only way the status is changed by hand; the field is read-only … | Flow on PIM_Error_Log_Event__e |
| Flow | `PIM_ESS_Discard_Rep` | Lets the owner rep discard their own ESS while ESS_Status__c is New and the ESS order has no lines; otherwise tells the rep to contact back office. Ownership uses Is_My_… | Flow on PIM_Error_Log_Event__e |
| Flow | `PIM_ESS_Order_Creation_on_Visit_record` | Order Creation on Visit Creation trigger | AutoLaunchedFlow / RecordAfterSave on Order |
| Flow | `PIM_ESS_Replenishment_Approval` | PIM ESS approval: starts when PIM_ESSApprovalRequest creates the approval record. Stage 1 assigns the Area Director on PIM_Area_Director__c, or the back-office queue whe… | ApprovalWorkflow / RecordAfterSave on PIM_ESS_Replenishment_Approval__c |
| LWC | `pimEssSplit` | Back-office wizard that splits a submitted ESS by moving selected scan lines to a new child ESS. | RecordAction |
| LWC | `pim_FlowAutoFinish` | Last screen of a quick-action flow: refreshes the record on the page, then finishes the flow so the modal closes. | FlowScreen |
| LWC | `pim_OrderRecordViewer` | pim_Order Record Viewer | RecordAction, RecordPage |
| LWC | `pim_VisitRecordViewer` | pim_Visit Record Viewer | RecordAction, RecordPage |
| LWC | `pim_backOfficeEssCreate` | Back office screen 1: choose a hospital and the rep an ESS is being created for. | Tab, AppPage |
| LWC | `pim_essActivityPanel` | Back office, on a submitted ESS: what happened to each replenish line, and what reached SAP. Read only; loads on page open. | RecordPage |
| LWC | `pim_essAddProductsOnline` | ESS Add Products, online mode. Scoped to the Visit owner's travel stock. | RecordPage, AppPage |
| LWC | `pim_essApprovalDecision` | Area Director, on an ESS approval: one row per FG, choose how many to approve, then submit. The rep sees the same rows read only. Desktop and phone. | RecordPage |
| LWC | `pim_essBackOfficeComplete` | Desktop, online-only screen where back office key a paper sticker sheet onto an existing ESS and submit it, using only stock the rep or a co-owner actually holds. | AppPage, Tab |
| LWC | `pim_essBackOfficeCreate` | Desktop, online-only screen for back office to open an ESS on behalf of a rep. Header only — on save it lands on the new Visit, where Complete ESS keys the sheet. | AppPage, Tab |
| LWC | `pim_essBackOfficeHub` | Back office completion screen: ESS Info, Add Products, Choose Replenishments, Review and Submit. | Tab |
| LWC | `pim_essBackOfficeLines` | Lot-first add control and the line grid for the back-office ESS screen. Child of pim_essBackOfficeCreate. |  |
| LWC | `pim_essBackOfficeProducts` |  |  |
| LWC | `pim_essBackOfficeReplenish` |  |  |
| LWC | `pim_essBackOfficeReview` |  |  |
| LWC | `pim_essCreate` | Online-only lean ESS create form, backed by PIM_EssCreateOnlineController. INSERTs the Visit and its co-owner Visitor rows; pim_startEss UPDATEs it after. Online-only by… | AppPage, HomePage, RecordPage, Tab |
| LWC | `pim_essDemoConversion` | Review step after scanning - flip individual scanned lines from billable to non-sterile demo (D-prefixed SKU). Conversion only; no save path and no price, which is snaps… | AppPage, HomePage, RecordPage |
| LWC | `pim_essHubOnline` | The online ESS mode root. Owns routing between ESS Info, Add Products and Replenishments, and the gate on finishing. | RecordAction, RecordPage |
| LWC | `pim_essHubOnlineHelper` | Online Hub helper. The online writes (Apex and lightning/uiRecordApi) and requestHub, the awaitable request a screen sends its Hub. Imported only by pim_essHubOnline and… |  |
| LWC | `pim_essInfoOnline` | Screen layer, online half of the ESS Info pair. Composed by pim_essHubOnline as a spoke: emits navigate to leave, never closes its own host. Visit read/write via LDS; th… | RecordAction |
| LWC | `pim_essLibFormat` |  |  |
| LWC | `pim_essLibImage` | Pure module - checks a picked file really is an image, and shrinks it to a thumbnail small enough to hold in component state. No data layer. |  |
| LWC | `pim_essLibModel` |  |  |
| LWC | `pim_essLibNav` | Lib layer. ESS navigation destination constants, imported instead of writing bare strings so a mistyped destination is a build error rather than a silently blank screen.… |  |
| LWC | `pim_essLibRemovals` |  |  |
| LWC | `pim_essLibRules` |  |  |
| LWC | `pim_essLibTheme` | CSS-only module - SLDS component styling hooks shared by the ESS screens. No markup, no logic. |  |
| LWC | `pim_essRelease` | The popup behind the three back-office release buttons on an ESS: Release Billing, Release Replenishment, Inventory fixed — release. |  |
| LWC | `pim_essReleaseBilling` | Back-office quick action on an ESS Visit: Release Billing. | RecordAction |
| LWC | `pim_essReleaseReplenishment` | Back-office quick action on an ESS Visit: Release Replenishment. | RecordAction |
| LWC | `pim_essReplenishmentsOnline` | Screen layer, online half of the Choose Replenishments pair. Lines, addresses and shipping methods arrive from the Hub. Writes replenish flags, delivery address and ship… | RecordAction |
| LWC | `pim_essReviewSubmitOnline` | Online ESS review and submit screen: summary, priced lines, signature, photos and files, composed as a child of the online Hub. Submitting writes the two status fields o… | RecordAction |
| LWC | `pim_essSignaturePad` |  |  |
| LWC | `pim_essUiEmptyState` |  |  |
| LWC | `pim_essUiHubRow` |  |  |
| LWC | `pim_essUiLineCard` |  |  |
| LWC | `pim_essUiOwnerGroup` |  |  |
| LWC | `pim_essUiPriceCell` |  |  |
| LWC | `pim_essUiSheet` |  |  |
| LWC | `pim_essUiStateBadge` |  |  |
| Quick action | `Order.view` |  |  |
| Quick action | `Visit.Discard_ESS` |  |  |
| Quick action | `Visit.Discard_ESS_Rep` |  |  |
| Quick action | `Visit.PIM_ESS_Hub_Online` |  |  |
| Quick action | `Visit.PIM_ESS_Release_Billing` |  |  |
| Quick action | `Visit.PIM_ESS_Release_Replenishment` |  |  |
| Quick action | `Visit.Send_Email` |  |  |
| Quick action | `Visit.Split_ESS` |  |  |
| Quick action | `Visit.view` |  |  |
| Trigger | `PIM_ESSLockOnOrderItem` |  |  |
| Trigger | `PIM_ESSLockOnVisit` |  |  |
| Trigger | `PIM_ESSLockOnVisitor` |  |  |
| Trigger | `PIM_ESSOrderReasonsOnOrder` |  |  |
| Trigger | `PIM_ESSOrderReasonsOnOrderItem` |  |  |
| Trigger | `PIM_ESSRecallOnOrderItem` |  |  |
| Trigger | `PIM_ESSSubmittedTrigger` |  |  |
| Trigger | `PIM_VisitTrigger` |  |  |
| Trigger | `PIM_VisitorTrigger` |  |  |


---

## 9. Audit and Recon workflow

**Purpose:** each quarter the rep counts the stock at each consignment and travel stock Location. The system compares the count with expected stock and SAP movements, plans fixes, and the recon team sends postings to SAP.

**Flow:**
1. **Generate:** `PIM_AuditGenerationJob` creates audit Visits (WorkType = quarterly audit) for Locations that match `PIM_Audit_Generation_Criteria__c` and have `Audit_Generation_Enabled__c`. Preview: tab `PIM_Audit_Generation` (`pim_audGenerationPreview`). Additional scans (child audit, `ParentVisitId`) and ad-hoc audits (`Location.PIM_Audit_Ad_Hoc_Scan`, `pim_audCreateAdHoc`, `pim_audCreateAdditional`).
2. **Count (rep):** `PIM_Audit_Open` / `PIM_Audit_Open_Offline` → `pim_audHubOnline` / `pim_audHubOffline` → Start → Scan (`pim_audScan*`) → Expiry review → Discrepancy review → Submit with photos. Only the owner can count; others get a read-only Hub. Reassign: `pim_audDelegate`.
3. **Submit:** `PIM_AuditSubmitService` fires `Audit_Submitted__e` (Kind = Submit). `Audit_Status__c` → Submitted.
4. **Recon engine:** `PIM_AuditReconSubscriber` (batch size 1 via `PlatformEventSubscriberConfig`) → `PIM_AuditReconEngine`: expected stock (`PIM_AuditExpectedSelector`), ERP window (`PIM_ERP_Transaction__c`), accounting pass, categories. It writes recon rows on `Scan_Line__c` (record type `Audit_Recon`) and plans `PIM_Audit_Lot_Movement__c` and `PIM_Audit_Exchange__c` (swap rules).
5. **Explain:** if open items remain, status → `Action Required`. The rep explains each row (`pim_audExplainOnline`, reason rows with record type `Audit_Reason`) and taps Finish → `Analysis In Progress` → engine runs again (Kind = Explanations).
6. **Recon desktop:** `pim_audReconWorkbench` (`PIM_AuditWorkbenchController`): the recon team reviews, edits, and releases (`PIM_AuditReleaseController`, permission `PIM_Audit_Recon_Release`). Release writes integration log rows (`AuditLotMovement`, `AuditExchange`, `AuditAdjustment`) that Boomi sends to SAP. Writeback: `PIM_AuditWritebackHandler`.
7. **Close:** `Audit Completed`, or `Awaiting Customer Action` / `Awaiting Customer Reorder`. Missed audits → `No Scan Submitted` (nightly sweep). Recon reassign (desktop): `PIM_Audit_Recon_Reassign` flow + `PIM_AuditReconReassign`.
8. **Report:** PDF per audit (section 15), metrics per Location and quarter (`PIM_Location_Quarter_Metric__c`), dashboards (section 16).

**Config:** `PIM_Recon_Setting__mdt.Default` (ERP window, grace days, generation day, release switches, report expiry days, Boomi SAP user), `PIM_Audit_Quarter__c`, `PIM_Audit_Reason_Code__c`, `PIM_Swap_Rule__c`, `PIM_Recon_Doc_Type__c`, `PIM_Audit_Escalation_Step__c`, `PIM_SAP_Code__mdt` `AUDIT_*`.

**Statuses:** New, In Progress, Submitted, Analysis In Progress, Action Required, Awaiting Customer Action, Awaiting Customer Reorder, Audit Completed, No Scan Submitted, Discarded.

**Specs:** `docs/dev-notes/20` (capture), `21` (recon engine and postings), `22` (reporting), `audit-streams/00–05` (who builds what, and the hand-offs).

Offline twins of these screens (`…Offline`) are in section 10.

| Type | Name | What it does (from the code) | Target / kind |
|---|---|---|---|
| Apex | `PIM_AuditAccountingPass` | The accounting pass: Accounted_For__c, Diff__c and In_Transit_Qty__c on the recon rows, from the sources that explain them. Idempotent: every run recomputes Accounted_Fo… |  |
| Apex | `PIM_AuditAging` | Aging and value of an audit's missing units. Called by PIM_AuditReconEngine on every run, after the exchange plan, so Diff__c is final for the run. The nightly re-check … |  |
| Apex | `PIM_AuditCatalogueSelector` | The products an audit rep can scan or pick by hand, in any segment: an audit counts the stock on the shelf, whoever's segment it is in. The audit's own reader, apart fro… |  |
| Apex | `PIM_AuditCategory` | The consignment category key of a product: the family the exchange swaps within. Back office and server only; the device never gets it. The one place the key is normalis… |  |
| Apex | `PIM_AuditCreateController` | Create an additional or an ad-hoc audit scan, for pim_audCreateAdditional and pim_audCreateAdHoc (spec 20 §7.6, §7.7, §8.1; D5, D6, D17, D25, D26, D31; P5 SPEC R1). Onli… |  |
| Apex | `PIM_AuditDelegateController` | Reassign, for pim_audDelegate and the online Hub's pencil (spec 20 §7.9, §8.1; P2 SPEC R5). Layer: Controller. The error boundary only: each method calls PIM_AuditDelega… |  |
| Apex | `PIM_AuditDelegateService` | Reassign (spec 20 §7.9, D16, D25; P2 SPEC R5): the guard, the account-team picker and the hand-over. An action, never an owner edit: the standard Change Owner skips the … |  |
| Apex | `PIM_AuditDriftGuard` | The lot movement guard (spec 21 §7.6 "Moved after the scan"): the stock that moved on each catalog + lot between the audit's last scan and its snapshot, in (Last_Scanned… |  |
| Apex | `PIM_AuditErpPullBacklogController` | The PIM_AuditErpPullBacklog component of the N_AUD_09 email: the older nightly ERP pull requests Boomi has not answered, so recon sees every stuck night, not only tonigh… |  |
| Apex | `PIM_AuditErpPullNightly` | The nightly recon re-check starts when Boomi's nightly ERP pull has answered. Behind PIM_Recon_Setting__mdt.Wait_For_ERP_Pull__c, the switch PIM_AuditErpPullService read… |  |
| Apex | `PIM_AuditErpPullService` | Recon run 1 waits until Boomi has pulled the audit's ERP transactions, so the rep is never asked about a unit still on a truck. Behind PIM_Recon_Setting__mdt.Wait_For_ER… |  |
| Apex | `PIM_AuditExchangePlanner` | The consignment exchange plan: covers the units still short after the accounting pass with over-par units on the same shelf, so SAP swaps them instead of the rep explain… |  |
| Apex | `PIM_AuditExpectedSelector` | The only reader of expected stock for an audit: the engine's snapshot and PIM_AuditOfflinePrimeController.getAuditScope both call onHandAt, so the device review and the … |  |
| Apex | `PIM_AuditExpiredSelector` | Expired units per Location: the one test both PIM_AuditLocationRateBatch (Location.Has_Expired_Inventory__c) and the quarter metric batch (Expired_Units__c) read, so the… |  |
| Apex | `PIM_AuditExplainController` | Explain Open Items, for pim_audExplainOnline (spec 20 §7.5a, §8.1; P4 SPEC R4). Online only. Layer: Controller. The error boundary only: each method calls PIM_AuditExpla… |  |
| Apex | `PIM_AuditExplainSelector` | The reads the explain step needs (spec 20 §7.5a; P4 SPEC R4). One query per method. Layer: Selector. Used by: PIM_AuditExplainService. with sharing: the rep reads only a… |  |
| Apex | `PIM_AuditExplainService` | The explain step (spec 20 §7.5a, D14, D29, D30; spec 21 §7.1, §7.2, D35; P4 SPEC R4): the units the engine left open, the rep's reasons as reason rows, Save and Finish e… |  |
| Apex | `PIM_AuditGenerationJob` | The quarterly audit generation. Schedulable + Batchable, 200 Locations per chunk: once a quarter, every active PIM_Audit_Generation_Criteria__c row (sales org x Location… |  |
| Apex | `PIM_AuditGenerationPreviewController` | Recon's quarterly generation screen, pim_audGenerationPreview. Recon picks a sales org and type, sees every Location generation would reach with the reasons a row would … |  |
| Apex | `PIM_AuditGenerationService` | PIM_AuditGenerationService The quarterly audit generation, shared by the scheduled job and recon's preview screen. One service so the preview can never disagree with wha… |  |
| Apex | `PIM_AuditLines` | Recon row materialisation and the catalog key. materialise builds one recon row (record type Audit_Recon, Is_Recon_Row__c = true) per item key of a Consignment or Travel… |  |
| Apex | `PIM_AuditLinesSelector` | The reads PIM_AuditLines needs to materialise recon rows, and the engine's Visit lock and event routing. One audit Visit per call (the event batch aside): the engine run… |  |
| Apex | `PIM_AuditLocationRateBatch` | The nightly location job, over every travel-stock and consignment Location, 200 per chunk: - Is_Ineligible_For_Audits__c, for every Location: ticked when it holds no uni… |  |
| Apex | `PIM_AuditLocationRoles` | Region, Regional Manager (RM), Area Director (AD) and segment for each audit Location. The one resolver: the reminder ladder, the quarter metric batch and the recon sugg… |  |
| Apex | `PIM_AuditLotMovementPlanner` | The consignment lot movement plan: the existing Lot Update rules, run on the recon rows the engine just materialised, before the accounting pass reads the plan as a sour… |  |
| Apex | `PIM_AuditMovementConfig` | The movement config (PIM_Recon_Doc_Type__c, recon admin): which SAP rows may explain a missing or extra unit, and which are a request-PO reorder, keyed on movement type … |  |
| Apex | `PIM_AuditMovementConfigTriggerHandler` | Before-save guard on the movement config (PIM_Recon_Doc_Type__c): movement type plus reason is unique among active rows, compared as matching compares them (trimmed, upp… |  |
| Apex | `PIM_AuditNoScanSweepJob` | The quarter-close sweep. Nightly, Schedulable + Batchable, 200 per chunk: every quarterly audit (Audit Consignment, Audit Travel Stock) still New or In Progress once its… |  |
| Apex | `PIM_AuditQuarter` | The audit quarter key, e.g. 2026-Q4. The one place that computes a quarter string: generation, ad-hoc create, the quarter-close reports and the rate and metric batches a… |  |
| Apex | `PIM_AuditQuarterMetricBatch` | The nightly quarter aggregate: one PIM_Location_Quarter_Metric__c row per Location, fiscal quarter and stock type, the source of every leadership KPI. 200 Locations per … |  |
| Apex | `PIM_AuditRates` | The audit discrepancy rate on the Visit, over recon rows only. PIM_AuditReconEngine calls visitRates after its Diff__c writes, in the same transaction, so the rate moves… |  |
| Apex | `PIM_AuditRatesSelector` | The reads the audit rates need: the audit Visits with their recon rows, in one query, so the engine run pays one query for its rate; for PIM_AuditLocationRateBatch, the … |  |
| Apex | `PIM_AuditReconEngine` | The recon engine: one run per audit Visit, one Visit per transaction. run(visitId, runType) first locks the Visit (SELECT … FOR UPDATE), so the event, nightly, manual an… |  |
| Apex | `PIM_AuditReconNightlyBatch` | The nightly re-check of open audits. Schedulable + Batchable, scope 1: one audit per transaction, as the engine needs. For each Visit the sweep finds (PIM_AuditReconNigh… |  |
| Apex | `PIM_AuditReconNightlySelector` | The reads of the nightly re-check and of the aging step. One audit Visit per call, the sweep's locator aside: the batch has scope 1 and the engine runs one Visit per tra… |  |
| Apex | `PIM_AuditReconReassign` | Recon reassign on desktop, step 2: hands the audit to the picked team member through PIM_AuditDelegateService.reconDelegate (owner + visitor, the delegator stamp, share-… |  |
| Apex | `PIM_AuditReconReassignCandidates` | Recon reassign on desktop, step 1: may the running user reassign this audit, and to whom. Visit quick action PIM_Audit_Recon_Reassign -> screen flow PIM_Audit_Recon_Reas… |  |
| Apex | `PIM_AuditReconStatus` | The audit's status, balanced flag, review reasons and close-out after a run. Called by PIM_AuditReconEngine after the passes, under the Visit lock. - Balanced (Recon_Bal… |  |
| Apex | `PIM_AuditReconStatusSelector` | The reads PIM_AuditReconStatus and the engine's close-out guard need. One audit Visit per call: the engine runs one Visit per transaction. without sharing: the engine ru… |  |
| Apex | `PIM_AuditReconSubscriber` | The Audit_Submitted__e subscriber, called by PIM_AuditSubmittedTrigger. Both kinds (Submit, Explanations) run PIM_AuditReconEngine as Submit. An Additional Visit runs it… |  |
| Apex | `PIM_AuditReleaseController` | Audit SAP releases: the recon workbench's release buttons, Exclude from posting, and the automatic release the engine and the write-back job call. The rules live in PIM_… |  |
| Apex | `PIM_AuditReleaseSelector` | The reads an audit SAP release needs. without sharing and WITH SYSTEM_MODE on every query: a release runs for recon users who cannot read every rep's audit lines or ever… |  |
| Apex | `PIM_AuditReleaseService` | Audit SAP releases. A posting exists only as a PIM_Integration_Log__c row: a release marks the records Boomi reads and inserts one row for the Visit and BPM, pointing at… |  |
| Apex | `PIM_AuditReorders` | Consignment reorders SAP sends against the hospital's sold-to (spec 21 §7.5, ZOR; Ram 1-Dec-2026 (R)). A reorder row is a PIM_ERP_Transaction__c with SAP's location text… |  |
| Apex | `PIM_AuditShareSubscriber` | The PIM_Audit_Share_Request__e subscriber, called by PIM_AuditShareRequestTrigger. Writes the RM / AD Read shares (PIM_AuditVisitSharingService.shareNow) for every audit… |  |
| Apex | `PIM_AuditSnapshotJob` | The stock snapshot (spec 21 D2). Expected for every line of a consignment or travel stock audit, scanned or not, is one server snapshot of Salesforce on-hand (PIM_AuditE… |  |
| Apex | `PIM_AuditSubmitService` | The audit submit side. Called from PIM_VisitTriggerHandler.handleAfterUpdate on two Audit_Status__c changes of an audit WorkType Visit: - any → Submitted: Kind Submit. S… |  |
| Apex | `PIM_AuditVisitSharingQueueable` | Shares audit Visits with the Location's RM(s) and AD after the inserting or reassigning transaction commits (PIM_AuditVisitSharingService), so those paths pay no extra q… |  |
| Apex | `PIM_AuditVisitSharingService` | Read shares on audit Visits for the Location's Regional Manager(s) and Area Director: the owner's RM opens a rep's audit read-only and may reassign it. Visit is Private … |  |
| Apex | `PIM_AuditWorkbenchController` | The recon workbench: load, reject an exchange, delete a planned lot movement, move lines, re-run, suggest, clear a review reason, search the products an unknown barcode … |  |
| Apex | `PIM_AuditWorkbenchSelector` | The reads the recon workbench needs. without sharing and WITH SYSTEM_MODE on every query but canRead and pickableProducts: the workbench shows and moves every rep's audi… |  |
| Apex | `PIM_AuditWorkbenchService` | The recon workbench rules. PIM_AuditWorkbenchController checks the custom permission; this class decides what an action does. - load: the Visit, its lines, plans, totals… |  |
| Apex | `PIM_AuditWritebackHandler` | Boomi's answer to an audit SAP request: PIM_IntegrationLogTrigger, after update. The object is shared with ESS, so only a log row on a Visit, for one of the three audit … |  |
| Apex | `PIM_AuditWritebackJob` | The audit write-back, enqueued once per trigger batch by PIM_AuditWritebackHandler. Boomi writes only the log row, and each record reads its SAP status from the row it p… |  |
| Aura | `PIM_AuditAdHocAction` |  |  |
| Aura | `PIM_AuditOpenAction` |  |  |
| Flow | `PIM_Audit_ERP_Transaction_Location` | Stamps PIM_ERP_Transaction__c.Location__c from Location_ID__c on insert, and again when Location_ID__c changes, so a Boomi write or a Data Import Wizard upsert on Extern… | AutoLaunchedFlow / RecordBeforeSave on Location |
| Flow | `PIM_Audit_Product_Is_Kit` | Keeps Product2.Audit_Is_Kit__c true exactly when the catalog number (Catalog__c) contains KIT anywhere, in any case. Audit exchanges swap a kit only with another kit. Ru… | AutoLaunchedFlow / RecordBeforeSave on Product2 |
| Flow | `PIM_Audit_Recon_Reassign` | Recon, on desktop: the Reassign audit action on an audit Visit. Lists the Location&apos;s account team (PIM_AuditReconReassignCandidates) and hands the audit over (PIM_A… | Flow on User |
| Flow | `PIM_Audit_Regenerate_Report` | The Regenerate report action on an audit Visit: calls PIM_AuditRegenerateReport, which enqueues PIM_AuditReportService. | Flow |
| Flow | `PIM_Audit_Swap_Rule_Key` | Sets PIM_Swap_Rule__c.Key__c = From Category + &quot; / &quot; + To Category whenever it differs, so the unique key refuses a second row for one pair, whether entered by… | AutoLaunchedFlow / RecordBeforeSave on PIM_Swap_Rule__c |
| LWC | `pim_audCreateAdHoc` |  |  |
| LWC | `pim_audCreateAdditional` |  |  |
| LWC | `pim_audDelegate` |  |  |
| LWC | `pim_audDiscrepancyReviewOnline` | The online discrepancy review. |  |
| LWC | `pim_audExpiryReviewOnline` | The online expiration review. |  |
| LWC | `pim_audExplainOnline` | The explain step, online only, mounted by pim_audHubOnline. |  |
| LWC | `pim_audGenerationPreview` | Recon's quarterly audit generation: preview by sales org and type, the rollout wave, Save Exclusions and Run Now (REP-23). Desktop only. | AppPage, Tab |
| LWC | `pim_audHomeSection` | Offline home page section listing the rep's primed audits. Spike-dependent (OQ-20.9). | HomePage, AppPage |
| LWC | `pim_audHubOnline` | The online audit mode root. Owns routing between the audit screens and every online call. | RecordAction, RecordPage |
| LWC | `pim_audHubOnlineHelper` |  |  |
| LWC | `pim_audLibImage` | The photo helpers for the submit screens and the explain step, a copy of pim_essLibImage. |  |
| LWC | `pim_audLibModel` |  |  |
| LWC | `pim_audLibReview` | The discrepancy review grouping, shared by both review screens and both Hubs. |  |
| LWC | `pim_audLibTheme` | CSS-only module: the rounded-button hook and the card shape, imported by the audit Hubs and screens. |  |
| LWC | `pim_audReconGrid` | The recon workbench's lines grid: a datatable with a catalog cell that shows a hover title. Desktop only. |  |
| LWC | `pim_audReconWorkbench` | The audit recon workbench on the audit Visit page. Desktop only. | RecordPage |
| LWC | `pim_audScanOnline` |  |  |
| LWC | `pim_audStartOnline` |  |  |
| LWC | `pim_audSubmitOnline` | The online photos + submit screen, mounted by pim_audHubOnline. |  |
| LWC | `pim_audUiAuditHeader` | Ui leaf: the audit header on every rep screen: location, status and key facts. Props in, reassign and openparent events out. |  |
| LWC | `pim_audUiEmptyState` | Ui leaf: an empty state with an icon, heading, message and an optional action. Props in, emptyaction event out. |  |
| LWC | `pim_audUiHubRow` | Ui leaf: one step row on the audit Hub. Props in, navigate event out. |  |
| LWC | `pim_audUiLegend` | Ui leaf: a collapsible list of rules still to be agreed. Props only. |  |
| LWC | `pim_audUiReviewRow` | Ui leaf: one discrepancy review group. Props in, remove event out. |  |
| LWC | `pim_audUiScanRow` |  |  |
| Quick action | `Location.PIM_Audit_Ad_Hoc_Scan` |  |  |
| Quick action | `Visit.PIM_Audit_Open` |  |  |
| Quick action | `Visit.PIM_Audit_Recon_Reassign` |  |  |
| Quick action | `Visit.PIM_Audit_Regenerate_Report` |  |  |
| Trigger | `PIM_AuditMovementConfigTrigger` |  |  |
| Trigger | `PIM_AuditQuarterTrigger` |  |  |
| Trigger | `PIM_AuditShareRequestTrigger` |  |  |
| Trigger | `PIM_AuditSubmittedTrigger` |  |  |


---

## 10. Offline

**How it works:** the Salesforce mobile app primes records through the briefcase `Penumbra_Inventory_Managment` (the rep's Visits, Orders, Locations, stock, products). LWCs marked for offline run from the primed cache. Apex data comes through cacheable `@wire` calls that are primed too (`PIM_EssOfflinePrimeController`, `PIM_AuditOfflinePrimeController`). Writes are drafts that sync when the device is online.

**Rules:**
- Only cacheable `@wire` Apex works offline. No imperative Apex in an offline screen.
- On iPhone, a landing-page list fails on a `like` filter: use equals filters only.
- After every deploy, re-prime before any device test (runbook D4).
- The "Refresh" action on the offline landing page (`pim_RefreshOffline*`, `Offline_Refresh_Data`, static resource `landing_page`) forces a new prime.
- Keep one active briefcase. Do not deploy `PIM_ESSOfflineVisits`.

**Specs:** `docs/dev-notes/02_OFFLINE_ARCHITECTURE.md`, `24_OFFLINE_APEX_REFRESH.md`.

| Type | Name | What it does (from the code) | Target / kind |
|---|---|---|---|
| Apex | `PIM_AuditOfflinePrimeController` | Offline priming for the audit Hubs: the audit's scope and the scan catalogue. Both are cacheable and keyed on the audit Visit, so the device holds expected stock only fo… |  |
| Apex | `PIM_EssOfflineCatalogueSelector` | Reads the products a rep can put on an ESS, each paired with the price book entry its line is written against. `with sharing`, because it primes only the products and en… |  |
| Apex | `PIM_EssOfflineInventorySelector` | Reads the scannable stock at a set of travel stock Locations, from both inventory objects. `with sharing`, because it primes only the stock rows the running rep can see.… |  |
| Apex | `PIM_EssOfflinePrimeController` | The ESS priming reads: the Visit's scan scope and its priced catalogue. `with sharing`, because priming runs as the rep and must cache only what the rep may see. Layer: … |  |
| Apex | `PIM_EssOfflineScopeService` | Resolves whose stock, Locations and ship-to addresses a Visit makes available to the ESS. `with sharing`, because it reads as the rep and must not widen what the rep can… |  |
| Apex | `PIM_EssOfflineSegmentService` | A rep's segment, and whether a product belongs to it. `with sharing`, because it reads the Visit and User as the running rep. Layer: Service. Used by: PIM_EssOfflinePrim… |  |
| Apex | `PIM_EssOfflineVisitorController` | The Visit's Visitor records for the offline Hub - ESS Info's co-owners. cacheable=true and keyed on the Visit id alone, which is what makes the wire statically analyzabl… |  |
| Apex | `PIM_EssOfflineWrapper` | DTOs returned by PIM_EssOfflinePrimeController: ScanScope (getScanScope) and Catalogue (getCatalogue), with their row types. `with sharing` has no effect on a DTO; it is… |  |
| Apex | `PIM_OfflineRefreshController` | The Visits the offline refresh (pim_RefreshOffline) re-fetches Apex for: the same rules as the Penumbra_Inventory_Managment briefcase, so after a sync these are exactly … |  |
| Aura | `pim_essHubOfflineLauncherAction` |  |  |
| LWC | `pim_RefreshOffline` | "Force Data Sync" landing-page global action: re-fetches the offline ESS and audit Hubs' Apex reads for every briefcased Visit so changed stock, prices and catalogue rea… | GlobalAction |
| LWC | `pim_RefreshOffline_AuditVisit` | Re-fetches one audit Visit's offline audit Hub Apex reads (scope, catalogue) so the device's stored copies are current. Child of pim_RefreshOffline. |  |
| LWC | `pim_RefreshOffline_Visit` | Re-fetches one Visit's offline Hub Apex reads (scope, catalogue, pricing) so the device's stored copies are current. Child of pim_RefreshOffline. |  |
| LWC | `pim_audDiscrepancyReviewOffline` | The offline discrepancy review. |  |
| LWC | `pim_audExpiryReviewOffline` | The offline expiration review. |  |
| LWC | `pim_audHubOffline` | The offline audit mode root. Owns routing between the audit screens and every offline write. | RecordAction, RecordPage |
| LWC | `pim_audHubOfflineHelper` |  |  |
| LWC | `pim_audScanOffline` |  |  |
| LWC | `pim_audStartOffline` |  |  |
| LWC | `pim_audSubmitOffline` | The offline photos + finish screen, mounted by pim_audHubOffline. |  |
| LWC | `pim_essAddProductsOffline` | PIM ESS Add Products Offline | RecordPage, RecordAction |
| LWC | `pim_essAddressPickerOffline` |  |  |
| LWC | `pim_essHubOffline` | The offline ESS mode root. Owns routing between ESS Info, Add Products and Replenishments, and the gate on finishing. | RecordAction, RecordPage |
| LWC | `pim_essHubOfflineHelper` | Offline Hub helper. The offline record writes (lightning/uiRecordApi only, never Apex), the Hub's held writes per Visit, and requestHub, the awaitable request a screen s… |  |
| LWC | `pim_essHubOfflineLauncher` |  | RecordAction |
| LWC | `pim_essInfoOffline` | Screen layer, offline half of the ESS Info pair. LDS only (getRecord, updateRecord as an offline draft); no Apex. Renders pim_essUiOfflineBar. Makes no sync, prime or co… | RecordAction |
| LWC | `pim_essReplenishmentsOffline` | Screen layer, offline half of the Choose Replenishments pair. Wire-free; lines, addresses and shipping methods arrive from the Hub. Writes replenish flags, delivery addr… | RecordAction |
| LWC | `pim_essReviewSubmitOffline` | Offline ESS finish screen: summary, priced lines, signature, photos and files, composed as a child of the offline Hub. Writes the two submit fields on the Visit as a dra… | RecordAction |
| LWC | `pim_essUiOfflineBar` |  |  |
| Quick action | `Offline_Refresh_Data` |  |  |
| Quick action | `Visit.PIM_Audit_Open_Offline` |  |  |
| Quick action | `Visit.PIM_ESS_Hub_Offline` |  |  |
| Quick action | `Visit.PIM_ESS_Start_Offline` |  |  |
| Quick action | `Visit.PIM_Start_ESS_Offline` |  |  |


---

## 11. Scanning and Bluetooth

**Three entry points, one resolution path:**
1. **Camera:** `lightning/mobileCapabilities` `getBarcodeScanner` in `pim_essScanCapture` / `pim_audScanCapture` (also `pim_BarcodeScanInput`). Multi-symbology, flash toggle.
2. **Bluetooth:** a Bluetooth scanner (Zebra) paired to the phone in **HID keyboard-wedge** mode. It types the barcode into the focused input and sends Enter. There is no Bluetooth pairing code and no BLE API in the solution. To rebuild: give a text input the focus and handle the Enter key. Pair the scanner in the phone's Bluetooth settings.
3. **Manual:** type the GTIN / catalogue number, lot or serial (`pim_manualLotEntry`).

**Resolution:** GS1 parse (`pim_Gs1Parser`, `pim_essLibGs1`, `pim_audLibGs1`: AI 01 GTIN, 10 lot, 17 expiry, 21 serial) → product by GTIN / catalogue number (`PIM_EssGtin`) → stock match by lot or serial → duplicate lot check (`pim_DuplicateLotDetector`, `pim_essDuplicateLot`). An unknown barcode lands on the `UNKNOWN` product (`pim_essUnknownBarcode`, `pim_audUnknownBarcode`). The audit stores `Capture_Method__c` = Camera / Scanner / Manual.

**Test sheets:** GS1-128 barcode sheets can be made from a data query (local tool `Desktop/Penumbra/BarcodeSheets`).

| Type | Name | What it does (from the code) | Target / kind |
|---|---|---|---|
| Apex | `PIM_AuditScanCapReminderJob` | The scan cap reminder. Hourly, Schedulable + Batchable: the phone refuses submit once the rep's own first scan is more than 24 hours old (pim_audLibModel), so the owner … |  |
| Apex | `PIM_AuditScanClearJob` | The 7-day scan clear. Nightly, Schedulable + Batchable: an audit whose rep adds no new scan line for 7 full days has its rep scan lines deleted and goes back to New. The… |  |
| Apex | `PIM_EssGtin` | GTIN normalisation, shared by every selector that projects one. REQUIRED, NOT COSMETIC. GS1 application identifier 01 carries a 14-digit GTIN, while this org stores 12 d… |  |
| Apex | `PIM_ManualLotEntryController` | Manual lot entry fallback. Backs the pim_manualLotEntry LWC. When a rep types a lot number because scanning failed or isn't available, this looks the lot up against the … |  |
| Apex | `PIM_ScanLineTypeBackfill` | One-off backfill of the Scan_Line__c record type, from the row flags: Is_Recon_Row__c → Audit_Recon Is_Reason_Row__c → Audit_Reason neither flag, Scan_Type__c = Disposit… |  |
| Apex | `PIM_ScanLineTypes` | The Scan_Line__c record type Ids, by DeveloperName. The Ids differ per org, so every writer and reader asks here and none is hard-coded. Each row kind has its own type: … |  |
| LWC | `pim_BarcodeScanInput` | US2.1/US2.16 camera + Bluetooth barcode capture (getBarcodeScanner) with manual-entry fallback, multi-symbology support, mode switch, and flash toggle. Emits "scan"; com… | FlowScreen, RecordPage, AppPage |
| LWC | `pim_DuplicateLotCard` | Presentational card showing the oldest unresolved possible-duplicate scan in the current session, one at a time. Not directly placeable; composed by pim_ScanLineItemMock… |  |
| LWC | `pim_DuplicateLotDetector` | Plain JS utility - finds prior session items matching a newly scanned item's catalogNumber+lotSerial composite. Not a renderable component; imported by other LWCs only. |  |
| LWC | `pim_Gs1Parser` | Plain JS utility - parses a raw GS1 barcode string into {gtin, expiry, lot, serial}. Not a renderable component; imported by other LWCs only. |  |
| LWC | `pim_ScanLineItem` | US2.1 camera-scan matching and line-item capture for a WorkOrder. Matches a parsed scan against the WorkOrder's known inventory first, falls back to the Product2 catalog… | RecordPage, AppPage, RecordAction |
| LWC | `pim_ScanLineItemMock` | US2.1/US2.16 simplified matching path - hardcoded in-memory list, no network call. Multi-symbology support, mode switch, flash toggle. Live-data path remains in pim_Scan… | AppPage, RecordPage |
| LWC | `pim_ScanLineRecordViewer` | pim_Scan Line Record Viewer | RecordAction, RecordPage |
| LWC | `pim_audCatalogPickerOffline` |  |  |
| LWC | `pim_audCatalogPickerOnline` |  |  |
| LWC | `pim_audLibGs1` |  |  |
| LWC | `pim_audScanCapture` |  |  |
| LWC | `pim_audUnknownBarcode` |  |  |
| LWC | `pim_essCatalogPickerOffline` |  |  |
| LWC | `pim_essCatalogPickerOnline` |  |  |
| LWC | `pim_essDuplicateLot` |  |  |
| LWC | `pim_essLibGs1` |  |  |
| LWC | `pim_essScanCapture` |  |  |
| LWC | `pim_essUnknownBarcode` |  |  |


---

## 12. Inventory, ownership and sharing

**Stock objects:** `Location` (travel stock per rep, consignment per account), `ProductItem` (non-lot stock), `SerializedProduct` (serial stock), `Non_Serialized_Product__c` (lot stock, quantity per lot). Stock counts when `Quantity__c > 0`.

**Rep screens:** My Inventory (`pim_essMyInventoryOnline`), My Deliveries (`pim_essMyDeliveriesOnline`: ProductTransfer → Shipment → ProductRequest), Hospital Inventory (`pim_essHospitalInventoryOnline`).

**Replenishment:** `ProductRequest` record types `ESS_Replenishment`, `Additional_Travel_Stock`, `Rep_to_Rep`; lines; `Shipment`; approval object `PIM_ESS_Replenishment_Approval__c`; flow `PIM_ESS_Replenishment_Shipped_Status`.

**Ownership:** consignment Location owner = the account's primary TM for the Location's segment (`PIM_ConsignmentOwnerService`). Stock rows follow the Location owner (`PIM_InventoryOwnerService`, cascade batch/queueable). Segment and franchise come from the stock (`PIM_LocationSegmentBatch`).
**Sharing:** OWD Private on Visit, Location, Account. `PIM_InventorySharingService` shares Locations and stock to the account team (minus HED and field reps). `PIM_EssRecordSharingService` shares ESS records. `PIM_AuditVisitSharingService` gives RM/AD Read on audits.

**Docs:** `docs/PIM_InventorySharing.md`, `PIM_ESS_Records_OwnerandSharing.md`, `PIM_RecordSharing_Overview.md`, spec `12` (My Inventory), `13` (My Deliveries).

| Type | Name | What it does (from the code) | Target / kind |
|---|---|---|---|
| Apex | `PIM_ConsignmentOwnerBatch` | Nightly: re-applies the Consignment owner rule (PIM_ConsignmentOwnerService) to every Consignment Location with a segment, so a primary TM change on the Account (written… |  |
| Apex | `PIM_ConsignmentOwnerSelector` | Queries for the Consignment Location owner rule (PIM_ConsignmentOwnerService, PIM_ConsignmentOwnerBatch). without sharing, for one reason: the callers run as the integra… |  |
| Apex | `PIM_ConsignmentOwnerService` | Owner of a Consignment Location: the hospital's primary TM for the Location's segment and franchise, as the legacy FIM_ConsignmentLoc_OwnerUpdate_US did. Segment__c Fran… |  |
| Apex | `PIM_EssDeliveriesController` | The one Apex surface behind My Deliveries. ONE METHOD, NO ARGUMENTS. The screen is a lightning__Tab, and a tab target carries no targetConfigs - so there is nothing that… |  |
| Apex | `PIM_EssDeliverySelector` | Selector for the replenishment shipments addressed to one rep, for My Deliveries. ============================ THE DATA MODEL ============================ ProductRequest… |  |
| Apex | `PIM_EssDeliveryService` | Turns Shipment and ProductRequest rows into the shape the My Deliveries screen reads. TWO KINDS OF CARD, ONE SHAPE: Shipment card - one box. Lines are its ProductTransfe… |  |
| Apex | `PIM_EssDeliveryWrapper` | The shape one delivery takes on its way to the My Deliveries screen. FIELD NAMES ARE THE PROTOTYPE'S, NOT THE ORG'S, AND THAT IS THE POINT. proto_essMyDeliveries and its… |  |
| Apex | `PIM_EssInventorySelector` | Selector for the inventory a rep may scan onto an ESS. SCOPE IS THE VISIT'S VISITOR ROSTER, AND IT IS RESOLVED HERE: Visit -> Visitor -> User -> Location -> ProductItem … |  |
| Apex | `PIM_EssMyInventoryController` | PIM_EssMyInventoryController The only Apex the My Inventory screen talks to. read getMyInventory() the signed-in rep's own travel stock read getHospitalPickerStart() Hos… |  |
| Apex | `PIM_InventoryOwnerCascadeBatch` | Re-owns the ProductItems under Locations whose owner changed. Started by PIM_LocationTriggerHandler through PIM_InventoryOwnerService (directly, or through PIM_Inventory… |  |
| Apex | `PIM_InventoryOwnerCascadeQueueable` | One hop for the owner cascade when a Location owner changes inside a batch or future, where Database.executeBatch is not allowed. Queued by PIM_InventoryOwnerService.sta… |  |
| Apex | `PIM_InventoryOwnerSelector` | Queries for PIM_InventoryOwnerService. with sharing by team decision: the cascade sees only the records visible to the user who saved the parent (OWD is Private on all f… |  |
| Apex | `PIM_InventoryOwnerService` | Owner sync for inventory: Location -> ProductItem -> SerializedProduct / Non_Serialized_Product__c. A Location is owned by the active user whose Penumbra_Sales_Rep_ID__c… |  |
| Apex | `PIM_InventorySharingBatch` | Reconciles inventory read shares one Travel Stock or Consignment Location per execute. With ids: targeted run started by the team trigger, the Location trigger or the ow… |  |
| Apex | `PIM_InventorySharingRules` | Pure rules for record sharing. No SOQL, no DML. Account-team scenario only (not ESS): users on the same gated account share Travel Stock by the segment matrix below, wha… |  |
| Apex | `PIM_InventorySharingSelector` | Queries for record sharing. The account-team reader rule lives in the WHERE clauses here, not in PIM_InventorySharingRules: a rep can sit on thousands of account teams, … |  |
| Apex | `PIM_InventorySharingService` | Sharing of Travel Stock inventory (Location + ProductItem + SerializedProduct + Non_Serialized_Product__c) as Manual share rows: Edit on the Location, so readers can add… |  |
| Apex | `PIM_LocationSegmentBatch` | Nightly: sets Location.Segment__c and Location.Franchise__c from the stock at each active inventory Location (backlog PRISM-623; the rule is in PIM_LocationSegmentServic… |  |
| Apex | `PIM_LocationSegmentSelector` | Queries for PIM_LocationSegmentBatch: the in-scope Locations and the stock that counts at them. Stock that counts is the "holds a unit" test of PIM_AuditExpectedSelector… |  |
| Apex | `PIM_LocationSegmentService` | The Location segment and franchise rule (backlog PRISM-623). Reads through PIM_LocationSegmentSelector; writes nothing. PIM_LocationSegmentBatch saves what classify retu… |  |
| Apex | `PIM_LocationTriggerHandler` | Context routing for PIM_LocationTrigger. Filters eligible rows, delegates owner sync to PIM_InventoryOwnerService (rep id, every type but Consignment) or PIM_Consignment… |  |
| Apex | `PIM_NonSerializedProductTriggerHandler` | Context routing for PIM_NonSerializedProductTrigger. Mirrors the parent ProductItem owner on insert and whenever the Product_Item__c link changes. |  |
| Apex | `PIM_ProductItemTriggerHandler` | Context routing for PIM_ProductItemTrigger. LocationId is not updateable on ProductItem, so there is no re-parent branch; only insert (mirror) and owner change (cascade … |  |
| Apex | `PIM_SerializedProductTriggerHandler` | Context routing for PIM_SerializedProductTrigger. Mirrors the parent ProductItem owner on insert and whenever the ProductItemId link changes. |  |
| Flow | `PIM_ESS_Replenishment_Shipped_Status` | PIM ESS replenishment shipped status. When SAP ships a line, Boomi creates a Product Transfer. A transfer linked to a line of an ESS replenishment request with QuantityS… | AutoLaunchedFlow / RecordAfterSave on PIM_Error_Log_Event__e |
| Flow | `PIM_SerializedProduct_DetachOnConsume` | When a Serialized Product becomes Consumed, clear ProductItemId so the unit is detached from its Product Item. Damaged and Lost units keep their link. | AutoLaunchedFlow / RecordBeforeSave on SerializedProduct |
| Flow | `PIM_Version_SKU_Link_Parent_Product` | Links a Version SKU child Product2 to its catalogue-level pricing parent: Parent_Product__c = the Interventional Product2 whose PEN_Catalog_Number__c equals this record&… | AutoLaunchedFlow / RecordBeforeSave on RecordType |
| LWC | `pim_essHospitalInventoryOnline` | pim_ess Hospital Inventory | Tab |
| LWC | `pim_essMyDeliveriesOnline` | Online-only list of the ESS replenishment shipments addressed to the signed-in rep. No offline twin: carrier tracking is not primeable. | Tab |
| LWC | `pim_essMyInventoryOnline` | My Inventory, online only. A rep's own travel stock with expiry banding, plus the expiration disposition (PROPOSED venue). Tab target only. | Tab |
| LWC | `pim_essReleaseInventoryFixed` | Back-office quick action on an ESS Visit: Inventory fixed — release. | RecordAction |
| Quick action | `Visit.PIM_ESS_Inventory_Fixed_Release` |  |  |
| Trigger | `PIM_LocationTrigger` |  |  |
| Trigger | `PIM_NonSerializedProductTrigger` |  |  |
| Trigger | `PIM_ProductItemTrigger` |  |  |
| Trigger | `PIM_SerializedProductTrigger` |  |  |


---

## 13. Accounts and Addresses

- Account record page: `pim_AccountRecordViewer`. Account team membership drives access (`PIM_AccountTeamMemberTriggerHandler` re-shares on change).
- Standard `Address` object: `Is_default__c` marks the default ship-to; flow `PIM_Address_Default_Switch` keeps one default; `PIM_Address_Send_To_SAP` + button `PIM_Send_To_SAP`; validation `PIM_Country_Two_Letter_Code`; value set `AddressType`.
- New address from an ESS puts the ESS on hold (`PIM_ESS_Hold_New_Address_Notice`). Spec `18_NEW_ADDRESS_FLOW_BUILD_SPEC.md`.

| Type | Name | What it does (from the code) | Target / kind |
|---|---|---|---|
| Apex | `PIM_AccountTeamMemberTriggerHandler` | Context routing for PIM_AccountTeamMemberTrigger. Collects the accounts and users whose team standing changed and hands them to PIM_InventorySharingService, which applie… |  |
| Flow | `PIM_Address_Default_Switch` | When an address the rep ticked as default gets its SAP BP number, untick the rep&apos;s other default addresses under the same travel stock Location. | AutoLaunchedFlow / RecordAfterSave on Address |
| Flow | `PIM_Address_Send_To_SAP` | One log row per address and process (Key__c). A Failed row is re-queued, never duplicated. | Flow on PIM_Integration_Log__c |
| LWC | `pim_AccountRecordViewer` | pim_Account Record Viewer | RecordAction, RecordPage |
| LWC | `pim_essAddressPickerOnline` |  |  |
| LWC | `pim_essUiAddressBlock` |  |  |
| Quick action | `Account.view` |  |  |
| Trigger | `PIM_AccountTeamMemberTrigger` |  |  |


---

## 14. Notifications (bell, push, email, Chatter)

**Engine:** code publishes `PIM_Notification__e`. `PIM_NotificationEventTrigger` → `PIM_NotificationService` reads `PIM_Notification_Setting__mdt` (one row per notice: channel, template, recipients, From address) and sends bell/push (`PIM_CustomNotificationSender`, types `PIM_Audit_Notifications`, `PIM_BackOffice_Notifications`) and email (`PIM_SendTemplateEmail`). Audit notices go through `PIM_AuditNotifier`.

**Notice codes:** `N_APR_01a`, `N_APR_02`, `N_AUD_01`, `N_AUD_02`, `N_AUD_03`, `N_AUD_04`, `N_AUD_05`, `N_AUD_06`, `N_AUD_07`, `N_AUD_08`, `N_AUD_09`, `N_AUD_10`, `N_AUD_11`, `N_AUD_12`, `N_AUD_13`, `N_ESS_01`, `N_ESS_02`, `N_ESS_02b`, `N_ESS_03`, `N_ESS_03b`, `N_ESS_04`, `N_ESS_05`, `N_ESS_06a`, `N_ESS_09`, `N_ESS_20`, `N_EXP_01`, `N_EXP_02`, `N_EXP_03`, `N_EXP_03_CON`, `N_EXP_04`, `N_EXP_04_CON`, `N_EXP_05`, `N_EXP_05_CON`, `N_SIL_10`.

**Email templates (`PIM_Audit_Action_Required`, `PIM_Audit_Awaiting_Reorder`, `PIM_Audit_Created`, `PIM_Audit_ERP_Pull_Nightly`, `PIM_Audit_Recon_Exception`, `PIM_Audit_Reminder_Manager`, `PIM_Audit_Reminder_Manager_Bell`, `PIM_Audit_Reminder_Owner`, `PIM_Audit_Reminder_Owner_Bell`, `PIM_Audit_Report`, `PIM_Audit_Result`, `PIM_Audit_Scan_Cap_Reminder`, `PIM_Audit_Scan_Clear_Warning`, `PIM_Audit_Scan_Lines_Cleared`, `PIM_Audit_Submitted`, `PIM_ESS_Approval_Needed`, `PIM_ESS_Approval_Reminder`, `PIM_ESS_Approval_Reminder_Bell`, `PIM_ESS_File_Added`, `PIM_ESS_File_Added_Team`, `PIM_ESS_Hold_Inventory`, `PIM_ESS_Hold_New_Address`, `PIM_ESS_Hold_New_Customer`, `PIM_ESS_PO_Processed`, `PIM_ESS_PO_Processed_Email`, `PIM_ESS_Submitted_Back_Office`, `PIM_ESS_Submitted_CoOwner`, `PIM_ESS_Submitted_CoOwner_Bell`, `PIM_ESS_Submitted_PDF`, `PIM_ESS_Submitted_Rep`, `PIM_Expired_Consignment_Escalation`, `PIM_Expired_Stock_Escalation`, `PIM_Expiry_Notice_Consignment`, `PIM_Expiry_Notice_Consignment_Bell`, `PIM_Expiry_Notice_Travel_Stock`, `PIM_Expiry_Notice_Travel_Stock_Bell`).**

**Expiry:** `PIM_Expiry_Notice__c` + flows `PIM_Expiry_Notice` and `PIM_Expired_Stock_Escalation` (owner → RM → AD → VP). Expiry emails only for Locations with domain code 1710 (runbook I1–I5).
**Chatter:** Visit feed; `PIM_Chatter_Own_Posts_Only` lets a user edit/delete only own posts (`PIM_FeedItemTrigger`, `PIM_FeedCommentTrigger`).

| Type | Name | What it does (from the code) | Target / kind |
|---|---|---|---|
| Apex | `FIM_FeedItemTriggerHandler` | the feed items posted on a record of parentType. |  |
| Apex | `PIM_AuditEscalationJob` | The audit reminder ladder. Runs daily. - Who is reminded: every quarterly audit (consignment, travel stock) and every additional scan that is New or In Progress, and eve… |  |
| Apex | `PIM_AuditExpiryEscalation` | The expired-stock escalation (N-FW-07): every two weeks each RM, AD and VP gets TWO emails, as today: one listing every expired unit at the travel-stock Locations under … |  |
| Apex | `PIM_AuditExpiryNotice` | The expiration notice to the field user (N-FW-02): every two weeks each Location owner (rep, TM, ATM, Clinical Specialist) gets TWO notices, as today: one for their trav… |  |
| Apex | `PIM_AuditNotifier` | Audit email + push. This class picks WHO is told; the caller picks WHEN. PIM_NotificationService sends: each N_AUD setting row picks the channels and the PIM_Audit_Notif… |  |
| Apex | `PIM_AuditNotifierSelector` | Reads for the audit notices: the Location Owner of each audit, so PIM_AuditNotifier and PIM_AuditEscalationJob tell them too. Layer: Selector. Used by: PIM_AuditNotifier… |  |
| Apex | `PIM_BackOfficeNotificationService` | ESS submit and file notifications. This class picks WHO is told and WHEN. PIM_NotificationService sends; each setting record (the matrix N- row) picks the channels and i… |  |
| Apex | `PIM_CustomNotificationSender` | typeName: the CustomNotificationType DeveloperName; blank = the PIM_BackOffice_NotificationType label. |  |
| Apex | `PIM_FeedOwnershipService` | Chatter "own posts only" on Visit feeds: a user with the PIM_Chatter_Own_Posts_Only custom permission can edit or delete only the Visit posts and comments they created. … |  |
| Apex | `PIM_FeedTriggerHandler` | Context routing for PIM_FeedItemTrigger and PIM_FeedCommentTrigger. Recursion guard is a Set<Id>, not a Boolean: DML over 200 rows runs the trigger in chunks inside one … |  |
| Apex | `PIM_NotificationService` | The PIM notification framework's front door. Every module (ESS now, audits next) tells people through here. A flow (the invocable) or Apex (send) names a PIM_Notificatio… |  |
| Apex | `PIM_SendTemplateEmail` | Sends an Email Template to a User on behalf of a flow. It holds no wording: the template does (every email comes from an Email Template). It exists only because the flow… |  |
| Flow | `PIM_ESS_Approval_Reminder` | The framework&apos;s front door: setting N_APR_02 picks the channels (email + bell) and their templates; no wording lives here. | AutoLaunchedFlow / Scheduled on ApprovalWorkItem |
| Flow | `PIM_ESS_Hold_Inventory_Notice` | Tells the rep who owns the ESS it is on hold for an inventory discrepancy, when Has_Inventory_Discrepancy__c becomes true (the submit handler sets it). Setting N_ESS_05 … | AutoLaunchedFlow / RecordAfterSave on PIM_Error_Log_Event__e |
| Flow | `PIM_ESS_Hold_New_Address_Notice` | Tells the rep who owns the ESS its replenishments are on hold while a new shipping address is reviewed, when Has_Pending_Address_Review__c becomes true (the submit handl… | AutoLaunchedFlow / RecordAfterSave on PIM_Error_Log_Event__e |
| Flow | `PIM_ESS_Hold_New_Customer_Notice` | Tells the rep who owns the ESS it is on hold for new customer setup, when an ESS for a hospital that is not yet a customer becomes Submitted. Setting N_ESS_06a picks the… | AutoLaunchedFlow / RecordAfterSave on PIM_Error_Log_Event__e |
| Flow | `PIM_ESS_PO_Processed_Notice` | Tells the rep who owns the ESS its PO is processed, when ESS_Status__c becomes PO Processed. Setting N_ESS_09 picks the channels and the template holds the words; the se… | AutoLaunchedFlow / RecordAfterSave on PIM_Error_Log_Event__e |
| Flow | `PIM_ESS_PO_Processed_Stamp_ZTR` | When ESS_Status__c becomes PO Processed, copies the ESS&apos;s SAP confirmation (ZTR) numbers from its Orders onto PIM_SAP_ZTR_Numbers__c, comma-separated, for the PO Pr… | AutoLaunchedFlow / RecordBeforeSave on Order |
| Flow | `PIM_Expired_Stock_Escalation` |  | AutoLaunchedFlow / Scheduled |
| Flow | `PIM_Expiry_Notice` |  | AutoLaunchedFlow / Scheduled |
| Trigger | `PIM_FeedCommentTrigger` |  |  |
| Trigger | `PIM_FeedItemTrigger` |  |  |
| Trigger | `PIM_NotificationEventTrigger` |  |  |


---

## 15. PDF

- **ESS summary PDF:** VF page `PIM_ESS_SummaryReport` (`renderAs="pdf"`, controller `PIM_ESS_ReportController`). Made on submit by flow `ESS_Summary_PDF_on_Submit` and attached to the Visit. Regenerate: action `Regenerate_ESS_PDF` / flow `PIM_ESS_Regenerate_PDF` / `PIM_RegeneratePDF`. Holds the signature, lines, prices, office address (`FIM_Penumbra_Office_Address__mdt`) and logo (content assets).
- **Audit report PDF:** VF page `PIM_AuditReportPdf` (controller `PIM_AuditReportPdfController`, service `PIM_AuditReportService`). Made after submit; retry job `PIM_AuditReportRetryJob`; regenerate action `PIM_Audit_Regenerate_Report`.
- PDF is made server side (`PageReference.getContentAsPDF`) after sync, never on the device.

| Type | Name | What it does (from the code) | Target / kind |
|---|---|---|---|
| Apex | `PIM_AuditRegenerateReport` | The back-office Regenerate report action on an audit Visit, modelled on the ESS PIM_RegeneratePDF: Visit quick action -> screen flow PIM_Audit_Regenerate_Report -> this … |  |
| Apex | `PIM_AuditReportPdfController` | The controller of PIM_AuditReportPdf. Reads the Visit id from the page URL and hands the page the report PIM_AuditReportService builds. No SOQL here. The report reads in… |  |
| Apex | `PIM_AuditReportRetryJob` | The nightly retry of the post-submit audit report. Re-enqueues PIM_AuditReportService for every audit Visit of the four kinds that is past Submitted, is not Discarded, w… |  |
| Apex | `PIM_AuditReportSelector` | The reads of the post-submit audit report: the audit Visit, its scan rows, its Location, and the Visits the nightly retry re-enqueues. without sharing, and WITH SYSTEM_M… |  |
| Apex | `PIM_AuditReportService` | The post-submit audit report: renders PIM_AuditReportPdf for one audit Visit, files it on the Visit and emails it to the Visit owner and the Location owner. Enqueued by … |  |
| Apex | `PIM_ESS_ReportController` | PIM_ESS_ReportController Visualforce controller for PIM_ESS_SummaryReport, plus the trigger-side event publisher and the invocable action the platform-event flow calls. … |  |
| Apex | `PIM_RegeneratePDF` | PIM_RegeneratePDF The "Regenerate ESS PDF" button on Visit, behind a screen flow. Visit quick action -> screen flow -> this invocable -> renders PIM_ESS_SummaryReport ->… |  |
| Flow | `ESS_Summary_PDF_on_Submit` |  | AutoLaunchedFlow / PlatformEvent on ESS_Submitted__e |
| Flow | `PIM_ESS_Regenerate_PDF` |  | Flow |
| Quick action | `Visit.Regenerate_ESS_PDF` |  |  |
| VF page | `PIM_AuditReportPdf` |  |  |
| VF page | `PIM_ESS_SummaryReport` |  |  |


---

## 16. Reports and dashboards

**Report types:** `PIM_Audit_Locations`, `PIM_Audit_Scan_Lines`, `PIM_Audit_Visits`, `PIM_Audit_Visits_With_Or_Without_Scan_Lines`, `PIM_ESS_Visits`, `PIM_ESS_Visits_With_Or_Without_Orders`, `PIM_ESS_Visits_With_Order_Products`, `PIM_ESS_Visits_With_Orders`, `PIM_ESS_Visits_With_Replenishments`, `PIM_Location_Quarter_Metrics`.
**Dashboards:** `PIM_Audit_Leadership_Dashboards/PIM_Audit_D_LEAD`, `PIM_Audit_Recon_Dashboards/PIM_Audit_D_RECON`, `PIM_ESS_Dashboards/PIM_ESS_Monitoring`.
**Reports:**
- `PIM_Audit_Expiry_Notice_Reports/PIM_Audit_Expiry_Notices_Newest_First`
- `PIM_Audit_Leadership_Reports/PIM_Audit_LEAD_Discrepancy_Trend`
- `PIM_Audit_Leadership_Reports/PIM_Audit_LEAD_KPIs_By_Region`
- `PIM_Audit_Quarter_Close_Reports/PIM_Audit_R4_Quarter_Close_No_Scan`
- `PIM_Audit_Recon_Reports/New_PIM_Audit_Visits_Report_b6p`
- `PIM_Audit_Recon_Reports/PIM_Audit_R11_Scan_History`
- `PIM_Audit_Recon_Reports/PIM_Audit_R13_Reason_Lines`
- `PIM_Audit_Recon_Reports/PIM_Audit_R1_Recon_Discrepancy`
- `PIM_Audit_Recon_Reports/PIM_Audit_R2_Discrepancy_Detail`
- `PIM_Audit_Recon_Reports/PIM_Audit_R3_Lines_Not_Submitted`
- `PIM_Audit_Recon_Reports/PIM_Audit_R5_Missing_Aging`
- `PIM_Audit_Recon_Reports/PIM_Audit_R6_Missing_Value`
- `PIM_Audit_Recon_Reports/PIM_Audit_R8_Discrepancy_Frequency`
- `PIM_ESS_Reports/PIM_ESS_All_By_FSO_Team`
- `PIM_ESS_Reports/PIM_ESS_Back_Office_Created`
- `PIM_ESS_Reports/PIM_ESS_Back_Office_Created_This_Quarter`
- `PIM_ESS_Reports/PIM_ESS_Back_Office_Created_Today`
- `PIM_ESS_Reports/PIM_ESS_Billed_By_FSO`
- `PIM_ESS_Reports/PIM_ESS_Billing_In_Progress`
- `PIM_ESS_Reports/PIM_ESS_Flag_Address_Review`
- `PIM_ESS_Reports/PIM_ESS_Flag_Complaint_Pending`
- `PIM_ESS_Reports/PIM_ESS_Flag_Inventory_Discrepancy`
- `PIM_ESS_Reports/PIM_ESS_Flag_New_Customer`
- `PIM_ESS_Reports/PIM_ESS_Lines_Awaiting_Approval`
- `PIM_ESS_Reports/PIM_ESS_Missing_Billing_Owner`
- `PIM_ESS_Reports/PIM_ESS_Missing_Replenishment_Owner`
- `PIM_ESS_Reports/PIM_ESS_No_Charge_Lines`
- `PIM_ESS_Reports/PIM_ESS_Open_Pending_Issue`
- `PIM_ESS_Reports/PIM_ESS_Open_Unclaimed`
- `PIM_ESS_Reports/PIM_ESS_PO_Available_Unclaimed`
- `PIM_ESS_Reports/PIM_ESS_Partial_Billed`
- `PIM_ESS_Reports/PIM_ESS_Ready_To_POP`
- `PIM_ESS_Reports/PIM_ESS_Replenished_By_FSO`
- `PIM_ESS_Reports/PIM_ESS_Replenishment_In_Progress`
- `PIM_ESS_Reports/PIM_ESS_Submitted_By_Weekday`
- `PIM_ESS_Reports/PIM_ESS_Submitted_This_Quarter`
- `PIM_ESS_Reports/PIM_ESS_Submitted_Today`

Folder access: groups `PIM_ESS_Back_Office` (ESS folders) and `PIM_Audit_Expiry_Notice_Reviewers`. Spec `22_AUDIT_REPORTING_BUILD_SPEC.md`; ESS reports decisions in `Specs/ESS_REPORTS_DECISIONS.md` (local).

---

## 17. Integration and logging

- Inbound/outbound with SAP goes through Boomi. The org side is the log object `PIM_Integration_Log__c` (+ event `PIM_Integration_Log_Event__e`, flow `PIM_Integration_Log_to_Queue`, action `Retry_Sync_to_SAP`). Boomi user: permission set `PIM_API_Integration_Permissions` + group `PIM_Integration`.
- App logging: `PIM_AppLogger` → `PIM_Error_Log_Event__e` → `PIM_Log_Entry__c`. Batch errors: `PIM_BatchApexErrorEventTrigger`.
- In a demo org without SAP/Boomi: keep the log objects; nothing sends. Load `PIM_ERP_Transaction__c` by hand for recon.

| Type | Name | What it does (from the code) | Target / kind |
|---|---|---|---|
| Apex | `PIM_AppLogEventTriggerHandler` | Author: Accellor Routes PIM_Error_Log_Event__e trigger contexts to PIM_AppLogService. No recursion guard: PIM_Log_Entry__c has no trigger, so nothing here can re-enter t… |  |
| Apex | `PIM_AppLogService` | Author: Accellor Turns PIM_Error_Log_Event__e events into PIM_Log_Entry__c records and saves them. |  |
| Apex | `PIM_AppLogger` | Author: Accellor Global utility for logging errors. Publishes PIM_Error_Log_Event__e (publish immediately) so the log survives a rollback of the failing transaction; PIM… |  |
| Apex | `PIM_AsyncApexJobSelector` | Author: Accellor Queries for AsyncApexJob. |  |
| Apex | `PIM_BatchApexErrorEventTriggerHandler` | Author: Accellor Routes BatchApexErrorEvent trigger contexts to PIM_AppLogger.logBatchApexErrors. No recursion guard: the logger publishes PIM_Error_Log_Event__e, which … |  |
| Apex | `PIM_IntegrationLogEventTriggerHandler` | Author: Accellor Routes PIM_Integration_Log_Event__e trigger contexts to PIM_IntegrationLogService. No recursion guard: PIM_Integration_Log__c has no trigger, and the er… |  |
| Apex | `PIM_IntegrationLogSelector` | Author: Accellor Queries for PIM_Integration_Log__c. |  |
| Apex | `PIM_IntegrationLogService` | Author: Accellor Turns PIM_Integration_Log_Event__e events into PIM_Integration_Log__c rows, skipping duplicates already in the queue. |  |
| Apex | `PIM_IntegrationLogger` | Author: Accellor Global utility for queuing PIM_Integration_Log__c rows for the middleware. PIM_Integration_Log_Event__e is publish-after-commit: if the caller's transac… |  |
| Flow | `PIM_Integration_Log_to_Queue` | No UI: refreshes the log on the page, then finishes the flow so the quick-action modal closes. | Flow on PIM_Error_Log_Event__e |
| Quick action | `PIM_Integration_Log__c.Retry_Sync_to_SAP` |  |  |
| Trigger | `PIM_AppLogEventTrigger` |  |  |
| Trigger | `PIM_BatchApexErrorEventTrigger` |  |  |
| Trigger | `PIM_IntegrationLogEventTrigger` |  |  |
| Trigger | `PIM_IntegrationLogTrigger` |  |  |


### Shared platform pieces

| Type | Name | What it does (from the code) | Target / kind |
|---|---|---|---|
| Apex | `PIM_ContentDocLinkTriggerHandler` |  |  |
| Apex | `PIM_TriggerSwitch` | Kill switch backed by the existing Trigger_Configuration__mdt (same pattern as UserTrigger). Fail-closed: a missing or inactive record disables the trigger, so the PIM_*… |  |
| Aura | `PIM_CreateOnlineOverride` |  |  |
| LWC | `pim_manualLotEntry` | Non-blocking manual lot number entry and inventory lookup fallback for when scanning fails. No host screen is assigned yet, so this is placed on the Lot Movement record … | FlowScreen, RecordPage, RecordAction, AppPage |
| LWC | `pim_patientPhiFields` | Optional, checkbox-gated Patient Name, MRN Number, and Date of Birth capture (DOB is internal only, never customer-facing). Object-agnostic and presentational; a future … | FlowScreen, RecordPage, RecordAction, AppPage |
| LWC | `pim_priceEngine` | Pure JS best-price waterfall shared by the offline pricing components. |  |
| LWC | `pim_visitNew` | PIM: the Visit New button chooser: sticker sheet, ad-hoc audit scan or additional audit scan. Online only. |  |
| Quick action | `Scan_Line__c.view` |  |  |
| Trigger | `PIM_ContentDocumentLinkTrigger` |  |  |


---

## 18. Security model

- **Permission set groups (personas):** `PIM_AD`, `PIM_ATM`, `PIM_BOAdmin`, `PIM_BackOffice`, `PIM_Clinical`, `PIM_FSO`, `PIM_ITAdminBSA`, `PIM_Integration`, `PIM_RM`, `PIM_Recon`, `PIM_ReconAdmin`, `PIM_SalesOps`, `PIM_TM`.
- **Permission sets:** `PIM_API_Integration_Permissions`, `PIM_Audit_Expiry_Notice_ViewAll`, `PIM_Audit_Recon_Config`, `PIM_Audit_Recon_Releaser`, `PIM_Audit_Reminder_Admin`, `PIM_Back_Office_App`, `PIM_Back_Office_ESS`, `PIM_Base_Access`, `PIM_Build_Access`, `PIM_ESS_Approval_Read`, `PIM_ESS_Create_Back_Office`, `PIM_HospitalInventory`, `PIM_Inventory_Edit`, `PIM_Inventory_HalfEdit`, `PIM_Inventory_Read`, `PIM_Inventory_ViewAll`, `PIM_Log_Edit`, `PIM_MyDeliveries`, `PIM_Order_Edit`, `PIM_Order_LineDelete`, `PIM_Order_Read`, `PIM_Order_ViewAll`, `PIM_Recon_Edit`, `PIM_Recon_LineDelete`, `PIM_Recon_Read`, `PIM_Recon_ViewAll`.
- **Muting sets:** `PIM_AD_NoVisitDelete`, `PIM_ATM_NoVisitDelete`, `PIM_Clinical_NoVisitDelete`, `PIM_FSO_ReadOnly`, `PIM_ITAdminBSA_ChatterAllPosts`, `PIM_RM_NoVisitDelete`, `PIM_SalesOps_ReadOnly`, `PIM_TM_NoVisitDelete`.
- **Custom permissions:** `PIM_Audit_Reason_Change`, `PIM_Audit_Recon_Edit`, `PIM_Audit_Recon_Release`, `PIM_Back_Office_ESS_Create`, `PIM_Chatter_Own_Posts_Only`, `PIM_ESS_Back_Office`, `PIM_ESS_Reps`.
- **Groups / queues:** `PIM_Audit_Expiry_Notice_Reviewers`, `PIM_Audit_Recon_Editors`, `PIM_Audit_Recon_Review`, `PIM_ESS_Approval_Fallback_Test`, `PIM_ESS_Approval_Readers`, `PIM_ESS_Back_Office`, `PIM_FSO_Central`, `PIM_FSO_East`, `PIM_FSO_West`, queue `PIM_ESS_Approval_Fallback`.
- **Sharing rules:** `Location__c`, `Non_Serialized_Product__c`, `PIM_Audit_Escalation_Step__c`, `PIM_Audit_Generation_Criteria__c`, `PIM_Audit_Quarter__c`, `PIM_Audit_Reason_Code__c`, `PIM_Audit_Reminder__c`, `PIM_ERP_Transaction__c`, `PIM_ESS_Replenishment_Approval__c`, `PIM_Expiry_Notice__c`, `PIM_Integration_Log__c`, `PIM_Location_Quarter_Metric__c`, `PIM_Log_Entry__c`, `PIM_Recon_Doc_Type__c`, `PIM_Swap_Rule__c`.
- A permission set with ModifyAllData/ViewAllData forces all object rows: check user permissions before you deploy one.
- Full matrix: `docs/PIM_Permissions_Overview.md`, `docs/PIM_Permissions_Matrix.html`.

---

## 19. UI surface

- **Apps:** `Alpha_AI`, `PIM_Back_Office`. **Tabs:** `Complete_ESS`, `Create_Ess`, `Hospital_InventoryOnline`, `My_DeliveriesOnline`, `My_InventoryOnline`, `PIM_Audit_Escalation_Step__c`, `PIM_Audit_Generation`, `PIM_Audit_Quarter__c`, `PIM_Back_Office_ESS_Complete`, `PIM_ESS_Replenishment_Approval__c`, `PIM_Expiry_Notice__c`, `PIM_Integration_Log__c`, `PIM_Log_Entry__c`, `PIM_Recon_Doc_Type__c`.
- **Record pages:** `Address_Record_Page`, `Audit_Reminder_Record_Page`, `ESS_Order_Page`, `Expiry_Notice_Record_Page`, `Location_Record_Page2`, `Non_Serialized_Product_Lot_Qty_Record_Page`, `Order_Product_Record_Page`, `PIM_ESS_Replenishment_Approval_Record_Page`, `PIM_Integration_Log_Record_Page`, `PIM_Log_Entry_Record_Page`, `PIM_Swap_Rule_Record_Page`, `PIM_Visit_Record_Page_Backup`, `Product_Interventional`, `Product_Request_Line_Item_Record_Page`, `Product_Request_Record_Page`, `Product_Transfer`, `Sales_Rep_Testing`, `Scan_Line_Record_Page`, `Serialized_Product_Record_Page`, `Shipment`, `Version_SKU_Record_Page`, `Visit_Record_Page`, `Visit_Record_Page2`, `Visit_Record_Page3`.
- **Layouts:** `Address-Address Layout`, `Global-Global Layout`, `Location-Location Layout`, `Non_Serialized_Product__c-Non-Serialized Product %28Lot Qty%29 Layout`, `Order-ESS Order Layout`, `OrderItem-ESS Order Product Layout`, `PIM_Audit_Escalation_Step__c-PIM Audit Escalation Step Layout`, `PIM_Audit_Exchange__c-PIM Audit Exchange Layout`, `PIM_Audit_Generation_Criteria__c-PIM Audit Generation Criteria Layout`, `PIM_Audit_Lot_Movement__c-PIM Audit Lot Movement Layout`, `PIM_Audit_Quarter__c-Audit Quarter Layout`, `PIM_Audit_Reason_Code__c-PIM Audit Reason Code Layout`, `PIM_Audit_Reminder__c-Audit Reminder Layout`, `PIM_ERP_Transaction__c-PIM ERP Transaction Layout`, `PIM_ESS_Replenishment_Approval__c-PIM ESS Replenishment Approval Layout`, `PIM_Expiry_Notice__c-Expiry Notice Layout`, `PIM_Integration_Log__c-PIM Integration Log Layout`, `PIM_Location_Quarter_Metric__c-PIM Location Quarter Metric Layout`, `PIM_Log_Entry__c-Log Entry Layout`, `PIM_Notification_Setting__mdt-PIM Notification Setting Layout`, `PIM_Recon_Doc_Type__c-PIM Recon Doc Type Layout`, `PIM_Recon_Setting__mdt-PIM Recon Setting Layout`, `PIM_SAP_Code__mdt-PIM SAP Code Layout`, `PIM_Swap_Rule__c-PIM Swap Rule Layout`, `Product2-Version SKU Layout`, `ProductItem-Product Item Layout`, `ProductRequest-Product Request Layout`, `ProductRequestLineItem-Product Request Line Item Layout`, `ProductTransfer-Product Transfer Layout`, `Scan_Line__c-Scan Line - Audit Reason`, `Scan_Line__c-Scan Line - Audit Recon`, `Scan_Line__c-Scan Line - Audit Scan`, `Scan_Line__c-Scan Line - Expiration Disposition`, `Scan_Line__c-Scan Line Layout`, `SerializedProduct-Serialized Product Layout`, `Shipment-Shipment Layout`, `Visit-Visit Layout`. Only the members of `package-separate.xml` go in the separate deploy (section 3, step 5).
- **Buttons/links:** `Address.PIM_Send_To_SAP`, `Visit.Bulk_Edit_ESS_Lines`, `Visit.Complete_ESS_Back_Office`, `Visit.Start_Audit`, `Visit.Start_ESS_Back_Office`, `Visit.Start_Erpo`. **Validation rules:** `Address.PIM_Country_Two_Letter_Code`, `PIM_Audit_Escalation_Step__c.PIM_Escalation_Interval_Range`, `PIM_Audit_Quarter__c.PIM_Audit_Quarter_Grace_After_End`, `PIM_Audit_Quarter__c.PIM_Audit_Quarter_Grace_Locked`, `PIM_Swap_Rule__c.PIM_Swap_Rule_Category_Format`, `Visit.PIM_FSO_Team_Values`. **Standard value sets:** `AddressType`, `ProductRequestShipmentType`, `ProductRequestStatus`. **Static resources:** `Audit_Icon`, `Case_Icon`, `PIM_Audit_Status_Delayed`, `PIM_Audit_Status_Timely`, `PIM_RefreshIcon`, `Refresh`, `SampleSignature`, `landing_page`.
- **List views:** 42. **Custom labels:** 1462 (all user text lives in `labels/CustomLabels.labels-meta.xml`).

---

## 20. Data model (fields in the pack)

**Objects in the pack:** `Audit_Submitted__e`, `ESS_Submitted__e`, `Non_Serialized_Product__c`, `PIM_Audit_Escalation_Step__c`, `PIM_Audit_Exchange__c`, `PIM_Audit_Generation_Criteria__c`, `PIM_Audit_Lot_Movement__c`, `PIM_Audit_Quarter__c`, `PIM_Audit_Reason_Code__c`, `PIM_Audit_Reminder__c`, `PIM_Audit_Share_Request__e`, `PIM_ERP_Transaction__c`, `PIM_ESS_Replenishment_Approval__c`, `PIM_Error_Log_Event__e`, `PIM_Expiry_Notice__c`, `PIM_Integration_Log_Event__e`, `PIM_Integration_Log__c`, `PIM_Location_Quarter_Metric__c`, `PIM_Log_Entry__c`, `PIM_Notification_Setting__mdt`, `PIM_Notification__e`, `PIM_Recon_Doc_Type__c`, `PIM_Recon_Setting__mdt`, `PIM_SAP_Code__mdt`, `PIM_Swap_Rule__c`, `Scan_Line__c`.
**Record types in the pack:** `Order.Demo_Request`, `Order.ESS`, `Order.Orders`, `Order.Real_Home_Use`, `Product2.Version_SKU`, `ProductRequest.Additional_Travel_Stock`, `ProductRequest.ESS_Replenishment`, `ProductRequest.Rep_to_Rep`, `Scan_Line__c.Audit_Reason`, `Scan_Line__c.Audit_Recon`, `Scan_Line__c.Audit_Scan`, `Scan_Line__c.Expiration_Disposition`.
**SAP codes (`PIM_SAP_Code__mdt`):** `AUDIT_ADJUSTMENT_CON_EXPIRATION_REMOVAL`, `AUDIT_ADJUSTMENT_TS_DEMO`, `AUDIT_ADJUSTMENT_TS_LOST`, `AUDIT_EXCHANGE`, `AUDIT_LOT_MOVEMENT`, `ESS_DEMO_Demo_In_Field`, `ESS_DEMO_Opened_Unused`, `ESS_ZTA_Complaint_Charge`, `ESS_ZTA_Complaint_No_Charge`, `ESS_ZTA_Evaluation`, `ESS_ZTA_Invoice`, `ESS_ZTB_Replenishment`, `ESS_ZTR_Complaint_Charge`, `ESS_ZTR_Complaint_No_Charge`, `ESS_ZTR_Evaluation`, `ESS_ZTR_Invoice`, `INV_EXPIRATION_DISPOSITION_Demo_In_Field`.

Custom metadata values are NOT copied here. Read them from `force-app/main/default/customMetadata/`. Some CMDT rows in the repo hold credentials: do not copy those to a new org; set new values there.


#### Address (13 fields in the pack)

| Field | Type | Values / target | Label |
|---|---|---|---|
| `Address_Number__c` | Text formula |  | Address Number |
| `C_O__c` | Text |  | C/O |
| `Full_Name__c` | Text |  | Full Name |
| `Is_default__c` | Checkbox |  | Is Default |
| `Phone_Number__c` | Text |  | Phone Number |
| `Primary_Rep__c` | Lookup | →User | Primary Rep |
| `Rejection_Reason__c` | Text |  | Rejection Reason |
| `SAP_Business_Partner__c` | Text |  | SAP Business Partner |
| `Ship_To_Name__c` | Text |  | Business Name |
| `Ship_To_Type__c` | Picklist | [Home, Hotel, PO Box, FedEx Office, Hospital, Ad-hoc] | Ship To Type |
| `Unit_or_Apt__c` | Text |  | Unit or Apt# |
| `User__c` | Lookup | →User | User |
| `Vetting_Status__c` | Picklist | [Requested, Vetted, Rejected] | Vetting Status |

#### Audit_Submitted__e (2 fields in the pack)

| Field | Type | Values / target | Label |
|---|---|---|---|
| `Kind__c` | Text |  | Kind |
| `Visit_Id__c` | Text |  | Visit Id |

#### ESS_Submitted__e (1 fields in the pack)

| Field | Type | Values / target | Label |
|---|---|---|---|
| `ESS_Id__c` | Text |  | ESS Id |

#### Location (18 fields in the pack)

| Field | Type | Values / target | Label |
|---|---|---|---|
| `Account__c` | Lookup | →Account | Account |
| `Area_Director__c` | Lookup | →User | Travel Stock Area Director |
| `Audit_Generation_Enabled__c` | Checkbox |  | Audit Generation Enabled |
| `Average_Discrepancy_Rate__c` | Percent |  | Average Discrepancy Rate |
| `Average_Qtrly_Discrepancy_Rate__c` | Percent |  | Average Qtrly Discrepancy Rate |
| `Consignment_Type__c` | Picklist | [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11] | Consignment Type |
| `Franchise__c` | Text |  | Franchise |
| `Has_Expired_Inventory__c` | Checkbox |  | Has Expired Inventory |
| `Is_Ineligible_For_Audits__c` | Checkbox |  | Is Ineligible For Audits |
| `Location_Domain__c` | Picklist | [1710, 3010, 1010, 1210, 1110, 2310, 6110, 2610] | Location Domain |
| `Location_ID__c` | Text |  | Location(Customer) ID |
| `Owner_Segment__c` | Text |  | Travel Stock Owner Segment |
| `Penumbra_Account_Number__c` | Text |  | Penumbra Account Number |
| `Plant__c` | Text |  | Plant |
| `Regional_Manager__c` | Lookup | →User | Travel Stock Regional Manager |
| `Scan_Rate_Quarterly__c` | Percent |  | Scan Rate Qtrly |
| `Scan_Rate__c` | Percent |  | Scan Rate |
| `Segment__c` | Text |  | Segment |

#### Non_Serialized_Product__c (11 fields in the pack)

| Field | Type | Values / target | Label |
|---|---|---|---|
| `Catalog__c` | Text |  | Catalog # |
| `Expiration_Date__c` | Date |  | Expiration Date |
| `External_Id__c` | Text |  | External Id |
| `Item_Number__c` | Text |  | Item Number (FG) |
| `Lot_Number__c` | Text |  | Lot Number |
| `Plant__c` | Text |  | Plant |
| `Product_Item__c` | Lookup | →ProductItem | Product Item |
| `Product__c` | Lookup | →Product2 | Product |
| `Quantity__c` | Number |  | Quantity |
| `Segment__c` | Text |  | Segment |
| `Sold_To__c` | Text |  | Sold To |

#### Order (10 fields in the pack)

| Field | Type | Values / target | Label |
|---|---|---|---|
| `Billing_Owner__c` | Lookup | →User | Billing Owner |
| `Billing_Status__c` | Picklist | [Not Applicable, Fully Billed, Partial Billed] | Billing Status |
| `External_Id__c` | Text |  | External Id |
| `IS_PO_Available__c` | Picklist | [YES, NO] | IS PO Available |
| `Invoice_Number__c` | Text |  | Invoice Number |
| `Lines_Needing_Approval__c` | Summary |  | Lines Needing Approval |
| `PIM_Lines_Awaiting_Approval__c` | Summary |  | PIM Lines Awaiting Approval |
| `Visit__c` | Lookup | →Visit | Visit |
| `ZTR_Number__c` | Text |  | ZTR Number |
| `has_new_address__c` | Summary |  | Count of lines with new address |

#### OrderItem (34 fields in the pack)

| Field | Type | Values / target | Label |
|---|---|---|---|
| `Catalog__c` | Text |  | Catalog |
| `Client_GUID__c` | Text |  | Client GUID |
| `Discard__c` | Checkbox |  | Discard |
| `Expiration_Date__c` | Date |  | Expiration Date |
| `External_Id__c` | Text |  | External Id |
| `FG__c` | Text |  | FG # old |
| `Has_Photo_Attached__c` | Checkbox |  | Has_Photo_Attached |
| `Inventory_Mismatch__c` | Checkbox |  | Inventory in SAP Location ? |
| `Is_Scanned__c` | Checkbox |  | Is Scanned |
| `Is_Unknown_Barcode__c` | Checkbox |  | Is Unknown Barcode |
| `Item_Number__c` | Text |  | FG # |
| `LineItem_Owner__c` | Lookup | →User | TS Owner |
| `Lot_Number__c` | Text |  | Lot Number |
| `Needs_Approval__c` | Checkbox |  | Needs Approval |
| `PIM_Approval_Comment__c` | LongTextArea |  | Approval Comment |
| `PIM_Approval_Status__c` | Picklist | [Not Required, Pending, Approved, Rejected] | PIM Approval Status |
| `PIM_ESS_Replenishment_Approval__c` | Lookup | →PIM_ESS_Replenishment_Approval__c | ESS Approval |
| `Plant__c` | Text |  | Plant |
| `Reason_For_Charge__c` | Picklist | [Opened/Unused - No Charge, Invoice at Best Price - Charge, Complaint – Charge, Complaint – No Charge, Demo In Field (Non-sterile use), Evaluation - No Charge] | Reason For Charge |
| `Replenish_Item__c` | Checkbox |  | Replenish Item? |
| `Replenishment_Address_Ref__c` | Lookup | →Address | Replenishment Address Ref |
| `Replenishment_Address__c` | Address |  | Replenishment Address |
| `SAP_Header_Text__c` | Text |  | SAP Header Text |
| `SAP_Movement_Reason__c` | Text |  | SAP Movement Reason |
| `SAP_Movement_Type__c` | Text |  | SAP Movement Type |
| `Scanned_Barcode_Number__c` | Text |  | Scanned Barcode Number |
| `Serial_Number__c` | Text |  | Serial Number |
| `Shipping_Methods__c` | Picklist | [F3, F1, FC, F5, F4, F7, F8, FB] | Shipping Methods |
| `TS_Location__c` | Lookup | →Location | TS Location |
| `TS_Location_number__c` | Text formula |  | TS Location Number |
| `Unrecognized_Inventory__c` | Checkbox |  | Not in TS Location |
| `Version_SKU_Product__c` | Lookup | →Product2 | Version SKU Product |
| `Version__c` | Text |  | Version |
| `has_new_address__c` | Checkbox |  | Has new address |

#### PIM_Audit_Escalation_Step__c (5 fields in the pack)

| Field | Type | Values / target | Label |
|---|---|---|---|
| `Active__c` | Checkbox |  | Active |
| `Channel__c` | Picklist | [Email and Bell] | Channel |
| `Interval_Days__c` | Number |  | Interval Days |
| `Recipients__c` | MultiselectPicklist | [Owner, RM, AD] | Recipients |
| `Reminder_Number__c` | Number |  | Reminder Number |

#### PIM_Audit_Exchange__c (10 fields in the pack)

| Field | Type | Values / target | Label |
|---|---|---|---|
| `Excluded_From_Posting__c` | Checkbox |  | Excluded From Posting |
| `Over_Line__c` | Lookup | →Scan_Line__c | Over Line |
| `Posting__c` | Lookup | →PIM_Integration_Log__c | Posting |
| `Quantity__c` | Number |  | Quantity |
| `SAP_Movement_Reason__c` | Text |  | SAP Movement Reason |
| `SAP_Movement_Type_In__c` | Text |  | SAP Movement Type (In) |
| `SAP_Movement_Type_Out__c` | Text |  | SAP Movement Type (Out) |
| `Short_Line__c` | Lookup | →Scan_Line__c | Short Line |
| `Status__c` | Picklist | [Proposed, Rejected, Released] | Status |
| `Visit__c` | MasterDetail | →Visit | Visit |

#### PIM_Audit_Generation_Criteria__c (3 fields in the pack)

| Field | Type | Values / target | Label |
|---|---|---|---|
| `Active__c` | Checkbox |  | Active |
| `Location_Type__c` | Picklist | [Consignment, Travel Stock] | Location Type |
| `Sales_Org__c` | Picklist | [1710, 3010, 1010, 1210, 1110, 2310, 6110, 2610] | Sales Org |

#### PIM_Audit_Lot_Movement__c (21 fields in the pack)

| Field | Type | Values / target | Label |
|---|---|---|---|
| `Action__c` | Picklist | [In, Out] | Action |
| `Batch_In__c` | Text |  | Batch In |
| `Batch_Out__c` | Text |  | Batch Out |
| `Excluded_From_Posting__c` | Checkbox |  | Excluded From Posting |
| `Expiration_Date_In__c` | Date |  | Expiration Date In |
| `Expiration_Date_Out__c` | Date |  | Expiration Date Out |
| `Freeze_Date__c` | DateTime |  | Freeze Date |
| `Frozen__c` | Checkbox |  | Frozen |
| `In_Line__c` | Lookup | →Scan_Line__c | In Line |
| `Keyed_By_Recon__c` | Checkbox |  | Keyed By Recon |
| `Location__c` | Lookup | →Location | Location |
| `Material_In__c` | Text |  | Material In |
| `Material_Out__c` | Text |  | Material Out |
| `Out_Line__c` | Lookup | →Scan_Line__c | Out Line |
| `Plant__c` | Text |  | Plant |
| `Posting__c` | Lookup | →PIM_Integration_Log__c | Posting |
| `Quantity__c` | Number |  | Quantity |
| `SAP_Movement_Reason__c` | Text |  | SAP Movement Reason |
| `SAP_Movement_Type_In__c` | Text |  | SAP Movement Type (In) |
| `SAP_Movement_Type_Out__c` | Text |  | SAP Movement Type (Out) |
| `Visit__c` | MasterDetail | →Visit | Visit |

#### PIM_Audit_Quarter__c (4 fields in the pack)

| Field | Type | Values / target | Label |
|---|---|---|---|
| `Generation_Run_At__c` | DateTime |  | Generation Run At |
| `Grace_Ends_At__c` | DateTime |  | Grace Ends At |
| `Quarter_End__c` | Date |  | Quarter End |
| `Quarter_Key__c` | Text |  | Quarter Key |

#### PIM_Audit_Reason_Code__c (12 fields in the pack)

| Field | Type | Values / target | Label |
|---|---|---|---|
| `Active__c` | Checkbox |  | Active |
| `Applies_To__c` | MultiselectPicklist | [Consignment, Travel Stock] | Applies To |
| `Code__c` | Text |  | Code |
| `Counts_As_Request_PO__c` | Checkbox |  | Counts As Request PO |
| `Direction__c` | Picklist | [Missing, Extra, Both] | Direction |
| `Follow_Up_Required__c` | Checkbox |  | Follow Up Required |
| `Follow_Up__c` | Picklist | [None, Text, Rep] | Follow Up |
| `Photo_Prompt__c` | Checkbox |  | Photo Prompt |
| `Posts_To_SAP__c` | Checkbox |  | Posts To SAP |
| `Prompt__c` | Text |  | Prompt |
| `Release_Mode__c` | Picklist | [Review, Auto] | Release Mode |
| `Sort_Order__c` | Number |  | Sort Order |

#### PIM_Audit_Reminder__c (4 fields in the pack)

| Field | Type | Values / target | Label |
|---|---|---|---|
| `Audit_Count__c` | Number |  | Audit Count |
| `Audits__c` | Html |  | Audits |
| `Recipient__c` | Lookup | →User | Recipient |
| `Setting_Key__c` | Text |  | Setting Key |

#### PIM_Audit_Share_Request__e (1 fields in the pack)

| Field | Type | Values / target | Label |
|---|---|---|---|
| `Visit_Id__c` | Text |  | Visit Id |

#### PIM_ERP_Transaction__c (25 fields in the pack)

| Field | Type | Values / target | Label |
|---|---|---|---|
| `Applied_As__c` | Picklist | [Source, Correction, Late Correction] | Applied As |
| `Applied_Visit__c` | Lookup | →Visit | Applied Visit |
| `Catalog__c` | Text |  | Catalog |
| `Document_Line__c` | Text |  | Document Line |
| `Document_Number__c` | Text |  | Sales Order (SAP) |
| `Document_Type__c` | Text |  | Document Type |
| `Entry_At__c` | DateTime |  | SAP Entry Time |
| `External_Id__c` | Text |  | External Id |
| `Is_Cancelled__c` | Checkbox |  | Cancelled in SAP |
| `Is_Reversal__c` | Checkbox |  | Reversal Flag (SAP) |
| `Location_ID__c` | Text |  | Location ID |
| `Location__c` | Lookup | →Location | Location |
| `Lot_Number__c` | Text |  | Lot Number |
| `Material_Doc_Year__c` | Text |  | Material Document Year |
| `Material_Document__c` | Text |  | Material Document |
| `Movement_Reason__c` | Text |  | Movement Reason |
| `Movement_Type__c` | Text |  | Movement Type |
| `Plant__c` | Text |  | Plant |
| `Posted_By__c` | Text |  | Posted By (SAP User) |
| `Posting_Date__c` | Date |  | Posting Date |
| `Qty_Applied__c` | Number |  | Qty Applied |
| `Quantity__c` | Number |  | Quantity |
| `Reference_Document__c` | Text |  | Reference Document |
| `Serial_Number__c` | Text |  | Serial Number |
| `Sold_To__c` | Text |  | Sold To |

#### PIM_ESS_Replenishment_Approval__c (13 fields in the pack)

| Field | Type | Values / target | Label |
|---|---|---|---|
| `PIM_Area_Director__c` | Lookup | →User | Area Director |
| `PIM_Customer__c` | Text formula |  | Customer |
| `PIM_Decision_Comments__c` | LongTextArea |  | Decision Comments |
| `PIM_Decision_Date__c` | DateTime |  | Decision Date |
| `PIM_ESS_Number__c` | Text formula |  | ESS Number |
| `PIM_ESS_Owner_Name__c` | Text formula |  | PIM ESS Owner Name |
| `PIM_Email_Summary__c` | Html |  | Email Summary |
| `PIM_Is_Mine__c` | Checkbox formula |  | Is Mine |
| `PIM_Org_URL__c` | Text |  | Org URL |
| `PIM_Status__c` | Picklist | [Pending, Approved, Rejected, Partially Approved, Recalled] | Status |
| `PIM_Submitted_By__c` | Lookup | →User | Submitted By |
| `PIM_Submitted_Date__c` | DateTime |  | Submitted Date |
| `PIM_Visit__c` | Lookup | →Visit | Visit |

#### PIM_Error_Log_Event__e (16 fields in the pack)

| Field | Type | Values / target | Label |
|---|---|---|---|
| `PIM_Category__c` | Text |  | PIM Category |
| `PIM_Class_Name__c` | Text |  | PIM Class Name |
| `PIM_Context_JSON__c` | LongTextArea |  | PIM Context JSON |
| `PIM_Correlation_Id__c` | Text |  | PIM Correlation Id |
| `PIM_Exception_Type__c` | Text |  | PIM Exception Type |
| `PIM_Line_Number__c` | Number |  | PIM Line Number |
| `PIM_Message__c` | LongTextArea |  | PIM Message |
| `PIM_Method_Name__c` | Text |  | PIM Method Name |
| `PIM_Object_API_Name__c` | Text |  | PIM Object API Name |
| `PIM_Occurred_On__c` | DateTime |  | PIM Occurred On |
| `PIM_Record_Id__c` | Text |  | PIM Record Id |
| `PIM_Running_User_Id__c` | Text |  | PIM Running User Id |
| `PIM_Severity__c` | Text |  | PIM Severity |
| `PIM_Stack_Trace__c` | LongTextArea |  | PIM Stack Trace |
| `PIM_Transaction_Id__c` | Text |  | PIM Transaction Id |
| `PIM_Trigger_Context__c` | Text |  | PIM Trigger Context |

#### PIM_Expiry_Notice__c (6 fields in the pack)

| Field | Type | Values / target | Label |
|---|---|---|---|
| `Consignment_Items__c` | Html |  | Consignment Items |
| `Consignment_Units__c` | Number |  | Consignment Units |
| `Recipient__c` | Lookup | →User | Recipient |
| `Setting_Key__c` | Text |  | Setting Key |
| `Travel_Stock_Items__c` | Html |  | Travel Stock Items |
| `Travel_Stock_Units__c` | Number |  | Travel Stock Units |

#### PIM_Integration_Log_Event__e (6 fields in the pack)

| Field | Type | Values / target | Label |
|---|---|---|---|
| `PIM_Business_Process_Name__c` | Text |  | PIM Business Process Name |
| `PIM_Data_Operation__c` | Text |  | PIM Data Operation |
| `PIM_Linked_Reference__c` | Text |  | PIM Linked Reference |
| `PIM_Object_Record_Id__c` | Text |  | PIM Object Record Id |
| `PIM_Object__c` | Text |  | PIM Object |
| `PIM_Status__c` | Text |  | PIM Status |

#### PIM_Integration_Log__c (12 fields in the pack)

| Field | Type | Values / target | Label |
|---|---|---|---|
| `Boomi_Execution_ID__c` | Text |  | Boomi Execution ID |
| `Business_Process_Name__c` | Picklist | [Billing, Replenishment, Split, ESSDemo, ESSOpenOrUnused, InventoryExpirationDisposition, NewRepAddress, AuditLotMovement, AuditExchange, AuditAdjustment, AuditERPPull, AuditERPPullNightly] | Business Process Module |
| `Data_Operation__c` | Picklist | [Insert, Update] | Data Operation |
| `Linked_Reference__c` | Text |  | Linked Reference |
| `Object_Record_Id__c` | Text |  | Object Record Id |
| `Object__c` | Text |  | Object |
| `PIM_Lines_Changed_While_Taken__c` | Checkbox |  | Lines Changed While Taken |
| `Retry__c` | Checkbox |  | Retry |
| `SAP_Document__c` | LongTextArea |  | SAP Document Details |
| `Sent_Date__c` | DateTime |  | Sent Date |
| `Status__c` | Picklist | [In Queue, Pulled from SF, Success, Failed, QA Test, In Progress] | Status |
| `View_SF_Record__c` | Text formula |  | View SF Record |

#### PIM_Location_Quarter_Metric__c (19 fields in the pack)

| Field | Type | Values / target | Label |
|---|---|---|---|
| `Area_Director__c` | Lookup | →User | Area Director |
| `Audits_Due__c` | Number |  | Audits Due |
| `Audits_Overdue__c` | Number |  | Audits Overdue |
| `Audits_Submitted__c` | Number |  | Audits Submitted |
| `Discrepancy_Rate__c` | Percent |  | Discrepancy Rate |
| `Expired_Units__c` | Number |  | Expired Units |
| `Fiscal_Quarter__c` | Text |  | Fiscal Quarter |
| `Frozen_Date__c` | Date |  | Frozen Date |
| `Is_Frozen__c` | Checkbox |  | Is Frozen |
| `Is_Reconciled__c` | Checkbox |  | Is Reconciled |
| `Is_Scanned__c` | Checkbox |  | Is Scanned |
| `Location_Quarter_Key__c` | Text |  | Location Quarter Key |
| `Location__c` | Lookup | →Location | Location |
| `Reconciled_Count__c` | Number formula |  | Reconciled Count |
| `Region__c` | Text |  | Region |
| `Regional_Manager__c` | Lookup | →User | Regional Manager |
| `Scanned_Count__c` | Number formula |  | Scanned Count |
| `Segment__c` | Text |  | Segment |
| `Stock_Type__c` | Picklist | [Consignment, Travel Stock] | Stock Type |

#### PIM_Log_Entry__c (17 fields in the pack)

| Field | Type | Values / target | Label |
|---|---|---|---|
| `Category__c` | Picklist | [BusinessValidation, Exception, Info, Integration, Performance] | Category |
| `Class_Name__c` | Text |  | Class Name |
| `Context_JSON__c` | LongTextArea |  | Context JSON |
| `Correlation_Id__c` | Text |  | Correlation Id |
| `Error_Message__c` | LongTextArea |  | Error Message |
| `Exception_Type__c` | Text |  | Exception Type |
| `Line_Number__c` | Number |  | Line Number |
| `Method_Name__c` | Text |  | Method Name |
| `Object_API_Name__c` | Text |  | Object API Name |
| `Occurred_On__c` | DateTime |  | Occurred On |
| `Record_Id__c` | Text |  | Record Id |
| `Running_User__c` | Lookup | →User | Running User |
| `Severity__c` | Picklist | [Debug, Error, Fatal, Info, Warn] | Severity |
| `Stack_Trace__c` | LongTextArea |  | Stack Trace |
| `Status__c` | Picklist | [Ignored, New, Open, Resolved] | Status |
| `Transaction_Id__c` | Text |  | Transaction Id |
| `Trigger_Context__c` | Picklist | [AfterDelete, AfterInsert, AfterUndelete, AfterUpdate, BeforeDelete, BeforeInsert, BeforeUpdate, None] | Trigger Context |

#### PIM_Notification_Setting__mdt (10 fields in the pack)

| Field | Type | Values / target | Label |
|---|---|---|---|
| `PIM_Active__c` | Checkbox |  | Active |
| `PIM_Email_Template__c` | Text |  | Email Template |
| `PIM_Expiring_Days__c` | Number |  | Expiring Days |
| `PIM_From_Address__c` | Text |  | From Address |
| `PIM_In_App_Template__c` | Text |  | In-App Template |
| `PIM_Notification_Type__c` | Text |  | Notification Type |
| `PIM_Remind_After_Hours__c` | Number |  | Remind After Hours |
| `PIM_Save_Email_Copy__c` | Checkbox |  | Save Email Copy |
| `PIM_Send_Email__c` | Checkbox |  | Send Email |
| `PIM_Send_In_App__c` | Checkbox |  | Send In-App |

#### PIM_Notification__e (4 fields in the pack)

| Field | Type | Values / target | Label |
|---|---|---|---|
| `PIM_Attachment_Ids__c` | LongTextArea |  | Attachment Ids |
| `PIM_Recipient_Ids__c` | LongTextArea |  | Recipient Ids |
| `PIM_Record_Id__c` | Text |  | Record Id |
| `PIM_Setting_Key__c` | Text |  | Setting Key |

#### PIM_Recon_Doc_Type__c (6 fields in the pack)

| Field | Type | Values / target | Label |
|---|---|---|---|
| `Active__c` | Checkbox |  | Active |
| `Applies_To__c` | MultiselectPicklist | [Consignment, Travel Stock] | Applies To |
| `Is_Reorder__c` | Checkbox |  | Is Reorder |
| `May_Explain__c` | Checkbox |  | May Explain |
| `Movement_Reason__c` | Text |  | Movement Reason |
| `Movement_Type__c` | Text |  | Movement Type |

#### PIM_Recon_Setting__mdt (14 fields in the pack)

| Field | Type | Values / target | Label |
|---|---|---|---|
| `Allow_Auto_Adjustment__c` | Checkbox |  | Allow Auto Adjustment |
| `Boomi_SAP_User__c` | Text |  | Boomi SAP User |
| `Category_Field__c` | Text |  | Category Field |
| `ERP_Pull_Request_Hour__c` | Number |  | ERP Pull Request Hour |
| `Exchange_Release__c` | Picklist | [Manual, Auto] | Exchange Release |
| `Generation_Day_Of_Quarter__c` | Number |  | Generation Day Of Quarter |
| `Grace_Days__c` | Number |  | Grace Days |
| `Lot_Movement_Release__c` | Picklist | [Manual, Auto] | Lot Movement Release |
| `Nightly_Deadline_Hour__c` | Number |  | Nightly Deadline Hour |
| `Report_Expiring_Days__c` | Number |  | Report Expiring Days |
| `Snapshot_Cutover__c` | DateTime |  | Snapshot Cutover |
| `Wait_For_ERP_Pull__c` | Checkbox |  | Wait For ERP Pull |
| `Window_Days_Back__c` | Number |  | Window Days Back |
| `Window_Right_Edge__c` | Picklist | [Scan, Today] | Window Right Edge |

#### PIM_SAP_Code__mdt (8 fields in the pack)

| Field | Type | Values / target | Label |
|---|---|---|---|
| `Header_Text__c` | Text |  | Header Text |
| `Movement_Reason__c` | Text |  | Movement Reason |
| `Movement_Type_In__c` | Text |  | Movement Type In |
| `Movement_Type_Out__c` | Text |  | Movement Type Out |
| `Order_Reason__c` | Text |  | Order Reason |
| `Rank__c` | Number |  | Rank |
| `Salesforce_Value__c` | Text |  | Salesforce Value |
| `Source__c` | Text |  | Source |

#### PIM_Swap_Rule__c (5 fields in the pack)

| Field | Type | Values / target | Label |
|---|---|---|---|
| `Active__c` | Checkbox |  | Active |
| `From_Category__c` | Text |  | From Category |
| `Key__c` | Text |  | Key |
| `Note__c` | Text |  | Note |
| `To_Category__c` | Text |  | To Category |

#### Product2 (15 fields in the pack)

| Field | Type | Values / target | Label |
|---|---|---|---|
| `Audit_Is_Kit__c` | Checkbox |  | Audit Is Kit |
| `Block_ESS_Auto_Replenishment__c` | Checkbox |  | Block ESS Auto-Replenishment |
| `Catalog__c` | Text |  | Catalog # |
| `Franchise__c` | Text |  | Franchise |
| `GTIN__c` | LongTextArea |  | GTIN |
| `Item_Number__c` | Text |  | Item Number |
| `Material_Status__c` | Text |  | Material Status |
| `Parent_Product__c` | Lookup | →Product2 | Parent Product |
| `Price_Hidden__c` | Checkbox |  | Price Hidden |
| `Pricing_Product_Type__c` | Picklist | [Standard, Discontinued, Pack] | Pricing Product Type |
| `Product_Hierarchy__c` | Text |  | Product Hierarchy |
| `Product_Line__c` | Text |  | Product Line |
| `Product_Segment__c` | Picklist | [Neuro, Real, Vascular, Both] | Product Segment |
| `Segment__c` | Text |  | Segment |
| `Version__c` | Text |  | Version |

#### ProductRequest (6 fields in the pack)

| Field | Type | Values / target | Label |
|---|---|---|---|
| `ESS_Visit__c` | Text formula |  | ESS Visit |
| `Order__c` | Lookup | →Order | Order |
| `SAP_Order_Reason__c` | Text |  | SAP Order Reason |
| `SAP_Reference_Number__c` | Text formula |  | SAP Reference Number |
| `SAP_Ship_To_Number__c` | Text |  | SAP Ship To Number |
| `ZTB_Order_Number__c` | Text |  | ZTB Order Number |

#### ProductRequestLineItem (3 fields in the pack)

| Field | Type | Values / target | Label |
|---|---|---|---|
| `Boomi_Identifier__c` | Text formula |  | Boomi Identifier |
| `Order_Product__c` | Lookup | →OrderItem | Order Product |
| `SAP_Item_Number__c` | Text |  | SAP Item Number |

#### Scan_Line__c (54 fields in the pack)

| Field | Type | Values / target | Label |
|---|---|---|---|
| `Accounted_For__c` | Number |  | Accounted For |
| `Adjustment_Qty__c` | Number |  | Adjustment Qty |
| `Barcode_Raw__c` | Text |  | Barcode Raw |
| `Capture_Method__c` | Picklist | [Camera, Scanner, Manual] | Capture Method |
| `Catalog__c` | Text |  | Catalog |
| `Category_Key__c` | Text |  | Category Key |
| `Client_GUID__c` | Text |  | Client GUID |
| `Counterparty_Location__c` | Lookup | →Location | Counterparty Location |
| `Days_Missing__c` | Number formula |  | Days Missing |
| `Delta__c` | Number |  | Delta |
| `Diff__c` | Number |  | Diff |
| `Disposition_Status__c` | Picklist | [Open, Closed] | Disposition Status |
| `Disposition__c` | Picklist | [Demo in field, Not located] | Disposition |
| `Excluded_From_Posting__c` | Checkbox |  | Excluded From Posting |
| `Expected_Quantity__c` | Number |  | Expected Quantity |
| `Expiration_Date__c` | Date |  | Expiration Date |
| `In_Transit_Qty__c` | Number |  | In Transit Qty |
| `Inventory_Record_Id__c` | Text |  | Inventory Record Id |
| `Is_Reason_Row__c` | Checkbox |  | Is Reason Row |
| `Is_Recon_Row__c` | Checkbox |  | Is Recon Row |
| `Is_Unknown_Barcode__c` | Checkbox |  | Is Unknown Barcode |
| `Item_Key__c` | Text |  | Item Key |
| `Item_Number__c` | Text |  | Item Number |
| `Last_Scanned_Date__c` | Date |  | Last Scanned Date |
| `Location__c` | Lookup | →Location | Location |
| `Lot_Number__c` | Text |  | Lot Number |
| `Manual_Accounted_For__c` | Number |  | Manual Accounted For |
| `Missing_Carried_Forward__c` | Checkbox |  | Missing Carried Forward |
| `Missing_Since__c` | Date |  | Missing Since |
| `Missing_Value__c` | Currency |  | Missing Value |
| `Moved_From__c` | Lookup | →Visit | Moved From |
| `No_Photo_Available__c` | Checkbox |  | No Photo Available |
| `Not_Expected__c` | Checkbox |  | Not Expected |
| `Over_Qty__c` | Number formula |  | Over Qty |
| `Plant__c` | Text |  | Plant |
| `Posting__c` | Lookup | →PIM_Integration_Log__c | Posting |
| `Product__c` | Lookup | →Product2 | Product |
| `Reason_Detail__c` | Text |  | Reason Detail |
| `Reason_Label__c` | Text formula |  | Reason |
| `Recon_Key__c` | Text |  | Recon Key |
| `Recon_Line__c` | Lookup | →Scan_Line__c | Recon Line |
| `Recon_Note__c` | Text |  | Recon Note |
| `Reconciliation_Status__c` | Picklist | [Captured, Auto-resolved, Under Review, Resolved, Written Off] | Reconciliation Status |
| `SAP_Header_Text__c` | Text |  | SAP Header Text |
| `SAP_Movement_Reason__c` | Text |  | SAP Movement Reason |
| `SAP_Movement_Type__c` | Text |  | SAP Movement Type |
| `Scan_Type__c` | Picklist | [Audit, Travel Stock Audit, Ad-hoc, Additional, Disposition] | Scan Type |
| `Scanned_Date__c` | Date |  | Scanned Date |
| `Scanned_Quantity__c` | Number |  | Scanned Quantity |
| `Send_To_SAP__c` | Checkbox |  | Send To SAP |
| `Serial_Number__c` | Text |  | Serial Number |
| `Sterile_Confirmed__c` | Checkbox |  | Sterile Confirmed |
| `Variance_Reason__c` | Text |  | Variance Reason |
| `Visit__c` | MasterDetail | →Visit | Visit |

#### SerializedProduct (4 fields in the pack)

| Field | Type | Values / target | Label |
|---|---|---|---|
| `External_Id__c` | Text |  | External Id |
| `Lot_Number__c` | Text |  | Lot Number |
| `Plant__c` | Text |  | Plant |
| `Segment__c` | Text |  | Segment |

#### Shipment (3 fields in the pack)

| Field | Type | Values / target | Label |
|---|---|---|---|
| `Delivery_Date__c` | Date |  | Delivery Date |
| `Product_Request__c` | Lookup | →ProductRequest | Product Request |
| `Ship_Date__c` | Date |  | Ship Date |

#### User (1 fields in the pack)

| Field | Type | Values / target | Label |
|---|---|---|---|
| `LFC_FIM_User__c` | Checkbox |  | LFC FIM User |

#### Visit (81 fields in the pack)

| Field | Type | Values / target | Label |
|---|---|---|---|
| `Account_Name__c` | Text formula |  | Account Name |
| `Additional_Scan_Reason__c` | Text |  | Additional Scan Reason |
| `Audit_Close_Date__c` | Date |  | Audit Quarter Close Date |
| `Audit_Discard_Reason__c` | Picklist | [Duplicate lines, Rescan Requested, Missing Scan Lines, Scanned Wrong Location, Audit Generated in Error, Other Issue] | Audit Discard Reason |
| `Audit_Discrepancy_Rate__c` | Percent |  | Audit Discrepancy Rate |
| `Audit_Due_Date__c` | Date |  | Audit Due Date |
| `Audit_Execution_Status__c` | Text formula |  | Audit Execution Status |
| `Audit_Quarter_Record__c` | Lookup | →PIM_Audit_Quarter__c | Audit Quarter Record |
| `Audit_Quarter__c` | Text |  | Audit Quarter |
| `Audit_Scan_Date__c` | Summary |  | Audit Scan Date |
| `Audit_Status__c` | Picklist | [New, In Progress, Submitted, Analysis In Progress, Action Required, Awaiting Customer Action, Audit Completed, No Scan Submitted, Discarded, Awaiting Customer Reorder] | Audit Status |
| `CFSO__c` | Lookup | →User | FSO Billing Owner |
| `Case_Detail_Note__c` | LongTextArea |  | Case Detail Notes |
| `Category_Hold_Cleared__c` | Checkbox |  | Category Hold Cleared |
| `Complaint_Case_ID__c` | Text |  | Case ID |
| `Created_By_Back_Office__c` | Checkbox |  | Created By Back Office |
| `Delegated_From__c` | Lookup | →User | Delegated From |
| `Discard_Reason__c` | Picklist | [Duplicate ESS, Mobile Discard, Rep Error] | Discard Reason |
| `Disposition_Status__c` | Picklist | [Open, Closed] | Disposition Status |
| `Domain__c` | Text |  | Sales Org |
| `ESS_Attention__c` | Text formula |  | ESS Attention |
| `ESS_Signature_Image__c` | LongTextArea |  | ESS Signature Image |
| `ESS_Signer_Name__c` | Text |  | ESS Signer Name |
| `ESS_Signer_Title__c` | Text |  | ESS Signer Title |
| `ESS_Status__c` | Picklist | [New, Incomplete, Submitted, PO Pending, PO Discrepancy, PO Processed, ESS Closed, Discard, Inventory Discrepancy, Need Rep Response, Pending Approval, Pending Complaint Submission, Pending Customer Setup] | ESS Status |
| `ESS_Submitted_At__c` | DateTime |  | ESS Submitted At |
| `Expected_Frozen_At__c` | DateTime |  | Expected Frozen At |
| `Explanations_Finished_At__c` | DateTime |  | Explanations Finished At |
| `Explanations_Submitted_Date__c` | Date |  | Explanations Submitted Date |
| `FG_Missing_Cleared__c` | Checkbox |  | FG Missing Cleared |
| `FSO_Review_Owner__c` | Lookup | →User | FSO Review Owner |
| `FSO_Team__c` | Text |  | FSO Team |
| `First_Scanned_At__c` | DateTime |  | First Scanned At |
| `Has_Been_Split__c` | Checkbox |  | Has Been Split |
| `Has_Complaint_Pending__c` | Checkbox |  | Pending Complaint |
| `Has_Inventory_Discrepancy__c` | Checkbox |  | Inventory Discrepancy |
| `Has_New_Hospital__c` | Checkbox |  | New Customer Setup |
| `Has_Pending_Address_Review__c` | Checkbox |  | Pending Review |
| `Hospital_Address__c` | Address |  | Hospital Address |
| `Hospital_Name__c` | Text |  | Hospital Name |
| `Is_My_ESS_Visit__c` | Text formula |  | Is_My_Visit |
| `Is_Replaced__c` | Checkbox |  | Is Replaced |
| `Last_Reminder_Date__c` | Date |  | Last Reminder Date |
| `Last_Scanned_At__c` | DateTime |  | Last Scanned At |
| `Late_Submit_Cleared__c` | Checkbox |  | Late Submit Cleared |
| `MRN_Number__c` | Text |  | MRN Number |
| `Missing_Units__c` | Number |  | Missing Units |
| `Needs_ERP_Pull__c` | Checkbox formula |  | Needs ERP Pull |
| `Original_Owner__c` | Lookup | →User | Original Owner |
| `Over_Qty__c` | Summary |  | Over Qty |
| `PIM_Complaint_ZTR_By_Hand__c` | Checkbox |  | Complaint ZTR by Hand |
| `PIM_Hospital__c` | Text formula |  | PIM Hospital |
| `PIM_Owner_Name__c` | Text formula |  | PIM Owner Name |
| `PIM_Plant_Stamped__c` | Checkbox |  | Plant Stamped |
| `PIM_SAP_Order_Reason_ZTA__c` | Text |  | SAP Order Reason (ZTA) |
| `PIM_SAP_ZTR_Numbers__c` | Text |  | PIM SAP ZTR Numbers |
| `PIM_Serialized_Post_By_Hand__c` | Checkbox |  | Serialized lines: post in SAP by hand |
| `Patient_Date_of_Birth__c` | Date |  | Patient Date of Birth |
| `Patient_Information__c` | Text |  | Patient Information |
| `Patient_Name__c` | Text |  | Patient Name |
| `Recon_Balanced__c` | Checkbox |  | Recon Balanced |
| `Recon_Last_Attempt__c` | DateTime |  | Recon Last Attempt |
| `Recon_Last_Run__c` | DateTime |  | Recon Last Run |
| `Recon_Review_Reason__c` | Text |  | Recon Review Reason |
| `Reminder_Count__c` | Number |  | Reminder Count |
| `Replaces_Audit__c` | Lookup | →Visit | Replaces Audit |
| `SAP_Cancel_Checked__c` | Number |  | SAP Cancel Checked |
| `SAP_Order_Reason__c` | Text |  | SAP Order Reason (ZTR) |
| `SAP_Reference_Number__c` | Text formula |  | SAP Reference Number |
| `Scan_Cap_Reminded_For__c` | DateTime |  | Scan Cap Reminded For |
| `Scan_Clear_Warned_At__c` | DateTime |  | Scan Clear Warned At |
| `Split_By__c` | Lookup | →User | Split By |
| `Split_Date__c` | DateTime |  | Split Date |
| `Started_Offline__c` | Checkbox |  | Started Offline |
| `Started_Online__c` | Checkbox |  | Started Online |
| `Status__c` | Picklist | [Incomplete, New, Request Initiated, Inventory Received, Action Required, Transfer Approved, Complete, Rejected, Submitted, Pending Complaint Submission, Inventory Discrepancy, Pending Customer Setup, Pending Approval, Need Rep Response, Inventory transfer completed, PO Pending Order Created, PO Pending, PO Discrepancy, Replenishment Pending, Bill Only PO Submitted/Received, Bill Only PO processed, SS/WO closed, PO Processed, ESS Closed, Discrepant, PO Processed &amp;amp; IM Closed, Discard, Inventory Transferred, PO Received, Replenishment Completed] | Status |
| `Submitted_After_Close__c` | Checkbox |  | Submitted After Close |
| `Submitted_In_Offline_Mode__c` | Checkbox |  | Submitted In Offline Mode |
| `Type__c` | Text formula |  | Type |
| `Visit_Date__c` | Date |  | Visit Date |
| `Visit_Submitted_Date__c` | Date |  | Visit Submitted Date |


---

## 21. Rebuild this file

Scripts: `PenumbraEssPackage/rebuild_guide/` (`extract.py`, `deps.py`, `build_md.py`, `guide_text.md` = the hand-written part).
1. Put the newest release manifests (`git show origin/release/pen-qa:manifest/releases/<id>/<file>`) in a work folder `<dir>`.
2. `git archive origin/release/pen-qa force-app | tar -x -C <dir>/tree`.
3. Copy `guide_text.md` to `<dir>`, edit it if the workflows changed.
4. `python extract.py <dir>` → `inv.json`; `python deps.py <dir>` → dependency list; `python build_md.py <dir> FIM_REBUILD_GUIDE.md`.