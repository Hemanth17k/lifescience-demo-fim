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
| Needs approval | Line with replenish on and reason `Opened/Unused - No Charge`, `Demo In Field (Non-sterile use)` or `Evaluation - No Charge`, found in the trunk |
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
| Discard (`$Permission.demo_p_Admin`) | Any status | Status → `Discard`; pending lines → `Not Required`; stock is **not** restored (said on the screen) **(assumed)** |

Moving to PO Pending while lines still wait for the AD is allowed (D25), because approval only affects replenishment.

## 5.4 Replenishment: how it works (D15)

```
ProductRequest (demo_p_Replenishment)  Submitted ──Ship──► In Progress ("In transit") ──Receive──► Received
                                                                       └─► new Non Serialized Product row(s) in the rep's trunk
```

- Action `ProductRequest.demo_p_Replenishment_Action` opens screen flow `demo_p_Replenishment_Action` (Ship / Receive). The scenario job does the same (Stage 8).
- **Receive** (`demo_p_ReplenishmentService.receive`):
  - one stock row per line in the destination trunk: lot `R-<yyMMdd>-<n>` (serialized: serial `S-<yyMMdd>-<n>`), expiry today + 365, quantity 1
  - status `Received`
  - **bell to the rep** "Replenishment received — n units" (D18)
- The rep sees in-transit requests on the ESS page (My Inventory shows only stock on hand; no In transit label).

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
