# Stage 7 — Offline (Salesforce mobile app) and refresh

**Batch:** C. **Depends on:** Stages 3–6. **Estimate:** 0.9 h (mostly phone testing). **Decisions:** D7, D20.

## 7.1 Goal

TM, ATM and CS can, with the phone in airplane mode:
- see their trunk
- work an ESS created earlier online, through to Submit
- count an audit, through to Submit

On reconnect, drafts sync and the **same server logic** runs: stock use, approvals and email, replenishment, SAP panel, tally.

## 7.2 How it works

| Piece | Rule |
|---|---|
| Data on the phone | Briefcase `demo_p_Field_Inventory` (§7.4) |
| Reads | LDS wires and **cacheable `@wire` Apex keyed on `recordId`** only. No imperative Apex in the Hubs or inventory tabs |
| Writes | `createRecord` / `updateRecord` / `deleteRecord` only, which become offline drafts. `demo_p_Client_Key__c` makes a re-sent draft harmless |
| Server logic | Runs in triggers when the synced status changes, never on the phone |
| Online only | ESS create, adding/removing co-owners, AD approval screen, back-office actions, audit tally/Run, Recon Admin create |
| Proof in the demo | `Started Offline` / `Submitted Offline` on the Visit; an *Offline* badge in the Hub |

Rules carried over from the source:
- One active briefcase per user (our users are never assigned to `Cycle_Count`, `RSD_Region_Inventory`, `Territory_Inventory`, `ERPO`).
- Equals filters only in landing-page lists.
- Re-prime after every deploy.

## 7.3 Refreshing cached data (online refresh, silent offline)

| Situation | Behaviour |
|---|---|
| Screen opens **with network** | One background refresh: `refreshApex()` on each wired cacheable Apex result + `notifyRecordUpdateAvailable(recordIds)`. The fresh answer also replaces the phone's offline copy, so **opening a screen online refreshes the offline data** |
| Screen opens **without network** | No attempt; cached data shown with a chip *Saved data · updated 09:42* |
| Refresh fails or hangs | 8-second timeout. The failure is **swallowed**: no toast, no stuck spinner, cached data stays. Only `console.debug` |
| Network comes back while open | One silent refresh (window `online` event) |
| Rep taps the refresh icon | Same function |

**Isolation:**
- Each source refreshes on its own (`Promise.allSettled`).
- Refresh only **reads**, so it never touches drafts.
- It never blocks the screen (cache shows first).
- An `inFlight` flag stops overlapping runs.
- All error handling lives in the library, so screens just call `refreshSilently()`.

**Build:**
- **`demo_p_refreshLib`**: `refreshSilently({ wiredResults, recordIds, timeoutMs = 8000 })` returns `{ refreshed, at }` and never rejects; plus `onReconnect(cb)`.
- **`demo_p_uiDataAge`**: the chip.
- Every cacheable Apex DTO returns `servedAt`.
- Used by `demo_p_trunkInventory`, `demo_p_hospitalInventory`, `demo_p_essHub`, `demo_p_auditHub`.

## 7.4 Briefcase `demo_p_Field_Inventory`

Assigned to group `demo_p_Field_Offline` (TM, ATM, CS).

| Rule | Object / filter | Related records |
|---|---|---|
| 1 | Visit: RT `demo_p_ESS` or `demo_p_Audit`, owner = me, created last 30 days | → Order (`demo_p_Order__c`) → OrderItem; → Audit Lines; → Account; → Location (`PlaceId`) → Non Serialized Product |
| 2 | Location: `demo_p_Is_Demo__c = true`, `LocationType = TRUNK`, owner = me | → ProductItem; → Non Serialized Product |
| 3 | Product2: RT `demo_p_Device`, active | → PricebookEntry (Standard Price Book) |
| 4 | ESS Co-Owner: owner = me, created last 30 days | → Visit (`demo_p_Visit__c`) → Order → OrderItem; → Account |

**Shared trunks** (read-only, D26) reach the phone through the cacheable `demo_p_InventoryController.getTrunks()` and `demo_p_EssController.getEssContext()`, which includes co-owners' trunks. They're available offline once the tab or ESS has been opened online.

**Co-owned ESS offline** (D22): each `demo_p_ESS_Co_Owner__c` row is **owned by the co-owner**, so briefcase rule 4 ("owned by me") brings the ESS Visit, Order and lines to the co-owner's phone. The co-owner's Hub is read-only and renders **from LDS only**: `getRecord` on the Visit and `getRelatedListRecords` for the lines. It doesn't need `getEssContext`, so briefcase priming is enough.

**Check at the start of Stage 7:** can a briefcase rule walk child → parent (Co-Owner → Visit → Order → OrderItem)? **Fallback** if it can't: the co-owner must open the ESS once online, which caches it in LDS. Acceptance then says "opened once online".

## 7.5 Build

| Component | Kind |
|---|---|
| `demo_p_Field_Inventory` | `BriefcaseDefinition` |
| `demo_p_Field_Offline` | Public group |
| LWC meta | Hubs as `lightning__RecordAction` + `lightning__RecordPage`; tabs as `lightning__Tab`; mobile form factor |
| Offline landing | Field Inventory Home: My Inventory, *My ESS – Open*, *My Audits – Open* |

## 7.6 Phone test (repeat for TM, ATM, CS; at least one full run)

1. Online: open the app, My Inventory, the open ESS and the open audit, so they're primed. Wait for "up to date".
2. Airplane mode on.
3. My Inventory shows data and the *Saved data* chip, with no error.
4. ESS: scan 2 units (one unknown), one line `Demo In Field (Non-sterile use)` + replenish, Submit.
5. Audit: Start, scan 3, review, Submit.
6. Airplane mode off; drafts sync.
7. Desktop checks:
   - ESS `Submitted Offline`, unknown line marked, stock −1, AD email, SAP panel.
   - Audit tally built; rep gets the result bell.

## 7.7 Acceptance

- [ ] §7.6 passes for one rep end to end. TM, ATM and CS each open their own **and shared** trunks offline.
- [ ] Co-owner CS opens the TM's ESS offline, read-only.
- [ ] TM, offline, adds a unit with *Stock from: CS trunk*. After sync the CS trunk row has dropped by 1.
- [ ] Editing a submitted ESS line offline is rejected on sync with the lock message (deliberate test).
- [ ] Change a quantity on desktop; with network, opening My Inventory on the phone shows it (*Updated*).
- [ ] Airplane mode: *Saved data*, no error. Bad network: no error, data stays.
- [ ] After a redeploy and re-prime, the Hubs still open offline.

## 7.8 As built (deployed to Demo 2026-12-11)

| Item | As built |
|---|---|
| Briefcase | `demo_p_Field_Inventory` (active), 3 rules: (1) Visit, owner = me, RT ESS or Audit → Order → OrderItem, Audit Lines, ESS Co-Owners, Account, Location (`PlaceId`) → stock rows; (2) Location, owner = me, demo + TRUNK → stock rows, ProductItems; (3) Product2 RT Device, active → PricebookEntry. No date filter: newest 200 Visits by SystemModstamp. |
| **No co-owned ESS offline** | Decided by the user: reps download only **their own** visits. Rule 4 (ESS Co-Owner → Visit) dropped; a co-owner opens a shared ESS online (read-only). The §7.7 co-owner-offline check is removed. |
| Assignment | Public group `demo_p_Field_Offline` (FIM Field Offline) = Tara, Alex, Casey; one `BriefcaseAssignment` to the group. Our users are in no other briefcase group. |
| Mobile offline | Org setting `enableS1OfflinePref` was already on (shared org; not changed). Mobile Offline PSL assigned by the seed. |
| Refresh | Unchanged from Stages 3–6: `demo_p_refreshLib` + `demo_p_uiDataAge` in My Inventory, Hospital Inventory, ESS Hub, Audit Hub. Both Hubs call Apex imperatively only when online (fresh lines after a change); offline they render the LDS copy. |

### Phone test (needs a phone: P3)
1. Salesforce mobile app, log in as **dptm** (and later dpatm, dpcs). Wait for the briefcase to download (Settings → Offline / "Sync" shows FIM Field Inventory).
2. Online, open: My Inventory, one open ESS (Open ESS), one open audit (Open Audit). Wait for "Updated hh:mm".
3. Airplane mode on → My Inventory shows *Saved data*, no error.
4. ESS: scan/type 2 units (one unknown), set one line to *Demo In Field (Non-sterile use)* + Replenish, Submit → "will submit when you are back online".
5. Audit: scan 3, Review, Submit.
6. Airplane mode off → drafts sync. Desktop: ESS *Submitted Offline*, stock −1, AD email, SAP panel; audit tally built, result bell.
