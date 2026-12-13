# Stage 2 — Security, personas and account sharing

**Batch:** A. **Depends on:** Stage 1. **Estimate:** 0.6 h. **Decisions:** D6, D7, D9.

## 2.1 Goal

- 5 demo users with the least access that makes the demo work.
- Our own app, profiles, layouts and record pages.
- **Hospital access comes only from account teams**, with no sharing code.

## 2.2 How it works

| Who | Sees which hospitals | Mechanism |
|---|---|---|
| TM | Hospitals they own (all 3) | Owner. **Hospitals are owned by the TM** (D9) |
| ATM, CS | Hospitals where they're on the account team | `AccountTeamMember.AccountAccessLevel = Read` |
| AD | Everything the TM/ATM/CS see | Role hierarchy (`demo_p_AD` is the parent of `demo_p_TM`, `demo_p_ATM`, `demo_p_CS`) |
| Back Office | All our hospitals, read | Owner-based sharing rule: owned by role-and-subordinates `demo_p_AD` → Read to role `demo_p_Back_Office` |
| Anyone else in `Demo` | None of ours | Account OWD is already Private |

**Demo moment:** remove the ATM from Hospital B's team. The ATM loses B, B's consignment stock, and the TM's trunk (Stage 3) straight away.

### 2.2a Shared base-demo accounts in the hospital list (2026-12-13)

The New ESS hospital picker lists **6 accounts**: our 3 hospitals plus 3 accounts of the org's base demo. The user chose this so ESSs can also be shown on accounts other demos in `Demo` already use.

| Account | Id | Record type | Owner (not a demo_p user) |
|---|---|---|---|
| Accusage, Inc. | `001ak00004NuU63AAF` | `SDO_Account_Simple` | Paul Partner |
| Allied Technologies | `001ak00004NuTm8AAF` | `SDO_Account_Simple` | Bill South |
| Plasmosis, Inc. | `001ak00004NuU5mAAF` | `SDO_Account_Simple` | Pravin Kumar Mangilal |

- **Read access:** all 4 field/AD users already had it, through the read-only manual share (to group `demo_p_Field_Offline`) that covers 51 `SDO_Account_Simple` accounts (`demo_p_deploy/share_accounts.apex`). We don't change these accounts' owner, record type or fields.
- **Team rows (12):** on each of the 3 accounts, Tara Mendez `TM`, Alex Turner `ATM`, Casey Shah `CS`, Dana Adler `AD`. Access levels are copied from Lakeside's team row: Account Read; Opportunity, Case and Contact None.
  - Inserted by `demo_p_deploy/team_shared_accounts.apex`; the rows are listed in `team_shared_accounts_rows.csv`.
  - Rollback is `demo_p_deploy/unteam_shared_accounts.apex`, which deletes exactly those 12 Ids.
  - `seedData()` does not create these rows (see Stage 8 §8.2).
- **Why team rows:** the manual share makes 51 accounts readable, and a team row marks which of them are "our hospitals" for a given rep. On our hospitals the TM is the owner. On these accounts the owner belongs to another demo, so the TM has to be a team row like everyone else. The `AD` row also gives approval routing (Stage 4, `demo_p_EssSubmitService`).
- **Picker rule** (`demo_p_EssCreateController.getMyHospitals`, cacheable, with sharing):
  - The picker shows every `demo_p_Hospital` account the user can see.
  - It also shows any account where the user is on the team with a role in `demo_p_EssSharingService.FIELD_ROLES` (`TM`, `ATM`, `CS`).
  - The list is deduplicated and sorted by name.
  - `AD` rows add no accounts. The other 48 shared accounts have no team rows, so they stay out of the picker.
- **Co-owner rule** (`demo_p_EssSharingService.candidates`):
  - Candidates are the team rows with roles `TM` / `ATM` / `CS`.
  - The account owner counts as `TM` **only on `demo_p_Hospital` accounts**, so another demo's owner is never offered as a co-owner and is rejected if added.
- **Consignment stock on the shared accounts** (option (b), approved 2026-12-13). The code is committed but **not deployed yet**; it ships with the next combined Apex release. Stage 3 §3.2 has the detail:
  - A `CONSIGN` on such an account is owned by its `TM` team row (Tara), not by the account owner.
  - It is shared Read with the account's team rows in our roles (`TM` / `ATM` / `CS` / `AD`).
  - The Hospital Inventory tab lists it.
  - The 3 Locations and their stock are created after the release by `demo_p_deploy/consign_shared_accounts.apex` (Stage 8 §8.2).
- **Unchanged, by design:** trunk sharing (Stage 3, `demo_p_InventorySharingService`) still comes only from `demo_p_Hospital` teams.
  - Rows on the shared accounts share no trunks, so the demo moment above still works.
  - Consequence: Alex (ATM on B only) and Casey (CS on A only) may co-own each other's ESS on a shared account, yet neither sees the other's trunk. The creator can then only take stock from their own trunk; units from the co-owner's trunk show as *Not in TS Inventory* and are replenished to the creator's trunk.
  - Tara's trunk is visible to both of them, and both of theirs are visible to her, through our hospitals.
- **Elsewhere:**
  - Hospital Inventory tab: `demo_p_Hospital` accounts, plus a shared account once its consignment exists and the user can see it (see above).
  - Hospital summary: counts consignment stock by account, so it needs no record-type change.
  - Account record page: `demo_p_Account_Page`, which is already assigned for `SDO_Account_Simple`.
  - Offline: the Account viewer works for any record type.
  - ESS PDF: prints the account's billing address. These accounts have one; our hospitals don't.

## 2.3 Build

**Roles** (new, top level):
- `demo_p_AD`
  - `demo_p_TM`, `demo_p_ATM`, `demo_p_CS`
- `demo_p_Back_Office`

**Profiles** (new custom profiles created from metadata with the Salesforce licence, not clones of Standard User; after deploy, check that the standard tabs Visit, Account, Location and Product Request show. If not, add tab settings to `demo_p_Base`):

| Profile | Users | Holds |
|---|---|---|
| `demo_p Field User` | TM, ATM, CS, AD | Login, default app, RT visibility (our RTs, default `demo_p_*`), our layouts |
| `demo_p Office User` | Back Office | Same, office layouts |

Object and field access lives in the permission sets.

**Permission sets:**

| Permission set | Access | Custom permission |
|---|---|---|
| `demo_p_Base` (all) | Read: Account, Product2, PricebookEntry, Location, ProductItem, Non Serialized Product, Visit, Order, OrderItem, ProductRequest, Audit Line, ESS Co-Owner; Apex/LWC/tabs | — |
| `demo_p_TM` | Visit CRE; Order CRE; OrderItem CRED; Audit Line CRED; ProductRequest CR; own stock RE | `demo_p_Field_Rep` |
| `demo_p_ATM`, `demo_p_CS` | Same as TM: they own a trunk and can create ESSs (D21) | `demo_p_Field_Rep` |
| `demo_p_AD` | TM read + approval decision screen | `demo_p_Approver` |
| `demo_p_BO` | View All: Visit, Order, OrderItem, ProductRequest, Location, ProductItem, Non Serialized Product; edit ESS status | `demo_p_Back_Office` |
| `demo_p_BO_Admin` | BO + discard, run scenario, reset | `demo_p_Admin` |
| `demo_p_Recon` | View All: Visit (audit), Audit Line; edit Recon | `demo_p_Recon` |
| `demo_p_Recon_Admin` | Recon + create audits (Location button) | `demo_p_Recon_Admin` |

The **Back Office** user gets `demo_p_Base` + the 4 office sets.

**Licences:**
- Industries Visit PSL for all 5.
- **Mobile Offline App Plus** for TM, ATM, CS (3 of 6 free).

**App** `demo_p_Field_Inventory` (*Field Inventory*):

| Tab | Field users | Back Office |
|---|---|---|
| My Inventory | ✓ (own trunk only; AD has none) | — (tab hidden) |
| Hospital Inventory | ✓ | — (tab hidden) |
| Visits (ESS / Audit list views) | ✓ | ✓ |
| Accounts, Locations, Non Serialized Products, Product Requests | ✓ | ✓ |
| Scenario (run next day, reset) | — | ✓ |

**Layouts and record pages** (ours only):
- Layouts built in batch A: `Visit-demo_p ESS Layout`, `Visit-demo_p Audit Layout`, `Location-demo_p Location Layout`, `Account-demo_p Hospital Layout`, plus layouts for our 3 objects. `Order-demo_p ESS Layout` and `OrderItem-demo_p ESS Line Layout` come with Stage 4.
- Record pages built in batch A: `demo_p_Location_Page` and `demo_p_Hospital_Page`, activated for our app × our profiles (× RT for Hospital). `demo_p_Visit_ESS_Page` comes with Stage 4 and `demo_p_Visit_Audit_Page` with Stage 6, because they hold the Hubs. The Visit list views come with Stages 4–6 as well.

## 2.4 Acceptance

- [ ] TM sees A, B, C.
- [ ] ATM sees B only; CS sees A only.
- [ ] Remove ATM from B: B is gone for the ATM.
- [ ] AD sees all three; Back Office sees all three read-only.
- [ ] A non-demo user sees none of them.
- [ ] Our users land in Field Inventory; other demos' layouts and pages are unchanged.
