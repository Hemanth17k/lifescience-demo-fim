# Stage 4 — ESS (Electronic Sticker Sheet), online and offline

**Batch:** B. **Depends on:** Stages 1–3. **Estimate:** 1.5 h. **Decisions:** D7, D10–D13, D18, D20.

## 4.1 Goal

A field rep (TM, ATM or CS) records the units used at a hospital, one line per unit, from their own trunk. They set a reason for charge, ask for replacements, and submit. On submit the server:
- takes the stock off
- marks lines not found in the trunk
- prices the lines
- sends no-charge replenishment lines to the AD (Stage 5)
- raises replenishment for the rest
- writes the "Sent to SAP (simulated)" panel

**One Hub component serves online and offline.** It reads only through LDS and cacheable `@wire` Apex, and writes only through `lightning/uiRecordApi`, which become offline drafts. All business logic runs on the server **when the status changes**, so a live submit and an offline sync behave the same. **There are no holds** (D11).

## 4.2 Life cycle

```
New ──first line──► Incomplete ──Submit──► Submitted ──► PO Pending ──► PO Processed ──► ESS Closed
                                                       (back office, Stage 5)          Discard (BO Admin, any time)
Per-line approval runs alongside (Stage 5): Visit.demo_p_Approval_Lines_Pending__c > 0 while the AD hasn't decided.
```

## 4.3 How it works

1. **Create (online only, D7).** Action *New ESS* on a hospital (or the *New ESS* list button) opens `demo_p_essCreate`.
   - The rep picks one of their visible hospitals and, optionally, **co-owners** (D22). The picker is a multi-select of TM / ATM / CS on that hospital's team, including the hospital owner, but not the rep.
   - The component inserts a Visit with:
     - RT `demo_p_ESS`, `VisitTypeId` = ESS WorkType
     - `AccountId` = hospital, `PlaceId` = **the rep's own trunk**
     - `demo_p_Visit_Date__c` (**Visit Date**, date only) = the date entered on the New ESS form (default today; blank → the planned start's day). `PlannedVisitStartTime` (required by Visit) = that date at the current time in the rep's time zone, status `New`
   - The same call inserts one `demo_p_ESS_Co_Owner__c` per co-owner.
   - **Server (`demo_p_EssCoOwnerTrigger` → `demo_p_EssSharingService`)** gives each co-owner **Read** on the Visit and its Order (Manual share; the lines follow the Order). Co-owners added before the Order exists get the Order share when it is made (§4.13). The shares are removed when the row is deleted. Co-owners can be added or removed from the ESS page while it is `New`/`Incomplete`. A co-owner can't be removed while a line uses their stock **(assumed)**.
   - **Server (`demo_p_VisitTrigger` after insert)** queues `demo_p_EssOrderJob`, which creates the Order **right after the create request** (since 2026-12-13, §4.13): RT `demo_p_ESS`, `Draft`, today, **Standard Price Book**, USD, `demo_p_Visit__c`. It links it back on `Visit.demo_p_Order__c`. Until then the Hub shows *Preparing the ESS…*.
2. **Hub** (`demo_p_essHub`; Visit quick action *Open ESS* + on the ESS record page): tabs **Add Products**, **Replenishment**, **Submit** (renamed 2026-12-12; see §4.8; plain tab bar without the blue box, §4.9). When the status isn't `New`/`Incomplete` it's read-only. It refreshes silently on open (Stage 7 §7.3), on reconnect and on a page refresh. Since §4.10 the header is the card title only: no "updated" time / refresh icon, no hospital + status line.
3. **Add Products** (`demo_p_essAddProducts`), as built 2026-12-12 (§4.8):
   - **Capture**: one main **Scan** button (camera, `getBarcodeScanner`, multi-scan, phone) and a small **Add** button to its left for a **Lot / Serial number** input. The input also takes a full barcode (Bluetooth wedge or keyboard + Enter).
   - **Add by lot / serial**: looked up in the primed trunks (mine first, then co-owners'), product unknown. Found (any quantity, a used-up row too; §4.16) → line for that stock row's product, stock owner = the trunk it was found in. Not found → pick the product from the primed catalogue → line labelled **Not in TS Inventory**. A catalogue number typed there asks for the lot / serial of that product.
   - The added lines are listed on this tab (newest first): reason for charge, delete, quantity 1 each, and where the unit came from: **From &lt;trunk owner&gt;** (the ESS owner or a co-owner), or **Not in TS Inventory** (§4.9).
   - **"Stock from"** selector at the top of the screen (D23): *My trunk* (default) or a co-owner's trunk. Each new line records `demo_p_Stock_Owner__c`. Only the **creator** adds lines; co-owners see the Hub read-only.
   - **GS1 parse** (`demo_p_scanLib.parseGs1`): 01 GTIN, 10 lot, 17 expiry, 21 serial. GTINs are compared in their 14-digit form, and the check digit must be right (§4.9). Product by GTIN, catalogue number or bare GTIN (EAN / UPC / ITF-14) from the primed catalogue. Stock match in the primed rows of **the selected trunk** first, then the co-owners' trunks; any quantity since 2026-12-13 (§4.16).
   - **Unknown barcode**: line on the `UNKNOWN` product with the raw text in the lot field (D12). It is not listed on Replenishment (§4.9).
   - **Duplicates** (checked by the Hub at once, including within one multi-scan batch): same serial → *Already on this ESS*, not added; same product + lot → *Same lot again* warning, added.
   - Each unit is one `OrderItem` via `createRecord`:
     - `OrderId`, `PricebookEntryId`, `Quantity = 1`, `UnitPrice` = list price
     - lot / serial / expiry, `demo_p_Stock_Owner__c` (the trunk the unit is from); no `demo_p_Stock__c` since 2026-12-13 (§4.16; before, the matched stock row)
     - reason `Invoice at Best Price - Charge`, `demo_p_Client_Key__c` (UUID)
   - On the first line the Hub sets `Incomplete` and `demo_p_Started_Offline__c = !navigator.onLine`.
4. **Replenishment** (`demo_p_essLines`, repurposed 2026-12-12): one row per product with a − / + counter = units to replenish, plus one **Replenish** toggle (replaced *Replenish all* / *Replenish none*, §4.9). `UNKNOWN` lines are not listed.
   - The counter only sets `demo_p_Replenish__c` true on N of that product's lines and false on the rest (one unit per line; data model unchanged). + takes the rep's own-trunk lines first, then co-owners'; − goes the other way.
   - Range 0..(all lines of the product), **including lines Not in TS Inventory** (§4.11, 2026-12-12: reps can replenish everything). Before §4.11 only lines in TS Inventory counted. New lines default to replenish on, except `UNKNOWN` (never replenished).
   - Badge: *Needs AD approval* (replenish + one of the 3 reasons, whatever the trunk). Not-in-TS lines show no "won't be replenished" note any more.
5. **Submit** (`demo_p_essReview`, rebuilt in §4.10): VISIT block, all products grouped by product with prices, TOTAL CHARGE, an optional **authorization signature** (full name, title, signature drawn or typed; any one filled makes all three required). **Submit** is always enabled: it validates the signature, silently waits for the Hub's background saves, is blocked (toast) while a line failed to save, then makes **one** `updateRecord` on the Visit: status `Submitted`, `demo_p_Submitted_Offline__c = !navigator.onLine` and the signature fields (one offline draft).
6. **Server: `demo_p_EssSubmitService.submit(visitIds)`.** Called by `demo_p_VisitTrigger` when the status becomes `Submitted` from `New`/`Incomplete`. It runs in one transaction:
   1. Stamp `demo_p_Submitted_On__c`.
   2. **In TS check** (since 2026-12-13, §4.16): per line, does **the trunk of `demo_p_Stock_Owner__c`** have a row with the same product + lot/serial, **whatever its quantity** (0 too)? Every line of a present lot passes (no capacity). Yes: `demo_p_Not_In_Stock__c = false`. No: `demo_p_Not_In_Stock__c = true` (*Not in TS Inventory*); replenish stays as the rep set it (§4.11; it was switched off before, D12), except on the `UNKNOWN` product (always off). Such lines are requested for the trunk of their stock owner, which defaults to the visit owner (the rep). The submit never writes `demo_p_Stock__c`. *Until 2026-12-13 this was a stock recheck: a row with quantity > 0, one unit per line, linked on `demo_p_Stock__c`.*
   3. ~~**Consume** (D10): each linked row quantity − 1, in whichever trunk it sits.~~ **No consume since 2026-12-13** (user decision, §4.16): no trunk quantity changes at submit, and nothing is given back on reopen or Discard. The service stays `without sharing`: it reads a co-owner's trunk rows and writes the locked lines.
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
   9. **ESS PDF** (§4.10): enqueue `demo_p_EssPdfJob` (after the commit, as the submitting user): page `demo_p_EssPdf` → PDF in the visit's Files → emailed to the owner and co-owners.
7. **Lock** (`demo_p_EssLock`, in the Visit and OrderItem triggers): when the ESS status isn't `New`/`Incomplete`, line insert/update/delete and Visit edits fail with *"This ESS is submitted. Ask back office to change it."*
   - Exempt: custom permission `demo_p_Back_Office` / `demo_p_Approver` (approval fields only), and our services (static bypass).
8. **SAP panel display** (`demo_p_essSapPanel`, ESS record page): read-only card *Sent to SAP (simulated)* listing the lines of `demo_p_SAP_Log__c`. It comes from an LDS read, so it works offline after sync.

## 4.4 Build

| Component | Kind |
|---|---|
| `demo_p_VisitTrigger` + `demo_p_VisitTriggerHandler` | Trigger (routes ESS RT → ESS services, Audit RT → Stage 6) |
| `demo_p_OrderItemTrigger` | Trigger (Order RT filter): lock, no-charge price, client-key dedupe |
| `demo_p_EssService` | Apex: the ESS Order (`ensureOrders`: locked, idempotent, co-owner Order shares; submit guard), status helpers, SAP log append |
| `demo_p_EssOrderJob` (Queueable, §4.13) | Makes the Order right after the create request; queued by `demo_p_VisitTrigger` after insert |
| `demo_p_EssSubmitService` | Apex: §4.3 step 6 |
| `demo_p_EssLock` | Apex |
| `demo_p_EssController` | Apex, `with sharing`, cacheable: `getEssContext(visitId)`, which returns Visit, Order, co-owners, **stock rows of the creator's and each co-owner's trunk** (readable because they share the hospital team), catalogue (PBE Id + price), reasons, `servedAt`. Not cacheable (online only, §4.13): `getOrderState(visitId)`, `retryOrder(visitId)` |
| `demo_p_EssCoOwnerTrigger` + `demo_p_EssSharingService` | Co-owner Read shares on Visit + Order (insert/delete) |
| `demo_p_essCoOwners` | LWC card on the ESS page: list, add, remove (creator, online, while open) |
| `demo_p_EssCreateController` | Apex (online): `getMyHospitals()`, `createEss(accountId)` |
| `demo_p_essCreate`, `demo_p_essHub`, `demo_p_essAddProducts`, `demo_p_essLines`, `demo_p_essReview`, `demo_p_essSapPanel`, `demo_p_signaturePad` (§4.10) | LWC |
| `demo_p_EssPdfJob` (Queueable), `demo_p_EssPdfController` + page `demo_p_EssPdf` (§4.10) | ESS PDF after submit: Files + email |
| `demo_p_scanLib` (+ `demo_p_gs1`), `demo_p_ui*`, `demo_p_refreshLib` | LWC modules / leaves |
| `demo_p_ESS_Approval_Needed` | Email template (folder `demo_p_Templates`) |
| Quick actions `Visit.demo_p_Open_ESS`, `Account.demo_p_New_ESS` | On our layouts |
| Visit list views | My ESS – Open; My ESS – Submitted |

## 4.5 First test of the stage (managed packages, guide §7.2 C5)

As TM, create an ESS and add 1 line. CPQ, Billing and Vlocity triggers and Billing validation rules run on OrderItem and can't be guarded. If a Billing rule fails, fill the Billing fields it needs on our 6 products; don't change their rules.

## 4.6 Acceptance

- [ ] TM creates an ESS at A: Order (Draft, Standard Price Book) linked a moment after the create (§4.13).
- [ ] Scan 2 known units + 1 unknown: 3 lines, `Incomplete`. Same serial again is blocked.
- [ ] One line `Evaluation - No Charge` + replenish, one `Invoice…` + replenish.
- [ ] Submit:
  - trunk quantities unchanged (§4.16; before 2026-12-13: known rows −1)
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
  - At submit the line is In TS (its lot is in the CS trunk) and the CS trunk row is unchanged (§4.16; it dropped by 1 before 2026-12-13). Its replacement PR has the **CS** trunk as destination.
- [ ] The co-owner picker offers only A's team field reps (CS). The AD is not offered because they aren't a field rep.

## 4.7 As built (deployed to Demo 2026-12-11)

What changed from the plan above, and why:

| Item | As built | Why |
|---|---|---|
| Approval email | Plain-text `Messaging.sendEmail` from `demo_p_EssSubmitService` (no `demo_p_ESS_Approval_Needed` template). A send failure adds a SAP-log line instead of failing the submit. | Fewer metadata parts; the email body is built from the lines anyway. |
| OrderItem trigger | Only looks at lines with `demo_p_Client_Key__c` whose Order has `demo_p_Visit__c`. | Other demos' Order lines cost no SOQL. |
| Billing day | Our Orders set `blng__BillingDayOfMonth__c = '1'`. | Billing rule "Enter the Billing Day of Month"; the other demos' flow sets it but skips our Orders. |
| Hub line refresh | ~~After add / change / delete the hub reads lines with `getLines`.~~ Replaced 2026-12-12 by the optimistic overlay (§4.8): `getLines` runs on open / refresh / reconnect and once after the write queue drains, and is merged with the LDS wire instead of replacing it. | `refreshApex` on `getRelatedListRecords` did not refetch, so new lines only showed after a reload. |
| Catalogue number typed | Picks the product under *Add by hand* and asks for the lot / serial; no line is added yet. | A line without lot / serial can't be matched to stock. |

What the org needed for reps (all in `demo_p_Base`, built by `demo_p_deploy/gen_stage2.js`):

- **`ManageIndustriesVisit`** user permission. Without it Lightning hides the Visits tab and shows "This page isn't available" on any Visit, while Apex still works (so tests pass without it).
- **Read on WorkType** and the seed shares our 2 WorkTypes read-only with the demo_p roles (WorkType is Private here).
- **Read on Price Book**. Without it `OrderItem` is not readable for the rep at all.
- **Billing / CPQ read access** (`demo_p_deploy/managed_read_fields.json`). Billing's OrderItem triggers check the running rep's object and field access (`blng.SecurityUtils`) on update and delete, and its delete builds a query from readable fields only (`SELECT FROM` error when none). Reps get read-only access to Order, OrderItem and Product2 fields, the Billing rule objects, and the Billing / CPQ child objects of OrderItem. CPQ Quote, Quote Line, Pricing Guidance and Subscription are left out: they need a CPQ licence.

Checked in the browser as TM (2026-12-11): create ESS with CS as co-owner, GS1 scan, catalogue-number prompt, delete line, submit (stock −1, PR raised, SAP panel, read-only after submit); CS sees it read-only.

### Offline update (2026-12-12)

- The ESS Hub's Visit `getRecord` is now a property wire (`visitWire`, also reads `demo_p_Order__c`).
- The OrderItems related-list wire chains on it: `parentRecordId: '$visitWire.data.fields.demo_p_Order__c.value'`.
  - Before, it chained on a getter over the Apex context, so briefcase priming never cached the lines.
- `LINE_FIELDS` is a literal list.
- `getObjectInfo('OrderItem')` is wired so offline `createRecord` drafts have the object metadata.
- `getLines` stays online-only (`isOnline()`). On failure the hub shows the LDS copy.
- The briefcase no longer carries Order / OrderItem / stock / catalogue records. They are primed through `getEssContext` and the LDS wires. See `07_Offline.md` §7.9.

## 4.8 Optimistic ESS screen (2026-12-12)

**Complaint:** adding a line online was slow, and the added line was not shown.

**Diagnosis (Demo org, as Tara, visit 00001658):**
- **Server insert.** Anonymous Apex with rollback: about 1.4 s for the first insert of a transaction with debug logging, and 220–275 ms warm. A traced UI insert as Tara took 1.3–1.8 s (`createRecord` round trip 1.6–2.2 s).
  - Our `demo_p_OrderItemTrigger` is about 60 ms of that (53 ms before insert, 11 ms after insert).
  - The rest is the managed packages' OrderItem triggers (Billing consumption-schedule query and others), then the Order rollup update: managed Order triggers, an Order workflow (~125–175 ms) and Order flows.
  - A leaner trigger path on our side would save little, so **no Apex change**.
  - The first insert after each metadata deploy took 12–16 s (3 of 3 cases).
    - Traced once (12.2 s on the server): our trigger took 77 ms. Then came a 9.7 s gap with no log lines, after our after-insert trigger and before the Order flows. That is managed-package code, which the debug log hides.
    - This fits the managed packages' code cache being reloaded after a deploy. Reps only see it right after deployments, and with the optimistic screen it shows only as a longer *Saving…*.
- **Old client sequence after Enter**, measured headless:
  1. `createRecord` (1.7 s) behind the busy spinner;
  2. then `getLines` (0.35 s);
  3. then `refreshApex(getEssContext)` (0.45 s), all one after the other.

  On desktop the line appeared after about 2.5 s, and only on the *Lines & Replenish* tab: the Products tab had no list, so an add showed only a toast.
- **Why the line can stay hidden** (code review; not reproducible on desktop, so check it on the phone):
  - `freshLines` (the server copy from `getLines`) *replaced* the LDS wire while online.
  - In the offline-enabled mobile app, `createRecord` can resolve with a local draft before the upload. The immediate `getLines` then returns the server set without the new line, and the wire copy that had the draft was ignored.
  - Also, if `getLines` succeeded but the following `refreshApex(ctx)` failed, the catch dropped `freshLines`. That fell back to the LDS related list, which `createRecord` never updates online.

**Fix (LWC only):**
- **Hub (`demo_p_essHub`).** Wire configs are unchanged.
  - A session overlay keyed by `demo_p_Client_Key__c` holds pending adds, field edits and deletes. The screen changes at once; a **serial background queue** writes through LDS:
    - online: `createRecord` / `updateRecord` / `deleteRecord`;
    - offline: the same calls create drafts.
  - One write at a time, because each OrderItem insert also updates the parent Order.
  - Lines shown:
    - Online: the `getLines` copy, plus wire records that carry LDS draft metadata (`drafts`: created offline, not yet uploaded), plus the overlay.
    - A plain wire-only record is a stale cache entry, because the related list isn't refetched online. Example: a line deleted elsewhere. It is not shown.
    - Offline: the wire (primed, with drafts) plus the overlay.
    - After reconnecting, `getLines` runs again after 8 s, once the draft queue has uploaded.
  - One online `getLines` reconciles after the queue drains. `refreshApex(ctx)` is no longer run per add: the context has no line data.
  - Replenish and reason taps are coalesced per line (400 ms) and only changed values are written.
  - Failed add → the line shows *Not saved: …* with **Retry** / **Remove**. Retry first checks the server for the same client key, so a timed-out insert that did land is not inserted twice.
  - Submit waits for the queue and is blocked while a line failed.
- **`demo_p_essAddProducts`:** Scan + Add buttons, the lot / serial flow, the lines list with reason and delete, the *Not in TS Inventory* label (also for scans that match no trunk). A scan that matches a co-owner's trunk is attributed to that trunk.
- **`demo_p_essLines`:** the Replenishment counters (step 4).
- **`demo_p_essReview`:** same figures. It also shows the saving / failed state.
- **`demo_p_scanLib`:** new exports `findStockInTrunks` and `findStockByCode`. Existing functions are unchanged; the Audit only uses `resolveScan`, `newKey`, `cameraAvailable`, `scanWithCamera`.

**Measured after the change** (headless Chrome as Tara via Login-As, *Open ESS* quick action, desktop):

| Check | Result |
|---|---|
| Manual add by lot (LASP2401, LGS2403) | Line on screen 40–60 ms after Enter; saved in the background in 1.6–2.2 s (the first insert after a deploy took about 15 s); still there after reopening |
| 4 barcodes typed in 138 ms (3 products, last one a repeated serial) | 3 lines on screen within 146 ms. The repeat was blocked (*Already on this ESS*). All 3 saved one after another by 5.4 s, then one `getLines` |
| Lot not in any trunk (ZZTEST999) → product picked | Line with *Not in TS Inventory*; Replenishment shows 0 of 0 with the note |
| Reason → *Evaluation - No Charge* | *No charge* at once; `updateRecord` queued behind the in-flight create; persisted |
| Counter −, *Replenish none*, *Replenish all* | Instant. Taps that net to no change write nothing (the existing line's LastModifiedDate didn't move) |
| First `createRecord` aborted (simulated network loss) | *Not saved* + Retry; Retry saved in 2.2 s with one line on the server |
| Delete | Line hidden in 40–70 ms; deleted on the server |
| Counter − on the added line | 1 → 0 at once; server `demo_p_Replenish__c` = false; still 0 after reopening |
| Chained lines wire | `postRelatedListRecords` fires while the hub opens (with `getEssContext`, `getObjectInfo`, `getRecordWithFields`) |
| Line deleted on the server while the hub had it cached | First version: still shown after the hub's refresh (stale wire record). Fixed by the draft-only rule above: gone after refresh |

Analyzer (`@salesforce/eslint-plugin-lwc-graph-analyzer`): 0 wire-config / priming findings before and after. The remaining findings in the ESS components are getter / composition warnings for children without wires.

**Phone-only checks (not reproducible headless):** camera multi-scan, offline drafts (airplane mode), and the draft-vs-`getLines` case above. The checklist is in the hand-over notes.

## 4.9 Tab bar, Replenish toggle, owner labels, valid GTINs (2026-12-12)

**UI (LWC only; wire configs unchanged; analyzer: 0 wire-config / priming findings, as before):**
- **Tab bar (`demo_p_essHub`).** `lightning-tabset` drew a blue box on the selected / focused tab, and its internals can't be styled from our CSS. It is replaced by a plain 3-segment bar (`role="tablist"`, `<button role="tab">`, `demo_p_essHub.css`):
  - neutral grey text; the selected tab is bold and darker with a grey underline;
  - no outline, box-shadow or tap highlight; keyboard focus gets a light grey background;
  - ← / → move between tabs.
  - All three panels stay rendered and the inactive ones are hidden with CSS, so Add Products keeps its state (open Add box, Stock from) when you switch tabs, as `lightning-tab` did after its first visit.
- **Replenish toggle (`demo_p_essLines`).** The *Replenish all* / *Replenish none* buttons became one row: **Replenish** with a `lightning-input type="toggle"` on the right and a "Replenish n of m units" summary.
  - On sets every counter to its max (lines in TS Inventory); off sets every line to not replenish.
  - It shows on only while every counter is at its max (and there is something to replenish), so after a single − it shows off, and tapping it fills every counter again. With nothing in TS Inventory it is off and disabled.
  - `renderedCallback` keeps the input's own checked state equal to the counters.
- **Unknown products** (`UNKNOWN` catalogue number) are not listed on Replenishment. "Off" still clears replenish on them.
- **Line labels (`demo_p_essAddProducts`).** "My trunk" is gone. A line in TS Inventory shows **From &lt;owner&gt;** (the ESS owner or the co-owner whose trunk holds the stock: `ctx.ownerName` / `ctx.coOwners[].name`, already in the primed `getEssContext`, so no Apex change). A line not in TS Inventory shows **Not in TS Inventory** only.
- **Unknown barcode longer than 40 characters**: the line now keeps the first 40 characters. Before, it took 80, and `OrderItem.demo_p_Lot_Number__c` is Text(40), so the line failed with "data value too large" (found in the headless run below).
- A **bare GTIN** typed or wedge-scanned into Add (EAN-13 / UPC-A / GTIN-14) names the product like a catalogue number does, and asks for the lot / serial.

**GTINs and GS1 (`demo_p_scanLib`, `demo_p_SeedService`, live data):**
- **Audit.** The seeded GTINs had wrong GS1 check digits: `000000100016` should end in 4, `…023` in 1, `…030` in 8, `…047` in 5, `…054` in 2. That is why the scan sheet needed bwip-js `dontlint`.
- **New values.** Demo GTIN-14s on GS1 prefix **952** (reserved by GS1 for demonstrations and examples, GS1 Style Guide):

  | Product | New GTIN-14 |
  |---|---|
  | DP-ASP6F | `09520123000011` |
  | DP-MC021 | `09520123000028` |
  | DP-COIL3 | `09520123000035` |
  | DP-THROMB | `09520123000042` |
  | DP-GS8F | `09520123000059` |

  UNKNOWN has none. **`demo_p_GTIN__c` stores the 14-digit form** (what AI (01) carries; the field is Text(14)).
  - Seed: `demo_p_SeedService`. `demo_p_SeedServiceTest` asserts 14 digits, a valid check digit, unique values and no GTIN on UNKNOWN.
  - Live: the 5 rows were updated by anonymous Apex, after the switch was back on.
- **"14 → 12" was unsound.** `gtinKeys` dropped the first 2 (or 1) digits without checking they were zeros, so a case-level GTIN-14 (indicator 1–8) matched the unit. Now `gtin14` left-pads any GTIN-8/12/13/14 to 14 digits (the check digit stays valid) and both sides are compared in that form. Old 12-digit values still match.
- **`resolveScan`.** A GS1 code needs a correct check digit, otherwise it is unknown: a misread or a bad label. A non-GS1 code is matched as a catalogue number, then as a bare GTIN.
- **`parseGs1`** handles:
  - FNC1 dropped or sent as GS;
  - any ISO/IEC 15424 symbology identifier (`]C1`, `]d2`, `]Q3`, `]e0`; a non-GS1 one such as `]E0` is stripped too);
  - the bracket form (any AI, unknown ones skipped).

  It skips the fixed-length AIs (00, 01, 02, 11–17, 20) and the variable ones (10, 21, 22, 30, 37, 90–99), and stops at an AI it can't skip, keeping what it read. AI (17) dates are validated, with the GS1 century rule and day 00 = last day of the month.
- **What the phone returns.** The unknown lines Tara scanned on 00001658 kept the raw text. GS1-128 came back with a literal **`]C1` prefix and no GS** (the sheet has one variable-length AI, last, so none is needed). Three of those reads were corrupted symbol by symbol, e.g. `…1727012410LMC2402` → `…1427011710LMD2402`.
  - **The wrong check digits were not the cause, and valid GTINs don't make phone reads more reliable.** The likely cause is symbol density.
  - Each GS1-128 is 266–299 modules in a 300 pt slot, so X ≈ 1 pt (0.35 mm); the old and new payloads have identical module counts.
  - zxing on the PDF rendered at scale 3 (216 dpi) decodes 18/18. At scale 2 (144 dpi, about 2 px per module) it decodes 13/18 for the new sheet; the old sheet gave 18/18 there. Which symbols pass at that edge depends on the bar pattern, not on density, which is unchanged.
  - The same payload as a **GS1 DataMatrix** (20×20, 10.6 mm at 0.53 mm modules) decoded 3/3 at scale 1.5 and 2, where GS1-128 decoded 0/3 and 1/3. DataMatrix also has Reed-Solomon error correction, so symbol-by-symbol substitutions like the ones above can't pass.
  - **Proposed, not done:** a GS1 DataMatrix next to each GS1-128 on the scan sheet. `DATA_MATRIX` is already requested, and `parseGs1` reads `]d2` and GS.
- **Camera symbologies (`scanTypes()`).**
  - Documented constants requested: CODE_128, DATA_MATRIX, QR, EAN_13, EAN_8, UPC_A, UPC_E, CODE_39, CODE_93, ITF, PDF_417. Sources: [BarcodeScanner Constants](https://developer.salesforce.com/docs/platform/lwc/guide/reference-lightning-barcodescanner-constants.html), [Compatibility and Requirements](https://developer.salesforce.com/docs/platform/mobile-offline/guide/use-barcodescanner-compatibility.html), [Data Types](https://developer.salesforce.com/docs/platform/lwc/guide/reference-lightning-barcodescanner-data-types.html) (seen through search snippets; the site blocks fetches).
  - Requested only if the app defines them: AZTEC, GS1_DATABAR, GS1_DATABAR_EXPANDED, GS1_DATABAR_LIMITED. No LWC constant for them was confirmed; the Field Service app lists Aztec, and GS1 DataBar on iOS.
  - Names missing from `scanner.barcodeTypes` are dropped. With none left, `barcodeTypes` is omitted, which per the docs means every supported type.
  - scannerSize XLARGE and enableScanLine are kept.
  - Watch: ITF and Code 39 have weak or no check characters. Short numeric *Unknown product* lines after a multi-scan would point at those two; drop them from `WANTED_TYPES` if that happens.

**Deploys (Demo, 2026-12-12):**

| Step | Id / result |
|---|---|
| LWC | `0Afak00000wX1ITCA0`, then `0Afak00000wX3ovCAC` (40-char fix) and `0Afak00000wX5IrCAK` (selected tab keeps its colour on hover / after a tap), NoTestRun |
| Apex dry run | `0Afak00000wX1lVCAS` |
| Kill switch | OFF 16:32:43 UTC |
| Apex (SeedService + test) | `0Afak00000wX1tZCAS`, NoTestRun |
| Our tests | 31/31 passed (`707ak00002JZhsx`) |
| Other demos' tests | 51/51 passed (`707ak00002JacHJ`) |
| Kill switch | ON again 16:35:40 UTC, confirmed |
| Data | 5 Product2 GTINs updated |

**Headless as Tara (ESS 00001658, Open ESS action, desktop):**

| Check | Result |
|---|---|
| Tab bar | No `lightning-tabset`. Selected + focused tab: text rgb(24,24,24) bold, 3 px grey underline rgb(116,116,116), box-shadow none, outline none, transparent background. No blue in any tab's computed colours. The first run showed the hovered selected tab lighter (rgb(62,62,60)); after the hover fix, all three read rgb(24,24,24). |
| Manual add by lot LASP2401; typed GS1 `(01)09520123000028(17)270124(10)LMC2402` | On screen in about 100 ms, both "From Tara Mendez", saved, still there after reopening. The typed GS1 matched the new GTIN. |
| Unknown GS1 `(01)09520123999995…`, `]C1` form and a 48-character bracket form | Unknown product lines, "Not in TS Inventory". Not listed on Replenishment ("Replenish 2 of 2 units", two real products). The >40-character one failed before the fix and saved after it. |
| Toggle | Initial on (4 of 4). − on one product → off (3 of 4). Tap → on, counters 1,1,1,1. Tap → off, 0,0,0,0. Tap → on. Net change nothing: Tara's own lines were not rewritten (LastModifiedDate unchanged). |
| Cleanup | All test lines deleted. 00001658 left Incomplete with Tara's 2 lines (`…AYbAAM` LGS2403, `…AdRAAU` SNTH0001). Line `802ak00000j75M1AAI` had already been deleted by Tara at 15:00 UTC, before this work. |

**Phone-only checks:** camera scan of the reprinted sheet (all trunk lines resolve, none land on Unknown); co-owner label "From &lt;co-owner&gt;" (00001658 has no co-owner); offline drafts.

## 4.10 Header, Submit tab with signature, ESS PDF (2026-12-12)

**Header (`demo_p_essHub`).** Only the card title "Electronic Sticker Sheet" (and Close in the quick action). Removed: the "updated" time / refresh icon (`c-demo_p_ui-data-age`), the hospital + status line and the hub-level "Saving N changes…" label (each line still shows "Saving…" on Add Products). The silent refresh stays: on open, on reconnect (`onReconnect`) and on pull-to-refresh (`registerRefreshHandler`). The three wire configs are unchanged.

**Submit tab (`demo_p_essReview`, rebuilt).**
- VISIT: hospital, visit date, rep, co-owners, order number, type, notes (from `getEssContext`, which gained visitDate, orderNumber, formType, notes, signedBy, signerTitle, signedOn; open the ESS online once after the deploy so the primed context has them).
- ALL PRODUCTS, grouped by product: name, catalogue number, qty; each line lot / serial, expiry, "From &lt;trunk owner&gt;" or "Not in TS Inventory", reason, price ("No charge" for no-charge reasons). Then TOTAL CHARGE only and "The PDF will be emailed."
- AUTHORIZATION SIGNATURE: Full name, Title and a pad (`demo_p_signaturePad`) with Draw / Type / Clear. Optional, but any one of the three makes all three required; errors show on Submit (field errors + "Add a signature").
- **Submit ESS** is always enabled. On tap: validate the signature, wait silently for the line saves, stop with a toast if a line failed to save (or there are no lines), then **one** LDS `updateRecord` on the Visit: `demo_p_ESS_Status__c = Submitted`, `demo_p_Submitted_Offline__c`, and when signed `demo_p_Signature__c`, `demo_p_Signed_By__c`, `demo_p_Signer_Title__c`, `demo_p_Signed_On__c`. Offline this is one draft; the server logic runs after sync.
- Messages: online "ESS submitted. The PDF will be saved in Files and emailed."; offline "ESS saved; it will submit when you are back online. The PDF will follow."
- Read-only (submitted) ESS: the VISIT/products/total plus "Signed by …" and, online only, **View PDF** (imperative `getEssPdf`, polled 4 s × 30 after an online submit; opens the standard file preview). Offline nothing is called.

**Signature pad.** Fixed 600×220 canvas buffer, pointer events, `touch-action: none`. The PNG is trimmed to the ink, scaled down to fit 360×120, flattened on white; capped at 100,000 characters (error "Signature too large" beyond). Measured: drawn 19,350 chars (PNG 14,494 bytes, 360×115); typed "Dr. Test Signer" 12,450 chars (9,320 bytes, 360×55).

**Signature font (Type mode).**
- Font: "Great Vibes" (SIL OFL 1.1, no Reserved Font Name), latin subset as woff2, 42.8 KB.
- Bundled as two single-file static resources, both `cacheControl` Public:
  - `demo_p_SignatureFont` (`font/woff2`);
  - `demo_p_SignatureFont_OFL` (the license text).
  - Not a zip: LWC Offline does not support archive static resources.
- The pad loads the font with the FontFace API in `connectedCallback`, waits for `document.fonts.load`, then redraws. The canvas is the typed preview, so the PNG and the PDF carry the same look. If the font can't load, Type uses the system script fonts, then `cursive`. The canvas carries `data-font` = loading / ready / fallback.
- Offline: LWC Offline does not prime static resources. The font is cached once the Submit tab has been opened online (any ESS); before that, an offline Type falls back.
- Deploy: `0Afak00000wXMefCAG` (dry run `0Afak00000wXMZpCAO`), NoTestRun; kill switch not touched.
- Headless as Tara (00001658, writes blocked):
  - `data-font=ready`; `/resource/…/demo_p_SignatureFont` returned 200 `font/woff2`;
  - typed "Dr. Test Signer" gives 17,378 chars (13,017-byte PNG, 360×77), clearly Great Vibes (it was 12,450 chars in the system font);
  - visit unchanged.

**Fields** (Visit, gen_stage1): `demo_p_Signature__c` LongTextArea(131072, PNG data URL), `demo_p_Signed_By__c` Text(120), `demo_p_Signer_Title__c` Text(120), `demo_p_Signed_On__c` DateTime. FLS via gen_stage2: read on Base, edit on TM / ATM / CS and Admin_Setup. Layouts (ESS + ESS Office): new section "Authorization Signature" with the three text fields; the signature field stays off layouts; action lists unchanged. The two demo_p profiles regenerated by gen_stage2 were not copied back.

**ESS PDF.**
- `demo_p_EssSubmitService.submit` step 9 calls `demo_p_EssPdfJob.enqueue` (never throws; one job per transaction; queueable-limit guard).
- In the submit transaction the signature PNG becomes a file on the visit, `Signature_ESS-<number>.png`. **The Visualforce PDF engine does not render `data:` URIs**: any size shows a 48×48 broken-image icon. An early `Blob.toPdf` check counted that icon as an image, a false positive; the first e2e PDF exposed it. The page therefore links the file (`/sfc/servlet.shepherd/version/download/<version>`), which must be committed before the render request fetches it. The controller only uses a signature file created at or after Submitted On; with none, it prints the "Signed by" line without an image.
- Queueable `demo_p_EssPdfJob` (AllowsCallouts) runs as the submitting user. It renders page `demo_p_EssPdf` (renderAs pdf, controller `demo_p_EssPdfController`, with sharing; user names through a small without-sharing helper) before any DML. It saves a ContentVersion `ESS-<number>_<hospital>_<yyyy-MM-dd>` (`.pdf`) with FirstPublishLocationId = the visit, then emails it (owner + `demo_p_ESS_Co_Owner__c` users, active only, `sendEmail(..., false)`). Outcomes go to the SAP panel: "ESS PDF saved to Files — …", "ESS PDF emailed to N people", or "… not sent / not saved / not created (reason)". It never fails.
- Idempotent: skipped when the visit already has an `ESS-*.pdf` created at or after Submitted On; a resubmit (new Submitted On) gets a new PDF. In tests `render` returns a dummy blob.
- Access: `demo_p_EssPdfController` + page on Base and Admin_Setup (gen_stage2).

**Deploys / tests (Demo, 2026-12-12).** Dry runs `0Afak00000wXEnZCAW`, `0Afak00000wXGSnCAO`, `0Afak00000wXKhhCAG`. Deploys (NoTestRun, kill switch OFF→ON around each): `0Afak00000wXEqnCAG` (ours 34/35: the controller's rep name was empty for a test-created runAs user, fixed with the user-name helper), `0Afak00000wXGkXCAW` (ours 35/35 `707ak00002JaL4q`, others 51/51 `707ak00002JbArD`), `0Afak00000wXKkvCAG` (signature file; ours 35/35 `707ak00002Jb1au`, others 51/51 `707ak00002JavPC`). Switch ON after each, confirmed. `demo_p_EssPdfTest` alone: 4/4, coverage `demo_p_EssPdfController` 100%, `demo_p_EssPdfJob` 90%.

**Komaci analyzer.** Wire-config findings 2 before / 2 after (the same pre-existing ones in essCoOwners and essCreate). Review and pad have no wires.

**Headless as Tara (00001658, all writes aborted, visit unchanged).** Header: title only, no data-age chip, no hospital/status line. Submit layout as above, Submit enabled. Rules: name only → title + signature errors, 0 writes; title only → name + signature errors, 0 writes; none → 1 write with status only; drawn → 1 write with all four signature fields; typed → 1 write.

**E2E as Tara (throwaway ESS 00001913, Lakeside, Notes "TEST demo_p submit/PDF check", one unknown-product line).** Created through the New ESS form, signed (drawn), submitted online. The toast and done message appeared, and View PDF showed about 10 s later. The first PDF had the broken-image icon: deleted, the ESS reopened as admin, and Tara resubmitted. Final: PDF `069ak00000UjxCLAAZ` (version `068ak00000Ru7GzAAJ`, 12,643 bytes, created by Tara, first published on the visit). Text: header, the line, TOTAL CHARGE $0.00, "Signed by Dr. Test Signer, Cath Lab Manager, 12 Dec 2026, 10:17 AM PST", footer "demo_p demo"; image XObject 360×115. Signature file `069ak00000UjxAjAAJ`. SAP: "ESS PDF emailed to 1 person" (accepted by `sendEmail`). One earlier email carried the broken-icon PDF.

## 4.11 Customer-facing PDF, unknown products, replenish everything (2026-12-13)

**ESS PDF = "ESS Summary Report"** (page `demo_p_EssPdf`, controller `demo_p_EssPdfController`). It replaces the §4.10 layout and is customer-facing. The layout follows the user's reference; no client name, logo, address or wording is copied.
- Header: left "Demo" (no logo, no address); right "ESS Summary Report" and "ESS #: &lt;number&gt;".
- Account: hospital name and billing address (street lines; "City, State"; postal code; country; blank parts left out). Right of it: "Date:" with the visit date (yyyy-MM-dd).
- Products, one row per line: Product Code (catalogue number), TS Owner (stock owner's name), Product Description, Lot / Serial Number, Reason for Charge, Qty, Unit Price ("No charge" for no-charge reasons). Then a right-aligned "Total".
- Facility Signature: Name, Title, Signed (date/time), the signature image; "Not signed" when unsigned.
- "Demo Representative(s)": Primary Owner, Co-owner(s).
- Footer: "Confidential – pricing shown is for reference and may be subject to change. · Demo".
- Never printed: order number, notes, form type, patient details, replenish / approval, Not-in-TS flags, raw scan text, status, offline flags.
- The user's review (2026-12-13) changed: "Goods total" → "Total"; TS Location column removed; "Item Number" → "Product Code"; Sold-To block removed; "Procedure Date" → "Date"; footer "demo_p demo" → "Demo". Sold-To and TS Location were also taken out of the controller.
- User names come from a small without-sharing lookup; the visit and lines are read with sharing.

**Unknown products (`UNKNOWN` catalogue number, unmatched barcodes)**, on the Submit tab and in the PDF:
- shown as "Unknown Product", with no catalogue number / product code;
- price "Billing will price the line";
- left out of the total, with "Excludes lines to be priced by Billing" under it.

The PDF also leaves the lot cell blank: for these lines it holds the raw scan. The Submit tab (rep-facing) still shows it.

**Replenish everything** (user decision; approvals: `05_Approvals_and_Back_Office.md` §5.2/§5.4):
- `demo_p_essLines`: counters and the Replenish toggle cover all lines of a product, including Not in TS Inventory. The "won't be replenished" note is gone; with no lines the summary says "Nothing to replenish". `UNKNOWN` lines stay hidden and are always switched off.
- `demo_p_essAddProducts`: new lines default to replenish **on** unless unknown (it was on only when found in a trunk), so a new not-in-TS line doesn't turn the toggle off. `demo_p_essHub`: *Needs AD approval* = replenish + approval reason, whatever the trunk, never on `UNKNOWN`.
- `demo_p_EssSubmitService`: a line not found in the stock owner's trunk gets `Not_In_Stock = true` and `Stock = null`, but keeps replenish (only `UNKNOWN` is cleared). The approval split is unchanged. `demo_p_ReplenishmentService.raise` sends such lines to the stock owner's trunk (default: the visit owner). A line whose owner has no trunk now gets a SAP note, "Replenishment not requested — n lines: no trunk for the stock owner", instead of being dropped silently.
- Tests:
  - `demo_p_EssTest.notInTsLinesReplenishToo`: a not-in-TS charge line gives a request line to the rep's trunk at submit; a not-in-TS Evaluation line goes Pending, then gets a request after AD approval; UNKNOWN stays off.
  - `demo_p_EssTest.replenishWithoutTrunkIsReported`.

**Deploys / tests.**

| Step | Id / result |
|---|---|
| Signature font (static resources + pad, §4.10) | `0Afak00000wXMefCAG`, NoTestRun, kill switch untouched |
| Batch (PDF layout, unknown products, replenish everything) | dry run `0Afak00000wXOVBCA4`; deploy `0Afak00000wXOerCAG`; ours 37/37 `707ak00002Jat40`; others 51/51 `707ak00002Jb9rk` |
| Page CSS (right-aligned Qty / Unit Price headers) | `0Afak00000wXQAPCA4`, NoTestRun, page only |
| User's PDF review | dry run `0Afak00000wXJDmCAO`; deploy `0Afak00000wXRODCA4`; ours 37/37 `707ak00002JboEp`; others 51/51 `707ak00002JbJ5E` |
| Kill switch | OFF → ON around each Apex deploy, confirmed ON |
| Coverage (EssPdfTest + EssTest) | EssPdfController 100%, EssPdfJob 90%, EssSubmitService 95%, ReplenishmentService 99%, EssService 98% |

Komaci: still the same 2 pre-existing wire-config findings, none new. Non-wire warnings: essLines 10→9, essReview 27→30, signaturePad 1→5 (getters / module constants), essHub and essAddProducts unchanged.

**E2E as Tara, second throwaway ESS 00001992** (Lakeside, Notes "TEST demo_p submit/PDF check"):
- Lines: Microcatheter 021 with lot ZZPDF2 (not in TS) and an unknown GS1.
- The Replenishment tab counted the not-in-TS line ("replenish 1 of 1"). The toggle was switched off for the test, so no ProductRequest was raised.
- Submit tab: "Unknown Product", "Billing will price the line", total $450.00, the excludes note.
- Typed signature (`data-font=ready`), submitted online. View PDF appeared after about 8 s.
- After the review, the PDF was regenerated by the job: old PDF deleted, job enqueued by the admin. Final PDF `069ak00000UjyGTAAZ` (version `068ak00000Ru8L7AAJ`).
- Text check: every required label and value is present; none of Sold-To, TS Location, Item Number, Procedure Date, Goods total, demo_p, UNKNOWN, Not in TS, order number, raw barcode or notes appears.
- Signature image 360×77 (Great Vibes). Signature file `069ak00000Ujxx7AAB`.
- The billing address is blank because the Lakeside account has none in the org. The address code is covered by `demo_p_EssPdfTest`.

## 4.12 Camera starts at 2x (2026-12-13)

User decision: the ESS camera scan opens at 2x zoom, like the Audit's (`06_Audit.md` §6.7). `demo_p_scanLib.scanWithCamera` now sends `initialZoomFactor: 2` (`CAMERA_ZOOM`) with the existing options (XLARGE, scan line, multi-scan, all barcode types). The property is declared in Salesforce's `@salesforce/lightning-types` `BarcodeScannerOptions`: default 1.0, clamped to the camera's range, and pinch-to-zoom still works. No ESS bundle changed; scanLib was deployed with the audit work (`0Afak00000wYzKbCAK`). Phone check: the scanner opens magnified and still reads the scan sheet.

## 4.13 The Order is made right after the create request (2026-12-13)

**Complaint:** creating an ESS on the phone was slow.

**Diagnosis** (Demo org; profile script and logs in the session scratchpad, `slowcreate\`):
- *Create* in `demo_p_essCreate` calls `demo_p_EssCreateController.createForm` → `insertEss`. It inserts the Visit, and `demo_p_VisitTrigger` then created the **Order** in the same request.
- Saving that Order runs three managed packages' Order triggers (SBQQ, blng, vlocity_ins) and another demo's process (`SDO_B2BCommerce_Update_Contact_in_Order`). Sometimes the platform also stalls 7–30 s at the start of the Order save.
- Our own code is about 0.3 s.

**Fix (user-approved): the Order leaves the create request.**
- `createForm` inserts the Visit and the co-owners only, so *Visit is scheduled* comes back without the Order save. Estimate: about 0.5 s, from the profile's non-Order steps; not measured after the change, because nothing was deployed.
- `demo_p_VisitTrigger` (after insert, ESS RT) now calls `demo_p_EssOrderJob.enqueue(visitIds)`. The Queueable runs right after the commit, as the rep. The kill switch gates it exactly as before: the trigger only runs while the switch is on, and a job already queued still runs. Without a free queueable slot (e.g. Visits inserted inside another async job), the Order is made in the request, the old way.
- The job calls **`demo_p_EssService.ensureOrders(visitIds)`**. The hub's *Try again* and the tests call it too:
  - **Locked.** `SELECT … FROM Visit … FOR UPDATE` first, so the job, a *Try again* and a co-owner change on the same ESS run one at a time.
  - **Idempotent.** A Visit that already has `demo_p_Order__c` is skipped. An Order that already points at the Visit (`demo_p_Visit__c`) is linked, not duplicated. A second run, a retry, or an Order made by an earlier run whose link failed never gives a Visit two Orders.
  - Same Order as before: RT `demo_p_ESS`, `Draft`, today, Standard Price Book, owner = the Visit owner, Billing day 1. Linked with the lock bypass.
  - **Co-owner Order shares.** `demo_p_EssSharingService.share()` skips the Order while `demo_p_Order__c` is null. `ensureOrders` therefore shares each new Order (Manual, Read) with every co-owner row of its Visit, also rows added before the Order existed. `share()` and `unshare()` now read the Visit with the same `FOR UPDATE` lock. A co-owner added or removed while the job runs either sees the linked Order or is seen by the job.
  - **Failure.** `Database.insert(…, false)`: a rejected Order doesn't throw. The ESS stays created and the SAP panel gets `ESS order not created (<reason>)`. When a later run succeeds after such a note, it adds `ESS order created`. A lock wait that runs out (another transaction is saving this ESS's Order) is "busy", not a failure. `ensureOrders` never throws.
  - Before: a rejected Order made the whole create fail with that error. Now the ESS is created and the Hub shows the failure.
- **Submit guard** (`demo_p_EssService.requireOrderOnSubmit`, Visit before update): `New`/`Incomplete` → `Submitted` is refused while `demo_p_Order__c` is null ("This ESS is still being prepared…"). The Hub can't submit without lines anyway; this covers other edits.

**Hub (`demo_p_essHub`).** The wire configs are unchanged.
- **Preparing.** An open ESS without an Order (LDS Visit, cached `getEssContext` and the poll all lack it) shows **Preparing the ESS…** with a spinner instead of the tabs. `editable` now also needs the Order, so nothing can add a line, change one or submit without it.
- **Polling.** Online, `getOrderState(visitId)` (imperative, not cacheable) runs every 2.5 s.
  - Found: the Order Id is used at once (a third source for `orderId`). `notifyRecordUpdateAvailable` on the Visit (the lines wire chains on its `demo_p_Order__c`) and `refreshApex` on the context then update the caches, so the next open, also offline, has it. The tabs appear.
  - After 40 s without it: *This is taking longer than usual* and **Try again**.
- **Failed** (the SAP panel's last order note is a failure): "The ESS could not be prepared", the reason, **Try again** and Close. Polling stops.
- **Try again** calls `retryOrder(visitId)` (not cacheable; owner or back office; kill switch on). It runs `ensureOrders` in the request and returns ready, failed (with the reason) or pending (busy: the job is saving it right now).
- **Offline with no Order:** "This ESS isn't ready on this phone yet. Open it once while you're online. After that you can add products offline too." and Close. No poll. Reconnecting restarts the check.
- *Add Products* and *Replenishment* (`demo_p_essAddProducts`, `demo_p_essLines`) and *Submit* (`demo_p_essReview`) are unchanged. They are only rendered once the Order exists (or for a closed ESS, read-only), and the Hub sets `OrderId` on every line.

**Every path that assumed the Order right after create:**

| Path | Now |
|---|---|
| Hub add line (`createRecord` OrderItem, online and offline drafts: `OrderId` required) | Tabs hidden and `editable` false until the Order Id is known; offline without it → the "open it once online" message |
| Hub `getLines` / lines wire | Already guarded on `orderId`; the poll's notify gives the wire its parent |
| Hub submit | Needs `editable` (so the Order); server guard as well |
| `demo_p_EssSharingService` co-owner shares | Order share made by `ensureOrders`; share / unshare take the Visit lock |
| `demo_p_EssLineHandler` (OrderItem trigger, the server side of add line) | No line can exist without an Order; unchanged |
| `demo_p_EssSubmitService` | Unchanged (other agent's file). Lines are queried through `Order.demo_p_Visit__c`, so no Order means no lines, and the submit guard stops that case first |
| ESS PDF (`demo_p_EssPdfController`) | Already handled a null Order (no lines); unchanged |
| Approval (`demo_p_EssApprovalController.getPending`, `demo_p_EssApprovalService.decide`), back office discard | Only after submit, which needs the Order; `getPending` already returned early on a null Order |
| Submit tab order number, `demo_p_visitViewer` | Show "—" while there's no Order (unchanged) |

**Existing ESSs** (00001913, 00001992, …) already have `demo_p_Order__c`: the Hub never shows *Preparing* for them, the job never runs for them (only on insert), and their co-owner shares are unchanged.

**Tests.**
- The existing tests that use the Order right after `createEss` call `demo_p_EssService.ensureOrders` after the create: `demo_p_EssTest` (4 tests), `demo_p_EssPdfTest.openEss`, `demo_p_Stage5Test.submittedEss`, `demo_p_Stage6Test.trunkAuditAccountsForEssUse` and `demo_p_HospitalSummaryTest`. Their one `startTest`/`stopTest` already runs the submit's PDF job.
- New in `demo_p_EssTest`, running the real job through `startTest`/`stopTest`:
  - `orderComesRightAfterTheCreate`: no Order in the create request, `getOrderState` pending, submit refused; after the job, Order linked (Draft, Standard Price Book, owner, account), the co-owner added at create can read it, state ready, nothing on the SAP panel.
  - `orderJobIsIdempotent`: an unlinked Order made earlier is adopted; the job twice, `ensureOrders` again and the trigger's enqueue again → still one Order.
  - `coOwnerAddedBeforeTheOrderGetsItsShare`: a co-owner added from the ESS page before the Order gets the Order share from the job; removing them removes both shares.
  - `failedOrderIsReportedAndRetried`: a rejected Order (test flag) gives the SAP note and state failed; *Try again* still failing returns the reason; another user is refused; *Try again* after the fix makes it, notes "ESS order created" and a second *Try again* returns the same Order.
  - `noQueueableSlotMakesTheOrderAtOnce`.
- **Not deployed** (the user is testing with the kill switch on). The Apex and the Hub ship together in the next release.
- **Check-only validation** `0Afak00000wZ4TxCAK`: the changed Apex, the 5 test classes and the Hub; compile only.
  - Validated with git HEAD's `demo_p_EssCreateController` (commit 91c9fd2, not in the org yet) and a Stage6Test copy without the Audit agent's `expiringDays` assert (it needs their `demo_p_AuditController`).
  - A dry run with `RunSpecifiedTests` (`0Afak00000wZ3hZCAS`) ran 0 tests, as validations do in this org.
  - So **tests and coverage are unverified** until the release runs our tests.

## 4.14 Sent emails on the Activity timeline (2026-12-13, built, not deployed yet)

The demo's emails go to users (user Ids), and Salesforce saves an email as an activity only when the target is a contact or lead. So after each **successful** send the email is logged by hand (`demo_p_EmailLog`, without sharing), for three emails:
- the ESS approval email to the AD (`demo_p_EssSubmitService`, step 7; §5);
- the ESS PDF email to the owner and co-owners (`demo_p_EssPdfJob`, §4.10), with the PDF;
- the audit submit email (`demo_p_AuditPdfJob`, §6.8).

What is written per email:
- `EmailMessage`: Status 3 (Sent), outgoing, RelatedToId = the visit, subject, text body, from = the sending user, to = the recipients' addresses, sent now. Salesforce adds the Email **Task** behind it (TaskSubtype Email, Completed, WhatId = the visit), which is what the Activity timeline shows.
- `EmailMessageRelation` rows: From = the sending user, To = each recipient user, so the timeline names them.
- The ESS PDF: a file link to the EmailMessage is tried first. In this org another demo's trigger (`RosterEntitiesCreationTrigger`, on ContentDocumentLink) refuses every file link to an email that has no Case (ListException), so the PDF is attached as an **Attachment copy** on the logged email instead.

Other demos' triggers on the way (checked with a rolled-back probe as admin): `SDO_Tool_SalesforceRewind_Task` and the managed `XOMTaskTrigger` accept the Email task; the EmailMessage insert works. A platform event published by the managed trigger can't be seen from outside and is not ruled out.

Never fails the send or the job: a logging failure becomes a SAP panel line on the ESS ("Email not logged on the activity timeline (…)", "Logged email has no recipient links (…)", "PDF not attached to the logged email (…)"); for audits the line goes to the debug log. Apex runs in system mode, so no permission is needed.

Tests: `demo_p_AuditPdfTest` (approval + PDF email logged on an ESS; the logger's direct and failure paths).

## 4.15 Signature image removed after the PDF (2026-12-13, built, not deployed yet)

User request: the ESS signature is deleted once the PDF is made. `demo_p_EssPdfJob`, after the PDF of this submission is saved:
- hard-deletes the signature file(s) on the visit (`Signature_ESS-<number>.png`, the ContentDocument): delete, then `Database.emptyRecycleBin` (user decision 2026-12-13); a Recycle Bin failure is a SAP line ("Signature file not removed from the Recycle Bin (…)");
- clears `demo_p_Signature__c` (the PNG data URL), in the same bypassed Visit update as the SAP lines (the ESS is locked after submit);
- keeps `demo_p_Signed_By__c`, `demo_p_Signer_Title__c`, `demo_p_Signed_On__c`.

Only after the PDF exists: when the render or the save fails, the signature stays, so a retry can still put it in the PDF. Idempotent: a later run for the same submission makes no second PDF, and removes a signature left over from a failed clean-up. A failed delete is a SAP line ("Signature file not deleted (…)"); it never fails the job.

What a submitted ESS shows afterwards:
- Submit tab (phone, read-only): "Signed by <name>, <title>, <date>" from the three kept fields; unchanged (it never read the image).
- Desktop page: Signed By, Signer Title, Signed On fields; the signature field is not on the page or the layouts.
- ESS PDF (`demo_p_EssPdfController`): *signed* now means a signer name; the image only shows while the PNG and its file exist. A later render shows name, title and date without the image, never "Not signed".

**Reopen clears the signature (user decision 2026-12-13).** The app has no reopen button; an ESS is reopened when Back Office or an admin (exempt from the lock) sets the status back to New / Incomplete from a submitted status (record page, list view or a data tool), or our own code does with the bypass. Any such change, in `demo_p_VisitTriggerHandler` → `demo_p_EssPdfJob`:
- before update: clears Signed By, Signer Title, Signed On and `demo_p_Signature__c`, so the resubmitted PDF says "Not signed" unless the rep signs again;
- after update: hard-deletes any leftover `Signature_ESS-*.png` file, as the user who reopened. Only the file owner (the rep who submitted) or a user with Modify All Data (admin) can delete it: for Back Office (no Modify All Data) the delete is refused and only goes to the debug log; the image no longer shows anyway (the PNG field is cleared), and the next PDF run (as the submitting rep) or `purge_old_signatures.apex` (as admin) removes the file. A leftover exists only when the ESS is reopened before its PDF was made.
Line approval / rejection does not reopen an ESS (it changes lines only), and Back Office's steps only move forward (PO Pending, PO Processed, Closed, Discard).

**Backfill (after the release):** `demo_p_deploy/purge_old_signatures.apex`, `DRY_RUN = true` by default. For every submitted ESS that already has the PDF of its current submission it hard-deletes the `Signature_ESS-*.png` file(s) and clears `demo_p_Signature__c` (Signed By / Title / On stay); it prints the plan, and with `DRY_RUN = false` what it did. ESSs without their PDF are left alone.

Tests: `demo_p_EssPdfTest` (signature removed after the PDF and purged from the Recycle Bin: checked through `emptyRecycleBin`'s result, because in tests a purged file still shows with ALL ROWS; in the org the backfill run of 2026-12-13 left 0 rows with ALL ROWS; kept when the render fails, removed by the retry; leftover removed by the next run; a delete that fails is a note; reopen clears the four fields and deletes the leftover file, and the page then says Not signed).

## 4.16 "In TS Inventory" means present; ESS lines take no stock (2026-12-13, user decision, built, not deployed yet)

**Decision (user, 2026-12-13).** "Not in TS Inventory" shows only when the lot / serial is not in the stock owner's trunk at all. An ESS line no longer takes a unit from a trunk stock row: no trunk quantity goes down, and no line links to a stock row. The user accepted the consequence: trunk counts never go down from ESS use, so audits may show used units as missing.

**The rule.** A line is *In TS Inventory* when the trunk of its stock owner (`demo_p_Stock_Owner__c`) has any stock row for the same product + serial (or, without a serial, lot), whatever its quantity, 0 included. Case is ignored. There is no capacity rule: every line of a present lot is In TS, so 2 lines of a qty-1 lot are both In TS. Otherwise the line is *Not in TS Inventory*. `demo_p_Stock_Owner__c` stays: it is the trunk the unit is "from", and its replenishment goes there.

| Where | Before | Now |
|---|---|---|
| `demo_p_EssController.getEssContext` | Trunk rows with quantity > 0 | Every trunk row, quantity 0 too, so the phone decides from the primed rows, also offline. Signature and wire unchanged. |
| `demo_p_scanLib` | `findStockInTrunks` / `findStockByCode` needed quantity > 0 | ESS: `findStockInTrunks` (any quantity now) and the new `findTrunkStockByCode` (manual add, any quantity). The preferred owner's trunk first, then co-owners'. The Audit's `matchStock` and `findStockByCode` are unchanged (quantity left only). |
| `demo_p_essAddProducts` | Set `demo_p_Stock__c` to the matched row | No `demo_p_Stock__c`. `demo_p_Stock_Owner__c` as before: the trunk the lot / serial was found in, else the *Stock from* trunk (default the rep). |
| `demo_p_essHub` (labels while open) | Capacity: trunk quantity per owner + product + lot / serial, one unit per line in line order, and the stored flag | Presence: the keys of all primed rows of the stock owner's trunk. The stored flag isn't used while open (a reopened ESS's old flag would be stale); a submitted ESS still shows the server's flag. |
| `demo_p_EssSubmitService` | Recheck rows with quantity > 0, link `demo_p_Stock__c`, quantity − 1 | Presence check; sets `demo_p_Not_In_Stock__c` only. No stock update, and it never writes `demo_p_Stock__c`. The `UNKNOWN` replenish-off rule is unchanged. |
| `demo_p_EssBackOfficeController` (Discard) | "Stock taken from trunks is NOT put back"; SAP `ESS discarded — stock not restored` | "Trunk stock is not changed"; SAP `ESS discarded — trunk stock unchanged` |

**Existing data is left alone.** The field `demo_p_Stock__c` stays. Lines submitted before keep their link, and their stock rows keep the lower quantity (nothing is restored). If an old ESS is reopened and submitted again, the link stays and no second unit is taken (before, a resubmit took another unit). The submit doesn't clear `demo_p_Stock__c`: a line made by a phone still running the old screen (cached bundle, or an offline draft from before the release) can arrive with a link and keeps it.

**Other uses checked**
- **Replenishment** (`demo_p_ReplenishmentService.raise`) uses `demo_p_Stock_Owner__c` only: unchanged. **Receive still adds one new stock row per unit** to the trunk, and the used unit was never taken off, so each replenished ESS unit now raises the trunk's on-hand by one (before: −1 at submit, +1 at receive). Open decision.
- **Reopen / Discard**: nothing gives units back. That was already so, and now nothing is taken.
- **Audit Accounted** (`demo_p_AuditTallyService`, code unchanged) counts ESS lines through the stock link, so only lines from before 2026-12-13 count; for newer ESS use Accounted is 0.
  - A unit counted and then used on an ESS stays in Expected: Diff 0, as before.
  - A unit used on an ESS **before** it was counted stays in Expected but isn't scanned: **Diff −1** (missing). Before, the −1 at submit lowered Expected and it balanced. Back Office reconciles it with Recon.
  - A line that arrives with a stale link (old phone screen) could let Accounted hide a real over-count of that item. This is rare.
- **Trunk preference**: a used-up (qty 0) row in the preferred trunk now wins over live stock in a co-owner's trunk. The line is then "From" the preferred owner and is replenished there; before, the co-owner's row with stock won.
- **Not affected** (they use `demo_p_Stock_Owner__c` only, or not ESS stock):
  - the ESS PDF (TS Owner);
  - the approval screen (*from … trunk*);
  - the co-owner removal check (`demo_p_EssSharingService`);
  - the hospital summary (consignment stock only);
  - the inventory lists and the ProductItem roll-up (quantity > 0, as before).
- **Offline**: no new wire and no template change. A phone whose cached `getEssContext` was primed before the release has no qty-0 rows, so it may label such a line *Not in TS Inventory* until the context refreshes (open online, or the next priming). The server decides at submit.
- **Scan sheet tooling** (`demo_p_deploy/scan_sheets`): the used-up trunk row test now expects In TS for the ESS and still no match for the Audit; the README is updated. If the committed PDF has that test, it shows the old expectation until the sheet is regenerated.

**Tests**
- `demo_p_EssTest.tmSubmitsEssWithCoOwnerStock`: quantities stay 3 / 1 / 2. The three trunk lines are In TS (own and co-owner trunk), with no stock link.
- New, `demo_p_EssTest.inTsMeansPresentAndNothingIsTaken`:
  - In TS: a qty-0 lot, a qty-0 serial, and both lines of a qty-1 lot.
  - Not in TS: an absent lot, the same lot of another product, and a lot that is only in another rep's trunk (CS) while the stock owner is the rep.
  - `getEssContext` returns the qty-0 rows; quantities are unchanged; `demo_p_Stock__c` is null; stock owner and replenish are kept.
- New, `demo_p_EssTest.resubmitKeepsOldLinksAndTakesNothing`: an old line (link and −1 simulated) keeps its link through reopen and resubmit; the quantity isn't taken again or restored.
- `demo_p_Stage6Test`:
  - `trunkAuditAccountsForEssUse` became `trunkAuditAccountsForOldEssUse` (old link and −1 simulated: Accounted −1, Diff 0, Completed);
  - new `trunkAuditWithEssUseTakesNothing` (counted then used: Expected 1, Accounted 0, Diff 0; used before the count: Diff −1, Discrepancy).
- `demo_p_Stage5Test.discardClearsPendingLines`: the new SAP text.
- The `demo_p_scanLib` helpers were checked with node against the real file: the Audit helpers still skip qty-0 rows, and the ESS helpers find them, preferred trunk first.

**Release (not deployed).** Paths in `release2/paths_nots.txt` (session scratchpad): 6 Apex classes and 3 LWC bundles (`demo_p_scanLib`, `demo_p_essAddProducts`, `demo_p_essHub`). Check-only validation `0Afak00000wZWekCAG` succeeded; it only proves compilation, because a validation runs 0 tests in this org. It needs the kill-switch release with our tests.
