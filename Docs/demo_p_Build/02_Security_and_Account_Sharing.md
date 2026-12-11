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
