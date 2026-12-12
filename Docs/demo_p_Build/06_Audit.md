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
- [ ] Trunk audit: scan a row, use that unit on an ESS, then submit the audit. That row has Accounted −1, Diff 0.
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
| Accounted | ESS lines are matched by **stock row at the audited Location, any quantity** (a used-up row has quantity 0 and is not in the Expected snapshot). Window is inclusive: First Scan On ≤ ESS Submitted On ≤ audit Submitted On. | D28. |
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
