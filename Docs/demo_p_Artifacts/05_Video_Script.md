# 05 — Narrated demo video script, v2 (about 6 min, 41 scenes)

v2 replaces the 3:29 cut. The user said v1 only narrated clicks. It did not explain the two workflows, how Salesforce is used, or how to navigate. v2 explains first and then shows:
- what Field Inventory is, with explainer cards built from PDF page 1;
- how a rep and Back Office find their way;
- the stock screens;
- each workflow, opened by a short flow card;
- the offline rule.

**Status:** approved by the user on 2026-12-13:
- length about 5½–6 min is OK;
- **no on-screen headline or subtitles**;
- the naming is OK;
- capture N1 is OK.

They added one request: **highlight the emails and notifications each workflow sends** (communications). These are verified in the code; see §3a.

## 1. Changes from v1

| | v1 | v2 |
|---|---|---|
| Narration | One 16-word caption per scene, read aloud | 1–3 sentences per scene that say where you are, what you do and what Salesforce does next |
| On screen | The caption = the narration | **No headline and no subtitles on screen** (user decision). Only the small teal label (PERSONA \| STEP) and the honesty pills stay. The caption band is removed, so screenshots get the space. The full narration goes in the `.srt`, timed per sentence; TTS is generated per sentence so the timing is exact. The Headline column below is for the label and the editor only. |
| Communications | Mentioned in passing | Each workflow card has an **Emails and notifications** row. Each workflow has an email scene showing the sent email on the record's activity timeline (N2, N3), and the bells are named where they fire. |
| Cards | Silent title and section cards | **Narrated explainer cards** in the look of PDF page 1 (navy / teal / purple cards). Each tile lights up as the voice reaches it. |
| Names | "audit", "back office" | Glossary below. Always: **ESS, Audit, Audit Trunk, Audit Consignment, Back Office** |
| Length | 3:29 | About 6 min (about 830 narrated words) |

Unchanged:
- the frame specs from v1: navy background, purple highlight, honesty pills, phone frame with a zoom card;
- the voice (`en-US-AndrewMultilingualNeural`) and the pronunciation table;
- screenshots used as captured, with no pixel edits;
- no approval process and no camera view;
- no offline My Inventory, and no P03.

## 2. Glossary (names as written on cards, labels and headlines)

| Name | Meaning |
|---|---|
| **Field Inventory** | The Salesforce app: the mobile menu on the phone, the Field Inventory app on the desktop |
| **ESS** (Electronic Sticker Sheet) | Workflow 1: the units used in one hospital case, priced, signed, with replacements ordered |
| **Audit** | Workflow 2: a count of stock against what Salesforce expects |
| **Audit Trunk** | An Audit of a rep's own trunk. The screens show it as Audit Type "Trunk". |
| **Audit Consignment** | An Audit of a hospital's consignment stock. The screens show it as Audit Type "Consignment". |
| **Back Office** | The desktop team that processes, ships, receives and reconciles |
| **Territory Manager, Associate TM, Clinical Specialist** | The reps, all on the phone |
| **My Inventory · Hospital Inventory · New ESS · My Delivery · Visits** | The phone screens |
| **Locations · Back Office action · Create Audit · Recon · Sent to SAP · Files** | Desktop screens and actions |

## 3a. Communications (verified in the code on 2026-12-13; the approval emails are out of scope)

| Workflow | When | Who | What |
|---|---|---|---|
| ESS | Rep submits | The rep and the co-owners | **Email** "ESS ‹n› submitted — ‹hospital›", **with the ESS PDF attached**. It is logged on the ESS activity timeline with the PDF. |
| ESS | Rep submits | Back Office | **Bell** "ESS submitted — ‹hospital› — ‹rep›" |
| ESS | Back Office receives the replacement | The rep | **Bell** "Replenishment received — ‹n› units" |
| Audit | Back Office creates it | The rep (the Audit owner) | **Bell** "Audit assigned — ‹location› — due ‹date›" |
| Audit | Rep submits | The rep and the Back Office user who created the Audit | **Email** "Audit ‹n› submitted — ‹location›", with the result (e.g. "Discrepancy — 1 missing, 1 extra") and an expiry summary. **No attachment**: the Audit Report PDF is in Files. It is logged on the Audit activity timeline. |
| Audit | The result changes (at submit, and after Recon) | The rep | **Bell** "Audit result — Discrepancy (2 items)" / "Audit result — Completed" |
| Audit | After Recon | — | A new version of the Audit Report PDF; **no second email** |

## 3. Scenes

Narration is what the voice says; the headline is what's written on screen. Durations are set from the rendered audio: the voice starts 0.3 s into the scene, there is at least 0.8 s of quiet after it, and each sentence gets its own subtitle cue.

### Part 0 · Introduction (cards)

| # | Visual | Headline | Narration |
|---|---|---|---|
| S01 | **Title card**: "Field Inventory for Salesforce" · "Two workflows · phone and desktop" · Accellor logo | — | Field Inventory for Salesforce. Reps work on their phones, and Back Office works on the desktop. |
| S02 | **Card "Two workflows"**: ESS tile (navy); Audit tile (navy) with two sub-tiles, Audit Trunk and Audit Consignment | Two workflows | Field Inventory has two workflows. The ESS, or Electronic Sticker Sheet, records the units used in a hospital case and orders replacements. The Audit counts stock: an Audit Trunk counts a rep's trunk, and an Audit Consignment counts a hospital's shelf stock. |
| S03 | **Card "Phone and desktop"**: Rep · Phone (teal) and Back Office · Desktop (purple), as on PDF page 1, plus a strip "Salesforce record · status · bell · Files" | Phone and desktop | Reps, that is Territory Managers, Associate TMs and Clinical Specialists, use the Salesforce mobile app, which works both online and offline. Back Office uses the desktop. Each ESS and Audit is a Salesforce record with a status, bell notifications and PDFs saved in Files. |

### Part 1 · Finding your way and seeing stock

The part opens with a silent 3 s section card, "Finding your way".

| # | Shot | Label | Headline | Narration |
|---|---|---|---|---|
| S04 | P01 | TERRITORY MANAGER \| MENU | The Field Inventory menu | On the phone, the Field Inventory menu holds the rep's screens: My Inventory, Hospital Inventory, New ESS, My Delivery and Visits. |
| S05 | P02 | TERRITORY MANAGER \| MY INVENTORY | My Inventory: your own trunk | My Inventory shows the rep's own trunk: each product, lot or serial number, expiry date and quantity, with expired units in red. |
| S06 | P04 | TERRITORY MANAGER \| HOSPITAL INVENTORY | Hospital Inventory: consignment stock | Hospital Inventory shows the consignment stock at each of the rep's hospitals, so they know what is on the shelf before a case. |
| S07 | D02 | BACK OFFICE \| LIST VIEWS | Back Office works from list views | Back Office works from list views in the Field Inventory app, such as ESS Submitted for new orders and Audits Discrepancy for counts to explain. |
| S08 | D08 | BACK OFFICE \| LOCATIONS | Locations: stock across the business | Locations show stock across the business: every rep's trunk and every hospital's consignment, lot by lot, with its Audits. |

### Part 2 · Workflow 1: ESS

| # | Shot | Label | Headline | Narration |
|---|---|---|---|---|
| S09 | **Card "Workflow 1 · ESS"**: three-lane strip. Rep (create → add units → Replenishment → sign and submit) · Salesforce (price lines, PDF, replenishment request, Sent to SAP) · Back Office (PO Pending → PO Processed → Ship → Receive → Close) · a fourth row, **Emails and notifications**: "Submit → email with the ESS PDF to the rep and co-owners · bell to Back Office", "Receive → bell to the rep" | — | Workflow 1 · ESS | Workflow one, the ESS. The rep records and signs the case on the phone, Salesforce prices it and orders the replacements, and Back Office ships them and closes the ESS. Emails and notifications tell each person when it's their turn. |
| S10 | P05 | TERRITORY MANAGER \| NEW ESS | Start an ESS | After a case at Northgate General, Tara Mendez, a Territory Manager, taps New ESS and picks the hospital. |
| S11 | P06 | TERRITORY MANAGER \| NEW ESS | Co-owners | Casey Shah, the Clinical Specialist on the case, is added as a co-owner, so units from Casey's trunk can go on this ESS too. |
| S12 | P07b | TERRITORY MANAGER \| ADD PRODUCTS | Add each unit | On Add Products, Tara picks whose trunk the unit comes from, then adds it by its lot or serial number. On a real phone, Scan reads the barcode; here the numbers are typed. |
| S13 | P08 | TERRITORY MANAGER \| ADD PRODUCTS | Where each unit came from | Each line shows where the unit came from. The microcatheter is from Tara's trunk. Salesforce has no stock record of the coil, so its line says Not in TS Inventory, but Tara can still charge it. The reason for charge sets the price. *(User correction 2026-12-13: Not in TS Inventory means there is no stock record; it does not mean the unit came from the hospital's shelf.)* |
| S14 | P09 | TERRITORY MANAGER \| REPLENISHMENT | Order replacements | On Replenishment, Tara chooses which units to replace. This is how a rep orders replacements. |
| S15 | P10 | TERRITORY MANAGER \| SUBMIT | Review the total: $1,350 | The Submit tab lists both lines and the total charge of one thousand three hundred fifty dollars. |
| S16 | P11 | TERRITORY MANAGER \| SIGN AND SUBMIT | Customer signature | The cath lab manager signs on the phone, and Tara submits the ESS. Even with no signal in the cath lab, an open ESS can be finished and submitted; it syncs when the phone reconnects. |
| S17 | P12a | TERRITORY MANAGER \| SUBMITTED | What happens at submit | At submit, Salesforce checks each line, raises the replenishment request and saves the customer PDF in Files. |
| S17b | **E1 (Outlook) → N2** | SYSTEM \| EMAIL | Email to the rep and co-owners | An email with the ESS PDF goes to Tara and Casey, and is logged on the ESS's activity timeline. Back Office gets a bell notification. |
| S18 | D04 | SYSTEM \| ESS PDF | The customer PDF | The customer PDF lists each unit, its price, the total and the hospital's signature. *Pill: Synthetic data* |
| S19 | D03 | BACK OFFICE \| ESS | Back Office opens the ESS | On the desktop, Jordan Price in Back Office opens the ESS. Sent to SAP logs every step; in this demo, SAP is simulated. *Pill: SAP posting simulated* |
| S20 | D05 | BACK OFFICE \| PO STATUS | The next valid step | The Back Office button offers only the next valid step: PO Pending, then PO Processed. |
| S21 | D06 | BACK OFFICE \| SHIP | Ship with tracking | Jordan ships the replacement with its FedEx tracking number. *Pill: Sample tracking number* |
| S22 | P13 | TERRITORY MANAGER \| MY DELIVERY | My Delivery | On the phone, My Delivery shows Tara each replacement on its way, with its tracking number. *Pill: Sample tracking number* |
| S23 | D14 | BACK OFFICE \| RECEIVE AND CLOSE | Receive and close | When the box arrives, Jordan receives the units into Tara's trunk and closes the ESS. Tara gets a Replenishment received notification. |
| S24 | P20 | TERRITORY MANAGER \| MY DELIVERY | Delivered | On Tara's phone, the replacement now shows as Delivered. |

### Part 3 · Workflow 2: Audit

| # | Shot | Label | Headline | Narration |
|---|---|---|---|---|
| S25 | **Card "Workflow 2 · Audit"**: four steps (Back Office asks → rep counts → Salesforce compares → Back Office explains), with Audit Trunk and Audit Consignment tiles underneath and a note "An Audit never changes stock" · an **Emails and notifications** row: "Create → bell to the rep", "Submit → email with the result to the rep and Back Office", "Result → bell to the rep", "Recon → new PDF version, no second email" | — | Workflow 2 · Audit | Workflow two, the Audit. Back Office asks for a count, the rep counts on the phone, Salesforce compares it with the stock it expects, and Back Office explains each difference. An Audit never changes stock. Emails and notifications keep the rep and Back Office informed. |
| S26 | D09 | BACK OFFICE \| CREATE AUDIT | Create Audit | Jordan opens Tara's trunk in Locations and clicks Create Audit. This Audit Trunk is assigned to Tara, due in seven days. |
| S27 | P14 | TERRITORY MANAGER \| NOTIFICATIONS | Audit assigned | Tara gets an Audit assigned notification and opens the Audit from it. |
| S28 | P16 | TERRITORY MANAGER \| COUNT | Count every unit | On the Scan tab, Tara counts every unit in the trunk, typing a quantity for each lot. Once the Audit is open, counting works offline too, and the count syncs when the phone reconnects. |
| S29 | P17 | TERRITORY MANAGER \| DISCREPANCY | See the differences | The Discrepancy tab previews what differs: one microcatheter is missing, and one hospital catheter turned up in the trunk. |
| S30 | P18 | TERRITORY MANAGER \| EXPIRY | Check expiry | The Expiry tab flags an expired guide sheath and a microcatheter expiring within ninety days. |
| S31 | P19 | TERRITORY MANAGER \| SUBMIT | Submit the count | Tara submits the count; after that, it can't be changed. |
| S32 | D12 | SYSTEM \| AUDIT REPORT | Audit Report PDF | Salesforce saves an Audit Report PDF in Files. Two items differ, so the Audit moves to Discrepancy. |
| S32b | **E2 (Outlook) → N3** | SYSTEM \| EMAIL | Email to the rep and Back Office | An email with the result goes to Tara and to Jordan, who created the Audit, and is logged on its activity timeline. |
| S32c | P19c | TERRITORY MANAGER \| NOTIFICATIONS | Audit result | On the phone, Tara gets an Audit result notification. |
| S33 | D11 | BACK OFFICE \| TALLY | The tally | The tally compares counted with expected units. In this demo, ESS units aren't taken off the trunk, so the microcatheter shows as missing. *Pill: Demo rule: ESS lines don't deduct trunk stock* |
| S34 | D12b → D12c | BACK OFFICE \| RECON | Recon | Jordan explains each difference in Recon, plus one and minus one, and runs it again. Every difference is now zero, so the Audit is Completed. |
| S35 | D13 | BACK OFFICE \| AUDIT REPORT | A new report version | The report is saved again as a new version, now with a Recon column. No second email is sent; Tara is notified that the Audit is Completed. |
| S36 | **N1 (new)** | BACK OFFICE \| AUDIT CONSIGNMENT | Audit Consignment | An Audit Consignment works the same way, on a hospital's consignment location. This one, at Northgate General, is already Completed. |

### Part 4 · Offline and close

| # | Visual | Headline | Narration |
|---|---|---|---|
| S37 | **Card "Offline and online"**: the PDF page 1 block (Works offline: an open ESS, an open Audit → When the phone reconnects → Online only: New ESS co-owners, My Inventory, Hospital Inventory, My Delivery, Back Office action, Create Audit) | Offline and online | On the phone, an open ESS or Audit keeps working without signal and uploads when the phone reconnects. My Inventory, Hospital Inventory, My Delivery and every Back Office step need a connection. |
| S38 | **Closing card**: recap of the two workflows + Accellor logo · "Synthetic data · SAP integration simulated · synthetic voice" | — | Two workflows on one platform: reps record and count on their phones, and Back Office processes, ships and reconciles in Salesforce. |

## 4. New captures

**Outlook (the user captures them).** The demo users' email address is the user's own mailbox, so the received emails are real:
- **E1:** the email "ESS 00002343 submitted — Northgate General", with the PDF attachment visible.
- **E2:** the email "Audit 00002344 submitted — TM Trunk - Tara Mendez".

Before use, Claude crops out the user's name and address and the inbox list; no pixel edits. The emails are not forwarded. In S17b and S32b, the Outlook shot shows "the email goes to…", then the scene cross-fades to the activity-timeline shot (N2 / N3) for "…and is logged on the record". If E1 or E2 is missing, the scene uses N2 or N3 alone.

**Salesforce (captured 2026-12-13 as Jordan, read-only; Expand All on the activity timeline only):**

- **N2: ESS email.** ESS 00002343, activity timeline: the email "ESS 00002343 submitted — Northgate General" expanded, showing the recipients and the PDF.
- **N3: Audit email.** Audit 00002344, activity timeline: the email "Audit 00002344 submitted — …" expanded, showing the recipients and the result line.
- **N1: Audit Consignment.**
  - Record: Audit 00001655, Consignment, Completed, Northgate General. It is an earlier test record, used as-is.
  - What to capture: the Audit record page with Audit Type "Consignment" and status Completed visible; its tally if it reads well.
  - How: the Playwright driver (`demo_p_deploy/capture/live.js`) as Jordan. Nothing is created or changed.

## 5. Not in v2

- P03, offline My Inventory: My Inventory is online only.
- The "sample cards" scene.
- D01: it shows another app's permission pop-up.
- The approval process.
- Pixel edits to any screenshot.
