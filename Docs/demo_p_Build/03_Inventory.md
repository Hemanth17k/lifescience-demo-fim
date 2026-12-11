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
- A `CONSIGN` is owned by the owner of `demo_p_Account__c`.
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
| Everything | AD through role hierarchy; Back Office through View All |

Recompute = delete our Manual shares on the affected Locations and children, then re-insert. It runs on `AccountTeamMember` insert/delete and on Location / stock insert or owner change. That's under 100 rows.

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
| `demo_p_AccountTeamMemberTrigger` | Trigger | Filter: Account RT `demo_p_Hospital`. After insert/delete: recompute that hospital's `CONSIGN` and the trunks of all its team members |
| `demo_p_InventoryService` | Apex | Owners, ProductItem link, quantity |
| `demo_p_InventorySharingService` | Apex (`without sharing`, only writes shares) | `recompute(Set<Id> locationIds)` |
| `demo_p_InventoryController` | Apex, `with sharing`, cacheable | `getTrunks()` (own + shared, own first, with stock rows and in-transit counts; this is also how **shared trunks reach the phone offline**, D26) and `getHospitals()` (each visible hospital with its consignment stock). One call per tab, so one cached answer covers the whole tab offline. Each answer has `servedAt` |
| `demo_p_inventoryList` | LWC leaf | Grouped by product: lot/serial, expiry, qty; an *Expired* tag only on expired rows (no OK / Expiring tags); filter chips **All / Expired** only. Expiring is still computed (band field, Stage 7 notifications) but not shown on these screens |
| `demo_p_trunkInventory` | LWC tab, label **My Inventory** | The user's **own trunk only**, no picker (trunks shared with co-workers are not shown here; sharing is used by ESS 'Stock from'). Expired count only. Same for every user, no picker: AD (no trunk) sees *You don't have a trunk.* |
| `demo_p_hospitalInventory` | LWC tab | Hospital picker (hospitals the user can see) → Expired count → list |
| `demo_p_refreshLib`, `demo_p_uiDataAge` | LWC module + leaf | Silent refresh on open / reconnect / tap, data-age chip (Stage 7 §7.3) |

Tab access: both tabs come from permission sets **TM, ATM, CS, AD** (not `demo_p_Base`), so **Back Office doesn't see them**.

**Not handled (assumed fine for the demo):** if a hospital changes owner after seeding, its `CONSIGN` Location keeps the old owner.

**Overlap:** `fa_Location_Trigger` and `fa_ProductItem_Trigger` would act on `TRUNK`/`CONSIGN`. The Stage 1 guards make them skip our records.

## 3.4 Acceptance

- [ ] TM, ATM and CS each own a trunk; their stock rows are owned by them.
- [ ] My Inventory shows only the user's own trunk. (Sharing: TM can read ATM's and CS's trunks; ATM can't read CS's and vice versa — checked with scripts/apex/demo_p_check_access.apex.)
- [ ] Remove ATM from B: the ATM loses the TM trunk and B's stock; the TM loses the ATM trunk.
- [ ] Bands: rows dated yesterday / +30 / +200 get band Expired / Expiring / OK (record field); the screens tag only Expired.
- [ ] Back Office has no My Inventory / Hospital Inventory tabs; AD sees both, with *You don't have a trunk.* on My Inventory.
- [ ] No `LocationShare` rows from the `fa_*` triggers on our Locations.
- [ ] Change a quantity on desktop; the rep's tab refreshes on open (chip *Updated*).
