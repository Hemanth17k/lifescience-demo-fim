# 01 — The scripted demo run (single source of names and numbers)

**Purpose.** One run in the `Demo` org that produces every screenshot for the user guide deck (`03`), the end-to-end PDF (`04`) and the video (`05`). Every name, lot, serial, price and record number in those files comes from this page. The other files quote run step IDs (`R..`) and shot IDs (`P..` phone, `D..` desktop, defined in `02_Shot_List.md`); they don't restate data.

**Status.** Written 2026-12-13 from the build docs (`Docs/demo_p_Build/00`–`10`) and **read-only** queries of `Demo` (`sf data query -o Demo`). Nothing was changed in the org. Items marked **(confirm)** need a decision or a check before or during capture.

**User decisions applied (2026-12-13):**
1. **No camera.** The emulator camera doesn't work. Every unit is typed with **Add** (lot or serial number). No shot shows a camera view; the artifacts mention **Scan** only as the real-phone option, with a callout on the Scan button.
2. **Minimal ESS.** The ESS has **two** lines: one unit from Tara's trunk and one *Not in TS Inventory* unit.
3. **No approval process.** Both lines use **Invoice at Best Price - Charge**, which never needs area director approval, so replenishment goes straight to back office. The area director has no step, shot, slide or scene; the PDF mentions approvals in one footnote only.

**Branding rule.** Artifact text says "Field Inventory" / "FIM", "Accellor", "Demo". No client name, no API names (`demo_p_…`) on slides, captions or diagram nodes.

---

## 1. What is live (checked against the org, 2026-12-13)

The deployed Apex of `demo_p_EssSubmitService`, `demo_p_EssPdfJob`, `demo_p_AuditService` and `demo_p_EssBackOfficeController` matches the repo (`demo_p/batch-a`, HEAD `844d1b9`) apart from a trailing newline. So these build-doc items marked "not deployed yet" **are live**:

| Feature | Build doc | Live evidence |
|---|---|---|
| "Not in TS Inventory" only when the lot / serial is absent from the stock owner's trunk; ESS lines take **no** stock | 04 §4.16 | Org copy of `demo_p_EssSubmitService` (presence check, no quantity change) |
| Signature image deleted after the ESS PDF is made (Signed By / Title / On kept) | 04 §4.15 | Org copy of `demo_p_EssPdfJob` (`emptyRecycleBin`) |
| Emails logged on the Visit Activity timeline | 04 §4.14 | `demo_p_EmailLog` deployed 2026-12-13 |
| Audit hub tabs Scan / Discrepancy / Expiry, one Submit | 06 §6.7 | `demo_p_auditHub`, `demo_p_auditExpiry` deployed |
| Audit Report PDF ("Submitted"; Recon column after reconcile; new version) + email to rep and creator | 06 §6.8 | `demo_p_AuditPdfJob`, page `demo_p_AuditPdf` deployed |
| My Delivery tab (cards by date, FedEx tracking, online only) + Tracking Number at Ship | 10, 05 §5.8 | Tab `demo_p_My_Delivery`, `demo_p_DeliveryController`; tracking code in the org copy |
| Account page: Locations list (Back Office and admin) | commits `00a3e18`, `1636110` | `demo_p_Account_Page` assigned to both profiles for Hospital and shared accounts |
| Kill switch | 00 §3 | `demo_p_Triggers_On__c = true` |

**Not built — keep out of every artifact:** the scenario job (Monday / Wednesday runs), the *Scenario* tab, *Run next scenario day*, *Reset demo*, and job-driven *No Scan Submitted*. No `demo_p_Scenario*` class exists in the org and the app has no Scenario tab (08 §8.3–8.6 are spec only).

**The Field Inventory app has exactly 8 nav items:** Accounts, Contacts, Visits, Locations, My Inventory, Hospital Inventory, New ESS, My Delivery. Who sees which is in `04_Document_Outline.md` page 4.

---

## 2. Cast

| Persona | Person | Username prefix | Device in the run | Role in the story |
|---|---|---|---|---|
| Territory Manager (TM) | **Tara Mendez** | `dptm` | Phone (Android emulator, Salesforce mobile app) | Owns the trunk and the 3 FIM hospitals; creates and submits the ESS; counts the trunk audit |
| Associate TM (ATM) | **Alex Turner** | `dpatm` (confirmed in the org 2026-12-13: active, role ATM) | — (no shots) | Described in the deck from Tara's shots |
| Clinical Specialist (CS) | **Casey Shah** | `dpcs` | — (no shots) | Co-owner of the ESS (gets the PDF email) |
| Back Office | **Jordan Price** | `dpbo` | Desktop (Login-As) | PO status, ship with tracking, receive, create audit, Recon |
| Admin | the org admin | — | Desktop | Logs in, uses Login-As for Jordan; no story role |

Not in the storyboard: **Dana Adler** (Area Director, `dpad`). Dana is still on the Northgate General team in the org but has nothing to do in this run, because no line needs approval. Use they/them for every person in artifact text.

---

## 3. Data used by the run (read-only, from the org)

**Hospital:** **Northgate General** (FIM hospital; owner Tara Mendez; team: Casey Shah `CS`, Dana Adler `AD`).

**Products and list prices** (Standard Price Book, USD):

| Code | Product | Tracking | List price |
|---|---|---|---|
| DP-ASP6F | Aspiration Catheter 6F | Lot | $1,200 |
| DP-MC021 | Microcatheter 021 | Lot | $450 |
| DP-COIL3 | Detachable Coil 3 mm | Serial | $900 |
| DP-THROMB | Thrombectomy System | Serial | $6,500 |
| DP-GS8F | Guide Sheath 8F | Lot | $300 |

**Reason for charge used in the run:** **Invoice at Best Price - Charge** (the default) on both lines. It is charged at list price and never needs approval, so the replenishment request is raised at submit and goes straight to back office. The reasons that would need approval (Opened/Unused - No Charge, Demo In Field (Non-sterile use), Evaluation - No Charge, with Replenish on) are **not used** anywhere in the run.

**TM Trunk - Tara Mendez** (7 rows, 13 units; same as the scan sheet `demo_p_deploy/scan_sheets/Tara Mendez Inventory.pdf`, pages 1–2):

| Product | Lot / Serial | Qty | Expiry | Band |
|---|---|---|---|---|
| Aspiration Catheter 6F | LASP2401 | 3 | 2028-01-14 | OK |
| Detachable Coil 3 mm | SNCOIL0001 | 1 | 2027-10-06 | OK |
| Detachable Coil 3 mm | S2612111 | 1 | 2027-12-11 | OK |
| Guide Sheath 8F | LGS2311 | 1 | 2026-11-21 | **Expired** |
| Guide Sheath 8F | LGS2403 | 4 | 2027-08-17 | OK |
| Microcatheter 021 | LMC2402 | 2 | 2027-01-24 | Expiring (≤ 90 days) |
| Thrombectomy System | SNTH0001 | 1 | 2028-04-23 | OK |

**Consignment - Northgate General** (sheet page 7): Aspiration Catheter 6F LASP2408 ×2 (2027-09-06) · Detachable Coil 3 mm SNCOIL0003 ×1 (2027-04-09) · Microcatheter 021 LMC2313 ×1 (2026-10-27, Expired).

**What to type.** Every unit is entered with **Add** by typing its lot or serial number, then Enter. Type with the emulator keyboard, or `adb shell input text <value>` then `adb shell input keyevent 66` (Enter). On a real phone, **Scan** reads the same labels from the scan sheet; it is mentioned in the artifacts as an option and never filmed.

| Step | Type | Found in | Then |
|---|---|---|---|
| R07 (ESS line 1) | `LMC2402` | TM Trunk - Tara Mendez | Line added at once: *From Tara Mendez* |
| R08 (ESS line 2) | `SNCOIL0003` | no trunk (it is Northgate consignment stock) | *Pick the product* → **Detachable Coil 3 mm (DP-COIL3)** → **Add line**: *Not in TS Inventory* |
| R27 (audit, 8 items) | `LASP2401`, `SNCOIL0001`, `S2612111`, `LGS2311`, `LGS2403`, `LMC2402`, `SNTH0001`, `LASP2408` | the first 7 in TM Trunk - Tara Mendez; `LASP2408` not in it | First 7: row at once, with the stock's expiry. `LASP2408`: *Pick the product* → **Aspiration Catheter 6F (DP-ASP6F)** → **Count it**: *Not in this location's stock*, no expiry date |

---

## 4. Fixed inputs and record-number tokens

**Fixed by the run (use exactly these everywhere):**

| Item | Value |
|---|---|
| Hospital | Northgate General |
| Co-owner | Casey Shah |
| ESS Notes | `Cath Lab 2 · neuro case (demo)` |
| ESS Type, Patient Details | left blank (never type patient data) |
| Line 1 | Microcatheter 021 · LMC2402 · typed · from Tara's trunk → **From Tara Mendez** · Invoice at Best Price - Charge · $450.00 · Replenish **on** |
| Line 2 | Detachable Coil 3 mm · SNCOIL0003 · typed, product picked → **Not in TS Inventory** (Salesforce has no stock record of it; still charged) · Invoice at Best Price - Charge · $900.00 · Replenish **on** |
| Replenishment | "Replenish 2 of 2 units", toggle on (the default; nothing to change) |
| Total charge | **$1,350.00** |
| Signature | Full name **Dr. Morgan Lee** · Title **Cath Lab Manager** · Type mode |
| Replenishment request | **One** request `PR-0621` with 2 lines (both units go back to TM Trunk - Tara Mendez) |
| Tracking number | **`794600151213`** (12 digits, digits only, made up; not one of the static demo cards' 771244093381 / 552109371046) |
| Audit | Trunk audit on **TM Trunk - Tara Mendez**, assigned to Tara, due date = default (run date + 7) |
| Audit result before Recon | **Discrepancy (2 items)**: Microcatheter 021 LMC2402 −1 (missing), Aspiration Catheter 6F LASP2408 +1 (extra); expired item Guide Sheath 8F LGS2311 |
| Recon | LMC2402 **+1** (used on the ESS), LASP2408 **−1** (hospital unit, back to the Northgate consignment) → **Completed** |

**Tokens: system-assigned, filled in after the run.** Auto-numbers in this shared org jump (Visits went 00002043 → 00002219 → 00002281 on 2026-12-13), so none is predicted. Record each value at the step shown, then find-and-replace the token in `02`–`05` and in the deck / video sources. Captions in `05` contain **no** tokens on purpose.

| Token | What | Recorded at | Last value seen in the org (2026-12-13) |
|---|---|---|---|
| `2026-12-13` | Capture day, `yyyy-mm-dd` (all steps on one day; see B1) | R01 | — |
| `00002343` | ESS visit number (Visit Name) | R05 ("Visit is scheduled") | 00002281 (any Visit) |
| `00000838` | ESS order number | R11 (Submit tab, Order) | 00000763 |
| `05:48` | Time of the ESS submit, `HH:mm` (prefix of the Sent to SAP lines) | R12 | — |
| `PR-0621` | The replenishment request raised at submit (2 lines, to Tara's trunk) | R16 (Sent to SAP panel) | PR-0550 |
| `00002344` | Audit visit number | R24 (Create Audit opens it) | 00002281 |
| `12/20/2026` | Audit due date (default `2026-12-13` + 7) | R24 | — |
| `R261213011` | Lot of the received microcatheter, `R<yyMMdd><nnn>` | R35 | — |
| `S261213012` | Serial of the received coil, `S<yyMMdd><nnn>` (e.g. the earlier S2612111) | R35 | S2612111 |

---

## 5. Before the run (no org changes by Claude; each item is a check or a user action)

| # | Item | Why | Status |
|---|---|---|---|
| B1 | **Timing.** Capture everything on one day, **on or after 2026-12-16**. | My Delivery shows a card for 3 days (today + 2 days before). Requests PR-0484, PR-0485 and PR-0550 (Submitted, created 2026-12-13) would otherwise show as extra *Requested* cards. Our card is newest first anyway, so an earlier date works if the shot is cropped to the top cards. | (confirm) |
| B2 | **Leftover records** that appear in list views: Tara's audits: 00002281 (Accusage consignment, New); *ESS – Submitted*: 00001571, 00001913, 00001992, 00002041, 00002042, 00002219. | They show in D02 and P15. Either clean up first (user decision; open item "delete test ESSs 00001913 / 00001992") or frame / crop so `00002343` and `00002344` are the highlighted rows. | (confirm) |
| B3 | **No open audit on TM Trunk - Tara Mendez.** | Create Audit warns when the location already has one. None today. | Checked 2026-12-13 |
| B4 | **Email deliverability = All email** (Setup → Deliverability). | Without it the ESS PDF and audit emails are refused, and the Sent to SAP panel won't say "ESS PDF emailed to 2 people". Can't be read by a query (00 §9 P2). | (confirm) |
| B5 | **Tara's password for the mobile app.** | The mobile app has no Login-As; demo users' email goes to the admin (00 §9 P4). The admin resets it (user action, not Claude). | (confirm) |
| B6 | **Login-As** for Jordan on desktop. | Used before in the build checks (04 §4.8). | Works (as of 2026-12-12) |
| B7 | **Emulator ready:** Salesforce mobile app installed, logged in as `dptm`, Field Inventory app selected, briefcase downloaded, status bar in demo mode (`02` §1). Open My Inventory, Hospital Inventory and New ESS once online so their data is cached. | Priming (07 §7.9). | (confirm) |
| B8 | **No camera.** Every unit is typed with Add (§3, What to type). No scan sheet or virtual camera scene is needed. | The emulator camera doesn't work (user, 2026-12-13). | Decided |
| B9 | **Kill switch ON** (`demo_p_Triggers_On__c`). No deploy during the capture day (deploys reset the managed-package cache: first insert 12–16 s, 04 §4.8). | Server logic runs only with the switch on. | ON (2026-12-13) |
| B11 | **Approval text still on two screens.** The Back Office dialog (D05, D06) shows each choice with its note: *Mark PO Pending* "Ask SAP for the purchase order. Lines still waiting for the AD are not affected." and, because Jordan holds the back-office admin role, *Discard ESS* "Stops this ESS. Lines waiting for the AD become Not Required. Trunk stock is not changed." Tara's bell list (P14) may also hold older "AD decided: …" rows from build tests. | The user decided to leave approvals out. Claude can't change the org: crop or mask these lines in the shots, or the user accepts them. | (confirm) |
| B10 | Northgate General has **no billing address**, so the ESS PDF prints the hospital name only (open item: add demo billing addresses to the 3 FIM hospitals). | Affects D04. | (confirm) |

---

## 6. What the emulator can't do, and the fallback

| Step | Limit on the Android emulator | Used in this run |
|---|---|---|
| R07, R08, R27 camera scan | The emulator camera doesn't work (user, 2026-12-13). | **Type every lot / serial with Add** (§3). No camera view in any shot. Deck and video say "On a real phone, tap Scan and point at the label", with a callout on the Scan button. Typed units carry no barcode expiry: a line found in a trunk takes that stock's expiry; a counted-only audit row typed by hand has none. |
| R12 drawn signature | Finger drawing needs touch input; `adb shell input swipe` draws straight lines only. | **Type** mode (Great Vibes font): same PNG path, same PDF look (04 §4.10). |
| R21 *Track ↗* | Opens the real FedEx website with a made-up number. | Don't film the FedEx page. P13 shows the Track button only. |
| R02 offline | Airplane mode works (`adb shell cmd connectivity airplane-mode enable` / `disable`), but offline priming hasn't been verified on a device (07 §7.9 risks). | Only P03 (My Inventory with *Saved data*) is shot offline; the ESS and the audit are done online. **(confirm)** |
| R25 notifications | The in-app bell list works; Android push notifications from the emulator are not checked. | Shoot the in-app bell list (P14). **(confirm)** |
| Expiry dates | The Expiry tab uses the device's date. | Leave the emulator on automatic date and time. |
| Login | No Login-As in the mobile app. | Tara logs in with their own password (B5). |

---

## 7. The run, step by step

Each step: persona · device → inputs → expected result → shots. A shot is taken **after** its step unless the step says "before".

### Part A — ESS at Northgate General (Tara, phone)

| Step | Persona · device | Do exactly this | Expected result | Shots |
|---|---|---|---|---|
| **R01** | Tara · phone | Open the Salesforce app → Field Inventory → navigation menu. Note `2026-12-13`. | Menu lists My Inventory, Hospital Inventory, New ESS, My Delivery, Visits, Accounts, Contacts (no Locations: hidden for field users). | P01 |
| **R02** | Tara · phone | My Inventory (online). Then airplane mode on → reopen My Inventory → airplane mode off. | Online: *TM Trunk - Tara Mendez*, chip *Updated hh:mm*, badge *Expired 1*, chips All / Expired, 7 rows grouped by product, *Expired* tag on Guide Sheath 8F LGS2311. Offline: same list with the chip *Saved data · updated hh:mm*, no error. | P02 (online), P03 (offline) |
| **R03** | Tara · phone | Hospital Inventory → Hospital: **Northgate General**. | 3 rows: LASP2408 ×2, SNCOIL0003 ×1, LMC2313 ×1 (Expired). The picker offers 6 hospitals (3 FIM + Accusage, Inc., Allied Technologies, Plasmosis, Inc.). | P04 |
| **R04** | Tara · phone | New ESS → Hospital **Northgate General** · Date `2026-12-13` (default today) · Co-owners (optional): tick **Casey Shah** · Type blank · Notes `Cath Lab 2 · neuro case (demo)` · Patient Details blank. **Shoot before** tapping **Create ESS**. Must be online. | Form valid; Create ESS enabled. | P05 (before Create) |
| **R05** | Tara · phone | Tap **Create ESS**. Record `00002343`. | *Visit is scheduled*: Date, Visit number `00002343`, Hospital Northgate General, Co-owners Casey Shah, **Open**. Casey gets read access to the ESS. | P06 |
| **R06** | Tara · phone | Tap **Open**. Wait for *Preparing the ESS…* to clear (the Order is made in the background, 04 §4.13). | Hub *Electronic Sticker Sheet*, tabs **Add Products · Replenishment · Submit**; Add Products shows *Stock from* (My trunk / Casey Shah trunk), **Add** + **Scan**, "No lines yet. Scan or add a product." | — |
| **R07** | Tara · phone | Line 1: tap **Add** → type `LMC2402` in *Type or scan, then Enter*. **Shoot** with `LMC2402` in the box **before** Enter. Then Enter. | Found in Tara's trunk → line *Microcatheter 021 · LMC2402 · From Tara Mendez*, reason Invoice at Best Price - Charge, shown at once, *Saving…* then saved. | P07 (before Enter) |
| **R08** | Tara · phone | Line 2: **Add** → type `SNCOIL0003` → Enter → *Pick the product*: **Detachable Coil 3 mm (DP-COIL3)** → **Add line**. | Line *Detachable Coil 3 mm · SNCOIL0003* labelled **Not in TS Inventory** (the serial isn't in Tara's or Casey's trunk). Reason Invoice at Best Price - Charge; Replenish on by default (04 §4.11). The scan sheet's printed note "consignment lines are not replenished" is out of date: the build doc says every line can be replenished. **(confirm)** | — |
| **R09** | Tara · phone | Stay on Add Products with both lines in view. | Lines, newest first: Detachable Coil 3 mm *Not in TS Inventory*; Microcatheter 021 *From Tara Mendez*; each with *Reason for charge* Invoice at Best Price - Charge and a delete icon. | P08 |
| **R10** | Tara · phone | **Replenishment** tab. Change nothing. | Toggle **on**, "Replenish 2 of 2 units"; Microcatheter 021 at 1, Detachable Coil 3 mm at 1. No *Needs AD approval* badge anywhere. | P09 |
| **R11** | Tara · phone | **Submit** tab. Record `00000838`. Scroll to the top. | VISIT: Hospital Northgate General, Visit date `2026-12-13`, Rep Tara Mendez, Co-owners Casey Shah, Order `00000838`, Notes. ALL PRODUCTS: Microcatheter 021 LMC2402 *From Tara Mendez* $450.00; Detachable Coil 3 mm SNCOIL0003 *Not in TS Inventory* $900.00. **TOTAL CHARGE $1,350.00**; "The PDF will be emailed." | P10 |
| **R12** | Tara · phone | Scroll down. AUTHORIZATION SIGNATURE: Full name `Dr. Morgan Lee`, Title `Cath Lab Manager`, **Type** → `Dr. Morgan Lee`. **Shoot before** tapping **Submit ESS**. Then tap **Submit ESS**. Record `05:48`. | Toast and "ESS submitted. The PDF will be saved in Files and emailed." The hub turns read-only. **Server (04 §4.3 step 6):** coil line flagged Not in TS; both lines charged; **one request `PR-0621`** (Submitted, 2 lines: DP-MC021 and DP-COIL3) to *TM Trunk - Tara Mendez*; Sent to SAP: `05:48  Billing log created — 2 charge lines`, `Replenishment log created — PR-0621 (2 lines)`; bell to Jordan "ESS submitted — Northgate General — Tara Mendez". **PDF job:** `ESS-00002343_Northgate General_2026-12-13.pdf` in Files; `ESS PDF emailed to 2 people` (Tara, Casey); then the signature image is deleted (Signed By / Title / On stay). No approval email. **No trunk quantity changes** (LMC2402 stays 2). | P11 (before Submit) |
| **R13** | Tara · phone | Wait about 10 s on the Submit tab. | Read-only summary with "Signed by Dr. Morgan Lee, Cath Lab Manager, …" and **View PDF**. | P12 |

### Part B — Back office processes and ships (Jordan, desktop)

| Step | Persona · device | Do exactly this | Expected result | Shots |
|---|---|---|---|---|
| **R14** | Jordan · desktop (admin → Login-As Jordan Price) | Field Inventory home. | Nav: Accounts, Contacts, Visits, Locations (no My Inventory, Hospital Inventory, New ESS or My Delivery). | D01 |
| **R15** | Jordan · desktop | Bell → "ESS submitted — Northgate General — Tara Mendez"; then **Visits** → list view **ESS – Submitted**. | `00002343` listed. | D02 |
| **R16** | Jordan · desktop | Open `00002343`. Record `PR-0621` from the Sent to SAP panel. | Status Submitted; **Sent to SAP** panel with the R12 lines; **Co-owners**: Casey Shah; Authorization Signature section: Dr. Morgan Lee, Cath Lab Manager, Signed On; Files: the ESS PDF; header action **Back Office**. | D03 |
| **R17** | Jordan · desktop | Files → open `ESS-00002343_Northgate General_2026-12-13.pdf`. | **ESS Summary Report**: "Demo"; ESS #: `00002343`; Account Northgate General (no address, B10); Date `2026-12-13`; 2 rows (Product Code, TS Owner, Product Description, Lot / Serial Number, Reason for Charge, Qty, Unit Price): DP-MC021 · Tara Mendez · Microcatheter 021 · LMC2402 · Invoice at Best Price - Charge · 1 · $450.00; DP-COIL3 · Tara Mendez · Detachable Coil 3 mm · SNCOIL0003 · Invoice at Best Price - Charge · 1 · $900.00; **Total $1,350.00**; Facility Signature Dr. Morgan Lee, Cath Lab Manager, signed date and time, signature image; Primary Owner Tara Mendez, Co-owner(s) Casey Shah. TS Owner on the Not-in-TS coil is Tara (the stock owner); open item "blank TS Owner on not-in-TS lines?" **(confirm)** | D04 |
| **R18** | Jordan · desktop | **Back Office** action. **Shoot** the dialog, then choose **Mark PO Pending**. | Status PO Pending; Sent to SAP `PO requested`. | D05 (before choosing) |
| **R19** | Jordan · desktop | Back Office → **Mark PO Processed**. | Status PO Processed; `PO processed (SAP confirmation)`. | — |
| **R20** | Jordan · desktop | Back Office → *Replenishment*: on `PR-0621` type Tracking Number `794600151213` → **Shoot** → **Ship**. | `PR-0621` In Progress, Shipped On stamped; the line reads "2 unit(s) for TM Trunk - Tara Mendez · Tracking 794600151213". | D06 (before Ship) |
| **R21** | Tara · phone | **My Delivery** → **Refresh**. | Top card (real): **SHIPPED** `2026-12-13` · Tracking 794600151213 · Track ↗ · DP-MC021 Microcatheter 021 × 1 · DP-COIL3 Detachable Coil 3 mm × 1. Below it the 3 **static sample cards** (Requested DP-MC021 × 2; Shipped 771244093381 DP-ASP6F × 2; Delivered 552109371046 DP-GS8F × 3 + DP-THROMB × 1). Don't tap Track on camera. | P13 |

### Part C — Trunk audit

| Step | Persona · device | Do exactly this | Expected result | Shots |
|---|---|---|---|---|
| **R22** | Jordan · desktop | Accounts → **Northgate General** → **Details** tab → *Locations* list. | *Consignment - Northgate General* (CONSIGN); the list shows for Back Office and admin only. | D07 |
| **R23** | Jordan · desktop | **Locations** → list **FIM Locations** → **TM Trunk - Tara Mendez**. | Location page: *Inventory* list (7 rows: product, lot, serial, quantity, expiry), *Audits* list, header action **Create Audit**. | D08 |
| **R24** | Jordan · desktop | **Create Audit** → Assign to **Tara Mendez** (default) · Due date `12/20/2026` (default +7 days) → **Shoot** → **Create**. Record `00002344`. | Opens audit `00002344`: type Trunk, status New, place TM Trunk - Tara Mendez. Bell to Tara "Audit assigned — TM Trunk - Tara Mendez — due `12/20/2026`". | D09 (before Create) |
| **R25** | Tara · phone | Bell (in-app notifications list). | "Audit assigned — TM Trunk - Tara Mendez — due `12/20/2026`" on top. | P14 |
| **R26** | Tara · phone | Tap the notification (or Visits → **My Audits – Open** → `00002344`). | Audit record with **Open Audit** (owner only, while New / In Progress). | P15 |
| **R27** | Tara · phone | **Open Audit** → **Scan** tab. Count 8 items with **Add**, typing each lot / serial (§3, What to type); after each lot row, type the **Quantity**: 1. LASP2401 → **3** · 2. SNCOIL0001 · 3. S2612111 · 4. LGS2311 (expired) · 5. LGS2403 → **4** · 6. LMC2402 → stays **1** (the other unit was used on the ESS) · 7. SNTH0001 · 8. **LASP2408** → *Pick the product*: Aspiration Catheter 6F (DP-ASP6F) → **Count it** (a Northgate consignment unit found in the trunk). | First count moves the audit to In Progress. Tab label Scan (13). LASP2408 shows *Not in this location's stock*. Serial rows show Qty 1. | P16 (after all 8) |
| **R28** | Tara · phone | **Discrepancy** tab. | "Counted 13 · Expected 13"; "✓ 6 matches", "−1 missing", "+1 extra". MISSING: Microcatheter 021 −1 (DP-MC021 · LMC2402 · Expected 2 · Counted 1). EXTRA: Aspiration Catheter 6F +1 (DP-ASP6F · LASP2408 · Expected 0 · Counted 1). MATCHED (6) collapsed. Tab label Discrepancy (2). | P17 |
| **R29** | Tara · phone | **Expiry** tab. | "1 expired · 1 expiring within 90 days". EXPIRED: Guide Sheath 8F · DP-GS8F · LGS2311 · Qty 1 · Expired Nov 21, 2026. EXPIRING WITHIN 90 DAYS: Microcatheter 021 · DP-MC021 · LMC2402 · Qty 2 · Expires Jan 24, 2027 (date style follows the phone locale). OK (5) collapsed (LASP2408 was typed, so it has no expiry date and isn't on this tab). Tab label Expiry (2). | P18 |
| **R30** | Tara · phone | **Submit** (bottom of any tab) → **Shoot the dialog** → Submit. | Dialog "2 items differ from the stock Salesforce has. Submit anyway? You can't add scans afterwards." **Server:** tally of 8 rows; Diff LMC2402 −1, LASP2408 +1, others 0 → **Discrepancy**; bell to Tara "Audit result — Discrepancy (2 items)"; `Audit-00002344_TM Trunk - Tara Mendez_2026-12-13.pdf` saved in Files; **one email** to Tara and Jordan (creator) "Audit `00002344` submitted — TM Trunk - Tara Mendez", body "Result: Discrepancy — 1 missing, 1 extra" and "Expiry: 1 expired, 1 expiring within 90 days"; logged on the audit's Activity. | P19 (dialog) |
| **R31** | Jordan · desktop | Visits → **Audits – Discrepancy** → `00002344` → Files → open the Audit PDF. | **Audit Report**: "Demo"; Audit Number `00002344`; Account "—" (trunk); Location TM Trunk - Tara Mendez; Audit type Trunk; Status **Submitted**; Quarter 2026-Q4; Submitted date. *Audit details* (Product Code, Product, Lot / Serial, Expected, Counted): 8 rows incl. LMC2402 2 / 1 and LASP2408 0 / 1. *Expiration*: LGS2311 Expired; LMC2402 Expires within 90 days. Primary Owner Tara Mendez. | D10 |
| **R32** | Jordan · desktop | Same audit page → tally card. | Columns Item, Lot / Serial, Expiry, Scanned, Expected, Accounted, Recon, Diff; Guide Sheath 8F LGS2311 shows **(expired)** in red; LMC2402 1 / 2 / 0 / – / **−1**; LASP2408 1 / 0 / 0 / – / **+1**; help text "…a unit used on an ESS shows as missing until the office reconciles it (Recon)." | D11 |
| **R33** | Jordan · desktop | Recon: LMC2402 **+1**, LASP2408 **−1** → **Save Recon & Run**. | Every Diff 0 → status **Completed**; bell to Tara "Audit result — Completed". Audit PDF saved as a **new version** of the same file: Status still Submitted, **Recon** column (+1 / −1), *Reconciled:* date; no second email. Recon holds numbers only; the reasons (used on `00002343`; back to the Northgate consignment) are said in the narration, not stored. **(confirm: no comment field)** | D12 |
| **R34** | Jordan · desktop | Files → open the Audit PDF again (version 2). | As R31 plus the Recon column and *Reconciled:* date. | D13 |

### Part D — Receive and close

| Step | Persona · device | Do exactly this | Expected result | Shots |
|---|---|---|---|---|
| **R35** | Jordan · desktop | Open `00002343` → Back Office → `PR-0621` → **Receive**. Record `R261213011` and `S261213012` (Location page or Tara's My Inventory). | `PR-0621` Received, Delivered On stamped; two new stock rows in TM Trunk - Tara Mendez, qty 1 each, expiry `2026-12-13` + 365 days: Microcatheter 021 lot `R261213011` and Detachable Coil 3 mm serial `S261213012`; bell to Tara "Replenishment received — 2 units". Done **after** the audit submit, so the new rows aren't in the audit's Expected. | — |
| **R36** | Jordan · desktop | Back Office → **Close ESS**. Scroll so the status and the full Sent to SAP panel show. | Status **ESS Closed**; Sent to SAP: `Billing log created — 2 charge lines`, `Replenishment log created — PR-0621 (2 lines)`, `ESS PDF saved to Files — …`, `ESS PDF emailed to 2 people`, `PO requested`, `PO processed (SAP confirmation)`, `ESS closed by back office`. | D14 |
| **R37** | Tara · phone | My Delivery → Refresh. | `PR-0621` card **DELIVERED** `2026-12-13` with Tracking 794600151213 and both products; sample cards below. | P20 |

---

## 8. Why the audit shows exactly one missing, one extra and one expired item

- **Missing — Microcatheter 021 LMC2402 (−1).** The ESS used one unit (line 1). Since 2026-12-13 an ESS line takes no stock (04 §4.16, user decision), so Expected keeps 2 while Tara can only count 1. This is the product's current rule, and the tally card's own help text says so. Back office explains it with Recon +1. Artifacts must say plainly that in this demo ESS use isn't taken off the trunk.
- **Extra — Aspiration Catheter 6F LASP2408 (+1).** A Northgate consignment unit found in the trunk. It is not Tara's trunk stock, so it counts as extra; Recon −1.
- **Expired — Guide Sheath 8F LGS2311.** Counted and matched (Diff 0), but flagged Expired on the Expiry tab, in the tally (red "(expired)") and in the PDF's Expiration section.
- The coil (line 2) has no stock record in any trunk (Not in TS Inventory), so it doesn't touch the audit.
- Receive (R35) runs after the audit submit, so the two received units are never in Expected.

## 9. After the run

1. Fill the tokens (§4) in `02`–`05` and in the deck / video sources.
2. Check: the ESS PDF total $1,350.00; the Sent to SAP lines; `PR-0621` Received; audit Completed with two PDF versions; trunk quantities unchanged except the two new received rows.
3. Leave the records in place until the deck and video are signed off; cleanup is a user decision. **(confirm)**
