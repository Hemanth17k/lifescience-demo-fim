# 06: Capture run log (run 1, 2026-12-13)

This is the actual result of the scripted run in `01_Demo_Run.md`. Where this log and the plan disagree, this log is right.

## Records

| Token | Value |
|---|---|
| ESS | 00002343 (Northgate General) |
| Order | 00000838 |
| ESS submitted | 2026-12-13 05:48 (org time) |
| Replenishment request | PR-0621 (2 lines: DP-MC021 ×1, DP-COIL3 ×1) |
| Tracking | 794600151213 |
| Audit | 00002344 (Trunk, TM Trunk - Tara Mendez), due 12/20/2026 |
| Received stock | Microcatheter 021 Lot R261213011 and Detachable Coil 3 mm SN S261213012, expiry Dec 13, 2027 |

## Differences from the plan

- **Note text:** "Cath Labs Neuro Case(demo)" went into the ESS **Type** field, not Notes. Notes is blank.
- **Signature:** the name is "Dr Morgan Lee", without a period. The title is Cath Lab Manager, in Type mode.
- **Audit result:** as planned. Counted 13, Expected 13; 6 matches; −1 LMC2402; +1 LASP2408; Discrepancy (2). After Recon (+1 / −1) it is Completed, and the PDF went to version 2 with the Recon column.
- **Bell on the phone:** the first "Audit assigned" bell only appeared after a refresh. Claude resent it, so Tara's list shows it twice. P14 uses the frame that shows one.
- **Leftover test records:** used as they are, by user decision. The ESS – Submitted list (D02) shows 6 older test ESSs. My Delivery shows the older PR-0550 and PR-0484/0485 Requested cards below our card.
- **Approval text:** the Back Office dialog (D05, D06) still mentions "the AD" in the Mark PO Pending and Discard notes.

## Shots

- **Phone:** `shots/phone/P01…P21` (25 files, 1280×2856), picked from the autocapture frames.
- **Desktop:** `shots/desktop/D01…D14` (21 files, 1920×1080, Jordan via Login-As).
- **Not shot:** camera scan (the emulator has no camera), the FedEx Track page, and Android push notifications.
