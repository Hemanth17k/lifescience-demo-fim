# Stage 5 — Per-line AD approval, back office, replenishment

**Batch:** B. **Depends on:** Stage 4. **Estimate:** 0.9 h. **Decisions:** D13–D15, D18.

## 5.1 Goal

- The AD decides **each line** that asks for free replacement stock.
- The Back Office user moves ESSs to closed.
- Replenishment ships and arrives in the trunk.

No approval process, no approval object, no orchestration: fields on the line + one screen + one email.

## 5.2 Per-line approval: how it works

| | |
|---|---|
| Needs approval | Line with replenish on and reason `Opened/Unused - No Charge`, `Demo In Field (Non-sterile use)` or `Evaluation - No Charge`, **whether or not it was found in the trunk** (2026-12-12, ESS §4.11; before, lines not in TS Inventory were never replenished). Never the `UNKNOWN` product. |
| Set at submit | `demo_p_Approval_Status__c = Pending`; Visit `demo_p_Approval_Lines_Pending__c`, `demo_p_Approver__c` (Stage 4) |
| AD is told | **One email per ESS** at submit (Stage 4); list view *ESS – Awaiting my approval* (`demo_p_Approval_Lines_Pending__c > 0`; the AD sees team ESSs through the hierarchy) |
| AD decides | On the ESS record page, card **`demo_p_essApprovalDecision`** (shown to `demo_p_Approver` / `demo_p_Back_Office` while lines are pending): one row per pending line (product, lot/serial, reason, rep), **Approve / Reject** and an optional comment, then *Save decisions*. Lines can be decided in more than one sitting. Online only (the AD works online) |
| Server | `demo_p_EssApprovalController.decide(visitId, List<Decision>)` → `demo_p_EssApprovalService`: |
| | • Approved: status `Approved`; added to a replenishment (new `ProductRequest` per destination trunk, which is the trunk of the line's stock owner, D24); SAP panel line `Replenishment log created — PR-0013 (n lines, approved by AD)` |
| | • Rejected: status `Rejected`, `demo_p_Replenish__c = false`, comment kept; SAP panel line `Replenishment not requested — n lines rejected by AD` |
| | • Recount `demo_p_Approval_Lines_Pending__c`. When it reaches 0: **bell to the rep** "AD decided: x approved, y rejected" (D18) |
| Fallback | No AD on the hospital team: the Back Office user is the approver **(assumed)** |

## 5.3 Back office: how it works

**Visit list views (ESS RT):**
- ESS – Submitted
- ESS – Awaiting approval
- ESS – PO Pending
- ESS – Closed & Discarded

**One action** `Visit.demo_p_Back_Office_Action` opens screen flow `demo_p_ESS_Back_Office_Action`. It shows only the choices valid now:

| Choice | Allowed when | Does |
|---|---|---|
| Mark PO Pending | `Submitted` | Status → `PO Pending`; SAP panel `PO requested` |
| Mark PO Processed | `PO Pending` | Status → `PO Processed`; SAP panel `PO processed (simulated SAP confirmation)` |
| Close ESS | `PO Processed` | Status → `ESS Closed` |
| Discard (`$Permission.demo_p_Admin`) | Any status | Status → `Discard`; pending lines → `Not Required`; trunk stock is not changed (said on the screen). Since 2026-12-13 an ESS takes no stock (ESS §4.16); units taken by older ESSs are not put back **(assumed)** |

Moving to PO Pending while lines still wait for the AD is allowed (D25), because approval only affects replenishment.

## 5.4 Replenishment: how it works (D15)

```
ProductRequest (demo_p_Replenishment)  Submitted ──Ship──► In Progress ("In transit") ──Receive──► Received
                                                                       └─► new Non Serialized Product row(s) in the rep's trunk
```

- Action `ProductRequest.demo_p_Replenishment_Action` opens screen flow `demo_p_Replenishment_Action` (Ship / Receive). The scenario job does the same (Stage 8).
- **Receive** (`demo_p_ReplenishmentService.receive`):
  - one stock row per line in the destination trunk: lot `R<yyMMdd><nnn>` (serialized: serial `S<yyMMdd><nnn>`; no hyphens), expiry today + 365, quantity 1
  - status `Received`
  - **bell to the rep** "Replenishment received — n units" (D18)
- The rep sees in-transit requests on the ESS page (My Inventory shows only stock on hand; no In transit label).
- **Raise** (`demo_p_ReplenishmentService.raise`, at submit for lines without approval, at AD approval for approved lines): one request per destination trunk = the trunk of the line's stock owner. Since 2026-12-12 this includes lines **Not in TS Inventory** (no stock row); their stock owner defaults to the visit owner, so they go to the rep's trunk. A line whose stock owner has no trunk is never dropped silently: the SAP panel says "Replenishment not requested — n lines: no trunk for the stock owner".

## 5.5 Build

| Component | Kind |
|---|---|
| `demo_p_essApprovalDecision` | LWC (ESS record page) |
| `demo_p_EssApprovalController`, `demo_p_EssApprovalService` | Apex |
| `demo_p_ReplenishmentService` | Apex (raise, ship, receive; invocables) |
| `demo_p_ESS_Back_Office_Action`, `demo_p_Replenishment_Action` | Screen flows + quick actions (office layouts) |
| 4 Visit list views + 2 ProductRequest list views (Open, In transit) | Metadata |

## 5.6 Acceptance

- [ ] From Stage 4's ESS: AD opens the link from the email, rejects 1 line with a comment, approves 1. Pending = 0; rep gets the bell; a PR exists for the approved line; SAP panel shows both outcomes.
- [ ] ESS with no approval lines: no email, PR at submit.
- [ ] Back Office: Submitted → PO Pending → PO Processed → Closed; each move shows in the list views and the SAP panel.
- [ ] Discard of an ESS with pending lines: status `Discard`, pending → Not Required.
- [ ] Ship → In transit; Receive → new row in the trunk (band OK), rep gets the bell, My Inventory shows it.

## 5.7 As built (deployed to Demo 2026-12-11)

| Item | As built | Why |
|---|---|---|
| Back Office and Ship / Receive | **LWC quick actions** `Visit.demo_p_Back_Office_Action` (`demo_p_essBackOffice`) and `ProductRequest.demo_p_Replenishment_Action` (`demo_p_replenishmentAction`), not screen flows. Action API names as planned. Rules are in Apex: `demo_p_EssBackOfficeController`, `demo_p_ReplenishmentController`. | Testable in Apex, same pattern as the Stage 4 actions; no flow XML to maintain. `shipInvocable` stays for Stage 8. |
| Office-only actions | Office profile gets `Visit-demo_p ESS Office Layout` and `ProductRequest-demo_p Replenishment Office Layout` (with the actions); reps get the same layouts without them. The controllers also refuse anyone without `demo_p_Back_Office`. | Reps never see buttons they can't use. |
| Who decides | The visit's approver, Back Office, or any `demo_p_Approver` (AD) who can see the ESS (role hierarchy). Lines can be decided only after submit and before close. | |
| Replenishment owner | Requests are owned by the destination trunk's rep (also at submit). | An AD-raised or co-owner-trunk request stays visible to that rep. |
| SAP panel extras | `ESS closed by back office`, `ESS discarded — trunk stock unchanged` (was `— stock not restored` until 2026-12-13). | Every status move leaves a trace. |
| List views | 6 ESS (2 My ESS + 4 back office) and 2 replenishment (Open, In transit), shared with the demo_p roles only. | Other demos' users don't see them. |
| Page refresh | The decision card and both actions send a page refresh; the ESS hub listens (`lightning/refresh`, registered on `this.template.host`). | Badges and the SAP panel update without a reload. |
| Ship / Receive | Inside the ESS **Back Office** action: it lists the ESS's replenishment requests with Ship / Receive (`actOnRequest`). No Product Request tab; Jordan never needs the Product Request page. | The Product Request UI needs the Field Service Access user permission; we don't add Field Service permissions. |
| System Administrator | Field Inventory app visible; our ESS / Audit / Hospital / Location pages inside this app only; layouts for our record types. Partial profile: nothing else on the shared admin profile changes. | Asked by the user. |

Checked in the browser (2026-12-11): TM submits 2 no-charge lines → AD card shows both → approve 1, reject 1 with comment → PR owned by TM, pending 0, SAP panel updates live; Back Office list view, action shows only valid steps, PO Pending; Ship then Receive of PR-0309 from the Back Office panel, the unit shows in Tara's My Inventory.

### Approval email on the Activity timeline (2026-12-13, built, not deployed yet)
A sent approval email is logged on the ESS's Activity timeline (EmailMessage + Email task, From the rep, To the AD); a logging failure is one SAP panel line and never stops the submit. See 04_ESS §4.14.

## 5.8 Tracking number at Ship (2026-12-13, built, not deployed yet)

For the rep's **My Delivery** tab (`10_My_Delivery.md`):
- In the ESS **Back Office** action (`demo_p_essBackOffice`), each request that can ship has an optional **Tracking Number** box above **Ship**.
  - Digits only. Spaces are dropped; anything else is refused before the call (toast "Check the tracking number") and again on the server. At most 40 digits.
  - Blank ships without one.
- The number goes through `demo_p_EssBackOfficeController.actOnRequest(visitId, requestId, action, trackingNumber)` to `demo_p_ReplenishmentController.actWithTracking`, which keeps the back-office check. From there it goes to `demo_p_ReplenishmentService.ship(requestIds, trackingNumber)`, which stores it in `ProductRequest.demo_p_Tracking_Number__c`.
- `ship()` also stamps `demo_p_Shipped_On__c`. `receive()` stamps `demo_p_Delivered_On__c`, and Shipped On too when it receives straight from Submitted.
- After Ship, the request line in the panel reads "1 unit(s) for TM Trunk - Tara Mendez · Tracking 771244093381".
- Unchanged:
  - the *Ship / Receive* quick action on a Product Request (`act()`, no tracking number);
  - the invocable `shipInvocable` (scenario job, no tracking number).
- Fields: read-only for everyone (`demo_p_Base`). Apex writes them, so Back Office needs no edit access.
- Tests: `demo_p_Stage5Test.backOfficeMovesAndShipsReplenishment` (ship with a tracking number from the panel), `demo_p_DeliveryTest`.
