# Stage 8 — Seed data, scenario job (Monday + Wednesday), reset

**Batch:** C. **Depends on:** Stages 1–6. **Estimate:** 0.75 h. **Decisions:** D6, D9, D19.

## 8.1 Goal

- A small fixed baseline.
- A scheduled job that changes the demo data by itself **twice: Monday 01:00 and Wednesday 01:00** (America/Los_Angeles), then stops. Each run adds stock, ages expiry dates, and creates ESS and audit work for TM, ATM and CS (online and offline), so the org looks different through the week.
- A reset back to the baseline.

## 8.2 Seed (`demo_p_SeedService.seedUsers()` then `seedData()`: two runs of `scripts/apex/demo_p_seed.apex`, steps 1 and 2; safe to run twice)

Names are fictional. Seed records carry `demo_p_Scenario__c = 'Seed'` where the field exists.

| What | Records |
|---|---|
| Users (5) | TM, ATM, CS, AD, Back Office. Profiles, roles, permission sets, PSLs from Stage 2. Created in a **separate first run** (`seedUsers()`) because user/role/permission-set DML can't mix with Account DML in one transaction; `seedData()` does the rest. Usernames `<alias>.demo_p@<unique suffix>`; email = the running admin's |
| Hospitals (3, RT `demo_p_Hospital`, **owner TM**) | A Northgate General; B Lakeside Medical Center; C Maple Ridge Hospital |
| Account teams | A: CS (`CS`), AD (`AD`) · B: ATM (`ATM`), AD · C: AD. TM is the owner of all three |
| Shared base-demo accounts (**not seeded**) | Since 2026-12-13 the hospital list also has 3 base-demo `SDO_Account_Simple` accounts: Accusage, Inc.; Allied Technologies; Plasmosis, Inc. (Stage 2 §2.2a). Each has 4 team rows: TM `TM`, ATM `ATM`, CS `CS`, AD `AD`. They were added once by `demo_p_deploy/team_shared_accounts.apex` (rollback `unteam_shared_accounts.apex`). `seedData()` neither creates nor deletes them: it only adds missing team rows on our 3 hospitals. These accounts exist only in `Demo`, so on another org the script has to be adapted (account Ids) or skipped. On 2026-12-13 their standard `Type` was set to `Hospital` (was Mid-Market / Enterprise / Mid-Market) by `demo_p_deploy/type_shared_accounts.apex` (rollback `untype_shared_accounts.apex`); seed and reset don't touch it. Each has a `CONSIGN` Location since 2026-12-13 (option (b), live in the combined Apex release `0Afak00000wZGEzCAO`). A `CONSIGN` on a non-Hospital account is owned by its `TM` team row (Tara) and shared Read with its team (Stage 3 §3.2). The Locations were created by `demo_p_deploy/consign_shared_accounts.apex` (dry run first, then `DRY_RUN = false`): **Consignment - Accusage, Inc.** `131ak000002AeZJAA0`, **Consignment - Allied Technologies** `131ak000002AeZKAA0`, **Consignment - Plasmosis, Inc.** `131ak000002AeZLAA0`. They hold 10 stock rows (16 units); each consignment has 1 expired row and 1 that expires within 90 days. Rollback: `unconsign_shared_accounts.apex`. `seedData()` doesn't create these consignments, so a reseed won't recreate them unless the seed is changed. Their stock rows are tagged `Seed`, so reset (§8.6 step 3, not built yet) keeps them instead of deleting them. That reset's baseline restore must skip rows that aren't in the seed list |
| Products (6, RT `demo_p_Device`) | Neuro: Aspiration Catheter 6F (lot), Microcatheter 021 (lot), Detachable Coil 3 mm (serialized). Vascular: Thrombectomy System (serialized), Guide Sheath 8F (lot). `UNKNOWN` (price 0, no GTIN). Demo GTIN-14s with valid GS1 check digits on GS1 prefix 952 (reserved for demonstrations): `09520123000011` … `09520123000059`, stored as 14 digits (2026-12-12; were `000000100016` … with wrong check digits) |
| Prices | Standard Price Book, USD |
| Locations (6, `demo_p_Is_Demo__c`) | `TRUNK` for TM, ATM, CS; `CONSIGN` for A, B, C |
| Stock rows (15) | TM trunk 5 (1 expiring +45 d); ATM trunk 3; CS trunk 3 (1 expired); `CONSIGN` A 2, B 1, C 1 |
| Settings | Switch on; 90 days; Back Office user; WorkType Ids; run counter 0 |

Resulting visibility: see Stage 3 §3.2 table.

## 8.3 Scenario job: how it works

| Piece | Behaviour |
|---|---|
| `demo_p_ScenarioScheduler` (Schedulable) | `start()` schedules cron `0 0 1 ? * MON,WED` as **"demo_p Scenario Job"**. Each fire: run = `demo_p_Scenario_Run__c + 1`; save; enqueue `demo_p_ScenarioQueueable(run)`. **On run 2 it calls `System.abortJob(ctx.getTriggerId())`**, so it stops itself. If started midweek, the first fire (Mon or Wed, whichever comes first) is run 1 |
| `demo_p_ScenarioQueueable` | Does the run's steps (§8.4) as an async job, so the scheduler's transaction stays small. Our triggers run normally, so submits it makes go through the real submit/approval/tally logic |
| Run-now button | Tab *Scenario* (Back Office): **Run next scenario day** (runs run N+1 now; nothing after run 2) and **Reset demo**. Same as `scripts/apex/demo_p_run_next.apex` |
| Owners | Records are created with explicit owners (TM, ATM, CS), not the admin who scheduled |
| Tags | Every record it creates gets `demo_p_Scenario__c = 'Run <n>'` (Visits, stock rows) |
| Failures | Each step has its own try/catch; a failed step sends a bell to Back Office with the message; the rest still run |

## 8.4 What each run does

| Run | Stock | ESS | Audit | Replenishment / back office |
|---|---|---|---|---|
| **1 — Monday 01:00: new week** | +1 row in each trunk (TM's expiring +60 d); +1 row `CONSIGN` A | **New** ESS for TM (A), ATM (B), CS (A): one each, to fill online or offline. **Job-submitted** by TM at B with **co-owner ATM**: 2 charge lines + replenish (one *Stock from: ATM trunk*) and 1 `Evaluation - No Charge` + replenish, giving an AD email and a pending line | **New** audits: TM consignment A (due Thu), ATM trunk (due Thu), CS trunk (due **Tue**, so it's overdue by run 2). Bells to each rep | The job's ESS raises 2 PRs: TM trunk and ATM trunk |
| **2 — Wednesday 01:00: mid-week** | Aging: a TM trunk row → expiry +20 d (**Expiring**); `CONSIGN` B row → yesterday (**Expired**); an ATM trunk row → yesterday (**Expired**) | **Job-submitted** by ATM at B with one unknown barcode (shows *Not in trunk*). **New** ESS for TM at C | CS trunk audit still New/In Progress → **No Scan Submitted**. **Job-submitted** TM consignment A count with one unit missing → **Discrepancy** (tally Diff −1). New TM trunk audit due next Mon | Monday's PR → **In transit**, then a second PR → **Received** (new stock + bell). Monday's ESS → PO Pending → **PO Processed**. **Job stops** |

Every run gives each rep (TM, ATM, CS) something to do, online or offline.

## 8.5 Done live in the demo (not by the job)

- Duplicate serial blocked
- AD approves / rejects lines
- Back Office closes / discards
- Remove the ATM from B, so trunk and hospital access disappear (the ATM's team rows on the shared base-demo accounts share no trunks, so this still works)
- Office Recon + Run turns a Discrepancy into Completed
- Recon Admin creates an audit
- Offline ESS and audit on the phone

## 8.6 Reset (`demo_p_ScenarioService.reset()`: *Reset demo* button + `scripts/apex/demo_p_reset.apex`)

1. Abort "demo_p Scenario Job" if scheduled.
2. Delete all Visits with our RTs (incl. ones made live), their Orders, lines and Audit Lines, and ProductRequests with our RT.
3. Delete stock rows not tagged `Seed`; restore seed rows' quantity and expiry from the baseline in `demo_p_SeedService`.
4. Restore account teams to the seed list (sharing recomputes). **Keep the 12 team rows on the 3 shared base-demo accounts** (§8.2). Either restore only `demo_p_Hospital` teams, or add those rows to the list. A reset that deletes every team row of our users outside the seed list would drop the shared accounts from the New ESS picker. Not built yet as of 2026-12-13.
5. Run counter = 0; optionally `start()` again.

## 8.7 Acceptance

- [ ] Seed twice: no duplicates.
- [ ] Run-now ×2: every outcome in §8.4 appears; a third press does nothing.
- [ ] Scheduled: after run 2, `SELECT Id FROM CronTrigger WHERE CronJobDetail.Name = 'demo_p Scenario Job'` returns nothing.
- [ ] Reset: 15 stock rows, no ESS/audit Visits, job gone, counter 0.
- [ ] Other demos' record counts (Visits, Locations outside our RTs/flag) unchanged.
