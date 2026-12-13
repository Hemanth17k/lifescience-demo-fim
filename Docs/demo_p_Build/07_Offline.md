# Stage 7 — Offline (Salesforce mobile app) and refresh

**Batch:** C. **Depends on:** Stages 3–6. **Estimate:** 0.9 h (mostly phone testing). **Decisions:** D7, D20.

## 7.1 Goal

TM, ATM and CS can, with the phone in airplane mode:
- see their trunk
- work an ESS created earlier online, through to Submit
- count an audit, through to Submit

On reconnect, drafts sync and the **same server logic** runs: the In TS check (no stock is taken since 2026-12-13, 04 §4.16), approvals and email, replenishment, SAP panel, tally.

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
   - ESS `Submitted Offline`, unknown line marked, trunk stock unchanged (since 2026-12-13, 04 §4.16; was −1), AD email, SAP panel.
   - Audit tally built; rep gets the result bell.

## 7.7 Acceptance

- [ ] §7.6 passes for one rep end to end. TM, ATM and CS each open their own **and shared** trunks offline.
- [ ] Co-owner CS opens the TM's ESS offline, read-only.
- [ ] TM, offline, adds a unit with *Stock from: CS trunk*. After sync the line is In TS and its replenishment goes to the CS trunk; the CS trunk row is unchanged (since 2026-12-13, 04 §4.16; it dropped by 1 before).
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
6. Airplane mode off → drafts sync. Desktop: ESS *Submitted Offline*, trunk stock unchanged (04 §4.16), AD email, SAP panel; audit tally built, result bell.

## 7.9 Change 2026-12-12: lean briefcase, priming by the quick-action LWCs

**Model (confirmed by the user in practice):**
- During briefcase priming the app runs the offline quick-action LWC tree for each briefcase Visit.
- Their `@wire` reads are executed and cached on the device until the cache is cleared:
  - cacheable Apex (`getEssContext`, `getAuditScope`)
  - LDS (`getRecord`, `getRelatedListRecords`, `getObjectInfo`)
- So the hubs' data does not have to be in the briefcase as records.
- Offline: no Apex DML; reads come from primed LDS and cached cacheable `@wire` Apex; writes are LDS drafts; server logic runs after sync.
- Docs: <https://developer.salesforce.com/docs/platform/mobile-offline/guide/apex-enable-caching-of-results.html>, <https://developer.salesforce.com/docs/platform/mobile-offline/guide/apex-additional-considerations.html>, <https://developer.salesforce.com/docs/platform/mobile-offline/guide/apex-imperative.html>.

**Briefcase `demo_p_Field_Inventory` (replaces the §7.4 / §7.8 rule table):**

| Rule | Object / filter | Related |
|---|---|---|
| 1 | Visit: RT `demo_p_ESS` or `demo_p_Audit`, owner = me, newest 200 | → Account (`AccountId`) |
| 2 | Account: no filter, Everything, newest 200 (all accounts the user can see; for the admin, all 185) | — |

Order / OrderItem / Scan Lines / Location stock / Product2 / PricebookEntry / Contacts are **not** briefcase records any more. They come through the hubs' wires:

| Hub | Wire (all keyed on `recordId`, Komaci-resolvable) | Gives offline |
|---|---|---|
| ESS | `getEssContext({ visitId: '$recordId' })` (cacheable Apex) | catalogue with PricebookEntry + price, trunks with stock rows, reasons, order id |
| ESS | `getRecord` Visit (OwnerId, ESS status, `demo_p_Order__c`) as **property wire** `visitWire` | owner check, status, order id |
| ESS | `getRelatedListRecords` OrderItems, `parentRecordId: '$visitWire.data.fields.demo_p_Order__c.value'` | lines (+ drafts) |
| ESS | `getObjectInfo('OrderItem')` | object metadata for offline `createRecord` drafts |
| Audit | `getAuditScope({ visitId: '$recordId' })` (cacheable Apex) | catalogue, expected stock |
| Audit | `getRecord` Visit, `getRelatedListRecords` `demo_p_Audit_Lines__r` on `$recordId` | owner/status, scans (+ drafts) |
| Audit | `getObjectInfo('demo_p_Scan_Line__c')` | object metadata for offline `createRecord` drafts |

**Fixes made for priming (analyzer `@salesforce/eslint-plugin-lwc-graph-analyzer`):**
- ESS lines wire used `'$orderId'`, a getter over the Apex context. That was flagged `no-wire-config-property-uses-getter-function-returning-non-literal`, so the lines were never primed. It now chains on the LDS Visit wire.
- `LINE_FIELDS` / `SCAN_FIELDS` are literal arrays (no `.map()`).
- Both hubs now have zero wire-config findings.
- The remaining hub findings are getter/composition rules about values passed to children. Those children have no wires, so nothing there needs priming. They were left as they are.

**Imperative Apex (online only, guarded):**
- `getLines` / `getScans` run only when `isOnline()`. On failure the hubs drop the online copy and show the LDS copy, drafts included.
  - ESS since 2026-12-12 (`04_ESS.md` §4.8): the online `getLines` copy is merged with the LDS wire (drafts not yet uploaded stay visible) and with the Hub's optimistic overlay; it no longer replaces the wire.
- `demo_p_auditTally` (`getTally` / `saveAndRun`) is on the Audit record page, not in the Open Audit action. The tally is built by the server when the synced status becomes Submitted. Offline, the card stays hidden, and Run says it needs a connection.
- Scan-time lookups (`demo_p_scanLib.resolveScan` / `matchStock`) are client-side against the primed context; no Apex.
- ESS since 2026-12-13 (`04_ESS.md` §4.13): `getOrderState` (poll) and `retryOrder` (*Try again*) run only online, while a new ESS has no Order yet.

**ESS without an Order offline (2026-12-13, `04_ESS.md` §4.13).**
- The Order is made right after the create request, so an ESS can briefly exist without one. Lines are OrderItems, and an offline `createRecord` draft needs the `OrderId`.
- The Hub takes the Order Id from the LDS Visit, the cached `getEssContext` or (online) its poll.
- With none of them offline, it shows "This ESS isn't ready on this phone yet. Open it once while you're online. After that you can add products offline too." instead of the tabs.
- Opening it online once the Order exists refreshes the LDS Visit and the cached context, so later offline opens have the Order Id. The wire configs (and so priming) are unchanged.

**Entry points offline:**
- *Open ESS* / *Open Audit* in the phone action list of the Visit ESS / Audit layouts (unchanged). Record-page LWCs don't run offline.
- Since 2026-12-12, also from the offline record viewer (`Visit.view` → `demo_p_visitViewRouter` → `demo_p_visitViewer`). This matches `demo_p_openFormButton` on the online record page:
  - A full-width *Open ESS* / *Open Audit* button sits at the top of the card. It shows only to the visit owner (`OwnerId` = `@salesforce/user/Id`) while the visit is open (ESS New / Incomplete, Audit New / In Progress).
  - Tapping it swaps the card for `c-demo_p_ess-hub` / `c-demo_p_audit-hub` (`embedded`). *Close* (or the hub's `hubclose`) brings the card back.
  - The hub is gated on the tap only, not on status, so a submit inside it does not unmount it.
  - Built into the viewer (owner check from the viewer's own `getRecord`, `Visit.OwnerId` optional) rather than nesting `demo_p_openFormButton`, which stays unchanged for the online page.

**Analyzer and priming for the viewer's hub (checked 2026-12-12):**
- The analyzer (Komaci 252 via `@lwc/metadata` 3.5) drops every child of `lwc:if` / `lwc:elseif` / `lwc:else` from its graph; `if:true` / `if:false` children are kept. This was proven with a probe: a private binding is flagged under `if:true` and invisible under `lwc:if`.
  - So the router's old `lwc:if` chain hid both `demo_p_visitViewer` and `viewVisit` from the view action's graph, and its clean result meant nothing.
  - The router and the viewer's hub branches now use `if:true` / `if:false`. The analyzer sees router → viewer → hubs, with `record-id={recordId}` and a literal `embedded`. Zero wire-config findings.
  - The router change is directive only: exactly one of `isOurs` / `isTheirs` / `isPending` is true, and the `c-view-visit` tag is byte-identical.
- Salesforce's guidance is to use `if:true` / `if:false` for priming. Data behind runtime conditions is not primed (Salesforce answer on the Trailblazer Community).
- The hub opens only after a tap (private `open`, initially false), so priming the view action is **not expected** to prime the hub's wires. This is inferred from the above and not verified on a device.
  - Mounting the hub hidden to force priming was rejected: it would run the hub's full start-up on every view, and the router's runtime `mode` gate sits above it anyway.
- Offline the embedded hub reads the same cache entries (`getEssContext` / `getAuditScope({ visitId })`, LDS Visit / lines / object info, all keyed on `recordId`) that the *Open ESS* / *Open Audit* quick actions prime, because those target the same hubs.
  - **Dependency:** those two actions must stay on the ESS / ESS Office / Audit layouts.
  - Confirm on the phone.

**Risks:**
- Offline `createRecord` of OrderItem / Scan Line without those objects in the briefcase relies on the primed `getObjectInfo`. Untested on the phone.
- A Visit that was never primed (created after the last priming) has no cached context. Open it once online, or re-prime.
- A Visit primed or opened before its Order existed has no Order Id in its cache. Offline it shows the "open it once online" message above until it has been opened online again (or re-primed).
