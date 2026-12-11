# demo_p — Lightweight FIM demo: full build plan

| | |
|---|---|
| **What this is** | All the stage specs in one file: the overview with decisions D1–D28, then Stages 1–9 |
| **Status** | **Specs signed off 11-12-2026. Batch A is being written locally and dry-run checked. Nothing deployed in Demo**; each deploy needs a separate OK |
| **Source files** | `Docs/demo_p_Build/00`–`09`. Those stay the working copies; this file is a combined snapshot of them |
| **Background** | `Docs/FIM_Recreate_Guide.md` (merged FIM guide; `Demo` conflicts in §7) |

## Sign-off (11-12-2026)

Signed off: lowercase demo_p_ prefix, seed data (Stage 8 §8.2), the two job runs (Stage 8 §8.4), the three defaults (overview §0.1). Still open before build day: overview §9 P2–P6 (email deliverability, test phone, user logins, telling the other demos owners, the Stage 7 offline check).

## Contents

- [demo_p — Lightweight FIM demo build: overview and rules](#demo_p--lightweight-fim-demo-build-overview-and-rules) — from `demo_p_Build/00_Overview.md`
- [Stage 1 — Foundation: org prep, data model, settings, guards](#stage-1--foundation-org-prep-data-model-settings-guards) — from `demo_p_Build/01_Foundation.md`
- [Stage 2 — Security, personas and account sharing](#stage-2--security-personas-and-account-sharing) — from `demo_p_Build/02_Security_and_Account_Sharing.md`
- [Stage 3 — Inventory: trunks and hospital stock, ownership, sharing, screens](#stage-3--inventory-trunks-and-hospital-stock-ownership-sharing-screens) — from `demo_p_Build/03_Inventory.md`
- [Stage 4 — ESS (Electronic Sticker Sheet), online and offline](#stage-4--ess-electronic-sticker-sheet-online-and-offline) — from `demo_p_Build/04_ESS.md`
- [Stage 5 — Per-line AD approval, back office, replenishment](#stage-5--per-line-ad-approval-back-office-replenishment) — from `demo_p_Build/05_Approvals_and_Back_Office.md`
- [Stage 6 — Audit: count, submit, tally (online and offline)](#stage-6--audit-count-submit-tally-online-and-offline) — from `demo_p_Build/06_Audit.md`
- [Stage 7 — Offline (Salesforce mobile app) and refresh](#stage-7--offline-salesforce-mobile-app-and-refresh) — from `demo_p_Build/07_Offline.md`
- [Stage 8 — Seed data, scenario job (Monday + Wednesday), reset](#stage-8--seed-data-scenario-job-monday--wednesday-reset) — from `demo_p_Build/08_Seed_and_Scenario_Job.md`
- [Stage 9 — Verification and demo script](#stage-9--verification-and-demo-script) — from `demo_p_Build/09_Verification.md`

---

## demo_p — Lightweight FIM demo build: overview and rules

| | |
|---|---|
| **Goal** | A lightweight rebuild of Penumbra FIM in the `Demo` org that shows end to end: account sharing, inventory setup and sharing (trunk + hospital), ESS with per-line AD approval for no-charge replenishment, audits with a tally, online and offline, plus a scheduled scenario job. Build and check it in **one day** |
| **Sources** | `Docs/FIM_Recreate_Guide.md` (merged guide + `Demo` conflicts §7), `Docs/Rebuil_Guide.md`, `PENUMBRA_FIM_RECREATION_GUIDE.md`, code in `PenumbraEssPackage` (reused only where noted) |
| **Specs based on** | The interview of 10-12-2026 (§0). Anything not decided there is marked **(assumed)** |
| **Status** | **Specs signed off 11-12-2026**: lowercase prefix, seed data (Stage 8 §8.2), the two job runs (§8.4) and the 3 defaults (§0.1). Batch A is being written locally and dry-run checked. **Nothing deployed**; every deploy needs a separate OK |
| **Data volume** | 5–10 records per object; about 15 stock rows in total |

### 0. Decisions from the interview (10-12-2026)

| # | Topic | Decision |
|---|---|---|
| D1 | Naming | Every API name starts with `demo_p_`; labels stay plain |
| D2 | Isolation | Our own record types, app, profiles, layouts, record pages, triggers, flows, jobs. Visit RTs `demo_p_ESS`, `demo_p_Audit` |
| D3 | Other demos' automation | One-line guards in their unmanaged triggers ignore our records (§3.1). Managed packages can't be guarded |
| D4 | Currency / price | USD only, Standard Price Book |
| D5 | Location types | Reuse existing `TRUNK` (travel stock) and `CONSIGN` (consignment); our Locations carry `demo_p_Is_Demo__c` |
| D6 | Users | **5**: TM, ATM, CS, AD (field) and one **Back Office** user (sales-ops style) holding every office role (BO, BO Admin, Recon, Recon Admin) |
| D7 | Online / offline | TM, ATM and CS work **both online and offline**. ESS is **created online only** |
| D8 | Stock model | Standard Location + ProductItem + custom object **Non Serialized Product** (`demo_p_Non_Serialized_Product__c`), holding lots and serials with expiry and quantity |
| D9 | Stock ownership and sharing | TM, ATM and CS **each own a trunk**. Each hospital and its consignment stock is **owned by the TM**. Trunks and hospital stock are shared **Read** to the other members of the same hospital account teams |
| D10 | Stock use | A unit comes off the trunk **at ESS submit** |
| D11 | Holds | **None.** Where the real system writes an integration log, the ESS shows a "Sent to SAP (simulated)" **panel line**; no log record is stored |
| D12 | Not in trunk / unknown barcode | Line allowed and **marked**; no stock taken; not replenished |
| D13 | Approval | **Per line**, lightweight: approval fields on the ESS line + an AD decision screen on the ESS. **One email to the AD per ESS** |
| D14 | Back office | PO Pending → PO Processed → ESS Closed; Discard. Replenishment ship / receive |
| D15 | Replenishment | Product Request created; Submitted → In transit → Received; Received adds stock to the trunk |
| D16 | Audit | Count and submit; **tally rows** per item: Scanned, Expected, Accounted, Recon, **Diff = Scanned + Accounted + Recon − Expected**. Expected = snapshot **at submit**. Accounted = ESS use (Stage 6). Office edits Recon; a **Run** button recalculates |
| D17 | Audit creation | Scenario job + a **Recon Admin button** on a Location |
| D18 | Bells | Back office: ESS submitted. Rep: AD decided; audit assigned; audit result; replenishment received |
| D19 | Scenario job | **2 runs: Monday and Wednesday 01:00** (org time zone America/Los_Angeles), then stops itself. Plus a "Run next scenario day" button |
| D20 | Cached data | Opening a screen refreshes its data in the background when there's network; offline or on failure, it silently keeps the cached data (§3.0) |
| D21 | Who creates an ESS | TM, ATM and CS can each create and submit an ESS from their own trunk |
| D22 | Co-owners | The creator can add **co-owners**: TM / ATM / CS on the ESS hospital's team, including the hospital owner. Co-owners are **read-only** on the ESS and **also get it offline** |
| D23 | Whose stock | Only the creator adds lines. A **"Stock from"** option on the screen picks, for each unit, the creator's trunk or a co-owner's trunk. At submit the unit comes off **that owner's** trunk |
| D24 | Replenish to | A replacement goes **back to the trunk the unit came from**, with one Product Request per destination trunk |
| D25 | PO Pending during approval | Allowed; approval only affects replenishment |
| D26 | Shared trunks offline | Trunks shared read-only with a rep are downloaded through the **offline (cacheable) controller**, so they're available offline once the screen has been opened online |
| D27 | Audit and stock | An audit **never changes stock**; Recon only explains differences |
| D28 | Accounted | Covers a unit **scanned and then used on an ESS before the audit was submitted**: `Accounted = −min(ESS use, max(0, Scanned − Expected))`. Usually 0 |

#### 0.1 Defaults chosen without an interview answer (marked **(assumed)** in the stage files)

- **Discard** doesn't put used stock back into the trunk.
- **No AD on the hospital team**: the Back Office user approves instead.
- **Removing a co-owner** is blocked while any line uses that co-owner's stock; delete or re-point those lines first.

### 1. Stages and time

Sign-off in **3 batches**: A = Stages 1–3, B = 4–6, C = 7–9.

| Stage | Spec | What it delivers | Est. |
|---|---|---|---|
| 1 | `01_Foundation.md` | Visit RTs, WorkTypes, data model, settings, switch, guards in other demos' triggers | 0.9 h |
| 2 | `02_Security_and_Account_Sharing.md` | Personas, 2 profiles, roles, permission sets, app, 5 users, account-team access | 0.6 h |
| 3 | `03_Inventory.md` | 3 trunks + 3 hospitals' stock, ownership, sharing, My Inventory / Hospital Inventory screens, silent refresh | 0.75 h |
| 4 | `04_ESS.md` | ESS create (online), co-owners + "Stock from", one Hub for online and offline, scan, lines, replenish, submit, stock use, SAP panel, lock | 1.5 h |
| 5 | `05_Approvals_and_Back_Office.md` | Per-line AD approval + email, back-office statuses, discard, ship/receive | 0.9 h |
| 6 | `06_Audit.md` | Audit count, submit, tally (Scanned/Expected/Accounted/Recon/Diff), Run button, create button | 0.9 h |
| 7 | `07_Offline.md` | Briefcase (incl. co-owned ESS), refresh rules, phone test for TM, ATM, CS | 0.9 h |
| 8 | `08_Seed_and_Scenario_Job.md` | Seed, Monday/Wednesday job, run-now button, reset | 0.75 h |
| 9 | `09_Verification.md` | Per-persona checks, demo run-through | 0.5 h |
| | | **Total** | **≈ 7.7 h** |

**Where the time goes:**
- Writing the code and metadata takes ≈ 2 h.
- Deploying, tests and fixes take ≈ 2.6 h. `Demo` reports itself as a production Enterprise Edition org (a trial), so we plan for every Apex deploy to need tests and ≥ 75% coverage, and for the guard edits to pass the other demos' tests. In practice the dry runs here ran **0 tests**, even with RunSpecifiedTests. The cause isn't confirmed (possibly trial-org behaviour), so real deploys still pass RunSpecifiedTests, and we check the test count in the result.
- Checking takes ≈ 2.6 h: logging in as 5 users, approving, and phone tests in airplane mode.
- Overlapping the work (write batch N+1 while you check batch N) brings it to about **6.5 h**.

**Stretch items** (cut first if the day runs long):
- ESS PDF
- Signature capture
- Back-office-created ESS

`Demo` is a **trial org that expires on 2027-01-01**.

### 2. Naming rules (`demo_p`)

`demo_p` is a **naming prefix**, not a registered namespace. Every **API name** we create starts with `demo_p_`. **Labels** visible to users are normal words.

| Kind | API name pattern | Example (label in brackets) |
|---|---|---|
| Custom object | `demo_p_<Name>__c` | `demo_p_Non_Serialized_Product__c` (Non Serialized Product) |
| Field on any object | `demo_p_<Name>__c` | `Visit.demo_p_ESS_Status__c` (ESS Status) |
| Record type | `demo_p_<Name>` | `Visit.demo_p_ESS` (ESS) |
| Apex class / trigger | `demo_p_<Name>` | `demo_p_EssSubmitService`, `demo_p_VisitTrigger` |
| LWC | `demo_p_<camelName>` | `demo_p_essHub` |
| Flow | `demo_p_<Name>` | `demo_p_ESS_Back_Office_Action` |
| Permission set / custom permission | `demo_p_<Name>` | `demo_p_TM` (Territory Manager), `demo_p_Back_Office` |
| Profile (name is its label) | `demo_p <Name>` | `demo_p Field User` |
| Role | `demo_p_<Name>` | `demo_p_AD` (Area Director) |
| App, tab, record page, layout | `demo_p_<Name>`; layout `<Object>-demo_p <Name>` | `demo_p_Field_Inventory` (Field Inventory), `Visit-demo_p ESS Layout` |
| Group | `demo_p_<Name>` | `demo_p_Field_Offline` |
| Custom setting | `demo_p_<Name>__c` | `demo_p_Settings__c` |
| Scheduled job name | `demo_p <what>` | `demo_p Scenario Job` |
| Picklist **values** | Business words, no prefix | `Evaluation - No Charge`, `PO Pending` |

**Limits:**
- API names are at most 40 characters, so 33 are left after `demo_p_`.
- No double underscore inside a name.
- LWC folder names start lowercase.

### 3. Isolation from other demos in `Demo`

| Object | Isolation key |
|---|---|
| Account | RT `demo_p_Hospital` |
| Visit | RT `demo_p_ESS`, `demo_p_Audit` |
| Order | RT `demo_p_ESS` |
| OrderItem | Parent Order RT |
| Product2 | RT `demo_p_Device` |
| ProductRequest / ProductRequestLineItem | RT `demo_p_Replenishment` |
| Location | `demo_p_Is_Demo__c = true` (types `TRUNK` / `CONSIGN` are shared with other demos) |
| ProductItem | Parent Location's flag |
| Custom objects | All ours |

**How each overlap kind is isolated:**

| Overlap | Isolation |
|---|---|
| Layouts | Ours, assigned to our 2 profiles (× our RTs); other demos' layouts never edited |
| Record pages | Ours, activated for our app × our profiles (× our RTs) |
| App, profiles | Our own |
| Triggers | Ours filter to our records first and check `demo_p_Settings__c.demo_p_Triggers_On__c` |
| Flows | Ours, entry criteria include our RT |
| Scheduled jobs | Ours, named `demo_p …`, stop themselves |
| Picklists | Only values added; nothing renamed or removed |

#### 3.0 Cached data

Screens open from cache. With network they refresh silently in the background (which also updates the offline copy). Without network, or if a refresh fails, they keep the cached data and show its age. A refresh error never reaches the user, never affects other screens, and never touches offline drafts. Details in Stage 7 §7.3.

#### 3.1 Guards in other demos' automation (ignore our records)

A guard returns early when **every** record in the trigger batch is ours. Our screens and services never mix our records with others in one save. A mixed batch keeps the old behaviour, which is safe.

```apex
public without sharing class demo_p_OtherDemoGuard {
    // true when every record is ours: Visit/Order/Account by RT DeveloperName 'demo_p_*';
    // Location by demo_p_Is_Demo__c; ProductItem by its parent Location (one cached query)
    public static Boolean allOurs(List<SObject> recs) { ... }
}
```

| Other demo's automation | Edit |
|---|---|
| `VisitTrigger`, `PopulateVisitAmount` (Visit) | First line: `if (demo_p_OtherDemoGuard.allOurs(Trigger.isDelete ? Trigger.old : Trigger.new)) return;` |
| `VisitorTrigger` (Visitor) | None: we don't use Visitor (co-owners use our own object) |
| `fa_Location_Trigger` (Location), `fa_ProductItem_Trigger` (ProductItem) | Same line. Needed because we reuse `TRUNK`/`CONSIGN` |
| `fa_LotItem_Trigger` (SerializedProduct) | None: we don't use SerializedProduct |
| Flow `Demo_Order_Default_Billing_Day` | Entry condition `RecordType.DeveloperName != 'demo_p_ESS'` |
| Other Visit flows | None: they already require Surgical Event / Cycle Count / Credit / Rebill |
| SBQQ, blng, vlocity_ins triggers | **Managed, can't be edited**; no per-user bypass found. Tested first in Stage 4 |

**Deploy:** use `RunSpecifiedTests` = our guard test + the other demos' tests for those triggers. **Tell the owners of those demos.** If `demo_p` is removed, take the guard lines out first.

### 4. Personas and users

| Persona (permission set) | Demo user | Role | Profile | Online / offline |
|---|---|---|---|---|
| TM, Territory Manager (`demo_p_TM`) | TM | `demo_p_TM` | `demo_p Field User` | Both |
| ATM, Associate TM (`demo_p_ATM`) | ATM | `demo_p_ATM` | `demo_p Field User` | Both |
| CS, Clinical Specialist (`demo_p_CS`) | CS | `demo_p_CS` | `demo_p Field User` | Both |
| AD, Area Director (`demo_p_AD`) | AD | `demo_p_AD` (parent of TM/ATM/CS) | `demo_p Field User` | Online (approvals) |
| BO, BO Admin, Recon, Recon Admin (`demo_p_BO`, `demo_p_BO_Admin`, `demo_p_Recon`, `demo_p_Recon_Admin`) | **Back Office** (one user, all four) | `demo_p_Back_Office` | `demo_p Office User` | Online |

The 4 office permission sets stay separate, so a second office user could be split later without rework.

### 5. Scope

**In:**
- Account access through account teams
- 3 trunks + hospital stock with ownership, sharing and expiry bands
- ESS (create online; co-owners; "Stock from" per line; fill and submit online or offline; scan / catalogue / manual; reason for charge; replenish; stock use at submit; SAP panel; lock)
- Per-line AD approval + email
- Back-office statuses, discard, ship / receive
- Audit (count, submit, tally, Run, Recon edit, create button, overdue)
- Bells
- Scenario job + reset
- Silent refresh

**Out:**
- Holds
- Integration log records, app log records, notification CMDT
- Sharing batches
- SAP / Boomi
- PEN pricing
- Recon engine / ERP / exchanges
- Explain step
- Split ESS
- Additional / ad-hoc rep audits
- New shipping address
- Expiry emails
- Reports and dashboards (list views instead)
- CAD

### 6. Org-wide changes that need sign-off

| Change | Effect on other demos |
|---|---|
| First record types on **Visit** | Visit gets a `RecordTypeId` field; other profiles aren't given our RTs, so they keep creating Master Visits |
| New WorkTypes `Electronic Sticker Sheet`, `Inventory Audit` | Additive |
| `TeamMemberRole` values `TM`, `ATM`, `CS`, `AD` | Additive; they also show in **opportunity** team roles (same value set) |
| One-line guards in 4 of their triggers + 1 flow entry condition | Their behaviour on their records is unchanged |
| 5 users; Mobile Offline PSL for TM, ATM, CS (3 of the 6 free) | Uses licences |

### 7. How a batch is built and accepted

1. Build under `force-app/demo_p/` in this project. The guard edits live **outside `force-app`** in `demo_p_deploy/guards_mdapi/`, so a plain project deploy can never push them. `node demo_p_deploy/build_package.js <outDir>` builds one combined package (our code + guards) for the dry run and the real deploy. `manifest/demo_p_batchA.xml` lists our part.
2. `sf project deploy start --dry-run` against `Demo`; fix until clean. Here the dry runs ran no Apex tests (cause not confirmed), so "dry run clean" only means metadata and code are valid. Tests run right after the deploy (`sf apex run test`); the real deploy still passes RunSpecifiedTests and we check the test count.
3. **Ask for sign-off**, then deploy.
4. Run the stage's acceptance checks; record results in `09_Verification.md`.

### 8. Reuse from `PenumbraEssPackage` (copied and renamed, never deployed as-is)

| From | To |
|---|---|
| `pim_Gs1Parser` / `pim_essLibGs1` | `demo_p_gs1` (GS1 AI 01/10/17/21) |
| `pim_DuplicateLotDetector` | inside `demo_p_scanLib` |
| `PIM_EssGtin` rule | inside `demo_p_ProductService` (14 → 12-digit GTIN) |
| Expiry banding in `pim_essMyInventoryOnline` | `demo_p_inventoryList` |
| `pim_essUi*` leaves | `demo_p_ui*` |
| `pim_essApprovalDecision` (layout idea only) | `demo_p_essApprovalDecision` |
| `PIM_ESSLock` rule | `demo_p_EssLock` |
| Recon row fields (`Accounted_For__c`, `Diff__c`) | Tally fields on `demo_p_Scan_Line__c` |

### 9. Before build day (prerequisites and open checks)

| # | Item | Who | Status |
|---|---|---|---|
| P1 | Naming case: **lowercase `demo_p_`** confirmed 11-12-2026 | You | Done |
| P2 | **Email deliverability** in `Demo` (Setup → Deliverability) must be *All email*, or the AD approval email (D13) is silently dropped. It can't be read by a query, so check it in Setup | You / admin | Open |
| P3 | A phone (iOS or Android) with the Salesforce mobile app, for the Stage 7 offline test as TM, ATM and CS | You | Open |
| P4 | Demo users' email goes to the admin who runs the seed. That person resets the 5 passwords, or uses *Login As* | You / admin | Open |
| P5 | Tell the owners of the other demos about the 4 trigger guards and 1 flow condition (§3.1) before Stage 1 is deployed | You | Open |
| P6 | Can the offline download follow the links from co-owner to ESS to lines? (Stage 7 §7.4.) If not, co-owners open the ESS once online first | Build, Stage 7 | Open |
| P7 | `sf` CLI is signed in to `Demo` (already used for the read-only checks) | — | Done |
| P8 | Licences: 454 Salesforce, 59 Industries Visit, 6 Mobile Offline free; Visit, Order, Location, ProductItem and ProductRequest OWD Private (checked 10-12-2026) | — | Done |

---

## Stage 1 — Foundation: org prep, data model, settings, guards

**Batch:** A. **Depends on:** nothing. **Estimate:** 0.9 h. **Decisions:** D1–D5, D8, D11, D13, D16 (`00_Overview.md` §0).

### 1.1 Goal

- Additive org changes.
- A data model with only the fields a screen, rule or job uses.
- One settings record.
- The guards in other demos' triggers.

### 1.2 Org prep

| # | Step | Check |
|---|---|---|
| 1 | Visit record types `demo_p_ESS` (ESS), `demo_p_Audit` (Audit), deployed first | Describe Visit shows `RecordTypeId` + both RTs |
| 2 | WorkTypes `Electronic Sticker Sheet`, `Inventory Audit` (insert by script) | Ids stored in settings |
| 3 | `AccountTeamMember.TeamMemberRole` values `TM`, `ATM`, `CS`, `AD` | Describe shows them |
| 4 | Custom notification type `demo_p_Field_Inventory` (desktop + mobile) | Exists |
| 5 | Currency: none (USD, already corporate). Location types: none (reuse `TRUNK`, `CONSIGN`) | — |

### 1.3 Data model: fields on standard objects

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

### 1.4 Custom objects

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

### 1.5 Reason-for-charge values (`OrderItem.demo_p_Reason__c`)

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

### 1.6 Shared Apex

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

### 1.7 Guards in other demos' code

1. Retrieve `VisitTrigger`, `PopulateVisitAmount`, `fa_Location_Trigger`, `fa_ProductItem_Trigger`, and flow `Demo_Order_Default_Billing_Day`.
2. Find their test classes (Tooling `ApexCodeCoverageAggregate`).
3. Add the guard line / entry condition.
4. Deploy with `RunSpecifiedTests` (our guard test + their tests). If one of their tests already fails before our change, record it and agree with the owner first.

### 1.8 Acceptance

- [ ] Dry run clean; deployed after sign-off.
- [ ] Visit RTs exist; WorkType Ids in settings.
- [ ] Guards deployed and the other demos' tests pass.
- [ ] Switch off: a test Visit with our RT runs none of our code.
- [ ] Guard on: insert a Visit with our RT; no `ProcedurePricingDiscrepancyQueueable` job is queued.

### 1.9 What the batch A dry runs showed (11-12-2026)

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

---

## Stage 2 — Security, personas and account sharing

**Batch:** A. **Depends on:** Stage 1. **Estimate:** 0.6 h. **Decisions:** D6, D7, D9.

### 2.1 Goal

- 5 demo users with the least access that makes the demo work.
- Our own app, profiles, layouts and record pages.
- **Hospital access comes only from account teams**, with no sharing code.

### 2.2 How it works

| Who | Sees which hospitals | Mechanism |
|---|---|---|
| TM | Hospitals they own (all 3) | Owner. **Hospitals are owned by the TM** (D9) |
| ATM, CS | Hospitals where they're on the account team | `AccountTeamMember.AccountAccessLevel = Read` |
| AD | Everything the TM/ATM/CS see | Role hierarchy (`demo_p_AD` is the parent of `demo_p_TM`, `demo_p_ATM`, `demo_p_CS`) |
| Back Office | All our hospitals, read | Owner-based sharing rule: owned by role-and-subordinates `demo_p_AD` → Read to role `demo_p_Back_Office` |
| Anyone else in `Demo` | None of ours | Account OWD is already Private |

**Demo moment:** remove the ATM from Hospital B's team. The ATM loses B, B's consignment stock, and the TM's trunk (Stage 3) straight away.

### 2.3 Build

**Roles** (new, top level):
- `demo_p_AD`
  - `demo_p_TM`, `demo_p_ATM`, `demo_p_CS`
- `demo_p_Back_Office`

**Profiles** (new custom profiles created from metadata with the Salesforce licence, not clones of Standard User; after deploy, check that the standard tabs Visit, Account, Location and Product Request show. If not, add tab settings to `demo_p_Base`):

| Profile | Users | Holds |
|---|---|---|
| `demo_p Field User` | TM, ATM, CS, AD | Login, default app, RT visibility (our RTs, default `demo_p_*`), our layouts |
| `demo_p Office User` | Back Office | Same, office layouts |

Object and field access lives in the permission sets.

**Permission sets:**

| Permission set | Access | Custom permission |
|---|---|---|
| `demo_p_Base` (all) | Read: Account, Product2, PricebookEntry, Location, ProductItem, Non Serialized Product, Visit, Order, OrderItem, ProductRequest, Audit Line, ESS Co-Owner; Apex/LWC/tabs | — |
| `demo_p_TM` | Visit CRE; Order CRE; OrderItem CRED; Audit Line CRED; ProductRequest CR; own stock RE | `demo_p_Field_Rep` |
| `demo_p_ATM`, `demo_p_CS` | Same as TM: they own a trunk and can create ESSs (D21) | `demo_p_Field_Rep` |
| `demo_p_AD` | TM read + approval decision screen | `demo_p_Approver` |
| `demo_p_BO` | View All: Visit, Order, OrderItem, ProductRequest, Location, ProductItem, Non Serialized Product; edit ESS status | `demo_p_Back_Office` |
| `demo_p_BO_Admin` | BO + discard, run scenario, reset | `demo_p_Admin` |
| `demo_p_Recon` | View All: Visit (audit), Audit Line; edit Recon | `demo_p_Recon` |
| `demo_p_Recon_Admin` | Recon + create audits (Location button) | `demo_p_Recon_Admin` |

The **Back Office** user gets `demo_p_Base` + the 4 office sets.

**Licences:**
- Industries Visit PSL for all 5.
- **Mobile Offline App Plus** for TM, ATM, CS (3 of 6 free).

**App** `demo_p_Field_Inventory` (*Field Inventory*):

| Tab | Field users | Back Office |
|---|---|---|
| My Inventory | ✓ (own trunk only; AD has none) | — (tab hidden) |
| Hospital Inventory | ✓ | — (tab hidden) |
| Visits (ESS / Audit list views) | ✓ | ✓ |
| Accounts, Locations, Non Serialized Products, Product Requests | ✓ | ✓ |
| Scenario (run next day, reset) | — | ✓ |

**Layouts and record pages** (ours only):
- Layouts built in batch A: `Visit-demo_p ESS Layout`, `Visit-demo_p Audit Layout`, `Location-demo_p Location Layout`, `Account-demo_p Hospital Layout`, plus layouts for our 3 objects. `Order-demo_p ESS Layout` and `OrderItem-demo_p ESS Line Layout` come with Stage 4.
- Record pages built in batch A: `demo_p_Location_Page` and `demo_p_Hospital_Page`, activated for our app × our profiles (× RT for Hospital). `demo_p_Visit_ESS_Page` comes with Stage 4 and `demo_p_Visit_Audit_Page` with Stage 6, because they hold the Hubs. The Visit list views come with Stages 4–6 as well.

### 2.4 Acceptance

- [ ] TM sees A, B, C.
- [ ] ATM sees B only; CS sees A only.
- [ ] Remove ATM from B: B is gone for the ATM.
- [ ] AD sees all three; Back Office sees all three read-only.
- [ ] A non-demo user sees none of them.
- [ ] Our users land in Field Inventory; other demos' layouts and pages are unchanged.

---

## Stage 3 — Inventory: trunks and hospital stock, ownership, sharing, screens

**Batch:** A. **Depends on:** Stages 1–2. **Estimate:** 0.75 h. **Decisions:** D5, D8, D9, D20.

### 3.1 Goal

- **Every field rep (TM, ATM, CS) owns a trunk.**
- Each hospital's consignment stock is owned by the TM.
- Stock is shared Read through account teams, with no batches.
- Two screens show the stock with expiry bands and refresh silently.

### 3.2 How it works

```
Location TRUNK  (demo_p_Rep__c = TM | ATM | CS)          owner = that rep
Location CONSIGN (demo_p_Account__c = hospital)          owner = the hospital's owner (TM)
   └─ ProductItem (one per product)                      owner = Location owner; QuantityOnHand = Σ stock rows
        └─ Non Serialized Product (lot or serial, expiry, quantity)   owner = Location owner
```

**Ownership** (`demo_p_InventoryService`, in our Location / ProductItem / stock triggers):
- Our `TRUNK` and `CONSIGN` Locations are set as inventory locations (`IsInventoryLocation`), which ProductItem requires.
- A `TRUNK` is owned by its `demo_p_Rep__c`.
- A `CONSIGN` is owned by the owner of `demo_p_Account__c`.
- ProductItem and stock rows follow their Location's owner.
- A ProductItem is created automatically the first time stock of that product lands at that Location.
- `QuantityOnHand` = Σ `demo_p_Quantity__c`.

**Stock rule:**
- A row is in stock when quantity > 0.
- Expiry band: `Expired` (date passed), `Expiring` (≤ 90 days), `OK`.

**Sharing** (`demo_p_InventorySharingService`, synchronous, Manual row cause, **Read**), per D9:

| Stock | Shared Read to |
|---|---|
| A rep's `TRUNK` (+ ProductItems + stock rows) | Every other user who is on **at least one same hospital account team** as the trunk's owner. The hospital's owner (TM) counts as a team member |
| A hospital's `CONSIGN` (+ children) | Every account team member of that hospital except the owner |
| Everything | AD through role hierarchy; Back Office through View All |

Recompute = delete our Manual shares on the affected Locations and children, then re-insert. It runs on `AccountTeamMember` insert/delete and on Location / stock insert or owner change. That's under 100 rows.

**Seed teams (Stage 8) give this picture:**

| User | Own trunk | Sees trunk of | Sees hospital stock |
|---|---|---|---|
| TM | TM trunk | ATM (B), CS (A) | A, B, C (owner) |
| ATM | ATM trunk | TM (B) | B |
| CS | CS trunk | TM (A) | A |

ATM and CS don't share a hospital, so they don't see each other's trunk. That's the isolation story.

### 3.3 Build

| Component | Kind | Notes |
|---|---|---|
| `demo_p_LocationTrigger` | Trigger | Filter `demo_p_Is_Demo__c`. Before: owner. After: sharing |
| `demo_p_ProductItemTrigger` | Trigger | Filter: our Locations. Before insert: owner |
| `demo_p_StockTrigger` | Trigger on Non Serialized Product | Before: owner, ProductItem link. After: quantity, sharing |
| `demo_p_AccountTeamMemberTrigger` | Trigger | Filter: Account RT `demo_p_Hospital`. After insert/delete: recompute that hospital's `CONSIGN` and the trunks of all its team members |
| `demo_p_InventoryService` | Apex | Owners, ProductItem link, quantity |
| `demo_p_InventorySharingService` | Apex (`without sharing`, only writes shares) | `recompute(Set<Id> locationIds)` |
| `demo_p_InventoryController` | Apex, `with sharing`, cacheable | `getTrunks()` (own + shared, own first, with stock rows and in-transit counts; this is also how **shared trunks reach the phone offline**, D26) and `getHospitals()` (each visible hospital with its consignment stock). One call per tab, so one cached answer covers the whole tab offline. Each answer has `servedAt` |
| `demo_p_inventoryList` | LWC leaf | Grouped by product: lot/serial, expiry, qty; an *Expired* tag only on expired rows (no OK / Expiring tags); filter chips **All / Expired** only. Expiring is still computed (band field, Stage 7 notifications) but not shown on these screens |
| `demo_p_trunkInventory` | LWC tab, label **My Inventory** | The user's **own trunk only**, no picker (trunks shared with co-workers are not shown here; sharing is used by ESS 'Stock from'). Expired count only. Same for every user, no picker: AD (no trunk) sees *You don't have a trunk.* |
| `demo_p_hospitalInventory` | LWC tab | Hospital picker (hospitals the user can see) → Expired count → list |
| `demo_p_refreshLib`, `demo_p_uiDataAge` | LWC module + leaf | Silent refresh on open / reconnect / tap, data-age chip (Stage 7 §7.3) |

Tab access: both tabs come from permission sets **TM, ATM, CS, AD** (not `demo_p_Base`), so **Back Office doesn't see them**.

**Not handled (assumed fine for the demo):** if a hospital changes owner after seeding, its `CONSIGN` Location keeps the old owner.

**Overlap:** `fa_Location_Trigger` and `fa_ProductItem_Trigger` would act on `TRUNK`/`CONSIGN`. The Stage 1 guards make them skip our records.

### 3.4 Acceptance

- [ ] TM, ATM and CS each own a trunk; their stock rows are owned by them.
- [ ] My Inventory shows only the user's own trunk. (Sharing: TM can read ATM's and CS's trunks; ATM can't read CS's and vice versa — checked with scripts/apex/demo_p_check_access.apex.)
- [ ] Remove ATM from B: the ATM loses the TM trunk and B's stock; the TM loses the ATM trunk.
- [ ] Bands: rows dated yesterday / +30 / +200 get band Expired / Expiring / OK (record field); the screens tag only Expired.
- [ ] Back Office has no My Inventory / Hospital Inventory tabs; AD sees both, with *You don't have a trunk.* on My Inventory.
- [ ] No `LocationShare` rows from the `fa_*` triggers on our Locations.
- [ ] Change a quantity on desktop; the rep's tab refreshes on open (chip *Updated*).

---

## Stage 4 — ESS (Electronic Sticker Sheet), online and offline

**Batch:** B. **Depends on:** Stages 1–3. **Estimate:** 1.5 h. **Decisions:** D7, D10–D13, D18, D20.

### 4.1 Goal

A field rep (TM, ATM or CS) records the units used at a hospital, one line per unit, from their own trunk. They set a reason for charge, ask for replacements, and submit. On submit the server:
- takes the stock off
- marks lines not found in the trunk
- prices the lines
- sends no-charge replenishment lines to the AD (Stage 5)
- raises replenishment for the rest
- writes the "Sent to SAP (simulated)" panel

**One Hub component serves online and offline.** It reads only through LDS and cacheable `@wire` Apex, and writes only through `lightning/uiRecordApi`, which become offline drafts. All business logic runs on the server **when the status changes**, so a live submit and an offline sync behave the same. **There are no holds** (D11).

### 4.2 Life cycle

```
New ──first line──► Incomplete ──Submit──► Submitted ──► PO Pending ──► PO Processed ──► ESS Closed
                                                       (back office, Stage 5)          Discard (BO Admin, any time)
Per-line approval runs alongside (Stage 5): Visit.demo_p_Approval_Lines_Pending__c > 0 while the AD hasn't decided.
```

### 4.3 How it works

1. **Create (online only, D7).** Action *New ESS* on a hospital (or the *New ESS* list button) opens `demo_p_essCreate`.
   - The rep picks one of their visible hospitals and, optionally, **co-owners** (D22). The picker is a multi-select of TM / ATM / CS on that hospital's team, including the hospital owner, but not the rep.
   - The component inserts a Visit with:
     - RT `demo_p_ESS`, `VisitTypeId` = ESS WorkType
     - `AccountId` = hospital, `PlaceId` = **the rep's own trunk**
     - `PlannedVisitStartTime` = now, status `New`
   - The same call inserts one `demo_p_ESS_Co_Owner__c` per co-owner.
   - **Server (`demo_p_EssCoOwnerTrigger` → `demo_p_EssSharingService`)** gives each co-owner **Read** on the Visit and its Order (Manual share; the lines follow the Order). The shares are removed when the row is deleted. Co-owners can be added or removed from the ESS page while it is `New`/`Incomplete`. A co-owner can't be removed while a line uses their stock **(assumed)**.
   - **Server (`demo_p_VisitTrigger` after insert)** creates an Order: RT `demo_p_ESS`, `Draft`, today, **Standard Price Book**, USD, `demo_p_Visit__c`. It links it back on `Visit.demo_p_Order__c`.
2. **Hub** (`demo_p_essHub`; Visit quick action *Open ESS* + on the ESS record page): steps **Products**, **Lines & Replenish**, **Review & Submit**. When the status isn't `New`/`Incomplete` it's read-only. It refreshes silently on open (Stage 7 §7.3).
3. **Add products** (`demo_p_essAddProducts`):
   - **Capture**: camera (`getBarcodeScanner`, phone); Bluetooth wedge or keyboard (focused input + Enter); manual (catalogue picker, or catalogue number + lot/serial).
   - **"Stock from"** selector at the top of the screen (D23): *My trunk* (default) or a co-owner's trunk. Each new line records `demo_p_Stock_Owner__c`. Only the **creator** adds lines; co-owners see the Hub read-only.
   - **GS1 parse** (`demo_p_gs1`): 01 GTIN (14 → 12), 10 lot, 17 expiry, 21 serial. Product by GTIN or catalogue number from the primed catalogue. Stock match in the primed rows of **the selected trunk**.
   - **Unknown barcode**: line on the `UNKNOWN` product with the raw text in the lot field (D12).
   - **Duplicates**: same serial twice is blocked; same lot twice shows a warning.
   - Each unit is one `OrderItem` via `createRecord`:
     - `OrderId`, `PricebookEntryId`, `Quantity = 1`, `UnitPrice` = list price
     - lot / serial / expiry, `demo_p_Stock__c` if matched
     - reason `Invoice at Best Price - Charge`, `demo_p_Client_Key__c` (UUID)
   - On the first line the Hub sets `Incomplete` and `demo_p_Started_Offline__c = !navigator.onLine`.
4. **Lines & Replenish** (`demo_p_essLines`): lines from LDS `getRelatedListRecords` on the Order, so offline drafts show.
   - Per line: reason, *Replenish* toggle, delete.
   - Badges: *Needs AD approval* (replenish + one of the 3 reasons); *Not in trunk* (no matching stock row in the primed trunk; replenish is switched off for it).
5. **Review & Submit** (`demo_p_essReview`): units, charge total, lines needing approval, lines not in trunk. **Submit** = `updateRecord` Visit: status `Submitted`, `demo_p_Submitted_Offline__c = !navigator.onLine`.
6. **Server: `demo_p_EssSubmitService.submit(visitIds)`.** Called by `demo_p_VisitTrigger` when the status becomes `Submitted` from `New`/`Incomplete`. It runs in one transaction:
   1. Stamp `demo_p_Submitted_On__c`.
   2. **Stock recheck**: per line, find a row in **the trunk of `demo_p_Stock_Owner__c`** with the same product + lot/serial and quantity > 0. Found: link `demo_p_Stock__c`. Not found: `demo_p_Not_In_Stock__c = true`, `demo_p_Replenish__c = false` (D12).
   3. **Consume** (D10): each linked row quantity − 1, in whichever trunk it sits. The service is `without sharing`, because the creator only has Read on a co-owner's trunk. ProductItem follows.
   4. **Price**: no-charge reasons → `UnitPrice = 0`.
   5. **Approval split** (D13): replenish lines with an approval reason → `demo_p_Approval_Status__c = Pending`; others → `Not Required`.
      - `Visit.demo_p_Approval_Lines_Pending__c` = count of Pending lines.
      - `Visit.demo_p_Approver__c` = the hospital team member with role `AD`, else the Back Office user (settings).
      - If count > 0: **one email to the AD** (template `demo_p_ESS_Approval_Needed`: hospital, rep, pending lines, link to the ESS).
   6. **Replenishment** (D24): replenish lines that are `Not Required` are grouped by stock owner. Each group gets one `ProductRequest` (RT `demo_p_Replenishment`, `Submitted`, **destination = that owner's trunk**, `demo_p_Visit__c`) with one line per unit. The approved lines follow later (Stage 5).
   7. **SAP panel** (D11): append to `demo_p_SAP_Log__c`, one line per would-be log:
      - `10:42  Billing log created — 3 charge lines`
      - `10:42  Demo stock log created — 1 line` (Demo In Field lines)
      - `10:42  Replenishment log created — PR-0012 (2 lines)`
      - `10:42  Waiting for AD approval — 1 line`
   8. **Bell to Back Office**: "ESS submitted — <hospital> — <rep>" (D18).
7. **Lock** (`demo_p_EssLock`, in the Visit and OrderItem triggers): when the ESS status isn't `New`/`Incomplete`, line insert/update/delete and Visit edits fail with *"This ESS is submitted. Ask back office to change it."*
   - Exempt: custom permission `demo_p_Back_Office` / `demo_p_Approver` (approval fields only), and our services (static bypass).
8. **SAP panel display** (`demo_p_essSapPanel`, ESS record page): read-only card *Sent to SAP (simulated)* listing the lines of `demo_p_SAP_Log__c`. It comes from an LDS read, so it works offline after sync.

### 4.4 Build

| Component | Kind |
|---|---|
| `demo_p_VisitTrigger` + `demo_p_VisitTriggerHandler` | Trigger (routes ESS RT → ESS services, Audit RT → Stage 6) |
| `demo_p_OrderItemTrigger` | Trigger (Order RT filter): lock, no-charge price, client-key dedupe |
| `demo_p_EssService` | Apex: Order on Visit insert, status helpers, SAP log append |
| `demo_p_EssSubmitService` | Apex: §4.3 step 6 |
| `demo_p_EssLock` | Apex |
| `demo_p_EssController` | Apex, `with sharing`, cacheable: `getEssContext(visitId)`, which returns Visit, Order, co-owners, **stock rows of the creator's and each co-owner's trunk** (readable because they share the hospital team), catalogue (PBE Id + price), reasons, `servedAt` |
| `demo_p_EssCoOwnerTrigger` + `demo_p_EssSharingService` | Co-owner Read shares on Visit + Order (insert/delete) |
| `demo_p_essCoOwners` | LWC card on the ESS page: list, add, remove (creator, online, while open) |
| `demo_p_EssCreateController` | Apex (online): `getMyHospitals()`, `createEss(accountId)` |
| `demo_p_essCreate`, `demo_p_essHub`, `demo_p_essAddProducts`, `demo_p_essLines`, `demo_p_essReview`, `demo_p_essSapPanel` | LWC |
| `demo_p_scanLib` (+ `demo_p_gs1`), `demo_p_ui*`, `demo_p_refreshLib` | LWC modules / leaves |
| `demo_p_ESS_Approval_Needed` | Email template (folder `demo_p_Templates`) |
| Quick actions `Visit.demo_p_Open_ESS`, `Account.demo_p_New_ESS` | On our layouts |
| Visit list views | My ESS – Open; My ESS – Submitted |

### 4.5 First test of the stage (managed packages, guide §7.2 C5)

As TM, create an ESS and add 1 line. CPQ, Billing and Vlocity triggers and Billing validation rules run on OrderItem and can't be guarded. If a Billing rule fails, fill the Billing fields it needs on our 6 products; don't change their rules.

### 4.6 Acceptance

- [ ] TM creates an ESS at A: Order (Draft, Standard Price Book) linked.
- [ ] Scan 2 known units + 1 unknown: 3 lines, `Incomplete`. Same serial again is blocked.
- [ ] One line `Evaluation - No Charge` + replenish, one `Invoice…` + replenish.
- [ ] Submit:
  - known rows −1
  - unknown line marked *Not in trunk*, not replenished
  - no-charge line price 0 and `Pending`
  - AD gets one email
  - PR raised for the charge line
  - SAP panel shows 4 lines
  - Back Office gets the bell
- [ ] TM can't edit lines after submit; Back Office can.
- [ ] ATM and CS can create and submit an ESS from their own trunks.
- [ ] TM creates an ESS at A with co-owner CS:
  - CS sees it read-only and can't add lines.
  - TM adds one unit with *Stock from: CS trunk*.
  - At submit the CS trunk row drops by 1, and its replacement PR has the **CS** trunk as destination.
- [ ] The co-owner picker offers only A's team field reps (CS). The AD is not offered because they aren't a field rep.

---

## Stage 5 — Per-line AD approval, back office, replenishment

**Batch:** B. **Depends on:** Stage 4. **Estimate:** 0.9 h. **Decisions:** D13–D15, D18.

### 5.1 Goal

- The AD decides **each line** that asks for free replacement stock.
- The Back Office user moves ESSs to closed.
- Replenishment ships and arrives in the trunk.

No approval process, no approval object, no orchestration: fields on the line + one screen + one email.

### 5.2 Per-line approval: how it works

| | |
|---|---|
| Needs approval | Line with replenish on and reason `Opened/Unused - No Charge`, `Demo In Field (Non-sterile use)` or `Evaluation - No Charge`, found in the trunk |
| Set at submit | `demo_p_Approval_Status__c = Pending`; Visit `demo_p_Approval_Lines_Pending__c`, `demo_p_Approver__c` (Stage 4) |
| AD is told | **One email per ESS** at submit (Stage 4); list view *ESS – Awaiting my approval* (`demo_p_Approval_Lines_Pending__c > 0`; the AD sees team ESSs through the hierarchy) |
| AD decides | On the ESS record page, card **`demo_p_essApprovalDecision`** (shown to `demo_p_Approver` / `demo_p_Back_Office` while lines are pending): one row per pending line (product, lot/serial, reason, rep), **Approve / Reject** and an optional comment, then *Save decisions*. Lines can be decided in more than one sitting. Online only (the AD works online) |
| Server | `demo_p_EssApprovalController.decide(visitId, List<Decision>)` → `demo_p_EssApprovalService`: |
| | • Approved: status `Approved`; added to a replenishment (new `ProductRequest` per destination trunk, which is the trunk of the line's stock owner, D24); SAP panel line `Replenishment log created — PR-0013 (n lines, approved by AD)` |
| | • Rejected: status `Rejected`, `demo_p_Replenish__c = false`, comment kept; SAP panel line `Replenishment not requested — n lines rejected by AD` |
| | • Recount `demo_p_Approval_Lines_Pending__c`. When it reaches 0: **bell to the rep** "AD decided: x approved, y rejected" (D18) |
| Fallback | No AD on the hospital team: the Back Office user is the approver **(assumed)** |

### 5.3 Back office: how it works

**Visit list views (ESS RT):**
- ESS – Submitted
- ESS – Awaiting approval
- ESS – PO Pending
- ESS – Closed & Discarded

**One action** `Visit.demo_p_Back_Office_Action` opens screen flow `demo_p_ESS_Back_Office_Action`. It shows only the choices valid now:

| Choice | Allowed when | Does |
|---|---|---|
| Mark PO Pending | `Submitted` | Status → `PO Pending`; SAP panel `PO requested` |
| Mark PO Processed | `PO Pending` | Status → `PO Processed`; SAP panel `PO processed (simulated SAP confirmation)` |
| Close ESS | `PO Processed` | Status → `ESS Closed` |
| Discard (`$Permission.demo_p_Admin`) | Any status | Status → `Discard`; pending lines → `Not Required`; stock is **not** restored (said on the screen) **(assumed)** |

Moving to PO Pending while lines still wait for the AD is allowed (D25), because approval only affects replenishment.

### 5.4 Replenishment: how it works (D15)

```
ProductRequest (demo_p_Replenishment)  Submitted ──Ship──► In Progress ("In transit") ──Receive──► Received
                                                                       └─► new Non Serialized Product row(s) in the rep's trunk
```

- Action `ProductRequest.demo_p_Replenishment_Action` opens screen flow `demo_p_Replenishment_Action` (Ship / Receive). The scenario job does the same (Stage 8).
- **Receive** (`demo_p_ReplenishmentService.receive`):
  - one stock row per line in the destination trunk: lot `R<yyMMdd><nnn>` (serialized: serial `S<yyMMdd><nnn>`; no hyphens), expiry today + 365, quantity 1
  - status `Received`
  - **bell to the rep** "Replenishment received — n units" (D18)
- The rep sees in-transit requests on the ESS page (My Inventory shows only stock on hand; no In transit label).

### 5.5 Build

| Component | Kind |
|---|---|
| `demo_p_essApprovalDecision` | LWC (ESS record page) |
| `demo_p_EssApprovalController`, `demo_p_EssApprovalService` | Apex |
| `demo_p_ReplenishmentService` | Apex (raise, ship, receive; invocables) |
| `demo_p_ESS_Back_Office_Action`, `demo_p_Replenishment_Action` | Screen flows + quick actions (office layouts) |
| 4 Visit list views + 2 ProductRequest list views (Open, In transit) | Metadata |

### 5.6 Acceptance

- [ ] From Stage 4's ESS: AD opens the link from the email, rejects 1 line with a comment, approves 1. Pending = 0; rep gets the bell; a PR exists for the approved line; SAP panel shows both outcomes.
- [ ] ESS with no approval lines: no email, PR at submit.
- [ ] Back Office: Submitted → PO Pending → PO Processed → Closed; each move shows in the list views and the SAP panel.
- [ ] Discard of an ESS with pending lines: status `Discard`, pending → Not Required.
- [ ] Ship → In transit; Receive → new row in the trunk (band OK), rep gets the bell, My Inventory shows it.

---

## Stage 6 — Audit: count, submit, tally (online and offline)

**Batch:** B. **Depends on:** Stages 1–3 (scan library from Stage 4). **Estimate:** 0.9 h. **Decisions:** D16, D17, D18, D20.

### 6.1 Goal

A rep counts the stock at a hospital (Consignment) or in a trunk. On submit the server builds a **tally per item**, as in the original's recon rows but lightweight:

| Column | Meaning |
|---|---|
| **Scanned** | Units the rep counted |
| **Expected** | Units Salesforce had at that Location **at audit submit** (snapshot) |
| **Accounted** | Units explained automatically by ESS use (§6.3) |
| **Recon** | Units explained by the office (typed in) |
| **Diff** | **Scanned + Accounted + Recon − Expected**. 0 = balanced; negative = missing; positive = extra |

The office edits Recon and presses **Run**. The audit is **Completed** when every Diff is 0, else **Discrepancy**.

No explain step, ERP window, exchanges or SAP postings.

### 6.2 Life cycle

```
New ──first scan──► In Progress ──Submit──► Submitted ──auto Run──► Completed     (all Diff = 0)
                                                               └──► Discrepancy ──office edits Recon + Run──► Completed
New / In Progress past demo_p_Due_Date__c ──scenario job──► No Scan Submitted
```

### 6.3 How it works

1. **Create** (D17):
   - **By the scenario job**, or **Recon Admin button** `Location.demo_p_Create_Audit` → screen flow `demo_p_Create_Audit` (due date; assignee defaults to the Location owner, i.e. the trunk's rep or the hospital's TM) → `demo_p_AuditService.create`.
   - The Visit gets: RT `demo_p_Audit`, `VisitTypeId` = audit WorkType, `PlaceId` = Location, `AccountId` = hospital (Consignment), type, due date, status `New`.
   - **Bell to the rep**: "Audit assigned — <Location> — due <date>" (D18).
2. **Hub** (`demo_p_auditHub`, Visit action *Open Audit* + record page). One component for online and offline; silent refresh on open.
   - **Start**: status `In Progress`; `demo_p_First_Scan_On__c` stamped on the first scan.
   - **Scan** (`demo_p_auditScan`): same capture modes and `demo_p_scanLib` as ESS. Each scan = one `demo_p_Scan_Line__c` (`Row_Type = Scan`) via `createRecord`, with qty (editable for lot items), capture method and client key. Unknown barcode = row with no product.
   - **Review** (`demo_p_auditReview`): client-side preview of Scanned vs current stock (primed via cacheable `demo_p_AuditController.getAuditScope(visitId)`), so the rep can rescan before submitting.
   - **Submit**: status `Submitted`, `demo_p_Submitted_Offline__c = !navigator.onLine`.
3. **Server: `demo_p_AuditTallyService`.**
   - **On submit** (`demo_p_VisitTrigger`, status → `Submitted`, so it runs the same after an offline sync):
     1. Stamp `demo_p_Submitted_On__c`.
     2. **Snapshot Expected**: stock rows at `PlaceId` with quantity > 0, per item key (product + serial, or product + lot).
     3. Create one **Tally** row per key that is expected or scanned, with `Expected` stored. Unknown-product scans get a tally row of their own (Expected 0).
     4. Then **Run**.
   - **Run** (also the **Run** button, `demo_p_AuditTallyController.run(visitId)`; the office user only):
     - `Scanned` = Σ scan quantities per key.
     - `Accounted` (ESS use, D16): a unit that was **scanned and then used on an ESS before the audit was submitted** is counted but no longer expected. So per key: `U` = ESS lines whose **`demo_p_Stock__c` is that stock row at this Location**, on ESSs submitted between `demo_p_First_Scan_On__c` and `demo_p_Submitted_On__c`, and `Accounted = − min(U, max(0, Scanned − Expected))`.

       A unit used *before* it was scanned is in neither Scanned nor Expected, so it needs nothing. Usually Accounted is 0. ESSs use trunk stock, so this only happens on trunk audits. Because it keys on the stock row, a unit taken with *Stock from: co-owner* counts on the **co-owner's** trunk audit.
     - `Expected` is **not** recalculated (snapshot).
     - `Diff` is a formula field.
     - `Is_Expired` = expiry date has passed.
     - Status: all Diff = 0 → `Completed`, else `Discrepancy`.
     - **Bell to the rep**: "Audit result — Completed / Discrepancy (n items)" (D18).
4. **Office review** (desktop). Card **`demo_p_auditTally`** on the audit page:
   - A grid with Item, Lot/Serial, Expiry (expired in red), Scanned, Expected, Accounted, **Recon (editable)**, Diff (updates as Recon is typed, then saved).
   - A **Run** button.
   - List views: *Audits – Open*, *Audits – Discrepancy*, *Audits – No Scan Submitted*, *Audits – Completed*.
   - The Recon field is editable only with `demo_p_Recon` (field-level security).
5. **Locking** (`demo_p_ScanLineTrigger`): after `Submitted` the rep can't add, change or delete scan rows; tally rows are office-only.
6. **Overdue**: the scenario job sets `No Scan Submitted` on audits past due in `New`/`In Progress`.
7. **Stock is never changed** by an audit (D27). Recon explains differences.

### 6.4 Build

| Component | Kind |
|---|---|
| `demo_p_VisitTriggerHandler` (audit branch) | Apex (from Stage 4) |
| `demo_p_ScanLineTrigger` | Trigger: lock, client-key dedupe, owner = audit owner |
| `demo_p_AuditService` | Apex: create (invocable), overdue sweep |
| `demo_p_AuditTallyService` | Apex (`without sharing`, reads all stock at the Location) |
| `demo_p_AuditTallyController` | Apex: `run(visitId)` (requires `demo_p_Recon`) |
| `demo_p_AuditController` | Apex, `with sharing`, cacheable: `getAuditScope(visitId)` with `servedAt` |
| `demo_p_auditHub`, `demo_p_auditScan`, `demo_p_auditReview`, `demo_p_auditTally` | LWC |
| `demo_p_Create_Audit` | Screen flow + quick action `Location.demo_p_Create_Audit` (office layout) |
| `Visit.demo_p_Open_Audit` | Quick action (field layout) |
| 4 audit list views | Metadata |

### 6.5 Acceptance

- [ ] Hospital A consignment audit (Expected 2 items × 1): TM scans one of them plus an item not expected. Submit gives 3 tally rows: Diff 0, −1, +1; status `Discrepancy`; TM gets the result bell.
- [ ] Office types Recon +1 on the missing item and −1 on the extra one, presses Run: `Completed`.
- [ ] Trunk audit: scan a row, use that unit on an ESS, then submit the audit. That row has Accounted −1, Diff 0.
- [ ] Perfect count goes straight to `Completed`.
- [ ] Expired item shows red.
- [ ] Rep can't add scans after submit; Recon column not editable for reps.
- [ ] Recon Admin creates an audit from a Location; the rep gets the bell.

---

## Stage 7 — Offline (Salesforce mobile app) and refresh

**Batch:** C. **Depends on:** Stages 3–6. **Estimate:** 0.9 h (mostly phone testing). **Decisions:** D7, D20.

### 7.1 Goal

TM, ATM and CS can, with the phone in airplane mode:
- see their trunk
- work an ESS created earlier online, through to Submit
- count an audit, through to Submit

On reconnect, drafts sync and the **same server logic** runs: stock use, approvals and email, replenishment, SAP panel, tally.

### 7.2 How it works

| Piece | Rule |
|---|---|
| Data on the phone | Briefcase `demo_p_Field_Inventory` (§7.4) |
| Reads | LDS wires and **cacheable `@wire` Apex keyed on `recordId`** only. No imperative Apex in the Hubs or inventory tabs |
| Writes | `createRecord` / `updateRecord` / `deleteRecord` only, which become offline drafts. `demo_p_Client_Key__c` makes a re-sent draft harmless |
| Server logic | Runs in triggers when the synced status changes, never on the phone |
| Online only | ESS create, adding/removing co-owners, AD approval screen, back-office actions, audit tally/Run, Recon Admin create |
| Proof in the demo | `Started Offline` / `Submitted Offline` on the Visit; an *Offline* badge in the Hub |

Rules carried over from the source:
- One active briefcase per user (our users are never assigned to `Cycle_Count`, `RSD_Region_Inventory`, `Territory_Inventory`, `ERPO`).
- Equals filters only in landing-page lists.
- Re-prime after every deploy.

### 7.3 Refreshing cached data (online refresh, silent offline)

| Situation | Behaviour |
|---|---|
| Screen opens **with network** | One background refresh: `refreshApex()` on each wired cacheable Apex result + `notifyRecordUpdateAvailable(recordIds)`. The fresh answer also replaces the phone's offline copy, so **opening a screen online refreshes the offline data** |
| Screen opens **without network** | No attempt; cached data shown with a chip *Saved data · updated 09:42* |
| Refresh fails or hangs | 8-second timeout. The failure is **swallowed**: no toast, no stuck spinner, cached data stays. Only `console.debug` |
| Network comes back while open | One silent refresh (window `online` event) |
| Rep taps the refresh icon | Same function |

**Isolation:**
- Each source refreshes on its own (`Promise.allSettled`).
- Refresh only **reads**, so it never touches drafts.
- It never blocks the screen (cache shows first).
- An `inFlight` flag stops overlapping runs.
- All error handling lives in the library, so screens just call `refreshSilently()`.

**Build:**
- **`demo_p_refreshLib`**: `refreshSilently({ wiredResults, recordIds, timeoutMs = 8000 })` returns `{ refreshed, at }` and never rejects; plus `onReconnect(cb)`.
- **`demo_p_uiDataAge`**: the chip.
- Every cacheable Apex DTO returns `servedAt`.
- Used by `demo_p_trunkInventory`, `demo_p_hospitalInventory`, `demo_p_essHub`, `demo_p_auditHub`.

### 7.4 Briefcase `demo_p_Field_Inventory`

Assigned to group `demo_p_Field_Offline` (TM, ATM, CS).

| Rule | Object / filter | Related records |
|---|---|---|
| 1 | Visit: RT `demo_p_ESS` or `demo_p_Audit`, owner = me, created last 30 days | → Order (`demo_p_Order__c`) → OrderItem; → Audit Lines; → Account; → Location (`PlaceId`) → Non Serialized Product |
| 2 | Location: `demo_p_Is_Demo__c = true`, `LocationType = TRUNK`, owner = me | → ProductItem; → Non Serialized Product |
| 3 | Product2: RT `demo_p_Device`, active | → PricebookEntry (Standard Price Book) |
| 4 | ESS Co-Owner: owner = me, created last 30 days | → Visit (`demo_p_Visit__c`) → Order → OrderItem; → Account |

**Shared trunks** (read-only, D26) reach the phone through the cacheable `demo_p_InventoryController.getTrunks()` and `demo_p_EssController.getEssContext()`, which includes co-owners' trunks. They're available offline once the tab or ESS has been opened online.

**Co-owned ESS offline** (D22): each `demo_p_ESS_Co_Owner__c` row is **owned by the co-owner**, so briefcase rule 4 ("owned by me") brings the ESS Visit, Order and lines to the co-owner's phone. The co-owner's Hub is read-only and renders **from LDS only**: `getRecord` on the Visit and `getRelatedListRecords` for the lines. It doesn't need `getEssContext`, so briefcase priming is enough.

**Check at the start of Stage 7:** can a briefcase rule walk child → parent (Co-Owner → Visit → Order → OrderItem)? **Fallback** if it can't: the co-owner must open the ESS once online, which caches it in LDS. Acceptance then says "opened once online".

### 7.5 Build

| Component | Kind |
|---|---|
| `demo_p_Field_Inventory` | `BriefcaseDefinition` |
| `demo_p_Field_Offline` | Public group |
| LWC meta | Hubs as `lightning__RecordAction` + `lightning__RecordPage`; tabs as `lightning__Tab`; mobile form factor |
| Offline landing | Field Inventory Home: My Inventory, *My ESS – Open*, *My Audits – Open* |

### 7.6 Phone test (repeat for TM, ATM, CS; at least one full run)

1. Online: open the app, My Inventory, the open ESS and the open audit, so they're primed. Wait for "up to date".
2. Airplane mode on.
3. My Inventory shows data and the *Saved data* chip, with no error.
4. ESS: scan 2 units (one unknown), one line `Demo In Field (Non-sterile use)` + replenish, Submit.
5. Audit: Start, scan 3, review, Submit.
6. Airplane mode off; drafts sync.
7. Desktop checks:
   - ESS `Submitted Offline`, unknown line marked, stock −1, AD email, SAP panel.
   - Audit tally built; rep gets the result bell.

### 7.7 Acceptance

- [ ] §7.6 passes for one rep end to end. TM, ATM and CS each open their own **and shared** trunks offline.
- [ ] Co-owner CS opens the TM's ESS offline, read-only.
- [ ] TM, offline, adds a unit with *Stock from: CS trunk*. After sync the CS trunk row has dropped by 1.
- [ ] Editing a submitted ESS line offline is rejected on sync with the lock message (deliberate test).
- [ ] Change a quantity on desktop; with network, opening My Inventory on the phone shows it (*Updated*).
- [ ] Airplane mode: *Saved data*, no error. Bad network: no error, data stays.
- [ ] After a redeploy and re-prime, the Hubs still open offline.

---

## Stage 8 — Seed data, scenario job (Monday + Wednesday), reset

**Batch:** C. **Depends on:** Stages 1–6. **Estimate:** 0.75 h. **Decisions:** D6, D9, D19.

### 8.1 Goal

- A small fixed baseline.
- A scheduled job that changes the demo data by itself **twice: Monday 01:00 and Wednesday 01:00** (America/Los_Angeles), then stops. Each run adds stock, ages expiry dates, and creates ESS and audit work for TM, ATM and CS (online and offline), so the org looks different through the week.
- A reset back to the baseline.

### 8.2 Seed (`demo_p_SeedService.seedUsers()` then `seedData()`: two runs of `scripts/apex/demo_p_seed.apex`, steps 1 and 2; safe to run twice)

Names are fictional. Seed records carry `demo_p_Scenario__c = 'Seed'` where the field exists.

| What | Records |
|---|---|
| Users (5) | TM, ATM, CS, AD, Back Office. Profiles, roles, permission sets, PSLs from Stage 2. Created in a **separate first run** (`seedUsers()`) because user/role/permission-set DML can't mix with Account DML in one transaction; `seedData()` does the rest. Usernames `<alias>.demo_p@<unique suffix>`; email = the running admin's |
| Hospitals (3, RT `demo_p_Hospital`, **owner TM**) | A Northgate General; B Lakeside Medical Center; C Maple Ridge Hospital |
| Account teams | A: CS (`CS`), AD (`AD`) · B: ATM (`ATM`), AD · C: AD. TM is the owner of all three |
| Products (6, RT `demo_p_Device`) | Neuro: Aspiration Catheter 6F (lot), Microcatheter 021 (lot), Detachable Coil 3 mm (serialized). Vascular: Thrombectomy System (serialized), Guide Sheath 8F (lot). `UNKNOWN` (price 0). Fake 12-digit GTINs |
| Prices | Standard Price Book, USD |
| Locations (6, `demo_p_Is_Demo__c`) | `TRUNK` for TM, ATM, CS; `CONSIGN` for A, B, C |
| Stock rows (15) | TM trunk 5 (1 expiring +45 d); ATM trunk 3; CS trunk 3 (1 expired); `CONSIGN` A 2, B 1, C 1 |
| Settings | Switch on; 90 days; Back Office user; WorkType Ids; run counter 0 |

Resulting visibility: see Stage 3 §3.2 table.

### 8.3 Scenario job: how it works

| Piece | Behaviour |
|---|---|
| `demo_p_ScenarioScheduler` (Schedulable) | `start()` schedules cron `0 0 1 ? * MON,WED` as **"demo_p Scenario Job"**. Each fire: run = `demo_p_Scenario_Run__c + 1`; save; enqueue `demo_p_ScenarioQueueable(run)`. **On run 2 it calls `System.abortJob(ctx.getTriggerId())`**, so it stops itself. If started midweek, the first fire (Mon or Wed, whichever comes first) is run 1 |
| `demo_p_ScenarioQueueable` | Does the run's steps (§8.4) as an async job, so the scheduler's transaction stays small. Our triggers run normally, so submits it makes go through the real submit/approval/tally logic |
| Run-now button | Tab *Scenario* (Back Office): **Run next scenario day** (runs run N+1 now; nothing after run 2) and **Reset demo**. Same as `scripts/apex/demo_p_run_next.apex` |
| Owners | Records are created with explicit owners (TM, ATM, CS), not the admin who scheduled |
| Tags | Every record it creates gets `demo_p_Scenario__c = 'Run <n>'` (Visits, stock rows) |
| Failures | Each step has its own try/catch; a failed step sends a bell to Back Office with the message; the rest still run |

### 8.4 What each run does

| Run | Stock | ESS | Audit | Replenishment / back office |
|---|---|---|---|---|
| **1 — Monday 01:00: new week** | +1 row in each trunk (TM's expiring +60 d); +1 row `CONSIGN` A | **New** ESS for TM (A), ATM (B), CS (A): one each, to fill online or offline. **Job-submitted** by TM at B with **co-owner ATM**: 2 charge lines + replenish (one *Stock from: ATM trunk*) and 1 `Evaluation - No Charge` + replenish, giving an AD email and a pending line | **New** audits: TM consignment A (due Thu), ATM trunk (due Thu), CS trunk (due **Tue**, so it's overdue by run 2). Bells to each rep | The job's ESS raises 2 PRs: TM trunk and ATM trunk |
| **2 — Wednesday 01:00: mid-week** | Aging: a TM trunk row → expiry +20 d (**Expiring**); `CONSIGN` B row → yesterday (**Expired**); an ATM trunk row → yesterday (**Expired**) | **Job-submitted** by ATM at B with one unknown barcode (shows *Not in trunk*). **New** ESS for TM at C | CS trunk audit still New/In Progress → **No Scan Submitted**. **Job-submitted** TM consignment A count with one unit missing → **Discrepancy** (tally Diff −1). New TM trunk audit due next Mon | Monday's PR → **In transit**, then a second PR → **Received** (new stock + bell). Monday's ESS → PO Pending → **PO Processed**. **Job stops** |

Every run gives each rep (TM, ATM, CS) something to do, online or offline.

### 8.5 Done live in the demo (not by the job)

- Duplicate serial blocked
- AD approves / rejects lines
- Back Office closes / discards
- Remove the ATM from B, so trunk and hospital access disappear
- Office Recon + Run turns a Discrepancy into Completed
- Recon Admin creates an audit
- Offline ESS and audit on the phone

### 8.6 Reset (`demo_p_ScenarioService.reset()`: *Reset demo* button + `scripts/apex/demo_p_reset.apex`)

1. Abort "demo_p Scenario Job" if scheduled.
2. Delete all Visits with our RTs (incl. ones made live), their Orders, lines and Audit Lines, and ProductRequests with our RT.
3. Delete stock rows not tagged `Seed`; restore seed rows' quantity and expiry from the baseline in `demo_p_SeedService`.
4. Restore account teams to the seed list (sharing recomputes).
5. Run counter = 0; optionally `start()` again.

### 8.7 Acceptance

- [ ] Seed twice: no duplicates.
- [ ] Run-now ×2: every outcome in §8.4 appears; a third press does nothing.
- [ ] Scheduled: after run 2, `SELECT Id FROM CronTrigger WHERE CronJobDetail.Name = 'demo_p Scenario Job'` returns nothing.
- [ ] Reset: 15 stock rows, no ESS/audit Visits, job gone, counter 0.
- [ ] Other demos' record counts (Visits, Locations outside our RTs/flag) unchanged.

---

## Stage 9 — Verification and demo script

**Batch:** C. **Depends on:** all stages. **Estimate:** 0.5 h (plus fixes).

### 9.1 Build-day log

Fill this in as each stage is checked.

| Stage | Dry run | Signed off | Deployed | Acceptance passed | Notes |
|---|---|---|---|---|---|
| 1 Foundation (+ guards) | Clean 11-12 (batch A + guards) | 11-12 | 11-12, 142/142 | Our tests 12/12 pass | Other demos' tests before: 41/42 (1 time-out in `fa_Location_Trigger_Handler_Test.setup`, already failing). After first deploy: 23 failures caused by API 68 (fixed by API 61) |
| 2 Security & account sharing | Clean 11-12 (batch A) | 11-12 | 11-12 | Seeded 11-12. Access check (scripts/apex/demo_p_check_access.apex): TM A,B,C; ATM B; CS A; AD and Back Office all. Screens: check by Login As | + `demo_p_Admin_Setup` for the admin |
| 3 Inventory | Clean 11-12 (batch A) | 11-12 | 11-12 | Owners, quantities, sharing and bands as specified (TM sees ATM + CS trunks; ATM and CS see only TM trunk; 13 OK / 1 Expiring / 1 Expired). Screens: check by Login As | Other demos' tests after fix: **51/51 pass**; triggers switched back **on** |
| 4 ESS | | | | | Managed-package test: |
| 5 Approvals & back office | | | | | |
| 6 Audit | | | | | |
| 7 Offline | n/a | n/a | n/a | | Phone: |
| 8 Seed & scenario job | | | | | |

### 9.2 Per-user check (after seed + run-now ×2)

| User | Must see / do | Must NOT see / do |
|---|---|---|
| TM | Hospitals A, B, C (owner); own trunk + ATM's and CS's trunks read-only (also offline); ESSs where they're a co-owner (read-only, offline); all hospital stock; create/submit ESS; count audits; online + offline | Edit others' trunks; edit a submitted ESS |
| ATM | Hospital B; own trunk; TM's trunk read-only (also offline); B stock; ESS + audit online + offline; ESSs where they're a co-owner (read-only, offline) | A, C; CS's trunk |
| CS | Hospital A; own trunk; TM's trunk read-only (also offline); A stock; ESS + audit online + offline; ESSs where they're a co-owner (read-only, offline) | B, C; ATM's trunk |
| AD | All hospitals, stock, ESSs, audits (hierarchy); approve/reject lines | Back-office actions; audit Recon |
| Back Office | Everything read; PO statuses, close, discard; ship/receive; Recon + Run; create audits; run next scenario; reset | — |
| Other demo user | None of our records | — |

### 9.3 Demo script (about 20 minutes)

1. **Setup (2 min)**: Field Inventory app; hospitals from account teams; three trunks and hospital stock; expiry bands from the job.
2. **Sharing (3 min)**: TM sees ATM's and CS's trunks read-only; ATM and CS don't see each other's. Remove ATM from B and refresh: B and TM's trunk are gone. Re-add.
3. **ESS online (4 min)**: TM fills Monday's ESS at A and adds **CS as co-owner**.
   - Scan; a duplicate serial is blocked; one unit uses *Stock from: CS trunk*; one line is `Evaluation - No Charge` + replenish; submit.
   - Results: stock −1 in both trunks, a PR to each trunk, SAP panel lines, the Back Office bell, the AD email. CS sees the ESS read-only.
4. **Per-line approval (2 min)**: AD opens the email link and approves one line, rejects one with a comment. Rep bell; PR for the approved line.
5. **ESS offline (3 min)**: CS on the phone, airplane mode: ESS at A, unknown barcode, submit. Back online: *Submitted Offline*, *Not in trunk*, SAP panel.
6. **Back office (2 min)**: PO Pending → PO Processed → Closed; ship → receive → new stock in the trunk + bell.
7. **Audit (3 min)**: Wednesday's Discrepancy at A. Tally shows Diff −1; Back Office types Recon +1, Run, Completed. CS's overdue audit shows *No Scan Submitted*. Recon Admin creates a new audit; the rep gets the bell.
8. **Wrap (1 min)**: the job ran Monday and Wednesday and stopped itself; reset in one click.

### 9.4 Rollback

1. Reset (`demo_p_reset.apex`).
2. **Take the guard lines out of the other demos' triggers and flow.**
3. Then a destructive deploy of our stage manifests (`manifest/demo_p_stage<N>.xml`, in reverse order).
4. The org-wide additions (Visit RTs, WorkTypes, team role values) stay unless asked.
