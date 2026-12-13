# demo_p — Lightweight FIM demo build: overview and rules

| | |
|---|---|
| **Goal** | A lightweight rebuild of Penumbra FIM in the `Demo` org that shows end to end: account sharing, inventory setup and sharing (trunk + hospital), ESS with per-line AD approval for no-charge replenishment, audits with a tally, online and offline, plus a scheduled scenario job. Build and check it in **one day** |
| **Sources** | `Docs/FIM_Recreate_Guide.md` (merged guide + `Demo` conflicts §7), `Docs/Rebuil_Guide.md`, `PENUMBRA_FIM_RECREATION_GUIDE.md`, code in `PenumbraEssPackage` (reused only where noted) |
| **Specs based on** | The interview of 10-12-2026 (§0). Anything not decided there is marked **(assumed)** |
| **Status** | **Specs signed off 11-12-2026**: lowercase prefix, seed data (Stage 8 §8.2), the two job runs (§8.4) and the 3 defaults (§0.1). Batch A is being written locally and dry-run checked. **Nothing deployed**; every deploy needs a separate OK |
| **Data volume** | 5–10 records per object; about 15 stock rows in total |

## 0. Decisions from the interview (10-12-2026)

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
| D10 | Stock use | ~~A unit comes off the trunk **at ESS submit**~~ Since 2026-12-13 (user decision, 04 §4.16): an ESS takes **nothing** from the trunk; the submit only checks that the lot / serial is in the stock owner's trunk (any quantity) |
| D11 | Holds | **None.** Where the real system writes an integration log, the ESS shows a "Sent to SAP (simulated)" **panel line**; no log record is stored |
| D12 | Not in trunk / unknown barcode | Line allowed and **marked** *Not in TS Inventory* when no row of the stock owner's trunk has its lot / serial (any quantity, 2026-12-13); no stock taken. Replenished like any line since 2026-12-12, except the `UNKNOWN` product |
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
| D28 | Accounted | Covers a unit **scanned and then used on an ESS before the audit was submitted**: `Accounted = −min(ESS use, max(0, Scanned − Expected))`. Usually 0. Only ESS lines from before 2026-12-13 have the stock link it needs, so newer ESS use gives 0 (04 §4.16) |

### 0.1 Defaults chosen without an interview answer (marked **(assumed)** in the stage files)

- **Discard** doesn't put used stock back into the trunk.
- **No AD on the hospital team**: the Back Office user approves instead.
- **Removing a co-owner** is blocked while any line uses that co-owner's stock; delete or re-point those lines first.

## 1. Stages and time

Sign-off in **3 batches**: A = Stages 1–3, B = 4–6, C = 7–9.

| Stage | Spec | What it delivers | Est. |
|---|---|---|---|
| 1 | `01_Foundation.md` | Visit RTs, WorkTypes, data model, settings, switch, guards in other demos' triggers | 0.9 h |
| 2 | `02_Security_and_Account_Sharing.md` | Personas, 2 profiles, roles, permission sets, app, 5 users, account-team access | 0.6 h |
| 3 | `03_Inventory.md` | 3 trunks + 3 hospitals' stock, ownership, sharing, My Inventory / Hospital Inventory screens, silent refresh | 0.75 h |
| 4 | `04_ESS.md` | ESS create (online), co-owners + "Stock from", one Hub for online and offline, scan, lines, replenish, submit, In TS check (no stock use since 2026-12-13, §4.16), SAP panel, lock | 1.5 h |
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

## 2. Naming rules (`demo_p`)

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

## 3. Isolation from other demos in `Demo`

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

### 3.0 Cached data

Screens open from cache. With network they refresh silently in the background (which also updates the offline copy). Without network, or if a refresh fails, they keep the cached data and show its age. A refresh error never reaches the user, never affects other screens, and never touches offline drafts. Details in Stage 7 §7.3.

### 3.1 Guards in other demos' automation (ignore our records)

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

## 4. Personas and users

| Persona (permission set) | Demo user | Role | Profile | Online / offline |
|---|---|---|---|---|
| TM, Territory Manager (`demo_p_TM`) | TM | `demo_p_TM` | `demo_p Field User` | Both |
| ATM, Associate TM (`demo_p_ATM`) | ATM | `demo_p_ATM` | `demo_p Field User` | Both |
| CS, Clinical Specialist (`demo_p_CS`) | CS | `demo_p_CS` | `demo_p Field User` | Both |
| AD, Area Director (`demo_p_AD`) | AD | `demo_p_AD` (parent of TM/ATM/CS) | `demo_p Field User` | Online (approvals) |
| BO, BO Admin, Recon, Recon Admin (`demo_p_BO`, `demo_p_BO_Admin`, `demo_p_Recon`, `demo_p_Recon_Admin`) | **Back Office** (one user, all four) | `demo_p_Back_Office` | `demo_p Office User` | Online |

The 4 office permission sets stay separate, so a second office user could be split later without rework.

## 5. Scope

**In:**
- Account access through account teams
- 3 trunks + hospital stock with ownership, sharing and expiry bands
- ESS (create online; co-owners; "Stock from" per line; fill and submit online or offline; scan / catalogue / manual; reason for charge; replenish; In TS check at submit (no stock use since 2026-12-13, 04 §4.16); SAP panel; lock)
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

## 6. Org-wide changes that need sign-off

| Change | Effect on other demos |
|---|---|
| First record types on **Visit** | Visit gets a `RecordTypeId` field; other profiles aren't given our RTs, so they keep creating Master Visits |
| New WorkTypes `Electronic Sticker Sheet`, `Inventory Audit` | Additive |
| `TeamMemberRole` values `TM`, `ATM`, `CS`, `AD` | Additive; they also show in **opportunity** team roles (same value set) |
| One-line guards in 4 of their triggers + 1 flow entry condition | Their behaviour on their records is unchanged |
| 5 users; Mobile Offline PSL for TM, ATM, CS (3 of the 6 free) | Uses licences |

## 7. How a batch is built and accepted

1. Build under `force-app/demo_p/` in this project. The guard edits live **outside `force-app`** in `demo_p_deploy/guards_mdapi/`, so a plain project deploy can never push them. `node demo_p_deploy/build_package.js <outDir>` builds one combined package (our code + guards) for the dry run and the real deploy. `manifest/demo_p_batchA.xml` lists our part.
2. `sf project deploy start --dry-run` against `Demo`; fix until clean. Here the dry runs ran no Apex tests (cause not confirmed), so "dry run clean" only means metadata and code are valid. Tests run right after the deploy (`sf apex run test`); the real deploy still passes RunSpecifiedTests and we check the test count.
3. **Ask for sign-off**, then deploy.
4. Run the stage's acceptance checks; record results in `09_Verification.md`.

## 8. Reuse from `PenumbraEssPackage` (copied and renamed, never deployed as-is)

| From | To |
|---|---|
| `pim_Gs1Parser` / `pim_essLibGs1` | `demo_p_gs1` (GS1 AI 01/10/17/21) |
| `pim_DuplicateLotDetector` | inside `demo_p_scanLib` |
| `PIM_EssGtin` rule | `demo_p_scanLib.gtin14` (client side): any GTIN-8/12/13/14 compared as 14 digits; Product2 stores GTIN-14 (2026-12-12, see 04 §4.9) |
| Expiry banding in `pim_essMyInventoryOnline` | `demo_p_inventoryList` |
| `pim_essUi*` leaves | `demo_p_ui*` |
| `pim_essApprovalDecision` (layout idea only) | `demo_p_essApprovalDecision` |
| `PIM_ESSLock` rule | `demo_p_EssLock` |
| Recon row fields (`Accounted_For__c`, `Diff__c`) | Tally fields on `demo_p_Scan_Line__c` |

## 9. Before build day (prerequisites and open checks)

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
