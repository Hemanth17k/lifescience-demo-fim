# 02 — Shot list

Every screenshot for the deck (`03`) and the video (`05`). Data, record tokens (`00002343`, `PR-0621`, …) and run steps (`R..`) come from `01_Demo_Run.md`. IDs are numbered in capture order.

**Totals: 20 phone shots (P01–P20) + 14 desktop shots (D01–D14) = 34.** Every shot is used at least once (see the last column). The deck has 39 slides and the video 36 scenes (V01–V36). The PDF (`04`) has diagrams only, like the reference; its persona × screen matrix points to deck slides instead of embedding shots.

**Not shot (user decisions 2026-12-13):** no camera view (every unit is typed with Add; the Scan button gets a callout as the real-phone option); no area director screens (no approval in the run).

## 1. Capture rules

**Phone (P..)**
- Android emulator, Salesforce mobile app, logged in as Tara Mendez (`dptm`), app **Field Inventory**.
- Portrait, at the emulator's native resolution: a Pixel 7 AVD gives **1080 × 2400**. Check with `adb shell wm size` and keep that size for every P shot (confirm).
- Capture: `adb exec-out screencap -p > Pnn_<name>.png`. No resizing at capture time.
- Clean status bar (emulator only, nothing in Salesforce): `adb shell settings put global sysui_demo_allowed 1`, then `am broadcast -a com.android.systemui.demo -e command enter`, clock `-e command clock -e hhmm 0941`, full battery, no notification icons. **P03 is the exception:** it must show the airplane-mode icon.
- Typing: the emulator keyboard, or `adb shell input text <value>`. Hide the keyboard (`adb shell input keyevent 111`) before every shot except P07, where the typed value is the point.
- Wait for *Saving…* to clear on every line or count before shooting.
- **P14:** frame or crop to the top "Audit assigned" row; older "AD decided: …" rows from build tests may be in the list (`01` B11).

**Desktop (D..)**
- Chrome through browser automation, viewport **1920 × 1120** at 100 % zoom (device scale 1). The admin logs in, then **Login-As** Jordan Price.
- Crop the top **Login-As bar** (about 40 px; measure once) so every D shot is exactly **1920 × 1080**. The bar shows the username, so it never appears in an artifact.
- App: **Field Inventory**. Close any utility bar or pop-up before shooting. No browser chrome.
- **No approval text in frame** (`01` B11): in D05 and D06 crop or mask the choice notes that mention "the AD" (Mark PO Pending, Discard ESS) **(confirm)**.
- PDF shots (D04, D10, D13): open the file from the record's Files, use the preview at 100 %, and crop to the first page. Also export page 1 of the PDF as PNG (from the downloaded file) for a 1:1 inset.

**Callouts (all shots)**
- The numbers below are the callout numbers on the deck slide and the highlight order in the video. Labels are short; the deck (`03`) gives each a heading and a sentence.
- Style: purple `#5B45B5` numbered circle (white number) and a purple rounded outline around the target. In the video, one outline at a time, in callout order.
- Place them after capture. Coordinates are measured on the final 1080 × 2400 / 1920 × 1080 image.

**File names:** `Pnn_<short-name>.png` / `Dnn_<short-name>.png` in `Docs/demo_p_Artifacts/shots/` (not committed until the user approves the images).

## 2. Phone shots (Tara Mendez, TM · Android emulator)

| Shot | Persona | Device | Screen / navigation path | Required state | What to highlight (callouts) | Used in |
|---|---|---|---|---|---|---|
| **P01** | Tara (TM) | Phone | App → Field Inventory → navigation menu | R01 | 1 Field Inventory · 2 My Inventory, Hospital Inventory · 3 New ESS · 4 My Delivery · 5 Visits | Deck 4 |
| **P02** | Tara (TM) | Phone | Menu → My Inventory (online) | R02, online | 1 TM Trunk - Tara Mendez · 2 Expired 1 badge · 3 All / Expired chips · 4 Expired tag on Guide Sheath 8F LGS2311 · 5 Updated chip | Deck 7 · Video V03 |
| **P03** | Tara (TM) | Phone | Airplane mode on → My Inventory | R02, offline | 1 Airplane-mode icon · 2 "Saved data · updated hh:mm" chip · 3 Trunk list still shown | Deck 37 · Video V04 |
| **P04** | Tara (TM) | Phone | Menu → Hospital Inventory → Hospital: Northgate General | R03 | 1 Hospital picker (6 hospitals) · 2 Expired count · 3 Consignment rows (LASP2408, SNCOIL0003, LMC2313) | Deck 36 |
| **P05** | Tara (TM) | Phone | Menu → New ESS (form filled, before Create ESS) | R04, before Create | 1 Hospital: Northgate General · 2 Date · 3 Co-owners (optional): Casey Shah · 4 Notes · 5 Create ESS | Deck 8 · Video V05 |
| **P06** | Tara (TM) | Phone | New ESS → *Visit is scheduled* | R05 | 1 Visit number `00002343` · 2 Co-owners: Casey Shah · 3 Open | Video V06 |
| **P07** | Tara (TM) | Phone | ESS hub → Add Products → Add box open, `LMC2402` typed (keyboard may show) | R07, before Enter | 1 Stock from · 2 Scan (real phone: point at the label) · 3 Add · 4 Lot / Serial box with LMC2402 ("Type or scan, then Enter") | Deck 9 · Video V07 |
| **P08** | Tara (TM) | Phone | ESS hub → Add Products, both lines in view | R09 | 1 From Tara Mendez · 2 Not in TS Inventory · 3 Reason for charge · 4 Delete line | Deck 10 · Video V08, V09 |
| **P09** | Tara (TM) | Phone | ESS hub → Replenishment | R10 | 1 Replenish toggle, "Replenish 2 of 2 units" · 2 − / + counter | Deck 11 · Video V10 |
| **P10** | Tara (TM) | Phone | ESS hub → Submit (top) | R11 | 1 Visit block · 2 Order `00000838` · 3 Lines with From Tara Mendez / Not in TS Inventory · 4 Total charge $1,350.00 | Deck 12 · Video V11 |
| **P11** | Tara (TM) | Phone | Submit → Authorization signature (before Submit ESS) | R12, before Submit | 1 Full name · 2 Title · 3 Draw / Type · 4 Signature preview · 5 Submit ESS | Deck 13 · Video V12 |
| **P12** | Tara (TM) | Phone | Submit tab after submit (read-only) | R13 | 1 "ESS submitted…" message · 2 Signed by Dr. Morgan Lee · 3 View PDF | Deck 14 · Video V13 |
| **P13** | Tara (TM) | Phone | Menu → My Delivery → Refresh | R21 | 1 SHIPPED card, Tracking 794600151213 · 2 Track ↗ · 3 Progress line · 4 Products (Microcatheter 021, Detachable Coil 3 mm) · 5 Sample cards (static) · 6 Refresh | Deck 15 · Video V20, V21 |
| **P14** | Tara (TM) | Phone | In-app notifications (bell) | R25 | 1 Audit assigned — TM Trunk - Tara Mendez — due `12/20/2026` | Deck 16 · Video V24 |
| **P15** | Tara (TM) | Phone | Notification → audit `00002344` (or Visits → My Audits – Open) | R26 | 1 Audit `00002344`, TM Trunk - Tara Mendez · 2 Due date `12/20/2026` · 3 Open Audit | Deck 27 |
| **P16** | Tara (TM) | Phone | Open Audit → Scan | R27 (all 8 counted) | 1 Scan (13) tab · 2 Add · 3 Scan (real phone) · 4 Quantity box (LASP2401 = 3) · 5 "Not in this location's stock" (LASP2408) · 6 Submit | Deck 28 · Video V25 |
| **P17** | Tara (TM) | Phone | Open Audit → Discrepancy | R28 | 1 Counted 13 · Expected 13 · 2 −1 missing · 3 +1 extra · 4 MISSING: Microcatheter 021 · 5 EXTRA: Aspiration Catheter 6F LASP2408 · 6 Matched (6) | Deck 29 · Video V26 |
| **P18** | Tara (TM) | Phone | Open Audit → Expiry | R29 | 1 "1 expired · 1 expiring within 90 days" · 2 EXPIRED: Guide Sheath 8F LGS2311 · 3 EXPIRING: Microcatheter 021 LMC2402 · 4 OK (5) | Deck 30 · Video V27 |
| **P19** | Tara (TM) | Phone | Open Audit → Submit → confirm dialog | R30, dialog open | 1 "2 items differ…" message · 2 Submit | Deck 31 · Video V28 |
| **P20** | Tara (TM) | Phone | My Delivery → Refresh | R37 | 1 DELIVERED badge · 2 Progress line complete | Video V35 |

## 3. Desktop shots (Jordan Price, Back Office · 1920 × 1080, Field Inventory app)

| Shot | Persona | Device | Screen / navigation path | Required state | What to highlight (callouts) | Used in |
|---|---|---|---|---|---|---|
| **D01** | Jordan (Back Office) | Desktop | Field Inventory home | R14 | 1 App Launcher + "Field Inventory" · 2 Tabs: Accounts, Contacts, Visits, Locations · 3 Search · 4 Notifications bell | Deck 5 |
| **D02** | Jordan (Back Office) | Desktop | Bell open over Visits → *ESS – Submitted* | R15 | 1 "ESS submitted — Northgate General — Tara Mendez" · 2 List view *ESS – Submitted* · 3 Row `00002343` | Deck 18 · Video V17 |
| **D03** | Jordan (Back Office) | Desktop | ESS `00002343` record page | R16 | 1 Status Submitted · 2 Back Office action · 3 Sent to SAP panel · 4 Co-owners: Casey Shah · 5 Authorization Signature fields · 6 Files: ESS PDF | Deck 19 · Video V15 |
| **D04** | Jordan (Back Office) | Desktop | ESS → Files → `ESS-00002343_Northgate General_2026-12-13.pdf` (page 1) | R17 | 1 ESS #: `00002343` · 2 Account + Date · 3 TS Owner · 4 Reason for Charge + Unit Price · 5 Total $1,350.00 · 6 Facility Signature · 7 Representative(s) | Deck 20 · Video V14 |
| **D05** | Jordan (Back Office) | Desktop | ESS → Back Office action dialog (status Submitted) | R18, before choosing | 1 "This ESS is Submitted" · 2 Mark PO Pending · 3 Replenishment request `PR-0621` | Deck 21 · Video V18 |
| **D06** | Jordan (Back Office) | Desktop | Back Office dialog → Replenishment → `PR-0621` with tracking typed | R20, before Ship | 1 `PR-0621` 2 units for TM Trunk - Tara Mendez · 2 Tracking Number 794600151213 · 3 Ship | Deck 22 · Video V19 |
| **D07** | Jordan (Back Office) | Desktop | Accounts → Northgate General → Details tab → Locations list | R22 | 1 Locations list (Back Office and admin only) · 2 Consignment - Northgate General, CONSIGN | Deck 23 |
| **D08** | Jordan (Back Office) | Desktop | Locations → *FIM Locations* → TM Trunk - Tara Mendez | R23 | 1 TM Trunk - Tara Mendez, TRUNK · 2 Create Audit · 3 Inventory list · 4 Audits list | Deck 24 |
| **D09** | Jordan (Back Office) | Desktop | Location → Create Audit dialog (before Create) | R24, before Create | 1 Assign to: Tara Mendez · 2 Due date `12/20/2026` · 3 Create | Deck 25 · Video V23 |
| **D10** | Jordan (Back Office) | Desktop | Audit → Files → `Audit-00002344_TM Trunk - Tara Mendez_2026-12-13.pdf`, version 1 (page 1) | R31 | 1 Status Submitted · 2 Audit details: Expected / Counted · 3 Expiration section | Video V29 |
| **D11** | Jordan (Back Office) | Desktop | Visits → *Audits – Discrepancy* → `00002344` → tally card | R32 | 1 Status Discrepancy · 2 Guide Sheath 8F LGS2311 "(expired)" in red · 3 Microcatheter 021 Diff −1 · 4 Aspiration Catheter 6F LASP2408 Diff +1 · 5 Recon boxes · 6 Help text | Deck 32 · Video V30, V31 |
| **D12** | Jordan (Back Office) | Desktop | Same tally after Recon +1 / −1 and Save Recon & Run | R33 | 1 Recon +1 / −1 · 2 Every Diff 0 · 3 Status Completed · 4 Save Recon & Run | Deck 33 · Video V32 |
| **D13** | Jordan (Back Office) | Desktop | Same file, version 2 (page 1) | R34 | 1 Reconciled date · 2 Recon column (+1 / −1) · 3 Status still Submitted | Deck 34 · Video V33 |
| **D14** | Jordan (Back Office) | Desktop | ESS `00002343` record page after Receive and Close ESS | R36 | 1 Status ESS Closed · 2 Sent to SAP: PO requested, PO processed (SAP confirmation), ESS closed by back office · 3 Files: ESS PDF | Deck 35 · Video V34 |

## 4. Order of capture (follows the run)

R01 P01 → R02 P02, P03 → R03 P04 → R04 P05 → R05 P06 → R07 P07 → R09 P08 → R10 P09 → R11 P10 → R12 P11 → R13 P12 → R14 D01 → R15 D02 → R16 D03 → R17 D04 → R18 D05 → R20 D06 → R21 P13 → R22 D07 → R23 D08 → R24 D09 → R25 P14 → R26 P15 → R27 P16 → R28 P17 → R29 P18 → R30 P19 → R31 D10 → R32 D11 → R33 D12 → R34 D13 → R36 D14 → R37 P20.

A shot that misses its state can't be retaken later without redoing the run (statuses only move forward). Shots taken "before" a button (P05, P07, P11, D05, D06, D09, P19) are the ones to double-check before tapping.
