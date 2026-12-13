# Stage 9 — Verification and demo script

**Batch:** C. **Depends on:** all stages. **Estimate:** 0.5 h (plus fixes).

## 9.1 Build-day log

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

## 9.2 Per-user check (after seed + run-now ×2)

| User | Must see / do | Must NOT see / do |
|---|---|---|
| TM | Hospitals A, B, C (owner); own trunk + ATM's and CS's trunks read-only (also offline); ESSs where they're a co-owner (read-only, offline); all hospital stock; create/submit ESS; count audits; online + offline | Edit others' trunks; edit a submitted ESS |
| ATM | Hospital B; own trunk; TM's trunk read-only (also offline); B stock; ESS + audit online + offline; ESSs where they're a co-owner (read-only, offline) | A, C; CS's trunk |
| CS | Hospital A; own trunk; TM's trunk read-only (also offline); A stock; ESS + audit online + offline; ESSs where they're a co-owner (read-only, offline) | B, C; ATM's trunk |
| AD | All hospitals, stock, ESSs, audits (hierarchy); approve/reject lines | Back-office actions; audit Recon |
| Back Office | Everything read; PO statuses, close, discard; ship/receive; Recon + Run; create audits; run next scenario; reset | — |
| Other demo user | None of our records | — |

## 9.3 Demo script (about 20 minutes)

1. **Setup (2 min)**: Field Inventory app; hospitals from account teams; three trunks and hospital stock; expiry bands from the job.
2. **Sharing (3 min)**: TM sees ATM's and CS's trunks read-only; ATM and CS don't see each other's. Remove ATM from B and refresh: B and TM's trunk are gone. Re-add.
3. **ESS online (4 min)**: TM fills Monday's ESS at A and adds **CS as co-owner**.
   - Scan; a duplicate serial is blocked; one unit uses *Stock from: CS trunk*; one line is `Evaluation - No Charge` + replenish; submit.
   - Results: trunk stock unchanged in both trunks (since 2026-12-13, 04 §4.16), a PR to each trunk, SAP panel lines, the Back Office bell, the AD email. CS sees the ESS read-only.
4. **Per-line approval (2 min)**: AD opens the email link and approves one line, rejects one with a comment. Rep bell; PR for the approved line.
5. **ESS offline (3 min)**: CS on the phone, airplane mode: ESS at A, unknown barcode, submit. Back online: *Submitted Offline*, *Not in trunk*, SAP panel.
6. **Back office (2 min)**: PO Pending → PO Processed → Closed; ship → receive → new stock in the trunk + bell.
7. **Audit (3 min)**: Wednesday's Discrepancy at A. Tally shows Diff −1; Back Office types Recon +1, Run, Completed. CS's overdue audit shows *No Scan Submitted*. Recon Admin creates a new audit; the rep gets the bell.
8. **Wrap (1 min)**: the job ran Monday and Wednesday and stopped itself; reset in one click.

## 9.4 Rollback

1. Reset (`demo_p_reset.apex`).
2. **Take the guard lines out of the other demos' triggers and flow.**
3. Then a destructive deploy of our stage manifests (`manifest/demo_p_stage<N>.xml`, in reverse order).
4. The org-wide additions (Visit RTs, WorkTypes, team role values) stay unless asked.
