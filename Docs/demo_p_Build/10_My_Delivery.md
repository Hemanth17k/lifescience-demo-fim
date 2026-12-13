# 10 — My Delivery (rep's replenishment shipments)

**Status:** built 2026-12-13, **not deployed**. It ships with the next kill-switch Apex release, because the LWC needs the new Apex and fields. **Depends on:** Stage 5 (replenishment, §5.4), Stage 7 (refresh, offline).

## 10.1 Goal

A **My Delivery** tab where a rep (TM, ATM, CS) sees what is coming to their trunk:
- what was requested;
- what has shipped, with a FedEx tracking link;
- what was delivered.

The phone is the main screen. Approved mockup:

```
┌──────────────────────────────────────────────┐
│ 🚚 My Delivery                           ⟳   │  refresh top right
├──────────────────────────────────────────────┤
│ ┌──────────────────────────────────────────┐ │
│ │ ● REQUESTED                              │ │  grey badge
│ │ Requested Dec 13, 2026                   │ │
│ │  ●──────────────○──────────────○         │ │
│ │  Requested      Shipped        Delivered │ │
│ │  DP-MC021  Microcatheter 021       × 2   │ │
│ └──────────────────────────────────────────┘ │
│ ┌──────────────────────────────────────────┐ │
│ │ ● SHIPPED                                │ │  blue badge
│ │ Shipped Dec 12, 2026                     │ │
│ │ Tracking 771244093381          Track ↗   │ │
│ │  ●──────────────●──────────────○         │ │
│ │  Requested      Shipped        Delivered │ │
│ │  DP-ASP6F  Aspiration Catheter 6F  × 2   │ │
│ └──────────────────────────────────────────┘ │
│ ┌──────────────────────────────────────────┐ │
│ │ ● DELIVERED                              │ │  green badge
│ │ Delivered Dec 11, 2026                   │ │
│ │ Tracking 552109371046          Track ↗   │ │
│ │  ●──────────────●──────────────●         │ │
│ │  Requested      Shipped        Delivered │ │
│ │  DP-GS8F   Guide Sheath 8F         × 3   │ │
│ │  DP-THROMB Thrombectomy System     × 1   │ │
│ └──────────────────────────────────────────┘ │
└──────────────────────────────────────────────┘
```

- No PR number, ESS number, hospital or "To:" line.
- Tracking numbers are digits only.
- **Track ↗** opens `https://www.fedex.com/fedextrack/?trknbr=<number>` in the browser (`NavigationMixin`, `standard__webPage`). It shows only when the card has a tracking number.

## 10.2 Data rules

| # | Rule | As built |
|---|---|---|
| 1 | **Real cards first, newest first** | ProductRequests with record type `demo_p_Replenishment` whose `DestinationLocation` is a trunk the user **owns** (demo `TRUNK` Location, `OwnerId` = me: the same test as `getTrunks().isMine`). This includes requests raised when a co-owner's ESS used my stock: `raise()` sends those to my trunk and makes me the owner (§5.4). Trunks shared with me read-only don't count. Newest first = by the **latest step date** (rule 4). |
| 2 | **Status map** | `Submitted` → Requested; `In Progress` → Shipped; `Received` → Delivered (the statuses `ship()` and `receive()` set). `Cancelled` is not shown. |
| 3 | **Dates** | Requested = `CreatedDate`. Shipped = **`demo_p_Shipped_On__c`** (new, DateTime), stamped by `ship()`. Delivered = **`demo_p_Delivered_On__c`** (new, DateTime), stamped by `receive()`. When `receive()` runs straight from `Submitted`, it also stamps Shipped On if that is empty. Receive from `In Progress` keeps the ship date. |
| 4 | **3-day window** | A card shows while its latest step date (the date of its current status) is today or one of the 2 days before, in the user's time zone. Older ones drop off; nothing is deleted. The server applies the rule. The LWC applies it again with today in the user's Salesforce time zone (`@salesforce/i18n/timeZone`; the phone's date only if that fails), so a list cached offline days ago doesn't keep old cards. |
| 5 | **Lines** | `ProductRequestLineItem` → `Product2.ProductCode`, `Product2.Name`, `QuantityRequested`. `raise()` writes **one line per unit**, so lines are grouped by product and their quantities added up ("× 2"), in the order of each product's first line. |
| 6 | **Tracking** | **`demo_p_Tracking_Number__c`** (new, Text 40) on ProductRequest. Typed by Back Office at Ship (§5.8). Spaces are dropped; anything else that is not a digit (0–9) is refused. |

**Requests from before this release.** Requests already shipped or received have no Shipped On / Delivered On, and there is no backfill. For them the card's step date is the request's `LastModifiedDate` (about when it was shipped or received). So only those changed in the last 3 days show, with that date.

## 10.3 Static demo cards

- Always shown, **after** the real ones: exactly the 3 cards of the mockup.
  - Requested: DP-MC021 Microcatheter 021 × 2.
  - Shipped: tracking 771244093381, DP-ASP6F Aspiration Catheter 6F × 2.
  - Delivered: tracking 552109371046, DP-GS8F Guide Sheath 8F × 3 and DP-THROMB Thrombectomy System × 1.
- Dates come from the **phone's date** each time the tab renders: Requested = today, Shipped = yesterday, Delivered = 2 days ago. There is no scheduled job.
- They need no server data, so they also show offline and when the Apex call fails.
- **Two clocks (per spec):** real cards use the user's Salesforce time zone, demo cards the phone's date. On a phone set to another zone than the user (e.g. India vs Los Angeles), they differ by a day for part of the day: a real request made "today" can show the day before the demo Requested card.
- To change them, edit `DEMO_CARDS` in `lwc/demo_p_myDelivery/demoDeliveries.js`: `daysAgo`, `status`, `trackingNumber`, `lines`.

## 10.4 Build

| Component | Kind | Notes |
|---|---|---|
| `ProductRequest.demo_p_Shipped_On__c`, `demo_p_Delivered_On__c` (DateTime), `demo_p_Tracking_Number__c` (Text 40) | Fields | `gen_stage1.js`. Server-only in `gen_stage2.js` (`SERVER_ONLY`): read for everyone through `demo_p_Base`, edit for nobody but the admin (`demo_p_Admin_Setup`). Apex writes them in system mode, so Back Office needs no edit access (no UI edits them). |
| `demo_p_DeliveryController.getMyDeliveries()` | Apex, `with sharing`, `@AuraEnabled(cacheable=true)` | Returns `{ deliveries: [{ id, status, step, stepAt, stepDate, trackingNumber, lines: [{ productCode, productName, quantity }] }], servedAt }`. Class access in `demo_p_Base` and `demo_p_Admin_Setup`. |
| `demo_p_ReplenishmentService` | Apex | `ship(Set<Id>, String trackingNumber)` stamps Shipped On and stores the tracking number. `ship(Set<Id>)` and the invocable `shipInvocable` (scenario job) pass no tracking number. `receive()` stamps Delivered On (and Shipped On, see rule 3). `cleanTracking()` checks the number. |
| `demo_p_ReplenishmentController.actWithTracking(requestId, action, trackingNumber)` | Apex | Same back-office checks as `act()`. `act()` (the `Ship / Receive` quick action on a Product Request) calls it with no tracking number. `@AuraEnabled` methods can't be overloaded, so it has a new name. |
| `demo_p_EssBackOfficeController.actOnRequest(visitId, requestId, action, trackingNumber)` | Apex | New 4th parameter; `Request.trackingNumber` for the panel. |
| `demo_p_myDelivery` | LWC, `lightning__Tab` | Cards, progress line, ⟳. `demoDeliveries.js` holds the static cards. Offline-safe template: conditional blocks use `if:true` (Komaci, §7.9); one wire without parameters (primeable). |
| `demo_p_trackLink` | LWC (not exposed) | The **Track ↗** button (`NavigationMixin`, `standard__webPage`). It is a child component so that `demo_p_myDelivery` extends `LightningElement` directly: Komaci can't resolve a mixin parent class (`no-unresolved-parent-class-reference`), which would leave the tab's wire unanalyzable. It has no wires. |
| `demo_p_My_Delivery` | Lightning component tab | Label *My Delivery*, motif `Custom98: Box`. In the Field Inventory app nav after *New ESS* (the phone's navigation menu shows the app's items). |
| Tab access | Permission sets | `demo_p_TM`, `demo_p_ATM`, `demo_p_CS` (tabSettings Visible), and `demo_p_Admin_Setup` for the admin. **Not** through profiles: the shared Admin profile and our two profiles are unchanged. AD and Back Office get no tab setting for it (they have no trunk). Check after the release that it is not in their nav (§10.7). |
| `demo_p_essBackOffice` | LWC | Optional *Tracking Number* input on each request that can ship (§5.8). |
| `demo_p_DeliveryTest` | Apex test | See §10.6. Added to the list of our tests. |

## 10.5 Refresh and offline

- The card list comes from the cacheable wire, so the **last list loaded online** shows offline (§7.3). It isn't in the briefcase: the tab must be opened online once.
- Opening the tab online refreshes once in the background (`demo_p_refreshLib.refreshSilently`, i.e. `refreshApex`). It refreshes again when the network comes back.
- **⟳** (top right) refreshes online. Offline it does nothing and shows: "You're offline. Refresh works when you're back online."
- If the server call fails and nothing is cached: "Your deliveries couldn't be loaded right now." The demo cards still show.
- Track needs a network (it opens the FedEx page).

**Analyzer (2026-12-13).** `@salesforce/eslint-plugin-lwc-graph-analyzer` 1.0.0 (Komaci), run locally on `demo_p_myDelivery` + `demo_p_trackLink`:
- **0 wire-config findings**, and no parent-class finding on `demo_p_myDelivery`.
- The remaining warnings are getter / composition rules about values passed to the template and the static-card module: the `cards` getter, `refreshing` on the button, module functions inside a getter. `demo_p_trunkInventory` has the same kinds. No wire depends on them, so nothing there needs priming.
- `demo_p_trackLink` gets the mixin finding (`no-unresolved-parent-class-reference`). It has no wires, so this doesn't matter.

## 10.6 Tests (`demo_p_DeliveryTest`, plus `demo_p_Stage5Test`)

| Test | Covers |
|---|---|
| `statusMapLinesAndTracking` | Requested → Shipped (with tracking, spaces dropped, Shipped On) → Delivered (Delivered On; an earlier ship date stays); lines grouped by product (2 × DP-GS8F + 1 × DP-THROMB = 2 rows); shipping again changes nothing |
| `receiveFromSubmittedAndInvocableShip` | Receive straight from Submitted stamps both dates; `shipInvocable` stores no tracking number |
| `windowUsesTheLatestStepDate` | Today, yesterday and 2 days ago show; 3 days ago drops; requested 5 days ago but delivered today shows as Delivered today; delivered 3 days ago drops; Cancelled never shows; newest first; nothing deleted |
| `onlyMyTrunk` | A request raised from CS's ESS with Tara's stock is Tara's; the ATM trunk's request isn't (although Tara can read that trunk); AD (no trunk) sees none |
| `legacyRequestWithoutStamps` | An old In Progress request without Shipped On shows with its last-change date |
| `backOfficeTrackingNumber` | A rep can't ship; a tracking number with a hyphen is refused and ships nothing; Back Office ships with and without one |
| `cleanTracking` | Blank → none; spaces dropped; 40 digits ok; 41 digits, letters, hyphens, full-width digits refused |
| `demo_p_Stage5Test.backOfficeMovesAndShipsReplenishment` | Ship from the ESS Back Office action with a tracking number; the panel shows it; Receive keeps it; both dates stamped |

`demo_p_EssTest.receiveAddsStock` (ship / receive) is unchanged and still holds: statuses and stock rows are as before.

**Check-only validation** `0Afak00000wZayTCAS`: all release paths (the list in `scratchpad\release2\paths_delivery.txt`), succeeded. It ran 0 tests, as validations do in this org, so it only proves the code compiles. The tests and the ≥ 90 % coverage on the touched classes are **unverified until the release runs our tests**.

## 10.7 Phone checks (after the release)

1. Log in as **dptm** on the phone, online. Open the Field Inventory menu: *My Delivery* is listed after *New ESS*.
2. Open it. There are no real cards yet, so the 3 demo cards show with today / yesterday / 2 days ago. The badges are grey / blue / green, and the progress lines are filled 1 / 2 / 3.
3. Tap **Track** on the Shipped card. The FedEx page for 771244093381 opens in the browser.
4. Submit an ESS with one replenish line from Tara's trunk. Tap ⟳: a **Requested** card for today shows at the top, with the product and "× 1".
5. As **dpbo**: on that ESS, Back Office → type a tracking number → **Ship**. On the phone, ⟳: the card shows **Shipped** today with that tracking number and Track.
6. As dpbo: **Receive**. On the phone, ⟳: **Delivered** today.
7. Airplane mode. Reopen My Delivery: the same cards show. Tap ⟳: the offline note shows and there is no error.
   - The tab opening offline at all (as a tab, not a quick action) is **not verified**. The mobile app runs LWCs offline mainly as quick actions (§7.9). If the tab doesn't open offline, note it here.
8. Co-owner case: CS's ESS uses a unit of Tara's stock (*Stock from: Tara*). After submit, Tara's My Delivery shows the request and Casey's doesn't.
9. Desktop (admin): the tab is in the app nav and works the same.
10. As **dpad** and **dpbo**: *My Delivery* is not in the Field Inventory nav (they get no tab setting; a profile default could still show it).
