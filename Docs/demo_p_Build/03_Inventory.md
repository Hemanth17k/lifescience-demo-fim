# Stage 3 — Inventory: trunks and hospital stock, ownership, sharing, screens

**Batch:** A. **Depends on:** Stages 1–2. **Estimate:** 0.75 h. **Decisions:** D5, D8, D9, D20.

## 3.1 Goal

- **Every field rep (TM, ATM, CS) owns a trunk.**
- Each hospital's consignment stock is owned by the TM.
- Stock is shared Read through account teams, with no batches.
- Two screens show the stock with expiry bands and refresh silently.

## 3.2 How it works

```
Location TRUNK  (demo_p_Rep__c = TM | ATM | CS)          owner = that rep
Location CONSIGN (demo_p_Account__c = hospital)          owner = the hospital's owner (TM)
   └─ ProductItem (one per product)                      owner = Location owner; QuantityOnHand = Σ stock rows
        └─ Non Serialized Product (lot or serial, expiry, quantity)   owner = Location owner
```

**Ownership** (`demo_p_InventoryService`, in our Location / ProductItem / stock triggers):
- Our `TRUNK` and `CONSIGN` Locations are set as inventory locations (`IsInventoryLocation`), which ProductItem requires.
- A `TRUNK` is owned by its `demo_p_Rep__c`.
- A `CONSIGN` is owned by the owner of `demo_p_Account__c` (on our hospitals, the TM).
- A `CONSIGN` on a **non-Hospital account** is owned by that account's active `TM` team member (oldest row). This covers the shared base-demo accounts (Stage 2 §2.2a; 2026-12-13, option (b)). With no `TM` row it falls back to the account owner, as before.
- ProductItem and stock rows follow their Location's owner.
- A ProductItem is created automatically the first time stock of that product lands at that Location.
- `QuantityOnHand` = Σ `demo_p_Quantity__c`.

**Stock rule:**
- A row is in stock when quantity > 0.
- Expiry band: `Expired` (date passed), `Expiring` (≤ 90 days), `OK`.

**Sharing** (`demo_p_InventorySharingService`, synchronous, Manual row cause, **Read**), per D9:

| Stock | Shared Read to |
|---|---|
| A rep's `TRUNK` (+ ProductItems + stock rows) | Every other user who is on **at least one same hospital account team** as the trunk's owner. The hospital's owner (TM) counts as a team member |
| A hospital's `CONSIGN` (+ children) | Every account team member of that hospital except the owner |
| A non-Hospital account's `CONSIGN` (+ children) | Its active team members in our roles `TM` / `ATM` / `CS` / `AD` (`demo_p_InventoryService.TEAM_ROLES`), except the owner. The account's own owner (another demo's user) gets nothing |
| Everything | AD through role hierarchy; Back Office through View All |

**Trunk sharing uses `demo_p_Hospital` accounts only.** A non-Hospital account's team never shares trunks. So "remove the ATM from Lakeside: trunk access disappears" still works even though the ATM, CS and TM are all on the 3 shared accounts.

Recompute = delete our Manual shares on the affected Locations and children, then re-insert. That's under 100 rows. It runs on:
- Location / stock insert or owner change.
- `AccountTeamMember` insert / update / delete:
  - On a Hospital account: its `CONSIGN` plus the trunks of everyone on the team.
  - On a non-Hospital account, when the row's role (old or new) is one of ours: that account's `CONSIGN` only.

**Seed teams (Stage 8) give this picture:**

| User | Own trunk | Sees trunk of | Sees hospital stock |
|---|---|---|---|
| TM | TM trunk | ATM (B), CS (A) | A, B, C (owner) |
| ATM | ATM trunk | TM (B) | B |
| CS | CS trunk | TM (A) | A |

ATM and CS don't share a hospital, so they don't see each other's trunk. That's the isolation story.

## 3.3 Build

| Component | Kind | Notes |
|---|---|---|
| `demo_p_LocationTrigger` | Trigger | Filter `demo_p_Is_Demo__c`. Before: owner. After: sharing |
| `demo_p_ProductItemTrigger` | Trigger | Filter: our Locations. Before insert: owner |
| `demo_p_StockTrigger` | Trigger on Non Serialized Product | Before: owner, ProductItem link. After: quantity, sharing |
| `demo_p_AccountTeamMemberTrigger` | Trigger | After insert/update/delete. Hospital RT `demo_p_Hospital`: recompute that hospital's `CONSIGN` and the trunks of all its team members. Other accounts, rows in our roles only: recompute that account's `CONSIGN` (`demo_p_InventorySharingService.consignmentsAt`). Other demos' team changes cost one Account query; a second (Location) query runs only for rows in our roles |
| `demo_p_InventoryService` | Apex | Owners, ProductItem link, quantity |
| `demo_p_InventorySharingService` | Apex (`without sharing`, only writes shares) | `recompute(Set<Id> locationIds)` |
| `demo_p_InventoryController` | Apex, `with sharing`, cacheable | `getTrunks()` (own + shared, own first, with stock rows and in-transit counts; this is also how **shared trunks reach the phone offline**, D26) and `getHospitals()`: each visible hospital with its consignment stock, sorted by name. It lists every `demo_p_Hospital` account, with an empty entry if none of its stock is visible. It also lists a non-Hospital account when the account has a team row in our roles and the user can see its `CONSIGN`; those never get an empty entry. With the 3 shared accounts that makes 6 hospitals for the reps. One call per tab, so one cached answer covers the whole tab offline. Each answer has `servedAt` |
| `demo_p_inventoryList` | LWC leaf | Grouped by product: lot/serial, expiry, qty; an *Expired* tag only on expired rows (no OK / Expiring tags); filter chips **All / Expired** only. Expiring is still computed (band field, Stage 7 notifications) but not shown on these screens |
| `demo_p_trunkInventory` | LWC tab, label **My Inventory** | The user's **own trunk only**, no picker (trunks shared with co-workers are not shown here; sharing is used by ESS 'Stock from'). Expired count only. Same for every user, no picker: AD (no trunk) sees *You don't have a trunk.* |
| `demo_p_hospitalInventory` | LWC tab | Hospital picker (hospitals the user can see) → Expired count → list |
| `demo_p_refreshLib`, `demo_p_uiDataAge` | LWC module + leaf | Silent refresh on open / reconnect / tap, data-age chip (Stage 7 §7.3) |

Tab access: both tabs come from permission sets **TM, ATM, CS, AD** (not `demo_p_Base`), so **Back Office doesn't see them**.

**Not handled (assumed fine for the demo):**
- If a hospital changes owner after seeding, its `CONSIGN` Location keeps the old owner.
- On a non-Hospital account, the owner is set only when the Location is saved. Adding, removing or replacing the `TM` team row doesn't move it, but sharing does follow. If the `TM` row is gone, the next save of that Location falls back to the account owner (another demo's user), and the children follow.

**Overlap:** `fa_Location_Trigger` and `fa_ProductItem_Trigger` would act on `TRUNK`/`CONSIGN`. The Stage 1 guards make them skip our records.

## 3.4 Acceptance

- [ ] TM, ATM and CS each own a trunk; their stock rows are owned by them.
- [ ] My Inventory shows only the user's own trunk. (Sharing: TM can read ATM's and CS's trunks; ATM can't read CS's and vice versa — checked with scripts/apex/demo_p_check_access.apex.)
- [ ] Remove ATM from B: the ATM loses the TM trunk and B's stock; the TM loses the ATM trunk.
- [ ] Bands: rows dated yesterday / +30 / +200 get band Expired / Expiring / OK (record field); the screens tag only Expired.
- [ ] Back Office has no My Inventory / Hospital Inventory tabs; AD sees both, with *You don't have a trunk.* on My Inventory.
- [ ] No `LocationShare` rows from the `fa_*` triggers on our Locations.
- [ ] Change a quantity on desktop; the rep's tab refreshes on open (chip *Updated*).
- [ ] Non-Hospital account with a `TM` team row (`demo_p_InventoryTest`):
  - Its `CONSIGN` is owned by the TM and shared with its team.
  - No trunk is shared through it.
  - Removing the ATM's row removes their access.
  - Hospital Inventory lists it.
  - With no `TM` row, the account owner owns it.
