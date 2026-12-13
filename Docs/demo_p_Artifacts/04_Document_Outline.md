# 04 — End-to-end flow and persona access PDF (4 landscape pages)

Built like the reference PDF: US Letter landscape (11 × 8.5 in, 792 × 612 pt), white page, a thin teal-to-light-blue gradient bar across the top, the Accellor logo top right (light-background version `image-1004-1.png`), kicker **OVERVIEW** (12 pt, grey), title (24 pt bold, navy `#0A1F32`), one-line subtitle (13 pt, grey), the diagram, and a footer: left "Field Inventory flow diagrams | from the build docs, 13 Dec 2026", right the page number. Arial for page text. Diagrams are Mermaid flowcharts in the reference's style: square boxes for steps, rounded "stadium" boxes for people and end states, diamonds for decisions, edge labels on a grey chip. Grouping boxes ("lanes") use `#EDF2F5` fill; the persona map's Data group uses a light purple fill (`#F1EEFB`, border `#5B45B5`) as the reference used pink.

**Scope (user decisions 2026-12-13):** the area director approval of free replacement stock is **not covered**. It appears in no lane, node or matrix column; one footnote on page 1 says it exists.

**Rules for the builder**
- Node and edge text below is final. Copy it exactly. Line breaks are `<br/>`.
- No API names, no client name, they/them for people. Names come from `01_Demo_Run.md`.
- Render each block with the Mermaid CLI (`mmdc -i page1.mmd -o page1.svg`) and place the SVG. If the lanes on pages 1–2 don't come out as stacked horizontal bands, keep every node and edge exactly as written and redraw the bands around them.
- The PDF uses no screenshots (the reference uses none). The matrix on page 4 points to deck slides (`03_Deck_Outline.md`).

---

## Page 1 — From a case to a replacement in the trunk

- **Kicker:** OVERVIEW
- **Title:** End-to-end flow: ESS and replenishment
- **Subtitle:** The rep records the units on the phone; Salesforce checks, prices and logs them and raises the replacement request; back office processes the ESS and ships.

```mermaid
flowchart LR
  subgraph REP["Rep · phone"]
    direction LR
    R1["My Inventory<br/>check the trunk"]
    R2["New ESS<br/>hospital, date, co-owners"]
    R3["Add each unit used<br/>type or scan the lot or serial"]
    R4["Reason for charge<br/>per line"]
    R5["Replenishment<br/>− / + per product"]
    R6["Customer signs<br/>Submit ESS"]
    R7(["My Delivery<br/>Requested → Shipped → Delivered"])
  end
  subgraph SYS["System · Salesforce"]
    direction LR
    S1["Check each line<br/>From trunk or Not in TS Inventory<br/>no stock is taken"]
    S2["Price each line<br/>by reason for charge"]
    S3{"Replenish on?"}
    S4["Replenishment request<br/>to the unit's trunk"]
    S5(["No replacement"])
    S6["ESS PDF saved in Files<br/>emailed to rep and co-owners"]
    S7["Sent to SAP log<br/>(simulated)"]
    S8["Bell to back office<br/>ESS submitted"]
  end
  subgraph BO["Back Office · desktop"]
    direction LR
    B1["Mark PO Pending"]
    B2["Mark PO Processed"]
    B3["Ship<br/>with tracking number"]
    B4["Receive<br/>new stock row per unit"]
    B5(["Close ESS"])
  end
  R1 --> R2 --> R3 --> R4 --> R5 --> R6
  R6 -->|"submit, or sync when back online"| S1
  S1 --> S2 --> S3
  S3 -->|"yes"| S4
  S3 -->|"no"| S5
  S2 --> S6
  S2 --> S7
  S2 --> S8
  S8 --> B1 --> B2 --> B5
  S4 --> B3 --> B4
  B3 -->|"Shipped, Track link"| R7
  B4 -->|"Delivered"| R7
```

**Footnotes (10 pt, under the diagram):**
1. A replacement goes back to the trunk the unit came from; a Not in TS Inventory unit goes to the rep's own trunk. All replenished lines of one ESS for one trunk make one request. Unknown barcodes are never replenished.
2. Each back-office step adds a line to the Sent to SAP log (PO requested, PO processed, ESS closed). The SAP side is simulated in this demo.
3. In this demo an ESS takes no stock off a trunk; the trunk audit (page 2) and back office's Recon account for used units.
4. Not covered here: some free reasons for charge need an area director's approval before a replacement is requested. The demo run uses charged lines only.

**In the demo run (small grey strip under the footnotes):** Northgate General · 2 units: one from Tara Mendez's trunk, one with no stock record in Salesforce (Not in TS Inventory, still charged) · total charge $1,350.00 · 1 replenishment request with 2 units · sample tracking number 794600151213.

---

## Page 2 — Counting a trunk or a hospital, online and offline

- **Kicker:** OVERVIEW
- **Title:** Audit flow, and what works offline
- **Subtitle:** Back office asks for a count; the rep counts on the phone; Salesforce compares; back office explains each difference. An audit never changes stock.

```mermaid
flowchart LR
  subgraph BO["Back Office · desktop"]
    direction LR
    B1["Locations → FIM Locations<br/>a trunk or a consignment"]
    B2["Create Audit<br/>assign to the owner, due in 7 days"]
    B3["Tally<br/>Scanned, Expected, Accounted, Recon, Diff"]
    B4["Recon<br/>explain each difference"]
    B5["Save Recon & Run"]
  end
  subgraph REP["Rep · phone"]
    direction LR
    R1["Bell: Audit assigned<br/>Open Audit"]
    R2["Scan tab<br/>type or scan, quantity per lot"]
    R3["Discrepancy tab<br/>missing and extra, preview"]
    R4["Expiry tab<br/>expired, expiring within 90 days"]
    R5["Submit<br/>no counts after this"]
  end
  subgraph SYS["System · Salesforce"]
    direction LR
    S1["Snapshot the expected stock<br/>build the tally"]
    S2{"Every Diff = 0?"}
    S3(["Completed"])
    S4(["Discrepancy"])
    S5["Audit Report PDF in Files<br/>email to rep and creator"]
    S6["New PDF version<br/>with Recon column"]
    S7["Bell to rep<br/>Audit result"]
  end
  B1 --> B2 --> R1 --> R2 --> R3 --> R4 --> R5
  R5 -->|"submit, or sync when back online"| S1
  S1 --> S2
  S1 --> S5
  S2 -->|"yes"| S3
  S2 -->|"no"| S4
  S3 --> S7
  S4 --> S7
  S4 --> B3 --> B4 --> B5
  B5 -->|"recalculate"| S2
  B5 --> S6
```

**Offline band (full width, under the audit flow, 1.6 in high):**

```mermaid
flowchart LR
  subgraph OFF["Works offline · open it once online first"]
    direction TB
    O1["My Inventory<br/>Saved data · updated time"]
    O2["An open ESS<br/>lines, reasons, replenishment, sign, submit"]
    O3["An open audit<br/>count, quantities, submit"]
  end
  subgraph SYNC["When the phone reconnects"]
    direction TB
    Y1["Changes upload in order"]
    Y2["Same checks as online<br/>Submitted Offline · Started Offline"]
  end
  subgraph ON["Online only"]
    direction TB
    N1["New ESS, co-owners"]
    N2["My Delivery"]
    N3["Back Office action<br/>tally and Recon"]
    N4["Create Audit"]
  end
  OFF -->|"drafts saved on the phone"| SYNC
```

**Footnotes:**
1. Diff = Scanned + Accounted + Recon − Expected. Expected is the stock at submit. Accounted only applies to ESSs submitted before 13 Dec 2026.
2. Because an ESS takes no stock, a unit used on an ESS shows as missing until back office reconciles it (Recon). Recon explains a difference; it never changes stock.
3. The report is emailed once, at submit. After Recon it is saved again as a new version of the same file.

**In the demo run:** TM Trunk - Tara Mendez · 13 units counted, 13 expected · 1 missing (Microcatheter 021, used on the ESS) · 1 extra (Aspiration Catheter 6F from the Northgate consignment) · 1 expired (Guide Sheath 8F) · Recon +1 / −1 → Completed.

---

## Page 3 — Persona access map

- **Kicker:** OVERVIEW
- **Title:** Persona access map
- **Subtitle:** What each role can read (R), create (C) and edit (E). Hospital access comes only from the account teams.

```mermaid
flowchart LR
  TM(["Territory Manager<br/>Tara Mendez"])
  FR(["Associate TM · Clinical Specialist<br/>Alex Turner · Casey Shah"])
  BO(["Back Office<br/>Jordan Price"])
  subgraph DATA["Data"]
    direction TB
    D1["FIM hospitals<br/>Northgate General, Lakeside Medical Center,<br/>Maple Ridge Hospital"]
    D2["Shared accounts<br/>Accusage, Allied Technologies, Plasmosis"]
    D3["Consignment stock<br/>at those hospitals"]
    D4["Trunks<br/>one per rep"]
    D5["ESSs<br/>lines, PDF, Sent to SAP"]
    D6["Replenishment requests<br/>My Delivery"]
    D7["Audits<br/>counts, tally, report"]
  end
  TM -->|"owner"| D1
  TM -->|"team, R"| D2
  TM -->|"owner"| D3
  TM -->|"own; teammates', R"| D4
  TM -->|"own, CE; co-owned, R"| D5
  TM -->|"to own trunk, R"| D6
  TM -->|"assigned, count"| D7
  FR -->|"own team's hospital, R"| D1
  FR -->|"team, R"| D2
  FR -->|"team hospitals, R"| D3
  FR -->|"own; TM's, R"| D4
  FR -->|"own, CE; co-owned, R"| D5
  FR -->|"to own trunk, R"| D6
  FR -->|"assigned, count"| D7
  BO -.->|"all, R"| DATA
  BO -->|"status, Discard"| D5
  BO -->|"ship, receive"| D6
  BO -->|"C, Recon"| D7
```

**Footnotes:**
1. Associate TM: on the team at Lakeside Medical Center and the three shared accounts. Clinical Specialist: on the team at Northgate General and the three shared accounts. Each sees the TM's trunk read-only; they don't see each other's trunk, because trunk sharing comes only from the three FIM hospital teams.
2. Take a rep off a hospital team and that hospital, its consignment stock and the TM's trunk disappear for them at once.
3. Co-owners of an ESS get read access to it and its PDF; only the creator adds lines.
4. Back office reads every Field Inventory record and changes them only through the Back Office action, Create Audit and Recon. Discard ESS is for back-office admins.
5. The admin (system administrator) sets up users, teams and data and is not shown.

---

## Page 4 — Who sees which screen

- **Kicker:** OVERVIEW
- **Title:** Persona × screen matrix
- **Subtitle:** ✓ = can use it · R = read only · — = not shown. The last column is the slide in the user guide.

| Screen or action | Device | Territory Manager | Associate TM | Clinical Specialist | Back Office | Guide slide |
|---|---|---|---|---|---|---|
| Accounts: hospital page | Desktop | 3 own + 3 shared, R | Lakeside + 3 shared, R | Northgate + 3 shared, R | All, R | 23 |
| Account Details: Locations list | Desktop | — | — | — | R | 23 |
| Locations tab: location page with Inventory and Audits | Desktop | — | — | — | R | 24 |
| My Inventory (own trunk) | Phone | ✓ | ✓ | ✓ | — | 7, 37 |
| Hospital Inventory (consignment stock) | Phone | 6 hospitals | 4 hospitals | 4 hospitals | — | 36 |
| New ESS | Phone, online | ✓ | ✓ | ✓ | — | 8 |
| ESS: Add Products, Replenishment, Submit | Phone | ✓ creator · R co-owner | ✓ creator · R co-owner | ✓ creator · R co-owner | R | 9–14 |
| My Delivery | Phone, online | ✓ | ✓ | ✓ | — | 15 |
| Notifications (bell) | Both | Audit assigned · Audit result · Replenishment received | same | same | ESS submitted | 16, 18 |
| Visits list views for ESSs and audits | Both | My ESS – Open · My ESS – Submitted · My Audits – Open | same | same | ESS – Submitted · PO Pending · Closed & Discarded · Audits – Open, Discrepancy, Completed | 18 |
| ESS record: Sent to SAP, Files, Activity emails | Both | R (own, co-owned) | R (own, co-owned) | R (own, co-owned) | R | 19, 20 |
| Back Office action: PO Pending, PO Processed, Close ESS, Ship, Receive | Desktop | — | — | — | ✓ | 21, 22, 35 |
| Back Office action: Discard ESS | Desktop | — | — | — | ✓ back-office admin | 21 |
| Create Audit (on a location) | Desktop | — | — | — | ✓ | 25 |
| Open Audit: Scan, Discrepancy, Expiry, Submit | Phone | ✓ assigned audits | ✓ assigned audits | ✓ assigned audits | — | 27–31 |
| Tally: Recon, Save Recon & Run | Desktop | — | — | — | ✓ | 32, 33 |
| Audit Report PDF | Both | R + email (own audits) | R + email | R + email | R + email (creator) | 34 |

**Footnotes:**
1. The Field Inventory app's navigation: Accounts, Contacts, Visits, Locations, My Inventory, Hospital Inventory, New ESS, My Delivery. Each role sees only its own items: the field roles have no Locations; back office has no My Inventory, Hospital Inventory, New ESS or My Delivery.
2. "Back-office admin": in the demo one back-office user holds all four office roles (processing, admin, reconciliation, audit creation).
3. Demo users: Tara Mendez (TM), Alex Turner (ATM), Casey Shah (CS), Jordan Price (Back Office). All data is synthetic.

---

## Checks for the builder
- 4 pages, page numbers 1–4 (or 2–5 if a cover is added).
- Every node and edge label as above; no API names; numbers match `01_Demo_Run.md` ($1,350.00; 794600151213; 13 / 13; +1 / −1).
- No area director lane, node or column; the only mention is footnote 4 on page 1.
