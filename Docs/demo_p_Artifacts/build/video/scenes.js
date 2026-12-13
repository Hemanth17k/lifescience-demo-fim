'use strict';
// Scene data for the narrated FIM demo video (05_Video_Script.md, corrected by 06_Run_Log.md).
//
// Coordinates are source pixels of the shot: phone 1280 x 2856, desktop 1920 x 1080. Boxes are [x1, y1, x2, y2].
//   phone   focus: [{ r: box }, ...]           one zoom card per focus, shown in order
//   desktop states: [{ img, hl: [box, ...] }]  one highlight state per entry, shown in order
//           cam: { from: [cx, cy, w], to: [cx, cy, w] }  slow push between two camera rects (w = source px wide)
// "dur" is the script duration (s). The build uses max(dur, narration + 0.6 s).
// "say" is only set where the voice needs a spelled-out form; the caption on screen and in the SRT never changes.
//
// Changes against the script (see the build log for why):
//   V04  dropped (user correction 2026-12-13): My Inventory and Hospital Inventory are online only; only an open
//        ESS or an open audit can be worked offline. No other scene claims offline use.
//   V07  P08 (top) instead of P07: in P07 the emulator's stylus toolbar covers the typed lot.
//   V13  P12a (the "ESS submitted" toast) instead of P12 (the signed fields; the signature is V12).
//   V18  D05 then D06: shows "Submitted" then "PO Processed".
//   V21  dropped: the cards under the shipment are older test requests, not the static sample cards (run log).
//   V29  the audit report PDF v1 shot is the file named D12_audit_pdf_v1.png.
//   V32  D12b (Recon entered) then D12c (Completed).
//   V34  D13c (PR received) then D14 (ESS closed).

const TAGS = {
  synthetic: 'Synthetic data',
  sap: 'SAP posting simulated',
  tracking: 'Sample tracking number',
  rule: "Demo rule: ESS lines don't deduct trunk stock",
};

// Screenshots are used exactly as captured (user decision 2026-12-13): no pixel edits, only crop, zoom and scale,
// with the purple highlight outline drawn on top. So the Back Office dialog notes that mention "the AD" (D05, D06,
// D13c) stay visible; they are not highlighted or narrated.

const TM = 'TERRITORY MANAGER';
const BO = 'BACK OFFICE';
const SY = 'SYSTEM';

const scenes = [
  {
    id: 'V01', type: 'title', dur: 5.0,
    kicker: 'FIELD INVENTORY FOR SALESFORCE',
    title: 'One case, start to finish',
    sub: 'Electronic sticker sheet, replenishment and trunk audit',
    note: 'Synthetic data  |  SAP integration simulated  |  synthetic voice',
  },
  { id: 'V02', type: 'section', dur: 4.0, title: '1 · The field rep: one ESS', sub: 'Territory Manager · phone' },
  {
    id: 'V03', type: 'phone', dur: 6.9, shot: 'P02_my_inventory.png', label: [TM, 'MY INVENTORY'],
    caption: 'Tara Mendez, a territory manager, opens My Inventory to see the stock in their trunk.',
    focus: [{ r: [10, 470, 1270, 1000] }, { r: [10, 1030, 1270, 2110] }],
  },
  {
    id: 'V04', type: 'phone', dur: 6.9, dropped: true, shot: 'P03_my_inventory_offline.png', label: [TM, 'OFFLINE'],
    caption: 'With no signal, the saved trunk list still opens, and work syncs once Tara reconnects.',
    focus: [{ r: [10, 20, 1270, 790] }, { r: [10, 850, 1270, 1900] }],
  },
  {
    id: 'V05', type: 'phone', dur: 6.5, shot: 'P05_new_ess_form.png', label: [TM, 'NEW ESS'],
    caption: 'After a case at Northgate General, Tara starts an electronic sticker sheet, or ESS.',
    focus: [{ r: [10, 470, 1270, 1080] }, { r: [20, 2260, 700, 2420] }],
  },
  {
    id: 'V06', type: 'phone', dur: 6.1, shot: 'P06_visit_scheduled.png', label: [TM, 'NEW ESS'],
    caption: 'Casey Shah, the clinical specialist on the case, is added as a co-owner.',
    focus: [{ r: [120, 640, 1160, 1200] }],
  },
  {
    id: 'V07', type: 'phone', dur: 7.3, shot: 'P08_ess_lines.png', label: [TM, 'ADD PRODUCTS'],
    caption: "Tara types each unit's lot or serial; on a real phone, Scan reads the label instead.",
    focus: [{ r: [10, 1170, 1270, 1570] }, { r: [10, 840, 1270, 1110] }],
  },
  {
    id: 'V08', type: 'phone', dur: 6.5, shot: 'P08_ess_lines.png', label: [TM, 'ADD PRODUCTS'],
    caption: "The microcatheter lot is in Tara's trunk, so the line says From Tara Mendez.",
    focus: [{ r: [10, 2225, 1270, 2610] }],
  },
  {
    id: 'V09', type: 'phone', dur: 6.5, shot: 'P08_ess_lines.png', label: [TM, 'ADD PRODUCTS'],
    caption: "The coil came from the hospital's shelf, so it shows Not in TS Inventory.",
    focus: [{ r: [10, 1785, 1270, 2180] }],
  },
  {
    id: 'V10', type: 'phone', dur: 7.3, shot: 'P09_replenishment.png', label: [TM, 'REPLENISHMENT'],
    caption: 'Tara asks for both units to be replaced, and the request goes straight to back office.',
    focus: [{ r: [10, 620, 1270, 1215] }],
  },
  {
    id: 'V11', type: 'phone', dur: 5.7, shot: 'P10_submit_summary.png', label: [TM, 'SUBMIT'],
    caption: 'The Submit tab lists both lines and a total charge of $1,350.',
    focus: [{ r: [10, 1180, 1270, 2015] }, { r: [10, 1990, 1270, 2240] }],
  },
  {
    id: 'V12', type: 'phone', dur: 6.9, shot: 'P11_signature.png', label: [TM, 'SIGN AND SUBMIT'],
    caption: 'The cath lab manager types a signature on the phone, and Tara submits the ESS.',
    focus: [{ r: [10, 780, 1270, 2070] }, { r: [10, 2250, 1270, 2410] }],
  },
  {
    id: 'V13', type: 'phone', dur: 6.1, shot: 'P12a_submitted_toast.png', label: [TM, 'SUBMITTED'],
    caption: 'Salesforce prices the lines, raises one replenishment request and emails a PDF summary.',
    focus: [{ r: [10, 340, 1270, 790] }],
  },
  {
    id: 'V14', type: 'desktop', dur: 6.5, label: [SY, 'ESS PDF'], tag: TAGS.synthetic,
    caption: "The customer PDF lists each unit, its price, the total and the hospital's signature.",
    states: [{ img: 'D04_ess_pdf.png', hl: [[606, 286, 1312, 472]] }, { img: 'D04_ess_pdf.png', hl: [[606, 488, 1312, 676]] }],
    cam: { from: [960, 330, 1000], to: [960, 540, 900] },
  },
  {
    id: 'V15', type: 'desktop', dur: 6.5, label: [SY, 'SENT TO SAP'], tag: TAGS.sap,
    caption: 'The Sent to SAP panel logs each step; in this demo, SAP is simulated.',
    states: [{ img: 'D03_ess_record.png', hl: [[1296, 300, 1886, 430]] }],
    cam: { from: [960, 540, 1920], to: [1340, 380, 1150] },
  },
  { id: 'V16', type: 'section', dur: 4.0, title: '2 · Back office: process and ship', sub: 'Back Office · desktop' },
  {
    id: 'V17', type: 'desktop', dur: 5.3, label: [BO, 'SUBMITTED ESS'],
    caption: 'Jordan Price in back office is notified of each submitted ESS.',
    states: [{ img: 'D02_ess_submitted_list.png', hl: [[26, 132, 310, 188]] }, { img: 'D02_ess_submitted_list.png', hl: [[18, 505, 1904, 541]] }],
    cam: { from: [960, 540, 1920], to: [800, 380, 1550] },
  },
  {
    id: 'V18', type: 'desktop', dur: 6.1, label: [BO, 'PO STATUS'], tag: TAGS.sap,
    caption: 'Jordan marks the purchase order pending, then processed, as SAP would confirm it.',
    states: [{ img: 'D05_back_office_dialog.png', hl: [[550, 365, 690, 386], [1218, 408, 1355, 440]] }, { img: 'D06_ship_with_tracking.png', hl: [[552, 362, 1370, 452]] }],
    cam: { from: [960, 525, 1100], to: [960, 470, 980] },
  },
  {
    id: 'V19', type: 'desktop', dur: 5.7, label: [BO, 'SHIP'], tag: TAGS.tracking,
    caption: 'The replacement ships, with a FedEx tracking number typed in by Jordan.',
    states: [{ img: 'D06_ship_with_tracking.png', hl: [[556, 562, 1010, 604]] }, { img: 'D06_ship_with_tracking.png', hl: [[560, 598, 1364, 674]] }],
    cam: { from: [960, 525, 1100], to: [960, 590, 900] },
  },
  {
    id: 'V20', type: 'phone', dur: 5.3, shot: 'P13_my_delivery_shipped.png', label: [TM, 'MY DELIVERY'], tag: TAGS.tracking,
    caption: 'On My Delivery, Tara sees the shipment and its tracking number.',
    focus: [{ r: [10, 590, 1270, 1250] }],
  },
  {
    id: 'V21', type: 'phone', dur: 5.7, dropped: true, shot: 'P13_my_delivery_shipped.png', label: [TM, 'MY DELIVERY'],
    caption: 'The three cards below it are fixed sample cards for the demo.',
    focus: [{ r: [10, 1290, 1270, 2560] }],
  },
  { id: 'V22', type: 'section', dur: 4.0, title: '3 · Count the trunk', sub: 'Back Office and Territory Manager' },
  {
    id: 'V23', type: 'desktop', dur: 6.9, label: [BO, 'CREATE AUDIT'],
    caption: "Back office asks Tara to count their trunk with Create Audit on the trunk's location.",
    states: [{ img: 'D09_create_audit_dialog.png', hl: [[550, 444, 1370, 610]] }, { img: 'D09_create_audit_dialog.png', hl: [[1286, 630, 1370, 673]] }],
    cam: { from: [960, 520, 1200], to: [960, 525, 950] },
  },
  {
    id: 'V24', type: 'phone', dur: 6.1, shot: 'P14_bell_audit_assigned.png', label: [TM, 'NOTIFICATIONS'],
    caption: 'Tara gets the audit as a notification and opens it on the phone.',
    focus: [{ r: [0, 470, 1280, 800] }],
  },
  {
    id: 'V25', type: 'phone', dur: 6.1, shot: 'P16_audit_scan_list.png', label: [TM, 'COUNT'],
    caption: 'Tara counts every unit in the trunk, typing a quantity for each lot.',
    focus: [{ r: [10, 1200, 1270, 1720] }, { r: [10, 1740, 1270, 2500] }],
  },
  {
    id: 'V26', type: 'phone', dur: 6.1, shot: 'P17_audit_discrepancy.png', label: [TM, 'DISCREPANCY'],
    caption: 'One microcatheter is missing, and one hospital catheter turned up in the trunk.',
    focus: [{ r: [10, 640, 1270, 1110] }, { r: [10, 1150, 1270, 1430] }],
  },
  {
    id: 'V27', type: 'phone', dur: 6.5, shot: 'P18_audit_expiry.png', label: [TM, 'EXPIRY'],
    caption: 'The Expiry tab flags an expired guide sheath and a microcatheter that expires soon.',
    focus: [{ r: [10, 820, 1270, 1200] }, { r: [10, 1250, 1270, 1530] }],
  },
  {
    id: 'V28', type: 'phone', dur: 5.3, shot: 'P19_audit_submit_dialog.png', label: [TM, 'SUBMIT'],
    caption: "Tara submits the count, and it can't be changed after that.",
    focus: [{ r: [90, 1120, 1190, 1720] }],
  },
  {
    id: 'V29', type: 'desktop', dur: 6.5, label: [SY, 'AUDIT REPORT'],
    caption: 'An audit report PDF is saved in Files, and Tara and Jordan are emailed.',
    states: [{ img: 'D12_audit_pdf_v1.png', hl: [[600, 130, 1316, 320]] }],
    cam: { from: [960, 330, 1300], to: [960, 300, 1000] },
  },
  {
    id: 'V30', type: 'desktop', dur: 6.5, label: [BO, 'TALLY'],
    caption: 'The tally compares counted with expected units, and the expired item shows in red.',
    states: [{ img: 'D11_audit_tally.png', hl: [[646, 358, 822, 822]] }, { img: 'D11_audit_tally.png', hl: [[34, 604, 1266, 658]] }],
    cam: { from: [650, 560, 1340], to: [645, 590, 1280] },
  },
  {
    id: 'V31', type: 'desktop', dur: 6.9, label: [BO, 'TALLY'], tag: TAGS.rule,
    caption: "In this demo, ESS use isn't taken off the trunk, so the microcatheter shows missing.",
    states: [{ img: 'D11_audit_tally.png', hl: [[34, 713, 1266, 767]] }, { img: 'D11_audit_tally.png', hl: [[24, 822, 1254, 872]] }],
    cam: { from: [645, 590, 1280], to: [645, 640, 1280] },
  },
  {
    id: 'V32', type: 'desktop', dur: 6.1, label: [BO, 'RECONCILE'],
    caption: 'Jordan enters plus one and minus one in Recon, and the audit completes.',
    states: [{ img: 'D12b_recon_entered.png', hl: [[932, 358, 1254, 822]] }, { img: 'D12c_audit_completed.png', hl: [[60, 310, 282, 344], [568, 212, 662, 262]] }],
    cam: { from: [650, 580, 1300], to: [675, 535, 1350] },
  },
  {
    id: 'V33', type: 'desktop', dur: 6.5, label: [BO, 'AUDIT REPORT'],
    caption: 'The report is saved again as a new version, now with a Recon column.',
    states: [{ img: 'D13_audit_pdf_v2.png', hl: [[608, 322, 700, 364]] }, { img: 'D13_audit_pdf_v2.png', hl: [[1250, 424, 1314, 676]] }],
    cam: { from: [960, 330, 1300], to: [1000, 470, 950] },
  },
  {
    id: 'V34', type: 'desktop', dur: 5.3, label: [BO, 'RECEIVE AND CLOSE'],
    caption: "Jordan receives both units into Tara's trunk and closes the ESS.",
    states: [{ img: 'D13c_after_receive.png', hl: [[552, 590, 1370, 642]] }, { img: 'D14_ess_closed.png', hl: [[1296, 300, 1886, 492]] }],
    cam: { from: [960, 480, 1150], to: [1260, 400, 1300] },
  },
  {
    id: 'V35', type: 'phone', dur: 5.0, shot: 'P20_my_delivery_delivered.png', label: [TM, 'MY DELIVERY'],
    caption: 'On Tara\'s phone, the replacement now shows as Delivered.',
    focus: [{ r: [10, 590, 1270, 1250] }],
  },
  {
    id: 'V36', type: 'closing', dur: 6.0,
    title: 'Field Inventory for Salesforce',
    sub: 'Accellor  ·  Demo org  ·  December 2026',
    note: 'Synthetic data  |  SAP integration simulated  |  synthetic voice',
  },
];

// Spoken form for the voice only (measured: plain "ESS" and "TS" come out clipped; "SAP", "Recon", "FedEx" and "$1,350" read fine).
function spoken(caption) {
  return caption.replace(/\bESS\b/g, 'E S S').replace(/\bTS\b/g, 'T S');
}

module.exports = { scenes, TAGS, spoken };
