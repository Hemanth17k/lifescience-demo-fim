# Penumbra FIM (ESS + Audit) — Recreation Guide for the `Demo` org

| | |
|---|---|
| **Source** | `C:\Users\HemanthKoti\OneDrive - Accellor\Desktop\Penumbra\PenumbraEssPackage\force-app` (SFDX project `PenumbraEssPackage`, API 67.0, no namespace) |
| **Target** | Org alias `Demo` (`https://ac1796120291278.my.salesforce.com`, API 68.0), local project `C:\Users\HemanthKoti\Documents\LifeScience Demo` |
| **Generated** | 2026-12-10, from the source code (code is the source of truth; runbooks and specs were used only for context) |
| **Org checks** | Read-only queries, a settings retrieve, and one **check-only** deploy (`--dry-run`) against `Demo`. Nothing was saved to the org |

## How to read this document

- **Scope.** "Recreate" here means: deploy the existing Penumbra source into `Demo`, fill the dependency gaps, and apply the configuration a deploy doesn't carry. This file is both the **functional spec** (what each workflow does) and the **gap runbook** (what's missing and how to fix it). API names, picklist values and messages are kept **verbatim**. Some values use an en-dash (U+2013, `Complaint – Charge`) or an em-dash (U+2014, `Inventory fixed — release`); copy them, don't retype them.
- **Tags.** `UNVERIFIED` means the code didn't prove it. `[EXTERNAL]` means the behaviour belongs to Boomi/SAP, not Salesforce. `(inferred)` on a field type means it was deduced from how the code uses it.
- **Out of scope.** Everything outside `force-app`: `PenumbraReports/` (reports and dashboards), the spreadsheets, Boomi processes, SAP.
- **Order.** Part 1 (prerequisites and gaps) and Part 7 (deploy plan) are the action list. Parts 2–6 describe how the system behaves. Parts 8–10 are generated reference tables.

## Contents

1. Prerequisites & dependency gap register (what `Demo` is missing)
2. Rep ESS flow (online & offline)
3. ESS post-submit: status, holds, approvals, release, split, discard
4. Back office ESS workflows & record pages
5. Inventory audit & reconciliation
6. Platform services: sharing, logging, notifications, trigger switches, integration
7. Deploy plan for `Demo` + post-deploy configuration + smoke test
8. Reference: data model (every object, field, picklist value, validation rule)
9. Reference: security model (permission set groups, permission sets, custom permissions, groups, queues, sharing rules)
10. Reference: automation & UI (triggers, flows, quick actions, pages, LWCs, Apex classes, labels, email templates)
11. Appendix: coverage check

## What the system is (one-page architecture)

**Business.** Penumbra field reps (Territory Managers) carry consigned medical-device stock ("travel stock") in a `Location`. When product is used in a hospital case, the rep records it on an **ESS — Electronic Sticker Sheet**: they scan the GS1 barcodes, choose replenishment, capture a hospital signature, and submit. Back office (FSO teams East/Central/West) takes it from there: billing, PO follow-up, corrections. SAP (through Boomi) bills the hospital and ships the replacement stock. A second module, **Audit / Reconciliation**, has reps count the stock at a Location against what's expected, and posts the differences to SAP as stock movements.

**Platform.** Built on Industries **Visit** + Field Service inventory objects (`Location`, `ProductItem`, `SerializedProduct`, `ProductRequest`, `ProductTransfer`, `Shipment`, `Address`), standard `Order`/`OrderItem`, and a few custom objects. It runs in the Salesforce mobile app **online and offline** (briefcase priming + LWC offline drafts).

```mermaid
flowchart LR
  subgraph Rep["Rep (mobile, online/offline)"]
    C[Create ESS<br/>Visit + WorkType 'Electronic Sticker Sheet'] --> H[ESS Hub<br/>Info · Add Products · Replenish · Review]
    H -->|scan GS1 / pick| L[OrderItem lines<br/>1 unit = 1 line]
    H -->|sign + submit| S["Visit.ESS_Status__c = 'Submitted'"]
  end
  C -. flow PIM_ESS_Order_Creation_on_Visit_record .-> O[Order RT ESS, Draft]
  S --> LOCK[PIM_ESSLock<br/>rep edits blocked]
  S --> APR[Approval flow<br/>replenishment lines needing approval<br/>→ Area Director / Canada RM / fallback queue]
  S --> EV((ESS_Submitted__e))
  EV --> SH[PIM_ESSSubmitHandler<br/>team stamp · hold flags · Billing row ·<br/>replenishment ProductRequests · ESSDemo row]
  EV --> PDF[ESS Summary PDF flow]
  SH --> IL[(PIM_Integration_Log__c<br/>status 'In Queue')]
  IL -->|"[EXTERNAL] Boomi pulls"| SAP[(SAP)]
  SH --> BO[Back office<br/>team list views · release · split · discard · PO statuses]
  subgraph Audit["Audit / Recon (partly outside package)"]
    A1[Audit Hub] --> A2[Scan] --> A3[Discrepancy & expiry review] --> A4[Submit*]
    A2 --> SL[(Scan_Line__c)]
  end
```

**Component counts (source).** 23 object folders (5 custom objects, 4 platform events, 1 custom metadata type, 13 standard objects extended), 256 custom field definitions, 99 LWCs, 4 Aura, 77 Apex classes + 56 tests, 17 triggers, 14 flows, 21 permission sets, 12 permission set groups (personas: `PIM_TM` rep, `PIM_ATM`, `PIM_RM`, `PIM_AD` Area Director, `PIM_FSO`, `PIM_BackOffice`, `PIM_BOAdmin`, `PIM_Clinical`, `PIM_Recon`, `PIM_ReconAdmin`, `PIM_SalesOps`, `PIM_ITAdminBSA`), 15 quick actions, 14 Lightning pages, 1 briefcase, 1 External Client App (Boomi).

**Things to know before you start**

1. **The package doesn't deploy as-is.** A check-only deploy to `Demo` gave 662 errors out of 2,712 components. The package uses the `PEN_*` pricing engine, the audit server classes, audit objects, `Trigger_Configuration__mdt` and about 30 Penumbra fields, none of which it ships (Part 1).
2. **Kill switches fail closed.** Every `PIM_*` trigger checks a `Trigger_Configuration__mdt` record. With no record, the lock, sharing and recall silently do nothing.
3. **No notification settings ship.** No `PIM_Notification_Setting__mdt` records exist anywhere, so notifications stay silent until you create the 12 `N_ESS_*`/`N_APR_*` records.
4. **The audit module is front-end only in this package.** Its server classes, shared JS library `pim_audLibModel`, objects and most Visit audit fields must come from the Penumbra build org.
5. **Some behaviour can't be proven from code.** About 110 statements are tagged `UNVERIFIED`. The largest are: who sets the PO statuses (`PO Pending` … `ESS Closed`), why `VisitType` won't resolve in `Demo`, and anything Boomi/SAP does.
6. **SAP/Boomi is pull-only.** Salesforce writes `PIM_Integration_Log__c` rows at `In Queue`, and Boomi picks them up. In `Demo` those rows simply stay `In Queue`, which is fine for a demo (you can set them to `Success` by hand).


---

## Part 1 — Dependency Gap Register — what the `Demo` org is missing

**How this was measured (2026-12-10):** check-only deploy of the whole Penumbra `force-app` to org alias `Demo` (`sf project deploy start --dry-run --source-dir force-app --target-org Demo --test-level NoTestRun`). Nothing was saved to the org. Result: **2,712 components, 2,050 validated, 662 errors.** Almost all errors trace to one cause: **the Penumbra package is not self-contained.** It was cut from a build org that also held Penumbra's legacy metadata, including the `PEN_*` pricing engine, Penumbra fields on Account/Product2/User/Contact, audit objects and `Trigger_Configuration__mdt`. The package uses that metadata but doesn't ship it.

The local retrieves `team-metadata-out/source` and `retrieve-16-10` were also searched. They contain only a few of these items, marked **LOCAL** below. Everything else must be either **(R) retrieved from the Penumbra build org**, if you have access, or **(S) stubbed** in `Demo`, meaning you build a minimal version yourself.

> **This list is a lower bound.** A first deploy pass hides errors behind the ones it reports (for example, the list views use three roles but only `CFSO` was reported). The list below also folds in what each workflow part found by reading code. **Re-run the check-only deploy after the root fixes** and expect a shorter, different list.

> Cascade warning: one missing field fails a class, and then every class, trigger and flow that calls that class fails too. That's why the 662 errors include core classes like `PIM_ESSLock`, `PIM_ESSSubmitHandler` and all the trigger handlers. Fix the root items in sections 1–6 and most of the remaining errors go away.

### 0. Platform state of `Demo` (measured)

| Check | Demo value | Needed | Status |
|---|---|---|---|
| Industries `enableVisitInventoryEnabled` | true | true | ✅ |
| Industries `enableMedicalDeviceEnabled` | true | true | ✅ |
| Mobile `enableS1OfflinePref` | true | true | ✅ |
| Objects Visit, Visitor, ProductItem, ProductRequest(+LineItem), ProductTransfer, Shipment, SerializedProduct, Location, Address, ApprovalWorkItem, AccountTeamMember | all present | present | ✅ |
| `Visit.ParentVisitId` (Split depends on it) | present | present | ✅ |
| `Visit.VisitTypeId` → WorkType (relationship `VisitType`) | `VisitTypeId` **is present** and the API reports relationship `VisitType`, but formulas and flows can't traverse it here. **Confirmed by isolated check-only deploys:** `CustomField:Visit.SAP_Reference_Number__c` alone fails with "Field VisitType does not exist. Check spelling.", and `Flow:PIM_ESS_Order_Creation_on_Visit_record` alone fails with "The formula expression is invalid: Field VisitType does not exist." The same reference is in `Visit_Record_Page` and `Visit_Record_Page6` | The ESS/Audit split (`IF(VisitType.Name = 'Electronic Sticker Sheet', 'Pen_ESS-'+Name, 'Pen_Audit-'+Name)`) and **Order creation for every ESS** | ❌ **Blocks smoke test step 1.** Root cause UNVERIFIED (org feature/entitlement). Workaround: in the flow, Get Records the WorkType by Name and compare `$Record.VisitTypeId` to its Id; in the formula and page filters, compare `VisitTypeId` or a text field stamped by a before-save flow |
| WorkType `Electronic Sticker Sheet` (= `Label.ESS_Travel_Stock_Case`) | **absent** (Demo has only unrelated WorkTypes) | Every ESS Visit has `VisitTypeId` = this WorkType; the Order-creation flow and the hubs key on it | ❌ create the WorkType record (and the audit visit type the audit hubs use, if you recreate the audit) |
| Price book with `PEN_Sales_Pricing__c = true` | none (the field itself is missing) | The Order-creation flow picks the first active price book with this flag | ❌ create the field, flag one active price book, and add PricebookEntries in each currency for the demo products |
| Order record type `ESS` | not in Demo (only `SDO_Order_*`) | Ships in the package, but fails on the picklist value `Cancelled` (§4) | fixes itself once `Order.Status` has `Cancelled` |
| Visit record types | **none** | runbook A4 expects Visit record types | ⚠️ the package ships none for Visit; check whether flows/LWCs filter on one |
| Permission set licences | Industries Visit 80 (20 used); Mobile Offline App Plus 10 (4 used); Field Service Mobile 65 | per rep | ✅ for a demo |
| Briefcases | 4 active from other demos (`Cycle_Count`, `RSD_Region_Inventory`, `Territory_Inventory`, `ERPO`) | runbook D1: exactly one active, the ESS one | ⚠️ deactivate or unassign them for ESS test users |
| Existing Visit customisation | ~150 custom fields from another (spine-surgery) demo | — | ⚠️ the Penumbra `Visit` fields don't clash by name, but see relationship clash in §6 |
| Data | 3 Visits, 642 ProductItems, 94 Locations | — | Seed data needed (see smoke test) |

### 1. Missing custom metadata, settings and objects (root causes)

| Item | Kind | Referenced by | LOCAL? | Remediation |
|---|---|---|---|---|
| `Trigger_Configuration__mdt` | CMDT type **+ records** | `PIM_TriggerSwitch`, `PIM_ESSLock`, every `PIM_*` trigger handler, `PIM_Base_Access` | no | **S**: create the type with `Active__c` (Checkbox) and one record per switch name (list in Platform Services § switches), all Active. **Fail-closed: with no record, the trigger does nothing and raises no error.** |
| `FIM_Penumbra_Office_Address__mdt` | CMDT | `PIM_ESS_ReportController` (ESS PDF header) | no | R or S (address fields used by the report) |
| `Penumbra_Settings__c` | Custom setting | `PIM_EssTestData` → many tests | no | R or S |
| `PEN_Pricing_Automation_Settings__c` | Custom setting | `PIM_EssPricing*` tests | no | R or S |
| `FIM_Error_Log__c` | Custom object | `PIM_CustomNotificationSenderTest`, `PIM_VisitTriggerHandlerTest` | no | R or S |
| `Inventory_at_Location__c` | Custom object | `PIM_ManualLotEntryController`, LWC `pim_ScanLineItem` (legacy WorkOrder flow) | no | Legacy. Exclude `pim_ScanLineItem`, `pim_manualLotEntry` and `PIM_ManualLotEntryController(+Test)` if you don't need them |
| `Inventory_Movement__c` | Custom object (legacy) | `PIM_ESSSubmitHandler` (filters it out of `ESS_Submitted__e`) and others | no | The ESS flow doesn't need it. S a minimal object, or strip the references |
| `Lot_Movement__c` | Custom object | `PIM_Recon_Edit/LineDelete/Read/ViewAll` | no | R/S, or drop those object permissions |
| `Customer_Key_Tracker__c`, `Customer_Price__c` | Custom objects | `PIM_Build_Access`, `Test_Data_Prism` | no | Drop those permission entries (build/test only) |
| `PIM_Audit_Reason_Code__c`, `PIM_Audit_Exchange__c`, `PIM_Audit_Lot_Movement__c`, `PIM_ERP_Transaction__c`, `PIM_Location_Quarter_Metric__c`, `PIM_Recon_Doc_Type__c`, `PIM_Swap_Rule__c` | Audit custom objects | Layouts and sharing rules in the package; `PIM_AuditOfflinePrimeController` | no | **R**. These objects are the audit back end; without them the audit workflow can't run |
| `Audit_Submitted__e` | Platform event | `PIM_Base_Access`, `PIM_API_Integration_Permissions` | no | R (audit), or drop the permission entries |
| `Contract_Discrepancy_Generated__e`, `Developer_Portal__e`, `Work_Order_Scan_Processed__e`, `ear__*`, `et4ae5__*` events | Other orgs' events / managed-package events | `PIM_API_Integration_Permissions` | no | Drop from that permission set |

### 2. Missing Apex the package calls (not in any local folder)

| Class / type | Used by | Remediation |
|---|---|---|
| `PEN_BestPriceController` (+ `ContractPriceDTO`), `PEN_ViewBestPriceController`, `PEN_ConsolidatedGroupTierViewController`, `PEN_GroupTierWrapper`, `ProductWrapper`, `PEN_TestDataFactory` | `PIM_EssPricingService`, `PIM_testPricingViewController`, tests | **R**. This is Penumbra's legacy contract pricing engine. Or **S**: change `PIM_EssPricingService` to price from `PricebookEntry` only |
| `PIM_OfflineBestPriceWrapper` (`PriceRow`, `Result`), `PIM_OfflineBestPriceHelper` | Offline pricing (`PIM_EssPricing*`) | R |
| `PIM_AuditExpectedSelector` (`ExpectedRow`), `PIM_AuditLines`, `PIM_AuditNotifier`, `PIM_AuditSubmitService`, `PIM_AuditLocationRoles` (`Roles`), `PIM_AuditTestData` | `PIM_AuditOfflinePrimeController`, `PIM_AuditDelegateService`, tests | **R**. The audit server layer is outside this package |
| LWC `pim_audReconWorkbench` | `Visit_Record_Page3` | R |
| LWC `pim_audLibModel` | Imported by 9 audit LWCs; not found anywhere under the Penumbra folder | **R**. Without it, none of the audit screens compile |
| Audit classes `PIM_AuditWorkbenchController`, `PIM_AuditReleaseController`, `PIM_AuditReportPdfController`, `PIM_AuditRegenerateReport`, `PIM_AuditExplainService`, `PIM_ScanLineTypes`; VF page `PIM_AuditReportPdf`; Visit fields `Recon_Balanced__c`, `Recon_Last_Run__c`, `Explanations_Submitted_Date__c`, `Explanations_Finished_At__c`, `Last_Scanned_At__c`, `Submitted_After_Close__c`, `Lot_Movement_Release__c`, `Exchange_Release__c`, `Wait_For_ERP_Pull__c`; `Scan_Line__c.Direction__c` / `Follow_Up__c` | Permission sets, audit LWCs | R (audit only) |
| Quick action `Visit.PIM_Audit_Regenerate_Report`, recon release classes, `Scan_Line__c` record types (4), `Scan_Line__c.Posting__c` / `Plant__c`, `Location.Location_ID__c`, `Visit.Recon_*` / `Original_Owner__c` | Audit screens / pages | R |
| LWC `pimEssSplit` | Quick action `Visit.Split_ESS` | R. The Split UI isn't in the package; `PIM_ESS_SplitController` is |
| Quick action `PIM_Integration_Log__c.Retry_Sync_to_SAP` | `PIM_Integration_Log_Record_Page` | R/S, or remove it from the page |
| VF page `PIM_ESS_SummaryReport` | Fails only because `PIM_ESS_ReportController` fails to compile (cascade) | fixes itself |

### 3. Missing fields on standard objects (stub these with the types shown)

The types come from local retrieves (**LOCAL**) where available. Otherwise they're inferred from how the code uses the field: **(inferred)**, so check against the Penumbra org.

| Field | Type | Used for |
|---|---|---|
| `Account.Account_Number__c` | Text (inferred) | Account display / SAP sold-to |
| `Account.Penumbra_Account_Number__c` | Text (inferred) | Back-office create, ESS report, My Inventory, split |
| `Account.Customer_Identifier__c` | Text (inferred) | Tests / sharing |
| `Account.Field_Inventory_Type__c` | Picklist (inferred) | Sharing rules / account typing in tests |
| `Account.Types__c` | Multi-select picklist (inferred) | Hospital filter in `PIM_ESSVisitService`, `PIM_EssCreateOnlineController`, `PIM_InventorySharingSelector` |
| `Account.Primary_Embo_TM__c`, `Primary_Neuro_TM__c`, `Primary_Vasc_TM__c` | Lookup(User) (inferred) | Segment territory managers (sharing / approval routing) |
| `AccountTeamMember.Primary__c` | Checkbox (inferred) | Account team primary flag |
| `Contact.FSO_Team__c` | Picklist `East`/`Central`/`West` (inferred from runbook E6) | Submit handler stamps `Visit.FSO_Team__c` from the rep's Field Inventory contact |
| `Contact.Field_Inventory_User__c` | Lookup(User) (inferred) | Links rep User → Field Inventory Contact |
| `OrderItem.PIM_Approval_Comment__c` | Long text (inferred) | Approval post-decision |
| `Pricebook2.PEN_Sales_Pricing__c` | Checkbox (inferred) | Selects the sales price book |
| `PricebookEntry.Country__c` | Text/Picklist (inferred) | US vs CA pricing |
| `Product2.PEN_Catalog_Number__c` | Text (inferred) | **Catalog number: the main product key across ESS and audit** |
| `Product2.GTIN__c` | Text (inferred) | **Barcode → product match** (`PIM_EssGtin`, `PIM_EssAddProductsController`); without it, scanning finds nothing |
| `Product2.Product_Segment__c` | Picklist (LOCAL team-metadata-out) | Segment filter (catalogue, inventory) |
| `Product2.Pricing_Product_Type__c` | Picklist/Text (inferred) | Pricing |
| `Product2.SAP_Material_Code__c` | Text (inferred) | Version SKU page |
| `Product2.Added_On__c` | Date (LOCAL) | Permission set only |
| `Product2.Material_Status__c` | Text (LOCAL) | Compact layout |
| `User.Segment__c` | Picklist (LOCAL) | **Rep segment drives catalogue/offline scope** (`PIM_EssOfflineSegmentService`) |
| `User.Penumbra_Sales_Rep_ID__c` | Text (inferred) | SAP rep id |
| `Visit.Type__c` | Text (LOCAL) | Distinguishes ESS vs Audit visits in hubs and list views |
| `Visit.Audit_Status__c`, `Visit.Audit_Due_Date__c`, `Visit.Audit_Close_Date__c`, `Visit.Additional_Scan_Reason__c`, `Visit.Delegated_From__c` | Picklist / Date / Date / Picklist / Lookup(User) (inferred) | Audit hubs, delegation |
| `Location.Area_Director__c` | Lookup(User) (LOCAL) | Inventory permission sets, approvals |
| `Location.Location_Domain__c` | Picklist (LOCAL) | Location layout and page |
| `Location.Segment__c`, `SerializedProduct.Segment__c` | Text (LOCAL) | Pages / segment batch |
| `Order.Account_Domain__c` | Picklist (LOCAL) | Order permission sets |
| `Order.ZTR_Number__c` | Text (LOCAL) | `ESS_Order_Page` |
| `OrderItem.TS_Location_number__c` | Text (inferred) | Compact layout `OrderItem.ESS_Line` |
| `PIM_ESS_Replenishment_Approval__c` formula references `PIM_Owner_Name__c` | — | The formula field `PIM_ESS_Owner_Name__c` refers to a field not in the package; R, or fix the formula |

### 4. Missing picklist values on standard fields

| Field | Value needed | Referenced by |
|---|---|---|
| `ProductRequest.ShipmentType` | `F1` | Record types `ProductRequest.Additional_Travel_Stock`, `ESS_Replenishment`, `Rep_to_Rep` |
| `Product2.Family` | `REAL System Kit` | Record type `Product2.Version_SKU` |
| `Order.Status` | `Cancelled` | Record type `Order.ESS` |
| `Address.AddressType` | `New Home` | `PIM_BackOfficeEssCreateController.DEFAULT_ADDRESS_TYPE` (back-office replenishment default address) |

### 5. Missing roles, groups, tabs, static resources, permission sets

| Item | Referenced by | Remediation |
|---|---|---|
| Roles `CFSO`, `CS_Representative`, `CS_Supervisor` | Visit list views `ESS_*_Unclaimed_*`, `ESS_No_Team_Unclaimed` (shared to these roles) | Create the roles, or edit the list views' sharing |
| Account record type `Field_Inventory_Customers` | `PIM_BackOfficeEssCreateController.HOSPITAL_RECORD_TYPE` (hospital picker) | Create it on Account and use it for the demo hospitals |
| Quick actions `Visit.PIM_ESS_Hub_Online` (rep online Hub, LWC screen action → `pim_essHubOnline`) and `Visit.Discard_ESS_Rep` | `Visit_Record_Page3` / `Visit_Record_Page6` | Create them in `Demo` (not in the package) |
| Custom permission `PIM_ESS_Reps` | Gates the online Hub action on the Visit pages. **Only `PIM_Build_Access` grants it**; no persona group does | Grant it to reps through a small permission set (Path B excludes `PIM_Build_Access`) |
| Notification type `PIM_Audit_Notifications` | Audit notifications | R (audit only) |
| Group `PIM_ESS_Approval_Fallback_Test` | Queue `PIM_ESS_Approval_Fallback` | Create a group, or point the queue at real back-office users (runbook H3) |
| Tabs `Complete_ESS`, `Create_Ess`, `PIM_Back_Office_ESS_Complete`, `My_DeliveriesOnline`, `PIM_Back_Office_ESS`, `PIM_Log_Entry__c` (and the Lightning app that holds the back-office tabs) | Permission sets | R/S the tabs (LWC/object tabs), or remove the tab settings |
| Static resource `Audit_Icon` | Quick action `Visit.start_Audit` | R, or use any icon |
| Permission sets `CSFO`, `PIM_Audit_Recon_Config`, `PIM_Back_Office_App` | Permission set groups | R/S, or remove them from the groups |
| `force__ActionPlans`, `force__HealthCloudStarter`, `force__IndustriesVisit`, `force__MobileOfflineAppPlusUser` | Permission set groups | Standard PSL-backed permission sets. `Demo` has `IndustriesVisit` and `MobileOfflineAppPlusUser`. Assign the licences to users |

### 6. Package defects to fix in source before deploying to `Demo`

| Component | Error (verbatim) | Fix |
|---|---|---|
| `CustomField:Visit.Split_By__c` | "There is already a Child Relationship named Visits on User." | Change `relationshipName` to something unique, e.g. `PIM_Split_Visits` |
| `BriefcaseDefinition:Penumbra_Inventory_Managment` | "Required fields are missing: [TargetEntityField]" | Add the `targetEntityField` on the rule (API 68 requires it) |
| `PermissionSet:PIM_API_Integration_Permissions` | "Permission ModifyAllData depends on permission(s): ViewDataLeakageEvents, ViewPlatformEvents" | Add those two permissions, or don't grant ModifyAllData |
| `ExtlClntAppOauthConfigurablePolicies:Boomi_oauthPlcy` | "Enter a valid execution user for the OAuth client credentials flow." | Set a `Demo` user as the execution user, or exclude the Boomi External Client App (no Boomi in the demo) |
| `ExtlClntAppOauthSettings:Boomi_oauth` | "…doesn't have the distribution state PACKAGED…" | Exclude the External Client App metadata from the demo deploy |
| `SharingRules:PIM_Audit_Reason_Code__c / PIM_ERP_Transaction__c / PIM_Location_Quarter_Metric__c / PIM_Recon_Doc_Type__c / PIM_Swap_Rule__c` | "Required field is missing: sharingCriteriaRules" | Empty files for objects that aren't shipped. Exclude them |
| `ApexClass:PIM_ManualLotEntryControllerTest` | "Field is not writeable: Location__c.Name" | Legacy; exclude |
| `PIM_AuditOfflinePrimeControllerTest`, `PIM_testPricingViewController` | Method signature mismatches with classes outside the package | Exclude, or retrieve the matching versions |
| Flows `ESS_Summary_PDF_on_Submit`, `PIM_ESS_Approval_*`, `PIM_ESS_Regenerate_PDF` | "We can't find the <Class> action" | Cascade; fixes itself once the classes compile |

### 6b. Configuration records no deploy carries (create by hand in `Demo`)

| What | Records needed | Why it matters |
|---|---|---|
| `Trigger_Configuration__mdt` records (all `Active__c = true`) | `PIM_AccountTeamMemberTrigger`, `PIM_LocationTrigger`, `PIM_ProductItemTrigger`, `PIM_SerializedProductTrigger`, `PIM_NonSerializedProductTrigger`, `PIM_VisitorTrigger`, `PIM_VisitTrigger`, `PIM_AuditSubmit`, `PIM_ESSLock`, `PIM_ESSApprovalRecall` (code). Named only in the runbook: `PIM_AuditQuarterTrigger`, `PIM_LocationSegmentBatch` | Fail-closed: a missing record silently turns the trigger off. Without `PIM_ESSLock`, submitted ESSs stay editable. Without `PIM_VisitTrigger`, co-owners never get sharing access |
| `PIM_Notification_Setting__mdt` records | `N_ESS_01`, `N_ESS_02`, `N_ESS_02b`, `N_ESS_03`, `N_ESS_03b`, `N_ESS_04`, `N_ESS_05`, `N_ESS_06a`, `N_ESS_09`, `N_ESS_20`, `N_APR_01a`, `N_APR_02` (see Platform Services for each one's purpose, channel and template). Runbook-only: `N_EXP_*`, `N_AUD_06` | No records ship, so no notifications fire. `manifest/ESSPackage.xml` also omits the fields `PIM_From_Address__c` and `PIM_Notification_Type__c`; the `force-app` object folder has them |
| Group membership | `PIM_FSO_East`, `PIM_FSO_Central`, `PIM_FSO_West`, `PIM_ESS_Approval_Readers`; queue `PIM_ESS_Approval_Fallback` members | Group users never deploy. An empty FSO group sends the alert to all back office. An empty fallback queue leaves approvals with no Area Director unhandled |
| Briefcase | Re-point the hard-coded Order record type Id `012WF0000047wdEYAQ` to `Demo`'s `Order.ESS` record type Id; activate it and assign it to the ESS reps | The offline ESS gets no draft Orders otherwise |
| Scheduled batch | Schedule `PIM_InventorySharingBatch` (no schedule ships) | Travel-stock sharing through account teams never refreshes |
| Flow activation | The 5 approval flows plus the ESS flows (runbook H2) | Flows may deploy inactive |
| Process Automation settings | Automated Process user email = a verified org-wide address; email approval response ON (runbook H6) | Approval emails |

### 6c. Code coupling that blocks a partial deploy

- `PIM_VisitTriggerHandler` calls `PIM_AuditSubmitService`, which isn't in the package. Leaving out the audit module therefore still requires stubbing that class (an empty `PIM_AuditSubmitService` with the called method signature) or removing the call.

### 7. Two ways to proceed

1. **Faithful recreation (recommended if you can log in to the Penumbra build org):** add a `package.xml` for the items in §1–§5 marked R, retrieve them into the `LifeScience Demo` project, deploy them first, then deploy the Penumbra `force-app`. Then apply §6 and the post-deploy configuration.
2. **Demo cut (no Penumbra org access):** stub §1 (CMDT + settings), §3 fields, §4 picklist values and §5 role/group. Change `PIM_EssPricingService` to price from `PricebookEntry` only. Exclude the audit (`pim_aud*`, `PIM_Audit*`, Visit pages 2 and 3, audit quick actions), legacy (`pim_ScanLineItem`, `pim_manualLotEntry`, `pim_BarcodeScanInput`, `PIM_ManualLotEntryController`, `PIM_testPricingViewController`) and Boomi External Client App metadata. Deploy with `--test-level NoTestRun` (allowed in a non-production org). **Expected (not validated):** this should give the **ESS** workflow (rep online/offline, submit pipeline, holds, approvals, release, back office) without the audit module or live SAP.


---

## Part 2 — Rep ESS Flow (Online & Offline)

> Scope: the field rep's capture of product usage at a hospital procedure ("ESS" = **Electronic Sticker Sheet** — the WorkType name comes from Custom Label `ESS_Travel_Stock_Case` = `Electronic Sticker Sheet`). Covers creating the ESS, the online Hub (desktop / standard mobile) and the offline Hub (Salesforce mobile offline app with Briefcase priming), every spoke screen, and the rep-side submit. Back-office screens, approvals, PDF generation and SAP integration are only referenced as hand-off points.
> Source of truth: code under `force-app/main/default`. Statements marked **UNVERIFIED** could not be confirmed from the code in the package.

### 1. Overview

#### 1.1 What an ESS is, in data terms

| Concept | Salesforce record | Key facts (from code) |
|---|---|---|
| The ESS / case | `Visit` (Industries/Field Service standard object) | `VisitTypeId` = WorkType whose Name = `Label.ESS_Travel_Stock_Case` (`Electronic Sticker Sheet`). `AccountId` = hospital (Sold To). `PlaceId` = the rep's own travel-stock `Location`. `VisitorId` = running user (auto-creates the primary `Visitor` row). `OwnerId` = primary rep. `Status` = `Planned` (standard field). `ESS_Status__c` (custom, restricted picklist, default `New`) drives the whole lifecycle. |
| Co-owners | `Visitor` rows | `VisitId`, `AssigneeId` (User), `Name`, `IsPrimaryResource = false`. Max 5 (Apex constant `MAX_CO_OWNERS`). |
| Order header | `Order` (record type `ESS`) | **Not created by the rep UI.** Created by record-triggered flow `PIM_ESS_Order_Creation_on_Visit_record` (after insert on Visit where `VisitType.Name == $Label.ESS_Travel_Stock_Case && ISBLANK(ParentVisitId)`): `AccountId`, `CurrencyIsoCode = Account.CurrencyIsoCode`, `EffectiveDate = PlannedVisitStartTime`, `Pricebook2Id` = first active Pricebook2 with `PEN_Sales_Pricing__c = true`, `RecordTypeId` = Order RT named `ESS`, `Status = Draft`, `Visit__c` = the Visit. Apex finds it via `PIM_EssOrderService.orderForVisit` (`WHERE Visit__c = :visitId ORDER BY CreatedDate ASC LIMIT 1`) and never creates one. |
| Product lines (one unit per line) | `OrderItem` | `Quantity` is always 1 — "one unit is one line". Each scan/manual pick = one OrderItem. Full field map in §3.2. |
| Requested ship-to address | `Address` (standard, child of `Location`) | Created when a rep types a new replenishment address: `ParentId` = owner's travel-stock Location, `LocationType = 'Travel Stock'`, `Vetting_Status__c = 'Requested'`. |
| Photos / files | `ContentVersion` + `ContentDocumentLink` | Always linked to the **Visit** (`LinkedEntityId = visitId`, `ShareType = 'V'`), never to the line; a line photo carries its line's `Client_GUID__c` in `Description`. |
| Signature | `Visit.ESS_Signature_Image__c` (Long Text 131072, data URL), `ESS_Signer_Name__c`, `ESS_Signer_Title__c` | Written in one update. |
| Submit hand-off | `Visit.ESS_Status__c = 'Submitted'` → `PIM_VisitTriggerHandler.handleAfterUpdate` → `ESS_Submitted__e` (`ESS_Id__c`) | See §5. |

#### 1.2 Personas

| Persona | How identified in code | What they can do here |
|---|---|---|
| Primary rep (ESS owner) | `Visit.OwnerId` / `Visit.VisitorId` = running user; custom permission `PIM_ESS_Reps` gates the online Hub quick action visibility on `Visit_Record_Page3` | Creates the ESS, scans, submits. The only user the Visit is primed to offline (ownership drives priming). |
| Co-owner rep | `Visitor` row with `IsPrimaryResource = false` | Their travel stock is in scope for scans; shared Read on the Visit/Order via `PIM_VisitorTrigger` → `PIM_EssRecordSharingService.shareWithCoOwners`. Per Apex header comment: "A co-owner never receives the ESS" offline (not owner ⇒ not primed). |
| Back office | custom permission `PIM_Back_Office_ESS_Create` | Out of scope here; exempt from the submitted-ESS lock (`PIM_ESSLock`). |

#### 1.3 Entry points

| Entry point | Metadata | Opens | Notes |
|---|---|---|---|
| Create ESS (online only) | LWC `pim_essCreate` placed in the `sidebar` region of `flexipages/Visit_Record_Page.flexipage-meta.xml`; also wrapped by Aura `PIM_ESSCreateOnlineOverride` (`lightning:actionOverride`) intended for **Visit New** override | Lean create form → `PIM_EssCreateOnlineController.createVisit` / `createVisitForNewHospital` | The Visit object metadata in the package has **no `actionOverrides`**, so the New-override wiring must be configured in the target org (UNVERIFIED where it is assigned in source org). `pim_essCreate` targets: AppPage, HomePage, RecordPage, Tab. |
| Start ESS (online Hub) | Quick action `Visit.PIM_ESS_Hub_Online` referenced on `Visit_Record_Page3` / `Visit_Record_Page6` (visibility `{!$Permission.CustomPermission.PIM_ESS_Reps}`) | `pim_essHubOnline` | **The quickAction file `Visit.PIM_ESS_Hub_Online` is NOT in the package** — recreate it as an LWC ScreenAction on `pim_essHubOnline` (UNVERIFIED exact config). Aura `PIM_ESSStartAction` (`force:lightningQuickActionWithoutHeader`) wraps `pim_essHubOnline` for the Salesforce mobile app, where LWC quick actions did not render; no quickAction file in the package references it (UNVERIFIED which action uses it). |
| Start ESS (Offline) | Quick action `Visit.PIM_ESS_Hub_Offline` (label **Start ESS (Offline)**, `LightningWebComponent`, ScreenAction, `pim_essHubOffline`) on `layouts/Visit-Visit Layout` | `pim_essHubOffline` | Must be a native LWC action — "Aura sits outside the LWC priming closure and Aura quick actions do not render in the offline app". |
| Legacy offline launcher | Quick action `Visit.PIM_ESS_Start_Offline` (label `PIM ESS Start Offline`, type LightningComponent → Aura `pim_essHubOfflineLauncherAction` → LWC `pim_essHubOfflineLauncher`) | Navigates to nav item `PROTO_ESS_Hub_Offline` with `c__recordId` | Superseded by `PIM_ESS_Hub_Offline` ("whose Type the platform will not let us change"). Tab `PROTO_ESS_Hub_Offline` is **not** in the package. Do not recreate. |
| Force Data Sync | Global quick action `Offline_Refresh_Data` (label **Force Data Sync**, LWC `pim_RefreshOffline`, icon static resource `PIM_RefreshIcon`) | Re-fetches the offline Hub's cacheable Apex for every briefcased Visit | Run online after the app's own sync. Visit-level variant LWC `pim_RefreshOffline_Visit` (see §4.6). |

#### 1.4 Screen-to-screen navigation

Both Hubs are "mode roots": a single quick action hosts the Hub, which shows one of five destinations (`DEST` from `pim_essLibNav`: HUB, INFO, PRODUCTS, REPLENISHMENTS, REVIEW). Spokes emit `navigate`; they never close their own host. Spoke screens make **every** read/write through the Hub (`requestHub(this, op, payload)` → `hubrequest` event → `hubOps[op]`).

```mermaid
flowchart TD
    A[Visit record page] -->|pim_essCreate sidebar / Visit New override| C[pim_essCreate<br/>New ESS form]
    C -->|createVisit / createVisitForNewHospital| V[(Visit + Visitor rows)]
    V -->|flow PIM_ESS_Order_Creation_on_Visit_record| O[(Order Draft, RT ESS)]
    C -->|Saved screen: Open the ESS| A
    A -->|Quick action PIM_ESS_Hub_Online| HON[pim_essHubOnline]
    A -->|Quick action PIM_ESS_Hub_Offline<br/>offline app| HOFF[pim_essHubOffline]
    subgraph Hub [Hub routes - same in both modes]
      H((Hub screen<br/>rows + readiness + problems))
      I[ESS Info<br/>pim_essInfoOnline/Offline]
      P[Add Products<br/>pim_essAddProductsOnline/Offline]
      CP[Catalog Picker<br/>pim_essCatalogPickerOnline/Offline]
      SC[Scan capture<br/>pim_essScanCapture]
      R[Choose Replenishments<br/>pim_essReplenishmentsOnline/Offline]
      AP[Address Picker<br/>pim_essAddressPickerOnline/Offline]
      RS[Review & Submit<br/>pim_essReviewSubmitOnline/Offline]
      SIG[Signature pad<br/>pim_essSignaturePad]
      DONE[Submitted / Finished screen]
      H --> I --> H
      H --> P
      P --> SC --> P
      P --> CP --> P
      P --> H
      H --> R
      R --> AP --> R
      R --> H
      H -->|Finish / Review & Submit button<br/>enabled only when hubGate ready| RS
      RS --> SIG --> RS
      RS -->|submitEss / finishEss| DONE
    end
    HON --> H
    HOFF --> H
    H -.->|ESS_Status__c not New/Incomplete| DONE
```

Locks applied by both Hubs on open:
- `essLocked = !isOpenEssStatus(ESS_Status__c)` — open = blank, `New`, `Incomplete`. Any other status routes every destination to Review & Submit's read-only Submitted screen (same set as server `PIM_ESSLock.OPEN`).
- Online Hub: `Started_Offline__c = true` ⇒ shows only a red banner (`lockedOffline`): the ESS must be finished in the offline app.
- Offline Hub: `Started_Online__c = true` ⇒ banner only (`lockedOnline`): finish online.
- Offline Hub only: if `Visit.Type__c` is one of the four audit WorkType names (labels `PIM_Audit_WT_Consignment`, `PIM_Audit_WT_TravelStock`, `PIM_Audit_WT_Additional`, `PIM_Audit_WT_AdHoc`) it shows the hard-coded text `This is not a sticker sheet.` (D8 mirror guard).

### 2. Screens / Steps

Conventions used below: "Apex X.m" = `@AuraEnabled` method; labels are quoted as `Label.Name` = "value" (values from `labels/CustomLabels.labels-meta.xml`). Every spoke screen exists twice (`*Online` / `*Offline`) as separate bundles that share only the pure `pim_essLib*` modules and `pim_essUi*` atoms (by design: "a near-copy, never a shared body"; offline bundles must never import Apex or an online helper because the priming analyzer follows imports).

#### 2.1 Create ESS — `pim_essCreate` (online only)

Purpose: create the lean Visit (+ co-owner Visitors). Online-only by decision (D111). Not available offline: `getCreateContext` is deliberately `cacheable=false` "it doubles as the connection check".

Form fields: Hospital (search), Procedure Date, Co-owners (0–5), Notes. Optional "Add a new hospital" path (name + address).

| Step | Apex | Reads / writes | Validations & messages |
|---|---|---|---|
| Open | `PIM_EssCreateOnlineController.getCreateContext()` (not cacheable) | Checks `Visit` and `Visitor` createable; WorkType where `Name = Label.ESS_Travel_Stock_Case` ("Electronic Sticker Sheet") `LIMIT 1`; rep's travel-stock Location (`Location WHERE OwnerId = me AND LocationType = 'Travel Stock' AND IsInventoryLocation = TRUE AND Is_Active__c = TRUE LIMIT 2`); `User.Segment__c` for display. Returns `{defaultVisitorId, defaultVisitorName, defaultVisitorSegment, canCreate, blockedReason, maxCoOwners=5}` | `PIM_ESS_Error_NoCreateVisitAccess`; `PIM_ESS_Error_VisitTypeMissing` (with `{0}` = WorkType name); `PIM_ESS_Error_NoTravelStockForYou` (0 locations); `PIM_ESS_Error_MultipleTravelStock` (>1). UI states: "Checking connection", "Visit creation unavailable"; unreachable: "We could not reach Salesforce" / "Creating an ESS needs a live connection to Salesforce. Nothing has been created. Try again." |
| Hospital search | `searchHospitals(searchTerm)` (cacheable) and `getAssignedAccountIds()` (cacheable) | `Account WHERE Id IN (SELECT AccountId FROM AccountTeamMember WHERE UserId = me) AND RecordType.DeveloperName = 'Field_Inventory_Customers' AND Types__c = 'SOLD TO' AND Field_Inventory_Type__c = 'Institution' AND (Name LIKE %t% OR Account_Number__c LIKE %t% OR Penumbra_Account_Number__c LIKE %t%) ORDER BY Name LIMIT 20`. Min 2 chars; `%`/`_` escaped. | "No hospital matches … on the account teams you're aligned to."; `PIM_ESSCreate_Hospital_NotAligned` = "You aren't aligned to any hospitals yet. Contact Field Support to be assigned to the hospitals you cover."; errors `PIM_ESS_Error_HospitalSearchFailed`, `PIM_ESS_Error_AccountsLoadFailed`. Footer: "Results shown include only hospitals aligned to your account team." |
| Co-owner pool | `getEligibleCoOwners(accountId)` (NOT cacheable) | `AccountTeamMember WHERE AccountId = :a AND User.IsActive = TRUE ORDER BY User.Name`; per user `canBeAdded` = owns an active travel-stock inventory Location; `city` = City/State of latest `Address` with `AddressType = 'New Home' AND SAP_Business_Partner__c != NULL` parented to their travel-stock Location (no fallback). | Ineligible reps shown greyed: title `PIM_ESS_Title_CannotAddCoOwner`, body `PIM_ESS_Error_CoOwnerNoTravelStock` = "Co-owner cannot be added because no active travel-stock location exists for them. Contact Field Support to have one set up." Helper "Add up to 5 other reps that also supplied inventory for this procedure." Pool empty "No other reps on this account's team." |
| Date | client | Defaults to today; future dates refused on the phone (`PIM_ESSCreate_Date_Future` = "The procedure date cannot be in the future.", title "Date not allowed"). Back-dating allowed. Server does NOT block future dates (known gap). | `PIM_ESS_Error_ProcedureDateRequired`, `PIM_ESS_Error_DateInvalid` |
| Notes | client | `Case_Detail_Note__c`, max 32,768 chars (`PIM_ESS_Error_TooLong` with `{0}`) | |
| Save (existing hospital) | `createVisit(accountId, procedureDate, coOwnerIds, caseNotes)` | Re-validates: account required/Id/Account type, rep on account team (`PIM_ESS_Error_NotOnAccountTeam`), hospital filters (`PIM_ESS_Error_AccountNotFieldInventory`), co-owners normalised (blank/primary/dupes dropped; >5 → `PIM_ESS_Error_VisitCoOwnerLimit`), each co-owner on team (`PIM_ESS_Error_CoOwnerNotOnTeam` "{0} is not on this hospital's account team.") and with travel stock (`PIM_ESS_Error_CoOwnerNoTravelStockNamed`), all users active (`PIM_ESS_Error_UsersNotActive`). Inserts **Visit** then **Visitor** co-owner rows under one savepoint. | DML message shown to rep (`e.getDmlMessage(0)`); title "Visit could not be created". |
| Save (new hospital) | `createVisitForNewHospital(hospitalName, hospitalAddress Map, procedureDate, caseNotes)` | Visit against placeholder Account found by `Name = Label.PIM_ESS_New_Hospital_Account` (exactly one required; else `PIM_NewHospital_Error_PlaceholderMissing` / `…PlaceholderDuplicate`), sets `Hospital_Name__c`, `Has_New_Hospital__c = true`, `Hospital_Address__Street__s/City__s/StateCode__s/PostalCode__s/CountryCode__s` (address map keys: `street`, `city`, `province`, `postalCode`, `country`). No co-owners on this path. | Name required (`PIM_NewHospital_Error_NameRequired`), address required, country required (`PIM_NewHospital_Error_CountryRequired`). Client also validates address characters via `addressTypingErrors/addressSaveErrors` and name characters (`PIM_NewHospital_Error_NameCharacters`). |
| Saved | — | Screen state SAVED: heading `PIM_ESSCreate_Saved_Heading` = "ESS draft created"; sync note "Allow data to sync before going offline." / "Only needed if you'll finish this ESS in the offline app."; button "Open the ESS" → `NavigationMixin` to the Visit record page (`standard__recordPage`, `view`). Fires `visitcreated` event `{visitId}`. | |

Visit fields set by `createVisit` (verbatim): `AccountId`, `PlaceId` (rep's single travel-stock Location, never client-supplied), `Visit_Date__c` (Date), `PlannedVisitStartTime` = procedure date at 00:00 in running user's TZ, `VisitorId` = running user (creates the primary Visitor row automatically — inserting another primary fails "You already have a primary visitor."), `Status = 'Planned'`, `VisitTypeId` = ESS WorkType, `Case_Detail_Note__c` (trimmed or null), `OwnerId` = running user. `ESS_Status__c` is not set → picklist default `New`.

Client-side draft: the form is autosaved to `window.localStorage` key `pim_essCreate_draft_<UserId>` for 24 h (`DRAFT_MAX_AGE_MS`); restored with notice "Restored your unsaved form." / "Start fresh"; cleared on successful create or cancel. Co-owner pool is always re-fetched, never replayed from the draft.

Downstream of insert (automation, not the LWC): flow `PIM_ESS_Order_Creation_on_Visit_record` creates the Draft ESS Order; `PIM_VisitTrigger` after insert (if `ESS_Status__c == 'New'` and trigger switch `PIM_VisitTrigger` active) enqueues `PIM_EssRecordSharingQueueable` → `PIM_EssRecordSharingService.shareOnCreate`; `PIM_VisitorTrigger` after insert shares Visit/Orders Read with co-owner Users (`shareWithCoOwners`), after delete revokes.

#### 2.2 The Hub screen — `pim_essHubOnline` / `pim_essHubOffline`

Purpose: mode root. Shows header (Visit name, account name/city — or `Hospital_Name__c`/`Hospital_Address__City__s` for a new-hospital ESS, procedure date, owner, running total in `Account.CurrencyIsoCode`, default `USD`), four task rows, readiness line, problem boxes, and the finish button.

Rows (labels): `ESS Info`, `Add Products`, `Choose Replenishments`, `Review & Submit`. Row status from `pim_essLibRules.hubRowStatus` (tone drives colour, never text):
- ESS Info: "Complete" or "{n} missing" (`requiredInfoMissing` is always `[]` in both Hubs today ⇒ always "Complete").
- Add Products: "No items yet" | "{n} line items" | "{n} line items · {k} need(s) attention".
- Choose Replenishments: "Not needed" | "{flagged} of {total} flagged" [+ " · {n} address(es) missing"].
- Previews: e.g. "Scan each unit as its pack is opened. One unit, one line.", "Ships to {0}", "Nothing flagged for replenishment", "Delivery address still needed".

Gate (`hubGate`) — finish button enabled only when `ready`:
1. no lines → "Add at least one product to continue"
2. required info missing → "Complete {0} to continue"
3. any replenishing owner without an address (`ownersMissingAnAddress`) → "Add a delivery address to continue"
4. a default address still being applied (`addressPending`) → blocked with no sentence
else ready. Readiness line (`hubReadiness`): "Nothing scanned yet" | "{n} problem(s) to fix" | "Ready to submit" (online) / "Ready to finish" (offline). Warnings never block.

Problem boxes (`hubProblems`): error boxes = address ("No delivery address" / "{0} owners have no delivery address"; detail "{0} has nowhere for a replenishment to ship") and info; warning boxes = one per `lineWarnings` type (unknownBarcode, notInStock, expired, overUse, assurX, attachDemoPhoto, pendingApproval) with counts and up to 3 line names + "+{0} more"; each links to the relevant screen ("Open {0}").

Finish button: online `PIM_EssHub_Button_ReviewSubmit` = "Review & Submit" with hint "You can sign on the next screen."; offline `PIM_EssHub_Button_FinishEss` = "Finish ESS" with hint "Uploads on its own once you have a connection." Back button online "Back to visit".

**Replenishment defaults run in the Hub** (both modes, while the Hub shows and the ESS is open and not locked by the other mode): for each travel-stock owner with replenishing lines and no address, the latest `Address` with `AddressType = 'New Home'` and an SAP BP number at that owner's travel-stock Location is written onto all that owner's replenishing (non-unknown) lines (`bookAddressFields`: street/city/state code/postal/country code resolved against the OrderItem address picklists, `has_new_address__c = false`, `Replenishment_Address_Ref__c = null`); then every replenishing line missing an address or shipping method copies its owner's from sibling lines, else the `Shipping_Methods__c` picklist default (`F8` = "FedEx Standard Overnight" in the package metadata).

**ESS "started" write** (`markEssStartedOnce`, both Hubs): on the first saved line of a session, if the Visit read shows them missing, one update sets `ESS_Status__c: 'New' → 'Incomplete'` and `Started_Online__c = true` (online Hub) / `Started_Offline__c = true` (offline Hub). Not awaited; retried on next line if it fails. Offline uses a module-level `claimStarted/releaseStarted` set so the draft isn't sent twice per app session.

Reads (online Hub): `getRecord` Visit (fields: `Status, AccountId, Account.Name, Place.Name, VisitorId, Visit_Date__c, Case_Detail_Note__c, Patient_Information__c` + optional `Name, PlannedVisitStartTime, OwnerId, Owner.Name, Account.BillingCity, Account.CurrencyIsoCode, ESS_Status__c, Started_Online__c, Started_Offline__c, Hospital_Name__c, Hospital_Address__City__s`); GraphQL `Visitor` rows; Apex `PIM_EssAddProductsController.getEssContext(visitId)` (cacheable); `getLines(visitId)` (cacheable); `getScanCatalogue(visitId)` (cacheable); `PIM_EssPricingController.getVisitSkuPrices(visitId)` (cacheable); `getPicklistValues` for `OrderItem.Shipping_Methods__c`, `Replenishment_Address__StateCode__s`, `Replenishment_Address__CountryCode__s`, `Address.AddressType` (master RT `012000000000000AAA`), `Reason_For_Charge__c`; GraphQL `ContentDocumentLink` for files. Every dataset is re-fetched from the server once per open (`reloadOnOpen`); failed background refreshes show "Some changes could not be reloaded" / "Your changes are saved. What you see may be out of date until your next change."

Reads (offline Hub): GraphQL Visit (incl. `Type__c`, both started flags), `getRecord` for ESS Info, GraphQL `Order` (`Visit__c = visitId`, first 1), GraphQL `OrderItem` (`Order.Visit__c = visitId`, first 2000), GraphQL `ContentDocumentLink` (`LinkedEntityId = visitId`, first 200), Apex `PIM_EssOfflinePrimeController.getScanScope(visitId)` and `getCatalogue(visitId)` (cacheable), `PIM_EssPricingController.getVisitSkuPrices(visitId)`, same picklists. When online, scope + catalogue are `refreshApex`'d once per open.

Hub ops (the only write paths; screens call `requestHub(this, op, payload)`):

| Op | Online implementation | Offline implementation |
|---|---|---|
| saveVisit | `updateRecord` Visit | `updateRecord` (draft) |
| eligibleCoOwners / addCoOwner / removeCoOwner | Apex `PIM_EssCreateOnlineController.getEligibleCoOwners / addEssCoOwner / removeEssCoOwner` | not available (co-owners read-only offline) |
| resolveScan / searchProducts | Apex `PIM_EssAddProductsController.resolveScan / searchProducts` (used only when the local catalogue isn't loaded) | n/a — matched on device |
| addLines / updateLines / removeLines | Apex `addLines` / `updateLines` / `removeLines` | `createLine` = `createRecord('OrderItem')`, `updateLineFields` = `updateRecord` per line, `removeLines` = `deleteRecord` per line (+ `undoRemove`) |
| setPhotoFlag | `updateRecord` `Has_Photo_Attached__c` | via `updateLineFields` |
| updateLineFields | `updateRecord` per line (`Promise.allSettled`) | same (draft) |
| requestAddress | `createRecord('Address')` | same (draft) |
| saveSignature | `updateRecord` Visit `ESS_Signature_Image__c`, `ESS_Signer_Name__c`, `ESS_Signer_Title__c` | same |
| attachFile / deleteDocument / holdDeletes | `createContentDocumentAndVersion` + `createRecord('ContentDocumentLink', {LinkedEntityId: visitId, ContentDocumentId, ShareType:'V'})`; `deleteRecord(ContentDocument)` | same (drafts) |
| submitEss / finishEss | `updateRecord` `ESS_Status__c='Submitted'`, `Visit_Submitted_Date__c=today` | same + `Submitted_In_Offline_Mode__c = true`; queued as the LAST draft |

#### 2.3 ESS Info — `pim_essInfoOnline` / `pim_essInfoOffline` (+ `pim_patientPhiFields`)

Purpose: confirm the case and capture notes + patient info. No wires/writes of its own; Visit arrives `@api` from the Hub.

- Read-only: Hospital, Travel Stock Location (`Place.Name`), Procedure Date. "Hospital, location and the procedure date are deliberately absent [from the save]".
- Editable: Notes → `Case_Detail_Note__c` (≤ 32,768); Patient information → `Patient_Information__c` (Text 255). Autosave via `saveVisit` op, debounced 1,500 ms (`AUTOSAVE_DEBOUNCE_MS`), flushed on leave; blank written as `null`. Only failures are shown ("No success message: every write is an autosave").
- PHI component `pim_patientPhiFields`: checkbox "Customer requires patient information" reveals one box "Patient information"; hint `PIM_PatientInfo_Hint_Gate` = "Input patient information ONLY if customer requires it to issue purchase order."; rules: ≤ 255 chars, no emoji (`/\p{Extended_Pictographic}/u` → "Emojis aren't allowed."). Never blocks submit. Unticking hides but does not clear the stored value. The three legacy fields `Patient_Name__c`, `MRN_Number__c`, `Patient_Date_of_Birth__c` still exist on Visit but are **no longer written** (writing them blank would wipe older ESSs).
- Explicit design bans: no Physician/Surgeon/Clinician field (HIPAA); no screen may claim a sync/prime/connectivity state.
- Co-owners: online editable (add/remove via Apex ops, max 5, same eligibility as Create; errors `PIM_ESS_Error_AlreadyCoOwner`, `PIM_ESS_Error_EssCoOwnerLimit`, `PIM_ESS_Error_PrimaryAlreadyOnEss`, `PIM_ESS_Error_CoOwnerNotOnEss`, `PIM_ESS_Error_EssSubmitted` when status not open). Offline read-only (from `getScanScope`), with text "No co-owners on this ESS." / "You must be online to add a co-owner." / "Co-owners are set." / "You must be online to add additional co-owners."
- Gotcha (from code comment): a co-owner added after creation does NOT get the ESS primed on their device (briefcase primes Visit by owner).
- States: LOAD_FAILED (retry), HIDDEN (submitted — `PIM_EssInfo_Submitted_*`), FORM.

#### 2.4 Add Products — `pim_essAddProductsOnline` / `pim_essAddProductsOffline`

Purpose: record each unit used — one scan = one `OrderItem` with `Quantity = 1` (never aggregated, no quantity stepper). Children: `pim_essScanCapture`, `pim_essCatalogPicker*`, `pim_essUnknownBarcode`, `pim_essDuplicateLot`, `pim_essUiLineCard`, `pim_essUiSheet`, `pim_essUiEmptyState`, `pim_essUiOfflineBar` (offline only). Header "Add Products"; empty state icon `utility:scan`.

**Input paths** (all converge on `persistLine` → Hub `addLines` (online) / `createLine` (offline)):
1. Camera — `pim_essScanCapture.handleCamera()` uses `lightning/mobileCapabilities` `getBarcodeScanner().scan({enableBulkScan: true, enableFlashlight, instructionText: "Scan each unit you used. One scan records one unit.", successText: "Recorded", enableScanLine: true})`; on desktop/no camera falls back to handheld mode with "Camera scanning only works on the phone. Use a handheld scanner, or add by manual lot key."
2. Handheld (Bluetooth HID wedge) — types into a focused field; terminators Enter/Tab (`\r \n \t`); strips AIM symbology prefix (`]C1`, `]e0`, …); handles the reversed-IME insertion bug.
3. Manual "Add without scanning" → Catalog Picker (2.5).
Each emitted scan = `pim_essLibGs1.parse(raw)` + `bareLot` flag.

**Scan resolution** (outcomes `resolved` / `notInStock` / `unknownBarcode`; a scan is never rejected):

| Outcome | Online | Offline | Line written |
|---|---|---|---|
| `parsed.recognised === false` (no (01) GTIN) | queued as unknown before any server call | `classifyScan` → `unknownBarcode` | after rep taps "Keep this item": `unknownBarcode: true`, `replenish: false`, raw barcode kept; Product = UNKNOWN placeholder; `UnitPrice = 0`; `Catalog__c = 'UNKNOWN'` |
| GTIN + unit in scoped stock (`resolved`) | `resolveLocally` against `getEssContext.inventory` + `getScanCatalogue`, else Apex `resolveScan` → `PIM_EssLineService.resolve` | `findStock(parsed, scope.inventory)` | product, lot, serial, expiry (label (17) first, else stock row), `TS_Location__c` = stock row's Location, `LineItem_Owner__c` = owner of that Location |
| GTIN names a Version SKU, unit not in stock (`notInStock`) | same | `classifyScan` → `notInStock` (catalogue GTIN index) | product named, `Unrecognized_Inventory__c = true`, owner = ESS owner, location = owner's travel stock |
| GTIN names no Version SKU | `recognized:false` → unknown queue | `unknownBarcode` | as row 1 |

Match rules (`findStock` / `PIM_EssInventorySelector`): GTIN must match (normalised digits, leading zeros stripped) AND either serial matches (case/trim-insensitive) OR lot + expiry both match. Never match on serial alone. When several rows match: primary visitor's unexpired → primary expired → co-owner unexpired → co-owner expired (`preferStock` / `PIM_EssLineService.preferPrimary`). Online server branch is on `Product2.IsSerialized`: serialized → `SerializedProduct` (`SerialNumber`, `ProductItem.LocationId IN scope`, `Status = 'Available'`); non-serialized → `Non_Serialized_Product__c` (`Lot_Number__c`, `Expiration_Date__c`, `Product_Item__r.LocationId IN scope`, `IsActive__c = TRUE`). A serialized unit whose label lacks (21) is retried on the device with `findStock` (offline parity).

**Unknown barcode card** `pim_essUnknownBarcode`: text "Scanned barcode did not match a Penumbra product.", field "Barcode", buttons "Keep this item" (accept → line) and discard icon "Discard this scan" (nothing written; no undo). No photo prompt by rule.

**Duplicate card** `pim_essDuplicateLot` (warn-only, after a line is created): `findDuplicateLineIds` groups lines by `unknown::<raw>`, `serial::<productId>::<serial lower/trim>`, `lot::<productId>::<lot lower/trim>`; if the new line's id is in a group of >1, a card shows "Catalog" / "Lot / Serial" with sentence `This lot has already been recorded on this ESS.` / `This serial has already been recorded on this ESS.` / `This barcode has already been recorded on this ESS.`; buttons "Keep" / "Discard" (discard removes the new line). Unknown-barcode duplicates show catalog text from `PIM_AddProductsOnline_Duplicate_NotRecognized`.

**Line card actions** (single line or "Select" bulk mode):
- *Change owner / Source* (`applySource` / `setSource`): writes `LineItem_Owner__c`, `TS_Location__c` (new owner's travel-stock Location), `Unrecognized_Inventory__c` (= not found at the new Location; always true for unknown barcode), `Expiration_Date__c` from the matched row when found, and — if the owner really changed — clears `Replenishment_Address__*`, `has_new_address__c=false`, `Replenishment_Address_Ref__c=null`, `Shipping_Methods__c=null` (`clearedReplenishmentChoice`). Owner options = Visit roster (ESS owner "your stock" + co-owners "co-owner").
- *Change reason for charge* (`applyReason` / `setReason`): writes `Reason_For_Charge__c`, `UnitPrice` (re-derived via `priceState`; non-charging reason ⇒ 0), `Needs_Approval__c = replenish && needsApproval(reason)`; leaving `Demo In Field (Non-sterile use)` also clears `Has_Photo_Attached__c` and deletes that line's photos.
- *Remove* (`removeLines`): online Apex delete (only lines the running user created — `PIM_EssLineWriter.assertOwned` on `CreatedById`; else "You can only change lines you added yourself."); offline `deleteRecord` drafts. **Undo** re-creates removed lines with the **same `Client_GUID__c`** ("Removed …" toast-like bar). Photos of removed lines are held (`holdDeletes`) and only deleted once Undo is no longer offered.
- *Add photo* (only offered for Demo lines; max 8 photos per ESS across lines + Review & Submit, `MAX_ESS_PHOTOS = 8`): `attachFile` with `title` = "<PIM_AddProductsOffline_Noun_DemoPhoto> …", `description` = the line's `Client_GUID__c`, linked to the Visit; then `Has_Photo_Attached__c = true` on the line. Thumbnails are 120 px JPEG data URLs (`pim_essLibImage`), session-only.

**Badges** (`pim_essLibModel.BADGE`, label values): In date, Critical (≤ 30 days), Expiring soon (≤ 90 days), Expired (past date; the expiry day itself is Critical), Pending validation, Unknown, Not in TS Inventory, Approval Pending, AssurX Needed, Attach DEMO Photo, Photo attached. A line with `Capture` by hand shows icon alt "Entered manually" (derived: `Scanned_Barcode_Number__c` blank).

**Soft warnings** (`lineWarnings`, never block): unknownBarcode, notInStock ("A product was not found in inventory."), expired ("This lot is past its expiry date."), overUse ("More units recorded than your inventory shows."), assurX for both Complaint reasons ("Log the complaint details in AssurX as well."), attachDemoPhoto ("Attach a photo of this demo unit if you have one — it is optional."), pendingApproval when replenishing AND reason needs approval ("An Area Director must approve this before the replenishment ships.").

**Running total**: sum of charging, non-price-hidden lines with a finite price (`orderTotal`); notes such as "1 line has no price yet and is not in this total".

Errors (labels): no Order → "This ESS has no order to record against. Ask your administrator before scanning." (line refused); save failed → "That scan could not be recorded. Try scanning it again."; unexpected server errors get "Reference: XXXXXXXX" appended (8-char UUID stored as `PIM_Log_Entry__c.Correlation_Id__c` via `PIM_AppLogger`).

Ordering: lines sort by the 13-digit epoch-ms prefix of `Client_GUID__c` (`<ms>-<8 hex>`, minted strictly increasing on the device), fallback `CreatedDate`; `PIM_EssAddProductsController.ScanOrder` applies the same rule server-side.

#### 2.5 Catalog Picker — `pim_essCatalogPickerOnline` / `pim_essCatalogPickerOffline` ("Add without scanning")

1. Step LOT: field "Lot/Serial" (hint "Lots are alphanumeric (e.g. F000123456)."; value upper-cased with `toUpperCase`), button "Find this lot". Lookup serial-first then lot across all roster stock (primary visitor wins ties; unexpired first). Online: local match against `getEssContext.inventory`, else Hub `resolveScan` with `{lot: typed}` (no GTIN ⇒ `PIM_EssLineService.resolveKeyedIdentifier`). Offline: `findLot` over `scope.inventory`.
2. Found → heading "Lot {0}" / "Serial {0}", "Found in your stock. Check it against the box before you add it.", optional owner change hint, "Add this line" → `productadded` with `{productId, productCode, productName, expiry, locationId, lot, serial, notInStock:false}`.
3. Not found → "This lot cannot be found in any owners' inventory. Tell us which product this is to continue adding." → type-ahead "Product" (≥ 2 chars, ≤ 10 rows): online Hub `searchProducts` → Apex `searchProducts(term, visitId)` (non-cacheable): active **Interventional** Product2 with a PEN Sales (`Pricebook2.PEN_Sales_Pricing__c = TRUE`) active entry in the Order's currency, `PEN_Catalog_Number__c != NULL`, `Product_Segment__c IN` allowed segments, matching `Name` or `PEN_Catalog_Number__c`; offline searches the primed `getCatalogue` rows with `manualEntry = true`. If the chosen product is serialized (OR of its Version SKUs' `IsSerialized`), a "Serial number" confirm step follows; the typed value goes to `Serial_Number__c`, not `Lot_Number__c`. Emits `notInStock: true` ⇒ `Unrecognized_Inventory__c = true`. No lot-number search list is ever offered (by design).
Messages: "Enter the lot or serial from the box in your hand.", "Nothing matches that search. Check the spelling, or scan the label instead.", heading "PRODUCT UNKNOWN".

#### 2.6 Choose Replenishments — `pim_essReplenishmentsOnline` / `pim_essReplenishmentsOffline` (+ Address Picker)

Purpose: per travel-stock owner (ESS owner + co-owners whose stock was used), choose which used units are restocked, the delivery address and the shipping method. SAP raises one replenishment per owner, so each owner's choice is written onto **every** replenishing line of that owner. Header "Choose Replenishments", back "Back to hub".

- Rows: `collapseByProductAndLot` — one row per product with lots/unit counts and a stepper: `quantity` = lines with `Replenish_Item__c = true`, `max` = units used. `replenishmentPlan` turns on units that need no approval first.
- Writes per line (`updateLineFields` op → `updateRecord`): `replenishFields(line, on)` = `{Replenish_Item__c: on, Needs_Approval__c: on && needsApproval(reason)}` — never write one without the other. A line switched on also takes its owner's address & shipping method in the same write. "Replenish all" master switch excludes unknown-barcode and blocked lines.
- Blocked products: if `Version_SKU_Product__r.Block_ESS_Auto_Replenishment__c = true`, the row has no toggle and the line is forced to `Replenish_Item__c = false` once per open.
- Unknown-barcode lines are created with `replenish: false`.
- Address: owner card shows chosen address or blocker "Choose a delivery address for {0}"; shipping method blocker "Choose a shipping method for {0}". Address picker `pim_essAddressPickerOnline/Offline` lists the owner's `Address` rows (from `getEssContext.addresses` online / `getScanScope.addresses` offline: `Address WHERE ParentId IN :travelStockLocationIds AND SAP_Business_Partner__c != NULL ORDER BY Primary_Rep__r.Name NULLS LAST, AddressType NULLS LAST, CreatedDate DESC LIMIT 2000`), labelled "{primary rep} – {address type}" (en dash) with street/city; `Vetting_Status__c = 'Requested'` shows "Pending validation". Picking writes `Replenishment_Address__Street__s/City__s/StateCode__s/PostalCode__s/CountryCode__s`, `has_new_address__c = false`, `Replenishment_Address_Ref__c = null` to the owner's replenishing lines.
- "Add a new address" form: Address Type (standard `Address.AddressType` picklist via `getPicklistValues`, replacing the older `Ship_To_Type__c`; required; the org value `New Home` must exist — it drives the Hub default address), Business Name (only when type ≠ `New Home`; → `Ship_To_Name__c`), street (+unit), city, state/province, postal code, country (options from the org's State & Country picklists passed down by the Hub; `stateCode()`/`countryCode()` must resolve to codes). Validation (`addressTypingErrors/addressSaveErrors`): street chars "Street can use letters, numbers, spaces and . , # - / ' & only."; city "City can use letters, spaces and - ' . only."; postal "Postal code can use letters, numbers, spaces and - only."; US ZIP "Enter a 5-digit ZIP, like 12345 or 12345-6789."; CA "Enter a postal code like K1A 0B1."; state/country must resolve to picklist codes. On save: lines get the address with `has_new_address__c = true`; then an `Address` record is created (`requestAddress` op) via `addressRecordFields`: `ParentId` = owner's travel-stock Location, `AddressType`, `LocationType = 'Travel Stock'`, `Primary_Rep__c` = the owner (card owner, not the tapper), `Ship_To_Name__c`, `Vetting_Status__c = 'Requested'`, `Street`, `City`, `State` (code), `PostalCode`, `Country` (code); then lines get `Replenishment_Address_Ref__c` = new Address Id. Failure of the Address insert: "Your address is saved on this ESS, but the request to add it to your address list was not filed. Tell your admin if it keeps happening."
- Shipping method: `Shipping_Methods__c` restricted picklist (value = SAP shipping condition, label shown): F3 "FedEx EOD 3rdDay", F1 "FedEx EOD 2ndDay", FC "FedEx Intl Priority", F5 "FedEx O/N10:30AM", F4 "FedEx O/N 8:30AM", F7 "FedEx 10:30 Sat", F8 "FedEx Standard Overnight" (default), FB "International Economy".
- Consequence line: "{0} items will be restocked." / "1 item will be restocked." / "{0} are ordered by your manager." / "Nothing to restock. You can still submit." (offline "…finish.").
- Note: the Hub applies the New Home default address and owner-sibling fill automatically (2.2), so this screen is often pre-filled.

#### 2.7 Review & Submit — `pim_essReviewSubmitOnline` / `pim_essReviewSubmitOffline` (+ `pim_essSignaturePad`)

Page order: Summary (co-owners, travel stock), Lines with prices, total ("Submitted items will be transacted for usage."), Signature, Photos, Files, Submit/Finish.
- Lines card: "Edit products" shortcut (online only); attention heading "{0} need attention"; every line is shown, including $0 lines (a zero-price filter was commented out 2026-09-26).
- Signature (optional, but all-or-nothing): `pim_essSignaturePad` canvas + Signer name + Signer title; emits `signaturechange {signed, signerName, signerTitle, complete, image (PNG data URL), invalidText}` (emoji/symbols blocked). "Save signature" → `saveSignature` op writes `ESS_Signature_Image__c`, `ESS_Signer_Name__c`, `ESS_Signer_Title__c` in one update. "Sign again" clears (saves blanks). Submit is blocked only if the persisted signature is partial (1–2 of 3 parts): "Complete the signature, name, and title together before submitting."
- Photos card: up to 8 per ESS incl. line photos ("Image files only (JPG, PNG). Up to {0} per ESS.", limit "That is the most photos this ESS can carry. You can still submit."); title "ESS photo · {0}". Files card: non-image/non-video files ("ZIP, Word, Excel, PowerPoint, and PDF files accepted.", "No files attached. Attach the customer PO if you have it."). Both via `attachFile` (ContentVersion + CDL to Visit, ShareType `V`); remove via `deleteDocument`.
- Online submit: `LightningConfirm` "Submit Confirmation" / "Are you sure you want to submit this ESS?" → `submitEss` op (waits for in-flight uploads/photo flags) → Submitted screen ("Submitted", "Your copy is ready.", "A PDF of this ESS, with the signature on it.", "What happens now"; dock note "Review carefully. Contact CFSO for any changes needed after submission."). Error "This ESS could not be submitted. Try again."
- Offline finish: "Finish Confirmation" / "Are you sure you want to finish this ESS?" → `finishEss` op → "ESS finished"; note "This finishes the ESS. ESS will submit automatically when you're back online. Contact your CFSO team if any changes are needed."; never claims the PDF/event happened ("What happens after it uploads"). Error "This ESS could not be finished. Try again."
- Locked ESS (status not New/Incomplete): every Hub route lands here in read-only Submitted mode.

#### 2.8 My Inventory (`pim_essMyInventoryOnline`) and My Deliveries (`pim_essMyDeliveriesOnline`) — online-only side screens

- **My Inventory** — tab `My_InventoryOnline` (label "My Inventory", `lightning__Tab` only). Apex `PIM_EssMyInventoryController.getMyInventory()` (the rep's own travel stock: `Location.OwnerId = me`, `LocationType = 'Travel Stock'`, `Is_Active__c = TRUE` → ProductItem → `Non_Serialized_Product__c` + `SerializedProduct`) with expiry banding; `submitDispositions(disposition, sterileConfirmed, linesJson)` for dispositions `demoInField` (stored "Demo in field"; requires sterile confirmation) and `notLocated` (stored "Not located"): creates one `Visit` of WorkType Name `Expiration Disposition` (`Disposition_Status__c = 'Open'`, Place = travel-stock Location, account = the rep's Employee account) plus one `Scan_Line__c` per lot (`Scan_Type__c = 'Disposition'`). Not part of the ESS record graph; documented for completeness (UNVERIFIED end-to-end; owned by another doc if dispositions are in scope).
- **My Deliveries** — PRISM-391; `lightning__Tab` target, but **no tab metadata in the package** (create one). Apex `PIM_EssDeliveriesController.getMyDeliveries()` (cacheable, no args) → `PIM_EssDeliverySelector` (without sharing + SYSTEM_MODE; WHERE clause is the access control): `Shipment` whose `Product_Request__r.RecordType.DeveloperName` = ESS replenishment RT (open statuses or delivered after a cutoff) and `ProductRequest` (same RT, `ZTB_Order_Number__c != NULL`, `Status != shipped`) owned by the rep. Never offline ("carrier tracking is not primeable").

#### 2.9 Shared UI atoms and legacy components (for completeness)

- `pim_essUi*` leaf components (no Apex, no writes; driven by `@api`): `pim_essUiHubRow` (Hub step row with status chip), `pim_essUiLineCard` (one OrderItem line with badges, price cell, overflow menu), `pim_essUiPriceCell` (renders `priceState` text: "No charge", "Price Pending", "Price once identified", "Billing will price this line", or the formatted amount), `pim_essUiStateBadge`, `pim_essUiOwnerGroup` (owner card on Choose Replenishments), `pim_essUiAddressBlock`, `pim_essUiSheet` (bottom sheet for owner/reason choices), `pim_essUiEmptyState`, `pim_essUiOfflineBar` (offline-only banner).
- Pure JS libraries (no DOM): `pim_essLibRules`, `pim_essLibModel`, `pim_essLibGs1`, `pim_essLibFormat` (`fillLabel`, money/date formatting), `pim_essLibNav` (`DEST`; `requestHub` itself is exported by each mode's Hub helper), `pim_essLibImage` (thumbnails), `pim_essLibRemovals` (Undo/hold-delete bookkeeping), `pim_essLibTheme`.
- Legacy / not used by the ESS Hubs (do NOT recreate for the rep flow): `pim_ScanLineItem`, `pim_BarcodeScanInput`, `pim_Gs1Parser` (WorkOrderLineItem prototype), `pim_DuplicateLotDetector` (WorkOrder side), `pim_manualLotEntry` + `PIM_ManualLotEntryController` (Lot_Movement__c page), `pim_priceEngine` (JS best-price waterfall, not imported by the hubs), Aura `PIM_ESSStartAction` / quick action `Visit.PIM_ESS_Start_Offline` (navigate to tab `PROTO_ESS_Hub_Offline`, absent from package).
- Back-office components (`pim_essBackOffice*`, `pim_essRelease*`, `pim_essApprovalDecision`, `pim_essDemoConversion`, `pim_essActivityPanel`) are out of scope for this section.

---

### 3. Business Rules

#### 3.1 Record graph and ownership

```
Account (hospital, RT Field_Inventory_Customers / placeholder "new hospital" account)
 └── Visit  (VisitType = WorkType "Electronic Sticker Sheet", ESS_Status__c New→Incomplete→Submitted)
      ├── Visitor (0..5 co-owners; Visit.VisitorId = primary rep)            -> sharing via PIM_VisitorTriggerHandler
      ├── Order   (RT ESS, Status Draft, Visit__c = Visit, Pricebook2 = active PEN Sales book) -- created by flow, 1 per Visit
      │    └── OrderItem (1 per physical unit, Quantity 1, PricebookEntryId required)
      │         ├── Version_SKU_Product__c -> Product2 (RT Version_SKU, scanned unit)
      │         ├── Product2Id (derived from PricebookEntry: Interventional parent or UNKNOWN placeholder)
      │         ├── LineItem_Owner__c (User) + TS_Location__c (Location, LocationType Travel Stock)
      │         └── Replenishment_Address_Ref__c -> Address (new "Requested" address)
      ├── ContentDocumentLink (photos/files, ShareType V)
      └── Address rows hang off the owners' travel-stock Location (ParentId), not off the Visit
```

- Exactly one Order per Visit is assumed (`ORDER BY CreatedDate ASC LIMIT 1`); the UI never creates one.
- One OrderItem per unit. No aggregation; duplicates are allowed after warning.
- Lines can be edited/deleted only by their creator online (`PIM_EssLineWriter`, `CreatedById = UserInfo.getUserId()`); offline, drafts go through LDS and rely on record access (UNVERIFIED whether the same creator rule is enforced offline — no Apex runs).
- Lock: once `ESS_Status__c` is not blank/New/Incomplete, `PIM_ESSLock` (triggers `PIM_ESSLockOnVisit` before update/delete, `PIM_ESSLockOnVisitor` before insert/update/delete, and an OrderItem lock trigger) throws "This ESS is submitted and can't be changed. Ask back office if something needs fixing." — exempt: Automated Process user, custom permission `PIM_Back_Office_ESS_Create`, back-office users, Modify All Data. Kill switch `Trigger_Configuration__mdt` record `PIM_ESSLock` — fail-closed: a missing or inactive record means NO lock.
- Cross-mode lock: online Hub writes `Started_Online__c = true` on first start; offline Hub writes `Started_Offline__c = true`. The *other* Hub then shows a red banner and does not proceed: "This ESS was started online" / "Finish and submit it there. Changes made here won't reach the online record." and "This ESS was started in the offline app" / "Finish and submit it there. Changes made here won't reach the drafts on your device."

#### 3.2 GS1 parsing (`pim_essLibGs1`)

- Input cleaned: AIM symbology prefix (`]C1`, `]d2`, `]e0`, `]Q3` …) removed; human-readable brackets `(01)` accepted; FNC1/GS separator = ASCII 29.
- AIs: `01` GTIN (14 digits fixed), `17` expiry (YYMMDD, fixed 6; day `00` = last day of month), `10` lot (variable ≤ 20, ends at GS or end), `21` serial (variable ≤ 20). AIs `11`, `15` have fixed lengths defined but are not mapped, so parsing stops on reaching them (UNVERIFIED impact on real labels carrying production/best-before dates before `10`/`21`).
- `recognised = true` only if at least one AI parsed AND a GTIN is present. A bare string that looks like a lot (`looksLikeBareLot`) is flagged `bareLot` and offered to the lot lookup.
- GTIN comparison everywhere = digits only with leading zeros stripped (so 14-digit label GTIN matches a 12/13-digit stored `Product2.GTIN__c`). `GTIN__c` is a long-text, non-filterable field, so matching is done in Apex/JS, not SOQL.
- Only Product2 with RecordType DeveloperName `Version_SKU` (and `Catalog__c != NULL`, `IsActive`) are scannable.

#### 3.3 Pricing

- A line is written against: the scanned Version SKU's **Interventional parent** (`Parent.PEN_Catalog_Number__c = SKU.Catalog__c`), using the parent's PricebookEntry in the **Order's** `Pricebook2Id` and `CurrencyIsoCode`. If none → the UNKNOWN placeholder product's entry (`PEN_Catalog_Number__c = 'UNKNOWN'`, RecordType not Version_SKU, exempt from segment gate) at `UnitPrice = 0`. If the placeholder is missing online → `MissingPlaceholderException` (label text); offline → the line is refused (data must exist).
- `UnitPrice` written = the dashboard best price (`PIM_EssPricingService` → `PEN_ViewBestPriceController.getAccountProductsPrice`, account-specific, contract/distributor aware — class NOT in package) via `priceState`; 0 for unknown barcode, non-charging reason, or no price.
- `priceState(bestPrice, {noCharge, restricted, unknownBarcode})` precedence: noCharge → "No charge"; restricted (`Price_Hidden__c`) → "Price Pending" (display only; the real price is still written); unknownBarcode → "Price once identified"; no price → "Billing will price this line".
- Charging reasons (`REASON_FOR_CHARGE` table): charges = "Invoice at Best Price - Charge", "Complaint – Charge"; no charge = "Opened/Unused - No Charge", "Complaint – No Charge", "Demo In Field (Non-sterile use)", "Evaluation - No Charge". `needsApproval` = Opened/Unused, Demo, Evaluation. `logsComplaint` = both Complaint values. Strings must match the picklist exactly (Complaint values use an en dash "–").

#### 3.4 Duplicate lots/serials
Warn-only (card with Keep/Discard). Keys: unknown → raw barcode; serial → product + serial; else product + lot; case- and whitespace-insensitive. Checked after insert against all lines on the ESS (incl. co-owners'). Back office sees the same duplicates; no server-side block.

#### 3.5 Unknown barcodes
Never rejected; rep must explicitly keep ("Keep this item") or discard. Written as: Product = UNKNOWN placeholder, `Is_Unknown_Barcode__c = true`, `Scanned_Barcode_Number__c` = raw, `Is_Scanned__c = true`, `Unrecognized_Inventory__c = true`, `Replenish_Item__c = false`, `UnitPrice = 0`, `Catalog__c = 'UNKNOWN'`. Cannot be replenished. On submit `PIM_ESSSubmitHandler` sets `Has_Inventory_Discrepancy__c` on the Visit.

#### 3.6 Replenishment flags (written on OrderItem)

| Field | Rule |
|---|---|
| `Replenish_Item__c` | Default TRUE on the field; set FALSE for unknown barcode, blocked product (`Version_SKU_Product__r.Block_ESS_Auto_Replenishment__c`), or rep stepper off |
| `Needs_Approval__c` | `Replenish_Item__c && needsApproval(Reason_For_Charge__c)` — always written together with replenish and with reason changes |
| `Replenishment_Address__*` (compound street/city/StateCode/PostalCode/CountryCode) | Owner's chosen address, copied to every replenishing line of that owner |
| `has_new_address__c` | TRUE when the rep typed a new address |
| `Replenishment_Address_Ref__c` | Id of the `Address` created for a typed address; cleared on every pick |
| `Shipping_Methods__c` | Owner's shipping method (SAP code) on every replenishing line |
| `LineItem_Owner__c` / `TS_Location__c` | Whose travel stock is restocked; changing owner clears address/method |
| `PIM_Approval_Status__c` / `PIM_ESS_Replenishment_Approval__c` | Not written by the rep UI (default "Not Required"); set by the approval flow after submit |

Hub gate (`hubGate`/`hubReadiness`): Review & Submit is reachable when every owner with replenishing lines has an address and a shipping method; a typed address shows "Pending validation" but never blocks. Lines can always be submitted with nothing replenished.

#### 3.7 Expiry
`expiryState(date)`: past → Expired; ≤ 30 days (incl. today) → Critical; ≤ 90 days → Expiring soon; else In date. Expiry source: label AI (17) first, else stock row's `Expiration_Date__c`/serial row. Expired units can still be recorded (warning only).

---

### 4. Offline Architecture

#### 4.1 Briefcase `Penumbra_Inventory_Managment` (briefcaseDefinitions; spelling as in metadata)

| Rule | Object | Filter | Order / limit | Related |
|---|---|---|---|---|
| ESS | Visit | (`ESS_Status__c` = New OR Incomplete) AND `VisitorId` = `$User.Id` | `SystemModstamp` desc, 200 | child Order via `Visit__c`: `Status = Draft` AND `RecordTypeId = 012WF0000047wdEYAQ` (hard-coded **source-org** Id — must be replaced), limit 50; parent Account via `AccountId`: `Field_Inventory_Type__c = Institution`, limit 500 |
| Audit | Visit | `Audit_Status__c` New/In Progress AND `Type__c` in 4 audit types AND `VisitorId` = me | — | `Scan_Line__c` limit 5000 (audit area, not ESS) |

- OrderItem and ContentDocumentLink are not named in the briefcase; the offline Hub reads them via GraphQL (`OrderItem first: 2000`, `ContentDocumentLink first: 200`) which the priming engine primes from the component's queries. Exactly how CDL is primed is UNVERIFIED (code comments say "briefcase primes CDL as a child of Visit").
- Only the primary visitor (`VisitorId`) gets the ESS offline; co-owners do not (by rule filter). `PIM_OfflineRefreshController.getBriefcaseVisitIds` mirrors this filter exactly — keep them in sync.
- Runbook D1: exactly one active briefcase must target the rep profile/permission set; D2: sizing (200 Visits × lines); D4: re-prime after every deploy; a failed prime can crash-loop the app — clear app data.

#### 4.2 Offline entry and landing page

- Quick action `Visit.PIM_ESS_Hub_Offline` (label "Start ESS (Offline)", LWC `pim_essHubOffline`, `lightning__RecordAction`) on page layout `Visit-Visit Layout` (the offline app surfaces it from the layout action list — UNVERIFIED whether a FlexiPage placement is also needed).
- Static resource `landing_page.json` (offline app landing page; must be set as the mobile app's landing page — UNVERIFIED where it is wired in the source org): cards "Manual Data Sync" (action `Global.Offline_Refresh_Data`), "ESS - New" (Visit list `ESS_Status__c = New`, size 25) and "ESS - In Progress" (`ESS_Status__c = Incomplete`).
- Global action `Offline_Refresh_Data` ("Force Data Sync", icon static resource `PIM_RefreshIcon`) → `pim_RefreshOffline`: calls `getBriefcaseVisitIds` (non-cacheable), then renders one `pim_RefreshOffline_Visit` per Visit which runs `refreshApex` on the three wires the Hub uses — `PIM_EssOfflinePrimeController.getScanScope({visitId})`, `getCatalogue({visitId})`, `PIM_EssPricingController.getVisitSkuPrices({visitId})` — overwriting the cached entries keyed `class::method::false::{"visitId":"<18-char id>"}`. Emits `refreshed {visitId, failed}` or `timedout`. Reason: the app's own Sync re-primes Apex only when the Visit record changed. Run online, after the app sync; ~1 s per Visit.

#### 4.3 Priming reads (all `@AuraEnabled(cacheable=true)`, params exactly `{visitId}`)

| Method | Returns | Notes |
|---|---|---|
| `PIM_EssOfflinePrimeController.getScanScope(visitId)` | `PIM_EssOfflineWrapper.ScanScope`: visitId, accountId/Name/City, accountCurrency, essOwnerId, primaryVisitorId, repUserIds, locationIds, travelStockLocationByOwner, repNameByOwner, inventory (InventoryRow: productId, productName, sku, itemNumber, version, gtin (normalised), lot, expiry, serial, serialized, availableUnits, locationId, ownerId), addresses (AddressRow) | Roster = Visit.VisitorId + Visitor rows; Locations = `LocationType 'Travel Stock'`, `Is_Active__c = TRUE`, owned by roster; inventory via `PIM_EssOfflineInventorySelector.rowsAt` (ProductItem → Non_Serialized_Product__c + SerializedProduct, gated on `Product2.Product_Segment__c`); addresses `Address WHERE ParentId IN :locationIds AND SAP_Business_Partner__c != NULL` |
| `PIM_EssOfflinePrimeController.getCatalogue(visitId)` | `Catalogue`: products (CatalogueProduct: productId, name, code, gtin, serialized, itemNumber, version, priceProductId, priceCatalogNumber, pricebookEntryId, unitPrice, manualEntry), unknownProductId, unknownPricebookEntryId | `PIM_EssOfflineCatalogueSelector.load(order, segment)` — scan rows (active Version_SKU with Catalog__c + UNKNOWN placeholder) and manual rows (active Interventional with PEN Sales entry in the Order currency); entries from the Order's own book; ROW_LIMIT 10000 |
| `PIM_EssPricingController.getVisitSkuPrices(visitId)` | `List<PIM_EssPricingWrapper.SkuPrice>` | dashboard best price per SKU; feeds `priceState`/`UnitPrice` |
| `PIM_EssOfflineVisitorController.getVisitors` | co-owner list | "on trial" (UNVERIFIED whether used by the shipping offline Info screen) |

Segment gate (`PIM_EssOfflineSegmentService`): primary visitor's `User.Segment__c` → `'Neuro(10)'` ⇒ Neuro; `'Vascular(20)'` ⇒ Vascular; `'Canada (10&20)'` ⇒ both; blank/other ⇒ nothing (restricted). Compared with `Product2.Product_Segment__c`. Placeholder exempt.

Offline Hub GraphQL (via `lightning/uiGraphQLApi`, priming-analysable): Visit (incl. `ESS_Status__c`, `Started_*`, `Type__c`, signature fields, `VisitorId`, account), Order by `Visit__c`, OrderItem by `OrderId` (first 2000, all line fields), ContentDocumentLink by `LinkedEntityId` (first 200). Picklists via `getPicklistValues` (Reason_For_Charge__c, Shipping_Methods__c, state/country, Address.AddressType).

#### 4.4 Draft writes (offline Hub only; `pim_essHubOfflineHelper`, no Apex)

| Op | uiRecordApi call | Fields |
|---|---|---|
| `saveVisit` | `updateRecord` Visit | ESS Info fields (case notes + patient fields; see 2.3) |
| `markEssStarted` | `updateRecord` Visit (one draft) | `ESS_Status__c: 'Incomplete'` (if New) + `Started_Offline__c: true` (if not set) — on first saved line; guarded by `claimStarted/releaseStarted` |
| `createLine` | `createRecord` OrderItem | `orderItemFieldsFromLine` + OrderId, PricebookEntryId, UnitPrice (required offline: "Order Product must have a unit price") |
| `updateLineFields` | `updateRecord` OrderItem | partial field maps |
| `deleteLine` | `deleteRecord` | — |
| `requestAddress` | `createRecord` Address | `addressRecordFields` |
| `saveSignature` | `updateRecord` Visit | `ESS_Signature_Image__c`, `ESS_Signer_Name__c`, `ESS_Signer_Title__c` |
| `attachFile` | `createContentDocumentAndVersion` + `createRecord` ContentDocumentLink | `LinkedEntityId` = Visit, `ShareType 'V'` |
| `deleteDocument` | `deleteRecord` ContentDocument | — |
| `finishEss` | `updateRecord` Visit | `ESS_Status__c: 'Submitted'`, `Visit_Submitted_Date__c: <device local ISO date>`, `Submitted_In_Offline_Mode__c: true` |

- **Held writes** (`heldFor`): GraphQL does not re-deliver drafts, so the Hub keeps its own map of created/updated/deleted records and merges it over the GraphQL result; spokes receive merged lines down `@api`.
- **Order of finish**: commit pending (Undo-held) deletes → await in-flight uploads → `finishEss`. The drafts upload in queue order when the device is online; the server-side triggers (lock, submit notification, `ESS_Submitted__e`) then run as on an online submit. Because `finishEss` is the last draft, the status change lands after the lines/photos (assumes the drafts queue replays in order — platform behaviour).
- **Client_GUID__c**: `${Date.now() 13-digit}-${8 hex}`, strictly increasing per device session (`Math.max(Date.now(), last+1)`); it defines scan order on both sides and links line photos (ContentVersion `Description` = GUID). Undo re-uses it. Field metadata: Text(255), External ID = true, Unique = false (duplicates are not blocked by the database).
- **Submitted_In_Offline_Mode__c**: true only from the offline finish; online submit leaves it false. **Started_Offline__c / Started_Online__c**: mutual lock (3.1).

#### 4.5 New-org requirements for offline (checklist)

1. Salesforce mobile offline app with the "Mobile Offline App Plus" entitlement (runbook B5; exact app shell UNVERIFIED) and the rep permission set; Briefcase Builder enabled; exactly one active briefcase for reps (D1).
2. Replace the hard-coded Order RecordTypeId `012WF0000047wdEYAQ` in the briefcase with the target org's `Order` RT `ESS` Id.
3. Visit `Type__c` field must exist (queried by offline Hub GraphQL and the audit briefcase rule) — NOT in this package.
4. Quick action `Visit.PIM_ESS_Hub_Offline` on the Visit page layout assigned to reps; global action `Offline_Refresh_Data` and the landing page `landing_page.json` configured in the mobile app.
5. Prime data (D3): rep owns an active travel-stock Location with stock; Visit in New with a Draft ESS Order; products with PEN Sales entries in each currency; UNKNOWN placeholder product + entry in every PEN Sales book/currency; at least one `Address` with `SAP_Business_Partner__c` under the Location.
6. Re-prime after every deploy (D4); Apex wires must keep method + param names identical across Hub and refresh.
7. Priming analyzer constraints on offline components: plain `@api recordId`, `if:true/if:false` only (no `lwc:if`), no `c/` calls in getters, GraphQL documents in getters referenced as `$getter`.

---

### 5. Rep-side Submit (hand-off)

What the rep's action does, and what it triggers — downstream processing is documented elsewhere.

1. **Online**: `submitEss` op (`pim_essHubOnlineHelper`) waits for pending uploads and photo flags, then `updateRecord(Visit)` with `ESS_Status__c = 'Submitted'`, `Visit_Submitted_Date__c = today`. **Offline**: `finishEss` draft (4.4), applied on sync.
2. Server, `PIM_VisitTriggerHandler` after-update (status changed to Submitted; this path is NOT behind a kill switch):
   - `PIM_BackOfficeNotificationService.notifyEssSubmit(submitted)`;
   - `PIM_ESS_ReportController.publishOnSubmit(ids)` → publishes `ESS_Submitted__e (ESS_Id__c = Visit Id)` once per transaction.
3. Subscribers of `ESS_Submitted__e`: trigger `PIM_ESSSubmittedTrigger` → `PIM_ESSSubmitHandler.handle` (team assignment `FSO_Team__c`, Visit flags `Has_Inventory_Discrepancy__c` / `Has_Complaint_Pending__c` / `Has_Pending_Address_Review__c`, Billing log row, replenishment requests via `PIM_ESSReplenishmentService.raiseRequests`, Demo log row); flow `ESS_Summary_PDF_on_Submit` (platform-event flow, generates the ESS PDF).
4. Record-triggered flows on Visit status → Submitted: `PIM_ESS_Approval_Request_on_Submit` (Area Director approval for `Needs_Approval__c` lines), `PIM_ESS_Hold_New_Customer_Notice` (new-hospital ESS on hold; notification setting `N_ESS_06a`).
5. From then on `PIM_ESSLock` blocks rep edits; the Hubs open on the Submitted/Finished screen.

---

### 6. Recreation Notes

#### 6.1 Configuration dependencies NOT in this package (must exist in target org)

| Item | Used by | Notes |
|---|---|---|
| `Visit.Type__c` | offline Hub GraphQL, briefcase audit rule | missing field breaks the offline query |
| `Product2.Product_Segment__c`, `PEN_Catalog_Number__c`, `GTIN__c` (long text) | segment gate, pricing hop, scan matching | |
| `Pricebook2.PEN_Sales_Pricing__c` | Order creation flow, searchProducts, catalogue | |
| `User.Segment__c` (values `Neuro(10)`, `Vascular(20)`, `Canada (10&20)`) | segment gate | |
| `PEN_ViewBestPriceController` (+ `ProductWrapper`) | dashboard best price | |
| `Trigger_Configuration__mdt` (`Active__c`) with records `PIM_VisitTrigger` (ESS sharing on insert), `PIM_ESSLock`, `PIM_AuditSubmit` (audit) | `PIM_TriggerSwitch` | **fail-closed**: missing record = feature off |
| Standard value set `AddressType` incl. `New Home` (+ the other types reps may pick) | Address picker, Hub New Home default | no `standardValueSets/` in package |
| Quick action `Visit.PIM_ESS_Hub_Online` | Visit_Record_Page3/6 (visibility `$Permission.CustomPermission.PIM_ESS_Reps`) | referenced but no file in package; create: LWC action `pim_essHubOnline` |
| Tab `PROTO_ESS_Hub_Offline` | legacy `PIM_ESS_Start_Offline` | not needed |
| Visit "New" action override → Aura `PIM_ESSCreateOnlineOverride` | ESS Create | no `actionOverrides` in Visit.object-meta.xml — wire manually (UNVERIFIED in source org) |
| Tab for `pim_essMyDeliveriesOnline` | My Deliveries | none in package |
| WorkType Name = `$Label.ESS_Travel_Stock_Case` ("Electronic Sticker Sheet"); WorkType `Expiration Disposition`; audit WorkTypes | flows/controllers | data |
| Placeholder Account named by `Label.PIM_ESS_New_Hospital_Account` | new-hospital create | data |
| UNKNOWN placeholder Product2 (`PEN_Catalog_Number__c = 'UNKNOWN'`, not Version_SKU) + 0-price entries per book/currency | unknown barcodes | data |
| Order RecordType `ESS`; Account RT `Field_Inventory_Customers`; Product2 RTs `Version_SKU`, `Interventional` | everywhere | |
| Industries/Field Service: `SerializedProduct`, `ProductItem`, `Location`, `Address`, `Shipment`, `ProductRequest` (runbook A2 toggles `enableMedicalDeviceEnabled`, `enableVisitInventoryEnabled`) | inventory, deliveries | |
| (in package) `Non_Serialized_Product__c`, `Scan_Line__c` | lot stock, dispositions | deploy with package |

In the package (deploy with it): `PIM_AppLogger`, `PIM_TriggerSwitch`, `PIM_Log_Entry__c`, `PIM_Error_Log_Event__e`, `ESS_Submitted__e`, custom permissions `PIM_ESS_Reps` / `PIM_ESS_Back_Office` / `PIM_Back_Office_ESS_Create`, Custom Labels (`PIM_*`, `ESS_Travel_Stock_Case`), static resources `PIM_RefreshIcon`, `landing_page.json`.

#### 6.2 Gotchas

1. Briefcase Order RecordTypeId is hard-coded (`012WF0000047wdEYAQ`).
2. `Trigger_Configuration__mdt` switches (via `PIM_TriggerSwitch`) are fail-closed: without an active record `PIM_VisitTrigger` the co-owner sharing queueable never runs on Visit insert, and without `PIM_ESSLock` submitted ESSs are NOT locked. The submit notification and `ESS_Submitted__e` publish are not switch-gated.
3. Order is created by flow `PIM_ESS_Order_Creation_on_Visit_record` only for `VisitType.Name = 'Electronic Sticker Sheet'` and blank `ParentVisitId`, and only if an active `PEN_Sales_Pricing__c` book exists; otherwise every scan shows "This ESS has no order to record against…".
4. `OrderItem.Product2Id` is derived from `PricebookEntryId` and not updateable — product/entry must be chosen together; a Version SKU has no entry (priced via Interventional parent).
5. Picklist strings are compared literally in JS (`REASON_FOR_CHARGE`, "New Home", "Travel Stock", "Requested", "Submitted", "Incomplete") — en dashes in Complaint values; keep API values identical.
6. `Replenish_Item__c` defaults TRUE — blocked/unknown lines must be explicitly written FALSE.
7. Offline components must follow priming analyzer rules; adding `lwc:if` or a getter alias for `recordId` silently stops priming.
8. Offline cached Apex keys include exact method/param names and 18-char Ids — renaming breaks `pim_RefreshOffline`.
9. Online and offline screens are deliberate near-duplicates; port both.
10. Date fields are written as the device's local ISO date (`Visit_Submitted_Date__c`), not server time.
11. `searchProducts` is not cacheable (no offline use); offline manual search uses primed `getCatalogue` rows.
12. `ESS_Signature_Image__c` is LongText 131072 holding a PNG data URL — large canvases may exceed it (UNVERIFIED size guard).
13. Only `VisitorId` (primary) gets offline ESS; co-owners work online.
14. Docs (P1 spec / runbook) are partly stale; e.g. `pim_essCreate` meta still mentions `pim_startEss`.

#### 6.3 File paths (under `force-app/main/default/`)

- LWC (rep flow): `lwc/pim_essCreate`, `lwc/pim_essHubOnline`, `lwc/pim_essHubOnlineHelper`, `lwc/pim_essHubOffline`, `lwc/pim_essHubOfflineHelper`, `lwc/pim_essHubOfflineLauncher`, `lwc/pim_essInfoOnline`, `lwc/pim_essInfoOffline`, `lwc/pim_essAddProductsOnline`, `lwc/pim_essAddProductsOffline`, `lwc/pim_essCatalogPickerOnline`, `lwc/pim_essCatalogPickerOffline`, `lwc/pim_essScanCapture`, `lwc/pim_essUnknownBarcode`, `lwc/pim_essDuplicateLot`, `lwc/pim_essReplenishmentsOnline`, `lwc/pim_essReplenishmentsOffline`, `lwc/pim_essAddressPickerOnline`, `lwc/pim_essAddressPickerOffline`, `lwc/pim_essReviewSubmitOnline`, `lwc/pim_essReviewSubmitOffline`, `lwc/pim_essSignaturePad`, `lwc/pim_essMyInventoryOnline`, `lwc/pim_essMyDeliveriesOnline`, `lwc/pim_RefreshOffline`, `lwc/pim_RefreshOffline_Visit`, `lwc/pim_essUi*` (9), `lwc/pim_essLib*` (8).
- Aura: `aura/PIM_ESSCreateOnlineOverride`, `aura/PIM_ESSStartAction`, `aura/pim_essHubOfflineLauncherAction`.
- Apex: `PIM_EssCreateOnlineController`, `PIM_EssAddProductsController`, `PIM_EssLineService`, `PIM_EssLineWriter`, `PIM_EssInventorySelector`, `PIM_EssProductSelector`, `PIM_EssGtin`, `PIM_EssOrderService`, `PIM_EssPriceResolver`, `PIM_EssPricingController`, `PIM_EssPricingService`, `PIM_EssPricingWrapper`, `PIM_EssOfflinePrimeController`, `PIM_EssOfflineScopeService`, `PIM_EssOfflineSegmentService`, `PIM_EssOfflineCatalogueSelector`, `PIM_EssOfflineInventorySelector`, `PIM_EssOfflineWrapper`, `PIM_EssOfflineVisitorController`, `PIM_OfflineRefreshController`, `PIM_EssMyInventoryController`, `PIM_EssDeliveriesController`, `PIM_EssDeliverySelector`, `PIM_EssDeliveryService`, `PIM_EssDeliveryWrapper`, `PIM_ESSLock`, `PIM_VisitTriggerHandler`, `PIM_VisitorTriggerHandler`, `PIM_EssRecordSharingQueueable`, `PIM_EssRecordSharingService`, `PIM_ESS_ReportController`, `PIM_ESSSubmitHandler` (hand-off), `PIM_AppLogger`, `PIM_TriggerSwitch` (all `classes/*.cls`).
- Flows: `flows/PIM_ESS_Order_Creation_on_Visit_record`, `flows/PIM_ESS_Discard` (back office), submit-side `ESS_Summary_PDF_on_Submit`, `PIM_ESS_Approval_Request_on_Submit`, `PIM_ESS_Hold_New_Customer_Notice`.
- Offline: `briefcaseDefinitions/Penumbra_Inventory_Managment.briefcaseDefinition-meta.xml`, `staticresources/landing_page.json`, `staticresources/PIM_RefreshIcon`, `quickActions/Visit.PIM_ESS_Hub_Offline`, `quickActions/Offline_Refresh_Data`, `layouts/Visit-Visit Layout`.
- Objects: `objects/Visit`, `objects/OrderItem`, `objects/Order`, `objects/Product2`, `objects/Address`, `objects/Location`, `objects/ESS_Submitted__e`; tabs `tabs/My_InventoryOnline`; labels `labels/CustomLabels.labels-meta.xml`.


---

## Part 3 — ESS Post-Submit: Status, Holds, Approvals, Release, Split, Discard

> **Source of truth:** `PenumbraEssPackage/force-app/main/default/` (abbreviated `FA/` below). The code wins wherever it disagrees with comments or with the supplementary docs: `RELEASE_RUNBOOK.md` §H and `Specs/ESS_INVENTORY_FLAGS_2026-11-22.md`.
> **Conventions:** strings in `code` are verbatim. Two dash characters matter. The Complaint reasons use an **en-dash U+2013** (`Complaint – Charge`, `Complaint – No Charge`). The button label `Inventory fixed — release` uses an **em-dash U+2014**. **UNVERIFIED** marks anything that could not be confirmed from source.
> **Scope:** everything that happens to an ESS (a `Visit` with `ESS_Status__c`, its ESS `Order` and its `OrderItem` lines) from the moment `ESS_Status__c` becomes `Submitted`.

---

### 1. ESS_Status__c state machine

`Visit.ESS_Status__c` is a **restricted** picklist with field history tracking on (`FA/objects/Visit/fields/ESS_Status__c.field-meta.xml`). The API values equal the labels.

| API value (verbatim) | Active | Default | Meaning in code |
|---|---|---|---|
| `New` | yes | **yes** | Draft. Open for the rep (`PIM_ESSLock.OPEN`). |
| `Incomplete` | yes | | Draft. Open (unlocked). Set at **insert** by the older back-office create stack (`PIM_BackOfficeESSController.cls:540`): "received but not yet keyed in full". The back-office stack wired to the Visit pages (`PIM_BackOfficeEssCreateController`) inserts `New` (`INITIAL_ESS_STATUS`, line 246), then `syncEssStatus` moves it to `Incomplete` once the Order has lines and back to `New` when it has none (line ~2417). Also set **client-side** by the rep Hub on the first saved line (`New` → `Incomplete`, plus `Started_Online__c`/`Started_Offline__c`; `markEssStartedOnce` in `pim_essHubOnline.js` / the offline draft in `pim_essHubOffline.js`). No Apex or flow makes that move. |
| `Submitted` | yes | | Submitted. Locked. Starts the whole post-submit pipeline. |
| `PO Pending` | yes | | Post-submit PO status. Locked. Splittable. |
| `PO Discrepancy` | yes | | Post-submit PO status. Locked. Splittable. |
| `PO Processed` | yes | | Invoiced. Locked. Split refused. Fires the `N_ESS_09` notice. |
| `ESS Closed` | yes | | Invoiced or closed. Locked. Split refused. Release is **not** refused. |
| `Discard` | yes | | Terminal. Nothing more goes to SAP. Locked. |
| `Inventory Discrepancy` | **inactive** | | Legacy value. Still in the `SPLITTABLE_STATUSES` set in code. |
| `Need Rep Response` | **inactive** | | Legacy value. Still in `SPLITTABLE_STATUSES`. |
| `Pending Approval` | **inactive** | | Legacy value. Still in `SPLITTABLE_STATUSES`. |
| `Pending Complaint Submission` | **inactive** | | Legacy value. Still in `SPLITTABLE_STATUSES`. |
| `Pending Customer Setup` | **inactive** | | Legacy value. The Bulk Edit flow's `IsSubmitted` formula treats it as not submitted. |

Holds are **not** statuses in the current design. They are four Visit checkbox flags (section 3), summarised by the formula `ESS_Attention__c`. `PIM_ESSHoldEvaluator` states: "Never reads ESS_Status__c or ESS_Attention__c — the status says where the ESS is, not what it is waiting on."

**What moves the status, from code:**

| Transition | Who or what | Where |
|---|---|---|
| (insert) → `New` | Picklist default, set by the rep ESS create screens | not in scope |
| `New` → `Incomplete` | Rep Hub, first saved line (client-side update / offline draft) | `lwc/pim_essHubOnline` (`markEssStartedOnce`), `lwc/pim_essHubOffline` |
| (insert) → `Incomplete` | Older back-office create stack (keyed sheet) | `PIM_BackOfficeESSController.cls:540` |
| `New` ⇄ `Incomplete` | Back-office hub `syncEssStatus`: `Incomplete` when the Order has lines, `New` when it has none | `PIM_BackOfficeEssCreateController.cls` ~2417 |
| `New`/`Incomplete` → `Submitted` (rep) | Rep Hub, online (`updateRecord`) or offline (`finishEss` draft) | `lwc/pim_essHubOnlineHelper` (`submitEss`), `lwc/pim_essHubOfflineHelper` (`finishEss`) |
| `Incomplete` → `Submitted` (back office) | Back-office ESS hub and create screens. Also stamp `Visit_Submitted_Date__c = Date.today()` | `PIM_BackOfficeESSController.cls:983`, `PIM_BackOfficeEssCreateController.cls:2329` |
| (insert) → copy of the parent's status (split child) | `PIM_ESS_SplitController.performSplit` clones the parent Visit, so the child is **inserted** already carrying the parent's status (for example `Submitted`) | `PIM_ESS_SplitController.cls` |
| any → `Discard` | Back office, through the `Discard ESS` quick action (screen flow `PIM_ESS_Discard`) | `flows/PIM_ESS_Discard` |
| → `PO Pending` / `PO Discrepancy` / `PO Processed` / `ESS Closed` | **Nothing in this source writes these values.** No Apex, LWC or flow assigns them; a grep for both quote styles finds them only in the split controller's read-only sets. The `PIM_ESSLock` header calls them "the hand-set PO statuses", which is back office's job. Boomi/SAP status-back is also plausible. **UNVERIFIED.** Note the conflict: the Discard flow's description says Discard is "The only way the status is changed by hand; the field is read-only on every Visit page." | outside this source |

Nothing in code ever moves a Visit **off** `Submitted` and back again. `PIM_ESSSubmitHandler` relies on this for idempotency (D28).

```mermaid
stateDiagram-v2
    state "New (default)" as New
    state "Incomplete" as Incomplete
    state "Submitted" as Submitted
    state "PO Pending" as POPending
    state "PO Discrepancy" as PODisc
    state "PO Processed" as POProc
    state "ESS Closed" as Closed
    state "Discard" as Discard

    [*] --> New : ESS created
    New --> Incomplete : first line saved (rep Hub)
    [*] --> Incomplete : back-office keyed sheet (inserted Incomplete)
    New --> Submitted : rep submits (Hub online/offline)
    Incomplete --> Submitted : rep or back office submits
    Submitted --> POPending : set outside this source, UNVERIFIED (hand edit or Boomi)
    Submitted --> PODisc : set outside this source (UNVERIFIED)
    POPending --> POProc : set outside this source (UNVERIFIED)
    PODisc --> POProc : set outside this source (UNVERIFIED)
    POProc --> Closed : set outside this source (UNVERIFIED)
    New --> Discard : Discard ESS (back office)
    Incomplete --> Discard : Discard ESS (back office)
    Submitted --> Discard : Discard ESS (back office)
    POPending --> Discard : Discard ESS
    PODisc --> Discard : Discard ESS
    POProc --> Discard : Discard ESS
    Closed --> Discard : Discard ESS
    Discard --> [*]

    note right of Submitted
      Holds are flags, not statuses:
      Has_Inventory_Discrepancy__c, Has_New_Hospital__c,
      Has_Complaint_Pending__c, Has_Pending_Address_Review__c
    end note
    note left of New
      Inactive legacy values (never set by code):
      Inventory Discrepancy, Need Rep Response,
      Pending Approval, Pending Complaint Submission,
      Pending Customer Setup
    end note
```

The Discard flow allows the transition from **any** status ("at any point in the ESS life cycle"). It only short-circuits when the Visit is already `Discard`. The arrows between the PO statuses are illustrative only: no code enforces their order.

**What each status change triggers:**

| Status becomes | Automation that fires |
|---|---|
| `Submitted` (update only) | `PIM_VisitTrigger` after update: `PIM_BackOfficeNotificationService.notifyEssSubmit` (`N_ESS_02` bell to the rep) and `PIM_ESS_ReportController.publishOnSubmit`, which publishes `ESS_Submitted__e`. Flow `PIM_ESS_Approval_Request_on_Submit`. Flow `PIM_ESS_Hold_New_Customer_Notice`, if `Has_New_Hospital__c = true`. `PIM_ESSLock.onVisitUpdate` registers the Visit as `submittedNow`. |
| `Discard` | Flow `PIM_ESS_Approval_Recall_on_Discard`. Every later send checks for `Discard` and skips (the submit handler, `raiseRequests`, the release buttons). |
| `PO Processed` | Flow `PIM_ESS_PO_Processed_Notice` (`N_ESS_09` to the Visit owner). |

---

### 2. Submit pipeline, step by step

#### 2.0 Overview (two transactions plus asynchronous work)

```mermaid
sequenceDiagram
    autonumber
    participant Rep as Rep / Back office (submitter)
    participant V as Visit (txn 1)
    participant F1 as Flow PIM_ESS_Approval_Request_on_Submit
    participant APR as PIM_ESS_Replenishment_Approval__c
    participant AW as Approval flow PIM_ESS_Replenishment_Approval
    participant EV as ESS_Submitted__e (PublishAfterCommit)
    participant H as PIM_ESSSubmitHandler (Automated Process)
    participant PDF as Flow ESS_Summary_PDF_on_Submit
    Rep->>V: ESS_Status__c = 'Submitted'
    V->>V: PIM_ESSLockOnVisit (before update): submittedNow += Visit
    V->>V: PIM_VisitTrigger after update: N_ESS_02 bell, publishOnSubmit()
    V->>F1: after-save, ESS_Status__c changed to Submitted
    F1->>APR: PIM_ESSApprovalRequest.run (as submitter), insert approval, lines 'Pending'
    APR->>AW: record-triggered approval orchestration starts (same txn)
    Note over V,EV: txn 1 commits, then the event is delivered
    EV->>H: Apex trigger PIM_ESSSubmittedTrigger (batch)
    EV->>PDF: Platform-event flow (runs as triggering user)
    H->>H: 0 filter, 0b team + alerts, 1 flags, 2 Billing row, 3 replenishment, 4 ESSDemo row
```

#### 2.1 Transaction 1: the status save (runs as the submitter)

1. **Before update: `PIM_ESSLockOnVisit` → `PIM_ESSLock.onVisitUpdate`.** If the old status is open (`null`/`New`/`Incomplete`) and the new one is not, the Visit Id goes into the static `submittedNow`. Every write to that Visit, its lines and its Visitors in the same transaction then passes the lock. This is how the approval flow's line stamping succeeds inside the submit.
2. **Before update: `PIM_VisitTrigger` → `PIM_VisitTriggerHandler.handleBeforeUpdate`.** Audit only (switch `PIM_AuditSubmit`); it does nothing for an ESS.
3. **After update: `PIM_VisitTrigger` → `handleAfterUpdate`.** For each Visit where `ESS_Status__c == 'Submitted' && old != 'Submitted'`:
   - `PIM_BackOfficeNotificationService.notifyEssSubmit(visits)` sends setting `N_ESS_02` (the bell to the Visit owner; template `PIM_ESS_Submitted_Rep`).
   - `PIM_ESS_ReportController.publishOnSubmit(ids)` publishes one `ESS_Submitted__e` per Visit, with `ESS_Id__c = String.valueOf(visitId)`. A static `publishedIds` set dedupes within the transaction. Publish failures go to `PIM_AppLogger.logDatabaseErrors`. Exceptions are caught and logged, **never rethrown**, so they cannot block the submit.
   - This trigger path has **no** `Trigger_Configuration__mdt` gate. The `PIM_VisitTrigger` switch gates only after-insert sharing.
4. **After-save flow `PIM_ESS_Approval_Request_on_Submit`.** Visit, Update, entry `ESS_Status__c = 'Submitted'`, `doesRequireRecordChangedToMeetCriteria = true`. It calls `PIM_ESSApprovalRequest.run([$Record.Id])` in the current transaction (see section 4). On a fault it creates a `PIM_Error_Log_Event__e` (`PIM_Class_Name__c = 'PIM_ESS_Approval_Request_on_Submit'`, `PIM_Method_Name__c = 'Raise_Approval'`, `PIM_Severity__c = 'Error'`, `PIM_Category__c = 'Exception'`). Because it is **update-only**, a split child (inserted already `Submitted`) does not raise a new approval; its lines carry the parent's approval lookup.
5. **After-save flow `PIM_ESS_Hold_New_Customer_Notice`.** Visit, Update, `ESS_Status__c = 'Submitted'` AND `Has_New_Hospital__c = true`, changed to meet criteria. It sends `PIM_NotificationService` setting `N_ESS_06a` to `$Record.OwnerId`.
6. Transaction 1 commits. `ESS_Submitted__e` is `PublishAfterCommit` and `HighVolume`, so the event is delivered **only if** the submit commits.

#### 2.2 Transaction 2: `ESS_Submitted__e` subscribers

There are two independent subscribers:

**(a) Flow `ESS_Summary_PDF_on_Submit`** (platform-event-triggered, `flowRunAsUser = TriggeringUser`). It calls the invocable `PIM_ESS_ReportController.initiatePDF_Generate` (label `Initiate PDF Generation`) with `visitId = $Record.ESS_Id__c`. This stages the signature and enqueues a Queueable that renders VF `PIM_ESS_SummaryReport` and files `ESS # <number>_v1` on the Visit. The filing is followed by `N_ESS_20`, which emails the rep with the PDF attached. The PDF internals belong to another section. This flow runs for split parents and children too, because the split publishes the event for both.

**(b) Apex trigger `PIM_ESSSubmittedTrigger`** (`after insert` on `ESS_Submitted__e`) → `PIM_ESSSubmitHandler.handle(Trigger.new)`. It runs as the **Automated Process** user. The class is `without sharing`. No `PlatformEventSubscriberConfig` exists for this trigger in source (the only one is for `PIM_NotificationEventTrigger`), so batch size and running user are platform defaults. **UNVERIFIED** whether the target org has one.

Steps inside `PIM_ESSSubmitHandler.handle`, verbatim behaviour:

| Step | What it does | Records and fields written (exact values) |
|---|---|---|
| **0 Filter** | Parses `ESS_Id__c` and keeps only Visit Ids (legacy `Inventory_Movement__c` ids are dropped). Queries Visits `WHERE Id IN :ids AND Has_Been_Split__c = FALSE AND ParentVisitId = NULL AND ESS_Status__c != 'Discard'`. A split parent, a split child, or a Visit discarded before delivery is skipped entirely. | none |
| **0b Team** | `stampTeam`: for Visits with a blank `FSO_Team__c`, reads `Contact WHERE Field_Inventory_User__c IN :ownerIds AND FSO_Team__c != NULL`. When the owner's Contacts agree on one team, it sets `Visit.FSO_Team__c` (expected values East / Central / West; the field is free **Text**). If the Contacts disagree, or there is no Contact, it stays blank and the ESS shows in the "No Team" list. `Database.update(..., false)`; a failure is logged with `System.debug` only. | `Visit.FSO_Team__c` |
| **0b Alerts** | `PIM_BackOfficeNotificationService.notifySubmitted(visits)`: the FSO team's back office (`N_ESS_01`, bell) and co-owners whose travel stock is on a line (`N_ESS_02b`, bell and email). The team comes from public group `PIM_FSO_<team>`; an empty or missing group means **all** back office. Exceptions are logged via `PIM_AppLogger.logException` and never block. | notifications only |
| **1 Flags** | Queries lines `WHERE Order.Visit__c IN :ids AND (Unrecognized_Inventory__c = TRUE OR Is_Unknown_Barcode__c = TRUE OR Item_Number__c = NULL OR Version_SKU_Product__c = NULL OR Reason_For_Charge__c IN ('Complaint – Charge','Complaint – No Charge') OR Reason_For_Charge__c = 'Demo In Field (Non-sterile use)' OR (Replenish_Item__c = TRUE AND has_new_address__c = TRUE))`. **Set-only, never cleared here.** `Database.update(flagged, false)`. A Visit whose flag save fails is **removed** from steps 2–4, because sending with a flag unsaved would skip a hold. | `Visit.Has_Inventory_Discrepancy__c = true`, `Visit.Has_Complaint_Pending__c = true`, `Visit.Has_Pending_Address_Review__c = true` (rules in section 3). Records that the Visit has a demo line (in memory). |
| **Lock** | `SELECT Id, Visit__c FROM Order WHERE Visit__c IN :ids FOR UPDATE`. Release Billing can race this event. Then `sent()` reads existing log rows and `PIM_ESSHoldEvaluator.evaluate()` reads the holds. | none |
| **Per Visit** | Skips a Visit with no ESS Order. Limit guard: if fewer than `2 × soqlPerVisit` (starts at 5) SOQL or `2 × dmlPerVisit` (starts at 8) DML remain, it **returns**, and the platform redelivers from the last `setResumeCheckpoint(e.ReplayId)`. Each Visit runs `processVisit` behind its **own savepoint**. | |
| **2 Billing** | `if (!h.ztaZtr && !sent.contains('Billing'+vId))` inserts `visitRow(v,'Billing')`. An ESS whose lines all go to MIGO still gets one. | `PIM_Integration_Log__c`: `Object__c='Visit'`, `Object_Record_Id__c=<Visit Id>`, `Business_Process_Name__c='Billing'`, `Data_Operation__c='Insert'`, `Status__c='In Queue'`, `Linked_Reference__c=Visit.SAP_Reference_Number__c` |
| **3 Replenishment** | `PIM_ESSReplenishmentService.raiseRequests(orderIds)` (section 5.4). Lines it skips are logged with `System.debug(WARN)` only; they show as "Not requested — <reason>" on the activity panel. | `ProductRequest`, `ProductRequestLineItem`, `PIM_Integration_Log__c` (`Replenishment`) |
| **4 Demo** | `if (hasDemo && !h.ztb && !sent.contains('ESSDemo'+vId))` inserts `visitRow(v,'ESSDemo')`. Held only by the inventory discrepancy; Billing still goes. | `PIM_Integration_Log__c` with `Business_Process_Name__c='ESSDemo'` (other fields as for Billing) |
| **Error** | Any exception inside `processVisit` → `Database.rollback(sp)`. Only that ESS's Billing, replenishment and Demo rows are lost; the flags from step 1 are already saved. `System.debug(ERROR)` only, **no `PIM_AppLogger` row**. Recovery is manual: back office uses the Release buttons. There is no whole-batch `RetryableException`. | |

`SAP_Reference_Number__c` is a formula: `IF(VisitType.Name = 'Electronic Sticker Sheet', 'Pen_ESS-'+Name, 'Pen_Audit-'+Name)`.

**Idempotency and redelivery:**
- Step 0 drops discarded, split and child Visits.
- Step 0b keeps an existing team.
- Step 1 only sets flags. Gotcha: flags 1 and 3 read line facts that never change, so a redelivered event after back office cleared one would set it again. This is accepted (D28) because nothing moves a Visit off `Submitted` and back.
- Steps 2 and 4 check `sent()` under the Order `FOR UPDATE` lock. `Key__c` is **not** unique, so the existence check is the only guard. `sent()` reads `PIM_Integration_Log__c WHERE Business_Process_Name__c IN ('Billing','ESSDemo','Split') AND Object__c='Visit' AND Object_Record_Id__c IN :ids`.
- Step 3 skips lines already on a `ProductRequestLineItem.Order_Product__c`.
- Alerts in step 0b **are** re-sent on redelivery (accepted).

**Running user summary:**

| Piece | Runs as | Sharing |
|---|---|---|
| Visit triggers and the lock | the submitter | lock is `without sharing` |
| `PIM_ESSApprovalRequest` (via flow) | the submitter (rep, or back office keying for a rep) | `without sharing` |
| `PIM_ESSSubmitHandler` | Automated Process | `without sharing` |
| `ESS_Summary_PDF_on_Submit` | triggering user | flow default |

---

### 3. Holds / flags

There are four Visit checkboxes, all `default false`. Their labels are the indicator text. `ESS_Attention__c` (Text formula) shows the highest-priority flag:

```
IF( Has_Inventory_Discrepancy__c,  "1 · Inventory Discrepancy",
IF( Has_New_Hospital__c,           "2 · New Customer Setup",
IF( Has_Complaint_Pending__c,      "3 · Pending Complaint",
IF( Has_Pending_Address_Review__c, "4 · Pending Review",
    NULL ))))
```

| # | Field (label) | Set when | Set by | Cleared by | Effect (hold) |
|---|---|---|---|---|---|
| 1 | `Has_Inventory_Discrepancy__c` (Inventory Discrepancy) | Any line has `Unrecognized_Inventory__c = true`, `Is_Unknown_Barcode__c = true`, a blank `Item_Number__c` (FG #) or a null `Version_SKU_Product__c` (`isInventoryDiscrepancy`, added 2026-10-19) | `PIM_ESSSubmitHandler` step 1 (set-only) | **Only** the `Inventory fixed — release` button (`releaseReplenishment(ids, true)`, write 1). It does **not** recheck the line flags. Back office could also untick it by hand (field-level access permitting; **UNVERIFIED**). | `ztb` = true: **no replenishment at all** for the whole ESS, **no ESSDemo row**. Also `ztaZtr` = true: **no Billing row**. Release Billing and Release Replenishment are refused. Split is refused. Fires flow `PIM_ESS_Hold_Inventory_Notice` (`N_ESS_05` bell to the owner) when it becomes true. |
| 2 | `Has_New_Hospital__c` (New Customer Setup) | The ESS was created for a hospital that is not yet a customer (placeholder Account) | `PIM_EssCreateOnlineController` at Visit **create** (`Has_New_Hospital__c = true`), driven by `pim_essCreate` | Back office by hand, after swapping the real Account on (`PIM_ESSReleaseController` comment: "back office unticks flag 2 or 3 by hand first") | `ztaZtr`: **no Billing row**; Release Billing is refused. Replenishment is **not** held. Split is refused. Fires flow `PIM_ESS_Hold_New_Customer_Notice` (`N_ESS_06a`) when the status becomes `Submitted` with this flag true. |
| 3 | `Has_Complaint_Pending__c` (Pending Complaint) | Any line has `Reason_For_Charge__c` of `Complaint – Charge` or `Complaint – No Charge` (en-dash) | `PIM_ESSSubmitHandler` step 1 | Back office by hand, once the complaint is filed | `ztaZtr`: **no Billing row**; Release Billing is refused. Replenishment is not held. Split is refused. |
| 4 | `Has_Pending_Address_Review__c` (Pending Review) | Any line with `Replenish_Item__c = true AND has_new_address__c = true` | `PIM_ESSSubmitHandler` step 1 | `releaseReplenishment` write 3: cleared when no held owner group remains after a press (`v.Has_Pending_Address_Review__c && o.skipped.isEmpty()`) | **Indicator only.** The real gate is the **line** flag `OrderItem.has_new_address__c`: `raiseRequests` skips any line where it is true. Split is refused while this flag is true. |

**Line-level gates on replenishment** (`raiseRequests` SOQL): `Replenish_Item__c = TRUE AND (Needs_Approval__c = FALSE OR PIM_Approval_Status__c = 'Approved') AND has_new_address__c = FALSE AND Id NOT IN (SELECT Order_Product__c FROM ProductRequestLineItem ...)`.

**Hold evaluator (`PIM_ESSHoldEvaluator.evaluate`)**: one query, no DML.
- `ztb = Has_Inventory_Discrepancy__c`
- `ztaZtr = Has_Inventory_Discrepancy__c || Has_New_Hospital__c || Has_Complaint_Pending__c`

`awaitingApproval(l) = l.Needs_Approval__c && PIM_Approval_Status__c NOT IN ('Approved','Rejected')`. This counts lines that are not yet stamped (blank status) as waiting.

**Where holds are evaluated:** only at the point a document would be created: the submit handler (Billing, Demo), `raiseRequests` (every caller), Release Billing, and the split guard. Nothing re-evaluates automatically when a flag is cleared by hand. Clearing flag 2 or 3 does **not** send Billing; back office must press **Release Billing**.

**Spec drift (do not copy):** `Specs/ESS_INVENTORY_FLAGS_2026-11-22.md` cites `discrepancyCauses` and a MIGO BPM `ESSOpenOrUnused`. Neither exists in this source: the BPM picklist has no `ESSOpenOrUnused`, and the handler's method is `isInventoryDiscrepancy`. The spec's open points remain valid as gotchas:
- Line flags are client-computed and never rechecked server-side.
- After "Inventory fixed — release", a `notInStock` line (`Unrecognized_Inventory__c = true`) **can** be replenished, because the ZTB query does not filter on line flags.
- An offline line draft that syncs after the Submitted draft is refused by `PIM_ESSLock` and lost.

---

### 4. Approvals

#### 4.1 When an approval is required (line level)

- `OrderItem.Needs_Approval__c` is a plain **Checkbox** (default false), **not** a formula. The rep's add-products screens set it on save: `Needs_Approval__c: Boolean(replenish) && meta.needsApproval` (`lwc/pim_essAddProductsOnline` ~L1955, `lwc/pim_essAddProductsOffline` ~L1572). The reason table lives in `lwc/pim_essLibModel/pim_essLibModel.js` (`REASON_FOR_CHARGE`):

| `Reason_For_Charge__c` (verbatim) | charges | needsApproval |
|---|---|---|
| `Opened/Unused - No Charge` | false | **true** |
| `Invoice at Best Price - Charge` (default reason) | true | false |
| `Complaint – Charge` | true | false (logs a complaint) |
| `Complaint – No Charge` | false | false (logs a complaint) |
| `Demo In Field (Non-sterile use)` | false | **true** |
| `Evaluation - No Charge` | false | **true** |

  Approval gates **only the ZTB replenishment**, never the charge or billing. A line that is not replenished (`Replenish_Item__c = false`) never needs approval. No Apex class and no `pim_essBackOffice*` LWC in source writes `Needs_Approval__c` (grep of all non-test classes: only reads). Whether back-office-keyed ESS lines ever need approval is therefore **UNVERIFIED** (they appear to default to false).
- `OrderItem.PIM_Approval_Status__c` (restricted picklist): `Not Required` | `Pending` | `Approved` | `Rejected`. Blank until stamped.
- `OrderItem.PIM_ESS_Replenishment_Approval__c`: lookup to the approval record (label "ESS Approval").
- `OrderItem.PIM_Approval_Comment__c`: written by the decision screen and the post-decision step. **Not in source** (it appears only in permission sets); it must already exist in the target org.

#### 4.2 Creation: `PIM_ESSApprovalRequest.run(List<Id> visitIds)`

This is the invocable `PIM ESS raise approval`, called by flow `PIM_ESS_Approval_Request_on_Submit` inside the submit transaction, as the submitter. The class is `without sharing` and **never throws**.

1. Lines: `WHERE Order.Visit__c IN :visitIds AND Needs_Approval__c = TRUE AND PIM_ESS_Replenishment_Approval__c = NULL ORDER BY CreatedDate, Id`. A Visit with no such lines gets nothing.
2. Context: the Visit (`Name, AccountId, Account.Name, OwnerId`), the account's **active** `AccountTeamMember`s (`TeamMemberRole, User.Segment__c, User.UserRole.Name`), and the owner User (`Segment__c, IsActive`).
3. Per Visit, behind its own savepoint, with a limit guard (fewer than 30 SOQL or 30 DML left → `PIM_AppLogger.logBusinessValidation` with recovery text, then skip):
   - `approver = approverFor(...)`. If the approver is the submitter or the Visit owner, it becomes `null` (no self-approval).
   - Insert `PIM_ESS_Replenishment_Approval__c` with these fields:
     - `PIM_Visit__c` = Visit
     - `PIM_Area_Director__c` = approver, or blank
     - `PIM_Submitted_By__c` = running user
     - `PIM_Submitted_Date__c` = now
     - `PIM_Email_Summary__c` = an HTML table with columns `Catalog | Qty | TS Owner | Reason for Charge`, one row per line, HTML-escaped. It is capped near 31,000 characters, then a final row `… and N more rows: open the approval to see them.`
     - `PIM_Org_URL__c` = `URL.getOrgDomainUrl()`
     - `OwnerId` = Visit owner when that user is active; otherwise the submitter stays owner.
     - `PIM_Status__c` takes its picklist default, `Pending`.
   - Update every line: `PIM_Approval_Status__c = 'Pending'` and `PIM_ESS_Replenishment_Approval__c = <approval Id>`. This write passes the lock through `submittedNow`.
   - Notification `N_APR_01a` (template `PIM_ESS_Approval_Needed`, a bell) goes to the approver. With no approver, it goes to **all back office** (`PIM_BackOfficeUserSelector.backOffice()`: active holders of custom permission `PIM_Back_Office_ESS_Create`, excluding permission set `PIM_Build_Access`).
   - On an exception: roll back that Visit, then `PIM_AppLogger.logException` with `recover` = `To recover, an admin fixes the cause and runs PIM_ESSApprovalRequest.run(new List<Id>{ '<visitId>' });`. The lines stay unstamped. Their `Needs_Approval__c` is true and their status is not Approved, so they **never ship** until this is fixed.
4. The approval insert starts the approval orchestration flow (4.4) **in the same transaction**. The approver email renders inside that insert from `PIM_Email_Summary__c` and `PIM_Org_URL__c`.

#### 4.3 Approver resolution (`approverFor`): US vs Canada

Inputs: the Visit account's active team members, the rep = Visit owner, and the rep's `User.Segment__c`. **Every step must resolve to exactly one distinct user, or it falls through.**

| Step | Rule (verbatim constants) | Result |
|---|---|---|
| 0 (Canada) | A team member whose `TeamMemberRole` starts with `RM ` (with a trailing space) **and** whose `User.Segment__c == 'Canada (10&20)'`. Exactly one such user. | That RM. "Canada has no Area Director; its RM covers Neuro and Vascular. The hospital decides, not the rep." The code infers "Canadian hospital" from an RM with that segment on the account team; it never reads the Account country. |
| a | Team members with `TeamMemberRole` in `{'AD Neuro','AD Vascular'}`, `User.UserRole.Name` starting with `Area Director`, **and** `User.Segment__c` equal to the rep's segment | That AD |
| b | Only if the rep's own team role on the account contains exactly one of `Neuro` / `Vascular`: an AD with `TeamMemberRole == 'AD ' + therapy` and a user role starting with `Area Director` | That AD |
| c | Otherwise | `null` → the back-office queue `PIM_ESS_Approval_Fallback` |

- SVPs are never chosen: the user role must start with `Area Director`.
- The approver is never the submitter or the owner, so an RM's own ESS goes to the queue.
- An account with no team (for example the new-hospital placeholder account) → queue.
- Role names are matched as **text**. A renamed role silently routes approvals to the queue.

#### 4.4 The approval process: flow `PIM_ESS_Replenishment_Approval`

- **`processType = ApprovalWorkflow`**: a Flow Approval Process, built on the orchestration engine (`orchestratedStages`). It is **not** a classic Approval Process. It is record-triggered: `PIM_ESS_Replenishment_Approval__c`, **Create**, `RecordAfterSave`. Status `Active`. API 65.0.
- Formulas:
  - `ApproverRef = IF(OR(ISBLANK(PIM_Area_Director__c), NOT(PIM_Area_Director__r.IsActive)), "PIM_ESS_Approval_Fallback", PIM_Area_Director__r.Username)`
  - `FallbackQueue = "PIM_ESS_Approval_Fallback"`
- Stages:
  1. **`Area_Director`** ("Area Director"). Step `AD_Approval` ("Area Director approval"): `actionType = stepApproval`, `stepSubtype = ApprovalStep`, `actionName = PIM_ESS_Approval_Work_Guide`, assignee = `ApproverRef` (a username, or the queue developer name), `assigneeType = Resource`. Inputs: `ActionInput__CustomEmailSubject = EmailSubject`, `ActionInput__CustomEmailBody = EmailBody`, `ActionInput__RecordId = $Record.Id`. Step description: "Decide each line on the approval record, or reply APPROVE or REJECT to the email to decide every line at once." Connector → `After_Decision`. **faultConnector → `Back_Office`** ("a fault must never continue to stage 3, or the submission ends Approved with no decision").
  2. **`Back_Office`** ("Back office"). Used only on a fault in stage 1. Step `Back_Office_Approval` ("Back-office approval"), the same as stage 1 but assigned to `FallbackQueue`. → `After_Decision`.
  3. **`After_Decision`** ("After decision"). Step `Post_Decision`: `actionType = stepBackground`, `stepSubtype = BackgroundStep`, `actionName = PIM_ESS_Approval_Post_Decision` (an autolaunched flow), input `recordId = $Record.Id`.
- Approver email (text templates in the flow):
  - **Subject:** `APPROVAL NEEDED: {!$Record.PIM_ESS_Owner_Name__c} Replenishments for ESS {!$Record.PIM_Visit__r.Name}`
  - **Body (HTML):** `<p>{!$Record.PIM_ESS_Owner_Name__c} has submitted TS usage with no-charge reasons for ESS {!$Record.PIM_Visit__r.Name}. Your approval is needed to release their replenishments. Please review.</p>{!$Record.PIM_Email_Summary__c}<p>To approve all items, reply to this email with "APPROVE", "APPROVED," or "YES". To only approve partial replenishment, act on <a href="{!$Record.PIM_Org_URL__c}/{!$Record.Id}">this approval request</a> in app (mobile app: ESS Approvals → Waiting for me).</p>`
  - The email is sent by the platform from the **Automated Process user's email address** (Process Automation Settings, runbook H6). It does **not** use the `PIM_Notification_Setting__mdt` From Address.
  - `PIM_ESS_Owner_Name__c` is a formula on the approval: `PIM_Visit__r.PIM_Owner_Name__c`. `Visit.PIM_Owner_Name__c` is **not in source**, so it must exist in the target org.
- Email reply decisions need **Email Approval Response** enabled (runbook H6).
- Work Guide screen flow `PIM_ESS_Approval_Work_Guide` (`processType = Flow`): the screen the approval step names, shown only if someone opens the item in the Work Guide. Display text `To approve or reject line by line, open the approval record instead.` Radio `Decision` (required) with choices `Approve every line still waiting` (value `Approve`) and `Reject every line still waiting` (value `Reject`), plus `Comments (optional)`. Outputs: `approvalDecision`, `approvalComments`. It writes no lines itself; the post-decision step finalises them.

#### 4.5 Reminders: flow `PIM_ESS_Approval_Reminder`

- A **scheduled** flow on `PIM_ESS_Replenishment_Approval__c` with `PIM_Status__c = 'Pending'`. Daily, start 2026-10-01 15:00:00Z. API 64.0.
- It reads `PIM_Notification_Setting__mdt` `N_APR_02` (fields `PIM_Active__c`, `PIM_Email_Template__c`, `PIM_Remind_After_Hours__c`). If `PIM_Active__c` is not true, it stops (a missing record means off).
- It reads `ApprovalWorkItem WHERE RelatedRecordId = $Record.Id AND Status = 'Assigned' AND CreatedDate <= NOW() - (PIM_Remind_After_Hours__c/24)`.
- For each work item assigned to a **User** (`LEFT(AssignedToId,3) = '005'`), it calls the Apex action `PIM_NotificationService` (`settingKey = 'N_APR_02'`, `recipientId = AssignedToId`, `recordId = $Record.Id`). Work items assigned to the queue are **not** reminded.
- Templates: `PIM_ESS_Approval_Reminder` (email; subject `REMINDER - APPROVAL NEEDED: {{{PIM_ESS_Replenishment_Approval__c.PIM_ESS_Owner_Name__c}}} Replenishments for ESS {{{PIM_ESS_Replenishment_Approval__c.PIM_ESS_Number__c}}}`; no reply-to-approve line) and `PIM_ESS_Approval_Reminder_Bell` (bell). The setting-to-template mapping is held in the CMDT record (not in source), so it is **UNVERIFIED**.
- `PIM_SendTemplateEmail` (the invocable `PIM Send Template Email to User`, inputs `templateName`, `recipientId`, `relatedRecordId`) is **not referenced** by any flow or class in source; only its test uses it. It is a legacy helper (renders with `Messaging.renderStoredEmailTemplate`, then sends to a User with `setSaveAsActivity(false)`, logging failures through `PIM_AppLogger`). Recreate it only if you build a flow that emails a User with a template.

#### 4.6 Decision screen: LWC `pim_essApprovalDecision` + `PIM_ESSApprovalDecisionController`

- The LWC is placed on `PIM_ESS_Replenishment_Approval_Record_Page` (flexipage; desktop and phone). Target `lightning__RecordPage`, object `PIM_ESS_Replenishment_Approval__c`. The rep opens the same page and sees the rows read-only.
- **`load(approvalId)`** (not cacheable):
  - Checks `UserRecordAccess.HasReadAccess`, else `You do not have access to this approval.`
  - Returns name, customer, rep (approval owner), status, comments, and **one row per line** (key = OrderItem Id, since Ram 30-Sep) with FG (`Item_Number__c`, else Version SKU or Product2 code), description, reason, source (`LineItem_Owner__r.Name`), catalog (`Product2.ProductCode`), quantity, and requested/waiting/approved/rejected counts.
  - `canDecide` = an open `ApprovalWorkItem` (`Status = 'Assigned'`) exists, AND `mayDecide`, AND at least one line is waiting.
- **`mayDecide`**, in order:
  1. The assignee → yes.
  2. Modify All Data via a permission set → yes.
  3. The submitter or the approval owner → **no** (no self-approval).
  4. A member (direct, or through one level of group nesting) of queue `PIM_ESS_Approval_Fallback`, or of the assigned queue → yes. Role members are **not** resolved: put users or groups in the queue, never roles.
- **`decide(approvalId, approvedByKey, comments)`**:
  - Errors: `This approval has already been decided. Refresh to see the outcome.`, `This approval is assigned to someone else.`, `Choose approve or reject on every line.`, `No line on this approval is waiting for a decision.`
  - For waiting lines only: value 1 → `Approved`, value 0 → `Rejected`. Every decided line gets `PIM_Approval_Comment__c = comments`. The update runs with `PIM_ESSLock.bypass = true` and resets it in a `finally`.
  - It then closes the work item through the standard invocable action `reviewApprovalWorkItem` (`approvalWorkItemId`, `approvalDecision` = `Approve` if any line was approved, else `Reject`, and `comments`). If the close fails, it rolls back the lines, logs, and throws `The decision was not saved: <error>`.
  - It writes **nothing else**. The approval status follows "~6 s later" from the post-decision step.
- UI text: toggle `Approve`/`Reject`, `Comments (optional)`, `Submit decision`, a summary such as `Approving N of M lines.` / `Rejecting every line.`, and after saving `Decision saved. The approval status updates in a few seconds.`

#### 4.7 Post-decision: `PIM_ESS_Approval_Post_Decision` → `PIM_ESSApprovalPostDecision.run`

- The autolaunched flow (input `recordId`) is the orchestration's background step. It calls the invocable `PIM ESS approval post-decision` and runs after **every** decision path (screen, email reply, native work-item list or mobile, back office). It does **not** run after a recall. It runs as Automated Process (probed).
- **`run`** reads `ApprovalWorkItem WHERE RelatedRecordId IN :ids AND ApprovalSubmission.Status = 'InProgress' AND Status IN ('Approved','Rejected')`. Anything other than exactly one item → `logBusinessValidation('Expected one decided work item on the open submission, found N. Nothing changed. To recover, an admin runs PIM_ESSApprovalPostDecision.apply(...) in anonymous Apex.')`.
- **`apply(approvalId, decision, comments, decidedAt)`**:
  - Savepoint A: lines on the approval with `PIM_Approval_Status__c == 'Pending'` get `= decision` (`Approved`/`Rejected`) and `PIM_Approval_Comment__c = comments`. Lines in `Not Required` (discarded) are untouched, so a late decision never ships a discarded ESS. A line already decided (by the screen, or by an earlier submission) is never re-decided.
  - It then counts approved and rejected lines → `PIM_Status__c` = `Approved` | `Rejected` | `Partially Approved`, `PIM_Decision_Date__c = ReviewedDate ?? now`, `PIM_Decision_Comments__c = comments`.
  - Savepoint B: `PIM_ESSReplenishmentService.raiseRequests(<every OrderId the approval's lines sit on>)`. This is a **second** replenishment for the newly approved lines; the first request is never reopened. Holds still apply: a held ESS raises nothing.
  - A failure in B keeps the decision; back office uses the release buttons.
- The line update inside `apply` does **not** set `PIM_ESSLock.bypass`. It passes the lock because the running user is Automated Process.

#### 4.8 Recall: `PIM_ESSApprovalRecall`

The switch is `Trigger_Configuration__mdt` `PIM_ESSApprovalRecall` (fail-closed: missing means no recall). There are two entry points:

- **`onDiscard(visitIds)`**: the invocable `PIM ESS recall approval on discard`, called by flow `PIM_ESS_Approval_Recall_on_Discard` (Visit, Update, `ESS_Status__c = 'Discard'`, changed to meet criteria). Every line on the ESS that has an approval: `Pending` → `Not Required`, **keeping the lookup**. The update runs under `PIM_ESSLock.bypass = true`. Then `recallIfEmpty` runs on **all** of those approvals, so a re-run after a failed recall still finds them.
- **`onDelete(deletedLines)`**: trigger `PIM_ESSRecallOnOrderItem` (after delete). Deleted lines that were `Pending` with an approval → `recallIfEmpty`. A partial delete leaves the approval for the AD to decide the remaining lines.
- **`recallIfEmpty`**:
  - For approvals with `PIM_Status__c = 'Pending'` and no line still `Pending`, it finds the latest `ApprovalSubmission`.
  - If that submission is `InProgress`, it calls the standard action `recallApprovalSubmission(approvalSubmissionId)`. If it is already `Recalled`, it just finishes the job.
  - Then `PIM_Status__c = 'Recalled'`, one approval at a time, each behind its own savepoint.
  - If it cannot recall (no submission, a submission in another status, an action error, or the limit guard): `Not recalled: <why> It still waits with nothing to decide. An admin recalls its approval submission by hand.`
- No replenishment is raised after a recall. Approved and Rejected lines are never touched. It never throws (`PIM_AppLogger` only).

#### 4.9 Approval record status values (`PIM_Status__c`)

| Value (verbatim) | Set by |
|---|---|
| `Pending` | Picklist default at insert |
| `Approved` / `Rejected` / `Partially Approved` | `PIM_ESSApprovalPostDecision.apply` |
| `Recalled` | `PIM_ESSApprovalRecall.recallIfEmpty` |

```mermaid
stateDiagram-v2
    state "Pending" as P
    state "Approved" as A
    state "Rejected" as R
    state "Partially Approved" as PA
    state "Recalled" as RC
    [*] --> P : PIM_ESSApprovalRequest insert (on submit)
    P --> A : post-decision, all decided lines approved
    P --> R : post-decision, none approved
    P --> PA : post-decision, mix
    P --> RC : Discard, or delete of last waiting line (recall)
```

List views on the object:
- `PIM_All_Pending` (Status = Pending)
- `PIM_Waiting_For_Back_Office` (`PIM_Area_Director__c` equals blank AND Status = Pending: the approvals routed to the queue)
- `PIM_Waiting_For_Me` (`PIM_Is_Mine__c` = true, Status = Pending). `PIM_Is_Mine__c` is the formula `PIM_Area_Director__c = $User.Id`.

---

### 5. Release, Split, Discard, Regenerate PDF

All of these actions are on the Visit record page (`flexipages/Visit_Record_Page3` and `Visit_Record_Page6`, both labelled "Visit Record Page"). The source does not say which page is activated for which app, profile or record type (no assignment found in `applications/` or `objects/Visit`; **UNVERIFIED**). Visibility rules below are read from **Page3**. **Page6 differs:** it holds the same actions but drops the `Record.Type__c = 'Electronic Sticker Sheet'` criterion (Release x3, Split, Discard, Bulk Edit are `formFactor = Large AND PIM_Back_Office_ESS_Create`; Regenerate is the same plus status ≠ `New`/`Incomplete`; `Discard_ESS_Rep` is `Is_My_ESS_Visit__c = Yes AND not back office AND status New or Incomplete`). The `Edit` standard action is shown only with `PIM_ESS_Back_Office` on both pages.

| Action (label) | Type and target | Visibility rule on page |
|---|---|---|
| `Release Billing` (`Visit.PIM_ESS_Release_Billing`) | LWC `pim_essReleaseBilling` (ScreenAction) | `$Client.formFactor = Large` AND `$Permission.CustomPermission.PIM_Back_Office_ESS_Create = true` AND `Record.Type__c = 'Electronic Sticker Sheet'` |
| `Release Replenishment` (`Visit.PIM_ESS_Release_Replenishment`) | LWC `pim_essReleaseReplenishment` | same |
| `Inventory fixed — release` (`Visit.PIM_ESS_Inventory_Fixed_Release`; em-dash) | LWC `pim_essReleaseInventoryFixed` | same |
| `Split ESS` (`Visit.Split_ESS`) | LWC **`pimEssSplit`**: **not in source** | same |
| `Discard ESS` (`Visit.Discard_ESS`) | Screen flow `PIM_ESS_Discard` | same |
| `Regenerate PDF` (`Visit.Regenerate_ESS_PDF`) | Screen flow `PIM_ESS_Regenerate_PDF` | Large AND `PIM_Back_Office_ESS_Create` AND `ESS_Status__c` ≠ `New`, ≠ `Incomplete`, ≠ `Discard` AND Type = ESS |
| `Bulk Edit Lines` (`CustomButton.Visit.Bulk_Edit_ESS_Lines`) | URL button `/flow/PIM_ESS_Bulk_Edit_Lines?recordId={!Visit.Id}&retURL=/{!Visit.Id}` | Large AND `PIM_Back_Office_ESS_Create` AND Type = ESS |
| `Discard_ESS_Rep` (`Visit.Discard_ESS_Rep`) | **quick action not in source** | `Is_My_ESS_Visit__c = 'Yes'` AND `PIM_Back_Office_ESS_Create = false` AND (status `New` OR `Incomplete`) AND Type = ESS |

`Visit.Type__c` (used by every rule) is **not in source** and must exist in the org. `Is_My_ESS_Visit__c` is in source. All back-office actions are desktop-only (formFactor Large).

#### 5.1 Release LWCs (shared inner component `pim_essRelease`)

- Each quick action is its own bundle, because a quick action cannot pass a mode. Each wrapper renders `<c-pim_ess-release record-id={recordId} mode="billing|replenishment|inventory" onclose={close}>` and closes with `CloseActionScreenEvent`.
- Modes (verbatim text):
  - **billing**: header `Release Billing`; intro `Sends the billing (ZTA and ZTR) for this ESS to SAP.`; button `Release`.
  - **replenishment**: header `Release Replenishment`; intro `Sends the replenishment for every owner below that is ready. An owner that is not ready stays held.`; button `Release`.
  - **inventory**: header `Inventory fixed — release`; intro `Confirm the lines on this ESS are corrected. This clears the inventory discrepancy and sends the replenishment, including every owner below that is ready.`; button `Confirm and release`.
- Non-billing modes first call `getReleaseStatus(visitId)`. It shows the table "Owners waiting on a new address" (columns `Travel stock | Owner | BP number | Ready`), with Ready = `notReady()` text or `Ready`.
- After a press: `notifyRecordUpdateAvailable`, then result sentences: `Billing sent to SAP.`, `Released: <locations>.`, `Still waiting: <loc> — <why>`, `<loc>: N line(s) waiting for Area Director approval.`, `Also sent: N line(s) not held on an address.`, `Not requested (N): <reasons>`, `Demo (MIGO) request sent to SAP.`, `Nothing to send.`, `Nothing was sent: <error>`.
- Server: `PIM_ESSReleaseController` (`without sharing`). **Permission is checked on the server**: `assertMayRelease()` needs custom permission `PIM_Back_Office_ESS_Create` or Modify All Data, else `Only back office can release to SAP.` (Custom permission `PIM_ESS_Back_Office` is **not** enough; Sales Ops holds it for the read-only Activity tab.) None of the buttons writes `ESS_Status__c`. All refuse `Discard` with `This ESS was discarded — nothing is released.` and a Visit with no Order with `No ESS Order on this Visit.` `ESS Closed` is **not** refused.

#### 5.2 Release Billing: `releaseBilling(visitIds)`

1. `FOR UPDATE` on the Orders (it races the submit handler), then reads the Visits, then `sent()`.
2. Refusals (nothing written):
   - `Billing is held: <labels>.`, where labels are joined by `; `: `Inventory Discrepancy — use Inventory fixed — release first`, `New Customer Setup`, `Pending Complaint`.
   - `Billing was already sent to SAP.` (a `Billing` row exists for this Visit).
   - `This ESS was split after billing went; SAP bills it from the split.` (a `Split` row exists on this Visit).
3. Otherwise it inserts `visitRow(v,'Billing')` (fields as in section 2.2) with `Database.insert(rows,false)`. A row error is reported per Visit in `Outcome.error`.
4. It **clears no flags**: back office unticks flag 2 or 3 by hand first.

#### 5.3 Release Replenishment / Inventory fixed — release: `releaseReplenishment(visitIds, inventoryFixed)`

1. `FOR UPDATE` on the Visits (a late submit event cannot re-set flag 1 underneath). Reads the Orders, the held lines (`Replenish_Item__c = TRUE AND has_new_address__c = TRUE`), the demo lines (`Reason_For_Charge__c = 'Demo In Field (Non-sterile use)'`) and `sent()`.
2. Refusals:
   - `inventoryFixed = true` with flag 1 false → `No inventory discrepancy on this ESS. Use Release Replenishment.`
   - `inventoryFixed = false` with flag 1 true → `Inventory discrepancy open. Use Inventory fixed — release.`
   - Limit guard (fewer than 30 SOQL or DML left) → `Not run: too many ESSs in one press. Press again for this one.`
3. `release()` runs behind **one** savepoint per Visit, set before any write:
   - **write 1** (Inventory fixed only): `Visit.Has_Inventory_Discrepancy__c = false`, saved before the push because `raiseRequests` re-reads the flags.
   - **write 2**: for each held owner group (grouped by `TS_Location__c`) where `notReady()` is null, sets `has_new_address__c = false` on its lines. The push skips any line still flagged. `notReady` texts (verbatim):
     - `These lines have no delivery address. Add one on the ESS, then release again.`
     - `These lines have two delivery addresses for one owner. Keep one, then release again.`
     - `Address rejected.` (`Address.Vetting_Status__c = 'Rejected'`)
     - `Address not yet vetted.` (≠ `Vetted`)
     - `Address not yet in SAP.` (blank `SAP_Business_Partner__c`)
   - `raiseRequests({orderId})`. Created requests are classified as `released` (a held group) or `alsoSent`; skipped lines go to `lineSkips`.
   - If the Visit has a demo line and no `ESSDemo` row exists → insert `visitRow(v,'ESSDemo')`, `demoSent = true`. On Release Replenishment this only fires when the submit handler's row is missing (a rolled-back ESS).
   - **write 3**: if `Has_Pending_Address_Review__c` is true and no group was skipped → set it to false.
   - On any exception, roll back to that savepoint: flag 1 returns and every hold survives. The message goes to `Outcome.error`.
4. A line released from its address hold but then skipped for bad data **keeps** `has_new_address__c = false` (no re-hold). The next press picks it up once fixed.

#### 5.4 Replenishment engine: `PIM_ESSReplenishmentService.raiseRequests(orderIds)`

It has three callers: the submit handler (step 3), the release buttons, and the approval post-decision step. The class is `without sharing`.

1. `FOR UPDATE` on the Orders. An Order is open only if its Visit exists, `!ztb`, and the status is not `Discard`.
2. Line selection, verbatim: `OrderId IN :open AND Replenish_Item__c = TRUE AND (Needs_Approval__c = FALSE OR PIM_Approval_Status__c = 'Approved') AND has_new_address__c = FALSE AND Id NOT IN (SELECT Order_Product__c FROM ProductRequestLineItem WHERE Order_Product__r.OrderId IN :open)`.
3. Per-line skip reasons (verbatim): `No travel-stock Location.`, `No Version SKU.`, `No shipping method.`, `Shipping method "<code>" is not an SAP shipping condition.` (validated against the `ProductRequest.ShipmentType` picklist), `No SAP ship-to BP for the address.` Then whole groups are skipped: `Two shipping methods for one travel-stock Location.`
4. Ship-to BP (`shipToBp`):
   - With a `Replenishment_Address_Ref__c` (a vetted new address), it uses that Address's `SAP_Business_Partner__c`.
   - Otherwise it matches the line's `Replenishment_Address__Street__s/City__s/PostalCode__s` (trimmed, lower-cased) against `Address` rows under the line's own TS Location first, then under the other TS Locations on the same Order. Exactly one distinct BP is required. State and Country are never compared.
5. Grouping is by Order + `TS_Location__c`. One header per group:
   - `ProductRequest`: `RecordTypeId` = DeveloperName `ESS_Replenishment`, `OwnerId = TS_Location__r.OwnerId`, `Order__c`, `DestinationLocationId = TS_Location__c`, `ShipmentType = Shipping_Methods__c`, `Status = 'Submitted'`, `SAP_Ship_To_Number__c = BP`. `ShipToStreet/City/State/PostalCode/Country` come from the Address Ref's **current** text, or else from the line's compound `Replenishment_Address__*` (StateCode/CountryCode).
   - One `ProductRequestLineItem` per OrderItem: `ParentId`, `Product2Id = Version_SKU_Product__c`, `QuantityRequested = 1`, `Order_Product__c = OrderItem.Id`, `Status = 'Requested'`.
   - One `PIM_Integration_Log__c` per header (section 6).
6. `Shipping_Methods__c` values (restricted): `F3`, `F1`, `FC`, `F5`, `F4`, `F7`, `F8`, `FB`. They must also be valid `ProductRequest.ShipmentType` values in the target org, or every line is skipped.

#### 5.5 Split ESS: `PIM_ESS_SplitController` (`with sharing`)

- **Entry:** quick action `Split ESS`, LWC `pimEssSplit`. **That LWC is not in this source tree**: the quick action references a component that does not exist here, so the deploy fails or it must already be in the org. **UNVERIFIED** where it lives. Server methods: `getSplitContext(recordId)` (step 1) and `splitEss(requestJson)` (step 3). The JSON is `SplitRequest` with `sourceVisitId`, `lineIdsToMove`, `visitEdits`, `orderEdits`. Step 2 (line selection) is client-only.
- **Permission:** the `isBackOffice()` checks in both methods are **commented out**. Server-side access therefore rests on:
  - page visibility (`PIM_Back_Office_ESS_Create`);
  - sharing (the class is `with sharing`);
  - `PIM_ESSLock` on the DML (delete and update of lines on a submitted ESS).

  The lock lets through Automated Process, `PIM_Back_Office_ESS_Create`, **or** a profile listed in custom label `PIM_ESS_Split_Profiles` (value `System Administrator, PEN Sales FIM`), or Modify All Data.
- **Guards (`evaluate`), first match wins.** All messages are custom labels prefixed `PIM_Split_`, and their texts are not reproduced here:
  - already a child (`ParentVisitId` set) → `PIM_Split_IsAlreadyAChild`
  - `Has_Been_Split__c` → `PIM_Split_AlreadySplit` / `PIM_Split_AlreadySplitOn` (date format `d MMM yyyy`)
  - blank / `New` / `Incomplete` → `PIM_Split_NotSubmittedYet`
  - `PO Processed` / `ESS Closed` / `Discard` → `PIM_Split_AlreadyInvoiced`
  - not in `SPLITTABLE_STATUSES` → `PIM_Split_StatusNotSplittable`. The set is `Submitted`, `Pending Complaint Submission`, `Inventory Discrepancy`, `Pending Approval`, `Need Rep Response`, `PO Pending`, `PO Discrepancy`.
  - **outstanding issues** (D26): any of the 4 Visit flags (their field labels), or any line `awaitingApproval` (`PIM_Split_AwaitingAreaDirector`) → `PIM_Split_OutstandingIssues`
  - no Order → `PIM_Split_NoOrderYet`
  - Order `Status` not `Draft` → `PIM_Split_OrderNotEditable`
  - fewer than 2 lines → `PIM_Split_SingleLine`
- **`performSplit`**, one savepoint:
  1. Re-read the Visit and Order with row locks, then re-evaluate. Moving all lines is refused with `PIM_Split_MustKeepOneLine`. A stale selection is refused with `PIM_Split_LinesMoved`.
  2. Clone the Visit. These fields are not copied: `parentvisitid, has_been_split__c, split_date__c, split_by__c, report_created__c, ready_to_archieve__c, fim_diff_report__c`. Set `ParentVisitId = source`, copy `Visit_Submitted_Date__c`, apply the user's edits to `AccountId, Hospital_Name__c, Visit_Date__c, TravelStock_Location__c, Patient_Information__c, Case_Detail_Note__c`, then insert. **The child keeps the parent's `ESS_Status__c` and flags** (values that are all false, since the guard requires that). The insert does not fire the approval flow (update-only) or the Order-creation flow (`ParentVisitId` must be blank).
  3. Clone the Order. These fields are not copied: `visit__c, status, activateddate, activatedbyid, ordernumber, orderreferencenumber`. Set `Visit__c = child`, `Status = 'Draft'`, apply edits to `EffectiveDate, Description`, and set AccountId to follow the child. Insert.
  4. Copy the selected OrderItems into the child Order (`OrderItem.OrderId` is create-only, so the moved lines get **new Ids**). Re-point `ProductRequestLineItem.Order_Product__c` to the copies (`without sharing` inner class; `Order_Product__c` is Restrict-delete). Delete the originals. The `PIM_ESSRecallOnOrderItem` trigger runs on the delete, but nothing is `Pending`, because the split is refused while any line waits.
  5. Stamp the source: `Has_Been_Split__c = true`, `Split_Date__c = now`, `Split_By__c = running user`. The stamps are written only if those fields exist.
  6. `PIM_ESS_ReportController.publishOnSubmit({source, child})` publishes `ESS_Submitted__e` for both. The PDF flow renders a PDF for each, with signature and patient blocks suppressed. `PIM_ESSSubmitHandler` **drops both** (`Has_Been_Split__c` / `ParentVisitId` filter).
  7. **Split row:** only if a `Billing` row already exists for the **source** Visit, insert `visitRow(child,'Split')` (`Object_Record_Id__c` = the **child** Visit, `Linked_Reference__c` = the child's `SAP_Reference_Number__c`). SAP gets a shell ZTR for it. With no Billing row yet, nothing is written here, and each ESS bills through its own **Release Billing**.
  8. Returns the child Visit Id and Name, the child OrderNumber, the account name, and the moved and remaining counts.
- **Errors:** guard refusals → `AuraHandledException`, rolled back, not logged. An unexpected error → rollback, `PIM_AppLogger.logException` (the platform event survives the rollback), then `PIM_Split_Failed` with the cause.
- No new approval is raised for the child. The copied lines keep their `PIM_ESS_Replenishment_Approval__c` lookup, because the clone copies all fields except `orderid`. This is inferred from the `PIM_ESSApprovalRequest` comment "A split child's lines already carry one"; the clone helper's field filter was not read line by line, so **UNVERIFIED** in detail.

#### 5.6 Discard ESS: screen flow `PIM_ESS_Discard`

- **Entry:** quick action `Discard ESS` (`Visit.Discard_ESS`, `type = Flow`). Its description says "Shown only to PIM_Back_Office_ESS_Create holders on the record page."
- **Permission:** page visibility only. The flow itself has **no** permission check. No `runInMode` is set, so it runs in the default context for screen flows, which is user context; `PIM_ESSLock` and field-level security apply. A non-back-office user on a submitted ESS gets the lock error on the Fault screen.
- **Steps:**
  1. `Get_Visit` (Id, Name, ESS_Status__c).
  2. Decision `Already_Discarded`: if the status is `Discard`, show screen `Nothing_To_Do`: `ESS <Name> is already discarded.`
  3. Otherwise show screen `Confirm` ("Discard ESS"): `Discard ESS {!Get_Visit.Name}? Nothing more will be sent to SAP. This can't be undone.`, with the button `Discard ESS`.
  4. `Set_Discard` updates the Visit: `ESS_Status__c = 'Discard'`.
  5. Screen `Done`: `ESS {!Get_Visit.Name} is discarded.`
  6. On a fault: create `PIM_Error_Log_Event__e` (`PIM_Class_Name__c = 'PIM_ESS_Discard'`, `PIM_Method_Name__c = 'Set_Discard'`), then show screen `Could_Not_Discard`: `This ESS was not discarded: {!$Flow.FaultMessage}`.
- **Downstream:**
  - The `PIM_ESS_Approval_Recall_on_Discard` flow recalls the approval (4.8).
  - The submit handler skips the Visit if the event has not run yet.
  - `raiseRequests` and the three release buttons refuse it.
  - Rows already sent to SAP are **not** reversed. No code cancels `ProductRequest`s or log rows.
- There is a separate `Discard_ESS_Rep` action for reps on drafts. It is referenced on the page but **not in source**.

#### 5.7 Regenerate PDF: screen flow `PIM_ESS_Regenerate_PDF` (label "Regenerate ESS PDF")

- **Entry:** quick action `Regenerate PDF`. Visible to back office on non-draft, non-discarded ESSs.
- **Steps:**
  1. Screen `ConfirmText`: `A new version of the PDF will be generated.`
  2. Apex action `PIM_RegeneratePDF.regenerate` (label `Regenerate ESS PDF`, `flowTransactionModel = Automatic`), input `visitId = recordId`.
  3. Decision `Did_it_Work` on `Regenerate.success`. The `Done` screen or the `Could_not_regenerate` screen shows `{!Regenerate.message}`.
- **`PIM_RegeneratePDF`** (`with sharing`; this is the only access control):
  - Renders `PIM_ESS_SummaryReport` with `?nosig=1`, so there is no facility signature block.
  - Files a **new** `ContentVersion` on the Visit with `Title = PIM_ESS_ReportController.buildFileTitle(v)` (the next `_vN`) and `PathOnClient = title + '.pdf'`. Earlier PDFs are never touched.
  - It is synchronous (no DML before `getContentAsPDF`). It never throws; it returns `success`, `message`, `fileTitle` and `contentVersionId`, one result per request in order. The fallback message is label `PIM_Regen_Unexpected`.
  - It has **no permission check** (documented gap). Regenerated PDFs (`_v2` onward) send no `N_ESS_20` email.

#### 5.8 Bulk Edit Lines: screen flow `PIM_ESS_Bulk_Edit_Lines` (post-submit corrections)

- **Entry:** URL button `Bulk Edit Lines` (it is not a quick action, so it never shows offline).
- **Gate:** decision `Is_Back_Office` checks `$Permission.PIM_Back_Office_ESS_Create`; otherwise it shows `Not_Allowed_Screen`.
- It runs as the user, so `PIM_ESSLock` and sharing apply. Back office passes the lock through the permission.
- The user ticks lines and fills only the values to change: Lot (`Lot_Number__c`), Serial (`Serial_Number__c`), Reason for charge (`Reason_For_Charge__c`), Source (`LineItem_Owner__c`, limited to the rep and the co-owners on that ESS), and Unit price (`UnitPrice`; 0 is valid, blank keeps the price). A blank field keeps the old value.
- On a submitted ESS (`IsSubmitted` = status not `New`/`Incomplete`/`Pending Customer Setup`) it shows the warning: `This ESS is already submitted. If a line has already gone to SAP, correct it in SAP too.`
- It does **not** recompute flags, approvals or requests. On a fault it writes a `PIM_Log_Entry__c` row directly.

### 6. Integration hand-off rows (`PIM_Integration_Log__c`)

Boomi reads these rows (they are pulled, not pushed) and creates the SAP documents. Salesforce only writes the row. Later status changes (`Pulled from SF`, `Success`, `Failed`, `In Progress`) are written by Boomi or other code outside this area (**UNVERIFIED** who writes each).

Picklists (all **restricted**):
- `Business_Process_Name__c`: `Billing` | `Replenishment` | `Split` | `InventoryExpirationDisposition` | `ESSDemo` | `NewRepAddress` | `AuditLotMovement` | `AuditExchange` | `AuditAdjustment`
- `Status__c`: `In Queue` | `Pulled from SF` | `Success` | `Failed` | `In Progress`
- `Data_Operation__c`: `Insert` | `Update`

Other fields: `Object__c` (Text), `Object_Record_Id__c`, `Linked_Reference__c`, `Key__c` (**not unique**), `Failure_Reason__c`, `Retry__c`, `SAP_Document__c`, `Sent_Date__c`, `View_SF_Record__c`.

| Step | Writer | `Object__c` | `Object_Record_Id__c` | `Business_Process_Name__c` | `Data_Operation__c` | `Status__c` | `Linked_Reference__c` | SAP doc (per comments) | Gate |
|---|---|---|---|---|---|---|---|---|---|
| Submit step 2 | `PIM_ESSSubmitHandler.processVisit` | `Visit` | Visit Id | `Billing` | `Insert` | `In Queue` | `Visit.SAP_Reference_Number__c` | ZTA + ZTR | `!ztaZtr` and no existing Billing row |
| Release Billing | `PIM_ESSReleaseController.releaseBilling` | `Visit` | Visit Id | `Billing` | `Insert` | `In Queue` | same | ZTA + ZTR | no flag 1/2/3, no Billing or Split row on the Visit, not Discard |
| Submit step 3 / Release / Post-decision | `PIM_ESSReplenishmentService.raiseRequests` | `ProductRequest` | ProductRequest Id (one row per header) | `Replenishment` | `Insert` | `In Queue` | the ESS Visit's `SAP_Reference_Number__c`, the same reference for all of its requests | ZTB | `!ztb`, not Discard, line filters (section 5.4) |
| Submit step 4 | `PIM_ESSSubmitHandler.processVisit` | `Visit` | Visit Id | `ESSDemo` | `Insert` | `In Queue` | `Visit.SAP_Reference_Number__c` | MIGO (demo units) | the Visit has a `Demo In Field (Non-sterile use)` line, `!ztb`, no existing ESSDemo row |
| Release Replenishment / Inventory fixed | `PIM_ESSReleaseController.release` | `Visit` | Visit Id | `ESSDemo` | `Insert` | `In Queue` | same | MIGO | a demo line and no ESSDemo row (catch-up) |
| Split | `PIM_ESS_SplitController.performSplit` | `Visit` | **child** Visit Id | `Split` | `Insert` | `In Queue` | the child's `SAP_Reference_Number__c` (`Pen_ESS-<child Name>`) | shell ZTR for the child | only when a `Billing` row already exists on the **parent** |

**Existence check (shared):** `PIM_ESSSubmitHandler.sent(visitIds)` returns the keys `BPM + VisitId` for `Business_Process_Name__c IN ('Billing','ESSDemo','Split') AND Object__c = 'Visit'`. Every writer of a Visit-pointed row checks it first, under a `FOR UPDATE` lock on the Order (submit, Release Billing) or on the Visit (Release Replenishment). `Replenishment` rows are deduped differently: a line already on a `ProductRequestLineItem` is not requested again.

Nothing in this area writes `Data_Operation__c = 'Update'` rows, and nothing reverses rows on Discard or Split.

`PIM_Integration_Log__c` has its own sharing rules file (`sharingRules/PIM_Integration_Log__c.sharingRules-meta.xml`). Not analysed here.

---

### 7. Lock rules and `Trigger_Configuration__mdt` switches

#### 7.1 `PIM_ESSLock`: the submitted-ESS lock

- **Triggers:**
  - `PIM_ESSLockOnVisit` (Visit before update, before delete)
  - `PIM_ESSLockOnOrderItem` (OrderItem before insert, before update, before delete)
  - `PIM_ESSLockOnVisitor` (Visitor before insert, before update, before delete)
- **Locked when:** the Visit's `ESS_Status__c` is anything except `null` / `New` / `Incomplete`. On a Visit update the **old** status is tested, so the submit save itself passes. Lines are resolved through `Order.Visit__c`; lines on an Order with no Visit are never locked.
- **Error text (verbatim):** `This ESS is submitted and can't be changed. Ask back office if something needs fixing.`
- **Passes the lock:**
  1. Writes in the **same transaction** as the submit (the `submittedNow` static, filled in `onVisitUpdate` when the status leaves the open set).
  2. `UserInfo.getUserType() == 'AutomatedProcess'` (the submit handler, the approval post-decision step).
  3. Custom permission `PIM_Back_Office_ESS_Create`.
  4. `PIM_ESS_SplitController.isBackOffice()`: the profile name is in label `PIM_ESS_Split_Profiles` = `System Administrator, PEN Sales FIM`. The class header says "No profile passes: Sales Ops is locked out", but the code **does** let these profiles through. This is a conflict; follow the code.
  5. Modify All Data through any permission set assignment (admins, the Boomi integration user).
  6. `PIM_ESSLock.bypass = true`, set around their own DML by `PIM_ESSApprovalDecisionController.decide` and `PIM_ESSApprovalRecall.onDiscard`.
- Exemption is cached per user within a transaction.
- **Device mirror:** the rep Hub applies the same open-status rule offline (`pim_essLibRules.isOpenEssStatus`). Keep the two in step.
- **Three definitions of "back office"** exist (runbook H5):
  - the custom permission: Release, Bulk Edit, the lock, page visibility, notifications;
  - the profile label: lock exemption, and Split (its check is now commented out);
  - membership of queue `PIM_ESS_Approval_Fallback`: deciding on approvals.
- Custom permission `PIM_Back_Office_ESS_Create` is granted in source by permission sets **`PIM_Back_Office_ESS`** and **`PIM_Build_Access`** (the build team's set, which notifications exclude). The similarly named permission set `PIM_ESS_Create_Back_Office` does **not** grant it.

#### 7.2 `Trigger_Configuration__mdt` switches in this area

`PIM_TriggerSwitch.isActive(name)` reads `SELECT DeveloperName, Active__c FROM Trigger_Configuration__mdt`. It is **fail-closed**: a missing or inactive record means the feature is **OFF**, and it fails silently.

| DeveloperName | Gates | Effect if missing or inactive |
|---|---|---|
| `PIM_ESSLock` | `PIM_ESSLock.applies()`: all three lock triggers | **No lock**: reps can edit submitted ESSs |
| `PIM_ESSApprovalRecall` | `PIM_ESSApprovalRecall.onDelete` and `onDiscard` | Discard and line deletes leave approvals `Pending` with lines `Pending` |
| `PIM_VisitTrigger` | `PIM_VisitTriggerHandler.handleAfterInsert`: ESS record sharing on Visit create (`PIM_EssRecordSharingQueueable`) | New ESSs not shared to co-owners (outside this area, but on the same trigger) |
| `PIM_AuditSubmit` | `PIM_VisitTriggerHandler` before and after update: audit side (`PIM_AuditSubmitService`) | Audit submit logic off. Does not affect ESS. |

**Not switch-gated** (they always run): `PIM_ESSSubmittedTrigger` / `PIM_ESSSubmitHandler`, the submit notification and `publishOnSubmit` in `PIM_VisitTrigger` after update, and every flow. Flows are switched off only by deactivating them.

Related CMDT, which is not a trigger switch: `PIM_Notification_Setting__mdt` (fields `PIM_Active__c`, `PIM_Email_Template__c`, `PIM_In_App_Template__c`, `PIM_Send_Email__c`, `PIM_Send_In_App__c`, `PIM_From_Address__c`, `PIM_Notification_Type__c`, `PIM_Remind_After_Hours__c`). Keys used in this area: `N_ESS_01`, `N_ESS_02`, `N_ESS_02b`, `N_ESS_05`, `N_ESS_06a`, `N_ESS_09`, `N_ESS_20`, `N_APR_01a`, `N_APR_02` (plus `N_ESS_03`, `N_ESS_03b`, `N_ESS_04` for files added after submit).

---

### 8. Flow catalogue (all 14 flows in `FA/flows/`)

All 14 are `<status>Active</status>` in source. None sets `runInMode`. Record-triggered and scheduled flows run in system context; screen flows run in user context.

| # | API name (label) | processType / trigger | Object + condition | Steps | Apex actions, subflows, emails | Outputs and writes |
|---|---|---|---|---|---|---|
| 1 | `ESS_Summary_PDF_on_Submit` (ESS Summary PDF on Submit) | AutoLaunchedFlow, **PlatformEvent**, `flowRunAsUser = TriggeringUser`; API 68.0 | `ESS_Submitted__e` (every event) | 1 action | Apex `PIM_ESS_ReportController` (`Initiate PDF Generation`), `visitId = $Record.ESS_Id__c` | Signature staged; a Queueable files `ESS # <n>_v1` PDF on the Visit; `N_ESS_20` email to rep (via notification service) |
| 2 | `PIM_ESS_Approval_Request_on_Submit` | AutoLaunchedFlow, RecordAfterSave, **Update** | Visit; `ESS_Status__c = 'Submitted'`; only when changed to meet criteria | action, then fault path | Apex `PIM_ESSApprovalRequest` (`visitIds = $Record.Id`), CurrentTransaction | `PIM_ESS_Replenishment_Approval__c` insert, lines stamped `Pending`, `N_APR_01a` bell. Fault → `PIM_Error_Log_Event__e` |
| 3 | `PIM_ESS_Replenishment_Approval` (PIM ESS Replenishment Approval) | **ApprovalWorkflow** (Flow Approval Process / orchestration), RecordAfterSave, **Create** | `PIM_ESS_Replenishment_Approval__c` (every insert) | Stage `Area_Director` (fault → `Back_Office`), then `After_Decision` | Approval steps use screen flow `PIM_ESS_Approval_Work_Guide`; background step runs autolaunched flow `PIM_ESS_Approval_Post_Decision`; custom approver email (`EmailSubject` / `EmailBody`) | `ApprovalSubmission`, `ApprovalWorkItem` (to the AD user or the queue `PIM_ESS_Approval_Fallback`), approver email |
| 4 | `PIM_ESS_Approval_Work_Guide` | Flow (screen) | n/a (named by the approval steps) | Screen `Decide`, then assignment `Set_Outputs` | none | Outputs `approvalDecision` (`Approve`/`Reject`), `approvalComments` |
| 5 | `PIM_ESS_Approval_Post_Decision` (PIM ESS Approval Post-Decision) | AutoLaunchedFlow (no trigger) | input `recordId` | 1 action | Apex `PIM_ESSApprovalPostDecision` | Lines `Approved`/`Rejected` + comment; approval `PIM_Status__c`, `PIM_Decision_Date__c`, `PIM_Decision_Comments__c`; second `raiseRequests` |
| 6 | `PIM_ESS_Approval_Reminder` | AutoLaunchedFlow, **Scheduled** daily 15:00Z from 2026-10-01; API 64.0 | `PIM_ESS_Replenishment_Approval__c` with `PIM_Status__c = 'Pending'` | Get CMDT `N_APR_02`, then decide Active, then get Assigned work items older than `PIM_Remind_After_Hours__c`, then loop; a user assignee gets a send, the queue is skipped | Apex `PIM_NotificationService` (`settingKey = 'N_APR_02'`) | Reminder email + bell to the AD |
| 7 | `PIM_ESS_Approval_Recall_on_Discard` | AutoLaunchedFlow, RecordAfterSave, **Update** | Visit; `ESS_Status__c = 'Discard'`; changed to meet criteria | action, then fault path | Apex `PIM_ESSApprovalRecall` (`onDiscard`) | Lines `Pending` → `Not Required`; `recallApprovalSubmission`; approval `Recalled`. Fault → `PIM_Error_Log_Event__e` |
| 8 | `PIM_ESS_Discard` | Flow (screen), via quick action `Discard ESS` | Visit (`recordId`) | Get, then decide already-discarded, then Confirm screen, then update, then Done; fault → log + `Could_Not_Discard` screen | none | `Visit.ESS_Status__c = 'Discard'` |
| 9 | `PIM_ESS_Hold_Inventory_Notice` | AutoLaunchedFlow, RecordAfterSave, **Update** | Visit; `Has_Inventory_Discrepancy__c = true`; changed to meet criteria | action, then fault path | Apex `PIM_NotificationService` (`settingKey = 'N_ESS_05'`, recipient `$Record.OwnerId`) | Bell `PIM_ESS_Hold_Inventory` to the rep. Fault → `PIM_Error_Log_Event__e` |
| 10 | `PIM_ESS_Hold_New_Customer_Notice` | AutoLaunchedFlow, RecordAfterSave, **Update** | Visit; `ESS_Status__c = 'Submitted'` AND `Has_New_Hospital__c = true`; changed to meet criteria | action, then fault path | Apex `PIM_NotificationService` (`N_ESS_06a`, `$Record.OwnerId`) | Bell `PIM_ESS_Hold_New_Customer` to the rep |
| 11 | `PIM_ESS_PO_Processed_Notice` | AutoLaunchedFlow, RecordAfterSave, **Update** | Visit; `ESS_Status__c = 'PO Processed'`; changed to meet criteria | action, then fault path | Apex `PIM_NotificationService` (`N_ESS_09`, `$Record.OwnerId`) | Bell (and email per runbook H10) `PIM_ESS_PO_Processed` to the rep |
| 12 | `PIM_ESS_Regenerate_PDF` (Regenerate ESS PDF) | Flow (screen), via quick action `Regenerate PDF`; API 68.0 | Visit (`recordId`) | Confirm screen, then action, then decide `success`, then Done or Could-not screen | Apex `PIM_RegeneratePDF` (`Regenerate ESS PDF`), transaction model Automatic | New `ContentVersion` `_vN` on the Visit, no signature |
| 13 | `PIM_ESS_Bulk_Edit_Lines` (PIM ESS Bulk Edit Lines) | Flow (screen), via URL button `Bulk Edit Lines` | Visit (`recordId`), its Order and lines | Decide `$Permission.PIM_Back_Office_ESS_Create`, then get Visit, Order, lines, Visitors and owners, then edit screen, then loop and assign, then update lines; fault → `PIM_Log_Entry__c` | none | `OrderItem` `Lot_Number__c`, `Serial_Number__c`, `Reason_For_Charge__c`, `LineItem_Owner__c`, `UnitPrice` |
| 14 | `PIM_ESS_Order_Creation_on_Visit_record` (ESS Order Creation on Visit record) | AutoLaunchedFlow, RecordAfterSave, **Create**; API 68.0 | Visit; formula `{!$Record.VisitType.Name} == {!$Label.ESS_Travel_Stock_Case} && ISBLANK({!$Record.ParentVisitId})` (label value `Electronic Sticker Sheet`) | Get `Pricebook2` (`PEN_Sales_Pricing__c = true`, `IsActive = true`, first), then get `RecordType` (`Name = 'ESS'`, `SobjectType = 'Order'`), then create Order | none | `Order`: `AccountId`, `CurrencyIsoCode = Account.CurrencyIsoCode`, `EffectiveDate = PlannedVisitStartTime`, `Pricebook2Id`, `RecordTypeId`, `Status = 'Draft'`, `Visit__c`. This is pre-submit, but it is why every ESS has exactly one Draft Order and why split children get none from it. No fault path. |

The approval-flow set the runbook calls "the five approval flows" (H2) is #2, #3, #4, #5 and #7.

---

### 9. Objects, fields, templates, queues and groups

#### 9.1 `ESS_Submitted__e` (platform event)

- `eventType = HighVolume`, `publishBehavior = PublishAfterCommit`. One field: `ESS_Id__c` (the Visit Id as text; legacy publishers also put `Inventory_Movement__c` ids here).
- Publishers: `PIM_ESS_ReportController.publishOnSubmit`, called from `PIM_VisitTrigger` after update and from `PIM_ESS_SplitController`.
- Subscribers: Apex trigger `PIM_ESSSubmittedTrigger` and flow `ESS_Summary_PDF_on_Submit`.
- Permission sets in source that reference it: `PIM_Base_Access`, `PIM_API_Integration_Permissions`.

#### 9.2 `PIM_ESS_Replenishment_Approval__c` (label "ESS Approval")

- Name: AutoNumber `APR-{0000}` (label "Approval Number"). `sharingModel = Private`, history enabled. Compact layout `Approval_Header`. Record page `PIM_ESS_Replenishment_Approval_Record_Page` (hosts `pim_essApprovalDecision`).

| Field | Type | Notes |
|---|---|---|
| `PIM_Visit__c` | Lookup(Visit), delete = SetNull, relationship `PIM_ESS_Replenishment_Approvals` | |
| `PIM_Area_Director__c` | Lookup(User) | blank → queue |
| `PIM_Submitted_By__c` | Lookup(User) | |
| `PIM_Submitted_Date__c` | DateTime | |
| `PIM_Status__c` | Picklist `Pending` (default) / `Approved` / `Rejected` / `Partially Approved` / `Recalled` | |
| `PIM_Decision_Date__c` | DateTime | |
| `PIM_Decision_Comments__c` | LongTextArea | |
| `PIM_Email_Summary__c` | Html (rich text) | line table for the email |
| `PIM_Org_URL__c` | Text | for the email link |
| `PIM_Customer__c` | Formula Text `PIM_Visit__r.Account.Name` | |
| `PIM_ESS_Number__c` | Formula Text `PIM_Visit__r.Name` | |
| `PIM_ESS_Owner_Name__c` | Formula Text `PIM_Visit__r.PIM_Owner_Name__c` | depends on Visit field **not in source** |
| `PIM_Is_Mine__c` | Formula Checkbox `PIM_Area_Director__c = $User.Id` | |

- Sharing: owner = the rep (or the submitter). Owner-based sharing rule `PIM_ESS_Approval_Readers_Read` gives **Read** on all records owned by `allInternalUsers` to public group `PIM_ESS_Approval_Readers`.
- Permission set `PIM_ESS_Approval_Read`: object Read on `PIM_ESS_Replenishment_Approval__c` (no View All), read on all the fields above, and Apex class access to `PIM_ESSApprovalDecisionController`. Runbook H4: without the permission set, the sharing grants nothing.

#### 9.3 Visit fields used post-submit

`ESS_Status__c`, plus:
- `Has_Inventory_Discrepancy__c` (Inventory Discrepancy)
- `Has_New_Hospital__c` (New Customer Setup)
- `Has_Complaint_Pending__c` (Pending Complaint)
- `Has_Pending_Address_Review__c` (Pending Review)
- `ESS_Attention__c` (formula)
- `FSO_Team__c` (Text)
- `SAP_Reference_Number__c` (formula)
- `Has_Been_Split__c`, `Split_Date__c` (DateTime), `Split_By__c` (Lookup User), `ParentVisitId` (standard)
- `Visit_Submitted_Date__c` (Date)
- `Is_My_ESS_Visit__c`

Referenced but **not in source**: `Type__c` (page visibility rules), `PIM_Owner_Name__c` (approval formula). `PIM_Hospital__c` is in source; the `N_ESS_20` template uses it.

#### 9.4 OrderItem fields used post-submit

| Field | Type / values |
|---|---|
| `Needs_Approval__c` | Checkbox, default false (set by the rep screens) |
| `PIM_Approval_Status__c` | restricted Picklist `Not Required` / `Pending` / `Approved` / `Rejected` |
| `PIM_ESS_Replenishment_Approval__c` | Lookup(`PIM_ESS_Replenishment_Approval__c`), label "ESS Approval" |
| `PIM_Approval_Comment__c` | **not in source** (in permission sets only) |
| `Replenish_Item__c` | Checkbox, default **true** |
| `has_new_address__c` | Checkbox, default false |
| `Reason_For_Charge__c` | Picklist (not restricted): `Opened/Unused - No Charge`, `Invoice at Best Price - Charge`, `Complaint – Charge`, `Complaint – No Charge`, `Demo In Field (Non-sterile use)`, `Evaluation - No Charge` |
| `Unrecognized_Inventory__c`, `Is_Unknown_Barcode__c` | Checkbox, default false |
| `Item_Number__c`, `Version_SKU_Product__c` | missing either → inventory discrepancy |
| `TS_Location__c` | Lookup(Location) |
| `LineItem_Owner__c` | Lookup(User), label "TS Owner" |
| `Shipping_Methods__c` | restricted Picklist `F3, F1, FC, F5, F4, F7, F8, FB` |
| `Replenishment_Address_Ref__c` | Lookup(Address) |
| `Replenishment_Address__c` | compound Address (`__Street__s`, `__City__s`, `__StateCode__s`, `__PostalCode__s`, `__CountryCode__s`) |

Other objects:
- `ProductRequest`: record type `ESS_Replenishment` (in source); fields `Order__c` and `SAP_Ship_To_Number__c`.
- `ProductRequestLineItem.Order_Product__c`: Restrict-delete lookup to OrderItem.
- `Address`: `SAP_Business_Partner__c` and `Vetting_Status__c` (`Vetted` / `Rejected` / other).
- `Order`: record type `ESS` (in source); `Visit__c`.

#### 9.5 Email templates (`FA/email/unfiled$public/`, all type `custom`)

The `N_*` key → template mapping comes from template descriptions; the CMDT records that hold it are not in source.

| Template | Subject (verbatim) | Related entity | Setting key / use |
|---|---|---|---|
| `PIM_ESS_Approval_Needed` | `Approval needed` | `PIM_ESS_Replenishment_Approval__c` | `N_APR_01a` bell to the approver |
| `PIM_ESS_Approval_Reminder` | `REMINDER - APPROVAL NEEDED: {{{...PIM_ESS_Owner_Name__c}}} Replenishments for ESS {{{...PIM_ESS_Number__c}}}` | approval | `N_APR_02` email |
| `PIM_ESS_Approval_Reminder_Bell` | `Reminder - approval needed` | approval | `N_APR_02` bell |
| `PIM_ESS_Submitted_Rep` | `ESS submitted` | Visit | `N_ESS_02` bell to the rep |
| `PIM_ESS_Submitted_Back_Office` | `ESS submitted` | Visit | `N_ESS_01` bell to the FSO team or all back office |
| `PIM_ESS_Submitted_PDF` | `ESS {{{Visit.Name}}} for {{{Visit.Visit_Date__c}}} at {{{Visit.PIM_Hospital__c}}} has been submitted` | Visit | `N_ESS_20` email with the PDF |
| `PIM_ESS_Hold_Inventory` | `ESS on hold` | Visit | `N_ESS_05` bell (no email) |
| `PIM_ESS_Hold_New_Customer` | `ESS on hold` | Visit | `N_ESS_06a` bell (no email) |
| `PIM_ESS_PO_Processed` | `ESS processed` | Visit | `N_ESS_09` |
| `PIM_ESS_File_Added` | `File attached` | Visit | `N_ESS_03`, `N_ESS_03b`, `N_ESS_04` |

The approver email itself is **not** a template. It is the flow's `EmailSubject` / `EmailBody` text templates (section 4.4).

#### 9.6 Queues, groups and permissions

| Item | In source | Members in source | Notes |
|---|---|---|---|
| Queue `PIM_ESS_Approval_Fallback` ("PIM ESS Approval Fallback") | yes | public group **`PIM_ESS_Approval_Fallback_Test`**, which is **not in source** | `queueSobject = ApprovalWorkItem`; `doesSendEmailToMembers = false`. It is the AD fallback and defines "back office" for approval decisions. |
| Group `PIM_ESS_Approval_Readers` | yes | none | Gets Read on all approvals by sharing rule. Should hold the AD and SVP roles (as roles, not roles-and-subordinates), back office and the Canada RM (runbook H4). |
| Groups `PIM_FSO_East`, `PIM_FSO_Central`, `PIM_FSO_West` | **no** | | Read by `PIM_BackOfficeUserSelector.forTeam` (direct user members only). An empty or missing group means all back office is notified. |
| Custom permission `PIM_Back_Office_ESS_Create` | yes | | Release, Bulk Edit, lock exemption, page visibility, back-office notifications |
| Custom permission `PIM_ESS_Back_Office` | yes | | Read-only back office (Sales Ops); **not** enough to release |
| Permission sets | `PIM_Back_Office_ESS`, `PIM_Build_Access` (grant `PIM_Back_Office_ESS_Create`); `PIM_ESS_Approval_Read`; `PIM_ESS_Create_Back_Office`; `PIM_Base_Access` | | |
| Label `PIM_ESS_Split_Profiles` | yes, value `System Administrator, PEN Sales FIM` | | Configuration, not copy. Never translate it. |

---

### 10. Recreation notes and gotchas

#### 10.1 Configuration a deploy does not carry (or carries wrongly)

1. **`Trigger_Configuration__mdt` object and records: not in this source at all.** The type is "existing" in the org (`PIM_TriggerSwitch` header), and there is no `customMetadata/` folder. In the target org, create the CMDT type (fields `DeveloperName`, `Active__c`) if it is missing, and **Active** records `PIM_ESSLock`, `PIM_ESSApprovalRecall`, `PIM_VisitTrigger` and `PIM_AuditSubmit` (plus the other `PIM_*` switches). Missing means silently OFF (runbook H1).
2. **`PIM_Notification_Setting__mdt` records: not in source** (only the type is). Create `N_ESS_01`, `N_ESS_02`, `N_ESS_02b`, `N_ESS_03`, `N_ESS_03b`, `N_ESS_04`, `N_ESS_05`, `N_ESS_06a`, `N_ESS_09`, `N_ESS_20`, `N_APR_01a` and `N_APR_02` with Active, the channels, the templates and (`N_APR_02` only) Remind After Hours. The values are not in source: **UNVERIFIED**, so copy them from the source org.
3. **Flow activation.** All 14 flows are Active in source. In production, if "Deploy processes and flows as active" is off they arrive **inactive** and must be activated by hand; if it is on, the deploy needs flow test coverage (runbook H2). The ApprovalWorkflow flow (#3) needs Flow Approval Processes / orchestration available in the target edition.
4. **Queue membership.** `PIM_ESS_Approval_Fallback` deploys pointing at group `PIM_ESS_Approval_Fallback_Test`, which is **not in source**. Either create that group first, or edit the queue XML. Then set real back-office **users or groups** (not roles; the decision screen does not resolve roles) (runbook H3).
5. **Group membership.** `PIM_ESS_Approval_Readers` deploys empty. Add the AD and SVP roles (roles only), back office and the Canada RM, and assign `PIM_ESS_Approval_Read` to those users (plus `PIM_Base_Access` and API access for ADs and the RM on mobile; runbook H4). Create `PIM_FSO_East`, `PIM_FSO_Central` and `PIM_FSO_West` and fill them (runbook H11).
6. **Process Automation Settings.** The Automated Process User Email Address must be a verified org-wide address (it is the approver-email sender), and **Email Approval Response** must be ON (runbook H6). Consider turning off "approval submission status emails to submitters" (runbook H9, PROPOSED; this is org-wide).
7. **Org-wide email.** `order@penumbrainc.com` with **Allow All Profiles**, set as `PIM_From_Address__c` on `N_ESS_20`, `N_ESS_02b`, `N_ESS_03b`, `N_ESS_09` and `N_APR_02` in production only. A limited address fails for the Automated Process user with "Not profiled to access this Org-wide Email Address" (runbook H10).
8. **Deliverability and mail filter** must let approval emails out (runbook H7, H8).
9. **Data prerequisites for routing:**
   - Account teams with `AD Neuro` / `AD Vascular` and `RM …` team roles.
   - User roles whose names start with `Area Director`.
   - `User.Segment__c` values that match between rep and AD, plus `Canada (10&20)` for the Canada RM.
   - Rep Field Inventory Contacts (`Contact.Field_Inventory_User__c`, `Contact.FSO_Team__c`) (runbook E6).
   - `Address.SAP_Business_Partner__c` on travel-stock addresses.
   - `ProductRequest.ShipmentType` picklist values equal to `F1…FB`.
   - An active `Pricebook2` with `PEN_Sales_Pricing__c = true`.
10. **Platform-event subscriber.** No `PlatformEventSubscriberConfig` exists for `PIM_ESSSubmittedTrigger`, so it runs as Automated Process with the default batch size. The handler is built for that (it uses `setResumeCheckpoint`).
11. **Back-office access.** Assign `PIM_Back_Office_ESS` (the custom permission `PIM_Back_Office_ESS_Create`) to back office. Never give it to Sales Ops. Review label `PIM_ESS_Split_Profiles` for the target org's profile names (runbook H5).

#### 10.2 Metadata referenced but missing from this source (deploy blockers, or must pre-exist)

Also check: Lightning page activation for `Visit_Record_Page3` / `Visit_Record_Page6` is not in source (**UNVERIFIED** which is live). Page6 has no `Type__c` filter, so on Page6 the back-office actions show on non-ESS Visits too.

| Item | Referenced by |
|---|---|
| LWC `pimEssSplit` | quick action `Visit.Split_ESS` |
| Quick action `Visit.Discard_ESS_Rep` | `Visit_Record_Page3` and `Visit_Record_Page6` |
| Field `OrderItem.PIM_Approval_Comment__c` | `PIM_ESSApprovalDecisionController`, `PIM_ESSApprovalPostDecision`, permission sets |
| Field `Visit.PIM_Owner_Name__c` | formula `PIM_ESS_Replenishment_Approval__c.PIM_ESS_Owner_Name__c` |
| Field `Visit.Type__c` | Visit page visibility rules |
| Group `PIM_ESS_Approval_Fallback_Test` | queue `PIM_ESS_Approval_Fallback` |
| Groups `PIM_FSO_East` / `_Central` / `_West` | `PIM_BackOfficeUserSelector` (found by name at runtime; not a deploy blocker) |
| `Trigger_Configuration__mdt` type and records | `PIM_TriggerSwitch` (compile dependency on the type) |
| Classes outside this area but called: `PIM_NotificationService`, `PIM_AppLogger`, `PIM_BackOfficeNotificationService`, `PIM_BackOfficeUserSelector`, `PIM_ESS_ReportController` (+ VF `PIM_ESS_SummaryReport`), `PIM_EssRecordSharingService`/`Queueable`, `PIM_AuditSubmitService` | in source; documented in other sections |

#### 10.3 Behavioural gotchas

- **The flag hold is checked only where a document would be created.** Clearing flag 2 or 3 by hand sends nothing; back office must press Release Billing. Clearing flag 1 by hand (not through the button) sends nothing either, and the next automatic `raiseRequests` (for example a later approval decision) would ship.
- **Flags 1, 3 and 4 are set only at submit**, from line facts, and they are set-only. Back-office line edits after submit (Bulk Edit) never re-evaluate them.
- **A submit failure is quiet.** A per-Visit failure in submit steps 2–3 is logged only to `System.debug`, not to `PIM_AppLogger`. The visible symptom is lines showing "Not requested — investigate" on the activity panel, and a missing Billing row. Recovery is the Release buttons.
- **The approval request never throws.** A failure leaves `Needs_Approval__c` lines unstamped, and they never ship. Recover by running `PIM_ESSApprovalRequest.run(new List<Id>{'<visitId>'})` as admin; the admin becomes the submitter.
- **A blank approver goes to the queue, silently.** The flow formula also sends an **inactive** AD to the queue. Role names are matched as text: renaming a role sends everything to the queue.
- **Canada detection** is "exactly one `RM …` team member with Segment `Canada (10&20)` on the account". It is not the account country.
- **Self-approval is blocked twice.** The request nulls an approver who is the submitter or owner. The screen refuses queue members who are the submitter or owner. The assignee and Modify-All-Data users are **not** blocked on the screen.
- **The email reply decides every waiting line.** Per-line decisions need the record page (`pim_essApprovalDecision`). The work-item list and the Work Guide also decide all lines.
- **The post-decision step needs exactly one decided work item** on an `InProgress` submission. Otherwise it logs a recovery instruction and changes nothing.
- **A second replenishment after approval** is a **new** ProductRequest. The first one is never reopened, so one ESS can produce several ZTBs.
- **Discard does not unwind SAP.** Billing, Replenishment and Demo rows already written stay. Only future sends are blocked, and the waiting approval is recalled (if the `PIM_ESSApprovalRecall` switch is on).
- **Discard and Regenerate have no server-side permission check.** They rely on page visibility (and on the lock and sharing, for Discard). Split's `isBackOffice` check is commented out.
- **Split guard texts are custom labels** (`PIM_Split_*`). Recreate the labels. When translating, double any apostrophes in labels used with `String.format`.
- **A split child has the same status as its parent** and is never processed by the submit handler. Its billing goes through Release Billing, or through the `Split` row if the parent had already billed.
- **The Order-creation flow skips split children** (`ParentVisitId` must be blank). The split clones its own Order in `Draft`. A split needs the source Order in `Draft` (OrderItems cannot be added to or deleted from an activated Order).
- **Dash characters.** `Complaint – Charge` / `Complaint – No Charge` use an **en-dash (U+2013)**, and `Reason_For_Charge__c` is not restricted, so a hyphen variant would silently skip flag 3. `Inventory fixed — release` uses an **em-dash (U+2014)**.
- **Spec drift.** `Specs/ESS_INVENTORY_FLAGS_2026-11-22.md` names `ESSOpenOrUnused` and `discrepancyCauses`. Neither exists here. Trust the code.
- **`PIM_SendTemplateEmail` is dead code** in this source. The reminder goes through `PIM_NotificationService`.
- **Record-triggered flows** (#2, #7, #9, #10, #11) are update-only and need the field changed to meet criteria. A Visit **inserted** with `Submitted` or `Discard` (a split child) does not fire them.

#### 10.4 Source paths (relative to `PenumbraEssPackage/force-app/main/default/`)

- **Apex:**
  - `classes/PIM_ESSSubmitHandler.cls`
  - `classes/PIM_ESSLock.cls`
  - `classes/PIM_ESSHoldEvaluator.cls`
  - `classes/PIM_ESSApprovalRequest.cls`
  - `classes/PIM_ESSApprovalPostDecision.cls`
  - `classes/PIM_ESSApprovalRecall.cls`
  - `classes/PIM_ESSApprovalDecisionController.cls`
  - `classes/PIM_ESSReplenishmentService.cls`
  - `classes/PIM_ESSReleaseController.cls`
  - `classes/PIM_ESS_SplitController.cls`
  - `classes/PIM_RegeneratePDF.cls`
  - `classes/PIM_SendTemplateEmail.cls`
  - `classes/PIM_VisitTriggerHandler.cls`
  - `classes/PIM_TriggerSwitch.cls`
  - `classes/PIM_BackOfficeUserSelector.cls`
  - `classes/PIM_BackOfficeNotificationService.cls`
  - `classes/PIM_ESS_ReportController.cls` (`publishOnSubmit`, `initiatePDF_Generate`)
  - each class has a matching `*Test.cls`
- **Triggers:**
  - `triggers/PIM_ESSSubmittedTrigger.trigger`
  - `triggers/PIM_ESSLockOnOrderItem.trigger`
  - `triggers/PIM_ESSLockOnVisit.trigger`
  - `triggers/PIM_ESSLockOnVisitor.trigger`
  - `triggers/PIM_ESSRecallOnOrderItem.trigger`
  - `triggers/PIM_VisitTrigger.trigger`
- **Flows:** `flows/*.flow-meta.xml` (the 14 listed in section 8).
- **LWC:**
  - `lwc/pim_essRelease`
  - `lwc/pim_essReleaseBilling`
  - `lwc/pim_essReleaseInventoryFixed`
  - `lwc/pim_essReleaseReplenishment`
  - `lwc/pim_essApprovalDecision`
- **Quick actions and buttons:**
  - `quickActions/Visit.Discard_ESS`
  - `quickActions/Visit.Split_ESS`
  - `quickActions/Visit.Regenerate_ESS_PDF`
  - `quickActions/Visit.PIM_ESS_Release_Billing`
  - `quickActions/Visit.PIM_ESS_Release_Replenishment`
  - `quickActions/Visit.PIM_ESS_Inventory_Fixed_Release`
  - `objects/Visit/webLinks/Bulk_Edit_ESS_Lines`
- **Pages:**
  - `flexipages/Visit_Record_Page3`
  - `flexipages/Visit_Record_Page6`
  - `flexipages/PIM_ESS_Replenishment_Approval_Record_Page`
- **Objects:**
  - `objects/ESS_Submitted__e`
  - `objects/PIM_ESS_Replenishment_Approval__c`
  - `objects/PIM_Integration_Log__c`
  - `objects/PIM_Notification_Setting__mdt`
  - `objects/Visit/fields/*`
  - `objects/OrderItem/fields/*`
  - `objects/ProductRequest/recordTypes/ESS_Replenishment`
  - `objects/Order/recordTypes/ESS`
- **Sharing and access:**
  - `queues/PIM_ESS_Approval_Fallback`
  - `groups/PIM_ESS_Approval_Readers`
  - `sharingRules/PIM_ESS_Replenishment_Approval__c`
  - `permissionsets/PIM_ESS_Approval_Read`
  - `permissionsets/PIM_Back_Office_ESS`
  - `customPermissions/PIM_Back_Office_ESS_Create`
  - `customPermissions/PIM_ESS_Back_Office`
- **Labels:** `labels/CustomLabels.labels-meta.xml` (`PIM_ESS_Split_Profiles`, `ESS_Travel_Stock_Case`, `PIM_Split_*`, `PIM_Regen_Unexpected`).
- **Email templates:** `email/unfiled$public/PIM_ESS_*.email`.
- **Docs:** `../../../RELEASE_RUNBOOK.md` §H (H1–H11), `../../../Specs/ESS_INVENTORY_FLAGS_2026-11-22.md`.


---

## Part 4 — Back Office ESS Workflows & Record Pages

> Source of truth: `force-app/main/default/` of PenumbraEssPackage (code). Supplementary docs (RELEASE_RUNBOOK.md, PIM_Persona_Matrix_and_FIM_Drift.md, Specs/ESS_REPORTS_DECISIONS.md) are cited where used. Anything marked **UNVERIFIED** could not be confirmed from the package source.

### 4.1 Personas & access gate

#### 4.1.1 Who "back office" is

Back office = the North America Field Support Operations (FSO / "CFSO") customer-service people who work Electronic Sticker Sheets (ESS = a `Visit` whose Visit Type is the ESS work type) after a rep submits them, or who key a paper sticker sheet on a rep's behalf. They split into three FSO teams: **East, Central, West** (Canada reps sit under West).

| Persona (per `PIM_Persona_Matrix_and_FIM_Drift.md`) | Role | Profile | Permission set group | Notes |
|---|---|---|---|---|
| Back office | `CS Representative US` (DeveloperName `CS_Representative`) | PEN Sales FIM | `PIM_BackOffice` | Assigned by policy `PIM_Assign_BackOffice` (doc; policy metadata not verified here) |
| Back office admin | `CS Supervisor` with `User.Department = 'Customer Field Supp Op'`, or `CFSO` | PEN Sales FIM | `PIM_BOAdmin` | `PIM_BOAdmin` = `PIM_BackOffice` + permission sets `CSFO` and `PIM_ESS_Create_Back_Office` (doc) |
| Team membership | n/a | n/a | n/a | Public groups `PIM_FSO_East`, `PIM_FSO_Central`, `PIM_FSO_West` (direct user members). **Not in the package** - only referenced by name in code (`'PIM_FSO_' + team`). |

The role names `CFSO`, `CS_Representative`, `CS_Supervisor` are used by the team list views' `sharedTo` and by the lookup filters on `Visit.CFSO__c` / `Visit.FSO_Review_Owner__c` (filter on `User.UserRole.Name` equals `CFSO` / `CS Representative US` / `CS Supervisor`). Roles themselves are **not in the package**.

#### 4.1.2 The custom permissions (all three are in `customPermissions/`)

| Custom permission | Label / description (verbatim) | What reads it |
|---|---|---|
| `PIM_Back_Office_ESS_Create` | "PIM Back Office ESS Create" (no description) | **The** back-office test. `PIM_BackOfficeESSController.assertBackOfficeAccess()` (every @AuraEnabled method), `PIM_BackOfficeUserSelector.backOffice()` (who gets notices), `PIM_ESSLock` (submitted-ESS lock bypass), `PIM_ESSReleaseController`, flexipage visibility (`{!$Permission.CustomPermission.PIM_Back_Office_ESS_Create}`) for Start ESS (Back Office), Bulk Edit Lines, Regenerate PDF, activity panel, etc. Granted by permission set `PIM_Back_Office_ESS` (and `PIM_Build_Access`). |
| `PIM_ESS_Back_Office` | "ESS Back Office" - "Shows back-office-only actions, tabs and editable fields on ESS record pages." | Flexipage visibility only (e.g. the standard `Edit` action on Visit_Record_Page3/6). Not read by Apex for authorisation; `PIM_ESSReleaseController` header says explicitly "PIM_ESS_Back_Office is not enough: Sales Ops holds it for the read-only ...". Granted by `PIM_Order_Edit` and `PIM_Build_Access` permission sets. |
| `PIM_ESS_Reps` | "PIM ESS Reps" - "Custom Permission for ESS Reps" | Rep-side visibility (e.g. phone highlights panel / `Visit.PIM_ESS_Hub_Online` action). Used here only as the counterpart. |

#### 4.1.3 How code decides "is back office" - three definitions coexist

1. **Custom permission `PIM_Back_Office_ESS_Create`** (primary, used by Apex and pages):
   ```apex
   // PIM_BackOfficeESSController
   private static final String CREATE_PERMISSION = 'PIM_Back_Office_ESS_Create';
   private static void assertBackOfficeAccess() {
     if (!FeatureManagement.checkPermission(CREATE_PERMISSION)) {
       throw PIM_ESSVisitService.error('You do not have permission to create an ESS on behalf of a rep.');
     }
   }
   ```
   Called first in every @AuraEnabled method of `PIM_BackOfficeESSController`, including the `cacheable=true` reads ("an @AuraEnabled method is callable by any authenticated user who knows its name").

2. **Profile list in a custom label** - `PIM_ESS_Split_Profiles` = `System Administrator, PEN Sales FIM` (short description "Back Office Profiles"; it is configuration, "must never be translated"):
   ```apex
   // PIM_ESS_SplitController
   public static Boolean isBackOffice() {
     Set<String> allowed = new Set<String>();
     for (String p : System.Label.PIM_ESS_Split_Profiles.split(',')) {
       if (String.isNotBlank(p)) { allowed.add(p.trim().toLowerCase()); }
     }
     if (allowed.isEmpty()) { return false; }
     String profileName = [SELECT Name FROM Profile WHERE Id = :UserInfo.getProfileId() LIMIT 1].Name;
     return allowed.contains(profileName.trim().toLowerCase());
   }
   ```
   NOTE: in the split controller itself the `if (!isBackOffice())` guards in `buildContext` and `performSplit` are **commented out**, so the split wizard does not currently enforce it. `isBackOffice()` is still called by `PIM_ESSLock` (lock bypass = custom permission OR `isBackOffice()` OR ...). Per the persona doc, `PEN Sales FIM` is also the profile of recon / recon-admin users and some Sales Ops users, so this definition is broader than the custom permission - **gotcha** (rep profiles not confirmed in the doc).

3. **Queue membership** - `PIM_ESS_Approval_Fallback` queue (in `queues/`) decides replenishment approvals when the account has no Area Director (approval area, not this section's scope). Runbook H5 notes "Three definitions of back office exist today ... (OPEN) The access review should settle one."

4. **Notification audience** (`PIM_BackOfficeUserSelector.backOffice()`): active users holding `PIM_Back_Office_ESS_Create` through any permission set **except** `PIM_Build_Access` (build-team set; "Holding it makes no one back office"). Query verbatim:
   ```sql
   SELECT AssigneeId FROM PermissionSetAssignment
   WHERE Assignee.IsActive = TRUE AND PermissionSet.Name != :buildAccess
     AND PermissionSetId IN (SELECT ParentId FROM SetupEntityAccess WHERE SetupEntityId = :permissionId)
   ```
   (permission-set-group assignments are picked up because the group's aggregate permission set appears in `PermissionSetAssignment` - the class header says "Directly or through a permission set group").

`PIM_BackOfficeEssCreateController` (the newer create/hub controller) has **no custom-permission check** of its own - it is gated only by Apex class access (granted in permission sets `PIM_Back_Office_ESS` and `PIM_ESS_Create_Back_Office`) plus `Schema.SObjectType.Visit.isCreateable()` / `Visitor.isCreateable()` at create. Its UI entry point (the Start ESS (Back Office) button) is gated on the page by `PIM_Back_Office_ESS_Create`.

#### 4.1.4 Back-office permission sets relevant here (raw permission tables are produced elsewhere)

- `PIM_Back_Office_ESS` - description: "Create an Electronic Sticker Sheet on behalf of a rep, from a paper sheet. Desktop, online only. Carries PIM_Back_Office_ESS_Create, plus Modify All on Visit, Order and OrderItem because the creator is never the owner of what they create." Apex: `PIM_BackOfficeESSController`, `PIM_BackOfficeEssCreateController`, `PIM_BackOfficeNotificationService`, `PIM_BackOfficeUserSelector`, `PIM_ESSReleaseController`, `PIM_ESSVisitService`, `PIM_ESS_ReportController`, `PIM_ESS_SplitController`, `PIM_EssAddProductsController`, `PIM_EssMyInventoryController`, `PIM_EssPricingController`, `PIM_RegeneratePDF`. Tabs: `PIM_Back_Office_ESS`, `PIM_Back_Office_ESS_Complete` (Visible).
- `PIM_ESS_Create_Back_Office` - Apex `PIM_BackOfficeEssCreateController`; tabs `Complete_ESS` (Available), `Create_Ess` (Visible), `PIM_Back_Office_ESS_Complete` (Available); 242 field permissions incl. OrderItem fields. In `PIM_BOAdmin` only (persona doc: "For 'create ESS for a rep', BackOffice lacks only the 'Create ESS' tab, Visitor Create and the 85 OrderItem fields").
- Sharing model consequence (from `PIM_BackOfficeESSController` header): `Visit.sharingModel` is Private and the back-office user is not owner/visitor/co-owner, so "the moment they insert the Visit they lose record access to it ... That is solved by Modify All on the permission set, NOT by writing a VisitShare here".

### 4.2 Back Office Hub: team work lists, claiming, and the per-ESS completion hub

> **Terminology correction.** In this codebase there is **no list-style "Back Office Hub" LWC with claim/unclaim buttons**. Two different things exist:
> 1. The **team work queues** are standard **Visit list views** (below). "Claiming" is done by the back-office user putting **themselves** into the lookup `CFSO__c` (billing) or `FSO_Review_Owner__c` (non-billing) on the Visit record (inline edit / Edit on the record page). There is no Apex claim/unclaim method anywhere in the package: a case-insensitive grep for `claim` across `classes/` and `lwc/` hits only comments, the Unclaimed-list wording in `PIM_ESSSubmitHandler`, and an unrelated `claimStarted` helper in the rep offline hub; the only code that writes `CFSO__c` / `FSO_Review_Owner__c` is `PIM_BackOfficeESSController.createVisitOnBehalf`. "Unclaim" = clearing the lookup.
> 2. `pim_essBackOfficeHub` (master label "Complete ESS — Back Office") is a **per-ESS completion screen** (one Visit at a time), described in 4.4.

#### 4.2.1 Visit fields that drive back-office routing (all in `objects/Visit/fields/`)

| Field | Type | Label | Semantics (verbatim description where quoted) | Written by |
|---|---|---|---|---|
| `FSO_Team__c` | Text(255) | FSO Team | "The back-office team that works this ESS: East, Central or West (Canada reps sit under West). Stamped at submit from the rep's Field Inventory Contact (Contact.FSO_Team__c) ... Blank when the rep has no team; back office may set it by hand. Text, not picklist". History tracked. | `PIM_ESSSubmitHandler.stampTeam` (async, after `ESS_Submitted__e`); manual edit |
| `CFSO__c` | Lookup(User), SetNull | **FSO Billing Owner** | "The back-office person handling BILLING on this ESS. They add themselves from their team's Unclaimed Billing list. Back office keying an ESS is stamped here at create." Help: "Add yourself when you take the billing on this ESS." Lookup filter (optional, `1 OR 2 OR 3`): `User.UserRole.Name` equals `CFSO` / `CS Representative US` / `CS Supervisor`; info message "Only the North America Field Support Ops team (CFSO, CS Representative US, CS Supervisor) is listed." Relationship label "FSO Billing Reviews". History tracked. | User (claim); `PIM_BackOfficeESSController.createVisitOnBehalf` sets `= UserInfo.getUserId()` |
| `FSO_Review_Owner__c` | Lookup(User), SetNull | **FSO Review Owner** | "The back-office person handling everything EXCEPT billing on this ESS (replenishment, discrepancy, new hospital, complaint, address). They add themselves from their team's Unclaimed Non-Billing list. Back office keying an ESS is stamped here at create." Help: "Add yourself when you take the non-billing work (replenishment, holds) on this ESS." Same lookup filter. Relationship label "FSO Non-Billing Reviews". History tracked. | User (claim); `createVisitOnBehalf` sets `= UserInfo.getUserId()` |
| `CSR__c` | Lookup(**Contact**), SetNull | CSR | "The customer service representative handling this case." | **No code writes or reads it** in this package (only page/layout placement & permission sets). Legacy/manual field. |
| `Created_By_Back_Office__c` | Checkbox, default false | Created By Back Office | "Set when a back office user creates this ESS on a rep's behalf. Never set by hand." | `PIM_BackOfficeEssCreateController.createEss` sets `true`. **Not** set by the older `PIM_BackOfficeESSController.createVisitOnBehalf`. Read-only on Visit_Record_Page3/6; read by `pim_essBackOfficeHub` (`Visit.Created_By_Back_Office__c` in its getRecord field list). |
| `Is_My_ESS_Visit__c` | Formula (Text) | Is_My_ESS_Visit | Formula verbatim: `IF(VisitorId = $User.Id, "Yes", "No")` (description says "Visit Owner or the Primary Resource Visitor" but formula only checks `VisitorId`). | Used in flexipage visibility for rep-only actions (e.g. `Visit.PIM_ESS_Hub_Online`, `Visit.Discard_ESS_Rep` require `Is_My_ESS_Visit__c = Yes` and, for discard, `PIM_Back_Office_ESS_Create = false`) and by the mobile offline landing page (`staticresources/landing_page.json`: cards "ESS - New" `where {ESS_Status__c: New, Is_My_ESS_Visit__c: Yes}` and "ESS - In Progress" `where {ESS_Status__c: Incomplete, Is_My_ESS_Visit__c: Yes}`, 25 rows, newest first). Rep-side, not back office. |
| `ESS_Attention__c` | Formula (Text) | ESS Attention | Verbatim: `IF( Has_Inventory_Discrepancy__c, "1 · Inventory Discrepancy", IF( Has_New_Hospital__c, "2 · New Customer Setup", IF( Has_Complaint_Pending__c, "3 · Pending Complaint", IF( Has_Pending_Address_Review__c, "4 · Pending Review", NULL ))))` - "For sorting and reports only; never read a hold from it." | formula |
| `Has_Been_Split__c` | Checkbox | Has Been Split | "Checks if an ESS Type Visit has been split" | split wizard |

Validation rule `PIM_FSO_Team_Values` (active):
```
AND(
  NOT(ISBLANK(FSO_Team__c)),
  FSO_Team__c <> "East",
  FSO_Team__c <> "Central",
  FSO_Team__c <> "West"
)
```
Error on `FSO_Team__c` (verbatim): "FSO Team must be East, Central or West (Canada is West), or blank."

#### 4.2.2 How `FSO_Team__c` gets stamped (`PIM_ESSSubmitHandler.stampTeam`)

Runs in the `ESS_Submitted__e` subscriber (step "0b") after status becomes `Submitted`. Only for Visits with blank `FSO_Team__c` (a team already set by back office is kept). Query verbatim:
```sql
SELECT Field_Inventory_User__c, FSO_Team__c FROM Contact
WHERE Field_Inventory_User__c IN :byOwner.keySet() AND FSO_Team__c != NULL
```
(`byOwner` keyed on `Visit.OwnerId` = the rep). If a rep has Contacts that disagree, no team is set. Saved with `Database.update(toSave, false)` (a bad value costs the team, never billing). Then `PIM_BackOfficeNotificationService.notifySubmitted` is called (see 4.5). Dependencies: `Contact.FSO_Team__c` and `Contact.Field_Inventory_User__c` - **neither is in this package** (UNVERIFIED in target org; must exist).

#### 4.2.3 The team work lists (Visit list views, `objects/Visit/listViews/`)

All seven "Unclaimed" views: `filterScope = Everything`, shared to roles `CFSO`, `CS_Representative`, `CS_Supervisor`; columns `Name, FSO_Team__c, ESS_Status__c, ESS_Attention__c, Visit_Submitted_Date__c, Owner, CFSO__c, FSO_Review_Owner__c`. Common filters (AND unless stated):
- `ESS_Status__c equals Submitted,PO Pending,PO Discrepancy,PO Processed`
- `Has_Been_Split__c equals 0`

| API name | Label (verbatim) | Extra filters |
|---|---|---|
| `ESS_East_Unclaimed_Billing` | ESS - East - Unclaimed Billing | `FSO_Team__c equals East`, `CFSO__c equals` (blank) |
| `ESS_East_Unclaimed_NonBilling` | ESS - East - Unclaimed Non-Billing | `FSO_Team__c equals East`, `FSO_Review_Owner__c equals` (blank) |
| `ESS_Central_Unclaimed_Billing` | ESS - Central - Unclaimed Billing | `FSO_Team__c equals Central`, `CFSO__c` blank |
| `ESS_Central_Unclaimed_NonBilling` | ESS - Central - Unclaimed Non-Billing | `FSO_Team__c equals Central`, `FSO_Review_Owner__c` blank |
| `ESS_West_Unclaimed_Billing` | ESS - West - Unclaimed Billing | `FSO_Team__c equals West`, `CFSO__c` blank |
| `ESS_West_Unclaimed_NonBilling` | ESS - West - Unclaimed Non-Billing | `FSO_Team__c equals West`, `FSO_Review_Owner__c` blank |
| `ESS_No_Team_Unclaimed` | ESS - No Team - Unclaimed | boolean filter `1 AND 2 AND 3 AND (4 OR 5)`: status, not split, `FSO_Team__c` blank, (`CFSO__c` blank OR `FSO_Review_Owner__c` blank) |

Other ESS list views in the package (not team-shared, `sharedTo` absent - visible per default list view sharing, UNVERIFIED):

| API name | Label | Scope | Filter | Columns |
|---|---|---|---|---|
| `ESS_Needing_Attention` | ESS - Needing Attention | Everything | `ESS_Attention__c notEqual` (blank) | Name, ESS_Status__c, ESS_Attention__c, Visit_Submitted_Date__c, Owner |
| `ESS_Inventory_Discrepancy` | ESS - Inventory Discrepancy | Everything | `Has_Inventory_Discrepancy__c equals 1` | same |
| `ESS_New_Customer_Setup` | ESS - New Customer Setup | Everything | `Has_New_Hospital__c equals 1` | same |
| `ESS_Pending_Review` | ESS - Pending Review | Everything | `Has_Pending_Address_Review__c equals 1` | same |
| `ESS_New` | ESS - New | Mine | `ESS_Status__c equals New` | Name, Account, ESS_Status__c, Visitor, Visit_Date__c, Visit_Submitted_Date__c, Type__c |
| `ESS_In_Progress` | ESS - In Progress | Mine | `ESS_Status__c equals Incomplete` | Name, Account, ESS_Status__c, Visitor, Visit_Date__c, Visit_Submitted_Date__c |
| `ESS_completed` | ESS - Completed | Everything | `Status equals 2` (raw value as stored; UNVERIFIED meaning) | Name, Account, PlannedVisitStartTime, Status |

#### 4.2.4 Claim workflow (as built, declarative)

1. ESS submitted (by rep or back office) -> `ESS_Status__c = 'Submitted'`, `Visit_Submitted_Date__c = today`.
2. Async submit handler stamps `FSO_Team__c` from the rep's Contact and notifies that team's back-office users (4.5).
3. Team member opens "ESS - <Team> - Unclaimed Billing" or "... Non-Billing", opens the Visit, and sets `FSO Billing Owner` (`CFSO__c`) or `FSO Review Owner` (`FSO_Review_Owner__c`) to themselves. The ESS drops off that list (filter = blank). Billing and non-billing can be claimed by different people.
4. Status then moves through the PO statuses (`PO Pending`, `PO Discrepancy`, `PO Processed`) - still listed while unclaimed; drops out at `ESS Closed` / `Discard`.
5. If the team is wrong, back office edits `FSO_Team__c` (validated to East/Central/West/blank).
6. An ESS that back office **keyed itself through the older `PIM_BackOfficeESSController.createVisitOnBehalf`** is born claimed: `CFSO__c` and `FSO_Review_Owner__c` = creator. The comment calls this "A DOCUMENTED DEVIATION FROM UR-E10.1 ('FSO Review Owner is blank on submit')". The newer `PIM_BackOfficeEssCreateController.createEss` does **not** stamp either field (it sets `Created_By_Back_Office__c = true` instead), so those ESSs appear in the Unclaimed lists after submit.

Where the claim fields are on the page: `Visit_Record_Page3` field section includes `Record.CFSO__c`, `Record.FSO_Review_Owner__c`, `Record.FSO_Team__c` (editable per FLS), `Record.Created_By_Back_Office__c` (readonly). See 4.7.

#### 4.2.5 The per-ESS hub (`pim_essBackOfficeHub`) in one paragraph

A tab-mounted desktop screen opened by the Visit button **Start ESS (Back Office)** (`/lightning/n/Complete_ESS?c__visitId={!Visit.Id}`). It reads `c__visitId` from the page state, shows an accordion (multiple sections open) with **ESS Info**, **Add Products**, **Choose Replenishments**, and a **Review & Submit** view flip. All Apex is called by the hub (children are presentational). Visit fields loaded verbatim: `Visit.Name, Visit.AccountId, Visit.Account.Name, Visit.Account.BillingCity, Visit.Account.CurrencyIsoCode, Visit.PlaceId, Visit.Place.Name, Visit.Visit_Date__c, Visit.Case_Detail_Note__c, Visit.ESS_Status__c, Visit.Created_By_Back_Office__c, Visit.Patient_Information__c`; Visitors via `getRelatedListRecords` relatedListId `Visitors` with `Visitor.Id, Visitor.Name, Visitor.AssigneeId, Visitor.IsPrimaryResource`. Empty state when opened without a Visit: heading "No ESS to complete", message "This screen opens from the Start ESS (Back Office) button on an ESS Visit. Open the Visit you are keying and press it there." Details in 4.4.

### 4.3 Back-office ESS create on behalf of a rep

There are **two parallel back-office stacks** in the package. "Gen A" / "Gen B" are this document's labels, not names used in the code. Gen B is the stack wired to the record pages (Start ESS (Back Office) button); which one is older is **UNVERIFIED** - the class/comment dates and wording suggest Gen A came first, but the bundle API versions point the other way (Gen A LWCs `apiVersion` 67.0, Gen B hub/children 64.0). Both create a `Visit` (+ co-owner `Visitor` rows) owned by the rep; neither creates the `Order` - the record-triggered flow `PIM_ESS_Order_Creation_on_Visit_record` ("ESS Order Creation on Visit record", Visit, Create, RecordAfterSave) creates the ESS Order, keyed on Visit Type = label `ESS_Travel_Stock_Case` (value `Electronic Sticker Sheet`) and blank ParentVisitId (per class comment; flow internals belong to another section).

| | **Gen B (wired to record pages)** | **Gen A (deployed, entry button not placed)** |
|---|---|---|
| Screen LWC | `pim_backOfficeEssCreate` - master label "Create ESS for a Rep", targets Tab + AppPage | `pim_essBackOfficeCreate` - master label "PIM ESS Back Office Create", title "New ESS — Back Office", targets AppPage + Tab only (meta comment: never RecordPage/RecordAction/HomePage so it can't reach the mobile app) |
| Apex | `PIM_BackOfficeEssCreateController` (header "created by AS") | `PIM_BackOfficeESSController` |
| Hosting tab (not in package) | `Create_Ess` (granted in `PIM_ESS_Create_Back_Office`) - mapping to this LWC is **UNVERIFIED** (tab XML absent) | `PIM_Back_Office_ESS` (granted in `PIM_Back_Office_ESS`) - mapping **UNVERIFIED** |
| Next step after save | Navigates to the new Visit record page; user presses **Start ESS (Back Office)** -> `pim_essBackOfficeHub` | Navigates to the Visit; save hint (verbatim): "Saving opens the ESS and takes you to it. Key the sheet there with Start ESS (Back Office)." (earlier text referring to "Complete ESS" is commented out) |
| Selection order | Hospital first -> rep from hospital's account team | Rep first -> hospital from rep's account teams -> co-owners -> travel-stock location |
| Hospital search scope | **Every eligible hospital in the org** | Only hospitals where the **selected rep** is on the account team |
| Co-owner rule | Any active account-team member (no segment filter), max 5 | Account-team members with the **rep's** segment (blank rep segment = all), max 5 |
| Initial `ESS_Status__c` | `New` | `Incomplete` |
| `Created_By_Back_Office__c` | `true` | not set (false) |
| `CFSO__c` / `FSO_Review_Owner__c` | not set | both = running user (born claimed) |
| Travel-stock location | Derived server-side: exactly one required, else refused | Chosen by user from the rep's locations (warning if != 1) and validated server-side |
| Patient data | `Patient_Information__c` on the hub later | PHI block (`c-pim_patient-phi-fields`) writes `Patient_Name__c`, `MRN_Number__c`, `Patient_Date_of_Birth__c` via `updateRecord` after create |

#### 4.3.1 Gen B - `pim_backOfficeEssCreate` + `PIM_BackOfficeEssCreateController`

**Screen (single form, desktop):**
1. **Hospital** (required) - search box, placeholder "Search by name or account number"; debounce 300 ms; min 2 chars; result sub-line = `accountNumber · city · segment`. Picking clears rep/co-owners and loads the account team.
2. **Procedure Date** - defaults to today in the browser's local zone; `max` = today.
3. **Notes** - placeholder "Add any internal notes about this case here".
4. **Primary Rep** (required) - list of the hospital's account team (sub-line `segment · city`); "Choose a hospital first" placeholder until a hospital is chosen.
5. **Co-owners** - pills; toggle "+ Add a rep" / "Close"; picks from the same account team excluding the primary; max 5.
6. Button **Create ESS**; disabled with one reason at a time (verbatim): "Choose a hospital to continue." / "This hospital has no account team." / "Choose the rep this ESS is for." / "Choose the procedure date." / "The procedure date cannot be in the future."
7. On success: toast title `ESS <Visit.Name> created`, message `Owned by <rep>. Opening it now.`; navigates to the Visit (`standard__recordPage`, view). Errors: sticky toast "Could not continue". Form self-resets on every return to the tab (tab components are kept alive).

**Apex methods** (all wrapped in try/catch that logs via `logged(...)` to `PIM_AppLogger` and rethrows `AuraHandledException`; user sentences are custom labels `PIM_BOEss_*`):

| Method | Behaviour |
|---|---|
| `masterRecordTypeId()` cacheable | Master record type Id of `Address` (for picklist wires). Error label `PIM_BOEss_MasterRecordTypeMissing`. |
| `searchHospitals(String searchTerm)` cacheable | Blank or < 2 chars -> empty. Query verbatim: `SELECT Id, Name, BillingCity, BillingState, Account_Number__c, Penumbra_Account_Number__c, (SELECT User.Segment__c FROM AccountTeamMembers WHERE Primary__c = TRUE LIMIT 1) FROM Account WHERE RecordType.DeveloperName = :HOSPITAL_RECORD_TYPE AND Types__c = :HOSPITAL_ACCOUNT_TYPE AND Field_Inventory_Type__c = :HOSPITAL_INVENTORY_TYPE AND (Name LIKE :nameFilter OR Account_Number__c LIKE :numberFilter OR Penumbra_Account_Number__c LIKE :penumbraNumberFilter) ORDER BY Name LIMIT :maxRows` with `HOSPITAL_RECORD_TYPE = 'Field_Inventory_Customers'`, `HOSPITAL_ACCOUNT_TYPE = 'SOLD TO'`, `HOSPITAL_INVENTORY_TYPE = 'Institution'`, limit 20. `accountNumber` = Penumbra_Account_Number__c if set else Account_Number__c. Failure -> "Hospitals could not be searched. Try again while connected." |
| `getAccountTeam(String accountId)` cacheable | `SELECT UserId, User.Name, User.Segment__c, User.City, User.State FROM AccountTeamMember WHERE AccountId = :resolvedAccountId AND User.IsActive = TRUE ORDER BY User.Name ASC`, de-duplicated by UserId. **No segment filter** ("a back-office user has no rep segment"). |
| `createEss(String accountId, String primaryRepId, List<String> coOwnerIds, String procedureDate, String caseNotes)` | Validation order: blank hospital -> "Choose a hospital."; blank rep -> "Choose the rep this ESS is for."; blank date -> "Choose the date the case occurred."; no Visit/Visitor create access -> "You do not have permission to create Visits."; Id type checks; `assertEligibleHospital` -> "That account is not set up for field inventory, so an ESS cannot be created for it. Ask your administrator to check the account."; empty team -> "That hospital has no active account team, so there is no rep to create this ESS for."; rep not on team -> "That rep is not on this hospital's account team."; co-owners must be on team ("Co-owners must be on the account team for the selected hospital."), deduped, primary removed, max 5 ("An ESS supports at most {0} co-owners."); date: back-dating allowed, **today + 1 accepted** (timezone slack), later -> "The procedure date cannot be in the future."; rep travel stock: `SELECT Id, Name FROM Location WHERE OwnerId = :repId AND LocationType = 'Travel Stock' AND IsInventoryLocation = TRUE AND Is_Active__c = TRUE LIMIT 2` - zero -> "No travel-stock location is set up for {0}, so an ESS cannot be created for them. Contact your System Admin or CFSO."; two -> "More than one travel-stock location is set up for {0}, so an ESS cannot be created for them. Contact your System Admin or CFSO."; Visit type: `SELECT Id FROM WorkType WHERE Name = :Label.ESS_Travel_Stock_Case LIMIT 1` -> missing: "{0} is not available in Work Type. Contact your System Admin or CFSO." |
| | **Writes** (savepoint; Visit + co-owner Visitors all-or-nothing): `Visit(AccountId, PlaceId = rep's travel-stock Location, OwnerId = rep, VisitorId = rep, Visit_Date__c = procedure date, PlannedVisitStartTime = procedure date 00:00, Status = 'Planned', ESS_Status__c = 'New', VisitTypeId, Case_Detail_Note__c = trimmed notes or null, Created_By_Back_Office__c = true)`. Comment: "NEW, not Incomplete: PIM_VisitTriggerHandler only enqueues ESS sharing for New." Co-owners: `Visitor(VisitId, AssigneeId, Name = user name, IsPrimaryResource = false)` (setting `VisitorId` auto-creates the primary Visitor). Returns `{visitId, visitName}`. |

#### 4.3.2 Gen A - `pim_essBackOfficeCreate` + `PIM_BackOfficeESSController` (permission-gated stack)

**Screen:** "New ESS — Back Office". Fields: **Primary rep** (placeholder "Search reps, then press Enter"), **Hospital** ("Search this rep's hospitals, then press Enter"), **Co-owners** (dual list "Available" / "On this ESS"), **Travel stock location** (picker only shown on defect), **Procedure date**, **Case notes**, **Patient details** (PHI child). **Save** latches (a second press can't create a second Visit). Location defect fallback messages (verbatim): "This rep has no travel-stock location, so an ESS cannot be created on their behalf. Raise it with data management before keying this sheet." / "This rep has more than one travel-stock location, which should not happen. Pick the one the sticker sheet came from and raise the duplicate with data management." Errors "The ESS could not be created. Try again." / "The patient details could not be saved." (toast title "Patient details not saved").

**Apex** (each starts with `assertBackOfficeAccess()`):

| Method | Query / behaviour |
|---|---|
| `searchReps(String searchTerm)` cacheable | "A rep is someone who owns active travel stock" (stated assumption, "NOT A CLIENT-CONFIRMED DEFINITION"): `SELECT Id, Name, Segment__c FROM User WHERE IsActive = TRUE AND Name LIKE :nameFilter AND Id IN (SELECT OwnerId FROM Location WHERE LocationType = :travelStock AND IsInventoryLocation = TRUE AND Is_Active__c = TRUE) ORDER BY Name LIMIT :PIM_ESSVisitService.SEARCH_LIMIT` (20; min 2 chars). |
| `getRepLocations(Id repId)` cacheable | Rep's travel-stock locations via `PIM_ESSVisitService.findTravelStockLocations(rep)`; `hasDataDefect = size != 1`; messages: none -> "No travel-stock location is set up for {rep}, so an ESS cannot be created. Contact your System Admin or CFSO."; many -> "{rep} has {n} travel-stock locations. A rep should have one. Fix the rep's locations before you continue." |
| `searchHospitalsForRep(Id repId, String searchTerm)` cacheable | Same Account filters as Gen B **plus** `Id IN (SELECT AccountId FROM AccountTeamMember WHERE UserId = :rep)`. |
| `getEligibleCoOwnersForRep(Id repId, Id accountId)` cacheable | `SELECT UserId, User.Name, User.Segment__c, User.City, User.State FROM AccountTeamMember WHERE AccountId = :accountId AND User.IsActive = TRUE [AND User.Segment__c = :segment]` - segment = the rep's `User.Segment__c`; if blank, no segment filter. Rep removed, de-duplicated. |
| `createVisitOnBehalf(Id repId, Id accountId, Id placeId, String procedureDate, List<Id> coOwnerIds, String caseNotes)` | `resolveHeader` runs the shared checks in order: procedure date required ("Procedure date is required."); rep active ("The selected rep is not an active user."); `PIM_ESSVisitService.assertAssignedAccount(acct, rep)` + `assertEligibleHospital(acct)`; place must be one of the rep's travel-stock Locations ("That location does not belong to the selected rep."); co-owners normalised and `assertEligibleCoOwners(acct, coOwners, segmentOf(rep))`; `loadActiveUsers`. **Writes**: `Visit(AccountId, PlaceId, Visit_Date__c, PlannedVisitStartTime, VisitorId = rep, OwnerId = rep, Status = 'Planned', VisitTypeId = essVisitTypeId(), ESS_Status__c = 'Incomplete', Case_Detail_Note__c, CFSO__c = UserInfo.getUserId(), FSO_Review_Owner__c = UserInfo.getUserId())` + co-owner Visitors (savepoint, all-or-nothing). Returns Visit Id. |

#### 4.3.3 Differences vs the rep's own create path (both generations)

- Every person-shaped read resolves from the **selected rep**, not the running user (account-team membership, segment, travel stock, OwnerId, VisitorId). The back-office user is "deliberately on no account team and carries no segment".
- Desktop/online only; no offline priming, scanning, signature or sync.
- Rep path derives its own travel-stock location silently and fails closed on >1; Gen A lets back office pick; Gen B fails closed.
- Visibility: back office loses record access to the Visit after insert (Private OWD, not owner) - relies on **Modify All** on Visit/Order/OrderItem from `PIM_Back_Office_ESS`.

### 4.4 Complete / lines / products / replenish / review / submit / demo conversion

#### 4.4.0 ESS status values (Visit.`ESS_Status__c`, restricted picklist, verbatim API values)

Active: `New` (default), `Incomplete`, `Submitted`, `PO Pending`, `PO Discrepancy`, `PO Processed`, `ESS Closed`, `Discard`.
Inactive (kept for history): `Inventory Discrepancy`, `Need Rep Response`, `Pending Approval`, `Pending Complaint Submission`, `Pending Customer Setup` (replaced by the `Has_*` flags + `ESS_Attention__c`).

Who sets what (back-office scope):

| Transition | Set by |
|---|---|
| (create) -> `New` | Gen B `createEss` |
| (create) -> `Incomplete` | Gen A `createVisitOnBehalf` |
| `New` <-> `Incomplete` | Gen B `syncEssStatus` after every line add/remove: "New while the Order is empty, Incomplete once anything is on it ... Only between those two, so deleting a line off a submitted ESS cannot walk it back." |
| -> `Submitted` (+ `Visit_Submitted_Date__c = Date.today()`) | Gen B `submitEss`, Gen A `submitVisit` |
| `PO Pending` / `PO Discrepancy` / `PO Processed` / `ESS Closed` | Not written by any Apex, flow or trigger in this package (unquoted grep of `classes/`, `flows/`, `triggers/`, `lwc/`: only readers - `PIM_ESSLock`, `PIM_ESSReleaseController`, `PIM_ESS_SplitController` (`PO Pending`/`PO Discrepancy` = billing sent; `PO Processed`/`ESS Closed`/`Discard` = invoiced), `pim_essLibRules`, and flow `PIM_ESS_PO_Processed_Notice`). `PIM_ESSLock` header calls them "the hand-set PO statuses ... back office's" - so back office may edit `ESS_Status__c` by hand. **UNVERIFIED and contested:** the `PIM_ESS_Discard` flow description says Discard is "The only way the status is changed by hand; the field is read-only on every Visit page." Writes by the SAP/Boomi integration user are also possible (UNVERIFIED). Settle this with Penumbra before building (see also Part 3 §1). Reaction: record-triggered flow `PIM_ESS_PO_Processed_Notice` (Visit, Update, `ESS_Status__c` EqualTo `PO Processed`) sends setting `N_ESS_09` to the rep who owns the ESS ("tells the rep who owns the ESS its PO is processed"). |
| -> `Discard` | Flow `PIM_ESS_Discard` via quick action `Visit.Discard_ESS` (back office; in package) / `Visit.Discard_ESS_Rep` (rep, own open ESS; placed on the pages but **its quick-action file is not in the package**) - flow internals out of scope |

Submitted-ESS lock (`PIM_ESSLock`, before triggers `PIM_ESSLockOnOrderItem`, `PIM_ESSLockOnVisit`, `PIM_ESSLockOnVisitor`): a Visit whose `ESS_Status__c` is anything but `New`/`Incomplete`/blank is locked for reps; back office passes via `FeatureManagement.checkPermission('PIM_Back_Office_ESS_Create') || PIM_ESS_SplitController.isBackOffice() || ...` (also Modify All Data and Automated Process). Kill switch `Trigger_Configuration__mdt` record `PIM_ESSLock` ("a missing or inactive record means NO lock").

#### 4.4.1 Gen B completion hub - `pim_essBackOfficeHub` (wired to the record pages)

Reached from Visit button **Start ESS (Back Office)** (WebLink `Start_ESS_Back_Office`, URL `/lightning/n/Complete_ESS?c__visitId={!Visit.Id}`, openType replace). **Tab access gap**: the only permission set in the package granting tab `Complete_ESS` is `PIM_ESS_Create_Back_Office` (Available), which sits only in PSG `PIM_BOAdmin`; `PIM_BackOffice` (CS Representative US) does not get it (also not in `PIM_Build_Access`). So a plain back-office user sees the button (permission `PIM_Back_Office_ESS_Create`) but may be refused the tab - UNVERIFIED in an org; persona doc notes "PIM_BackOffice already has ... the Complete ESS tab", which may refer to `PIM_Back_Office_ESS_Complete` (Gen A tab) rather than `Complete_ESS`. Page visibility: `PIM_Back_Office_ESS_Create = true` AND `ESS_Status__c` in (`New`,`Incomplete`) [AND `Type__c = Electronic Sticker Sheet` on Page3]. Tab `Complete_ESS` is **not in the package**. Title "Complete ESS", eyebrow "Complete ESS · <ESS number>".

Design rules from the header comment: tab-mounted (no `@api recordId`; reads `c__visitId`); a tab instance is reused, so `resetForNewVisit()` clears all state; sections open in place (accordion `allow-multiple-sections-open`); Review is a view flip; **the parent owns every Apex call** (exception: Review calls its own Apex, see below); one unit per add (Qty fixed 1).

Once `ESS_Status__c = 'Submitted'` (constant `STATUS_SUBMITTED = "Submitted"`, deliberately not a label) the whole screen is read-only with "This ESS has been submitted. Nothing on it can be changed here."

**Section 1 - ESS Info** (badge: `<rep> · travel stock · N co-owners`)
- Read-only: Hospital, Travel Stock (Place), Procedure Date, Primary rep, Notes (Case_Detail_Note__c).
- Co-owners: chips with remove; "Add a co-owner" picker -> `getCoOwners(visitId)` / `addCoOwner(visitId, userId)` / `removeCoOwner(visitId, visitorId)`.
  - Candidates = hospital account team not already on the ESS (no segment filter). Max 5 (`PIM_BOEss_CoOwnerCap`). Not after submit ("This ESS has been submitted, so its co-owners cannot be changed.").
  - A co-owner who owns lines (`OrderItem.LineItem_Owner__c`) cannot be removed: "{0} has {1} {2} on this ESS. Change the source on those lines first, then remove them." Primary can't be removed: "The primary rep owns this ESS and cannot be removed from it."
  - Writes: insert/delete `Visitor(VisitId, AssigneeId, Name, IsPrimaryResource = false)`.
- **Patient Information** (the only editable Visit field here; hint "Input patient information ONLY if customer requires it to issue purchase order.") - saved on blur via `savePatientInformation(visitId, text)` -> `Visit.Patient_Information__c` (trimmed, blank = null); refused after submit ("This ESS has been submitted and can no longer be changed.").

**Section 2 - Add Products** (child `pim_essBackOfficeProducts`, presentational; labels `PIM_BOProd_*`)
- Add control: "Lot or serial" (placeholder "Key the lot from the sticker"), Qty = 1 read-only, **Add**. Hint: "Lots are alphanumeric (e.g. F000123456). One unit per row — a sticker that says 3 becomes three rows."
- Flow per add: `resolveStockedLot(visitId, lot)` -> `addStockedLines(visitId, [line])` -> `checkLineStock` -> `getCoOwners` reload -> `notifyRecordUpdateAvailable`.
  - Payload written by the client: `Version_SKU_Product__c = resolved.productId`, `Lot_Number__c`, `Expiration_Date__c`, `Serial_Number__c` (if serialized), `Item_Number__c = resolved.sku`, **`Replenish_Item__c: true`** ("Replenishment defaults ON, per the client").
- Grid rows: product name, item/catalog number, lot or serial, expiry, price (from `PIM_EssPricingController.getAccountSkuPrices(accountId)`, hospital currency), reason, source (owner). Pills: "Not in TS inventory", "Expired", "Lot already on this ESS"; "Billing will price this line" when unpriced; running total with exclusions "{0} lines have no price yet and aren't in this total".
- Select mode -> bulk **Remove**, **Reason for charge** (modal; picklist values of `OrderItem.Reason_For_Charge__c` via `getPicklistValues` on master record type), **Source** ("Whose travel stock?"; hint "A line moved to someone who does not stock that lot keeps its place and is flagged Not in travel stock. It can be saved, but the ESS cannot be submitted until every line sits in its owner's stock.").
- Existing lines load via `PIM_EssAddProductsController.getLines` (shared with rep app).

Apex behind Add Products (`PIM_BackOfficeEssCreateController`):

| Method | Behaviour (verbatim rules / messages) |
|---|---|
| `resolveStockedLot(visitId, lot)` | Scope = travel-stock Locations of every Visitor (primary + co-owners) via `PIM_EssInventorySelector.repUserIds(visitId)`; segment gate from the Visit (`PIM_EssOfflineSegmentService.forVisit`), never the running user. Calls `PIM_EssLineService.resolve()` keyed-lot branch (tries the value as a serial first). If not in the roster's stock, searches **the whole org** (`SerializedProduct` `Status = 'Available'` by SerialNumber or Lot_Number__c; `Non_Serialized_Product__c` `IsActive__c = TRUE` by Lot_Number__c; limit 50, segment-filtered). Found elsewhere -> returned `recognized = true, notInStock = true` (named, not attributed). Found nowhere -> "Lot {0} is not in Penumbra inventory, so it cannot be added. Check the number against the sheet." Blank -> "Enter a lot number." |
| `addStockedLines(visitId, lines)` | Key = Version SKU + **lot, or serial when there is no lot** (serialized stock in this org has no lot). Per line: missing SKU/lot -> "Every line must carry a version SKU and a lot number."; not in roster stock but known in org for this SKU -> saved as **unrecognised** (`Unrecognized_Inventory__c = true`, `LineItem_Owner__c = null`, `TS_Location__c = null`); unknown anywhere -> refused (LotNotInInventory). Serialized: needs serial ("Lot {0} is serialized, so each line needs its serial number."), serial must be in stock ("Serial {0} on lot {1} is not in the travel stock of the rep or co-owners on this ESS."), each serial once ("Serial {0} on lot {1} is already on this ESS, so it cannot be added again."). Quantity cap across batch + existing lines: "{0} requested for lot {1}, but only {2} are available in travel stock." Priced parent: Version SKU `Catalog__c` -> active `Product2` with record type = label `Interventional` and `PEN_Catalog_Number__c` match, else `Parent_Product__c`; none -> "Lot {0} could not be matched to a priced catalogue item, so it cannot be added. Check the Catalog number on version SKU {1}."; duplicate catalogue -> "Catalogue number {0} matches more than one active Interventional product, so a line cannot be priced. Ask your administrator to check the product data." Writes forced: `Product2Id = parent`, `Is_Unknown_Barcode__c = false`, `Unrecognized_Inventory__c` as computed; `LineItem_Owner__c` defaults to the primary rep if they hold the unit, else lowest-Id holder. Then delegates to `PIM_EssAddProductsController.addLines` ("stamps OrderId, forces Quantity = 1 ... resolves PricebookEntryId / UnitPrice from the Order's own price book"), then `syncEssStatus`, `checkLineStockLogic`, and re-queries the lines. |
| `removeStockedLines(visitId, lineIds)` | Only lines on this ESS's Order ("One or more of those lines is not on this ESS, so nothing was removed."); deletes regardless of who created them (any back-office user may pick up any draft); `syncEssStatus`. |
| `checkLineStock(visitId)` | Returns Ids of lines **not in their owner's travel stock**. Also **writes** (private `resolveTravelStockLocations`, only while the ESS is not `Submitted`, failures logged not thrown): a line whose owner's travel stock holds that SKU + lot/serial gets `TS_Location__c` = the matching Location (lowest Id if several) and `Unrecognized_Inventory__c = false`; a line with no owner or no match gets `TS_Location__c = null` and `Unrecognized_Inventory__c = true`. Drives the "Not in TS inventory" pill and is the submit gate. |
| `setLineReason(visitId, lineIds, reason)` | Validates against active `OrderItem.Reason_For_Charge__c` picklist values ("\"{0}\" is not a reason for charge on this org."); blank clears. |
| `setLineOwner(visitId, lineIds, ownerId)` | Owner must be primary rep or a co-owner ("That person is not the rep or a co-owner on this ESS."). Sets `LineItem_Owner__c` and copies the owner's existing replenishment destination onto the moved lines (`Shipping_Methods__c`, `Replenishment_Address__Street__s/City__s/StateCode__s/PostalCode__s/CountryCode__s`, `Replenishment_Address_Ref__c`, `has_new_address__c`). Returns still-stranded line Ids; toast "Source changed" / "1 line is not in that rep's travel stock. Set its source to the rep who holds that lot, or remove it, before this ESS can be submitted." This is how an unrecognised line is resolved. |

Hub badge text: "No items yet" / "1 item" / "{0} items" / "{0} · {1} to source". Review blockers in the hub (verbatim): "Add at least one product to continue"; "1 line is not in its owner's travel stock. Set its source to the rep who supplied it, or remove the line." / "{0} lines are not in their owner's travel stock. Set their source to the rep who supplied each lot, or remove them."; plus the replenish blocker from the child.

**Section 3 - Choose Replenishments** (child `pim_essBackOfficeReplenish`; this child **calls Apex itself**: `getReplenishData`, `setRowReplenish`, `setAllReplenish`, `setOwnerShippingMethod`, `setOwnerAddress`, `createAddressForOwner`, `masterRecordTypeId`)
- Model: one card per **line owner** (travel-stock owner) -> rows grouped per product + lot/serial with a stepper (**One more** / **One fewer**, "Lot {0} · {1} used"); master toggle **Replenish everything**; count "{onCount} of {total}" ("{0} of {1} coming back").
- "ONE UNIT = ONE LINE. A row showing "3" is three OrderItems." Unrecognised lines (no owner) are absent; a Version SKU with `Product2.Block_ESS_Auto_Replenishment__c = true` is shown inert and its `Replenish_Item__c` is forced false on the record ("Product cannot be replenished.").
- Per owner: **Shipping method** = `OrderItem.Shipping_Methods__c` picklist (values in package include `F3` "FedEx EOD 3rdDay", `F1` "FedEx EOD 2ndDay", `FC` "FedEx Intl Priority", `F5` "FedEx O/N10:30AM", `F4` "FedEx O/N 8:30AM", ... - full list in the field file). One method per owner, written to every line of that owner; a clash yields "{0}'s lines carry more than one shipping method, so none of them can be ordered. Set the shipping method for {0} again."
- Per owner: **Delivery address** - "Saved addresses" = `Address` records under the owner's active travel-stock Location (`SELECT Id, ParentId, AddressType, Ship_To_Name__c, Street, City, State, PostalCode, Country FROM Address WHERE ParentId IN :locationIds ORDER BY CreatedDate DESC`), label "<Ship_To_Name__c> - <AddressType> - street, city, ST zip". "Or add a new one": Street, City, State/Province, Zip/Postal code, Country (US and CA only - `ALLOWED_COUNTRY_CODES = ['US','CA']`; "Replenishment addresses can only be in the United States or Canada."), Address type (active values of standard `Address.AddressType`), "Business Name (Optional)" (not offered for type `New Home`).
- Default address: an owner with lines coming back and no destination is auto-assigned their newest `Address` with `AddressType = 'New Home'` AND `SAP_Business_Partner__c != NULL` under their travel-stock Location ("that number IS the proof of vetting"); written with `has_new_address__c = false`.
- `createAddressForOwner(...)` inserts `Schema.Address(ParentId = owner's travel-stock Location (derived server-side), AddressType = validated type, LocationType = 'Travel Stock', Street, City, State = code, PostalCode, Country = code, Ship_To_Name__c, Primary_Rep__c = owner)` **without sharing** (inner `AddressFiler`), then points every line of that owner at it with `has_new_address__c = true` (this later raises `Has_Pending_Address_Review__c` at submit). Errors: "Choose correct Address Type." / "Address type is not valid" / "That owner has no travel stock location, so the address could not be filed. These lines will stay on hold until it is." / "The address could not be saved, so nothing was changed: {0}".
- `setOwnerAddress(...)` points the owner's lines at a saved Address (`Replenishment_Address_Ref__c` + address text compound fields, `has_new_address__c = false`). Comment: "PIM_ESSReplenishmentService ships to Replenishment_Address_Ref__r's current text, and PIM_ESSReleaseController refuses to release a held line with no Address linked."
- `setRowReplenish(visitId, lineIds, quantity)` turns on the first N units of a row (sign-off-free units first) and off the rest; `setAllReplenish(visitId, turnOn)` toggles all non-blocked lines. Turning on inherits the owner's destination.
- Blocker (server sentence, `ReplenishData.blocker`): "Choose {0}." where {0} joins "a delivery address for {owner}" / "a shipping method for {owner}" with ", and ", plus shipping clashes. Load failure: "The replenishment list could not be loaded, so this ESS cannot be submitted yet. Reload the page and try again." Empty states: "No products yet" / "Add the products that were used before choosing what to restock."; "Nothing will be restocked" / "The products that were used are still recorded and still charged."
- Unfinished: `MANAGER_ORDERED_REASONS` and `NEEDS_SIGN_OFF_REASONS` are empty sets ("Both still empty - a known gap. Copy from pim_essLibRules before release.").

**Review & Submit** (child `pim_essBackOfficeReview`; calls `getReviewData` and `submitEss` itself; labels `PIM_BORev_*`)
- Shows: hospital + city, procedure date, ESS number, primary rep (Visit Owner), co-owner names (Visitor rows, non-primary), lines (code = ProductCode or Name; meta = serial, else lot, else "No lot recorded"; price; replenish flag; unrecognised flag), "Total to be invoiced" (sum of `UnitPrice`), replenish count. "Review carefully. You cannot make any changes after submission." First 4 lines, "Show all {0} lines" / "Show fewer lines". "Edit products" / "Back to hub" return to the hub view.
- No signature, photos or files (rep path keeps them).
- `getReviewData` runs `buildReplenishData` **first** (which applies default addresses and unflags blocked lines) and returns its `blocker`.
- `submitEss(visitId)` server-side gates (verbatim): already submitted -> "This ESS has already been submitted."; zero lines -> "Add at least one product before submitting."; replenish blocker -> that sentence; stranded lines (= `checkLineStock` non-empty, which also covers unrecognised lines) -> "1 line is not in its owner's travel stock, so it cannot be replenished. Set its source to whoever supplied it, or remove the line." / "{0} lines are not in their owner's travel stock, so they cannot be replenished. Set their source to whoever supplied them, or remove them." Then **writes `Visit(ESS_Status__c = 'Submitted', Visit_Submitted_Date__c = Date.today())`** - "Sets the status. That is the whole submission." Replenishment is raised asynchronously by `PIM_ESSSubmitHandler` off `ESS_Submitted__e` ("this class must never call PIM_ESSReplenishmentService").
- Returns `SubmitResult {essNumber, accountName, procedureDate, total, lineCount, replenishCount}`. Confirmation: "Submitted", "ESS number {0}", "What happens now", "Do not submit it again.", "Done".
- **GOTCHA**: the confirmation getters read `result.requestsCreated`, `linesRequested`, `heldForAddress`, `awaitingApproval`, `notRequested`, none of which `SubmitResult` returns, so the screen always shows "No replenishment orders were raised for this ESS." and no held/approval lines, even when replenishment is raised moments later by the async handler (inferred from code; not observed in an org - UNVERIFIED on screen).

#### 4.4.2 Gen A completion screen - `pim_essBackOfficeComplete` + `pim_essBackOfficeLines` (entry button not placed)

- Reached by WebLink `Complete_ESS_Back_Office` ("Complete ESS", `/lightning/n/PIM_Back_Office_ESS_Complete?c__visitId={!Visit.Id}`, openType sidebar). **That button is not placed on any flexipage or the Visit layout in the package**; tab `PIM_Back_Office_ESS_Complete` (granted in both back-office permission sets) is not in the package. Its role (legacy vs alternate) is UNVERIFIED - confirm with the owning team before recreating.
- Title "Complete ESS — Back Office". Header (rep, hospital, co-owners, travel-stock location, procedure date, case notes) editable via **Save details** -> `updateVisitHeader(...)` only while `ESS_Status__c = 'Incomplete'` and the Order has **zero** lines ("Only an ESS that is still Incomplete can have its details changed." / "This ESS already has {n} line(s), so its details cannot be changed. Remove the lines first, or submit it as it stands."); same `resolveHeader` checks as create; co-owner Visitor rows reconciled (delete removed, insert added); Visit `OwnerId`/`VisitorId` move together. On-screen lock text: "These details are fixed while the ESS has lines on it. Changing the rep or the hospital would invalidate the travel stock the lines were checked against — remove the lines first if one of them is wrong."
- Lines grid (`pim_essBackOfficeLines`, not exposed): lot + **quantity (capped at 20 per add - "a typo fence")**; N units = N inserts; serialized lots must be keyed one at a time ("A serial number identifies a single unit, so this one cannot be keyed as a quantity. Key each serial on its own row."); duplicate-lot warning via `c/pim_DuplicateLotDetector`. Payload has **`Replenish_Item__c: false`**; per-line replenish toggle saved via `PIM_EssAddProductsController.updateLines([{Id, Replenish_Item__c}])`.
- **Strict stock rule**: `resolveStockedLot` refuses any lot not in the rep's/co-owners' travel stock ("Lot {lot} is not in the travel stock of the rep or co-owners on this ESS, so it cannot be added."); `addStockedLines` enforces stock, serials, quantity cap (same message shapes as Gen B but hard-coded strings), derives the Interventional parent, forces `Is_Unknown_Barcode__c = false`, `Unrecognized_Inventory__c = false`, and is "FIRST WRITER OF OrderItem.Version_SKU_Product__c". `removeStockedLines` same as Gen B. No reason/owner/replenishment-destination editing.
- **Submit** -> `submitVisit(visitId)`: `update new Visit(Id = visitId, ESS_Status__c = 'Submitted', Visit_Submitted_Date__c = Date.today())`. No server-side line-count/blocker checks beyond the permission gate. Error on screen: "The ESS could not be submitted. It is still open, and nothing was lost."

#### 4.4.3 What happens after submit (both generations; detail belongs to the submit/replenishment section)

`PIM_VisitTriggerHandler.handleAfterUpdate` on `ESS_Status__c` changing to `'Submitted'` -> `PIM_BackOfficeNotificationService.notifyEssSubmit` (rep notice) and `PIM_ESS_ReportController.publishOnSubmit` (publishes `ESS_Submitted__e(ESS_Id__c)`). Subscriber `PIM_ESSSubmitHandler`: 0 drop non-Visits/split/`Discard`; 0b stamp `FSO_Team__c` + `notifySubmitted`; 1 set flags `Has_Inventory_Discrepancy__c` (line not in TS location / unknown barcode / missing `Item_Number__c` or `Version_SKU_Product__c`), `Has_Complaint_Pending__c` (Complaint reason), `Has_Pending_Address_Review__c` (replenish line with `has_new_address__c`); 2 Billing integration log row; 3 `PIM_ESSReplenishmentService.raiseRequests`; 4 ESSDemo log row when a line is "Demo In Field". The flow on `ESS_Submitted__e` calls `PIM_ESS_ReportController.initiatePDF_Generate` (PDF, see 4.6).

Back-office record-page actions on a submitted ESS (all gated `PIM_Back_Office_ESS_Create` + desktop): **Release Billing** (`pim_essReleaseBilling`), **Release Replenishment** (`pim_essReleaseReplenishment`), **Inventory fixed — release** (`pim_essReleaseInventoryFixed`), **Split ESS** (`pimEssSplit`), **Discard ESS** (flow `PIM_ESS_Discard`), **Regenerate PDF** (flow `PIM_ESS_Regenerate_PDF`, hidden when status `New`/`Incomplete`/`Discard`), **Bulk Edit Lines** (URL button -> flow `PIM_ESS_Bulk_Edit_Lines`). These belong to other sections; listed here so the page can be recreated.

#### 4.4.4 Demo conversion - `pim_essDemoConversion`

- Purpose (header): "Review step after scanning: the rep converts scanned units from billable to non-sterile demo". It is a **rep-side**, in-memory UI: expands aggregated scan rows into one row per unit, toggle per unit; when on, displays SKU prefixed `D-` and reason `'Demo In Field (Non-sterile use)'`. "Conversion only; no save path and no price".
- States that the reason belongs in `Inventory_Movement_Scanned_Line_Items__c.Invoice_At_Best_Price__c` ("Do NOT write the legacy Reason_For_Charge__c text field instead").
- Targets AppPage/HomePage/RecordPage, but **it is not placed on any flexipage and no LWC in the package composes it** (header says "Composed inside pim_ScanLineItemMock", which does not exist in this package; only `pim_ScanLineItem` exists and does not reference it). Status: **orphan / prototype**. Not part of the back-office flow. The back-office-relevant demo behaviour is downstream: submit handler step 4 creates an ESSDemo log row for lines with reason "Demo In Field".

### 4.5 Notifications to back office

Owner class: `PIM_BackOfficeNotificationService` (without sharing) decides **who** and **when**; `PIM_NotificationService` sends. Each send names a `PIM_Notification_Setting__mdt` record (fields in package: `PIM_Active__c`, `PIM_Send_In_App__c`, `PIM_Send_Email__c`, `PIM_In_App_Template__c`, `PIM_Email_Template__c`, `PIM_From_Address__c`, `PIM_Notification_Type__c`, `PIM_Remind_After_Hours__c`) which picks channels and templates. Delivery is async: `send()` publishes `PIM_Notification__e`, a subscriber renders and sends (in-app bell on custom notification type `PIM_BackOffice_Notifications` - desktop + mobile, no Slack - when the setting's type is blank; label `PIM_BackOffice_NotificationType` = `PIM_BackOffice_Notifications`). Email From = setting's From Address if it is a verified Org-Wide Email Address (ESS: `order@penumbrainc.com`, runbook H10), else the Automated Process user email. Never throws; failures to `PIM_AppLogger`.

**The `PIM_Notification_Setting__mdt` records (N_ESS_01 etc.) are NOT in the package source** - recreate them; channel flags below come from the class header and runbook, not from records (UNVERIFIED per record).

| Setting key (constant) | When | Recipients | Channel (per class header / runbook) | Template (likely, by name) |
|---|---|---|---|---|
| `N_ESS_02` (`REP_SUBMITTED`) | Synchronously in Visit after-update when `ESS_Status__c` becomes `Submitted` (`notifyEssSubmit`) | `Visit.OwnerId` (the rep) | In-app | `PIM_ESS_Submitted_Rep` - subject "ESS submitted", body "ESS {{{Visit.Name}}} for {{{Visit.PIM_Hospital__c}}} has been submitted. A PDF summary will be sent to your email." |
| **`N_ESS_01`** (`BACK_OFFICE_SUBMITTED`) | After `PIM_ESSSubmitHandler` stamps `FSO_Team__c` (`notifySubmitted`, async on `ESS_Submitted__e`) | **`PIM_BackOfficeUserSelector.forTeam(Visit.FSO_Team__c)`** | In-app (row 8) | `PIM_ESS_Submitted_Back_Office` - subject "ESS submitted", body "ESS {{{Visit.Name}}} submitted to {{{Visit.FSO_Team__c}}} queue for review." |
| `N_ESS_02b` (`CO_OWNERS_SUBMITTED`) | Same moment | Distinct `OrderItem.LineItem_Owner__c` on the ESS minus the Visit owner | In-app + email | UNVERIFIED |
| `N_ESS_20` (`REP_PDF`) | When the submit PDF titled exactly `ESS # <Visit.Name>_v1` is linked to the Visit (ContentDocumentLink trigger -> `notifyFilesLinked`) | Visit owner | Email with the PDF attached (`_v2`+ regenerations send nothing) | `PIM_ESS_Submitted_PDF` - subject "ESS {{{Visit.Name}}} for {{{Visit.Visit_Date__c}}} at {{{Visit.PIM_Hospital__c}}} has been submitted"; body includes "If any changes are needed to this case, do NOT submit a new ESS. Please contact your CFSO team by email at order@penumbrainc.com or use in-app messaging." |
| `N_ESS_04` (`FILE_REP`) | Any other file linked to a Visit whose status is not open (`PIM_ESSLock.isOpen` false, i.e. submitted onward) | Visit owner | In-app (row 7) | `PIM_ESS_File_Added` (UNVERIFIED mapping) - subject "File attached", body "File attached to ESS {{{Visit.Name}}}." |
| **`N_ESS_03b`** (`FILE_TEAM`) | Same | **`forTeam(Visit.FSO_Team__c)`** | In-app + email (rows 7, 9) | `PIM_ESS_File_Added` (UNVERIFIED) |
| **`N_ESS_03`** (`FILE_OWNERS`) | Same | Claim owners `{CFSO__c, FSO_Review_Owner__c}` minus nulls, **minus anyone already in the team set** ("One bell each") | In-app (row 9) | UNVERIFIED |

Files named with prefix `ESS # ` other than `_v1` are skipped entirely (system PDFs are never a "file added"). Files on a draft (`New`/`Incomplete`) notify nobody ("a draft's photos are the rep's own work in progress"). Guard: if fewer than 10 SOQL queries remain, the file notice is skipped and a WARN log row written ("File-added notice not sent: too many files in one transaction.").

**Team resolution - `PIM_BackOfficeUserSelector.forTeam(team)`** (without sharing, cached per transaction):
1. `all = backOffice()` = active assignees of any permission set (incl. PSG aggregates) granting custom permission `PIM_Back_Office_ESS_Create`, excluding permission set `PIM_Build_Access`.
2. If team not blank: `SELECT UserOrGroupId FROM GroupMember WHERE Group.DeveloperName = :groupName AND Group.Type = 'Regular'` with `groupName = 'PIM_FSO_' + team` (`PIM_FSO_East`, `PIM_FSO_Central`, `PIM_FSO_West`); keep only members that are in `all`. **Direct user members only** - nested groups/roles are not expanded.
3. If no team or nobody qualifies -> **all back office** ("so an ESS is never announced to no one").

Rep notice on PO processed: flow `PIM_ESS_PO_Processed_Notice` (Visit after-update, `ESS_Status__c` = `PO Processed`) -> setting `N_ESS_09` -> rep owner (template likely `PIM_ESS_PO_Processed`; email From per runbook H10).

Other back-office-facing notices exist in other areas (approval needed / reminders `PIM_ESS_Approval_*`, holds `PIM_ESS_Hold_Inventory`, `PIM_ESS_Hold_New_Customer`, PO processed `PIM_ESS_PO_Processed` / `N_ESS_09`) - not owned by this section.

Stale comment gotcha: `PIM_BackOfficeESSController.createVisitOnBehalf` says the selector picks recipients "by Profile.Name = 'PIM_Ops_User' and UserRole.Name = 'CFSO'" - the code no longer does that (it uses the custom permission + `PIM_FSO_*` groups).

### 4.6 PIM_ESS_ReportController and PIM_ESSActivityController

#### 4.6.1 `PIM_ESS_ReportController` - the ESS summary PDF (not a "reports" controller)

Despite the name it has **no @AuraEnabled methods**. It is (a) the Visualforce controller of page `PIM_ESS_SummaryReport` (renderAs PDF), (b) the trigger-side publisher of `ESS_Submitted__e`, and (c) the `@InvocableMethod` the platform-event flow calls. `without sharing` ("the flow runs as the Automated Process user"). "NOTHING HERE EVER THROWS" - failures are logged via `PIM_AppLogger`.

Chain (header verbatim): `Visit trigger -> ESS_Submitted__e -> flow -> initiatePDF_Generate() -> stages the signature, enqueues PdfJob -> PdfJob renders the page and files the PDF on the Visit`.

| Member | Behaviour |
|---|---|
| `publishOnSubmit(Set<Id> visitIds)` / `publishOnSubmit(List<Visit>, Map<Id,Visit>)` | Publishes one `ESS_Submitted__e(ESS_Id__c = visitId)` per Visit whose `ESS_Status__c` became `'Submitted'`; de-duplicated per transaction (`publishedIds`); publish failures logged (`PIM_AppLogger.logDatabaseErrors`). Called from `PIM_VisitTriggerHandler.handleAfterUpdate`. |
| `@InvocableMethod(Label='Initiate PDF Generation') initiatePDF_Generate(List<FlowParameters>)` | Input `visitId` (flow must map "Triggering ESS_Submitted__e > ESS Id"). Reads `Visit.ESS_Signature_Image__c` (a `data:` URI), decodes it into a staging `ContentVersion`, enqueues `PdfJob(visitId, sigVersionId)`. |
| `PdfJob implements Queueable, Database.AllowsCallouts` | Renders `/apex/PIM_ESS_SummaryReport?id=<visitId>[&sigId=<cvId>]` with `getContentAsPDF()`, files a **new** file titled `buildFileTitle(v)` = `ESS # <Visit.Name>_v<n>` (next unused n), deletes the staged signature. Two transactions on purpose (callout after DML not allowed). |
| VF controller (constructor reads `?id`, `?sigId`, `?nosig`) | Visit query verbatim: `SELECT Id, Name, ESS_Status__c, Domain__c, Visit_Date__c, Visit_Submitted_Date__c, Case_Detail_Note__c, Hospital_Name__c, Patient_Information__c, MRN_Number__c, ESS_Signer_Name__c, ESS_Signer_Title__c, LocationId, Location.Name, AccountId, Account.Name, Account.Penumbra_Account_Number__c, Account.BillingStreet, Account.BillingCity, Account.BillingState, Account.BillingPostalCode, Account.BillingCountry, OwnerId, Owner.Name, ParentVisitId FROM Visit WHERE Id = :visitId LIMIT 1`; Order by `Visit__c`; OrderItems by dynamic SOQL (optional fields `Lot_Number__c`, `Is_Override__c`, `Overridden_Price__c` used only if they exist; reason from `Invoice_At_Best_Price__c` picklist preferred over `Reason_For_Charge__c` text). Exposes: account name/address/sold-to, visit & submitted dates, case detail, travel stock, order number, notes, patient information / MRN, signer name/title/image, primary owner + co-owners, split-copy flag, `lines` (`POLine`: productCode, productDescription, lotNumber, reasonForCharge, tsLocation, tsLocationOwner, quantity, unitPrice, lineTotal, priceBlank, priceHidden), totalPrice, currency, Penumbra office block. `Product2.Price_Hidden__c` -> cell prints "Price Hidden" and the line is left out of the grand total. No signature on split copies (`ParentVisitId`/`Has_Been_Split__c`) or reprints (`?nosig=1` from `PIM_RegeneratePDF`). Errors shown in-document: "No Visit record was supplied to this report, so there is nothing to show." / "No order lines could be read for this Visit." |

Back-office relevance: `Visit_Submitted_Date__c` must be written on submit (both back-office submit methods do) "or it would put an undated ESS on every back-office PDF"; the `_v1` PDF triggers the `N_ESS_20` email to the rep (4.5); back office can reprint via **Regenerate PDF** (flow `PIM_ESS_Regenerate_PDF` -> `PIM_RegeneratePDF`). `Specs/ESS_REPORTS_DECISIONS.md` concerns Salesforce **reports/dashboards** (folders shared to public group `PIM_ESS_Back_Office` "PIM - ESS Back Office", filter `Account.Domain__c = 1710`, dashboards run as viewer) - not this class.

#### 4.6.2 `PIM_ESSActivityController.getActivity(Id visitId)` - the "ESS activity" panel

`@AuraEnabled(cacheable=true)`, `without sharing` (ProductRequest is Private), **no DML**, no permission check ("Who sees the panel is who sees the Visit page"). Consumer: `pim_essActivityPanel` (Visit record page, Large form factor only; card "ESS activity"; refreshes once on load via `refreshApex`).

Returns `Activity`:
- `show` - false unless `VisitType.Name = 'Electronic Sticker Sheet'` AND `Visit_Submitted_Date__c != null`. (For an unsubmitted ESS only `failed` is filled.)
- `closedNote` - "This ESS was discarded — nothing more will be sent." when `ESS_Status__c = 'Discard'`.
- `lines` (table "Lines on this ESS"; columns Item, Lot (link), Travel stock, Replenishment) - one row per `OrderItem` with `Order.Visit__c = :v.Id AND Replenish_Item__c = TRUE`. `replenishment` text, first match wins (verbatim): `Requested` | `Rejected by Area Director` | `Won't be sent — ESS discarded` | `Waiting for Area Director approval` | `Waiting — inventory discrepancy` | (new address) `Ready — use Release Replenishment` or `Waiting — <reason>` | `Not requested — <skip reason>` | `Not requested. Use Release Replenishment to send it again.` (mixed shipping in a group -> `Not requested — <MIXED text>`).
- `sent` (table "Sent to SAP"; columns What, Going to, Sent, SAP document, Where it is, Log) - one row per ProductRequest (`What = 'Replenishment (ZTB)'`), a "Not yet"/waiting row per owner group still waiting, `'Waiting for Area Director approval'` rows, `'Won't be sent — rejected by Area Director'` when every line in a group was rejected, and one billing row `'Billing (ZTA + ZTR)'` (or `'Billing — split (ZTR)'` for a split child) whose wait text is `No ESS order — nothing to release` / `Waiting — <flag labels>` / `Ready — use Release Billing`. `whereItIs` maps `PIM_Integration_Log__c.Status__c`: `In Queue` -> "Queued", `Pulled from SF` -> "With SAP", `Success` -> "Complete", `Failed` -> "Failed" (red).
- `failed` - newest `PIM_Integration_Log__c` rows (by `Object_Record_Id__c` in Visit + request Ids) with `Status__c = 'Failed'` (name, url, process). "back office re-queues by setting the log row's Status to In Queue, never from here" (integration log page shows editable `Status__c` and a **Retry Sync to SAP** action for back office).

Reasons are never re-derived: it delegates to `PIM_ESSReleaseController.notReady`, `PIM_ESSReplenishmentService.skipReason / mixedShipping / shipToBp`, `PIM_ESSHoldEvaluator`.

#### 4.6.3 `PIM_AsyncApexJobSelector`

Utility only: `classNamesById(Set<Id> jobIds)` -> `Map<Id,String>` of `AsyncApexJob.ApexClass.Name`. Used by `PIM_BatchApexErrorEventTriggerHandler` for error logging. No back-office UI relevance.

### 4.7 Record pages, tabs, layouts

Raw component/field tables are generated elsewhere; this is the functional view. **Page activation (org default / app / profile assignment) is not in the package** (no CustomApplication or object action overrides for standard objects) - which Visit page is live for which profile must be set by hand in the target org (UNVERIFIED which one is active; Visit_Record_Page3 and _Page6 are the ones carrying the back-office actions). Gating shorthand: **BO** = `{!$Permission.CustomPermission.PIM_Back_Office_ESS_Create}`; **BO-view** = `PIM_ESS_Back_Office`; **Desktop** = `$Client.formFactor = Large`.

#### 4.7.1 Visit pages (4)

**Visit_Record_Page3** (label "Visit Record Page", template recordHomeTemplateDesktop) - the main combined ESS + Audit + Disposition page; the most complete back-office page.
- Banner text by type: "Electronic Sticker Sheet (ESS)" (VisitType = Electronic Sticker Sheet), "Expiration Disposition".
- Hold banners (each visible when its flag is true; verbatim): "⚠ Inventory Discrepancy - Replenishment and billing are held until back office resolves the discrepancy." / "⚠ Pending New Customer Setup - Billing transactions are held. Update and release billing once new customer setup is complete." / "⚠ Pending Complaint Submission - Billing transactions are held. Update and release billing once complaint submission is complete." / "⚠ Pending Review - Replenishments are held for affected TS locations. Review new address request." Helper text "Filled in automatically. No action needed."
- Highlights actions (each with visibility): rep phone `PIM ESS Hub Online` (PIM_ESS_Reps + Small + Is_My_ESS_Visit__c = Yes + status New/Incomplete + Type ESS); **Start ESS (Back Office)** (BO + status New/Incomplete + Type ESS); **Bulk Edit Lines** (Desktop + BO + Type ESS); **Edit** (BO-view); **Regenerate PDF** (Desktop + BO + status not New/Incomplete/Discard + Type ESS); **Split ESS**, **Discard ESS**, **Release Billing**, **Release Replenishment**, **Inventory fixed — release** (Desktop + BO + Type ESS); rep **Discard** (`Discard_ESS_Rep`: Is_My_ESS_Visit__c = Yes + NOT BO + status New/Incomplete + Type ESS); audit actions for audit types; New Task, Post, Note.
- Field sections: Information (Account, ESS Status, Visit Type, Case Detail Notes, Visit Date, Visit Submitted Date, Visitor, Hospital Address when a new hospital); **Critical ESS Status Flags** (`Has_New_Hospital__c` + `Hospital_Address__c` when set, `Has_Pending_Address_Review__c`, `Has_Inventory_Discrepancy__c`, `Has_Complaint_Pending__c` + `Complaint_Case_ID__c` when set - editable, this is how back office clears a hold); **ESS Information** (visible only VisitType = Electronic Sticker Sheet AND BO-view): split info (`Split_Date__c`, `Split_By__c`, `ParentVisitId`, `Has_Been_Split__c`) and **the claim fields `CFSO__c` (FSO Billing Owner), `FSO_Review_Owner__c`, `FSO_Team__c`** - editable; **Patient Information** (`Patient_Information__c`); Audit Information (audit types); System Information (`Created_By_Back_Office__c` read-only, Place, Planned Start, Started Online/Offline, Submitted In Offline Mode).
- Tabs: Details, Files, Chatter, **ESS Activity** (`pim_essActivityPanel`; tab visible VisitType ESS + Desktop + BO-view), Disposition Lines, Visit History, Recon Team Workbench / Scanned / Recon / Reason Lines (audit types).
- Related lists: Order (`Order__r`, for ESS: Order Number, Total Quantity, Total Amount, ZTR Number, PO Number, Invoice Number), Scan Lines, Visitors (Name, IsPrimaryResource), Activity.
- What the back-office user does here: claim (set billing / review owner), fix team, clear hold flags, set PO statuses (mechanism UNVERIFIED, see §4.4.0), press Start ESS (Back Office) for New/Incomplete ESSs, release/split/discard/regenerate on submitted ones, read the ESS Activity tab.

**Visit_Record_Page6** - a leaner ESS page with the same back-office action set (Start ESS (Back Office) = BO + status New/Incomplete; Bulk Edit / Release Billing / Release Replenishment / Inventory fixed — release / Split / Discard = Desktop + BO; Regenerate PDF = Desktop + BO + status not New/Incomplete; Edit = BO-view; rep Discard and `PIM ESS Hub Online` when status not Submitted). Hold banners shorter (verbatim): "⚠ Inventory discrepancy — replenishment and billing are on hold until back office resolves it." / "⚠ New customer setup — billing is on hold until the account is created." / "⚠ Complaint not yet filed — billing is on hold until the complaint is filed." / "⚠ Pending review — replenishment for the affected location is on hold." Information section is all read-only except `Patient_Information__c` (editable for BO-view, read-only otherwise); includes `Created_By_Back_Office__c`. Tabs: Details, Files, Chatter, Activity, Disposition Lines, Related, Visit Products, **ESS Activity** (VisitType ESS + Desktop + BO-view). Related list Order. **No claim fields on this page** - claiming needs Page3 or list-view inline edit.

**Visit_Record_Page** - older generic page: Information (Account, ESS Status, Visit Type, Visit Date, Submitted Date, Visitor, split fields, offline flag), tabs Details/Files/Related/Visit Products, embedded `pim_essCreate` (rep create), phone-only buttons `Start_Audit` (Recon) and `Start_Erpo`, Visit.view (Small). No back-office gating.

**Visit_Record_Page2** - audit test page (tabs "Audit Sales Rep Test Online/Offline" with `pim_audHubOnline`/`pim_audHubOffline`) plus Information incl. `Created_By_Back_Office__c`, `Patient_Information__c`. Not back office.

#### 4.7.2 Order / approval / replenishment pages

**ESS_Order_Page** (Order, single column): red banner when `Lines_Needing_Approval__c > 0`: "This ESS Order has lines that need Area Director's approval for replenishment." Fields: Account, Visit (read-only), Lines Needing Approval, Start Date, Order Number, Total Amount, ZTR Number, Price Book, Status, Record Type, Activated Date. Related: Order Products (10 rows), Product Requests filtered `RecordType = ESS_Replenishment` (Name, Destination Location, Status, Shipment Type, ESS Visit), History. Runbook (line ~681): Order page **layout** assignment "ESS Order Layout" is set by hand per profile.

**PIM_ESS_Replenishment_Approval_Record_Page** (`PIM_ESS_Replenishment_Approval__c`): highlights + `pim_essApprovalDecision` (approve/reject screen for AD or the `PIM_ESS_Approval_Fallback` queue - approval section). Assigned via the custom object's action override (object file present). Tab `PIM_ESS_Replenishment_Approval__c` (motif Custom18: Form) is in the package.

**Product_Request_Record_Page** (ProductRequest): highlights, Details, related Product Request Line Items (Name, Product, Qty Requested, Status, Order Product) and Shipments (Name, Status, SAP Delivery Number), activity.

**Product_Request_Line_Item_Record_Page** (ProductRequestLineItem): Information (number, product, qty, UoM, currency, parent, need-by), Shipping Information (Order Product, Status, SAP Item Number, Source/Destination Location, Shipment Type, Ship To Address), activity.

#### 4.7.3 Integration / logging pages (back-office operational)

**PIM_Integration_Log_Record_Page** (`PIM_Integration_Log__c`): fields Name, Object, Object Record Id, **Status__c (editable for BO-view, read-only otherwise)** - how back office re-queues a Failed row ("set the log row's Status to In Queue"), Business Process Name, Data Operation, Sent Date, SAP Document, View SF Record, Linked Reference, Retry. Actions: Edit (BO-view), **Retry Sync to SAP** (`PIM_Integration_Log__c.Retry_Sync_to_SAP`; (BO OR System Administrator profile) AND Status = Failed). Tab `PIM_Integration_Log__c` (Custom19: Wrench) in package.

**PIM_Log_Entry_Record_Page** (`PIM_Log_Entry__c`, simple view): app error log (status editable; severity, category, class/method/line, exception, record, message, stack, context JSON). Admin/support use.

#### 4.7.4 Inventory master-data pages

**Location_Record_Page2** (Location): read-only Information (active, type, domain, scan rates, segment, franchise, expired-inventory flag, account numbers, plant, account, AD, RM, discrepancy rates; editable `Is_Ineligible_For_Audits__c`, `Consignment_Type__c`). **Addresses related list shown twice with opposite visibility**: BO users get the variant with "New" (Name, AddressType, SAP_Business_Partner__c, Vetting_Status__c, Ship_To_Name__c), non-BO get the read-only variant - this is where travel-stock replenishment addresses are vetted. Product Items related list.
**Serialized_Product_Record_Page**, **Version_SKU_Record_Page** (Product2, "Version SKU" section: Name, Parent Product, Catalog, Version, Item Number, SAP Material Code, hierarchy, material status, franchise, segment, active), **Scan_Line_Record_Page** (`Scan_Line__c`, sections switch on `Scan_Type__c`/`Is_Recon_Row__c`/`Is_Reason_Row__c`: Scanned Line / Recon Line / Reason Line / Disposition / Scan Details) - read-only reference pages used while investigating lines.

#### 4.7.5 Offline record viewers (rep/mobile, "View" quick actions)

`pim_VisitRecordViewer`, `pim_OrderRecordViewer`, `pim_AccountRecordViewer` are LWCs bound to the reserved quick actions `Visit.view`, `Order.view`, `Account.view` (type LightningWebComponent, label "View"), targets RecordAction (ScreenAction) and RecordPage (Small + Large). They render from LDS `getRecord` so they work from the offline briefcase `Penumbra_Inventory_Managment` (static templates so the Komaci analyzer primes them). Fields:
- Visit: Account (+Name), Visit Type (+Name), Visit Date, Visit Submitted Date, ESS Status, Visitor (optional `Visit.Visitor.Name`).
- Order: Account, Order Number, Visit, Order Start Date (EffectiveDate), Activated Date, Status, Order Amount (TotalAmount), optional `Lines_Needing_Approval__c`.
- Account: Types__c, Field_Inventory_Type__c, Record Type, Currency, Penumbra_Account_Number__c, Customer_Identifier__c, Stage__c, Legal_Name__c, Primary_Neuro_TM__c / Primary_Vasc_TM__c / Primary_Embo_TM__c (+names), Parent_Network_1__c (+name), Customer_Group__c, Domain__c.
They are not back-office specific; included because `Visit.view` appears on Visit_Record_Page (Small).

#### 4.7.6 Tabs

| Tab | In package? | Hosts | Granted by |
|---|---|---|---|
| `Complete_ESS` | **No** | `pim_essBackOfficeHub` (per label `PIM_BOHub_NoVisitMessage` + WebLink URL) | `PIM_ESS_Create_Back_Office` (Available) |
| `Create_Ess` | **No** | presumably `pim_backOfficeEssCreate` (UNVERIFIED) | `PIM_ESS_Create_Back_Office` (Visible) |
| `PIM_Back_Office_ESS` | **No** | presumably `pim_essBackOfficeCreate` (UNVERIFIED) | `PIM_Back_Office_ESS` (Visible) |
| `PIM_Back_Office_ESS_Complete` | **No** | `pim_essBackOfficeComplete` (per WebLink `Complete_ESS_Back_Office` URL) | `PIM_Back_Office_ESS` (Visible), `PIM_ESS_Create_Back_Office` (Available) |
| `My_InventoryOnline` | Yes | LWC `pim_essMyInventoryOnline`, label "My Inventory" | rep area |
| `PIM_ESS_Replenishment_Approval__c` | Yes | object tab | approval area |
| `PIM_Integration_Log__c` | Yes | object tab | integration area |

The Lightning app that groups these tabs is **not in the package** (`applications/` is empty).

#### 4.7.7 Layouts (functional)

- **Visit-Visit Layout**: Information section - read-only Account, ESS Status, Visit Type, Visit Submitted Date, Visitor, Has Been Split, Parent Visit, Split Date/By, Disposition Status, `Created_By_Back_Office__c`, Submitted In Offline Mode, Started Online/Offline; required Visit Date, Planned Start, Place; **editable `Patient_Information__c`**. Custom Links and System Information sections. No back-office custom buttons on the layout (buttons are placed on the flexipages).
- **Location-Location Layout**: standard Location detail (used by Location pages / mobile).
- Audit/recon layouts (`PIM_Audit_Exchange__c`, `PIM_Audit_Lot_Movement__c`, `PIM_Audit_Reason_Code__c`, `PIM_ERP_Transaction__c`, `PIM_Location_Quarter_Metric__c`, `PIM_Recon_Doc_Type__c`, `PIM_Recon_Setting__mdt`, `PIM_Swap_Rule__c`) - not back-office ESS; owned by the audit section.
- Order "ESS Order Layout" referenced by the runbook is **not in the package**.

### 4.8 Recreation notes

#### 4.8.1 Decide first: which generation to rebuild

- ("Gen A"/"Gen B" are this document's labels; age ordering UNVERIFIED.) **Gen B is what the record pages use**: `pim_backOfficeEssCreate` -> Visit -> **Start ESS (Back Office)** -> `pim_essBackOfficeHub` (+ `pim_essBackOfficeProducts`, `pim_essBackOfficeReplenish`, `pim_essBackOfficeReview`) on `PIM_BackOfficeEssCreateController`. It allows "real but not held" units (saved as unrecognised, must be re-sourced before submit), manages co-owners, reasons, sources, replenishment destinations and patient info.
- **Gen A** (`pim_essBackOfficeCreate`, `pim_essBackOfficeComplete`, `pim_essBackOfficeLines` on `PIM_BackOfficeESSController`) is still deployed and still the only class with the explicit custom-permission gate; its "Complete ESS" button is not placed anywhere. Gen A's create screen even tells users to continue with "Start ESS (Back Office)" (the Gen B hub). Confirm with the owning team whether Gen A should be recreated at all.
- If you recreate only Gen B, **add a `FeatureManagement.checkPermission('PIM_Back_Office_ESS_Create')` gate** (or accept that class access alone gates it) - `PIM_BackOfficeEssCreateController` has none.

#### 4.8.2 Configuration dependencies (must exist in the target org)

In the package (deploy with it):
- Custom permissions `PIM_Back_Office_ESS_Create`, `PIM_ESS_Back_Office`, `PIM_ESS_Reps`.
- Permission sets `PIM_Back_Office_ESS` (custom permission + Modify All Visit/Order/OrderItem + Apex + tabs), `PIM_ESS_Create_Back_Office`; permission set groups `PIM_BackOffice`, `PIM_BOAdmin`.
- Custom labels: `PIM_BOEss_*` (68), `PIM_BOHub_*`, `PIM_BOProd_*`, `PIM_BORep_*`, `PIM_BORev_*`, plus configuration labels `PIM_ESS_Split_Profiles` (= `System Administrator, PEN Sales FIM`; never translate), `ESS_Travel_Stock_Case` (= `Electronic Sticker Sheet`, must equal the WorkType Name), `Interventional` (= `Interventional`, Product2 record type DeveloperName), `PIM_BackOffice_NotificationType` (= `PIM_BackOffice_Notifications`). Labels used through `String.format` have doubled apostrophes (e.g. `PIM_BOEss_ManyStrandedLines`, `PIM_BOEss_ShippingClash`); LWC labels keep single apostrophes.
- Visit fields `FSO_Team__c`, `CFSO__c`, `FSO_Review_Owner__c`, `CSR__c`, `Created_By_Back_Office__c`, `Is_My_ESS_Visit__c`, `ESS_Attention__c`, `Has_*` flags, `Patient_Information__c`, `Patient_Name__c`, `MRN_Number__c`, `Patient_Date_of_Birth__c`, `Visit_Submitted_Date__c`; validation rule `PIM_FSO_Team_Values`; the 14 ESS list views; WebLinks `Start_ESS_Back_Office`, `Complete_ESS_Back_Office`, `Bulk_Edit_ESS_Lines`.
- OrderItem fields used by the hub: `Version_SKU_Product__c`, `LineItem_Owner__c`, `TS_Location__c`, `Unrecognized_Inventory__c`, `Is_Unknown_Barcode__c`, `Reason_For_Charge__c`, `Replenish_Item__c`, `Shipping_Methods__c`, `Replenishment_Address__c` (compound), `Replenishment_Address_Ref__c`, `has_new_address__c`. Address fields `SAP_Business_Partner__c`, `Ship_To_Name__c`, `Primary_Rep__c`. Product2 `Block_ESS_Auto_Replenishment__c`, `Catalog__c`.
- Custom notification type `PIM_BackOffice_Notifications`; email templates `PIM_ESS_Submitted_Back_Office`, `PIM_ESS_File_Added`, `PIM_ESS_Submitted_Rep`, `PIM_ESS_Submitted_PDF`; `PIM_Notification_Setting__mdt` object; `PIM_Notification__e`; `ESS_Submitted__e`; queue `PIM_ESS_Approval_Fallback` (members = group `PIM_ESS_Approval_Fallback_Test`, a test group - replace in real orgs, runbook H3) and group `PIM_ESS_Approval_Readers`.
- Flows `PIM_ESS_Order_Creation_on_Visit_record` (creates the ESS Order on Visit create - back-office create depends on it; without it `addStockedLines` fails with `EssOrderMissingException`), `PIM_ESS_Discard`, `PIM_ESS_Bulk_Edit_Lines`, `PIM_ESS_Regenerate_PDF`.

**Referenced but NOT in the package** (create or confirm in the target org):
- Tabs `Complete_ESS`, `Create_Ess`, `PIM_Back_Office_ESS`, `PIM_Back_Office_ESS_Complete` and the Lightning app that holds them. The WebLink URLs hard-code `/lightning/n/Complete_ESS` and `/lightning/n/PIM_Back_Office_ESS_Complete` - tab API names must match exactly.
- Public groups **`PIM_FSO_East`, `PIM_FSO_Central`, `PIM_FSO_West`** (type Regular, direct user members who also hold the back-office permission). A deploy never carries members; empty groups mean every alert goes to all back office (runbook H11, E5). Group `PIM_ESS_Back_Office` ("PIM - ESS Back Office") for report folders (ESS reports decision D-2).
- Roles `CFSO`, `CS_Representative` ("CS Representative US"), `CS_Supervisor` ("CS Supervisor") - used by list-view sharing and the claim-field lookup filters (filters compare **role Name**, list views use role **DeveloperName**).
- `PIM_Notification_Setting__mdt` records `N_ESS_01`, `N_ESS_02`, `N_ESS_02b`, `N_ESS_03`, `N_ESS_03b`, `N_ESS_04`, `N_ESS_20` (channels, templates, From Address = `order@penumbrainc.com` OWEA with "Allow All Profiles", runbook H10). Without a record the send is skipped (UNVERIFIED exact behaviour; `settings.get(key)` returns null).
- `Trigger_Configuration__mdt` record `PIM_ESSLock` (lock is OFF if missing).
- Fields: `Contact.FSO_Team__c`, `Contact.Field_Inventory_User__c` (team stamping), `Visit.Type__c` (flexipage visibility "Electronic Sticker Sheet"), `Account.Types__c` ('SOLD TO'), `Account.Field_Inventory_Type__c` ('Institution'), `Account.Account_Number__c`, `Account.Penumbra_Account_Number__c`, Account record type `Field_Inventory_Customers`, `AccountTeamMember.Primary__c`, `User.Segment__c`, `Product2.PEN_Catalog_Number__c`, `Product2.Parent_Product__c`, Product2 record type `Interventional`, `SerializedProduct.Lot_Number__c`, `Non_Serialized_Product__c` fields (object folder present - verify), `Location.LocationType = 'Travel Stock'` + `IsInventoryLocation` + `Is_Active__c`.
- WorkType named exactly `Electronic Sticker Sheet` (label `ESS_Travel_Stock_Case`).
- `Address.AddressType` active values must include `New Home` (default-address rule) - the inactive value `Shipping` is refused.
- `OrderItem.Replenishment_Address__c` State/Country picklists for US/CA (the form reads `Replenishment_Address__StateCode__s` / `__CountryCode__s` picklists).
- Flexipage activation for Visit/Order/Location and Order page layout "ESS Order Layout" assignment (manual).
- Actions/buttons placed on the flexipages whose definitions are **not in the package** (a flexipage deploy fails on a missing reference): quick actions `Visit.Discard_ESS_Rep`, `Visit.PIM_ESS_Hub_Online`, `Visit.Start_Erpo_Action`, `Visit.PIM_Audit_Regenerate_Report`, `PIM_Integration_Log__c.Retry_Sync_to_SAP`; custom button `Visit.Start_Erpo`. Of the components the pages/actions name, `pim_essReleaseBilling`, `pim_essReleaseReplenishment`, `pim_essReleaseInventoryFixed`, `pim_essApprovalDecision`, `pim_essCreate`, `pim_audHubOnline`, `pim_audHubOffline` are in `lwc/`; **`pimEssSplit`** (target of quick action `Visit.Split_ESS`) and **`pim_audReconWorkbench`** (Visit_Record_Page3 tab) are **not** in `lwc/` under those names (UNVERIFIED whether they exist elsewhere, e.g. aura or another package).
- Permission set `PIM_Back_Office_App` (member of PSGs `PIM_BackOffice`, `PIM_BOAdmin`, `PIM_ITAdminBSA`) is **not in `permissionsets/`**.
- Industries / Health Cloud: Visit, Visitor, WorkType objects and component `healthcloud:visitProductsParent` need the Industries Visit licence (PSGs include `force__IndustriesVisit`, `force__HealthCloudStarter`, `force__ActionPlans`; runbook: "Industries Visit licences used: 16 of 925").
- Hub tab grant: give `Complete_ESS` tab visibility to every back-office persona (today only `PIM_ESS_Create_Back_Office` / BOAdmin has it).

#### 4.8.3 Gotchas

1. **Three definitions of "back office"** (custom permission; `PIM_ESS_Split_Profiles` profile label used by `PIM_ESSLock`; approval fallback queue). `PEN Sales FIM` is in the label and is also held by recon users and some Sales Ops (persona doc), so profile-based `isBackOffice()` is broader than the permission (Sales Ops is meant to be locked out - `PIM_ESSLock` comment "No profile passes: Sales Ops is locked out", yet the lock does call `isBackOffice()`). The split controller's own `isBackOffice()` guards are commented out.
2. **Claiming is manual** (lookup edit); there is no Apex claim/unclaim. Lookup filters on `CFSO__c`/`FSO_Review_Owner__c` are optional (`isOptional = true`) so they only guide, not enforce.
3. Gen A stamps `CFSO__c`/`FSO_Review_Owner__c` = creator at create; Gen B stamps neither but sets `Created_By_Back_Office__c = true`. Gen B ESSs therefore land in the Unclaimed lists after submit.
4. `FSO_Team__c` is **Text** guarded by a validation rule; list views match exact strings `East`/`Central`/`West`. Team stamped only at submit and only if blank.
5. Gen B initial status is `New` (needed because `PIM_VisitTriggerHandler` only enqueues ESS sharing for `New`); Gen A uses `Incomplete` - recreating Gen A may skip that sharing job (UNVERIFIED impact).
6. Back office loses record access right after insert (Private Visit, owner = rep) - **Modify All on Visit/Order/OrderItem is required**, not a share.
7. Replenishment default differs: Gen B `Replenish_Item__c = true`, Gen A `false`.
8. Serialized inventory has no lot in this org; Gen B keys on "lot or serial", Gen A keys on lot (serialized units without lots fail in Gen A with "Every line must carry a version SKU and a lot number.").
9. Gen B review confirmation reads result properties Apex never returns (see 4.4.1) - always "No replenishment orders were raised for this ESS."
10. Apex parameter wrappers don't bind from LWC in this org ("the object arrives with every field null") - all inbound args are flat primitives / `List<OrderItem>`.
11. SOQL bind gotchas noted in code: binding the same variable twice raises `tmpVarN` at runtime; static finals in binds throw under `System.runAs` - use locals.
12. `Is_My_ESS_Visit__c` only checks `VisitorId`, not `OwnerId`, despite its description.
13. `CSR__c` (Lookup to Contact) is unused by code.
14. Procedure date: back-dating unrestricted; Gen B server accepts **today + 1** (timezone slack); client caps at local today.
15. `pim_essDemoConversion` is an orphan prototype (not on any page, parent component missing).
16. `MANAGER_ORDERED_REASONS` / `NEEDS_SIGN_OFF_REASONS` are empty in `PIM_BackOfficeEssCreateController` ("a known gap").
17. Stale comment in `PIM_BackOfficeESSController` about `PIM_Ops_User`/`CFSO` recipients - ignore.

#### 4.8.4 Source paths (relative to `PenumbraEssPackage/force-app/main/default/`)

- Apex: `classes/PIM_BackOfficeEssCreateController.cls`, `classes/PIM_BackOfficeESSController.cls`, `classes/PIM_BackOfficeNotificationService.cls`, `classes/PIM_BackOfficeUserSelector.cls`, `classes/PIM_ESS_ReportController.cls`, `classes/PIM_ESSActivityController.cls`, `classes/PIM_AsyncApexJobSelector.cls`, `classes/PIM_ESS_SplitController.cls` (`isBackOffice`, ~line 1024), related: `classes/PIM_ESSSubmitHandler.cls` (`stampTeam`), `classes/PIM_VisitTriggerHandler.cls`, `classes/PIM_ESSLock.cls`, `classes/PIM_NotificationService.cls`, `classes/PIM_ESSVisitService.cls`.
- LWC: `lwc/pim_backOfficeEssCreate`, `lwc/pim_essBackOfficeHub`, `lwc/pim_essBackOfficeProducts`, `lwc/pim_essBackOfficeReplenish`, `lwc/pim_essBackOfficeReview`, `lwc/pim_essBackOfficeCreate`, `lwc/pim_essBackOfficeComplete`, `lwc/pim_essBackOfficeLines`, `lwc/pim_essActivityPanel`, `lwc/pim_essDemoConversion`, `lwc/pim_VisitRecordViewer`, `lwc/pim_OrderRecordViewer`, `lwc/pim_AccountRecordViewer`.
- Metadata: `objects/Visit/fields/{FSO_Team__c,CFSO__c,FSO_Review_Owner__c,CSR__c,Created_By_Back_Office__c,Is_My_ESS_Visit__c,ESS_Attention__c,ESS_Status__c}.field-meta.xml`, `objects/Visit/listViews/*`, `objects/Visit/validationRules/PIM_FSO_Team_Values.validationRule-meta.xml`, `objects/Visit/webLinks/*`, `customPermissions/*`, `permissionsets/PIM_Back_Office_ESS.permissionset-meta.xml`, `permissionsets/PIM_ESS_Create_Back_Office.permissionset-meta.xml`, `permissionsetgroups/PIM_BackOffice*`, `permissionsetgroups/PIM_BOAdmin*`, `flexipages/*`, `quickActions/Visit.*`, `layouts/Visit-Visit Layout.layout-meta.xml`, `labels/CustomLabels.labels-meta.xml`, `notificationtypes/PIM_BackOffice_Notifications.notiftype-meta.xml`, `email/unfiled$public/PIM_ESS_*`, `queues/PIM_ESS_Approval_Fallback.queue-meta.xml`, `groups/PIM_ESS_Approval_Readers.group-meta.xml`, `pages/PIM_ESS_SummaryReport.page`.
- Docs: `RELEASE_RUNBOOK.md` (E5, H3, H5, H10, H11), `PIM_Persona_Matrix_and_FIM_Drift.md` (§1.3, §4.2), `Specs/ESS_REPORTS_DECISIONS.md` (D-2).


---

## Part 5 — Inventory Audit & Reconciliation

> Source of truth: `ROOT/force-app/main/default/` (ROOT = `C:/Users/HemanthKoti/OneDrive - Accellor/Desktop/Penumbra/PenumbraEssPackage`).
> Evidence tiers used throughout:
> - **[CODE]** read in packaged code or metadata.
> - **[INFERRED]** worked out from call sites, tests or field descriptions. Not executed.
> - **UNVERIFIED (spec only: file)** comes only from a planning or spec document. The code that would implement it is NOT in this package.
>
> **Headline for the recreating team.** This package holds only the **rep-facing front end** of the audit: the Hubs, scan, reviews, reassign and offline priming. It also holds the `Scan_Line__c` object and two Apex controllers. Several pieces it depends on are NOT in the package:
> - the server side: the recon engine, the submit event and service, release/posting, the quarter guard and the recon workbench;
> - the shared JS model library `c/pim_audLibModel`;
> - most audit-specific Visit fields (see 7.1 for the ones that are present).
>
> The package does not deploy or compile as-is. See section 7.1 for the full list.

### 1. Overview, entry points and screen flow

#### 1.1 What the function does
A rep opens an **audit Visit** at a stock **Location** (a consignment site or the rep's travel-stock trunk). Each physical unit is scanned once:
- one scan creates one `Scan_Line__c` with quantity 1;
- there is no quantity input.

The device then shows an information-only **Discrepancy Review** (expected vs scanned) and an **Expiration Review**. The rep submits next, by setting `Visit.Audit_Status__c = 'Submitted'`.

The rest happens on the server, outside this package:
- An automatic reconciliation ("recon engine") writes one **recon row** per item key onto the same `Scan_Line__c` object.
- If units stay unexplained, the audit goes to `Action Required` and the rep gives one **reason row** per open unit (the explain step).
- Reason rows whose reason code posts to SAP are released to Boomi and SAP as goods movements. They are stamped with the SAP movement type, reason and header text.

**Audit kinds** [CODE] map from `Visit.Type__c`, which holds the WorkType name, through Custom Labels.
- `Type__c` is not in the package, and how it is populated is UNVERIFIED (for example a formula over `VisitType.Name`). The packaged `SAP_Reference_Number__c` formula itself reads `VisitType.Name`.

| Custom Label | Value (= WorkType name, `Visit.Type__c`) | JS kind key | Apex kind key | Kind label (online, from a label) / offline (hard-coded) |
|---|---|---|---|---|
| `PIM_Audit_WT_Consignment` | `Audit Consignment` | `KIND.CONSIGNMENT` | `consignment` | "Consignment audit" |
| `PIM_Audit_WT_TravelStock` | `Audit Travel Stock` | `KIND.TRAVEL_STOCK` | `travelStock` | "Travel stock audit" |
| `PIM_Audit_WT_Additional` | `Audit Additional` | `KIND.ADDITIONAL` | `additional` | "Additional audit scan" |
| `PIM_Audit_WT_AdHoc` | `Audit Ad-hoc` | `KIND.AD_HOC` | `adHoc` | "Ad-hoc audit scan" |

- Any other `Type__c` value means the Visit is not an audit. Both Hubs then show only "This is not an audit." [CODE]
- `KIND` comes from the missing `c/pim_audLibModel`. The JS values are [INFERRED] to equal the Apex strings, because the offline Hub's `KIND_LABEL` map is keyed with the literals `consignment`, `travelStock`, `additional` and `adHoc`.

**`Visit.Audit_Status__c` values** [CODE]. They are string constants in `pim_audHubOnline.js`; the field itself is NOT in the package.

| API value | Header badge variant | Hub behaviour (online) |
|---|---|---|
| `New` | neutral | open: heads-up, counting steps, Photos & Submit (owner only) |
| `In Progress` | inverse | same as New. Set automatically on the first scan |
| `Submitted` | success | read-only; Add Items (quarterly, owner, before close) |
| `Analysis In Progress` | neutral | read-only; Add Items |
| `Action Required` | warning | "Explain Open Items" row (owner), Add Items |
| `Completed` | success | read-only; Add Items |
| `No Scan Submitted` | error | read-only, no Add Items |
| `Discarded` | error | read-only, no Add Items (only the online map has it) |

#### 1.2 Entry points [CODE]

| Entry | Metadata | What it runs | Notes |
|---|---|---|---|
| **Open Audit** (online) | `quickActions/Visit.PIM_Audit_Open.quickAction-meta.xml`: type `LightningComponent`, `lightningComponent` = `PIM_AuditOpenAction`, height 250, width -100 | Aura `aura/PIM_AuditOpenAction` (`force:lightningQuickActionWithoutHeader,force:hasRecordId`) wraps `<c:pim_audHubOnline recordId="{!v.recordId}" onclose="{!c.handleClose}"/>`. The controller fires `e.force:closeQuickAction` | The Aura wrapper exists because LWC quick actions do not render in the Salesforce mobile app. Placed on `Visit_Record_Page3` twice: one placement is visible when `{!Record.Type__c}` equals one of the four audit WorkType names (`booleanFilter 1 OR 2 OR 3 OR 4`); the other has only a `{!$Client.formFactor} = Small` rule. Also placed on `Visit_Record_Page6`, with the same Type__c rule. Also on `layouts/Visit-Visit Layout` |
| **Open Audit (Offline)** | `quickActions/Visit.PIM_Audit_Open_Offline.quickAction-meta.xml`: `ScreenAction`, `lightningWebComponent` = `pim_audHubOffline` | native LWC `pim_audHubOffline` | Never wrapped in Aura, because Aura cannot run offline. On `layouts/Visit-Visit Layout` |
| **[Retire] Start Audit** | `quickActions/Visit.start_Audit.quickAction-meta.xml`: LWC `cycleCountAddProductCardWireframe1`, icon `Audit_Icon` | **component NOT in package** | Legacy wireframe action, marked for retirement. Do not recreate |
| **Audits To Do** home section | `lwc/pim_audHomeSection` (targets `lightning__HomePage`, `lightning__AppPage`) | GraphQL `Visit` where `OwnerId = current user`, first 200, ordered by `Audit_Due_Date__c` ASC. Filtered on the device to an audit `Type__c` and status `New` / `In Progress` | Tapping a row navigates to the Visit record page; the rep then taps Open Audit (Offline). Code comment: this is a spike, and a custom section on the offline home page is unproven (OQ-20.9) |

Both Hub LWCs are exposed (`isExposed=true`, targets `lightning__RecordAction`, `lightning__RecordPage`).

#### 1.3 Screen flow (online)

```mermaid
flowchart TD
    A[Visit record page<br/>Type__c = audit WorkType] -->|Open Audit quick action| B[PIM_AuditOpenAction Aura]
    B --> H[pim_audHubOnline - HUB]
    H -->|Type__c not audit| NA[This is not an audit.]
    H -->|owner and status New/In Progress| S1[Step row: Scan Items]
    H -->|owner and status New/In Progress<br/>kind has discrepancyReview| S2[Step row: Discrepancy Review]
    H -->|owner and status New/In Progress| S3[Step row: Expiration Review]
    S1 --> SC[pim_audScanOnline<br/>+ pim_audScanCapture]
    SC -->|lot not found| CP[pim_audCatalogPickerOnline]
    SC -->|unknown barcode| UB[pim_audUnknownBarcode - Keep]
    S2 --> DR[pim_audDiscrepancyReviewOnline]
    S3 --> ER[pim_audExpiryReviewOnline]
    SC & DR & ER -->|Back to Audit| H
    H -->|Photos & Submit button| FIN[[destination finish:<br/>NO SCREEN MOUNTED - blank]]
    H -->|status Action Required, owner| EX[[destination explain:<br/>NO SCREEN MOUNTED - blank]]
    H -->|Add Items| ADD[[destination createAdditional:<br/>NO SCREEN MOUNTED - blank]]
    H -->|pencil in header, canReassign| DG[pim_audDelegate]
    DG -->|Back to Audit, reassigned flag| H
    H -->|child / parent link| NAV[NavigationMixin to other Visit record page]
    H -->|Close| X[CloseActionScreenEvent + close event]
```

#### 1.4 Screen flow (offline)

```mermaid
flowchart TD
    HS[pim_audHomeSection - Audits To Do] -->|tap row| V[Visit record page]
    V -->|Open Audit Offline| HO[pim_audHubOffline]
    HO -->|not audit| NA[This is not an audit.]
    HO -->|status not New/In Progress| RO[This audit is finished. Contact the back office recon team if edits are needed.]
    HO -->|owner and open| ST[Steps: Scan Items / Discrepancy Review / Expiration Review]
    ST --> SCO[pim_audScanOffline + pim_audScanCapture]
    SCO -->|lot not found| CPO[pim_audCatalogPickerOffline - catalog passed as prop]
    SCO -->|unknown barcode| UBO[pim_audUnknownBarcode]
    ST --> DRO[pim_audDiscrepancyReviewOffline]
    ST --> ERO[pim_audExpiryReviewOffline]
    SCO & DRO & ERO -->|Back to Audit| HO
    HO -.->|NO Photos & Submit button: HTML comment says it lands with pim_audSubmitOffline| NONE[[no submit path offline]]
    HO -->|Close| C[CloseActionScreenEvent + close + window.history.back]
```

#### 1.5 Hub/screen architecture (identical contract online and offline) [CODE]
- **The Hub owns all data.** Screens never read or write records themselves, with one exception: `pim_audDelegate`, which is online-only and calls its own Apex.
- **The request channel.** A screen calls `requestHub(this, op, payload)`, which comes from `c/pim_audHubOnlineHelper` or `c/pim_audHubOfflineHelper`.
  - The call dispatches a non-bubbling `hubrequest` CustomEvent whose `detail` is `{ op, payload, resolve, reject, markHandled }`.
  - The Hub's `handleHubRequest` calls `markHandled()` synchronously, then runs `hubOps[op]`.
  - If no Hub handled the event, the promise rejects with `"No hub handled " + op`.
  - An unknown op rejects with `"Unknown hub op: " + op`.
- **Hub ops.** The names and inputs are the same in both Hubs:

| Op | Input | Returns | Behaviour |
|---|---|---|---|
| `scope` | – | `{...getAuditScope, catalog: getCatalogue.products}` | Online falls back to an imperative Apex call if the wire has not answered |
| `lines` | – | scan lines (pim_audLibModel line shape), oldest first | |
| `searchProducts` | `{term}` | up to 8 products | needs 2+ characters; matches `name`, `code` or `catalog` (case-insensitive) |
| `resolveScan` | `{parsed}` | `classifyScan(parsed, scope)` | |
| `addScanLine` | `{line}` | lines | refuses a duplicate serial; creates `Scan_Line__c`; marks In Progress |
| `undoLast` | – | lines | deletes the current user's OWN most recent line (`createdById === USER_ID`) |
| `removeLines` | `{lines}` | lines | `Promise.allSettled` deletes; hides only the lines whose delete succeeded; rethrows the first failure |
| `markInProgress` | – | boolean | writes only when the status is `New` |
| `attachPhoto` | `{title, file}` | ContentDocument Id | refuses a 9th photo |
| `deletePhoto` | `{documentId}` | photo count | |
| `setAdditionalReason` | `{reason}` | audit view | writes `Additional_Scan_Reason__c` |
| `submitAudit` | – | audit view | refused while any `finishBlockers` remain; waits for in-flight writes; then writes Submitted |

- **Online vs offline differences**:
  - **Visit read.** Online uses `getRecord` (LDS). Offline uses GraphQL, because Owner is polymorphic and only an inline fragment reaches the name.
  - **Lines query.** Online reads every `Scan_Line__c` on the Visit and splits recon, reason and scan rows in JS. Offline filters `Is_Recon_Row__c = false AND Is_Reason_Row__c = false` in the query.
  - **Write layering.** Offline keeps "held writes" in module state per Visit (`heldFor(visitId)`: `created`, `removedKeys`, `removedIds`, `deletedDocumentIds`, `attachedFiles`), because offline GraphQL does not re-deliver drafts. Online keeps `addedLines` and `removedIds`, and calls `refreshGraphQL` after each write.
  - **markInProgress.** Offline sends it once per Visit per app session (`IN_PROGRESS_SENT` set) and releases the flag on failure.
  - **Catalogue search.** Offline filters `manualEntry` BEFORE the cut to 8. Online cuts to 8 first, and the picker then filters `manualEntry`, so it can show fewer than 8. When no catalogue loads, online falls back to the expected-stock products, which carry no `manualEntry`, so the picker shows nothing.
  - **Strings.** Online strings are Custom Labels; offline strings are hard-coded constants. Some offline text differs; both versions are quoted in section 2.
  - **Online-only features.** Reassign, Add Items, the Audit Result box, the children list, the read-only scanned list and the in-transit info.
- **Priming rules (offline)** [CODE comments]:
  - use only `if:true` / `if:false`, never `lwc:if`;
  - do not call a `c/` library from a getter;
  - use plain `@api`;
  - Apex only as a cacheable `@wire`, never imperative;
  - every write is a `lightning/uiRecordApi` draft, never Apex.

### 2. Screens / steps

#### 2.1 Hub - `pim_audHubOnline` (online) / `pim_audHubOffline` (offline)

**Reads** [CODE]

| Data | Online | Offline |
|---|---|---|
| Visit | `getRecord`. Required fields: `Visit.Type__c`, `Visit.Audit_Status__c`, `Visit.OwnerId`. Optional fields: `Name`, `Owner.Name`, `Location.Name`, `ParentVisitId`, `ParentVisit.Name`, `Audit_Due_Date__c`, `Audit_Close_Date__c`, `Visit_Submitted_Date__c`, `Additional_Scan_Reason__c`, `Recon_Balanced__c`, `Recon_Last_Run__c`, `Delegated_From__c` | GraphQL `Visit(where Id eq)`: `Name`, `OwnerId`, `Owner{... on User{Name}}`, `Type__c`, `Audit_Status__c`, `Audit_Due_Date__c`, `Audit_Close_Date__c`, `Visit_Submitted_Date__c`, `Additional_Scan_Reason__c`, `Location{Name}`, `ParentVisit{Name}` |
| Scope | `@wire getAuditScope({visitId})` (Apex, cacheable) | same (primed) |
| Catalogue | `@wire getCatalogue({visitId})` (Apex, cacheable); a failure only shows the partial-load warning | same; a failure sets `scopeError` (the server message is shown) |
| Lines | GraphQL `Scan_Line__c(where Visit__c eq, first 2000, orderBy CreatedDate ASC)`: `Id, CreatedById, Client_GUID__c, Product__c, Product__r{Name, Catalog__c}, Catalog__c, Lot_Number__c, Serial_Number__c, Expiration_Date__c, Barcode_Raw__c, Is_Unknown_Barcode__c, Not_Expected__c, Capture_Method__c, Scanned_Date__c, Is_Recon_Row__c, Is_Reason_Row__c, Diff__c, Accounted_For__c, In_Transit_Qty__c, Variance_Reason__c`. Then split in JS into `reconRows` (`Is_Recon_Row__c`), `reasonRows` (`Is_Reason_Row__c`) and scan rows (neither) | GraphQL with `and:[Visit__c eq, Is_Recon_Row__c eq false, Is_Reason_Row__c eq false]`, first 2000; same scan fields, no recon fields |
| Photos | GraphQL `ContentDocumentLink(where LinkedEntityId eq visitId, first 200)`, count only | GraphQL `ContentDocumentLink`, first 50, `ContentDocumentId`, plus the held attach/delete overlay |
| Children (online only) | GraphQL `Visit(where ParentVisitId eq visitId, first 50, orderBy CreatedDate ASC)`: `Id, Name, Audit_Status__c{value, displayValue}` | – |
| Reassign pencil (online only) | `@wire PIM_AuditDelegateController.canReassign({visitId})` | – (no reassign offline) |

**Line identity / dedupe** [CODE]
- `lineKey = clientGuid || id`.
- `Client_GUID__c` is generated on the device. It survives sync, while the draft Id changes.
- Recon and reason rows carry no GUID, so the online Hub splits them off before the GUID merge.
- `mergeLines(heldOrAdded, delivered)` comes from the missing lib.

**View rules** (online `recompute()`) [CODE]
- `kind` = KIND_BY_WORK_TYPE[`Type__c`]. If it is null, the Hub shows "This is not an audit." (`PIM_AudHub_Note_NotAnAudit`). Offline text: "This is not an audit."
- `isOpen` = status in [`New`, `In Progress`].
- `isOwner` = `Visit.OwnerId === current user` (rule **G1**: only the owner counts).
- `canCount` = isOwner && isOpen.
- `isReassignedAway` = !isOwner && `Delegated_From__c === current user`. It shows `PIM_AudHub_Note_Reassigned`: "Reassigned to {0}. You can still view it, but only {0} can scan it now."
- **Expiry heads-up** (`pim_audStartOnline` / `pim_audStartOffline`) shows when canCount && scope loaded && `hasExpiryRisk(scope, today)`, which is in the missing lib. [INFERRED] It is true when any expected lot's expiry is past or within `expiringSoonDays`.
  - Text, online label `PIM_AudStart_Note_HeadsUp` and offline constant (identical): "Product at this location may be expired or expiring. Check the shelf before and after scanning."
  - Deliberately no lots and no dates are shown before the count, so the rep is not handed the answers.
- **Step rows** (owner only):
  - `Action Required` gives one row: "Explain Open Items" (`PIM_AudHub_Row_Explain`), status "Needs your explanation", tone warning, icon `utility:warning`.
  - When canCount, the counting steps are:
    1. **Scan Items** (`utility:scan`). Status "Items scanned: {0}" (online label) or "N item(s) scanned" (offline); "Nothing scanned yet" when empty.
    2. **Discrepancy Review** (`utility:products`). Only when `kindRules(kind).discrepancyReview`; [INFERRED] false for an additional scan, per the screen header "Every audit but an additional scan". Status:
       - "Not started" when nothing is scanned;
       - otherwise the badges joined, e.g. "8 missing, 1 extra · For information";
       - or "Matches".
    3. **Expiration Review** (`utility:info`), always last. Status "{0} expiring or expired" (online label; offline "N expiring or expired") with tone warning, or "Nothing expiring".
- **Photos & Submit button** (`PIM_AudHub_Button_PhotosSubmit` = "Photos & Submit") appears when canCount.
  - Under it, the first `finishBlockers(audit, lines, today)` message shows in red. The lib is missing, so the blocker list is UNVERIFIED.
  - [INFERRED from P4 spec] Blockers include a blank `Additional_Scan_Reason__c` on an additional scan, and an additional scan after `Audit_Close_Date__c`.
- **Add Items** (`PIM_AudHub_Button_AddItems`) appears when all of these hold:
  - kind is consignment or travel stock;
  - the user is the owner;
  - status is in [`Submitted`, `Analysis In Progress`, `Completed`, `Action Required`];
  - `!isClosedQuarter(Audit_Close_Date__c, today)` (missing lib).
- **Read-only view** (`showFinished` = !canCount):
  - A "Scanned" card lists `scanRows(lines)`. When empty it shows "Nothing scanned yet" with message "Scans show here once the audit starts." (open) or "Nothing was submitted before the quarter closed." (closed).
  - Edit note "Contact the back office recon team if edits are needed." shows when `Visit_Submitted_Date__c` is set, status ≠ `Action Required` and kind ≠ ad-hoc.
- **Audit Result box** (online only, `auditResult()`). Shown only for consignment or travel stock, and only when `Recon_Last_Run__c` is set.
  - `missingUnits` = Σ max(0, −`Diff__c`) over recon rows.
  - `extraUnits` = Σ max(0, `Diff__c`), **travel stock only**. Consignment over-par is hospital-owned and never counts.
  - If `Recon_Balanced__c`: "Everything is accounted for. Nothing more is needed from you." with `utility:success`.
  - Else, when open > 0: "1 unit is unexplained." or "{0} units are unexplained.". On `Action Required`, " Tell us what happened to them." is appended.
  - Badges: red "N missing" (`slds-theme_error`) and blue "N extra" (`slds-theme_alt-inverse`).
- **In-transit info** (online, information only, never highlighted):
  - Taken from recon rows with `In_Transit_Qty__c > 0`.
  - Line text: "1 unit is in transit to this location." / "{0} units are in transit to this location.".
  - A "Show items" / "Hide items" toggle lists "<Product name or Catalog> · Lot {lot} · N units".
- **Children card** "Additional Audit Scans": each child is labelled "Audit Number {0}" with its status, and the link opens the child Visit record page.
- **Header** (`pim_audUiAuditHeader`):
  - Facts: "Audit Number", "Type", "Adds Items To" (parent; clickable online), "Due" (+ " (Overdue)" in red when open and the due date is before today), "Submitted", "Assigned To", "Photos" "N of 8".
  - "Reassign" pencil shows when `canReassign` (online).
  - Offline header: `ownerName` is passed only when the viewer is not the owner.
  - Offline finished text: "This audit is finished. Contact the back office recon team if edits are needed."; offline mode line: "Working in Offline mode".
- **Errors**:
  - Load failed: "This audit could not be loaded. Close it and try again." (online label); offline: "The audit could not be loaded. Close it and open it again."
  - Partial load: "Some details didn't load. Close the audit and open it again."
  - Loading: "Loading the audit".
- **Close**: fires `CloseActionScreenEvent` and a `close` CustomEvent, which the Aura wrapper turns into `force:closeQuickAction`. Offline additionally calls `window.history.back()`.

**Writes** (via the helper; all `lightning/uiRecordApi`) [CODE]

| Helper fn | Record write |
|---|---|
| `createScanLine(fields)` | `createRecord({apiName:'Scan_Line__c', fields})`. Fields come from `scanLineFields(line, visitId)`, which is in the **missing** lib (see 3.3) |
| `deleteScanLines(ids)` | `deleteRecord` per id, `allSettled` |
| `markInProgress(visitId)` | `Visit {Id, Audit_Status__c:'In Progress'}` |
| `attachPhoto({visitId,title,file})` | `createContentDocumentAndVersion({title, fileData})`, then `ContentDocumentLink {LinkedEntityId: visitId, ContentDocumentId, ShareType:'V'}` |
| `deletePhoto(docId)` | `deleteRecord(ContentDocument)` |
| `setAdditionalReason(visitId, reason)` | `Visit {Additional_Scan_Reason__c}` |
| `submitAudit(visitId, isoDay)` online | `Visit {Audit_Status__c:'Submitted', Visit_Submitted_Date__c: rep's local day}` |
| `submitAudit` offline | same + `Submitted_In_Offline_Mode__c: true` |

- **D23 ordering**: submit waits for every write in flight (`Promise.allSettled(pendingWrites)`) and is always the LAST write or draft queued. The server publishes `Audit_Submitted__e` on the status change. That event and its handler are NOT in the package.
- **Photo cap**: 8 per audit (`MAX_AUDIT_PHOTOS = 8`). A 9th is refused with "An audit holds up to 8 photos. Delete one to add another." (online label); offline: "This audit already has 8 photos.". The cap never blocks submit.

#### 2.2 Scan - `pim_audScanOnline` / `pim_audScanOffline` + `pim_audScanCapture`

**Capture dock** (`pim_audScanCapture`) [CODE]
- **Modes**: "Phone camera" / "Handheld scanner", plus "Add by Manual Lot Key" (typed lot).
- **Camera**: `lightning/mobileCapabilities getBarcodeScanner().scan({ enableBulkScan:true, enableFlashlight, instructionText:"Scan each unit on the shelf. One scan records one unit.", successText:"Recorded", enableScanLine:true })`.
  - When the scanner is unavailable it shows "Camera scanning only works on the phone. Use a handheld scanner, or type the lot number below." and switches to handheld mode.
  - On error it shows "Scanning stopped. Try again, or type the lot number below.".
  - Closing a bulk session keeps the barcodes it collected.
- **Handheld (keyboard wedge)**: a hidden focused input collects keystrokes, and Enter emits. Focus returns on blur after 50 ms.
- **Typed lot** emits `{raw: lot, lot, gtin:null, expiry:null, serial:null, recognised:false, bareLot:true, capture:'Manual'}`.
- **Every emitted scan** is `{...parse(raw), bareLot: looksLikeBareLot(raw), capture}`.
- **`Capture_Method__c` values** (restricted picklist): `Camera`, `Scanner`, `Manual`.

**GS1 parse** (`pim_audLibGs1`, a copy of `pim_essLibGs1`) [CODE]
- Strips the AIM symbology prefix `^\][A-Za-z]\d` and the brackets `(`, `)`.
- Application identifiers:

| AI | Field | Length |
|---|---|---|
| `01` | GTIN | 14 fixed |
| `17` | expiry | 6 fixed, YYMMDD |
| `10` | lot | variable, max 20, ends at GS `\x1D` |
| `21` | serial | variable, max 20, ends at GS `\x1D` |
| `11`, `15` | – | 6 fixed, but not in `FIELD_NAMES`, so parsing stops at them |

- An expiry day `00` means the last day of the month.
- `normaliseGtin` keeps the digits and strips leading zeros. This matters because the scan carries a 14-digit GTIN while `Product2.GTIN__c` holds 12 digits.
- `recognised` = at least one AI matched && a GTIN is present.
- `looksLikeBareLot` = non-empty and does not start with `01`.
- Standard product: (01)+(17)+(10). Serialized product: (01)+(21), no expiry.

**Resolution order** [CODE + INFERRED; `classifyScan` and `OUTCOME` are in the missing lib]
1. Hub `resolveScan({parsed: scanInput(detail)})` returns `{outcome, productId, productName, catalog, catalogKey, lot, serial, expiry}`.
2. `OUTCOME.EXPECTED` or `OUTCOME.NOT_EXPECTED`:
   - If the serial is already on the audit, the scan is refused with the note "Serial {serial} is already scanned on this audit." The Hub-level error is "This serial is already scanned on this audit.".
   - Otherwise one line is saved with `notExpected = (outcome === NOT_EXPECTED)`. **The rep is never told the item is off-list**; this flag is for the back office only.
3. `OUTCOME.LOT_NOT_FOUND` opens the catalog picker (2.3). Picking a product saves the line with `notExpected:true` and the typed or scanned lot.
4. Anything else is an unknown barcode (2.4). "Keep this item" saves `{barcodeRaw, unknownBarcode:true}`.

[UNVERIFIED (spec only: P1 spec R5)]
- A lot-only match is case-insensitive.
- A serial with no lot matches the expected serial row.

**Scan screen behaviour** [CODE]
- Scans are queued and handled one at a time, in order. A scan arriving while the picker or the Keep card is open is parked and replayed after it closes.
- **No expected quantities** are shown on the scan screen (D13).
- **No quantity input**: one scan equals one unit (D10).
- **Undo Last Scan** calls `undoLast`, which removes only the current user's own last line (G2).
- **Strings**:
  - title "Scan Items"; back "Back to Audit"; undo "Undo Last Scan"; list title "Scanned ({count})";
  - empty state "Nothing scanned yet" / "Scan a barcode below. Each item shows here, newest first.";
  - save failure "That scan was not saved. Scan it again."; load failure "The scan screen could not be loaded. Go back to the audit and open it again.";
  - picker closed without a pick: "Lot {lot} was not added.";
  - offline only: "Working in Offline mode".
- **Scan row** (`pim_audUiScanRow`):
  - catalog number first, then "Lot X · Expires <date>" or "Serial X" (never a lot for a serial);
  - an expiry badge;
  - `Capture_Method__c = Manual` shows a `utility:type` icon with the text "Entered manually".

#### 2.3 Catalog picker - `pim_audCatalogPickerOnline` / `pim_audCatalogPickerOffline` [CODE]
- Opens for a lot that matched nothing.
- Strings: title "Which product is this?"; banner "Lot {lot} was not found. Search for the product and the item is kept."; search label "Product name or catalog number"; "No product matches that search."; "Cancel". Online only: "The search did not work. Try again.".
- Search needs at least 2 characters and returns at most 8 items. Only products with `manualEntry = true` are listed.
- Online asks the Hub's `searchProducts`. The request is relayed one hop by the scan screen, because `hubrequest` does not bubble. Out-of-order answers are dropped.
- Offline filters the `catalog` prop that comes from the primed scope.
- Fires `productpicked {productId, name, catalog: catalog||code, catalogKey, lot}`.
- There is no check that the lot belongs to the picked product (a ruling by Ram, 14-Oct-2026).

#### 2.4 Unknown barcode - `pim_audUnknownBarcode` [CODE]
- Text: "Scanned barcode did not match a Penumbra product."; "Barcode" followed by the raw value; button "Keep this item".
- The scan is **always kept, never rejected**, and there is **no photo prompt**: photos are taken once, at submit.
- The resulting line has `Is_Unknown_Barcode__c = true` and `Barcode_Raw__c` = the raw value. Unknown lines are never counted in missing or extra.
- Note: the field description says "The rep is asked for a photo". The code does not ask.

#### 2.5 Discrepancy Review - `pim_audDiscrepancyReviewOnline` / `...Offline` (+ `pim_audLibReview`, `pim_audUiReviewRow`) [CODE]
- **Information only.** It is computed on the device from `scope.expected` and the scan lines.
- **Grouping** (`pim_audLibReview.groupKey`):
  - A serialized unit is always its own row: `serial:<SERIAL>`.
  - **Travel stock** (`kindRules(kind).groupBy === 'lot'`) groups by lot (`lot:<LOT>`, else `product:<productId>`).
  - **Consignment and ad-hoc** group by the server catalog key (`catalog:<catalogKey||productId>`). Example: RBY2C0630-A and RBY2C0630-B land on one RBY2C0630 row.
  - Codes are compared trimmed and case-blind (`normaliseCode`, missing lib).
- **Arithmetic** per row:
  - `expected` = Σ `scope.expected[].quantity`;
  - `scanned` = count of scan lines (excluding unknown barcodes, and only lines with a productId);
  - `over` = max(0, scanned − expected);
  - `under` = max(0, expected − scanned).
  - Sorted by (under + over) descending, then label.
  - Unknown barcodes are appended as one row each (`label "Unknown barcode"`, sublabel = raw barcode).
- **Summary badges**: "N missing" (red) and "N extra" (blue).
- **Gap row** = unknown || under > 0 || over > 0.
- **UI**:
  - Toggle "Gaps (n)" / "All (n)", opening on Gaps. The fold line reads "{n} {noun}.", where noun is "lot matches" / "lots match" (travel stock) or "catalog number matches" / "catalog numbers match".
  - Column headers: "Item · lot" (travel stock) or "Item · catalog"; "Exp"; "Scan"; "Diff".
  - When there are no gaps: "Everything expected was scanned.".
  - Next-step note: "After you submit, you will only be asked about what is still unexplained." (quarterly) or "After you submit, a report of this review is emailed to you." (ad-hoc).
- **Remove Scanned Items**: a `LightningConfirm` labelled "Remove Scanned Items".
  - Group message: "Remove all {count} scanned item(s) for {label} ({sublabel})? You can scan them again."
  - Unknown-barcode message: "Remove the unknown barcode {code}? You can scan it again."
  - Deletes every line in the group, never part of a group. Error text: "The scanned items could not be removed. Try again.".
- Not shown for an additional scan, because its items count with the parent.

#### 2.6 Expiration Review - `pim_audExpiryReviewOnline` / `...Offline` [CODE]
- Lists `scanRows(lines, today, scope.expiringSoonDays)` filtered to rows that have a `badgeLabel` (expired or expiring). Each row shows its date, a serial's date included.
- `expiringSoonDays` = **90**, a constant `EXPIRING_SOON_DAYS` in `PIM_AuditOfflinePrimeController`. The comment marks it a placeholder until Ram decides (open item 8).
- The badge wording and the expired/expiring split come from the missing `scanRows` / `expiryState` lib. UNVERIFIED.
- Empty: "Nothing you scanned is expired or expiring soon." It is informational only; the rep continues either way.

#### 2.7 Photos & Submit - `pim_audSubmitOnline` / `pim_audSubmitOffline` - **SKELETON ONLY** [CODE]
- Each bundle renders only the heading "Photos & Submit". `@api auditId` is the only property.
- Neither is mounted by its Hub. On the online Hub, "Photos & Submit" navigates to `finish`, and no template branch exists for it, so the Hub area goes blank. The offline Hub has no button.
- No packaged screen calls the `submitAudit`, `attachPhoto`, `deletePhoto` or `setAdditionalReason` ops.
- Intended behaviour, from code comments and UNVERIFIED (spec only: `26_Audit_Rep_Build/P4_.../P4_Submit_Photos_Explain_SPEC.md`):
  - up to 8 Visit-level photos;
  - an additional scan needs `Additional_Scan_Reason__c` before submit;
  - the additional-scan submit is disabled after `Audit_Close_Date__c`;
  - the offline confirmation reads "Your confirmation email will arrive once you are back online.";
  - an ad-hoc audit goes Submitted, then the server sets it Completed, with no recon run and a report email;
  - no signature.

#### 2.8 Explain Open Items - `pim_audExplainOnline` - **SKELETON ONLY**, online only [CODE]
- Renders only "Explain Open Items". It is not mounted: the `explain` destination is blank.
- Intended behaviour, UNVERIFIED (spec only: P4 spec R4); the recreating team must build it:
  - **What is listed**: recon rows with `Diff__c ≠ 0` not covered by `Accounted_For__c`.
    - Travel stock: per lot, short AND extra.
    - Consignment: per catalog number, **short only**.
  - **One row per unit**, e.g. "Catalog SEL5F120 · Unit 1 of 2". Badges: red Missing, blue Extra, green Explained.
  - **Reasons**: `PIM_Audit_Reason_Code__c` filtered by `Applies_To__c` and `Direction__c` (`Missing` / `Extra` / `Both`).
  - **Follow-ups**:
    - `Follow_Up__c = Text`: the answer goes to `Reason_Detail__c`, with `Prompt__c` as the box label.
    - `Follow_Up__c = Rep`: `Counterparty_Location__c` = the other rep's travel-stock Location.
    - `Photo_Prompt__c`: shows "Attach photo to the audit, if not available check this box below", saved to `No_Photo_Available__c`.
    - `Prompt__c` alone shows informational text, e.g. "Please submit an additional scan to add items to the audit.".
  - **Reason row written**: `Visit__c`, `Scan_Type__c='Audit'`, `Is_Reason_Row__c=true`, `Scanned_Quantity__c=0`, `Variance_Reason__c` = the reason code. Travel stock adds product + lot; consignment adds `Catalog__c` = the catalog key, no lot.
  - **Save** keeps the status `Action Required`.
  - **Finish explanations**:
    - needs every unit explained, plus at least one photo or "No photo available" ticked on every photo-reason row;
    - stamps `Explanations_Submitted_Date__c`;
    - sets `Audit_Status__c = 'Analysis In Progress'`, which makes the server publish the explanations event.
  - The rep explains only once. A second round lists only new item keys brought in by an additional scan.

#### 2.9 Add Items (create additional scan) - **NOT IN PACKAGE**
- The online Hub routes to `createAdditional`; no screen exists for it.
- UNVERIFIED (spec only: `26_Audit_Rep_Build/P5_.../P5_Create_Generation_Reminders_SPEC.md`): it creates a child Visit with Type `Audit Additional`, `ParentVisitId` = the audit and `Additional_Scan_Reason__c` set.
- Quarterly generation, the sweep, reminders and the `No Scan Submitted` sweep are also P5 work and are not in the package.

#### 2.10 Reassign - `pim_audDelegate` (see section 5)

### 3. Scan_Line__c semantics

#### 3.1 Object [CODE] (`objects/Scan_Line__c/Scan_Line__c.object-meta.xml`)
- Label "Scan Line". Description: "Records a single counted line captured during an ESS visit."
- `sharingModel = ControlledByParent`: master-detail `Visit__c` to Visit (`reparentableMasterDetail=true`, `writeRequiresMasterRead=false`, relationship `Scan_Lines`).
- `enableHistory = true`. Name is an auto number, per a comment in `PIM_EssMyInventoryController`.
- **No `recordTypes/` folder in the package.**
  - UNVERIFIED (spec only: `ROOT/INTERNAL_Scan_Line_Record_Types_Rep_Screens.md`, 26-Oct-2026): four record types exist in pen-prism-dev: `Audit_Scan`, `Audit_Recon`, `Audit_Reason` and `Expiration_Disposition`.
  - Screens are meant to set `RecordTypeId` by DeveloperName, never a hard-coded Id. LWC uses the `getObjectInfo` `recordTypeInfos` match on `name`; Apex uses `getRecordTypeInfosByDeveloperName()`.
  - Neither Hub sets a record type in packaged code. `scanLineFields` is missing, so this cannot be confirmed.
  - "Recon engine will start reading the record type (BL-28)".
- One object holds **four row families**. The discriminators are the flags and `Scan_Type__c`:

| Row family | Who writes it | Flags | `Scan_Type__c` | Key fields |
|---|---|---|---|---|
| **Scan row** (one per physical unit) | device: Hub `createScanLine` | `Is_Recon_Row__c=false`, `Is_Reason_Row__c=false` | `Audit` (spec only, P1 spec R4). The picklist also has `Travel Stock Audit`, `Ad-hoc` and `Additional`, so the value per kind is UNVERIFIED because the field-set lib is missing | `Visit__c`, `Client_GUID__c`, `Product__c`, `Catalog__c`, `Lot_Number__c`, `Serial_Number__c`, `Expiration_Date__c`, `Barcode_Raw__c`, `Is_Unknown_Barcode__c`, `Not_Expected__c`, `Capture_Method__c`, `Scanned_Date__c`, `Scanned_Quantity__c=1` |
| **Recon row** (one per item key per audit) | server recon engine (NOT in package) | `Is_Recon_Row__c=true` | UNVERIFIED | `Recon_Key__c` (= VisitId + "\|" + Item_Key; upsert key), `Item_Key__c` (catalog key + lot, or `SERIAL`+serial), `Category_Key__c`, `Expected_Quantity__c`, `Scanned_Quantity__c`, `Delta__c` (frozen first discrepancy), `Diff__c` (current outstanding), `Accounted_For__c`, `Manual_Accounted_For__c`, `In_Transit_Qty__c`, `Missing_Since__c`, `Last_Scanned_Date__c`, `Missing_Carried_Forward__c`, `Missing_Value__c`, `Reconciliation_Status__c`, `Recon_Note__c`, `POP_Quantity__c`, `Update_Diff_with_POP__c`, `POP_Qty_Update_Notes__c`, `Item_Number__c` |
| **Reason row** (one per explained unit) | explain step (NOT in package) | `Is_Reason_Row__c=true` | `Audit` (spec) | `Variance_Reason__c` (reason code), `Reason_Detail__c`, `Counterparty_Location__c`, `No_Photo_Available__c`, `Scanned_Quantity__c=0`. Stamped at release: `Recon_Line__c`, `SAP_Movement_Type__c`, `SAP_Movement_Reason__c`, `SAP_Header_Text__c`, `Excluded_From_Posting__c`. Also `Adjustment_Qty__c`, but which row family carries it is UNVERIFIED |
| **Disposition row** (not audit) | `PIM_EssMyInventoryController.submitDispositions` (My Inventory "Expiration Disposition" Visit) | – | `Disposition` | `Disposition__c`, `Sterile_Confirmed__c`, `Send_To_SAP__c`, `Sync_Status__c`, `Inventory_Record_Id__c`, `Location__c` |

#### 3.2 Field reference (56 packaged fields) [CODE; descriptions quoted or condensed from field metadata]

| Field | Type | Meaning / rule |
|---|---|---|
| `Visit__c` | Master-Detail(Visit) | The execution the line belongs to |
| `Account__c` | Text | Related account |
| `Location__c` | Lookup(Location), SetNull | Location counted at |
| `Product__c` | Lookup(Product2), SetNull | Product counted |
| `Catalog__c` | Text | Catalogue number; "the key consignment reconciliation matches on" |
| `Item_Number__c` | Text | SAP material number |
| `Lot_Number__c` | Text | Lot. Non-serialized stock is reconciled on lot + quantity |
| `Serial_Number__c` | Text | Serial for individually tracked products |
| `Expiration_Date__c` | Date | Lot expiry |
| `Barcode_Raw__c` | Text | The barcode exactly as read, unparsed |
| `Capture_Method__c` | Picklist (restricted) | `Camera`, `Scanner`, `Manual` |
| `Client_GUID__c` | Text | Device-generated id; the offline dedupe key |
| `Scanned_Date__c` | Date | When the count was taken |
| `Scanned_Quantity__c` | Number | Units counted (1 per scan row; 0 on reason rows) |
| `Expected_Quantity__c` | Number | Expected at the moment of count (snapshot) |
| `Variance__c` | Formula Number | `Scanned_Quantity__c - Expected_Quantity__c` (BlankAsZero) |
| `Delta__c` | Number | "The discrepancy as first recorded. Frozen at capture" |
| `Diff__c` | Number | "The current outstanding difference on this line, recalculated by every reconciliation run." Negative = missing, positive = extra (Hub logic) |
| `Accounted_For__c` | Number | Units matched by recon to an ERP document |
| `Manual_Accounted_For__c` | Number | Units the recon team accounted for by hand |
| `In_Transit_Qty__c` | Number | Units explained by stock in transit at count time (set by auto recon) |
| `Adjustment_Qty__c` | Number | "Units posted to SAP as an inventory adjustment. Stamped at release as the negative of Diff." |
| `Missing_Since__c` | Date | Recon rows: scan date of the audit where the item first came up short at this Location; kept while it stays missing; cleared at resolution |
| `Days_Missing__c` | Formula Number | `IF(ISBLANK(Missing_Since__c), NULL, TODAY() - Missing_Since__c)` |
| `Last_Scanned_Date__c` | Date | Missing recon rows: the latest date the item was scanned on an earlier audit here |
| `Last_Discrepant_Found__c` | Text | **Retired**, label "DO NOT USE Last Scanned" |
| `Missing_Carried_Forward__c` | Checkbox | On missing recon rows of an OLDER quarterly audit: true once a newer quarterly audit at the Location has run, so reports count a missing item once |
| `Missing_Value__c` | Currency | Missing units × contracted account price (engine) |
| `Not_Expected__c` | Checkbox | Scanned product was not in expected stock; set by device; back office only |
| `Is_Unknown_Barcode__c` | Checkbox | Scan matched no known product |
| `Is_Recon_Row__c` | Checkbox | The one line per item key per audit written by the engine |
| `Is_Reason_Row__c` | Checkbox | Line created in the explain step to give a reason |
| `Item_Key__c` | Text | Engine item key: catalog key + lot, or `SERIAL` + serial |
| `Recon_Key__c` | Text | Upsert key for recon rows: Visit Id + "\|" + Item Key; blank on device rows |
| `Category_Key__c` | Text | Normalised category key (nine-character hierarchy form), recon rows only, for the exchange pass |
| `Reconciliation_Status__c` | Picklist (unrestricted) | `Captured`, `Auto-resolved`, `Under Review`, `Resolved`, `Written Off` |
| `Recon_Note__c` | Text | Recon team free text |
| `Variance_Reason__c` | Text | The rep's reason; on reason rows = the reason **code** (e.g. `TS_DEMO`) |
| `Reason_Detail__c` | Text | Free-text follow-up (RMA number, hospital, etc.) |
| `Counterparty_Location__c` | Lookup(Location), SetNull | Given to / Received from another rep: that rep's travel-stock Location. Nothing posts from it; back office keys the transfer by hand |
| `No_Photo_Available__c` | Checkbox | Rep ticked that no photo exists for a photo-prompt reason |
| `Recon_Line__c` | Lookup(Scan_Line__c), SetNull | Posting reason row only: the recon row its one unit is allocated to; stamped at release; Boomi reads material/lot/serial/expiry through it |
| `SAP_Movement_Type__c` | Text | Copied from reason code at release (posting reason rows) |
| `SAP_Movement_Reason__c` | Text | Copied from reason code at release |
| `SAP_Header_Text__c` | Text | Copied from reason code at release |
| `Excluded_From_Posting__c` | Checkbox (default false) | "Recon pulled this posting reason row out after SAP rejected it (Exclude from posting): it is never sent again and recon handles the unit by hand" |
| `Scan_Type__c` | Picklist (unrestricted) | `Audit`, `Travel Stock Audit`, `Ad-hoc`, `Additional`, `Disposition` |
| `Disposition__c` | Picklist (restricted) | `Demo in field` (active); `Not located` (inactive since 15-Sep-2026). My Inventory only |
| `Disposition_Status__c` | Picklist (restricted) | `Open`, `Closed` |
| `Send_To_SAP__c` | Checkbox | "True for Demo in field only. Posts on a dedicated expiration movement type, not the ESS sterile-to-demo one." |
| `Sterile_Confirmed__c` | Checkbox | Rep ticked "no longer sterile"; only ever true on Demo in field |
| `Sync_Status__c` | Picklist (restricted) | `Not Applicable`, `Pending`, `Sent`, `Success`, `Error` |
| `Inventory_Record_Id__c` | Text | Id of the source `Non_Serialized_Product__c` or `SerializedProduct` row |
| `POP_Quantity__c` / `Update_Diff_with_POP__c` / `POP_Qty_Update_Notes__c` | Number / Number / Text | Customer PO quantity applied against a discrepancy, the remaining diff, and the notes |

#### 3.3 What the device writes on a scan row
- `scanLineFields(line, visitId)` and `newScanLine(fields)` are in the **missing** `c/pim_audLibModel`. The screens pass `newScanLine({...})` with these keys [CODE]:
  - `productId`, `productName`, `catalog`, `catalogKey`;
  - `lot`, `serial`, `expiry`;
  - `barcodeRaw`, `notExpected`, `unknownBarcode`, `capture`.
- The read-back mapping `lineFromScanLine(row, catalogKeyByProduct)` reads these fields:
  - `Id`, `CreatedById`, `Client_GUID__c`;
  - `Product__c`, `Product__r.Name`, `Product__r.Catalog__c`, `Catalog__c`;
  - `Lot_Number__c`, `Serial_Number__c`, `Expiration_Date__c`;
  - `Barcode_Raw__c`, `Is_Unknown_Barcode__c`, `Not_Expected__c`, `Capture_Method__c`, `Scanned_Date__c`.
- [INFERRED mapping] `productId→Product__c`, `catalog→Catalog__c`, `lot→Lot_Number__c`, `serial→Serial_Number__c`, `expiry→Expiration_Date__c`, `barcodeRaw→Barcode_Raw__c`, `notExpected→Not_Expected__c`, `unknownBarcode→Is_Unknown_Barcode__c`, `capture→Capture_Method__c`, plus `Visit__c = visitId` and a new `Client_GUID__c`.
- UNVERIFIED (spec only: P1 spec R4): every scan also writes `Scan_Type__c = 'Audit'`, `Scanned_Quantity__c = 1` and `Scanned_Date__c`.
- To recreate: a `RecordTypeId` = `Audit_Scan` should be added (per the internal note). `Location__c` is UNVERIFIED as being set by the device.
- **Server rule** (P1 spec "Rules"): never put a validation rule, `addError()` or unique constraint on `Visit` or `Scan_Line__c`. The phone writes them offline, and a rejected draft blocks every draft queued behind it.

#### 3.4 Status / flag rules summary
- **`Sync_Status__c`** [CODE]: packaged code sets it only on Disposition rows, as `toSap ? 'Pending' : 'Not Applicable'`. Values: `Not Applicable`, `Pending`, `Sent`, `Success`, `Error`. It is UNVERIFIED that audit reason rows use it. The Boomi audit spec tracks posting state on `PIM_Integration_Log__c.Status__c` (`In Queue` → `Pulled from SF` → `Success` / `Failed`) through `Scan_Line__c.Posting__c`, a field NOT in the package.
- **`Send_To_SAP__c`** [CODE]: true only for disposition `Demo in field` (`SENDS_TO_SAP = {'demoInField'}`). It is not an audit flag.
- **`Sterile_Confirmed__c`** [CODE]: My Inventory requires the sterile confirmation for `demoInField` (`NEEDS_STERILE_CONFIRMATION`). It is not part of the audit screens.
- **`Excluded_From_Posting__c`**: set by recon ("Exclude from posting", label `PIM_AudWB_Exclude`; shown as "Pulled out of posting", `PIM_AudWB_Excluded`) after an SAP rejection. Boomi queries `WHERE Posting__c = :logId AND Excluded_From_Posting__c = false` (Boomi spec §4.2). The workbench that sets it is NOT in the package.
- **`Reconciliation_Status__c`**: written by the engine and recon only (`Captured` → `Auto-resolved` / `Under Review` → `Resolved` / `Written Off`). UNVERIFIED transitions; no packaged code writes it.
- **Missing carried forward / days missing**: only the field definitions are in the package (3.2). The engine logic that sets `Missing_Since__c`, `Last_Scanned_Date__c` and `Missing_Carried_Forward__c` is NOT in the package.
- **Not expected**: the device sets `Not_Expected__c = true`, silently, for:
  - (a) a known product resolved as `NOT_EXPECTED`;
  - (b) a product attached through the catalog picker after a lot miss.
- **In transit**: the engine sets `In_Transit_Qty__c`, and the online Hub only displays it. The draft seed script maps SAP doc type `631-ZTB` (fill-up shipment) to `Explains_Missing` (see 4.3).

#### 3.5 Inventory objects read for expected stock [CODE field lists; usage INFERRED]
- **`Non_Serialized_Product__c`** holds lot stock. Packaged fields:
  - `Product__c`, `Product_Item__c` (parent `ProductItem`);
  - `Lot_Number__c`, `Quantity__c`, `Expiration_Date__c`;
  - `Catalog__c`, `Item_Number__c`, `Item_Description__c`, `Version__c`;
  - `Plant__c`, `Storage_Location__c`, `Special_Stock_Indicator__c`, `Sold_To__c`;
  - `Batch_Status__c`, `Committed_Quantity__c`, `Consignment_Type__c`, `Franchise__c`, `Segment__c`;
  - `IsActive__c`, `External_Id__c`, `Last_Synced__c`, `SAP_Last_Changed__c`.
  - The packaged trigger is `PIM_NonSerializedProductTrigger`.
  - The test builds expected lot rows as `PIM_EssOfflineTestData.lotStock(productId, productItemId, lot, qty)`.
  - Per the Boomi spec, `Plant__c` is copied from the stock row onto postings.
- **`SerializedProduct`** (standard) holds serial units. Packaged custom fields: `External_Id__c`, `Lot_Number__c`. The test builds them as `serialUnit(productId, productItemId, serial, 'Available')`. Packaged trigger: `PIM_SerializedProductTrigger`.
- **`ProductItem`** (standard) holds one product per Location; it has no packaged custom fields. The test builds it as `itemAt(locationId, productId, qty)`; a serialized item starts at 0. Packaged trigger: `PIM_ProductItemTrigger`.
- **`Location`**: packaged custom fields `Account__c` (used by the reassign picker), `Consignment_Type__c`, `Is_Active__c`, `Penumbra_Account_Number__c`. `Location_ID__c` (the SAP location in the Boomi spec) is NOT in the package. Packaged trigger: `PIM_LocationTrigger`.
- **The two Apex classes read the audited Location from different Visit fields**:
  - priming (`PIM_AuditOfflinePrimeController`) reads `Visit.LocationId`;
  - delegation (`PIM_AuditDelegateService`) reads `Visit.PlaceId`, commented "PlaceId is the audit's Location (spec 20 D26)".
  - Both must point at the same Location when an audit Visit is created.
- **How `PIM_AuditExpectedSelector.onHandAt` filters is UNVERIFIED** (for example on `IsActive__c`, quantity > 0 or serial status). The test shows only that a lot row at another Location is excluded and that a serial unit with status `Available` is included.

### 4. SAP movement mapping

**Important.** Nothing in this package releases or posts an audit row to SAP: there is no release service, no workbench, and no `Posting__c` field. Everything in this section is **UNVERIFIED (spec only: `ROOT/INTERNAL_Penumbra_FIM_Boomi_Audit_Spec 2.md`, DRAFT v0.2, 29-Nov-2026)**, unless marked [CODE]. The spec itself says: "Salesforce works out every SAP code ... stamped on each record before the log row is written. Boomi passes them through, with no mapping and no lookup."

#### 4.1 Transport [CODE where noted]
- Salesforce writes a `PIM_Integration_Log__c` row at `Status__c = 'In Queue'`, with:
  - `Business_Process_Name__c` = the job name;
  - `Object__c = 'Visit'`;
  - `Object_Record_Id__c` = the audit Visit Id;
  - `Linked_Reference__c` = the audit's SAP reference.
- Each posted record carries a lookup `Posting__c` to that log row.
- Boomi polls every 15 minutes, claims the row (`Pulled from SF`), calls SAP and writes back `Success` / `Failed`, plus `SAP_Document__c` and `Sent_Date__c`.
- A retry is always a **new** log row created by pressing *Release* again. A row is never set back to `In Queue`.
- [CODE] `PIM_Integration_Log__c.Business_Process_Name__c` (packaged) has these values: `Billing`, `Replenishment`, `Split`, `InventoryExpirationDisposition`, `ESSDemo`, `NewRepAddress`, `AuditLotMovement`, `AuditExchange`, `AuditAdjustment`.
  - `AuditERPPull` and `AuditERPPullNightly` are **missing** from the packaged picklist.
- [CODE] `Visit.SAP_Reference_Number__c` formula in the package: `IF(VisitType.Name = 'Electronic Sticker Sheet', 'Pen_ESS-'+Name, 'Pen_Audit-'+Name)`. The Boomi spec says the current value is `ADT-<n>`, so the packaged formula is older.
- SAP functions:
  - `ZFM_OTC_FIM_POST_AUDIT_RECON` (`SCENARIO` = `LOT_MOVE` / `INV_EXCHG` / `INV_DISC`), with one `IT_AUDIT_ITEM` line per record;
  - `ZFM_OTC_FIM_GET_TRX_HISTORY` for the ERP pull.

#### 4.2 Movement table

| Job (`Business_Process_Name__c`) | Source record | SAP scenario | Movement type(s) | Reason | Header text | How chosen / released |
|---|---|---|---|---|---|---|
| `AuditLotMovement` (consignment only): SAP has lot A on the shelf, the rep scanned lot B of the same product; quantity unchanged | `PIM_Audit_Lot_Movement__c` (NOT in package): `Material_Out__c`, `Batch_Out__c`, `Material_In__c`, `Batch_In__c`, `Quantity__c`, `Plant__c` (from the stock row), `SAP_Movement_Type_Out__c`, `SAP_Movement_Type_In__c`, `SAP_Movement_Reason__c` | `LOT_MOVE` | OUT `Z68`, IN `Z67` | `0002` | `Visit.SAP_Reference_Number__c` (open item H1) | Stamped at release from "the shared SAP code config". Released automatically at the end of each recon run (`Lot_Movement_Release__c = Auto`) or by recon's *Release lot movements*. A blank code refuses the release. A swap with no FG (version SKU) is excluded |
| `AuditExchange` (consignment): one product missing and another extra; a MIGO swap | `PIM_Audit_Exchange__c` (NOT in package): `Short_Line__c` and `Over_Line__c` (recon rows), `Quantity__c`, codes | `INV_EXCHG` | OUT `Z68` (short line), IN `Z67` (over line) | `0002` | `Visit.SAP_Reference_Number__c` | Written only after every lot movement of the audit is `Success` or excluded (`Exchange_Release__c = Auto`), or by *Release exchanges*. Swap rules are in `ROOT/Audit_Exchange_Swap_Rules.pdf` (not read) |
| `AuditAdjustment`: a missing unit explained by a reason that takes stock out | **`Scan_Line__c` reason rows** (`Is_Reason_Row__c = true`) via `Recon_Line__r` (`Item_Number__c`, `Lot_Number__c`, `Plant__c`) | `INV_DISC` | see 4.2.1 | see 4.2.1 | see 4.2.1 | Stamped on the reason row at release, copied from the reason code: `SAP_Movement_Type__c`, `SAP_Movement_Reason__c`, `SAP_Header_Text__c`, plus `Recon_Line__c`. `Adjustment_Qty__c` is "Stamped at release as the negative of Diff"; which row carries it is UNVERIFIED. `QUANTITY = 1` per line, always. A blank code refuses the release |

##### 4.2.1 The three posting reasons (Boomi spec §4.4, marked "Final (C)" = Penumbra confirmed)

| Reason code (`Variance_Reason__c`) | Name | Audit type | `SAP_Movement_Type__c` | `SAP_Movement_Reason__c` | `SAP_Header_Text__c` | Release |
|---|---|---|---|---|---|---|
| `TS_DEMO` | Demonstration use | Travel stock | `Z66` | `0001` | `DEMO RECON` | Automatic (held while the audit carries another review reason) |
| `TS_LOST` | Lost | Travel stock | `Z64` | `0004` | `SCRAP RECON` | Recon presses *Release adjustments* |
| `CON_EXPIRATION_REMOVAL` | Expiration Removal | Consignment | `Z64` | `0003` | `EXPR MGMT RECON` | Automatic (held while the audit carries another review reason) |

- **Every other reason posts nothing.** Examples: "Given to another rep", "Received from another rep", "Returned", "Used - ESS due" and "Stored elsewhere at facility". Recon handles these by hand.
- **Serialized units are never posted.** Recon posts them in SAP by hand and marks them excluded.
- **Same audit, two releases**: a new adjustment row is refused while the last one is `In Queue` or `Pulled from SF`.
- **Where the codes live (UNVERIFIED).** Probably fields on `PIM_Audit_Reason_Code__c` or a "shared SAP code config". Neither object is in the package. The prime controller reads only `Name, Code__c, Applies_To__c, Direction__c, Follow_Up__c, Follow_Up_Required__c, Prompt__c, Photo_Prompt__c, Sort_Order__c, Active__c`; no SAP fields.
- **Reason code list counts.** UNVERIFIED (spec only: P4 spec R4): travel stock has 5 missing + 4 extra; consignment has 6 missing.
  - Codes seen in the packaged test class [CODE: `PIM_AuditOfflinePrimeControllerTest`]: `TS_LOST` "Lost" (Travel Stock), `TS_DEMO` "Demonstration use" (Travel Stock), `CON_RETURNED` "Returned" (Consignment). Seeded there with `Direction__c='Missing'` and `Follow_Up__c='None'`.

#### 4.3 ERP pull and recon document types (explains missing / in transit)
- `AuditERPPull` is written on submit, on *Re-run now* (at most hourly) and nightly while the audit waits. `AuditERPPullNightly` runs once a night.
- Gated by `Wait_For_ERP_Pull__c`, a setting NOT in the package.
- Boomi upserts `PIM_ERP_Transaction__c` (NOT in package) on `External_Id__c` = `year|material document|item`.
- Salesforce filters the pulled transactions through `PIM_Recon_Doc_Type__c` (NOT in package). Its key is `Document_Type__c` = `MOVEMENT_TYPE-SALES_DOC_TYPE`, or `MOVEMENT_TYPE` alone.
- [CODE: `ROOT/scripts/audit-recon-doc-types-sap-codes.apex`, marked "DRAFT, not run"]:

| `Document_Type__c` | `Effect__c` | `Applies_To__c` | Meaning |
|---|---|---|---|
| `631-ZTB` | `Explains_Missing` | `Consignment;Travel Stock` | Trunk fill-up (+1, PO = rep's ProductRequestNumber `PR-...`). A shipment in transit explains a missing unit. Consignment use is a dev placeholder (OQ-21.4, UNCONFIRMED) |
| `Z65` | `Ignore` | `Travel Stock` | Trunk +qty, header 'Test Data'; loaded so the freeze is right, explains nothing |

- Left out on purpose: `632-ZTA` and `Z66` (ESS issue / ESS demo). Salesforce counts ESS from the ESS line.
- Pick up and TS Transfer codes are not yet named by SAP.
- Old text rows (`Travel Stock Fill up`, `Travel Stock Pick up`, `TS Transfer`) should be set inactive (`Active__c = false`).

### 5. Delegation (Reassign)

**Components** [CODE]:
- `lwc/pim_audDelegate`: online only, not exposed, mounted by `pim_audHubOnline` at `DEST.DELEGATE`.
- `classes/PIM_AuditDelegateController.cls`: with sharing, the error boundary.
- `classes/PIM_AuditDelegateService.cls`: with sharing, plus an inner `without sharing` `ShareWriter`.

**Apex API**

| Method | Cacheable | Returns | Notes |
|---|---|---|---|
| `PIM_AuditDelegateController.canReassign(Id visitId)` | yes | Boolean | Drives the header pencil and the delegate screen guard |
| `PIM_AuditDelegateController.getCandidates(Id visitId)` | yes | `List<PIM_AuditDelegateService.Candidate>` `{userId, name, role}` | The picker |
| `PIM_AuditDelegateController.delegate(Id visitId, Id toUserId)` | no | void | The hand-over |

**The guard: who can delegate** [CODE: `allowedFor` + `isDelegable`]

An audit is delegable only when both of these hold:
- **Type**:
  - `Visit.Type__c == Label.PIM_Audit_WT_Consignment` (`Audit Consignment`), **or**
  - `Type__c == Audit Additional` **and** `ParentVisit.Type__c == Audit Consignment`.
  - Travel stock and ad-hoc are never delegable (PD-192).
- **Status**: `Audit_Status__c == 'New'`, i.e. not yet started (PD-188).

The caller is allowed if **any** of these is true:
1. The caller holds the **`PIM_Recon`** or **`PIM_ReconAdmin`** permission set group. This is checked through `PermissionSetAssignment.PermissionSetGroup.DeveloperName`.
2. The caller **is the audit owner** (`OwnerId`) **and** holds the **`PIM_TM`** or **`PIM_RM`** permission set group.
3. The caller is the **Location's Regional Manager**, as resolved by `PIM_AuditLocationRoles.resolve(locationIds).regionalManagerId`. That class is NOT in the package. The Location is `Visit.PlaceId`.

**To whom (the picker)** [CODE: `candidates`]
- Candidates are the active `AccountTeamMember` rows (`User.IsActive = TRUE`) of `Location.Account__c` for the audit's `PlaceId`.
- The current owner and the caller are excluded.
- Each user appears once, ordered by `User.Name`, and shows `TeamMemberRole` as the role.
- Location and team reads run `WITH SYSTEM_MODE`, because an RM or recon user may not see the owner's Location or Account team.
- `delegate()` re-validates on the server:
  - the guard fails: `DelegateException(Label.PIM_AudDelegate_Error_CannotReassign)`, "Only consignment audits that have not been started can be reassigned.";
  - the target is not a candidate: `PIM_AudDelegate_Error_PickTeam`, "Pick someone on this location’s account team.".
- Any other exception is logged via `PIM_AppLogger` and shown as `PIM_AudDelegate_Error_Unexpected`: "This audit could not be reassigned. Try again, or contact the back office."

**Hand-over steps** (one transaction, bulk-safe) [CODE]
1. `update Visit{VisitorId = newOwner}` FIRST, while the caller still holds the audit. Offline priming follows `VisitorId`: the Briefcase rule filters `VisitorId = $User.Id`.
2. `update Visit{OwnerId = newOwner, Delegated_From__c = previous OwnerId}`.
3. Insert `VisitShare` rows (`AccessLevel='Edit'`, `RowCause='Manual'`), without sharing, for `Original_Owner__c` and `Delegated_From__c`.
   - Blanks and the new owner are excluded.
   - These rows let the original owner and the delegator keep editing, and let their unsynced drafts still sync. An owner change deletes manual shares.
4. `PIM_AuditNotifier.auditCreated(updates)` notifies the new owner. That class is NOT in the package.

The comment explains why it is never a plain owner edit: "the standard Change Owner skips the share re-insert, so every reassign, bulk ones included, goes through delegate()".

**UI strings** (labels) [CODE]

| Purpose | Label | Text |
|---|---|---|
| Heading | `PIM_AudDelegate_Heading` | "Reassign Audit" |
| Search label | `PIM_AudDelegate_Search_Label` | "Reassign to" |
| Search placeholder | `PIM_AudDelegate_Search_Placeholder` | "Search by name or role" |
| Selected marker | `PIM_AudDelegate_Selected` | "Selected" |
| Confirm button | `PIM_AudDelegate_Button_Confirm` | "Reassign Audit" |
| Confirm dialog | `PIM_AudDelegate_Confirm_Title` / `_Message` | "Reassign Confirmation" / "Reassign this audit to {0}? Only {0} can scan it after that." |
| Done | `PIM_AudDelegate_Done` | "Reassigned to {0}. You can still open this audit to see how it is going." |
| No match | `PIM_AudDelegate_Empty_NoMatch` | "No one matches “{0}”." (curly quotes) |
| Empty team | `PIM_AudDelegate_Empty_NoTeam` | "No one else is on this location’s account team." (curly apostrophe) |
| Back | `PIM_AudDelegate_Button_Back` | "Back to Audit" |

After success the component:
- calls `notifyRecordUpdateAvailable([{recordId}])`, so the Hub's `getRecord` re-reads the owner;
- navigates back with `{destination:'hub', reassigned:true}`;
- the Hub then calls `refreshApex` on its `canReassign` wire.

The old owner then sees the read-only Hub with "Reassigned to {0}. You can still view it, but only {0} can scan it now."

**Access gap** [CODE]: no packaged permission set grants class access to `PIM_AuditDelegateController`. Only `PIM_Order_LineDelete` grants `PIM_AuditOfflinePrimeController`. Add the grant to the rep (TM/RM) and recon persona permission sets.

### 6. Offline priming for audit

**Briefcase** [CODE: `briefcaseDefinitions/Penumbra_Inventory_Managment.briefcaseDefinition-meta.xml`, active, masterLabel "Penumbra Inventory Management"]
- Rule on `Visit`, filter logic `(1 OR 2) AND (3 OR 4 OR 5 OR 6) AND 7`:
  1. `Audit_Status__c = New`
  2. `Audit_Status__c = In Progress`
  3. `Type__c = Audit Consignment`
  4. `Type__c = Audit Travel Stock`
  5. `Type__c = Audit Additional`
  6. `Type__c = Audit Ad-hoc`
  7. `VisitorId = $User.Id`
- Order by `SystemModstamp` desc, `recordLimit` 200, `queryScope Everything`.
- Related rule: `Scan_Line__c` ParentToChild on `Visit__c`, `recordLimit` 5000.
  - Because every scan row of the Visit is primed, another person's newer row can appear. That is why `undoLast` only removes the current user's own rows (G2).
- `Action Required`, `Submitted` and later audits are **never primed**, so explain is online only. A `Discarded` audit never primes; drafts already queued still sync.
- No Briefcase rule primes `ContentDocumentLink` for audits. Offline, the photo read is the one most likely to fail.

**Cacheable Apex primed through `@wire`** [CODE: `classes/PIM_AuditOfflinePrimeController.cls`, `with sharing`]

| Method | Signature | Guard | Returns |
|---|---|---|---|
| `getAuditScope` | `@AuraEnabled(cacheable=true) AuditScope getAuditScope(Id visitId)` | `auditVisit()`: reads the Visit `WITH USER_MODE` (`Id, Type__c, LocationId, ParentVisit.Type__c, Audit_Close_Date__c`). No row: "You do not have access to this audit or its location.". `Type__c` not an audit WorkType: "This is not an audit.". Location not readable `WITH USER_MODE`: the access message | `AuditScope {kind, parentKind, closeDate, expiringSoonDays (=90), expected: List<ExpectedLine>, catalogKeyByProduct: Map<Id,String>, reasonCodes: List<ReasonCode>}` |
| `getCatalogue` | `@AuraEnabled(cacheable=true) AuditCatalogue getCatalogue(Id visitId)` | same guard | `AuditCatalogue {products: List<CatalogueLine>}` |

- **`ExpectedLine`**: `productId, productName, catalog, catalogKey, lot, serial, expiry, quantity, serialized`. It is built from `PIM_AuditExpectedSelector.onHandAt(Set<Id>{LocationId})`, which is NOT in the package.
  - Per the class header it reads `WITH SYSTEM_MODE`, so the user-mode guard runs first.
  - [INFERRED from `PIM_AuditOfflinePrimeControllerTest`] Expected stock = `Non_Serialized_Product__c` lot rows (Lot, Quantity) under the Location's `ProductItem`, plus `SerializedProduct` units (status `Available`) under the Location's `ProductItem`. One row is created per lot or per serial unit.
- **`catalogKey`** = `PIM_AuditLines.catalogKey(catalog, itemNumber)` (NOT in package), falling back to the product Id. [INFERRED from test] It strips a version suffix: `RBY2C0630-B` becomes `RBY2C0630` (spec 21 D4). Keys are computed on the server and never normalised on the device.
- **`ReasonCode`**: `name, code, appliesTo, direction, followUp, followUpRequired, prompt, photoPrompt, sortOrder`. Query: `PIM_Audit_Reason_Code__c WHERE Active__c = TRUE AND Applies_To__c INCLUDES (:appliesTo) WITH USER_MODE ORDER BY Sort_Order__c, Name`.
  - `appliesTo` is `'Travel Stock'` when the stock kind is travel stock, otherwise `'Consignment'`.
  - An additional scan uses the parent's kind. Ad-hoc counts as consignment stock.
- **`CatalogueLine`**: `productId, name, code, catalog, catalogKey, gtin, serialized, manualEntry`.
  - Built from ESS's offline catalogue: `new PIM_EssOfflineCatalogueSelector().load(null, PIM_EssOfflineSegmentService.forVisit(visitId))`, both in the package. The unknown-product placeholder is removed.
  - `catalog` = `Product2.Catalog__c`, else `PEN_Catalog_Number__c`. That second field is NOT in the packaged `Product2` fields.
  - Also reads `Item_Number__c`. `gtin` is normalised by `PIM_EssGtin.scannable` and set on version SKUs only.
- **Errors**: access refusals are returned as `AuraHandledException(message)` and not logged. Other errors are logged through `PIM_AppLogger.logException`; in a cacheable call this falls back to the debug log.
- **Class access**: `PIM_Order_LineDelete` (inside PSGs `PIM_TM` and `PIM_RM`).

**Offline LWC rules** [CODE comments; spec 02 §5-§9]:
- `uiGraphQLApi`, not `lightning/graphql`;
- `if:true` / `if:false` only;
- no `c/` call in a getter;
- plain `@api`;
- writes are `uiRecordApi` drafts;
- the submit draft is queued last;
- every field a draft touches must be editable by the rep persona, because a refused draft blocks every draft behind it.

The P1 spec also asks for an import-check script (`scripts/check-offline-imports.mjs`, referenced in the offline Hub's eslint comment). Its presence was not verified.

### 7. Recreation notes

#### 7.1 Referenced but MISSING from the package (blocking)

**JS / LWC**
- **`c/pim_audLibModel`**: the core shared model. It is imported by 9 bundles: both Hubs, both scan screens, both discrepancy reviews, both expiry reviews and `pim_audLibReview`. The comments of both Hub helpers and `pim_audUiScanRow` also name it.
  - Exports that are used: `KIND`, `OUTCOME`, `kindRules`, `normaliseCode`, `classifyScan`, `scanInput`, `newScanLine`, `scanLineFields`, `lineFromScanLine`, `mergeLines`, `scanRows`, `finishBlockers`, `hasExpiryRisk`, `isClosedQuarter`, `isDuplicateSerial`, `isoDay`.
  - It is not anywhere under ROOT. A full-depth `find` over ROOT (pruning only `node_modules`) for `*audLibModel*`, `PIM_AuditLines.cls` and `PIM_AuditExpectedSelector.cls` returned nothing (exit 0).
  - Its contract must be rebuilt from the call sites (sections 2-3) and P1 spec R2. P1 spec R2 says it holds the draft line shape, the merge, the `Client_GUID__c` dedupe and a pure `expiryState(date, today, windowDays)`.
- `cycleCountAddProductCardWireframe1`: the target of `Visit.start_Audit`, which is "[Retire]". Drop the action.
- Quick action `Visit.PIM_Audit_Regenerate_Report`: placed on `Visit_Record_Page3` but not in `quickActions/`. Its labels `PIM_Audit_Report_Queued` and `PIM_Audit_Report_No_Permission` exist; its classes `PIM_AuditRegenerateReport` and `PIM_AuditReportPdfController` are missing.
- Unbuilt screens (skeletons or not present): `pim_audSubmitOnline`, `pim_audSubmitOffline`, `pim_audExplainOnline`, the create-additional screen and the recon workbench UI (the `PIM_AudWB_*` labels exist with no component).

**Apex classes**

| Missing class | Referenced by |
|---|---|
| `PIM_AuditExpectedSelector` | `PIM_AuditOfflinePrimeController` |
| `PIM_AuditLines` | `PIM_AuditOfflinePrimeController` |
| `PIM_AuditLocationRoles` | `PIM_AuditDelegateService` |
| `PIM_AuditNotifier` | `PIM_AuditDelegateService` |
| `PIM_AuditSubmitService` | the **packaged** `PIM_VisitTriggerHandler` (before and after update, switch `PIM_AuditSubmit`), so the ESS Visit trigger handler does not compile without it |
| `PIM_AuditTestData` | all three audit test classes |
| `PIM_AuditReleaseController`, `PIM_AuditWorkbenchController` | class access in `PIM_Recon_Read`, `PIM_Recon_Edit`, `PIM_Recon_LineDelete` |
| `PIM_AuditRegenerateReport`, `PIM_AuditReportPdfController` | `PIM_Base_Access` |
| `PIM_AuditExplainService`, `PIM_ScanLineTypes` | the internal record-types note |

**Triggers and switches**
- `PIM_AuditQuarterTrigger` and its trigger-configuration record. RELEASE_RUNBOOK J1: it "stops anyone, an administrator included, deleting a quarter record whose grace end has passed"; a missing or unticked record turns the guard off silently.
- The `PIM_AuditQuarter` class and quarter object are also missing.
- `Trigger_Configuration__mdt` (read by the packaged `PIM_TriggerSwitch`) is not in `objects/`. Its records `PIM_AuditSubmit` and `PIM_AuditQuarterTrigger` are needed.
- There is no `Scan_Line__c` trigger in the package.

**Visit fields** (none are in `objects/Visit/fields`)
- `Type__c` (the audit WorkType name; the Hubs, briefcase and flexipage visibility all key on it);
- `Audit_Status__c` (picklist: `New`, `In Progress`, `Submitted`, `Analysis In Progress`, `Action Required`, `Completed`, `No Scan Submitted`, `Discarded`);
- `Audit_Due_Date__c`, `Audit_Close_Date__c`, `Additional_Scan_Reason__c`;
- `Recon_Balanced__c`, `Recon_Last_Run__c`;
- `Delegated_From__c` (User lookup), `Original_Owner__c`;
- `Explanations_Submitted_Date__c`, `Explanations_Finished_At__c` (spec);
- `Last_Scanned_At__c` (Boomi spec), `Submitted_After_Close__c` (P4 spec);
- `Lot_Movement_Release__c`, `Exchange_Release__c`, `Wait_For_ERP_Pull__c` (Boomi spec; owning object UNVERIFIED).

These Visit fields ARE present: `Visit_Submitted_Date__c`, `Submitted_In_Offline_Mode__c`, `Started_Offline__c`, `Started_Online__c`, `SAP_Reference_Number__c`.

**Objects and fields**
- `PIM_Audit_Reason_Code__c` (`Name, Code__c, Applies_To__c` multi-picklist with `Consignment` / `Travel Stock`, `Direction__c` `Missing` / `Extra` / `Both`, `Follow_Up__c` `None` / `Text` / `Rep`, `Follow_Up_Required__c, Prompt__c, Photo_Prompt__c, Sort_Order__c, Active__c`, plus SAP code fields, UNVERIFIED).
- `PIM_Recon_Doc_Type__c`, `PIM_ERP_Transaction__c`, `PIM_Audit_Lot_Movement__c`, `PIM_Audit_Exchange__c`.
- Platform event `Audit_Submitted__e` and the explanations event.
- `Scan_Line__c.Posting__c` (lookup to `PIM_Integration_Log__c`) and `Scan_Line__c.Plant__c`, which the Boomi adjustment query reads through `Recon_Line__r`.
- `Location.Location_ID__c`.
- `Product2.PEN_Catalog_Number__c` and `Product2.GTIN__c`. Possibly defined elsewhere in the org (ESS area); not in this package's Product2 folder.
- `Scan_Line__c` record types `Audit_Scan`, `Audit_Recon`, `Audit_Reason`, `Expiration_Disposition`.

**Picklist values**
- `PIM_Integration_Log__c.Business_Process_Name__c` lacks `AuditERPPull` and `AuditERPPullNightly`.

**Access**
- Permission set `PIM_Audit_Recon_Config` (in PSG `PIM_ReconAdmin`).
- Permission set `PIM_Back_Office_App` (in `PIM_Recon` and `PIM_ReconAdmin`).
- Custom permission `PIM_Audit_Recon_Edit` (granted in `PIM_Recon_LineDelete`).
- No grant exists anywhere for `PIM_AuditDelegateController`.

#### 7.2 Gotchas / behaviour to preserve
1. **Submit is unreachable in this package.**
   - Online, "Photos & Submit" sets `screen='finish'`, and no template renders, so the panel goes blank. The same happens for `explain` and `createAdditional`.
   - Offline has no submit button.
   - The Hub ops `submitAudit`, `attachPhoto`, `deletePhoto` and `setAdditionalReason` exist and are correct, but have no caller.
   - This was read from code, not tested.
2. **One scan = one `Scan_Line__c`, quantity 1.** There is no quantity field on screen, and expected quantities are never shown while scanning.
3. **Submit must be the last write** (D23), because the server reacts to the status change. Online submit writes `Audit_Status__c='Submitted'` + `Visit_Submitted_Date__c`. Offline also sets `Submitted_In_Offline_Mode__c=true`.
4. **G1 owner-only.** Counting, Explain and Add Items are for `OwnerId` only. Offline this is weak by design (a stale prime), and the server's two-scanner check is the backstop (UNVERIFIED).
5. **Not expected is silent** to the rep. **Unknown barcodes are always kept**, with no photo prompt. **Duplicate serials are refused.**
6. **Consignment groups by catalog key; travel stock by lot.** Serialized units are always one row each. Consignment extras never block and are never explained.
7. **Catalog keys come only from the server** (`catalogKey`). Never normalise on the device.
8. **Offline search vs online search** differ in where the `manualEntry` filter is applied (section 1.5). Keep the offline order: filter, then cut to 8.
9. **`Scan_Line__c` delete and edit for reps** must be granted (`PIM_Order_LineDelete` has Create/Read/Edit/Delete on `Scan_Line__c`). Without it, a refused offline delete draft blocks every draft behind it.
   - The runbook (J2) warns that recon line-delete holders above a rep in the role hierarchy can delete the rep's lines.
   - P1 spec: hide row Edit/Delete on the Scan Lines related list on `Visit_Record_Page3` and `Visit_Record_Page6`.
10. **Never put validation rules, `addError()` or unique constraints on `Visit` or `Scan_Line__c`.** Offline drafts must never be rejected.
11. **`Visit_Date__c` is required on every Visit insert.** This matters for additional and ad-hoc creation (open item 13).
12. **`SAP_Reference_Number__c`**: the packaged formula gives `Pen_Audit-<Name>`, while the Boomi spec expects `ADT-<n>`. Decide which, and keep `Linked_Reference__c` frozen per log row.
13. **The expiring-soon window is a hard-coded 90 days** in Apex (`EXPIRING_SOON_DAYS`). Make it configurable when recreating.
14. **Two `Scan_Line__c` picklists are unrestricted** (`Scan_Type__c`, `Reconciliation_Status__c`). `PIM_EssMyInventoryController` guards `Scan_Type__c` writes with `putPicklistIfValueExists`.
15. **Shared object.** `Send_To_SAP__c`, `Sterile_Confirmed__c`, `Disposition__c`, `Disposition_Status__c` and `Sync_Status__c` belong to the My Inventory Expiration Disposition flow (`Scan_Type__c='Disposition'`), not to the audit, even though they live on the same object.
16. **Close handling.** The Aura wrapper (online) needs both `CloseActionScreenEvent` and a custom `close` event, and fires `force:closeQuickAction`. The offline Hub also calls `window.history.back()`.

#### 7.3 Config dependencies checklist
- WorkTypes named exactly `Audit Consignment`, `Audit Travel Stock`, `Audit Additional` and `Audit Ad-hoc`. They are keyed by Name through Custom Labels `PIM_Audit_WT_*`, never by Id. `Visit.Type__c` must carry that name.
- The Custom Labels `PIM_AudHub_*`, `PIM_AudHome_*`, `PIM_AudDelegate_*`, `PIM_AudStart_*`, `PIM_AudShared_*` and `PIM_Audit_WT_*`. All 68 labels the audit LWCs import exist in `labels/CustomLabels.labels-meta.xml`.
- Industries Visit inventory settings (`enableVisitInventoryEnabled`, RELEASE_RUNBOOK A2) and `ProductItem`, `SerializedProduct` and `Location` availability. Mobile Offline App Plus licences (`force__MobileOfflineAppPlusUser` in PSGs `PIM_TM` / `PIM_RM`).
- Exactly one active Briefcase (the design one), with a re-prime after each deploy (runbook D1, D4).
- Permission set groups `PIM_TM`, `PIM_RM`, `PIM_Recon` and `PIM_ReconAdmin`. The delegate guard checks them **by DeveloperName**.
- Location → Account (`Location.Account__c`) with Account Team Members, for the reassign picker. Location OWD is Private (from the test comment).
- Boomi and SAP: the five jobs and the `PIM_Integration_Log__c` pattern (section 4).

#### 7.4 Source paths
- **Hubs**:
  - `force-app/main/default/lwc/pim_audHubOnline/` and `pim_audHubOnlineHelper/`
  - `pim_audHubOffline/` and `pim_audHubOfflineHelper/`
- **Screens**:
  - `pim_audScanOnline/`, `pim_audScanOffline/`, `pim_audScanCapture/`
  - `pim_audCatalogPickerOnline/`, `pim_audCatalogPickerOffline/`, `pim_audUnknownBarcode/`
  - `pim_audDiscrepancyReviewOnline/`, `...Offline/`, `pim_audExpiryReviewOnline/`, `...Offline/`
  - `pim_audStartOnline/`, `pim_audStartOffline/`, `pim_audSubmitOnline/`, `pim_audSubmitOffline/`, `pim_audExplainOnline/`
  - `pim_audDelegate/`, `pim_audHomeSection/`
- **Libraries**: `pim_audLibGs1/`, `pim_audLibReview/`, `pim_audLibImage/`, `pim_audLibTheme/` (CSS only)
- **UI blocks**: `pim_audUiAuditHeader/`, `pim_audUiHubRow/`, `pim_audUiScanRow/`, `pim_audUiReviewRow/`, `pim_audUiEmptyState/`, `pim_audUiLegend/` (title "Notes — still to be agreed"; not used by any screen)
- **Aura**: `force-app/main/default/aura/PIM_AuditOpenAction/`
- **Quick actions**: `force-app/main/default/quickActions/Visit.PIM_Audit_Open.quickAction-meta.xml`, `Visit.PIM_Audit_Open_Offline.quickAction-meta.xml`, `Visit.start_Audit.quickAction-meta.xml`
- **Apex**: `force-app/main/default/classes/PIM_AuditOfflinePrimeController.cls`, `PIM_AuditDelegateController.cls`, `PIM_AuditDelegateService.cls` (+ `*Test.cls`); `PIM_VisitTriggerHandler.cls` (audit submit hook); `PIM_EssMyInventoryController.cls` (disposition Scan_Line writer)
- **Objects**: `force-app/main/default/objects/Scan_Line__c/`, `Non_Serialized_Product__c/`, `SerializedProduct/`, `ProductItem/`, `Location/`, `Visit/`, `PIM_Integration_Log__c/`
- **Offline**: `force-app/main/default/briefcaseDefinitions/Penumbra_Inventory_Managment.briefcaseDefinition-meta.xml`
- **Pages**: `force-app/main/default/flexipages/Visit_Record_Page3.flexipage-meta.xml`, `Visit_Record_Page6.flexipage-meta.xml`, `layouts/Visit-Visit Layout.layout-meta.xml`
- **Supplementary**:
  - `ROOT/RELEASE_RUNBOOK.md` §J
  - `ROOT/INTERNAL_Scan_Line_Record_Types_Rep_Screens.md`
  - `ROOT/scripts/audit-recon-doc-types-sap-codes.apex`
  - `ROOT/INTERNAL_Penumbra_FIM_Boomi_Audit_Spec 2.md`
  - `ROOT/26_Audit_Rep_Build/` (P1-P5 specs; the best description of the missing pieces)


---

## Part 6 — Platform Services: Sharing, Logging, Notifications, Trigger Switches, Integration

> Source: `PenumbraEssPackage/force-app/main/default/` (read-only). Code is treated as truth; the runbook (`RELEASE_RUNBOOK.md`) is supplementary. Items not provable from source are marked **UNVERIFIED**.

### 6.1 Sharing & ownership model

Two independent Apex-managed sharing engines plus one declarative sharing rule. All Apex shares are written with `RowCause = 'Manual'` (no Apex sharing reasons are defined — none of the share objects use a custom row cause). Both engines **assume every Manual share on their objects is PIM-managed** and will delete Manual rows they do not consider "desired".

#### 6.1.1 Assumed Organisation-Wide Defaults (OWD)

OWD for standard objects is NOT carried in this package's `.object-meta.xml` files (no `<sharingModel>` element on Location, Visit, Order, ProductItem, SerializedProduct). What the code assumes (from class comments):

| Object | OWD in package XML | OWD assumed by code | Source of assumption |
|---|---|---|---|
| `Location` | not set (standard) | **Private** | `PIM_InventoryOwnerSelector` header: "OWD is Private on all four objects"; `MIGRATION_AUDIT_TARGET_PROFILE.md` §5 |
| `ProductItem` | not set (standard) | **Private** | same |
| `SerializedProduct` | not set (standard) | **Private** | same |
| `Non_Serialized_Product__c` | `Private` / external `Private` | Private | `objects/Non_Serialized_Product__c/...object-meta.xml` |
| `Visit` | not set (standard) | **Private** | `PIM_InventorySharingSelector` header ("Travel Stock or Orders under Private OWD"); `PIM_BackOfficeESSController` line 30 ("Visit.sharingModel is Private") |
| `Order` (incl. OrderItem, Controlled by Parent) | not set (standard) | **Private** (UNVERIFIED exact value; code comment says "Orders under Private OWD") | `PIM_InventorySharingSelector` header |
| `PIM_ESS_Replenishment_Approval__c` | `Private` / `Private` | Private | object XML |
| `PIM_Log_Entry__c` | `ReadWrite` / external `Private` | — | object XML |
| `PIM_Integration_Log__c` | `ReadWrite` / external `Private` | — | object XML |
| `Scan_Line__c` | `ControlledByParent` | — | object XML (audit area) |

Runbook C3: "Organisation-wide defaults and sharing are restored after any bulk load that relaxed them." — record the pre-load OWD state per org and verify after loads.

#### 6.1.2 Engine A — Inventory ownership sync (Location → ProductItem → SerializedProduct / Non_Serialized_Product__c)

Classes: `PIM_InventoryOwnerService` (logic), `PIM_InventoryOwnerSelector` (`with sharing`), `PIM_InventoryOwnerCascadeBatch`.

**Rule:** "A Location is owned by the active user whose `Penumbra_Sales_Rep_ID__c` equals the Location `Penumbra_Account_Number__c`. Children always mirror the owner of their parent."

| Step | Where | When | What |
|---|---|---|---|
| 1 | `PIM_LocationTriggerHandler.beforeInsert` | Location insert with non-blank `Penumbra_Account_Number__c` | `assignLocationOwner`: query active `User` where `Penumbra_Sales_Rep_ID__c IN :repIds ORDER BY CreatedDate ASC, Id ASC` (newest user wins on duplicate rep ids); set `OwnerId`. No match → owner left unchanged (no error). |
| 2 | `PIM_LocationTriggerHandler.beforeUpdate` | `Penumbra_Account_Number__c` changed and non-blank | same as step 1 |
| 3 | `PIM_LocationTriggerHandler.afterUpdate` | `OwnerId` changed | `startProductItemCascade` → `Database.executeBatch(new PIM_InventoryOwnerCascadeBatch(locationIds), 10)` (scope `cascadeScope = 10`, comment: assumes ≤ 800 SP+NSP per Location) |
| 4 | `PIM_InventoryOwnerCascadeBatch.execute` | async | `reownProductItems`: ProductItems where `LocationId IN :locationIds`; update `OwnerId = Location.OwnerId` where different |
| 5 | `PIM_ProductItemTriggerHandler.afterUpdate` | ProductItem `OwnerId` changed (fires from step 4 or a direct edit) | `reownChildren` **synchronously** updates `SerializedProduct` (by `ProductItemId`) and `Non_Serialized_Product__c` (by `Product_Item__c`) owners |
| 6 | `PIM_InventoryOwnerCascadeBatch.finish` | after cascade | `PIM_InventorySharingService.reconcileAsync(locationIds)` — because "An owner change deletes the Manual read shares on all four objects" (platform behaviour), shares are rebuilt. Skipped in tests. |
| 7 | `PIM_ProductItemTriggerHandler.beforeInsert` | ProductItem insert with `LocationId` | owner = parent Location owner |
| 8 | `PIM_SerializedProductTriggerHandler.beforeInsert/beforeUpdate` | insert with `ProductItemId`, or `ProductItemId` re-linked | owner = parent ProductItem owner |
| 9 | `PIM_NonSerializedProductTriggerHandler.beforeInsert/beforeUpdate` | insert with `Product_Item__c`, or `Product_Item__c` re-linked | owner = parent ProductItem owner |

Notes:
- `ProductItem.LocationId` is not updateable on the platform, so there is no re-parent branch for ProductItem.
- Owner selector is `with sharing` "by team decision: the cascade sees only the records visible to the user who saved the parent".
- Sync entry points use `logAndRethrow`: log to `PIM_AppLogger.logException(...)` then rethrow so the user's save rolls back; the log event (`PIM_Error_Log_Event__e`, publish-immediately) survives the rollback.
- Recursion guard is change detection against `oldMap` (deliberately no static `hasRun` flag, which would drop chunk 2+ of >200 row cascades).

#### 6.1.3 Engine B — Travel Stock inventory sharing via Account Teams

Classes: `PIM_InventorySharingRules` (pure rules), `PIM_InventorySharingService` (DML), `PIM_InventorySharingSelector` (**`without sharing`** — "every caller runs as someone who cannot see the records being shared"), `PIM_InventorySharingBatch`.

**Objects and access level written:**

| Record | Share object | AccessLevel | RowCause |
|---|---|---|---|
| Location (Travel Stock) | `LocationShare` | `Edit` ("so readers can add addresses and child Locations") | `Manual` |
| ProductItem | `ProductItemShare` | `Read` | `Manual` |
| SerializedProduct | `SerializedProductShare` | `Read` | `Manual` |
| Non_Serialized_Product__c | `Non_Serialized_Product__Share` | `Read` | `Manual` |

**Sharing scope (Location):** `PIM_InventorySharingRules.isInSharingScope` — `LocationType == 'Travel Stock'` AND `Is_Active__c == true` AND `Penumbra_Account_Number__c` not blank. A Travel Stock Location outside scope loses every Manual share on it and its stock.

**Gated account** (`isGatedAccount`; also pushed into SOQL WHERE clauses):
- `Account.Types__c = 'SOLD TO'`
- `Account.Field_Inventory_Type__c = 'Institution'`
- `Account.RecordType.Name = 'Field Inventory Customers'`
- `Account.CurrencyIsoCode IN ('USD','CAD')`

**Who reads (desired readers of a Location):** all *active* users who sit on any gated account team that the Location *owner* also sits on (owner membership must also be in a participating role), excluding team roles `'Hospital Engagement Director'` and `'Field Reps'` (null role = participating), whose `User.Segment__c` passes the segment matrix, minus the owner. The owner need not be active ("a departed rep's stock stays visible to their team").

**Segment matrix** (`User.Segment__c` values verbatim: `'Neuro(10)'`, `'Vascular(20)'`, `'Canada (10&20)'`; product segment `Product2.Segment__c` values `'10'` / `'20'`):

| Owner `User.Segment__c` | Location readers (Edit) | ProductItem / SerializedProduct / NSP readers (Read) |
|---|---|---|
| `Neuro(10)` | `Neuro(10)`, `Canada (10&20)` | `Neuro(10)`, `Canada (10&20)` |
| `Vascular(20)` | `Vascular(20)`, `Canada (10&20)` | `Vascular(20)`, `Canada (10&20)` |
| `Canada (10&20)` | all three | `Canada (10&20)`; plus `Neuro(10)` when `Product2.Segment__c = '10'`; plus `Vascular(20)` when `'20'` |
| blank / other | nobody | nobody |

**Triggers that start a reconcile:**

| Trigger event | Handler call | Behaviour |
|---|---|---|
| AccountTeamMember after insert / after delete | `reconcileForTeamChange(userIdsByAccountId)` | filters to gated accounts; adds every participating member still on those accounts; computes their active Travel Stock Locations (`travelStockLocationsByOwner`); `startReconcile` |
| AccountTeamMember after update | same, only if "standing" changed: `UserId`, `AccountId`, or whether `TeamMemberRole` crosses the EXCLUDED_ROLES line. `Primary__c` no longer takes part. | |
| Location after insert | `startReconcile` for in-scope Travel Stock Locations | |
| Location after update | owner changed → owner cascade (its `finish` reconciles); else scope changed (deactivated/reactivated/rep id cleared) → `startReconcile` | |
| ProductItem after insert | `inheritLocationShares(List<ProductItem>)` — copies the Location's Manual readers, narrowed by segment matrix | sync |
| SerializedProduct / Non_Serialized_Product__c after insert | `inheritLocationShares(...)` → `shareNewStock`: copies Location readers to the new child, backfills the parent ProductItem; if Location share rows > `shareRowBudget` (9000) or projected rows > budget, hands off to `startReconcile` | sync |

`startReconcile` dedupes per transaction and **no-ops in async context** (batch/future/queueable) — "the nightly sweep heals". Outside async it calls `Database.executeBatch(new PIM_InventorySharingBatch(locationIds), 1)`.

**Reconcile algorithm** (`reconcile(locationIds, offsets)`): idempotent diff of desired readers vs existing Manual shares across Location + PIs + SPs + NSPs. At offset 0 it deletes stale rows (holders outside the desired set) first, then processes a "window" of readers (`window = (9000 − deleted) / recordsInLocation`), inserting missing rows, deleting non-entitled rows, and patching `AccessLevel` in place. If readers remain, returns the next offset; the batch's `finish` re-launches itself for just those Locations with the offsets carried (Database.Stateful). DML is split one list per share type to avoid the mixed-type 2,000-row chunk cap.

**ESS co-owners do not grant Travel Stock access** (handled by Engine C).

**Batch jobs — how to run:**

| Job | Purpose | How to run | Scope |
|---|---|---|---|
| `PIM_InventorySharingBatch` (no args) | Nightly sweep over every active Travel Stock Location with a rep id; heals async-context skips, `User.Segment__c` changes, rep-id edits, tampering | Schedule (class implements `Schedulable`): `System.schedule('PIM Inventory Sharing Nightly', '0 0 2 * * ?', new PIM_InventorySharingBatch());` (job name/cron are a proposal — **no schedule ships with the package**; UNVERIFIED whether it is scheduled in any org) or one-off `Database.executeBatch(new PIM_InventorySharingBatch(), 1);` | **1** (must stay 1: one Location per execute) |
| `PIM_InventorySharingBatch(Set<Id>)` | Targeted run (team trigger, Location trigger, owner cascade finish) | started automatically | 1 |
| `PIM_InventoryOwnerCascadeBatch(Set<Id>)` | Re-own PIs under Locations whose owner changed | started automatically from Location after update (sync context) | 10 |

Both batches implement `Database.RaisesPlatformEvents` → failures logged by `PIM_BatchApexErrorEventTrigger` into `PIM_Log_Entry__c`.

Runbook C2: "Account team membership is populated for the wave, because it is the access grain for the ESS." — "Membership is recalculated daily" (external alignment job; `Pen_ProcessPrimaryTMs` is named in a selector comment; not in this package).

Known holes documented in code ("ponytail" comments): a bulk-loaded wide Location in async context waits for the nightly sweep; an over-budget **consignment** Location gets nothing (batch locator is `LocationType = 'Travel Stock'` only). Do NOT widen the locator without giving reconcile a consignment rule branch first.

#### 6.1.4 Engine C — ESS record sharing (Visit + ESS Orders)

Classes: `PIM_EssRecordSharingService`, `PIM_EssRecordSharingQueueable` (Queueable + its own Transaction Finalizer), uses `PIM_InventorySharingSelector` (without sharing).

**Which Visits qualify:** `Visit.VisitTypeId` = the `WorkType` whose `Name = Label.ESS_Travel_Stock_Case` ("Electronic Sticker Sheet" Visits). Others ignored.

**Readers** (all get Manual **Read** on the Visit (`VisitShare.AccessLevel`) and on its ESS Orders (`OrderShare.OrderAccessLevel`) — `Order` where `Visit__c IN :visitIds AND RecordType.DeveloperName = 'ESS'`); OrderItems follow Order; files linked to the Visit (ESS PDFs, `ShareType 'V'`) follow the Visit:
1. **Co-owners**: `Visitor` rows with `IsPrimaryResource = false` whose `AssigneeId` is a User (Contacts/ServiceResources ignored).
2. **Primary TM(s)** of `Visit.AccountId`, chosen by the *primary* Visitor's (`IsPrimaryResource = true`) `User.Segment__c`: `Neuro(10)` → `Account.Primary_Neuro_TM__c`; `Vascular(20)` → `Account.Primary_Vasc_TM__c` (labelled "Primary CAVT TM"); `Canada (10&20)` → both. Skipped when `Visit.Has_New_Hospital__c = true` (placeholder Account).
- Owner never gets a share; inactive users are dropped (platform rejects shares to inactive users).
- Existing Manual Edit/All shares (legacy `VisitAccess` rows) are **downgraded in place to Read**.

**Entry points:**

| Event | Path | Switch |
|---|---|---|
| Visit after insert with `ESS_Status__c = 'New'` | `System.enqueueJob(new PIM_EssRecordSharingQueueable(ids))` → `shareNewVisits` after commit (so the ESS Order created by flow and co-owner Visitors inserted in the same transaction exist). If no queueable slot left → sync `shareOnCreate` (logged + rethrow). Finalizer logs `UNHANDLED_EXCEPTION` incl. limit errors to `PIM_Log_Entry__c`. | `PIM_VisitTrigger` |
| Visitor after insert (co-owner User row) | `shareWithCoOwners` (sync, log + rethrow) | `PIM_VisitorTrigger` |
| Visitor after delete (co-owner User row) | `revokeCoOwners` — deletes Manual Visit/Order shares unless the user is still entitled (co-owner on another row or primary TM) | `PIM_VisitorTrigger` |

Not handled: changes to `Account.Primary_*_TM__c` after ESS creation do not re-share (UNVERIFIED — no code path found that re-shares on Account change).

#### 6.1.5 Declarative sharing in the package

| File | Rule | Effect |
|---|---|---|
| `sharingRules/PIM_ESS_Replenishment_Approval__c.sharingRules-meta.xml` | owner rule `PIM_ESS_Approval_Readers_Read` | Read on every approval record owned by `allInternalUsers` to public group `PIM_ESS_Approval_Readers` ("Area Directors, SVPs and back office (spec 15 OQ-15.14, Option A)") |
| `sharingRules/Non_Serialized_Product__c`, `PIM_Log_Entry__c`, `PIM_Integration_Log__c`, `PIM_Audit_Reason_Code__c`, `PIM_ERP_Transaction__c`, `PIM_Location_Quarter_Metric__c`, `PIM_Recon_Doc_Type__c`, `PIM_Swap_Rule__c` | **empty** `<SharingRules/>` | No rules. Note: five of these objects (`PIM_Audit_Reason_Code__c`, `PIM_ERP_Transaction__c`, `PIM_Location_Quarter_Metric__c`, `PIM_Recon_Doc_Type__c`, `PIM_Swap_Rule__c`) are NOT defined in this package's `objects/` — the empty files will fail to deploy into an org that lacks them. |

Groups/queues shipped: `groups/PIM_ESS_Approval_Readers` (name "PIM ESS Approval Readers", no members ship); `queues/PIM_ESS_Approval_Fallback` (sObject `ApprovalWorkItem`, member public group `PIM_ESS_Approval_Fallback_Test` — that group is NOT in the package; runbook H3).

#### 6.1.6 Other access paths across Private OWD (not Apex-managed)

- **Owner** of the record, and the **role hierarchy** (standard objects always use it; whether RMs/ADs sit above their reps in the role tree is UNVERIFIED — `MIGRATION_AUDIT_TARGET_PROFILE.md` §5 flags it as not verified).
- **View All** in package permission sets (from `<viewAllRecords>true`):

| Permission set | View All on |
|---|---|
| `PIM_Inventory_ViewAll` | Location, ProductItem, SerializedProduct, Non_Serialized_Product__c |
| `PIM_Order_ViewAll` | Location, Order, ProductRequest, Visit |
| `PIM_Back_Office_ESS` | Location, Order, Visit |
| `PIM_Recon_ViewAll` | Location, Visit |
| `PIM_Build_Access` | all eight key objects (build team only) |
| `PIM_API_Integration_Permissions` | all (plus View All Data / Modify All Data) |

- Apex `without sharing` controllers/selectors (e.g. `PIM_EssDeliverySelector` with `WITH SYSTEM_MODE`, `PIM_ESSActivityController`) show data in specific screens regardless of sharing; their WHERE clauses are the access control.

#### 6.1.7 Files (ContentDocumentLink)

`PIM_ContentDocumentLinkTrigger` (after insert) → `PIM_ContentDocLinkTriggerHandler.handleAfterInsert` → `PIM_BackOfficeNotificationService.notifyFilesLinked(newList)` — this is a **notification**, not a sharing action (see 6.5). It has **no** trigger switch.

### 6.2 Trigger inventory

All 17 triggers in `force-app/main/default/triggers/`. Triggers are thin; logic is in the handler. "Switch" = the `Trigger_Configuration__mdt.DeveloperName` checked via `PIM_TriggerSwitch.isActive(...)`; "none" = always runs.

| # | Trigger | Object | Events | Handler / entry | Switch (DeveloperName) | Purpose |
|---|---|---|---|---|---|---|
| 1 | `PIM_AccountTeamMemberTrigger` | `AccountTeamMember` | after insert, after update, after delete | `PIM_AccountTeamMemberTriggerHandler.afterInsert/afterUpdate/afterDelete` | `PIM_AccountTeamMemberTrigger` | Travel Stock reconcile on team change (6.1.3) |
| 2 | `PIM_LocationTrigger` | `Location` | before insert, before update, after insert, after update | `PIM_LocationTriggerHandler.*` | `PIM_LocationTrigger` | Owner from rep id; owner cascade; scope reconcile |
| 3 | `PIM_ProductItemTrigger` | `ProductItem` | before insert, after insert, after update | `PIM_ProductItemTriggerHandler.*` | `PIM_ProductItemTrigger` | Mirror Location owner; inherit shares; cascade owner to SP/NSP |
| 4 | `PIM_SerializedProductTrigger` | `SerializedProduct` | before insert, after insert, before update | `PIM_SerializedProductTriggerHandler.*` | `PIM_SerializedProductTrigger` | Mirror PI owner; inherit shares |
| 5 | `PIM_NonSerializedProductTrigger` | `Non_Serialized_Product__c` | before insert, after insert, before update | `PIM_NonSerializedProductTriggerHandler.*` | `PIM_NonSerializedProductTrigger` | Mirror PI owner; inherit shares |
| 6 | `PIM_VisitorTrigger` | `Visitor` | after insert, after delete | `PIM_VisitorTriggerHandler.handleAfterInsert/handleAfterDelete` | `PIM_VisitorTrigger` | ESS co-owner share / revoke |
| 7 | `PIM_VisitTrigger` | `Visit` | before update, after insert, after update | `PIM_VisitTriggerHandler.handleBeforeUpdate/handleAfterInsert/handleAfterUpdate` | after insert: `PIM_VisitTrigger`; before update + audit part of after update: `PIM_AuditSubmit`; **ESS-submit notification + report publish in after update: none** | ESS share on create (queueable); on `ESS_Status__c` → `'Submitted'`: `PIM_BackOfficeNotificationService.notifyEssSubmit` + `PIM_ESS_ReportController.publishOnSubmit`; audit submit (`PIM_AuditSubmitService`, **class not in this package**) |
| 8 | `PIM_ContentDocumentLinkTrigger` | `ContentDocumentLink` | after insert | `PIM_ContentDocLinkTriggerHandler.handleAfterInsert` → `PIM_BackOfficeNotificationService.notifyFilesLinked` | none | File-added notification |
| 9 | `PIM_ESSLockOnOrderItem` | `OrderItem` | before insert, before update, before delete | `PIM_ESSLock.onLines` | `PIM_ESSLock` | Submitted-ESS lock (lines) |
| 10 | `PIM_ESSLockOnVisit` | `Visit` | before update, before delete | `PIM_ESSLock.onVisitUpdate/onVisitDelete` | `PIM_ESSLock` | Submitted-ESS lock (Visit) |
| 11 | `PIM_ESSLockOnVisitor` | `Visitor` | before insert, before update, before delete | `PIM_ESSLock.onVisitors` | `PIM_ESSLock` | Submitted-ESS lock (co-owners) |
| 12 | `PIM_ESSRecallOnOrderItem` | `OrderItem` | after delete | `PIM_ESSApprovalRecall.onDelete` | `PIM_ESSApprovalRecall` | Recall AD approval with nothing left to decide (also invocable `onDiscard` from flow `PIM_ESS_Approval_Recall_on_Discard`, same switch) |
| 13 | `PIM_ESSSubmittedTrigger` | `ESS_Submitted__e` (platform event) | after insert | `PIM_ESSSubmitHandler.handle` | none | Async ESS submit processing (ESS area) |
| 14 | `PIM_NotificationEventTrigger` | `PIM_Notification__e` | after insert | `PIM_NotificationService.deliver` | none | Notification engine (6.5) |
| 15 | `PIM_AppLogEventTrigger` | `PIM_Error_Log_Event__e` | after insert | `PIM_AppLogEventTriggerHandler.handle` | none | Persist error logs |
| 16 | `PIM_IntegrationLogEventTrigger` | `PIM_Integration_Log_Event__e` | after insert | `PIM_IntegrationLogEventTriggerHandler.handle` | none | Persist integration queue rows |
| 17 | `PIM_BatchApexErrorEventTrigger` | `BatchApexErrorEvent` (standard PE) | after insert | `PIM_BatchApexErrorEventTriggerHandler.handle` | none | Log batch failures ("The org's one BatchApexErrorEvent subscriber") |

Notes:
- `Visit` has two PIM triggers (`PIM_VisitTrigger`, `PIM_ESSLockOnVisit`); `Visitor` has two (`PIM_VisitorTrigger`, `PIM_ESSLockOnVisitor`); `OrderItem` has two (`PIM_ESSLockOnOrderItem`, `PIM_ESSRecallOnOrderItem`). No ordering is enforced between triggers on the same object (platform does not guarantee order).
- Only `PIM_NotificationEventTrigger` has a `PlatformEventSubscriberConfig` (see 6.5). The other PE triggers run as the default Automated Process user with default batch size.
- The legacy org's `VisitTrigger` / `VisitAccess` (legacy Visit sharing) are NOT in this package (`MIGRATION_AUDIT_TARGET_PROFILE.md` §5: "No VisitorId share in Dev: VisitTrigger and VisitAccess are not deployed").

### 6.3 Trigger_Configuration__mdt switches

#### 6.3.1 Framework

`classes/PIM_TriggerSwitch.cls` (verbatim header): "Kill switch backed by the existing Trigger_Configuration__mdt (same pattern as UserTrigger). Fail-closed: a missing or inactive record disables the trigger, so the PIM_* records must ship with the triggers. Lets the team bypass owner sync during bulk loads."

```apex
for (Trigger_Configuration__mdt config : [SELECT DeveloperName, Active__c FROM Trigger_Configuration__mdt]) {
    activeByName.put(config.DeveloperName, config.Active__c);
}
return activeByName.get(triggerName) == true;
```

- Cached per transaction in a static map; tests inject via `@TestVisible activeByName`.
- **Confirmed NOT defined in this package**: there is no `objects/Trigger_Configuration__mdt/` folder and no `customMetadata/` folder at all (no CMDT records of any type ship). The type is referenced by `PIM_TriggerSwitch.cls` and granted in `permissionsets/PIM_Base_Access.permissionset-meta.xml` (line ~421, `<customMetadataTypeAccesses>` for `Trigger_Configuration__mdt`). It is a pre-existing type in the source org ("the existing Trigger_Configuration__mdt"). `PIM_ESSApprovalDecisionControllerTest` line 22 comments that a non-admin without access to `Trigger_Configuration__mdt` makes the line update fail — so every user who fires a switched trigger needs read on the CMDT (via `PIM_Base_Access` or profile).
- **Fail-closed means a forgotten record silently turns protection OFF** (runbook H1, J1, K1). Lock (`PIM_ESSLock`), sharing, ownership and recall all stop with no error.

#### 6.3.2 Complete switch list

Grep of `isActive(`, `TRIGGER_NAME`, `SWITCH_NAME`, `*_SWITCH` in `classes/` and `triggers/`; no flow references `Trigger_Configuration__mdt` or `PIM_TriggerSwitch` (grep of `flows/` returned nothing).

| DeveloperName | Used in (class : constant) | Guards | Required `Active__c` | In package code? |
|---|---|---|---|---|
| `PIM_AccountTeamMemberTrigger` | `PIM_AccountTeamMemberTriggerHandler` : `TRIGGER_NAME` | all 3 contexts | true | yes |
| `PIM_LocationTrigger` | `PIM_LocationTriggerHandler` : `TRIGGER_NAME` | all 4 contexts (owner sync + share reconcile) | true | yes |
| `PIM_ProductItemTrigger` | `PIM_ProductItemTriggerHandler` : `TRIGGER_NAME` | all 3 contexts | true | yes |
| `PIM_SerializedProductTrigger` | `PIM_SerializedProductTriggerHandler` : `TRIGGER_NAME` | all 3 contexts | true | yes |
| `PIM_NonSerializedProductTrigger` | `PIM_NonSerializedProductTriggerHandler` : `TRIGGER_NAME` | all 3 contexts | true | yes |
| `PIM_VisitorTrigger` | `PIM_VisitorTriggerHandler` : `TRIGGER_NAME` | co-owner share/revoke | true | yes |
| `PIM_VisitTrigger` | `PIM_VisitTriggerHandler` : `ESS_SHARING_SWITCH` | ESS sharing on Visit create only (NOT the submit notification) | true | yes |
| `PIM_AuditSubmit` | `PIM_VisitTriggerHandler` : `AUDIT_SUBMIT_SWITCH` | `PIM_AuditSubmitService.onBeforeUpdate/onAfterUpdate` | true if audit build present | constant yes; **`PIM_AuditSubmitService` class missing from package** |
| `PIM_ESSLock` | `PIM_ESSLock` : `SWITCH_NAME` | submitted-ESS lock (3 triggers) | true | yes |
| `PIM_ESSApprovalRecall` | `PIM_ESSApprovalRecall` : `SWITCH_NAME` | recall on line delete and on discard | true | yes |
| `PIM_AuditQuarterTrigger` | runbook J1 only | audit quarter delete guard | true | **no** — no class/trigger in this package |
| `PIM_LocationSegmentBatch` | runbook K1 only | Location segment/franchise nightly batch | true | **no** — no class in this package |

Test-only name: `PIM_NoSuchTrigger` (`PIM_TriggerSwitchTest`, asserts a missing record returns false). Do not create it.

#### 6.3.3 Proposed CMDT definition (to recreate)

Only `DeveloperName` and `Active__c` are read by code; everything else is a proposal.

```
Custom Metadata Type
  Label:          Trigger Configuration
  Plural Label:   Trigger Configurations
  API Name:       Trigger_Configuration__mdt
  Visibility:     Public (PIM_Base_Access grants read; any user firing a trigger must be able to read it)
Fields
  Active__c       Checkbox, default false   <- REQUIRED, read by PIM_TriggerSwitch
  Description__c  Text Area (255)           <- optional, proposal only (UNVERIFIED in source org)
Records (Label = DeveloperName, Active__c = true)
  PIM_AccountTeamMemberTrigger
  PIM_LocationTrigger
  PIM_ProductItemTrigger
  PIM_SerializedProductTrigger
  PIM_NonSerializedProductTrigger
  PIM_VisitorTrigger
  PIM_VisitTrigger
  PIM_ESSLock
  PIM_ESSApprovalRecall
  PIM_AuditSubmit              (only if the audit build/PIM_AuditSubmitService is deployed)
  PIM_AuditQuarterTrigger      (only if the audit build is deployed)
  PIM_LocationSegmentBatch     (only if the segment batch is deployed)
```

Example record file `customMetadata/Trigger_Configuration.PIM_ESSLock.md-meta.xml`:

```xml
<?xml version="1.0" encoding="UTF-8"?>
<CustomMetadata xmlns="http://soap.sforce.com/2006/04/metadata" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema">
    <label>PIM_ESSLock</label>
    <protected>false</protected>
    <values>
        <field>Active__c</field>
        <value xsi:type="xsd:boolean">true</value>
    </values>
</CustomMetadata>
```

Verify after every deploy (runbook H1 "Machine check: `verify.py --only H1-switches`"):

```sql
SELECT DeveloperName, Active__c FROM Trigger_Configuration__mdt WHERE DeveloperName LIKE 'PIM_%' ORDER BY DeveloperName
```

Bulk-load procedure ("Lets the team bypass owner sync during bulk loads"): set `Active__c = false` on `PIM_LocationTrigger`, `PIM_ProductItemTrigger`, `PIM_SerializedProductTrigger`, `PIM_NonSerializedProductTrigger` (and `PIM_AccountTeamMemberTrigger` for team loads); load; re-activate; then run `Database.executeBatch(new PIM_InventorySharingBatch(), 1);` to heal shares. There is **no owner fix-up job** in the package (nothing re-derives Location/ProductItem/SP/NSP owners after a switched-off load), so the load itself must set `OwnerId` on every record (Location owner = active user whose `Penumbra_Sales_Rep_ID__c` = `Penumbra_Account_Number__c`; children = parent's owner).

### 6.4 Logging design

Two separate pipelines, both "platform event → after-insert trigger → custom object":

| Pipeline | API (publisher) | Platform event | Publish behaviour | Subscriber trigger → handler | Persisted to |
|---|---|---|---|---|---|
| Error / app log | `PIM_AppLogger` | `PIM_Error_Log_Event__e` (HighVolume) | **PublishImmediately** (survives rollback of the failing transaction) | `PIM_AppLogEventTrigger` → `PIM_AppLogEventTriggerHandler` → `PIM_AppLogService.insertLogs(toRecords(events))` | `PIM_Log_Entry__c` |
| Batch failures | platform (`Database.RaisesPlatformEvents`) | `BatchApexErrorEvent` (standard) | platform | `PIM_BatchApexErrorEventTrigger` → `PIM_BatchApexErrorEventTriggerHandler` → `PIM_AppLogger.logBatchApexErrors` (looks up class name via `PIM_AsyncApexJobSelector.classNamesById`) | re-published as `PIM_Error_Log_Event__e` → `PIM_Log_Entry__c` |
| Integration queue (outbound to Boomi) | `PIM_IntegrationLogger.build(...)` + `.publish(...)` | `PIM_Integration_Log_Event__e` (HighVolume) | **PublishAfterCommit** ("if the caller's transaction rolls back, nothing is queued to SAP") | `PIM_IntegrationLogEventTrigger` → `PIM_IntegrationLogEventTriggerHandler` → `PIM_IntegrationLogService.createLogs` | `PIM_Integration_Log__c` |

All classes in the framework are pinned to API **65.0**: "at 67.0 in PenumbraDevSandbox, SOQL/DML and a Standard User's publish failed CRUD/FLS on the log objects ... A logger has to work for users with no access to the log objects or events." Keep API 65.0 when recreating (or re-test with restricted users).

#### 6.4.1 `PIM_AppLogger` API

| Method | Category__c | Severity__c | Notes |
|---|---|---|---|
| `logException(Exception e, String className, String methodName, Id recordId[, Map<String,Object> context])` | `Exception` | `Error` | sets exception type, stack trace (≤131072), line number |
| `logDatabaseErrors(List<Database.SaveResult>, List<SObject> records, className, methodName)` | `Exception` | `Error` | one log per failed row; Exception_Type = first error status code; context `recordIndex`, `fields` |
| `logBatchApexErrors(List<BatchApexErrorEvent>, Map<Id,String> classNameByJobId)` | `Exception` | `Error` | Method_Name = batch phase (`START`/`EXECUTE`/`FINISH`); Record_Id = first id in JobScope; context `asyncApexJobId`, `jobScope`, `doesExceedJobScopeMaxLength`, `batchRequestId` |
| `logBusinessValidation(String message, className, methodName, Id recordId, Severity level)` | `BusinessValidation` | per arg | used by notifications for "not sent" cases |
| `logIntegration(String message, className, methodName, HttpRequest, HttpResponse)` | `Integration` | `Error` | context endpoint/method/requestBody/statusCode/responseBody — "callers must not pass bodies that carry credentials or PII" |
| `setCorrelationId(String)` | — | — | stamps every later log in the transaction |

Enum `Severity { INFO, WARN, ERROR, FATAL }` → stored as `Info`/`Warn`/`Error`/`Fatal`. Every event also carries running user id, `System.now()`, trigger context (`AFTER_INSERT` → `'AfterInsert'`; outside a trigger `'None'`), `Request.getCurrent().getRequestId()` as Transaction Id.

Safeguards: if DML statement limit is reached, logs go to `System.debug` only; if `EventBus.publish` fails, falls back to a direct `Database.insert(..., false)` of `PIM_Log_Entry__c` (rolls back with caller). `PIM_AppLogService.insertLogs` never re-logs its own failures (avoids loop).

**Flows log faults directly**: notice flows have a `Log_Fault` Create Records element on `PIM_Error_Log_Event__e` with `PIM_Category__c = 'Exception'`, `PIM_Class_Name__c = <flow API name>`, `PIM_Message__c = {!$Flow.FaultMessage}`, `PIM_Method_Name__c = <element name>`, `PIM_Severity__c = 'Error'`, `PIM_Occurred_On__c`, `PIM_Record_Id__c = {!$Record.Id}`, `PIM_Running_User_Id__c = {!$User.Id}`.

Patterns used by callers:
- Synchronous trigger services: `logAndRethrow` (log, then rethrow so the user's save fails and rolls back; the log survives).
- "Never throws" services (notifications, approval request/recall): log and continue.
- Queueables: Transaction Finalizer logs `UNHANDLED_EXCEPTION` (`PIM_EssRecordSharingQueueable`).
- Batches: implement `Database.RaisesPlatformEvents` (`PIM_InventorySharingBatch`, `PIM_InventoryOwnerCascadeBatch`).

#### 6.4.2 `PIM_Error_Log_Event__e` fields

`PIM_Category__c` Text(40), `PIM_Class_Name__c` Text(255), `PIM_Context_JSON__c` LongText(131072), `PIM_Correlation_Id__c` Text(255), `PIM_Exception_Type__c` Text(255), `PIM_Line_Number__c` Number, `PIM_Message__c` LongText(131072), `PIM_Method_Name__c` Text(255), `PIM_Object_API_Name__c` Text(80), `PIM_Occurred_On__c` DateTime, `PIM_Record_Id__c` Text(18), `PIM_Running_User_Id__c` Text(18), `PIM_Severity__c` Text(40), `PIM_Stack_Trace__c` LongText(131072), `PIM_Transaction_Id__c` Text(255), `PIM_Trigger_Context__c` Text(40).

#### 6.4.3 `PIM_Log_Entry__c` (label "PIM Log Entry"; OWD ReadWrite, external Private)

| Field | Type | Values / mapping |
|---|---|---|
| `Category__c` | Picklist | `BusinessValidation`; `Exception`; `Info`; `Integration`; `Performance` |
| `Severity__c` | Picklist | `Debug`; `Error`; `Fatal`; `Info`; `Warn` |
| `Status__c` | Picklist | `Ignored`; `New`; `Open`; `Resolved` (code always inserts `New`) |
| `Trigger_Context__c` | Picklist | `AfterDelete`; `AfterInsert`; `AfterUndelete`; `AfterUpdate`; `BeforeDelete`; `BeforeInsert`; `BeforeUpdate`; `None` |
| `Error_Message__c` | LongText(50000) | event message truncated to 50000 |
| `Stack_Trace__c`, `Context_JSON__c` | LongText(131072) | |
| `Class_Name__c`, `Method_Name__c`, `Exception_Type__c`, `Correlation_Id__c`, `Transaction_Id__c` | Text(255) | |
| `Object_API_Name__c` | Text(80) | |
| `Record_Id__c` | Text(100) | |
| `Line_Number__c` | Number | |
| `Occurred_On__c` | DateTime | |
| `Running_User__c` | Lookup(User) | |

List views shipped: `All`, `All_Log_Entry`, `Unresolved_Errors` (Status = New,Open AND Severity = Error,Fatal), `Errors_Last_24_Hours` (Severity = Error,Fatal AND Occurred_On = LAST_N_DAYS:1).

Access: `PIM_Log_Edit` permset — Read/Create (no Edit, no Delete) + View All on `PIM_Log_Entry__c`; Read/Create/Edit + View All on `PIM_Integration_Log__c`; Read/Create on legacy `Integration_Log__c` (legacy object, **not in this package**). Description: "No delete, so the audit trail cannot be erased."

#### 6.4.4 How to query errors

```sql
-- Unresolved errors, newest first
SELECT Name, Occurred_On__c, Severity__c, Category__c, Class_Name__c, Method_Name__c,
       Exception_Type__c, Error_Message__c, Record_Id__c, Running_User__r.Name, Context_JSON__c
FROM PIM_Log_Entry__c
WHERE Status__c IN ('New','Open') AND Severity__c IN ('Error','Fatal')
ORDER BY Occurred_On__c DESC LIMIT 200

-- Notification failures ("Not sent", "Email template not found", "Not profiled to access ...")
SELECT Occurred_On__c, Error_Message__c, Record_Id__c FROM PIM_Log_Entry__c
WHERE Class_Name__c IN ('PIM_NotificationService','PIM_CustomNotificationSender','PIM_SendTemplateEmail','PIM_BackOfficeNotificationService')
ORDER BY Occurred_On__c DESC

-- Sharing / ownership failures (incl. batch failures, Method_Name__c = START/EXECUTE/FINISH)
SELECT Occurred_On__c, Class_Name__c, Method_Name__c, Error_Message__c, Context_JSON__c FROM PIM_Log_Entry__c
WHERE Class_Name__c LIKE 'PIM_Inventory%' OR Class_Name__c LIKE 'PIM_EssRecordSharing%'
ORDER BY Occurred_On__c DESC

-- Flow faults (Class_Name__c = flow API name)
SELECT Occurred_On__c, Class_Name__c, Method_Name__c, Error_Message__c FROM PIM_Log_Entry__c
WHERE Class_Name__c LIKE 'PIM_ESS_%' ORDER BY Occurred_On__c DESC

-- Integration rows that failed or are stuck
SELECT Name, Business_Process_Name__c, Object__c, Object_Record_Id__c, Status__c, Retry__c,
       Sent_Date__c, Failure_Reason__c, SAP_Document__c, Linked_Reference__c, CreatedDate
FROM PIM_Integration_Log__c
WHERE Status__c IN ('Failed','In Queue','In Progress') ORDER BY CreatedDate DESC
```

Triage workflow: set `Status__c` to `Open` while investigating, `Resolved` or `Ignored` when done (manual; no automation updates `Status__c` — UNVERIFIED whether any report/dashboard depends on it). No purge/retention job ships (UNVERIFIED — none found).

#### 6.4.5 `PIM_Integration_Log__c` (label "PIM Integration Log"; OWD ReadWrite, external Private)

See 6.6 for the integration contract. Fields: `Business_Process_Name__c` Picklist, `Data_Operation__c` Picklist (`Insert`; `Update`), `Status__c` Picklist, `Object__c` Text(255), `Object_Record_Id__c` Text(20), `Linked_Reference__c` Text(255), `Failure_Reason__c` LongText(131072), `SAP_Document__c` LongText(131072), `Sent_Date__c` DateTime, `Retry__c` Checkbox (default false), `Key__c` formula Text `Object_Record_Id__c + TEXT(Business_Process_Name__c)`, `View_SF_Record__c` formula `HYPERLINK('/'+ Object_Record_Id__c, 'Click here to access the Record','_self')`. List view `PIM_Integration_Log_All`.

#### 6.4.6 PlatformEventSubscriberConfigs

Only one ships: `PlatformEventSubscriberConfigs/PIM_NotificationEventTriggerConfig` — `platformEventConsumer = PIM_NotificationEventTrigger`, `batchSize = 25`, `numPartitions = 1`, `partitionKey = EventUuid`, no `<user>` element (runs as Automated Process). Error-log, integration-log and BatchApexErrorEvent triggers use platform defaults (UNVERIFIED default batch size, up to 2,000 for HighVolume events).

### 6.5 Notification engine

Design principle (header of `PIM_NotificationService`): "the caller picks who, the setting picks how, an Email Template holds the words." No wording lives in code; Penumbra edits settings and templates in Setup without a deploy.

#### 6.5.1 Pipeline

```
Caller (Apex or Flow)                         PIM_NotificationService.send(List<Request>)
  Request{settingKey, recordId,                 -> builds PIM_Notification__e per request
          recipientId / recipientIds,           (skips if no recipients / no recordId / blank key)
          attachmentIds}                        -> EventBus.publish  (PublishAfterCommit)
                                                   (publish failure -> PIM_AppLogger BusinessValidation "Not published: ...")
                     | after caller commits
                     v
PIM_NotificationEventTrigger (after insert, runs as Automated Process,
  PlatformEventSubscriberConfig batchSize 25, 1 partition)
                     v
PIM_NotificationService.deliver(events)
  1. setting = PIM_Notification_Setting__mdt.getAll().get(PIM_Setting_Key__c)
     missing or PIM_Active__c = false -> nothing sent, nothing logged
  2. recipients = PIM_Recipient_Ids__c filtered to active Users
  3. SOQL guard: if remaining queries < 5 + recipients -> log "Not sent: too many notifications in one delivery. Lower the PIM_NotificationEventTriggerConfig batch size."
  4. PIM_Send_In_App__c -> render In-App Template once (as first recipient, whatId = record)
        title = subject (max 250), body = plain text or stripped HTML (max 750)
        -> PIM_CustomNotificationSender.send(recipients, recordId, title, body, PIM_Notification_Type__c)
           (blank type -> Label.PIM_BackOffice_NotificationType = 'PIM_BackOffice_Notifications')
  5. PIM_Send_Email__c -> render Email Template per recipient (renderStoredEmailTemplate(templateId, userId, recordId))
        -> SingleEmailMessage: targetObjectId = user, saveAsActivity = false,
           entity attachments = PIM_Attachment_Ids__c (ContentVersion ids),
           OrgWideEmailAddressId = PIM_From_Address__c IF an OrgWideEmailAddress with that Address exists
           AND IsVerified = TRUE AND IsAllowAllProfiles = TRUE; else default sender (silent fallback)
        missing template -> log "Email template not found: <name>"
  6. Messaging.sendEmail(mails, false); per-message failures logged; EmailException (deliverability off) logged
```

Invocable for flows: label **"PIM Send Notification"** (category `PIM`), variables `settingKey` (required, "The PIM_Notification_Setting__mdt record, e.g. N_ESS_05"), `recordId` (required), `recipientId`, `recipientIds`, `attachmentIds`. "Never throws: failures go to PIM_AppLogger." Class is `without sharing` ("the render must read the related record, and Automated Process owns nothing").

`PIM_Notification__e` (HighVolume, **PublishAfterCommit**): `PIM_Setting_Key__c` Text(80), `PIM_Record_Id__c` Text(18), `PIM_Recipient_Ids__c` LongText(131072, comma-separated User ids), `PIM_Attachment_Ids__c` LongText(32768, comma-separated ContentVersion ids).

`PIM_CustomNotificationSender.send(Set<String> recipientIds, Id targetId, String title, String body[, String typeName])` — looks up `CustomNotificationType` by `DeveloperName` (cached), sends `Messaging.CustomNotification`; exceptions logged.

`PIM_SendTemplateEmail` — invocable **"PIM Send Template Email to User"** (category `PIM`; inputs `templateName`, `recipientId`, `relatedRecordId`, all required). Spec 15 §10.1: exists "because the flow Send Email action takes a Contact or Lead, never a User, when it uses a template." No flow in this package calls it any more (grep of `flows/` finds no `PIM_SendTemplateEmail` action; the reminder flow now uses `PIM_NotificationService`). Keep it for compatibility; it does not use an org-wide address.

#### 6.5.2 `PIM_Notification_Setting__mdt` (definition ships; **no records ship**)

There is no `customMetadata/` folder in `force-app` (nor in `retrieve-16-10/` or `team-metadata-out/`). **Every setting record must be created by hand in each org** (or added to the package). A missing record = silently nothing sent.

| Field | Type | Default | Description (verbatim where present) |
|---|---|---|---|
| `PIM_Active__c` | Checkbox | false | off or missing = sends nothing |
| `PIM_Send_In_App__c` | Checkbox | false | "Send a Salesforce notification (phone and desktop bell). Its wording is the In-App Template." |
| `PIM_Send_Email__c` | Checkbox | false | "Send an email. Its wording is the Email Template." |
| `PIM_In_App_Template__c` | Text(80) | | Email Template **DeveloperName** whose subject = bell title, body = bell text |
| `PIM_Email_Template__c` | Text(80) | | Email Template **DeveloperName** for the email |
| `PIM_From_Address__c` | Text(255) | | Org-wide email address (string match on `OrgWideEmailAddress.Address`, case-insensitive) |
| `PIM_Notification_Type__c` | Text(80) | | "The Custom Notification Type API name the bell goes out on. Blank = PIM_BackOffice_Notifications (the PIM_BackOffice_NotificationType label). The audit rows name PIM_Audit_Notifications." |
| `PIM_Remind_After_Hours__c` | Number(4,0) | | "How old the item must be before it is reminded. How often reminders go is the sending flow's schedule." (read by flow `PIM_ESS_Approval_Reminder` only) |

All fields `SubscriberControlled` (editable in Setup).

#### 6.5.3 Every setting key referenced

Recipient rules: "FSO team" = `PIM_BackOfficeUserSelector.forTeam(Visit.FSO_Team__c)` → active direct-user members of public group `PIM_FSO_<team>` (`PIM_FSO_East` / `PIM_FSO_Central` / `PIM_FSO_West`) who are also back office; if no team or empty group → **all back office**. "All back office" = `PIM_BackOfficeUserSelector.backOffice()` → active users assigned the custom permission `PIM_Back_Office_ESS_Create` via any permission set (or PSG) **except** `PIM_Build_Access`.

Template column: **inferred from each template's own `<description>`** (no setting records exist to prove the mapping); "?" = UNVERIFIED.

| Key | Raised by | Trigger condition | Record | Recipients | Channels (from code/runbook) | In-app template | Email template | From address (runbook) |
|---|---|---|---|---|---|---|---|---|
| `N_ESS_01` | `PIM_BackOfficeNotificationService.notifySubmitted` (called by `PIM_ESSSubmitHandler` after it stamps `FSO_Team__c`) | ESS submitted (async, `ESS_Submitted__e`) | Visit | FSO team | in-app (row 8) | `PIM_ESS_Submitted_Back_Office` | — | — |
| `N_ESS_02` | `PIM_BackOfficeNotificationService.notifyEssSubmit` from `PIM_VisitTriggerHandler.handleAfterUpdate` (no switch) | `Visit.ESS_Status__c` changes to `'Submitted'` | Visit | Visit owner (rep) | in-app (row 1) | `PIM_ESS_Submitted_Rep` | — | — |
| `N_ESS_02b` | `notifySubmitted` | ESS submitted | Visit | distinct `OrderItem.LineItem_Owner__c` on the ESS's Orders, minus the Visit owner ("each co-owner whose travel stock is on a line") | in-app + email (row 1) | ? (UNVERIFIED; likely `PIM_ESS_Submitted_Rep`) | ? (UNVERIFIED; no dedicated template ships) | `order@penumbrainc.com` (Prod only, H10) |
| `N_ESS_03` | `notifyFilesLinked` (ContentDocumentLink after insert) | non-PDF file linked to a Visit whose `ESS_Status__c` is not open (`null`/`New`/`Incomplete`) | Visit | claim owners `Visit.CFSO__c` (Billing) and `Visit.FSO_Review_Owner__c` (Non-Billing) not already in the FSO team | in-app (row 9) | `PIM_ESS_File_Added` | — | — |
| `N_ESS_03b` | `notifyFilesLinked` | same | Visit | FSO team | in-app + email (rows 7, 9) | `PIM_ESS_File_Added` | ? (UNVERIFIED; probably `PIM_ESS_File_Added`) | `order@penumbrainc.com` (H10) |
| `N_ESS_04` | `notifyFilesLinked` | same | Visit | Visit owner (rep) | in-app (row 7) | `PIM_ESS_File_Added` | — | — |
| `N_ESS_05` | flow `PIM_ESS_Hold_Inventory_Notice` (record-triggered after save, Visit update, `Has_Inventory_Discrepancy__c = true`, only when changed) | inventory discrepancy hold | Visit | `$Record.OwnerId` | in-app only ("No email") | `PIM_ESS_Hold_Inventory` | — | — |
| `N_ESS_06a` | flow `PIM_ESS_Hold_New_Customer_Notice` (Visit update, `ESS_Status__c = 'Submitted'` AND `Has_New_Hospital__c = true`, only when changed) | new customer hold | Visit | `$Record.OwnerId` | in-app only ("No email") | `PIM_ESS_Hold_New_Customer` | — | — |
| `N_ESS_09` | flow `PIM_ESS_PO_Processed_Notice` (Visit update, `ESS_Status__c = 'PO Processed'`, only when changed) | PO processed | Visit | `$Record.OwnerId` | in-app (+ email per runbook H10) | `PIM_ESS_PO_Processed` | ? (UNVERIFIED; probably `PIM_ESS_PO_Processed`) | `order@penumbrainc.com` (H10) |
| `N_ESS_20` | `notifyFilesLinked` | the submit PDF: `ContentVersion.Title == 'ESS # ' + Visit.Name + '_v1'` (filed by `PIM_ESS_ReportController` PdfJob). `_v2`+ sends nothing; any title starting `'ESS # '` is never a "file added" | Visit | Visit owner (rep) | email with the PDF attached (row 1) | — | `PIM_ESS_Submitted_PDF` | `order@penumbrainc.com` (H10) |
| `N_APR_01a` | `PIM_ESSApprovalRequest` (flow `PIM_ESS_Approval_Request_on_Submit`) | approval record created | `PIM_ESS_Replenishment_Approval__c` | the resolved approver (`PIM_Area_Director__c`); if none → all back office | in-app ("the bell to the approver beside the approval flow's own email") | `PIM_ESS_Approval_Needed` | — (the approval email is sent by the approval flow itself, not this setting) | — |
| `N_APR_02` | scheduled flow `PIM_ESS_Approval_Reminder` (`<frequency>Daily</frequency>`, `<startDate>2026-10-01</startDate>`, `<startTime>15:00:00.000Z</startTime>` — time-zone interpretation UNVERIFIED; on `PIM_ESS_Replenishment_Approval__c` with `PIM_Status__c = 'Pending'`) | each `ApprovalWorkItem` with `Status = 'Assigned'`, `CreatedDate <= NOW() - PIM_Remind_After_Hours__c/24`, assignee id starts `'005'` (queue items not reminded). Flow also reads the setting itself (`Get_Setting` by DeveloperName, checks Active) | approval | `AssignedToId` | email + in-app ("setting N_APR_02 picks the channels (email + bell)") | `PIM_ESS_Approval_Reminder_Bell` | `PIM_ESS_Approval_Reminder` | `order@penumbrainc.com` (H10) |

Keys referenced ONLY in the runbook (no code/flow in this package uses them — the expiry and audit builds are not in this package):

| Key | Runbook | Purpose (runbook wording) |
|---|---|---|
| `N_EXP_01`, `N_EXP_02` | I2 | expiry emails to the Location owner (flow `PIM Expiry Notice`, not in package) |
| `N_EXP_03`, `N_EXP_04`, `N_EXP_05` | I2 | RM, Area Director and VP, travel stock (flow `PIM Expired Stock Escalation`, not in package) |
| `N_EXP_03_CON`, `N_EXP_04_CON`, `N_EXP_05_CON` | I2 | same, consignment |
| `N_AUD_06` | H10 | audit report email (audit build, not in package) |

Runbook I1 adds: expiry settings send "only when its newest notice is at least 336 hours old" (the expiry flows' logic — not verifiable here).

**Proposed starter records** (UNVERIFIED values; derive from the table above; From Address blank in sandboxes):

| DeveloperName | Active | Send In-App | Send Email | In-App Template | Email Template | Remind After Hours |
|---|---|---|---|---|---|---|
| N_ESS_01 | ✔ | ✔ | | PIM_ESS_Submitted_Back_Office | | |
| N_ESS_02 | ✔ | ✔ | | PIM_ESS_Submitted_Rep | | |
| N_ESS_02b | ✔ | ✔ | ✔ | PIM_ESS_Submitted_Rep (?) | (?) | |
| N_ESS_03 | ✔ | ✔ | | PIM_ESS_File_Added | | |
| N_ESS_03b | ✔ | ✔ | ✔ | PIM_ESS_File_Added | PIM_ESS_File_Added (?) | |
| N_ESS_04 | ✔ | ✔ | | PIM_ESS_File_Added | | |
| N_ESS_05 | ✔ | ✔ | | PIM_ESS_Hold_Inventory | | |
| N_ESS_06a | ✔ | ✔ | | PIM_ESS_Hold_New_Customer | | |
| N_ESS_09 | ✔ | ✔ | ✔ (per H10) | PIM_ESS_PO_Processed | PIM_ESS_PO_Processed (?) | |
| N_ESS_20 | ✔ | | ✔ | | PIM_ESS_Submitted_PDF | |
| N_APR_01a | ✔ | ✔ | | PIM_ESS_Approval_Needed | | |
| N_APR_02 | ✔ | ✔ | ✔ | PIM_ESS_Approval_Reminder_Bell | PIM_ESS_Approval_Reminder | (UNVERIFIED, e.g. 24) |

#### 6.5.4 Email templates (`email/unfiled$public/`, all `type=custom`, `uiType=SFX` (Lightning), UTF-8, available)

| DeveloperName | Name | Related entity | Subject (verbatim) | Setting (per description) |
|---|---|---|---|---|
| `PIM_ESS_Approval_Needed` | PIM ESS Approval Needed - Bell | `PIM_ESS_Replenishment_Approval__c` | `Approval needed` | N-APR-01a bell (row 10) |
| `PIM_ESS_Approval_Reminder` | PIM ESS Approval Reminder | `PIM_ESS_Replenishment_Approval__c` | `REMINDER - APPROVAL NEEDED: {{{PIM_ESS_Replenishment_Approval__c.PIM_ESS_Owner_Name__c}}} Replenishments for ESS {{{PIM_ESS_Replenishment_Approval__c.PIM_ESS_Number__c}}}` | N-APR-02 email (row 11). "No reply-to-approve line: replying only works on the approval flow's own email" |
| `PIM_ESS_Approval_Reminder_Bell` | PIM ESS Approval Reminder - Bell | `PIM_ESS_Replenishment_Approval__c` | `Reminder - approval needed` | N-APR-02 bell |
| `PIM_ESS_File_Added` | PIM ESS File Added | `Visit` | `File attached` | N-ESS-03, 03b, 04 (rows 7, 9) |
| `PIM_ESS_Hold_Inventory` | PIM ESS On Hold - Inventory Discrepancy | `Visit` | `ESS on hold` | N-ESS-05 (row 4), no email |
| `PIM_ESS_Hold_New_Customer` | PIM ESS On Hold - New Customer | `Visit` | `ESS on hold` | N-ESS-06a (row 5), no email |
| `PIM_ESS_PO_Processed` | PIM ESS PO Processed | `Visit` | `ESS processed` | N-ESS-09 (row 6) |
| `PIM_ESS_Submitted_Back_Office` | PIM ESS Submitted - Back Office | `Visit` | `ESS submitted` | N-ESS-01 (row 8) |
| `PIM_ESS_Submitted_PDF` | PIM ESS Submitted - PDF Email | `Visit` | `ESS {{{Visit.Name}}} for {{{Visit.Visit_Date__c}}} at {{{Visit.PIM_Hospital__c}}} has been submitted` | N-ESS-20 (row 1), PDF attached |
| `PIM_ESS_Submitted_Rep` | PIM ESS Submitted - Rep | `Visit` | `ESS submitted` | N-ESS-02 (row 1) |

Gotcha (code comment): "A Lightning template renders an empty plain-text body (measured 1-Oct), so take the HTML's words." — the bell body is the HTML stripped of tags.

#### 6.5.5 Custom notification type

`notificationtypes/PIM_BackOffice_Notifications.notiftype-meta.xml`: `customNotifTypeName = PIM_BackOffice_Notifications`, desktop = true, mobile = true, slack = false. Custom label `PIM_BackOffice_NotificationType` (protected, category PIM) = `PIM_BackOffice_Notifications`. Audit rows would name `PIM_Audit_Notifications` (not in this package).

#### 6.5.6 Configuration a deploy does not carry

1. **Create all `PIM_Notification_Setting__mdt` records** (6.5.3). None ship.
2. **Org-wide email address** (runbook H10/I2): `order@penumbrainc.com` for ESS; must be **verified** and **Allow All Profiles** ticked (the sender is Automated Process; a profile-restricted address fails with "Not profiled to access this Org-wide Email Address" — in practice the code filters it out and falls back to the default sender). Set `PIM_From_Address__c` only in production on N_ESS_20, N_ESS_02b, N_ESS_03b, N_ESS_09, N_APR_02 (blank in sandboxes).
3. **Process Automation Settings** → Automated Process User Email Address must be a verified org-wide address (runbook H6) — it is the default sender for these emails.
4. **Deliverability** = All Email in test orgs while testing (H8); with it off `Messaging.sendEmail` throws and the batch is logged.
5. **Public groups `PIM_FSO_East`, `PIM_FSO_Central`, `PIM_FSO_West`** — NOT in this package; create them (DeveloperName exactly `PIM_FSO_<FSO_Team__c value>`, direct user members only, members must hold `PIM_Back_Office_ESS_Create`). Empty group → alert goes to all back office (H11).
6. Back-office users need the custom permission `PIM_Back_Office_ESS_Create` through a permission set other than `PIM_Build_Access` — in this package only `PIM_Back_Office_ESS` (and `PIM_Build_Access`, which is excluded) grant it.
7. Activate the notice flows (`PIM_ESS_Hold_Inventory_Notice`, `PIM_ESS_Hold_New_Customer_Notice`, `PIM_ESS_PO_Processed_Notice` are `Active` in source; `PIM_ESS_Approval_Reminder` is a scheduled flow, `Active`) — confirm after deploy.

### 6.6 Integration contract (Boomi / SAP)

Pattern: **Salesforce never calls out.** Salesforce writes a `PIM_Integration_Log__c` "queue row" at `Status__c = 'In Queue'`; Boomi (external) polls, claims, sends to SAP, and writes the answer back on the same row and on business records. Everything marked **[EXTERNAL]** below is Boomi-side behaviour that cannot be verified from this repository.

#### 6.6.1 Connection: Boomi External Client App (ships in package)

| File | Key settings |
|---|---|
| `externalClientApps/Boomi.eca-meta.xml` | label `Boomi`, `distributionState = Local`, `orgScopedExternalApp = 00DWF00000FZ1ZW:Boomi` (**org-specific id**), contact email (a Penumbra address) |
| `extlClntAppOauthSettings/Boomi_oauth.ecaOauth-meta.xml` | scopes `Api, Full, SFApiPlatform`; `oauthLink = 00DWF00000FZ1ZW:888WF000000MT4z` (**org-specific**) |
| `extlClntAppGlobalOauthSets/Boomi_glbloauth.ecaGlblOauth-meta.xml` | **Client Credentials flow enabled**; callback `https://test.salesforce.com`; PKCE required; refresh-token rotation on; consumer secret optional; contains a **consumerKey** value (do not copy between orgs; a new key/secret is generated per org) |
| `extlClntAppOauthPolicies/Boomi_oauthPlcy.ecaOauthPlcy-meta.xml` | `clientCredentialsFlowUser = api.devsandbox@penumbrainc.com.prism` (**sandbox-specific username — must be changed per org**), IP relaxation `Bypass`, permitted users `AllSelfAuthorized`, refresh token 30 Days inactivity, session level STANDARD, start URL `https://test.salesforce.com` (use `https://login.salesforce.com` in production) |
| `extlClntAppOauthSecuritySettings/Boomi_oauthSecurity` | empty body |
| `extlClntAppPolicies/Boomi_plcy.ecaPlcy-meta.xml` | enabled, OAuth plugin enabled, start page OAuth |

**Integration user permissions** — `permissionsets/PIM_API_Integration_Permissions` (label "PIM API Integration Permissions"): effectively an admin clone. User permissions include `ApiEnabled`, `ModifyAllData`, `ViewAllData`, `ModifyMetadata`, `UseAnyApiAuth`, `TransferAnyEntity`, `ViewSetup`, `ViewSetupAuditTrail`, etc.; 671 `objectPermissions` (CRUD + View/Modify All on almost every object incl. `PIM_Integration_Log__c`, `Visit`, `Order`, `ProductRequest`, `Location`, `ProductItem`, `SerializedProduct`, `Non_Serialized_Product__c`, `Scan_Line__c`, `Address`, `Shipment`, `ProductTransfer`, `PIM_Log_Entry__c`, **and legacy `Inventory_Movement__c`**); 306 field permissions; app visibility `Field_Inventory_Management`, `standard__MedicalDevices`. Because it holds Modify All Data, the integration user is exempt from the submitted-ESS lock (`PIM_ESSLock.exempt()`), and its writes bypass Private OWD. Recreation: in a different org, trim this permset to the objects that exist (many referenced objects — e.g. `Inventory_Movement__c`, `Account_Teams_Staging__c`, `Archive_Lead__c`, `AuditLog__c`, `Audit_Discrepancy__c`, `Audit_Submitted__e` — are NOT in this package and will fail the deploy if absent).

#### 6.6.2 `PIM_Integration_Log__c` status lifecycle (picklist is **restricted**)

API values verbatim: `In Queue`, `Pulled from SF`, `Success`, `Failed`, `In Progress`.

| Status | Set by | Meaning (from `PIM_ESSActivityController.row` + Boomi audit spec) |
|---|---|---|
| `In Queue` | **Salesforce** (Apex at create); also back office by hand to **retry** ("A retry is back office setting the same row back to In Queue (Ram, 29-Sep)") | Panel shows "Queued" |
| `Pulled from SF` | **[EXTERNAL] Boomi** when it claims the row, before calling SAP | Panel shows "With SAP"; a timeout leaves the row here (no alert) |
| `Success` | **[EXTERNAL] Boomi** + SAP document number in `SAP_Document__c` (+ `Sent_Date__c`) | Panel shows "Complete" |
| `Failed` | **[EXTERNAL] Boomi** + SAP's message in `SAP_Document__c` | Panel shows "Failed" in red with a link to the row (`/lightning/r/PIM_Integration_Log__c/<Id>/view`) |
| `In Progress` | not set by package code | UNVERIFIED usage (panel shows raw value) |

`Failure_Reason__c` is labelled "[DO NOT USE] Failure Reason" and is never read ("flag + link only: the full SAP reply is SAP_Document__c on the log row (Ram, 30-Sep)"). `Retry__c` = "Indicates that the integration log was pushed to SAP as part of a retry process" — not set by package code ([EXTERNAL]/UNVERIFIED who sets it). `Sent_Date__c` = "When the message was collected for sending" — written by Boomi ([EXTERNAL]; the audit spec notes live Boomi had set it on 0 of 129 rows on 11-Nov).

Newest row wins: the activity panel picks the newest row per `Object_Record_Id__c + '|' + Business_Process_Name__c` (`ORDER BY CreatedDate DESC, Id DESC`). `Key__c` (formula `Object_Record_Id__c + TEXT(Business_Process_Name__c)`) is **not unique** ("16 §4.10: Key__c is not unique") — every writer checks for an existing row first.

#### 6.6.3 Business processes (`Business_Process_Name__c`, restricted picklist; API value → label)

| API value | Label | Written by (package) | `Object__c` / `Object_Record_Id__c` | `Data_Operation__c` | `Linked_Reference__c` | What Boomi does [EXTERNAL] |
|---|---|---|---|---|---|---|
| `Billing` | ESS - Billing | `PIM_ESSSubmitHandler` step 2 (async after `ESS_Submitted__e`), via `visitRow(v, 'Billing')`; or back office **Release Billing** (`PIM_ESSReleaseController.releaseBilling`) | `'Visit'` / Visit Id | `'Insert'` | `Visit.SAP_Reference_Number__c` | "A log row Boomi reads through the Visit, then its Order and lines (16 D29)" → SAP billing doc. Later writes `Order.Invoice_Number__c` ("SAP invoice number, written back once the billing document is invoiced. Its arrival is what closes the electronic sticker sheet.") |
| `Replenishment` | ESS - Replenishment | `PIM_ESSReplenishmentService.raiseRequests` (3 callers: submit handler step 3, Release Replenishment / Inventory fixed — release, approval post-decision step) — one row per `ProductRequest` | `'ProductRequest'` / ProductRequest Id | `'Insert'` | `Order.Visit__r.SAP_Reference_Number__c` ("The one reference SAP gets for this ESS (16 D29), shared by all its requests") | "Boomi turns each row into a ZTB." Writes `ProductRequest.ZTB_Order_Number__c` ("Written by Boomi only"), `ProductRequestLineItem.SAP_Item_Number__c` ("Written by Boomi only"); creates `Shipment` (`SAP_Delivery_Number__c`, `SAP_Handling_Unit__c`, `Product_Request__c`, `Provider`) and `ProductTransfer` rows when SAP ships ("This build does not create, infer, or backfill Shipment or ProductTransfer rows") |
| `Split` | ESS - Split | `PIM_ESS_SplitController` (line ~549) on the split child Visit after billing went, via `visitRow(created, 'Split')` | `'Visit'` / child Visit Id | `'Insert'` | child `SAP_Reference_Number__c` | SAP bills it from the split ([EXTERNAL]) |
| `ESSDemo` | ESS - Demo | `PIM_ESSSubmitHandler` step 4 / release tail — one per Visit with a line reason `'Demo In Field (Non-sterile use)'` | `'Visit'` / Visit Id | `'Insert'` | `SAP_Reference_Number__c` | MIGO in SAP ("those lines need a MIGO in SAP (16 D30)") |
| `InventoryExpirationDisposition` | Inventory - Expiration Disposition | `PIM_EssMyInventoryController.submitDispositions` (My Inventory expiry disposition) | `'Visit'` / disposition Visit Id | `'Insert'` | not set | Goods movement; writes `Visit.Disposition_Status__c = 'Closed'` once SAP accepts ("Open from submit until Boomi confirms SAP accepted the goods movement"); `Scan_Line__c.Sync_Status__c` set by SF to `'Pending'` (to SAP) or `'Not Applicable'`; values `Sent` / `Success` / `Error` presumably by Boomi (UNVERIFIED) |
| `NewRepAddress` | New Rep Address | **no writer in this package** (UNVERIFIED — new-address flow/legacy) | — | — | — | Vets address; writes `Address.SAP_Business_Partner__c` ("Written by the integration once the address is vetted; not editable in Salesforce") |
| `AuditLotMovement`, `AuditExchange`, `AuditAdjustment` | Audit - Lot Movement / Exchange / Adjustment | **audit build, not in this package** | — | — | — | see `INTERNAL_Penumbra_FIM_Boomi_Audit_Spec.md` (audit also uses an `AuditERPPull` process not in this picklist) |

Existence checks (Salesforce side): `PIM_ESSSubmitHandler.sent(visitIds)` returns keys `BPM + VisitId` for any `Billing`/`ESSDemo`/`Split` row with `Object__c = 'Visit'`; Release Billing refuses when a `Billing` row exists ("Billing was already sent to SAP.") or a `Split` row exists ("This ESS was split after billing went; SAP bills it from the split."). Billing is held while `Has_Inventory_Discrepancy__c`, `Has_New_Hospital__c` or `Has_Complaint_Pending__c` is true. Nothing goes to SAP after `ESS_Status__c = 'Discard'`.

`PIM_IntegrationLogger` / `PIM_Integration_Log_Event__e` (publish-after-commit, de-duplicates `In Queue` rows per record + process) is the generic API, but **no package code currently calls `PIM_IntegrationLogger.build/publish`** — all ESS writers insert `PIM_Integration_Log__c` directly. Note the field description of `Linked_Reference__c` says "Order.OrderNumber for Replenishment and Billing", but the code stamps `Visit.SAP_Reference_Number__c` (code is truth).

#### 6.6.4 Key Salesforce fields in the contract

| Object.Field | Type | Written by | Notes |
|---|---|---|---|
| `Visit.SAP_Reference_Number__c` | Formula Text | formula | `IF(VisitType.Name = 'Electronic Sticker Sheet', 'Pen_ESS-'+Name, 'Pen_Audit-'+Name)` — "so that SAP can uniquely identify visits ... (ESS vs Audit)". Not an external id / not unique. |
| `ProductRequest.ESS_Visit__c` | Text | Salesforce | "The SAP reference of the ESS this request came from ... Boomi sends it so SAP can group every replenishment order of one ESS." |
| `ProductRequest.SAP_Ship_To_Number__c` | Text | Salesforce (from `Address.SAP_Business_Partner__c`) | line skipped (`NO_BP`) if blank: "Boomi sends it to SAP as the ship-to; never a blank" |
| `ProductRequest.ZTB_Order_Number__c` | Text | **[EXTERNAL] Boomi only** | SAP ZTB number |
| `ProductRequestLineItem.SAP_Item_Number__c` | Text | **[EXTERNAL] Boomi only** | 10, 20, 30… |
| `ProductRequestLineItem.Status` | std | Salesforce `'Requested'` at create | later values UNVERIFIED |
| `Shipment.*`, `ProductTransfer.*` | | **[EXTERNAL] Boomi creates; owns** | Boomi's integration user owns every Shipment/ProductTransfer (OWD Private) |
| `Order.Invoice_Number__c` | Text | **[EXTERNAL]** | closes the ESS (who sets `ESS_Status__c = 'ESS Closed'` is not in package code — UNVERIFIED, assumed Boomi/back office) |
| `Address.SAP_Business_Partner__c` | Text | **[EXTERNAL]** | not editable in SF |
| `Visit.Disposition_Status__c` | Picklist `Open`; `Closed` | SF sets `Open`; **[EXTERNAL]** Boomi sets `Closed` | |
| `Scan_Line__c.Sync_Status__c` | Picklist `Not Applicable`; `Pending`; `Sent`; `Success`; `Error` ("Where this line is in the SAP handoff.") | SF sets `Pending`/`Not Applicable` | others UNVERIFIED/[EXTERNAL] |
| `OrderItem.PIM_Approval_Status__c` | Picklist `Not Required`; `Pending`; `Approved`; `Rejected` | Salesforce | "The replenishment push selects a line only if Needs_Approval__c is false or this is Approved." |

#### 6.6.5 `Visit.ESS_Status__c` values (verbatim API values)

Active: `New`, `Incomplete`, `Submitted`, `PO Pending`, `PO Discrepancy`, `PO Processed`, `ESS Closed`, `Discard`. Inactive (still in picklist): `Inventory Discrepancy`, `Need Rep Response`, `Pending Approval`, `Pending Complaint Submission`, `Pending Customer Setup`.

| Group (from `PIM_ESS_SplitController`) | Values |
|---|---|
| Draft (`DRAFT_STATUSES`) | `New`, `Incomplete` (blank counts too) |
| Splittable (`SPLITTABLE_STATUSES`) | `Submitted`, `Pending Complaint Submission`, `Inventory Discrepancy`, `Pending Approval`, `Need Rep Response`, `PO Pending`, `PO Discrepancy` |
| Invoiced/closed (`INVOICED_STATUSES`) | `PO Processed`, `ESS Closed`, `Discard` |
| Lock open (`PIM_ESSLock.OPEN`) | `null`, `New`, `Incomplete` — everything else is locked for reps |

Who moves it: rep/app → `Submitted`; `Discard` via screen flow `PIM_ESS_Discard` (its description: "The only way the status is changed by hand; the field is read-only on every Visit page."). `PO Pending` / `PO Discrepancy` / `PO Processed` / `ESS Closed` are **not written by any package code**. Searched `classes/` (`ESS_Status__c =` assignments: only `New`/`Incomplete`/`Submitted`/`Discard`), `flows/`, `lwc/`, `aura/`, `quickActions/`, `flexipages/` and `Specs/*.md`: no writer of these four values is found. Source comments conflict: `PIM_ESSLock` says "split, release and the hand-set PO statuses are all back office's", while `PIM_ESS_Discard` says Discard is "The only way the status is changed by hand; the field is read-only on every Visit page". The writer of `PO Pending` / `PO Discrepancy` / `PO Processed` / `ESS Closed` is therefore **UNVERIFIED** (candidates: the integration user via Boomi, which holds Modify All Data and passes the lock, or a back-office tool outside this package). Confirm with the Boomi job mapping (`BoomiJobMapping*.xlsx`, `PIM_Boomi_Objects_and_Fields.xlsx` in the project root) before recreating. None of the three release buttons writes `ESS_Status__c`. Notification `N_ESS_09` fires when it becomes `PO Processed`.

#### 6.6.6 Legacy `Inventory_Movement__c` (NOT in package)

- `PIM_ESSSubmitHandler` step 0: "drop ids that are not Visits (the event also carries legacy Inventory_Movement__c ids)" — the legacy pipeline also publishes `ESS_Submitted__e` with `ESS_Id__c` = an `Inventory_Movement__c` id; the new handler ignores any id that is not a Visit.
- `PIM_API_Integration_Permissions` grants CRUD/View All/Modify All on `Inventory_Movement__c` (6 references).
- No other package metadata references it. In an org without the legacy object, remove those permset entries before deploying.
- Runbook F2: "The dual-pipeline switches are in place in BOTH the new and the legacy pipelines, so new-state code fires only for pilot users and locations." — owned outside this build; not in package.

`ESS_Submitted__e` (HighVolume, PublishAfterCommit, one field `ESS_Id__c`): the only publisher in package code is `PIM_ESS_ReportController.publishOnSubmit` (`new ESS_Submitted__e(ESS_Id__c = String.valueOf(vId))`, called from `PIM_VisitTriggerHandler.handleAfterUpdate` when `ESS_Status__c` becomes `'Submitted'`). Subscribers: trigger `PIM_ESSSubmittedTrigger` (→ `PIM_ESSSubmitHandler`) and the platform-event-triggered flow `ESS_Summary_PDF_on_Submit` (run as triggering user). `PIM_BackOfficeESSController` / `PIM_BackOfficeEssCreateController` only reference the event name (no publish found). The legacy pipeline publishes it with `Inventory_Movement__c` ids (per the handler comment).

### 6.7 Recreation notes

#### 6.7.1 Configuration NOT carried by a deploy (checklist)

| # | Item | Why it matters | Ref |
|---|---|---|---|
| 1 | Create `Trigger_Configuration__mdt` (type + `Active__c`) if the target org lacks it, and **all PIM switch records Active** (6.3.2) | Fail-closed: missing record = trigger silently off (no lock, no sharing, no owner sync, no recall) | H1, J1, K1 |
| 2 | Create all `PIM_Notification_Setting__mdt` records (6.5.3) | Missing/inactive = no notification, no log | H10, I2 |
| 3 | OWDs Private for Location, ProductItem, SerializedProduct, Visit, Order (standard objects; not in XML) | Engines assume Private; with Public R/W the Manual shares are redundant but harmless | C3 |
| 4 | Org-wide address (`order@penumbrainc.com` for ESS) verified + **Allow All Profiles**; set `PIM_From_Address__c` only in production | Restricted address → silent fallback to default sender | H10 |
| 5 | Process Automation Settings: Automated Process User Email = verified org-wide address; Deliverability "All email" in test orgs | default sender; `EmailException` when off | H6, H8 |
| 6 | Public groups `PIM_FSO_East`, `PIM_FSO_Central`, `PIM_FSO_West` (not in package) with back-office members | else alerts go to all back office | H11 |
| 7 | `PIM_ESS_Approval_Readers` group members; `PIM_ESS_Approval_Fallback` queue members (queue XML references group `PIM_ESS_Approval_Fallback_Test`, **not in package** — create it or edit the queue) | approval visibility / routing | H3, H4 |
| 8 | Schedule `PIM_InventorySharingBatch` nightly (scope 1) — no schedule ships | heals async skips, segment/rep-id changes | — |
| 9 | Account Team membership loaded for every rep (gated accounts) and `User.Segment__c`, `User.Penumbra_Sales_Rep_ID__c`, `Location.Penumbra_Account_Number__c`, `Account.Primary_Neuro_TM__c` / `Primary_Vasc_TM__c` populated | the whole access model keys off these | C2 |
| 10 | WorkType named `Label.ESS_Travel_Stock_Case` exists (ESS Visit type) | ESS sharing only applies to that VisitType | — |
| 11 | Boomi ECA: regenerate consumer key/secret, set Client Credentials run-as user (currently `api.devsandbox@penumbrainc.com.prism`), set start URL/callback for production, assign `PIM_API_Integration_Permissions` to that user; book Boomi change lead time | org-specific ids in `orgScopedExternalApp` / `oauthLink` | F1, F3 |
| 12 | Confirm flows active after deploy: `PIM_ESS_Hold_Inventory_Notice`, `PIM_ESS_Hold_New_Customer_Notice`, `PIM_ESS_PO_Processed_Notice`, `PIM_ESS_Approval_Reminder` (scheduled Daily, `startTime` `15:00:00.000Z`) | | H2 |
| 13 | Custom notification type `PIM_BackOffice_Notifications` deploys; any other type named in a setting (e.g. `PIM_Audit_Notifications`) must exist | `CustomNotificationType` query throws → logged, no bell | — |
| 14 | Users firing switched triggers need read on `Trigger_Configuration__mdt` (granted by `PIM_Base_Access`) | otherwise saves fail | — |

#### 6.7.2 Gotchas

1. **Package compile gap:** `PIM_VisitTriggerHandler` calls `PIM_AuditSubmitService.onBeforeUpdate/onAfterUpdate`, but **`PIM_AuditSubmitService` is not in this package** (only file referencing it is the handler). Deploying this package alone into a clean org will fail to compile unless the audit build is deployed too, or the two `PIM_AuditSubmit` blocks are removed.
2. **Sharing rule files for absent objects:** empty `sharingRules` for `PIM_Audit_Reason_Code__c`, `PIM_ERP_Transaction__c`, `PIM_Location_Quarter_Metric__c`, `PIM_Recon_Doc_Type__c`, `PIM_Swap_Rule__c` — these objects are not in `objects/`; drop the files or deploy the audit build first.
3. **Manual row cause ownership:** both sharing engines treat every `Manual` share on Location/PI/SP/NSP (and Manual Read/Edit on Visit/Order for ESS) as theirs. Hand-made Manual shares on Travel Stock inventory **will be deleted** by the reconcile; ESS legacy Edit/All Manual shares are downgraded to Read.
4. **Owner change wipes Manual shares** (per the code comment "An owner change deletes the Manual read shares on all four objects") — that is why the owner cascade's `finish` calls the unguarded `reconcileAsync` (so a Location owner change heals itself). Paths that change an owner but call **no** reconcile: a direct ProductItem owner edit (`reownChildren` only re-owns SP/NSP) and an SP/NSP re-link (`beforeUpdate` only mirrors the owner). Those wait for the nightly sweep. Also, the cascade is started only when the Location owner change happens in a context where `Database.executeBatch` is allowed (handler comment: "synchronous trigger context only").
5. **`startReconcile` is a no-op in async context** (`System.isBatch() || isFuture() || isQueueable()`): team/Location changes made from batch, future or queueable Apex start no reconcile and wait for the nightly sweep. (Whether a given data-load tool runs triggers in one of those contexts is platform behaviour — UNVERIFIED here.)
6. **Batch scope must stay 1** for `PIM_InventorySharingBatch` (row budget is per Location).
7. **Selector is `without sharing`, owner selector `with sharing`** — by design; do not "fix" either.
8. **Notification From-address fallback is silent**; check `OrgWideEmailAddress.IsAllowAllProfiles`.
9. **Notifications are post-commit**: tests or flows that roll back send nothing; failures never roll back the business transaction.
10. **The submit PDF must be titled exactly `ESS # <Visit.Name>_v1`** to trigger `N_ESS_20`; any title starting `ESS # ` is suppressed as a "file added".
11. **API version 65.0** on the logging framework classes — keep it (restricted-user publish failed on 67.0 in the source sandbox).
12. **`PIM_Log_Entry__c` has no retention job**; plan a purge (HighVolume events can generate many rows during bulk failures).
13. **Integration log picklists are restricted** — new business processes or statuses (e.g. audit `AuditERPPull`, `QA Test` mentioned in the Boomi audit spec) must be added to the picklist first.
14. **Inactive users**: ESS sharing drops them (platform rejects); inventory sharing requires active readers but tolerates an inactive owner; notifications skip inactive recipients.
15. `PIM_SendTemplateEmail` has no remaining flow caller in this package (kept invocable).
16. **Manifest drift:** the release manifest `manifest/ESSPackage.xml` lists only six `PIM_Notification_Setting__mdt` fields (`PIM_Active__c`, `PIM_Email_Template__c`, `PIM_In_App_Template__c`, `PIM_Remind_After_Hours__c`, `PIM_Send_Email__c`, `PIM_Send_In_App__c`) — it omits **`PIM_From_Address__c`** and **`PIM_Notification_Type__c`**, which `PIM_NotificationService` reads. `manifest/package.xml` wildcards only code types (ApexClass, ApexTrigger, LWC, Aura, pages, static resources) and no CustomField. A manifest deploy into a fresh org would fail compile on `PIM_NotificationService`; add both fields to the manifest (or deploy by source path). `ESSPackage.xml` also contains no `Trigger_Configuration__mdt` and no CustomMetadata records.
17. The integration permset is admin-grade (Modify All Data, Modify Metadata) and references ~671 objects; trim for a different org.

#### 6.7.3 Source paths

Under `PenumbraEssPackage/force-app/main/default/`:

- Sharing/ownership: `classes/PIM_InventorySharingRules.cls`, `PIM_InventorySharingService.cls`, `PIM_InventorySharingSelector.cls`, `PIM_InventorySharingBatch.cls`, `PIM_InventoryOwnerService.cls`, `PIM_InventoryOwnerSelector.cls`, `PIM_InventoryOwnerCascadeBatch.cls`, `PIM_EssRecordSharingService.cls`, `PIM_EssRecordSharingQueueable.cls`, handlers `PIM_AccountTeamMemberTriggerHandler.cls`, `PIM_LocationTriggerHandler.cls`, `PIM_ProductItemTriggerHandler.cls`, `PIM_SerializedProductTriggerHandler.cls`, `PIM_NonSerializedProductTriggerHandler.cls`, `PIM_VisitorTriggerHandler.cls`, `PIM_VisitTriggerHandler.cls`, `PIM_ContentDocLinkTriggerHandler.cls`; `sharingRules/*.sharingRules-meta.xml`; `groups/PIM_ESS_Approval_Readers.group-meta.xml`; `queues/PIM_ESS_Approval_Fallback.queue-meta.xml`.
- Switches: `classes/PIM_TriggerSwitch.cls`, `classes/PIM_ESSLock.cls`, `classes/PIM_ESSApprovalRecall.cls`; `permissionsets/PIM_Base_Access.permissionset-meta.xml`.
- Triggers: `triggers/*.trigger` (17).
- Logging: `classes/PIM_AppLogger.cls`, `PIM_AppLogService.cls`, `PIM_AppLogEventTriggerHandler.cls`, `PIM_BatchApexErrorEventTriggerHandler.cls`, `PIM_AsyncApexJobSelector.cls`, `PIM_IntegrationLogger.cls`, `PIM_IntegrationLogService.cls`, `PIM_IntegrationLogSelector.cls`, `PIM_IntegrationLogEventTriggerHandler.cls`; `objects/PIM_Error_Log_Event__e`, `PIM_Log_Entry__c`, `PIM_Integration_Log_Event__e`, `PIM_Integration_Log__c`; `permissionsets/PIM_Log_Edit.permissionset-meta.xml`; `PlatformEventSubscriberConfigs/PIM_NotificationEventTriggerConfig.platformEventSubscriberConfig-meta.xml`.
- Notifications: `classes/PIM_NotificationService.cls`, `PIM_BackOfficeNotificationService.cls`, `PIM_BackOfficeUserSelector.cls`, `PIM_CustomNotificationSender.cls`, `PIM_SendTemplateEmail.cls`, `PIM_ESSApprovalRequest.cls`; `objects/PIM_Notification__e`, `objects/PIM_Notification_Setting__mdt`; `notificationtypes/PIM_BackOffice_Notifications.notiftype-meta.xml`; `email/unfiled$public/*.email(-meta.xml)` (10 templates); `labels/CustomLabels.labels-meta.xml` (`PIM_BackOffice_NotificationType`); flows `PIM_ESS_Hold_Inventory_Notice`, `PIM_ESS_Hold_New_Customer_Notice`, `PIM_ESS_PO_Processed_Notice`, `PIM_ESS_Approval_Reminder`.
- Integration: `externalClientApps/Boomi.eca-meta.xml`, `extlClntAppGlobalOauthSets/`, `extlClntAppOauthPolicies/`, `extlClntAppOauthSecuritySettings/`, `extlClntAppOauthSettings/`, `extlClntAppPolicies/`; `permissionsets/PIM_API_Integration_Permissions.permissionset-meta.xml`; writers `classes/PIM_ESSSubmitHandler.cls`, `PIM_ESSReplenishmentService.cls`, `PIM_ESSReleaseController.cls`, `PIM_ESS_SplitController.cls`, `PIM_EssMyInventoryController.cls`; reader `PIM_ESSActivityController.cls`; `PIM_EssDeliverySelector.cls` (fulfilment model).
- Supplementary docs (project root): `RELEASE_RUNBOOK.md` (C, F, H, I, J, K), `MIGRATION_AUDIT_TARGET_PROFILE.md` §5 (sharing model), `INTERNAL_Penumbra_FIM_Boomi_Audit_Spec.md` (log status contract for audit), `BoomiJobMapping_v4_Corrections_2026-12-01.md`.


---

## Part 7 — Deploy Plan for `Demo`, Post-Deploy Configuration & Smoke Test

> **Nothing in this plan has been run.** Only read-only queries and check-only deploys were run against `Demo` while writing this guide. Steps that change the org are marked **[writes org]**. Never edit the Penumbra folder; work in a copy inside `LifeScience Demo`.

### 7.1 Choose the path

| Path | When | Expected result |
|---|---|---|
| **A — Faithful** | You can log in to the Penumbra build org (dev sandbox) | Everything, including audit and real contract pricing |
| **B — Demo cut** (if there's no Penumbra org access) | Only this source is available | **Expected (not validated):** the **ESS** workflow (rep online/offline, submit pipeline, holds, approvals, release, discard, back office, notifications, sharing) without the audit module, contract pricing or live SAP. Path B has not been deployed or dry-run end to end. Treat the first dry run after Steps 3–5 as the real check |

### 7.2 Steps

**Step 1 — Bring the source into the Demo project (local only).**
Copy `PenumbraEssPackage/force-app/main/default/*` into `LifeScience Demo/force-app/main/default/`. The target project is API 68.0, which is fine; the source is 67.0.

**Step 2 — Path A only: retrieve the missing dependencies from the Penumbra build org.**
Build a `package.xml` from Part 1 §1–§5 (every item marked R) and run `sf project retrieve start -x deps.xml -o <penumbra-org>`. Deploy those items to `Demo` first.

**Step 3 — Path B: create the stubs (metadata files in the Demo project).**
1. `Trigger_Configuration__mdt` with field `Active__c` (Checkbox), plus one `customMetadata/Trigger_Configuration.<Name>.md-meta.xml` record per switch in Part 1 §6b. All Active. (Part 6 §6.3.3 has the proposed definition.)
2. `PIM_Notification_Setting__mdt` records for the 12 keys (Part 6 §6.5.3 gives recipients, channel and template per key). Leave From Address blank in `Demo`.
3. Fields from Part 1 §3 with the types listed. Inferred types are fine for a demo, but `Product2.GTIN__c` and `Product2.PEN_Catalog_Number__c` must hold real values, because scanning matches on them.
4. Picklist values: `Order.Status` += `Cancelled`; `Product2.Family` += `REAL System Kit`; `ProductRequest.ShipmentType` += `F1`; `Address.AddressType` += `New Home`.
5. Roles `CFSO`, `CS_Representative`, `CS_Supervisor`, plus an `Area Director …` role for the approver (approval routing matches the role **name**, see 7.3). Group `PIM_ESS_Approval_Fallback_Test`, or edit the queue to point at a real group. Account record type `Field_Inventory_Customers`.
6. Custom settings `Penumbra_Settings__c` and `PEN_Pricing_Automation_Settings__c`, plus CMDT `FIM_Penumbra_Office_Address__mdt`. Take their fields from the compile errors, or exclude the tests that need them.
7. An empty class `PIM_AuditSubmitService` with the method signatures `PIM_VisitTriggerHandler` calls (Part 1 §6c). **It must not be caught by the audit ignore pattern in Step 5;** see the `!` line there.
8. Pricing: change `PIM_EssPricingService` / `PIM_EssPriceResolver` to resolve prices from `PricebookEntry` only, removing the `PEN_*` and `PIM_OfflineBestPrice*` dependencies. Keep the method signatures the LWCs call (online and offline).
9. A permission set, for example `PIM_ESS_Reps_Demo`, that grants custom permission `PIM_ESS_Reps`. In the source only `PIM_Build_Access` grants it, and Path B excludes that set.

**Step 4 — Fix the package defects (Part 1 §6).**
- `Visit.Split_By__c`: change `relationshipName` to a unique name.
- Briefcase: add `targetEntityField`, and swap the Order record type Id `012WF0000047wdEYAQ` for `Demo`'s `Order.ESS` record type Id (look it up after the first deploy, then redeploy the briefcase).
- `PIM_API_Integration_Permissions`: remove the foreign event/object entries, and add `ViewDataLeakageEvents` + `ViewPlatformEvents` or remove `ModifyAllData`.
- `VisitType.Name` (confirmed broken in `Demo`, Part 1 §0): rewrite the 4 references as described there. **Without this fix no ESS gets an Order.**

**Step 5 — Exclude what Path B doesn't build (`.forceignore` in the Demo project).**
```gitignore
# audit module (server side missing from the package)
**/lwc/pim_aud*
**/aura/PIM_AuditOpenAction
**/classes/PIM_Audit*
!**/classes/PIM_AuditSubmitService.cls
!**/classes/PIM_AuditSubmitService.cls-meta.xml
**/quickActions/Visit.PIM_Audit_Open*
**/quickActions/Visit.start_Audit*
**/flexipages/Visit_Record_Page2*
**/flexipages/Visit_Record_Page3*
# legacy WorkOrder scanning + unused prototype
**/lwc/pim_ScanLineItem
**/lwc/pim_manualLotEntry
**/lwc/pim_BarcodeScanInput
**/lwc/pim_essDemoConversion
**/classes/PIM_ManualLotEntryController*
**/classes/PIM_testPricingViewController*
**/quickActions/Visit.PIM_ESS_Start_Offline*
# Boomi External Client App (no Boomi in the demo)
**/externalClientApps
**/extlClntApp*
# build/test-only permission sets
**/permissionsets/Test_Data_Prism*
**/permissionsets/PIM_Build_Access*
```
Kept components that still name excluded ones need editing as well. A grep of the source found:
- Remove the `PIM_Audit_Open` action from `layouts/Visit-Visit Layout` and `flexipages/Visit_Record_Page6`.
- Remove the audit class and object entries (`PIM_Audit*`, `PIM_ManualLotEntryController`, `PIM_testPricingViewController`, `PIM_AuditReportPdf`) from `PIM_Base_Access`, `PIM_Order_LineDelete`, `PIM_Recon_Read/Edit/LineDelete` and `PIM_API_Integration_Permissions`.
- Remove `PIM_Audit_Recon_Config` from groups `PIM_ReconAdmin` and `PIM_ITAdminBSA`.
- Use `Visit_Record_Page` or `Visit_Record_Page6` as the ESS Visit page.
- The `PIM_Audit_WT_*` label imports in `pim_essHubOffline` and the `PIM_Build_Access` string in `PIM_BackOfficeUserSelector` are harmless.

**Step 6 — Validate, then deploy. [writes org]**
```bash
sf project deploy start --dry-run --source-dir force-app --target-org Demo --test-level NoTestRun --wait 60   # repeat until 0 errors
sf project deploy start          --source-dir force-app --target-org Demo --test-level NoTestRun --wait 60
```
Deploy layouts and apps one at a time afterwards (runbook 3.5: a deploy *replaces* the target's layout). `Demo` isn't production, so `NoTestRun` is allowed.

**Step 7 — Post-deploy configuration. [writes org]** (none of it is carried by the deploy)

| # | Action | Detail |
|---|---|---|
| 1 | WorkType `Electronic Sticker Sheet` | Must match `Label.ESS_Travel_Stock_Case` exactly |
| 2 | Activate flows | All 14 (Part 3 §8 lists them); the 5 approval flows are critical (runbook H2) |
| 3 | Trigger switch records | `SELECT DeveloperName, Active__c FROM Trigger_Configuration__mdt` must show every switch Active |
| 4 | Briefcase | Exactly one ESS briefcase active for ESS users; unassign/deactivate `Cycle_Count`, `RSD_Region_Inventory`, `Territory_Inventory`, `ERPO` for them |
| 5 | Queue/group members | `PIM_ESS_Approval_Fallback` → back-office **users or groups (not roles)**; `PIM_ESS_Approval_Readers` → AD/SVP roles (roles, not roles+subordinates), back office, Canada RM; `PIM_FSO_*` → that team's back-office users |
| 6 | Process Automation Settings | Automated Process user email = a verified org-wide address; email approval response ON |
| 7 | Schedule batch | `System.schedule(...)` for `PIM_InventorySharingBatch` (nightly) |
| 8 | Visit page & actions | Activate the ESS Visit page for the app/profile. Create `Visit.PIM_ESS_Hub_Online` (LWC screen action → `pim_essHubOnline`) and `Visit.Discard_ESS_Rep`, if wanted. Put `Start ESS (Offline)`, Release Billing / Release Replenishment / Inventory fixed — release, Discard ESS and Regenerate ESS PDF on the Visit layout |
| 9 | Users | **Rep:** PSG `PIM_TM` + `PIM_ESS_Reps_Demo` + PSLs Industries Visit and Mobile Offline App Plus. **Back office:** PSG `PIM_BackOffice` (its `PIM_Back_Office_ESS` grants `PIM_Back_Office_ESS_Create`, which passes the lock). The back-office Hub's `Complete_ESS` tab is granted only through `PIM_BOAdmin` (Part 4 gotcha), so give the demo back-office user `PIM_BOAdmin`. **Approver:** PSG `PIM_AD` (includes `PIM_Base_Access` and `PIM_ESS_Approval_Read`) |
| 10 | Deliverability | Keep "System email only" unless you're testing the approval email |

### 7.3 Seed data for one end-to-end ESS

| Record | Key values |
|---|---|
| Rep User | `Segment__c` = e.g. `Neuro` (any value; the AD must match it); `Penumbra_Sales_Rep_ID__c` = e.g. `900001` |
| Area Director User | `UserRole.Name` **starts with** `Area Director`; `Segment__c` = the rep's segment; PSG `PIM_AD` |
| Back-office User | PSG `PIM_BackOffice` (+ `PIM_BOAdmin` for the Complete ESS tab); member of `PIM_FSO_East`, `PIM_ESS_Approval_Fallback` |
| Contact (Field Inventory contact) | `Field_Inventory_User__c` = rep, `FSO_Team__c` = `East` |
| Hospital Account | Record type `Field_Inventory_Customers`; `Types__c` per Part 2 §2.1; currency USD. **Account team:** the rep, and the AD with `TeamMemberRole` = `AD Neuro` or `AD Vascular` (Part 3 §4.3; otherwise the approval goes to the fallback queue) |
| Travel-stock Location | Owner = rep; `Penumbra_Account_Number__c` = `900001` (owner sync matches it to the rep's Sales Rep ID); type per Part 2 §3.1 |
| Products | `PEN_Catalog_Number__c`, `GTIN__c`, `Product_Segment__c` = the rep's segment; Interventional parent / Version SKU per Part 2 §3.3 |
| Price book | One active price book with `PEN_Sales_Pricing__c = true`, holding a PricebookEntry per product per currency |
| ProductItems / SerializedProducts | At the rep's Location, with lot/serial and expiry |
| Rep's ship-to `Address` | Child of the rep's travel-stock Location, with `SAP_Business_Partner__c` filled and the street/city/postal code the rep will choose. `raiseRequests` matches the line's replenishment address to it to find the SAP ship-to BP; with no match, the line is skipped with `No SAP ship-to BP for the address.` |
| `ProductRequest.ShipmentType` values | `F3`, `F1`, `FC`, `F5`, `F4`, `F7`, `F8`, `FB`, matching `OrderItem.Shipping_Methods__c`. A line whose method isn't a ShipmentType value is skipped |

### 7.4 Smoke test (online first, then offline)

The "Expect" cells come from Part 2 §1/§3/§5 and Part 3 §2–§5.

| # | Do | Expect |
|---|---|---|
| 1 | As the rep, create an ESS (`pim_essCreate`) for the hospital | Visit with `VisitTypeId` = ESS WorkType, `ESS_Status__c = New`, a primary Visitor row. The flow creates an `Order` (RT `ESS`, `Status = Draft`, `Visit__c` set). **Needs the Step 4 `VisitType` fix** |
| 2 | Open the Hub (`PIM_ESS_Hub_Online`), then ESS Info | Patient/case fields save on the Visit (`Patient_Information__c`) |
| 3 | Add Products: scan or pick 3 items | 3 `OrderItem`s, `Quantity = 1` each. The first saved line moves `ESS_Status__c` `New` → `Incomplete` and sets `Started_Online__c = true` (`markEssStartedOnce`) |
| 4 | Set reasons and replenishment. **Line A:** `Invoice at Best Price - Charge`, Replenish, existing address. **Line B:** `Opened/Unused - No Charge`, Replenish, existing address. **Line C:** `Invoice at Best Price - Charge`, Replenish, **new** address | A: `Replenish_Item__c = true`, `Needs_Approval__c = false`. B: `Needs_Approval__c = true` (needs approval only for `Opened/Unused - No Charge`, `Demo In Field (Non-sterile use)`, `Evaluation - No Charge`). C: `has_new_address__c = true`, plus an `Address` with `Vetting_Status__c = 'Requested'` |
| 5 | Review & Submit, then sign | `ESS_Signature_Image__c`, `ESS_Signer_Name__c` filled; `ESS_Status__c = 'Submitted'`; `Visit_Submitted_Date__c` = today; bell `N_ESS_02` to the owner |
| 6 | Check post-submit with queries | `ESS_Submitted__e` delivered; `Visit.FSO_Team__c = East`; `Has_Pending_Address_Review__c = true` (indicator only, so it **doesn't** hold billing); **one** `PIM_Integration_Log__c` Billing row at `In Queue` (holds 1–3 are false); replenishment `ProductRequest` (RT `ESS_Replenishment`, `Status = Submitted`) + `ProductRequestLineItem` + a Replenishment `PIM_Integration_Log__c` row for **line A only**. B awaits approval; C is held by `has_new_address__c`. A also needs a shipping method, a Version SKU and a ship-to BP match (Part 3 §5.4), otherwise it's skipped; `PIM_ESS_Replenishment_Approval__c` created with line B `PIM_Approval_Status__c = Pending`; ESS PDF linked to the Visit |
| 7 | As the rep, try to edit a line | Error: `This ESS is submitted and can't be changed. Ask back office if something needs fixing.` (needs switch `PIM_ESSLock`) |
| 8 | As the AD, open the approval (`pim_essApprovalDecision`), approve line B | Post-decision runs (`PIM_ESSApprovalPostDecision`); a replenishment `ProductRequest` is raised for line B |
| 9 | As back office, open list view `ESS - East - Unclaimed Billing` | The ESS appears; claim it by setting `CFSO__c` (billing) or `FSO_Review_Owner__c` (non-billing) |
| 10 | Back office: set line C's new `Address` to `Vetting_Status__c = Vetted` and fill `SAP_Business_Partner__c`, then press **Release Replenishment** | Line C's `has_new_address__c` → false and its `ProductRequest` is raised. `Has_Pending_Address_Review__c` → false. Before vetting, the press reports `Address not yet vetted.` / `Address not yet in SAP.` (Part 3 §5.3) |
| 11 | Hold check: new ESS with a `Complaint – Charge` line (en-dash), submit | `Has_Complaint_Pending__c = true`, **no** Billing row. Back office unticks the flag, then **Release Billing** writes it |
| 12 | Discard a third test ESS (Discard ESS action) | `ESS_Status__c = Discard`; any pending approval is recalled (switch `PIM_ESSApprovalRecall`) |
| 13 | Offline: on a device prime the briefcase, go to airplane mode, `Start ESS (Offline)`, scan, submit, reconnect | Drafts sync; `Started_Offline__c` and `Submitted_In_Offline_Mode__c` true; same post-submit result as step 6 |
| 14 | Errors | `PIM_Log_Entry__c` has no new error rows (Part 6 §6.4.4 has the query). Note that the submit handler logs some per-Visit failures only to `System.debug` (Part 3 §2) |


---

## Part 8 — Data Model Reference (generated from metadata)

Every object folder in `force-app/main/default/objects`. For standard objects only the package's custom fields / record types / validation rules ship — the object itself must already exist in the org (Field Service + Industries Visit Inventory). Names and picklist values are verbatim, in definition order.

| Object | Kind | Label | Sharing | Fields | Record types | Validation rules | List views |
|---|---|---|---|---|---|---|---|
| `Address` | Standard object (extension) |  |  | 10 | 0 | 0 | 1 |
| `ApprovalWorkItem` | Standard object (extension) |  |  | 0 | 0 | 0 | 1 |
| `ESS_Submitted__e` | Platform Event | ESS Submitted |  | 1 | 0 | 0 | 0 |
| `Location` | Standard object (extension) |  |  | 4 | 0 | 0 | 0 |
| `Non_Serialized_Product__c` | Custom Object | Non-Serialized Product (Lot Qty) | Private | 22 | 0 | 0 | 0 |
| `Order` | Standard object (extension) |  |  | 4 | 1 | 0 | 0 |
| `OrderItem` | Standard object (extension) |  |  | 26 | 0 | 0 | 0 |
| `PIM_ESS_Replenishment_Approval__c` | Custom Object | ESS Approval | Private | 13 | 0 | 0 | 3 |
| `PIM_Error_Log_Event__e` | Platform Event | PIM Error Log Event |  | 16 | 0 | 0 | 0 |
| `PIM_Integration_Log_Event__e` | Platform Event | PIM Integration Log Event |  | 6 | 0 | 0 | 0 |
| `PIM_Integration_Log__c` | Custom Object | PIM Integration Log | ReadWrite | 12 | 0 | 0 | 1 |
| `PIM_Log_Entry__c` | Custom Object | PIM Log Entry | ReadWrite | 17 | 0 | 0 | 4 |
| `PIM_Notification_Setting__mdt` | Custom Metadata Type | PIM Notification Setting |  | 8 | 0 | 0 | 0 |
| `PIM_Notification__e` | Platform Event | PIM Notification |  | 4 | 0 | 0 | 0 |
| `Product2` | Standard object (extension) |  |  | 7 | 1 | 0 | 0 |
| `ProductItem` | Standard object (extension) |  |  | 0 | 0 | 0 | 0 |
| `ProductRequest` | Standard object (extension) |  |  | 4 | 3 | 0 | 0 |
| `ProductRequestLineItem` | Standard object (extension) |  |  | 2 | 0 | 0 | 0 |
| `ProductTransfer` | Standard object (extension) |  |  | 0 | 0 | 0 | 0 |
| `Scan_Line__c` | Custom Object | Scan Line | ControlledByParent | 56 | 0 | 0 | 0 |
| `SerializedProduct` | Standard object (extension) |  |  | 2 | 0 | 0 | 0 |
| `Shipment` | Standard object (extension) |  |  | 3 | 0 | 0 | 0 |
| `Visit` | Standard object (extension) |  |  | 39 | 0 | 1 | 14 |

### `Address` — Standard object (extension)

Other sub-metadata: `compactLayouts`

| Field | Label | Type | Details | Description / help |
|---|---|---|---|---|
| `Full_Name__c` | Full Name | Text | length 255 | Name of the person receiving deliveries at this address. |
| `Phone_Number__c` | Phone Number | Text | length 50 | Contact telephone number for deliveries to this address, used by the carrier. |
| `Primary_Rep__c` | Primary Rep | Lookup | → `User` (rel `Primary_Rep`); onDelete SetNull | The rep this ship-to address belongs to. Stamped once when the address is created and never recalculated, so a departing rep's personal address is not re-published to whoever replaces them. |
| `Rejection_Reason__c` | Rejection Reason | Text | length 255 | Why back office rejected this address. Written with Vetting_Status__c = Rejected; kept as the record of why when the address is corrected. |
| `SAP_Business_Partner__c` | SAP Business Partner | Text | length 255 | The ship-to party number in SAP. Written by the integration once the address is vetted; not editable in Salesforce. |
| `Ship_To_Name__c` | Business Name | Text | length 250 | Business or facility name printed on the shipping label for this address. |
| `Ship_To_Type__c` | Ship To Type | Picklist | values: `Home` · `Hotel` · `PO Box` · `FedEx Office` · `Hospital` · `Ad-hoc` | What kind of place this address is, which determines how a replenishment shipment is routed and packaged. |
| `Unit_or_Apt__c` | Unit or Apt# | Text | length 90 | Unit, suite or apartment number for this address, held apart from the street line so the carrier receives it as a distinct element. |
| `User__c` | User | Lookup | → `User` (rel `User`); onDelete SetNull | The Salesforce user this address record is associated with. |
| `Vetting_Status__c` | Vetting Status | Picklist | values: `Requested` · `Vetted` · `Rejected` | Where a Salesforce-created address sits in back-office vetting. Addresses that arrive from SAP are already vetted and do not pass through this cycle. |

**List views:** `Addresses_Pending_Vetting`

### `ApprovalWorkItem` — Standard object (extension)


**List views:** `PIM_ESS_Approval_Fallback_ApprovalWorkItem`

### `ESS_Submitted__e` — Platform Event

Object settings: label=`ESS Submitted`; pluralLabel=`ESS Submitted`; eventType=`HighVolume`; publishBehavior=`PublishAfterCommit`; deploymentStatus=`Deployed`

| Field | Label | Type | Details | Description / help |
|---|---|---|---|---|
| `ESS_Id__c` | ESS Id | Text | length 18; **required** |  |

### `Location` — Standard object (extension)

Other sub-metadata: `compactLayouts`

| Field | Label | Type | Details | Description / help |
|---|---|---|---|---|
| `Account__c` | Account | Lookup | → `Account` (rel `Account`); onDelete SetNull | The account this inventory location belongs to. |
| `Consignment_Type__c` | Consignment Type | Picklist | values: `1` · `2` · `3` · `4` · `5` · `6` · `7` · `8` · `9` · `10` · `11`; restricted | Consignment type of the inventory location. |
| `Is_Active__c` | [RETIRE] Is Active | Checkbox | default `false` | Indicates whether a location is active or inactive. |
| `Penumbra_Account_Number__c` | Penumbra Account Number | Text | length 255 | Used in SAP Integration. Tracks account number of linked Account. |

### `Non_Serialized_Product__c` — Custom Object

Object settings: label=`Non-Serialized Product (Lot Qty)`; pluralLabel=`Non-Serialized Products (Lot Qty)`; sharingModel=`Private`; externalSharingModel=`Private`; deploymentStatus=`Deployed`; visibility=`Public`; enableHistory=`true`; enableActivities=`false`; enableReports=`true`; nameField=`AutoNumber` (Non-Serialized Product (Lot Qty) Name, format NSP-{00000000})

Other sub-metadata: `compactLayouts`

| Field | Label | Type | Details | Description / help |
|---|---|---|---|---|
| `Batch_Status__c` | Batch Status | Text | length 255 | Whether the batch is restricted or unrestricted in SAP. Restricted stock cannot be consumed on a case. |
| `Catalog__c` | Catalog # | Text | length 255 | Catalogue number of the product in this stock row. |
| `Committed_Quantity__c` | Committed Quantity | Number | precision 18; scale 0 | Units of this lot already committed to a submitted but unsettled electronic sticker sheet. Read-only on a device, and what lets the app warn a rep before the same stock is used on a second case. |
| `Consignment_Type__c` | Consignment Type | Text | length 50 | How the consignment stock in this row is held. Sent to SAP with the inventory row. |
| `Expiration_Date__c` | Expiration Date | Date |  | Expiration date of the lot, used to bucket stock for expiry reporting and to flag inventory nearing end of shelf life. |
| `External_Id__c` | External Id | Text | length 255; unique; externalId | External identifier used by the inbound inventory feed to match this row to its SAP counterpart. Written by the integration only, which is what makes it safe to hold unique. |
| `Franchise__c` | Franchise | Text | length 255 | Product franchise the stock in this row belongs to. Used as a reporting dimension and sent to SAP. |
| `IsActive__c` | Is Active | Checkbox | default `false` | Indicates the stock row is currently active. |
| `Item_Description__c` | Item Description | Text | length 255 | Description of the product in this stock row, shown to a rep who is reviewing inventory. |
| `Item_Number__c` | Item Number (FG) | Text | length 255 | Item number of the product in this stock row. |
| `Last_Synced__c` | Last Synced | DateTime |  | When this stock row was last refreshed from SAP. Surfaced to the rep so they can see how current the figures on their device are. |
| `Lot_Number__c` | Lot Number | Text | length 255 | The batch this stock row covers. One record is a single lot at a single location. |
| `Plant__c` | Plant | Text | length 255 | SAP plant the stock is held under. Needed to reconcile a counted line against the right ERP stock segment. |
| `Product_Item__c` | Product Item | Lookup | → `ProductItem` (rel `Product_Item`); onDelete Restrict | The product item record this stock row belongs to. The anchor of the non-serialized inventory shelf. |
| `Product__c` | Product | Lookup | → `Product2` (rel `PIM_Product`); onDelete SetNull | The product held in this stock row, carried on the record so inventory can be filtered and primed to a device without a further lookup. |
| `Quantity__c` | Quantity | Number | precision 18; scale 0 | Units on hand for this lot at this location. The single source of quantity truth: one record is a quantity of a lot, not an individual unit. |
| `SAP_Last_Changed__c` | SAP Last Changed | DateTime |  | When SAP last changed this stock row. Used to judge how stale a snapshot is before reconciling against it. |
| `Segment__c` | Segment | Text | length 255 | Sales segment the product in this stock row belongs to. |
| `Sold_To__c` | Sold To | Text | length 255 | Sold-to party the stock sits against, used to join a stock row to the ERP transactions that moved it. |
| `Special_Stock_Indicator__c` | Special Stock Indicator | Text | length 255 | SAP special stock marker, which is what identifies stock as consignment rather than owned. |
| `Storage_Location__c` | Storage Location | Text | length 255 | SAP storage location within the plant. Needed to reconcile a counted line against the right ERP stock segment. |
| `Version__c` | Version | Text | length 5 | Version of the product held in this stock row. |

### `Order` — Standard object (extension)

Other sub-metadata: `compactLayouts`

| Field | Label | Type | Details | Description / help |
|---|---|---|---|---|
| `Invoice_Number__c` | Invoice Number | Text | length 255 | SAP invoice number, written back once the billing document is invoiced. Its arrival is what closes the electronic sticker sheet. |
| `Lines_Needing_Approval__c` | Lines Needing Approval | Summary | rollup count of `OrderItem.OrderId` | Indicates the count of ESS added lines that need approval by Rep's Area Director. |
| `Visit__c` | Visit | Lookup | → `Visit` (rel `Order`); onDelete SetNull | The visit (ESS / scan event) this order was created from. |
| `has_new_address__c` | Count of lines with new address | Summary | rollup count of `OrderItem.OrderId` | Indicator to notify how line item's has new address that matches no system address records  back office for vetting. |

**Record types:** `ESS` (ESS, active=true)

### `OrderItem` — Standard object (extension)

Other sub-metadata: `compactLayouts`

| Field | Label | Type | Details | Description / help |
|---|---|---|---|---|
| `Catalog__c` | Catalog | Text | length 255 | Catalogue number parsed from the item number. This is the key consignment reconciliation matches on. |
| `Client_GUID__c` | Client GUID | Text | length 255; externalId | Identifier generated on the device when the line is created. Lets the platform recognise a line that has already synced and avoid duplicating it. |
| `Expiration_Date__c` | Expiration Date | Date |  | Expiration date of the lot consumed on this line, captured at the point of scan. |
| `FG__c` | FG # old | Text | length 55 | Finished-goods number for the product on this line. |
| `Has_Photo_Attached__c` | Has_Photo_Attached | Checkbox | default `false` | Indicates whether a photo is attached to this line item if reason for charge includes Demo |
| `Inventory_Mismatch__c` | Inventory in SAP Location ? | Checkbox | default `false` | Marks that the counted line did not agree with SAP inventory. This is what moves the sticker sheet into an inventory discrepancy state. |
| `Is_Scanned__c` | Is Scanned | Checkbox | default `false` | identifier to help if the line item is scanned or manual entry |
| `Is_Unknown_Barcode__c` | Is Unknown Barcode | Checkbox | default `false` | Marks a scan that matched no known product. The line is still captured so the rep is never blocked, and it is resolved afterwards. |
| `Item_Number__c` | FG # | Text | length 255 | SAP material number for the product on this line. |
| `LineItem_Owner__c` | TS Owner | Lookup | → `User` (rel `Owner`); onDelete SetNull | The user who owns this individual billing line, which can differ from the owner of the sticker sheet. |
| `Lot_Number__c` | Lot Number | Text | length 255 | Lot or batch of the product consumed on this billing line. Required to bill and to trace a unit back to its batch. |
| `Needs_Approval__c` | Needs Approval | Checkbox | default `false` | identifier if ess order product needs approval |
| `PIM_Approval_Status__c` | PIM Approval Status | Picklist | values: `Not Required` · `Pending` · `Approved` · `Rejected`; restricted | Per-line Area Director outcome. Pending is set by PIM_ESSApprovalRequest (called on ESS submit) on lines with Needs_Approval__c; the post-decision step sets Approved or Rejected. The replenishment push selects a line on… |
| `PIM_ESS_Replenishment_Approval__c` | ESS Approval | Lookup | → `PIM_ESS_Replenishment_Approval__c` (rel `PIM_Order_Products`); onDelete SetNull | Freezes the set of lines under one approval at submit. Travels with the line on a split. |
| `Reason_For_Charge__c` | Reason For Charge | Picklist | values: `Opened/Unused - No Charge` · `Invoice at Best Price - Charge` · `Complaint – Charge` · `Complaint – No Charge` · `Demo In Field (Non-sterile use)` · `Evaluation - No Charge` | How the line is to be priced, including no-charge outcomes. Best price is the lowest available across pricing levels, not the first match in a precedence order. |
| `Replenish_Item__c` | Replenish Item? | Checkbox | default `true` | Marks that the stock consumed on this line should be replaced. |
| `Replenishment_Address_Ref__c` | Replenishment Address Ref | Lookup | → `Address` (rel `Replenishment_Order_Products`); onDelete SetNull | The Address record the rep created for this owner group. Stamped ONLY on lines with has_new_address__c = true, on every line of the group. Read by the release and by the push for ShipToAddress. |
| `Replenishment_Address__c` | Replenishment Address | Address |  | Indicates the address chosen by a Rep as part of an ESS submission. |
| `Scanned_Barcode_Number__c` | Scanned Barcode Number | Text | length 255 | Barcode captured for the unit consumed on this line. |
| `Serial_Number__c` | Serial Number | Text | length 255 | Serial number of the unit consumed on this line, for products tracked individually. |
| `Shipping_Methods__c` | Shipping Methods | Picklist | values: `F3` · `F1` · `FC` · `F5` · `F4` · `F7` · `F8` · `FB`; restricted | US and Canada Only: All shipping methods supported. |
| `TS_Location__c` | TS Location | Lookup | → `Location` (rel `TS_Location`); onDelete SetNull | The travel-stock location the item on this line came out of. |
| `Unrecognized_Inventory__c` | Unrecognized Inventory | Checkbox | default `false` | Marks a scan that matched no known inventory from rep or co owners. The line is still captured so the rep is never blocked, and it is resolved afterwards. |
| `Version_SKU_Product__c` | Version SKU Product | Lookup | → `Product2` (rel `Order_Products`); onDelete SetNull | Links the Order Product to the specific Version SKU product record that is indicative of inventory usage. |
| `Version__c` | Version | Text | length 50 | Version of the product on this line. |
| `has_new_address__c` | Has new address | Checkbox | default `false` | Marks a line item with new address that matches no system records. The line is still captured so the rep is never blocked, and it is notified to back office for vetting. |

### `PIM_ESS_Replenishment_Approval__c` — Custom Object

Object settings: label=`ESS Approval`; pluralLabel=`ESS Approvals`; sharingModel=`Private`; externalSharingModel=`Private`; deploymentStatus=`Deployed`; visibility=`Public`; enableHistory=`true`; enableActivities=`true`; enableReports=`true`; nameField=`AutoNumber` (Approval Number, format APR-{0000})

> One record per ESS Visit with at least one replenishment line needing Area Director approval. Carries the Flow Approval Process; per-line outcomes live on OrderItem.PIM_Approval_Status__c.

Other sub-metadata: `compactLayouts`

| Field | Label | Type | Details | Description / help |
|---|---|---|---|---|
| `PIM_Area_Director__c` | Area Director | Lookup | → `User` (rel `PIM_Approvals_As_Area_Director`); onDelete SetNull | The account team's Area Director for the segment. Stored only when the approver really is the AD; blank when routed to the back-office fallback queue. |
| `PIM_Customer__c` | Customer | Text | formula `PIM_Visit__r.Account.Name` | The ESS's hospital, for the approval list views (spec 15 §9). |
| `PIM_Decision_Comments__c` | Decision Comments | LongTextArea | length 32768; visibleLines 5 | Optional comments from the approver, copied from the work item. |
| `PIM_Decision_Date__c` | Decision Date | DateTime |  | When the decision was made. Written by the post-decision step. |
| `PIM_ESS_Number__c` | ESS Number | Text | formula `PIM_Visit__r.Name` | The ESS number, for the approval's notification templates (a Lightning email template cannot follow a lookup). |
| `PIM_ESS_Owner_Name__c` | PIM ESS Owner Name | Text | formula `PIM_Visit__r.PIM_Owner_Name__c` | The rep who owns the ESS, for the approver email and bells ({ESS Owner}, 8-Oct sign-off rows 10 and 11). One approval covers every line of the ESS, whoever's travel stock it came from; the table names each line's TS Own… |
| `PIM_Email_Summary__c` | Email Summary | Html | length 32768; visibleLines 10 | The approver email's middle: rep, submitted date and the lines (as on the decision screen). Set once, when the approval is raised: the email renders inside that insert (spec 15 §10). |
| `PIM_Is_Mine__c` | Is Mine | Checkbox | formula `PIM_Area_Director__c = $User.Id` | True when the viewer is this approval's Area Director. Drives the "Waiting for me" list view (spec 15 §9). |
| `PIM_Org_URL__c` | Org URL | Text | length 255 | The org's address when the approval was raised. The approver email builds its record link from it: the email renders where $Api is blank (spec 15 §10). |
| `PIM_Status__c` | Status | Picklist | values: `Pending` · `Approved` · `Rejected` · `Partially Approved` · `Recalled`; restricted | Overall outcome. Partially Approved is the normal mixed outcome. Resolved by the post-decision step; Recalled by the recall code. |
| `PIM_Submitted_By__c` | Submitted By | Lookup | → `User` (rel `PIM_Approvals_Submitted`); onDelete SetNull | The rep whose submit raised the approval. |
| `PIM_Submitted_Date__c` | Submitted Date | DateTime |  | When the approval was raised. |
| `PIM_Visit__c` | Visit | Lookup | → `Visit` (rel `PIM_ESS_Replenishment_Approvals`); onDelete SetNull | The ESS Visit the approval was raised on. After a split some lines may sit on the child Visit: find lines through OrderItem.PIM_ESS_Replenishment_Approval__c, never through this field. |

**List views:** `PIM_All_Pending`, `PIM_Waiting_For_Back_Office`, `PIM_Waiting_For_Me`

### `PIM_Error_Log_Event__e` — Platform Event

Object settings: label=`PIM Error Log Event`; pluralLabel=`PIM Error Log Events`; eventType=`HighVolume`; publishBehavior=`PublishImmediately`; deploymentStatus=`Deployed`

> Carries error logs out of the failing transaction so they survive a rollback.

| Field | Label | Type | Details | Description / help |
|---|---|---|---|---|
| `PIM_Category__c` | PIM Category | Text | length 40 | Kind of log entry. |
| `PIM_Class_Name__c` | PIM Class Name | Text | length 255 | Apex class that logged the error. |
| `PIM_Context_JSON__c` | PIM Context JSON | LongTextArea | length 131072; visibleLines 10 | Extra diagnostic context as JSON. Do not put PII here. |
| `PIM_Correlation_Id__c` | PIM Correlation Id | Text | length 255 | Caller-supplied id that ties logs across transactions. |
| `PIM_Exception_Type__c` | PIM Exception Type | Text | length 255 | Apex exception type, or the Database.StatusCode for DML errors. |
| `PIM_Line_Number__c` | PIM Line Number | Number | precision 6; scale 0 | Line number where the exception was thrown. |
| `PIM_Message__c` | PIM Message | LongTextArea | length 131072; visibleLines 5 | Error or validation message. |
| `PIM_Method_Name__c` | PIM Method Name | Text | length 255 | Apex method that logged the error. |
| `PIM_Object_API_Name__c` | PIM Object API Name | Text | length 80 | API name of the related sObject. |
| `PIM_Occurred_On__c` | PIM Occurred On | DateTime |  | When the error occurred (set at publish time, before CreatedDate). |
| `PIM_Record_Id__c` | PIM Record Id | Text | length 18 | Id of the related record. |
| `PIM_Running_User_Id__c` | PIM Running User Id | Text | length 18 | User whose transaction logged the error. |
| `PIM_Severity__c` | PIM Severity | Text | length 40 | Severity of the log entry. |
| `PIM_Stack_Trace__c` | PIM Stack Trace | LongTextArea | length 131072; visibleLines 10 | Apex stack trace (Exception.getStackTraceString()). |
| `PIM_Transaction_Id__c` | PIM Transaction Id | Text | length 255 | Platform request id; groups logs from one transaction. |
| `PIM_Trigger_Context__c` | PIM Trigger Context | Text | length 40 | Trigger operation (e.g. AFTER_INSERT) when logged from a trigger. |

### `PIM_Integration_Log_Event__e` — Platform Event

Object settings: label=`PIM Integration Log Event`; pluralLabel=`PIM Integration Log Events`; eventType=`HighVolume`; publishBehavior=`PublishAfterCommit`; deploymentStatus=`Deployed`

> Queues a PIM_Integration_Log__c row for the middleware. Publish-after-commit: nothing is queued if the caller rolls back.

| Field | Label | Type | Details | Description / help |
|---|---|---|---|---|
| `PIM_Business_Process_Name__c` | PIM Business Process Name | Text | length 255 | Maps to PIM_Integration_Log__c.Business_Process_Name__c (picklist API name). |
| `PIM_Data_Operation__c` | PIM Data Operation | Text | length 40 | Maps to PIM_Integration_Log__c.Data_Operation__c. |
| `PIM_Linked_Reference__c` | PIM Linked Reference | Text | length 255 | Maps to PIM_Integration_Log__c.Linked_Reference__c. |
| `PIM_Object_Record_Id__c` | PIM Object Record Id | Text | length 18 | Maps to PIM_Integration_Log__c.Object_Record_Id__c. |
| `PIM_Object__c` | PIM Object | Text | length 255 | Maps to PIM_Integration_Log__c.Object__c. |
| `PIM_Status__c` | PIM Status | Text | length 40 | Maps to PIM_Integration_Log__c.Status__c. Blank means In Queue. |

### `PIM_Integration_Log__c` — Custom Object

Object settings: label=`PIM Integration Log`; pluralLabel=`PIM Integration Logs`; sharingModel=`ReadWrite`; externalSharingModel=`Private`; deploymentStatus=`Deployed`; visibility=`Public`; enableHistory=`true`; enableActivities=`false`; enableReports=`false`; nameField=`AutoNumber` (Integration Log Name, format IL-{000000})

Other sub-metadata: `compactLayouts`

| Field | Label | Type | Details | Description / help |
|---|---|---|---|---|
| `Business_Process_Name__c` | Business Process Module | Picklist | values: `Billing` · `Replenishment` · `Split` · `InventoryExpirationDisposition` · `ESSDemo` · `NewRepAddress` · `AuditLotMovement` · `AuditExchange` · `AuditAdjustment`; restricted |  |
| `Data_Operation__c` | Data Operation | Picklist | values: `Insert` · `Update`; restricted |  |
| `Failure_Reason__c` | [DO NOT USE] Failure Reason | LongTextArea | length 131072; visibleLines 3 |  |
| `Key__c` | Key | Text | formula `Object_Record_Id__c  +   TEXT( Business_Process_Name__c )` |  |
| `Linked_Reference__c` | Linked Reference | Text | length 255 | Human-readable handle of what this row belongs to (Order.OrderNumber for Replenishment and Billing). Stamped once by Apex at create. Never a bare Id. Read-only for every human. |
| `Object_Record_Id__c` | Object Record Id | Text | length 20; **required** |  |
| `Object__c` | Object | Text | length 255; **required** |  |
| `Retry__c` | Retry | Checkbox | default `false` | Indicates that the integration log was pushed to SAP as part of a retry process. |
| `SAP_Document__c` | SAP Document Details | LongTextArea | length 131072; visibleLines 5 | The document details returned by SAP on success or failure. |
| `Sent_Date__c` | Sent Date | DateTime |  | When the message was collected for sending. |
| `Status__c` | Status | Picklist | values: `In Queue` · `Pulled from SF` · `Success` · `Failed` · `In Progress`; restricted |  |
| `View_SF_Record__c` | View SF Record | Text | formula `HYPERLINK('/'+ Object_Record_Id__c, 'Click here to access the Record','_self')` | Integration Log lookup to  record in SF |

**List views:** `PIM_Integration_Log_All`

### `PIM_Log_Entry__c` — Custom Object

Object settings: label=`PIM Log Entry`; pluralLabel=`PIM Log Entries`; sharingModel=`ReadWrite`; externalSharingModel=`Private`; deploymentStatus=`Deployed`; visibility=`Public`; enableHistory=`false`; enableActivities=`false`; enableReports=`false`; nameField=`AutoNumber` (Log Entry Name, format LE-{000000})

> Object to track any errors or exceptions that occur during process execution.

Other sub-metadata: `compactLayouts`

| Field | Label | Type | Details | Description / help |
|---|---|---|---|---|
| `Category__c` | Category | Picklist | values: `BusinessValidation` · `Exception` · `Info` · `Integration` · `Performance` | Logical category of log entry for grouping and reporting. |
| `Class_Name__c` | Class Name | Text | length 255 |  |
| `Context_JSON__c` | Context JSON | LongTextArea | length 131072; visibleLines 10 | Serialized context (sanitize PII). Useful for business inputs and diagnostic context. |
| `Correlation_Id__c` | Correlation Id | Text | length 255; externalId | End-to-end correlation identifier to tie related log entries across components. |
| `Error_Message__c` | Error Message | LongTextArea | length 50000; visibleLines 10 |  |
| `Exception_Type__c` | Exception Type | Text | length 255 | Apex exception type or class name (e.getTypeName()). |
| `Line_Number__c` | Line Number | Number | precision 6; scale 0 | Line number where the exception originated (parsed from stack trace). |
| `Method_Name__c` | Method Name | Text | length 255 |  |
| `Object_API_Name__c` | Object API Name | Text | length 80 | API name of related sObject (e.g., Visit, Order__c). |
| `Occurred_On__c` | Occurred On | DateTime |  | Timestamp when the exception occurred (set by Apex, more precise than CreatedDate). |
| `Record_Id__c` | Record Id | Text | length 100 |  |
| `Running_User__c` | Running User | Lookup | → `User` (rel `PIM_Log_Entries`); onDelete SetNull | User context under which the exception occurred. |
| `Severity__c` | Severity | Picklist | values: `Debug` · `Error` · `Fatal` · `Info` · `Warn` | Severity level for this log entry. |
| `Stack_Trace__c` | Stack Trace | LongTextArea | length 131072; visibleLines 15 | Full Apex stack trace (Exception.getStackTraceString()). |
| `Status__c` | Status | Picklist | values: `Ignored` · `New` · `Open` · `Resolved` | Triage status for this log entry. |
| `Transaction_Id__c` | Transaction Id | Text | length 255 | Platform transaction/request id to correlate logs within a single transaction. |
| `Trigger_Context__c` | Trigger Context | Picklist | values: `AfterDelete` · `AfterInsert` · `AfterUndelete` · `AfterUpdate` · `BeforeDelete` · `BeforeInsert` · `BeforeUpdate` · `None` | Trigger context in which the exception occurred. |

**List views:** `All`, `All_Log_Entry`, `Errors_Last_24_Hours`, `Unresolved_Errors`

### `PIM_Notification_Setting__mdt` — Custom Metadata Type

Object settings: label=`PIM Notification Setting`; pluralLabel=`PIM Notification Settings`; visibility=`Public`

> The PIM notification framework's settings (US22.1): one record per notification, named after its row in the notifications matrix (N-APR-02 is N_APR_02). Add a field when a notification needs one; never reuse a legacy type.

| Field | Label | Type | Details | Description / help |
|---|---|---|---|---|
| `PIM_Active__c` | Active | Checkbox | default `false` | Off, or no record at all, sends nothing. |
| `PIM_Email_Template__c` | Email Template | Text | length 80 | The Email Template API name. The wording lives in the template, never in code. |
| `PIM_From_Address__c` | From Address | Text | length 255 | The verified Organization-Wide Email Address this notification's emails come from (ESS: order@penumbrainc.com, Penumbra 8-Oct). It must be verified AND set to Allow All Profiles (the sender is Automated Process). Blank,… |
| `PIM_In_App_Template__c` | In-App Template | Text | length 80 | The Email Template API name for the bell: its subject is the title, its body (tags removed) the text. The wording lives in the template, never in code. |
| `PIM_Notification_Type__c` | Notification Type | Text | length 80 | The Custom Notification Type API name the bell goes out on. Blank = PIM_BackOffice_Notifications (the PIM_BackOffice_NotificationType label). The audit rows name PIM_Audit_Notifications. |
| `PIM_Remind_After_Hours__c` | Remind After Hours | Number | precision 4; scale 0 | How old the item must be before it is reminded. How often reminders go is the sending flow's schedule. |
| `PIM_Send_Email__c` | Send Email | Checkbox | default `false` | Send an email. Its wording is the Email Template. |
| `PIM_Send_In_App__c` | Send In-App | Checkbox | default `false` | Send a Salesforce notification (phone and desktop bell). Its wording is the In-App Template. |

### `PIM_Notification__e` — Platform Event

Object settings: label=`PIM Notification`; pluralLabel=`PIM Notifications`; eventType=`HighVolume`; publishBehavior=`PublishAfterCommit`; deploymentStatus=`Deployed`

> The PIM notification framework's hop: PIM_NotificationService.send publishes one per notification and PIM_NotificationEventTrigger delivers it after the caller commits, as Automated Process. A failed email never rolls back a submit; a bulk update never runs the caller out of queries.

| Field | Label | Type | Details | Description / help |
|---|---|---|---|---|
| `PIM_Attachment_Ids__c` | Attachment Ids | LongTextArea | length 32768; visibleLines 3 | ContentVersion Ids attached to the email, comma-separated. |
| `PIM_Recipient_Ids__c` | Recipient Ids | LongTextArea | length 131072; visibleLines 3 | User Ids, comma-separated. |
| `PIM_Record_Id__c` | Record Id | Text | length 18; **required** | The record the templates merge from and the bell opens. |
| `PIM_Setting_Key__c` | Setting Key | Text | length 80; **required** | The PIM_Notification_Setting__mdt record (the matrix N- row, e.g. N_ESS_02). |

### `Product2` — Standard object (extension)

Other sub-metadata: `compactLayouts`

| Field | Label | Type | Details | Description / help |
|---|---|---|---|---|
| `Block_ESS_Auto_Replenishment__c` | Block ESS Auto-Replenishment | Checkbox | default `false` | Flag for back office to use the field for preventing replenishment of products. This is not a temporary hold, it is a permanent block (as long as flag enforces it on Product2) to ensure that reps can never get them repl… |
| `Catalog__c` | Catalog # | Text | length 255 | Catalogue number the product is ordered and counted by. |
| `Item_Number__c` | Item Number | Text | length 255 | Item number identifying the product. |
| `Parent_Product__c` | Parent Product | Lookup | → `Product2` (rel `Version_SKU_Products`); onDelete SetNull | Links the Version SKU record type product (inventory) with the parent Interventional record type product (pricing). |
| `Price_Hidden__c` | Price Hidden | Checkbox | default `false` | to indicate hide price on ess order |
| `Segment__c` | Segment | Text | length 255 | Sales segment the product belongs to. Sent to SAP and used as a reporting dimension. |
| `Version__c` | Version | Text | length 255 | Version of the product held in the catalogue. |

**Record types:** `Version_SKU` (Version SKU, active=true)

### `ProductItem` — Standard object (extension)

Other sub-metadata: `compactLayouts`


### `ProductRequest` — Standard object (extension)

Other sub-metadata: `compactLayouts`

| Field | Label | Type | Details | Description / help |
|---|---|---|---|---|
| `ESS_Visit__c` | ESS Visit | Text | formula `Order__r.Visit__r.SAP_Reference_Number__c` | The SAP reference of the ESS this request came from (Visit.SAP_Reference_Number__c, via the Order). Boomi sends it so SAP can group every replenishment order of one ESS. Blank on the Phase 1b record types by design. |
| `Order__c` | Order | Lookup | → `Order` (rel `Product_Requests`); onDelete SetNull | The Order the request was raised from. After a split some of its lines may sit on the child Order: reach requests from their lines, never by this field, for per-ESS views. |
| `SAP_Ship_To_Number__c` | SAP Ship To Number | Text | length 255 | Ship to number for sap |
| `ZTB_Order_Number__c` | ZTB Order Number | Text | length 50 | The SAP ZTB number. Written by Boomi only. |

**Record types:** `Additional_Travel_Stock` (Additional Travel Stock, active=true), `ESS_Replenishment` (ESS Replenishment, active=true), `Rep_to_Rep` (Rep to Rep, active=true)

### `ProductRequestLineItem` — Standard object (extension)

Other sub-metadata: `compactLayouts`

| Field | Label | Type | Details | Description / help |
|---|---|---|---|---|
| `Order_Product__c` | Order Product | Lookup | → `OrderItem` (rel `Product_Request_Line_Items`); onDelete Restrict | The ESS line this request line was raised for. Re-pointed by the split to the copied OrderItem. Don't allow deletion is the safety net if a split forgets to re-point. |
| `SAP_Item_Number__c` | SAP Item Number | Text | length 10 | The SAP item number on the ZTB (10, 20, 30...). Written by Boomi only. |

### `ProductTransfer` — Standard object (extension)

Other sub-metadata: `compactLayouts`


### `Scan_Line__c` — Custom Object

Object settings: label=`Scan Line`; pluralLabel=`Scan Lines`; sharingModel=`ControlledByParent`; externalSharingModel=`ControlledByParent`; deploymentStatus=`Deployed`; visibility=`Public`; enableHistory=`true`; enableActivities=`true`; enableReports=`true`; nameField=`AutoNumber` (Scan Line Name, format SL-{00000000})

> Records a single counted line captured during an ESS visit.

Other sub-metadata: `compactLayouts`

| Field | Label | Type | Details | Description / help |
|---|---|---|---|---|
| `Account__c` | Account | Text | length 255 | The account this counted line relates to. |
| `Accounted_For__c` | Accounted For | Number | precision 3; scale 0 | Units of the discrepancy that reconciliation has matched to an ERP document. |
| `Adjustment_Qty__c` | Adjustment Qty | Number | precision 18; scale 0 | Units posted to SAP as an inventory adjustment. Stamped at release as the negative of Diff. |
| `Barcode_Raw__c` | Barcode Raw | Text | length 255 | The barcode exactly as the scanner read it, kept unparsed so a line can be investigated when the parse is wrong. |
| `Capture_Method__c` | Capture Method | Picklist | values: `Camera` · `Scanner` · `Manual`; restricted | How the rep captured this scan line: a camera barcode read, a hardware scanner, or typed by hand. Written by the device on every audit scan. |
| `Catalog__c` | Catalog | Text | length 255 | Catalogue number of the product counted. This is the key consignment reconciliation matches on. |
| `Category_Key__c` | Category Key | Text | length 50 | Normalised product category key (nine-character hierarchy form) written by the reconciliation engine on recon rows only, for the exchange pass. The device never writes it. |
| `Client_GUID__c` | Client GUID | Text | length 255; externalId | Identifier generated on the device when the line is created. Lets the platform recognise a line that has already synced and avoid duplicating it. |
| `Counterparty_Location__c` | Counterparty Location | Lookup | → `Location` (rel `Counterparty_Scan_Lines`); onDelete SetNull | On a reason row for Given to / Received from another rep: that rep's travel-stock Location. Nothing is posted from it; the back office keys the transfer by hand. |
| `Days_Missing__c` | Days Missing | Number | precision 18; scale 0; formula `IF(ISBLANK(Missing_Since__c), NULL, TODAY() - Missing_Since__c)` | Days since Missing Since. Blank when the item is not missing. |
| `Delta__c` | Delta | Number | precision 18; scale 0 | The discrepancy as first recorded. Frozen at capture so the original position stays visible even as reconciliation reworks the line. |
| `Diff__c` | Diff | Number | precision 18; scale 0 | The current outstanding difference on this line, recalculated by every reconciliation run. |
| `Disposition_Status__c` | Disposition Status | Picklist | values: `Open` · `Closed`; restricted |  |
| `Disposition__c` | Disposition | Picklist | values: `Demo in field` · `Not located`; restricted | What the rep said about this lot on My Inventory. One active value; Not located was removed by the client on 15-Sep-2026 and is inactive. |
| `Excluded_From_Posting__c` | Excluded From Posting | Checkbox | default `false` | Recon pulled this posting reason row out after SAP rejected it (Exclude from posting): it is never sent again and recon handles the unit by hand (spec 21 §7.12, D29). |
| `Expected_Quantity__c` | Expected Quantity | Number | precision 18; scale 0 | How many units were expected at the moment of the count. Captured as a snapshot so the discrepancy stays reproducible after inventory moves on. |
| `Expiration_Date__c` | Expiration Date | Date |  | The lot's expiry when it was dispositioned |
| `In_Transit_Qty__c` | In Transit Qty | Number | precision 18; scale 0 | Units accounted for by stock that was in transit at the time of the count. Set by automatic reconciliation. |
| `Inventory_Record_Id__c` | Inventory Record Id | Text | length 18 | Id of the Non_Serialized_Product__c or SerializedProduct row this came from. Not Client GUID, which is the offline dedupe key. |
| `Is_Reason_Row__c` | Is Reason Row | Checkbox | default `false` | True on a line the rep created in the explain step to give a reason for a missing or extra unit, rather than a physical scan. |
| `Is_Recon_Row__c` | Is Recon Row | Checkbox | default `false` | True on the one line per item key per audit that the reconciliation engine writes. The device's scan and reason rows stay as evidence and are never edited. |
| `Is_Unknown_Barcode__c` | Is Unknown Barcode | Checkbox | default `false` | Marks a scan that matched no known product. The rep is asked for a photo and is never blocked from finishing the count. |
| `Item_Key__c` | Item Key | Text | length 236 | The reconciliation engine's item key on recon rows: catalog key and lot, or SERIAL and the serial number for a serialized unit. |
| `Item_Number__c` | Item Number | Text | length 150 | SAP material number of the product counted. |
| `Last_Discrepant_Found__c` | DO NOT USE Last Scanned | Text | length 50 | Retired, do not use. Replaced by Last_Scanned_Date__c (Date) and Missing_Since__c. Kept only so existing data stays readable. |
| `Last_Scanned_Date__c` | Last Scanned Date | Date |  | On missing recon rows: the latest date this item was scanned on an earlier audit at this Location. Carried forward with Missing Since; blank when the item was never scanned there. |
| `Location__c` | Location | Lookup | → `Location` (rel `Scan_Lines`); onDelete SetNull | The inventory location this line was counted at, carried on the line so counts can be grouped without traversing to the parent. |
| `Lot_Number__c` | Lot Number | Text | length 255 | Lot counted on this line. Non-serialized stock is reconciled on lot and quantity together. |
| `Manual_Accounted_For__c` | Manual Accounted For | Number | precision 18; scale 0 | Units of the discrepancy that the recon team accounted for by hand, entered on the related list. |
| `Missing_Carried_Forward__c` | Missing Carried Forward | Checkbox | default `false` | On missing recon rows of an older quarterly audit: true once a newer quarterly audit at the Location has run, so the aging and valuation reports count a missing item once, on the latest audit. |
| `Missing_Since__c` | Missing Since | Date |  | On recon rows: the scan date of the audit where this item first came up short at this Location. Kept on later audits while the item stays missing; cleared at resolution. |
| `Missing_Value__c` | Missing Value | Currency | precision 18; scale 2 | On recon rows: the missing units times the contracted account price. The reconciliation engine writes it. |
| `No_Photo_Available__c` | No Photo Available | Checkbox | default `false` | True when the rep ticked that no photo is available for a reason that asks for one. A photo is asked for, never forced. |
| `Not_Expected__c` | Not Expected | Checkbox | default `false` | True when the scanned product was not in the expected stock for the audited Location. Set by the device; shown to the back office only. |
| `POP_Qty_Update_Notes__c` | POP Qty Update Notes | Text | length 255 | Notes explaining the purchase-order quantity applied to this discrepancy. |
| `POP_Quantity__c` | POP Quantity | Number | precision 18; scale 0 | Quantity covered by a customer purchase order applied against this discrepancy. |
| `Product__c` | Product | Lookup | → `Product2` (rel `Scan_Lines`); onDelete SetNull | The product counted on this line, carried on the line so counts can be grouped without a further lookup. |
| `Reason_Detail__c` | Reason Detail | Text | length 255 | Free text the rep entered for a reason that asks for detail, such as an RMA number and return date, or the hospital a unit was taken from. |
| `Recon_Key__c` | Recon Key | Text | length 255; unique; externalId | Upsert key for recon rows: Visit Id, a pipe, then Item Key. Only the reconciliation engine writes it. It is blank on every device-written row, and blanks are not checked for uniqueness. |
| `Recon_Line__c` | Recon Line | Lookup | → `Scan_Line__c` (rel `Allocated_Reason_Rows`); onDelete SetNull | On a posting reason row only: the recon row its one unit is allocated to. Stamped at release, which freezes the allocation; Boomi reads material, lot, serial and expiry through it (spec 21 §9.3, D38). |
| `Recon_Note__c` | Recon Note | Text | length 255 | Free text the recon team entered on a recon row. |
| `Reconciliation_Status__c` | Reconciliation Status | Picklist | values: `Captured` · `Auto-resolved` · `Under Review` · `Resolved` · `Written Off` | Where this line sits in reconciliation, from first capture through to resolved or written off. |
| `SAP_Header_Text__c` | SAP Header Text | Text | length 25 | The SAP header text. Copied from the reason code at release, on posting reason rows only. Boomi sends it to SAP as it is. |
| `SAP_Movement_Reason__c` | SAP Movement Reason | Text | length 4 | The SAP reason for movement. Copied from the reason code at release, on posting reason rows only. Boomi sends it to SAP as it is. |
| `SAP_Movement_Type__c` | SAP Movement Type | Text | length 4 | The SAP movement type. Copied from the reason code at release, on posting reason rows only. Boomi sends it to SAP as it is. |
| `Scan_Type__c` | Scan Type | Picklist | values: `Audit` · `Travel Stock Audit` · `Ad-hoc` · `Additional` · `Disposition` | Which kind of count produced this line, which determines how it is reconciled. |
| `Scanned_Date__c` | Scanned Date | Date |  | When the count was taken, which is not necessarily when the record reached Salesforce. |
| `Scanned_Quantity__c` | Scanned Quantity | Number | precision 18; scale 0 | How many units the rep actually counted. Zero means the stock was expected but not found. |
| `Send_To_SAP__c` | Send To SAP | Checkbox | default `false` | True for Demo in field only. Posts on a dedicated expiration movement type, not the ESS sterile-to-demo one. |
| `Serial_Number__c` | Serial Number | Text | length 255 | Serial number counted on this line, for products tracked individually. |
| `Sterile_Confirmed__c` | Sterile Confirmed | Checkbox | default `false` | The rep ticked "no longer sterile". Only ever true on Demo in field. |
| `Sync_Status__c` | Sync Status | Picklist | values: `Not Applicable` · `Pending` · `Sent` · `Success` · `Error`; restricted | Where this line is in the SAP handoff. |
| `Update_Diff_with_POP__c` | Update Diff with POP | Number | precision 18; scale 0 | The outstanding difference once the purchase-order quantity has been taken into account. |
| `Variance_Reason__c` | Variance Reason | Text | length 255 | The rep's explanation for the difference between what was expected and what was counted. |
| `Variance__c` | Variance | Number | precision 18; scale 0; formula `Scanned_Quantity__c - Expected_Quantity__c` | Counted quantity less expected quantity. Negative means stock is missing; positive means more was found than expected. |
| `Visit__c` | Visit | MasterDetail | → `Visit` (rel `Scan_Lines`) | The execution this counted line belongs to. |

### `SerializedProduct` — Standard object (extension)

Other sub-metadata: `compactLayouts`

| Field | Label | Type | Details | Description / help |
|---|---|---|---|---|
| `External_Id__c` | External Id | Text | length 255; unique; externalId | External identifier used by the inbound inventory feed to match this row to its SAP counterpart. Written by the integration only, which is what makes it safe to hold unique. |
| `Lot_Number__c` | Lot Number | Text | length 255 | Lot the serialized unit came from. The standard record identifies the individual unit but does not carry its batch, and the batch is needed for recall and expiry. |

### `Shipment` — Standard object (extension)

| Field | Label | Type | Details | Description / help |
|---|---|---|---|---|
| `Product_Request__c` | Product Request | Lookup | → `ProductRequest` (rel `Shipments`); onDelete SetNull | The replenishment request this delivery fulfils. |
| `SAP_Delivery_Number__c` | SAP Delivery Number | Text | length 50 | The SAP outbound delivery number. Written by Boomi. |
| `SAP_Handling_Unit__c` | SAP Handling Unit | Text | length 50 | The SAP handling unit (box) identifier. Written by Boomi. |

### `Visit` — Standard object (extension)

Other sub-metadata: `compactLayouts`, `webLinks`

| Field | Label | Type | Details | Description / help |
|---|---|---|---|---|
| `Account_Name__c` | Account Name | Text | formula `Account.Name` | Denormalized Account Name for offline list display (landing_page.json fieldMap can't traverse relationships). |
| `CFSO__c` | FSO Billing Owner | Lookup | → `User` (rel `CFSO`); onDelete SetNull | The back-office person handling BILLING on this ESS. They add themselves from their team's Unclaimed Billing list. Back office keying an ESS is stamped here at create. |
| `CSR__c` | CSR | Lookup | → `Contact` (rel `CSR`); onDelete SetNull | The customer service representative handling this case. |
| `Case_Detail_Note__c` | Case Detail Notes | LongTextArea | length 32768; visibleLines 3 | Free-text notes about the case. |
| `Created_By_Back_Office__c` | Created By Back Office | Checkbox | default `false` | Set when a back office user creates this ESS on a rep's behalf. Never set by hand. |
| `Discard_Reason__c` | Discard Reason | Picklist | values: `Duplicate ESS` · `Mobile Discard` · `Rep Error` | Why the sticker sheet was discarded rather than submitted. |
| `Discrepancy_Quantity__c` | Discrepancy Quantity | Number | precision 18; scale 2 | Total units in discrepancy across this execution, summarising the per-line differences for triage. |
| `Disposition_Status__c` | Disposition Status | Picklist | values: `Open` · `Closed`; restricted |  |
| `Domain__c` | Sales Org | Text | length 255 | SAP sales organisation this execution trades under. Territory scoping and audit generation both run off it. |
| `ESS_Attention__c` | ESS Attention | Text | formula `IF( Has_Inventory_Discrepancy__c,  "1 · Inventory Discrepancy", IF( Has_New_Hospital__c,           "2 · New Customer Setup", IF( Has_Complaint_Pending__c,      "3 · Pending Complaint", IF( Has_Pending_Address_Review__c, "4 · Pending Review",     NULL ))))` | The top-priority true indicator, rank-prefixed so an ascending sort follows the client priority order. Blank means nothing is waiting. For sorting and reports only; never read a hold from it. Strings duplicate the flag … |
| `ESS_Signature_Image__c` | ESS Signature Image | LongTextArea | length 131072; visibleLines 3 | Stores the blob for the signature captured on device during an ESS submission. |
| `ESS_Signer_Name__c` | ESS Signer Name | Text | length 255 | Name of the ESS signer. |
| `ESS_Signer_Title__c` | ESS Signer Title | Text | length 255 | Title of the ESS Signer. |
| `ESS_Status__c` | ESS Status | Picklist | values: `New` · `Incomplete` · `Submitted` · `PO Pending` · `PO Discrepancy` · `PO Processed` · `ESS Closed` · `Discard` · `Inventory Discrepancy` · `Need Rep Response` · `Pending Approval` · `Pending Complaint Submission` · `Pending Customer Setup`; restricted | Where the electronic sticker sheet has reached in its lifecycle, from first capture through billing to closure. Each value has its own exit criteria. |
| `FIM_Diff_Report__c` | FIM Diff Report | Html | length 131072; visibleLines 10 | The formatted difference report produced for this execution, showing expected against counted. |
| `FSO_Review_Owner__c` | FSO Review Owner | Lookup | → `User` (rel `FSO_Review_Owner`); onDelete SetNull | The back-office person handling everything EXCEPT billing on this ESS (replenishment, discrepancy, new hospital, complaint, address). They add themselves from their team's Unclaimed Non-Billing list. Back office keying … |
| `FSO_Team__c` | FSO Team | Text | length 255 | The back-office team that works this ESS: East, Central or West (Canada reps sit under West). Stamped at submit from the rep's Field Inventory Contact (Contact.FSO_Team__c), the source the legacy ESS reads. Blank when t… |
| `Has_Been_Split__c` | Has Been Split | Checkbox | default `false` | Checks if an ESS Type Visit has been split |
| `Has_Complaint_Pending__c` | Pending Complaint | Checkbox | default `false` | Indicator 3. A complaint device is on the ESS and the AssurX complaint is not yet filed. Holds ZTA/ZTR. Back office unticks by hand. |
| `Has_Inventory_Discrepancy__c` | Inventory Discrepancy | Checkbox | default `false` | Indicator 1. Set by the ESS submit handler; cleared only by Release Replenishment - inventory. Holds ZTB (whole ESS) and ZTA/ZTR. Read-only for every human. |
| `Has_New_Hospital__c` | New Customer Setup | Checkbox | default `false` | Indicates that a new hospital was added during the ESS creation, which will need vetting and customer setup process to be initiated. |
| `Has_Pending_Address_Review__c` | Pending Review | Checkbox | default `false` | Indicator 4. A replenishment line carries an address not yet in SAP. Set by the ESS submit handler; cleared only by Release Replenishment - new address or the split recompute. The lines hold, not this flag. Read-only fo… |
| `Hospital_Address__c` | Hospital Address | Address |  | Holds the address of the new hospital added as part of ESS creation. |
| `Hospital_Name__c` | Hospital Name | Text | length 255 | The hospital or facility the case took place at, recorded as free text. |
| `Is_My_ESS_Visit__c` | Is_My_ESS_Visit | Text | formula `IF(VisitorId = $User.Id, "Yes", "No")` | Shows whether the current user is the Visit Owner or the Primary Resource Visitor. |
| `MRN_Number__c` | MRN Number | Text | length 255 | MRN Number to store only if customer required and optional |
| `PIM_Hospital__c` | PIM Hospital | Text | formula `IF(AND(Has_New_Hospital__c, NOT(ISBLANK(Hospital_Name__c))), Hospital_Name__c, Account.Name)` | The hospital as notifications name it: the typed name for a new hospital, else the account. A Lightning email template cannot branch or follow a lookup, so it merges this. |
| `Patient_Date_of_Birth__c` | Patient Date of Birth | Date |  | Patient Date of Birth to store only if customer required and optional |
| `Patient_Information__c` | Patient Information | Text | length 255 |  |
| `Patient_Name__c` | Patient Name | Text | length 255 | Patient name to store only if customer required and optional |
| `SAP_Reference_Number__c` | SAP Reference Number | Text | formula `IF(VisitType.Name = 'Electronic Sticker Sheet' , 'Pen_ESS-'+Name, 'Pen_Audit-'+Name)` | A field to be used for integration purposes so that SAP can uniquely identify visits in Salesforce based on business process module (ESS vs Audit) |
| `Split_By__c` | Split By | Lookup | → `User` (rel `Visits`); onDelete SetNull |  |
| `Split_Date__c` | Split Date | DateTime |  | Date and Time of the split |
| `Started_Offline__c` | Started Offline | Checkbox | default `false` | Checked if this ESS was first executed/started on offline app. |
| `Started_Online__c` | Started Online | Checkbox | default `false` | Checked if this ESS was first executed/started on online. |
| `Status__c` | Status | Picklist | values: `Incomplete` · `New` · `Request Initiated` · `Inventory Received` · `Action Required` · `Transfer Approved` · `Complete` · `Rejected` · `Submitted` · `Pending Complaint Submission` · `Inventory Discrepancy` · `Pending Customer Setup` · `Pending Approval` · `Need Rep Response` · `Inventory transfer completed` · `PO Pending Order Created` · `PO Pending` · `PO Discrepancy` · `Replenishment Pending` · `Bill Only PO Submitted/Received` · `Bill Only PO processed` · `SS/WO closed` · `PO Processed` · `ESS Closed` · `Discrepant` · `PO Processed &amp; IM Closed` · `Discard` · `Inventory Transferred` · `PO Received` · `Replenishment Completed` | Lifecycle status of the execution as recorded by the legacy process. Retained for migration reference; the current lifecycle is the electronic sticker sheet status. |
| `Submitted_In_Offline_Mode__c` | Submitted In Offline Mode | Checkbox | default `false` | This must be checked if a rep submitted the ess only from offline mode. |
| `Visit_Date__c` | Visit Date | Date | **required** | The date the case/audit took place. SAP requires it on the billing document for ESS; must be filled in for audits too. |
| `Visit_Submitted_Date__c` | Visit Submitted Date | Date |  | Captures the Submitted Date of a Visit |

**Validation rules:**

| Rule | Active | Condition | Message |
|---|---|---|---|
| `PIM_FSO_Team_Values` | true | `AND(   NOT(ISBLANK(FSO_Team__c)),   FSO_Team__c <> "East",   FSO_Team__c <> "Central",   FSO_Team__c <> "West" )` | FSO Team must be East, Central or West (Canada is West), or blank. |

**List views:** `ESS_Central_Unclaimed_Billing`, `ESS_Central_Unclaimed_NonBilling`, `ESS_East_Unclaimed_Billing`, `ESS_East_Unclaimed_NonBilling`, `ESS_In_Progress`, `ESS_Inventory_Discrepancy`, `ESS_Needing_Attention`, `ESS_New`, `ESS_New_Customer_Setup`, `ESS_No_Team_Unclaimed`, `ESS_Pending_Review`, `ESS_West_Unclaimed_Billing`, `ESS_West_Unclaimed_NonBilling`, `ESS_completed`


---

## Part 9 — Security Model Reference (generated from metadata)

### Permission set groups (personas)

| Group | Label | Included permission sets | Muting PS | Description |
|---|---|---|---|---|
| `PIM_AD` | PIM_AD | `PIM_Base_Access`, `PIM_ESS_Approval_Read`, `PIM_Inventory_HalfEdit`, `PIM_Order_LineDelete`, `force__ActionPlans`, `force__HealthCloudStarter`, `force__IndustriesVisit`, `force__MobileOfflineAppPlusUser` |  | Area Director (field sales). Decides the ESS approvals routed to them. |
| `PIM_ATM` | PIM_ATM | `PIM_Base_Access`, `PIM_ESS_Approval_Read`, `PIM_Inventory_HalfEdit`, `PIM_Order_LineDelete`, `force__ActionPlans`, `force__HealthCloudStarter`, `force__IndustriesVisit`, `force__MobileOfflineAppPlusUser` |  | Associate Territory Manager (field sales). |
| `PIM_BOAdmin` | PIM_BOAdmin | `CSFO`, `PIM_Back_Office_App`, `PIM_Back_Office_ESS`, `PIM_Base_Access`, `PIM_ESS_Approval_Read`, `PIM_ESS_Create_Back_Office`, `PIM_Inventory_Edit`, `PIM_Inventory_Read`, `PIM_Inventory_ViewAll`, `PIM_Log_Edit`, `PIM_MyDeliveries`, `PIM_Order_Edit`, `PIM_Order_ViewAll`, `PIM_Recon_Read`, `PIM_Recon_ViewAll`, `force__ActionPlans`, `force__HealthCloudStarter`, `force__IndustriesVisit` |  | Back-office admin (Field Support Ops). The same permission sets as PIM_BackOffice today. |
| `PIM_BackOffice` | PIM_BackOffice | `PIM_Back_Office_App`, `PIM_Back_Office_ESS`, `PIM_Base_Access`, `PIM_ESS_Approval_Read`, `PIM_Inventory_Edit`, `PIM_Inventory_Read`, `PIM_Inventory_ViewAll`, `PIM_Log_Edit`, `PIM_MyDeliveries`, `PIM_Order_Edit`, `PIM_Order_ViewAll`, `PIM_Recon_Read`, `PIM_Recon_ViewAll`, `force__ActionPlans`, `force__HealthCloudStarter`, `force__IndustriesVisit` |  | Back office (Field Support Ops). Works submitted ESS on the desktop. |
| `PIM_Clinical` | PIM_Clinical | `PIM_Base_Access`, `PIM_ESS_Approval_Read`, `PIM_Inventory_HalfEdit`, `PIM_Order_LineDelete`, `force__ActionPlans`, `force__HealthCloudStarter`, `force__IndustriesVisit`, `force__MobileOfflineAppPlusUser` |  | Clinical Specialist (field sales). |
| `PIM_FSO` | PIM_FSO | `PIM_Base_Access`, `PIM_Inventory_Read`, `PIM_Order_Read`, `PIM_Recon_Read`, `force__ActionPlans`, `force__HealthCloudStarter`, `force__IndustriesVisit` | PIM_FSO_ReadOnly | Field support viewer. Not the Field Support Ops back-office team, who use PIM_BackOffice. |
| `PIM_ITAdminBSA` | PIM_ITAdminBSA | `PIM_Audit_Recon_Config`, `PIM_Back_Office_App`, `PIM_Back_Office_ESS`, `PIM_Base_Access`, `PIM_ESS_Approval_Read`, `PIM_Inventory_Edit`, `PIM_Inventory_Read`, `PIM_Inventory_ViewAll`, `PIM_Log_Edit`, `PIM_MyDeliveries`, `PIM_Order_Edit`, `PIM_Order_ViewAll`, `PIM_Recon_Edit`, `PIM_Recon_ViewAll`, `force__ActionPlans`, `force__HealthCloudStarter`, `force__IndustriesVisit` |  | IT Admin / BSA. The same permission sets as PIM_BackOffice today. |
| `PIM_RM` | PIM_RM | `PIM_Base_Access`, `PIM_ESS_Approval_Read`, `PIM_Inventory_HalfEdit`, `PIM_Order_LineDelete`, `force__ActionPlans`, `force__HealthCloudStarter`, `force__IndustriesVisit`, `force__MobileOfflineAppPlusUser` |  | Regional Manager (field sales). |
| `PIM_Recon` | PIM_Recon | `PIM_Back_Office_App`, `PIM_Base_Access`, `PIM_Inventory_HalfEdit`, `PIM_Order_Read`, `PIM_Order_ViewAll`, `PIM_Recon_LineDelete`, `PIM_Recon_ViewAll`, `force__ActionPlans`, `force__HealthCloudStarter`, `force__IndustriesVisit` |  | Reconciliation (field recon). |
| `PIM_ReconAdmin` | PIM_ReconAdmin | `PIM_Audit_Recon_Config`, `PIM_Back_Office_App`, `PIM_Base_Access`, `PIM_Inventory_Read`, `PIM_Inventory_ViewAll`, `PIM_Order_ViewAll`, `PIM_Recon_Edit`, `PIM_Recon_ViewAll`, `force__ActionPlans`, `force__HealthCloudStarter`, `force__IndustriesVisit` |  | Reconciliation admin. |
| `PIM_SalesOps` | PIM_SalesOps | `PIM_Back_Office_App`, `PIM_Base_Access`, `PIM_ESS_Approval_Read`, `PIM_Inventory_Read`, `PIM_Inventory_ViewAll`, `PIM_MyDeliveries`, `PIM_Order_Edit`, `PIM_Order_ViewAll`, `PIM_Recon_Read`, `PIM_Recon_ViewAll`, `force__ActionPlans`, `force__HealthCloudStarter`, `force__IndustriesVisit` | PIM_SalesOps_ReadOnly | Sales Ops. |
| `PIM_TM` | PIM_TM | `PIM_Base_Access`, `PIM_ESS_Approval_Read`, `PIM_Inventory_Read`, `PIM_MyDeliveries`, `PIM_Order_LineDelete`, `force__ActionPlans`, `force__HealthCloudStarter`, `force__IndustriesVisit`, `force__MobileOfflineAppPlusUser` |  | Territory Manager (field sales). |

### Persona × permission set matrix

| Permission set | AD | ATM | BOAdmin | BackOffice | Clinical | FSO | ITAdminBSA | RM | Recon | ReconAdmin | SalesOps | TM |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| `PIM_API_Integration_Permissions` |  |  |  |  |  |  |  |  |  |  |  |  |
| `PIM_Back_Office_ESS` |  |  | ✔ | ✔ |  |  | ✔ |  |  |  |  |  |
| `PIM_Base_Access` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| `PIM_Build_Access` |  |  |  |  |  |  |  |  |  |  |  |  |
| `PIM_ESS_Approval_Read` | ✔ | ✔ | ✔ | ✔ | ✔ |  | ✔ | ✔ |  |  | ✔ | ✔ |
| `PIM_ESS_Create_Back_Office` |  |  | ✔ |  |  |  |  |  |  |  |  |  |
| `PIM_Inventory_Edit` |  |  | ✔ | ✔ |  |  | ✔ |  |  |  |  |  |
| `PIM_Inventory_HalfEdit` | ✔ | ✔ |  |  | ✔ |  |  | ✔ | ✔ |  |  |  |
| `PIM_Inventory_Read` |  |  | ✔ | ✔ |  | ✔ | ✔ |  |  | ✔ | ✔ | ✔ |
| `PIM_Inventory_ViewAll` |  |  | ✔ | ✔ |  |  | ✔ |  |  | ✔ | ✔ |  |
| `PIM_Log_Edit` |  |  | ✔ | ✔ |  |  | ✔ |  |  |  |  |  |
| `PIM_MyDeliveries` |  |  | ✔ | ✔ |  |  | ✔ |  |  |  | ✔ | ✔ |
| `PIM_Order_Edit` |  |  | ✔ | ✔ |  |  | ✔ |  |  |  | ✔ |  |
| `PIM_Order_LineDelete` | ✔ | ✔ |  |  | ✔ |  |  | ✔ |  |  |  | ✔ |
| `PIM_Order_Read` |  |  |  |  |  | ✔ |  |  | ✔ |  |  |  |
| `PIM_Order_ViewAll` |  |  | ✔ | ✔ |  |  | ✔ |  | ✔ | ✔ | ✔ |  |
| `PIM_Recon_Edit` |  |  |  |  |  |  | ✔ |  |  | ✔ |  |  |
| `PIM_Recon_LineDelete` |  |  |  |  |  |  |  |  | ✔ |  |  |  |
| `PIM_Recon_Read` |  |  | ✔ | ✔ |  | ✔ |  |  |  |  | ✔ |  |
| `PIM_Recon_ViewAll` |  |  | ✔ | ✔ |  |  | ✔ |  | ✔ | ✔ | ✔ |  |
| `Test_Data_Prism` |  |  |  |  |  |  |  |  |  |  |  |  |

**Permission sets referenced by groups but NOT in the package (must already exist in the target org):** `CSFO`, `PIM_Audit_Recon_Config`, `PIM_Back_Office_App`, `force__ActionPlans`, `force__HealthCloudStarter`, `force__IndustriesVisit`, `force__MobileOfflineAppPlusUser`

### Permission sets — detail


#### `PIM_API_Integration_Permissions` — PIM API Integration Permissions

_This integration permission set grants Modify All Data and lists 671 objects across the whole source org; only the 20 objects defined in this package are shown._

| Object | Read | Create | Edit | Delete | View All | Modify All |
|---|---|---|---|---|---|---|
| `Address` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| `ApprovalWorkItem` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| `ESS_Submitted__e` | ✔ | ✔ |  |  |  |  |
| `Location` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| `Non_Serialized_Product__c` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| `Order` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| `PIM_ESS_Replenishment_Approval__c` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| `PIM_Error_Log_Event__e` | ✔ | ✔ |  |  |  |  |
| `PIM_Integration_Log_Event__e` | ✔ | ✔ |  |  |  |  |
| `PIM_Integration_Log__c` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| `PIM_Log_Entry__c` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| `PIM_Notification__e` | ✔ | ✔ |  |  |  |  |
| `Product2` | ✔ | ✔ | ✔ | ✔ |  |  |
| `ProductItem` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| `ProductRequest` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| `ProductTransfer` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| `Scan_Line__c` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| `SerializedProduct` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| `Shipment` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| `Visit` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |

Field permissions: 225 editable, 31 read-only.
<details><summary>Editable fields</summary>

`Address.C_O__c`, `Address.Full_Name__c`, `Address.Phone_Number__c`, `Address.Primary_Rep__c`, `Address.SAP_Business_Partner__c`, `Address.Ship_To_Name__c`, `Address.Ship_To_Type__c`, `Address.Unit_or_Apt__c`, `Address.User__c`, `Address.Vetting_Status__c`, `Location.Account__c`, `Location.Area_Director__c`, `Location.Average_Discrepancy_Rate__c`, `Location.Average_Qtrly_Discrepancy_Rate__c`, `Location.CloseDate`, `Location.Consignment_Type__c`, `Location.ConstructionEndDate`, `Location.ConstructionStartDate`, `Location.Description`, `Location.Domain__c`, `Location.DrivingDirections`, `Location.Franchise__c`, `Location.Has_Expired_Inventory__c`, `Location.Is_Active__c`, `Location.Location`, `Location.LocationLevel`, `Location.Location_Domain__c`, `Location.Location_ID__c`, `Location.OpenDate`, `Location.Owner_Segment__c`, `Location.ParentLocationId`, `Location.Penumbra_Account_Number__c`, `Location.Plant__c`, `Location.PossessionDate`, `Location.Regional_Manager__c`, `Location.RemodelEndDate`, `Location.RemodelStartDate`, `Location.Scan_Rate_Quarterly__c`, `Location.Scan_Rate__c`, `Location.Segment__c`, `Location.TimeZone`, `Location.VisitorAddressId`, `Non_Serialized_Product__c.Batch_Status__c`, `Non_Serialized_Product__c.Catalog__c`, `Non_Serialized_Product__c.Committed_Quantity__c`, `Non_Serialized_Product__c.Consignment_Type__c`, `Non_Serialized_Product__c.Expiration_Date__c`, `Non_Serialized_Product__c.External_Id__c`, `Non_Serialized_Product__c.Franchise__c`, `Non_Serialized_Product__c.IsActive__c`, `Non_Serialized_Product__c.Item_Description__c`, `Non_Serialized_Product__c.Item_Number__c`, `Non_Serialized_Product__c.Last_Synced__c`, `Non_Serialized_Product__c.Lot_Number__c`, `Non_Serialized_Product__c.Plant__c`, `Non_Serialized_Product__c.Product__c`, `Non_Serialized_Product__c.Quantity__c`, `Non_Serialized_Product__c.SAP_Last_Changed__c`, `Non_Serialized_Product__c.Segment__c`, `Non_Serialized_Product__c.Sold_To__c`, `Non_Serialized_Product__c.Special_Stock_Indicator__c`, `Non_Serialized_Product__c.Storage_Location__c`, `Non_Serialized_Product__c.Version__c`, `OrderItem.Has_Photo_Attached__c`, `OrderItem.Shipping_Methods__c`, `OrderItem.Version_SKU_Product__c`, `OrderItem.has_new_address__c`, `PIM_Integration_Log__c.Failure_Reason__c`, `PIM_Integration_Log__c.SAP_Document__c`, `PIM_Integration_Log__c.Sent_Date__c`, `PIM_Integration_Log__c.Status__c`, `Product2.Added_On__c`, `Product2.AvailabilityDate`, `Product2.Band_Quantity__c`, `Product2.BarCodeImageURL__c`, `Product2.BasedOnId`, `Product2.Block_ESS_Auto_Replenishment__c`, `Product2.CanUseQuantitySchedule`, `Product2.CanUseRevenueSchedule`, `Product2.Catalog__c`, `Product2.Category_Search__c`, `Product2.Category__c`, `Product2.Current_Integration_Log__c`, `Product2.Description`, `Product2.DiscontinuedDate`, `Product2.DisplayUrl`, `Product2.EndOfLifeDate`, `Product2.ExternalDataSourceId`, `Product2.ExternalId`, `Product2.Family`, `Product2.Flash_Length__c`, `Product2.Franchise__c`, `Product2.GTIN__c`, `Product2.HCA_SIN__c`, `Product2.HCPCS__c`, `Product2.Hardware_Product__c`, `Product2.HelpText`, `Product2.IsAssetizable`, `Product2.IsSoldOnlyWithOtherProds`, `Product2.Item_Number__c`, `Product2.Item_Type__c`, `Product2.Last_Integration_Log__c`, `Product2.Material_Status__c`, `Product2.Maximum_Quantity__c`, `Product2.PEN_Catalog_Number__c`, `Product2.Pack_Family__c`, `Product2.Parent_Product__c`, `Product2.Pricing_Product_Type__c`, `Product2.ProductCode`, `Product2.Product_Category__c`, `Product2.Product_Hierarchy__c`, `Product2.Product_Line__c`, `Product2.Product_Segment__c`, `Product2.Product_Type__c`, `Product2.QuantityUnitOfMeasure`, `Product2.SAP_Material_Code__c`, `Product2.SBQQ__AssetAmendmentBehavior__c`, `Product2.SBQQ__AssetConversion__c`, `Product2.SBQQ__BatchQuantity__c`, `Product2.SBQQ__BillingFrequency__c`, `Product2.SBQQ__BillingType__c`, `Product2.SBQQ__BlockPricingField__c`, `Product2.SBQQ__ChargeType__c`, `Product2.SBQQ__Component__c`, `Product2.SBQQ__CompoundDiscountRate__c`, `Product2.SBQQ__ConfigurationEvent__c`, `Product2.SBQQ__ConfigurationFieldSet__c`, `Product2.SBQQ__ConfigurationFields__c`, `Product2.SBQQ__ConfigurationFormTitle__c`, `Product2.SBQQ__ConfigurationType__c`, `Product2.SBQQ__ConfigurationValidator__c`, `Product2.SBQQ__ConfiguredCodePattern__c`, `Product2.SBQQ__ConfiguredDescriptionPattern__c`, `Product2.SBQQ__CostEditable__c`, `Product2.SBQQ__CostSchedule__c`, `Product2.SBQQ__CustomConfigurationPage__c`, `Product2.SBQQ__CustomConfigurationRequired__c`, `Product2.SBQQ__CustomerCommunityAvailability__c`, `Product2.SBQQ__DefaultPricingTable__c`, `Product2.SBQQ__DefaultQuantity__c`, `Product2.SBQQ__DescriptionLocked__c`, `Product2.SBQQ__DiscountCategory__c`, `Product2.SBQQ__DiscountSchedule__c`, `Product2.SBQQ__DynamicPricingConstraint__c`, `Product2.SBQQ__EnableLargeConfiguration__c`, `Product2.SBQQ__ExcludeFromMaintenance__c`, `Product2.SBQQ__ExcludeFromOpportunity__c`, `Product2.SBQQ__ExternallyConfigurable__c`, `Product2.SBQQ__GenerateContractedPrice__c`, `Product2.SBQQ__HasConfigurationAttributes__c`, `Product2.SBQQ__HasConsumptionSchedule__c`, `Product2.SBQQ__Hidden__c`, `Product2.SBQQ__HidePriceInSearchResults__c`, `Product2.SBQQ__IncludeInMaintenance__c`, `Product2.SBQQ__NewQuoteGroup__c`, `Product2.SBQQ__NonDiscountable__c`, `Product2.SBQQ__NonPartnerDiscountable__c`, `Product2.SBQQ__OptionLayout__c`, `Product2.SBQQ__OptionSelectionMethod__c`, `Product2.SBQQ__Optional__c`, `Product2.SBQQ__PriceEditable__c`, `Product2.SBQQ__PricingGuidance__c`, `Product2.SBQQ__PricingMethodEditable__c`, `Product2.SBQQ__PricingMethod__c`, `Product2.SBQQ__ProductPictureID__c`, `Product2.SBQQ__QuantityEditable__c`, `Product2.SBQQ__QuantityScale__c`, `Product2.SBQQ__ReconfigurationDisabled__c`, `Product2.SBQQ__RenewalProduct__c`, `Product2.SBQQ__SortOrder__c`, `Product2.SBQQ__Specifications__c`, `Product2.SBQQ__SubscriptionBase__c`, `Product2.SBQQ__SubscriptionCategory__c`, `Product2.SBQQ__SubscriptionPercent__c`, `Product2.SBQQ__SubscriptionPricing__c`, `Product2.SBQQ__SubscriptionTarget__c`, `Product2.SBQQ__SubscriptionTerm__c`, `Product2.SBQQ__SubscriptionType__c`, `Product2.SBQQ__TaxCode__c`, `Product2.SBQQ__Taxable__c`, `Product2.SBQQ__TermDiscountLevel__c`, `Product2.SBQQ__TermDiscountSchedule__c`, `Product2.SBQQ__UpgradeCredit__c`, `Product2.SBQQ__UpgradeRatio__c`, `Product2.SBQQ__UpgradeSource__c`, `Product2.SBQQ__UpgradeTarget__c`, `Product2.Sales_Region__c`, `Product2.Segment__c`, `Product2.Sheath_Length__c`, `Product2.Show_in_Quote__c`, `Product2.Standard_Cost__c`, `Product2.StockKeepingUnit`, `Product2.Subcategory_Search__c`, `Product2.Subcategory__c`, `Product2.UNSPSC__c`, `Product2.UnitOfMeasureId`, `Product2.Variety_Pack_Lengths__c`, `Product2.Version__c`, `Product2.Warranty_Term__c`, `ProductRequest.SAP_Ship_To_Number__c`, `ProductRequest.ZTB_Order_Number__c`, `ProductRequestLineItem.SAP_Item_Number__c`, `Scan_Line__c.Sync_Status__c`, `SerializedProduct.External_Id__c`, `SerializedProduct.Segment__c`, `Shipment.Product_Request__c`, `Shipment.SAP_Delivery_Number__c`, `Shipment.SAP_Handling_Unit__c`, `Visit.CFSO__c`, `Visit.CSR__c`, `Visit.Case_Detail_Note__c`, `Visit.Complaint_Case_ID__c`, `Visit.Discard_Reason__c`, `Visit.Discrepancy_Quantity__c`, `Visit.Disposition_Status__c`, `Visit.Domain__c`, `Visit.ESS_Status__c`, `Visit.FIM_Diff_Report__c`, `Visit.FSO_Review_Owner__c`, `Visit.FSO_Team__c`, `Visit.Hospital_Name__c`, `Visit.Ready_to_Archieve__c`, `Visit.Report_Created__c`, `Visit.Status__c`, `Visit.Total_Scanned__c`
</details>
<details><summary>Read-only fields</summary>

`Order.has_new_address__c`, `OrderItem.Needs_Approval__c`, `PIM_Integration_Log__c.Business_Process_Name__c`, `PIM_Integration_Log__c.Linked_Reference__c`, `PIM_Integration_Log__c.Retry__c`, `Product2.BarCodeURL__c`, `Product2.BarCode__c`, `Product2.Current_Integration_Date__c`, `Product2.Current_Integration_Status__c`, `Product2.Price_Hidden__c`, `Product2.Show_Product__c`, `ProductRequest.ESS_Visit__c`, `ProductRequest.Order__c`, `ProductRequestLineItem.Order_Product__c`, `Scan_Line__c.Catalog__c`, `Scan_Line__c.Expiration_Date__c`, `Scan_Line__c.Is_Reason_Row__c`, `Scan_Line__c.Item_Number__c`, `Scan_Line__c.Lot_Number__c`, `Scan_Line__c.Recon_Line__c`, `Scan_Line__c.SAP_Header_Text__c`, `Scan_Line__c.SAP_Movement_Reason__c`, `Scan_Line__c.SAP_Movement_Type__c`, `Scan_Line__c.Serial_Number__c`, `Scan_Line__c.Variance_Reason__c`, `Visit.Created_By_Back_Office__c`, `Visit.Has_Been_Split__c`, `Visit.SAP_Order_Reason__c`, `Visit.SAP_Reference_Number__c`, `Visit.Split_By__c`, `Visit.Split_Date__c`
</details>

System permissions: `ApiEnabled`, `AssignTopics`, `ConnectOrgToEnvironmentHub`, `ConvertLeads`, `CreateCustomizeDashboards`, `CreateCustomizeFilters`, `CreateCustomizeReports`, `CreateDashboardFolders`, `CreateReportFolders`, `CreateTopics`, `DeleteTopics`, `EditEvent`, `EditMyDashboards`, `EditMyReports`, `EditPublicDocuments`, `EditPublicFilters`, `EditPublicTemplates`, `EditTask`, `EditTopics`, `ImportLeads`, `ManageCategories`, `ManageDashbdsInPubFolders`, `ManageNetworks`, `ManageQuotas`, `ManageReportsInPubFolders`, `ModifyAllData`, `ModifyMetadata`, `OverrideForecasts`, `RunReports`, `SolutionImport`, `TransferAnyEntity`, `TransferAnyLead`, `UseAnyApiAuth`, `UseTeamReassignWizards`, `ViewAllData`, `ViewAllForecasts`, `ViewEventLogFiles`, `ViewPublicDashboards`, `ViewPublicReports`, `ViewRoles`, `ViewSetup`, `ViewSetupAuditTrail`

Record types visible: `Product2.Demo`, `Product2.Interventional`, `Product2.REAL`, `Product2.Version_SKU`


#### `PIM_Back_Office_ESS` — PIM_Back_Office_ESS

> Create an Electronic Sticker Sheet on behalf of a rep, from a paper sheet. Desktop, online only. Carries PIM_Back_Office_ESS_Create, plus Modify All on Visit, Order and OrderItem because the creator is never the owner of what they create.

| Object | Read | Create | Edit | Delete | View All | Modify All |
|---|---|---|---|---|---|---|
| `Account` | ✔ |  |  |  | ✔ |  |
| `Address` | ✔ |  | ✔ | ✔ | ✔ | ✔ |
| `Location` | ✔ |  |  |  | ✔ |  |
| `Order` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| `Scan_Line__c` | ✔ | ✔ |  |  |  |  |
| `Visit` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |

Field permissions: 8 editable, 41 read-only.
<details><summary>Editable fields</summary>

`Account.AccountNumber`, `Address.C_O__c`, `Address.SAP_Business_Partner__c`, `Address.Vetting_Status__c`, `Visit.CFSO__c`, `Visit.ESS_Status__c`, `Visit.FSO_Review_Owner__c`, `Visit.FSO_Team__c`
</details>
<details><summary>Read-only fields</summary>

`Location.Is_Ineligible_For_Audits__c`, `Order.Visit__c`, `OrderItem.Catalog__c`, `OrderItem.Has_Photo_Attached__c`, `OrderItem.Is_Scanned__c`, `OrderItem.Is_Unknown_Barcode__c`, `OrderItem.LineItem_Owner__c`, `OrderItem.Lot_Number__c`, `OrderItem.Material_Code_SKU__c`, `OrderItem.Needs_Approval__c`, `OrderItem.PIM_Approval_Comment__c`, `OrderItem.PIM_Approval_Status__c`, `OrderItem.PIM_ESS_Replenishment_Approval__c`, `OrderItem.Reason_For_Charge__c`, `OrderItem.Replenish_Item__c`, `OrderItem.Replenishment_Address_Ref__c`, `OrderItem.Replenishment_Address__c`, `OrderItem.Scanned_Barcode_Number__c`, `OrderItem.Ship_To_SAP_Number__c`, `OrderItem.Shipping_Methods__c`, `OrderItem.TS_Location__c`, `OrderItem.TS_Location_number__c`, `OrderItem.Unrecognized_Inventory__c`, `OrderItem.Version_SKU_Product__c`, `OrderItem.Version__c`, `OrderItem.has_new_address__c`, `Visit.Account_Name__c`, `Visit.Created_By_Back_Office__c`, `Visit.ESS_Signature_Image__c`, `Visit.ESS_Signer_Name__c`, `Visit.ESS_Signer_Title__c`, `Visit.Has_Been_Split__c`, `Visit.Hospital_Address__c`, `Visit.Hospital_Name__c`, `Visit.PIM_Hospital__c`, `Visit.PIM_Owner_Name__c`, `Visit.PIM_SAP_ZTR_Numbers__c`, `Visit.Patient_Information__c`, `Visit.Split_By__c`, `Visit.Split_Date__c`, `Visit.Visit_Submitted_Date__c`
</details>

Apex class access: `PIM_BackOfficeESSController`, `PIM_BackOfficeEssCreateController`, `PIM_BackOfficeNotificationService`, `PIM_BackOfficeUserSelector`, `PIM_ESSReleaseController`, `PIM_ESSVisitService`, `PIM_ESS_ReportController`, `PIM_ESS_SplitController`, `PIM_EssAddProductsController`, `PIM_EssMyInventoryController`, `PIM_EssPricingController`, `PIM_RegeneratePDF`

Custom permissions: `PIM_Back_Office_ESS_Create`

System permissions: `EditTask`, `EmailSingle`

Tabs: `PIM_Back_Office_ESS=Visible`, `PIM_Back_Office_ESS_Complete=Visible`

VF pages: `PIM_ESS_SummaryReport`


#### `PIM_Base_Access` — PIM_Base_Access

> Baseline access assigned to every persona: run reports and the Location, Order and Visit tabs. Grants no object or field access.

| Object | Read | Create | Edit | Delete | View All | Modify All |
|---|---|---|---|---|---|---|
| `Account` | ✔ |  |  |  |  |  |
| `Audit_Submitted__e` | ✔ | ✔ |  |  |  |  |
| `Contact` | ✔ |  |  |  |  |  |
| `ESS_Submitted__e` | ✔ | ✔ |  |  |  |  |
| `PIM_Error_Log_Event__e` | ✔ | ✔ |  |  |  |  |
| `PIM_Integration_Log_Event__e` | ✔ | ✔ |  |  |  |  |
| `Product2` | ✔ |  |  |  |  |  |

Field permissions: 8 editable, 410 read-only.
<details><summary>Editable fields</summary>

`AccountTeamMember.Primary__c`, `OrderItem.Version_SKU_Product__c`, `OrderItem.Version__c`, `User.LFC_FIM_User__c`, `Visit.Has_New_Hospital__c`, `Visit.MRN_Number__c`, `Visit.Patient_Date_of_Birth__c`, `Visit.Patient_Name__c`
</details>
<details><summary>Read-only fields</summary>

`Account.AccSyncedToInt__c`, `Account.AccountNumber`, `Account.AccountSource`, `Account.Account_18_Digit_ID__c`, `Account.Account_Bill_Address_Key__c`, `Account.Account_Key__c`, `Account.Account_Level__c`, `Account.Account_Number__c`, `Account.Account_Owner_Email__c`, `Account.Account_Owner_Role__c`, `Account.Account_Ship_Address_Key__c`, `Account.Account_Short_Name__c`, `Account.Account_Status__c`, `Account.Agiloft_ID__c`, `Account.AnnualRevenue`, `Account.Anything_else_you_would_like_us_to_know__c`, `Account.Application_Product_Status__c`, `Account.Association__c`, `Account.BAA_Completion_Date__c`, `Account.BAA_Completion__c`, `Account.BillingAddress`, `Account.Billing_St_Address_Line_1__c`, `Account.Billing_St_Address_Line_2__c`, `Account.Billing_St_Address_Line_3__c`, `Account.Breach_Notification_Period__c`, `Account.Care_Specialist_Email__c`, `Account.Care_Specialist_ID__c`, `Account.Care_Specialist_Manager__c`, `Account.Care_Specialist_Name__c`, `Account.Care_Specialist_RSM_ERP_ID__c`, `Account.Category__c`, `Account.Child_IDN__c`, `Account.Clinical_Specialist__c`, `Account.Company_Code__c`, `Account.Competitive_Status_Lightning_Flash__c`, `Account.Conditions_Treated__c`, `Account.Contact__c`, `Account.Corporate_Group__c`, `Account.Credit_Check_Result__c`, `Account.CurrentUserId__c`, `Account.Customer_Group_1__c`, `Account.Customer_Group__c`, `Account.Customer_Identifier__c`, `Account.Customer_Type__c`, `Account.DHC_Company_Status__c`, `Account.Date_of_First_DSA_by_CS__c`, `Account.Date_of_First_DSA_by_TDS__c`, `Account.Department__c`, `Account.Deployment_Type__c`, `Account.Description`, `Account.Developer_Portal__c`, `Account.Developer_Status__c`, `Account.Development_Group__c`, `Account.Disable_Inherited_Pricing__c`, `Account.Discount_Eligible__c`, `Account.Discount_Tenure_in_Months_Content__c`, `Account.Discount_Tenure_in_Months__c`, `Account.Discount_on_Hardware__c`, `Account.Distributor__c`, `Account.Division__c`, `Account.Do_Not_Discount_Activities__c`, `Account.Do_Not_Wipeout_Discount__c`, `Account.Does_this_account_train_fellows__c`, `Account.Domain__c`, `Account.EDS_Id__c`, `Account.EDS_Profile_URL__c`, `Account.Edgewise_ID__c`, `Account.Educational_programs__c`, `Account.Estimated_Release_Date__c`, `Account.Facility_Purchased__c`, `Account.Fax`, `Account.Field_Inventory_Type__c`, `Account.First_DSA_Clinical_Specialist__c`, `Account.First_DSA_Therapy_Development_Specialist__c`, `Account.GLN__c`, `Account.HCA_ID__c`, `Account.Hardware_Discount__c`, `Account.HasFirstOrderShipped__c`, `Account.HasLeadTherapist__c`, `Account.HasStandardTherapist__c`, `Account.Has_Contact__c`, `Account.Health_System_Name__c`, `Account.Hold__c`, `Account.How_is_your_product_designed__c`, `Account.How_is_your_product_distributed__c`, `Account.IDN_Network_EDS_Id__c`, `Account.IDN__c`, `Account.IT_approval_completion_Date__c`, `Account.IT_approval_completion__c`, `Account.Inactive_Date__c`, `Account.Industry`, `Account.Integration_Message__c`, `Account.Integration_pending__c`, `Account.IsExcludedFromRealign`, `Account.Is_Contract_Overriden__c`, `Account.Is_Customer_Identifier_need_change__c`, `Account.Is_Password_Reset_Email_Sent__c`, `Account.Is_trial_eligible__c`, `Account.Jigsaw`, `Account.Journey_Email_Sent__c`, `Account.Journey_Status__c`, `Account.Kits_Purchased__c`, `Account.Last_SAP_Download_Date__c`, `Account.Last_SAP_Downloaded_By__c`, `Account.LegalName__c`, `Account.Legal_Address__c`, `Account.Legal_Name__c`, `Account.Logged_User_Segment__c`, `Account.Manager_Id__c`, `Account.Marketing_Flag_1_POC__c`, `Account.Marketing_Flag_2_POC__c`, `Account.Marketing_Picklist_1_POC__c`, `Account.Medicare_Address__c`, `Account.NPI__c`, `Account.Name1__c`, `Account.Name2__c`, `Account.Neuro_Focus__c`, `Account.NumberOfEmployees`, `Account.Number_Of_Employees__c`, `Account.Old_Developer_Status__c`, `Account.Oldest_Order_Shipment_Date__c`, `Account.OperatingHoursId`, `Account.Organization_Type__c`, `Account.Other_Conditions_Treated__c`, `Account.Other_Partner_Type__c`, `Account.Other_Therapy_Category__c`, `Account.Override_Contract__c`, `Account.OverridingTier_Level__c`, `Account.Overriding_Contract__c`, `Account.Ownership`, `Account.Ownership_Type__c`, `Account.PINC_ID__c`, `Account.ParentId`, `Account.Parent_Account_Key__c`, `Account.Parent_Group__c`, `Account.Parent_Network_1__c`, `Account.Parent_Network_EDS_Id__c`, `Account.Partner_Function__c`, `Account.Partner_Type__c`, `Account.Password_Reset_Email_Sent_Date__c`, `Account.Penumbra_Account_Number__c`, `Account.Penumbra_Customer__c`, `Account.Penumbra_Sales_Rep_Email__c`, `Account.Penumbra_Sales_Rep_ID__c`, `Account.Penumbra_Sales_Rep_Name__c`, `Account.Phone`, `Account.Preferred_Procedure_Arterial__c`, `Account.Price_Batch_Id__c`, `Account.Price_Evaluated_By__c`, `Account.Price_Evaluation_Date__c`, `Account.Pricing_In_Review__c`, `Account.Pricing_Team_Tracking_Name__c`, `Account.PrimaryAggGroup__c`, `Account.Primary_Contact_Email__c`, `Account.Primary_Contact_First_Name__c`, `Account.Primary_Contact_Last_Name__c`, `Account.Primary_Contact_Phone__c`, `Account.Primary_Contact_Position__c`, `Account.Primary_Embo_TM__c`, `Account.Primary_GPO_EDS_Id__c`, `Account.Primary_GPO__c`, `Account.Primary_HED__c`, `Account.Primary_Neuro_TM__c`, `Account.Primary_Vasc_TM__c`, `Account.Product_Application_Description__c`, `Account.Product_Types_Owned__c`, `Account.Professional_Suite_Discount_Tenure__c`, `Account.QAD_Penumbra_Account_Number__c`, `Account.REAL1_Installment_Months__c`, `Account.REAL_Sales_Rep_ID__c`, `Account.Rating`, `Account.Region__c`, `Account.Regions__c`, `Account.Rehab_Network__c`, `Account.Rehabilitation_Category__c`, `Account.SAM_Neuro__c`, `Account.SAM_Vasc__c`, `Account.SAP_Account_Key__c`, `Account.SAP_Name__c`, `Account.SAP_Ship_To_Key__c`, `Account.SBQQ__AssetQuantitiesCombined__c`, `Account.SBQQ__CoTermedContractsCombined__c`, `Account.SBQQ__CoTerminationEvent__c`, `Account.SBQQ__ContractCoTermination__c`, `Account.SBQQ__DefaultOpportunity__c`, `Account.SBQQ__IgnoreParentContractedPrices__c`, `Account.SBQQ__PreserveBundle__c`, `Account.SBQQ__PriceHoldEnd__c`, `Account.SBQQ__RenewalModel__c`, `Account.SBQQ__RenewalPricingMethod__c`, `Account.SBQQ__TaxExempt__c`, `Account.SG2_ID__c`, `Account.Sales_Priority_Neuro__c`, `Account.Secondary_Agg_Group__c`, `Account.Secondary_GPO__c`, `Account.Shell_Account__c`, `Account.Shell_Source__c`, `Account.ShippingAddress`, `Account.Shipping_Country_ISO__c`, `Account.Shipping_St_Address_Line_1__c`, `Account.Shipping_St_Address_Line_2__c`, `Account.Shipping_St_Address_Line_3__c`, `Account.Sic`, `Account.SicDesc`, `Account.Site`, `Account.Site_NPI_Number__c`, `Account.Stage__c`, `Account.Street2__c`, `Account.Street3__c`, `Account.Street4__c`, `Account.Street5__c`, `Account.Sub_Type__c`, `Account.Subscribed_to_Facility_Subscription__c`, `Account.Sync_Account_with_ERP__c`, `Account.Sync_Transactions_with_ERP__c`, `Account.TSOwner_Updated__c`, `Account.Tableau_Account_Number__c`, `Account.Tax_Exemption__c`, `Account.Temp_Customer_Identifier__c`, `Account.Termination_Deletion_Period__c`, `Account.Therapist_Journey_Status__c`, `Account.Therapy_Category__c`, `Account.TickerSymbol`, `Account.Total_ALI_Claims__c`, `Account.Total_Claims_Vascular__c`, `Account.Total_VTE_Claims__c`, `Account.Two_Years_Neuro_Revenue__c`, `Account.Two_Years_Vascular_Revenue__c`, `Account.Type`, `Account.Types__c`, `Account.URL_for_Demo_Portfolio_of_Project__c`, `Account.User__c`, `Account.Vascular_Focus__c`, `Account.Was_Lead__c`, `Account.Website`, `Account.fld_AccountNameFormula__c`, `Account.isLegalNameBlank__c`, `Account.isName2Blank__c`, `Account.isPrimaryOwner__c`, `Account.isUpdatedFromFlowPublishtoCMNM1NM2__c`, `Contact.Access_Techniques_Comfort_Level__c`, `Contact.AccountId`, `Contact.Active_Therapist_Timestamp__c`, `Contact.Active_Therapist__c`, `Contact.Additional_Academic_Training_Program__c`, `Contact.Additional_Post_Training_Institution__c`, `Contact.Additional_information_Recommended_next__c`, `Contact.Allow_re_charging_REALP1__c`, `Contact.Alternate_Name__c`, `Contact.Area_of_Focus__c`, `Contact.Arterial_Thrombectomy_Comfort_Level__c`, `Contact.AssistantName`, `Contact.AssistantPhone`, `Contact.Attended_Penumbra_Programs__c`, `Contact.Billing_Contact__c`, `Contact.Birthdate`, `Contact.BuyerAttributes`, `Contact.CSR__c`, `Contact.Care_Specialist_Email__c`, `Contact.Care_Specialist_ID__c`, `Contact.Care_Specialist_Name__c`, `Contact.Clinical_Contact__c`, `Contact.Contact_18_Digit_ID__c`, `Contact.Contact_ID__c`, `Contact.Contact_Record_Type_Name__c`, `Contact.Contact_TypePL__c`, `Contact.Contact_Type__c`, `Contact.Contact_source__c`, `Contact.Conversion_Time_Days__c`, `Contact.Credentials__c`, `Contact.Current_AD__c`, `Contact.Current_RM__c`, `Contact.Current_TM__c`, `Contact.Customer_Account_Created__c`, `Contact.Customer_Service_Representative__c`, `Contact.CventEvents__ContactStub__c`, `Contact.Department`, `Contact.DepartmentGroup`, `Contact.Deprovision_Date__c`, `Contact.Deprovision__c`, `Contact.Description`, `Contact.Designation__c`, `Contact.Digital_Engagment_Rating__c`, `Contact.Discipline__c`, `Contact.Distal_Occlusions_Comfort_Level__c`, `Contact.DoNotCall`, `Contact.Do_Not_Sync_to_Marketo__c`, `Contact.Domain__c`, `Contact.Email`, `Contact.Expected_Graduation_Year__c`, `Contact.FSO_Team__c`, `Contact.Fax`, `Contact.Fellow_Program_Director__c`, `Contact.Field_Inventory_User_ID__c`, `Contact.Field_Inventory_User_Role__c`, `Contact.Field_Inventory_User__c`, `Contact.Field_Inventory_user_email__c`, `Contact.Franchise__c`, `Contact.Gender`, `Contact.GenderIdentity`, `Contact.HCP_Type__c`, `Contact.HasOptedOutOfEmail`, `Contact.HasOptedOutOfFax`, `Contact.HomePhone`, `Contact.IT_Contact__c`, `Contact.Institutional_Email__c`, `Contact.Interventionalist__c`, `Contact.Intracerebral_Hemorrhage_Comfort_Level__c`, `Contact.Is_Dev_Portal_Account__c`, `Contact.Is_User_Active__c`, `Contact.Ischemic_Stroke_Comfort_Level__c`, `Contact.Jigsaw`, `Contact.Job_Function__c`, `Contact.KOL__c`, `Contact.LeadSource`, `Contact.License_Number__c`, `Contact.License_Type__c`, `Contact.MMA_Embolization_Comfort_Level__c`, `Contact.MailingAddress`, `Contact.Marketing_Email_Preferences__c`, `Contact.MobilePhone`, `Contact.NPI__c`, `Contact.Name_of_Society_Program_s__c`, `Contact.Note__c`, `Contact.Number_of_Positions_Per_Year__c`, `Contact.Original_Contact_Source__c`, `Contact.Original_Lead_Source__c`, `Contact.OtherAddress`, `Contact.OtherPhone`, `Contact.Other_Speciality__c`, `Contact.Owner_Manager__c`, `Contact.Owner_Profile__c`, `Contact.PGY__c`, `Contact.Penumbra_Advocate__c`, `Contact.Penumbra_Contract_HCP__c`, `Contact.Penumbra_Product_Usage__c`, `Contact.Penumbra_Sales_Rep_Email__c`, `Contact.Penumbra_Sales_Rep_ID__c`, `Contact.Penumbra_Sales_Rep_Name__c`, `Contact.Penumbra_Vascular_CatRX_Comfort_Level__c`, `Contact.Penumbra_Vascular_Embolization_Comfort__c`, `Contact.Personal_Email__c`, `Contact.Phone`, `Contact.Physician_Champion__c`, `Contact.Point_of_Contact__c`, `Contact.Post_Training_Institute_City__c`, `Contact.Post_Training_Institute_State__c`, `Contact.Post_Training_Institution__c`, `Contact.Primary_Contact_Developer_Portal__c`, `Contact.Procedural_Focus__c`, `Contact.Procedural_interests__c`, `Contact.Product_Point_of_Contact__c`, `Contact.Pronouns`, `Contact.QAD_Sales_Rep_ID__c`, `Contact.Rating__c`, `Contact.Recon_Team_Member__c`, `Contact.ReportsToId`, `Contact.Ruptured_Aneurysms_Comfort_Level__c`, `Contact.Sales_Director__c`, `Contact.Sales_Manager__c`, `Contact.Secondary_Email__c`, `Contact.Secondary_Fellowship_Training_Details__c`, `Contact.Segment__c`, `Contact.ShowpadForSF__Showpad_Activity_Count__c`, `Contact.ShowpadForSF__Showpad_Last_Activity_Date__c`, `Contact.ShowpadForSF__Showpad_Last_View_Date__c`, `Contact.ShowpadForSF__Showpad_Last_Viewed_Content__c`, `Contact.ShowpadForSF__Showpad_View_Count__c`, `Contact.Speciality__c`, `Contact.Status__c`, `Contact.Therapist_Type__c`, `Contact.TherapyView_Created__c`, `Contact.TherapyView_Role__c`, `Contact.Tier_Grouping__c`, `Contact.Title`, `Contact.TitleType`, `Contact.Title__c`, `Contact.Training_Class__c`, `Contact.Training_Completion_Year__c`, `Contact.Training_Institute_AD__c`, `Contact.Training_Institute_RM__c`, `Contact.Training_Institute_TM__c`, `Contact.Training_Institution_Name__c`, `Contact.Training_Program_Director__c`, `Contact.Training_Program__c`, `Contact.Unruptured_Aneurysms_Comfort_Level__c`, `Contact.Venous_Thrombectomy_Co__c`, `Contact.Vessel_Sacrifice_Comfort_Level__c`, `Contact.What_is_your_background__c`, `Contact.Years_in_Practice__c`, `Contact.et4ae5__HasOptedOutOfMobile__c`, `Contact.et4ae5__Mobile_Country_Code__c`, `Contact.mkto71_Acquisition_Date__c`, `Contact.mkto71_Acquisition_Program_Id__c`, `Contact.mkto71_Acquisition_Program__c`, `Contact.mkto71_Inferred_City__c`, `Contact.mkto71_Inferred_Company__c`, `Contact.mkto71_Inferred_Country__c`, `Contact.mkto71_Inferred_Metropolitan_Area__c`, `Contact.mkto71_Inferred_Phone_Area_Code__c`, `Contact.mkto71_Inferred_Postal_Code__c`, `Contact.mkto71_Inferred_State_Region__c`, `Contact.mkto71_Lead_Score__c`, `Contact.mkto71_Original_Referrer__c`, `Contact.mkto71_Original_Search_Engine__c`, `Contact.mkto71_Original_Search_Phrase__c`, `Contact.mkto71_Original_Source_Info__c`, `Contact.mkto71_Original_Source_Type__c`, `OrderItem.Replenishment_Address_Ref__c`, `OrderItem.Replenishment_Address__c`
</details>

Apex class access: `PIM_AccountTeamMemberTriggerHandler`, `PIM_AppLogEventTriggerHandler`, `PIM_AppLogService`, `PIM_AppLogger`, `PIM_AppLoggerTest`, `PIM_AsyncApexJobSelector`, `PIM_AuditRegenerateReport`, `PIM_AuditReportPdfController`, `PIM_BackOfficeESSController`, `PIM_BackOfficeESSControllerTest`, `PIM_BackOfficeNotificationService`, `PIM_BackOfficeNotificationServiceTest`, `PIM_BackOfficeUserSelector`, `PIM_BackOfficeUserSelectorTest`, `PIM_BatchApexErrorEventHandlerTest`, `PIM_BatchApexErrorEventTriggerHandler`, `PIM_ContentDocLinkTriggerHandler`, `PIM_ContentDocLinkTriggerHandlerTest`, `PIM_CustomNotificationSender`, `PIM_CustomNotificationSenderTest`, `PIM_ESSVisitService`, `PIM_ESSVisitServiceTest`, `PIM_ESS_ReportController`, `PIM_ESS_SplitController`, `PIM_EssAddProductsController`, `PIM_EssAddProductsControllerTest`, `PIM_EssCreateOnlineController`, `PIM_EssDeliveriesController`, `PIM_EssDeliveriesControllerTest`, `PIM_EssDeliverySelector`, `PIM_EssDeliverySelectorTest`, `PIM_EssDeliveryService`, `PIM_EssDeliveryServiceTest`, `PIM_EssDeliveryWrapper`, `PIM_EssGtin`, `PIM_EssGtinTest`, `PIM_EssInventorySelector`, `PIM_EssLineService`, `PIM_EssLineServiceTest`, `PIM_EssLineWriter`, `PIM_EssMyInventoryController`, `PIM_EssOfflineCatalogueSelector`, `PIM_EssOfflineCatalogueSelectorTest`, `PIM_EssOfflineInventorySelector`, `PIM_EssOfflineInventorySelectorTest`, `PIM_EssOfflinePrimeController`, `PIM_EssOfflinePrimeControllerTest`, `PIM_EssOfflineScopeService`, `PIM_EssOfflineScopeServiceTest`, `PIM_EssOfflineSegmentService`, `PIM_EssOfflineSegmentServiceTest`, `PIM_EssOfflineTestData`, `PIM_EssOfflineVisitorController`, `PIM_EssOfflineVisitorControllerTest`, `PIM_EssOfflineWrapper`, `PIM_EssOrderService`, `PIM_EssPriceResolver`, `PIM_EssPricingController`, `PIM_EssPricingControllerTest`, `PIM_EssPricingService`, `PIM_EssPricingServiceTest`, `PIM_EssPricingWrapper`, `PIM_EssProductSelector`, `PIM_EssRecordSharingQueueable`, `PIM_EssRecordSharingService`, `PIM_EssRecordSharingServiceTest`, `PIM_EssTestData`, `PIM_FailingBatchForTest`, `PIM_IntegrationLogEventTriggerHandler`, `PIM_IntegrationLogSelector`, `PIM_IntegrationLogService`, `PIM_IntegrationLogger`, `PIM_IntegrationLoggerTest`, `PIM_InventoryOwnerCascadeBatch`, `PIM_InventoryOwnerSelector`, `PIM_InventoryOwnerService`, `PIM_InventoryOwnerServiceTest`, `PIM_InventorySharingBatch`, `PIM_InventorySharingRules`, `PIM_InventorySharingRulesTest`, `PIM_InventorySharingSelector`, `PIM_InventorySharingService`, `PIM_InventorySharingServiceTest`, `PIM_LocationTriggerHandler`, `PIM_ManualLotEntryController`, `PIM_ManualLotEntryControllerTest`, `PIM_NonSerializedProductTriggerHandler`, `PIM_OfflineRefreshController`, `PIM_OfflineRefreshControllerTest`, `PIM_ProductItemTriggerHandler`, `PIM_RegeneratePDF`, `PIM_RegeneratePDFTest`, `PIM_SerializedProductTriggerHandler`, `PIM_TriggerSwitch`, `PIM_TriggerSwitchTest`, `PIM_VisitTriggerHandler`, `PIM_VisitTriggerHandlerTest`, `PIM_VisitorTriggerHandler`, `PIM_testPricingViewController`, `PricebookEntrySelector`, `pim_testOfflineRecordViewerController`, `pim_testOfflineRecordViewerCtrlTest`

System permissions: `ManageInternalUsers`, `RunReports`, `ViewAllProfiles`

Tabs: `standard-Account=Visible`, `standard-Contact=Visible`, `standard-Location=Visible`, `standard-Order=Visible`, `standard-Product2=Visible`, `standard-Visit=Visible`

Record types visible: `Account.Field_Inventory_Customers`, `Account.GPO_Aggregation`, `Account.Group_Account`, `Contact.Field_Inventory_Customers`, `Product2.Interventional`, `Product2.Version_SKU`

VF pages: `PIM_AuditReportPdf`, `PIM_ESS_SummaryReport`

Custom metadata types: `Trigger_Configuration__mdt`


#### `PIM_Build_Access` — PIM Build Access

> All PIM Build Object read, edit and delete access.

| Object | Read | Create | Edit | Delete | View All | Modify All |
|---|---|---|---|---|---|---|
| `Address` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| `Customer_Key_Tracker__c` | ✔ |  | ✔ |  | ✔ |  |
| `Location` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| `Non_Serialized_Product__c` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| `Order` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| `PIM_Audit_Reason_Code__c` | ✔ | ✔ | ✔ | ✔ |  |  |
| `PIM_ERP_Transaction__c` | ✔ | ✔ | ✔ | ✔ |  |  |
| `PIM_ESS_Replenishment_Approval__c` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| `PIM_Integration_Log__c` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| `PIM_Log_Entry__c` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| `PIM_Recon_Doc_Type__c` | ✔ | ✔ | ✔ | ✔ |  |  |
| `PIM_Swap_Rule__c` | ✔ | ✔ | ✔ | ✔ |  |  |
| `Product2` | ✔ | ✔ | ✔ | ✔ |  |  |
| `ProductCatalog__c` | ✔ |  | ✔ |  | ✔ |  |
| `ProductItem` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| `ProductRequest` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| `ProductTransfer` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| `Scan_Line__c` | ✔ | ✔ |  |  |  |  |
| `SerializedProduct` | ✔ | ✔ | ✔ | ✔ | ✔ |  |
| `Shipment` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| `Visit` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |

Field permissions: 478 editable, 24 read-only.
<details><summary>Editable fields</summary>

`Address.C_O__c`, `Address.Full_Name__c`, `Address.Phone_Number__c`, `Address.Primary_Rep__c`, `Address.Rejection_Reason__c`, `Address.SAP_Business_Partner__c`, `Address.Ship_To_Name__c`, `Address.Ship_To_Type__c`, `Address.Unit_or_Apt__c`, `Address.User__c`, `Address.Vetting_Status__c`, `Location.Account__c`, `Location.Area_Director__c`, `Location.Average_Discrepancy_Rate__c`, `Location.Average_Qtrly_Discrepancy_Rate__c`, `Location.CloseDate`, `Location.Consignment_Type__c`, `Location.ConstructionEndDate`, `Location.ConstructionStartDate`, `Location.Description`, `Location.Domain__c`, `Location.DrivingDirections`, `Location.Franchise__c`, `Location.Has_Expired_Inventory__c`, `Location.Is_Active__c`, `Location.Location`, `Location.Location_Domain__c`, `Location.Location_ID__c`, `Location.OpenDate`, `Location.Owner_Segment__c`, `Location.ParentLocationId`, `Location.Penumbra_Account_Number__c`, `Location.Plant__c`, `Location.PossessionDate`, `Location.Regional_Manager__c`, `Location.RemodelEndDate`, `Location.RemodelStartDate`, `Location.Scan_Rate_Quarterly__c`, `Location.Scan_Rate__c`, `Location.Segment__c`, `Location.TimeZone`, `Location.VisitorAddressId`, `Non_Serialized_Product__c.Batch_Status__c`, `Non_Serialized_Product__c.Catalog__c`, `Non_Serialized_Product__c.Committed_Quantity__c`, `Non_Serialized_Product__c.Consignment_Type__c`, `Non_Serialized_Product__c.Expiration_Date__c`, `Non_Serialized_Product__c.External_Id__c`, `Non_Serialized_Product__c.Franchise__c`, `Non_Serialized_Product__c.IsActive__c`, `Non_Serialized_Product__c.Item_Description__c`, `Non_Serialized_Product__c.Item_Number__c`, `Non_Serialized_Product__c.Last_Synced__c`, `Non_Serialized_Product__c.Lot_Number__c`, `Non_Serialized_Product__c.Plant__c`, `Non_Serialized_Product__c.Product__c`, `Non_Serialized_Product__c.Quantity__c`, `Non_Serialized_Product__c.SAP_Last_Changed__c`, `Non_Serialized_Product__c.Segment__c`, `Non_Serialized_Product__c.Sold_To__c`, `Non_Serialized_Product__c.Special_Stock_Indicator__c`, `Non_Serialized_Product__c.Storage_Location__c`, `Non_Serialized_Product__c.Version__c`, `Order.Account_Domain__c`, `Order.Account_Name__c`, `Order.Account_Updated_with_kit__c`, `Order.ActivatedById`, `Order.ActivatedDate`, `Order.Actual_Goods_Issue_Date__c`, `Order.Admin_Therapist_Email__c`, `Order.BillToContactId`, `Order.Bill_To_Address__c`, `Order.Bill_to_Address_Key__c`, `Order.BillingAddress`, `Order.Billing_Owner__c`, `Order.Billing_Status__c`, `Order.CompanyAuthorizedById`, `Order.CompanyAuthorizedDate`, `Order.Congress_Event_Name__c`, `Order.Contact_Email__c`, `Order.Contact_Name__c`, `Order.ContractEndDate`, `Order.ContractName`, `Order.Contract_End_Date__c`, `Order.Contract_Start_Date__c`, `Order.CustomerAuthorizedById`, `Order.CustomerAuthorizedDate`, `Order.Customer_Account_Number__c`, `Order.Customer_Legal_Name__c`, `Order.Customer_Type__c`, `Order.Description`, `Order.External_Id__c`, `Order.IS_PO_Available__c`, `Order.Invoice_Number__c`, `Order.Name`, `Order.Net_Value_Pre_Tax__c`, `Order.OpportunityId`, `Order.OrderReferenceNumber`, `Order.Order_Changed_On__c`, `Order.Order_Creation_Time__c`, `Order.Order_Invoice_Date__c`, `Order.Order_Notes__c`, `Order.Order_Reason__c`, `Order.Order_SAP__c`, `Order.Order_Ship_Date__c`, `Order.PEN_Catalog_Number__c`, `Order.Payment_Terms__c`, `Order.Phone_Number__c`, `Order.PoDate`, `Order.PoNumber`, `Order.Purpose__c`, `Order.QuoteId`, `Order.Reason_For_Hold_Text__c`, `Order.Replenishment_Order__c`, `Order.Replenishment__c`, `Order.Replenishment_recipient_Location__c`, `Order.SAPOrder__c`, `Order.SAP_Business_Partner__c`, `Order.SBQQ__Contracted__c`, `Order.SBQQ__ContractingMethod__c`, `Order.SBQQ__PaymentTerm__c`, `Order.SBQQ__PriceCalcStatusMessage__c`, `Order.SBQQ__PriceCalcStatus__c`, `Order.SBQQ__Quote__c`, `Order.SBQQ__RenewalTerm__c`, `Order.SBQQ__RenewalUpliftRate__c`, `Order.Sales_Document_Line__c`, `Order.Sales_Incentive__c`, `Order.Segment_Type_Group__c`, `Order.ShipToContactId`, `Order.Ship_To_Address__c`, `Order.Ship_To_Business_Name__c`, `Order.Ship_To_Full_Name__c`, `Order.Ship_Via__c`, `Order.ShippingAddress`, `Order.Shipping_Condition__c`, `Order.Shipping_Method__c`, `Order.Sold_to_Address_Key__c`, `Order.Standard_Therapist_Email__c`, `Order.TM_Accredited__c`, `Order.TM_Current_User__c`, `Order.Tax_Exempt__c`, `Order.Timestamp__c`, `Order.TotalAmount`, `Order.Tracking_Number__c`, `Order.Type`, `Order.Visit__c`, `Order.ZTR_Number__c`, `OrderItem.Billing_Line__c`, `OrderItem.Billing_Number__c`, `OrderItem.Catalog__c`, `OrderItem.Client_GUID__c`, `OrderItem.Contract_End_Date__c`, `OrderItem.Contract_Start_Date__c`, `OrderItem.Created_On__c`, `OrderItem.Description`, `OrderItem.Discard__c`, `OrderItem.Document_Type__c`, `OrderItem.Domain__c`, `OrderItem.ESSLine_Confirmed__c`, `OrderItem.EndDate`, `OrderItem.Expiration_Date__c`, `OrderItem.ExternalId__c`, `OrderItem.External_Id__c`, `OrderItem.FG__c`, `OrderItem.Has_Photo_Attached__c`, `OrderItem.Integration_Sync_Note__c`, `OrderItem.Inventory_Mismatch__c`, `OrderItem.Is_Primary_Line__c`, `OrderItem.Is_Scanned__c`, `OrderItem.Is_Unknown_Barcode__c`, `OrderItem.Item_Description__c`, `OrderItem.Item_Number_SAP_item__c`, `OrderItem.Item_Number__c`, `OrderItem.Item_Status__c`, `OrderItem.LineItem_Owner__c`, `OrderItem.Lot_Number__c`, `OrderItem.Material_Code_SKU__c`, `OrderItem.Needs_Approval__c`, `OrderItem.Net_Price__c`, `OrderItem.Notes__c`, `OrderItem.Order_Changed_On__c`, `OrderItem.Order_Creation_Time__c`, `OrderItem.PIM_Approval_Status__c`, `OrderItem.PIM_ESS_Replenishment_Approval__c`, `OrderItem.ProductCode`, `OrderItem.Quantity_Invoiced__c`, `OrderItem.Quantity_Shipped__c`, `OrderItem.QuoteLineItemId`, `OrderItem.Reason_For_Charge__c`, `OrderItem.Replenish_Item__c`, `OrderItem.Replenishment_Address_Ref__c`, `OrderItem.SAPOrderLine__c`, `OrderItem.SAP_Order_Number__c`, `OrderItem.Sales_Document_Line__c`, `OrderItem.Scanned_Barcode_Number__c`, `OrderItem.Serial_Number__c`, `OrderItem.ServiceDate`, `OrderItem.Ship_To_Address__c`, `OrderItem.Ship_To_SAP_Number__c`, `OrderItem.Shipping_City__c`, `OrderItem.Shipping_Country__c`, `OrderItem.Shipping_Methods__c`, `OrderItem.Shipping_Postal_Code__c`, `OrderItem.Shipping_State__c`, `OrderItem.Shipping_Street__c`, `OrderItem.SubscriptionTerm`, `OrderItem.Sync__c`, `OrderItem.TS_Location__c`, `OrderItem.Timestamp__c`, `OrderItem.Unit_of_Measure__c`, `OrderItem.Unrecognized_Inventory__c`, `OrderItem.Version_SKU_Product__c`, `OrderItem.Version__c`, `OrderItem.ZTB_Ord_Number__c`, `OrderItem.has_new_address__c`, `PIM_Audit_Reason_Code__c.Active__c`, `PIM_Audit_Reason_Code__c.Applies_To__c`, `PIM_Audit_Reason_Code__c.Code__c`, `PIM_Audit_Reason_Code__c.Counts_As_Request_PO__c`, `PIM_Audit_Reason_Code__c.Direction__c`, `PIM_Audit_Reason_Code__c.Follow_Up_Required__c`, `PIM_Audit_Reason_Code__c.Follow_Up__c`, `PIM_Audit_Reason_Code__c.Photo_Prompt__c`, `PIM_Audit_Reason_Code__c.Posts_To_SAP__c`, `PIM_Audit_Reason_Code__c.Prompt__c`, `PIM_Audit_Reason_Code__c.Release_Mode__c`, `PIM_Audit_Reason_Code__c.Sort_Order__c`, `PIM_ERP_Transaction__c.Applied_As__c`, `PIM_ERP_Transaction__c.Applied_Visit__c`, `PIM_ERP_Transaction__c.Catalog__c`, `PIM_ERP_Transaction__c.Document_Line__c`, `PIM_ERP_Transaction__c.Document_Number__c`, `PIM_ERP_Transaction__c.Document_Type__c`, `PIM_ERP_Transaction__c.Location_ID__c`, `PIM_ERP_Transaction__c.Location__c`, `PIM_ERP_Transaction__c.Lot_Number__c`, `PIM_ERP_Transaction__c.Plant__c`, `PIM_ERP_Transaction__c.Posting_Date__c`, `PIM_ERP_Transaction__c.Qty_Applied__c`, `PIM_ERP_Transaction__c.Quantity__c`, `PIM_ERP_Transaction__c.Reference_Document__c`, `PIM_ERP_Transaction__c.Sold_To__c`, `PIM_ESS_Replenishment_Approval__c.PIM_Area_Director__c`, `PIM_ESS_Replenishment_Approval__c.PIM_Decision_Comments__c`, `PIM_ESS_Replenishment_Approval__c.PIM_Decision_Date__c`, `PIM_ESS_Replenishment_Approval__c.PIM_Status__c`, `PIM_ESS_Replenishment_Approval__c.PIM_Submitted_By__c`, `PIM_ESS_Replenishment_Approval__c.PIM_Submitted_Date__c`, `PIM_ESS_Replenishment_Approval__c.PIM_Visit__c`, `PIM_Integration_Log__c.Business_Process_Name__c`, `PIM_Integration_Log__c.Data_Operation__c`, `PIM_Integration_Log__c.Failure_Reason__c`, `PIM_Integration_Log__c.SAP_Document__c`, `PIM_Integration_Log__c.Sent_Date__c`, `PIM_Integration_Log__c.Status__c`, `PIM_Recon_Doc_Type__c.Active__c`, `PIM_Recon_Doc_Type__c.Applies_To__c`, `PIM_Swap_Rule__c.Active__c`, `PIM_Swap_Rule__c.From_Category__c`, `PIM_Swap_Rule__c.Key__c`, `PIM_Swap_Rule__c.Note__c`, `PIM_Swap_Rule__c.To_Category__c`, `Product2.Added_On__c`, `Product2.Audit_Is_Kit__c`, `Product2.AvailabilityDate`, `Product2.Band_Quantity__c`, `Product2.BarCodeImageURL__c`, `Product2.BasedOnId`, `Product2.Block_ESS_Auto_Replenishment__c`, `Product2.CanUseQuantitySchedule`, `Product2.CanUseRevenueSchedule`, `Product2.Catalog__c`, `Product2.Category_Search__c`, `Product2.Category__c`, `Product2.Current_Integration_Log__c`, `Product2.Description`, `Product2.DiscontinuedDate`, `Product2.DisplayUrl`, `Product2.EndOfLifeDate`, `Product2.ExternalDataSourceId`, `Product2.ExternalId`, `Product2.Family`, `Product2.Flash_Length__c`, `Product2.Franchise__c`, `Product2.GTIN__c`, `Product2.HCA_SIN__c`, `Product2.HCPCS__c`, `Product2.Hardware_Product__c`, `Product2.HelpText`, `Product2.IsAssetizable`, `Product2.IsSoldOnlyWithOtherProds`, `Product2.Item_Number__c`, `Product2.Item_Type__c`, `Product2.Last_Integration_Log__c`, `Product2.Material_Status__c`, `Product2.Maximum_Quantity__c`, `Product2.PEN_Catalog_Number__c`, `Product2.Pack_Family__c`, `Product2.Parent_Product__c`, `Product2.Price_Hidden__c`, `Product2.Pricing_Product_Type__c`, `Product2.ProductCode`, `Product2.Product_Category__c`, `Product2.Product_Hierarchy__c`, `Product2.Product_Line__c`, `Product2.Product_Segment__c`, `Product2.Product_Type__c`, `Product2.QuantityUnitOfMeasure`, `Product2.SAP_Material_Code__c`, `Product2.SBQQ__AssetAmendmentBehavior__c`, `Product2.SBQQ__AssetConversion__c`, `Product2.SBQQ__BatchQuantity__c`, `Product2.SBQQ__BillingFrequency__c`, `Product2.SBQQ__BillingType__c`, `Product2.SBQQ__BlockPricingField__c`, `Product2.SBQQ__ChargeType__c`, `Product2.SBQQ__Component__c`, `Product2.SBQQ__CompoundDiscountRate__c`, `Product2.SBQQ__ConfigurationEvent__c`, `Product2.SBQQ__ConfigurationFieldSet__c`, `Product2.SBQQ__ConfigurationFields__c`, `Product2.SBQQ__ConfigurationFormTitle__c`, `Product2.SBQQ__ConfigurationType__c`, `Product2.SBQQ__ConfigurationValidator__c`, `Product2.SBQQ__ConfiguredCodePattern__c`, `Product2.SBQQ__ConfiguredDescriptionPattern__c`, `Product2.SBQQ__CostEditable__c`, `Product2.SBQQ__CostSchedule__c`, `Product2.SBQQ__CustomConfigurationPage__c`, `Product2.SBQQ__CustomConfigurationRequired__c`, `Product2.SBQQ__CustomerCommunityAvailability__c`, `Product2.SBQQ__DefaultPricingTable__c`, `Product2.SBQQ__DefaultQuantity__c`, `Product2.SBQQ__DescriptionLocked__c`, `Product2.SBQQ__DiscountCategory__c`, `Product2.SBQQ__DiscountSchedule__c`, `Product2.SBQQ__DynamicPricingConstraint__c`, `Product2.SBQQ__EnableLargeConfiguration__c`, `Product2.SBQQ__ExcludeFromMaintenance__c`, `Product2.SBQQ__ExcludeFromOpportunity__c`, `Product2.SBQQ__ExternallyConfigurable__c`, `Product2.SBQQ__GenerateContractedPrice__c`, `Product2.SBQQ__HasConfigurationAttributes__c`, `Product2.SBQQ__HasConsumptionSchedule__c`, `Product2.SBQQ__Hidden__c`, `Product2.SBQQ__HidePriceInSearchResults__c`, `Product2.SBQQ__IncludeInMaintenance__c`, `Product2.SBQQ__NewQuoteGroup__c`, `Product2.SBQQ__NonDiscountable__c`, `Product2.SBQQ__NonPartnerDiscountable__c`, `Product2.SBQQ__OptionLayout__c`, `Product2.SBQQ__OptionSelectionMethod__c`, `Product2.SBQQ__Optional__c`, `Product2.SBQQ__PriceEditable__c`, `Product2.SBQQ__PricingGuidance__c`, `Product2.SBQQ__PricingMethodEditable__c`, `Product2.SBQQ__PricingMethod__c`, `Product2.SBQQ__ProductPictureID__c`, `Product2.SBQQ__QuantityEditable__c`, `Product2.SBQQ__QuantityScale__c`, `Product2.SBQQ__ReconfigurationDisabled__c`, `Product2.SBQQ__RenewalProduct__c`, `Product2.SBQQ__SortOrder__c`, `Product2.SBQQ__Specifications__c`, `Product2.SBQQ__SubscriptionBase__c`, `Product2.SBQQ__SubscriptionCategory__c`, `Product2.SBQQ__SubscriptionPercent__c`, `Product2.SBQQ__SubscriptionPricing__c`, `Product2.SBQQ__SubscriptionTarget__c`, `Product2.SBQQ__SubscriptionTerm__c`, `Product2.SBQQ__SubscriptionType__c`, `Product2.SBQQ__TaxCode__c`, `Product2.SBQQ__Taxable__c`, `Product2.SBQQ__TermDiscountLevel__c`, `Product2.SBQQ__TermDiscountSchedule__c`, `Product2.SBQQ__UpgradeCredit__c`, `Product2.SBQQ__UpgradeRatio__c`, `Product2.SBQQ__UpgradeSource__c`, `Product2.SBQQ__UpgradeTarget__c`, `Product2.Sales_Region__c`, `Product2.Segment__c`, `Product2.Sheath_Length__c`, `Product2.Show_in_Quote__c`, `Product2.Standard_Cost__c`, `Product2.StockKeepingUnit`, `Product2.Subcategory_Search__c`, `Product2.Subcategory__c`, `Product2.UNSPSC__c`, `Product2.Variety_Pack_Lengths__c`, `Product2.Version__c`, `Product2.Warranty_Term__c`, `ProductRequest.CareProgramEnrolleeId`, `ProductRequest.Order__c`, `ProductRequest.ProcessType`, `ProductRequest.SAP_Ship_To_Number__c`, `ProductRequest.ShipToAddress`, `ProductRequest.ShipmentType`, `ProductRequest.Status`, `ProductRequest.ZTB_Order_Number__c`, `ProductRequestLineItem.CareProgramEnrolleeId`, `ProductRequestLineItem.Description`, `ProductRequestLineItem.DestinationLocationId`, `ProductRequestLineItem.NeedByDate`, `ProductRequestLineItem.Order_Product__c`, `ProductRequestLineItem.QuantityUnitOfMeasure`, `ProductRequestLineItem.SAP_Item_Number__c`, `ProductRequestLineItem.ShipToAddress`, `ProductRequestLineItem.ShipmentType`, `ProductRequestLineItem.SourceLocationId`, `ProductRequestLineItem.Status`, `ProductRequestLineItem.WorkOrderId`, `ProductRequestLineItem.WorkOrderLineItemId`, `ProductTransfer.ExpectedPickupDate`, `ProductTransfer.IsReceived`, `ProductTransfer.Status`, `Scan_Line__c.Disposition__c`, `Scan_Line__c.Expiration_Date__c`, `Scan_Line__c.Inventory_Record_Id__c`, `Scan_Line__c.Location__c`, `Scan_Line__c.Lot_Number__c`, `Scan_Line__c.Product__c`, `Scan_Line__c.Scan_Type__c`, `Scan_Line__c.Scanned_Date__c`, `Scan_Line__c.Scanned_Quantity__c`, `Scan_Line__c.Send_To_SAP__c`, `Scan_Line__c.Serial_Number__c`, `Scan_Line__c.Sterile_Confirmed__c`, `Scan_Line__c.Sync_Status__c`, `SerializedProduct.External_Id__c`, `SerializedProduct.Lot_Number__c`, `SerializedProduct.Segment__c`, `Shipment.ActualDeliveryDate`, `Shipment.DeliveredToId`, `Shipment.Description`, `Shipment.ExpectedDeliveryDate`, `Shipment.Product_Request__c`, `Shipment.Provider`, `Shipment.SAP_Delivery_Number__c`, `Shipment.SAP_Handling_Unit__c`, `Shipment.ShipFromAddress`, `Shipment.ShipToAddress`, `Shipment.Status`, `Shipment.TrackingNumber`, `Shipment.TrackingUrl`, `User.LFC_FIM_User__c`, `Visit.CFSO__c`, `Visit.CSR__c`, `Visit.Case_Detail_Note__c`, `Visit.Complaint_Case_ID__c`, `Visit.Discard_Reason__c`, `Visit.Discrepancy_Quantity__c`, `Visit.Disposition_Status__c`, `Visit.Domain__c`, `Visit.ESS_Signature_Image__c`, `Visit.ESS_Signer_Name__c`, `Visit.ESS_Signer_Title__c`, `Visit.ESS_Status__c`, `Visit.FIM_Diff_Report__c`, `Visit.FSO_Review_Owner__c`, `Visit.FSO_Team__c`, `Visit.Has_Complaint_Pending__c`, `Visit.Has_New_Hospital__c`, `Visit.Hospital_Address__c`, `Visit.Hospital_Name__c`, `Visit.MRN_Number__c`, `Visit.Patient_Date_of_Birth__c`, `Visit.Patient_Information__c`, `Visit.Patient_Name__c`, `Visit.Ready_to_Archieve__c`, `Visit.Report_Created__c`, `Visit.SAP_Order_Reason__c`, `Visit.Started_Offline__c`, `Visit.Started_Online__c`, `Visit.Status__c`, `Visit.Submitted_In_Offline_Mode__c`, `Visit.Total_Scanned__c`, `Visit.Visit_Submitted_Date__c`
</details>
<details><summary>Read-only fields</summary>

`Location.Is_Ineligible_For_Audits__c`, `Location.LocationLevel`, `Order.Lines_Needing_Approval__c`, `Order.has_new_address__c`, `OrderItem.Description__c`, `OrderItem.ListPrice`, `OrderItem.PIM_Approval_Comment__c`, `OrderItem.Product_Group__c`, `OrderItem.Product_Segment__c`, `OrderItem.Product_Type__c`, `OrderItem.Quantity_filter_helper__c`, `OrderItem.Replenishment_Address__c`, `OrderItem.TS_Location_number__c`, `PIM_Integration_Log__c.Linked_Reference__c`, `Product2.UnitOfMeasureId`, `Visit.Created_By_Back_Office__c`, `Visit.ESS_Attention__c`, `Visit.Has_Been_Split__c`, `Visit.Has_Inventory_Discrepancy__c`, `Visit.Has_Pending_Address_Review__c`, `Visit.SAP_Reference_Number__c`, `Visit.Split_By__c`, `Visit.Split_Date__c`, `Visit.Type__c`
</details>

Apex class access: `PIM_EssCreateOnlineController`

Custom permissions: `PIM_Back_Office_ESS_Create`, `PIM_ESS_Back_Office`, `PIM_ESS_Reps`

Tabs: `Customer_Key_Tracker__c=Visible`, `PIM_Back_Office_ESS=Visible`, `PIM_Integration_Log__c=Visible`, `PIM_Log_Entry__c=Visible`, `standard-Location=Visible`, `standard-Order=Visible`, `standard-Product2=Visible`, `standard-ProductItem=Visible`, `standard-ProductTransfer=Visible`, `standard-SerializedProduct=Visible`, `standard-Shipment=Visible`, `standard-Visit=Visible`

Record types visible: `Order.ESS`, `Product2.Demo`, `Product2.Interventional`, `Product2.REAL`, `Product2.Version_SKU`, `ProductRequest.Additional_Travel_Stock`, `ProductRequest.ESS_Replenishment`, `ProductRequest.Rep_to_Rep`


#### `PIM_ESS_Approval_Read` — PIM_ESS_Approval_Read

> Read on ESS approvals: the rep owns theirs, ADs, SVPs and back office read via the PIM_ESS_Approval_Readers sharing rule (spec 15 OQ-15.14). No Create: Apex raises approvals, and a Clone would start one with no lines.

| Object | Read | Create | Edit | Delete | View All | Modify All |
|---|---|---|---|---|---|---|
| `PIM_ESS_Replenishment_Approval__c` | ✔ |  |  |  |  |  |

Field permissions: 0 editable, 12 read-only.
<details><summary>Read-only fields</summary>

`PIM_ESS_Replenishment_Approval__c.PIM_Area_Director__c`, `PIM_ESS_Replenishment_Approval__c.PIM_Customer__c`, `PIM_ESS_Replenishment_Approval__c.PIM_Decision_Comments__c`, `PIM_ESS_Replenishment_Approval__c.PIM_Decision_Date__c`, `PIM_ESS_Replenishment_Approval__c.PIM_ESS_Owner_Name__c`, `PIM_ESS_Replenishment_Approval__c.PIM_Email_Summary__c`, `PIM_ESS_Replenishment_Approval__c.PIM_Is_Mine__c`, `PIM_ESS_Replenishment_Approval__c.PIM_Org_URL__c`, `PIM_ESS_Replenishment_Approval__c.PIM_Status__c`, `PIM_ESS_Replenishment_Approval__c.PIM_Submitted_By__c`, `PIM_ESS_Replenishment_Approval__c.PIM_Submitted_Date__c`, `PIM_ESS_Replenishment_Approval__c.PIM_Visit__c`
</details>

Apex class access: `PIM_ESSApprovalDecisionController`

Tabs: `PIM_ESS_Replenishment_Approval__c=Visible`


#### `PIM_ESS_Create_Back_Office` — PIM ESS Create Back Office

> Permission set for the Back Office to create and submit visit on behalf of rep.

| Object | Read | Create | Edit | Delete | View All | Modify All |
|---|---|---|---|---|---|---|
| `Account` | ✔ |  |  |  | ✔ |  |
| `Address` | ✔ |  |  |  |  |  |
| `Contact` | ✔ |  |  |  |  |  |
| `Location` | ✔ |  |  |  |  |  |
| `Order` | ✔ |  | ✔ |  |  |  |
| `Visit` | ✔ | ✔ |  |  |  |  |
| `Visitor` | ✔ | ✔ |  |  |  |  |

Field permissions: 110 editable, 11 read-only.
<details><summary>Editable fields</summary>

`Address.C_O__c`, `OrderItem.Billing_Line__c`, `OrderItem.Billing_Number__c`, `OrderItem.Catalog__c`, `OrderItem.Client_GUID__c`, `OrderItem.Contract_End_Date__c`, `OrderItem.Contract_Start_Date__c`, `OrderItem.Created_On__c`, `OrderItem.Description`, `OrderItem.Discard__c`, `OrderItem.Document_Type__c`, `OrderItem.Domain__c`, `OrderItem.ESSLine_Confirmed__c`, `OrderItem.EndDate`, `OrderItem.Expiration_Date__c`, `OrderItem.ExternalId__c`, `OrderItem.External_Id__c`, `OrderItem.FG__c`, `OrderItem.Has_Photo_Attached__c`, `OrderItem.Integration_Sync_Note__c`, `OrderItem.Inventory_Mismatch__c`, `OrderItem.Is_Primary_Line__c`, `OrderItem.Is_Scanned__c`, `OrderItem.Is_Unknown_Barcode__c`, `OrderItem.Item_Description__c`, `OrderItem.Item_Number_SAP_item__c`, `OrderItem.Item_Number__c`, `OrderItem.Item_Status__c`, `OrderItem.LineItem_Owner__c`, `OrderItem.Lot_Number__c`, `OrderItem.Material_Code_SKU__c`, `OrderItem.Needs_Approval__c`, `OrderItem.Net_Price__c`, `OrderItem.Notes__c`, `OrderItem.Order_Changed_On__c`, `OrderItem.Order_Creation_Time__c`, `OrderItem.PIM_Approval_Status__c`, `OrderItem.PIM_ESS_Replenishment_Approval__c`, `OrderItem.ProductCode`, `OrderItem.Quantity_Invoiced__c`, `OrderItem.Quantity_Shipped__c`, `OrderItem.QuoteLineItemId`, `OrderItem.Reason_For_Charge__c`, `OrderItem.Replenish_Item__c`, `OrderItem.Replenishment_Address_Ref__c`, `OrderItem.Replenishment_Address__c`, `OrderItem.SAPOrderLine__c`, `OrderItem.SAP_Order_Number__c`, `OrderItem.SBQQ__Activated__c`, `OrderItem.SBQQ__Asset__c`, `OrderItem.SBQQ__BillingFrequency__c`, `OrderItem.SBQQ__BillingType__c`, `OrderItem.SBQQ__BlockPrice__c`, `OrderItem.SBQQ__BookingsIndicator__c`, `OrderItem.SBQQ__BundleRoot__c`, `OrderItem.SBQQ__ChargeType__c`, `OrderItem.SBQQ__ContractAction__c`, `OrderItem.SBQQ__Contract__c`, `OrderItem.SBQQ__Contracted__c`, `OrderItem.SBQQ__ContractingMethod__c`, `OrderItem.SBQQ__DefaultSubscriptionTerm__c`, `OrderItem.SBQQ__DimensionType__c`, `OrderItem.SBQQ__DiscountSchedule__c`, `OrderItem.SBQQ__OrderedQuantity__c`, `OrderItem.SBQQ__PriceDimension__c`, `OrderItem.SBQQ__PriceSchedule__c`, `OrderItem.SBQQ__PricingMethod__c`, `OrderItem.SBQQ__ProductSubscriptionType__c`, `OrderItem.SBQQ__ProrateMultiplier__c`, `OrderItem.SBQQ__QuoteLine__c`, `OrderItem.SBQQ__QuotedListPrice__c`, `OrderItem.SBQQ__QuotedQuantity__c`, `OrderItem.SBQQ__RequiredBy__c`, `OrderItem.SBQQ__RevisedOrderProduct__c`, `OrderItem.SBQQ__SegmentIndex__c`, `OrderItem.SBQQ__SegmentKey__c`, `OrderItem.SBQQ__ShippingAccount__c`, `OrderItem.SBQQ__Status__c`, `OrderItem.SBQQ__SubscriptionPricing__c`, `OrderItem.SBQQ__SubscriptionTerm__c`, `OrderItem.SBQQ__SubscriptionType__c`, `OrderItem.SBQQ__Subscription__c`, `OrderItem.SBQQ__TaxAmount__c`, `OrderItem.SBQQ__TaxCode__c`, `OrderItem.SBQQ__TermDiscountSchedule__c`, `OrderItem.SBQQ__TerminatedDate__c`, `OrderItem.SBQQ__UnproratedNetPrice__c`, `OrderItem.SBQQ__UpgradedSubscription__c`, `OrderItem.Sales_Document_Line__c`, `OrderItem.Scanned_Barcode_Number__c`, `OrderItem.Serial_Number__c`, `OrderItem.ServiceDate`, `OrderItem.Ship_To_Address__c`, `OrderItem.Ship_To_SAP_Number__c`, `OrderItem.Shipping_City__c`, `OrderItem.Shipping_Country__c`, `OrderItem.Shipping_Methods__c`, `OrderItem.Shipping_Postal_Code__c`, `OrderItem.Shipping_State__c`, `OrderItem.Shipping_Street__c`, `OrderItem.SubscriptionTerm`, `OrderItem.Sync__c`, `OrderItem.TS_Location__c`, `OrderItem.Timestamp__c`, `OrderItem.Unit_of_Measure__c`, `OrderItem.Unrecognized_Inventory__c`, `OrderItem.Version_SKU_Product__c`, `OrderItem.Version__c`, `OrderItem.ZTB_Ord_Number__c`, `OrderItem.has_new_address__c`
</details>
<details><summary>Read-only fields</summary>

`Location.Is_Ineligible_For_Audits__c`, `OrderItem.Description__c`, `OrderItem.ListPrice`, `OrderItem.PIM_Approval_Comment__c`, `OrderItem.Product_Group__c`, `OrderItem.Product_Segment__c`, `OrderItem.Product_Type__c`, `OrderItem.Quantity_filter_helper__c`, `OrderItem.SBQQ__OrderProductBookings__c`, `OrderItem.TS_Location_number__c`, `Visit.Created_By_Back_Office__c`
</details>

Apex class access: `PIM_BackOfficeEssCreateController`

Tabs: `Complete_ESS=Available`, `Create_Ess=Visible`, `PIM_Back_Office_ESS_Complete=Available`


#### `PIM_Inventory_Edit` — PIM_Inventory_Edit

> Inventory domain, Edit tier: read, create and edit across every inventory object. No delete.

| Object | Read | Create | Edit | Delete | View All | Modify All |
|---|---|---|---|---|---|---|
| `Address` | ✔ | ✔ | ✔ |  |  |  |
| `Location` | ✔ | ✔ | ✔ |  |  |  |
| `Non_Serialized_Product__c` | ✔ | ✔ | ✔ |  |  |  |
| `Product2` | ✔ | ✔ | ✔ |  |  |  |
| `ProductItem` | ✔ | ✔ | ✔ |  |  |  |
| `SerializedProduct` | ✔ | ✔ | ✔ |  |  |  |

Field permissions: 60 editable, 0 read-only.
<details><summary>Editable fields</summary>

`Address.Full_Name__c`, `Address.Phone_Number__c`, `Address.Primary_Rep__c`, `Address.SAP_Business_Partner__c`, `Address.Ship_To_Name__c`, `Address.Ship_To_Type__c`, `Address.Unit_or_Apt__c`, `Address.User__c`, `Address.Vetting_Status__c`, `Location.Account__c`, `Location.Area_Director__c`, `Location.Average_Discrepancy_Rate__c`, `Location.Average_Qtrly_Discrepancy_Rate__c`, `Location.Consignment_Type__c`, `Location.Domain__c`, `Location.Franchise__c`, `Location.Has_Expired_Inventory__c`, `Location.Location_Domain__c`, `Location.Location_ID__c`, `Location.Owner_Segment__c`, `Location.Plant__c`, `Location.Regional_Manager__c`, `Location.Scan_Rate_Quarterly__c`, `Location.Scan_Rate__c`, `Location.Segment__c`, `Non_Serialized_Product__c.Batch_Status__c`, `Non_Serialized_Product__c.Catalog__c`, `Non_Serialized_Product__c.Committed_Quantity__c`, `Non_Serialized_Product__c.Consignment_Type__c`, `Non_Serialized_Product__c.Expiration_Date__c`, `Non_Serialized_Product__c.External_Id__c`, `Non_Serialized_Product__c.Franchise__c`, `Non_Serialized_Product__c.IsActive__c`, `Non_Serialized_Product__c.Item_Description__c`, `Non_Serialized_Product__c.Item_Number__c`, `Non_Serialized_Product__c.Last_Synced__c`, `Non_Serialized_Product__c.Lot_Number__c`, `Non_Serialized_Product__c.Plant__c`, `Non_Serialized_Product__c.Product__c`, `Non_Serialized_Product__c.Quantity__c`, `Non_Serialized_Product__c.SAP_Last_Changed__c`, `Non_Serialized_Product__c.Segment__c`, `Non_Serialized_Product__c.Sold_To__c`, `Non_Serialized_Product__c.Special_Stock_Indicator__c`, `Non_Serialized_Product__c.Storage_Location__c`, `Non_Serialized_Product__c.Version__c`, `Product2.Added_On__c`, `Product2.Catalog__c`, `Product2.Franchise__c`, `Product2.Item_Number__c`, `Product2.Item_Type__c`, `Product2.Material_Status__c`, `Product2.Product_Category__c`, `Product2.Product_Hierarchy__c`, `Product2.Product_Line__c`, `Product2.Segment__c`, `Product2.Standard_Cost__c`, `Product2.Version__c`, `SerializedProduct.External_Id__c`, `SerializedProduct.Lot_Number__c`
</details>


#### `PIM_Inventory_HalfEdit` — PIM_Inventory_HalfEdit

> Inventory domain, Half-Edit tier: edit on the stock records a field user maintains (Serialized and Non-Serialized Product) plus Address, read elsewhere.

| Object | Read | Create | Edit | Delete | View All | Modify All |
|---|---|---|---|---|---|---|
| `Address` | ✔ | ✔ | ✔ |  |  |  |
| `Location` | ✔ |  |  |  |  |  |
| `Non_Serialized_Product__c` | ✔ | ✔ | ✔ |  |  |  |
| `Product2` | ✔ |  |  |  |  |  |
| `ProductItem` | ✔ |  |  |  |  |  |
| `SerializedProduct` | ✔ | ✔ | ✔ |  |  |  |

Field permissions: 32 editable, 27 read-only.
<details><summary>Editable fields</summary>

`Address.Full_Name__c`, `Address.Phone_Number__c`, `Address.Primary_Rep__c`, `Address.SAP_Business_Partner__c`, `Address.Ship_To_Name__c`, `Address.Ship_To_Type__c`, `Address.Unit_or_Apt__c`, `Address.User__c`, `Address.Vetting_Status__c`, `Non_Serialized_Product__c.Batch_Status__c`, `Non_Serialized_Product__c.Catalog__c`, `Non_Serialized_Product__c.Committed_Quantity__c`, `Non_Serialized_Product__c.Consignment_Type__c`, `Non_Serialized_Product__c.Expiration_Date__c`, `Non_Serialized_Product__c.External_Id__c`, `Non_Serialized_Product__c.Franchise__c`, `Non_Serialized_Product__c.IsActive__c`, `Non_Serialized_Product__c.Item_Description__c`, `Non_Serialized_Product__c.Item_Number__c`, `Non_Serialized_Product__c.Last_Synced__c`, `Non_Serialized_Product__c.Lot_Number__c`, `Non_Serialized_Product__c.Plant__c`, `Non_Serialized_Product__c.Product__c`, `Non_Serialized_Product__c.Quantity__c`, `Non_Serialized_Product__c.SAP_Last_Changed__c`, `Non_Serialized_Product__c.Segment__c`, `Non_Serialized_Product__c.Sold_To__c`, `Non_Serialized_Product__c.Special_Stock_Indicator__c`, `Non_Serialized_Product__c.Storage_Location__c`, `Non_Serialized_Product__c.Version__c`, `SerializedProduct.External_Id__c`, `SerializedProduct.Lot_Number__c`
</details>
<details><summary>Read-only fields</summary>

`Location.Account__c`, `Location.Area_Director__c`, `Location.Average_Discrepancy_Rate__c`, `Location.Average_Qtrly_Discrepancy_Rate__c`, `Location.Domain__c`, `Location.Franchise__c`, `Location.Has_Expired_Inventory__c`, `Location.Location_Domain__c`, `Location.Location_ID__c`, `Location.Owner_Segment__c`, `Location.Plant__c`, `Location.Regional_Manager__c`, `Location.Scan_Rate_Quarterly__c`, `Location.Scan_Rate__c`, `Location.Segment__c`, `Product2.Added_On__c`, `Product2.Catalog__c`, `Product2.Franchise__c`, `Product2.Item_Number__c`, `Product2.Item_Type__c`, `Product2.Material_Status__c`, `Product2.Product_Category__c`, `Product2.Product_Hierarchy__c`, `Product2.Product_Line__c`, `Product2.Segment__c`, `Product2.Standard_Cost__c`, `Product2.Version__c`
</details>


#### `PIM_Inventory_Read` — PIM_Inventory_Read

> Inventory domain, Read tier. Read on inventory objects; Address carries create and edit at every tier by design.

| Object | Read | Create | Edit | Delete | View All | Modify All |
|---|---|---|---|---|---|---|
| `Address` | ✔ | ✔ | ✔ |  |  |  |
| `Location` | ✔ | ✔ | ✔ |  |  |  |
| `Non_Serialized_Product__c` | ✔ |  |  |  |  |  |
| `Product2` | ✔ |  |  |  |  |  |
| `ProductItem` | ✔ |  |  |  |  |  |
| `Scan_Line__c` | ✔ |  |  |  |  |  |
| `SerializedProduct` | ✔ |  |  |  |  |  |
| `Visit` | ✔ |  |  |  |  |  |

Field permissions: 10 editable, 45 read-only.
<details><summary>Editable fields</summary>

`Address.Full_Name__c`, `Address.Phone_Number__c`, `Address.Primary_Rep__c`, `Address.SAP_Business_Partner__c`, `Address.Ship_To_Name__c`, `Address.Ship_To_Type__c`, `Address.Unit_or_Apt__c`, `Address.User__c`, `Address.Vetting_Status__c`, `Product2.Block_ESS_Auto_Replenishment__c`
</details>
<details><summary>Read-only fields</summary>

`Location.Consignment_Type__c`, `Product2.Added_On__c`, `Product2.Catalog__c`, `Product2.Franchise__c`, `Product2.Item_Number__c`, `Product2.Item_Type__c`, `Product2.Material_Status__c`, `Product2.Product_Category__c`, `Product2.Product_Hierarchy__c`, `Product2.Product_Line__c`, `Product2.Segment__c`, `Product2.Standard_Cost__c`, `Product2.Version__c`, `Scan_Line__c.Account__c`, `Scan_Line__c.Accounted_For__c`, `Scan_Line__c.Barcode_Raw__c`, `Scan_Line__c.Catalog__c`, `Scan_Line__c.Client_GUID__c`, `Scan_Line__c.Delta__c`, `Scan_Line__c.Diff__c`, `Scan_Line__c.Disposition_Status__c`, `Scan_Line__c.Disposition__c`, `Scan_Line__c.Expected_Quantity__c`, `Scan_Line__c.Expiration_Date__c`, `Scan_Line__c.In_Transit_Qty__c`, `Scan_Line__c.Inventory_Record_Id__c`, `Scan_Line__c.Is_Unknown_Barcode__c`, `Scan_Line__c.Item_Number__c`, `Scan_Line__c.Last_Discrepant_Found__c`, `Scan_Line__c.Location__c`, `Scan_Line__c.Lot_Number__c`, `Scan_Line__c.POP_Qty_Update_Notes__c`, `Scan_Line__c.POP_Quantity__c`, `Scan_Line__c.Product__c`, `Scan_Line__c.Reconciliation_Status__c`, `Scan_Line__c.Scan_Type__c`, `Scan_Line__c.Scanned_Date__c`, `Scan_Line__c.Scanned_Quantity__c`, `Scan_Line__c.Send_To_SAP__c`, `Scan_Line__c.Serial_Number__c`, `Scan_Line__c.Sterile_Confirmed__c`, `Scan_Line__c.Sync_Status__c`, `Scan_Line__c.Update_Diff_with_POP__c`, `Scan_Line__c.Variance_Reason__c`, `Scan_Line__c.Variance__c`
</details>

Tabs: `standard-Location=Visible`, `standard-ProductItem=Visible`, `standard-SerializedProduct=Visible`


#### `PIM_Inventory_ViewAll` — PIM_Inventory_ViewAll

> Inventory domain, View All: read every inventory record regardless of sharing. Composes on top of an Inventory tier. Never View All Data.

| Object | Read | Create | Edit | Delete | View All | Modify All |
|---|---|---|---|---|---|---|
| `Address` | ✔ |  |  |  | ✔ |  |
| `Location` | ✔ |  |  |  | ✔ |  |
| `Non_Serialized_Product__c` | ✔ |  |  |  | ✔ |  |
| `Product2` | ✔ |  |  |  |  |  |
| `ProductItem` | ✔ |  |  |  | ✔ |  |
| `SerializedProduct` | ✔ |  |  |  | ✔ |  |

Field permissions: 0 editable, 61 read-only.
<details><summary>Read-only fields</summary>

`Address.Full_Name__c`, `Address.Phone_Number__c`, `Address.Primary_Rep__c`, `Address.SAP_Business_Partner__c`, `Address.Ship_To_Name__c`, `Address.Ship_To_Type__c`, `Address.Unit_or_Apt__c`, `Address.User__c`, `Address.Vetting_Status__c`, `Location.Account__c`, `Location.Area_Director__c`, `Location.Average_Discrepancy_Rate__c`, `Location.Average_Qtrly_Discrepancy_Rate__c`, `Location.Consignment_Type__c`, `Location.Domain__c`, `Location.Franchise__c`, `Location.Has_Expired_Inventory__c`, `Location.Location_Domain__c`, `Location.Location_ID__c`, `Location.Owner_Segment__c`, `Location.Plant__c`, `Location.Regional_Manager__c`, `Location.Scan_Rate_Quarterly__c`, `Location.Scan_Rate__c`, `Location.Segment__c`, `Non_Serialized_Product__c.Batch_Status__c`, `Non_Serialized_Product__c.Catalog__c`, `Non_Serialized_Product__c.Committed_Quantity__c`, `Non_Serialized_Product__c.Consignment_Type__c`, `Non_Serialized_Product__c.Expiration_Date__c`, `Non_Serialized_Product__c.External_Id__c`, `Non_Serialized_Product__c.Franchise__c`, `Non_Serialized_Product__c.IsActive__c`, `Non_Serialized_Product__c.Item_Description__c`, `Non_Serialized_Product__c.Item_Number__c`, `Non_Serialized_Product__c.Last_Synced__c`, `Non_Serialized_Product__c.Lot_Number__c`, `Non_Serialized_Product__c.Plant__c`, `Non_Serialized_Product__c.Product__c`, `Non_Serialized_Product__c.Quantity__c`, `Non_Serialized_Product__c.SAP_Last_Changed__c`, `Non_Serialized_Product__c.Segment__c`, `Non_Serialized_Product__c.Sold_To__c`, `Non_Serialized_Product__c.Special_Stock_Indicator__c`, `Non_Serialized_Product__c.Storage_Location__c`, `Non_Serialized_Product__c.Version__c`, `Product2.Added_On__c`, `Product2.Block_ESS_Auto_Replenishment__c`, `Product2.Catalog__c`, `Product2.Franchise__c`, `Product2.Item_Number__c`, `Product2.Item_Type__c`, `Product2.Material_Status__c`, `Product2.Product_Category__c`, `Product2.Product_Hierarchy__c`, `Product2.Product_Line__c`, `Product2.Segment__c`, `Product2.Standard_Cost__c`, `Product2.Version__c`, `SerializedProduct.External_Id__c`, `SerializedProduct.Lot_Number__c`
</details>


#### `PIM_Log_Edit` — PIM_Log_Edit

> Integration Log domain, Edit tier: read, create and edit on PIM Integration Log. No delete, so the audit trail cannot be erased.

| Object | Read | Create | Edit | Delete | View All | Modify All |
|---|---|---|---|---|---|---|
| `Integration_Log__c` | ✔ | ✔ |  |  |  |  |
| `PIM_Integration_Log__c` | ✔ | ✔ | ✔ |  | ✔ |  |
| `PIM_Log_Entry__c` | ✔ | ✔ |  |  | ✔ |  |

Field permissions: 40 editable, 0 read-only.
<details><summary>Editable fields</summary>

`Integration_Log__c.Action_Type__c`, `Integration_Log__c.Additional_Notes__c`, `Integration_Log__c.Boomi_Process__c`, `Integration_Log__c.Comments__c`, `Integration_Log__c.Error_Message__c`, `Integration_Log__c.Execution_ID__c`, `Integration_Log__c.Integration_Flow__c`, `Integration_Log__c.Mitigated__c`, `Integration_Log__c.Object__c`, `Integration_Log__c.Record_ID__c`, `Integration_Log__c.Reference_Document__c`, `Integration_Log__c.Reprocessed_Integration_Log__c`, `Integration_Log__c.Status__c`, `Integration_Log__c.Sync_Error__c`, `Integration_Log__c.Updated_in_QAD__c`, `PIM_Integration_Log__c.Business_Process_Name__c`, `PIM_Integration_Log__c.Data_Operation__c`, `PIM_Integration_Log__c.Failure_Reason__c`, `PIM_Integration_Log__c.Linked_Reference__c`, `PIM_Integration_Log__c.Retry__c`, `PIM_Integration_Log__c.SAP_Document__c`, `PIM_Integration_Log__c.Sent_Date__c`, `PIM_Integration_Log__c.Status__c`, `PIM_Log_Entry__c.Category__c`, `PIM_Log_Entry__c.Class_Name__c`, `PIM_Log_Entry__c.Context_JSON__c`, `PIM_Log_Entry__c.Correlation_Id__c`, `PIM_Log_Entry__c.Error_Message__c`, `PIM_Log_Entry__c.Exception_Type__c`, `PIM_Log_Entry__c.Line_Number__c`, `PIM_Log_Entry__c.Method_Name__c`, `PIM_Log_Entry__c.Object_API_Name__c`, `PIM_Log_Entry__c.Occurred_On__c`, `PIM_Log_Entry__c.Record_Id__c`, `PIM_Log_Entry__c.Running_User__c`, `PIM_Log_Entry__c.Severity__c`, `PIM_Log_Entry__c.Stack_Trace__c`, `PIM_Log_Entry__c.Status__c`, `PIM_Log_Entry__c.Transaction_Id__c`, `PIM_Log_Entry__c.Trigger_Context__c`
</details>

Tabs: `PIM_Integration_Log__c=Visible`, `PIM_Log_Entry__c=Visible`


#### `PIM_MyDeliveries` — PIM_My Deliveries

> PRISM-391 My Deliveries. Read-only access for reps to their ESS replenishment shipments (Shipment, ProductTransfer, ProductRequest), the tab and its controller. No create, edit or delete: the screen never writes.

| Object | Read | Create | Edit | Delete | View All | Modify All |
|---|---|---|---|---|---|---|
| `Location` | ✔ |  |  |  |  |  |
| `Order` | ✔ |  |  |  |  |  |
| `ProductRequest` | ✔ |  |  |  |  |  |
| `ProductTransfer` | ✔ |  |  |  |  |  |
| `Shipment` | ✔ |  |  |  |  |  |

Field permissions: 0 editable, 16 read-only.
<details><summary>Read-only fields</summary>

`Location.Consignment_Type__c`, `Order.Visit__c`, `OrderItem.Catalog__c`, `Product2.Catalog__c`, `Product2.PEN_Catalog_Number__c`, `ProductRequest.Order__c`, `ProductRequest.ShipToAddress`, `ProductRequest.Status`, `ProductRequest.ZTB_Order_Number__c`, `ProductRequestLineItem.Order_Product__c`, `Shipment.ActualDeliveryDate`, `Shipment.Product_Request__c`, `Shipment.Provider`, `Shipment.Status`, `Shipment.TrackingNumber`, `Shipment.TrackingUrl`
</details>

Apex class access: `PIM_EssDeliveriesController`

Tabs: `My_DeliveriesOnline=Visible`


#### `PIM_Order_Edit` — PIM_Order_Edit

> Order domain, Edit tier: read, create and edit on Visit, Order and Order Product. No delete.

| Object | Read | Create | Edit | Delete | View All | Modify All |
|---|---|---|---|---|---|---|
| `Location` | ✔ |  |  |  |  |  |
| `Order` | ✔ | ✔ | ✔ |  |  |  |
| `Visit` | ✔ | ✔ | ✔ |  |  |  |

Field permissions: 58 editable, 12 read-only.
<details><summary>Editable fields</summary>

`Location.Consignment_Type__c`, `Order.Account_Domain__c`, `Order.Billing_Owner__c`, `Order.Billing_Status__c`, `Order.Contact_Email__c`, `Order.Contact_Name__c`, `Order.Customer_Account_Number__c`, `Order.Customer_Legal_Name__c`, `Order.Customer_Type__c`, `Order.External_Id__c`, `Order.IS_PO_Available__c`, `Order.Invoice_Number__c`, `Order.Replenishment_Order__c`, `Order.Replenishment__c`, `Order.Replenishment_recipient_Location__c`, `Order.Tax_Exempt__c`, `Order.Visit__c`, `Order.ZTR_Number__c`, `OrderItem.Catalog__c`, `OrderItem.Client_GUID__c`, `OrderItem.Discard__c`, `OrderItem.Domain__c`, `OrderItem.ESSLine_Confirmed__c`, `OrderItem.Expiration_Date__c`, `OrderItem.External_Id__c`, `OrderItem.FG__c`, `OrderItem.Integration_Sync_Note__c`, `OrderItem.Inventory_Mismatch__c`, `OrderItem.Is_Unknown_Barcode__c`, `OrderItem.Item_Number__c`, `OrderItem.LineItem_Owner__c`, `OrderItem.Lot_Number__c`, `OrderItem.Notes__c`, `OrderItem.Reason_For_Charge__c`, `OrderItem.Replenish_Item__c`, `OrderItem.Scanned_Barcode_Number__c`, `OrderItem.Serial_Number__c`, `OrderItem.Sync__c`, `OrderItem.TS_Location__c`, `OrderItem.Version__c`, `OrderItem.ZTB_Ord_Number__c`, `Visit.CSR__c`, `Visit.Case_Detail_Note__c`, `Visit.Complaint_Case_ID__c`, `Visit.Discard_Reason__c`, `Visit.Discrepancy_Quantity__c`, `Visit.Disposition_Status__c`, `Visit.Domain__c`, `Visit.ESS_Status__c`, `Visit.FIM_Diff_Report__c`, `Visit.Has_Complaint_Pending__c`, `Visit.Has_New_Hospital__c`, `Visit.Hospital_Name__c`, `Visit.Patient_Information__c`, `Visit.Ready_to_Archieve__c`, `Visit.Report_Created__c`, `Visit.Status__c`, `Visit.Total_Scanned__c`
</details>
<details><summary>Read-only fields</summary>

`Order.has_new_address__c`, `OrderItem.TS_Location_number__c`, `Visit.CFSO__c`, `Visit.Created_By_Back_Office__c`, `Visit.FSO_Review_Owner__c`, `Visit.FSO_Team__c`, `Visit.Has_Been_Split__c`, `Visit.Has_Inventory_Discrepancy__c`, `Visit.Has_Pending_Address_Review__c`, `Visit.Split_By__c`, `Visit.Split_Date__c`, `Visit.Type__c`
</details>

Apex class access: `PIM_ESSActivityController`

Custom permissions: `PIM_ESS_Back_Office`


#### `PIM_Order_LineDelete` — PIM_Order_LineDelete

> Order domain, Line-Delete tier: edit on Visit and Order, delete on Order Product only. Deleting a line item never deletes its parent. View and edit on Scan Line, PIM_Integration_Log__c

| Object | Read | Create | Edit | Delete | View All | Modify All |
|---|---|---|---|---|---|---|
| `Location` | ✔ |  |  |  |  |  |
| `Order` | ✔ | ✔ | ✔ |  |  |  |
| `PIM_Audit_Reason_Code__c` | ✔ |  |  |  |  |  |
| `PIM_Integration_Log__c` | ✔ | ✔ |  |  |  |  |
| `PIM_Location_Quarter_Metric__c` | ✔ |  |  |  |  |  |
| `Scan_Line__c` | ✔ | ✔ | ✔ | ✔ |  |  |
| `Visit` | ✔ | ✔ | ✔ |  |  |  |

Field permissions: 121 editable, 54 read-only.
<details><summary>Editable fields</summary>

`Location.Consignment_Type__c`, `Order.Account_Domain__c`, `Order.Billing_Owner__c`, `Order.Billing_Status__c`, `Order.Contact_Email__c`, `Order.Contact_Name__c`, `Order.Customer_Account_Number__c`, `Order.Customer_Legal_Name__c`, `Order.Customer_Type__c`, `Order.External_Id__c`, `Order.IS_PO_Available__c`, `Order.Invoice_Number__c`, `Order.Replenishment_Order__c`, `Order.Replenishment__c`, `Order.Replenishment_recipient_Location__c`, `Order.Tax_Exempt__c`, `Order.Visit__c`, `Order.ZTR_Number__c`, `OrderItem.Catalog__c`, `OrderItem.Client_GUID__c`, `OrderItem.Discard__c`, `OrderItem.Domain__c`, `OrderItem.ESSLine_Confirmed__c`, `OrderItem.Expiration_Date__c`, `OrderItem.External_Id__c`, `OrderItem.FG__c`, `OrderItem.Has_Photo_Attached__c`, `OrderItem.Integration_Sync_Note__c`, `OrderItem.Inventory_Mismatch__c`, `OrderItem.Is_Scanned__c`, `OrderItem.Is_Unknown_Barcode__c`, `OrderItem.Item_Description__c`, `OrderItem.Item_Number__c`, `OrderItem.LineItem_Owner__c`, `OrderItem.ListPrice`, `OrderItem.Lot_Number__c`, `OrderItem.Material_Code_SKU__c`, `OrderItem.Needs_Approval__c`, `OrderItem.Net_Price__c`, `OrderItem.Notes__c`, `OrderItem.ProductCode`, `OrderItem.Reason_For_Charge__c`, `OrderItem.Replenish_Item__c`, `OrderItem.Replenishment_Address_Ref__c`, `OrderItem.Replenishment_Address__c`, `OrderItem.Scanned_Barcode_Number__c`, `OrderItem.Serial_Number__c`, `OrderItem.Ship_To_Address__c`, `OrderItem.Shipping_Methods__c`, `OrderItem.Sync__c`, `OrderItem.TS_Location__c`, `OrderItem.Unrecognized_Inventory__c`, `OrderItem.Version_SKU_Product__c`, `OrderItem.Version__c`, `OrderItem.ZTB_Ord_Number__c`, `OrderItem.has_new_address__c`, `PIM_Integration_Log__c.Business_Process_Name__c`, `PIM_Integration_Log__c.Data_Operation__c`, `PIM_Integration_Log__c.Status__c`, `Scan_Line__c.Barcode_Raw__c`, `Scan_Line__c.Capture_Method__c`, `Scan_Line__c.Catalog__c`, `Scan_Line__c.Client_GUID__c`, `Scan_Line__c.Counterparty_Location__c`, `Scan_Line__c.Disposition_Status__c`, `Scan_Line__c.Disposition__c`, `Scan_Line__c.Expiration_Date__c`, `Scan_Line__c.Inventory_Record_Id__c`, `Scan_Line__c.Is_Reason_Row__c`, `Scan_Line__c.Is_Unknown_Barcode__c`, `Scan_Line__c.Location__c`, `Scan_Line__c.Lot_Number__c`, `Scan_Line__c.No_Photo_Available__c`, `Scan_Line__c.Not_Expected__c`, `Scan_Line__c.Product__c`, `Scan_Line__c.Reason_Detail__c`, `Scan_Line__c.Scan_Type__c`, `Scan_Line__c.Scanned_Date__c`, `Scan_Line__c.Scanned_Quantity__c`, `Scan_Line__c.Send_To_SAP__c`, `Scan_Line__c.Serial_Number__c`, `Scan_Line__c.Sterile_Confirmed__c`, `Scan_Line__c.Sync_Status__c`, `Scan_Line__c.Variance_Reason__c`, `Visit.Additional_Scan_Reason__c`, `Visit.Audit_Close_Date__c`, `Visit.Audit_Due_Date__c`, `Visit.Audit_Quarter__c`, `Visit.Audit_Status__c`, `Visit.CSR__c`, `Visit.Case_Detail_Note__c`, `Visit.Complaint_Case_ID__c`, `Visit.Delegated_From__c`, `Visit.Discard_Reason__c`, `Visit.Discrepancy_Quantity__c`, `Visit.Disposition_Status__c`, `Visit.Domain__c`, `Visit.ESS_Signature_Image__c`, `Visit.ESS_Signer_Name__c`, `Visit.ESS_Signer_Title__c`, `Visit.ESS_Status__c`, `Visit.Explanations_Submitted_Date__c`, `Visit.FIM_Diff_Report__c`, `Visit.Hospital_Address__c`, `Visit.Hospital_Name__c`, `Visit.Last_Reminder_Date__c`, `Visit.MRN_Number__c`, `Visit.Original_Owner__c`, `Visit.Patient_Date_of_Birth__c`, `Visit.Patient_Information__c`, `Visit.Patient_Name__c`, `Visit.Ready_to_Archieve__c`, `Visit.Reminder_Count__c`, `Visit.Report_Created__c`, `Visit.Started_Offline__c`, `Visit.Started_Online__c`, `Visit.Status__c`, `Visit.Submitted_After_Close__c`, `Visit.Submitted_In_Offline_Mode__c`, `Visit.Total_Scanned__c`, `Visit.Visit_Submitted_Date__c`
</details>
<details><summary>Read-only fields</summary>

`Order.has_new_address__c`, `OrderItem.Description__c`, `OrderItem.SAPOrderLine__c`, `OrderItem.SAP_Order_Number__c`, `OrderItem.TS_Location_number__c`, `PIM_Audit_Reason_Code__c.Active__c`, `PIM_Audit_Reason_Code__c.Applies_To__c`, `PIM_Audit_Reason_Code__c.Code__c`, `PIM_Audit_Reason_Code__c.Counts_As_Request_PO__c`, `PIM_Audit_Reason_Code__c.Direction__c`, `PIM_Audit_Reason_Code__c.Follow_Up_Required__c`, `PIM_Audit_Reason_Code__c.Follow_Up__c`, `PIM_Audit_Reason_Code__c.Photo_Prompt__c`, `PIM_Audit_Reason_Code__c.Posts_To_SAP__c`, `PIM_Audit_Reason_Code__c.Prompt__c`, `PIM_Audit_Reason_Code__c.Release_Mode__c`, `PIM_Audit_Reason_Code__c.Sort_Order__c`, `PIM_Location_Quarter_Metric__c.Area_Director__c`, `PIM_Location_Quarter_Metric__c.Audits_Due__c`, `PIM_Location_Quarter_Metric__c.Audits_Overdue__c`, `PIM_Location_Quarter_Metric__c.Audits_Submitted__c`, `PIM_Location_Quarter_Metric__c.Discrepancy_Rate__c`, `PIM_Location_Quarter_Metric__c.Expired_Units__c`, `PIM_Location_Quarter_Metric__c.Fiscal_Quarter__c`, `PIM_Location_Quarter_Metric__c.Frozen_Date__c`, `PIM_Location_Quarter_Metric__c.Is_Frozen__c`, `PIM_Location_Quarter_Metric__c.Is_Reconciled__c`, `PIM_Location_Quarter_Metric__c.Is_Scanned__c`, `PIM_Location_Quarter_Metric__c.Location__c`, `PIM_Location_Quarter_Metric__c.Reconciled_Count__c`, `PIM_Location_Quarter_Metric__c.Region__c`, `PIM_Location_Quarter_Metric__c.Regional_Manager__c`, `PIM_Location_Quarter_Metric__c.Scanned_Count__c`, `PIM_Location_Quarter_Metric__c.Segment__c`, `PIM_Location_Quarter_Metric__c.Stock_Type__c`, `Scan_Line__c.Accounted_For__c`, `Scan_Line__c.Diff__c`, `Scan_Line__c.In_Transit_Qty__c`, `Scan_Line__c.Is_Recon_Row__c`, `Scan_Line__c.Item_Key__c`, `Visit.Account_Name__c`, `Visit.CFSO__c`, `Visit.Created_By_Back_Office__c`, `Visit.FSO_Review_Owner__c`, `Visit.FSO_Team__c`, `Visit.Has_Been_Split__c`, `Visit.Has_Complaint_Pending__c`, `Visit.Has_Inventory_Discrepancy__c`, `Visit.Has_New_Hospital__c`, `Visit.Is_My_ESS_Visit__c`, `Visit.Recon_Balanced__c`, `Visit.Split_By__c`, `Visit.Split_Date__c`, `Visit.Type__c`
</details>

Apex class access: `PIM_AuditOfflinePrimeController`


#### `PIM_Order_Read` — PIM_Order_Read

> Order domain, Read tier: Visit, Order and Order Product.

| Object | Read | Create | Edit | Delete | View All | Modify All |
|---|---|---|---|---|---|---|
| `Location` | ✔ |  |  |  |  |  |
| `Order` | ✔ |  |  |  |  |  |
| `Visit` | ✔ |  |  |  |  |  |

Field permissions: 1 editable, 64 read-only.
<details><summary>Editable fields</summary>

`Visit.Disposition_Status__c`
</details>
<details><summary>Read-only fields</summary>

`Location.Consignment_Type__c`, `Order.Account_Domain__c`, `Order.Billing_Owner__c`, `Order.Billing_Status__c`, `Order.Contact_Email__c`, `Order.Contact_Name__c`, `Order.Customer_Account_Number__c`, `Order.Customer_Legal_Name__c`, `Order.Customer_Type__c`, `Order.External_Id__c`, `Order.IS_PO_Available__c`, `Order.Invoice_Number__c`, `Order.Replenishment_Order__c`, `Order.Replenishment__c`, `Order.Replenishment_recipient_Location__c`, `Order.Tax_Exempt__c`, `Order.Visit__c`, `Order.ZTR_Number__c`, `Order.has_new_address__c`, `OrderItem.Catalog__c`, `OrderItem.Client_GUID__c`, `OrderItem.Discard__c`, `OrderItem.Domain__c`, `OrderItem.ESSLine_Confirmed__c`, `OrderItem.Expiration_Date__c`, `OrderItem.External_Id__c`, `OrderItem.FG__c`, `OrderItem.Integration_Sync_Note__c`, `OrderItem.Inventory_Mismatch__c`, `OrderItem.Is_Unknown_Barcode__c`, `OrderItem.Item_Number__c`, `OrderItem.LineItem_Owner__c`, `OrderItem.Lot_Number__c`, `OrderItem.Notes__c`, `OrderItem.Reason_For_Charge__c`, `OrderItem.Replenish_Item__c`, `OrderItem.Scanned_Barcode_Number__c`, `OrderItem.Serial_Number__c`, `OrderItem.Sync__c`, `OrderItem.TS_Location__c`, `OrderItem.TS_Location_number__c`, `OrderItem.Version__c`, `OrderItem.ZTB_Ord_Number__c`, `Visit.CFSO__c`, `Visit.CSR__c`, `Visit.Case_Detail_Note__c`, `Visit.Complaint_Case_ID__c`, `Visit.Created_By_Back_Office__c`, `Visit.Discard_Reason__c`, `Visit.Discrepancy_Quantity__c`, `Visit.Domain__c`, `Visit.ESS_Status__c`, `Visit.FIM_Diff_Report__c`, `Visit.FSO_Review_Owner__c`, `Visit.FSO_Team__c`, `Visit.Has_Been_Split__c`, `Visit.Hospital_Name__c`, `Visit.Ready_to_Archieve__c`, `Visit.Report_Created__c`, `Visit.Split_By__c`, `Visit.Split_Date__c`, `Visit.Status__c`, `Visit.Total_Scanned__c`, `Visit.Type__c`
</details>


#### `PIM_Order_ViewAll` — PIM_Order_ViewAll

> Order domain, View All: read every Visit, Order and Order Product regardless of sharing. Composes on top of an Order tier. Never View All Data.

| Object | Read | Create | Edit | Delete | View All | Modify All |
|---|---|---|---|---|---|---|
| `Location` | ✔ |  |  |  | ✔ |  |
| `Order` | ✔ |  |  |  | ✔ |  |
| `PIM_Integration_Log__c` | ✔ |  |  |  | ✔ |  |
| `ProductRequest` | ✔ |  |  |  | ✔ |  |
| `ProductTransfer` | ✔ |  |  |  | ✔ |  |
| `Shipment` | ✔ |  |  |  | ✔ |  |
| `Visit` | ✔ |  |  |  | ✔ |  |

Field permissions: 1 editable, 73 read-only.
<details><summary>Editable fields</summary>

`Visit.Disposition_Status__c`
</details>
<details><summary>Read-only fields</summary>

`Location.Consignment_Type__c`, `Order.Account_Domain__c`, `Order.Billing_Owner__c`, `Order.Billing_Status__c`, `Order.Contact_Email__c`, `Order.Contact_Name__c`, `Order.Customer_Account_Number__c`, `Order.Customer_Legal_Name__c`, `Order.Customer_Type__c`, `Order.External_Id__c`, `Order.IS_PO_Available__c`, `Order.Invoice_Number__c`, `Order.Replenishment_Order__c`, `Order.Replenishment__c`, `Order.Replenishment_recipient_Location__c`, `Order.Tax_Exempt__c`, `Order.Visit__c`, `Order.ZTR_Number__c`, `Order.has_new_address__c`, `OrderItem.Catalog__c`, `OrderItem.Client_GUID__c`, `OrderItem.Discard__c`, `OrderItem.Domain__c`, `OrderItem.ESSLine_Confirmed__c`, `OrderItem.Expiration_Date__c`, `OrderItem.External_Id__c`, `OrderItem.FG__c`, `OrderItem.Integration_Sync_Note__c`, `OrderItem.Inventory_Mismatch__c`, `OrderItem.Is_Unknown_Barcode__c`, `OrderItem.Item_Number__c`, `OrderItem.LineItem_Owner__c`, `OrderItem.Lot_Number__c`, `OrderItem.Notes__c`, `OrderItem.Reason_For_Charge__c`, `OrderItem.Replenish_Item__c`, `OrderItem.Scanned_Barcode_Number__c`, `OrderItem.Serial_Number__c`, `OrderItem.Sync__c`, `OrderItem.TS_Location__c`, `OrderItem.TS_Location_number__c`, `OrderItem.Version__c`, `OrderItem.ZTB_Ord_Number__c`, `PIM_Integration_Log__c.Business_Process_Name__c`, `PIM_Integration_Log__c.Data_Operation__c`, `PIM_Integration_Log__c.Failure_Reason__c`, `PIM_Integration_Log__c.Key__c`, `PIM_Integration_Log__c.Linked_Reference__c`, `PIM_Integration_Log__c.SAP_Document__c`, `PIM_Integration_Log__c.Sent_Date__c`, `PIM_Integration_Log__c.Status__c`, `PIM_Integration_Log__c.View_SF_Record__c`, `Visit.CFSO__c`, `Visit.CSR__c`, `Visit.Case_Detail_Note__c`, `Visit.Complaint_Case_ID__c`, `Visit.Created_By_Back_Office__c`, `Visit.Discard_Reason__c`, `Visit.Discrepancy_Quantity__c`, `Visit.Domain__c`, `Visit.ESS_Status__c`, `Visit.FIM_Diff_Report__c`, `Visit.FSO_Review_Owner__c`, `Visit.FSO_Team__c`, `Visit.Has_Been_Split__c`, `Visit.Hospital_Name__c`, `Visit.Ready_to_Archieve__c`, `Visit.Report_Created__c`, `Visit.Split_By__c`, `Visit.Split_Date__c`, `Visit.Status__c`, `Visit.Total_Scanned__c`, `Visit.Type__c`
</details>


#### `PIM_Recon_Edit` — PIM_Recon_Edit

> Reconciliation domain, Edit tier: create and edit on audit Visits and lot movements, read on locations. No delete.

| Object | Read | Create | Edit | Delete | View All | Modify All |
|---|---|---|---|---|---|---|
| `Location` | ✔ |  |  |  |  |  |
| `Lot_Movement__c` | ✔ | ✔ | ✔ |  |  |  |
| `PIM_Audit_Exchange__c` | ✔ |  |  |  |  |  |
| `PIM_Audit_Lot_Movement__c` | ✔ |  |  |  |  |  |
| `PIM_Audit_Reason_Code__c` | ✔ |  |  |  |  |  |
| `PIM_ERP_Transaction__c` | ✔ |  |  |  |  |  |
| `PIM_Location_Quarter_Metric__c` | ✔ |  |  |  |  |  |
| `PIM_Recon_Doc_Type__c` | ✔ |  |  |  |  |  |
| `PIM_Swap_Rule__c` | ✔ |  |  |  |  |  |
| `Scan_Line__c` | ✔ |  | ✔ |  |  |  |
| `Visit` | ✔ | ✔ | ✔ |  |  |  |

Field permissions: 17 editable, 142 read-only.
<details><summary>Editable fields</summary>

`Location.Consignment_Type__c`, `Scan_Line__c.Manual_Accounted_For__c`, `Scan_Line__c.Recon_Note__c`, `Visit.CSR__c`, `Visit.Case_Detail_Note__c`, `Visit.Complaint_Case_ID__c`, `Visit.Discard_Reason__c`, `Visit.Discrepancy_Quantity__c`, `Visit.Disposition_Status__c`, `Visit.Domain__c`, `Visit.ESS_Status__c`, `Visit.FIM_Diff_Report__c`, `Visit.Hospital_Name__c`, `Visit.Ready_to_Archieve__c`, `Visit.Report_Created__c`, `Visit.Status__c`, `Visit.Total_Scanned__c`
</details>
<details><summary>Read-only fields</summary>

`PIM_Audit_Exchange__c.Error_Message__c`, `PIM_Audit_Exchange__c.Excluded_From_Posting__c`, `PIM_Audit_Exchange__c.Over_Line__c`, `PIM_Audit_Exchange__c.Quantity__c`, `PIM_Audit_Exchange__c.SAP_Document__c`, `PIM_Audit_Exchange__c.Short_Line__c`, `PIM_Audit_Exchange__c.Status__c`, `PIM_Audit_Exchange__c.Sync_Status__c`, `PIM_Audit_Lot_Movement__c.Action__c`, `PIM_Audit_Lot_Movement__c.Batch_In__c`, `PIM_Audit_Lot_Movement__c.Batch_Out__c`, `PIM_Audit_Lot_Movement__c.Error_Message__c`, `PIM_Audit_Lot_Movement__c.Excluded_From_Posting__c`, `PIM_Audit_Lot_Movement__c.Expiration_Date_In__c`, `PIM_Audit_Lot_Movement__c.Expiration_Date_Out__c`, `PIM_Audit_Lot_Movement__c.Freeze_Date__c`, `PIM_Audit_Lot_Movement__c.Frozen__c`, `PIM_Audit_Lot_Movement__c.In_Line__c`, `PIM_Audit_Lot_Movement__c.Location__c`, `PIM_Audit_Lot_Movement__c.Material_In__c`, `PIM_Audit_Lot_Movement__c.Material_Out__c`, `PIM_Audit_Lot_Movement__c.Out_Line__c`, `PIM_Audit_Lot_Movement__c.Plant__c`, `PIM_Audit_Lot_Movement__c.Quantity__c`, `PIM_Audit_Lot_Movement__c.Sent_Date__c`, `PIM_Audit_Lot_Movement__c.Sync_Status__c`, `PIM_Audit_Reason_Code__c.Active__c`, `PIM_Audit_Reason_Code__c.Applies_To__c`, `PIM_Audit_Reason_Code__c.Code__c`, `PIM_Audit_Reason_Code__c.Counts_As_Request_PO__c`, `PIM_Audit_Reason_Code__c.Direction__c`, `PIM_Audit_Reason_Code__c.Follow_Up_Required__c`, `PIM_Audit_Reason_Code__c.Follow_Up__c`, `PIM_Audit_Reason_Code__c.Photo_Prompt__c`, `PIM_Audit_Reason_Code__c.Posts_To_SAP__c`, `PIM_Audit_Reason_Code__c.Prompt__c`, `PIM_Audit_Reason_Code__c.Release_Mode__c`, `PIM_Audit_Reason_Code__c.SAP_Header_Text__c`, `PIM_Audit_Reason_Code__c.SAP_Movement_Reason__c`, `PIM_Audit_Reason_Code__c.SAP_Movement_Type__c`, `PIM_Audit_Reason_Code__c.Sort_Order__c`, `PIM_ERP_Transaction__c.Applied_As__c`, `PIM_ERP_Transaction__c.Applied_Visit__c`, `PIM_ERP_Transaction__c.Catalog__c`, `PIM_ERP_Transaction__c.Document_Line__c`, `PIM_ERP_Transaction__c.Document_Number__c`, `PIM_ERP_Transaction__c.Document_Type__c`, `PIM_ERP_Transaction__c.Location_ID__c`, `PIM_ERP_Transaction__c.Location__c`, `PIM_ERP_Transaction__c.Lot_Number__c`, `PIM_ERP_Transaction__c.Plant__c`, `PIM_ERP_Transaction__c.Posting_Date__c`, `PIM_ERP_Transaction__c.Qty_Applied__c`, `PIM_ERP_Transaction__c.Quantity__c`, `PIM_ERP_Transaction__c.Reference_Document__c`, `PIM_ERP_Transaction__c.Sold_To__c`, `PIM_Location_Quarter_Metric__c.Area_Director__c`, `PIM_Location_Quarter_Metric__c.Audits_Due__c`, `PIM_Location_Quarter_Metric__c.Audits_Overdue__c`, `PIM_Location_Quarter_Metric__c.Audits_Submitted__c`, `PIM_Location_Quarter_Metric__c.Discrepancy_Rate__c`, `PIM_Location_Quarter_Metric__c.Expired_Units__c`, `PIM_Location_Quarter_Metric__c.Fiscal_Quarter__c`, `PIM_Location_Quarter_Metric__c.Frozen_Date__c`, `PIM_Location_Quarter_Metric__c.Is_Frozen__c`, `PIM_Location_Quarter_Metric__c.Is_Reconciled__c`, `PIM_Location_Quarter_Metric__c.Is_Scanned__c`, `PIM_Location_Quarter_Metric__c.Location__c`, `PIM_Location_Quarter_Metric__c.Reconciled_Count__c`, `PIM_Location_Quarter_Metric__c.Region__c`, `PIM_Location_Quarter_Metric__c.Regional_Manager__c`, `PIM_Location_Quarter_Metric__c.Scanned_Count__c`, `PIM_Location_Quarter_Metric__c.Segment__c`, `PIM_Location_Quarter_Metric__c.Stock_Type__c`, `PIM_Recon_Doc_Type__c.Active__c`, `PIM_Recon_Doc_Type__c.Applies_To__c`, `PIM_Swap_Rule__c.Active__c`, `PIM_Swap_Rule__c.From_Category__c`, `PIM_Swap_Rule__c.Key__c`, `PIM_Swap_Rule__c.Note__c`, `PIM_Swap_Rule__c.To_Category__c`, `Scan_Line__c.Accounted_For__c`, `Scan_Line__c.Adjustment_Qty__c`, `Scan_Line__c.Capture_Method__c`, `Scan_Line__c.Category_Key__c`, `Scan_Line__c.Counterparty_Location__c`, `Scan_Line__c.Days_Missing__c`, `Scan_Line__c.Delta__c`, `Scan_Line__c.Diff__c`, `Scan_Line__c.Excluded_From_Posting__c`, `Scan_Line__c.Expected_Quantity__c`, `Scan_Line__c.Expiration_Date__c`, `Scan_Line__c.Is_Reason_Row__c`, `Scan_Line__c.Is_Recon_Row__c`, `Scan_Line__c.Item_Key__c`, `Scan_Line__c.Last_Scanned_Date__c`, `Scan_Line__c.Lot_Number__c`, `Scan_Line__c.Missing_Carried_Forward__c`, `Scan_Line__c.Missing_Since__c`, `Scan_Line__c.Missing_Value__c`, `Scan_Line__c.No_Photo_Available__c`, `Scan_Line__c.Not_Expected__c`, `Scan_Line__c.Product__c`, `Scan_Line__c.Reason_Detail__c`, `Scan_Line__c.Recon_Key__c`, `Scan_Line__c.Recon_Line__c`, `Scan_Line__c.Reconciliation_Status__c`, `Scan_Line__c.Scanned_Date__c`, `Scan_Line__c.Scanned_Quantity__c`, `Scan_Line__c.Serial_Number__c`, `Scan_Line__c.Sync_Status__c`, `Scan_Line__c.Variance_Reason__c`, `Visit.Additional_Scan_Reason__c`, `Visit.Audit_Close_Date__c`, `Visit.Audit_Discard_Reason__c`, `Visit.Audit_Discrepancy_Rate__c`, `Visit.Audit_Due_Date__c`, `Visit.Audit_Quarter__c`, `Visit.Audit_Status__c`, `Visit.CFSO__c`, `Visit.Category_Hold_Cleared__c`, `Visit.Created_By_Back_Office__c`, `Visit.Delegated_From__c`, `Visit.Expected_Frozen_At__c`, `Visit.Explanations_Finished_At__c`, `Visit.Explanations_Submitted_Date__c`, `Visit.FSO_Review_Owner__c`, `Visit.FSO_Team__c`, `Visit.Has_Been_Split__c`, `Visit.Is_Replaced__c`, `Visit.Last_Reminder_Date__c`, `Visit.Original_Owner__c`, `Visit.Recon_Balanced__c`, `Visit.Recon_Last_Run__c`, `Visit.Recon_Review_Reason__c`, `Visit.Reminder_Count__c`, `Visit.Replaces_Audit__c`, `Visit.Split_By__c`, `Visit.Split_Date__c`, `Visit.Submitted_After_Close__c`, `Visit.Type__c`, `Visit.Visit_Submitted_Date__c`
</details>

Apex class access: `PIM_AuditReleaseController`, `PIM_AuditWorkbenchController`

Custom permissions: `PIM_Audit_Recon_Edit`


#### `PIM_Recon_LineDelete` — PIM_Recon_LineDelete

> Reconciliation domain, Line-Delete tier: everything in the Edit tier (audit recon row edits, PIM_Audit_Recon_Edit) for the recon team. Grants no delete yet: the run-line objects it is named for are not built.

| Object | Read | Create | Edit | Delete | View All | Modify All |
|---|---|---|---|---|---|---|
| `Location` | ✔ |  |  |  |  |  |
| `Lot_Movement__c` | ✔ | ✔ | ✔ |  |  |  |
| `PIM_Audit_Exchange__c` | ✔ |  |  |  |  |  |
| `PIM_Audit_Lot_Movement__c` | ✔ |  |  |  |  |  |
| `PIM_Audit_Reason_Code__c` | ✔ |  |  |  |  |  |
| `PIM_ERP_Transaction__c` | ✔ |  |  |  |  |  |
| `PIM_Location_Quarter_Metric__c` | ✔ |  |  |  |  |  |
| `PIM_Recon_Doc_Type__c` | ✔ |  |  |  |  |  |
| `PIM_Swap_Rule__c` | ✔ |  |  |  |  |  |
| `Scan_Line__c` | ✔ |  | ✔ |  |  |  |
| `Visit` | ✔ | ✔ | ✔ |  |  |  |

Field permissions: 17 editable, 142 read-only.
<details><summary>Editable fields</summary>

`Location.Consignment_Type__c`, `Scan_Line__c.Manual_Accounted_For__c`, `Scan_Line__c.Recon_Note__c`, `Visit.CSR__c`, `Visit.Case_Detail_Note__c`, `Visit.Complaint_Case_ID__c`, `Visit.Discard_Reason__c`, `Visit.Discrepancy_Quantity__c`, `Visit.Disposition_Status__c`, `Visit.Domain__c`, `Visit.ESS_Status__c`, `Visit.FIM_Diff_Report__c`, `Visit.Hospital_Name__c`, `Visit.Ready_to_Archieve__c`, `Visit.Report_Created__c`, `Visit.Status__c`, `Visit.Total_Scanned__c`
</details>
<details><summary>Read-only fields</summary>

`PIM_Audit_Exchange__c.Error_Message__c`, `PIM_Audit_Exchange__c.Excluded_From_Posting__c`, `PIM_Audit_Exchange__c.Over_Line__c`, `PIM_Audit_Exchange__c.Quantity__c`, `PIM_Audit_Exchange__c.SAP_Document__c`, `PIM_Audit_Exchange__c.Short_Line__c`, `PIM_Audit_Exchange__c.Status__c`, `PIM_Audit_Exchange__c.Sync_Status__c`, `PIM_Audit_Lot_Movement__c.Action__c`, `PIM_Audit_Lot_Movement__c.Batch_In__c`, `PIM_Audit_Lot_Movement__c.Batch_Out__c`, `PIM_Audit_Lot_Movement__c.Error_Message__c`, `PIM_Audit_Lot_Movement__c.Excluded_From_Posting__c`, `PIM_Audit_Lot_Movement__c.Expiration_Date_In__c`, `PIM_Audit_Lot_Movement__c.Expiration_Date_Out__c`, `PIM_Audit_Lot_Movement__c.Freeze_Date__c`, `PIM_Audit_Lot_Movement__c.Frozen__c`, `PIM_Audit_Lot_Movement__c.In_Line__c`, `PIM_Audit_Lot_Movement__c.Location__c`, `PIM_Audit_Lot_Movement__c.Material_In__c`, `PIM_Audit_Lot_Movement__c.Material_Out__c`, `PIM_Audit_Lot_Movement__c.Out_Line__c`, `PIM_Audit_Lot_Movement__c.Plant__c`, `PIM_Audit_Lot_Movement__c.Quantity__c`, `PIM_Audit_Lot_Movement__c.Sent_Date__c`, `PIM_Audit_Lot_Movement__c.Sync_Status__c`, `PIM_Audit_Reason_Code__c.Active__c`, `PIM_Audit_Reason_Code__c.Applies_To__c`, `PIM_Audit_Reason_Code__c.Code__c`, `PIM_Audit_Reason_Code__c.Counts_As_Request_PO__c`, `PIM_Audit_Reason_Code__c.Direction__c`, `PIM_Audit_Reason_Code__c.Follow_Up_Required__c`, `PIM_Audit_Reason_Code__c.Follow_Up__c`, `PIM_Audit_Reason_Code__c.Photo_Prompt__c`, `PIM_Audit_Reason_Code__c.Posts_To_SAP__c`, `PIM_Audit_Reason_Code__c.Prompt__c`, `PIM_Audit_Reason_Code__c.Release_Mode__c`, `PIM_Audit_Reason_Code__c.SAP_Header_Text__c`, `PIM_Audit_Reason_Code__c.SAP_Movement_Reason__c`, `PIM_Audit_Reason_Code__c.SAP_Movement_Type__c`, `PIM_Audit_Reason_Code__c.Sort_Order__c`, `PIM_ERP_Transaction__c.Applied_As__c`, `PIM_ERP_Transaction__c.Applied_Visit__c`, `PIM_ERP_Transaction__c.Catalog__c`, `PIM_ERP_Transaction__c.Document_Line__c`, `PIM_ERP_Transaction__c.Document_Number__c`, `PIM_ERP_Transaction__c.Document_Type__c`, `PIM_ERP_Transaction__c.Location_ID__c`, `PIM_ERP_Transaction__c.Location__c`, `PIM_ERP_Transaction__c.Lot_Number__c`, `PIM_ERP_Transaction__c.Plant__c`, `PIM_ERP_Transaction__c.Posting_Date__c`, `PIM_ERP_Transaction__c.Qty_Applied__c`, `PIM_ERP_Transaction__c.Quantity__c`, `PIM_ERP_Transaction__c.Reference_Document__c`, `PIM_ERP_Transaction__c.Sold_To__c`, `PIM_Location_Quarter_Metric__c.Area_Director__c`, `PIM_Location_Quarter_Metric__c.Audits_Due__c`, `PIM_Location_Quarter_Metric__c.Audits_Overdue__c`, `PIM_Location_Quarter_Metric__c.Audits_Submitted__c`, `PIM_Location_Quarter_Metric__c.Discrepancy_Rate__c`, `PIM_Location_Quarter_Metric__c.Expired_Units__c`, `PIM_Location_Quarter_Metric__c.Fiscal_Quarter__c`, `PIM_Location_Quarter_Metric__c.Frozen_Date__c`, `PIM_Location_Quarter_Metric__c.Is_Frozen__c`, `PIM_Location_Quarter_Metric__c.Is_Reconciled__c`, `PIM_Location_Quarter_Metric__c.Is_Scanned__c`, `PIM_Location_Quarter_Metric__c.Location__c`, `PIM_Location_Quarter_Metric__c.Reconciled_Count__c`, `PIM_Location_Quarter_Metric__c.Region__c`, `PIM_Location_Quarter_Metric__c.Regional_Manager__c`, `PIM_Location_Quarter_Metric__c.Scanned_Count__c`, `PIM_Location_Quarter_Metric__c.Segment__c`, `PIM_Location_Quarter_Metric__c.Stock_Type__c`, `PIM_Recon_Doc_Type__c.Active__c`, `PIM_Recon_Doc_Type__c.Applies_To__c`, `PIM_Swap_Rule__c.Active__c`, `PIM_Swap_Rule__c.From_Category__c`, `PIM_Swap_Rule__c.Key__c`, `PIM_Swap_Rule__c.Note__c`, `PIM_Swap_Rule__c.To_Category__c`, `Scan_Line__c.Accounted_For__c`, `Scan_Line__c.Adjustment_Qty__c`, `Scan_Line__c.Capture_Method__c`, `Scan_Line__c.Category_Key__c`, `Scan_Line__c.Counterparty_Location__c`, `Scan_Line__c.Days_Missing__c`, `Scan_Line__c.Delta__c`, `Scan_Line__c.Diff__c`, `Scan_Line__c.Excluded_From_Posting__c`, `Scan_Line__c.Expected_Quantity__c`, `Scan_Line__c.Expiration_Date__c`, `Scan_Line__c.Is_Reason_Row__c`, `Scan_Line__c.Is_Recon_Row__c`, `Scan_Line__c.Item_Key__c`, `Scan_Line__c.Last_Scanned_Date__c`, `Scan_Line__c.Lot_Number__c`, `Scan_Line__c.Missing_Carried_Forward__c`, `Scan_Line__c.Missing_Since__c`, `Scan_Line__c.Missing_Value__c`, `Scan_Line__c.No_Photo_Available__c`, `Scan_Line__c.Not_Expected__c`, `Scan_Line__c.Product__c`, `Scan_Line__c.Reason_Detail__c`, `Scan_Line__c.Recon_Key__c`, `Scan_Line__c.Recon_Line__c`, `Scan_Line__c.Reconciliation_Status__c`, `Scan_Line__c.Scanned_Date__c`, `Scan_Line__c.Scanned_Quantity__c`, `Scan_Line__c.Serial_Number__c`, `Scan_Line__c.Sync_Status__c`, `Scan_Line__c.Variance_Reason__c`, `Visit.Additional_Scan_Reason__c`, `Visit.Audit_Close_Date__c`, `Visit.Audit_Discard_Reason__c`, `Visit.Audit_Discrepancy_Rate__c`, `Visit.Audit_Due_Date__c`, `Visit.Audit_Quarter__c`, `Visit.Audit_Status__c`, `Visit.CFSO__c`, `Visit.Category_Hold_Cleared__c`, `Visit.Created_By_Back_Office__c`, `Visit.Delegated_From__c`, `Visit.Expected_Frozen_At__c`, `Visit.Explanations_Finished_At__c`, `Visit.Explanations_Submitted_Date__c`, `Visit.FSO_Review_Owner__c`, `Visit.FSO_Team__c`, `Visit.Has_Been_Split__c`, `Visit.Is_Replaced__c`, `Visit.Last_Reminder_Date__c`, `Visit.Original_Owner__c`, `Visit.Recon_Balanced__c`, `Visit.Recon_Last_Run__c`, `Visit.Recon_Review_Reason__c`, `Visit.Reminder_Count__c`, `Visit.Replaces_Audit__c`, `Visit.Split_By__c`, `Visit.Split_Date__c`, `Visit.Submitted_After_Close__c`, `Visit.Type__c`, `Visit.Visit_Submitted_Date__c`
</details>

Apex class access: `PIM_AuditReleaseController`, `PIM_AuditWorkbenchController`

Custom permissions: `PIM_Audit_Recon_Edit`


#### `PIM_Recon_Read` — PIM_Recon_Read

> Reconciliation domain, Read tier: runs, run lines, scan lines, lot movements and ERP transactions.

| Object | Read | Create | Edit | Delete | View All | Modify All |
|---|---|---|---|---|---|---|
| `Location` | ✔ |  |  |  |  |  |
| `Lot_Movement__c` | ✔ |  |  |  |  |  |
| `PIM_Audit_Exchange__c` | ✔ |  |  |  |  |  |
| `PIM_Audit_Lot_Movement__c` | ✔ |  |  |  |  |  |
| `PIM_Audit_Reason_Code__c` | ✔ |  |  |  |  |  |
| `PIM_ERP_Transaction__c` | ✔ |  |  |  |  |  |
| `PIM_Location_Quarter_Metric__c` | ✔ |  |  |  |  |  |
| `PIM_Recon_Doc_Type__c` | ✔ |  |  |  |  |  |
| `PIM_Swap_Rule__c` | ✔ |  |  |  |  |  |
| `Scan_Line__c` | ✔ |  |  |  |  |  |
| `Visit` | ✔ |  |  |  |  |  |

Field permissions: 1 editable, 158 read-only.
<details><summary>Editable fields</summary>

`Visit.Disposition_Status__c`
</details>
<details><summary>Read-only fields</summary>

`Location.Consignment_Type__c`, `PIM_Audit_Exchange__c.Error_Message__c`, `PIM_Audit_Exchange__c.Excluded_From_Posting__c`, `PIM_Audit_Exchange__c.Over_Line__c`, `PIM_Audit_Exchange__c.Quantity__c`, `PIM_Audit_Exchange__c.SAP_Document__c`, `PIM_Audit_Exchange__c.Short_Line__c`, `PIM_Audit_Exchange__c.Status__c`, `PIM_Audit_Exchange__c.Sync_Status__c`, `PIM_Audit_Lot_Movement__c.Action__c`, `PIM_Audit_Lot_Movement__c.Batch_In__c`, `PIM_Audit_Lot_Movement__c.Batch_Out__c`, `PIM_Audit_Lot_Movement__c.Error_Message__c`, `PIM_Audit_Lot_Movement__c.Excluded_From_Posting__c`, `PIM_Audit_Lot_Movement__c.Expiration_Date_In__c`, `PIM_Audit_Lot_Movement__c.Expiration_Date_Out__c`, `PIM_Audit_Lot_Movement__c.Freeze_Date__c`, `PIM_Audit_Lot_Movement__c.Frozen__c`, `PIM_Audit_Lot_Movement__c.In_Line__c`, `PIM_Audit_Lot_Movement__c.Location__c`, `PIM_Audit_Lot_Movement__c.Material_In__c`, `PIM_Audit_Lot_Movement__c.Material_Out__c`, `PIM_Audit_Lot_Movement__c.Out_Line__c`, `PIM_Audit_Lot_Movement__c.Plant__c`, `PIM_Audit_Lot_Movement__c.Quantity__c`, `PIM_Audit_Lot_Movement__c.Sent_Date__c`, `PIM_Audit_Lot_Movement__c.Sync_Status__c`, `PIM_Audit_Reason_Code__c.Active__c`, `PIM_Audit_Reason_Code__c.Applies_To__c`, `PIM_Audit_Reason_Code__c.Code__c`, `PIM_Audit_Reason_Code__c.Counts_As_Request_PO__c`, `PIM_Audit_Reason_Code__c.Direction__c`, `PIM_Audit_Reason_Code__c.Follow_Up_Required__c`, `PIM_Audit_Reason_Code__c.Follow_Up__c`, `PIM_Audit_Reason_Code__c.Photo_Prompt__c`, `PIM_Audit_Reason_Code__c.Posts_To_SAP__c`, `PIM_Audit_Reason_Code__c.Prompt__c`, `PIM_Audit_Reason_Code__c.Release_Mode__c`, `PIM_Audit_Reason_Code__c.SAP_Header_Text__c`, `PIM_Audit_Reason_Code__c.SAP_Movement_Reason__c`, `PIM_Audit_Reason_Code__c.SAP_Movement_Type__c`, `PIM_Audit_Reason_Code__c.Sort_Order__c`, `PIM_ERP_Transaction__c.Applied_As__c`, `PIM_ERP_Transaction__c.Applied_Visit__c`, `PIM_ERP_Transaction__c.Catalog__c`, `PIM_ERP_Transaction__c.Document_Line__c`, `PIM_ERP_Transaction__c.Document_Number__c`, `PIM_ERP_Transaction__c.Document_Type__c`, `PIM_ERP_Transaction__c.Location_ID__c`, `PIM_ERP_Transaction__c.Location__c`, `PIM_ERP_Transaction__c.Lot_Number__c`, `PIM_ERP_Transaction__c.Plant__c`, `PIM_ERP_Transaction__c.Posting_Date__c`, `PIM_ERP_Transaction__c.Qty_Applied__c`, `PIM_ERP_Transaction__c.Quantity__c`, `PIM_ERP_Transaction__c.Reference_Document__c`, `PIM_ERP_Transaction__c.Sold_To__c`, `PIM_Location_Quarter_Metric__c.Area_Director__c`, `PIM_Location_Quarter_Metric__c.Audits_Due__c`, `PIM_Location_Quarter_Metric__c.Audits_Overdue__c`, `PIM_Location_Quarter_Metric__c.Audits_Submitted__c`, `PIM_Location_Quarter_Metric__c.Discrepancy_Rate__c`, `PIM_Location_Quarter_Metric__c.Expired_Units__c`, `PIM_Location_Quarter_Metric__c.Fiscal_Quarter__c`, `PIM_Location_Quarter_Metric__c.Frozen_Date__c`, `PIM_Location_Quarter_Metric__c.Is_Frozen__c`, `PIM_Location_Quarter_Metric__c.Is_Reconciled__c`, `PIM_Location_Quarter_Metric__c.Is_Scanned__c`, `PIM_Location_Quarter_Metric__c.Location__c`, `PIM_Location_Quarter_Metric__c.Reconciled_Count__c`, `PIM_Location_Quarter_Metric__c.Region__c`, `PIM_Location_Quarter_Metric__c.Regional_Manager__c`, `PIM_Location_Quarter_Metric__c.Scanned_Count__c`, `PIM_Location_Quarter_Metric__c.Segment__c`, `PIM_Location_Quarter_Metric__c.Stock_Type__c`, `PIM_Recon_Doc_Type__c.Active__c`, `PIM_Recon_Doc_Type__c.Applies_To__c`, `PIM_Swap_Rule__c.Active__c`, `PIM_Swap_Rule__c.From_Category__c`, `PIM_Swap_Rule__c.Key__c`, `PIM_Swap_Rule__c.Note__c`, `PIM_Swap_Rule__c.To_Category__c`, `Scan_Line__c.Accounted_For__c`, `Scan_Line__c.Adjustment_Qty__c`, `Scan_Line__c.Capture_Method__c`, `Scan_Line__c.Category_Key__c`, `Scan_Line__c.Counterparty_Location__c`, `Scan_Line__c.Days_Missing__c`, `Scan_Line__c.Delta__c`, `Scan_Line__c.Diff__c`, `Scan_Line__c.Excluded_From_Posting__c`, `Scan_Line__c.Expected_Quantity__c`, `Scan_Line__c.Expiration_Date__c`, `Scan_Line__c.Is_Reason_Row__c`, `Scan_Line__c.Is_Recon_Row__c`, `Scan_Line__c.Item_Key__c`, `Scan_Line__c.Last_Scanned_Date__c`, `Scan_Line__c.Lot_Number__c`, `Scan_Line__c.Manual_Accounted_For__c`, `Scan_Line__c.Missing_Carried_Forward__c`, `Scan_Line__c.Missing_Since__c`, `Scan_Line__c.Missing_Value__c`, `Scan_Line__c.No_Photo_Available__c`, `Scan_Line__c.Not_Expected__c`, `Scan_Line__c.Product__c`, `Scan_Line__c.Reason_Detail__c`, `Scan_Line__c.Recon_Key__c`, `Scan_Line__c.Recon_Line__c`, `Scan_Line__c.Recon_Note__c`, `Scan_Line__c.Reconciliation_Status__c`, `Scan_Line__c.Scanned_Date__c`, `Scan_Line__c.Scanned_Quantity__c`, `Scan_Line__c.Serial_Number__c`, `Scan_Line__c.Sync_Status__c`, `Scan_Line__c.Variance_Reason__c`, `Visit.Additional_Scan_Reason__c`, `Visit.Audit_Close_Date__c`, `Visit.Audit_Discard_Reason__c`, `Visit.Audit_Discrepancy_Rate__c`, `Visit.Audit_Due_Date__c`, `Visit.Audit_Quarter__c`, `Visit.Audit_Status__c`, `Visit.CFSO__c`, `Visit.CSR__c`, `Visit.Case_Detail_Note__c`, `Visit.Category_Hold_Cleared__c`, `Visit.Complaint_Case_ID__c`, `Visit.Created_By_Back_Office__c`, `Visit.Delegated_From__c`, `Visit.Discard_Reason__c`, `Visit.Discrepancy_Quantity__c`, `Visit.Domain__c`, `Visit.ESS_Status__c`, `Visit.Expected_Frozen_At__c`, `Visit.Explanations_Finished_At__c`, `Visit.Explanations_Submitted_Date__c`, `Visit.FIM_Diff_Report__c`, `Visit.FSO_Review_Owner__c`, `Visit.FSO_Team__c`, `Visit.Has_Been_Split__c`, `Visit.Hospital_Name__c`, `Visit.Is_Replaced__c`, `Visit.Last_Reminder_Date__c`, `Visit.Original_Owner__c`, `Visit.Ready_to_Archieve__c`, `Visit.Recon_Balanced__c`, `Visit.Recon_Last_Run__c`, `Visit.Recon_Review_Reason__c`, `Visit.Reminder_Count__c`, `Visit.Replaces_Audit__c`, `Visit.Report_Created__c`, `Visit.Split_By__c`, `Visit.Split_Date__c`, `Visit.Status__c`, `Visit.Submitted_After_Close__c`, `Visit.Total_Scanned__c`, `Visit.Type__c`, `Visit.Visit_Submitted_Date__c`
</details>

Apex class access: `PIM_AuditReleaseController`, `PIM_AuditWorkbenchController`


#### `PIM_Recon_ViewAll` — PIM_Recon_ViewAll

> Reconciliation domain, View All: read every reconciliation record regardless of sharing. Composes on top of a Recon tier. Never View All Data.

| Object | Read | Create | Edit | Delete | View All | Modify All |
|---|---|---|---|---|---|---|
| `Location` | ✔ |  |  |  | ✔ |  |
| `Lot_Movement__c` | ✔ |  |  |  | ✔ |  |
| `PIM_Location_Quarter_Metric__c` | ✔ |  |  |  | ✔ |  |
| `Visit` | ✔ |  |  |  | ✔ |  |

Field permissions: 1 editable, 22 read-only.
<details><summary>Editable fields</summary>

`Visit.Disposition_Status__c`
</details>
<details><summary>Read-only fields</summary>

`Location.Consignment_Type__c`, `Visit.CFSO__c`, `Visit.CSR__c`, `Visit.Case_Detail_Note__c`, `Visit.Complaint_Case_ID__c`, `Visit.Created_By_Back_Office__c`, `Visit.Discard_Reason__c`, `Visit.Discrepancy_Quantity__c`, `Visit.Domain__c`, `Visit.ESS_Status__c`, `Visit.FIM_Diff_Report__c`, `Visit.FSO_Review_Owner__c`, `Visit.FSO_Team__c`, `Visit.Has_Been_Split__c`, `Visit.Hospital_Name__c`, `Visit.Ready_to_Archieve__c`, `Visit.Report_Created__c`, `Visit.Split_By__c`, `Visit.Split_Date__c`, `Visit.Status__c`, `Visit.Total_Scanned__c`, `Visit.Type__c`
</details>


#### `Test_Data_Prism` — Test Data Prism

| Object | Read | Create | Edit | Delete | View All | Modify All |
|---|---|---|---|---|---|---|
| `Account` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| `Contact` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| `Contract` | ✔ |  |  |  | ✔ |  |
| `Customer_Price__c` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| `Location__c` | ✔ | ✔ | ✔ | ✔ | ✔ | ✔ |
| `Pricebook2` | ✔ | ✔ | ✔ |  |  |  |
| `Product2` | ✔ |  |  |  |  |  |

Field permissions: 451 editable, 1 read-only.
<details><summary>Editable fields</summary>

`Account.AccSyncedToInt__c`, `Account.AccountNumber`, `Account.AccountSource`, `Account.Account_Level__c`, `Account.Account_Short_Name__c`, `Account.Account_Status__c`, `Account.Agiloft_ID__c`, `Account.AnnualRevenue`, `Account.Anything_else_you_would_like_us_to_know__c`, `Account.Application_Product_Status__c`, `Account.Association__c`, `Account.BAA_Completion_Date__c`, `Account.BAA_Completion__c`, `Account.BillingAddress`, `Account.Billing_St_Address_Line_1__c`, `Account.Billing_St_Address_Line_2__c`, `Account.Billing_St_Address_Line_3__c`, `Account.Breach_Notification_Period__c`, `Account.Care_Specialist_Email__c`, `Account.Care_Specialist_ID__c`, `Account.Care_Specialist_Name__c`, `Account.Category__c`, `Account.Child_IDN__c`, `Account.Clinical_Specialist__c`, `Account.Company_Code__c`, `Account.Competitive_Status_Lightning_Flash__c`, `Account.Conditions_Treated__c`, `Account.Contact__c`, `Account.Corporate_Group__c`, `Account.Credit_Check_Result__c`, `Account.Customer_Group_1__c`, `Account.Customer_Group__c`, `Account.Customer_Identifier__c`, `Account.Customer_Type__c`, `Account.DHC_Company_Status__c`, `Account.Date_of_First_DSA_by_CS__c`, `Account.Date_of_First_DSA_by_TDS__c`, `Account.Department__c`, `Account.Deployment_Type__c`, `Account.Description`, `Account.Developer_Portal__c`, `Account.Developer_Status__c`, `Account.Development_Group__c`, `Account.Disable_Inherited_Pricing__c`, `Account.Discount_Eligible__c`, `Account.Discount_Tenure_in_Months_Content__c`, `Account.Discount_Tenure_in_Months__c`, `Account.Discount_on_Hardware__c`, `Account.Distributor__c`, `Account.Division__c`, `Account.Do_Not_Discount_Activities__c`, `Account.Do_Not_Wipeout_Discount__c`, `Account.Does_this_account_train_fellows__c`, `Account.Domain__c`, `Account.EDS_Id__c`, `Account.EDS_Profile_URL__c`, `Account.Edgewise_ID__c`, `Account.Educational_programs__c`, `Account.Estimated_Release_Date__c`, `Account.Facility_Purchased__c`, `Account.Fax`, `Account.Field_Inventory_Type__c`, `Account.First_DSA_Clinical_Specialist__c`, `Account.First_DSA_Therapy_Development_Specialist__c`, `Account.GLN__c`, `Account.HCA_ID__c`, `Account.Hardware_Discount__c`, `Account.HasFirstOrderShipped__c`, `Account.HasLeadTherapist__c`, `Account.HasStandardTherapist__c`, `Account.Has_Contact__c`, `Account.Health_System_Name__c`, `Account.Hold__c`, `Account.How_is_your_product_designed__c`, `Account.How_is_your_product_distributed__c`, `Account.IDN_Network_EDS_Id__c`, `Account.IDN__c`, `Account.IT_approval_completion_Date__c`, `Account.IT_approval_completion__c`, `Account.Inactive_Date__c`, `Account.Industry`, `Account.Integration_Message__c`, `Account.Integration_pending__c`, `Account.IsExcludedFromRealign`, `Account.Is_Customer_Identifier_need_change__c`, `Account.Is_Password_Reset_Email_Sent__c`, `Account.Is_trial_eligible__c`, `Account.Jigsaw`, `Account.Journey_Email_Sent__c`, `Account.Journey_Status__c`, `Account.Kits_Purchased__c`, `Account.Last_SAP_Download_Date__c`, `Account.Last_SAP_Downloaded_By__c`, `Account.LegalName__c`, `Account.Legal_Address__c`, `Account.Legal_Name__c`, `Account.Manager_Id__c`, `Account.Marketing_Flag_1_POC__c`, `Account.Marketing_Flag_2_POC__c`, `Account.Marketing_Picklist_1_POC__c`, `Account.Medicare_Address__c`, `Account.NPI__c`, `Account.Name1__c`, `Account.Name2__c`, `Account.Neuro_Focus__c`, `Account.NumberOfEmployees`, `Account.Number_Of_Employees__c`, `Account.Old_Developer_Status__c`, `Account.Oldest_Order_Shipment_Date__c`, `Account.OperatingHoursId`, `Account.Organization_Type__c`, `Account.Other_Conditions_Treated__c`, `Account.Other_Partner_Type__c`, `Account.Other_Therapy_Category__c`, `Account.Override_Contract__c`, `Account.OverridingTier_Level__c`, `Account.Overriding_Contract__c`, `Account.Ownership`, `Account.Ownership_Type__c`, `Account.PINC_ID__c`, `Account.ParentId`, `Account.Parent_Group__c`, `Account.Parent_Network_1__c`, `Account.Parent_Network_EDS_Id__c`, `Account.Partner_Function__c`, `Account.Partner_Type__c`, `Account.Password_Reset_Email_Sent_Date__c`, `Account.Penumbra_Account_Number__c`, `Account.Penumbra_Customer__c`, `Account.Penumbra_Sales_Rep_Email__c`, `Account.Penumbra_Sales_Rep_ID__c`, `Account.Penumbra_Sales_Rep_Name__c`, `Account.Phone`, `Account.Preferred_Procedure_Arterial__c`, `Account.Price_Batch_Id__c`, `Account.Price_Evaluated_By__c`, `Account.Price_Evaluation_Date__c`, `Account.Pricing_In_Review__c`, `Account.Pricing_Team_Tracking_Name__c`, `Account.PrimaryAggGroup__c`, `Account.Primary_Contact_Email__c`, `Account.Primary_Contact_First_Name__c`, `Account.Primary_Contact_Last_Name__c`, `Account.Primary_Contact_Phone__c`, `Account.Primary_Contact_Position__c`, `Account.Primary_Embo_TM__c`, `Account.Primary_GPO_EDS_Id__c`, `Account.Primary_GPO__c`, `Account.Primary_HED__c`, `Account.Primary_Neuro_TM__c`, `Account.Primary_Vasc_TM__c`, `Account.Product_Application_Description__c`, `Account.Product_Types_Owned__c`, `Account.Professional_Suite_Discount_Tenure__c`, `Account.QAD_Penumbra_Account_Number__c`, `Account.REAL1_Installment_Months__c`, `Account.Rating`, `Account.Region__c`, `Account.Regions__c`, `Account.Rehab_Network__c`, `Account.Rehabilitation_Category__c`, `Account.SAM_Neuro__c`, `Account.SAM_Vasc__c`, `Account.SAP_Account_Key__c`, `Account.SAP_Name__c`, `Account.SAP_Ship_To_Key__c`, `Account.SBQQ__AssetQuantitiesCombined__c`, `Account.SBQQ__CoTermedContractsCombined__c`, `Account.SBQQ__CoTerminationEvent__c`, `Account.SBQQ__ContractCoTermination__c`, `Account.SBQQ__DefaultOpportunity__c`, `Account.SBQQ__IgnoreParentContractedPrices__c`, `Account.SBQQ__PreserveBundle__c`, `Account.SBQQ__PriceHoldEnd__c`, `Account.SBQQ__RenewalModel__c`, `Account.SBQQ__RenewalPricingMethod__c`, `Account.SBQQ__TaxExempt__c`, `Account.SG2_ID__c`, `Account.Sales_Priority_Neuro__c`, `Account.Secondary_Agg_Group__c`, `Account.Secondary_GPO__c`, `Account.Shell_Account__c`, `Account.Shell_Source__c`, `Account.ShippingAddress`, `Account.Shipping_St_Address_Line_1__c`, `Account.Shipping_St_Address_Line_2__c`, `Account.Shipping_St_Address_Line_3__c`, `Account.Sic`, `Account.SicDesc`, `Account.Site`, `Account.Site_NPI_Number__c`, `Account.Stage__c`, `Account.Street2__c`, `Account.Street3__c`, `Account.Street4__c`, `Account.Street5__c`, `Account.Sub_Type__c`, `Account.Subscribed_to_Facility_Subscription__c`, `Account.Sync_Account_with_ERP__c`, `Account.Sync_Transactions_with_ERP__c`, `Account.TSOwner_Updated__c`, `Account.Tax_Exemption__c`, `Account.Temp_Customer_Identifier__c`, `Account.Termination_Deletion_Period__c`, `Account.Therapist_Journey_Status__c`, `Account.Therapy_Category__c`, `Account.TickerSymbol`, `Account.Total_ALI_Claims__c`, `Account.Total_Claims_Vascular__c`, `Account.Total_VTE_Claims__c`, `Account.Two_Years_Neuro_Revenue__c`, `Account.Two_Years_Vascular_Revenue__c`, `Account.Type`, `Account.Types__c`, `Account.URL_for_Demo_Portfolio_of_Project__c`, `Account.User__c`, `Account.Vascular_Focus__c`, `Account.Was_Lead__c`, `Account.Website`, `Account.isLegalNameBlank__c`, `Account.isName2Blank__c`, `Account.isUpdatedFromFlowPublishtoCMNM1NM2__c`, `Contact.Access_Techniques_Comfort_Level__c`, `Contact.AccountId`, `Contact.Active_Therapist__c`, `Contact.Additional_Academic_Training_Program__c`, `Contact.Additional_Post_Training_Institution__c`, `Contact.Additional_information_Recommended_next__c`, `Contact.Allow_re_charging_REALP1__c`, `Contact.Alternate_Name__c`, `Contact.Area_of_Focus__c`, `Contact.Arterial_Thrombectomy_Comfort_Level__c`, `Contact.AssistantName`, `Contact.AssistantPhone`, `Contact.Attended_Penumbra_Programs__c`, `Contact.Billing_Contact__c`, `Contact.Birthdate`, `Contact.BuyerAttributes`, `Contact.CSR__c`, `Contact.Care_Specialist_Email__c`, `Contact.Care_Specialist_ID__c`, `Contact.Care_Specialist_Name__c`, `Contact.Clinical_Contact__c`, `Contact.Contact_TypePL__c`, `Contact.Contact_Type__c`, `Contact.Contact_source__c`, `Contact.Conversion_Time_Days__c`, `Contact.Credentials__c`, `Contact.Current_AD__c`, `Contact.Current_RM__c`, `Contact.Current_TM__c`, `Contact.Customer_Account_Created__c`, `Contact.Customer_Service_Representative__c`, `Contact.CventEvents__ContactStub__c`, `Contact.Department`, `Contact.DepartmentGroup`, `Contact.Deprovision_Date__c`, `Contact.Deprovision__c`, `Contact.Description`, `Contact.Designation__c`, `Contact.Digital_Engagment_Rating__c`, `Contact.Discipline__c`, `Contact.Distal_Occlusions_Comfort_Level__c`, `Contact.DoNotCall`, `Contact.Do_Not_Sync_to_Marketo__c`, `Contact.Email`, `Contact.Expected_Graduation_Year__c`, `Contact.FSO_Team__c`, `Contact.Fax`, `Contact.Fellow_Program_Director__c`, `Contact.Field_Inventory_User__c`, `Contact.Franchise__c`, `Contact.Gender`, `Contact.GenderIdentity`, `Contact.HCP_Type__c`, `Contact.HasOptedOutOfEmail`, `Contact.HasOptedOutOfFax`, `Contact.HomePhone`, `Contact.IT_Contact__c`, `Contact.Institutional_Email__c`, `Contact.Interventionalist__c`, `Contact.Intracerebral_Hemorrhage_Comfort_Level__c`, `Contact.Ischemic_Stroke_Comfort_Level__c`, `Contact.Jigsaw`, `Contact.Job_Function__c`, `Contact.KOL__c`, `Contact.LeadSource`, `Contact.License_Number__c`, `Contact.License_Type__c`, `Contact.MMA_Embolization_Comfort_Level__c`, `Contact.MailingAddress`, `Contact.Marketing_Email_Preferences__c`, `Contact.MobilePhone`, `Contact.NPI__c`, `Contact.Name_of_Society_Program_s__c`, `Contact.Note__c`, `Contact.Number_of_Positions_Per_Year__c`, `Contact.Original_Contact_Source__c`, `Contact.Original_Lead_Source__c`, `Contact.OtherAddress`, `Contact.OtherPhone`, `Contact.Other_Speciality__c`, `Contact.Owner_Manager__c`, `Contact.PGY__c`, `Contact.Penumbra_Advocate__c`, `Contact.Penumbra_Contract_HCP__c`, `Contact.Penumbra_Product_Usage__c`, `Contact.Penumbra_Sales_Rep_Email__c`, `Contact.Penumbra_Sales_Rep_ID__c`, `Contact.Penumbra_Sales_Rep_Name__c`, `Contact.Penumbra_Vascular_CatRX_Comfort_Level__c`, `Contact.Penumbra_Vascular_Embolization_Comfort__c`, `Contact.Personal_Email__c`, `Contact.Phone`, `Contact.Physician_Champion__c`, `Contact.Point_of_Contact__c`, `Contact.Post_Training_Institute_City__c`, `Contact.Post_Training_Institute_State__c`, `Contact.Post_Training_Institution__c`, `Contact.Primary_Contact_Developer_Portal__c`, `Contact.Procedural_Focus__c`, `Contact.Procedural_interests__c`, `Contact.Product_Point_of_Contact__c`, `Contact.Pronouns`, `Contact.QAD_Sales_Rep_ID__c`, `Contact.Rating__c`, `Contact.Recon_Team_Member__c`, `Contact.ReportsToId`, `Contact.Ruptured_Aneurysms_Comfort_Level__c`, `Contact.Sales_Director__c`, `Contact.Sales_Manager__c`, `Contact.Secondary_Email__c`, `Contact.Secondary_Fellowship_Training_Details__c`, `Contact.ShowpadForSF__Showpad_Activity_Count__c`, `Contact.ShowpadForSF__Showpad_Last_Activity_Date__c`, `Contact.ShowpadForSF__Showpad_Last_View_Date__c`, `Contact.ShowpadForSF__Showpad_Last_Viewed_Content__c`, `Contact.ShowpadForSF__Showpad_View_Count__c`, `Contact.Speciality__c`, `Contact.Status__c`, `Contact.Therapist_Type__c`, `Contact.TherapyView_Created__c`, `Contact.TherapyView_Role__c`, `Contact.Tier_Grouping__c`, `Contact.Title`, `Contact.TitleType`, `Contact.Title__c`, `Contact.Training_Class__c`, `Contact.Training_Completion_Year__c`, `Contact.Training_Institute_AD__c`, `Contact.Training_Institute_RM__c`, `Contact.Training_Institute_TM__c`, `Contact.Training_Institution_Name__c`, `Contact.Training_Program_Director__c`, `Contact.Training_Program__c`, `Contact.Unruptured_Aneurysms_Comfort_Level__c`, `Contact.Venous_Thrombectomy_Co__c`, `Contact.Vessel_Sacrifice_Comfort_Level__c`, `Contact.What_is_your_background__c`, `Contact.Years_in_Practice__c`, `Contact.et4ae5__HasOptedOutOfMobile__c`, `Contact.et4ae5__Mobile_Country_Code__c`, `Contact.mkto71_Acquisition_Date__c`, `Contact.mkto71_Acquisition_Program_Id__c`, `Contact.mkto71_Acquisition_Program__c`, `Contact.mkto71_Inferred_City__c`, `Contact.mkto71_Inferred_Company__c`, `Contact.mkto71_Inferred_Country__c`, `Contact.mkto71_Inferred_Metropolitan_Area__c`, `Contact.mkto71_Inferred_Phone_Area_Code__c`, `Contact.mkto71_Inferred_Postal_Code__c`, `Contact.mkto71_Inferred_State_Region__c`, `Contact.mkto71_Lead_Score__c`, `Contact.mkto71_Original_Referrer__c`, `Contact.mkto71_Original_Search_Engine__c`, `Contact.mkto71_Original_Search_Phrase__c`, `Contact.mkto71_Original_Source_Info__c`, `Contact.mkto71_Original_Source_Type__c`, `Customer_Price__c.Benchmark_Price__c`, `Customer_Price__c.End_Date__c`, `Customer_Price__c.Has_Pricing_Changes__c`, `Customer_Price__c.Hospital_Price__c`, `Customer_Price__c.Internal_Action__c`, `Customer_Price__c.Last_Integration_failed__c`, `Customer_Price__c.List_Price__c`, `Customer_Price__c.Original_End_Date__c`, `Customer_Price__c.Original_Start_Date__c`, `Customer_Price__c.Pricing_Changes_Tiers__c`, `Customer_Price__c.Product__c`, `Customer_Price__c.SAP_1_End_Date__c`, `Customer_Price__c.SAP_1_Start_Date__c`, `Customer_Price__c.SAP_2_End_Date__c`, `Customer_Price__c.SAP_2_Start_Date__c`, `Customer_Price__c.SAP_3_End_Date__c`, `Customer_Price__c.SAP_3_Start_Date__c`, `Customer_Price__c.SAP_4_End_Date__c`, `Customer_Price__c.SAP_4_Start_Date__c`, `Customer_Price__c.SAP_5_End_Date__c`, `Customer_Price__c.SAP_5_Start_Date__c`, `Customer_Price__c.SAP_6_End_Date__c`, `Customer_Price__c.SAP_6_Start_Date__c`, `Customer_Price__c.SAP_End_Date__c`, `Customer_Price__c.SAP_Start_Date__c`, `Customer_Price__c.Start_Date__c`, `Customer_Price__c.Tier_1_Price__c`, `Customer_Price__c.Tier_2_Price__c`, `Customer_Price__c.Tier_3_Price__c`, `Customer_Price__c.Tier_4_Price__c`, `Customer_Price__c.Tier_5_Price__c`, `Customer_Price__c.Tier_6_Price__c`, `Customer_Price__c.Toggle_Calc_Pricing_Changes__c`, `Location__c.Account__c`, `Location__c.Address_Line_1__c`, `Location__c.Address_Line_2__c`, `Location__c.Average_Discrepancy_Rate__c`, `Location__c.Average_Qtrly_Discrepancy_Rate__c`, `Location__c.City__c`, `Location__c.Consignment_Type__c`, `Location__c.Country__c`, `Location__c.ELM_Created__c`, `Location__c.Franchise__c`, `Location__c.Inactive_Date__c`, `Location__c.IsActive__c`, `Location__c.Location_Description__c`, `Location__c.Location_Domain__c`, `Location__c.Location_ID__c`, `Location__c.Neuro_Seg_10__c`, `Location__c.Penumbra_Account_Number__c`, `Location__c.Penumbra_SalesRep_Id__c`, `Location__c.Peripheral_Seg_20__c`, `Location__c.Plant__c`, `Location__c.QAD_Location__c`, `Location__c.Scan_Rate_Quarterly__c`, `Location__c.Scan_Rate__c`, `Location__c.Segment__c`, `Location__c.State_Province__c`, `Location__c.TSOwner_AD__c`, `Location__c.TSOwner_RM__c`, `Location__c.TSOwner_Segment__c`, `Location__c.Type__c`, `Location__c.Zip_Postal_Code__c`, `Location__c.isExpiredInvExist__c`, `Pricebook2.CostBookId`, `Pricebook2.Countries__c`, `Pricebook2.PEN_Sales_Pricing__c`, `PricebookEntry.Benchmark_Price__c`, `PricebookEntry.Country__c`, `PricebookEntry.Description__c`, `PricebookEntry.End_Date__c`, `PricebookEntry.SAP_Status__c`, `PricebookEntry.Start_Date__c`
</details>
<details><summary>Read-only fields</summary>

`PricebookEntry.Status__c`
</details>

System permissions: `CreateCustomizeFilters`, `EditPublicFilters`, `ManageInteraction`, `ManageSharedListViews`, `ViewRoles`, `ViewSetup`, `ViewSetupAuditTrail`

Tabs: `standard-Pricebook2=Visible`

Record types visible: `Account.Developer_Portal_Partners`, `Account.Field_Inventory_Customers`, `Account.Field_Inventory_Employees`, `Account.GPO_Aggregation`, `Account.Group_Account`, `Account.MVI_Customer`, `Account.MVI_Home_Base`, `Account.Third_Party_Data_Source`, `Contact.Administrative`, `Contact.Business_Contact`, `Contact.Field_Inventory_Customers`, `Contact.Field_Inventory_Employees`, `Contact.MVI_Home_Base`, `Contact.Medical_Staff`, `Contact.Physician_In_Training`, `Contact.Physicians`, `Contact.REAL_Division`


### Custom permissions

| Name | Label | Description |
|---|---|---|
| `PIM_Back_Office_ESS_Create` | PIM Back Office ESS Create |  |
| `PIM_ESS_Back_Office` | ESS Back Office | Shows back-office-only actions, tabs and editable fields on ESS record pages. |
| `PIM_ESS_Reps` | PIM ESS Reps | Custom Permission for ESS Reps |

### Public groups & queues

- Group `PIM_ESS_Approval_Readers` — "PIM ESS Approval Readers"; doesIncludeBosses=false; members in metadata: none
- Queue `PIM_ESS_Approval_Fallback` — "PIM ESS Approval Fallback"; objects: ApprovalWorkItem; members: publicGroups:PIM_ESS_Approval_Fallback_Test; email=

### Sharing rules


**PIM_ESS_Replenishment_Approval__c**

- `PIM_ESS_Approval_Readers_Read` (sharingOwnerRules) access=`Read` → group:PIM_ESS_Approval_Readers; from allInternalUsers:


---

## Part 10 — Automation & UI Component Reference (generated from metadata)

### Triggers

| Trigger | Object | Events | Body |
|---|---|---|---|
| `PIM_AccountTeamMemberTrigger` | `AccountTeamMember` | after insert, after update, after delete | `{ if (Trigger.isInsert) { PIM_AccountTeamMemberTriggerHandler.afterInsert(Trigger.new); } else if (Trigger.isUpdate) { PIM_AccountTeamMemberTriggerHandler.afterUpdate(Trigger.new, Trigger.oldMap); } else if (Trigger.isDelete) { PIM_AccountTeamMemberTriggerHan…` |
| `PIM_AppLogEventTrigger` | `PIM_Error_Log_Event__e` | after insert | `{ PIM_AppLogEventTriggerHandler.handle(Trigger.operationType, Trigger.new); }` |
| `PIM_BatchApexErrorEventTrigger` | `BatchApexErrorEvent` | after insert | `{ PIM_BatchApexErrorEventTriggerHandler.handle(Trigger.operationType, Trigger.new); }` |
| `PIM_ContentDocumentLinkTrigger` | `ContentDocumentLink` | after insert | `{ PIM_ContentDocLinkTriggerHandler.handleAfterInsert(Trigger.new); }` |
| `PIM_ESSLockOnOrderItem` | `OrderItem` | before insert, before update, before delete | `{ PIM_ESSLock.onLines(Trigger.isDelete ? Trigger.old : Trigger.new); }` |
| `PIM_ESSLockOnVisit` | `Visit` | before update, before delete | `{ if (Trigger.isDelete) { PIM_ESSLock.onVisitDelete(Trigger.old); } else { PIM_ESSLock.onVisitUpdate(Trigger.new, Trigger.oldMap); } }` |
| `PIM_ESSLockOnVisitor` | `Visitor` | before insert, before update, before delete | `{ PIM_ESSLock.onVisitors(Trigger.isDelete ? Trigger.old : Trigger.new); }` |
| `PIM_ESSRecallOnOrderItem` | `OrderItem` | after delete | `{ PIM_ESSApprovalRecall.onDelete(Trigger.old); }` |
| `PIM_ESSSubmittedTrigger` | `ESS_Submitted__e` | after insert | `{ PIM_ESSSubmitHandler.handle(Trigger.new); }` |
| `PIM_IntegrationLogEventTrigger` | `PIM_Integration_Log_Event__e` | after insert | `{ PIM_IntegrationLogEventTriggerHandler.handle(Trigger.operationType, Trigger.new); }` |
| `PIM_LocationTrigger` | `Location` | before insert, before update, after insert, after update | `{ if (Trigger.isBefore && Trigger.isInsert) { PIM_LocationTriggerHandler.beforeInsert((List<Schema.Location>) Trigger.new); } else if (Trigger.isBefore && Trigger.isUpdate) { PIM_LocationTriggerHandler.beforeUpdate((List<Schema.Location>) Trigger.new, (Map<Id…` |
| `PIM_NonSerializedProductTrigger` | `Non_Serialized_Product__c` | before insert, after insert, before update | `{ if (Trigger.isBefore && Trigger.isInsert) { PIM_NonSerializedProductTriggerHandler.beforeInsert(Trigger.new); } else if (Trigger.isAfter && Trigger.isInsert) { PIM_NonSerializedProductTriggerHandler.afterInsert(Trigger.new); } else if (Trigger.isBefore && T…` |
| `PIM_NotificationEventTrigger` | `PIM_Notification__e` | after insert | `{ PIM_NotificationService.deliver(Trigger.new); }` |
| `PIM_ProductItemTrigger` | `ProductItem` | before insert, after insert, after update | `{ if (Trigger.isBefore && Trigger.isInsert) { PIM_ProductItemTriggerHandler.beforeInsert(Trigger.new); } else if (Trigger.isAfter && Trigger.isInsert) { PIM_ProductItemTriggerHandler.afterInsert(Trigger.new); } else if (Trigger.isAfter && Trigger.isUpdate) { …` |
| `PIM_SerializedProductTrigger` | `SerializedProduct` | before insert, after insert, before update | `{ if (Trigger.isBefore && Trigger.isInsert) { PIM_SerializedProductTriggerHandler.beforeInsert(Trigger.new); } else if (Trigger.isAfter && Trigger.isInsert) { PIM_SerializedProductTriggerHandler.afterInsert(Trigger.new); } else if (Trigger.isBefore && Trigger…` |
| `PIM_VisitTrigger` | `Visit` | before update, after insert, after update | `{ if (Trigger.isBefore) { PIM_VisitTriggerHandler.handleBeforeUpdate(Trigger.new, Trigger.oldMap); } else if (Trigger.isInsert) { PIM_VisitTriggerHandler.handleAfterInsert(Trigger.new); } else { PIM_VisitTriggerHandler.handleAfterUpdate(Trigger.new, Trigger.o…` |
| `PIM_VisitorTrigger` | `Visitor` | after insert, after delete | `{ if (Trigger.isInsert) { PIM_VisitorTriggerHandler.handleAfterInsert(Trigger.new); } else { PIM_VisitorTriggerHandler.handleAfterDelete(Trigger.old); } }` |

### Flows

| Flow | Label | Type | Status (in source) | Start object | Trigger | When | Entry filter / schedule | Apex actions & subflows |
|---|---|---|---|---|---|---|---|---|
| `ESS_Summary_PDF_on_Submit` | ESS Summary PDF on Submit | AutoLaunchedFlow | Active | `ESS_Submitted__e` | PlatformEvent |  |  | apex:PIM_ESS_ReportController |
| `PIM_ESS_Approval_Post_Decision` | PIM ESS Approval Post-Decision | AutoLaunchedFlow | Active | `` |  |  |  | apex:PIM_ESSApprovalPostDecision |
| `PIM_ESS_Approval_Recall_on_Discard` | PIM ESS Approval Recall on Discard | AutoLaunchedFlow | Active | `Visit` | RecordAfterSave | Update | and: ESS_Status__c EqualTo Discard | apex:PIM_ESSApprovalRecall |
| `PIM_ESS_Approval_Reminder` | PIM ESS Approval Reminder | AutoLaunchedFlow | Active | `PIM_ESS_Replenishment_Approval__c` | Scheduled |  | and: PIM_Status__c EqualTo Pending schedule Daily 2026-10-01 15:00:00.000Z | apex:PIM_NotificationService |
| `PIM_ESS_Approval_Request_on_Submit` | PIM ESS Approval Request on Submit | AutoLaunchedFlow | Active | `Visit` | RecordAfterSave | Update | and: ESS_Status__c EqualTo Submitted | apex:PIM_ESSApprovalRequest |
| `PIM_ESS_Approval_Work_Guide` | PIM ESS Approval Work Guide | Flow | Active | `` |  |  |  |  |
| `PIM_ESS_Bulk_Edit_Lines` | PIM ESS Bulk Edit Lines | Flow | Active | `` |  |  |  |  |
| `PIM_ESS_Discard` | PIM ESS Discard | Flow | Active | `` |  |  |  |  |
| `PIM_ESS_Hold_Inventory_Notice` | PIM ESS Hold Inventory Notice | AutoLaunchedFlow | Active | `Visit` | RecordAfterSave | Update | and: Has_Inventory_Discrepancy__c EqualTo true | apex:PIM_NotificationService |
| `PIM_ESS_Hold_New_Customer_Notice` | PIM ESS Hold New Customer Notice | AutoLaunchedFlow | Active | `Visit` | RecordAfterSave | Update | and: ESS_Status__c EqualTo Submitted; Has_New_Hospital__c EqualTo true | apex:PIM_NotificationService |
| `PIM_ESS_Order_Creation_on_Visit_record` | ESS Order Creation on Visit record | AutoLaunchedFlow | Active | `Visit` | RecordAfterSave | Create | formula: {!$Record.VisitType.Name} == {!$Label.ESS_Travel_Stock_Case} && ISBLANK({!$Record.ParentVisitId}) |  |
| `PIM_ESS_PO_Processed_Notice` | PIM ESS PO Processed Notice | AutoLaunchedFlow | Active | `Visit` | RecordAfterSave | Update | and: ESS_Status__c EqualTo PO Processed | apex:PIM_NotificationService |
| `PIM_ESS_Regenerate_PDF` | Regenerate ESS PDF | Flow | Active | `` |  |  |  | apex:PIM_RegeneratePDF |
| `PIM_ESS_Replenishment_Approval` | PIM ESS Replenishment Approval | ApprovalWorkflow | Active | `PIM_ESS_Replenishment_Approval__c` | RecordAfterSave | Create |  |  |

### Quick actions

| Action | Label | Type | Target / component |
|---|---|---|---|
| `Account.view` | View | LightningWebComponent / ScreenAction | `pim_AccountRecordViewer` |
| `Offline_Refresh_Data` | Force Data Sync | LightningWebComponent / ScreenAction | `pim_RefreshOffline` |
| `Order.view` | View | LightningWebComponent / ScreenAction | `pim_OrderRecordViewer` |
| `Visit.Discard_ESS` | Discard ESS | Flow | `PIM_ESS_Discard` |
| `Visit.PIM_Audit_Open` | Open Audit | LightningComponent | `PIM_AuditOpenAction` |
| `Visit.PIM_Audit_Open_Offline` | Open Audit (Offline) | LightningWebComponent / ScreenAction | `pim_audHubOffline` |
| `Visit.PIM_ESS_Hub_Offline` | Start ESS (Offline) | LightningWebComponent / ScreenAction | `pim_essHubOffline` |
| `Visit.PIM_ESS_Inventory_Fixed_Release` | Inventory fixed — release | LightningWebComponent / ScreenAction | `pim_essReleaseInventoryFixed` |
| `Visit.PIM_ESS_Release_Billing` | Release Billing | LightningWebComponent / ScreenAction | `pim_essReleaseBilling` |
| `Visit.PIM_ESS_Release_Replenishment` | Release Replenishment | LightningWebComponent / ScreenAction | `pim_essReleaseReplenishment` |
| `Visit.PIM_ESS_Start_Offline` | PIM ESS Start Offline | LightningComponent | `pim_essHubOfflineLauncherAction` |
| `Visit.Regenerate_ESS_PDF` | Regenerate PDF | Flow | `PIM_ESS_Regenerate_PDF` |
| `Visit.Split_ESS` | Split ESS | LightningWebComponent / ScreenAction | `pimEssSplit` |
| `Visit.start_Audit` | [Retire] Start Audit | LightningWebComponent / ScreenAction | `cycleCountAddProductCardWireframe1` |
| `Visit.view` | View | LightningWebComponent / ScreenAction | `pim_VisitRecordViewer` |

### Lightning pages (flexipages)

| Page | Type | Object | Template | Components placed |
|---|---|---|---|---|
| `ESS_Order_Page` | RecordPage | `Order` | `flexipage:recordHomeSingleColTemplateDesktop` | `flexipage:column`, `flexipage:fieldSection`, `flexipage:richText`, `force:highlightsPanel`, `force:relatedListSingleContainer`, `lst:dynamicRelatedList` |
| `Location_Record_Page2` | RecordPage | `Location` | `flexipage:recordHomeTemplateDesktop` | `flexipage:column`, `flexipage:fieldSection`, `flexipage:richText`, `flexipage:tab`, `flexipage:tabset`, `force:highlightsPanel`, `lst:dynamicRelatedList` |
| `PIM_ESS_Replenishment_Approval_Record_Page` | RecordPage | `PIM_ESS_Replenishment_Approval__c` | `flexipage:recordHomeSingleColTemplateDesktop` | `force:highlightsPanel`, `pim_essApprovalDecision` |
| `PIM_Integration_Log_Record_Page` | RecordPage | `PIM_Integration_Log__c` | `flexipage:recordHomeTemplateDesktop` | `flexipage:column`, `flexipage:fieldSection`, `flexipage:tab`, `flexipage:tabset`, `force:highlightsPanel`, `force:relatedListContainer` |
| `PIM_Log_Entry_Record_Page` | RecordPage | `PIM_Log_Entry__c` | `flexipage:recordHomeSimpleViewTemplate` | `flexipage:column`, `flexipage:fieldSection`, `force:highlightsPanel` |
| `Product_Request_Line_Item_Record_Page` | RecordPage | `ProductRequestLineItem` | `flexipage:recordHomeTemplateDesktop` | `flexipage:column`, `flexipage:fieldSection`, `flexipage:tab`, `flexipage:tabset`, `force:highlightsPanel`, `force:relatedListContainer`, `runtime_sales_activities:activityPanel` |
| `Product_Request_Record_Page` | RecordPage | `ProductRequest` | `flexipage:recordHomeTemplateDesktop` | `flexipage:richText`, `flexipage:tab`, `flexipage:tabset`, `force:detailPanel`, `force:highlightsPanel`, `lst:dynamicRelatedList`, `runtime_sales_activities:activityPanel` |
| `Scan_Line_Record_Page` | RecordPage | `Scan_Line__c` | `flexipage:recordHomeTemplateDesktop` | `flexipage:column`, `flexipage:fieldSection`, `flexipage:tab`, `flexipage:tabset`, `force:highlightsPanel`, `force:relatedListContainer` |
| `Serialized_Product_Record_Page` | RecordPage | `SerializedProduct` | `flexipage:recordHomeTemplateDesktop` | `flexipage:column`, `flexipage:fieldSection`, `flexipage:tab`, `flexipage:tabset`, `force:highlightsPanel`, `force:relatedListContainer` |
| `Version_SKU_Record_Page` | RecordPage | `Product2` | `flexipage:recordHomeSingleColTemplateDesktop` | `flexipage:column`, `flexipage:fieldSection`, `flexipage:richText`, `flexipage:tab`, `flexipage:tabset`, `force:highlightsPanel`, `force:relatedListContainer` |
| `Visit_Record_Page` | RecordPage | `Visit` | `flexipage:recordHomeTemplateDesktop` | `flexipage:column`, `flexipage:fieldSection`, `flexipage:tab`, `flexipage:tabset`, `force:highlightsPanel`, `force:relatedListContainer`, `force:relatedListSingleContainer`, `healthcloud:visitProductsParent`, `pim_essCreate` |
| `Visit_Record_Page2` | RecordPage | `Visit` | `flexipage:recordHomeTemplateDesktop` | `flexipage:column`, `flexipage:fieldSection`, `flexipage:tab`, `flexipage:tabset`, `force:highlightsPanel`, `force:relatedListContainer`, `healthcloud:visitProductsParent`, `pim_audHubOffline`, `pim_audHubOnline` |
| `Visit_Record_Page3` | RecordPage | `Visit` | `flexipage:recordHomeTemplateDesktop` | `flexipage:column`, `flexipage:fieldSection`, `flexipage:richText`, `flexipage:tab`, `flexipage:tabset`, `force:highlightsPanel`, `force:relatedListSingleContainer`, `forceChatter:recordFeedContainer`, `lst:dynamicRelatedList`, `pim_audReconWorkbench`, `pim_essActivityPanel`, `record_flexipage:dynamicHighlights`, `runtime_sales_activities:activityPanel` |
| `Visit_Record_Page6` | RecordPage | `Visit` | `flexipage:recordHomeTemplateDesktop` | `flexipage:column`, `flexipage:fieldSection`, `flexipage:richText`, `flexipage:tab`, `flexipage:tabset`, `force:highlightsPanel`, `force:relatedListContainer`, `force:relatedListSingleContainer`, `forceChatter:recordFeedContainer`, `healthcloud:visitProductsParent`, `lst:dynamicRelatedList`, `pim_essActivityPanel`, `runtime_sales_activities:activityPanel` |

### Lightning Web Components

| LWC | Exposed | Targets | Apex methods imported | Label / description |
|---|---|---|---|---|
| `pim_AccountRecordViewer` | true | RecordAction, RecordPage |  | pim_Account Record Viewer — Offline Account viewer. Shows account type, inventory type, record type, currency, account number, customer identifier, stage, DHC name, the Neuro, CAVT and Embo TMs, pare… |
| `pim_BarcodeScanInput` | true | FlowScreen, RecordPage, AppPage |  | PIM Barcode Scan Input — US2.1/US2.16 camera + Bluetooth barcode capture (getBarcodeScanner) with manual-entry fallback, multi-symbology support, mode switch, and flash toggle. Emits "scan"; composed… |
| `pim_DuplicateLotDetector` | false |  |  | PIM Duplicate Lot Detector — Plain JS utility - finds prior session items matching a newly scanned item's catalogNumber+lotSerial composite. Not a renderable component; imported by other LWCs only. |
| `pim_Gs1Parser` | false |  |  | PIM GS1 Parser — Plain JS utility - parses a raw GS1 barcode string into {gtin, expiry, lot, serial}. Not a renderable component; imported by other LWCs only. |
| `pim_OrderRecordViewer` | true | RecordAction, RecordPage |  | pim_Order Record Viewer — Offline Order viewer. Shows Account, Order Number, Visit, Order Start Date, Activated Date, Status, Order Amount and Lines Needing Approval in a collapsible Information sect… |
| `pim_RefreshOffline` | true | GlobalAction | PIM_OfflineRefreshController.getBriefcaseVisitIds | PIM Refresh Offline — "Force Data Sync" landing-page global action: re-fetches the offline Hub's Apex reads for every briefcased Visit so changed stock, prices and catalogue reach the device. Run onl… |
| `pim_RefreshOffline_Visit` | false |  | PIM_EssOfflinePrimeController.getCatalogue, PIM_EssOfflinePrimeController.getScanScope, PIM_EssPricingController.getVisitSkuPrices | PIM Refresh Offline - Visit — Re-fetches one Visit's offline Hub Apex reads (scope, catalogue, pricing) so the device's stored copies are current. Child of pim_RefreshOffline. |
| `pim_ScanLineItem` | true | RecordPage, AppPage, RecordAction |  | PIM Scan Line Item — US2.1 camera-scan matching and line-item capture for a WorkOrder. Matches a parsed scan against the WorkOrder's known inventory first, falls back to the Product2 catalog, and alw… |
| `pim_VisitRecordViewer` | true | RecordAction, RecordPage |  | pim_Visit Record Viewer — Offline Visit viewer. Shows Account, Visit Type, Visit Date, Visit Submitted Date, ESS Status and Visitor in a collapsible Information section, styled like Visit_Record_Page… |
| `pim_audCatalogPickerOffline` | false |  |  |  |
| `pim_audCatalogPickerOnline` | false |  |  |  |
| `pim_audDelegate` | false |  | PIM_AuditDelegateController.canReassign, PIM_AuditDelegateController.delegate, PIM_AuditDelegateController.getCandidates |  |
| `pim_audDiscrepancyReviewOffline` | false |  |  | PIM Audit Discrepancy Review (Offline) — The offline discrepancy review (spec 20 §7.5 step 3). Skeleton only. |
| `pim_audDiscrepancyReviewOnline` | false |  |  | PIM Audit Discrepancy Review (Online) — The online discrepancy review (spec 20 §7.5 step 3). Skeleton only. |
| `pim_audExpiryReviewOffline` | false |  |  | PIM Audit Expiration Review (Offline) — The offline expiration review (spec 20 §7.5 step 4). Skeleton only. |
| `pim_audExpiryReviewOnline` | false |  |  | PIM Audit Expiration Review (Online) — The online expiration review (spec 20 §7.5 step 4). Skeleton only. |
| `pim_audExplainOnline` | false |  |  | PIM Audit Explain (Online) — The explain step, online only (spec 20 §7.5a). Skeleton only. |
| `pim_audHomeSection` | true | HomePage, AppPage |  | PIM Audit Home Section — Offline home page section listing the rep's primed audits. Spike-dependent (OQ-20.9). |
| `pim_audHubOffline` | true | RecordAction, RecordPage | PIM_AuditOfflinePrimeController.getAuditScope, PIM_AuditOfflinePrimeController.getCatalogue | PIM Audit Hub (Offline) — The offline audit mode root. Owns routing between the audit screens and every offline write. |
| `pim_audHubOfflineHelper` | false |  |  |  |
| `pim_audHubOnline` | true | RecordAction, RecordPage | PIM_AuditDelegateController.canReassign, PIM_AuditOfflinePrimeController.getAuditScope, PIM_AuditOfflinePrimeController.getCatalogue | PIM Audit Hub (Online) — The online audit mode root. Owns routing between the audit screens and every online call. |
| `pim_audHubOnlineHelper` | false |  |  |  |
| `pim_audLibGs1` | false |  |  |  |
| `pim_audLibImage` | false |  |  | PIM Audit Image Lib — The photo helpers for the submit screens and the explain step, a copy of pim_essLibImage. |
| `pim_audLibReview` | false |  |  | PIM Audit Review Lib — The discrepancy review grouping, shared by both review screens and both Hubs. Skeleton only. |
| `pim_audLibTheme` | false |  |  | PIM Audit Theme — CSS-only module: the rounded-button hook and the card shape, imported by the audit Hubs and screens. |
| `pim_audScanCapture` | false |  |  |  |
| `pim_audScanOffline` | false |  |  |  |
| `pim_audScanOnline` | false |  |  |  |
| `pim_audStartOffline` | false |  |  |  |
| `pim_audStartOnline` | false |  |  |  |
| `pim_audSubmitOffline` | false |  |  | PIM Audit Submit (Offline) — The offline photos + submit screen (spec 20 §7.5 step 5). Skeleton only. |
| `pim_audSubmitOnline` | false |  |  | PIM Audit Submit (Online) — The online photos + submit screen (spec 20 §7.5 step 5). Skeleton only. |
| `pim_audUiAuditHeader` | false |  |  | PIM Audit Header — Ui leaf: the audit header on every rep screen: location, status and key facts. Props in, reassign and openparent events out. |
| `pim_audUiEmptyState` | false |  |  | PIM Audit Empty State — Ui leaf: an empty state with an icon, heading, message and an optional action. Props in, emptyaction event out. |
| `pim_audUiHubRow` | false |  |  | PIM Audit Hub Row — Ui leaf: one step row on the audit Hub. Props in, navigate event out. Skeleton only. |
| `pim_audUiLegend` | false |  |  | PIM Audit Legend — Ui leaf: a collapsible list of rules still to be agreed. Props only. |
| `pim_audUiReviewRow` | false |  |  | PIM Audit Review Row — Ui leaf: one discrepancy review group. Props in, remove event out. Skeleton only. |
| `pim_audUiScanRow` | false |  |  |  |
| `pim_audUnknownBarcode` | false |  |  |  |
| `pim_backOfficeEssCreate` | true | Tab, AppPage | PIM_BackOfficeEssCreateController.createEss, PIM_BackOfficeEssCreateController.getAccountTeam, PIM_BackOfficeEssCreateController.searchHospitals | Create ESS for a Rep — Back office screen 1: choose a hospital and the rep an ESS is being created for. |
| `pim_essActivityPanel` | true | RecordPage | PIM_ESSActivityController.getActivity | PIM ESS Activity Panel — Back office, on a submitted ESS: what happened to each replenish line, and what reached SAP. Read only; loads on page open. |
| `pim_essAddProductsOffline` | true | RecordPage, RecordAction |  | PIM ESS Add Products Offline |
| `pim_essAddProductsOnline` | true | RecordPage, AppPage |  | pim_essAddProductsOnline — ESS Add Products, online mode. Scoped to the Visit owner's travel stock. |
| `pim_essAddressPickerOffline` | false |  |  |  |
| `pim_essAddressPickerOnline` | false |  |  |  |
| `pim_essApprovalDecision` | true | RecordPage | PIM_ESSApprovalDecisionController.decide, PIM_ESSApprovalDecisionController.load | PIM ESS Approval Decision — Area Director, on an ESS approval: one row per FG, choose how many to approve, then submit. The rep sees the same rows read only. Desktop and phone. |
| `pim_essBackOfficeComplete` | true | AppPage, Tab | PIM_BackOfficeESSController.addStockedLines, PIM_BackOfficeESSController.getEligibleCoOwnersForRep, PIM_BackOfficeESSController.getRepLocations, PIM_BackOfficeESSController.removeStockedLines, PIM_BackOfficeESSController.resolveStockedLot, PIM_BackOfficeESSController.searchHospitalsForRep, PIM_BackOfficeESSController.searchReps, PIM_BackOfficeESSController.submitVisit, PIM_BackOfficeESSController.updateVisitHeader, PIM_EssAddProductsController.getLines, PIM_EssAddProductsController.updateLines,… | PIM ESS Back Office Complete — Desktop, online-only screen where back office key a paper sticker sheet onto an existing ESS and submit it, using only stock the rep or a co-owner actually holds. |
| `pim_essBackOfficeCreate` | true | AppPage, Tab | PIM_BackOfficeESSController.createVisitOnBehalf, PIM_BackOfficeESSController.getEligibleCoOwnersForRep, PIM_BackOfficeESSController.getRepLocations, PIM_BackOfficeESSController.searchHospitalsForRep, PIM_BackOfficeESSController.searchReps | PIM ESS Back Office Create — Desktop, online-only screen for back office to open an ESS on behalf of a rep. Header only — on save it lands on the new Visit, where Complete ESS keys the sheet. |
| `pim_essBackOfficeHub` | true | Tab | PIM_BackOfficeEssCreateController.addCoOwner, PIM_BackOfficeEssCreateController.addStockedLines, PIM_BackOfficeEssCreateController.checkLineStock, PIM_BackOfficeEssCreateController.getCoOwners, PIM_BackOfficeEssCreateController.masterRecordTypeId, PIM_BackOfficeEssCreateController.removeCoOwner, PIM_BackOfficeEssCreateController.removeStockedLines, PIM_BackOfficeEssCreateController.resolveStockedLot, PIM_BackOfficeEssCreateController.savePatientInformation, PIM_BackOfficeEssCreateController.set… | Complete ESS — Back Office — Back office completion screen: ESS Info, Add Products, Choose Replenishments, Review and Submit. |
| `pim_essBackOfficeLines` | false |  |  | PIM ESS Back Office Lines — Lot-first add control and the line grid for the back-office ESS screen. Child of pim_essBackOfficeCreate. |
| `pim_essBackOfficeProducts` | false |  |  |  |
| `pim_essBackOfficeReplenish` | false |  | PIM_BackOfficeEssCreateController.createAddressForOwner, PIM_BackOfficeEssCreateController.getReplenishData, PIM_BackOfficeEssCreateController.masterRecordTypeId, PIM_BackOfficeEssCreateController.setAllReplenish, PIM_BackOfficeEssCreateController.setOwnerAddress, PIM_BackOfficeEssCreateController.setOwnerShippingMethod, PIM_BackOfficeEssCreateController.setRowReplenish |  |
| `pim_essBackOfficeReview` | false |  | PIM_BackOfficeEssCreateController.getReviewData, PIM_BackOfficeEssCreateController.submitEss |  |
| `pim_essCatalogPickerOffline` | false |  |  |  |
| `pim_essCatalogPickerOnline` | false |  |  |  |
| `pim_essCreate` | true | AppPage, HomePage, RecordPage, Tab | PIM_EssCreateOnlineController.createHospital, PIM_EssCreateOnlineController.createVisit, PIM_EssCreateOnlineController.createVisitForNewHospital, PIM_EssCreateOnlineController.getAssignedAccountIds, PIM_EssCreateOnlineController.getCreateContext, PIM_EssCreateOnlineController.getEligibleCoOwners, PIM_EssCreateOnlineController.searchHospitals | PIM ESS Create — Online-only lean ESS create form, backed by PIM_EssCreateOnlineController. INSERTs the Visit and its co-owner Visitor rows; pim_startEss UPDATEs it after. Online-only by decision (D1… |
| `pim_essDemoConversion` | true | AppPage, HomePage, RecordPage |  | PIM ESS Demo Conversion — Review step after scanning - flip individual scanned lines from billable to non-sterile demo (D-prefixed SKU). Conversion only; no save path and no price, which is snapshott… |
| `pim_essDuplicateLot` | false |  |  |  |
| `pim_essHubOffline` | true | RecordAction, RecordPage | PIM_EssOfflinePrimeController.getCatalogue, PIM_EssOfflinePrimeController.getScanScope, PIM_EssPricingController.getVisitSkuPrices | PIM ESS Hub (Offline) — The offline ESS mode root. Owns routing between ESS Info, Add Products and Replenishments, and the gate on finishing. |
| `pim_essHubOfflineHelper` | false |  |  | PIM ESS Hub Offline Helper — Offline Hub helper. The offline record writes (lightning/uiRecordApi only, never Apex), the Hub's held writes per Visit, and requestHub, the awaitable request a screen se… |
| `pim_essHubOfflineLauncher` | true | RecordAction |  |  |
| `pim_essHubOnline` | true | RecordAction, RecordPage | PIM_EssAddProductsController.getEssContext, PIM_EssAddProductsController.getLines, PIM_EssAddProductsController.getScanCatalogue, PIM_EssPricingController.getVisitSkuPrices | PIM ESS Hub (Online) — The online ESS mode root. Owns routing between ESS Info, Add Products and Replenishments, and the gate on finishing. |
| `pim_essHubOnlineHelper` | false |  | PIM_EssAddProductsController.addLines, PIM_EssAddProductsController.removeLines, PIM_EssAddProductsController.resolveScan, PIM_EssAddProductsController.searchProducts, PIM_EssAddProductsController.updateLines, PIM_EssCreateOnlineController.addEssCoOwner, PIM_EssCreateOnlineController.getEligibleCoOwners, PIM_EssCreateOnlineController.removeEssCoOwner | PIM ESS Hub Online Helper — Online Hub helper. The online writes (Apex and lightning/uiRecordApi) and requestHub, the awaitable request a screen sends its Hub. Imported only by pim_essHubOnline and i… |
| `pim_essInfoOffline` | true | RecordAction |  | PIM ESS Info Offline — Screen layer, offline half of the ESS Info pair. LDS only (getRecord, updateRecord as an offline draft); no Apex. Renders pim_essUiOfflineBar. Makes no sync, prime or connectiv… |
| `pim_essInfoOnline` | true | RecordAction |  | PIM ESS Info Online — Screen layer, online half of the ESS Info pair. Composed by pim_essHubOnline as a spoke: emits navigate to leave, never closes its own host. Visit read/write via LDS; the co-own… |
| `pim_essLibFormat` | false |  |  |  |
| `pim_essLibGs1` | false |  |  |  |
| `pim_essLibImage` | false |  |  | PIM ESS Image — Pure module - checks a picked file really is an image, and shrinks it to a thumbnail small enough to hold in component state. No data layer. |
| `pim_essLibModel` | false |  |  |  |
| `pim_essLibNav` | false |  |  | PIM ESS Lib Nav — Lib layer. ESS navigation destination constants, imported instead of writing bare strings so a mistyped destination is a build error rather than a silently blank screen. Pure consta… |
| `pim_essLibRemovals` | false |  |  |  |
| `pim_essLibRules` | false |  |  |  |
| `pim_essLibTheme` | false |  |  | PIM ESS Theme — CSS-only module - SLDS component styling hooks shared by the ESS screens. No markup, no logic. |
| `pim_essMyDeliveriesOnline` | true | Tab | PIM_EssDeliveriesController.getMyDeliveries | pim_ess My Deliveries — PRISM-391. Online-only list of the ESS replenishment shipments addressed to the signed-in rep. No offline twin: carrier tracking is not primeable. |
| `pim_essMyInventoryOnline` | true | Tab | PIM_EssMyInventoryController.getMyInventory, PIM_EssMyInventoryController.submitDispositions | pim_ess My Inventory — My Inventory, online only. A rep's own travel stock with expiry banding, plus the expiration disposition (PROPOSED venue). Tab target only. |
| `pim_essRelease` | false |  | PIM_ESSReleaseController.getReleaseStatus, PIM_ESSReleaseController.releaseBilling, PIM_ESSReleaseController.releaseReplenishment | PIM ESS Release — The popup behind the three back-office release buttons on an ESS: Release Billing, Release Replenishment, Inventory fixed — release. |
| `pim_essReleaseBilling` | true | RecordAction |  | PIM ESS Release Billing — Back-office quick action on an ESS Visit: Release Billing. |
| `pim_essReleaseInventoryFixed` | true | RecordAction |  | PIM ESS Inventory fixed — release — Back-office quick action on an ESS Visit: Inventory fixed — release. |
| `pim_essReleaseReplenishment` | true | RecordAction |  | PIM ESS Release Replenishment — Back-office quick action on an ESS Visit: Release Replenishment. |
| `pim_essReplenishmentsOffline` | true | RecordAction |  | PIM ESS Choose Replenishments Offline — Screen layer, offline half of the Choose Replenishments pair. Wire-free; lines, addresses and shipping methods arrive from the Hub. Writes replenish flags, del… |
| `pim_essReplenishmentsOnline` | true | RecordAction |  | PIM ESS Choose Replenishments Online — Screen layer, online half of the Choose Replenishments pair. Lines, addresses and shipping methods arrive from the Hub. Writes replenish flags, delivery address… |
| `pim_essReviewSubmitOffline` | true | RecordAction |  | PIM ESS Review and Submit Offline — Offline ESS finish screen: summary, priced lines, signature, photos and files, composed as a child of the offline Hub. Writes the two submit fields on the Visit as… |
| `pim_essReviewSubmitOnline` | true | RecordAction |  | PIM ESS Review and Submit Online — Online ESS review and submit screen: summary, priced lines, signature, photos and files, composed as a child of the online Hub. Submitting writes the two status fie… |
| `pim_essScanCapture` | false |  |  |  |
| `pim_essSignaturePad` | false |  |  |  |
| `pim_essUiAddressBlock` | false |  |  |  |
| `pim_essUiEmptyState` | false |  |  |  |
| `pim_essUiHubRow` | false |  |  |  |
| `pim_essUiLineCard` | false |  |  |  |
| `pim_essUiOfflineBar` | false |  |  |  |
| `pim_essUiOwnerGroup` | false |  |  |  |
| `pim_essUiPriceCell` | false |  |  |  |
| `pim_essUiSheet` | false |  |  |  |
| `pim_essUiStateBadge` | false |  |  |  |
| `pim_essUnknownBarcode` | false |  |  |  |
| `pim_manualLotEntry` | true | FlowScreen, RecordPage, RecordAction, AppPage | PIM_ManualLotEntryController.lookupLot | Manual Lot Entry — Non-blocking manual lot number entry and inventory lookup fallback for when scanning fails. No host screen is assigned yet, so this is placed on the Lot Movement record page for no… |
| `pim_patientPhiFields` | true | FlowScreen, RecordPage, RecordAction, AppPage |  | Patient PHI Fields — Optional, checkbox-gated Patient Name, MRN Number, and Date of Birth capture (DOB is internal only, never customer-facing). Object-agnostic and presentational; a future host wire… |
| `pim_priceEngine` | false |  |  | — Pure JS best-price waterfall shared by the offline pricing components. |

### Aura components

- `PIM_AuditOpenAction`: PIM_AuditOpenAction.cmp, PIM_AuditOpenAction.cmp-meta.xml, PIM_AuditOpenActionController.js
- `PIM_ESSCreateOnlineOverride`: PIM_ESSCreateOnlineOverride.cmp, PIM_ESSCreateOnlineOverride.cmp-meta.xml
- `PIM_ESSStartAction`: PIM_ESSStartAction.cmp, PIM_ESSStartAction.cmp-meta.xml, PIM_ESSStartActionController.js
- `pim_essHubOfflineLauncherAction`: pim_essHubOfflineLauncherAction.cmp, pim_essHubOfflineLauncherAction.cmp-meta.xml, pim_essHubOfflineLauncherActionController.js

### Apex classes

| Class | Sharing | Traits | Header comment (abridged) |
|---|---|---|---|
| `PIM_AccountTeamMemberTriggerHandler` | with sharing |  | Context routing for PIM_AccountTeamMemberTrigger. Collects the accounts and users whose team standing changed and hands them to PIM_InventorySharingService, which applies the account gate and starts the reconcile batch. Change detection against oldMap is the recursion guard. Standing is UserId, Acc… |
| `PIM_AppLogEventTriggerHandler` | with sharing |  | Author: Accellor Routes PIM_Error_Log_Event__e trigger contexts to PIM_AppLogService. No recursion guard: PIM_Log_Entry__c has no trigger, so nothing here can re-enter this handler. |
| `PIM_AppLogService` | with sharing |  | Author: Accellor Turns PIM_Error_Log_Event__e events into PIM_Log_Entry__c records and saves them. |
| `PIM_AppLogger` | with sharing |  | Author: Accellor Global utility for logging errors. Publishes PIM_Error_Log_Event__e (publish immediately) so the log survives a rollback of the failing transaction; PIM_AppLogEventTrigger persists it to PIM_Log_Entry__c. API version is pinned to 65.0 on every class in this framework: at 67.0 in Pe… |
| `PIM_AppLoggerTest` |  | test | Author: Accellor Covers PIM_AppLogger -> PIM_Error_Log_Event__e -> PIM_AppLogEventTrigger -> PIM_AppLogService. |
| `PIM_AsyncApexJobSelector` | with sharing |  | Author: Accellor Queries for AsyncApexJob. |
| `PIM_AuditDelegateController` | with sharing | @AuraEnabled | Reassign, for pim_audDelegate and the online Hub's pencil (spec 20 §7.9, §8.1; P2 SPEC R5). Layer: Controller. The error boundary only: each method calls PIM_AuditDelegateService for one audit, logs an unexpected failure through PIM_AppLogger and hands the rep a readable message. A refused reassign… |
| `PIM_AuditDelegateControllerTest` |  | test | PIM_AuditDelegateController: the error boundary in front of PIM_AuditDelegateService (spec 20 §7.9, §8.1). Each method answers for one audit, a refusal reaches the rep as a readable message, and an audit the caller cannot read answers "no". The rules themselves are tested in PIM_AuditDelegateServic… |
| `PIM_AuditDelegateService` | with sharing | @AuraEnabled | Reassign (spec 20 §7.9, D16, D25; P2 SPEC R5): the guard, the account-team picker and the hand-over. An action, never an owner edit: the standard Change Owner skips the share re-insert, so every reassign, bulk ones included, goes through delegate() here. Layer: Service. Used by: PIM_AuditDelegateCo… |
| `PIM_AuditDelegateServiceTest` |  | test | PIM_AuditDelegateService: the Reassign guard, the picker and the hand-over (spec 20 §7.9, D16, D25; §12 #13, #18; REP-11 AC1-4). Every check runs as a real persona user on the PIM_Sales_User profile (PIM_AuditTestData.personaUsers), never as an admin. Fixture (fixture(), shared with PIM_AuditDelega… |
| `PIM_AuditOfflinePrimeController` | with sharing | @AuraEnabled | Offline priming for the audit Hubs (spec 20 §8.1, §9.2): the audit's scope and the scan catalogue. Both are cacheable and keyed on the audit Visit, so the device holds expected stock only for the rep's open audits, and the offline Hub wires them as `"$recordId"` (imperative Apex fails offline, 02 §… |
| `PIM_AuditOfflinePrimeControllerTest` |  | test | PIM_AuditOfflinePrimeController (spec 20 §8.1, §9.2): the guard runs before any stock is read, the scope carries the audit's own stock with the engine's catalog keys, and the reason list follows the audit type. Rep checks run as a real PIM_TM rep on the PIM_Sales_User profile. |
| `PIM_BackOfficeESSController` | with sharing | @AuraEnabled | The only @AuraEnabled surface for the two back-office ESS screens, pim_essBackOfficeCreate and pim_essBackOfficeComplete. WHAT THOSE SCREENS ARE. A field service operations (FSO) user works a PAPER sticker sheet that reached them by email, on a rep's behalf. It is deliberately two screens and not o… |
| `PIM_BackOfficeESSControllerTest` |  |  | End-to-end tests for the back-office ESS create screen's Apex. WHAT THIS FILE IS ACTUALLY PROVING. Every rule on this path is a rule about SOMEONE ELSE: the back-office user is never the owner, never on the account team, never carries the segment and never holds the stock. So the tests are all shap… |
| `PIM_BackOfficeEssCreateController` | with sharing | @AuraEnabled | PIM_BackOfficeEssCreateController created by AS --------------------------------------------------------------------------- Back-office ESS: create the Visit, key the lines, choose replenishments, submit. Sibling of PIM_EssCreateOnlineController. Differences: every eligible hospital is visible, the… |
| `PIM_BackOfficeEssCreateControllerTest` |  |  | PIM_BackOfficeEssCreateControllerTest WHAT THIS COVERS AND WHAT IT DOES NOT. Everything reachable from a Visit, an Account, a travel-stock Location and an Order is tested here: the searches, every refusal in createEss, the co-owner roster, the line writers, the replenish screen's shape, the address… |
| `PIM_BackOfficeNotificationService` | without sharing |  | ESS submit and file notifications (the ESS notifications sign-off sheet, rows 1, 7, 8 and 9; wording and recipients approved by Penumbra 8-Oct). This class picks WHO is told and WHEN. PIM_NotificationService sends; each setting record (the matrix N- row) picks the channels and its template holds th… |
| `PIM_BackOfficeNotificationServiceTest` |  | test | Submit (sign-off rows 1 and 8, 8-Oct): the rep at once; the ESS's team and its co-owners once the team is stamped. |
| `PIM_BackOfficeUserSelector` | without sharing |  | Who "all back office" is for notifications (Ram, 1-Oct): active users holding the custom permission PIM_Back_Office_ESS_Create, the same test the release, split and lock use. Directly or through a permission set group. PIM_Build_Access is left out: it grants the permission to the whole build team, … |
| `PIM_BackOfficeUserSelectorTest` |  | test |  |
| `PIM_BatchApexErrorEventHandlerTest` |  | test, queueable | Author: Accellor Covers PIM_BatchApexErrorEventTriggerHandler -> PIM_AppLogger.logBatchApexErrors -> PIM_Log_Entry__c. Only the platform can publish BatchApexErrorEvent, so the events here are built in memory and handed to the handler the way the trigger would. |
| `PIM_BatchApexErrorEventTriggerHandler` | with sharing |  | Author: Accellor Routes BatchApexErrorEvent trigger contexts to PIM_AppLogger.logBatchApexErrors. No recursion guard: the logger publishes PIM_Error_Log_Event__e, which cannot fire this trigger. |
| `PIM_ContentDocLinkTriggerHandler` | with sharing |  |  |
| `PIM_ContentDocLinkTriggerHandlerTest` |  | test | Through the real trigger: which file on which ESS tells whom (sign-off rows 1, 7 and 9, 8-Oct). These ESSs have no FSO team, so "the team" is all back office, which may be empty in a given org: the expectations are worked out from it rather than assumed. |
| `PIM_CustomNotificationSender` | with sharing |  |  |
| `PIM_CustomNotificationSenderTest` |  | test |  |
| `PIM_ESSActivityController` | without sharing | @AuraEnabled | The ESS activity panel's one read: what happened to each replenish line, and what reached SAP. lines — one row per replenish line, with the first-matching reason from 16 §7.6 Section 1. sent  — ITERATE THE THINGS, LEFT-JOIN THE LOG ROWS. One row per ProductRequest (reached through the lines; throug… |
| `PIM_ESSActivityControllerTest` |  | test |  |
| `PIM_ESSApprovalDecisionController` | without sharing | @AuraEnabled | The Area Director's per-line decision on an ESS approval (spec 15 §9), behind the record-page screen pim_essApprovalDecision on PIM_ESS_Replenishment_Approval__c, desktop and phone. load:   the approval's lines — by the lookup, never by Visit, since a split can put them on two Orders — shown one ro… |
| `PIM_ESSApprovalDecisionControllerTest` |  | test | Spec 15 §9, §12 cases 2–5. The work item is set through itemForTest and the close is stubbed: ApprovalWorkItem cannot be created in a test. The line DML is real, as a non-admin AD. |
| `PIM_ESSApprovalPostDecision` | without sharing | @InvocableMethod | The approval post-decision step: the background step after the Area Director stage of the ESS approval flow, called through the PIM_ESS_Approval_Post_Decision flow. It runs after EVERY decision path — screen, email reply, back office — approve and reject. It never runs after a recall; the recall co… |
| `PIM_ESSApprovalPostDecisionTest` |  | test | Spec 15 §8.4, §12. apply() is tested directly: ApprovalWorkItem cannot be created in a test. |
| `PIM_ESSApprovalRecall` | without sharing | @InvocableMethod | Recalls an Area Director approval that has nothing left to decide (spec 15 §8.5, §12 case 18). Two ways in, both while the approval is pending: - onDelete: back office deletes lines (a rep cannot since the lock, 16 D33). Only lines that were WAITING (PIM_Approval_Status__c = Pending) count — the sp… |
| `PIM_ESSApprovalRecallTest` |  | test | Spec 15 §8.5, §12 case 18. The recall itself is a seam: ApprovalSubmission cannot be created in a test. |
| `PIM_ESSApprovalRequest` | without sharing | @InvocableMethod | Raises the Area Director approval when an ESS is submitted (spec 15 §8.2, §8.3). Called by the PIM_ESS_Approval_Request_on_Submit flow when Visit.ESS_Status__c becomes Submitted, as the submitting user: the rep, or back office keying a sheet for a rep. 1. Lines: Needs_Approval__c and no approval ye… |
| `PIM_ESSApprovalRequestTest` |  | test | Spec 15 §8.2, §8.3, §12 cases 1, 6, 7. The routing runs through run(), as the flow calls it. |
| `PIM_ESSHoldEvaluator` | without sharing |  | Which SAP documents an ESS is holding back, read from the Visit's indicator flags. ztb    — the inventory discrepancy (flag 1). The replenishment push creates NOTHING for the whole ESS while it is true. ztaZtr — the billing pair: flag 1, 2 (new customer setup) or 3 (complaint not yet filed). The ne… |
| `PIM_ESSHoldEvaluatorTest` |  | test |  |
| `PIM_ESSLock` | without sharing |  | A submitted ESS cannot be changed by a rep (Ram, 28-Sep) — not its lines, not the Visit, not its co-owners — from any screen, online or offline, app or desktop. Enforced here, on the server, by the before triggers PIM_ESSLockOnOrderItem, PIM_ESSLockOnVisit and PIM_ESSLockOnVisitor. Locked: the Visi… |
| `PIM_ESSLockTest` |  | test | PIM_ESSLock: a rep cannot change a submitted ESS; the submit's own writes, back office and the switch still behave. Users are non-admin (PIM_Sales_User + PIM_Base_Access) — an admin is exempt. |
| `PIM_ESSReleaseController` | without sharing | @AuraEnabled | The three back-office release buttons on an ESS (a Visit). Each takes Visit ids and answers one Outcome per Visit; one ESS never blocks another. None of them writes ESS_Status__c; all three refuse a Discarded ESS (Ram, 30-Sep). ESS Closed is not refused: it means invoiced, and a held replenishment … |
| `PIM_ESSReleaseControllerTest` |  | test | Public so PIM_ESSActivityControllerTest reuses seed() and the builders. |
| `PIM_ESSReplenishmentService` | without sharing |  | Raises the replenishment for ESS Orders: one ProductRequest per Order + travel-stock Location, one line per OrderItem, one Integration Log row per request. Boomi turns each row into a ZTB. ONE METHOD, THREE CALLERS — the submit event, PIM_ESSReleaseController.releaseReplenishment (behind both Relea… |
| `PIM_ESSReplenishmentServiceTest` |  | test |  |
| `PIM_ESSSubmitHandler` | without sharing |  | The one subscriber that does everything after an ESS is submitted, in a fixed order: 0. Keep real submits — drop ids that are not Visits (the event also carries legacy Inventory_Movement__c ids) and split Visits (the split writes its own SAP message). 0b. Team — FSO_Team__c from the rep's Field Inv… |
| `PIM_ESSSubmitHandlerTest` |  | test |  |
| `PIM_ESSVisitService` | with sharing |  | Parameterised copies of PIM_EssCreateOnlineController's create-path helpers, so the back-office path can act FOR A SELECTED REP instead of for the running user. The rep create path hard-wires UserInfo.getUserId() — as the primary visitor, the Visit owner, the account-team member, the segment holder… |
| `PIM_ESSVisitServiceTest` |  |  | Direct tests for PIM_ESSVisitService. The service is almost entirely guard clauses, so the throw branches ARE the behaviour — each one is a rule the back-office screen depends on, and an untested one is a rule that can disappear in a refactor without anything going red. They are also what the deplo… |
| `PIM_ESS_ReportController` | without sharing | queueable, @InvocableMethod | PIM_ESS_ReportController Visualforce controller for PIM_ESS_SummaryReport, plus the trigger-side event publisher and the invocable action the platform-event flow calls. Visit trigger -> ESS_Submitted__e -> flow -> initiatePDF_Generate() -> stages the signature, enqueues PdfJob -> PdfJob renders the… |
| `PIM_ESS_ReportControllerTest` |  |  | PIM_ESS_ReportControllerTest The controller swallows every exception by design, so almost nothing here can assert "it threw". Each test asserts the OBSERVABLE consequence instead: what the page would print, what was filed, what was published. SeeAllData is off. FIM_Penumbra_Office_Address__mdt cann… |
| `PIM_ESS_SplitController` | with sharing | @AuraEnabled | PIM_ESS_SplitController --------------------------------------------------------------------------- Everything the Split ESS wizard needs, in one class. Splits a submitted ESS - a Visit - into the original plus one new child Visit, moving the Order product lines the user selected. Header          V… |
| `PIM_ESS_SplitControllerTest` |  | test | Ticket 08 — the split guard (16 D26, D32), the re-point (17 §8.6) and the Split row (16 D25, D29). |
| `PIM_EssAddProductsController` | with sharing | @AuraEnabled | The @AuraEnabled surface for ESS lines: the Add Products screen through pim_essHubOnline, and the back-office completion screen (getLines, updateLines). Thin by design: it resolves the Visit, delegates to the selector, the matcher, the price resolver and the writer, and shapes the result. No busine… |
| `PIM_EssAddProductsControllerTest` |  |  | NOTE ON resolveScan's SIGNATURE. It takes a Map<String, Object>, not a ParsedScan, because a custom Apex type arrives from LWC in this org with every field null — see the comment on the method. These tests therefore build the payload with PIM_EssTestData.sentScan, which is the shape the screen send… |
| `PIM_EssCreateOnlineController` | with sharing | @AuraEnabled | Create ESS (online only). Creates a lean Visit, which is what primes it offline. Hospital  -> AccountId Location  -> PlaceId: the rep's own travel stock, worked out here, never sent by the client (31-Aug decision). Required and not nillable. Date      -> Visit_Date__c (a Date, stored as sent), plus… |
| `PIM_EssCreateOnlineControllerTest` |  |  | Tests for PIM_EssCreateOnlineController. Every rule in the controller reads the RUNNING user (travel stock, team, primary owner), so each call runs inside System.runAs(rep) and sits between Test.startTest() / Test.stopTest(). THE CAST (all built in @TestSetup): rep       'Ann EssRep'  Neuro     on … |
| `PIM_EssDeliveriesController` | with sharing | @AuraEnabled | The one Apex surface behind My Deliveries. PRISM-391. ONE METHOD, NO ARGUMENTS. The screen is a lightning__Tab, and a tab target carries no targetConfigs - so there is nothing that could supply a parameter even if this took one. The prototype records what happens when a tab-mounted screen takes an … |
| `PIM_EssDeliveriesControllerTest` |  | test, @AuraEnabled | PIM_EssDeliveriesController. PRISM-391. The controller is wiring, so this proves the wiring and nothing else: that both selector reads and the service are joined up end to end against real records, that a rep gets their own cards through the @AuraEnabled surface, and that a failure surfaces as a ha… |
| `PIM_EssDeliverySelector` | without sharing |  | Selector for the replenishment shipments addressed to one rep. PRISM-391, My Deliveries. ============================ THE DATA MODEL (Ram, 2026-09-24) ============================ ProductRequest          what Salesforce asked SAP for - one per Order + travel-stock Location, \|                     p… |
| `PIM_EssDeliverySelectorTest` |  | test | PIM_EssDeliverySelector. PRISM-391. The selector's WHERE clauses are the entire access control and the entire visibility rule, so these tests are about which rows come back - and, just as much, which do not. Seeded against real records: the owner's ProductRequest with 3 lines and a Shipment in ever… |
| `PIM_EssDeliveryService` | with sharing |  | Turns Shipment and ProductRequest rows into the shape the My Deliveries screen reads. PRISM-391. TWO KINDS OF CARD, ONE SHAPE: Shipment card  - one SAP delivery. Lines are its ProductTransfers. Pending card   - a ProductRequest SAP has accepted (ZTB number set) whose lines are on no ProductTransfer… |
| `PIM_EssDeliveryServiceTest` |  | test | PIM_EssDeliveryService. PRISM-391. The service is pure, so every case here is built in memory - no DML, no SOQL. Parent and child relationships (Product_Request__r, ProductTransfers, ...) cannot be assigned on an SObject in Apex, so records are built the only way Apex allows: JSON with nested nodes… |
| `PIM_EssDeliveryTestData` |  |  | Test data for My Deliveries (PRISM-391): the request side (ProductRequest + lines) that Ram's replenishment service creates, and the fulfilment side (Shipment + ProductTransfer) that Boomi creates. Shared by PIM_EssDeliverySelectorTest and PIM_EssDeliveriesControllerTest. BUILDERS ONLY - nothing he… |
| `PIM_EssDeliveryWrapper` |  | @AuraEnabled | The shape one delivery takes on its way to the My Deliveries screen. FIELD NAMES ARE THE PROTOTYPE'S, NOT THE ORG'S, AND THAT IS THE POINT. proto_essMyDeliveries and its derivations (visibleDeliveries, matchesDeliverySearch, toneClass) are ported into pim_essMyDeliveriesOnline unchanged, and they r… |
| `PIM_EssGtin` | with sharing |  | GTIN normalisation, shared by every selector that projects one. REQUIRED, NOT COSMETIC. GS1 application identifier 01 carries a 14-digit GTIN, while this org stores 12 digits on Product2.GTIN__c. Comparing the two as given makes every real scan miss, so both sides of every comparison go through thi… |
| `PIM_EssGtinTest` |  | test | The one comparison every scan depends on. The 14-versus-12 digit case is the whole reason this class exists: GS1 AI 01 carries 14 digits and this org stores 12, so if these two do not normalise to the same string every genuine scan reads as an unknown barcode. |
| `PIM_EssInventorySelector` | with sharing | @AuraEnabled | Selector for the inventory a rep may scan onto an ESS. SCOPE IS THE VISIT'S VISITOR ROSTER, AND IT IS RESOLVED HERE: Visit -> Visitor -> User -> Location -> ProductItem -> Non_Serialized_Product__c \| SerializedProduct The primary rep AND the co-owners are Visitor records on the Visit, so scoping t… |
| `PIM_EssLineService` | with sharing | @AuraEnabled | Resolves a scanned or manually-keyed barcode into the line the screen will record. ONE RESOLUTION PATH, THREE ENTRY POINTS. A camera scan, a Bluetooth wedge scan and a manually keyed lot all arrive here as the same ParsedScan and run the same rules. There is deliberately no simpler lookup for manua… |
| `PIM_EssLineServiceTest` |  | @AuraEnabled | Tests for the scan resolution sequence — the part of this feature most likely to be quietly wrong. THESE NEED A DATABASE NOW, AND THAT IS THE POINT. Resolution used to match a parsed scan against an in-memory list, so every rule could be stated without a record. It is now GTIN-first: the product is… |
| `PIM_EssLineWriter` | with sharing |  | All DML for ESS lines. Nothing else in this feature writes an OrderItem. ONE STATEMENT PER CALL. Every method takes a list and issues a single insert, update or delete, so adding one line and bulk-editing two hundred cost the same number of statements. OWNERSHIP IS ENFORCED HERE, NOT ONLY IN THE UI… |
| `PIM_EssMyInventoryController` | with sharing | @AuraEnabled | PIM_EssMyInventoryController --------------------------------------------------------------------------- The only Apex the My Inventory screen talks to. read   getMyInventory()      the signed-in rep's own travel stock write  submitDispositions()  one Visit, plus one Scan_Line__c per lot DUPLICATED… |
| `PIM_EssOfflineCatalogueSelector` | with sharing |  | Reads the products a rep can put on an ESS, each paired with the price book entry its line is written against. `with sharing`, because it primes only the products and entries the rep can see. Layer: Selector. Used by: PIM_EssOfflinePrimeController.getCatalogue. Public method: load(order, segment). … |
| `PIM_EssOfflineCatalogueSelectorTest` |  |  | The catalogue read, and the pairing that keeps a written line self-consistent. THE FIXTURE IS BUILT OUT OF VERSION SKUs AND THEIR PARENTS — restructured 2026-09-09, when the selector narrowed to Version SKUs. It used to be built out of self-priced products under the org's default record type, which… |
| `PIM_EssOfflineInventorySelector` | with sharing |  | Reads the scannable stock at a set of travel stock Locations, from both inventory objects. `with sharing`, because it primes only the stock rows the running rep can see. Layer: Selector. Used by: PIM_EssOfflinePrimeController.getScanScope. Public method: rowsAt(locationIds, segment). - Apex, not Gr… |
| `PIM_EssOfflineInventorySelectorTest` |  | test | The read that decides what a rep can scan. Two things are asserted here that nothing else can catch: that a serialized unit arrives at all (it is reached through ProductItem, not Location, so it is the hop most likely to be dropped), and that GTIN arrives NORMALISED rather than as the stored long t… |
| `PIM_EssOfflinePrimeController` | with sharing | @AuraEnabled | The ESS priming reads: the Visit's scan scope and its priced catalogue. `with sharing`, because priming runs as the rep and must cache only what the rep may see. Layer: Controller. Used by: pim_essHubOffline (getScanScope, getCatalogue) and pim_essHubOnline (getScanScope), as cacheable wires keyed … |
| `PIM_EssOfflinePrimeControllerTest` |  | test | The two wire entry points, end to end. These assert the CONTRACT the LWC binds to, not the rules underneath — those have their own tests. What matters here is that the whole chain assembles, that a missing Visit is reported rather than thrown as a raw QueryException, and that a rep with nothing get… |
| `PIM_EssOfflineScopeService` | with sharing |  | Resolves whose stock, Locations and ship-to addresses a Visit makes available to the ESS. `with sharing`, because it reads as the rep and must not widen what the rep can see. Layer: Service. Used by: PIM_EssOfflinePrimeController (getScanScope, getCatalogue) and PIM_EssAddProductsController. Public… |
| `PIM_EssOfflineScopeServiceTest` |  | test | The scoping rule: who a Visit makes scannable, and where their stock sits. The co-owner case is the one that matters most and is the one no record in this org currently exercises, so it is built explicitly here. |
| `PIM_EssOfflineSegmentService` | with sharing |  | A rep's segment, and whether a product belongs to it. `with sharing`, because it reads the Visit and User as the running rep. Layer: Service. Used by: PIM_EssOfflinePrimeController, PIM_EssPricingService, the offline catalogue and inventory selectors, PIM_EssLineService and PIM_BackOfficeESSControl… |
| `PIM_EssOfflineSegmentServiceTest` |  | test | The segment rule in isolation, as a truth table: every live User.Segment__c value, plus blank, against every Product2.Product_Segment__c picklist value, plus blank. This table IS the contract with the pricing dashboard — PEN_ViewBestPriceService.isUserSegmentCompatibleWithProductSegment gives the s… |
| `PIM_EssOfflineTestData` |  |  | Test data for the offline priming layer. BUILDS THE WHOLE CHAIN, because the feature is the chain: a Visit is only useful here if it has Visitor records, whose Users own travel stock Locations, which hold ProductItems, which carry Non_Serialized_Product__c and SerializedProduct rows. A fixture that… |
| `PIM_EssOfflineVisitorController` | with sharing | @AuraEnabled | The Visit's Visitor records for the offline Hub - ESS Info's co-owners. ON TRIAL, 2026-09-28. The question the device test answers: does an app sync (re-prime) re-run this wire, so a co-owner added or removed online shows offline after a sync? cacheable=true and keyed on the Visit id alone, which i… |
| `PIM_EssOfflineVisitorControllerTest` |  | test | The offline Hub's Visitor read, end to end: every Visitor on the Visit comes back, a Visit with none or a null id is an empty list rather than an error, it costs one query, and the rep can run it without admin rights. |
| `PIM_EssOfflineWrapper` | with sharing | @AuraEnabled | DTOs returned by PIM_EssOfflinePrimeController: ScanScope (getScanScope) and Catalogue (getCatalogue), with their row types. `with sharing` has no effect on a DTO; it is declared to follow the class rule. Layer: Wrapper. Built by the offline scope service and selectors; read by pim_essHubOffline an… |
| `PIM_EssOrderService` | with sharing |  | Finds the Order that holds an ESS's lines. THIS CLASS NEVER CREATES AN ORDER. Automation upstream creates and links one when a Visit of type "ESS Travel Stock Case" is created, and that Order arrives already carrying AccountId, EffectiveDate, Status, Pricebook2Id and RecordTypeId. A create-on-first… |
| `PIM_EssPriceResolver` | with sharing | @AuraEnabled | Resolves the PricebookEntry and unit price an ESS OrderItem is written against. Layer: Service. `with sharing`, because it resolves entries as the rep who is writing the lines. Used by: PIM_EssAddProductsController, the online write path. Public methods: priceByProduct, unknownPlaceholder. Rules: -… |
| `PIM_EssPricingController` | with sharing | @AuraEnabled | The ESS pricing read: every SKU and catalogue item price an ESS screen can show for one account. Layer: Controller. `with sharing`, because it runs as the rep and must return only what the rep may see. Used by: pim_essHubOnline and pim_essHubOffline (getVisitSkuPrices), pim_essBackOfficeHub and pim… |
| `PIM_EssPricingControllerTest` |  | test | Tests the wire the online and offline ESS call on ESS screen load: PIM_EssPricingController.getAccountSkuPrices. Covers the three things the screen can meet — a priced account, no account, and an account the read cannot resolve. Data is the client's pricing seed plus two Version SKUs under the cont… |
| `PIM_EssPricingService` | with sharing |  | Service for the ESS pricing read: what the pricing dashboard shows for one account, expanded to the Version SKUs a rep scans. `with sharing`, because it reads as the rep; an account the rep cannot see has no currency and so prices nothing. Layer: Service. Used by: PIM_EssPricingController (getAccou… |
| `PIM_EssPricingServiceTest` |  |  | Tests the read behind an ESS screen load — the shaping, the gates, and the query cost of one account-wide fetch — against the client's own pricing seed. Org data comes from PEN_TestDataFactory.setupInitialSeedData(): a USD Sold-To hospital ('test Child Account') with an Activated contract PEN1, a T… |
| `PIM_EssPricingWrapper` | with sharing | @AuraEnabled | DTOs for the ESS pricing read that PIM_EssPricingController returns for one account. `with sharing` has no effect on a DTO; it is declared to follow the class rule. Layer: Wrapper. Built by PIM_EssPricingService; read by the online and offline ESS Hubs and the back-office ESS screens. - Every field… |
| `PIM_EssProductSelector` | with sharing | @AuraEnabled | Resolves the product a barcode names, from its GTIN alone. THIS RUNS FIRST ON EVERY SCAN, BEFORE ANY INVENTORY IS READ. The GTIN names the product outright, and the product's own serialization flag is what decides whether the barcode's second value is a lot or a serial. Sniffing the payload instead… |
| `PIM_EssRecordSharingQueueable` | with sharing | queueable | Shares new ESS Visits after the creating transaction commits. By then the ESS Order-creation flow has run and the co-owner Visitor rows inserted in the same transaction exist, neither of which is true inside the Visit after-insert trigger. Also its own Transaction Finalizer: the finalizer runs in a… |
| `PIM_EssRecordSharingService` | with sharing |  | ESS record sharing. The readers of an Electronic Sticker Sheet Visit are its co-owners (non-primary Visitor Users) and the Account's primary TM(s) for the primary Visitor's User.Segment__c: Neuro -> Primary Neuro TM, Vascular -> Primary CAVT TM, Canada -> both. Readers get Manual Read on the Visit … |
| `PIM_EssRecordSharingServiceTest` |  | test |  |
| `PIM_EssTestData` |  | test | Test data factory for the ESS Add Products classes. Builds the whole scoping chain a scan depends on — a rep, a Location that rep owns, stock at that Location, a Visit owned by the rep and the Order the upstream automation would have created. Tests that need a variation change one link rather than … |
| `PIM_FailingBatchForTest` |  | test, batch | Author: Accellor Test-only batch that fails in execute, so the platform fires a real BatchApexErrorEvent for PIM_BatchApexErrorEventHandlerTest. Top-level because only top-level classes can be batchable. |
| `PIM_IntegrationLogEventTriggerHandler` | with sharing |  | Author: Accellor Routes PIM_Integration_Log_Event__e trigger contexts to PIM_IntegrationLogService. No recursion guard: PIM_Integration_Log__c has no trigger, and the error events this path may publish are handled by a different trigger in their own transaction. |
| `PIM_IntegrationLogSelector` | with sharing |  | Author: Accellor Queries for PIM_Integration_Log__c. |
| `PIM_IntegrationLogService` | with sharing |  | Author: Accellor Turns PIM_Integration_Log_Event__e events into PIM_Integration_Log__c rows, skipping duplicates already in the queue. |
| `PIM_IntegrationLogger` | with sharing |  | Author: Accellor Global utility for queuing PIM_Integration_Log__c rows for the middleware. PIM_Integration_Log_Event__e is publish-after-commit: if the caller's transaction rolls back, nothing is queued to SAP. API version pinned to 65.0 for the same reason as PIM_AppLogger (system-mode publish fo… |
| `PIM_IntegrationLoggerTest` |  | test | Author: Accellor Covers PIM_IntegrationLogger -> PIM_Integration_Log_Event__e -> PIM_IntegrationLogEventTrigger -> PIM_IntegrationLogService. |
| `PIM_InventoryOwnerCascadeBatch` | with sharing | batch | Re-owns the ProductItems under Locations whose owner changed. Started by PIM_LocationTriggerHandler (synchronous trigger context only). The PI update fires PIM_ProductItemTrigger, which carries the owner down to SerializedProduct / Non_Serialized_Product__c within the same batch execute. RaisesPlat… |
| `PIM_InventoryOwnerSelector` | with sharing |  | Queries for PIM_InventoryOwnerService. with sharing by team decision: the cascade sees only the records visible to the user who saved the parent (OWD is Private on all four objects). |
| `PIM_InventoryOwnerService` | with sharing |  | Owner sync for inventory: Location -> ProductItem -> SerializedProduct / Non_Serialized_Product__c. A Location is owned by the active user whose Penumbra_Sales_Rep_ID__c equals the Location Penumbra_Account_Number__c. Children always mirror the owner of their parent. No SOQL here; all queries live … |
| `PIM_InventoryOwnerServiceTest` |  | test |  |
| `PIM_InventorySharingBatch` | with sharing | batch, schedulable | Reconciles inventory read shares one Travel Stock Location per execute. With ids: targeted run started by the team trigger or the owner cascade. Without ids: nightly sweep over every active Travel Stock Location (heals async-context skips, User segment / rep-id edits and manual tampering). Schedule… |
| `PIM_InventorySharingRules` | with sharing |  | Pure rules for record sharing. No SOQL, no DML. Account-team scenario only (not ESS): users on the same gated account share Travel Stock by the segment matrix below, whatever their team role, except the roles in EXCLUDED_ROLES. Owner      Location (Edit)          ProductItem / SerializedProduct / N… |
| `PIM_InventorySharingRulesTest` |  | test |  |
| `PIM_InventorySharingSelector` | without sharing |  | Queries for record sharing. The account-team reader rule lives in the WHERE clauses here, not in PIM_InventorySharingRules: a rep can sit on thousands of account teams, so the gate, the segment match, the active check and the excluded roles all have to be pushed into SOQL. participantIdsFor and par… |
| `PIM_InventorySharingService` | with sharing |  | Sharing of Travel Stock inventory (Location + ProductItem + SerializedProduct + Non_Serialized_Product__c) as Manual share rows: Edit on the Location, so readers can add addresses and child Locations, Read on the rest. reconcile(locationIds, offsets): desired readers vs existing Manual shares; inse… |
| `PIM_InventorySharingServiceTest` |  | test |  |
| `PIM_LocationTriggerHandler` | with sharing |  | Context routing for PIM_LocationTrigger. Filters eligible rows, delegates owner sync to PIM_InventoryOwnerService and, for a Location created in, or moved into or out of, the sharing scope, its account-team shares to PIM_InventorySharingService. Recursion guard is change detection against oldMap (d… |
| `PIM_ManualLotEntryController` | with sharing | @AuraEnabled | US2.4 - Manual lot entry fallback (basic pass). Backs the pim_manualLotEntry LWC. When a rep types a lot number because scanning failed or isn't available, this looks the lot up against the rep's current location and reports whether it resolved - it never creates or updates a record, and it never b… |
| `PIM_ManualLotEntryControllerTest` |  | test |  |
| `PIM_NonSerializedProductTriggerHandler` | with sharing |  | Context routing for PIM_NonSerializedProductTrigger. Mirrors the parent ProductItem owner on insert and whenever the Product_Item__c link changes. |
| `PIM_NotificationService` | without sharing | @InvocableMethod | The PIM notification framework's front door (US22.1). Every module (ESS now, audits next) tells people through here. A flow (the invocable) or Apex (send) names a PIM_Notification_Setting__mdt record (the notifications matrix N- row), the record, and the users. Nothing here holds wording or picks r… |
| `PIM_NotificationServiceTest` |  | test | The framework's guard: the setting picks the channels, the template holds the words, send() only publishes. |
| `PIM_OfflineRefreshController` | with sharing | @AuraEnabled | The Visits the offline refresh (pim_RefreshOffline) re-fetches Apex for: the same rule as the Penumbra_Inventory_Managment briefcase, so after a sync these are exactly the Visits on the device. Layer: Controller. `with sharing`, because it runs as the rep and must list only what the rep may see. Us… |
| `PIM_OfflineRefreshControllerTest` |  | test | getBriefcaseVisitIds must list exactly what the briefcase puts on the rep's device: their own New and Incomplete Visits (by VisitorId), capped at the briefcase's 200. |
| `PIM_ProductItemTriggerHandler` | with sharing |  | Context routing for PIM_ProductItemTrigger. LocationId is not updateable on ProductItem, so there is no re-parent branch; only insert (mirror) and owner change (cascade down). |
| `PIM_RegeneratePDF` | with sharing | @InvocableMethod | PIM_RegeneratePDF The "Regenerate ESS PDF" button on Visit, behind a screen flow. Visit quick action -> screen flow -> this invocable -> renders PIM_ESS_SummaryReport -> files a NEW version on the Visit NOTHING EXISTING IS TOUCHED. Every prior PDF stays exactly as filed, and the new one takes the n… |
| `PIM_RegeneratePDFTest` |  | test | PIM_RegeneratePDFTest getContentAsPDF() cannot run in a test, which is why the class substitutes a placeholder Blob under Test.isRunningTest(). So these tests prove the FILING - the version numbering, the linkage, the description, the refusals - and not the rendering. The rendering is covered by th… |
| `PIM_SendTemplateEmail` | without sharing | batch, @InvocableMethod | Spec 15 §10.1. Sends an Email Template to a User on behalf of a flow. It holds no wording: the template does (Ram, 30-Sep: every email comes from an Email Template). It exists only because the flow Send Email action takes a Contact or Lead, never a User, when it uses a template. WITHOUT SHARING: th… |
| `PIM_SendTemplateEmailTest` |  | test | Spec 15 §10.1. The template supplies the wording; the class only renders and sends it. |
| `PIM_SerializedProductTriggerHandler` | with sharing |  | Context routing for PIM_SerializedProductTrigger. Mirrors the parent ProductItem owner on insert and whenever the ProductItemId link changes. |
| `PIM_TriggerSwitch` | with sharing |  | Kill switch backed by the existing Trigger_Configuration__mdt (same pattern as UserTrigger). Fail-closed: a missing or inactive record disables the trigger, so the PIM_* records must ship with the triggers. Lets the team bypass owner sync during bulk loads. |
| `PIM_TriggerSwitchTest` |  | test |  |
| `PIM_VisitTriggerHandler` | with sharing |  |  |
| `PIM_VisitTriggerHandlerTest` |  | test |  |
| `PIM_VisitorTriggerHandler` | with sharing |  | Context routing for PIM_VisitorTrigger. A co-owner row (IsPrimaryResource = false, assignee is a User) added to an ESS Visit gets Read on the Visit and its ESS Orders; a removed one loses it unless still entitled. The ESS type check happens in the service. Share DML fires no Visitor trigger, so no … |
| `PIM_testPricingViewController` | with sharing | @AuraEnabled | Cacheable (wireable) read-only entry points for the pricing LWC. Delegates to the existing PEN_ pricing controllers — no pricing logic here. |

### Custom labels

| Label | Value | Short description |
|---|---|---|
| `ESS_Travel_Stock_Case` | Electronic Sticker Sheet | ESS Travel Stock Case |
| `Interventional` | Interventional | Interventional record tye for PIM |
| `PIM_AddProductsOffline_Error_LoadFailed` | Some of this ESS could not be loaded. | Add Products (offline) - error bar, load failed |
| `PIM_AddProductsOffline_Error_PhotoLost` | The line is back, but its photo could not be restored. Please take it again. | Add Products (offline) - undo could not restore the photo |
| `PIM_AddProductsOffline_Error_PhotoRemoveFailed` | That photo could not be deleted. It is still on the ESS. | Add Products (offline) - error bar, photo delete failed |
| `PIM_AddProductsOffline_Noun_DemoPhoto` | Demo Photo | Add Products (offline) - demo photo file title prefix |
| `PIM_AddProductsOffline_Noun_Lot` | Lot | Add Products (offline) - Lot word in the line sheet heading |
| `PIM_AddProductsOffline_Noun_Serial` | Serial | Add Products (offline) - Serial word in the line sheet heading |
| `PIM_AddProductsOffline_Noun_TheItem` | the item | Add Products (offline) - undo name for a line with no code |
| `PIM_AddProductsOffline_Owner_CoOwnerStock` | co-owner's stock | Add Products (offline) - source sheet row, co-owner |
| `PIM_AddProductsOffline_Status_CountSelected` | {0} selected | Add Products (offline) - bulk count, {0} = e.g. 2 lines |
| `PIM_AddProductsOnline_Bulk_Selected_One` | {0} line selected | Add Products Online bulk bar: one line selected |
| `PIM_AddProductsOnline_Bulk_Selected_Other` | {0} lines selected | Add Products Online bulk bar: several lines selected |
| `PIM_AddProductsOnline_Bulk_Source` | Source | Add Products Online bulk bar: change owner of selected lines |
| `PIM_AddProductsOnline_Button_Done` | Done | Add Products Online bulk bar: leave selection |
| `PIM_AddProductsOnline_Button_Remove` | Remove | Add Products Online: bulk remove and line-menu remove |
| `PIM_AddProductsOnline_Button_Undo` | Undo | Add Products Online undo banner button |
| `PIM_AddProductsOnline_Duplicate_NotRecognized` | Not recognized | Add Products Online duplicate card: unknown barcode |
| `PIM_AddProductsOnline_Empty_Heading` | Scan your first item | Add Products Online empty state heading |
| `PIM_AddProductsOnline_Empty_Message` | Scan each unit as its pack is opened. One scan records one unit. | Add Products Online empty state message |
| `PIM_AddProductsOnline_Error_IconAlt` | Warning | Add Products Online error bar icon: alt text |
| `PIM_AddProductsOnline_Error_LoadFailed` | This ESS could not be loaded. Try again. | Add Products Online error bar: ESS data failed to load |
| `PIM_AddProductsOnline_Error_MissingPlaceholder` | An unrecognised scan needs a placeholder product. Create an active Product2 with PEN_Catalog_Number__c = ''{0}'' and a price book entry of 0 in this order''s price book. | Add Products Online setup error: no UNKNOWN placeholder product |
| `PIM_AddProductsOnline_Error_NoOrder` | This ESS has no order to record against. Ask your administrator before scanning. | Add Products Online error bar: the ESS has no Order |
| `PIM_AddProductsOnline_Error_NoOrder_Server` | This Visit has no ESS yet. It is created automatically for an ESS Travel Stock Case Visit. | Add Products Online: the Visit has no ESS Order (logged) |
| `PIM_AddProductsOnline_Error_NoPricebook` | The Order behind this ESS has no price book, so a line cannot be priced or saved. | Add Products Online: the ESS Order has no price book |
| `PIM_AddProductsOnline_Error_NoPricebookEntry` | This product has no active price book entry on this order, so the line cannot be saved. | Add Products Online: the product has no price book entry |
| `PIM_AddProductsOnline_Error_NoVisit` | This ESS could not be opened because its Visit was not found. | Add Products Online: the Visit was not found (logged) |
| `PIM_AddProductsOnline_Error_NotYourLine` | You can only change lines you added yourself. | ESS lines: editing a line someone else added |
| `PIM_AddProductsOnline_Error_PhotoFailed` | That photo could not be attached. Try again. | Add Products Online error bar: photo upload failed |
| `PIM_AddProductsOnline_Error_PhotoRemoveFailed` | That photo could not be removed. It is still attached. | Add Products Online error bar: photo delete failed |
| `PIM_AddProductsOnline_Error_RemoveFailed` | That line could not be removed. It is still on the ESS. | Add Products Online error bar: removing a line failed |
| `PIM_AddProductsOnline_Error_SaveFailed` | That scan could not be recorded. Try scanning it again. | Add Products Online error bar: a scan or add failed |
| `PIM_AddProductsOnline_Error_ScanNotReceived` | That scan did not reach the server. Try again. | Add Products Online: the scan payload did not arrive |
| `PIM_AddProductsOnline_Error_Unexpected` | That change could not be saved. Try again, and report it if it keeps happening. | ESS lines: unexpected error (Add Products, back office) |
| `PIM_AddProductsOnline_Error_UpdateFailed` | That change could not be saved. The line is unchanged. | Add Products Online error bar: updating a line failed |
| `PIM_AddProductsOnline_Header_Back` | Back to hub | Add Products Online header: back to the ESS hub |
| `PIM_AddProductsOnline_Header_Title` | Add Products | Add Products Online header title |
| `PIM_AddProductsOnline_Line_UnknownItem` | Unknown item | Add Products Online name for a line with no product name |
| `PIM_AddProductsOnline_ManualEntry_Title` | Add by manual lot key | Add Products Online manual-entry button and picker heading |
| `PIM_AddProductsOnline_Mode_Items_One` | {0} item | Add Products Online header: one line |
| `PIM_AddProductsOnline_Mode_Items_Other` | {0} items | Add Products Online header: several lines |
| `PIM_AddProductsOnline_Mode_NoItems` | No items | Add Products Online header when no lines exist |
| `PIM_AddProductsOnline_Mode_Select` | Select | Add Products Online header: start selecting lines |
| `PIM_AddProductsOnline_Mode_Selecting` | Selecting | Add Products Online header while selecting lines |
| `PIM_AddProductsOnline_Option_ChangeOwner` | Change Owner | Add Products Online line menu: change owner |
| `PIM_AddProductsOnline_Option_ChangeReason` | Change Reason for Charge | Add Products Online line menu: change reason for charge |
| `PIM_AddProductsOnline_Owner_CoOwner` | co-owner | Add Products Online source sheet: a co-owner row |
| `PIM_AddProductsOnline_Owner_YourStock` | your stock | Add Products Online source sheet: the ESS owner row |
| `PIM_AddProductsOnline_Picker_AddButton` | Add this line | Catalog picker: add the found line |
| `PIM_AddProductsOnline_Picker_ChangeOwnerHint` | Change owner if this belongs to another rep. | Catalog picker found panel: owner hint |
| `PIM_AddProductsOnline_Picker_Error_LookupFailed` | That lot could not be looked up. Try again. | Catalog picker: lot lookup failed |
| `PIM_AddProductsOnline_Picker_Error_SearchFailed` | Products could not be searched. Try again. | Catalog picker: product search failed |
| `PIM_AddProductsOnline_Picker_Error_WithCause` | {0} ({1}) | Catalog picker error with cause; {0} = message, {1} = cause |
| `PIM_AddProductsOnline_Picker_ExpiresPrefix` | Expires | Catalog picker found panel: word before the expiry date |
| `PIM_AddProductsOnline_Picker_FindButton` | Find this lot | Catalog picker: find the keyed lot |
| `PIM_AddProductsOnline_Picker_FoundInStock` | Found in your stock. Check it against the box before you add it. | Catalog picker found panel: the lot is in stock |
| `PIM_AddProductsOnline_Picker_HeadingLot` | Lot {0} | Catalog picker heading and lot line; {0} = lot |
| `PIM_AddProductsOnline_Picker_HeadingSerial` | Serial {0} | Catalog picker heading for a found unit; {0} = serial |
| `PIM_AddProductsOnline_Picker_HeadingUnknown` | PRODUCT UNKNOWN | Catalog picker heading when the lot matched no stock |
| `PIM_AddProductsOnline_Picker_LookingUp` | Looking up the lot | Catalog picker: spinner alt text during lookup |
| `PIM_AddProductsOnline_Picker_LotHint` | Lots are alphanumeric (e.g. F000123456). | Catalog picker: lot field hint |
| `PIM_AddProductsOnline_Picker_LotLabel` | Lot/Serial | Catalog picker: lot or serial field label |
| `PIM_AddProductsOnline_Picker_LotRequired` | Enter the lot or serial from the box in your hand. | Catalog picker: lot field required message |
| `PIM_AddProductsOnline_Picker_NoMatches` | Nothing matches that search. Check the spelling, or scan the label instead. | Catalog picker: product search found nothing |
| `PIM_AddProductsOnline_Picker_NotInInventory` | This lot cannot be found in any owners' inventory. Tell us which product this is to continue adding. | Catalog picker product step: lot not in any stock |
| `PIM_AddProductsOnline_Picker_ProductHint` | Start typing a code or a name. | Catalog picker: product search hint |
| `PIM_AddProductsOnline_Picker_ProductLabel` | Product | Catalog picker: product search field label |
| `PIM_AddProductsOnline_Picker_SerialLabel` | Serial number | Catalog picker: serial field label |
| `PIM_AddProductsOnline_Picker_WarningAlt` | Warning | Catalog picker product step: warning icon alt text |
| `PIM_AddProductsOnline_ReasonForCharge` | Reason for charge | Add Products Online: reason button and reason sheet heading |
| `PIM_AddProductsOnline_Sheet_LineTitleWithLot` | {0} · lot {1} | Add Products Online line sheet title; {0} = product, {1} = lot |
| `PIM_AddProductsOnline_Sheet_SourceHeading` | Whose travel stock? | Add Products Online source sheet heading (bulk) |
| `PIM_AddProductsOnline_Sheet_SourceHeadingForLine` | Whose travel stock? · {0} | Add Products Online source sheet heading; {0} = line title |
| `PIM_AddProductsOnline_Sheet_SourceSublabel` | Co-owners are set when the ESS is created — this is that list. | Add Products Online source sheet help text |
| `PIM_AddProductsOnline_Total_Label` | Running total | Add Products Online running-total caption |
| `PIM_AddProductsOnline_Undo_Removed` | Removed {0}. | Add Products Online undo banner; {0} = product |
| `PIM_AddProductsOnline_Undo_RemovedLines_One` | Removed {0} line. | Add Products Online undo banner: one line removed (bulk) |
| `PIM_AddProductsOnline_Undo_RemovedLines_Other` | Removed {0} lines. | Add Products Online undo banner: several lines removed |
| `PIM_AddProductsOnline_Undo_RemovedUnnamed` | Removed the item. | Add Products Online undo banner for a line with no name |
| `PIM_AddProductsOnline_Undo_RemovedWithLot` | Removed {0}, lot {1}. | Add Products Online undo banner; {0} = product, {1} = lot |
| `PIM_Address_Block_Change` | Change | Owner card: change the delivery address |
| `PIM_Address_Block_Choose` | Choose an address | Owner card: no delivery address chosen yet |
| `PIM_Address_Block_DeliverTo` | Deliver to | Owner card: heading above the delivery address |
| `PIM_Address_Block_NoAddress` | No address yet | Owner card: no delivery address yet |
| `PIM_Address_Block_PendingNote` | New address add requested. This will be reviewed prior to shipment. | Owner card: the address is a new request |
| `PIM_Address_Button_AddNew` | Add a new address | Address picker: open the new-address form |
| `PIM_Address_Button_Back` | Back | Address picker: back to Choose Replenishments |
| `PIM_Address_Button_Cancel` | Cancel | Address picker: cancel the form |
| `PIM_Address_Button_Use` | Use this address | Address picker: confirm the address |
| `PIM_Address_Empty_Message` | No saved addresses yet. Add the one this replenishment should ship to. | Address picker: owner has no saved addresses |
| `PIM_Address_Error_OptionsUnavailable` | Address lists could not be loaded, so type the state and country. | Address picker: state/country lists failed to load |
| `PIM_Address_Field_AddressType` | Address type | Address picker: address type field label |
| `PIM_Address_Field_AddressTypePlaceholder` | What kind of place is this? | Address picker: address type placeholder |
| `PIM_Address_Field_NewAddress` | New address | Address picker: new address field label |
| `PIM_Address_Header_Heading` | Delivery address | Address picker heading |
| `PIM_Address_Note_PendingOffline` | Saved on your device and sent when you're back online. A new address request will be submitted for review. | Address picker (offline): what happens to a new address |
| `PIM_Address_Note_PendingOnline` | A new address request will be submitted for review. | Address picker (online): what happens to a new address |
| `PIM_Address_Status_OptionsLoading` | Loading address options | Address picker: spinner text while state/country lists load |
| `PIM_BOEss_AccountMustBeAccount` | A Visit account must be an Account record. | Back office ESS: wrong sObject for AccountId |
| `PIM_BOEss_AddressNotFiled` | The address could not be saved, so nothing was changed: {0} | Back office ESS: address insert failed. {0} is the reason. |
| `PIM_BOEss_AlreadyOnEss` | That person is already on this ESS. | Back office ESS: person already on the ESS |
| `PIM_BOEss_AlreadySubmitted` | This ESS has already been submitted. | Back office ESS: submitted twice |
| `PIM_BOEss_ChooseDate` | Choose the date the case occurred. | PIM_BOEss_ChooseDate |
| `PIM_BOEss_ChooseHospital` | Choose a hospital. | Back office ESS: hospital missing |
| `PIM_BOEss_ChooseLineSource` | Choose whose travel stock these lines came from. | Back office ESS: no owner chosen for lines |
| `PIM_BOEss_ChooseRep` | Choose the rep this ESS is for. | PIM_BOEss_ChooseRep |
| `PIM_BOEss_ChooseSomeoneToAdd` | Choose someone to add. | Back office ESS: no co-owner chosen to add |
| `PIM_BOEss_ChooseSomeoneToRemove` | Choose someone to remove. | Back office ESS: no co-owner chosen to remove |
| `PIM_BOEss_ChooseStockOwner` | Choose whose stock this is for. | Back office ESS: no owner chosen for a group |
| `PIM_BOEss_CoOwnerCap` | An ESS supports at most {0} co-owners. | Back office ESS: co-owner cap reached. {0} is the cap. |
| `PIM_BOEss_CoOwnerMustBeOnTeam` | Co-owners must be on the account team for this hospital. | Back office ESS: co-owner off the team |
| `PIM_BOEss_CoOwnerMustBeOnTeamSelected` | Co-owners must be on the account team for the selected hospital. | Back office ESS: co-owner off the selected hospital team |
| `PIM_BOEss_CoOwnerOwnsLines` | {0} has {1} {2} on this ESS. Change the source on those lines first, then remove them. | Back office ESS: co-owner owns lines. {0} name, {1} count, {2} line or lines. |
| `PIM_BOEss_ComingBackLabel` | {0} of {1} coming back | Back office ESS: group count. {0} chosen, {1} total. |
| `PIM_BOEss_DateInFuture` | The procedure date cannot be in the future. | PIM_BOEss_DateInFuture |
| `PIM_BOEss_DateInvalid` | The selected date is not valid. | PIM_BOEss_DateInvalid |
| `PIM_BOEss_DuplicateCatalogueNumber` | Catalogue number {0} matches more than one active Interventional product, so a line cannot be priced. Ask your administrator to check the product data. | Back office ESS: ambiguous catalogue number. {0} is the number. |
| `PIM_BOEss_EnterLot` | Enter a lot number. | Back office ESS: blank lot |
| `PIM_BOEss_EssNotFound` | That ESS could not be found. | Back office ESS: visit not found |
| `PIM_BOEss_EssRequired` | An ESS is required. | Back office ESS: no visit id supplied |
| `PIM_BOEss_EveryoneAlreadyOn` | Everyone on this hospital's account team is already on this ESS. | Back office ESS: nobody left to add |
| `PIM_BOEss_HospitalIdInvalid` | The selected hospital is not valid. | Back office ESS: unparseable account id |
| `PIM_BOEss_HospitalNotEligible` | That account is not set up for field inventory, so an ESS cannot be created for it. Ask your administrator to check the account. | PIM_BOEss_HospitalNotEligible |
| `PIM_BOEss_HospitalSearchFailed` | Hospitals could not be searched. Try again while connected. | PIM_BOEss_HospitalSearchFailed |
| `PIM_BOEss_LineNeedsSkuAndLot` | Every line must carry a version SKU and a lot number. | Back office ESS: line missing SKU or lot |
| `PIM_BOEss_LineNotOnEssChange` | One or more of those lines is not on this ESS, so nothing was changed. | Back office ESS: edit touched a foreign line |
| `PIM_BOEss_LineNotOnEssRemove` | One or more of those lines is not on this ESS, so nothing was removed. | Back office ESS: remove touched a foreign line |
| `PIM_BOEss_LotNotInInventory` | Lot {0} is not in Penumbra inventory, so it cannot be added. Check the number against the sheet. | Back office ESS: lot unknown org-wide. {0} is the typed lot. |
| `PIM_BOEss_ManyStrandedLines` | {0} lines are not in their owner''s travel stock, so they cannot be replenished. Set their source to whoever supplied them, or remove them. | Apostrophe is doubled for String.format. |
| `PIM_BOEss_MasterRecordTypeMissing` | The Master record type could not be resolved, so the address lists cannot load. | Back office ESS: Master record type unresolved |
| `PIM_BOEss_MissingAddressFor` | a delivery address for {0} | Back office ESS: address fragment. {0} is the owner. |
| `PIM_BOEss_MissingDestinations` | Choose {0}. | Back office ESS: address and method blocker. {0} is the joined list. |
| `PIM_BOEss_MissingMethodFor` | a shipping method for {0} | Back office ESS: method fragment. {0} is the owner. |
| `PIM_BOEss_MultipleTravelStockLocations` | More than one travel-stock location is set up for {0}, so an ESS cannot be created for them. Contact your System Admin or CFSO. | Back office ESS: rep has two travel stocks. {0} is the rep. |
| `PIM_BOEss_NoAccountTeam` | That hospital has no active account team, so there is no rep to create this ESS for. | PIM_BOEss_NoAccountTeam |
| `PIM_BOEss_NoAddressChosen` | No delivery address chosen | Back office ESS: group address placeholder |
| `PIM_BOEss_NoLinesToSubmit` | Add at least one product before submitting. | Back office ESS: submit with no lines |
| `PIM_BOEss_NoLotRecorded` | No lot recorded | Back office ESS: review line has no lot or serial |
| `PIM_BOEss_NoPricedParent` | Lot {0} could not be matched to a priced catalogue item, so it cannot be added. Check the Catalog number on version SKU {1}. | Back office ESS: no Interventional parent. {0} lot, {1} SKU id. |
| `PIM_BOEss_NoTravelStockLocation` | No travel-stock location is set up for {0}, so an ESS cannot be created for them. Contact your System Admin or CFSO. | Back office ESS: rep has no travel stock. {0} is the rep. |
| `PIM_BOEss_NoVisitPermission` | You do not have permission to create Visits. | PIM_BOEss_NoVisitPermission |
| `PIM_BOEss_NotOnEss` | That person is not on this ESS. | Back office ESS: person not on the ESS |
| `PIM_BOEss_OneStrandedLine` | 1 line is not in its owner's travel stock, so it cannot be replenished. Set its source to whoever supplied it, or remove the line. | Referenced directly, so the apostrophe is single. |
| `PIM_BOEss_OwnerHasNoLocation` | That owner has no travel stock location, so the address could not be filed. These lines will stay on hold until it is. | Back office ESS: address cannot be filed, no Location |
| `PIM_BOEss_OwnerNotOnEss` | That person is not the rep or a co-owner on this ESS. | Back office ESS: owner off the roster |
| `PIM_BOEss_PlaceIdInvalid` | The travel stock location is not valid. | Back office ESS: unparseable place id |
| `PIM_BOEss_PlaceMustBeLocation` | A Visit location must be a Location record. | Back office ESS: wrong sObject for PlaceId |
| `PIM_BOEss_PrimaryCannotBeRemoved` | The primary rep owns this ESS and cannot be removed from it. | Back office ESS: primary rep is not removable |
| `PIM_BOEss_ProductFallback` | Product | Back office ESS: product name fallback |
| `PIM_BOEss_ProductRecordTypeMissing` | Product2 record type {0} is not present in this org, so a line cannot be priced. | Back office ESS: Product2 record type missing. {0} is the developer name. |
| `PIM_BOEss_ReasonNotValid` | "{0}" is not a reason for charge on this org. | Back office ESS: reason off the picklist. {0} is the value. |
| `PIM_BOEss_RepMustBeUser` | A rep must be a user. | Back office ESS: wrong sObject for a rep |
| `PIM_BOEss_RepNotOnTeam` | That rep is not on this hospital's account team. | PIM_BOEss_RepNotOnTeam |
| `PIM_BOEss_SerialAlreadyUsed` | Serial {0} on lot {1} is already on this ESS, so it cannot be added again. | Back office ESS: serial spent twice. {0} serial, {1} lot. |
| `PIM_BOEss_SerialNotInStock` | Serial {0} on lot {1} is not in the travel stock of the rep or co-owners on this ESS. | Back office ESS: serial not in roster stock. {0} serial, {1} lot. |
| `PIM_BOEss_SerialRequired` | Lot {0} is serialized, so each line needs its serial number. | Back office ESS: serialized lot needs a serial. {0} is the lot. |
| `PIM_BOEss_ShippingClash` | {0}''s lines carry more than one shipping method, so none of them can be ordered. Set the shipping method for {0} again. | Back office ESS: two methods on one Location. |
| `PIM_BOEss_StockCapExceeded` | {0} requested for lot {1}, but only {2} are available in travel stock. | Back office ESS: over available stock. {0} requested, {1} lot, {2} available. |
| `PIM_BOEss_SubmittedNoCoOwnerChange` | This ESS has been submitted, so its co-owners cannot be changed. | Back office ESS: co-owners locked after submit |
| `PIM_BOEss_UnnamedOwner` | A travel-stock owner | Back office ESS: owner name fallback |
| `PIM_BOEss_UserIdInvalid` | "{0}" is not a valid user. | Back office ESS: unparseable user id. {0} is the raw value. |
| `PIM_BOEss_VisitTypeMissing` | {0} is not available in Work Type. Contact your System Admin or CFSO. | Back office ESS: WorkType missing. {0} is the name. |
| `PIM_BOHub_Add` | Add | Back office ESS hub: the add co-owner button. |
| `PIM_BOHub_AddCoOwner` | Add a co-owner | Co-owner picker: label and placeholder, same words. |
| `PIM_BOHub_BadgeSeparator` | · | Joins the parts of the ESS Info badge. Keep the spaces. |
| `PIM_BOHub_BlockManyStray` | {0} lines are not in their owner's travel stock. Set their source to the rep who supplied each lot, or remove them. | Review blocked: several lines, no travel stock. {0} is the count. |
| `PIM_BOHub_BlockNoLines` | Add at least one product to continue | Review blocked: the ESS has no product lines yet. |
| `PIM_BOHub_BlockOneStray` | 1 line is not in its owner's travel stock. Set its source to the rep who supplied it, or remove the line. | Review blocked: one line has no travel stock. Apostrophe single. |
| `PIM_BOHub_CoOwnerAddFailed` | That person could not be added. Try again. | Fallback body when adding a co-owner fails. |
| `PIM_BOHub_CoOwnerAddFailedTitle` | Co-owner not added | Toast title when adding a co-owner fails. |
| `PIM_BOHub_CoOwnerCountMany` | {0} co-owners | ESS Info badge: several co-owners. {0} is the count. |
| `PIM_BOHub_CoOwnerCountOne` | 1 co-owner | ESS Info badge: exactly one co-owner. |
| `PIM_BOHub_CoOwnerLocked` | {0} owns lines on this ESS. Change the source on those lines before removing them. | Tooltip on a co-owner who cannot be removed. {0} is the name. |
| `PIM_BOHub_CoOwnerOption` | {0} · {1} | Co-owner option. {0} is the name, {1} the segment. |
| `PIM_BOHub_CoOwnerRemoveFailed` | That person could not be removed. Try again. | Fallback body when removing a co-owner fails. |
| `PIM_BOHub_CoOwnerRemoveFailedTitle` | Co-owner not removed | Toast title when removing a co-owner fails. |
| `PIM_BOHub_CoOwnersField` | Co-owners | Back office ESS hub: the co-owner chips field label. |
| `PIM_BOHub_ErrorGeneric` | Something went wrong. Try again. | Last-resort message when the server sent no sentence at all. |
| `PIM_BOHub_ErrorLine` | That line could not be saved. Try again. | Back office ESS hub: a single line write failed. |
| `PIM_BOHub_ErrorLoad` | This ESS could not be loaded. Try again. | Back office ESS hub: the ESS itself could not be loaded. |
| `PIM_BOHub_Eyebrow` | {0} · {1} | Hub header line. {0} is the title, {1} the ESS number. |
| `PIM_BOHub_FieldHospital` | Hospital | ESS Info read-only field label for the account. |
| `PIM_BOHub_FieldNotes` | Notes | ESS Info read-only field label for the case detail note. |
| `PIM_BOHub_FieldPrimaryRep` | Primary rep | ESS Info read-only field label for the primary Visitor. |
| `PIM_BOHub_FieldProcedureDate` | Procedure Date | ESS Info read-only field label for the visit date. |
| `PIM_BOHub_FieldTravelStock` | Travel Stock | ESS Info read-only field label for the travel stock Place. |
| `PIM_BOHub_ItemCountMany` | {0} items | Add Products badge: several lines. {0} is the count. |
| `PIM_BOHub_ItemCountOne` | 1 item | Add Products badge: exactly one line. |
| `PIM_BOHub_ItemsAndStray` | {0} · {1} to source | Add Products badge. {0} is the item count, {1} the stray count. |
| `PIM_BOHub_LinesRemoveFailedTitle` | Lines not removed | Toast title when removing lines fails. |
| `PIM_BOHub_Loading` | Loading this ESS | Back office ESS hub: spinner alternative text. |
| `PIM_BOHub_NoItemsYet` | No items yet | Add Products badge when no line has been keyed yet. |
| `PIM_BOHub_NoVisitHeading` | No ESS to complete | Hub opened from the app launcher with no ESS: heading. |
| `PIM_BOHub_NoVisitMessage` | This screen opens from the Start ESS (Back Office) button on an ESS Visit. Open the Visit you are keying and press it there. | Hub opened with no ESS: says where the screen opens from. |
| `PIM_BOHub_None` | None | Empty co-owner list, and empty case notes. |
| `PIM_BOHub_NotSet` | Not set | Stands in for an empty read-only value on the ESS Info card. |
| `PIM_BOHub_OpenVisit` | Open the Visit | Back office ESS hub: button back to the Visit record. |
| `PIM_BOHub_OwnerChangedMany` | {0} lines are not in that rep's travel stock. Set their source to the rep who holds each lot, or remove them, before this ESS can be submitted. | Several lines outside the new source's stock. {0} is the count. |
| `PIM_BOHub_OwnerChangedOne` | 1 line is not in that rep's travel stock. Set its source to the rep who holds that lot, or remove it, before this ESS can be submitted. | One line left outside the new source's stock. Apostrophe single. |
| `PIM_BOHub_OwnerChangedTitle` | Source changed | Toast title after a source change that left lines stranded. |
| `PIM_BOHub_OwnerFailedTitle` | Source not changed | Toast title when changing a line's source fails. |
| `PIM_BOHub_ReasonFailedTitle` | Reason not saved | Toast title when Reason for Charge fails to save. |
| `PIM_BOHub_ReplenishCount` | {0} of {1} | Replenishment badge. {0} is the chosen count, {1} the total. |
| `PIM_BOHub_ReplenishNotNeeded` | Not needed | Replenishment badge when the ESS has no lines to replenish. |
| `PIM_BOHub_ReviewLabel` | Review & Submit | Back office ESS hub: the footer button that flips to review. |
| `PIM_BOHub_SectionInfo` | ESS Info | Back office ESS hub: first accordion section. |
| `PIM_BOHub_SectionProducts` | Add Products | Back office ESS hub: second accordion section. |
| `PIM_BOHub_SectionReplenish` | Choose Replenishments | Back office ESS hub: third accordion section. |
| `PIM_BOHub_Submitted` | This ESS has been submitted. Nothing on it can be changed here. | Back office ESS hub: banner shown once the ESS is submitted. |
| `PIM_BOHub_Title` | Complete ESS | Back office ESS hub: screen title. |
| `PIM_BOHub_TravelStockChip` | travel stock | ESS Info badge: follows the rep name, as "Jo Patel · travel stock". |
| `PIM_BOHub_UnnamedProduct` | Unnamed product | Stands in when a line has no product name at all. |
| `PIM_BOHub_UnrecognisedMessage` | That lot is not in the travel stock of anyone on this ESS. The line is saved and priced, but the ESS cannot be submitted until you set its source to the rep who supplied it. | Toast body for an unrecognised lot. Apostrophe stays single. |
| `PIM_BOHub_UnrecognisedTitle` | Saved, but not in travel stock | Toast title: the lot saved but sits in nobody's travel stock. |
| `PIM_BOProd_Add` | Add | Add Products: the button that keys one line. |
| `PIM_BOProd_AddHint` | Lots are alphanumeric (e.g. F000123456). One unit per row — a sticker that says 3 becomes three rows. | Add Products: hint under the lot box. One unit per row. |
| `PIM_BOProd_Close` | Close | Screen reader name on both sheets' close buttons. |
| `PIM_BOProd_Done` | Done | Bulk bar: the button that leaves select mode. |
| `PIM_BOProd_Empty` | No items yet. Key the first lot from the sticker sheet. | Add Products: shown before the first lot is keyed. |
| `PIM_BOProd_ExclusionMany` | {0} lines have no price yet and aren't in this total | Several unpriced lines missing from the total. {0} is the count. |
| `PIM_BOProd_ExclusionOne` | 1 line has no price yet and isn't in this total | One unpriced line is missing from the total. Apostrophe single. |
| `PIM_BOProd_ExpiresOn` | Expires {0} | Line meta: the expiry. {0} is the formatted date. |
| `PIM_BOProd_FromOwner` | From {0} | Line meta: whose travel stock. {0} is the name or unassigned. |
| `PIM_BOProd_LineCountMany` | {0} lines | Add Products header: several lines. {0} is the count. |
| `PIM_BOProd_LineCountOne` | 1 line | Add Products header: exactly one line on the ESS. |
| `PIM_BOProd_LotLabel` | Lot or serial | Add Products: label on the lot or serial input. |
| `PIM_BOProd_LotPlaceholder` | Key the lot from the sticker | Add Products: placeholder in the lot or serial input. |
| `PIM_BOProd_LotPrefix` | Lot {0} | Line meta: the lot number. {0} is the lot. |
| `PIM_BOProd_MetaSeparator` | · | Joins the lot and expiry on a line. Keep the spaces. |
| `PIM_BOProd_PillDuplicate` | Lot already on this ESS | Grey pill: the same lot is already on another line. |
| `PIM_BOProd_PillExpired` | Expired | Red pill: the lot's expiry date has passed. |
| `PIM_BOProd_PillNotInStock` | Not in TS inventory | Amber pill: the lot is in nobody on this ESS's travel stock. |
| `PIM_BOProd_PriceLater` | Billing will price this line | Shown instead of a figure when the price is hidden or absent. |
| `PIM_BOProd_PrimaryRep` | primary rep | Source sheet: marks the primary Visitor among the owners. |
| `PIM_BOProd_Qty` | Qty | Add Products: label on the read-only quantity box, fixed at 1. |
| `PIM_BOProd_ReasonForCharge` | Reason for charge | Bulk button, sheet heading and its screen reader name. |
| `PIM_BOProd_Remove` | Remove | Bulk button that deletes the selected lines. No confirm dialog. |
| `PIM_BOProd_RunningTotal` | Running total | Add Products: the running total row label. |
| `PIM_BOProd_Select` | Select | Add Products: the button that turns on select mode. |
| `PIM_BOProd_SelectLine` | Select line | Screen reader label on each line's select checkbox. |
| `PIM_BOProd_SelectedMany` | {0} lines selected | Bulk bar subtitle: several lines selected. {0} is the count. |
| `PIM_BOProd_SelectedOne` | 1 line selected | Bulk bar and sheet subtitle: exactly one line selected. |
| `PIM_BOProd_Selecting` | Selecting | Add Products header while select mode is on. |
| `PIM_BOProd_Source` | Source | Bulk button that opens the whose travel stock sheet. |
| `PIM_BOProd_SourceHint` | A line moved to someone who does not stock that lot keeps its place and is flagged Not in travel stock. It can be saved, but the ESS cannot be submitted until every line sits in its owner's stock. | Source sheet footer: a moved line may be flagged. Apostrophe single. |
| `PIM_BOProd_Unassigned` | unassigned | Stands in for a line with no source yet. Reads inside From {0}. |
| `PIM_BOProd_WhoseStock` | Whose travel stock? | Source sheet heading and its screen reader name. |
| `PIM_BORep_AddressHeld` | Address not filed | Warning heading: lines saved, the Address record was refused. |
| `PIM_BORep_AddressType` | Address type | New address form: Ship To Type label. The field is required. |
| `PIM_BORep_BadCountry` | Replenishment addresses can only be in the United States or Canada. | Country matched no picklist entry. {0} is what was typed. |
| `PIM_BORep_BadState` | "{0}" is not a state or province in {1}. | State not in that country. {0} is the state, {1} the country. |
| `PIM_BORep_Cancel` | Cancel | Address picker: closes it without changing anything. |
| `PIM_BORep_Change` | Change | Opens the address picker for one owner. |
| `PIM_BORep_ChooseOne` | Choose one | Placeholder on the address type and shipping method pickers. |
| `PIM_BORep_City` | City | New address form: city label. |
| `PIM_BORep_CountEmpty` | 0 of 0 | The chosen-of-total count before any data has loaded. |
| `PIM_BORep_Country` | Country | New address form: country label. |
| `PIM_BORep_DeliveryAddress` | Delivery address | Per-owner field label above the address in use. |
| `PIM_BORep_FieldError` | {0}: {1} | Field-level failure. {0} is the field label, {1} the message. |
| `PIM_BORep_GenericError` | Something went wrong. Try again. | Last resort when the server sent no sentence at all. |
| `PIM_BORep_ManagerOrdered` | ordered by your manager. | Replaces the stepper on a row the rep cannot change. |
| `PIM_BORep_NoProducts` | No products yet | Empty state heading when the ESS has no lines yet. |
| `PIM_BORep_NoProductsNote` | Add the products that were used before choosing what to restock. | Empty state body: points back to the Add Products section. |
| `PIM_BORep_NothingRestocked` | Nothing will be restocked | Shown when the master toggle is off: nothing is coming back. |
| `PIM_BORep_NothingRestockedNote` | The products that were used are still recorded and still charged. | The load-bearing half: the toggle does not un-bill the hospital. |
| `PIM_BORep_OneFewer` | One fewer | Screen reader name on the stepper's minus button. |
| `PIM_BORep_OneMore` | One more | Screen reader name on the stepper's plus button. |
| `PIM_BORep_OrAddNew` | Or add a new one | Address picker: divider above the new address form. |
| `PIM_BORep_PickerHeading` | Delivery address for {0} | Address picker heading. {0} is the owner name. |
| `PIM_BORep_PicklistNotReady` | The country list has not loaded, so this address cannot be saved yet. Try again in a moment, and tell your admin if it keeps happening. | The country list has not arrived yet. Shown on save. |
| `PIM_BORep_PicklistProblem` | The state and country lists could not be loaded, so an address cannot be saved. Tell your admin if it keeps happening. | The state and country lists failed to load. Shown on the form. |
| `PIM_BORep_PostalCode` | Zip/Postal code | New address form: postal code label. |
| `PIM_BORep_Province` | State/Province | New address form: state or province label. |
| `PIM_BORep_ReplenishEverything` | Replenish everything | Master toggle. Products, not items - the rows are products. |
| `PIM_BORep_RowMeta` | Lot {0} · {1} used | Row subtitle. {0} is the lot number, {1} the quantity used. |
| `PIM_BORep_SaveAddress` | Save address | Address picker: files the new Address and points the lines at it. |
| `PIM_BORep_SaveFailed` | That change was not saved | Replenishments: heading on the error alert. |
| `PIM_BORep_SavedAddresses` | Saved addresses | Address picker: label on the saved address radio group. |
| `PIM_BORep_Saving` | Saving | Screen reader text on the spinner during a write. |
| `PIM_BORep_ShippingMethod` | Shipping method | Per-owner service level picker label. |
| `PIM_BORep_Street` | Street | New address form: street line label. |
| `PIM_BORep_UseThisAddress` | Use this address | Address picker: applies the chosen saved address. |
| `PIM_BORev_AlreadySubmitted` | This ESS has been submitted. | Confirmation notice, bold half. Keep the trailing space. |
| `PIM_BORev_ApprovalMany` | {0} items are waiting for sales leadership to approve the replacement. They will be restocked once approved. | Several lines awaiting approval. {0} is the count. |
| `PIM_BORev_ApprovalOne` | 1 item is waiting for sales leadership to approve the replacement. It will be restocked once approved. | One line waiting on an Area Director before restocking. |
| `PIM_BORev_BackToHub` | Back to hub | Review screen: the control back to the hub. |
| `PIM_BORev_CoOwners` | Co-owners | Summary card: row label for the co-owner list. |
| `PIM_BORev_DoNotResubmit` | Do not submit it again. | Confirmation notice, plain half. Follows the bold sentence. |
| `PIM_BORev_Done` | Done | Confirmation screen: leaves the ESS. The hub performs the close. |
| `PIM_BORev_EditProducts` | Edit products | Beside the line list: returns to Add Products on the hub. |
| `PIM_BORev_EssNumber` | ESS number {0} | Confirmation screen. {0} is the ESS number. |
| `PIM_BORev_GenericError` | Something went wrong. Try again. | Last resort when the server sent no sentence at all. |
| `PIM_BORev_Heading` | Review & Submit | Review screen heading. Matches the hub's footer button. |
| `PIM_BORev_HeldMany` | {0} items are waiting on a new delivery address being checked. They will be restocked once it is. | Several lines held on a new address. {0} is the count. |
| `PIM_BORev_HeldOne` | 1 item is waiting on a new delivery address being checked. It will be restocked once it is. | One line held while a new delivery address is vetted. |
| `PIM_BORev_Lines` | Lines | Review screen: heading on the product line card. |
| `PIM_BORev_None` | None | Summary card: stands in when the ESS has no co-owners. |
| `PIM_BORev_NotRequested` | Not requested | Heading above the lines nothing was raised for. |
| `PIM_BORev_ReplenishManyMany` | {0} replenishment orders raised, covering {1} items. | Several orders, several items. {0} orders, {1} items. |
| `PIM_BORev_ReplenishManyOne` | {0} replenishment orders raised, covering 1 item. | Several orders covering one item. {0} is the order count. |
| `PIM_BORev_ReplenishNone` | No replenishment orders were raised for this ESS. | Every line was skipped, so no replenishment order exists. |
| `PIM_BORev_ReplenishOneMany` | 1 replenishment order raised, covering {0} items. | One order covering several items. {0} is the item count. |
| `PIM_BORev_ReplenishOneOne` | 1 replenishment order raised, covering 1 item. | One replenishment order covering one item. |
| `PIM_BORev_ReviewCarefully` | Review carefully. You cannot make any changes after submission. | Under the submit button when nothing is blocking it. |
| `PIM_BORev_ShowAll` | Show all {0} lines | Expands the line list. {0} is the total line count. |
| `PIM_BORev_ShowFewer` | Show fewer lines | Collapses the line list back to the first four rows. |
| `PIM_BORev_SubmitEss` | Submit ESS | The primary action. The server re-checks the gate regardless. |
| `PIM_BORev_SubmitFailed` | This ESS could not be submitted | Review and Submit: heading on the error alert. |
| `PIM_BORev_Submitted` | Submitted | Confirmation screen heading, under the tick. |
| `PIM_BORev_Submitting` | Submitting | Screen reader text on the spinner during submit. |
| `PIM_BORev_Summary` | Summary | Review screen: heading on the first card. |
| `PIM_BORev_TotalToInvoice` | Total to be invoiced | Label above the figure at the foot of the line card. |
| `PIM_BORev_TravelStock` | Travel Stock | Summary card: row label for the primary rep's travel stock. |
| `PIM_BORev_WhatHappensNow` | What happens now | Confirmation screen: heading on the replenishment outcome card. |
| `PIM_BackOffice_NotificationType` | PIM_BackOffice_Notifications | DeveloperName of the PIM_BackOffice_Notifications CustomNotificationType |
| `PIM_CatalogPickerOffline_Hint_FoundOnDevice` | Found in the stock on this device. Check it against the box before you add it. | Catalog picker (offline) - lot found in device stock |
| `PIM_CatalogPickerOffline_Hint_ProductSearch` | Start typing a code or a name from the catalogue on this device. | Catalog picker (offline) - product search hint |
| `PIM_CatalogPickerOffline_Warn_LotNotOnDevice` | This lot cannot be found in any owners' inventory. Tell us which product this is to continue adding. | Catalog picker (offline) - product step, lot not in device stock |
| `PIM_ESSCreate_Button_CreateEss` | Create ESS | Main button |
| `PIM_ESSCreate_Button_OpenEss` | Open the ESS | Saved screen: open the ESS |
| `PIM_ESSCreate_Button_Retry` | Try again | Retry button |
| `PIM_ESSCreate_CoOwners_AddRep` | Add a rep | Co-owners: add a rep button |
| `PIM_ESSCreate_CoOwners_AddTitle` | Add a co-owner | Co-owner panel title |
| `PIM_ESSCreate_CoOwners_CountMany` | {0} co-owners | Saved screen co-owner count. {0} = count |
| `PIM_ESSCreate_CoOwners_CountOne` | 1 co-owner | Saved screen co-owner count, one |
| `PIM_ESSCreate_CoOwners_DuplicateBody` | Each co-owner can only be added once. | Same co-owner twice (message) |
| `PIM_ESSCreate_CoOwners_DuplicateTitle` | Duplicate co-owner | Same co-owner twice (alert title) |
| `PIM_ESSCreate_CoOwners_FooterNote` | Reps available to select include only others in your account team. | Co-owner panel footer |
| `PIM_ESSCreate_CoOwners_HelperPrefix` | Add up to | Co-owners helper: text before the number |
| `PIM_ESSCreate_CoOwners_HelperSuffix` | other reps that also supplied inventory for this procedure. | Co-owners helper: text after the number |
| `PIM_ESSCreate_CoOwners_Label` | Co-owners | Co-owners section label |
| `PIM_ESSCreate_CoOwners_NoMatchPrefix` | No reps match | Co-owner search, no match: text before the term |
| `PIM_ESSCreate_CoOwners_NoMatchSuffix` | . | Co-owner search, no match: text after the term |
| `PIM_ESSCreate_CoOwners_NoneLead` | No co-owners on this ESS. | Saved screen: no co-owners (first part) |
| `PIM_ESSCreate_CoOwners_NoneTail` | You must be online to add a co-owner. | Saved screen: no co-owners (second part) |
| `PIM_ESSCreate_CoOwners_PoolEmpty` | No other reps on this account's team. | Co-owner panel: nobody else on the team |
| `PIM_ESSCreate_CoOwners_PrimaryPicked` | The primary owner does not need to be added as a co-owner. | Primary owner picked as co-owner |
| `PIM_ESSCreate_CoOwners_Remove` | Remove co-owner | Remove a co-owner pill |
| `PIM_ESSCreate_CoOwners_RepLabel` | Rep | Co-owner panel: search field label |
| `PIM_ESSCreate_CoOwners_SearchPlaceholder` | Search reps | Co-owner panel: search placeholder (not shown today) |
| `PIM_ESSCreate_CoOwners_SetLead` | Co-owners are set. | Saved screen: co-owners set (first part) |
| `PIM_ESSCreate_CoOwners_SetTail` | You must be online to add additional co-owners. | Saved screen: co-owners set (second part) |
| `PIM_ESSCreate_CoOwners_SyncNote` | You must be online to add a co-owner. | Note above the co-owner rows |
| `PIM_ESSCreate_CoOwners_UnavailableBody` | The account team could not be loaded, so co-owners cannot be added. | Co-owners could not load (message) |
| `PIM_ESSCreate_CoOwners_UnavailableTitle` | Co-owners unavailable | Co-owners could not load (title) |
| `PIM_ESSCreate_Date_Future` | The procedure date cannot be in the future. | Future date picked (message and field error) |
| `PIM_ESSCreate_Date_Hint` | Defaults to today. Please select the date the case occurred. | Procedure date hint |
| `PIM_ESSCreate_Date_Missing` | Enter the date the procedure took place. | Procedure date is empty |
| `PIM_ESSCreate_Date_NotAllowedTitle` | Date not allowed | Future date picked (alert title) |
| `PIM_ESSCreate_Draft_Discard` | Start fresh | Draft: discard the restored form and start over |
| `PIM_ESSCreate_Draft_Restored` | Restored your unsaved form. | Draft: notice shown when the form was filled from a saved draft |
| `PIM_ESSCreate_Field_Hospital` | Hospital | Hospital field label |
| `PIM_ESSCreate_Field_HospitalPlaceholder` | Search hospitals | Hospital search placeholder |
| `PIM_ESSCreate_Field_Notes` | Notes | Notes field label |
| `PIM_ESSCreate_Field_NotesPlaceholder` | Add any internal notes about this case here | Notes placeholder |
| `PIM_ESSCreate_Field_ProcedureDate` | Procedure Date | Procedure date field label (also named in the missing-fields list) |
| `PIM_ESSCreate_Field_Required` | required | Required marker tooltip |
| `PIM_ESSCreate_Header_Title` | New ESS | Screen title |
| `PIM_ESSCreate_Hospital_AddButton` | Add hospital | Old hospital form: add button |
| `PIM_ESSCreate_Hospital_AddFailedTitle` | Could not add the hospital | Hospital could not be added (alert title) |
| `PIM_ESSCreate_Hospital_AddNew` | Add a new hospital | Hospital search: add a new hospital (button and sheet title) |
| `PIM_ESSCreate_Hospital_AddedTitle` | Hospital added | Hospital added (alert title) |
| `PIM_ESSCreate_Hospital_ChooseHint` | Choose a hospital to continue. | Hint until a hospital is chosen |
| `PIM_ESSCreate_Hospital_ClearSelection` | Clear selection | Clear the hospital field |
| `PIM_ESSCreate_Hospital_FooterNote` | Results shown include only hospitals aligned to your account team. | Hospital results footer |
| `PIM_ESSCreate_Hospital_Missing` | Search for the hospital and pick it from the list. | Hospital field: nothing picked |
| `PIM_ESSCreate_Hospital_Name` | Hospital name | New hospital sheet: name field |
| `PIM_ESSCreate_Hospital_NameMissing` | Enter the hospital's name. | New hospital sheet: name is empty |
| `PIM_ESSCreate_Hospital_NoMatchPrefix` | No hospital matches | Hospital search, no match: text before the search term |
| `PIM_ESSCreate_Hospital_NoMatchSuffix` | on the account teams you're aligned to. | Hospital search, no match: text after the search term |
| `PIM_ESSCreate_Hospital_NotAligned` | You aren't aligned to any hospitals yet. Contact Field Support to be assigned to the hospitals you cover. | Hospital search: the rep has no hospitals |
| `PIM_ESSCreate_Missing_Body` | Enter {0}. | Create ESS: required details missing. {0} = the missing field names |
| `PIM_ESSCreate_Missing_Title` | Missing details | Create ESS: required details missing (alert title) |
| `PIM_ESSCreate_Panel_Close` | Close | Close a panel |
| `PIM_ESSCreate_Save_FailedTitle` | Visit could not be created | Create ESS: the Visit could not be created (alert title) |
| `PIM_ESSCreate_Saved_Heading` | ESS draft created | Saved screen heading |
| `PIM_ESSCreate_Status_Checking` | Checking connection | Spinner: checking the connection |
| `PIM_ESSCreate_Status_Creating` | Creating Visit | Spinner: creating the Visit |
| `PIM_ESSCreate_Status_CreationUnavailable` | Visit creation unavailable | Blocked screen heading |
| `PIM_ESSCreate_Status_Searching` | Searching | Spinner: searching hospitals |
| `PIM_ESSCreate_Status_Unavailable` | Unavailable | Warning icon name |
| `PIM_ESSCreate_Sync_Body` | Only needed if you’ll finish this ESS in the offline app. | Sync note message |
| `PIM_ESSCreate_Sync_Heading` | Allow data to sync before going offline. | Sync note heading |
| `PIM_ESSCreate_Unreachable_Body` | Creating an ESS needs a live connection to Salesforce. Nothing has been created. Try again. | No connection message |
| `PIM_ESSCreate_Unreachable_Heading` | We could not reach Salesforce | No connection heading |
| `PIM_ESSSubmit_Notification_Msg` | An ESS record has been submitted and is ready for review. | Body for the ESS Submit back-office push notification |
| `PIM_ESSSubmit_Notification_Title` | ESS Submitted | Title for the ESS Submit back-office push notification |
| `PIM_ESS_Address_City` | City | Address form field label |
| `PIM_ESS_Address_Country` | Country | Address form field label |
| `PIM_ESS_Address_PostalCode` | Postal code | Address form field label |
| `PIM_ESS_Address_StateProvince` | State/Province | Address form field label |
| `PIM_ESS_Address_Street` | Street | Address form field label |
| `PIM_ESS_Error_AccountInvalid` | The selected account is not valid. | Create ESS save error: bad account Id |
| `PIM_ESS_Error_AccountNotAccount` | A Visit account must be an Account record. | Create ESS save error: Id is not an Account |
| `PIM_ESS_Error_AccountNotFieldInventory` | That account is not set up for field inventory, so a Visit cannot be created for it. Ask your administrator to check the account. | Create ESS save error: account not set up for field inventory |
| `PIM_ESS_Error_AccountsLoadFailed` | Your accounts could not be loaded. Try again while connected. | Create ESS: the rep's accounts could not be loaded |
| `PIM_ESS_Error_AlreadyCoOwner` | That rep is already a co-owner on this ESS. | Co-owner error: rep already a co-owner |
| `PIM_ESS_Error_CoOwnerNoTravelStock` | Co-owner cannot be added because no active travel-stock location exists for them. Contact Field Support to have one set up. | ESS co-owner picker: the rep has no active travel-stock location |
| `PIM_ESS_Error_CoOwnerNoTravelStockNamed` | {0} has no active travel-stock location. Contact Field Support to have one set up. | Create ESS save error. {0} = rep names |
| `PIM_ESS_Error_CoOwnerNotOnEss` | That co-owner is not on this ESS. | Co-owner error: not on this ESS |
| `PIM_ESS_Error_CoOwnerNotOnTeam` | {0} is not on this hospital's account team. | Create ESS save error. {0} = rep names |
| `PIM_ESS_Error_CoOwnerNotUser` | A co-owner must be a user. | Co-owner error: Id is not a User |
| `PIM_ESS_Error_CoOwnerRequired` | A co-owner is required. | Co-owner error: none given |
| `PIM_ESS_Error_DateInvalid` | The selected date is not valid. | Create ESS save error: bad date |
| `PIM_ESS_Error_EssCoOwnerLimit` | An ESS can have at most {0} co-owners. | ESS Info: too many co-owners. {0} = the limit |
| `PIM_ESS_Error_EssNotFound` | That ESS could not be found. | ESS not found |
| `PIM_ESS_Error_EssRequired` | An ESS is required. | No ESS given |
| `PIM_ESS_Error_EssSubmitted` | This ESS has been submitted and can no longer be edited. | ESS already submitted |
| `PIM_ESS_Error_HospitalRequired` | Hospital is required. | Create ESS save error: no hospital |
| `PIM_ESS_Error_HospitalSearchFailed` | Hospitals could not be searched. Try again while connected. | Create ESS: hospital search failed |
| `PIM_ESS_Error_LocationInvalid` | The selected location is not valid. | Create ESS save error: bad location Id |
| `PIM_ESS_Error_LocationNotLocation` | A Visit location must be a Location record. | Create ESS save error: Id is not a Location |
| `PIM_ESS_Error_MultipleTravelStock` | More than one travel-stock location is set up for you, so an ESS cannot be created. Contact your System Admin or CFSO. | Create ESS: the rep has more than one travel-stock location |
| `PIM_ESS_Error_NoAddCoOwnerAccess` | You do not have permission to add co-owners. | Co-owner error: no permission to add |
| `PIM_ESS_Error_NoCreateVisitAccess` | You do not have permission to create Visits. | Create ESS save error: no create access on Visit |
| `PIM_ESS_Error_NoRemoveCoOwnerAccess` | You do not have permission to remove co-owners. | Co-owner error: no permission to remove |
| `PIM_ESS_Error_NoTravelStockForYou` | No travel-stock location is set up for you, so an ESS cannot be created. Contact your System Admin or CFSO. | Create ESS: the rep has no travel-stock location |
| `PIM_ESS_Error_NotOnAccountTeam` | You can only create a Visit for an account you are on the team of. | Create ESS save error: rep not on the account team |
| `PIM_ESS_Error_PrimaryAlreadyOnEss` | The primary owner is already on this ESS and cannot be added again. | Co-owner error: the primary owner was picked |
| `PIM_ESS_Error_ProcedureDateRequired` | Procedure date is required. | Create ESS save error: no procedure date |
| `PIM_ESS_Error_RepNotFound` | That rep could not be found. | Rep not found |
| `PIM_ESS_Error_RepRequired` | A rep is required. | No rep given |
| `PIM_ESS_Error_TooLong` | This is too long. Only {0} characters are allowed. | ESS fields: text over the field's limit. {0} = the limit |
| `PIM_ESS_Error_UserInvalid` | "{0}" is not a valid user. | Co-owner error: bad user Id. {0} = the value sent |
| `PIM_ESS_Error_UserNotActive` | That user is not active. | Co-owner error: user inactive |
| `PIM_ESS_Error_UsersNotActive` | One or more selected people are not active users. Remove them and try again. | Co-owner error: some picked users are inactive |
| `PIM_ESS_Error_VisitCoOwnerLimit` | A visit supports at most {0} co-owners. | Create ESS: too many co-owners. {0} = the limit |
| `PIM_ESS_Error_VisitTypeMissing` | {0} is not available in Work Type. Contact your System Admin or CFSO. | Create ESS: the ESS work type is missing. {0} = work type name |
| `PIM_ESS_New_Hospital_Account` | New Hospital ESS Submissions | PIM ESS New Hospital Account |
| `PIM_ESS_Report_Footer` | This document contains company and customer confidential information and should not be reproduced or disclosed without written approval of Penumbra, Inc. Pricing shown here is for reference for quoting purposes only and may be subject to change. | PIM_ESS_Report_Footer |
| `PIM_ESS_Split_Profiles` | System Administrator, PEN Sales FIM | Back Office Profiles |
| `PIM_ESS_Title_CannotAddCoOwner` | Cannot add {0} | ESS co-owner picker alert title. {0} = the rep's name |
| `PIM_ESS_Title_NotesTooLong` | Notes too long | Create ESS alert title when the case notes are over the limit |
| `PIM_EssHub_Action_Open` | Open {0} | ESS Hub - Open button on a task row or problem box; {0} = screen |
| `PIM_EssHub_Blocker_AddAddress` | Add a delivery address to continue | ESS Hub - submit blocker, delivery address missing |
| `PIM_EssHub_Blocker_AddProduct` | Add at least one product to continue | ESS Hub - submit blocker, no products yet |
| `PIM_EssHub_Blocker_CompleteDetails` | Complete {0} to continue | ESS Hub - submit blocker, missing details; {0} = count + noun |
| `PIM_EssHub_Button_BackToVisit` | Back to visit | ESS Hub (online) - Back to visit button in header |
| `PIM_EssHub_Button_FinishEss` | Finish ESS | ESS Hub (offline) - Finish button |
| `PIM_EssHub_Button_ReviewSubmit` | Review & Submit | ESS Hub (online) - Finish button |
| `PIM_EssHub_Button_ScanFirstItem` | Scan first item | ESS Hub row - scan button on an empty Add Products row |
| `PIM_EssHub_Hint_SignNextScreen` | You can sign on the next screen. | ESS Hub (online) - caption under Finish when ready |
| `PIM_EssHub_Hint_UploadsWhenConnected` | Uploads on its own once you have a connection. | ESS Hub (offline) - caption under Finish when ready |
| `PIM_EssHub_Note_StartedOfflineDetail` | Finish and submit it there. Changes made here won't reach the drafts on your device. | ESS Hub (online) - locked banner detail, ESS started offline |
| `PIM_EssHub_Note_StartedOnlineDetail` | Finish and submit it there. Changes made here won't reach the online record. | ESS Hub (offline) - locked banner detail, ESS started online |
| `PIM_EssHub_Noun_Address` | address | ESS Hub - noun counted in address status/summary (code adds es) |
| `PIM_EssHub_Noun_Detail` | detail | ESS Hub - noun counted in ESS Info status (code adds s) |
| `PIM_EssHub_Noun_LineItem` | line item | ESS Hub - noun counted in not-in-stock warning box (code adds s) |
| `PIM_EssHub_Noun_MissingDetail` | missing detail | ESS Hub - noun counted in the submit blocker (code adds s) |
| `PIM_EssHub_Noun_Problem` | problem | ESS Hub - noun counted in the readiness line (code adds s) |
| `PIM_EssHub_Preview_AddressNeeded` | Delivery address still needed | ESS Hub - replenishment row preview, no named destination |
| `PIM_EssHub_Preview_NoCoOwners` | No co-owners | ESS Hub - ESS Info row preview, no co-owners |
| `PIM_EssHub_Preview_NothingFlagged` | Nothing flagged for replenishment | ESS Hub - replenishment row preview, nothing flagged |
| `PIM_EssHub_Preview_NothingToRestock` | Nothing to restock until products are added | ESS Hub - replenishment row preview, no products yet |
| `PIM_EssHub_Preview_OwnerNotSet` | Owner not set | ESS Hub - ESS Info row preview, no owner name |
| `PIM_EssHub_Preview_ScanEachUnit` | Scan each unit as its pack is opened. One unit, one line. | ESS Hub - Add Products row preview, empty ESS |
| `PIM_EssHub_Preview_ShipsTo` | Ships to {0} | ESS Hub - replenishment row preview; {0} = address |
| `PIM_EssHub_Preview_TravelStock` | travel stock | ESS Hub - ESS Info row preview, middle fragment |
| `PIM_EssHub_Problem_CanCarryDemoPhoto` | that can carry a DEMO photo | ESS Hub - warning box suffix, demo lines with no photo |
| `PIM_EssHub_Problem_LogInAssurX` | to log in AssurX | ESS Hub - warning box suffix, complaint lines |
| `PIM_EssHub_Problem_NeedingAttention` | needing attention | ESS Hub - warning box suffix, fallback for any other warning |
| `PIM_EssHub_Problem_NoAddressMany` | {0} owners have no delivery address | ESS Hub - problem box title, several owners; {0} = count |
| `PIM_EssHub_Problem_NoAddressOne` | No delivery address | ESS Hub - problem box title, one owner has no delivery address |
| `PIM_EssHub_Problem_NotIdentified` | not identified | ESS Hub - warning box suffix, unknown barcode lines |
| `PIM_EssHub_Problem_NotInTsLocation` | not in TS Inventory | ESS Hub - warning box suffix, not-in-stock lines |
| `PIM_EssHub_Problem_NowhereToShipMany` | {0} have nowhere for a replenishment to ship | ESS Hub - problem box detail, several owners; {0} = names |
| `PIM_EssHub_Problem_NowhereToShipOne` | {0} has nowhere for a replenishment to ship | ESS Hub - problem box detail, one owner; {0} = owner name |
| `PIM_EssHub_Problem_OverInventory` | over what your inventory shows | ESS Hub - warning box suffix, over-use lines |
| `PIM_EssHub_Problem_PastExpiry` | past the expiry date | ESS Hub - warning box suffix, expired lines |
| `PIM_EssHub_Problem_WaitingOnDirector` | waiting on an Area Director | ESS Hub - warning box suffix, lines pending approval |
| `PIM_EssHub_Readiness_NothingScanned` | Nothing scanned yet | ESS Hub - readiness line, no lines yet |
| `PIM_EssHub_Readiness_ReadyToFinish` | Ready to finish | ESS Hub (offline) - readiness line, ready |
| `PIM_EssHub_Readiness_ReadyToSubmit` | Ready to submit | ESS Hub (online) - readiness line, ready |
| `PIM_EssHub_Readiness_ToFix` | {0} to fix | ESS Hub - readiness line, blockers; {0} = count + noun |
| `PIM_EssHub_Row_Info` | ESS Info | ESS Hub - ESS Info task row name |
| `PIM_EssHub_Row_MoreCount` | +{0} more | ESS Hub - tail after the names/codes shown; {0} = count hidden |
| `PIM_EssHub_Row_Products` | Add Products | ESS Hub - Add Products task row name |
| `PIM_EssHub_Row_Replenishments` | Choose Replenishments | ESS Hub - Choose Replenishments task row name |
| `PIM_EssHub_Row_ReviewSubmit` | Review & Submit | ESS Hub - Review & Submit screen name (Open {0} on refresh problems) |
| `PIM_EssHub_Status_Complete` | Complete | ESS Hub - ESS Info row status, nothing missing |
| `PIM_EssHub_Status_FlaggedCount` | {0} of {1} flagged | ESS Hub - replenishment row status; {0} flagged, {1} lines |
| `PIM_EssHub_Status_Missing` | {0} missing | ESS Hub - status/summary/problem suffix; {0} = count + noun |
| `PIM_EssHub_Status_NeedsAttentionMany` | {0} need attention | ESS Hub - Add Products row status, flagged lines; {0} = count |
| `PIM_EssHub_Status_NeedsAttentionOne` | {0} needs attention | ESS Hub - Add Products row status, one flagged line; {0} = 1 |
| `PIM_EssHub_Status_NoItemsYet` | No items yet | ESS Hub - Add Products row status, no lines |
| `PIM_EssHub_Status_NotNeeded` | Not needed | ESS Hub - replenishment row status and summary, nothing to ship |
| `PIM_EssHub_Status_OfflineMode` | Working in Offline mode | ESS offline bar - persistent offline mode indicator |
| `PIM_EssHub_Summary_NotPriced` | {0} not priced | ESS Hub - summary value note; {0} = count + noun |
| `PIM_EssHub_Summary_NotSet` | Not set | ESS Hub - summary fallback for rep or ship-to |
| `PIM_EssHub_Title_StartedOffline` | This ESS was started in the offline app | ESS Hub (online) - locked banner title, ESS started offline |
| `PIM_EssHub_Title_StartedOnline` | This ESS was started online | ESS Hub (offline) - locked banner title, ESS started online |
| `PIM_EssHub_Warn_RefreshFailedDetail` | Your changes are saved. What you see may be out of date until your next change. | ESS Hub (online) - problem box detail when a data refresh fails |
| `PIM_EssHub_Warn_RefreshFailedTitle` | Some changes could not be reloaded | ESS Hub (online) - problem box title when a data refresh fails |
| `PIM_EssPricing_Error_RecordTypeMissing` | Product2 record type {0} is not present in this org. | ESS pricing (Apex) - Product2 record type missing; {0} = developer name |
| `PIM_EssPricing_Note_DrawnFrom` | drawn from {0} travel stocks | ESS Review total note - sources; {0} = number word |
| `PIM_EssPricing_Note_ExcludedBoth` | {0} aren't in this total: {1}, {2} | ESS Add Products total note; {0} lines, {1} no price, {2} no charge |
| `PIM_EssPricing_Note_HasNoPriceMany` | {0} have no price | ESS Add Products total note fragment; {0} = count |
| `PIM_EssPricing_Note_HasNoPriceOne` | {0} has no price | ESS Add Products total note fragment; {0} = 1 |
| `PIM_EssPricing_Note_HiddenMany` | The {0} {1} lines aren't in this total. | ESS Review total note - price-hidden lines; {0} count, {1} Price Hidden |
| `PIM_EssPricing_Note_HiddenOne` | The {0} line isn't in this total. | ESS Review total note - one price-hidden line; {0} = Price Hidden |
| `PIM_EssPricing_Note_IsNoChargeMany` | {0} are no charge | ESS Add Products total note fragment; {0} = count |
| `PIM_EssPricing_Note_IsNoChargeOne` | {0} is no charge | ESS Add Products total note fragment; {0} = 1 |
| `PIM_EssPricing_Note_NoChargeMany` | {0} lines are no charge and aren't in this total | ESS Add Products total note - no-charge lines; {0} = count |
| `PIM_EssPricing_Note_NoChargeOne` | 1 line is no charge and is not in this total | ESS Add Products total note - one no-charge line |
| `PIM_EssPricing_Note_NoChargingLines` | No charging lines | ESS Review total note - no charging lines |
| `PIM_EssPricing_Note_NoPriceMany` | {0} lines have no price yet and aren't in this total | ESS Add Products total note - lines without a price; {0} = count |
| `PIM_EssPricing_Note_NoPriceOne` | 1 line has no price yet and is not in this total | ESS Add Products total note - one line without a price |
| `PIM_EssPricing_Note_NumberWords` | zero,one,two,three,four,five,six,seven,eight,nine | ESS Review total note - words for 0 to 9, comma-separated, in order |
| `PIM_EssPricing_Note_WaitingMany` | The {0} waiting lines aren't in this total, and aren't charged unless approved. | ESS Review total note - lines waiting on approval; {0} = count |
| `PIM_EssPricing_Note_WaitingOne` | The waiting line isn't in this total, and isn't charged unless approved. | ESS Review total note - one line waiting on approval |
| `PIM_EssPricing_Noun_ChargingLine` | charging line | ESS Review total note - noun charging line (code adds s) |
| `PIM_EssPricing_Status_BillingWillPrice` | Billing will price this line | ESS price cell - no usable price, billing prices it later |
| `PIM_EssPricing_Status_NoCharge` | No charge | ESS price cell - line does not charge |
| `PIM_EssPricing_Status_PriceHidden` | Price Pending | ESS price cell - price hidden by the pricing team |
| `PIM_EssPricing_Status_PriceOnceIdentified` | Price once identified | ESS price cell - unknown barcode, no product to price yet |
| `PIM_EssReviewSubmitOffline_FinishConfirmMessage` | Are you sure you want to finish this ESS? | Review & Submit (offline) - Finish ESS confirm dialog message |
| `PIM_EssReviewSubmitOffline_FinishConfirmTitle` | Finish Confirmation | Review & Submit (offline) - Finish ESS confirm dialog title |
| `PIM_EssReviewSubmitOffline_PhotoTooltip` | Image files only (JPG, PNG). Up to {0} per ESS. | Review & Submit (offline) - photo-attachment tooltip, {0} = ESS photo cap |
| `PIM_EssReviewSubmitOnline_PhotoTooltip` | Image files only (JPG, PNG). Up to {0} per ESS. | Review & Submit (online) - photo-attachment tooltip, {0} = ESS photo cap |
| `PIM_EssReviewSubmitOnline_SubmitConfirmMessage` | Are you sure you want to submit this ESS? | Review & Submit (online) - Submit ESS confirm dialog message |
| `PIM_EssReviewSubmitOnline_SubmitConfirmTitle` | Submit Confirmation | Review & Submit (online) - Submit ESS confirm dialog title |
| `PIM_EssReviewSubmit_AttachmentFallbackName` | Attachment | Review & Submit - fallback display name for a prior attachment with no title |
| `PIM_EssReviewSubmit_FileTooltip` | ZIP, Word, Excel, PowerPoint, and PDF files accepted. | Review & Submit - file-attachment info tooltip |
| `PIM_EssReviewSubmit_NoCoOwnersFallback` | None | Review & Submit - co-owners display fallback when there are none |
| `PIM_EssReviewSubmit_PhotoAlt` | Photo on this ESS | Review & Submit - alt text for a prior photo thumbnail |
| `PIM_EssReviewSubmit_RemoveAttachmentLabel` | Remove {0} | Review & Submit - remove-attachment button label, {0} is the attachment name |
| `PIM_EssReviewSubmit_SignatureSavedText` | Signature saved | Review & Submit - confirmation line shown once a signature is saved |
| `PIM_EssScan_Alt_DiscardScan` | Discard this scan | Unknown barcode card - discard icon alt text and tooltip |
| `PIM_EssScan_Alt_FlashOff` | Flash off | Scan capture - torch button alt text when off |
| `PIM_EssScan_Alt_FlashOn` | Flash on | Scan capture - torch button alt text when on |
| `PIM_EssScan_Alt_PhoneCamera` | Phone camera | Scan capture - camera toggle alt text and tooltip |
| `PIM_EssScan_Button_DiscardDuplicate` | Discard | Duplicate lot card - Discard button |
| `PIM_EssScan_Button_KeepDuplicate` | Keep | Duplicate lot card - Keep button |
| `PIM_EssScan_Button_KeepItem` | Keep this item | Unknown barcode card - Keep this item button |
| `PIM_EssScan_Button_Scan` | Scan | Scan capture - Scan button |
| `PIM_EssScan_Error_ScanStopped` | Scanning stopped. Try again, or add by manual lot key. | Scan capture - camera scanning stopped warning |
| `PIM_EssScan_Field_Barcode` | Barcode | Unknown barcode card - Barcode field caption |
| `PIM_EssScan_Field_Catalog` | Catalog | Duplicate lot card - Catalog field caption |
| `PIM_EssScan_Field_LotOrSerial` | Lot / Serial | Duplicate lot card - Lot / Serial field caption |
| `PIM_EssScan_Field_ReadyForScanner` | Ready for the scanner | Scan capture - handheld scanner field label |
| `PIM_EssScan_Hint_ScanInstruction` | Scan each unit you used. One scan records one unit. | Scan capture - native camera scanner instruction |
| `PIM_EssScan_Note_CameraUnavailable` | Camera scanning only works on the phone. Use a handheld scanner, or add by manual lot key. | Scan capture - camera not available on this device |
| `PIM_EssScan_Status_DeviceCamera` | Camera | Scan capture - live device name, camera mode |
| `PIM_EssScan_Status_DeviceHandheld` | Handheld scanner | Scan capture - live device name and handheld toggle alt text |
| `PIM_EssScan_Status_Recorded` | Recorded | Scan capture - native camera scanner success text |
| `PIM_EssShared_Alt_ActionsFor` | Actions for {0} | ESS line card - actions menu label; {0} = product |
| `PIM_EssShared_Alt_CloseSheet` | Close | Bottom sheet - close icon alt text and tooltip |
| `PIM_EssShared_Alt_CurrentSelection` | Current selection | Bottom sheet - selected row tick alt text |
| `PIM_EssShared_Alt_EnteredManually` | Entered manually | Line card - manual entry icon alt text |
| `PIM_EssShared_Alt_PhotoOf` | Photo {0} of {1} | ESS line card - photo alt text; {0} = number, {1} = product |
| `PIM_EssShared_Alt_RemovePhotoOf` | Remove photo {0} of {1} | ESS line card - remove photo label; {0} = number, {1} = product |
| `PIM_EssShared_Alt_Select` | Select {0} | ESS line card - select checkbox label; {0} = product |
| `PIM_EssShared_Badge_ApprovalPending` | Approval Pending | ESS badge - replenishment waiting on approval |
| `PIM_EssShared_Badge_AssurXNeeded` | AssurX Needed | ESS badge - complaint to log in AssurX |
| `PIM_EssShared_Badge_AttachDemoPhoto` | Attach DEMO Photo | ESS badge - demo line with no photo yet |
| `PIM_EssShared_Badge_Critical` | Critical | ESS badge - lot within the critical expiry window |
| `PIM_EssShared_Badge_Expired` | Expired | ESS badge - lot expired |
| `PIM_EssShared_Badge_ExpiringSoon` | Expiring soon | ESS badge - lot expiring soon |
| `PIM_EssShared_Badge_InDate` | In date | ESS badge - lot in date |
| `PIM_EssShared_Badge_NeedsAttention` | Needs attention | State badge - fallback text for an unmapped state |
| `PIM_EssShared_Badge_NotInTsInventory` | Not in TS Inventory | ESS badge - more units recorded than inventory |
| `PIM_EssShared_Badge_NotInTsLocation` | Not in TS Inventory | ESS badge - product or lot not in the travel stock |
| `PIM_EssShared_Badge_PendingValidation` | Pending validation | ESS badge - address pending validation |
| `PIM_EssShared_Badge_PhotoAttached` | Photo attached | ESS badge - demo line photo attached |
| `PIM_EssShared_Badge_Unknown` | Unknown | ESS badge - unknown barcode |
| `PIM_EssShared_Button_AddPhoto` | Add a photo | Line card - Add a photo button |
| `PIM_EssShared_Error_PhotoNotImage` | That is not an image. Pick a photo. | Line card - picked file is not an image |
| `PIM_EssShared_Line_Expires` | Expires | ESS line - word before the expiry date (space kept in code) |
| `PIM_EssShared_Line_From` | From {0} | ESS line - travel stock owner caption; {0} = owner name |
| `PIM_EssShared_Line_Lot` | Lot {0} | ESS line - lot caption; {0} = lot number |
| `PIM_EssShared_Line_Scanned` | Scanned | ESS line card - word above the raw barcode of an unknown scan |
| `PIM_EssShared_Line_ScannedValue` | Scanned {0} | ESS line - unknown scan caption; {0} = raw barcode |
| `PIM_EssShared_Line_Serial` | Serial {0} | ESS line - serial caption; {0} = serial number |
| `PIM_EssShared_Line_UnknownItem` | Unknown item | ESS line - name of a line whose product cannot be named |
| `PIM_EssShared_Noun_Item` | item | Noun counted by plural(), e.g. 3 items (s added in code) |
| `PIM_EssShared_Noun_Line` | line | Noun counted by plural(), e.g. 2 lines (s added in code) |
| `PIM_EssShared_Owner_CoOwner` | co-owner | ESS owner group role, and noun counted on the Hub (code adds s) |
| `PIM_EssShared_Owner_Unnamed` | A travel-stock owner | ESS owner group/Hub - fallback name for an unnamed owner |
| `PIM_EssShared_Owner_YourStock` | your stock | ESS owner group - role of the rep's own travel stock |
| `PIM_EssShared_Unit_Kb` | KB | ESS files card - kilobyte unit after a file size |
| `PIM_EssShared_Unit_Mb` | MB | ESS files card - megabyte unit after a file size |
| `PIM_EssShared_Warn_AssurX` | Log the complaint details in AssurX as well. | ESS line warning - complaint must also be logged in AssurX |
| `PIM_EssShared_Warn_AttachDemoPhoto` | Attach a photo of this demo unit if you have one — it is optional. | ESS line warning - optional demo unit photo |
| `PIM_EssShared_Warn_DuplicateLot` | This lot has already been recorded on this ESS. | ESS duplicate alert - lot already recorded |
| `PIM_EssShared_Warn_DuplicateSerial` | This serial has already been recorded on this ESS. | ESS duplicate alert - serial already recorded |
| `PIM_EssShared_Warn_Expired` | This lot is past its expiry date. | ESS line warning - lot is expired |
| `PIM_EssShared_Warn_LotNotInStock` | A recorded product was not found in inventory. | ESS line warning - hand-keyed lot not found in inventory |
| `PIM_EssShared_Warn_NotInStock` | A product was not found in inventory. | ESS line warning - scanned product not in device stock |
| `PIM_EssShared_Warn_OverUse` | More units recorded than your inventory shows. | ESS line warning - more units than inventory shows |
| `PIM_EssShared_Warn_PendingApproval` | An Area Director must approve this before the replenishment ships. | ESS line warning - replenishment needs Area Director approval |
| `PIM_EssShared_Warn_UnknownBarcode` | Scanned barcode did not match a Penumbra product. | ESS line warning - scan matched no Penumbra product |
| `PIM_EssSignaturePad_EmojiWarning` | Emoji and symbols aren't allowed here. Use letters, numbers, and normal punctuation. | Warning shown when a signer's name/title contains emoji or symbols |
| `PIM_FileAdded_Notification_Msg` | A new photo, file, or PO was added to an ESS you own. | Body for the ESS file/photo/PO added push notification |
| `PIM_FileAdded_Notification_Title` | File Added to ESS | Title for the ESS file/photo/PO added push notification |
| `PIM_MyDeliveries_DeliverTo_Heading` | Deliver to | My Deliveries detail: deliver-to heading |
| `PIM_MyDeliveries_Detail_Back` | Back to deliveries | My Deliveries detail: back button |
| `PIM_MyDeliveries_Empty_AllDelivered_Body` | Everything on its way to you has landed. Turn on Include delivered to see the last {0} days. | My Deliveries empty state (all delivered); {0} = days |
| `PIM_MyDeliveries_Empty_AllDelivered_Heading` | Nothing arriving right now | My Deliveries empty state (all delivered) heading |
| `PIM_MyDeliveries_Empty_NoMatch_Body` | Try an order number, an ESS, a tracking number or a catalog number. | My Deliveries empty state (search) message |
| `PIM_MyDeliveries_Empty_NoMatch_Heading` | No deliveries match that | My Deliveries empty state (search) heading |
| `PIM_MyDeliveries_Empty_Nothing_Body` | Replenishments appear here once you submit an ESS. | My Deliveries empty state (no deliveries) message |
| `PIM_MyDeliveries_Empty_Nothing_Heading` | Nothing on its way | My Deliveries empty state (no deliveries) heading |
| `PIM_MyDeliveries_Error_AssistiveText` | Error | My Deliveries load-error banner: screen-reader word |
| `PIM_MyDeliveries_Error_LoadFailed` | Unable to load your deliveries. Please try again. | My Deliveries: error when the deliveries cannot be loaded |
| `PIM_MyDeliveries_Field_Carrier` | Carrier | My Deliveries detail: carrier caption |
| `PIM_MyDeliveries_Field_Case` | Case | My Deliveries detail: case (customer and visit date) caption |
| `PIM_MyDeliveries_Field_EssNumber` | ESS number | My Deliveries detail: ESS number caption |
| `PIM_MyDeliveries_Field_ReplenishmentOrder` | Replenishment order | My Deliveries detail: replenishment order (ZTB) caption |
| `PIM_MyDeliveries_Field_Tracking` | Tracking | My Deliveries detail: tracking number caption |
| `PIM_MyDeliveries_Lead_Delivery_One` | {0} delivery | My Deliveries list top line: one delivery (delivered shown) |
| `PIM_MyDeliveries_Lead_Delivery_Other` | {0} deliveries | My Deliveries list top line: several deliveries (delivered shown) |
| `PIM_MyDeliveries_Lead_Match_One` | {0} match | My Deliveries list top line: one search match |
| `PIM_MyDeliveries_Lead_Match_Other` | {0} matches | My Deliveries list top line: several search matches |
| `PIM_MyDeliveries_Lead_NoMatches` | No matches | My Deliveries list top line when a search matches nothing |
| `PIM_MyDeliveries_Lead_Nothing` | Nothing on the way | My Deliveries list top line when nothing is on the way |
| `PIM_MyDeliveries_Lead_OnTheWay` | {0} on the way | My Deliveries list top line: count of open deliveries |
| `PIM_MyDeliveries_Link_TrackShipment` | Track shipment | My Deliveries detail: carrier tracking link text |
| `PIM_MyDeliveries_Note_ShippingDetails` | Shipping details appear once the order ships. Updates roughly every half hour. | My Deliveries note under the list and on a pending detail |
| `PIM_MyDeliveries_Products_Heading` | Products | My Deliveries detail: products column heading |
| `PIM_MyDeliveries_Products_Quantity` | QTY | My Deliveries detail: quantity column heading |
| `PIM_MyDeliveries_Row_OpenDelivery` | Open delivery | My Deliveries row chevron: alt text and tooltip |
| `PIM_MyDeliveries_Row_Title` | ESS replenishment | My Deliveries: delivery row title and detail heading |
| `PIM_MyDeliveries_Search_Label` | Search my deliveries | My Deliveries search box: accessible label |
| `PIM_MyDeliveries_Search_Placeholder` | Order number, ESS, tracking or catalog | My Deliveries search box: placeholder |
| `PIM_MyDeliveries_Status_Delivered` | Delivered | My Deliveries status badge: Delivered |
| `PIM_MyDeliveries_Status_Pending` | Pending | My Deliveries status badge: Pending |
| `PIM_MyDeliveries_Status_Shipped` | Shipped | My Deliveries status badge: Shipped |
| `PIM_MyDeliveries_Toggle_IncludeDelivered` | Include delivered (last {0} days) | My Deliveries toggle label; {0} = delivered window in days |
| `PIM_MyDeliveries_Units_One` | {0} unit | My Deliveries row preview: one unit |
| `PIM_MyDeliveries_Units_Other` | {0} units | My Deliveries row preview: several units |
| `PIM_NewHospital_Button_UseThisHospital` | Use this hospital | New hospital sheet: confirm button |
| `PIM_NewHospital_Error_AddressRequired` | Hospital address is required. | New hospital save error: no address |
| `PIM_NewHospital_Error_CountryMissing` | Choose the hospital country. | New hospital sheet: no country chosen |
| `PIM_NewHospital_Error_CountryRequired` | Hospital country is required. | New hospital save error: no country |
| `PIM_NewHospital_Error_NameRequired` | Hospital name is required. | New hospital save error: no name |
| `PIM_NewHospital_Error_PlaceholderDuplicate` | More than one {0} account exists, so a new hospital cannot be added. Contact your System Admin or CFSO. | New hospital: placeholder account found twice. {0} = account name |
| `PIM_NewHospital_Error_PlaceholderMissing` | The {0} account is not set up, so a new hospital cannot be added. Contact your System Admin or CFSO. | New hospital: placeholder account not found. {0} = account name |
| `PIM_NewHospital_Field_HospitalAddress` | Hospital address | New hospital sheet: address field label |
| `PIM_NewHospital_Hint_Address` | Back office needs the address to set the hospital up, so give as much of it as you have. | New hospital sheet: hint under the address |
| `PIM_NewHospital_Note_CoOwners` | Co-owners can be added once back office has set this hospital up. You can create the ESS now. | Create ESS: shown instead of co-owners for a new hospital |
| `PIM_NewHospital_Note_NextSteps` | Back office will set the hospital up from the details you enter. You can create the ESS now. | Create ESS: what happens after a new hospital is entered |
| `PIM_NewHospital_Row_Requested` | New hospital requested | Create ESS: second line of the new hospital row |
| `PIM_NewHospital_Sheet_Sublabel` | We'll pass this on to be set up. | New hospital sheet: line under the heading |
| `PIM_PatientInfo_Error_Emoji` | Emojis aren't allowed. | Patient information box: an emoji was typed |
| `PIM_PatientInfo_Field_PatientInformation` | Patient information | Patient information box: the box's title |
| `PIM_PatientInfo_Hint_Gate` | Input patient information ONLY if customer requires it to issue purchase order. | Patient information: the line under the checkbox |
| `PIM_Regen_Invalid_Id` | That is not a valid record Id. | PIM_Regen_Invalid_Id |
| `PIM_Regen_No_Visit` | No Visit was supplied. | PIM_Regen_No_Visit |
| `PIM_Regen_Visit_Not_Read` | That Visit could not be read. | PIM_Regen_Visit_Not_Read |
| `PIM_Replenishments_Address_CanadaPostalFormat` | Enter a postal code like K1A 0B1. | New address: Canadian postal code in the wrong format |
| `PIM_Replenishments_Address_CityCharacters` | City can use letters, spaces and - ' . only. | New address: city has a character that is not allowed |
| `PIM_Replenishments_Address_CountryInvalid` | This address needs its country corrected. | Address: the country is not in the org list |
| `PIM_Replenishments_Address_OptionsLoading` | Address details are still loading. Try again in a moment. | Address: the state and country lists have not loaded yet |
| `PIM_Replenishments_Address_PostalCharacters` | Postal code can use letters, numbers, spaces and - only. | New address: postal code has a character that is not allowed |
| `PIM_Replenishments_Address_StateInvalid` | This address needs its state corrected. | Address: the state is not in the org list for that country |
| `PIM_Replenishments_Address_StreetCharacters` | Street can use letters, numbers, spaces and . , # - / ' & only. | New address: street has a character that is not allowed |
| `PIM_Replenishments_Address_ZipFormat` | Enter a 5-digit ZIP, like 12345 or 12345-6789. | New address: US ZIP in the wrong format |
| `PIM_Replenishments_Blocker_ChooseAddress` | Choose a delivery address for {0} | Choose Replenishments blocker. {0} = owner names |
| `PIM_Replenishments_Blocker_ChooseShipping` | Choose a shipping method for {0} | Choose Replenishments blocker. {0} = owner names |
| `PIM_Replenishments_Blocker_UnnamedOwner` | a travel-stock owner | Used in the blockers when an owner name is missing |
| `PIM_Replenishments_Button_FinishEss` | Finish ESS | Choose Replenishments main button (offline) |
| `PIM_Replenishments_Button_ReviewSubmit` | Review & Submit | Choose Replenishments main button (online) |
| `PIM_Replenishments_Consequence_ManagerMany` | {0} are ordered by your manager. | Choose Replenishments, blocked items. {0} = count (2 or more) |
| `PIM_Replenishments_Consequence_ManagerOne` | 1 is ordered by your manager. | Choose Replenishments, one blocked item |
| `PIM_Replenishments_Consequence_NothingFinish` | Nothing to restock. You can still finish. | Line under the button when nothing is restocked (offline) |
| `PIM_Replenishments_Consequence_NothingSubmit` | Nothing to restock. You can still submit. | Line under the button when nothing is restocked (online) |
| `PIM_Replenishments_Consequence_RestockedMany` | {0} items will be restocked. | Choose Replenishments, items going out. {0} = count (2 or more) |
| `PIM_Replenishments_Consequence_RestockedOne` | 1 item will be restocked. | Choose Replenishments, one item going out |
| `PIM_Replenishments_Count_OfTotal` | {0} of {1} | Choose Replenishments header count. {0} = restocking, {1} = total |
| `PIM_Replenishments_Empty_Action` | Add products | Choose Replenishments with no products: button |
| `PIM_Replenishments_Empty_Heading` | No products yet | Choose Replenishments with no products: heading |
| `PIM_Replenishments_Empty_Message` | Add the products you used before choosing what to restock. | Choose Replenishments with no products: message |
| `PIM_Replenishments_Error_AddressRequestFailed` | Your address is saved on this ESS, but the request to add it to your address list was not filed. Tell your admin if it keeps happening. | Choose Replenishments: the new address could not be filed as an Address record |
| `PIM_Replenishments_Error_Generic` | Something went wrong. Try again. | Choose Replenishments: unknown error |
| `PIM_Replenishments_Error_SaveFailed` | That change was not saved | Choose Replenishments: a change did not save (alert title) |
| `PIM_Replenishments_Field_ShippingMethod` | Shipping method | Owner card: shipping method field label |
| `PIM_Replenishments_Field_ShippingMethodPlaceholder` | Select a shipping method | Owner card: shipping method placeholder |
| `PIM_Replenishments_Header_Back` | Back to hub | Choose Replenishments back button |
| `PIM_Replenishments_Header_Title` | Choose Replenishments | Choose Replenishments screen title |
| `PIM_Replenishments_Nothing_Body` | The products you used are still recorded and still charged. | Choose Replenishments, everything switched off: message |
| `PIM_Replenishments_Nothing_Heading` | Nothing will be restocked | Choose Replenishments, everything switched off: heading |
| `PIM_Replenishments_Row_CannotBeReplenished` | Product cannot be replenished. Contact CFSO if stock is needed urgently. | Choose Replenishments: shown in place of the counter on a blocked product |
| `PIM_Replenishments_Row_Lot` | Lot {0} | Choose Replenishments row. {0} = lot number |
| `PIM_Replenishments_Row_NoLot` | No lot recorded | Choose Replenishments row: the unit has no lot |
| `PIM_Replenishments_Row_QuantityDown` | Restock one fewer | Stepper button: one fewer (screen reader name) |
| `PIM_Replenishments_Row_QuantityUp` | Restock one more | Stepper button: one more (screen reader name) |
| `PIM_Replenishments_Row_Serial` | Serial {0} | Choose Replenishments row. {0} = serial number |
| `PIM_Replenishments_Row_UnitCount` | {0} units | Choose Replenishments lot caption, 2 or more units. {0} = count |
| `PIM_Replenishments_Toggle_ReplenishAll` | Replenish everything | Choose Replenishments master switch |
| `PIM_Split_AlreadyInvoiced` | This ESS has been invoiced ({0}) and can no longer be split. | Split: invoiced or closed. {0} is the status. |
| `PIM_Split_AlreadySplit` | This ESS was already split. Splitting a split ESS is not supported. | Split: already split, no date stamp recorded |
| `PIM_Split_AlreadySplitOn` | This ESS was already split on {0}. Splitting a split ESS is not supported. | Split: already split. {0} is the split date. |
| `PIM_Split_AwaitingAreaDirector` | Waiting for Area Director approval | Split: one issue in the joined list above |
| `PIM_Split_Back` | Back | Split: return a step |
| `PIM_Split_Cancel` | Cancel | Split: abandon the wizard |
| `PIM_Split_CannotSplit` | This ESS cannot be split. | Split: fallback when the server gave no block reason |
| `PIM_Split_ChangeField` | Change {0} | Split: record picker label. {0} is the field label, lower-cased. |
| `PIM_Split_Close` | Close | Split: close the blocked panel |
| `PIM_Split_ColDescription` | Description | Split: line table column header |
| `PIM_Split_ColLot` | Lot | Split: line table column header |
| `PIM_Split_ColPrice` | Price | Split: line table column header |
| `PIM_Split_ColProduct` | Product | Split: line table column header |
| `PIM_Split_ColQty` | Qty | Split: line table column header |
| `PIM_Split_ColReason` | Reason for charge | Split: line table column header |
| `PIM_Split_ConsequenceHistory` | The original keeps its history up to this point. The new ESS starts its own. | Split: consequence bullet - history |
| `PIM_Split_ConsequenceNewOrder` | A new order is created on the new ESS and the selected lines are recreated on it, so those lines get new line numbers. | Split: consequence bullet - new line numbers |
| `PIM_Split_ConsequenceNoNotice` | The hospital is not notified and does not receive the split report. | Split: consequence bullet - the hospital is not told |
| `PIM_Split_ConsequenceNotCopied` | Files, notes, Chatter posts and approval history are not copied. | Split: consequence bullet - what is not carried over |
| `PIM_Split_ConsequenceReplenishment` | Replenishment and tracking stay on the original ESS. | Split: consequence bullet - replenishment stays put |
| `PIM_Split_Create` | Create the split | Split: the commit button |
| `PIM_Split_Created` | Split created | Split: success heading |
| `PIM_Split_CreatedDetail` | {0} is now open on {1} with order {2}, linked to {3}. You can move between the two from either side. | Split: success body. {0} child ESS, {1} account, {2} order, {3} original ESS. |
| `PIM_Split_Done` | Done | Split: close the success screen |
| `PIM_Split_EmptyValue` | — | Split: placeholder for a fact with no value |
| `PIM_Split_FactEssNumber` | ESS number | Split: fact label |
| `PIM_Split_FactEssStatus` | ESS status | Split: fact label |
| `PIM_Split_FactOrderNumber` | Order # | Split: fact label |
| `PIM_Split_FactRep` | Rep | Split: fact label |
| `PIM_Split_FactSoldTo` | Sold-To | Split: fact label |
| `PIM_Split_FactSubmitted` | Submitted | Split: fact label |
| `PIM_Split_Failed` | The split could not be completed and nothing was changed. {0} | Split: rolled back. {0} is the underlying reason. |
| `PIM_Split_GenericError` | Something went wrong and nothing was changed. | Split: fallback when an error carries no readable message |
| `PIM_Split_IsAlreadyAChild` | This ESS was created by a split and cannot be split again. | Split: this ESS was itself created by a split |
| `PIM_Split_LinesMoved` | One or more selected lines are no longer on this order. Close this window and try again. | Split: a selected line left the order between steps |
| `PIM_Split_Loading` | Loading | Split: spinner alternative text while loading |
| `PIM_Split_ManyLinesMove` | {0} lines move | Split: fragment for the count sentence. {0} is the count. |
| `PIM_Split_ManyStay` | {0} stay | Split: fragment for the count sentence. {0} is the count. |
| `PIM_Split_MovesAndStays` | {0} to the new ESS · {1} on the original | Split: count sentence. {0} and {1} are the two fragments below. |
| `PIM_Split_MovingToNew` | Moving to the new ESS | Split: heading above the confirmed line table |
| `PIM_Split_MustKeepOneLine` | The original ESS must keep at least one line. Clear one selection to continue. | Split: every line was selected |
| `PIM_Split_MustKeepOneLineShort` | {0} must keep at least one line. Clear one selection. | Split: every line selected. {0} is the ESS number. |
| `PIM_Split_Next` | Next | Split: advance a step |
| `PIM_Split_NoAccess` | You do not have access to split an ESS. | Split: user profile is not back office |
| `PIM_Split_NoOrderYet` | This Visit has no order yet, so there are no lines to split. | Split: the visit has no order |
| `PIM_Split_NoRecordId` | The Split ESS action did not receive a record Id. Open it from the button on a Visit record page. | Split: quick action supplied no record Id |
| `PIM_Split_NoVisitInWindow` | This window did not receive a Visit record. Open Split ESS from the button on a Visit record page. | Split: the quick action supplied nothing, said client-side |
| `PIM_Split_NoVisitSupplied` | No Visit was supplied to split. | Split: request carried no source visit |
| `PIM_Split_NotSubmittedYet` | This ESS has not been submitted yet. Split becomes available after submission. | Split: ESS still in a draft status |
| `PIM_Split_OneLineMoves` | 1 line moves | Split: fragment for the count sentence |
| `PIM_Split_OneStays` | 1 stays | Split: fragment for the count sentence |
| `PIM_Split_OrderInformation` | Order information | Split: section heading above the order facts |
| `PIM_Split_OrderNotEditable` | Order {0} is "{1}". Salesforce does not allow order products to be moved off an order in that state, so this ESS cannot be split. | Split: order is activated. {0} order number, {1} status. |
| `PIM_Split_OutstandingIssues` | This ESS cannot be split while it has an outstanding issue: {0}. | Split: hold flags or approvals. {0} is the joined list. |
| `PIM_Split_SearchPlaceholder` | Search… | Split: record picker placeholder |
| `PIM_Split_SelectAtLeastOne` | Select at least one line to move to the new ESS. | Split: nothing selected. Used by Apex and the LWC. |
| `PIM_Split_SingleLine` | An ESS with a single product line cannot be split - the original must keep at least one line. | Split: fewer than two lines to divide |
| `PIM_Split_Splitting` | Splitting | Split: spinner alternative text while saving |
| `PIM_Split_StatusNotSplittable` | Split is not available while this ESS is "{0}". | Split: status is in none of the three sets. {0} is the status. |
| `PIM_Split_Step1Heading` | Check the visit and order information | Split: step 1 heading |
| `PIM_Split_Step1Note` | Splitting moves some lines onto a second ESS for a different customer. If the whole ESS is on the wrong customer, change the account above instead — don't split it. | Split: step 1 guidance - change the account instead of splitting |
| `PIM_Split_Step2Heading` | Choose the lines to move | Split: step 2 heading |
| `PIM_Split_Step2Intro` | Select the lines that belong to the other customer. Everything else stays on the original ESS, along with its replenishment and tracking. | Split: step 2 intro paragraph |
| `PIM_Split_Step2Note` | The header is copied to the new ESS and can be edited there, including the customer. Patient details are copied across but do not appear on the split's customer copy. | Split: step 2 guidance on what is copied |
| `PIM_Split_Step3Heading` | Confirm the split | Split: step 3 heading |
| `PIM_Split_Step3Intro` | A second ESS will be created and linked to {0}. You can move between the two from either side. | Split: step 3 intro. {0} is the target account name. |
| `PIM_Split_StepCheck` | Check information | Split: progress indicator step 1 |
| `PIM_Split_StepChoose` | Choose lines | Split: progress indicator step 2 |
| `PIM_Split_StepConfirm` | Confirm | Split: progress indicator step 3 |
| `PIM_Split_TheSelectedAccount` | the selected account | Split: fallback when the account name is unknown |
| `PIM_Split_Title` | Split {0} | Split: wizard heading. {0} is the ESS number. |
| `PIM_Split_ToastMessage` | {0} created with {1} line(s) on order {2}. | Split: success toast body. {0} child ESS, {1} line count, {2} order number. |
| `PIM_Split_ToastTitle` | ESS split | Split: success toast title |
| `PIM_Split_VisitInformation` | Visit information | Split: section heading above the visit facts |
| `PIM_Split_VisitNotFound` | This Visit could not be found. | Split: visit vanished between steps |
| `PIM_Split_VisitNotFoundOrNoAccess` | This Visit could not be found, or you do not have access to it (Id {0}). | Split: visit unreadable. {0} is the record Id. |
| `PIM_Split_WhereLinesAre` | Where each line is now | Split: heading above the read-only line table |
| `Version_SKU` | Version_SKU | Version SKU |
| `PIM_BOEss_AddressTypeNotValid` | Address type is not valid | PIM_BOEss_AddressTypeNotValid |
| `PIM_BOEss_ChooseAddressType` | Choose correct Address Type. | PIM_BOEss_ChooseAddressType |
| `PIM_BOEss_ProductNotReplenishable` | Product cannot be replenished. | PIM_BOEss_ProductNotReplenishable |
| `PIM_BORep_BusinessName` | Business Name (Optional) | PIM_BORep_BusinessName |
| `PIM_ESS_Report_TotalNote` | * Total calculation is for price available items only. | PIM_ESS_Report_TotalNote |
| `PIM_NewHospital_Error_NameCharacters` | Hospital name can use letters, numbers, spaces and . , # - / ' & ( ) only. | New hospital sheet: name has a character that is not allowed |
| `PIM_PricePendingRedText` | Contact PEN Pricing or your local representative for price pending items. | PIM_PricePendingRedText |
| `PIM_EssReviewSubmit_SignatureIncomplete` | Complete the signature, name, and title together before submitting. | Review & Submit - shown when Submit/Finish is blocked by a partial signature |
| `PIM_EssSignaturePad_Note` | Goes on the PDF copy of this ESS. | Signature pad note, same text both online and offline |
| `PIM_MyInvUi_BlockedBody` | Your profile does not have read access to the inventory records. Ask an administrator to add it, then come back. | Says it is access, not absence, and who can fix it. |
| `PIM_MyInvUi_BlockedHeading` | You cannot see inventory yet | Heading when the read failed for a permission reason. |
| `PIM_MyInvUi_CheckQuantities` | Check the quantities highlighted below. | One or more quantity fields failed their own validation. |
| `PIM_MyInvUi_ClearFilters` | Clear filters | Resets filter and search. Deliberately leaves the sort alone. |
| `PIM_MyInvUi_DemoBadge` | Demo in field - {0} | Open disposition badge. {0} is the committed quantity. |
| `PIM_MyInvUi_Done` | Done | Disposition bar: the way out of select mode. |
| `PIM_MyInvUi_Expiry` | Expiry | Card field label for the expiration date. |
| `PIM_MyInvUi_FilterAll` | All my inventory | Filter option: no narrowing at all. |
| `PIM_MyInvUi_FilterExpired` | Expired (past date) | Filter option: the expiry date has already passed. |
| `PIM_MyInvUi_FilterLabel` | Filter | Label on the filter picker. |
| `PIM_MyInvUi_FilterSeparator` | , | Joins the parts of the filter line. Keep the trailing space. |
| `PIM_MyInvUi_FilterSoon` | Expiring soon (90 days) | Filter option: inside the 90 day band, critical collapsed in. |
| `PIM_MyInvUi_FilteredPrefix` | Filtered: {0} | Names why the list is short. {0} is the joined parts. |
| `PIM_MyInvUi_Filters` | Filters | Toggle that reveals the filter and sort pickers. |
| `PIM_MyInvUi_HideFilters` | Hide filters | The same toggle once the pickers are showing. |
| `PIM_MyInvUi_HideVisits` | Hide related visits ({0}) | Collapses a row's related visits. {0} is how many. |
| `PIM_MyInvUi_IdentityLot` | lot {0} | Mid-sentence identity. {0} is the lot number. |
| `PIM_MyInvUi_IdentityLotTitle` | Lot {0} | Sentence-start identity. {0} is the lot. Not auto-capitalised. |
| `PIM_MyInvUi_IdentityNone` | no lot recorded | Mid-sentence identity when the row has neither. |
| `PIM_MyInvUi_IdentityNoneTitle` | No lot recorded | Sentence-start identity when the row has neither. |
| `PIM_MyInvUi_IdentitySerial` | serial {0} | Mid-sentence identity. {0} is the serial number. |
| `PIM_MyInvUi_IdentitySerialTitle` | Serial {0} | Sentence-start identity. {0} is the serial. Not auto-capitalised. |
| `PIM_MyInvUi_Loading` | Loading your inventory | Screen reader text on the spinner. |
| `PIM_MyInvUi_Lot` | Lot | Card field label: what the unit was made in. |
| `PIM_MyInvUi_MatchingTerm` | matching "{0}" | Search part of the filter line. {0} is what was typed. |
| `PIM_MyInvUi_Missing` | Enter a quantity. | Quantity left blank. Worded here so the browser never speaks. |
| `PIM_MyInvUi_NoExpiryDate` | No expiry date | Shown instead of a date. A blank slot reads as a fault. |
| `PIM_MyInvUi_NoInventoryBody` | Stock assigned to you will appear here. | Body under the no-inventory heading. |
| `PIM_MyInvUi_NoInventoryHeading` | No inventory assigned to you | Heading when the rep genuinely holds no travel stock. |
| `PIM_MyInvUi_NoLotRecorded` | No lot recorded | Shown in the Lot slot when the row carries no lot. |
| `PIM_MyInvUi_NoStock` | Nothing on hand for this lot, so it cannot be dispositioned. Untick it to continue. | Nothing on hand at all, so the row cannot be dispositioned. |
| `PIM_MyInvUi_NoStockPending` | All {0} are already pending a disposition. Untick it to continue. | Every unit already pending. {0} is the on-hand figure. |
| `PIM_MyInvUi_NothingMatchesBody` | Try a different filter or search. | Body under the nothing-matches heading. |
| `PIM_MyInvUi_NothingMatchesHeading` | Nothing matches | Heading when a filter or search hid every row. |
| `PIM_MyInvUi_NothingSelected` | Nothing is selected to submit. | Submit pressed after the selection was cleared by a filter. |
| `PIM_MyInvUi_OverflowMany` | There are only {0} on hand. | Over the cap, nothing pending. {0} is how many are on hand. |
| `PIM_MyInvUi_OverflowOne` | There is only 1 on hand. | Over the cap, nothing pending, exactly one on hand. |
| `PIM_MyInvUi_OverflowPending` | {0} of {1} are already pending, so {2} are available. | Over the cap with units pending. {0} pending, {1} on hand, {2} left. |
| `PIM_MyInvUi_Qty` | Qty | Card: the on-hand figure. Still counts units already pending. |
| `PIM_MyInvUi_QuantityLabel` | {0} · {1} ({2} on hand) | Sheet field label. {0} product, {1} unit, {2} on-hand count. |
| `PIM_MyInvUi_ReadFailed` | Your inventory could not be read. | Client fallback when the server sent no sentence of its own. |
| `PIM_MyInvUi_SearchLabel` | Search my inventory | Search box screen reader name. The visible label is hidden. |
| `PIM_MyInvUi_SearchPlaceholder` | Search | Search box placeholder. |
| `PIM_MyInvUi_SelectMode` | Select | Header button. A verb: it says what tapping does. |
| `PIM_MyInvUi_SelectRow` | Select {0}, {1} | Checkbox screen reader name. {0} is the product, {1} the unit. |
| `PIM_MyInvUi_SelectedMany` | {0} items selected | Disposition bar subtitle. {0} is the number ticked. |
| `PIM_MyInvUi_SelectedOne` | 1 item selected | Disposition bar and sheet subtitle, one row ticked. |
| `PIM_MyInvUi_Selecting` | Selecting | Header text while select mode is on. Not a button. |
| `PIM_MyInvUi_Serial` | Serial | Card field label: which unit it is. Serialized stock only. |
| `PIM_MyInvUi_ShowVisits` | Show related visits ({0}) | Expands a row's related visits. {0} is how many. |
| `PIM_MyInvUi_ShowingMany` | Showing {0} items | Row count, nothing filtered out. {0} is the count. |
| `PIM_MyInvUi_ShowingOfTotal` | Showing {0} of {1} items | Row count when filtered. {0} is shown, {1} the total. |
| `PIM_MyInvUi_ShowingOne` | Showing 1 item | Row count when exactly one row is listed. |
| `PIM_MyInvUi_SortCatalog` | Catalog number | Sort option: find a known item by its number. |
| `PIM_MyInvUi_SortExpiry` | Expiration date | Sort option, and the default. Answers is there anything to do. |
| `PIM_MyInvUi_SortLabel` | Sort by | Label on the sort picker. |
| `PIM_MyInvUi_SortQuantity` | Quantity | Sort option: most units first. |
| `PIM_MyInvUi_SterileCheckbox` | I confirm these units are no longer sterile | The sterile gate in the sheet. Refuses, never warns. |
| `PIM_MyInvUi_SterileRequired` | Confirm the units are no longer sterile before submitting. | The sterile gate, refused in the sheet. US21.3. |
| `PIM_MyInvUi_Submit` | Submit | The sheet's confirm button. |
| `PIM_MyInvUi_SubmitFailed` | The submission failed and nothing was saved. | Fallback when the submit threw with no server sentence. |
| `PIM_MyInvUi_SubmitPhotos` | Please add photos of the unit(s) to the Visit so back office can review them. | PIM_MyInvUi_SubmitPhotos |
| `PIM_MyInvUi_SubmittedMany` | {0} items submitted for back-office review. | After a multi-row submit. {0} is the count. |
| `PIM_MyInvUi_SubmittedOne` | 1 item submitted for back-office review. | After a one-row submit. Names the mechanism, not an outcome. |
| `PIM_MyInvUi_TotalUnitsMany` | Total {0} units | Unit total beside the row count. {0} is the number. |
| `PIM_MyInvUi_TotalUnitsOne` | Total 1 unit | Unit total beside the row count, singular. |
| `PIM_MyInvUi_TryAgain` | Try again | Re-runs the read after a failure. |
| `PIM_MyInvUi_Underflow` | Enter at least 1. | Quantity below 1. Worded here so the browser never speaks. |
| `PIM_MyInvUi_UnitsMany` | {0} units | Quantity inside a related visit line. {0} is the number. |
| `PIM_MyInvUi_UnitsOne` | 1 unit | Quantity inside a related visit line, singular. |
| `PIM_MyInvUi_ViewVisit` | View Visit {0} | Opens the Visit just created. {0} is its number. |
| `PIM_MyInvUi_VisitDetail` | {0} · {1} | One related visit row. {0} is the visit number, {1} the units. |
| `PIM_MyInv_BadDisposition` | That is not a disposition this screen can submit. | The disposition key sent is not one this screen supports. |
| `PIM_MyInv_DispoDemoInField` | Demo in field | Display name for the demo in field disposition. Never stored. |
| `PIM_MyInv_DispoNotLocated` | Not located | Display name for the not located disposition. Never stored. |
| `PIM_MyInv_DuplicateEmployeeAccount` | More than one {0} account has the Penumbra account number "{1}". An administrator needs to resolve the duplicate before a disposition can be recorded. | Two employee accounts matched. {0} is the type, {1} the number. |
| `PIM_MyInv_LinesUnreadable` | The selected lots could not be read. {0} | The lines JSON would not deserialize. {0} is the parse error. |
| `PIM_MyInv_NoEmployeeAccount` | No {0} account has the Penumbra account number "{1}". Your user record points at an employee account that does not exist, or that you cannot see. | No employee account matched. {0} is the type, {1} the number. |
| `PIM_MyInv_NoPlace` | These lots carry no travel stock location, so the visit has nowhere to sit. Set PLACE_FALLBACK_ID in PIM_EssMyInventoryController, or check the Location on the inventory records. | No selected lot carried a Location, so the Visit has no Place. |
| `PIM_MyInv_NoRepId` | Your user record has no Penumbra Sales Rep ID, so your employee account cannot be found. Ask an administrator to set it, then try again. | The running user has no Penumbra Sales Rep ID. |
| `PIM_MyInv_NoWorkType` | The Visit type "{0}" does not exist yet. Create it under Work Types first. | The Visit type WorkType does not exist. {0} is its name. |
| `PIM_MyInv_NothingSaved` | Nothing was saved. {0} | The write rolled back. {0} is the underlying message. |
| `PIM_MyInv_QuantityRequired` | Every lot needs a quantity of at least 1. | A selected lot arrived with a null, zero or negative quantity. |
| `PIM_MyInv_ReadFailed` | Your inventory could not be read. {0} | My Inventory read failed. {0} is the platform message. |
| `PIM_MyInv_SelectAtLeastOne` | Select at least one lot before submitting. | Submit pressed with nothing selected. |
| `PIM_MyInv_SterileRequired` | Confirm the units are no longer sterile before submitting a demo in field. | Demo in field submitted without the sterile confirmation ticked. |
| `PIM_MyInv_UnknownProduct` | Unknown product | Stands in when an inventory row has no Product2 behind it. |
| `PIM_MyInv_VisitName` | Expiration Disposition {0} | Visit Name when Name is writable. {0} is the timestamp. |
| `PIM_Regen_Failed` | The PDF could not be regenerated: {0} | PIM_Regen_Failed |
| `PIM_Regen_File_Description` | Regenerated by {0} on {1}. Hospital signature withheld. | PIM_Regen_File_Description |
| `PIM_Regen_No_Permission` | You do not have permission to regenerate an ESS PDF. | PIM_Regen_No_Permission |
| `PIM_Regen_Success` | {0} has been added to this Visit. Earlier versions are unchanged. | PIM_Regen_Success |
| `PIM_Regen_Unexpected` | The PDF could not be regenerated. The problem has been logged. Try again, and tell your admin if it keeps happening. | PIM_Regen_Unexpected |
| `PIM_BOEss_SubmittedNoEdit` | This ESS has been submitted and can no longer be changed. | PIM_BOEss_SubmittedNoEdit |
| `PIM_BOHub_PatientInfoFailedTitle` | Patient information not saved | PIM_BOHub_PatientInfoFailedTitle |
| `PIM_BOHub_PatientInformation` | Patient Information | PIM_BOHub_PatientInformation |
| `PIM_BOHub_PatientInformationHint` | Input patient information ONLY if customer requires it to issue purchase order. | PIM_BOHub_PatientInformationHint |
| `PIM_BOProd_SerialPrefix` | Serial {0} | Serial prefix on an Add Products line |
| `PIM_EssReviewSubmitOnline_PhotoLimitMessage` | That is the most photos this ESS can carry. You can still submit. | Review & Submit (online) - max-photos-reached message |
| `PIM_EssReviewSubmit_PhotoSummaryCount` | {0} attached to this ESS | Review & Submit - photo count, {0} = e.g. "3 photos" |
| `PIM_EssReviewSubmit_PhotoSummaryEmpty` | No photos added yet. Up to {0} for this ESS. | Review & Submit - no photos yet, {0} = max photo cap |
| `PIM_EssReviewSubmit_PhotoTooltip` | Image files only (JPG, PNG). Up to {0} per ESS. | Review & Submit - photo-attachment tooltip, {0} = ESS photo cap |
| `FIM_ESS_Summary_Report` | ESS Summary Report | ESS Summary Report |
| `PIM_AddProductsOnline_Error_Reference` | Reference: {0} | Add Products Online: reference id appended to a logged server error |
| `PIM_Address_Field_BusinessName` | Business Name | Address picker: optional business name |
| `PIM_AudDelegate_Button_Back` | Back to Audit | Reassign screen: back to the audit Hub. |
| `PIM_AudDelegate_Button_Confirm` | Reassign Audit | Reassign screen: the confirm button. |
| `PIM_AudDelegate_Confirm_Message` | Reassign this audit to {0}? Only {0} can scan it after that. | Reassign confirm dialog. {0} = the new owner. |
| `PIM_AudDelegate_Confirm_Title` | Reassign Confirmation | Reassign confirm dialog title. |
| `PIM_AudDelegate_Done` | Reassigned to {0}. You can still open this audit to see how it is going. | Reassign done. {0} = the new owner. |
| `PIM_AudDelegate_Empty_NoMatch` | No one matches “{0}”. | Reassign search found no one. {0} = what the rep typed. |
| `PIM_AudDelegate_Empty_NoTeam` | No one else is on this location’s account team. | Reassign: the location's account team has no one else. |
| `PIM_AudDelegate_Error_CannotReassign` | Only consignment audits that have not been started can be reassigned. | Reassign refused by the guard (spec 20 7.9). |
| `PIM_AudDelegate_Error_PickTeam` | Pick someone on this location’s account team. | Reassign refused: the person is not on the account team. |
| `PIM_AudDelegate_Error_Unexpected` | This audit could not be reassigned. Try again, or contact the back office. | Reassign failed for an unexpected reason (logged). |
| `PIM_AudDelegate_Heading` | Reassign Audit | Reassign screen title. |
| `PIM_AudDelegate_Search_Label` | Reassign to | Reassign screen: the search box label. |
| `PIM_AudDelegate_Search_Placeholder` | Search by name or role | Reassign screen: the search box hint. |
| `PIM_AudDelegate_Selected` | Selected | Alt text on the tick beside the picked person. |
| `PIM_AudHome_Due` | Due {0} | Offline home row: the due date. {0} = the date. |
| `PIM_AudHome_Empty` | No open audits. | Offline home section when the rep has no open audit. |
| `PIM_AudHome_LoadFailed` | Your audits could not be loaded. Open the app again. | Offline home section: the audits could not be read. |
| `PIM_AudHome_Title` | Audits To Do | Offline home section title (spec 20 7.4). |
| `PIM_AudHub_Action_Open` | Open {0} | Alt text on a Hub row's chevron. {0} = the row label. |
| `PIM_AudHub_Button_AddItems` | Add Items | Hub button on a submitted quarterly audit: opens Add Items (spec 20 7.6). |
| `PIM_AudHub_Button_Close` | Close | Hub header button: closes the audit. |
| `PIM_AudHub_Button_HideItems` | Hide items | Audit Result: collapses the in-transit list. |
| `PIM_AudHub_Button_PhotosSubmit` | Photos & Submit | Hub bottom button: opens Photos and Submit. |
| `PIM_AudHub_Button_ShowItems` | Show items | Audit Result: expands the in-transit list. |
| `PIM_AudHub_Card_Children` | Additional Audit Scans | Hub card listing a parent audit's additional scans (spec 20 7.6). |
| `PIM_AudHub_Card_Scanned` | Scanned | Hub card listing what was scanned, read-only view. |
| `PIM_AudHub_Child_Label` | Audit Number {0} | One additional scan in the parent's list. {0} = its Audit Number. |
| `PIM_AudHub_Empty_NoSubmit` | Nothing was submitted before the quarter closed. | Read-only Hub with no scans: nothing reached Salesforce. |
| `PIM_AudHub_Empty_NotStarted` | Scans show here once the audit starts. | Read-only Hub on an open audit with no scans yet. |
| `PIM_AudHub_Error_DuplicateSerial` | This serial is already scanned on this audit. | Hub: a serial already scanned on this audit is refused (open item 15). |
| `PIM_AudHub_Error_LoadFailed` | This audit could not be loaded. Close it and try again. | Hub: the audit could not be read. |
| `PIM_AudHub_Error_PhotoLimit` | An audit holds up to 8 photos. Delete one to add another. | Hub: a 9th photo is refused (spec 20 D15). |
| `PIM_AudHub_Fact_AssignedTo` | Assigned To | Hub header fact label: the audit owner. |
| `PIM_AudHub_Fact_AuditNumber` | Audit Number | Hub header fact label: the Visit number. |
| `PIM_AudHub_Fact_Due` | Due | Hub header fact label: the due date. |
| `PIM_AudHub_Fact_Type` | Type | Hub header fact label: the audit kind. |
| `PIM_AudHub_InTransit_Many` | {0} units are in transit to this location. | Audit Result in-transit line. {0} = units (2 or more). |
| `PIM_AudHub_InTransit_One` | 1 unit is in transit to this location. | Audit Result in-transit line for one unit. |
| `PIM_AudHub_Kind_AdHoc` | Ad-hoc audit scan | Audit kind shown in the Hub header. |
| `PIM_AudHub_Kind_Additional` | Additional audit scan | Audit kind shown in the Hub header. |
| `PIM_AudHub_Kind_Consignment` | Consignment audit | Audit kind shown in the Hub header. |
| `PIM_AudHub_Kind_TravelStock` | Travel stock audit | Audit kind shown in the Hub header. |
| `PIM_AudHub_Loading` | Loading the audit | Spinner alt text while the audit loads. |
| `PIM_AudHub_Lot` | Lot {0} | A lot in the in-transit list. {0} = the lot number. |
| `PIM_AudHub_Note_EditsByRecon` | Contact the back office recon team if edits are needed. | Read-only Hub after submit. |
| `PIM_AudHub_Note_NotAnAudit` | This is not an audit. | D8 guard: the Audit Hub opened on a Visit that is not an audit (spec 20 D8). |
| `PIM_AudHub_Note_Reassigned` | Reassigned to {0}. You can still view it, but only {0} can scan it now. | Hub for the rep who reassigned the audit. {0} = the new owner. |
| `PIM_AudHub_Result_Balanced` | Everything is accounted for. Nothing more is needed from you. | Audit Result when the automatic check balanced the audit. |
| `PIM_AudHub_Result_TellUs` | Tell us what happened to them. | Audit Result on Action Required, after the unexplained count. |
| `PIM_AudHub_Result_Title` | Audit Result | Title of the box with the automatic check's outcome (spec 20 7.5). |
| `PIM_AudHub_Result_UnexplainedMany` | {0} units are unexplained. | Audit Result count, in units only. {0} = units (2 or more). |
| `PIM_AudHub_Result_UnexplainedOne` | 1 unit is unexplained. | Audit Result count for one unit. |
| `PIM_AudHub_Row_DiscrepancyReview` | Discrepancy Review | Hub step row label. |
| `PIM_AudHub_Row_ExpiryReview` | Expiration Review | Hub step row label. |
| `PIM_AudHub_Row_Explain` | Explain Open Items | Hub step row on an Action Required audit (spec 20 §7.5a). |
| `PIM_AudHub_Row_Scan` | Scan Items | Hub step row label. |
| `PIM_AudHub_Status_Expiring` | {0} expiring or expired | Expiration Review row status. {0} = how many scanned units. |
| `PIM_AudHub_Status_ForInformation` | For information | Discrepancy Review row status once something is scanned. |
| `PIM_AudHub_Status_ItemsScanned` | Items scanned: {0} | Scan Items row status. {0} = how many units. |
| `PIM_AudHub_Status_Matches` | Matches | Discrepancy Review row status: scans match the stock list. |
| `PIM_AudHub_Status_NeedsExplanation` | Needs your explanation | Explain Open Items row status. |
| `PIM_AudHub_Status_NotStarted` | Not started | Discrepancy Review row status before any scan. |
| `PIM_AudHub_Status_NothingExpiring` | Nothing expiring | Expiration Review row status. |
| `PIM_AudHub_Status_NothingScanned` | Nothing scanned yet | Scan Items row status before any scan. |
| `PIM_AudHub_UnitMany` | {0} units | Units of one in-transit item. {0} = units (2 or more). |
| `PIM_AudHub_UnitOne` | 1 unit | One unit of an in-transit item. |
| `PIM_AudHub_Warn_PartialLoad` | Some details didn't load. Close the audit and open it again. | Hub: the photo list or a refresh after a save failed; the Hub still works. |
| `PIM_AudShared_Unit_Kb` | KB | Audit photo helper - kilobyte unit after a file size |
| `PIM_AudShared_Unit_Mb` | MB | Audit photo helper - megabyte unit after a file size |
| `PIM_AudStart_Note_HeadsUp` | Product at this location may be expired or expiring. Check the shelf before and after scanning. | Start heads-up: expected stock expired or expiring; no lots, no dates. |
| `PIM_AudWB_Accounted` | Accounted | Total and column: units accounted for. |
| `PIM_AudWB_AdHocHint` | An ad-hoc scan is never reconciled on its own. Move its lines into the right audit below. | Shown on an ad-hoc scan, above Move lines. |
| `PIM_AudWB_Adjustments` | Adjustments | Card title and posting name. |
| `PIM_AudWB_Balanced` | Balanced | Summary: the audit is balanced. |
| `PIM_AudWB_Cancel` | Cancel | Closes the Discard audit box without discarding. |
| `PIM_AudWB_Catalog` | Catalog | Column: catalog. |
| `PIM_AudWB_Clear` | Clear | Button: clears one review reason and re-runs. |
| `PIM_AudWB_CloseNotBalanced` | Close as not balanced | Button: ends an audit still open after quarter close as not balanced. |
| `PIM_AudWB_ClosedOut` | This audit is closed out. The workbench is read-only. | Shown on a closed-out audit. |
| `PIM_AudWB_CountIt` | Count it | Button: counts a submit that arrived after quarter close, and re-runs. |
| `PIM_AudWB_CreateReplacement` | Create replacement | Button: a new audit in place of a discarded one (spec 21 D40). |
| `PIM_AudWB_Delete` | Delete | Button: deletes a planned lot movement. |
| `PIM_AudWB_Diff` | Diff | Total and column: the difference after accounting. |
| `PIM_AudWB_Discard` | Discard audit | Button: opens the box to discard the audit (spec 21 D40). |
| `PIM_AudWB_DiscardConfirm` | Discard | Button: discards the audit with the typed reason. |
| `PIM_AudWB_DiscardHint` | The plan not yet released is deleted and unsent rows are pulled out of posting. Anything SAP already has stays there: reverse it in SAP by hand. | What Discard audit does, shown above the reason box. |
| `PIM_AudWB_DiscardReason` | Why is this audit discarded? | Label of the reason box for Discard audit. |
| `PIM_AudWB_Discarded` | Discarded: {0} | Why the audit was discarded. {0} is the reason. |
| `PIM_AudWB_Done` | Done | Toast title when an action worked. |
| `PIM_AudWB_EvExchange` | Exchange ({0}) · {1} · {2} | Evidence: exchange status, quantity, SAP document or sync status. |
| `PIM_AudWB_EvLotMovementIn` | Lot movement in: {0} → {1} · {2} · {3} | Evidence: lot out, lot in, quantity, sync status. |
| `PIM_AudWB_EvLotMovementOut` | Lot movement out: {0} → {1} · {2} · {3} | Evidence: lot out, lot in, quantity, sync status. |
| `PIM_AudWB_EvManual` | Manual accounting · {0} | Evidence: manual accounting quantity, then the recon note if any. |
| `PIM_AudWB_EvReason` | Reason: {0} · {1} | Evidence: reason code, sync status. |
| `PIM_AudWB_EvidenceFor` | Evidence for {0} | Heading: {0} is the item key of the picked recon row. |
| `PIM_AudWB_ExchangeLine` | Missing {0} covered by {1} · {2} | One exchange: short item, over item, quantity. |
| `PIM_AudWB_Exchanges` | Exchanges | Card title and posting name. |
| `PIM_AudWB_ExchangesWait` | Exchanges wait until every lot movement has posted in SAP or is pulled out of posting. | Shown while Release exchanges is disabled by the lot movements. |
| `PIM_AudWB_Exclude` | Exclude from posting | Button: pulls a failed row out of posting. |
| `PIM_AudWB_Excluded` | Pulled out of posting | Status of a row pulled out of posting. |
| `PIM_AudWB_Expected` | Expected | Total and column: expected quantity. |
| `PIM_AudWB_Item` | Item | Column: the item key. |
| `PIM_AudWB_LoadFailed` | The workbench could not load. | Shown when load fails without a message. |
| `PIM_AudWB_Lot` | Lot | Column: lot. |
| `PIM_AudWB_LotMovementLine` | {0} lot {1} → {2} lot {3} · {4} | One lot movement: material and lot out, material and lot in, quantity. |
| `PIM_AudWB_LotMovements` | Lot movements | Card title and posting name. |
| `PIM_AudWB_Move` | Move | Button: moves the picked scan lines. |
| `PIM_AudWB_MoveLines` | Move lines | Card title. |
| `PIM_AudWB_MoveTo` | Move to audit | Record picker label: the target audit. |
| `PIM_AudWB_NeedsRecon` | Needs recon | Heading over the review reasons. |
| `PIM_AudWB_NoAdjustments` | No reasons that post to SAP. | Adjustments empty state. |
| `PIM_AudWB_NoEvidence` | Nothing stored accounts for this row. Surgeries and extra scans are counted in Accounted. | Evidence empty state. |
| `PIM_AudWB_NoExchanges` | No exchanges proposed. | Exchanges empty state. |
| `PIM_AudWB_NoLotMovements` | No lot movements. | Lot movements empty state. |
| `PIM_AudWB_NoScanSubmitted` | No scan submitted | Button: a late submit is not counted; the audit becomes No Scan Submitted. |
| `PIM_AudWB_NoShortRow` | no short row to post against | Shown when a reason row has no recon row to post against. |
| `PIM_AudWB_NoSuggestions` | No suggestions. | Suggestions empty state. |
| `PIM_AudWB_NotBalanced` | Not balanced | Summary: the audit is not balanced. |
| `PIM_AudWB_NotDone` | Not done | Toast title when an action was refused or failed. |
| `PIM_AudWB_NotSent` | Not sent | Status of a reason row not yet sent. |
| `PIM_AudWB_Over` | Over | Total: units over par. |
| `PIM_AudWB_PickRowHint` | Pick a row to see what accounts for it. Manual accounting and notes are edited in the recon lines list. | Hint over the recon rows table. |
| `PIM_AudWB_Product` | Product | Field: the product an unknown-barcode line is. |
| `PIM_AudWB_Quantity` | Quantity | Column: scanned quantity of a scan line. |
| `PIM_AudWB_ReasonsToSend` | Reasons to send | Checkbox group: the reason codes Release adjustments sends. |
| `PIM_AudWB_Reconciliation` | Reconciliation | Card title: the recon rows. |
| `PIM_AudWB_Reject` | Reject | Button: rejects a proposed exchange. |
| `PIM_AudWB_ReleaseAdjustments` | Release adjustments | Button: sends the chosen reasons to SAP. |
| `PIM_AudWB_ReleaseExchanges` | Release exchanges | Button: sends the exchanges to SAP. |
| `PIM_AudWB_ReleaseLotMovements` | Release lot movements | Button: sends the planned lot movements to SAP. |
| `PIM_AudWB_Rerun` | Re-run now | Button: re-runs the recon engine (Manual). |
| `PIM_AudWB_Resolve` | Resolve | Button: gives an unknown-barcode line the picked product and re-runs the audit. |
| `PIM_AudWB_Scanned` | Scanned | Total and column: scanned quantity. |
| `PIM_AudWB_ScannedOn` | Scanned on | Column: scan date. |
| `PIM_AudWB_Serial` | Serial | Column: serial. |
| `PIM_AudWB_Status` | Status | Column: the recon row status. |
| `PIM_AudWB_StatusLine` | Status: {0} · {1} · Last run: | Summary line: {0} audit status, {1} balanced or not; the last run date follows. |
| `PIM_AudWB_Suggest` | Suggest | Button: computes the rep-to-rep suggestions. |
| `PIM_AudWB_SuggestHint` | Suggestions only. Nothing changes until you account for the unit and add a note. | Hint in the Suggestions card. |
| `PIM_AudWB_SuggestionLine` | {0}: {1} over on {2}'s audit at {3} | One suggestion: {0} item, {1} quantity, {2} other rep, {3} other Location. |
| `PIM_AudWB_Suggestions` | Suggestions | Card title. |
| `PIM_AudWB_Title` | Audit recon | Workbench card title. |
| `PIM_AudWB_Under` | Under | Total: units under par. |
| `PIM_AudWB_UnknownBarcodeHint` | This audit is on hold until every line below has a product. Pick the product, check the lot or serial, then press Resolve. To drop a line instead, delete it in the scan lines list. | Hint above the unknown-barcode lines. |
| `PIM_AudWB_UnknownBarcodeLine` | Barcode {0} · quantity {1} · scanned {2} | One unknown-barcode line: {0} raw barcode, {1} quantity, {2} scan date. |
| `PIM_AudWB_UnknownBarcodes` | Unknown barcodes | Card title: the scan lines with no product. |
| `PIM_AudWB_Working` | Working | Spinner text. |
| `PIM_Audit_Report_No_Permission` | You do not have permission to regenerate an audit report. | Regenerate report: the user lacks the audit workbench permission |
| `PIM_Audit_Report_Queued` | A new audit report is being made. In a few minutes it is added to Files on this audit and emailed to the audit owner and the location owner. | Regenerate report: the new report is on its way |
| `PIM_Audit_WT_AdHoc` | Audit Ad-hoc | Audit WorkType name - ad-hoc consignment audit |
| `PIM_Audit_WT_Additional` | Audit Additional | Audit WorkType name - additional scans on a submitted audit |
| `PIM_Audit_WT_Consignment` | Audit Consignment | Audit WorkType name - quarterly consignment audit |
| `PIM_Audit_WT_TravelStock` | Audit Travel Stock | Audit WorkType name - quarterly travel-stock audit |
| `PIM_BORep_CountryFilterEmpty` | The country list is set up in a way this form does not recognise, so an address cannot be saved. | PIM_BORep_CountryFilterEmpty |
| `PIM_BORep_LoadFailedBlocker` | The replenishment list could not be loaded, so this ESS cannot be submitted yet. Reload the page and try again. | PIM_BORep_LoadFailedBlocker |
| `PIM_EssInfo_Alt_Loading` | Loading case | ESS Info: screen reader text on the loading spinner |
| `PIM_EssInfo_Alt_Saving` | Saving | ESS Info: screen reader text on the saving spinner |
| `PIM_EssInfo_Alt_SavingCoOwner` | Saving co-owner | ESS Info online: screen reader text while a co-owner saves |
| `PIM_EssInfo_Alt_Submitted` | Submitted | ESS Info online: screen reader text on the lock icon |
| `PIM_EssInfo_CoOwners_AddFailedTitle` | Could not add the co-owner | ESS Info online: co-owner add failed (alert title) |
| `PIM_EssInfo_CoOwners_RemoveFailedTitle` | Could not remove the co-owner | ESS Info online: co-owner remove failed (alert title) |
| `PIM_EssInfo_CoOwners_Unavailable` | Co-owners could not be loaded. | ESS Info: co-owner list could not be read |
| `PIM_EssInfo_Field_TravelStock` | Travel Stock | ESS Info: travel stock field label |
| `PIM_EssInfo_LoadFailed_Body` | Nothing has been changed. Try again. | ESS Info: the ESS could not be read (message) |
| `PIM_EssInfo_LoadFailed_Heading` | We could not load this ESS | ESS Info: the ESS could not be read (heading) |
| `PIM_EssInfo_Note_CoOwnersOffline` | Co-Owners cannot be changed while in offline mode. | ESS Info offline: note tail, after the bold half |
| `PIM_EssInfo_Note_SetAtCreation` | Set when this ESS was created. | ESS Info offline: bold half of the note under the four fixed fields |
| `PIM_EssInfo_Save_FailedTitle` | Could not save | ESS Info: autosave failed (alert title) |
| `PIM_EssInfo_Submitted_Body` | This ESS cannot be edited. Contact your CFSO team if an update is needed. | ESS Info: the ESS is submitted (message) |
| `PIM_EssInfo_Submitted_Heading` | This ESS has been submitted | ESS Info: the ESS is submitted (heading) |
| `PIM_EssReviewSubmitOffline_AltFinishing` | Finishing… | Review & Submit offline - spinner alt text while Finish is in flight |
| `PIM_EssReviewSubmitOffline_ButtonBackToTheVisit` | Back to the visit | Review & Submit (offline) - finished-state exit button label |
| `PIM_EssReviewSubmitOffline_CardTitleWhatHappensAfterUpload` | What happens after it uploads | Review & Submit (offline) - next-steps card title |
| `PIM_EssReviewSubmitOffline_ContractualFinishNote` | This finishes the ESS. ESS will submit automatically when you're back online. Contact your CFSO team if any changes are needed. | Review & Submit (offline) - PD-194 contractual finish/upload promise |
| `PIM_EssReviewSubmitOffline_ErrorFinishFailed` | This ESS could not be finished. Try again. | Review & Submit (offline) - generic Finish-write failure message |
| `PIM_EssReviewSubmitOffline_HeadingAndButtonFinishEss` | Finish ESS | Review & Submit (offline) - pre-submit heading and Finish CTA, same text |
| `PIM_EssReviewSubmitOffline_HeadingFinished` | ESS finished | Review & Submit (offline) - finished-state heading |
| `PIM_EssReviewSubmitOffline_PhotoLimitMessage` | That is the most photos this ESS can carry. You can still finish. | Review & Submit (offline) - max-photos-reached message |
| `PIM_EssReviewSubmitOffline_PhotoSummaryCount` | {0} added this session | Review & Submit (offline) - photo count this session, {0} = e.g. "3 photos" |
| `PIM_EssReviewSubmitOffline_PhotoSummaryEmpty` | No photos added yet. Up to {0} for this ESS. | Review & Submit (offline) - no photos yet, {0} = max photo cap |
| `PIM_EssReviewSubmitOffline_StepStatusAfterUpload` | After upload | Review & Submit (offline) - next-steps status pill, every row |
| `PIM_EssReviewSubmitOnline_AltSubmitting` | Submitting… | Review & Submit online - spinner alt text while Submit is in flight |
| `PIM_EssReviewSubmitOnline_ButtonDone` | Done | Review & Submit (online) - finished-state exit button label |
| `PIM_EssReviewSubmitOnline_ButtonSubmitEss` | Submit ESS | Review & Submit (online) - bottom Submit CTA |
| `PIM_EssReviewSubmitOnline_CaptionBackToTheVisit` | Back to the visit. | Review & Submit (online) - finished-state caption sentence under the Done button |
| `PIM_EssReviewSubmitOnline_CardTitleWhatHappensNow` | What happens now | Review & Submit (online) - next-steps card title |
| `PIM_EssReviewSubmitOnline_DockNote` | Review carefully. Contact CFSO for any changes needed after submission. | Review & Submit (online) - pre-submit reminder above Submit button |
| `PIM_EssReviewSubmitOnline_ErrorSubmitFailed` | This ESS could not be submitted. Try again. | Review & Submit (online) - generic Submit-write failure message |
| `PIM_EssReviewSubmitOnline_HeadingReviewSubmit` | Review & Submit | Review & Submit (online) - pre-submit screen heading |
| `PIM_EssReviewSubmitOnline_HeadingSubmitted` | Submitted | Review & Submit (online) - finished-state heading |
| `PIM_EssReviewSubmitOnline_PdfDetailSigned` | A PDF of this ESS, with the signature on it. | Review & Submit (online) - PDF row detail, signature captured |
| `PIM_EssReviewSubmitOnline_PdfDetailUnsigned` | A PDF of this ESS. | Review & Submit (online) - PDF row detail, no signature captured |
| `PIM_EssReviewSubmitOnline_PdfLead` | Your copy is ready. | Review & Submit (online) - next-steps PDF row lead text |
| `PIM_EssReviewSubmitOnline_PhotoSummaryCount` | {0} added this session | Review & Submit (online) - photo count this session, {0} = e.g. "3 photos" |
| `PIM_EssReviewSubmitOnline_PhotoSummaryEmpty` | No photos added yet. Up to {0} for this ESS. | Review & Submit (online) - no photos yet, {0} = max photo cap |
| `PIM_EssReviewSubmitOnline_StepStatusDone` | Done | Review & Submit (online) - next-steps row status pill text for a completed row |
| `PIM_EssReviewSubmitOnline_StepStatusNext` | Next | Review & Submit (online) - next-steps row status pill text for the billing row |
| `PIM_EssReviewSubmit_AttentionHeadingPlural` | {0} need attention | Review & Submit - attention heading, plural, {0} = e.g. "3 items" |
| `PIM_EssReviewSubmit_AttentionHeadingSingle` | 1 item needs attention | Review & Submit - attention-box heading, exactly one line |
| `PIM_EssReviewSubmit_BillingLead` | Submitted items will be transacted for usage. | Review & Submit - next-steps billing row lead text |
| `PIM_EssReviewSubmit_ButtonAddPhoto` | Add a photo | Review & Submit - add-photo button label |
| `PIM_EssReviewSubmit_ButtonAttachFile` | Attach file | Review & Submit - attach-file button label |
| `PIM_EssReviewSubmit_ButtonBackToHub` | Back to hub | Review & Submit - back-to-hub button label |
| `PIM_EssReviewSubmit_ButtonEditProducts` | Edit products | Review & Submit - edit-products button label |
| `PIM_EssReviewSubmit_ButtonSaveSignature` | Save signature | Review & Submit - save-signature button label |
| `PIM_EssReviewSubmit_CardTitleFiles` | Files | Review & Submit - Files card title |
| `PIM_EssReviewSubmit_CardTitleLines` | Lines | Review & Submit - Lines card title |
| `PIM_EssReviewSubmit_CardTitlePhotos` | Photos | Review & Submit - Photos card title |
| `PIM_EssReviewSubmit_CardTitleSummary` | Summary | Review & Submit - Summary card title |
| `PIM_EssReviewSubmit_CfsoNoteBold` | Contact your CFSO team if edits are needed. | Review & Submit - bold clause of the CFSO/no-duplicate-submission note |
| `PIM_EssReviewSubmit_CfsoNoteRest` | Do not duplicate submission. | Review & Submit - plain clause of the CFSO/no-duplicate-submission note |
| `PIM_EssReviewSubmit_DtCoOwners` | Co-owners | Review & Submit - co-owners row label |
| `PIM_EssReviewSubmit_DtTravelStock` | Travel Stock | Review & Submit - travel stock row label |
| `PIM_EssReviewSubmit_ErrorFileAttachFailed` | That file could not be attached. Try again. | Review & Submit - file attach failure message |
| `PIM_EssReviewSubmit_ErrorFileIsImage` | That looks like a photo. Use Add a photo instead. | Review & Submit - shown when an image is picked via Attach file |
| `PIM_EssReviewSubmit_ErrorFileIsVideo` | Videos are not accepted here. | Review & Submit - shown when a video is picked via Attach file |
| `PIM_EssReviewSubmit_ErrorFileRemoveFailed` | That file could not be deleted. It is still on the ESS. | Review & Submit - file remove failure message |
| `PIM_EssReviewSubmit_ErrorPhotoAttachFailed` | That photo could not be attached. Try again. | Review & Submit - photo attach failure message |
| `PIM_EssReviewSubmit_ErrorPhotoNotImage` | That is not an image. Pick a photo. | Review & Submit - shown when a non-image is picked via Add a photo |
| `PIM_EssReviewSubmit_ErrorPhotoRemoveFailed` | That photo could not be deleted. It is still on the ESS. | Review & Submit - photo remove failure message |
| `PIM_EssReviewSubmit_ErrorSignatureSaveFailed` | That signature could not be saved. Try again. | Review & Submit - signature save failure message |
| `PIM_EssReviewSubmit_EssNumberLine` | ESS number {0} | Review & Submit - ESS number display line, {0} = ESS number |
| `PIM_EssReviewSubmit_FileSummaryCount` | {0} attached | Review & Submit - file summary count, {0} = pluralized count e.g. "2 files" |
| `PIM_EssReviewSubmit_FileSummaryNone` | No files attached. Attach the customer PO if you have it. | Review & Submit - file summary when none attached |
| `PIM_EssReviewSubmit_HoldDetail` | Evaluation, demo and no-charge lines need sales leadership. The rest goes through as normal. | Review & Submit - detail text under the waiting-for-approval heading |
| `PIM_EssReviewSubmit_HoldHeadingPlural` | {0} are waiting for approval | Review & Submit - waiting heading, plural, {0} = e.g. "3 lines" |
| `PIM_EssReviewSubmit_HoldHeadingSingle` | 1 line is waiting for approval | Review & Submit - waiting-for-approval heading, exactly one line |
| `PIM_EssReviewSubmit_NoLotRecorded` | No lot recorded | Review & Submit - line meta fallback when no lot was recorded |
| `PIM_EssReviewSubmit_PhotoFileTitle` | ESS photo · {0} | Review & Submit - stored file title, {0} = ESS number or "unfiled" |
| `PIM_EssReviewSubmit_RestockDetailActive` | {0}, one order per travel stock. | Review & Submit - restock detail, lines flagged, {0} = item count |
| `PIM_EssReviewSubmit_RestockDetailNone` | Nothing on this ESS was flagged to restock. | Review & Submit - next-steps restock row detail when no lines are flagged |
| `PIM_EssReviewSubmit_RestockLeadActive` | Replenishment Initiated | Review & Submit - next-steps restock row lead when lines are flagged |
| `PIM_EssReviewSubmit_RestockLeadNone` | No restocking needed. | Review & Submit - next-steps restock row lead when no lines are flagged |
| `PIM_EssReviewSubmit_ShowAllLines` | Show all {0} lines | Review & Submit - expand-lines toggle, collapsed state, {0} = total line count |
| `PIM_EssReviewSubmit_ShowFewerLines` | Show fewer lines | Review & Submit - expand-lines toggle, expanded state |
| `PIM_EssReviewSubmit_SignerLine` | Signed by {0}, {1} | Review & Submit - signer display line, {0} = signer name, {1} = signer title |
| `PIM_EssReviewSubmit_StepStatusWaiting` | Waiting | Review & Submit - status pill for the waiting-for-approval row |
| `PIM_EssReviewSubmit_TotalToBeInvoiced` | Total to be invoiced | Review & Submit - total amount label |
| `PIM_EssShared_Alt_Saving` | Saving | ESS line card - spinner alt text while the line is saving or being removed |
| `PIM_EssShared_Warn_DuplicateBarcode` | This barcode has already been recorded on this ESS. | ESS duplicate alert - unknown barcode already recorded |
| `PIM_Regen_No_Request` | This action was called without a Visit, so there was nothing to regenerate. | PIM_Regen_No_Request |
| `PIM_Replenishments_Address_StreetOnly` | Street only. City, state and postal code go in their own boxes. | New address: street repeats the city or postal code |
| `PIM_Replenishments_Alt_Saving` | Saving | Owner card spinner while a change saves (screen reader text) |

_The source labels file holds the whole build org's labels; 428 labels that are neither named PIM_/ESS_ nor referenced by package code are omitted._

### Email templates

| Template | Type | Subject |
|---|---|---|
| `unfiled$public/PIM_ESS_Approval_Needed` | custom/SFX | Approval needed |
| `unfiled$public/PIM_ESS_Approval_Reminder` | custom/SFX | REMINDER - APPROVAL NEEDED: {{{PIM_ESS_Replenishment_Approval__c.PIM_ESS_Owner_Name__c}}} Replenishments for ESS {{{PIM_ESS_Replenishment_Approval__c.PIM_ESS_Number__c}}} |
| `unfiled$public/PIM_ESS_Approval_Reminder_Bell` | custom/SFX | Reminder - approval needed |
| `unfiled$public/PIM_ESS_File_Added` | custom/SFX | File attached |
| `unfiled$public/PIM_ESS_Hold_Inventory` | custom/SFX | ESS on hold |
| `unfiled$public/PIM_ESS_Hold_New_Customer` | custom/SFX | ESS on hold |
| `unfiled$public/PIM_ESS_PO_Processed` | custom/SFX | ESS processed |
| `unfiled$public/PIM_ESS_Submitted_Back_Office` | custom/SFX | ESS submitted |
| `unfiled$public/PIM_ESS_Submitted_PDF` | custom/SFX | ESS {{{Visit.Name}}} for {{{Visit.Visit_Date__c}}} at {{{Visit.PIM_Hospital__c}}} has been submitted |
| `unfiled$public/PIM_ESS_Submitted_Rep` | custom/SFX | ESS submitted |

### Other metadata folders

- **notificationtypes**: `PIM_BackOffice_Notifications.notiftype-meta.xml`
- **staticresources**: `PIM_RefreshIcon.png`, `PIM_RefreshIcon.resource-meta.xml`, `Refresh.png`, `Refresh.resource-meta.xml`, `landing_page.json`, `landing_page.resource-meta.xml`
- **contentassets**: `PenumbraImage.asset`, `PenumbraImage.asset-meta.xml`, `Penumbralogoweb.asset`, `Penumbralogoweb.asset-meta.xml`, `penumbralogopng_seeklogo439447.asset`, `penumbralogopng_seeklogo439447.asset-meta.xml`
- **pages**: `PIM_ESS_SummaryReport.page`, `PIM_ESS_SummaryReport.page-meta.xml`
- **tabs**: `My_InventoryOnline.tab-meta.xml`, `PIM_ESS_Replenishment_Approval__c.tab-meta.xml`, `PIM_Integration_Log__c.tab-meta.xml`
- **applications**: _(empty)_
- **briefcaseDefinitions**: `Penumbra_Inventory_Managment.briefcaseDefinition-meta.xml`
- **PlatformEventSubscriberConfigs**: `PIM_NotificationEventTriggerConfig.platformEventSubscriberConfig-meta.xml`
- **externalClientApps**: `Boomi.eca-meta.xml`
- **extlClntAppOauthSettings**: `Boomi_oauth.ecaOauth-meta.xml`
- **extlClntAppGlobalOauthSets**: `Boomi_glbloauth.ecaGlblOauth-meta.xml`
- **extlClntAppOauthPolicies**: `Boomi_oauthPlcy.ecaOauthPlcy-meta.xml`
- **extlClntAppOauthSecuritySettings**: `Boomi_oauthSecurity.ecaOauthSecurity-meta.xml`
- **extlClntAppPolicies**: `Boomi_plcy.ecaPlcy-meta.xml`
- **layouts**: `Location-Location Layout.layout-meta.xml`, `PIM_Audit_Exchange__c-PIM Audit Exchange Layout.layout-meta.xml`, `PIM_Audit_Lot_Movement__c-PIM Audit Lot Movement Layout.layout-meta.xml`, `PIM_Audit_Reason_Code__c-PIM Audit Reason Code Layout.layout-meta.xml`, `PIM_ERP_Transaction__c-PIM ERP Transaction Layout.layout-meta.xml`, `PIM_Location_Quarter_Metric__c-PIM Location Quarter Metric Layout.layout-meta.xml`, `PIM_Recon_Doc_Type__c-PIM Recon Doc Type Layout.layout-meta.xml`, `PIM_Recon_Setting__mdt-PIM Recon Setting Layout.layout-meta.xml`, `PIM_Swap_Rule__c-PIM Swap Rule Layout.layout-meta.xml`, `Visit-Visit Layout.layout-meta.xml`

<details><summary>`Penumbra_Inventory_Managment.briefcaseDefinition-meta.xml` (raw)</summary>

```xml
<?xml version="1.0" encoding="UTF-8"?>
<BriefcaseDefinition xmlns="http://soap.sforce.com/2006/04/metadata">
    <briefcaseRules>
        <briefcaseRuleFilters>
            <filterOperator>e</filterOperator>
            <filterSeqNumber>1</filterSeqNumber>
            <filterValue>New</filterValue>
            <targetEntityField>ESS_Status__c</targetEntityField>
        </briefcaseRuleFilters>
        <briefcaseRuleFilters>
            <filterOperator>e</filterOperator>
            <filterSeqNumber>2</filterSeqNumber>
            <filterValue>Incomplete</filterValue>
            <targetEntityField>ESS_Status__c</targetEntityField>
        </briefcaseRuleFilters>
        <briefcaseRuleFilters>
            <filterOperator>e</filterOperator>
            <filterSeqNumber>3</filterSeqNumber>
            <filterValue>$User.Id</filterValue>
            <targetEntityField>VisitorId</targetEntityField>
        </briefcaseRuleFilters>
        <filterLogic>(1 OR 2) AND 3</filterLogic>
        <isAscendingOrder>false</isAscendingOrder>
        <orderBy>SystemModstamp</orderBy>
        <queryScope>Everything</queryScope>
        <recordLimit>200</recordLimit>
        <relatedRules>
            <briefcaseRuleFilters>
                <filterOperator>e</filterOperator>
                <filterSeqNumber>1</filterSeqNumber>
                <filterValue>Draft</filterValue>
                <targetEntityField>Status</targetEntityField>
            </briefcaseRuleFilters>
            <briefcaseRuleFilters>
                <filterOperator>e</filterOperator>
                <filterSeqNumber>2</filterSeqNumber>
                <filterValue>012WF0000047wdEYAQ</filterValue>
                <targetEntityField>RecordTypeId</targetEntityField>
            </briefcaseRuleFilters>
            <filterLogic>1 AND 2</filterLogic>
            <isAscendingOrder>false</isAscendingOrder>
            <queryScope>Everything</queryScope>
            <recordLimit>50</recordLimit>
            <relationshipField>Visit__c</relationshipField>
            <relationshipType>ParentToChild</relationshipType>
            <targetEntity>Order</targetEntity>
        </relatedRules>
        <relatedRules>
            <briefcaseRuleFilters>
                <filterOperator>e</filterOperator>
                <filterSeqNumber>1</filterSeqNumber>
                <filterValue>Institution</filterValue>
                <targetEntityField>Field_Inventory_Type__c</targetEntityField>
            </briefcaseRuleFilters>
            <filterLogic>1</filterLogic>
            <isAscendingOrder>false</isAscendingOrder>
            <queryScope>Everything</queryScope>
            <recordLimit>500</recordLimit>
            <relationshipField>AccountId</relationshipField>
            <relationshipType>ChildToParent</relationshipType>
            <targetEntity>Account</targetEntity>
        </relatedRules>
        <targetEntity>Visit</targetEntity>
    </briefcaseRules>
    <briefcaseRules>
        <briefcaseRuleFilters>
            <filterOperator>e</filterOperator>
            <filterSeqNumber>1</filterSeqNumber>
            <filterValue>New</filterValue>
            <targetEntityField>Audit_Status__c</targetEntityField>
        </briefcaseRuleFilters>
        <briefcaseRuleFilters>
            <filterOperator>e</filterOperator>
            <filterSeqNumber>2</filterSeqNumber>
            <filterValue>In Progress</filterValue>
            <targetEntityField>Audit_Status__c</targetEntityField>
        </briefcaseRuleFilters>
        <briefcaseRuleFilters>
            <filterOperator>e</filterOperator>
            <filterSeqNumber>3</filterSeqNumber>
            <filterValue>Audit Consignment</filterValue>
            <targetEntityField>Type__c</targetEntityField>
        </briefcaseRuleFilters>
        <briefcaseRuleFilters>
            <filterOperator>e</filterOperator>
            <filterSeqNumber>4</filterSeqNumber>
            <filterValue>Audit Travel Stock</filterValue>
            <targetEntityField>Type__c</targetEntityField>
        </briefcaseRuleFilters>
        <briefcaseRuleFilters>
            <filterOperator>e</filterOperator>
            <filterSeqNumber>5</filterSeqNumber>
            <filterValue>Audit Additional</filterValue>
            <targetEntityField>Type__c</targetEntityField>
        </briefcaseRuleFilters>
        <briefcaseRuleFilters>
            <filterOperator>e</filterOperator>
            <filterSeqNumber>6</filterSeqNumber>
            <filterValue>Audit Ad-hoc</filterValue>
            <targetEntityField>Type__c</targetEntityField>
        </briefcaseRuleFilters>
        <briefcaseRuleFilters>
            <filterOperator>e</filterOperator>
            <filterSeqNumber>7</filterSeqNumber>
            <filterValue>$User.Id</filterValue>
            <targetEntityField>VisitorId</targetEntityField>
        </briefcaseRuleFilters>
        <filterLogic>(1 OR 2) AND (3 OR 4 OR 5 OR 6) AND 7</filterLogic>
        <isAscendingOrder>false</isAscendingOrder>
        <orderBy>SystemModstamp</orderBy>
        <queryScope>Everything</queryScope>
        <recordLimit>200</recordLimit>
        <relatedRules>
            <isAscendingOrder>false</isAscendingOrder>
            <queryScope>Everything</queryScope>
            <recordLimit>5000</recordLimit>
            <relationshipField>Visit__c</relationshipField>
            <relationshipType>ParentToChild</relationshipType>
            <targetEntity>Scan_Line__c</targetEntity>
        </relatedRules>
        <targetEntity>Visit</targetEntity>
    </briefcaseRules>
    <description>Offline App for penumbra inventory management</description>
    <isActive>true</isActive>
    <masterLabel>Penumbra Inventory Management</masterLabel>
    <type>Standard</type>
</BriefcaseDefinition>
```
</details>

<details><summary>`PIM_NotificationEventTriggerConfig.platformEventSubscriberConfig-meta.xml` (raw)</summary>

```xml
<?xml version="1.0" encoding="UTF-8"?>
<PlatformEventSubscriberConfig xmlns="http://soap.sforce.com/2006/04/metadata">
    <batchSize>25</batchSize>
    <masterLabel>PIM Notification Event Trigger Config</masterLabel>
    <numPartitions>1</numPartitions>
    <partitionKey>EventUuid</partitionKey>
    <platformEventConsumer>PIM_NotificationEventTrigger</platformEventConsumer>
</PlatformEventSubscriberConfig>
```
</details>

<details><summary>`PIM_BackOffice_Notifications.notiftype-meta.xml` (raw)</summary>

```xml
<?xml version="1.0" encoding="UTF-8"?>
<CustomNotificationType xmlns="http://soap.sforce.com/2006/04/metadata">
    <customNotifTypeName>PIM_BackOffice_Notifications</customNotifTypeName>
    <desktop>true</desktop>
    <masterLabel>PIM_BackOffice_Notifications</masterLabel>
    <mobile>true</mobile>
    <slack>false</slack>
</CustomNotificationType>
```
</details>


---

## Part 11 — Appendix: Coverage Check

Every component in the source inventory was searched for in this document. "In doc" counts a component mentioned anywhere (the generated reference tables in Parts 8–10 list every one). "In behaviour parts" counts a mention in Parts 2–6, where the workflow is explained. Components that appear only in the reference tables are listed so you can see what was **not** explained in prose. These are mostly tests, UI atoms and permission sets.

| Kind | Total | In doc | In behaviour parts (2–6) |
|---|---|---|---|
| Apex classes | 133 | 133 | 81 |
| Triggers | 17 | 17 | 17 |
| Flows | 14 | 14 | 14 |
| LWCs | 99 | 99 | 99 |
| Aura | 4 | 4 | 4 |
| Objects | 23 | 23 | 23 |
| Permission sets | 21 | 21 | 15 |
| Permission set groups | 12 | 12 | 8 |
| Quick actions | 15 | 15 | 15 |
| Flexipages | 14 | 14 | 14 |

- Apex classes described only in the reference tables (non-test): `PIM_testPricingViewController`
- Permission sets described only in the reference tables (non-test): `PIM_Inventory_Edit`, `PIM_Inventory_HalfEdit`, `PIM_Inventory_Read`, `PIM_MyDeliveries`, `PIM_Order_Read`, `Test_Data_Prism`
- Permission set groups described only in the reference tables (non-test): `PIM_AD`, `PIM_ATM`, `PIM_Clinical`, `PIM_SalesOps`

Test classes (55) are listed in Part 10 and are not described in prose. For a demo deploy, `--test-level NoTestRun` skips them. Tests that reference missing dependencies are named in Part 1.

**Left out on purpose:** `PenumbraReports/` (reports/dashboards), Boomi process definitions and SAP configuration ([EXTERNAL]), spreadsheets and decks in the project root, and the legacy `retrieve-16-10/` and `team-metadata-out/` folders. The last two were searched only for missing dependencies.
