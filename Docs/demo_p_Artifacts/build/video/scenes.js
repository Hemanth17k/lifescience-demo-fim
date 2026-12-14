'use strict';
// Scene data for the narrated FIM demo video, v2 (05_Video_Script.md v2: two workflows, navigation, stock screens,
// communications; no headline or subtitles on screen, the narration goes to the .srt only).
//
// say:   the narration, one entry per sentence, as written (the .srt uses it). spoken() makes the TTS form.
// Coordinates are source pixels of the shot: phone 1280 x 2856, desktop 1920 x 1080. Boxes are [x1, y1, x2, y2].
//   phone   focus:  [{ r: box, at }]             one zoom card per focus, in order (before the first: the bare phone)
//   desktop states: [{ img, hl: [box], at }]     one highlight state per entry (before the first: the bare shot)
//           cam:    { from: [cx, cy, w], to: [cx, cy, w] }   slow push between two camera rects (w = source px wide)
//   email   card:   the Outlook crops (subject on top, body below) on one white card on navy, scaled only; hl boxes
//                   are body-crop pixels. then: { at, img, hl, cam } cross-fades to the record's activity timeline.
//                   If the Outlook crops are missing the scene shows the activity-timeline shot alone.
//   card    the explainer cards are rendered by a separate step into shots/cards (<card>_s<k>.png + cards.json);
//           until they exist the build shows a plain navy placeholder.
// at:    when a state appears: 'j' = start of sentence j, 'j:words' = start of those (written) words in sentence j,
//        resolved from the voice's word timings; a state appears just before its cue.
// min:   shortest scene length in seconds (the build otherwise uses the narration + 0.8 s of quiet).
//
// Changes against the script:
//   S20  D05, then D06 for "then PO Processed" (D05 is the Submitted state; D06 shows "This ESS is PO Processed").
//   S23  D13c (replenishment Received), then D14 (ESS Closed): D14 alone shows no receive.

const TAGS = {
  synthetic: 'Synthetic data',
  sap: 'SAP posting simulated',
  tracking: 'Sample tracking number',
  rule: "Demo rule: ESS lines don't deduct trunk stock",
};

// Screenshots are used exactly as captured (user decision 2026-12-13): no pixel edits, only crop, zoom and scale,
// with the purple highlight outline drawn on top. The Back Office dialog notes that mention "the AD" (D05, D06, D13c)
// stay visible; they are not highlighted or narrated.

const TM = 'TERRITORY MANAGER';
const BO = 'BACK OFFICE';
const SY = 'SYSTEM';

const scenes = [
  // ---- Part 0 · Introduction (cards) ----
  { id: 'S01', type: 'card', card: 'S01', title: 'Field Inventory for Salesforce', min: 5,
    say: ['Field Inventory for Salesforce.', 'Reps work on their phones, and Back Office works on the desktop.'] },
  { id: 'S02', type: 'card', card: 'S02', title: 'Two workflows',
    say: ['Field Inventory has two workflows.',
      'The ESS, or Electronic Sticker Sheet, records the units used in a hospital case and orders replacements.',
      "The Audit counts stock: an Audit Trunk counts a rep's trunk, and an Audit Consignment counts a hospital's shelf stock."] },
  { id: 'S03', type: 'card', card: 'S03', title: 'Phone and desktop',
    say: ['Reps, that is Territory Managers, Associate TMs and Clinical Specialists, use the Salesforce mobile app, which works both online and offline.',
      'Back Office uses the desktop.',
      'Each ESS and Audit is a Salesforce record with a status, bell notifications and PDFs saved in Files.'] },

  // ---- Part 1 · Finding your way and seeing stock ----
  { id: 'SEC1', type: 'card', card: 'SEC1', title: 'Finding your way', min: 3, say: [] },
  { id: 'S04', type: 'phone', shot: 'P01_menu.png', label: [TM, 'MENU'],
    say: ["On the phone, the Field Inventory menu holds the rep's screens: My Inventory, Hospital Inventory, New ESS, My Delivery and Visits."],
    focus: [{ r: [10, 640, 1270, 790], at: '0:Field Inventory menu' }, { r: [10, 1860, 1270, 2600], at: '0:My Inventory' }] },
  { id: 'S05', type: 'phone', shot: 'P02_my_inventory.png', label: [TM, 'MY INVENTORY'],
    say: ["My Inventory shows the rep's own trunk: each product, lot or serial number, expiry date and quantity, with expired units in red."],
    focus: [{ r: [10, 470, 1270, 1000], at: '0:own trunk' }, { r: [10, 1030, 1270, 2110], at: '0:each product' }] },
  { id: 'S06', type: 'phone', shot: 'P04_hospital_inventory.png', label: [TM, 'HOSPITAL INVENTORY'],
    say: ["Hospital Inventory shows the consignment stock at each of the rep's hospitals, so they know what is on the shelf before a case."],
    focus: [{ r: [10, 500, 1270, 1130], at: '0:consignment stock' }, { r: [10, 1180, 1270, 2080], at: '0:on the shelf' }] },
  { id: 'S07', type: 'desktop', label: [BO, 'LIST VIEWS'],
    say: ['Back Office works from list views in the Field Inventory app, such as ESS Submitted for new orders and Audits Discrepancy for counts to explain.'],
    states: [
      { img: 'D02_ess_submitted_list.png', hl: [[18, 52, 206, 92]], at: '0:Field Inventory app' },
      { img: 'D02_ess_submitted_list.png', hl: [[26, 132, 310, 188]], at: '0:ESS Submitted' },
      { img: 'D02_ess_submitted_list.png', hl: [[26, 132, 310, 188], [14, 276, 1906, 540]], at: '0:new orders' },
    ],
    cam: { from: [960, 540, 1920], to: [800, 450, 1600] } },
  { id: 'S08', type: 'desktop', label: [BO, 'LOCATIONS'],
    say: ["Locations show stock across the business: every rep's trunk and every hospital's consignment, lot by lot, with its Audits."],
    states: [
      { img: 'D08_trunk_location.png', hl: [[548, 52, 660, 90], [20, 116, 380, 240]], at: '0' },
      { img: 'D08_trunk_location.png', hl: [[20, 276, 1282, 664]], at: '0:lot by lot' },
      { img: 'D08_trunk_location.png', hl: [[20, 716, 1282, 792]], at: '0:with its Audits' },
    ],
    cam: { from: [960, 540, 1920], to: [700, 480, 1400] } },

  // ---- Part 2 · Workflow 1: ESS ----
  { id: 'S09', type: 'card', card: 'S09', title: 'Workflow 1 · ESS',
    say: ['Workflow one, the ESS.',
      'The rep records and signs the case on the phone, Salesforce prices it and orders the replacements, and Back Office ships them and closes the ESS.',
      "Emails and notifications tell each person when it's their turn."] },
  { id: 'S10', type: 'phone', shot: 'P05_new_ess_form.png', label: [TM, 'NEW ESS'],
    say: ['After a case at Northgate General, Tara Mendez, a Territory Manager, taps New ESS and picks the hospital.'],
    focus: [{ r: [10, 330, 1270, 580], at: '0:taps New ESS' }, { r: [10, 610, 1270, 800], at: '0:picks the hospital' }] },
  { id: 'S11', type: 'phone', shot: 'P06_visit_scheduled.png', label: [TM, 'NEW ESS'],
    // Co-owners are added so their trunk stock can be used on the ESS (user correction 2026-12-13).
    say: ["Casey Shah, the Clinical Specialist on the case, is added as a co-owner, so units from Casey's trunk can go on this ESS too."],
    focus: [{ r: [100, 870, 1250, 1210], at: '0' }] },
  { id: 'S12', type: 'phone', shot: 'P07b_add_panel_clean.png', label: [TM, 'ADD PRODUCTS'],
    say: ['On Add Products, Tara picks whose trunk the unit comes from, then adds it by its lot or serial number.', 'On a real phone, Scan reads the barcode; here the numbers are typed.'],
    focus: [{ r: [10, 300, 1270, 480], at: '0:picks whose trunk' }, { r: [10, 790, 1270, 1305], at: '0:then adds it' },
      { r: [10, 490, 1270, 745], at: '1' }] },
  { id: 'S13', type: 'phone', shot: 'P08_ess_lines.png', label: [TM, 'ADD PRODUCTS'],
    // "Not in TS Inventory" means Salesforce has no stock record of that lot or serial (user correction 2026-12-13).
    say: ['Each line shows where the unit came from.', "The microcatheter is from Tara's trunk.",
      'Salesforce has no stock record of the coil, so its line says Not in TS Inventory, but Tara can still charge it.',
      'The reason for charge sets the price.'],
    focus: [{ r: [10, 1770, 1270, 2620], at: '0' }, { r: [10, 2225, 1270, 2425], at: '1' }, { r: [10, 1785, 1270, 1985], at: '2' },
      { r: [10, 1785, 1270, 2185], at: '3' }] },
  { id: 'S14', type: 'phone', shot: 'P09_replenishment.png', label: [TM, 'REPLENISHMENT'],
    say: ['On Replenishment, Tara chooses which units to replace.', 'This is how a rep orders replacements.'],
    focus: [{ r: [10, 620, 1270, 1215], at: '0:chooses' }] },
  { id: 'S15', type: 'phone', shot: 'P10_submit_summary.png', label: [TM, 'SUBMIT'],
    say: ['The Submit tab lists both lines and the total charge of one thousand three hundred fifty dollars.'],
    focus: [{ r: [10, 1180, 1270, 2015], at: '0:both lines' }, { r: [10, 1990, 1270, 2240], at: '0:total charge' }] },
  { id: 'S16', type: 'phone', shot: 'P11_signature.png', label: [TM, 'SIGN AND SUBMIT'],
    say: ['The cath lab manager signs on the phone, and Tara submits the ESS.',
      'Even with no signal in the cath lab, an open ESS can be finished and submitted; it syncs when the phone reconnects.'],
    focus: [{ r: [10, 780, 1270, 2070], at: '0' }, { r: [10, 2250, 1270, 2410], at: '0:Tara submits' }] },
  { id: 'S17', type: 'phone', shot: 'P12a_submitted_toast.png', label: [TM, 'SUBMITTED'],
    say: ['At submit, Salesforce checks each line, raises the replenishment request and saves the customer PDF in Files.'],
    focus: [{ r: [10, 600, 1270, 790], at: '0' }, { r: [10, 350, 1270, 580], at: '0:saves the customer PDF' }] },
  { id: 'S17b', type: 'email', label: [SY, 'EMAIL'],
    say: ["An email with the ESS PDF goes to Tara and Casey, and is logged on the ESS's activity timeline.", 'Back Office gets a bell notification.'],
    card: { subject: 'E1s_ess_email_subject.png', body: 'E1_ess_email_outlook.png', hl: [[26, 8, 420, 70]], at: '0:the ESS PDF' },
    then: { at: '0:is logged', img: 'N2_ess_email.png', hl: [[1310, 762, 1890, 1000]], cam: { from: [1400, 785, 1040], to: [1420, 799, 1000] } } },
  { id: 'S18', type: 'desktop', label: [SY, 'ESS PDF'], tag: TAGS.synthetic,
    say: ["The customer PDF lists each unit, its price, the total and the hospital's signature."],
    states: [
      { img: 'D04_ess_pdf.png', hl: [[606, 286, 1312, 472]], at: '0:each unit' },
      { img: 'D04_ess_pdf.png', hl: [[606, 488, 1312, 676]], at: "0:the hospital's signature" },
    ],
    cam: { from: [960, 400, 1100], to: [960, 500, 1000] } },
  { id: 'S19', type: 'desktop', label: [BO, 'ESS'], tag: TAGS.sap,
    say: ['On the desktop, Jordan Price in Back Office opens the ESS.', 'Sent to SAP logs every step; in this demo, SAP is simulated.'],
    states: [
      { img: 'D03_ess_record.png', hl: [[24, 114, 210, 176], [1100, 212, 1200, 258]], at: '0:opens the ESS' },
      { img: 'D03_ess_record.png', hl: [[1296, 296, 1890, 432]], at: '1' },
    ],
    cam: { from: [960, 540, 1920], to: [1250, 420, 1340] } },
  { id: 'S20', type: 'desktop', label: [BO, 'PO STATUS'],
    say: ['The Back Office button offers only the next valid step: PO Pending, then PO Processed.'],
    states: [
      { img: 'D05_back_office_dialog.png', hl: [[550, 365, 690, 386], [1218, 408, 1355, 440]], at: '0:the next valid step' },
      { img: 'D06_ship_with_tracking.png', hl: [[552, 362, 1370, 452]], at: '0:then PO Processed' },
    ],
    cam: { from: [960, 520, 1100], to: [960, 500, 1000] } },
  { id: 'S21', type: 'desktop', label: [BO, 'SHIP'], tag: TAGS.tracking,
    say: ['Jordan ships the replacement with its FedEx tracking number.'],
    states: [
      { img: 'D06_ship_with_tracking.png', hl: [[556, 562, 1010, 604]], at: '0' },
      { img: 'D06_ship_with_tracking.png', hl: [[560, 598, 1364, 674]], at: '0:FedEx' },
    ],
    cam: { from: [960, 525, 1100], to: [960, 590, 900] } },
  { id: 'S22', type: 'phone', shot: 'P13_my_delivery_shipped.png', label: [TM, 'MY DELIVERY'], tag: TAGS.tracking,
    say: ['On the phone, My Delivery shows Tara each replacement on its way, with its tracking number.'],
    focus: [{ r: [10, 590, 1270, 1250], at: '0:My Delivery' }] },
  { id: 'S23', type: 'desktop', label: [BO, 'RECEIVE AND CLOSE'],
    say: ["When the box arrives, Jordan receives the units into Tara's trunk and closes the ESS.", 'Tara gets a Replenishment received notification.'],
    states: [
      { img: 'D13c_after_receive.png', hl: [[552, 590, 1370, 642]], at: '0:receives the units' },
      { img: 'D14_ess_closed.png', hl: [[1100, 212, 1200, 258], [1296, 300, 1886, 492]], at: '0:closes the ESS' },
    ],
    cam: { from: [960, 520, 1150], to: [1280, 420, 1300] } },
  { id: 'S24', type: 'phone', shot: 'P20_my_delivery_delivered.png', label: [TM, 'MY DELIVERY'],
    say: ["On Tara's phone, the replacement now shows as Delivered."],
    focus: [{ r: [10, 590, 1270, 1250], at: '0' }] },

  // ---- Part 3 · Workflow 2: Audit ----
  { id: 'S25', type: 'card', card: 'S25', title: 'Workflow 2 · Audit',
    say: ['Workflow two, the Audit.',
      'Back Office asks for a count, the rep counts on the phone, Salesforce compares it with the stock it expects, and Back Office explains each difference.',
      'An Audit never changes stock.',
      'Emails and notifications keep the rep and Back Office informed.'] },
  { id: 'S26', type: 'desktop', label: [BO, 'CREATE AUDIT'],
    say: ["Jordan opens Tara's trunk in Locations and clicks Create Audit.", 'This Audit Trunk is assigned to Tara, due in seven days.'],
    states: [
      { img: 'D09_create_audit_dialog.png', hl: [[1286, 630, 1370, 673]], at: '0:clicks Create Audit' },
      { img: 'D09_create_audit_dialog.png', hl: [[550, 444, 1370, 610]], at: '1' },
    ],
    cam: { from: [960, 520, 1200], to: [960, 525, 950] } },
  { id: 'S27', type: 'phone', shot: 'P14_bell_audit_assigned.png', label: [TM, 'NOTIFICATIONS'],
    say: ['Tara gets an Audit assigned notification and opens the Audit from it.'],
    focus: [{ r: [0, 470, 1280, 800], at: '0' }] },
  { id: 'S28', type: 'phone', shot: 'P16_audit_scan_list.png', label: [TM, 'COUNT'],
    say: ['On the Scan tab, Tara counts every unit in the trunk, typing a quantity for each lot.',
      'Once the Audit is open, counting works offline too, and the count syncs when the phone reconnects.'],
    focus: [{ r: [10, 590, 1270, 840], at: '0:Scan tab' }, { r: [10, 1200, 1270, 1715], at: '0:counts every unit' }, { r: [10, 1740, 1270, 2500], at: '0:typing a quantity' }] },
  { id: 'S29', type: 'phone', shot: 'P17_audit_discrepancy.png', label: [TM, 'DISCREPANCY'],
    say: ['The Discrepancy tab previews what differs: one microcatheter is missing, and one hospital catheter turned up in the trunk.'],
    focus: [{ r: [10, 480, 1270, 780], at: '0:Discrepancy tab' }, { r: [10, 820, 1270, 1100], at: '0:one microcatheter' }, { r: [10, 1150, 1270, 1430], at: '0:one hospital catheter' }] },
  { id: 'S30', type: 'phone', shot: 'P18_audit_expiry.png', label: [TM, 'EXPIRY'],
    say: ['The Expiry tab flags an expired guide sheath and a microcatheter expiring within ninety days.'],
    focus: [{ r: [10, 660, 1270, 900], at: '0:Expiry tab' }, { r: [10, 930, 1270, 1200], at: '0:an expired guide sheath' }, { r: [10, 1250, 1270, 1530], at: '0:a microcatheter' }] },
  { id: 'S31', type: 'phone', shot: 'P19_audit_submit_dialog.png', label: [TM, 'SUBMIT'],
    say: ["Tara submits the count; after that, it can't be changed."],
    focus: [{ r: [90, 1120, 1190, 1720], at: '0' }] },
  { id: 'S32', type: 'desktop', label: [SY, 'AUDIT REPORT'],
    say: ['Salesforce saves an Audit Report PDF in Files.', 'Two items differ, so the Audit moves to Discrepancy.'],
    states: [
      { img: 'D12_audit_pdf_v1.png', hl: [[600, 130, 1316, 320]], at: '0:an Audit Report PDF' },
      { img: 'D12_audit_pdf_v1.png', hl: [[1180, 382, 1320, 528]], at: '1' },
    ],
    cam: { from: [960, 366, 1300], to: [960, 330, 1050] } },
  { id: 'S32b', type: 'email', label: [SY, 'EMAIL'],
    say: ['An email with the result goes to Tara and to Jordan, who created the Audit, and is logged on its activity timeline.'],
    card: { subject: 'E2s_audit_email_subject.png', body: 'E2_audit_email_outlook.png', hl: [[96, 138, 526, 200]], at: '0:the result' },
    then: { at: '0:is logged', img: 'N3_audit_email.png', hl: [[1310, 546, 1890, 826]], cam: { from: [1590, 686, 660], to: [1605, 686, 630] } } },
  { id: 'S32c', type: 'phone', shot: 'P19c_bell_audit_result.png', label: [TM, 'NOTIFICATIONS'],
    say: ['On the phone, Tara gets an Audit result notification.'],
    focus: [{ r: [10, 470, 1270, 760], at: '0' }] },
  { id: 'S33', type: 'desktop', label: [BO, 'TALLY'], tag: TAGS.rule,
    say: ['The tally compares counted with expected units.', "In this demo, ESS units aren't taken off the trunk, so the microcatheter shows as missing."],
    states: [
      { img: 'D11_audit_tally.png', hl: [[646, 358, 822, 822]], at: '0:compares counted' },
      { img: 'D11_audit_tally.png', hl: [[24, 822, 1254, 872]], at: '1' },
      { img: 'D11_audit_tally.png', hl: [[34, 713, 1266, 767], [24, 822, 1254, 872]], at: '1:the microcatheter' },
    ],
    cam: { from: [650, 560, 1340], to: [645, 600, 1280] } },
  { id: 'S34', type: 'desktop', label: [BO, 'RECON'],
    say: ['Jordan explains each difference in Recon, plus one and minus one, and runs it again.', 'Every difference is now zero, so the Audit is Completed.'],
    states: [
      { img: 'D12b_recon_entered.png', hl: [[932, 358, 1254, 822]], at: '0:in Recon' },
      { img: 'D12c_audit_completed.png', hl: [[1212, 358, 1268, 822], [60, 310, 282, 344], [568, 212, 662, 262]], at: '1' },
    ],
    cam: { from: [650, 580, 1300], to: [675, 535, 1350] } },
  { id: 'S35', type: 'desktop', label: [BO, 'AUDIT REPORT'],
    say: ['The report is saved again as a new version, now with a Recon column.', 'No second email is sent; Tara is notified that the Audit is Completed.'],
    states: [
      { img: 'D13_audit_pdf_v2.png', hl: [[596, 318, 720, 368]], at: '0:a new version' },
      { img: 'D13_audit_pdf_v2.png', hl: [[1250, 424, 1316, 676]], at: '0:a Recon column' },
    ],
    cam: { from: [960, 366, 1300], to: [1000, 470, 950] } },
  { id: 'S36', type: 'desktop', label: [BO, 'AUDIT CONSIGNMENT'],
    say: ["An Audit Consignment works the same way, on a hospital's consignment location.", 'This one, at Northgate General, is already Completed.'],
    states: [
      { img: 'N1_audit_consignment.png', hl: [[40, 212, 256, 262], [36, 786, 250, 828]], at: '0:An Audit Consignment' },
      { img: 'N1_audit_consignment.png', hl: [[570, 212, 662, 262], [36, 834, 250, 876], [60, 308, 282, 344]], at: '1:is already Completed' },
    ],
    cam: { from: [960, 540, 1920], to: [700, 574, 1400] } },

  // ---- Part 4 · Offline and close ----
  { id: 'S37', type: 'card', card: 'S37', title: 'Offline and online',
    say: ['On the phone, an open ESS or Audit keeps working without signal and uploads when the phone reconnects.',
      'My Inventory, Hospital Inventory, My Delivery and every Back Office step need a connection.'] },
  { id: 'S38', type: 'card', card: 'S38', title: 'Two workflows on one platform', min: 6, last: true,
    say: ['Two workflows on one platform: reps record and count on their phones, and Back Office processes, ships and reconciles in Salesforce.'] },
];

// Spoken form for the voice only (pronunciation table of the script): letters for ESS, TS, PO and TMs.
// "Recon" and "SAP" stay as written. A speech recogniser heard "recon", not "reckon" (it does not tell REE-con from
// re-CON), and SAP runs as long as the spelled-out PDF, so it is read as letters; neither is verified by ear yet.
function spoken(text) {
  return text
    .replace(/\bESS's\b/g, "E S S's")
    .replace(/\bESS\b/g, 'E S S')
    .replace(/\bTS\b/g, 'T S')
    .replace(/\bPO\b/g, 'P O')
    .replace(/\bTMs\b/g, "T M's");
}

module.exports = { scenes, TAGS, spoken };
