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
   - **Server (`demo_p_EssCoOwnerTrigger` → `demo_p_EssSharingService`)** gives each co-owner **Read** on the Visit and its Order (Manual share; the lines follow the Order). The shares are removed when the row is deleted. Co-owners can be added or removed from the ESS page while it is `New`/`Incomplete`. A co-owner can't be removed while a line uses their stock **(assumed)**.
   - **Server (`demo_p_VisitTrigger` after insert)** creates an Order: RT `demo_p_ESS`, `Draft`, today, **Standard Price Book**, USD, `demo_p_Visit__c`. It links it back on `Visit.demo_p_Order__c`.
2. **Hub** (`demo_p_essHub`; Visit quick action *Open ESS* + on the ESS record page): tabs **Add Products**, **Replenishment**, **Submit** (renamed 2026-12-12; see §4.8). When the status isn't `New`/`Incomplete` it's read-only. It refreshes silently on open (Stage 7 §7.3).
3. **Add Products** (`demo_p_essAddProducts`), as built 2026-12-12 (§4.8):
   - **Capture**: one main **Scan** button (camera, `getBarcodeScanner`, multi-scan, phone) and a small **Add** button to its left for a **Lot / Serial number** input. The input also takes a full barcode (Bluetooth wedge or keyboard + Enter).
   - **Add by lot / serial**: looked up in the primed trunks (mine first, then co-owners'), product unknown. Found → line for that stock row's product, stock owner = the trunk it was found in. Not found → pick the product from the primed catalogue → line labelled **Not in TS Inventory**. A catalogue number typed there asks for the lot / serial of that product.
   - The added lines are listed on this tab (newest first): reason for charge, delete, quantity 1 each.
   - **"Stock from"** selector at the top of the screen (D23): *My trunk* (default) or a co-owner's trunk. Each new line records `demo_p_Stock_Owner__c`. Only the **creator** adds lines; co-owners see the Hub read-only.
   - **GS1 parse** (`demo_p_gs1`): 01 GTIN (14 → 12), 10 lot, 17 expiry, 21 serial. Product by GTIN or catalogue number from the primed catalogue. Stock match in the primed rows of **the selected trunk**.
   - **Unknown barcode**: line on the `UNKNOWN` product with the raw text in the lot field (D12).
   - **Duplicates** (checked by the Hub at once, including within one multi-scan batch): same serial → *Already on this ESS*, not added; same product + lot → *Same lot again* warning, added.
   - Each unit is one `OrderItem` via `createRecord`:
     - `OrderId`, `PricebookEntryId`, `Quantity = 1`, `UnitPrice` = list price
     - lot / serial / expiry, `demo_p_Stock__c` if matched
     - reason `Invoice at Best Price - Charge`, `demo_p_Client_Key__c` (UUID)
   - On the first line the Hub sets `Incomplete` and `demo_p_Started_Offline__c = !navigator.onLine`.
4. **Replenishment** (`demo_p_essLines`, repurposed 2026-12-12): one row per product with a − / + counter = units to replenish, plus **Replenish all** / **Replenish none**.
   - The counter only sets `demo_p_Replenish__c` true on N of that product's lines and false on the rest (one unit per line; data model unchanged). + takes the rep's own-trunk lines first, then co-owners'; − goes the other way.
   - Range 0..(lines **in TS Inventory**): the submit's stock recheck switches replenish off for lines it doesn't find (step 6.2), so those lines are never counted and the row says so.
   - Badges: *Needs AD approval* (replenish + one of the 3 reasons); *Not in TS Inventory* (no stock left for it in the stock owner's primed trunk, counting one unit per earlier line like the submit does).
5. **Submit** (`demo_p_essReview`): units, charge total, lines needing approval, lines not in TS Inventory. **Submit** waits for the Hub's background saves, is blocked while a line failed to save, then `updateRecord` Visit: status `Submitted`, `demo_p_Submitted_Offline__c = !navigator.onLine`.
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

## 4.4 Build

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

## 4.5 First test of the stage (managed packages, guide §7.2 C5)

As TM, create an ESS and add 1 line. CPQ, Billing and Vlocity triggers and Billing validation rules run on OrderItem and can't be guarded. If a Billing rule fails, fill the Billing fields it needs on our 6 products; don't change their rules.

## 4.6 Acceptance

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
