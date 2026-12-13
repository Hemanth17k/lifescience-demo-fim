# 03 — User guide deck outline (.pptx, 39 slides)

Built like the reference user guide (16:9, 13.333 × 7.5 in), in the Accellor theme. Data and tokens come from `01_Demo_Run.md`; shots from `02_Shot_List.md`. Fill the tokens (`00002343`, `00002344`, `PR-0621`, `12/20/2026`, `R261213011`, `S261213012`) after the run.

**Scope (user decisions 2026-12-13):** two typed ESS lines; no camera view (Scan appears only as a callout for real phones); no area director approval, so the area director is not a persona in this guide.

## 1. Theme and layouts

**Theme (same look as the video):** navy `#0A1F32` (dark slides, video background), panel navy `#16324B`, teal `#1F8078` (icons, headings on light), light teal `#62D2C8` (accents on navy), purple `#5B45B5` (callouts), card grey `#EDF2F5`, light text on navy `#C9D3DC`, Arial throughout. Logos from the reference deck's media: `image-1-1.png` on dark slides, `image-1004-1.png` on light slides.

| Layout | Use | Geometry (inches, from the reference) |
|---|---|---|
| **TITLE** | Cover, Need help | Navy. Logo (0.80, 0.60) 2.43 × 0.50. Kicker 12 pt bold light teal at y 1.45; title 46 pt bold white at y 1.85; subtitle 24 pt `#C9D3DC` at y 2.80; meta line 14 pt light teal at y 3.45; persona icons in 0.90 in teal circles at y 4.60 with 12 pt labels below. |
| **SECTION** | One per persona section | Navy. Logo; 1.30 in teal icon circle (0.80, 1.20); persona name 42 pt bold (0.80, 2.65); description 18 pt `#C9D3DC` (0.80, 3.60) 6.60 × 1.40; "Where you work" / "Test login (demo org)" 14 pt (0.80, 5.25); right panel `#16324B` rounded (8.00, 1.00) 4.80 × 5.60 "Your workflow at a glance" with numbered teal circles. |
| **STEP** | Desktop screenshot | White. Kicker "FIELD INVENTORY · USER GUIDE" 12 pt teal at y 0.25; title 28 pt bold (0.50, 0.47) 9.60 × 0.65; persona pill `#EDF2F5` (10.30, 0.42) 2.55 × 0.52 with icon + name in teal; screenshot (0.50, 1.30) 8.40 × 4.72 with a `#C9D3DC` 0.04 in frame; callouts at x 9.30 (0.36 in numbered circle + 15 pt bold heading + 13 pt sentence); Tip box `#EDF2F5` (9.30, 5.50) 3.55 × 1.25 ("Tip" in teal bold); footer: light logo, "Field Inventory for Salesforce · User Guide", page number. |
| **STEP-PHONE** (new) | Phone screenshot, portrait | Same chrome as STEP. Phone shot (0.80, 1.25) 2.52 × 5.60 (1080 × 2400 scaled; rounded 0.15 in corners, `#C9D3DC` frame, no device bezel). Callout column (3.80–8.80): numbered circle at x 3.80, heading + sentence at x 4.28, up to 6 callouts spaced 0.90 in from y 1.30. Tip box `#EDF2F5` (9.30, 5.50) 3.55 × 1.25. The right column above the Tip (9.30, 1.30) 3.55 × 3.90 stays empty. |
| **CONTENT** | Overview, glossary | White. Title 32 pt bold (0.50, 0.47); cards `#EDF2F5` rounded with a 0.80 in teal icon circle, 17 pt bold heading, 13 pt text; optional "Important" bar (0.50, 5.85) 12.30 × 0.60. |

**Callouts on screenshots:** purple `#5B45B5` rounded outline around the target plus a white circle with the purple number at its corner (as the reference). The numbers match the callout list on the right and in `02`.

**Persona pills and icons:** Territory Manager (person + briefcase), Associate TM (person), Clinical Specialist (stethoscope), Back Office (desk / box).

## 2. Slides

### Slide 1 — TITLE · Cover
- **Kicker:** FIELD INVENTORY MANAGEMENT · SALESFORCE
- **Title:** Field Inventory for Salesforce
- **Subtitle:** Simple step-by-step user guide for every role
- **Meta:** Accellor · Demo org · December 2026
- **Persona icons:** Territory Manager · Associate TM · Clinical Specialist · Back Office
- **Shot:** none
- **Speaker notes:** This guide follows one scripted demo run, so every screenshot shows the same ESS at Northgate General and the same trunk audit. It has one section per role, in the order the work flows. All names, hospitals, products and numbers are synthetic demo data.

### Slide 2 — CONTENT · What Field Inventory does, in plain words
Four cards joined by "›" arrows:
1. **A rep records what was used** — After a case, the rep adds each unit to an electronic sticker sheet (ESS) on the phone, even without signal.
2. **Salesforce checks and prices it** — Each line is checked against the rep's trunk, priced by its reason for charge and logged for SAP.
3. **Back office ships replacements** — A replacement request is raised at submit; back office ships it with a tracking number and receives it into the trunk.
4. **Stock is counted and reconciled** — Back office asks for an audit; the rep counts, Salesforce compares, and the office explains each difference.
- **Important bar:** **Demo note** All data is synthetic. The SAP link is simulated: the Sent to SAP panel shows what would be sent. In this demo, units used on an ESS are not taken off the trunk count.
- **Shot:** none · **Tip:** none
- **Speaker notes:** Field Inventory covers the loop a device rep lives in: use a unit, get it replaced, keep the trunk right. Salesforce does the checking, pricing and routing, and people make the decisions. Point out the demo note now, so the simulated SAP and the trunk-count rule don't surprise anyone later.

### Slide 3 — CONTENT · Who uses Field Inventory
Five cards (3 + 2):
- **Territory Manager** — Records units used, follows replacements, counts the trunk. *Where: phone · My Inventory, New ESS, My Delivery.* (Tara Mendez)
- **Associate TM** — Same tasks as the TM, for their own hospitals and trunk. *Where: phone · same screens.* (Alex Turner)
- **Clinical Specialist** — Same tasks; often a co-owner on a TM's ESS. *Where: phone · same screens.* (Casey Shah)
- **Back Office** — Moves each ESS to closed, ships and receives replacements, runs audits and reconciles them. *Where: desktop · Visits, Locations, Back Office action.* (Jordan Price)
- **Admin (demo only)** — Sets up users, teams and data; not part of the daily flow.
- **Shot:** none · **Tip:** none
- **Speaker notes:** Three field roles share the same phone screens; what differs is which hospitals and trunks each one sees. Back office works on the desktop. Access comes from the hospital account teams, which page 3 of the end-to-end PDF shows in detail.

### Slide 4 — STEP-PHONE · Finding your way on the phone · pill: Territory Manager · shot **P01**
1. **Field Inventory** — Your app; its name shows at the top of the menu.
2. **My Inventory and Hospital Inventory** — Your trunk, and the consignment stock at your hospitals.
3. **New ESS** — Starts an electronic sticker sheet; it needs a connection.
4. **My Delivery** — Replacements on their way to your trunk, with tracking.
5. **Visits** — Your ESSs and audits, in lists such as My ESS – Open.
- **Tip:** Associate TMs and clinical specialists see the same menu.
- **Speaker notes:** The rep's whole day fits in this menu. Inventory tabs are for looking, New ESS and Visits are for doing, and My Delivery closes the loop. The same app runs on the desktop, but reps mostly use the phone.

### Slide 5 — STEP · Finding your way on the desktop · pill: Back Office · shot **D01**
1. **App Launcher** — The dotted square opens the app list; pick Field Inventory.
2. **Tabs** — Each role sees only its own tabs; back office has Accounts, Contacts, Visits and Locations.
3. **Search** — Type an ESS or audit number to jump to it.
4. **Notifications** — The bell lists new ESSs and other updates.
- **Tip:** Pin the list views you use most, such as ESS – Submitted.
- **Speaker notes:** Back office doesn't need the inventory tabs; they work from Visits list views and record pages. Locations is where audits start. Search by record number is the fastest way to an ESS someone mentions on the phone.

### Slide 6 — SECTION · Territory Manager
- **Description:** You record every unit used at a hospital, follow the replacements to your trunk and keep your trunk counted. Most of it happens on your phone.
- **Where you work:** Field Inventory on the Salesforce mobile app · My Inventory, Hospital Inventory, New ESS, My Delivery, Visits
- **Test login (demo org):** Tara Mendez · username starts with `dptm` (password from the demo admin) (confirm whether to print full usernames)
- **Your workflow at a glance:** 1 Check your trunk · 2 Start an ESS for the case · 3 Add each unit and check the lines · 4 Choose replacements, sign and submit · 5 Follow deliveries · 6 Count your trunk when asked
- **Speaker notes:** Tara owns the trunk and the three FIM hospitals in this demo. The next ten slides follow one case at Northgate General from the trunk check to the delivery. Counting an audit has its own section later.

### Slide 7 — STEP-PHONE · Step 1 · Check your trunk · pill: Territory Manager · shot **P02**
1. **Your trunk** — My Inventory shows only your own trunk, grouped by product.
2. **Expired count** — How many units in the trunk are past their expiry date.
3. **All / Expired** — Tap Expired to see only the units to pull.
4. **Expired tag** — Each expired lot or serial is tagged in red.
5. **Updated** — When the list was last loaded; tap it to refresh.
- **Tip:** In this demo, units used on an ESS stay on this list; back office reconciles them at the next audit.
- **Speaker notes:** Tara's trunk has 13 units in 7 rows, and one guide sheath has expired. Trunks shared by teammates are not listed here. The list also opens offline, as slide 37 shows.

### Slide 8 — STEP-PHONE · Step 2 · Start a new ESS · pill: Territory Manager · shot **P05**
1. **Hospital** — Pick the hospital; you see the hospitals where you're on the team.
2. **Date** — Today is filled in; change it for an earlier case.
3. **Co-owners (optional)** — Tick a colleague from the hospital team to share the ESS read-only.
4. **Notes** — Anything back office should know. Never type patient details.
5. **Create ESS** — Needs signal; after that you can add lines offline.
- **Tip:** After Create ESS, *Visit is scheduled* shows the ESS number; tap Open.
- **Speaker notes:** Here Tara picks Northgate General and adds Casey Shah, the clinical specialist on the case, as co-owner. Co-owners can read the ESS and get its PDF by email. The ESS number in this run is 00002343.

### Slide 9 — STEP-PHONE · Step 3 · Add each unit · pill: Territory Manager · shot **P07**
1. **Stock from** — Whose trunk the next unit comes from: yours or a co-owner's.
2. **Scan** — On a real phone, tap Scan and point at the label; one scan fills the line.
3. **Add** — Type the lot or serial number instead, then Enter.
4. **Lot / Serial box** — Here LMC2402, a microcatheter lot from your trunk.
- **Tip:** A lot added twice adds a second unit; the same serial twice is refused.
- **Speaker notes:** In these screenshots each unit is typed with Add. On a real phone, Scan reads the label's barcode, which carries the product, lot or serial and expiry. Both ways give the same line.

### Slide 10 — STEP-PHONE · Step 4 · Check each line · pill: Territory Manager · shot **P08**
1. **From Tara Mendez** — The lot is in your trunk.
2. **Not in TS Inventory** — No trunk has this lot or serial, for example a unit from the hospital's shelf; you pick the product when you add it.
3. **Reason for charge** — Invoice at Best Price - Charge is the default; pick another per line if needed.
4. **Delete** — Removes a line added by mistake.
- **Tip:** Lines appear at once and save in the background; wait for *Saving…* to clear.
- **Speaker notes:** This ESS has two units: Tara's microcatheter and a coil taken from the hospital's consignment shelf. The coil's serial isn't in any trunk, so Tara picked the product and the line is marked Not in TS Inventory. Both are charged at the best price.

### Slide 11 — STEP-PHONE · Step 5 · Choose what to replenish · pill: Territory Manager · shot **P09**
1. **Replenish** — One switch for all units; it shows how many will be replaced.
2. **− / +** — Set how many units of each product you want back.
- **Tip:** A replacement goes back to the trunk the unit came from; Not in TS lines go to your own trunk.
- **Speaker notes:** Every line is set to be replaced by default, so Tara leaves both on: two of two units. At submit, one replenishment request goes straight to back office. Unknown barcodes never appear here, because there is no real product to send.

### Slide 12 — STEP-PHONE · Step 6 · Review the ESS · pill: Territory Manager · shot **P10**
1. **Visit** — Hospital, date, rep, co-owners and notes.
2. **Order** — The order number back office will see.
3. **Lines** — Each unit with its lot or serial, where it came from and its price.
4. **Total charge** — Here $1,350.00: $450 for the microcatheter and $900 for the coil.
- **Tip:** A barcode that matches no product becomes an Unknown product line; it is never replenished.
- **Speaker notes:** The Submit tab is the last check before anything leaves the phone. Prices are list prices from the standard price book. Free reasons would show No charge here.

### Slide 13 — STEP-PHONE · Step 7 · Sign and submit · pill: Territory Manager · shot **P11**
1. **Full name** — The person signing at the hospital, here Dr. Morgan Lee.
2. **Title** — Their job title, here Cath Lab Manager.
3. **Draw / Type** — Draw with a finger, or type the name in a signature font.
4. **Signature** — Optional; if you fill in one of the three, fill in all three.
5. **Submit ESS** — Sends the ESS; offline it waits and submits when you reconnect.
- **Tip:** Once the PDF is made, the signature image is deleted; the name, title and time are kept.
- **Speaker notes:** The signature is optional, but all-or-nothing, so a half-filled block can't be submitted. In this run it is typed, which gives the same image as drawing. Everything after this tap happens on the server, also when the phone was offline.

### Slide 14 — STEP-PHONE · Step 8 · After you submit · pill: Territory Manager · shot **P12**
1. **Message** — The ESS is submitted; the PDF will be saved in Files and emailed.
2. **Signed by** — Who signed, their title and when.
3. **View PDF** — Opens the customer PDF once it is ready (online).
- **Tip:** A submitted ESS is locked; ask back office if something must change.
- **Speaker notes:** At submit Salesforce checks each line against the trunk, prices it and raises one replenishment request for both units. It also emails the PDF to Tara and Casey and notifies back office. Nothing is taken off a trunk in this demo.

### Slide 15 — STEP-PHONE · Step 9 · Follow your deliveries · pill: Territory Manager · shot **P13**
1. **Shipped** — Your replacement is on its way, with its tracking number.
2. **Track ↗** — Opens the carrier's tracking page in your browser.
3. **Progress line** — Requested, Shipped, Delivered.
4. **Products** — What is in the shipment: one microcatheter and one coil.
5. **Sample cards** — The last three cards are fixed demo samples.
6. **Refresh** — Gets the latest; works only online.
- **Tip:** A card shows for three days from its latest step; the newest is on top.
- **Speaker notes:** The top card is this ESS's request, shipped by back office with tracking number 794600151213. The three cards below are static samples that always show in the demo. My Delivery is an online screen.

### Slide 16 — STEP-PHONE · Step 10 · Read your notifications · pill: Territory Manager · shot **P14**
1. **Audit assigned** — Back office wants your trunk counted by the due date.
- **Tip:** You are also notified when an audit result is ready and when a replacement is received.
- **Speaker notes:** Notifications tell the rep when someone else has acted. Tapping one opens the record. Here back office has asked Tara to count the trunk, which the counting section shows.

### Slide 17 — SECTION · Back Office
- **Description:** You move each ESS from submitted to closed, ship and receive replacements, ask for audits and explain differences.
- **Where you work:** Field Inventory app on the desktop · Visits, Locations · Back Office action on the ESS
- **Test login (demo org):** Jordan Price · username starts with `dpbo` (confirm)
- **Your workflow at a glance:** 1 Find submitted ESSs · 2 Mark PO Pending, then PO Processed · 3 Ship with tracking, later Receive · 4 Create audits on a location · 5 Reconcile and close
- **Speaker notes:** In the demo one back-office user holds all four office roles: processing, admin, reconciliation and audit creation. They can be split between people later. Jordan sees every Field Inventory record read-only and changes it only through these actions.

### Slide 18 — STEP · Step 1 · Find submitted ESSs · pill: Back Office · shot **D02**
1. **Notification** — The bell tells you each time a rep submits an ESS.
2. **ESS – Submitted** — The list view of ESSs waiting for you.
3. **The ESS** — Click the number, here 00002343 at Northgate General.
- **Tip:** ESS – PO Pending and ESS – Closed & Discarded show the later stages.
- **Speaker notes:** Every submitted ESS lands in the same list, whatever the hospital. The notification links straight to the ESS. Pin this list view as the default.

### Slide 19 — STEP · Step 2 · Open a submitted ESS · pill: Back Office · shot **D03**
1. **Status** — Submitted; the steps after this are yours.
2. **Back Office** — One button for every back-office step.
3. **Sent to SAP** — A log of what would be sent to SAP; simulated in this demo.
4. **Co-owners** — Colleagues who share this ESS read-only.
5. **Authorization signature** — Who signed at the hospital, and when.
6. **Files** — The customer PDF, saved at submit.
- **Tip:** Every email the ESS sends is logged on its Activity timeline.
- **Speaker notes:** The Sent to SAP panel already shows billing for two charge lines and the replenishment request PR-0621. Nothing on this page posts to a real SAP system. The PDF in Files is the one emailed to Tara and Casey.

### Slide 20 — STEP · Step 3 · Check the customer PDF · pill: Back Office · shot **D04**
1. **ESS number** — 00002343.
2. **Account and date** — The hospital and the case date.
3. **TS Owner** — The trunk owner for each unit; here Tara for both.
4. **Reason and price** — Each line's reason for charge and unit price.
5. **Total** — $1,350.00.
6. **Facility signature** — Name, title, time and signature.
7. **Representatives** — Primary owner and co-owners.
- **Tip:** The PDF never shows internal flags such as Not in TS Inventory or notes.
- **Speaker notes:** This is the page the hospital sees, branded "Demo" in this org. It was emailed to Tara and Casey and saved on the ESS. Northgate General has no billing address in the demo data, so only its name prints. (confirm)

### Slide 21 — STEP · Step 4 · Move the PO status · pill: Back Office · shot **D05**
1. **Status** — Where the ESS is now.
2. **Mark PO Pending** — Then Mark PO Processed, then Close ESS: only the next valid step shows.
3. **Replenishment** — The request on this ESS, to ship and later receive.
- **Tip:** Discard ESS shows only for back-office admins; it changes no stock.
- **Speaker notes:** PO Pending stands for asking SAP for the purchase order, and PO Processed for SAP's confirmation; both are simulated here. Each step adds a line to the Sent to SAP panel. Steps only move forward.

### Slide 22 — STEP · Step 5 · Ship with a tracking number · pill: Back Office · shot **D06**
1. **Request** — PR-0621: 2 units for Tara's trunk.
2. **Tracking Number** — Digits only, for example 794600151213; optional.
3. **Ship** — The rep's My Delivery shows Shipped with a Track link.
- **Tip:** Receive, later, adds the units to the rep's trunk and notifies the rep.
- **Speaker notes:** Shipping is done inside the ESS's Back Office action, so back office never needs the product request pages. The tracking number in this demo is a sample. Only digits are accepted; spaces are removed.

### Slide 23 — STEP · Step 6 · See a hospital's locations · pill: Back Office · shot **D07**
1. **Locations** — On the hospital's Details tab; shown to back office and admins only.
2. **Consignment - Northgate General** — The hospital's consignment stock location.
- **Tip:** Click a location to see its stock and audits.
- **Speaker notes:** Reps see consignment stock through Hospital Inventory; back office goes through Locations. From a location page back office can also start an audit. Trunks are locations too, owned by their rep.

### Slide 24 — STEP · Step 7 · Open the trunk's location · pill: Back Office · shot **D08**
1. **Location** — TM Trunk - Tara Mendez, type TRUNK.
2. **Create Audit** — Asks the owner to count this location.
3. **Inventory** — Stock rows with lot, serial, quantity and expiry.
4. **Audits** — Past and open audits of this location.
- **Tip:** Find trunks and consignments under Locations → FIM Locations.
- **Speaker notes:** Audits can be asked for any trunk or hospital consignment. This trunk holds 13 units in 7 rows on the day of the run. Create Audit appears only for users allowed to create audits.

### Slide 25 — STEP · Step 8 · Create the audit · pill: Back Office · shot **D09**
1. **Assign to** — Defaults to the location's owner, here Tara Mendez.
2. **Due date** — Defaults to seven days from today.
3. **Create** — Opens the new audit; the rep gets a notification.
- **Tip:** If the location already has an open audit, you're warned first.
- **Speaker notes:** Jordan asks Tara to count the trunk; the audit in this run is 00002344, due 12/20/2026. Tara gets "Audit assigned" on the phone. The next section shows the count from Tara's side.

### Slide 26 — SECTION · Territory Manager · Counting an audit
- **Description:** When back office asks, you count every unit in your trunk or at a hospital and submit. Salesforce does the comparison.
- **Where you work:** Phone · the notification, or Visits → My Audits – Open → Open Audit
- **Test login (demo org):** as slide 6
- **Your workflow at a glance:** 1 Open the audit · 2 Add each item and set quantities · 3 Check differences and expiry · 4 Submit
- **Speaker notes:** An audit never changes stock: it records a count and explains differences. The same screen counts a trunk or a hospital's consignment. Counting also works offline once the audit has been opened online.

### Slide 27 — STEP-PHONE · Step 1 · Open the audit · pill: Territory Manager · shot **P15**
1. **Audit** — 00002344 for TM Trunk - Tara Mendez.
2. **Due date** — 12/20/2026.
3. **Open Audit** — Shows only to you, while the audit is open.
- **Tip:** Counting works offline once you have opened the audit online.
- **Speaker notes:** Tapping the notification opens the audit record. Open Audit starts the counting screen; the first count moves the audit to In Progress. Reps can't change counts once the audit is submitted.

### Slide 28 — STEP-PHONE · Step 2 · Count every unit · pill: Territory Manager · shot **P16**
1. **Scan (13)** — Units counted so far.
2. **Add** — Type each lot or serial number, then Enter.
3. **Scan** — On a real phone, tap Scan and point at each label instead.
4. **Quantity** — For a lot, type how many units you counted.
5. **Not in this location's stock** — Counted, but this location shouldn't have it; you pick the product.
6. **Submit** — At the bottom of every tab.
- **Tip:** A serial counts once; the same serial again is refused.
- **Speaker notes:** Tara counts eight items, 13 units, including the expired guide sheath. One microcatheter is gone, because Tara used it on the ESS. A catheter from the Northgate consignment turned up in the trunk.

### Slide 29 — STEP-PHONE · Step 3 · Check the differences · pill: Territory Manager · shot **P17**
1. **Counted / Expected** — Units counted against units Salesforce has.
2. **Missing** — −1.
3. **Extra** — +1.
4. **Missing row** — Microcatheter 021: expected 2, counted 1.
5. **Extra row** — Aspiration Catheter 6F LASP2408: not in this trunk.
6. **Matched** — Tap to see the six items that match.
- **Tip:** This is a preview; the tally made at submit is what counts.
- **Speaker notes:** The Discrepancy tab lets the rep recount before submitting. Both differences are real and explainable, which is exactly what back office will do with Recon. In this demo the ESS doesn't take the used microcatheter off the trunk, so it shows as missing.

### Slide 30 — STEP-PHONE · Step 4 · Check expiry · pill: Territory Manager · shot **P18**
1. **Summary** — 1 expired · 1 expiring within 90 days.
2. **Expired** — Guide Sheath 8F LGS2311, in red.
3. **Expiring within 90 days** — Microcatheter 021 LMC2402, in amber.
4. **OK** — Tap to expand the rest.
- **Tip:** Pull expired units from the trunk; the audit itself never changes stock.
- **Speaker notes:** The Expiry tab covers the location's stock, plus counted items whose barcode carried an expiry date. The 90-day window is a setting. The same expiry list goes into the audit report.

### Slide 31 — STEP-PHONE · Step 5 · Submit the count · pill: Territory Manager · shot **P19**
1. **Message** — Tells you how many items differ.
2. **Submit** — After this you can't add counts.
- **Tip:** A report PDF is saved on the audit and emailed to you and back office.
- **Speaker notes:** At submit Salesforce snapshots the expected stock and builds the tally. Here two items differ, so the audit becomes Discrepancy and Tara is notified. The report is saved in Files and one email goes to Tara and to Jordan, who created the audit.

### Slide 32 — STEP · Step 9 · Read the tally · pill: Back Office · shot **D11**
1. **Status** — Discrepancy.
2. **Expired** — Expired items show in red.
3. **Missing −1** — The microcatheter used on the ESS; in this demo ESS use isn't taken off the trunk.
4. **Extra +1** — The hospital's catheter found in the trunk.
5. **Recon** — Your column: the units you can explain.
6. **Formula** — Diff = Scanned + Accounted + Recon − Expected.
- **Tip:** Audits – Discrepancy lists every audit waiting for you.
- **Speaker notes:** Expected is the stock Salesforce had at submit; Scanned is Tara's count. Accounted only covers ESSs from before 13 December 2026, so it is zero here. Jordan explains the two differences in Recon.

### Slide 33 — STEP · Step 10 · Reconcile and run · pill: Back Office · shot **D12**
1. **Recon** — +1 for the unit used on the ESS, −1 for the hospital's unit.
2. **Diff** — All zero.
3. **Status** — Completed; the rep is notified.
4. **Save Recon & Run** — Saves and recalculates in one click.
- **Tip:** Recon only explains differences; it never changes stock.
- **Speaker notes:** The Diff updates while you type, and Save Recon & Run stores it. When every Diff is zero, the audit is Completed and Tara gets "Audit result — Completed". The reasons are given in the narration; Recon itself stores numbers only.

### Slide 34 — STEP · Step 11 · Read the audit report · pill: Back Office · shot **D13**
1. **Reconciled** — The date back office reconciled.
2. **Recon column** — +1 and −1, next to Expected and Counted.
3. **Status** — Stays Submitted; the result is on the record and in the email.
- **Tip:** The first version, made at submit, has no Recon column; both versions stay in Files.
- **Speaker notes:** Reconciling saves a new version of the same report, so the history is kept. No second email is sent. A trunk audit shows "—" for the account.

### Slide 35 — STEP · Step 12 · Receive and close · pill: Back Office · shot **D14**
1. **ESS Closed** — The last back-office step.
2. **Sent to SAP** — Every back-office step leaves a line.
3. **Files** — The customer PDF stays on the ESS.
- **Tip:** Receive adds a new stock row per unit, with a new lot or serial, to the rep's trunk and notifies the rep.
- **Speaker notes:** Jordan receives the request, which adds lot R261213011 and serial S261213012 to Tara's trunk and turns the My Delivery card to Delivered. Then Jordan closes the ESS. The audit ran before the receive, so the new units were never part of its count.

### Slide 36 — CONTENT · Associate TM and Clinical Specialist · shot **P04** (reused, small, left)
- **Left:** P04 at STEP-PHONE size, caption "Same screens as the territory manager".
- **Card — Associate TM (Alex Turner):** Own trunk. On the team at Lakeside Medical Center and the three shared accounts. Sees Tara's trunk read-only.
- **Card — Clinical Specialist (Casey Shah):** Own trunk. On the team at Northgate General and the three shared accounts. Sees Tara's trunk read-only; co-owner of this run's ESS.
- **Card — What's different:** The ATM and the CS don't see each other's trunk. Take a rep off a hospital team and that hospital, its stock and the TM's trunk disappear for them at once.
- **Tip:** A co-owner's trunk is offered under Stock from only if you share one of the three FIM hospitals; otherwise their units show as Not in TS Inventory.
- **Speaker notes:** Associate TMs and clinical specialists use exactly the same phone screens and can create and submit their own ESSs. What changes is what they see, which follows the hospital teams. The shot shows Hospital Inventory as the TM sees it; the others see fewer hospitals.

### Slide 37 — CONTENT · Working without signal · shot **P03** (left, STEP-PHONE size)
- **Card — Works offline** (after opening it once online): My Inventory (*Saved data*); an open ESS: add lines, reasons, replenishment, sign and submit; an open audit: count, quantities, submit.
- **Card — Needs a connection:** New ESS, co-owners, My Delivery, every back-office step, the tally and Recon, Create Audit.
- **Card — When you reconnect:** Changes upload in order, and Salesforce runs the same checks as online; the ESS shows *Submitted Offline*.
- **Tip:** Each morning, open your open ESSs and audits once with signal.
- **Speaker notes:** Offline work is saved on the phone as drafts and sent when the signal returns. All the business rules run on the server after the upload, so offline and online give the same result. In this recording only My Inventory is shown offline. (confirm)

### Slide 38 — CONTENT · Words you will see
Twelve cards (3 × 4), heading + one line:
- **ESS** — Electronic sticker sheet: the record of units used in one case.
- **Trunk (TS)** — The stock a rep carries; "TS" means trunk stock.
- **Not in TS Inventory** — The unit's lot or serial isn't in the trunk it came from.
- **Consignment** — Stock kept at the hospital.
- **Lot / serial** — A lot covers many units; a serial is one unit.
- **Reason for charge** — Why a unit is charged or free, such as Invoice at Best Price - Charge.
- **Replenish** — Ask for a replacement unit for the trunk.
- **Tracking number** — The carrier's number for a shipment; My Delivery links to it.
- **PO Pending → PO Processed → ESS Closed** — Back office's steps after submit.
- **Sent to SAP** — The log of what would go to SAP; simulated in this demo.
- **Recon / Diff** — Units back office explains / what is still unexplained.
- **Expired / Expiring** — Past expiry / expiring within 90 days.
- **Speaker notes:** These words appear on the screens exactly as written here. "TS" always means trunk stock. Diff is zero when a count is fully explained.

### Slide 39 — TITLE (Need help variant) · Need help?
Four numbered rows on navy (as the reference's last slide):
1. **Can't see a tab?** — Each role sees only its own tabs. Ask the admin to check your Field Inventory access.
2. **The ESS says "Preparing the ESS…"?** — Wait a few seconds; if it takes long, tap Try again.
3. **A line says "Not saved"?** — Tap Retry, or Remove the line and add it again.
4. **Demo note** — Data is synthetic, SAP is simulated, and record numbers change when the demo data is rebuilt.
- **Shot:** none
- **Speaker notes:** Most questions are about access, and access follows the hospital teams and the role's permission set. The ESS and audit screens save in the background and retry safely. Point people to the demo admin for logins.

## 3. Checks for the deck builder
- 39 slides; shots used: P01–P05, P07–P19 and D01–D09, D11–D14. P06, P20 and D10 are video-only.
- No camera view anywhere; Scan appears only as a callout (slides 9, 28).
- No area director slide, pill or icon; no approval wording.
- No API names, no client name, they/them for people.
- Tokens filled after the run: `00002343` (slides 8, 18, 20), `PR-0621` (19, 22), `00002344` (25, 27), `12/20/2026` (25, 27), `R261213011` and `S261213012` (35).
