# Stage 6 — Audit: count, submit, tally (online and offline)

**Batch:** B. **Depends on:** Stages 1–3 (scan library from Stage 4). **Estimate:** 0.9 h. **Decisions:** D16, D17, D18, D20.

## 6.1 Goal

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

## 6.2 Life cycle

```
New ──first scan──► In Progress ──Submit──► Submitted ──auto Run──► Completed     (all Diff = 0)
                                                               └──► Discrepancy ──office edits Recon + Run──► Completed
New / In Progress past demo_p_Due_Date__c ──scenario job──► No Scan Submitted
```

## 6.3 How it works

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

       **Since 2026-12-13 (ESS §4.16, user decision)** an ESS takes no unit and sets no `demo_p_Stock__c`, so only ESS lines from before that date still count here; for newer ESS use Accounted is 0. The tally code is unchanged. A unit counted and then used on an ESS stays in Expected and in Scanned (Diff 0). A unit used on an ESS **before** it was counted stays in Expected but isn't scanned: it shows as **missing** (Diff −1), and Back Office reconciles it with Recon. The user accepted this.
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

## 6.4 Build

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

## 6.5 Acceptance

- [ ] Hospital A consignment audit (Expected 2 items × 1): TM scans one of them plus an item not expected. Submit gives 3 tally rows: Diff 0, −1, +1; status `Discrepancy`; TM gets the result bell.
- [ ] Office types Recon +1 on the missing item and −1 on the extra one, presses Run: `Completed`.
- [ ] Trunk audit: scan a row, use that unit on an ESS, then submit the audit. That row has Accounted −1, Diff 0. *Since 2026-12-13 (ESS §4.16): Expected keeps the unit, Accounted 0, Diff 0; a unit used before the count shows Diff −1.*
- [ ] Perfect count goes straight to `Completed`.
- [ ] Expired item shows red.
- [ ] Rep can't add scans after submit; Recon column not editable for reps.
- [ ] Recon Admin creates an audit from a Location; the rep gets the bell.

## 6.6 As built (deployed to Demo 2026-12-11)

| Item | As built | Why |
|---|---|---|
| Create Audit | **LWC quick action** `Location.demo_p_Create_Audit` (`demo_p_auditCreate`) on an office-only Location layout, not a screen flow. Assignee defaults to the Location owner; due date defaults to +7 days; warns if the Location already has an open audit. Server check: `demo_p_Recon_Admin`. | Same pattern as Stage 5. |
| Start | No Start button: the **first scan** (scan-line trigger, so also after an offline sync) moves New → In Progress and stamps First Scan On. | One step fewer for the rep; reliable timestamp for Accounted. |
| Rep lock | `demo_p_AuditLock`: reps can only move New → In Progress → Submitted; no scan changes after submit; tally rows office-only. Office (`demo_p_Recon` / Back Office) and our services are exempt. | |
| Tally rows | Same object as scans (`demo_p_Scan_Line__c`, Row Type = Tally), owned by the audit owner. Recon is saved through `demo_p_AuditTallyController.saveAndRun` (needs `demo_p_Recon`). | Reps can read their own result; only the office changes it. |
| Accounted | ESS lines are matched by **stock row at the audited Location, any quantity** (a used-up row has quantity 0 and is not in the Expected snapshot). Window is inclusive: First Scan On ≤ ESS Submitted On ≤ audit Submitted On. Since 2026-12-13 only ESS lines from before then have the stock link (ESS §4.16). | D28. |
| Review | Client-side preview (missing / extra per item) + confirm dialog before submit. | |
| Tally card | Shown once submitted; office types Recon, Diff updates live, **Save Recon & Run**. Reps see it read-only. The hub sends a page refresh on submit so the card appears at once. | |
| Overdue | `demo_p_AuditService.sweepOverdue()` → No Scan Submitted (Stage 8's job calls it). | |
| List views | My Audits – Open (reps), Audits – Open / Discrepancy / No Scan Submitted / Completed. Location column is `PlaceId` (`Place` is silently dropped). | |

Checked in the browser (2026-12-11): Jordan creates a Northgate audit → Tara gets it, scans COIL SNCOIL0003, ASP LASP2408 ×1 and an unexpected GS8F lot → review shows −1 / +1 → submit → Discrepancy (2 items), no Recon inputs for Tara → Jordan types +1 / −1, Run → Completed. Perfect Maple Ridge count → Completed, tally visible without reload. Trunk Accounted case, expired flag, overdue sweep, dedupe and locks are covered by `demo_p_Stage6Test`.

### Offline update (2026-12-12)

- `SCAN_FIELDS` in the Audit Hub is a literal list.
- `getObjectInfo('demo_p_Scan_Line__c')` is wired so offline `createRecord` drafts have the object metadata.
- `getScans` stays online-only. On failure the hub shows the LDS copy.
- `demo_p_auditTally` stays online-only by design:
  - It is on the record page, not in the Open Audit action.
  - The tally is built by the server once the Submitted status syncs.
  - Offline, Run shows "Run needs a connection" instead of failing.
- The briefcase no longer carries Scan Line / stock / catalogue records. They are primed through `getAuditScope` and the LDS wires. See `07_Offline.md` §7.9.

## 6.7 Open Audit like the ESS screen: header, tabs, Scan, Discrepancy, Expiry, faster scans (2026-12-13)

**Header (`demo_p_auditHub`).** Only the card title "Inventory Audit" (and Close in the quick action), as on the ESS Hub (`04_ESS.md` §4.10). Removed: the "Location · status" line, the "type audit · due … · owner" line and the updated-time / refresh control (`c-demo_p_ui-data-age`). The silent refresh stays: on open, on reconnect and on a page refresh. The four wire configs are unchanged.

**Tabs.** The `lightning-tabset` is replaced by the ESS Hub's plain bar (`demo_p_auditHub.css`: grey text, the selected tab bold with a grey underline, no blue box; ← / → move between tabs). All panels stay rendered.
- **Scan (n)**: n = units counted.
- **Discrepancy (n)**: n = items that differ (missing + extra rows).
- **Expiry (n)**: n = expired + expiring items.

**Scan tab (`demo_p_auditScan`)**, laid out like the ESS Add Products tab:
- A small **Add** button left of a big **Scan** button. The camera note shows where there is no camera.
- **Add** opens one *Lot / Serial number* box ("Type or scan, then Enter"). It is matched against the Location's **expected stock** (primed `getAuditScope`), not trunks: serial first, then lot (`findStockByCode` over the stock rows). Found → a row for that stock's product, with its expiry. A GS1 barcode typed or wedge-scanned is handled like a camera scan (capture method Scanner). A catalogue number or bare GTIN names the product and asks for its lot / serial. Not found → *Pick the product* → the row is marked **Not in this location's stock**. Typed rows have capture method Manual.
- Removed: the "Scan or type a barcode" input and the "Add by hand" form (the Add box covers both, as on the ESS).
- The camera scan keeps multi-scan, XLARGE, the scan line and all barcode types. A camera barcode that matches no product still becomes an *Unknown barcode* row (first 40 characters).
- **Counted** list, newest first, styled like the ESS lines: name; catalogue number · Lot / SN · Exp date; *Not in this location's stock* when the item isn't in the stock; a qty box for lot rows (serial rows show Qty 1); delete; *Saving…*; *Not saved: …* with **Retry** / **Remove**. An inline note replaces the per-scan toast ("Counted …", "… again: n units of this lot", "Already counted: … Not added."). An unknown barcode gets no note (user feedback, 2026-12-13): its row shows in the list and under EXTRA.

**Faster adds (cause and fix).**
- **Cause.** `handleAddScan` set the busy spinner, awaited `createRecord`, then `getScans` (Apex), then `refreshApex(getAuditScope)`, once per scan. A row showed only when `getScans` returned. A multi-scan batch fired all of that in parallel per code. In the offline-enabled mobile app `createRecord` can resolve with a local draft before the upload; the following `getScans` then returned the server set without the row, and `freshScans` *replaced* the wire copy that had the draft (the same hiding as ESS before §4.8).
- **Fix (LWC only), the ESS Hub pattern (`04_ESS.md` §4.8).** A session overlay keyed by `demo_p_Client_Key__c` holds pending adds, qty edits (coalesced 400 ms) and deletes, so the screen changes at once. A serial background queue writes through LDS (`createRecord` / `updateRecord` / `deleteRecord`; offline the same calls make drafts, in order). Rows shown = the `getScans` copy + wire records with LDS draft metadata + the overlay; tally rows are left out. One `getScans` reconciles after the queue drains; there is no per-scan `refreshApex` of the scope. The duplicate-serial check moved to the hub, so it also covers a multi-scan batch. Retry first checks the server for the client key; a create refused by the client-key dedupe ("already on the audit") counts as saved. Offline, the first scan still queues New → In Progress + Started Offline (online the scan-line trigger does it).
- **Submit** (after its confirm dialog) flushes qty edits, waits for the queue, stops with a toast if a scan didn't save, then makes one `updateRecord` on the Visit, as before.

**Submit on every tab (user feedback, 2026-12-13).** One full-width **Submit** button in the hub, under the three panels, so it is at the bottom of Scan, Discrepancy and Expiry. It is the same button on each tab, with the same behaviour:
- the confirm dialog as before (header "Submit"; "n items differ … Submit anyway?" or "Everything matches …", worded from the Discrepancy figures);
- disabled when the audit is not editable;
- the queue wait and the failed-scan stop above.

The Discrepancy tab no longer has its own button.

**Discrepancy tab (`demo_p_auditReview`, replaces "Review & Submit").** A preview against the primed stock (the server tally at submit is what counts), worked out by `c/demo_p_auditLib.buildDiscrepancy`:
- "Counted n · Expected n" (units); "✓ n match(es)", "−n missing", "+n extra" (matched items, missing units, extra units).
- **MISSING** and **EXTRA** rows: name, the difference on the right (red / amber), "catalogue number · Lot or SN", "Expected n · Counted n". Unknown barcodes are under EXTRA as *Unknown product* with the scanned code, last.
- The EXTRA heading reads "(not in this location's stock)" as drawn. If an extra row is an over-count of a stocked item, it reads "(not in, or more than, this location's stock)".
- **MATCHED (n)** is collapsed; tap to expand.
- Then the hub's **Submit** (see above).

**Expiry tab (`demo_p_auditExpiry`, new).** `c/demo_p_auditLib.buildExpiry`:
- Items = the Location's expected stock (qty from stock) plus counted items with an expiry that aren't in it (qty = units counted). One per product + lot / serial; the earliest expiry if rows differ.
- Bands as `demo_p_InventoryController.band` / NSP `demo_p_Expiry_Band__c`: no date = OK, before today = Expired, within N days = Expiring, else OK. Today is the device's date.
- "n expired · n expiring within N days"; **EXPIRED** (red) and **EXPIRING WITHIN N DAYS** (amber): name, "catalogue number · Lot / SN · Qty n", "Expired / Expires <date>". **OK (n)** collapsed. No relative days and no counted / not-counted lines.
- N = `demo_p_Settings__c.demo_p_Expiring_Days__c`. **Apex written, not deployed:** `demo_p_AuditController.Scope.expiringDays` (`demo_p_Config.expiringDays()`), with an assertion in `demo_p_Stage6Test`. Until it is deployed (and the hub opened online once so the primed scope has it), the LWC uses 90, the current setting.

**Camera zoom (`demo_p_scanLib`, ESS and Audit).**
- `scanWithCamera` sends `initialZoomFactor: 2` (`CAMERA_ZOOM`); `opts.zoom` can override it per caller.
- Source: Salesforce's typings package `@salesforce/lightning-types` 0.10.1, `BarcodeScannerOptions.initialZoomFactor?: number`. It sets the starting magnification: default 1.0; a value outside the camera's range is clamped to its min / max; pinch-to-zoom still works. The LWC "BarcodeScanner Data Types" page lists the same property (seen through search snippets; the site blocks fetches).
- The Mobile and Offline Developer Guide (Winter '27) mentions only pinch-to-zoom.
- Multi-scan returns its results when the user ends the scanning session (same guide), so rows appear when the scanner closes, all at once.

**Komaci analyzer.** Wire-config findings: 2 before / 2 after (the same pre-existing ones in essCoOwners and essCreate). New conditional blocks in the audit tabs use `if:true` / `if:false`. `demo_p_auditLib` has no findings.

**Measured (headless Chrome, desktop Lightning, Login-As Alex Turner, *Open Audit* quick action, throwaway audit 00002045 on Alex's trunk; deleted afterwards).** Same GS1 codes before and after, typed into the old scan input / the new Add box.

| Check | Before (old UI) | After |
|---|---|---|
| Single add, Enter → row on screen | 1,051–1,621 ms (spinner; `createRecord` 0.6–1.1 s → `getScans` 0.4 s → `getAuditScope` 0.3–0.4 s, per scan) | 37–46 ms; saved in the background |
| 4 codes in ~140 ms (like a multi-scan batch) | all 4 at 1,100 ms; 4 parallel `createRecord` + 4 `getScans` + 2 `getAuditScope` | 3 rows at 138–144 ms (the 4th, a serial already on the audit, was refused: *Already counted*); 3 `createRecord` one after another (0.54–0.67 s); the last one finished about 1.9 s after the first Enter (network log), then one `getScans` |
| 5 codes at phone width (390 px), incl. an unknown GS1, an extra lot and a typed lot | — | 5 rows within 205 ms of the first Enter; all saved by 2.8 s |
| Delete | hidden after 1.9–3.2 s | hidden after 43–62 ms |
| Reopen | — | every added row still there |

The first run after the deploy saved slowly (2.3 s, 7.4 s, 43.8 s; every call in that run, even `getNotifications`, took 5–7 s); the rows still showed at once. In that run the page navigated away (the harness logs out) while two deletes were still queued, so they never reached the server; the next run found them and the serial dedupe refused the repeat, as designed. Same trade-off as the ESS Hub: the queue lives in the page, and nothing warns about writes still queued when the screen closes. In the mobile app, closing the quick action is expected not to unload the page (not tested; see the phone checks); offline the calls are local drafts and drain at once.

**Deploys (Demo, 2026-12-13), LWC only, NoTestRun, kill switch untouched (ON):**
- `0Afak00000wYzKbCAK`: scanLib, auditLib (new), auditExpiry (new), auditReview, auditScan, auditHub.
- `0Afak00000wZ2f3CAC`: auditScan + auditHub layout fix (the row text column computed `flex: 0 1 0%` from `slds-has-flexi-truncate` and got 0 px at phone width; now plain flex; tab labels stay on one line). Deployed from a metadata folder with only those two bundles, because another stage's half-written `demo_p_AuditPdfTest.cls-meta.xml` stops a source deploy.
- `0Afak00000wZDFVCA4`: auditHub + auditReview (Submit on every tab; no unknown-barcode note). Metadata folder, as above. Komaci findings unchanged (auditHub 35, auditReview 1; wire-config 2/2). Checked at phone width (throwaway audit 00002046, deleted afterwards): Submit visible and enabled under each tab, labelled "Submit"; no note after an unknown GS1; the unknown under EXTRA; 3 adds shown within 147 ms, saved by 2.3 s and still there after a reopen.
- Before each deploy, the org copies were retrieved and matched the repo.

**Phone-width screenshots (390 px desktop Lightning, not the app):** Scan, Discrepancy (+ Matched expanded), Expiry (+ OK expanded); see the hand-over notes.

**Phone-only checks:**
- the camera opens at 2x on ESS and Audit (and pinch still works), and the scan sheet still reads at 2x (the guide warns that digital zoom on older Android phones lowers image quality; fallback: `CAMERA_ZOOM = 1`);
- before testing offline: open Open Audit online once (or re-prime), so the two new modules (auditLib, auditExpiry) are cached;
- a multi-scan batch: all rows show when the scanner closes, then *Saving…* clears;
- offline: rows from drafts, qty edit, delete, submit (one Visit draft after the scan drafts);
- Submit from the Scan and Expiry tabs: the same confirm dialog, then the audit is Submitted;
- online: scan a batch (or delete a row) and close the screen at once; reopen and check every row was saved (or deleted);
- after the Apex deploy: open an audit online once, then the Expiry window follows the setting.

## 6.8 Audit Report PDF, email on submit, new version after reconcile (2026-12-13, built, not deployed yet)

Layout follows a client's audit report (layout only: no name, logo, address or wording of theirs); brand "Demo", styled like the ESS PDF.

**What the user sees**
- On submit (online, or when an offline submit syncs) the audit gets a PDF in **Files**: `Audit-<number>_<location>_<yyyy-MM-dd>.pdf` (the Submitted On date).
- The rep (audit owner) and the user who created the audit (Back Office; the admin for scenario audits) get one email, no attachment. Active users only, each once.
  - Subject: `Audit <number> submitted — <location>`
  - Body: `<rep> submitted audit <number> for <location> (<hospital>) on <Mon d, yyyy>.` / `Result: Completed — every line matches` or `Result: Discrepancy — n missing, n extra` / `Expiry: n expired, n expiring within 90 days` or `Expiry: none` / `The audit report PDF is saved in Files on the audit:` + `<org url>/<visit id>`. A trunk audit has no hospital in brackets.
- The email is on the audit's **Activity** timeline (§4.14, `demo_p_EmailLog`).
- When the office reconciles a Discrepancy (Run on the tally card: Discrepancy → Completed), the PDF is made again and saved as a **new version of the same file**: status still Submitted, a Recon column in Audit details, and a *Reconciled:* date. No second email. An audit that is Completed at submit gets one PDF only.

**PDF content (page `demo_p_AuditPdf`, controller `demo_p_AuditPdfController`)**
- Header: "Demo" left; "Audit Report" and "Audit Number: <Visit Name>" right.
- Info grid: Account (the hospital; "—" for a trunk), Location, Audit type | Status, Quarter (`2026-Q4`, from Submitted On), Submitted (MM/dd/yyyy) | Reconciled (only after a reconcile). Status is always **Submitted** for a submitted audit, also on the reconciled version (user review 2026-12-13); the result (Completed / Discrepancy) is in the email and on the record.
- *Audit details*: Product Code | Product | Lot / Serial | Expected | Counted, one row per Tally row, so the location's stock at submit and the counted items together: missing items (Counted below Expected) and extra items (Expected 0) both show. Counted = units scanned. Unknown barcodes last, as "Unknown product" with the scanned code. On the reconciled version a **Recon** column after Counted (signed; blank where the office changed nothing). A note when units were counted and then used on an ESS before the submit (Accounted): they are not a difference.
- No *Scan vs system* section (removed after the user's review, 2026-12-13).
- *Expiration*: as the hub's Expiry tab: the location's stock at submit (Tally rows with Expected > 0) plus counted items with an expiry, one row per item, earliest expiry; Expired before the submit date, or "Expires within N days" (N = `demo_p_Settings__c.demo_p_Expiring_Days__c`, 90). None: "No item is expired or expires in the next 90 days."
- *Demo Representative(s)*: Primary Owner.
- Footer: "Confidential – for internal use only. · Demo".
- "Reconciled" is derived (Completed and any Recon ≠ 0; date = last Tally change), so no new field and no field permissions.

**How it runs**
- `demo_p_AuditHooks` (after update, same router as before): into Submitted from an open status → tally → `demo_p_AuditPdfJob.enqueueSubmitted`; Discrepancy → Completed → `enqueueReconciled`. An offline submit is the same Visit update when the draft syncs, so it is the same path. The job runs after the commit, as the user who saved (rep on submit, office user on reconcile).
- `demo_p_AuditPdfJob` (Queueable, AllowsCallouts, without sharing): renders all PDFs first (`getContentAsPDF` counts as a callout), then saves:
  - submit, no file for this submission yet → new ContentVersion, FirstPublishLocationId = the audit; then the email;
  - reconcile, Completed, newest version doesn't show the current tally → new version (`ContentDocumentId`, ReasonForChange "Reconciled by the office: audit Completed"); if Salesforce refuses the version, the report is saved as a new file instead (note in the log);
  - reconcile but the submit's file is missing → a new file, still no email.
- **Office access to the file:** the Visit link gives other users Viewer only, and a new version needs Collaborator. So each new audit PDF gets a Collaborator link for every active holder of custom permission `demo_p_Recon` (today Jordan and the admin). Other users keep Viewer through the audit.
- **Idempotent:** submit is skipped when the audit already has an audit PDF created at or after the tally snapshot (a resubmit makes new Tally rows, so it gets a new file); reconcile is skipped when the newest version's Description already carries the tally fingerprint (MD5 of status + every Tally row's figures).
- **Never fails the submit or the reconcile**; enqueue never throws (dedupe per transaction, queueable limit checked). Audits have no SAP panel, so outcome lines ("Audit PDF saved to Files — …", "Audit PDF emailed to N people", "… not sent / not saved / not shared (reason)") go to the debug log only.

**Classes / metadata:** `demo_p_AuditPdfController`, page `demo_p_AuditPdf`, `demo_p_AuditPdfJob`, `demo_p_EmailLog` (shared with the ESS emails), `demo_p_AuditHooks` (6 lines), test `demo_p_AuditPdfTest` (added to the tests list).

**Needs before or with the release**
- Page access: like `demo_p_EssPdf`, page `demo_p_AuditPdf` (and class `demo_p_AuditPdfController`) must be enabled in `demo_p_Base` and `demo_p_Admin_Setup`, or a rep's job may render the "Insufficient privileges" page into the PDF. Approved by the user (2026-12-13); applied by the permission-set change, which ships with this release.
- Deliverability: if email deliverability is off, the email is refused and only logged; the PDF is still saved.

**Sample render (not the deployed page):** the page expanded by hand with the controller's numbers for audit 00001655 (reconciled) and 00001656 (completed at submit), read-only, rendered with `Blob.toPdf` (the same PDF engine). Layout as above (second version after the user's review: Status Submitted, Expected / Counted / Recon in Audit details, no Scan vs system).

**Tests (`demo_p_AuditPdfTest`)**: submit (file title, owner, Collaborator for the office, email recipients / subject / body, page content, no second file); Audit details rows (stock + counted, missing and extra, unknown last), Status Submitted; reconcile (same document, 2 versions, no new email, Recon column and Reconciled on the page, Status still Submitted, idempotent); reconcile by a user without file access (version or fallback file); trunk audit with every line matching and no expiry (one PDF only); ESS approval and ESS PDF emails logged (EmailMessage, relations, Email task, PDF on the logged email); `demo_p_EmailLog` direct paths and failures; helpers and guards.
